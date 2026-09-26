#!/usr/bin/env bash
set -Eeuo pipefail

repo_root=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
cd "$repo_root"
source "$repo_root/tools/demo-period.sh"

checkout_revision="$(git rev-parse --short HEAD 2>/dev/null || printf 'unknown')"
if [[ -z "${TIDE_REVISION:-}" ]]; then
  TIDE_REVISION="$checkout_revision"
fi
export TIDE_REVISION

compose=(docker compose --project-directory "$repo_root")
wait_seconds=${DEMO_UP_WAIT_SECONDS:-180}
contract_file="$repo_root/.demo-up-reset-contract.json"
migrations_database_url="postgresql://tide:${POSTGRES_PASSWORD:-tide_dev_password}@postgres:5432/tide"

fail_with_repair() {
  local message=$1
  local repair=$2
  echo "TIDE demo-up: FAIL — ${message}" >&2
  echo "Sửa: ${repair}" >&2
  exit 1
}

require_command() {
  local command=$1
  command -v "$command" >/dev/null 2>&1 || fail_with_repair \
    "thiếu command ${command}" \
    "cài ${command}, rồi chạy lại ./tools/demo-up.sh"
}

for command in docker curl; do
  require_command "$command"
done

if ! docker compose version >/dev/null 2>&1; then
  fail_with_repair \
    'docker compose không khả dụng' \
    'cài Docker Compose v2, rồi chạy lại ./tools/demo-up.sh'
fi
if ! docker info >/dev/null 2>&1; then
  fail_with_repair \
    'Docker daemon không reachable' \
    'mở Docker Desktop hoặc khởi động Docker daemon, rồi chạy lại ./tools/demo-up.sh'
fi

container_id() {
  # `-a`, because a one-shot job disappears from `ps -q` the moment it exits —
  # and exiting is exactly what `object-store-buckets` does on success. Without
  # this the wait polls an empty id until it times out and reports a healthy
  # bootstrap as a failure.
  "${compose[@]}" ps -aq "$1" 2>/dev/null || true
}

container_state() {
  docker inspect --format '{{.State.Status}}' "$1" 2>/dev/null || true
}

container_health() {
  docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$1" 2>/dev/null || true
}

wait_for_container() {
  local service=$1
  local repair=$2
  local deadline=$((SECONDS + wait_seconds))
  local id state health

  while (( SECONDS < deadline )); do
    id=$(container_id "$service")
    if [[ -n "$id" ]]; then
      state=$(container_state "$id")
      health=$(container_health "$id")
      if [[ "$state" == 'exited' || "$state" == 'dead' ]]; then
        fail_with_repair "service ${service} đã dừng (${state})" "$repair"
      fi
      if [[ "$health" == 'healthy' ]]; then
        echo "TIDE demo-up: ${service} healthy"
        return 0
      fi
    fi
    sleep 2
  done

  fail_with_repair \
    "service ${service} không healthy trong ${wait_seconds} giây" \
    "$repair"
}

wait_for_completed_job() {
  local service=$1
  local repair=$2
  local deadline=$((SECONDS + wait_seconds))
  local id state exit_code

  while (( SECONDS < deadline )); do
    id=$(container_id "$service")
    if [[ -n "$id" ]]; then
      state=$(container_state "$id")
      if [[ "$state" == 'exited' ]]; then
        exit_code=$(docker inspect --format '{{.State.ExitCode}}' "$id" 2>/dev/null || true)
        if [[ "$exit_code" == '0' ]]; then
          echo "TIDE demo-up: ${service} completed"
          return 0
        fi
        fail_with_repair "service ${service} kết thúc với exit ${exit_code}" "$repair"
      fi
    fi
    sleep 2
  done

  fail_with_repair \
    "service ${service} không hoàn tất trong ${wait_seconds} giây" \
    "$repair"
}

wait_for_http() {
  local label=$1
  local url=$2
  local repair=$3
  local deadline=$((SECONDS + wait_seconds))
  local attempt=0
  local status='000'

  while (( SECONDS < deadline )); do
    attempt=$((attempt + 1))
    if status="$(curl --silent --show-error \
      --connect-timeout 2 --max-time 5 \
      --output /dev/null --write-out '%{http_code}' "$url" 2>/dev/null)"; then
      if [[ "$status" == '200' ]]; then
      echo "TIDE demo-up: ${label} ready"
      return 0
      fi
    else
      status='000'
    fi
    sleep 2
  done

  fail_with_repair "${label} không trả lời tại ${url} (HTTP ${status}, ${attempt} polls)" "$repair"
}

wait_for_keycloak_oidc() {
  local issuer='http://keycloak.localhost:8081/realms/tide'
  local url="${issuer}/.well-known/openid-configuration"
  local deadline=$((SECONDS + wait_seconds))
  local body_file compact status='000' attempt=0
  body_file="$(mktemp)"

  while (( SECONDS < deadline )); do
    attempt=$((attempt + 1))
    if status="$(curl --silent --show-error \
      --retry 3 --retry-all-errors --retry-delay 1 \
      --connect-timeout 2 --max-time 10 \
      --output "$body_file" --write-out '%{http_code}' "$url" 2>/dev/null)"; then
      :
    else
      status='000'
    fi
    body="$(cat "$body_file")"
    compact=$(printf '%s' "$body" | tr -d '[:space:]')
    if [[ "$compact" == *"\"issuer\":\"${issuer}\""* ]]; then
      rm -f "$body_file"
      echo "TIDE demo-up: Keycloak OIDC issuer ready (${issuer})"
      return 0
    fi
    sleep 2
  done

  rm -f "$body_file"
  fail_with_repair \
    "Keycloak không phục vụ OIDC issuer canonical trong thời hạn chờ (HTTP ${status}, ${attempt} polls)" \
    'docker compose restart keycloak; ./tools/demo-up.sh'
}

run_step() {
  local label=$1
  local repair=$2
  shift 2
  if ! "$@"; then
    fail_with_repair "$label thất bại" "$repair"
  fi
}

# This mode is a fast, deterministic negative fixture for the bounded wait.
# It intentionally does not start Compose or touch a database.
if [[ "${DEMO_UP_TEST_MODE:-}" == 'missing-service' ]]; then
  test_service=${DEMO_UP_TEST_SERVICE:-keycloak}
  test_wait=${DEMO_UP_TEST_TIMEOUT_SECONDS:-1}
  wait_seconds=$test_wait
  wait_for_container "$test_service" \
    "docker compose up -d --build ${test_service}"
  exit 0
fi

# Stop only the application services before rebuilding the database. The
# database and Keycloak services stay up, so the reset still exercises the
# same Compose network and the bootstrap happens inside the API image.
"${compose[@]}" stop api web >/dev/null 2>&1 || true

run_step \
  'Compose dependency startup' \
  'docker compose up -d --build postgres keycloak object-store object-store-buckets' \
  "${compose[@]}" up -d --build postgres keycloak object-store object-store-buckets

wait_for_container postgres \
  'docker compose up -d --build postgres'
wait_for_container keycloak \
  'docker compose up -d --build keycloak'
wait_for_keycloak_oidc
wait_for_container object-store \
  'docker compose up -d --build object-store'
# The Compose healthcheck above is an unauthenticated TCP liveness check only
# (whatever the image has); object-store-buckets waits on a signed S3 request
# of its own before it creates anything, so its own completion is the signed
# wait this step needs.
wait_for_completed_job object-store-buckets \
  'docker compose up -d --build object-store object-store-buckets'

run_step \
  'API image build' \
  'docker compose build api' \
  "${compose[@]}" build api

if reset_output=$("${compose[@]}" exec -T postgres \
  psql -U tide -d tide -v ON_ERROR_STOP=1 \
  -c 'DROP SCHEMA public CASCADE' \
  -c 'CREATE SCHEMA public' 2>&1); then
  :
else
  printf '%s\n' "$reset_output" >&2
  fail_with_repair \
    'xoá schema demo thất bại' \
    'kiểm tra postgres healthy rồi chạy lại ./tools/demo-up.sh'
fi
echo 'TIDE demo-up: local public schema reset'

# The demo reset recreates the two fixed immutable workbook objects just as
# tools/demo-reset.sh does for its filesystem store. This is limited to the
# demo ids; author workbooks in the durable bucket are never touched. No `mc`
# for the new server (BRIEF-OS1) — the API image already carries the `minio`
# SDK, so this uses it directly instead.
if reset_object_output=$("${compose[@]}" run --rm --no-deps -T \
  -e "OBJECT_STORE_ACCESS_KEY=${OBJECT_STORE_ACCESS_KEY:-tide-object-store}" \
  -e "OBJECT_STORE_SECRET_KEY=${OBJECT_STORE_SECRET_KEY:-tide_object_store_password}" \
  api node - 2>&1 <<'NODE'
const { Client } = require('/app/node_modules/minio');
const client = new Client({
  endPoint: 'object-store',
  port: 9000,
  useSSL: false,
  accessKey: process.env.OBJECT_STORE_ACCESS_KEY,
  secretKey: process.env.OBJECT_STORE_SECRET_KEY,
  region: 'us-east-1',
});
const seedIds = [
  'seed-workbook-cashflow-v1.json',
  'seed-authored-cashflow-v1.json',
  'seed-workbook-cashflow-v2.json',
  'seed-authored-cashflow-v2.json',
  'seed-workbook-debt-plan-v1.json',
  'seed-authored-debt-plan-v1.json',
  'seed-workbook-objective-register-v1.json',
  'seed-authored-objective-register-v1.json',
  'seed-workbook-objective-register-v2.json',
  'seed-authored-objective-register-v2.json',
];
void (async () => {
  for (const objectName of seedIds) {
    await client.removeObject('tide-workbooks', objectName).catch(() => undefined);
  }
})();
NODE
); then
  :
else
  printf '%s\n' "$reset_object_output" >&2
  fail_with_repair \
    'demo workbook object reset thất bại' \
    'docker compose logs --tail=80 object-store; ./tools/demo-up.sh'
fi

run_step \
  'database migrations' \
  'docker compose logs --tail=80 postgres; ./tools/demo-up.sh' \
  "${compose[@]}" run --rm --no-deps -T -e "DATABASE_URL=${migrations_database_url}" api node /app/node_modules/@tide/db/dist/cli.js
run_step \
  'reference seed' \
  'docker compose logs --tail=80 api; ./tools/demo-up.sh' \
  "${compose[@]}" run --rm --no-deps -T -e "DATABASE_URL=${migrations_database_url}" api node /app/node_modules/@tide/db/dist/seed.js
run_step \
  'demo template publish' \
  'docker compose logs --tail=80 api; ./tools/demo-up.sh' \
  "${compose[@]}" run --rm --no-deps -T -e "DATABASE_URL=${migrations_database_url}" api node /app/dist/publish-demo.js

run_step \
  'runtime role and pg-boss provisioning' \
  'docker compose logs --tail=80 database-provision; ./tools/demo-up.sh' \
  "${compose[@]}" up --build database-provision

if ! calendar_end=$("${compose[@]}" exec -T postgres psql -qAt -U tide -d tide -v ON_ERROR_STOP=1 -c \
  "SELECT max(cal_date)::text FROM working_calendar WHERE tenant_id = (SELECT tenant_id FROM tenant WHERE code = 'DEMO')"); then
  fail_with_repair \
    'không đọc được ngày kết thúc working_calendar' \
    'kiểm tra postgres healthy rồi chạy lại ./tools/demo-up.sh'
fi
if ! demo_period_code=$(DEMO_CALENDAR_END="$calendar_end" demo_period_code_for_today 2>&1); then
  fail_with_repair \
    "$demo_period_code" \
    'mở rộng working_calendar bằng các ngày thực tế của năm 2027 rồi chạy lại ./tools/demo-up.sh'
fi
echo "TIDE demo-up: demonstration period derived from today: ${demo_period_code} (calendar ends ${calendar_end})"

run_step \
  'controlled opening-balance load' \
  'docker compose logs --tail=80 api; ./tools/demo-up.sh' \
  "${compose[@]}" run --rm --no-deps -T -e "DATABASE_URL=${migrations_database_url}" -e "DEMO_PERIOD_CODE=${demo_period_code}" api node /app/dist/load-demo-opening-balances.js

run_step \
  'application services startup' \
  'docker compose up -d --build api web' \
  "${compose[@]}" up -d --build api web
wait_for_container api \
  'docker compose up -d --build api'
wait_for_http api 'http://127.0.0.1:3000/healthz' \
  'docker compose logs --tail=80 api; docker compose up -d --build api'
wait_for_container web \
  'docker compose up -d --build web'
wait_for_http web 'http://127.0.0.1:8080/healthz' \
  'docker compose logs --tail=80 web; docker compose up -d --build web'

# Prove the URL we are about to hand the operator is served by the container we
# just started. `127.0.0.1` and `localhost` are not the same address on macOS,
# where `localhost` resolves to ::1 first — a leftover dev server bound to
# [::1]:8080 answers the printed URL while every check above passes against
# IPv4. That happened during review: the demo reported READY while a stale Vite
# from another checkout served the page. A 200 is not enough to tell them
# apart, because that dev server also answers 200 here; the body is.
demo_url_body=$(curl --silent --show-error --max-time 5 'http://localhost:8080/healthz' 2>/dev/null || true)
case "$demo_url_body" in
  *'"service":"web"'*) : ;;
  *)
    fail_with_repair \
      'http://localhost:8080/ is answered by something other than the demo web container' \
      'lsof -i tcp:8080 -sTCP:LISTEN -Pn   # then stop whatever else is bound to that port'
    ;;
esac
echo 'TIDE demo-up: the printed URL is served by this stack'

rm -f "$contract_file"
if seed_contract=$("${compose[@]}" exec -T postgres psql -qAt -U tide -d tide \
  -v ON_ERROR_STOP=1 -c "
    WITH demo_tenant AS (
      SELECT tenant_id FROM tenant WHERE code = 'DEMO'
    )
    SELECT json_build_object(
      'tenantId', (SELECT tenant_id FROM demo_tenant),
      'entities', COALESCE((
        SELECT json_agg(
          json_build_object('entity_id', e.entity_id, 'code', e.code)
          ORDER BY e.code
        )
        FROM entity e
        JOIN demo_tenant t ON t.tenant_id = e.tenant_id
        WHERE e.code IN ('UNIT_A', 'UNIT_B', 'UNIT_C', 'PARENT')
      ), '[]'::json),
      'periods', COALESCE((
        SELECT json_agg(
          json_build_object('period_id', p.period_id, 'code', p.code)
          ORDER BY p.start_date, p.period_id
        )
        FROM period p
        JOIN demo_tenant t ON t.tenant_id = p.tenant_id
        WHERE p.code IN ('2026-03', '${demo_period_code}')
      ), '[]'::json),
      'yearPeriod', (
        SELECT json_build_object('period_id', p.period_id, 'code', p.code)
        FROM period p
        JOIN demo_tenant t ON t.tenant_id = p.tenant_id
        WHERE p.code = '2026' AND p.grain = 'YEAR'
      ),
      'templateVersions', json_build_object(
        'CASHFLOW_DEMO', (
          SELECT json_build_object('tv_id', tv.tv_id)
          FROM template_version tv
          JOIN template t ON t.template_id = tv.template_id
            AND t.tenant_id = tv.tenant_id
          JOIN demo_tenant d ON d.tenant_id = tv.tenant_id
          WHERE t.code = 'CASHFLOW_DEMO' AND tv.version_no = 1
        ),
        'DEBT_PLAN', (
          SELECT json_build_object('tv_id', tv.tv_id)
          FROM template_version tv
          JOIN template t ON t.template_id = tv.template_id
            AND t.tenant_id = tv.tenant_id
          JOIN demo_tenant d ON d.tenant_id = tv.tenant_id
          WHERE t.code = 'DEBT_PLAN' AND tv.version_no = 1
        ),
        'OBJECTIVE_REGISTER', (
          SELECT json_build_object('tv_id', tv.tv_id)
          FROM template_version tv
          JOIN template t ON t.template_id = tv.template_id
            AND t.tenant_id = tv.tenant_id
          JOIN demo_tenant d ON d.tenant_id = tv.tenant_id
          WHERE t.code = 'OBJECTIVE_REGISTER' AND tv.version_no = 1
        )
      ),
      'scenario', (
        SELECT json_build_object('scenario_id', s.scenario_id)
        FROM scenario s
        JOIN demo_tenant t ON t.tenant_id = s.tenant_id
        WHERE s.code = 'PLAN'
      ),
      'hierarchy', (
        SELECT json_build_object('hv_id', h.hv_id)
        FROM hierarchy_version h
        JOIN demo_tenant t ON t.tenant_id = h.tenant_id
        WHERE h.code = 'DEMO_2026'
      )
    )::text;
  "); then
  :
else
  printf '%s\n' "$seed_contract" >&2
  fail_with_repair \
    'đọc contract seed thất bại' \
    'kiểm tra postgres healthy rồi chạy lại ./tools/demo-up.sh'
fi

if issue_output=$(DEMO_RESET_DEMO_PERIOD_CODE="$demo_period_code" DEMO_RESET_SEED_JSON="$seed_contract" \
  "${compose[@]}" run --rm --no-deps -T \
  -e DEMO_RESET_DEMO_PERIOD_CODE -e DEMO_RESET_SEED_JSON api node - 2>&1 <<'NODE'
const issuer = process.env.KEYCLOAK_ISSUER_URL;
const seed = JSON.parse(process.env.DEMO_RESET_SEED_JSON);
const entities = seed.entities;
const periods = seed.periods;
const yearPeriod = seed.yearPeriod;
const demonstrationPeriodCode = process.env.DEMO_RESET_DEMO_PERIOD_CODE;
const templateVersions = seed.templateVersions;
const scenario = seed.scenario;
const hierarchy = seed.hierarchy;
if (
  !seed.tenantId
  || entities.length !== 4
  || periods.length !== 2
  || !yearPeriod?.period_id
  || yearPeriod.code !== '2026'
  || periods.some(({ period_id: periodId }) => periodId === yearPeriod.period_id)
  || !demonstrationPeriodCode
  || JSON.stringify(periods.map(({ code }) => code)) !== JSON.stringify(['2026-03', demonstrationPeriodCode])
  || !templateVersions?.CASHFLOW_DEMO
  || !templateVersions?.DEBT_PLAN
  || !templateVersions?.OBJECTIVE_REGISTER
  || !scenario
  || !hierarchy
) {
  throw new Error('seed contract is incomplete');
}

void (async () => {
  const tokenResponse = await fetch(`${issuer}/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: 'tide-api',
      grant_type: 'password',
      username: 'parent-demo',
      password: 'tide-demo-password',
    }),
  });
  if (!tokenResponse.ok) throw new Error(`Keycloak token request returned ${tokenResponse.status}`);
  const token = (await tokenResponse.json()).access_token;

  const expectedEntityIds = entities.map(({ entity_id: entityId }) => entityId).sort();
  const parentEntityId = entities.find(({ code }) => code === 'PARENT').entity_id;
  const expectedPairs = [
    ...expectedEntityIds.map((entityId) => `UNIT:${entityId}`),
    `CONSOLIDATED:${parentEntityId}`,
  ].sort();
  async function issue(templateCode, period) {
    const response = await fetch('http://api:3000/issuances', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        tvId: templateVersions[templateCode].tv_id,
        periodId: period.period_id,
        scenarioId: scenario.scenario_id,
        hvId: hierarchy.hv_id,
      }),
    });
    const payload = await response.json();
    if (response.status !== 201) throw new Error(`${templateCode} issuance returned HTTP ${response.status}`);
    const issued = payload.issued ?? [];
    const unitRows = issued.filter(({ kind }) => kind === 'UNIT');
    const consolidatedRows = issued.filter(({ kind }) => kind === 'CONSOLIDATED');
    const actualUnitIds = unitRows.map(({ entityId }) => entityId).sort();
    const actualPairs = issued.map(({ entityId, kind }) => `${kind}:${entityId}`).sort();
    if (
      issued.length !== 5
      || (payload.skipped ?? []).length !== 0
      || JSON.stringify(actualUnitIds) !== JSON.stringify(expectedEntityIds)
      || consolidatedRows.length !== 1
      || consolidatedRows[0].entityId !== parentEntityId
      || JSON.stringify(actualPairs) !== JSON.stringify(expectedPairs)
      || issued.some(({ state }) => state !== 'DRAFT')
    ) {
      throw new Error(`unexpected ${templateCode} issuance shape: ${JSON.stringify(payload)}`);
    }
    return issued.map(({ entityId, kind, state }) => ({
      entityId,
      kind,
      state,
      templateCode,
      periodId: period.period_id,
      periodCode: period.code,
    }));
  }

  const issuedRows = [];
  for (const period of periods) {
    issuedRows.push(...(await issue('CASHFLOW_DEMO', period)));
    issuedRows.push(...(await issue('DEBT_PLAN', period)));
  }
  issuedRows.push(...(await issue('OBJECTIVE_REGISTER', yearPeriod)));
  process.stdout.write(JSON.stringify({
    event: 'demo_reset_complete',
    periods: periods.map(({ period_id: periodId, code }) => ({ periodId, code })),
    yearPeriod: { periodId: yearPeriod.period_id, code: yearPeriod.code },
    expectedEntities: entities.map(({ entity_id: entityId, code }) => ({ entityId, code })),
    issuedRows,
    issued: issuedRows.length,
    skipped: 0,
  }) + '\n');
})().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
NODE
); then
  :
else
  printf '%s\n' "$issue_output" >&2
  fail_with_repair \
    'issuance demo thất bại hoặc sai contract' \
    'kiểm tra API bearer auth và chạy lại ./tools/demo-up.sh'
fi

contract_json=$(printf '%s\n' "$issue_output" | tail -n 1)
if [[ "$contract_json" != *'"event":"demo_reset_complete"'* ]]; then
  printf '%s\n' "$issue_output" >&2
  fail_with_repair \
    'issuance không trả contract end-state' \
    'kiểm tra log API rồi chạy lại ./tools/demo-up.sh'
fi
printf '%s\n' "$contract_json" >"$contract_file"

# The preflight runs with the exact Node shipped in the API image. This keeps
# the documented one-command path independent of a host Node/pnpm mismatch,
# while demo-up itself has already checked Docker, ports, readiness and the
# public issuance response on the host-facing stack.
run_step \
  'final preflight' \
  'docker compose logs --tail=80 api web keycloak; ./tools/demo-up.sh' \
  "${compose[@]}" run --rm --no-deps -T \
    -v "$repo_root:/tmp/tide-repo:ro" \
    -e DEMO_PREFLIGHT_STACK=1 \
    -e DEMO_PREFLIGHT_EXPECTED_REVISION="$checkout_revision" \
    -e DEMO_PERIOD_CODE="$demo_period_code" \
    -e DEMO_PREFLIGHT_RESET_CONTRACT=/tmp/tide-repo/.demo-up-reset-contract.json \
    -e DEMO_PREFLIGHT_STACK_API_BASE=http://api:3000 \
    -e DEMO_PREFLIGHT_STACK_WEB_BASE=http://web:8080 \
    -e DEMO_PREFLIGHT_STACK_KEYCLOAK_BASE=http://keycloak.localhost:8081 \
    api node /tmp/tide-repo/tools/demo-preflight.mjs

rm -f "$contract_file"

cat <<SUMMARY

TIDE DEMO READY
URL: http://localhost:8080/
Login parent-demo: tide-demo-password
Login unit-a-demo: tide-demo-password
Login unit-b-demo: tide-demo-password
Login unit-c-demo: tide-demo-password
Login unit-a-preparer-demo: tide-demo-password
Login unit-b-preparer-demo: tide-demo-password
Login unit-c-preparer-demo: tide-demo-password
Periods: 2026-03, ${demo_period_code}
SUMMARY
