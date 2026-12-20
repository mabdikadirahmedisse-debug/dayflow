#!/usr/bin/env bash
# Safety checks for .github/workflows/supabase-migrate.yml. Never prints the connection string.
#   db-guard.sh files       the checked-out commit and SQL files are exactly the ones the plan job saw
#                           and match the fingerprints pinned in the workflow
#   db-guard.sh connection  the connection string is a plain Supabase URI (no options that could weaken
#                           TLS or redirect the connection) and writes $RUNNER_TEMP/pgenv, which forces
#                           sslmode=verify-full (certificate and host name verified)
set -euo pipefail
fail() { echo "::error::$1"; exit 1; }

case "${1:-}" in
files)
  head=$(git rev-parse HEAD)
  { [ -n "${SHA:-}" ] && [ "$head" = "$SHA" ]; } || fail "Checked-out commit $head is not the run's commit ${SHA:-?}"
  [ "$head" = "${PLAN_COMMIT:-}" ] || fail "Commit $head is not the commit the plan job checked (${PLAN_COMMIT:-none})"
  m=$(sha256sum "$MIGRATION" | cut -d' ' -f1); c=$(sha256sum "$CHECK" | cut -d' ' -f1)
  { [ "$m" = "${EXPECTED_MIGRATION_SHA256:-}" ] && [ "$m" = "${PLAN_MIG:-}" ]; } || fail "Migration fingerprint $m does not match the plan and the pinned value"
  { [ "$c" = "${EXPECTED_CHECK_SHA256:-}" ] && [ "$c" = "${PLAN_CHECK:-}" ]; } || fail "verify.sql fingerprint $c does not match the plan and the pinned value"
  echo "commit $head; migration $m; verify.sql $c — same as the plan"
  ;;
connection)
  [ -n "${SUPABASE_DB_URL:-}" ] || fail "SUPABASE_DB_URL is missing. Add it as a secret of the supabase-production environment."
  python3 -I - <<'PY' || exit 1
import os, sys
from urllib.parse import urlsplit
def fail(msg):
    print("::error::" + msg); sys.exit(1)
try:
    u = urlsplit(os.environ["SUPABASE_DB_URL"])
    host = (u.hostname or "").lower()
    port = u.port
except Exception:
    fail("SUPABASE_DB_URL is not a valid connection URI (value not shown).")
if u.scheme not in ("postgres", "postgresql"):
    fail("SUPABASE_DB_URL must start with postgresql:// (value not shown).")
if "," in u.netloc:
    fail("SUPABASE_DB_URL must name exactly one host (value not shown).")
if not (host.endswith(".supabase.com") or host.endswith(".supabase.co")):
    fail("SUPABASE_DB_URL must point to a *.supabase.com or *.supabase.co host (value not shown).")
if u.query or u.fragment:
    fail("SUPABASE_DB_URL must not contain ?options (they could weaken TLS). Use the plain string from Supabase → Connect.")
if not u.username or u.password is None:
    fail("SUPABASE_DB_URL has no user or password (value not shown).")
print(f"connection string ok: host {host}, port {port or 5432}")
PY
  major=$(psql --version | sed -E 's/[^0-9]*([0-9]+).*/\1/')
  {
    echo "PGSSLMODE=verify-full"
    echo "PGCONNECT_TIMEOUT=20"
    echo "PGAPPNAME=dayflow-migration"
  } > "$RUNNER_TEMP/pgenv"
  if [ -n "${SUPABASE_SSL_ROOT_CERT:-}" ]; then
    printf '%s\n' "$SUPABASE_SSL_ROOT_CERT" > "$RUNNER_TEMP/supabase-ca.crt"
    grep -q -- '-----BEGIN CERTIFICATE-----' "$RUNNER_TEMP/supabase-ca.crt" || fail "SUPABASE_SSL_ROOT_CERT is not a PEM certificate"
    echo "PGSSLROOTCERT=$RUNNER_TEMP/supabase-ca.crt" >> "$RUNNER_TEMP/pgenv"
    echo "TLS: verify-full against SUPABASE_SSL_ROOT_CERT"
  else
    [ "$major" -ge 16 ] || fail "psql $major cannot use the system CA list; set SUPABASE_SSL_ROOT_CERT"
    echo "PGSSLROOTCERT=system" >> "$RUNNER_TEMP/pgenv"
    echo "TLS: verify-full against the system CA list"
  fi
  ;;
*) fail "usage: db-guard.sh files|connection" ;;
esac
