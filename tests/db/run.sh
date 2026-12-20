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
# Snapshot of everything the migration could touch in public: relations, policies, functions (with
# bodies and comments), triggers and types.
snapshot() {
  "${PSQL[@]}" -d "$1" -At -c "select md5(concat_ws('|',
    (select string_agg(relname::text||relkind::text||relrowsecurity::text, ',' order by relname) from pg_class where relnamespace='public'::regnamespace),
    (select string_agg(tablename::text||policyname::text, ',' order by tablename, policyname) from pg_policies),
    (select string_agg(p.oid::regprocedure::text||md5(p.prosrc)||coalesce(obj_description(p.oid,'pg_proc'),''), ',' order by 1) from pg_proc p where pronamespace='public'::regnamespace),
    (select string_agg(tgname::text, ',' order by tgname) from pg_trigger where not tgisinternal),
    (select string_agg(typname::text, ',' order by typname) from pg_type where typnamespace='public'::regnamespace)))"
}
# expect_stop <expected message> <setup SQL…>: the migration must refuse and leave the database identical.
n=0
expect_stop() {
  local msg=$1; shift; n=$((n+1)); local db="stop$n"
  "${PSQL[@]}" -d postgres -c "create database $db" >/dev/null
  run "$db" "$S" "$H"
  for sql in "$@"; do "${PSQL[@]}" -d "$db" -c "$sql" >/dev/null; done
  local before; before=$(snapshot "$db")
  if out=$("${PSQL[@]}" -d "$db" -f "$M" 2>&1); then echo "FAIL: migration ran but should have stopped ($msg)"; exit 1; fi
  echo "$out" | grep -qF "$msg" || { echo "FAIL: expected \"$msg\", got: $out"; exit 1; }
  [ "$(snapshot "$db")" = "$before" ] || { echo "FAIL: database changed although the migration stopped ($msg)"; exit 1; }
  echo "ok - stops and changes nothing: $msg"
}
OTHER_FN="as \$\$ begin return new; end \$\$"

echo "• Scenario 11: functions belonging to other apps are never replaced"
expect_stop "function public.dayflow_guard_row() exists but was not created by DAYFLOW" \
  "create function public.dayflow_guard_row() returns trigger language plpgsql $OTHER_FN"
expect_stop "function public.dayflow_delete_account() exists but was not created by DAYFLOW" \
  "create function public.dayflow_delete_account() returns void language sql as 'select 1'"
expect_stop "function public.dayflow_guard_preferences() exists but was not created by DAYFLOW" \
  "create table public.audit (id int)" \
  "create function public.dayflow_guard_preferences() returns trigger language plpgsql $OTHER_FN" \
  "create trigger audit_guard before insert on public.audit for each row execute function public.dayflow_guard_preferences()"
"${PSQL[@]}" -d postgres -c 'create database otherfns' >/dev/null
run otherfns "$S" "$H"
"${PSQL[@]}" -d otherfns -c "create function public.delete_my_account() returns text language sql as \$\$ select 'other app' \$\$" \
  -c "create function public.touch_synced_at() returns text language sql as \$\$ select 'other app' \$\$" >/dev/null
fns() { "${PSQL[@]}" -d otherfns -At -c "select string_agg(md5(prosrc), ',' order by proname) from pg_proc where proname in ('delete_my_account','touch_synced_at')"; }
before=$(fns); run otherfns "$M" "$M"
[ "$(fns)" = "$before" ] && echo "ok - another app's delete_my_account() and touch_synced_at() are untouched" || { echo "FAIL: foreign functions changed"; exit 1; }
"${PSQL[@]}" -d otherfns -At -c "select count(*) from pg_proc where pronamespace='public'::regnamespace and proname like 'dayflow\_%' and obj_description(oid,'pg_proc') like 'DAYFLOW-managed%'" | grep -qx 3 \
  && echo "ok - exactly three dayflow_* functions, all marked as DAYFLOW's" || { echo "FAIL: dayflow functions"; exit 1; }
"${PSQL[@]}" -d otherfns -c "comment on function public.dayflow_guard_row() is null" -c "comment on function public.dayflow_guard_preferences() is null" >/dev/null
run otherfns "$M"
echo "ok - unmarked guard functions used only by DAYFLOW's own triggers (earlier version) are recognised"

echo "• Scenario 12: only the exact v1 profiles view is dropped"
V1='select p.user_id as id, p.display_name, u.email, u.created_at from public.preferences p join auth.users u on u.id = p.user_id'
keep_view() { # <label> <SQL…>
  n=$((n+1)); local db="view$n"
  "${PSQL[@]}" -d postgres -c "create database $db" >/dev/null
  run "$db" "$S" "$H"
  "${PSQL[@]}" -d "$db" -c "create table public.preferences (user_id uuid primary key references auth.users(id), display_name text not null default '', prefs jsonb not null default '{}', updated_at timestamptz not null default now())" >/dev/null
  for sql in "${@:2}"; do "${PSQL[@]}" -d "$db" -c "$sql" >/dev/null; done
  run "$db" "$M"
  "${PSQL[@]}" -d "$db" -At -c "select count(*) from pg_views where schemaname='public' and viewname='profiles'" | grep -qx 1 \
    && echo "ok - kept: $1" || { echo "FAIL: dropped: $1"; exit 1; }
}
keep_view "same query without v1's security_invoker option" "create view public.profiles as $V1"
keep_view "v1 query plus one extra column" "create view public.profiles with (security_invoker = true) as select p.user_id as id, p.display_name, u.email, u.created_at, p.prefs from public.preferences p join auth.users u on u.id = p.user_id"
keep_view "another app's view that mentions preferences, auth.users and display_name" "create view public.profiles with (security_invoker = true) as select u.id, p.display_name, u.email, u.created_at from auth.users u left join public.preferences p on p.user_id = u.id"
keep_view "the exact v1 view when another view depends on it" "create view public.profiles with (security_invoker = true) as $V1" "create view public.profile_names as select display_name from public.profiles"

echo "• Scenario 13: DAYFLOW names that clash with incompatible objects → stop, change nothing"
expect_stop "auth.users or auth.uid() is missing" "drop function auth.uid()"
expect_stop "public.preferences.prefs is text (expected jsonb)" \
  "create table public.preferences (user_id uuid primary key, display_name text, prefs text, updated_at timestamptz)"
expect_stop "public.preferences.user_id is not unique" \
  "create table public.preferences (user_id uuid, display_name text, prefs jsonb, updated_at timestamptz)"
expect_stop "public.tasks has required columns DAYFLOW does not fill (tenant_id)" \
  "create table public.tasks (id uuid primary key, user_id uuid, data jsonb, tenant_id int not null)"
expect_stop "public.notes has triggers DAYFLOW did not create (audit_notes)" \
  "create table public.notes (id uuid primary key, user_id uuid, data jsonb)" \
  "create function public.audit_fn() returns trigger language plpgsql $OTHER_FN" \
  "create trigger audit_notes before insert on public.notes for each row execute function public.audit_fn()"
expect_stop "a type named public.habits already exists" "create type public.habits as enum ('x')"
expect_stop "public.events is part of a partitioned or inherited table set" \
  "create table public.base (id uuid primary key, user_id uuid, data jsonb)" \
  "create table public.events () inherits (public.base)" "alter table public.events add primary key (id)"
# Ownership: run as a non-superuser that does not own an existing DAYFLOW table.
"${PSQL[@]}" -d postgres -c 'create database owned' >/dev/null
run owned "$S" "$H"
"${PSQL[@]}" -d postgres -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname='other_app') then create role other_app; end if;
  if not exists (select 1 from pg_roles where rolname='migrator') then create role migrator login; end if; end \$\$" >/dev/null
"${PSQL[@]}" -d owned -c "create table public.goals (id uuid primary key, user_id uuid, data jsonb)" -c "alter table public.goals owner to other_app" \
  -c "grant create, usage on schema public to migrator" -c "grant usage on schema auth to migrator" \
  -c "grant select, references on auth.users to migrator" -c "grant execute on function auth.uid() to migrator" >/dev/null
before=$(snapshot owned)
if out=$("${AS[@]}" "$BIN/psql" -h "$TMP" -p "$PORT" -U migrator -d owned -v ON_ERROR_STOP=1 -q -X -f "$M" 2>&1); then echo "FAIL: ran over another role's table"; exit 1; fi
echo "$out" | grep -qF "public.goals is owned by another role (other_app)" && [ "$(snapshot owned)" = "$before" ] \
  && echo "ok - stops and changes nothing: public.goals is owned by another role" || { echo "FAIL: ownership check: $out"; exit 1; }

echo "• Scenario 14: a lock held by the app → the migration gives up after 10 s and changes nothing"
"${PSQL[@]}" -d postgres -c 'create database locked' >/dev/null
run locked "$S" "$H" "$TMP/schema-v1.sql"
before=$(snapshot locked)
"${PSQL[@]}" -d locked -c "begin; lock table public.tasks in access share mode; select pg_sleep(40); commit;" >/dev/null 2>&1 &
holder=$!; sleep 1; start=$(date +%s)
if out=$("${PSQL[@]}" -d locked -f "$M" 2>&1); then kill $holder; echo "FAIL: migration did not wait for the lock"; exit 1; fi
took=$(( $(date +%s) - start )); kill $holder 2>/dev/null || true; wait $holder 2>/dev/null || true
"${PSQL[@]}" -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname='locked' and pid <> pg_backend_pid()" >/dev/null
echo "$out" | grep -q "lock timeout" && [ "$took" -lt 30 ] && [ "$(snapshot locked)" = "$before" ] \
  && echo "ok - gave up after ${took}s with a lock timeout; nothing changed" || { echo "FAIL: lock handling (${took}s): $out"; exit 1; }

echo "• Scenario 15: verify.sql is genuinely read-only"
xid() { "${PSQL[@]}" -d upgrade -At -c "select pg_snapshot_xmax(pg_current_snapshot())"; }
a=$(xid); "${PSQL[@]}" -d upgrade -f "$TMP/verify.sql" >/dev/null; b=$(xid)
[ "$a" = "$b" ] && echo "ok - running verify.sql used no transaction id, so it wrote nothing" || { echo "FAIL: verify.sql consumed a transaction id ($a → $b)"; exit 1; }
sed 's/^begin transaction read only;/begin;/' "$TMP/verify.sql" > "$TMP/verify-rw.sql"
if out=$("${PSQL[@]}" -d upgrade -f "$TMP/verify-rw.sql" 2>&1); then echo "FAIL: verify.sql ran outside a read-only transaction"; exit 1; fi
echo "$out" | grep -q "verify.sql stopped: the transaction is not read-only" && echo "ok - verify.sql refuses to run if its transaction is not read-only" || { echo "FAIL: $out"; exit 1; }
out=$("${PSQL[@]}" -d upgrade -At -c "begin transaction read only; create table public.x (i int);" 2>&1 || true)
echo "$out" | grep -q "read-only transaction" \
  && echo "ok - the server refuses writes inside such a transaction" || { echo "FAIL: read-only not enforced"; exit 1; }
echo "✓ database tests passed"
