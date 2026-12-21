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
import os, re, sys
from urllib.parse import urlsplit, unquote
# What libpq accepts as-is inside user and password: letters, digits, - . _ ~ ! * ' ( ) and %XX escapes.
# Everything else (@ : / ? # % [ ] space …) must be percent-encoded, or the string is split wrongly.
ENCODED = re.compile(r"^(?:[A-Za-z0-9\-._~!*'()]|%[0-9A-Fa-f]{2})+$")
def fail(msg):
    print("::error::" + msg); sys.exit(1)
try:
    u = urlsplit(os.environ["SUPABASE_DB_URL"])
    host = (u.hostname or "").lower()
    port = u.port
except Exception:
    fail("SUPABASE_DB_URL is not a valid connection URI. If your password has special characters, percent-encode it (docs/connect-supabase.md, Step 4). Value not shown.")
if u.scheme not in ("postgres", "postgresql"):
    fail("SUPABASE_DB_URL must start with postgresql:// (value not shown).")
if "," in u.netloc:
    fail("SUPABASE_DB_URL must name exactly one host (value not shown).")
if not (host.endswith(".supabase.com") or host.endswith(".supabase.co")):
    fail("SUPABASE_DB_URL must point to a *.supabase.com or *.supabase.co host (value not shown).")
if u.query or u.fragment:
    fail("SUPABASE_DB_URL contains ? or #. Options are not allowed (they could weaken TLS); if your password contains ? or #, percent-encode it (docs/connect-supabase.md, Step 4).")
if not u.username or not u.password:
    fail("SUPABASE_DB_URL has no user or password (value not shown).")
if "@" in u.netloc.rpartition("@")[0] or not ENCODED.match(u.username) or not ENCODED.match(u.password):
    fail("The password (or user) in SUPABASE_DB_URL has characters that are not percent-encoded. Encode the password as described in docs/connect-supabase.md, Step 4 (value not shown).")
if not unquote(u.password):
    fail("SUPABASE_DB_URL has an empty password (value not shown).")
print(f"connection string ok: host {host}, port {port or 5432}")
PY
  {
    echo "PGSSLMODE=verify-full"
    echo "PGCONNECT_TIMEOUT=20"
    echo "PGAPPNAME=dayflow-migration"
  } > "$RUNNER_TEMP/pgenv"
  # Supabase's pooler presents a certificate signed by Supabase's own root CA (not a public CA), so the
  # system CA list cannot verify it. The repository carries that public root certificate, pinned here by
  # its SHA-256 fingerprint; SUPABASE_SSL_ROOT_CERT (optional) overrides it.
  CA_SHA256="80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA"
  CA_FILE="$PWD/supabase/certs/supabase-root-2021-ca.crt"
  if [ -n "${SUPABASE_SSL_ROOT_CERT:-}" ]; then
    printf '%s\n' "$SUPABASE_SSL_ROOT_CERT" > "$RUNNER_TEMP/supabase-ca.crt"
    grep -q -- '-----BEGIN CERTIFICATE-----' "$RUNNER_TEMP/supabase-ca.crt" || fail "SUPABASE_SSL_ROOT_CERT is not a PEM certificate"
    openssl x509 -in "$RUNNER_TEMP/supabase-ca.crt" -noout 2>/dev/null \
      || fail "SUPABASE_SSL_ROOT_CERT cannot be read as a certificate (text missing or line breaks lost). Delete the variable to use the certificate in the repository."
    echo "PGSSLROOTCERT=$RUNNER_TEMP/supabase-ca.crt" >> "$RUNNER_TEMP/pgenv"
    echo "TLS: verify-full against SUPABASE_SSL_ROOT_CERT"
  else
    fp=$(openssl x509 -in "$CA_FILE" -noout -fingerprint -sha256 2>/dev/null | cut -d= -f2)
    [ "$fp" = "$CA_SHA256" ] || fail "supabase/certs/supabase-root-2021-ca.crt does not match the pinned Supabase Root 2021 CA fingerprint"
    echo "PGSSLROOTCERT=$CA_FILE" >> "$RUNNER_TEMP/pgenv"
    echo "TLS: verify-full against Supabase Root 2021 CA (repository copy, SHA-256 80:70:25:AD...72:E6:CA:FA)"
  fi
  ;;
*) fail "usage: db-guard.sh files|connection" ;;
esac
