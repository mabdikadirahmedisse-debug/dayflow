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
cp "$ROOT"/tests/db/*.sql "$ROOT/tests/db/fixtures/schema-v1.sql" "$MIG" "$TMP/"; chmod a+r "$TMP"/*.sql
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

echo "• Scenario 2: empty project → migration only → checks"
"${PSQL[@]}" -d postgres -c 'create database fresh'
run fresh "$S" "$H" "$M" "$TMP/assertions.sql"
echo "✓ database tests passed"
