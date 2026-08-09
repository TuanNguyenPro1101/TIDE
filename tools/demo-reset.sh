#!/usr/bin/env bash
set -euo pipefail

repo_root=$(git rev-parse --show-toplevel)
cd "$repo_root"

database_url=${DATABASE_URL:-postgresql://tide:tide_dev_password@127.0.0.1:5432/tide}
if [[ ! "$database_url" =~ ^postgres(ql)?://tide:[^@]+@(127\.0\.0\.1|localhost):5432/tide([?].*)?$ ]]; then
  echo 'demo_reset: refusing to reset a non-local tide database' >&2
  echo 'demo_reset: use DATABASE_URL=postgresql://tide:<password>@127.0.0.1:5432/tide' >&2
  exit 1
fi

api_port=${DEMO_API_PORT:-3117}
api_url="http://127.0.0.1:${api_port}"
api_log=$(mktemp)
response_file=$(mktemp)
api_pid=''

cleanup() {
  if [[ -n "$api_pid" ]] && kill -0 "$api_pid" 2>/dev/null; then
    kill "$api_pid" 2>/dev/null || true
    wait "$api_pid" 2>/dev/null || true
  fi
  rm -f "$api_log" "$response_file"
}
trap cleanup EXIT INT TERM

export DATABASE_URL="$database_url"
export NODE_ENV=development
export PORT="$api_port"
export KEYCLOAK_ISSUER_URL=${KEYCLOAK_ISSUER_URL:-http://localhost:8081/realms/tide}
export KEYCLOAK_AUDIENCE=${KEYCLOAK_AUDIENCE:-tide-api}
export WORKBOOK_STORAGE_DRIVER=filesystem
export WORKBOOK_DIRECTORY="$repo_root/var/workbooks"
export EXPORT_STORAGE_DRIVER=filesystem
export EXPORT_DIRECTORY="$repo_root/var/exports"

mkdir -p "$WORKBOOK_DIRECTORY" "$EXPORT_DIRECTORY"

# The database reset removes the rows that reference these immutable demo
# objects. Remove only the two fixed demo files so publish:demo can recreate
# them; arbitrary author workbooks are not touched.
rm -f "$WORKBOOK_DIRECTORY/seed-workbook-cashflow-v1.json" \
  "$WORKBOOK_DIRECTORY/seed-authored-cashflow-v1.json"

echo 'demo_reset: dropping the guarded local demo schema'
pnpm -F @tide/db exec node -e '
const { Pool } = require("pg");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
(async () => {
  try {
    await pool.query("DROP SCHEMA public CASCADE");
    await pool.query("CREATE SCHEMA public");
  } finally {
    await pool.end();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
'
echo 'demo_reset: applying migrations'
pnpm -F @tide/db migrate
echo 'demo_reset: seeding reference data'
pnpm -F @tide/db seed
echo 'demo_reset: publishing the demo template'
pnpm -F api publish:demo
echo 'demo_reset: loading March opening balances through the controlled loader'
pnpm -F api load:demo-opening-balances

echo "demo_reset: starting temporary development API on ${api_url}"
PORT="$api_port" pnpm -F api start:dev >"$api_log" 2>&1 &
api_pid=$!

ready=0
for _attempt in $(seq 1 60); do
  if curl --silent --show-error --fail "$api_url/healthz" >/dev/null 2>&1; then
    ready=1
    break
  fi
  if ! kill -0 "$api_pid" 2>/dev/null; then
    cat "$api_log" >&2
    echo 'demo_reset: temporary API exited before becoming healthy' >&2
    exit 1
  fi
  sleep 0.5
done
if [[ "$ready" != 1 ]]; then
  cat "$api_log" >&2
  echo 'demo_reset: temporary API did not become healthy within 30 seconds' >&2
  exit 1
fi

status=$(curl --silent --show-error \
  --output "$response_file" \
  --write-out '%{http_code}' \
  --request POST "$api_url/issuances" \
  --header 'Accept: application/json' \
  --header 'Content-Type: application/json' \
  --header 'x-tide-dev-tenant: 00000000-0000-4000-8000-000000000001' \
  --header 'x-tide-dev-user: demo-reset' \
  --header 'x-tide-dev-entity: 00000000-0000-4000-8000-000000000101' \
  --header 'x-tide-dev-role: PARENT_APPROVER' \
  --data '{"tvId":"00000000-0000-4000-8000-000000000802","periodId":"00000000-0000-4000-8000-000000000323","scenarioId":"00000000-0000-4000-8000-000000000601","hvId":"00000000-0000-4000-8000-000000000201"}')

if [[ "$status" != 201 ]]; then
  cat "$response_file" >&2
  echo "demo_reset: issuance returned HTTP ${status}, expected 201" >&2
  exit 1
fi

node - "$response_file" <<'NODE'
const fs = require('node:fs');
const file = process.argv[2];
const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
const unitCount = payload.issued?.filter((row) => row.kind === 'UNIT').length ?? -1;
const consolidatedCount = payload.issued?.filter((row) => row.kind === 'CONSOLIDATED').length ?? -1;
if (unitCount !== 4 || consolidatedCount !== 1 || payload.skipped?.length !== 0) {
  throw new Error(`unexpected issuance shape: ${JSON.stringify(payload)}`);
}
process.stdout.write(JSON.stringify({
  event: 'demo_reset_complete',
  period: '2026-03',
  units: ['UNIT_A', 'UNIT_B', 'UNIT_C', 'PARENT'],
  states: { UNIT: 'DRAFT', CONSOLIDATED: 'DRAFT' },
  issued: payload.issued.length,
}) + '\n');
NODE
