#!/usr/bin/env bash
set -euo pipefail

repo_root=$(git rev-parse --show-toplevel)
cd "$repo_root"
source "$repo_root/tools/demo-period.sh"

database_url=${DATABASE_URL:-postgresql://tide:tide_dev_password@127.0.0.1:5432/tide}
if [[ ! "$database_url" =~ ^postgres(ql)?://tide:[^@]+@(127\.0\.0\.1|localhost):(5432|15432)/tide([?].*)?$ ]]; then
  echo 'demo_reset: refusing to reset a non-local tide database' >&2
  echo 'demo_reset: use DATABASE_URL=postgresql://tide:<password>@127.0.0.1:5432/tide (or the worktree port 15432)' >&2
  exit 1
fi
runtime_database_url=${TIDE_RUNTIME_DATABASE_URL:-postgresql://tide_runtime:tide_runtime_password@127.0.0.1:5432/tide}
if [[ ! "$runtime_database_url" =~ ^postgres(ql)?://tide_runtime:[^@]+@(127\.0\.0\.1|localhost):(5432|15432)/tide([?].*)?$ ]]; then
  echo 'demo_reset: refusing a non-local runtime database URL' >&2
  echo 'demo_reset: use TIDE_RUNTIME_DATABASE_URL=postgresql://tide_runtime:<password>@127.0.0.1:5432/tide (or the worktree port 15432)' >&2
  exit 1
fi

api_port=${DEMO_API_PORT:-3117}
api_url="http://127.0.0.1:${api_port}"
api_log=$(mktemp)
response_file=$(mktemp)
seed_contract_file=$(mktemp)
request_file=$(mktemp)
debt_response_file=$(mktemp)
debt_request_file=$(mktemp)
derived_response_file=$(mktemp)
derived_debt_response_file=$(mktemp)
register_response_file=$(mktemp)
register_request_file=$(mktemp)
api_pid=''

cleanup() {
  if [[ -n "$api_pid" ]] && kill -0 "$api_pid" 2>/dev/null; then
    kill "$api_pid" 2>/dev/null || true
    wait "$api_pid" 2>/dev/null || true
  fi
  rm -f "$api_log" "$response_file" "$seed_contract_file" "$request_file" "$debt_response_file" "$debt_request_file" "$derived_response_file" "$derived_debt_response_file" "$register_response_file" "$register_request_file"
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
  "$WORKBOOK_DIRECTORY/seed-authored-cashflow-v1.json" \
  "$WORKBOOK_DIRECTORY/seed-workbook-cashflow-v2.json" \
  "$WORKBOOK_DIRECTORY/seed-authored-cashflow-v2.json" \
  "$WORKBOOK_DIRECTORY/seed-workbook-debt-plan-v1.json" \
  "$WORKBOOK_DIRECTORY/seed-authored-debt-plan-v1.json" \
  "$WORKBOOK_DIRECTORY/seed-workbook-objective-register-v1.json" \
  "$WORKBOOK_DIRECTORY/seed-authored-objective-register-v1.json" \
  "$WORKBOOK_DIRECTORY/seed-workbook-objective-register-v2.json" \
  "$WORKBOOK_DIRECTORY/seed-authored-objective-register-v2.json"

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

calendar_end=$(cd "$repo_root/packages/db" && node - <<'NODE'
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
(async () => {
  try {
    const { rows: [row] } = await pool.query(
      "SELECT max(cal_date)::text AS calendar_end FROM working_calendar WHERE tenant_id = (SELECT tenant_id FROM tenant WHERE code = 'DEMO')",
    );
    if (!row?.calendar_end) throw new Error('working_calendar has no DEMO rows');
    process.stdout.write(row.calendar_end);
  } finally {
    await pool.end();
  }
})().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
NODE
)
if ! demo_period_code=$(DEMO_CALENDAR_END="$calendar_end" demo_period_code_for_today 2>&1); then
  echo "demo_reset: FAIL — ${demo_period_code}" >&2
  echo 'demo_reset: Sửa — mở rộng working_calendar bằng các ngày thực tế của năm 2027 rồi chạy lại.' >&2
  exit 1
fi
export DEMO_PERIOD_CODE="$demo_period_code"
echo "demo_reset: demonstration period derived from today: ${demo_period_code} (calendar ends ${calendar_end})"
echo 'demo_reset: loading March and the derived opening balances through the controlled loader'
pnpm -F api load:demo-opening-balances

echo 'demo_reset: provisioning the least-privileged local API role'
OWNER_DATABASE_URL="$database_url" RUNTIME_DATABASE_URL="$runtime_database_url" pnpm -F @tide/db exec node - <<'NODE'
const { Pool } = require('pg');

const ownerUrl = process.env.OWNER_DATABASE_URL;
const runtimeUrl = new URL(process.env.RUNTIME_DATABASE_URL);
if (runtimeUrl.username !== 'tide_runtime') throw new Error('runtime role must be tide_runtime');
const password = decodeURIComponent(runtimeUrl.password).replaceAll("'", "''");
const pool = new Pool({ connectionString: ownerUrl });
(async () => {
  try {
    await pool.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tide_runtime') THEN
        CREATE ROLE tide_runtime LOGIN;
      END IF;
    END $$`);
    await pool.query(`ALTER ROLE tide_runtime LOGIN PASSWORD '${password}'`);
    await pool.query('GRANT tide_app TO tide_runtime');
  } finally {
    await pool.end();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
NODE
export DATABASE_URL="$runtime_database_url"

echo 'demo_reset: constructing pg-boss as the schema owner and granting the runtime role'
DATABASE_URL="$database_url" PGBOSS_RUNTIME_ROLE=tide_runtime node "$repo_root/tools/provision-pgboss.mjs"

echo 'demo_reset: reading the seeded contract for the public issuance request'
pnpm -F @tide/db exec node >"$seed_contract_file" <<'NODE'
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

(async () => {
  try {
    const { rows: [tenant] } = await pool.query(
      "SELECT tenant_id FROM tenant WHERE code = 'DEMO'",
    );
    if (!tenant) throw new Error('seed contract has no DEMO tenant');

    const { rows: entities } = await pool.query(
      `SELECT entity_id, code
         FROM entity
        WHERE tenant_id = $1
          AND code IN ('UNIT_A', 'UNIT_B', 'UNIT_C', 'PARENT')
        ORDER BY code`,
      [tenant.tenant_id],
    );
    if (entities.length !== 4) throw new Error('seed contract does not contain four demo entities');

    const demonstrationPeriodCode = process.env.DEMO_PERIOD_CODE;
    if (!demonstrationPeriodCode) throw new Error('DEMO_PERIOD_CODE is missing');
    const { rows: periods } = await pool.query(
      `SELECT period_id, code
         FROM period
        WHERE tenant_id = $1
          AND code = ANY($2::text[])
        ORDER BY start_date, period_id`,
      [tenant.tenant_id, ['2026-03', demonstrationPeriodCode]],
    );
    const { rows: [yearPeriod] } = await pool.query(
      `SELECT period_id, code
         FROM period
        WHERE tenant_id = $1
          AND grain = 'YEAR'
          AND code = '2026'`,
      [tenant.tenant_id],
    );
    const { rows: [cashflowTemplateVersion] } = await pool.query(
      `SELECT tv.tv_id
         FROM template_version tv
         JOIN template t ON t.template_id = tv.template_id
                       AND t.tenant_id = tv.tenant_id
        WHERE tv.tenant_id = $1
          AND t.code = 'CASHFLOW_DEMO'
          AND tv.version_no = 1`,
      [tenant.tenant_id],
    );
    const { rows: [debtTemplateVersion] } = await pool.query(
      `SELECT tv.tv_id
         FROM template_version tv
         JOIN template t ON t.template_id = tv.template_id
                       AND t.tenant_id = tv.tenant_id
        WHERE tv.tenant_id = $1
          AND t.code = 'DEBT_PLAN'
          AND tv.version_no = 1`,
      [tenant.tenant_id],
    );
    const { rows: [objectiveRegisterTemplateVersion] } = await pool.query(
      `SELECT tv.tv_id
         FROM template_version tv
         JOIN template t ON t.template_id = tv.template_id
                       AND t.tenant_id = tv.tenant_id
        WHERE tv.tenant_id = $1
          AND t.code = 'OBJECTIVE_REGISTER'
          AND tv.version_no = 1`,
      [tenant.tenant_id],
    );
    const { rows: [scenario] } = await pool.query(
      "SELECT scenario_id FROM scenario WHERE tenant_id = $1 AND code = 'PLAN'",
      [tenant.tenant_id],
    );
    const { rows: [hierarchy] } = await pool.query(
      "SELECT hv_id FROM hierarchy_version WHERE tenant_id = $1 AND code = 'DEMO_2026'",
      [tenant.tenant_id],
    );
    if (periods.length !== 2 || !yearPeriod || !cashflowTemplateVersion || !debtTemplateVersion || !objectiveRegisterTemplateVersion || !scenario || !hierarchy) {
      throw new Error('seed contract is missing the issued period or reference rows');
    }

    process.stdout.write(JSON.stringify({
      tenantId: tenant.tenant_id,
      periods: periods.map(({ period_id: periodId, code }) => ({ periodId, code })),
      yearPeriod: { periodId: yearPeriod.period_id, code: yearPeriod.code },
      templateVersions: {
        CASHFLOW_DEMO: cashflowTemplateVersion.tv_id,
        DEBT_PLAN: debtTemplateVersion.tv_id,
        OBJECTIVE_REGISTER: objectiveRegisterTemplateVersion.tv_id,
      },
      scenarioId: scenario.scenario_id,
      hierarchyVersionId: hierarchy.hv_id,
      entities: entities.map(({ entity_id: entityId, code }) => ({ entityId, code })),
    }) + '\n');
  } finally {
    await pool.end();
  }
})().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
NODE

node - "$seed_contract_file" >"$request_file" <<'NODE'
const fs = require('node:fs');
const contract = JSON.parse(fs.readFileSync(process.argv[2], 'utf8').trim().split(/\r?\n/).filter(Boolean).at(-1));
process.stdout.write(JSON.stringify({
  tvId: contract.templateVersions.CASHFLOW_DEMO,
  periodId: contract.periods[0].periodId,
  scenarioId: contract.scenarioId,
  hvId: contract.hierarchyVersionId,
}));
NODE

node - "$seed_contract_file" >"$debt_request_file" <<'NODE'
const fs = require('node:fs');
const contract = JSON.parse(fs.readFileSync(process.argv[2], 'utf8').trim().split(/\r?\n/).filter(Boolean).at(-1));
process.stdout.write(JSON.stringify({
  tvId: contract.templateVersions.DEBT_PLAN,
  periodId: contract.periods[0].periodId,
  scenarioId: contract.scenarioId,
  hvId: contract.hierarchyVersionId,
}));
NODE

node - "$seed_contract_file" >"$register_request_file" <<'NODE'
const fs = require('node:fs');
const contract = JSON.parse(fs.readFileSync(process.argv[2], 'utf8').trim().split(/\r?\n/).filter(Boolean).at(-1));
process.stdout.write(JSON.stringify({
  tvId: contract.templateVersions.OBJECTIVE_REGISTER,
  periodId: contract.yearPeriod.periodId,
  scenarioId: contract.scenarioId,
  hvId: contract.hierarchyVersionId,
}));
NODE

tenant_id=$(node - "$seed_contract_file" <<'NODE'
const fs = require('node:fs');
const contract = JSON.parse(fs.readFileSync(process.argv[2], 'utf8').trim().split(/\r?\n/).filter(Boolean).at(-1));
process.stdout.write(contract.tenantId);
NODE
)
parent_entity_id=$(node - "$seed_contract_file" <<'NODE'
const fs = require('node:fs');
const contract = JSON.parse(fs.readFileSync(process.argv[2], 'utf8').trim().split(/\r?\n/).filter(Boolean).at(-1));
const parent = contract.entities.find(({ code }) => code === 'PARENT');
if (!parent) process.exit(1);
process.stdout.write(parent.entityId);
NODE
)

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
  --header "x-tide-dev-tenant: ${tenant_id}" \
  --header 'x-tide-dev-user: demo-reset' \
  --header "x-tide-dev-entity: ${parent_entity_id}" \
  --header 'x-tide-dev-role: PARENT_APPROVER' \
  --data-binary "@${request_file}")

if [[ "$status" != 201 ]]; then
  cat "$response_file" >&2
  echo "demo_reset: issuance returned HTTP ${status}, expected 201" >&2
  exit 1
fi

debt_status=$(curl --silent --show-error \
  --output "$debt_response_file" \
  --write-out '%{http_code}' \
  --request POST "$api_url/issuances" \
  --header 'Accept: application/json' \
  --header 'Content-Type: application/json' \
  --header "x-tide-dev-tenant: ${tenant_id}" \
  --header 'x-tide-dev-user: demo-reset' \
  --header "x-tide-dev-entity: ${parent_entity_id}" \
  --header 'x-tide-dev-role: PARENT_APPROVER' \
  --data-binary "@${debt_request_file}")

if [[ "$debt_status" != 201 ]]; then
  cat "$debt_response_file" >&2
  echo "demo_reset: debt issuance returned HTTP ${debt_status}, expected 201" >&2
  exit 1
fi

node - "$seed_contract_file" >"$request_file" <<'NODE'
const fs = require('node:fs');
const contract = JSON.parse(fs.readFileSync(process.argv[2], 'utf8').trim().split(/\r?\n/).filter(Boolean).at(-1));
process.stdout.write(JSON.stringify({
  tvId: contract.templateVersions.CASHFLOW_DEMO,
  periodId: contract.periods[1].periodId,
  scenarioId: contract.scenarioId,
  hvId: contract.hierarchyVersionId,
}));
NODE

node - "$seed_contract_file" >"$debt_request_file" <<'NODE'
const fs = require('node:fs');
const contract = JSON.parse(fs.readFileSync(process.argv[2], 'utf8').trim().split(/\r?\n/).filter(Boolean).at(-1));
process.stdout.write(JSON.stringify({
  tvId: contract.templateVersions.DEBT_PLAN,
  periodId: contract.periods[1].periodId,
  scenarioId: contract.scenarioId,
  hvId: contract.hierarchyVersionId,
}));
NODE

status=$(curl --silent --show-error --output "$derived_response_file" --write-out '%{http_code}' --request POST "$api_url/issuances" --header 'Accept: application/json' --header 'Content-Type: application/json' --header "x-tide-dev-tenant: ${tenant_id}" --header 'x-tide-dev-user: demo-reset' --header "x-tide-dev-entity: ${parent_entity_id}" --header 'x-tide-dev-role: PARENT_APPROVER' --data-binary "@${request_file}")

if [[ "$status" != 201 ]]; then
  cat "$derived_response_file" >&2
  echo "demo_reset: derived cashflow issuance returned HTTP ${status}, expected 201" >&2
  exit 1
fi

debt_status=$(curl --silent --show-error --output "$derived_debt_response_file" --write-out '%{http_code}' --request POST "$api_url/issuances" --header 'Accept: application/json' --header 'Content-Type: application/json' --header "x-tide-dev-tenant: ${tenant_id}" --header 'x-tide-dev-user: demo-reset' --header "x-tide-dev-entity: ${parent_entity_id}" --header 'x-tide-dev-role: PARENT_APPROVER' --data-binary "@${debt_request_file}")

if [[ "$debt_status" != 201 ]]; then
  cat "$derived_debt_response_file" >&2
  echo "demo_reset: derived debt issuance returned HTTP ${debt_status}, expected 201" >&2
  exit 1
fi

register_status=$(curl --silent --show-error --output "$register_response_file" --write-out '%{http_code}' --request POST "$api_url/issuances" --header 'Accept: application/json' --header 'Content-Type: application/json' --header "x-tide-dev-tenant: ${tenant_id}" --header 'x-tide-dev-user: demo-reset' --header "x-tide-dev-entity: ${parent_entity_id}" --header 'x-tide-dev-role: PARENT_APPROVER' --data-binary "@${register_request_file}")

if [[ "$register_status" != 201 ]]; then
  cat "$register_response_file" >&2
  echo "demo_reset: objective register YEAR issuance returned HTTP ${register_status}, expected 201" >&2
  exit 1
fi

node - "$response_file" "$debt_response_file" "$derived_response_file" "$derived_debt_response_file" "$register_response_file" "$seed_contract_file" <<'NODE'
const fs = require('node:fs');
const cashflow = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const debt = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const derivedCashflow = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
const derivedDebt = JSON.parse(fs.readFileSync(process.argv[5], 'utf8'));
const register = JSON.parse(fs.readFileSync(process.argv[6], 'utf8'));
const contract = JSON.parse(fs.readFileSync(process.argv[7], 'utf8').trim().split(/\r?\n/).filter(Boolean).at(-1));
const expectedUnitIds = contract.entities.map(({ entityId }) => entityId).sort();
const parentEntityId = contract.entities.find(({ code }) => code === 'PARENT')?.entityId;
const expectedIds = [
  ...expectedUnitIds.map((entityId) => `UNIT:${entityId}`),
  `CONSOLIDATED:${parentEntityId}`,
].sort();
function validate(payload, templateCode, period) {
  const issued = payload.issued ?? [];
  const actualUnitIds = issued.filter((row) => row.kind === 'UNIT').map((row) => row.entityId).sort();
  const consolidated = issued.filter((row) => row.kind === 'CONSOLIDATED');
  const actualIds = issued.map((row) => `${row.kind}:${row.entityId}`).sort();
  if (
    issued.length !== 5
    || (payload.skipped ?? []).length !== 0
    || JSON.stringify(actualUnitIds) !== JSON.stringify(expectedUnitIds)
    || consolidated.length !== 1
    || consolidated[0].entityId !== parentEntityId
    || issued.some((row) => row.state !== 'DRAFT')
    || JSON.stringify(actualIds) !== JSON.stringify(expectedIds)
  ) {
    throw new Error(`unexpected ${templateCode} issuance shape: ${JSON.stringify(payload)}`);
  }
  return issued.map(({ entityId, kind, state }) => ({
    entityId,
    kind,
    state,
    templateCode,
    periodId: period.periodId,
    periodCode: period.code,
  }));
}
const issuedRows = [
  ...validate(cashflow, 'CASHFLOW_DEMO', contract.periods[0]),
  ...validate(debt, 'DEBT_PLAN', contract.periods[0]),
  ...validate(derivedCashflow, 'CASHFLOW_DEMO', contract.periods[1]),
  ...validate(derivedDebt, 'DEBT_PLAN', contract.periods[1]),
  ...validate(register, 'OBJECTIVE_REGISTER', contract.yearPeriod),
];
process.stdout.write(JSON.stringify({
  event: 'demo_reset_complete',
  periods: contract.periods,
  yearPeriod: contract.yearPeriod,
  expectedEntities: contract.entities,
  issuedRows,
  issued: issuedRows.length,
  skipped: 0,
}) + '\n');
NODE
