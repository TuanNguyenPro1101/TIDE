#!/usr/bin/env bash
set -Eeuo pipefail

# BRIEF-M7b.md, "Environment — a second Compose project, never the demo's".
# Modelled on tools/demo-up.sh, trimmed to what the objective migration needs:
# no cashflow/debt-plan seed data, no controlled opening-balance load. Runs a
# separate Compose project (own volumes) that binds the SAME host ports as the
# demo — it refuses outright if those ports are already taken rather than
# picking different ones, because the founder's browser bookmark and the demo
# instructions both assume localhost:8080.
#
# Usage: tools/migration-up.sh <workbook.xlsx> <source-map.json> [status-overrides.json]

repo_root=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
cd "$repo_root"

usage() {
  echo 'Usage: tools/migration-up.sh <workbook.xlsx> <source-map.json> [status-overrides.json]' >&2
}

workbook=${1:-}
source_map=${2:-}
status_overrides=${3:-}
if [[ -z "$workbook" || -z "$source_map" ]]; then
  usage
  exit 1
fi
[[ -f "$workbook" ]] || { echo "TIDE migration-up: FAIL — workbook not found: ${workbook}" >&2; exit 1; }
[[ -f "$source_map" ]] || { echo "TIDE migration-up: FAIL — source map not found: ${source_map}" >&2; exit 1; }
if [[ -n "$status_overrides" && ! -f "$status_overrides" ]]; then
  echo "TIDE migration-up: FAIL — status overrides file not found: ${status_overrides}" >&2
  exit 1
fi
workbook=$(cd "$(dirname "$workbook")" && pwd)/$(basename "$workbook")
source_map=$(cd "$(dirname "$source_map")" && pwd)/$(basename "$source_map")
[[ -n "$status_overrides" ]] && status_overrides=$(cd "$(dirname "$status_overrides")" && pwd)/$(basename "$status_overrides")

project_name=tide-migration
compose=(docker compose --project-directory "$repo_root" -p "$project_name")
wait_seconds=${MIGRATION_UP_WAIT_SECONDS:-180}
postgres_host_port=${POSTGRES_HOST_PORT:-5432}
migration_database_url="postgresql://tide:${POSTGRES_PASSWORD:-tide_dev_password}@127.0.0.1:${postgres_host_port}/tide"

fail_with_repair() {
  local message=$1
  local repair=$2
  echo "TIDE migration-up: FAIL — ${message}" >&2
  echo "Fix: ${repair}" >&2
  exit 1
}

require_command() {
  local command=$1
  command -v "$command" >/dev/null 2>&1 || fail_with_repair \
    "missing command ${command}" \
    "install ${command}, then rerun ./tools/migration-up.sh"
}

for command in docker curl node; do
  require_command "$command"
done
if ! docker compose version >/dev/null 2>&1; then
  fail_with_repair 'docker compose not available' 'install Docker Compose v2, then rerun ./tools/migration-up.sh'
fi
if ! docker info >/dev/null 2>&1; then
  fail_with_repair 'Docker daemon not reachable' 'start the Docker daemon, then rerun ./tools/migration-up.sh'
fi

host_node_version=$(node -v 2>/dev/null || true)
if [[ "$host_node_version" != 'v22.18.0' ]]; then
  fail_with_repair \
    "host Node is ${host_node_version:-<none>}, not v22.18.0" \
    'eval "$(fnm env)" && fnm use 22.18.0, then rerun ./tools/migration-up.sh'
fi

# Refuse while the demo (or anything else) holds one of the fixed ports this
# stack also binds — AGENTS.md/MEMORY.md: never stop a container this script
# did not start, so the only safe move here is to refuse and say why.
for port in "$postgres_host_port" 8081 9000 3000 8080; do
  if lsof -i "tcp:${port}" -sTCP:LISTEN -Pn >/dev/null 2>&1; then
    fail_with_repair \
      "port ${port} is already bound (the demo stack — or something else — appears to be running)" \
      './tools/demo-down.sh if it is the demo stack, or stop whatever else holds it, then rerun ./tools/migration-up.sh'
  fi
done

container_id() { "${compose[@]}" ps -aq "$1" 2>/dev/null || true; }
container_state() { docker inspect --format '{{.State.Status}}' "$1" 2>/dev/null || true; }
container_health() { docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$1" 2>/dev/null || true; }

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
        fail_with_repair "service ${service} stopped (${state})" "$repair"
      fi
      if [[ "$health" == 'healthy' ]]; then
        echo "TIDE migration-up: ${service} healthy"
        return 0
      fi
    fi
    sleep 2
  done
  fail_with_repair "service ${service} not healthy within ${wait_seconds}s" "$repair"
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
          echo "TIDE migration-up: ${service} completed"
          return 0
        fi
        fail_with_repair "service ${service} exited with ${exit_code}" "$repair"
      fi
    fi
    sleep 2
  done
  fail_with_repair "service ${service} did not complete within ${wait_seconds}s" "$repair"
}

wait_for_http() {
  local label=$1
  local url=$2
  local repair=$3
  local deadline=$((SECONDS + wait_seconds))
  local status='000'
  while (( SECONDS < deadline )); do
    status="$(curl --silent --show-error --connect-timeout 2 --max-time 5 \
      --output /dev/null --write-out '%{http_code}' "$url" 2>/dev/null || echo '000')"
    if [[ "$status" == '200' ]]; then
      echo "TIDE migration-up: ${label} ready"
      return 0
    fi
    sleep 2
  done
  fail_with_repair "${label} did not answer at ${url} (HTTP ${status})" "$repair"
}

wait_for_keycloak_oidc() {
  local issuer='http://keycloak.localhost:8081/realms/tide'
  local url="${issuer}/.well-known/openid-configuration"
  local deadline=$((SECONDS + wait_seconds))
  local body_file compact status='000'
  body_file="$(mktemp)"
  while (( SECONDS < deadline )); do
    status="$(curl --silent --show-error --connect-timeout 2 --max-time 10 \
      --output "$body_file" --write-out '%{http_code}' "$url" 2>/dev/null || echo '000')"
    compact=$(tr -d '[:space:]' < "$body_file")
    if [[ "$compact" == *"\"issuer\":\"${issuer}\""* ]]; then
      rm -f "$body_file"
      echo "TIDE migration-up: Keycloak OIDC issuer ready (${issuer})"
      return 0
    fi
    sleep 2
  done
  rm -f "$body_file"
  fail_with_repair "Keycloak OIDC issuer not ready (HTTP ${status})" 'docker compose restart keycloak; ./tools/migration-up.sh'
}

run_step() {
  local label=$1
  local repair=$2
  shift 2
  if ! "$@"; then
    fail_with_repair "${label} failed" "$repair"
  fi
}

run_step \
  'Compose dependency startup' \
  "docker compose -p ${project_name} up -d --build postgres keycloak object-store object-store-buckets" \
  "${compose[@]}" up -d --build postgres keycloak object-store object-store-buckets

wait_for_container postgres \
  "docker compose -p ${project_name} up -d --build postgres"
wait_for_container keycloak \
  "docker compose -p ${project_name} up -d --build keycloak"
wait_for_keycloak_oidc
wait_for_container object-store \
  "docker compose -p ${project_name} up -d --build object-store"
# The Compose healthcheck above is an unauthenticated TCP liveness check only;
# object-store-buckets waits on a signed S3 request of its own before it
# creates anything, so its own completion is the signed wait this step needs.
wait_for_completed_job object-store-buckets \
  "docker compose -p ${project_name} up -d --build object-store object-store-buckets"

# --- step 1 (BRIEF-M7b.md): migrate + seed. Runs on the host, not inside the
# container image: the migration CLIs (below) resolve their own repo root
# from `__dirname` to refuse an out-dir inside the checkout
# (out-dir-guard.ts), and that resolution only means anything against the
# checked-out source tree, not the built `dist/` a container runs.
run_step \
  'database migrations' \
  "DATABASE_URL=<redacted> pnpm -F @tide/db migrate" \
  env DATABASE_URL="$migration_database_url" pnpm -F @tide/db migrate
run_step \
  'reference seed (includes the demo tenant, this migration'"'"'s clone source and a decoy)' \
  "DATABASE_URL=<redacted> pnpm -F @tide/db seed" \
  env DATABASE_URL="$migration_database_url" pnpm -F @tide/db seed

run_step \
  'runtime role and pg-boss provisioning' \
  "docker compose -p ${project_name} up --build database-provision" \
  "${compose[@]}" up --build database-provision
run_step \
  'API and web image build' \
  "docker compose -p ${project_name} build api web" \
  "${compose[@]}" build api web

out_dir=${MIGRATION_OUT_DIR:-$(mktemp -d -t tide-migration-output-XXXXXX)}
mkdir -p "$out_dir"
echo "TIDE migration-up: writing planner + loader output to ${out_dir}"

# --- step 2: the M7a planner, writing to a temp directory outside the repo.
run_step \
  'objective migration planner' \
  "pnpm -F api plan:objective-migration ${workbook} ${source_map} ${out_dir}" \
  pnpm -F api plan:objective-migration "$workbook" "$source_map" "$out_dir"

# --- step 3: the loader. Uses the stack's real (object-store) workbook
# object store — not the in-memory one the tests use — through the same env
# vars the api container itself is given.
object_store_access_key=${OBJECT_STORE_ACCESS_KEY:-tide-object-store}
object_store_secret_key=${OBJECT_STORE_SECRET_KEY:-tide_object_store_password}
loader_args=("$workbook" "$source_map" "$out_dir/dataset.json" "$out_dir")
[[ -n "$status_overrides" ]] && loader_args+=("$status_overrides")
run_step \
  'objective migration loader' \
  "pnpm -F api migrate:objective-data ${loader_args[*]}" \
  env \
    NODE_ENV=development PORT=3000 \
    DATABASE_URL="$migration_database_url" \
    KEYCLOAK_ISSUER_URL='http://keycloak.localhost:8081/realms/tide' \
    KEYCLOAK_AUDIENCE=tide-api \
    WORKBOOK_STORAGE_DRIVER=minio \
    WORKBOOK_S3_BUCKET=tide-workbooks \
    EXPORT_STORAGE_DRIVER=minio \
    EXPORT_S3_BUCKET=tide-exports \
    EXPORT_S3_ENDPOINT='http://127.0.0.1:9000' \
    EXPORT_S3_REGION=us-east-1 \
    EXPORT_S3_ACCESS_KEY_ID="$object_store_access_key" \
    EXPORT_S3_SECRET_ACCESS_KEY="$object_store_secret_key" \
    pnpm -F api migrate:objective-data "${loader_args[@]}"

echo "TIDE migration-up: load report at ${out_dir}/load-report.md and ${out_dir}/load-report.json"

# --- application services, so the founder can sign in and browse.
run_step \
  'application services startup' \
  "docker compose -p ${project_name} up -d --build api web" \
  "${compose[@]}" up -d --build api web
wait_for_container api "docker compose -p ${project_name} up -d --build api"
wait_for_http api 'http://127.0.0.1:3000/healthz' \
  "docker compose -p ${project_name} logs --tail=80 api"
wait_for_container web "docker compose -p ${project_name} up -d --build web"
wait_for_http web 'http://127.0.0.1:8080/healthz' \
  "docker compose -p ${project_name} logs --tail=80 web"

# --- step 4: preflight — the URL and the two viewer logins, no password
# (ruling: not this script's job to hand out or use one — CLAUDE.md "never
# type or use a Keycloak credential").
viewer_usernames=$(node -e "
  const sourceMap = require('${source_map}');
  const viewers = sourceMap.viewers || {};
  const names = Object.keys(viewers);
  if (names.length === 0) throw new Error('source map has no viewers');
  process.stdout.write(names.join('\n'));
")

cat <<SUMMARY

TIDE OBJECTIVE MIGRATION READY
URL: http://localhost:8080/
Tenant: $(node -e "console.log(require('${source_map}').tenant.code)")
$(printf 'Login (no password printed — use the demo password): %s\n' $viewer_usernames)
Load report: ${out_dir}/load-report.md
SUMMARY
