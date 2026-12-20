#!/usr/bin/env bash
# Tests supabase/migrations/* against a throwaway local PostgreSQL with a Supabase stand-in
# (tests/db/supabase-stub.sql). Never connects to a real Supabase project.
# Needs PostgreSQL 15+ binaries (initdb, pg_ctl, psql). Usage: npm run test:db
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
[ -x "$BIN/initdb" ] || { echo "PostgreSQL binaries not found (set PG_BIN)"; exit 2; }
TMP="$(mktemp -d)"; PORT="${PG_TEST_PORT:-54329}"
AS=(); if [ "$(id -u)" = 0 ]; then chown postgres "$TMP"; AS=(runuser -u postgres --); fi
cleanup() { "${AS[@]}" "$BIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
"${AS[@]}" "$BIN/initdb" -D "$TMP/data" -U postgres -A trust >/dev/null
"${AS[@]}" "$BIN/pg_ctl" -D "$TMP/data" -o "-p $PORT -k $TMP -c listen_addresses=''" -l "$TMP/log" -w start >/dev/null
PSQL=("${AS[@]}" "$BIN/psql" -h "$TMP" -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -X)
MIG="$ROOT/supabase/migrations/20261220000000_cloud_hardening.sql"
run() { # db, files...
  local db=$1; shift
  for f in "$@"; do "${PSQL[@]}" -d "$db" -f "$f" 2>&1 | sed -n 's/^.*NOTICE:  \(ok - \)/\1/p; /ERROR\|FAIL/p'; [ "${PIPESTATUS[0]}" = 0 ] || { echo "✗ failed in $(basename "$f") ($db)"; exit 1; }; done
}
cp "$ROOT"/tests/db/*.sql "$ROOT"/tests/db/fixtures/*.sql "$MIG" "$ROOT/supabase/checks/verify.sql" "$TMP/"; chmod a+r "$TMP"/*.sql
S="$TMP/supabase-stub.sql" H="$TMP/helpers.sql" M="$TMP/$(basename "$MIG")"

echo "• Scenario 1: existing v1 schema with data → migration (twice) → checks"
"${PSQL[@]}" -d postgres -c 'create database upgrade'
run upgrade "$S" "$H" "$TMP/schema-v1.sql" "$TMP/seed-v1.sql"
"${PSQL[@]}" -d upgrade -At -c "select md5(string_agg(id::text||user_id::text||coalesce(data::text,'')||updated_at::text, ',' order by id)) from (select id,user_id,data,updated_at from public.tasks union all select id,user_id,data,updated_at from public.notes) x" > "$TMP/before"
"${PSQL[@]}" -d upgrade -At -c "select md5(prefs::text||display_name||updated_at::text) from public.preferences" >> "$TMP/before"
run upgrade "$M" "$M"
"${PSQL[@]}" -d upgrade -At -c "select md5(string_agg(id::text||user_id::text||coalesce(data::text,'')||updated_at::text, ',' order by id)) from (select id,user_id,data,updated_at from public.tasks union all select id,user_id,data,updated_at from public.notes) x" > "$TMP/after"
"${PSQL[@]}" -d upgrade -At -c "select md5(prefs::text||display_name||updated_at::text) from public.preferences" >> "$TMP/after"
if cmp -s "$TMP/before" "$TMP/after"; then echo "ok - existing rows are byte-for-byte unchanged by the migration (incl. an oversized v1 row)"; else echo "FAIL: migration changed existing data"; exit 1; fi
run upgrade "$TMP/assertions.sql"

echo "• Scenario 2: empty project → migration (twice) → checks"
"${PSQL[@]}" -d postgres -c 'create database fresh'
run fresh "$S" "$H" "$M" "$M" "$TMP/assertions.sql"
echo "• Scenario 3: tables missing DAYFLOW columns (with data) → migration → checks"
"${PSQL[@]}" -d postgres -c 'create database partial'
run partial "$S" "$H" "$TMP/legacy-partial.sql" "$M"
"${PSQL[@]}" -d partial -At -c "select (select count(*) from information_schema.columns where table_schema='public' and table_name='tasks' and column_name in ('deleted','updated_at','synced_at')) = 3 and (select data->>'title' from public.tasks where id='11111111-0000-0000-0000-0000000000aa') = 'legacy row' and (select count(*) from information_schema.columns where table_schema='public' and table_name='preferences' and column_name in ('prefs','display_name','updated_at')) = 3" | grep -qx t \
  && echo "ok - missing columns added; the existing row is kept" || { echo "FAIL: partial-table upgrade"; exit 1; }
run partial "$TMP/assertions.sql"

echo "• Scenario 4: incompatible existing table → migration must stop and change nothing"
"${PSQL[@]}" -d postgres -c 'create database incompatible'
run incompatible "$S" "$H" "$TMP/legacy-incompatible.sql"
before=$("${PSQL[@]}" -d incompatible -At -c "select count(*) from pg_class where relnamespace='public'::regnamespace")
if out=$("${PSQL[@]}" -d incompatible -f "$M" 2>&1); then echo "FAIL: migration ran on an incompatible table"; exit 1; fi
echo "$out" | grep -q "DAYFLOW migration stopped before changing anything: public.tasks.id is text (expected uuid); public.tasks has no data column, so it may belong to another app; public.tasks has no user_id column" \
  && echo "ok - stopped with a clear message naming the problems" || { echo "FAIL: unexpected error: $out"; exit 1; }
after=$("${PSQL[@]}" -d incompatible -At -c "select count(*) from pg_class where relnamespace='public'::regnamespace")
kept=$("${PSQL[@]}" -d incompatible -At -c "select title from public.tasks where id='t1'")
pol=$("${PSQL[@]}" -d incompatible -At -c "select count(*) from pg_policies")
[ "$before" = "$after" ] && [ "$kept" = "keep me" ] && [ "$pol" = 0 ] && echo "ok - nothing was created, changed or removed" || { echo "FAIL: database changed ($before→$after, '$kept', $pol policies)"; exit 1; }

echo "• Scenario 5: hand-made insecure tables (open policies, no RLS, no cascade, PUBLIC grant) → migration (twice) → checks"
"${PSQL[@]}" -d postgres -c 'create database insecure'
run insecure "$S" "$H" "$TMP/legacy-insecure.sql" "$M" "$M" "$TMP/insecure-checks.sql"

echo "• Scenario 6: realtime publication FOR ALL TABLES → migration (twice) → checks"
"${PSQL[@]}" -d postgres -c 'create database allpub'
"${PSQL[@]}" -d allpub -f "$S" >/dev/null 2>&1 || { echo "FAIL: stub"; exit 1; }
"${PSQL[@]}" -d allpub -c 'drop publication supabase_realtime' -c 'create publication supabase_realtime for all tables'
run allpub "$H" "$M" "$M"
echo "ok - migration works when the publication already covers all tables"

echo "• Scenario 7: a view uses a DAYFLOW table name → migration must stop and change nothing"
"${PSQL[@]}" -d postgres -c 'create database viewname'
run viewname "$S" "$H"
"${PSQL[@]}" -d viewname -c "create view public.goals as select gen_random_uuid() as id, null::uuid as user_id"
before=$("${PSQL[@]}" -d viewname -At -c "select count(*) from pg_class where relnamespace='public'::regnamespace")
if out=$("${PSQL[@]}" -d viewname -f "$M" 2>&1); then echo "FAIL: migration ran over a view"; exit 1; fi
echo "$out" | grep -q "public.goals exists but is not a table" && echo "ok - stopped with a clear message" || { echo "FAIL: unexpected error: $out"; exit 1; }
after=$("${PSQL[@]}" -d viewname -At -c "select count(*) from pg_class where relnamespace='public'::regnamespace")
[ "$before" = "$after" ] && echo "ok - nothing was created" || { echo "FAIL: database changed"; exit 1; }
echo "• Scenario 8: the project has its own profiles table and its own unrelated profiles view → both kept"
"${PSQL[@]}" -d postgres -c 'create database ownprofiles'
run ownprofiles "$S" "$H"
"${PSQL[@]}" -d ownprofiles -c "create table public.profiles (id uuid primary key, username text)" -c "insert into public.profiles values ('cccccccc-0000-0000-0000-000000000003', 'keep me')"
run ownprofiles "$M" "$M"
[ "$("${PSQL[@]}" -d ownprofiles -At -c "select username from public.profiles")" = "keep me" ] && echo "ok - a profiles table belonging to the project is kept, and the migration still succeeds" || { echo "FAIL: profiles table changed"; exit 1; }
"${PSQL[@]}" -d postgres -c 'create database ownview'
run ownview "$S" "$H"
"${PSQL[@]}" -d ownview -c "create view public.profiles as select 1 as id"
run ownview "$M"
[ "$("${PSQL[@]}" -d ownview -At -c "select count(*) from pg_views where schemaname='public' and viewname='profiles'")" = 1 ] && echo "ok - an unrelated profiles view is kept" || { echo "FAIL: unrelated view removed"; exit 1; }

echo "• Scenario 9: a DAYFLOW-named table that belongs to another app (no data column) → stop, change nothing"
"${PSQL[@]}" -d postgres -c 'create database otherapp'
run otherapp "$S" "$H"
"${PSQL[@]}" -d otherapp -c "create table public.notes (id uuid primary key, user_id uuid, body text)" -c "insert into public.notes values (gen_random_uuid(), null, 'keep me')"
before=$("${PSQL[@]}" -d otherapp -At -c "select count(*) from pg_class where relnamespace='public'::regnamespace")
if out=$("${PSQL[@]}" -d otherapp -f "$M" 2>&1); then echo "FAIL: migration ran over another app's table"; exit 1; fi
echo "$out" | grep -q "public.notes has no data column, so it may belong to another app" && echo "ok - stopped with a clear message" || { echo "FAIL: unexpected error: $out"; exit 1; }
after=$("${PSQL[@]}" -d otherapp -At -c "select count(*) from pg_class where relnamespace='public'::regnamespace")
rls=$("${PSQL[@]}" -d otherapp -At -c "select relrowsecurity from pg_class where oid='public.notes'::regclass")
[ "$before" = "$after" ] && [ "$rls" = f ] && echo "ok - nothing was created or changed" || { echo "FAIL: database changed"; exit 1; }

echo "• Scenario 10: verify.sql is read-only (runs inside a read-only session on a migrated database)"
"${PSQL[@]}" -d upgrade -c "set default_transaction_read_only = on" -f "$TMP/verify.sql" >/dev/null && echo "ok - verify.sql runs with the server refusing all writes" || { echo "FAIL: verify.sql"; exit 1; }
echo "✓ database tests passed"
