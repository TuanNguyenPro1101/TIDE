#!/usr/bin/env bash

set -Eeuo pipefail

# Set to 1 by the final line of this script, and read by the EXIT trap. See
# the comment in cleanup() for the run that made this necessary.
DELIVERY_TEST_REACHED_THE_END=0

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPOSITORY_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

CLUSTER_NAME="${TIDE_CLUSTER_NAME:-tide-local}"
REGISTRY_NAME="${TIDE_REGISTRY_NAME:-tide-registry}"
REGISTRY_PORT="${TIDE_REGISTRY_PORT:-5111}"
PUBLISH_REGISTRY="${TIDE_REGISTRY_HOST:-localhost}:${REGISTRY_PORT}"
CLUSTER_REGISTRY="${TIDE_REGISTRY_ENDPOINT:-k3d-${REGISTRY_NAME}:${REGISTRY_PORT}}"
INGRESS_HOST="${TIDE_INGRESS_HOST:-tide.example.internal}"
INGRESS_PORT="${TIDE_INGRESS_PORT:-8080}"
KEYCLOAK_HOST="keycloak.tide.example.internal"
KEYCLOAK_ISSUER_URL="http://${KEYCLOAK_HOST}:${INGRESS_PORT}/realms/tide"
NAMESPACE="${TIDE_NAMESPACE:-tide-delivery}"
RELEASE_NAME="${TIDE_RELEASE_NAME:-tide-delivery}"
IMAGE_TAG="${TIDE_IMAGE_TAG:-delivery-$(git -C "$REPOSITORY_ROOT" rev-parse --short HEAD 2>/dev/null || echo local)}"
BUILD_REVISION="${TIDE_BUILD_REVISION:-$(git -C "$REPOSITORY_ROOT" rev-parse --short HEAD 2>/dev/null || printf 'unknown')}"
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/tide-delivery.XXXXXX")"
EXPORT_STORAGE_DRIVER="${TIDE_EXPORT_STORAGE_DRIVER:-minio}"
WORKBOOK_STORAGE_DRIVER="${TIDE_WORKBOOK_STORAGE_DRIVER:-minio}"
DELIVERY_MIGRATIONS_DATABASE_URL="postgresql://tide:tide_dev_password@postgresql:5432/tide"
DELIVERY_RUNTIME_DATABASE_URL="postgresql://tide_runtime:tide_runtime_password@postgresql:5432/tide"
DELIVERY_S3_ENDPOINT="http://object-store:9000"
DELIVERY_S3_BUCKET="tide-exports"
DELIVERY_WORKBOOK_BUCKET="tide-workbooks"
DELIVERY_S3_REGION="us-east-1"
DELIVERY_S3_ACCESS_KEY_ID="tide-object-store"
DELIVERY_S3_SECRET_ACCESS_KEY="tide_object_store_password"
# BRIEF-OS1: MinIO withdrew its public images; the Kubernetes fixture is now a
# single Ceph RGW container (docker-compose.yml carries the same reference).
# One reference, pinned by its multi-arch index digest (never a platform
# child), on Compose, Kubernetes and ci.yml alike — the F74 guard enumerates
# all three.
F74_OBJECT_STORE_REFERENCE='quay.io/ceph/ceph:v19.2.3@sha256:af0c5903e901e329adabe219dfc8d0c3efc1f05102a753902f33ee16c26b6cee'
BOOTSTRAP_JOB="${RELEASE_NAME}-bootstrap"
APP_USER_CHECK_JOB="${RELEASE_NAME}-app-user-check"
MANUAL_TEMPLATE_VERSION_ID="00000000-0000-4000-8000-000000002002"
MANUAL_INVALID_TEMPLATE_VERSION_ID="00000000-0000-4000-8000-000000002003"
MANUAL_GENERATED_TEMPLATE_VERSION_ID="00000000-0000-4000-8000-00000000200e"
MANUAL_GENERATED_SUBMISSION_ID="00000000-0000-4000-8000-000000003001"
INVALID_APPROVAL_TEMPLATE_VERSION_ID="00000000-0000-4000-8000-00000000200f"
INVALID_APPROVAL_SUBMISSION_ID="00000000-0000-4000-8000-00000000300f"
DEMO_TEMPLATE_ID="00000000-0000-4000-8000-000000000801"
DEMO_TEMPLATE_VERSION_ID="00000000-0000-4000-8000-000000000802"
DEBT_TEMPLATE_VERSION_ID="00000000-0000-4000-8000-000000000804"
DEMO_APPROVED_SUBMISSION_ID="00000000-0000-4000-8000-000000000903"
PERIOD_CYCLE_PERIOD_ID="00000000-0000-4000-8000-00000000210a"
DEMO_PERIOD_ID="00000000-0000-4000-8000-000000000323"
DR1_SEEDED_MONTH_PERIOD_ID="00000000-0000-4000-8000-000000000321"
OBJECTIVE_REGISTER_TEMPLATE_ID="00000000-0000-4000-8000-000000000805"
OBJECTIVE_REGISTER_TEMPLATE_VERSION_ID="00000000-0000-4000-8000-000000000806"
OBJECTIVE_REGISTER_YEAR_PERIOD_ID="00000000-0000-4000-8000-000000000301"
OBJECTIVE_REGISTER_QUARTER_PERIOD_ID="00000000-0000-4000-8000-000000000311"
M6_RESULT_TEMPLATE_ID=''
M6_RESULT_TEMPLATE_VERSION_ID=''
M6_RESULT_SUBMISSION_ID=''
M6_REGISTER_SUBMISSION_ID=''
KEYCLOAK_REALM_CONFIGMAP="tide-delivery-keycloak-realm"
KEYCLOAK_SCHEMA_CONFIGMAP="tide-delivery-keycloak-schema"

CLUSTER_WAS_PRESENT=0
REGISTRY_WAS_PRESENT=0
CLUSTER_READY=0

BUILD_PLATFORM="linux/amd64"
DOCKER_ARCH=""
ACCESS_TOKEN=""

# F35 observes only the forced minimum-cash failure leg. The switch is
# deliberately delivery-test-only: it changes the observer's expectation,
# never the API request or the product outcome.
F35_EXPECTED_FAILURE_CODE="${F35_EXPECTED_FAILURE_CODE:-MIN_CASH_COMMENT_REQUIRED}"
F35_DELIVERY_TENANT_ID='00000000-0000-4000-8000-000000000001'
F35_FORCED_FAILURE=0
F35_SUMMARY_EMITTED=0
F35_SUMMARY_SERIALIZATION_FAILED=0
F35_FORCED_INVALID_REASONS=()

# F45 Q1 is an observation only. Keep the cadence in one fixed, pre-committed
# value so the actual sleep and the emitted evidence cannot drift apart.
F45_Q1_POLL_DELAY_MS=50
F45_Q2_DEADLINE_MS=20000
F45_Q2_POST_MAX_TIME_SECONDS=20
F45_Q2_TRAP_WATCHED=0
F45_Q2_RUN_RECORDS=()
F45_Q2_CLAIM_REACHED_PROCESSING=0
F45_Q1_RESULT='INVALID'
F45_Q2_REGRESSION_FOUND=0
F45_CLUSTER_LIST_TIMEOUT_SECONDS="${F45_CLUSTER_LIST_TIMEOUT_SECONDS:-30}"
F45_REGISTRY_LIST_TIMEOUT_SECONDS="${F45_REGISTRY_LIST_TIMEOUT_SECONDS:-30}"
F45_CLUSTER_DELETE_TIMEOUT_SECONDS="${F45_CLUSTER_DELETE_TIMEOUT_SECONDS:-120}"
F45_REGISTRY_DELETE_TIMEOUT_SECONDS="${F45_REGISTRY_DELETE_TIMEOUT_SECONDS:-120}"
F45_DOCKER_NETWORK_RM_TIMEOUT_SECONDS="${F45_DOCKER_NETWORK_RM_TIMEOUT_SECONDS:-30}"
F45_DOCKER_IMAGE_RM_TIMEOUT_SECONDS="${F45_DOCKER_IMAGE_RM_TIMEOUT_SECONDS:-120}"
F45_COMMAND_TERM_GRACE_SECONDS=1
F45_DOCKER_UNRESPONSIVE=0
F45_DOCKER_HUNG_REPORTED=0
F45_CLEANUP_UNCONFIRMED=0
F45_CLEANUP_ACTIVE=0

# F51 proves the deployment value was parsed by the application, then observes
# one queued ingress submit from pg-boss created_on to started_on. Keep these
# values separate from the older F35/F45 receipts so a proxy cannot look like a
# worker proof.
F51_PARSED_API_VALUES='NOT_RUN'
F51_PARSE_CONTROL_RED=0
F51_WORKER_TIMING_WITNESS='NOT_ATTEMPTED'
F58_APPROVED_SUBMISSION_ID=''
F61_D65_CONSOLIDATED_SUBMISSION_ID=''
F61_D65_UNIT_A_SUBMISSION_ID=''
F61_D65_UNIT_B_SUBMISSION_ID=''
F61_D65_UNIT_C_SUBMISSION_ID=''
F60_TOKEN_PATH='/var/run/secrets/kubernetes.io/serviceaccount/token'
F60_API_PODS_CHECKED=0
F60_WEB_PODS_CHECKED=0

API_IMAGE="$PUBLISH_REGISTRY/tide-api:$IMAGE_TAG"
WEB_IMAGE="$PUBLISH_REGISTRY/tide-web:$IMAGE_TAG"
API_AMD64_IMAGE="${API_IMAGE}-amd64"
WEB_AMD64_IMAGE="${WEB_IMAGE}-amd64"
API_ARM64_IMAGE="${API_IMAGE}-arm64"
WEB_ARM64_IMAGE="${WEB_IMAGE}-arm64"

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "[delivery-test] missing prerequisite: $1" >&2
    exit 1
  fi
}

# M6's text-to-XLSX leg reads the exported workbook with the API's own
# SheetJS from apps/api/node_modules. The CI delivery job had no dependency
# install, so the first CI run reached that leg after eleven minutes and died
# on "Cannot find module". Say so before building anything.
require_xlsx_module() {
  if ! node -e 'require.resolve(process.argv[1])' "$REPOSITORY_ROOT/apps/api/node_modules/xlsx" >/dev/null 2>&1; then
    echo "[delivery-test] missing prerequisite: apps/api/node_modules/xlsx; run pnpm install --frozen-lockfile before the delivery test" >&2
    return 1
  fi
}

f74_preflight_dependency_images() {
  local reference=''

  for reference in "$F74_OBJECT_STORE_REFERENCE"; do
    if ! docker manifest inspect "$reference" >/dev/null 2>&1; then
      echo "[delivery-test] dependency image unavailable: $reference" >&2
      return 1
    fi
    echo "[delivery-test] dependency image resolved: $reference"
  done
}

require_helm_major() {
  local version_output=""
  local major=""

  if ! version_output="$(helm version --short 2>/dev/null)"; then
    echo '[delivery-test] Helm version could not be read; require Helm 3.21.4' >&2
    exit 1
  fi
  if [[ "$version_output" =~ ^v([0-9]+)\. ]]; then
    major="${BASH_REMATCH[1]}"
  else
    echo "[delivery-test] unsupported Helm version output '${version_output}'; require Helm 3.21.4" >&2
    exit 1
  fi
  if [ "$major" != '3' ]; then
    echo "[delivery-test] unsupported Helm major ${major} (found ${version_output}); require Helm 3.21.4" >&2
    exit 1
  fi
  echo "[delivery-test] Helm major 3 accepted: ${version_output}"
}

# D28 fallback 5 made `idempotencyKey` a required field on submit, and this
# script is the only caller that exercises submit through a real ingress. When
# the field arrived, every submit here started answering 400 VALIDATION_FAILED
# — including the minimum-cash proof, whose 422 assertion would otherwise have
# quietly changed meaning.
new_idempotency_key() {
  node -e 'process.stdout.write(require("node:crypto").randomUUID())'
}

f63_assert_submit_contended_response() {
  local status="$1"
  local response_file="$2"
  F63_RESPONSE_STATUS="$status" F63_RESPONSE_FILE="$response_file" node -e '
    const fs = require("node:fs");
    const response = JSON.parse(fs.readFileSync(process.env.F63_RESPONSE_FILE, "utf8"));
    if (process.env.F63_RESPONSE_STATUS !== "503"
      || response.error?.code !== "SUBMIT_CONTENDED"
      || response.error?.messageKey !== "submission.error.submitContended") process.exit(1);
  '
}

f63_response_validator_probe() {
  local old_response="$TMP_DIR/f63-old-409-conflict.body"
  printf '%s\n' '{"error":{"code":"CONFLICT","messageKey":"submission.error.conflict","params":{}}}' > "$old_response"
  if f63_assert_submit_contended_response 409 "$old_response"; then
    echo '[delivery-test] F63 old 409/CONFLICT fixture was incorrectly accepted' >&2
    return 1
  fi
  echo '[delivery-test] F63_RED_3_OLD_409_FIXTURE=REJECTED status=409 code=CONFLICT'
}

# D28 fallback 4: a submit that outruns the hard timeout answers 201 and leaves
# the submission in PROCESSING while the queue finishes it. That is not an edge
# case here — the demo form is 101 bindings and takes 761 ms on an M4, and it
# still tripped `submit_timeout` in this cluster on the first run, which is what
# §6's "M4 nhanh hơn VM server" warned about.
#
# So a client cannot assume submit completed, and neither can this script: the
# next transition out of PROCESSING is illegal and answers 409. Wait for the
# state the API promised rather than racing it.
wait_until_submitted() {
  local token="$1"
  local submission_id="$2"
  local username="${3:-}"
  local redact_failures="${4:-0}"
  local body; body="$(mktemp)"
  local state=''
  local status=''
  local error_code=''
  local curl_status=0
  local refreshed=0
  local poll_count=0
  local started_at=$SECONDS

  for _ in $(seq 1 30); do
    poll_count=$((poll_count + 1))
    if status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 \
      --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
      --header "Authorization: Bearer ${token}" \
      --output "$body" \
      --write-out '%{http_code}' \
      "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}")"; then
      :
    else
      curl_status=$?
      echo "[delivery-test] submit poll request failed (curl=$curl_status); retrying within the poll budget" >&2
      sleep 2
      continue
    fi
    if [ "$status" != "200" ]; then
      if [ "$status" = "401" ] && [ -n "$username" ] && [ "$refreshed" -eq 0 ]; then
        if ! token="$(fetch_token_for_user "$username")"; then
          rm -f "$body"
          return 1
        fi
        refreshed=1
        continue
      fi
      error_code="$(node -e "
        try {
          const response = JSON.parse(require('node:fs').readFileSync('$body', 'utf8'));
          process.stdout.write(response.error?.code ?? '');
        } catch {}
      " 2>/dev/null || true)"
      [ -n "$error_code" ] || error_code='unknown'
      echo "[delivery-test] submit poll returned HTTP $status code=$error_code" >&2
      if [ "$redact_failures" -ne 1 ]; then
        cat "$body" >&2 || true
      fi
      rm -f "$body"
      return 1
    fi
    state="$(node -e "
      const response = JSON.parse(require('node:fs').readFileSync('$body', 'utf8'));
      process.stdout.write(response.submission?.state ?? response.state ?? '');
    " 2>/dev/null || true)"
    if [ "$state" = "SUBMITTED" ]; then
      rm -f "$body"
      return 0
    fi
    if [ -n "$state" ] && [ "$state" != "PROCESSING" ]; then
      echo "[delivery-test] submit left the submission in $state, not SUBMITTED" >&2
      rm -f "$body"
      return 1
    fi
    sleep 2
  done

  echo "[delivery-test] submission did not reach SUBMITTED after $((SECONDS - started_at))s (${poll_count} polls; each request max 20s plus 2s sleep)" >&2
  if [ "$redact_failures" -ne 1 ]; then
    cat "$body" >&2 || true
  fi
  rm -f "$body"
  return 1
}

wait_until_failed_submit() {
  local token="$1"
  local submission_id="$2"
  local expected_code="$3"
  local username="${4:-}"
  local body; body="$(mktemp)"
  local state=''
  local failure_code=''
  local status=''
  local error_code=''
  local curl_status=0
  local refreshed=0
  local poll_count=0
  local started_at=$SECONDS

  for _ in $(seq 1 30); do
    poll_count=$((poll_count + 1))
    if status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 \
      --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
      --header "Authorization: Bearer ${token}" \
      --output "$body" \
      --write-out '%{http_code}' \
      "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}")"; then
      :
    else
      curl_status=$?
      echo "[delivery-test] failed-submit poll request failed (curl=$curl_status); retrying within the poll budget" >&2
      sleep 2
      continue
    fi
    if [ "$status" != "200" ]; then
      if [ "$status" = "401" ] && [ -n "$username" ] && [ "$refreshed" -eq 0 ]; then
        if ! token="$(fetch_token_for_user "$username")"; then
          rm -f "$body"
          return 1
        fi
        refreshed=1
        continue
      fi
      error_code="$(node -e "
        try {
          const response = JSON.parse(require('node:fs').readFileSync('$body', 'utf8'));
          process.stdout.write(response.error?.code ?? '');
        } catch {}
      " 2>/dev/null || true)"
      [ -n "$error_code" ] || error_code='unknown'
      echo "[delivery-test] failed-submit poll returned HTTP $status code=$error_code" >&2
      cat "$body" >&2 || true
      rm -f "$body"
      return 1
    fi
    state="$(node -e "
      const response = JSON.parse(require('node:fs').readFileSync('$body', 'utf8'));
      process.stdout.write(response.submission?.state ?? '');
    " 2>/dev/null || true)"
    failure_code="$(node -e "
      const response = JSON.parse(require('node:fs').readFileSync('$body', 'utf8'));
      process.stdout.write(response.latestEvent?.failureCode ?? '');
    " 2>/dev/null || true)"
    if [ "$state" = "DRAFT" ] && [ "$failure_code" = "$expected_code" ]; then
      rm -f "$body"
      return 0
    fi
    if [ -n "$state" ] && [ "$state" != "PROCESSING" ] && [ "$state" != "DRAFT" ]; then
      echo "[delivery-test] failed submit left the submission in $state, not DRAFT" >&2
      cat "$body" >&2
      rm -f "$body"
      return 1
    fi
    sleep 2
  done

  echo "[delivery-test] queued failed submit did not return to DRAFT with $expected_code after $((SECONDS - started_at))s (${poll_count} polls; each request max 20s plus 2s sleep)" >&2
  cat "$body" >&2 || true
  rm -f "$body"
  return 1
}

# F35 deliberately does not use the submission-detail endpoint for the forced
# minimum-cash failure. That endpoint materialises the workbook, which is the
# load this observer is meant to remove from the attribution experiment.
f35_now_ms() {
  node -e 'process.stdout.write(String(Date.now()))'
}

f35_initialize_observer_state() {
  F35_FORCED_SUBMISSION_ID="$1"
  F35_FORCED_JOB_ID="$2"
  F35_FORCED_EXPECTED_CODE="$3"
  F35_FORCED_OBSERVATION_OUTCOME='INVALID'
  F35_FORCED_START_MS=''
  F35_FORCED_ELAPSED_MS=''
  F35_FORCED_SAMPLE_COUNT=0
  F35_FORCED_DETAIL_POLLS=0
  F35_FORCED_MAX_RESOLVER_SESSIONS=0
  F35_FORCED_TERMINAL_SUBMISSION_STATE=''
  F35_FORCED_TERMINAL_EVENT_FAILURE_CODE=''
  F35_FORCED_TERMINAL_PGBOSS_STATE=''
  F35_FORCED_TERMINAL_PGBOSS_OUTPUT_CODE=''
  F35_FORCED_FINAL_HTTP_STATUS=''
  F35_FORCED_FINAL_STATE=''
  F35_FORCED_FINAL_FAILURE_CODE=''
  F35_FORCED_FINAL_DETAIL_GET_COUNT=0
  F35_FORCED_POD_AFTER_ROLLOUT_JSON='null'
  F35_FORCED_POD_BEFORE_POST_JSON='null'
  F35_FORCED_POD_AFTER_TERMINAL_JSON='null'
  F35_FORCED_CGROUP_BEFORE_JSON='null'
  F35_FORCED_CGROUP_AFTER_JSON='null'
  F35_FORCED_CGROUP_DELTA_JSON='null'
  F35_FORCED_CGROUP_BEFORE_REASON=''
  F35_FORCED_CGROUP_AFTER_REASON=''
  F35_FORCED_CGROUP_DELTA_REASON=''
  F35_FORCED_INVALID_REASONS=()
  F35_FORCED_FAILURE=0
  F35_SUMMARY_EMITTED=0
  F35_SUMMARY_SERIALIZATION_FAILED=0
}

f35_add_invalid_reason() {
  local reason="$1"
  local existing=''
  for existing in "${F35_FORCED_INVALID_REASONS[@]-}"; do
    if [ "$existing" = "$reason" ]; then
      return 0
    fi
  done
  F35_FORCED_INVALID_REASONS+=("$reason")
}

f45_q1_sleep() {
  local seconds=$((F45_Q1_POLL_DELAY_MS / 1000))
  local milliseconds=$((F45_Q1_POLL_DELAY_MS % 1000))
  sleep "$(printf '%d.%03d' "$seconds" "$milliseconds")"
}

f45_assert_q2_counts() {
  local label="$1"
  local expected_admitted="$2"
  local attempted="$3"
  local admitted="$4"
  local waiting="$5"
  local expected_waiting=$((attempted - admitted))

  if [ "$attempted" -ne 3 ] || [ "$admitted" -lt 0 ] || [ "$admitted" -gt "$attempted" ] \
    || [ "$waiting" -lt 0 ] || [ "$waiting" -ne "$expected_waiting" ]; then
    printf 'F45_Q2_COUNTS_INVALID label=%s attempted=%s admitted=%s waiting=%s\n' \
      "$label" "$attempted" "$admitted" "$waiting" >&2
    return 1
  fi
  if [ "$admitted" -ne "$expected_admitted" ]; then
    if [[ "$label" == ceiling-two* ]]; then
      printf 'LIMITER_REGRESSION_FOUND label=%s attempted=%s admitted=%s waiting=%s\n' \
        "$label" "$attempted" "$admitted" "$waiting" >&2
    else
      printf 'RESOLVER_CONCURRENCY_NOT_TWO label=%s attempted=%s admitted=%s waiting=%s\n' \
        "$label" "$attempted" "$admitted" "$waiting" >&2
    fi
    return 1
  fi
  printf 'F45_Q2_COUNTS_PASS label=%s attempted=%s admitted=%s waiting=%s\n' \
    "$label" "$attempted" "$admitted" "$waiting"
}

f45_record_q1_result() {
  local observer_status="$1"
  if [ "$observer_status" -ne 0 ] || [ "$F35_FORCED_OBSERVATION_OUTCOME" != 'BUSINESS_REFUSAL_OBSERVED' ]; then
    F45_Q1_RESULT='INVALID'
  elif [ "$F35_FORCED_MAX_RESOLVER_SESSIONS" -ge 2 ]; then
    F45_Q1_RESULT='OVERLAP_OBSERVED'
  else
    F45_Q1_RESULT='OVERLAP_NOT_OBSERVED'
  fi
  printf '[delivery-test] F45_Q1_RESULT=%s maxActiveResolverSessions=%s cadenceMs=%s\n' \
    "$F45_Q1_RESULT" "$F35_FORCED_MAX_RESOLVER_SESSIONS" "$F45_Q1_POLL_DELAY_MS"
}

f45_prepare_q2_submissions() {
  local parent_token="$1"
  local run_number="$2"
  local period_id=''
  local period_code="F45_CONCURRENCY_${run_number}"
  local issue_response="$TMP_DIR/f45-q2-${run_number}-issue.body"
  local issue_error="$TMP_DIR/f45-q2-${run_number}-issue.error"
  local issue_status=''
  local ids_line=''
  local unit_a_id=''
  local unit_b_id=''
  local unit_c_id=''
  local unit_a_token=''
  local unit_b_token=''
  local unit_c_token=''
  local patch_payload=''
  local patch_response=''
  local patch_error=''
  local patch_status=''
  local index=0

  case "$run_number" in
    1) period_id='00000000-0000-4000-8000-00000000f451' ;;
    2) period_id='00000000-0000-4000-8000-00000000f452' ;;
    3) period_id='00000000-0000-4000-8000-00000000f453' ;;
    4) period_id='00000000-0000-4000-8000-00000000f454' ;;
    5) period_id='00000000-0000-4000-8000-00000000f455' ;;
    *)
      echo "[delivery-test] F45 Q2 has no fresh period fixture for run=${run_number}" >&2
      return 1
      ;;
  esac

  kubectl exec --namespace "$NAMESPACE" deployment/postgresql -- \
    env PGPASSWORD=tide_dev_password psql --host=127.0.0.1 --username=tide --dbname=tide \
      --set=ON_ERROR_STOP=1 --command="
        INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id)
        VALUES ('${period_id}'::uuid, '${F35_DELIVERY_TENANT_ID}'::uuid, 'MONTH', '${period_code}', DATE '2026-08-03', DATE '2026-08-31', 2026, NULL)
        ON CONFLICT (period_id) DO NOTHING;
      "

  if ! issue_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"tvId\":\"${DEMO_TEMPLATE_VERSION_ID}\",\"periodId\":\"${period_id}\",\"scenarioId\":\"00000000-0000-4000-8000-000000000601\",\"hvId\":\"00000000-0000-4000-8000-000000000201\"}" \
    --output "$issue_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/issuances" 2>"$issue_error")"; then
    echo "[delivery-test] F45 Q2 issuance request failed for run=${run_number}" >&2
    sed -n '1,4p' "$issue_error" >&2 || true
    return 1
  fi
  if [ "$issue_status" != '201' ]; then
    echo "[delivery-test] F45 Q2 issuance returned HTTP ${issue_status} for run=${run_number}" >&2
    cat "$issue_response" >&2
    return 1
  fi
  if ! ids_line="$(node -e '
    const response = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    if (response.issued?.length !== 5 || response.skipped?.length !== 0) process.exit(1);
    const ids = ["00000000-0000-4000-8000-000000000102", "00000000-0000-4000-8000-000000000103", "00000000-0000-4000-8000-000000000104"].map((entityId) => {
      const row = response.issued.find((candidate) => candidate.entityId === entityId && candidate.kind === "UNIT");
      if (!row?.submissionId) process.exit(1);
      return row.submissionId;
    });
    process.stdout.write(ids.join("|"));
  ' < "$issue_response")"; then
    echo "[delivery-test] F45 Q2 issuance response did not contain three fresh unit submissions" >&2
    return 1
  fi
  IFS='|' read -r unit_a_id unit_b_id unit_c_id <<< "$ids_line"
  for id in "$unit_a_id" "$unit_b_id" "$unit_c_id"; do
    if ! [[ "$id" =~ ^[0-9a-fA-F-]{36}$ ]]; then
      echo "[delivery-test] F45 Q2 issuance returned an invalid submission identity" >&2
      return 1
    fi
  done

  unit_a_token="$(fetch_token_for_user unit-a-demo)"
  unit_b_token="$(fetch_token_for_user unit-b-demo)"
  unit_c_token="$(fetch_token_for_user unit-c-demo)"
  F45_Q2_SUBMISSION_IDS=("$unit_a_id" "$unit_b_id" "$unit_c_id")
  F45_Q2_SUBMISSION_TOKENS=("$unit_a_token" "$unit_b_token" "$unit_c_token")

  for index in 0 1 2; do
    patch_payload="$(build_six_month_input_payload \
      "${F45_Q2_SUBMISSION_IDS[$index]}" \
      '100,110,120,130,140,150' \
      '20,20,20,20,20,20' \
      '0,0,0,0,0,0')"
    patch_response="$TMP_DIR/f45-q2-${run_number}-${index}-patch.body"
    patch_error="$TMP_DIR/f45-q2-${run_number}-${index}-patch.error"
    if ! patch_status="$(curl --silent --show-error \
      --connect-timeout 2 --max-time 20 \
      --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
      --request PATCH \
      --header 'content-type: application/json' \
      --header "Authorization: Bearer ${F45_Q2_SUBMISSION_TOKENS[$index]}" \
      --data "$patch_payload" \
      --output "$patch_response" --write-out '%{http_code}' \
      "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${F45_Q2_SUBMISSION_IDS[$index]}/cells" 2>"$patch_error")"; then
      echo "[delivery-test] F45 Q2 patch request failed for run=${run_number} index=${index}" >&2
      sed -n '1,4p' "$patch_error" >&2 || true
      return 1
    fi
    if [ "$patch_status" != '200' ]; then
      echo "[delivery-test] F45 Q2 patch returned HTTP ${patch_status} for run=${run_number} index=${index}" >&2
      cat "$patch_response" >&2
      return 1
    fi
  done
  echo "[delivery-test] F45 Q2 fresh submissions prepared run=${run_number} period=${period_code} count=3"
}

f45_q2_post_submit() {
  local token="$1"
  local submission_id="$2"
  local response_file="$3"
  local status_file="$4"
  local error_file="$5"
  curl --silent --show-error \
    --connect-timeout 2 --max-time "$F45_Q2_POST_MAX_TIME_SECONDS" \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data "{\"submissionId\":\"${submission_id}\",\"idempotencyKey\":\"$(new_idempotency_key)\",\"comment\":\"F45 concurrency barrier witness.\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/submit" \
    > "$status_file" 2> "$error_file"
}

f45_q2_observer_sample() {
  local submission_a="$1"
  local submission_b="$2"
  local submission_c="$3"
  local query="WITH target_jobs AS (
    SELECT id, state, data->>'submissionId' AS submission_id
      FROM pgboss.job
     WHERE name = 'tide-submit-recalc'
       AND data->>'submissionId' IN ('${submission_a}', '${submission_b}', '${submission_c}')
  ), target_submissions AS (
    SELECT unnest(ARRAY['${submission_a}'::uuid, '${submission_b}'::uuid, '${submission_c}'::uuid]) AS submission_id
  )
  SELECT
    (SELECT count(*)::int FROM target_jobs WHERE state IN ('created', 'active')),
    (SELECT count(DISTINCT a.pid)::int
       FROM pg_stat_activity a
       JOIN pg_locks blocked_lock ON blocked_lock.pid = a.pid AND blocked_lock.granted = FALSE
       JOIN pg_class relation ON relation.oid = blocked_lock.relation
      WHERE relation.relname = 'fact_value'
        AND a.datname = current_database()
        AND a.usename = 'tide_runtime'
        AND a.state = 'active'
        AND a.wait_event_type = 'Lock'
        AND a.pid <> pg_backend_pid()
        AND a.query ILIKE '%WITH RECURSIVE%'
        AND a.query ILIKE '%request_methods%'
        AND a.query ILIKE '%entity_scope%'),
    (SELECT count(DISTINCT e.submission_id)::int
       FROM submission_event e
       JOIN target_submissions target ON target.submission_id = e.submission_id
      WHERE e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
        AND e.from_state = 'DRAFT'
        AND e.to_state = 'PROCESSING');"
  if ! f35_run_observer_query "$query" 5s 1000; then
    return 1
  fi
  printf '%s' "$F35_OBSERVER_QUERY_OUTPUT" | sed -n '1p' | tr -d '[:space:]'
}

f45_q2_sample_loop() {
  set +e
  local label="$1"
  local submission_a="$2"
  local submission_b="$3"
  local submission_c="$4"
  local sample_file="$5"
  local stop_file="$6"
  local started_ms=''
  local now_ms=''
  local elapsed_ms=0
  local raw=''
  : > "$sample_file"
  if ! started_ms="$(f35_now_ms 2>/dev/null)"; then
    printf 'INVALID\n' >> "$sample_file"
    return 1
  fi
  while [ ! -e "$stop_file" ]; do
    if ! now_ms="$(f35_now_ms 2>/dev/null)" || ! [[ "$now_ms" =~ ^[0-9]+$ ]]; then
      printf 'INVALID\n' >> "$sample_file"
      break
    fi
    elapsed_ms=$((now_ms - started_ms))
    if [ "$elapsed_ms" -ge "$F45_Q2_DEADLINE_MS" ]; then
      printf '%s|DEADLINE\n' "$elapsed_ms" >> "$sample_file"
      break
    fi
    raw="$(f45_q2_observer_sample "$submission_a" "$submission_b" "$submission_c" 2>/dev/null || true)"
    if [[ "$raw" =~ ^[0-9]+\|[0-9]+\|[0-9]+$ ]]; then
      printf '%s|%s\n' "$now_ms" "$raw" >> "$sample_file"
    else
      printf '%s|INVALID\n' "$now_ms" >> "$sample_file"
    fi
    f45_q1_sleep
  done
  printf '[delivery-test] F45 Q2 observer stopped label=%s\n' "$label" >&2
}

f45_q2_terminal_witness() {
  local submission_a="$1"
  local submission_b="$2"
  local submission_c="$3"
  local query="SELECT
    count(*)::int,
    count(*) FILTER (WHERE state = 'SUBMITTED')::int,
    (SELECT count(DISTINCT e.submission_id)::int
       FROM submission_event e
      WHERE e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
        AND e.submission_id IN ('${submission_a}'::uuid, '${submission_b}'::uuid, '${submission_c}'::uuid)
        AND e.from_state = 'PROCESSING'
        AND e.to_state = 'SUBMITTED'),
    count(*) FILTER (WHERE state = 'PROCESSING')::int
    FROM submission
   WHERE tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
     AND submission_id IN ('${submission_a}'::uuid, '${submission_b}'::uuid, '${submission_c}'::uuid);"
  kubectl exec --namespace "$NAMESPACE" deployment/postgresql -- \
    env PGPASSWORD=tide_dev_password PGOPTIONS='-c statement_timeout=1000' \
      psql --host=127.0.0.1 --username=tide --dbname=tide \
        --set=ON_ERROR_STOP=1 --tuples-only --no-align --field-separator='|' --pset=pager=off \
        --command="$query" 2>/dev/null | sed -n '1p' | tr -d '[:space:]'
}

f45_q2_barrier_release() {
  if [ "${F45_Q2_BARRIER_FD_OPEN:-0}" -eq 1 ]; then
    printf 'COMMIT;\n' >&9 2>/dev/null || true
    exec 9>&- 2>/dev/null || true
    F45_Q2_BARRIER_FD_OPEN=0
    F45_Q2_TRAP_WATCHED=1
    echo "[delivery-test] F45_Q2_TRAP_COMMIT=COMMIT label=${F45_Q2_CASE_LABEL:-unknown}"
  fi
}

f45_q2_barrier_exit_trap() {
  local exit_code=$?
  local post_ok=1
  local terminal_ok=0
  local pod_stable=0
  local barrier_rc=0
  local terminal=''
  local terminal_rows=0
  local terminal_submitted=0
  local terminal_events=0
  local terminal_processing=0
  local post_index=0
  local post_status=''
  local post_response_file=''
  trap - EXIT ERR
  set +e
  if [ -n "${F45_Q2_STOP_FILE:-}" ]; then
    : > "$F45_Q2_STOP_FILE"
  fi
  if [ -n "${F45_Q2_SAMPLER_PID:-}" ]; then
    wait "$F45_Q2_SAMPLER_PID" >/dev/null 2>&1 || true
  fi
  f45_q2_barrier_release
  if [ -n "${F45_Q2_BARRIER_PID:-}" ]; then
    wait "$F45_Q2_BARRIER_PID" >/dev/null 2>&1 || barrier_rc=$?
  fi
  for post_index in 0 1 2; do
    if [ -n "${F45_Q2_POST_PIDS[$post_index]:-}" ]; then
      wait "${F45_Q2_POST_PIDS[$post_index]}" >/dev/null 2>&1 || post_ok=0
    else
      post_ok=0
    fi
    post_status=''
    post_response_file="${F45_Q2_POST_RESPONSE_FILES[$post_index]:-}"
    if [ -f "${F45_Q2_POST_STATUS_FILES[$post_index]:-}" ]; then
      post_status="$(tr -d '[:space:]' < "${F45_Q2_POST_STATUS_FILES[$post_index]}")"
    fi
    if [ "$post_status" != '201' ] || [ -z "$post_response_file" ] || [ ! -s "$post_response_file" ] || ! node -e "
      const response = JSON.parse(require('node:fs').readFileSync('${post_response_file}', 'utf8'));
      if (response.submission?.state !== 'PROCESSING' || response.event?.toState !== 'PROCESSING') process.exit(1);
    " 2>/dev/null; then
      post_ok=0
    fi
  done
  for _ in $(seq 1 400); do
    terminal="$(f45_q2_terminal_witness "${F45_Q2_SUBMISSION_IDS[0]}" "${F45_Q2_SUBMISSION_IDS[1]}" "${F45_Q2_SUBMISSION_IDS[2]}" 2>/dev/null || true)"
    if [[ "$terminal" =~ ^[0-9]+\|[0-9]+\|[0-9]+\|[0-9]+$ ]]; then
      IFS='|' read -r terminal_rows terminal_submitted terminal_events terminal_processing <<< "$terminal"
      if [ "$terminal_rows" -eq 3 ] && [ "$terminal_submitted" -eq 3 ] && [ "$terminal_events" -eq 3 ]; then
        terminal_ok=1
        break
      fi
    fi
    f45_q1_sleep
  done
  if f35_capture_pod_witness; then
    if f35_pod_witnesses_equal "$F45_Q2_POD_BEFORE_JSON" "$F35_CAPTURED_POD_WITNESS_JSON"; then
      pod_stable=1
    fi
  fi
  if [ "$post_ok" -ne 1 ] || [ "$terminal_ok" -ne 1 ] || [ "$pod_stable" -ne 1 ] || [ "$barrier_rc" -ne 0 ]; then
    exit_code=1
  fi
  printf '%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s\n' \
    "$F45_Q2_CASE_LABEL" "$F45_Q2_CASE_CEILING" \
    "${F45_Q2_CASE_ATTEMPTED:-0}" "${F45_Q2_CASE_ADMITTED:-0}" "${F45_Q2_CASE_WAITING:-0}" \
    "${F45_Q2_CASE_CLAIMS:-0}" "${F45_Q2_CASE_PROCESSING_REACHED:-0}" \
    "$post_ok" "$terminal_submitted" "$terminal_events" "$pod_stable" \
    "${F45_Q2_TRAP_WATCHED:-0}" "${F45_Q2_CASE_SAMPLE_COUNT:-0}" \
    "${F45_Q2_CASE_BARRIER_READY:-0}" "$exit_code" > "$F45_Q2_RESULT_FILE"
  echo "[delivery-test] F45_Q2_RESULT label=${F45_Q2_CASE_LABEL} ceiling=${F45_Q2_CASE_CEILING} attempted=${F45_Q2_CASE_ATTEMPTED:-0} admitted=${F45_Q2_CASE_ADMITTED:-0} waiting=${F45_Q2_CASE_WAITING:-0} claims=${F45_Q2_CASE_CLAIMS:-0} terminalSubmitted=${terminal_submitted} podStable=${pod_stable} trapWatched=${F45_Q2_TRAP_WATCHED:-0}"
  exit "$exit_code"
}

f45_q2_barrier_err_trap() {
  f45_q2_barrier_release
}

f45_q2_run_case() (
  local parent_token="$1"
  local run_number="$2"
  local label="$3"
  local ceiling="$4"
  local expected_admitted="$5"
  local sample_file="$TMP_DIR/f45-q2-${label}.samples"
  local stop_file="$TMP_DIR/f45-q2-${label}.stop"
  local result_file="$TMP_DIR/f45-q2-${label}.result"
  local barrier_fifo="$TMP_DIR/f45-q2-${label}.fifo"
  local barrier_output="$TMP_DIR/f45-q2-${label}.barrier.out"
  local barrier_error="$TMP_DIR/f45-q2-${label}.barrier.err"
  local barrier_ready=0
  local barrier_pid=''
  local sampler_pid=''
  local latest=''
  local summary=''
  local attempted=0
  local admitted=0
  local claims=0
  local waiting=0
  local reached_processing=0
  local reached_attempts=0
  local index=0
  local post_response=''
  local post_status=''
  local post_error=''
  local post_pid=''
  local response_file=''
  local status_file=''
  local error_file=''
  local start_ms=''
  local now_ms=''
  local elapsed_ms=0
  local case_rc=1
  local redirection=''

  F45_Q2_CASE_LABEL="$label"
  F45_Q2_CASE_CEILING="$ceiling"
  F45_Q2_RESULT_FILE="$result_file"
  F45_Q2_BARRIER_PID=''
  F45_Q2_SAMPLER_PID=''
  F45_Q2_STOP_FILE="$stop_file"
  F45_Q2_BARRIER_FD_OPEN=0
  F45_Q2_TRAP_WATCHED=0
  F45_Q2_POST_PIDS=()
  F45_Q2_POST_RESPONSE_FILES=()
  F45_Q2_POST_STATUS_FILES=()
  F45_Q2_POST_ERROR_FILES=()
  F45_Q2_CASE_ATTEMPTED=0
  F45_Q2_CASE_ADMITTED=0
  F45_Q2_CASE_WAITING=0
  F45_Q2_CASE_CLAIMS=0
  F45_Q2_CASE_PROCESSING_REACHED=0
  F45_Q2_CASE_SAMPLE_COUNT=0
  F45_Q2_CASE_BARRIER_READY=0
  rm -f "$result_file" "$sample_file" "$stop_file" "$barrier_fifo" "$barrier_output" "$barrier_error"

  if ! f45_prepare_q2_submissions "$parent_token" "$run_number"; then
    return 1
  fi

  trap 'f45_q2_barrier_exit_trap' EXIT
  trap 'f45_q2_barrier_err_trap' ERR
  if ! mkfifo "$barrier_fifo"; then
    return 1
  fi
  if ! exec 9<> "$barrier_fifo"; then
    return 1
  fi
  F45_Q2_BARRIER_FD_OPEN=1
  (
    # Do not let the barrier child inherit the parent's read/write FIFO fd;
    # otherwise its copy keeps the FIFO open after COMMIT and psql never sees
    # EOF, leaving the EXIT trap blocked on wait.
    exec 9>&-
    kubectl exec -i --namespace "$NAMESPACE" deployment/postgresql -- \
      env PGPASSWORD=tide_dev_password psql --host=127.0.0.1 --username=tide --dbname=tide \
        --set=ON_ERROR_STOP=1 --tuples-only --no-align --pset=pager=off \
        < "$barrier_fifo" > "$barrier_output" 2> "$barrier_error"
  ) &
  barrier_pid="$!"
  F45_Q2_BARRIER_PID="$barrier_pid"
  printf 'BEGIN;\nLOCK TABLE fact_value IN ACCESS EXCLUSIVE MODE;\nSELECT '\''F45_BARRIER_LOCKED'\'';\n' >&9
  for _ in $(seq 1 400); do
    if grep -Fq 'F45_BARRIER_LOCKED' "$barrier_output" 2>/dev/null; then
      barrier_ready=1
      break
    fi
    if ! kill -0 "$barrier_pid" 2>/dev/null; then
      echo '[delivery-test] F45 Q2 barrier psql exited before acquiring fact_value lock' >&2
      sed -n '1,8p' "$barrier_error" >&2 || true
      return 1
    fi
    f45_q1_sleep
  done
  if [ "$barrier_ready" -ne 1 ]; then
    echo '[delivery-test] F45 Q2 barrier did not report fact_value lock before deadline' >&2
    return 1
  fi
  F45_Q2_CASE_BARRIER_READY=1
  if ! f35_capture_pod_witness; then
    echo '[delivery-test] F45 Q2 could not capture the pre-submit pod witness' >&2
    return 1
  fi
  F45_Q2_POD_BEFORE_JSON="$F35_CAPTURED_POD_WITNESS_JSON"

  f45_q2_sample_loop "$label" "${F45_Q2_SUBMISSION_IDS[0]}" "${F45_Q2_SUBMISSION_IDS[1]}" "${F45_Q2_SUBMISSION_IDS[2]}" "$sample_file" "$stop_file" &
  sampler_pid="$!"
  F45_Q2_SAMPLER_PID="$sampler_pid"
  for index in 0 1 2; do
    response_file="$TMP_DIR/f45-q2-${label}-${index}.response"
    status_file="$TMP_DIR/f45-q2-${label}-${index}.status"
    error_file="$TMP_DIR/f45-q2-${label}-${index}.error"
    F45_Q2_POST_RESPONSE_FILES[$index]="$response_file"
    F45_Q2_POST_STATUS_FILES[$index]="$status_file"
    F45_Q2_POST_ERROR_FILES[$index]="$error_file"
    f45_q2_post_submit "${F45_Q2_SUBMISSION_TOKENS[$index]}" "${F45_Q2_SUBMISSION_IDS[$index]}" "$response_file" "$status_file" "$error_file" &
    post_pid="$!"
    F45_Q2_POST_PIDS[$index]="$post_pid"
  done

  start_ms="$(f35_now_ms)"
  for _ in $(seq 1 400); do
    latest="$(tail -n 1 "$sample_file" 2>/dev/null || true)"
    if [[ "$latest" =~ ^[0-9]+\|([0-9]+)\|([0-9]+)\|([0-9]+)$ ]]; then
      reached_attempts="${BASH_REMATCH[1]}"
      admitted="${BASH_REMATCH[2]}"
      claims="${BASH_REMATCH[3]}"
      if [ "$reached_attempts" -eq 3 ] && [ "$claims" -eq 3 ]; then
        reached_processing=1
        # Keep sampling until the ceiling's worth of admissions has actually
        # been seen. Attempt-arrival and the PROCESSING claim happen before the
        # queue worker calls limiter.acquire(), so stopping on them samples an
        # instant when only the first recalculation can have been admitted. CI
        # run 33317496664 took exactly one sample that way and reported
        # admitted=1 under ceiling 2. The deadline below still bounds this, and
        # the summary already takes the high-water mark, so a genuine limiter
        # regression still fails: it simply never reaches expected_admitted.
        if [ "$admitted" -ge "$expected_admitted" ]; then
          break
        fi
      fi
    fi
    now_ms="$(f35_now_ms)"
    elapsed_ms=$((now_ms - start_ms))
    if [ "$elapsed_ms" -ge "$F45_Q2_DEADLINE_MS" ]; then
      break
    fi
    f45_q1_sleep
  done
  : > "$stop_file"
  if ! wait "$sampler_pid"; then :; fi
  if ! summary="$(F45_Q2_SAMPLE_FILE="$sample_file" node -e '
    const fs = require("node:fs");
    const lines = fs.readFileSync(process.env.F45_Q2_SAMPLE_FILE, "utf8").trim().split(/\r?\n/u);
    const rows = lines.map((line) => line.split("|"))
      .filter((parts) => parts.length === 4 && parts.slice(1).every((value) => /^\d+$/u.test(value)))
      .map((parts) => ({ attempted: Number(parts[1]), admitted: Number(parts[2]), claims: Number(parts[3]) }));
    const max = (field) => rows.reduce((value, row) => Math.max(value, row[field]), 0);
    process.stdout.write(`${max("attempted")}|${max("admitted")}|${max("claims")}|${rows.length}`);
  ' 2>/dev/null)"; then
    summary='0|0|0|0'
  fi
  IFS='|' read -r attempted admitted claims F45_Q2_CASE_SAMPLE_COUNT <<< "$summary"
  waiting=$((attempted - admitted))
  F45_Q2_CASE_ATTEMPTED="$attempted"
  F45_Q2_CASE_ADMITTED="$admitted"
  F45_Q2_CASE_WAITING="$waiting"
  F45_Q2_CASE_CLAIMS="$claims"
  F45_Q2_CASE_PROCESSING_REACHED="$reached_processing"
  if [ "$attempted" -eq 3 ] && [ "$claims" -eq 3 ]; then
    F45_Q2_CASE_PROCESSING_REACHED=3
    if f45_assert_q2_counts "$label" "$expected_admitted" "$attempted" "$admitted" "$waiting"; then
      case_rc=0
    fi
  else
    echo "[delivery-test] F45 Q2 attempt-arrived/barrier sample incomplete label=${label} attempted=${attempted} claims=${claims}" >&2
  fi
  exit "$case_rc"
)

f45_q2_record_result() {
  local result_file="$1"
  local include_in_runs="${2:-1}"
  local label=''
  local ceiling=''
  local attempted=''
  local admitted=''
  local waiting=''
  local claims=''
  local processing_reached=''
  local post_ok=''
  local terminal_submitted=''
  local terminal_events=''
  local pod_stable=''
  local trap_watched=''
  local sample_count=''
  local barrier_ready=''
  local case_rc=''
  if [ ! -s "$result_file" ]; then
    echo "[delivery-test] F45 Q2 result file missing: ${result_file}" >&2
    return 1
  fi
  IFS='|' read -r label ceiling attempted admitted waiting claims processing_reached \
    post_ok terminal_submitted terminal_events pod_stable trap_watched sample_count barrier_ready case_rc \
    < "$result_file"
  F45_LAST_Q2_LABEL="$label"
  F45_LAST_Q2_CEILING="$ceiling"
  F45_LAST_Q2_ATTEMPTED="$attempted"
  F45_LAST_Q2_ADMITTED="$admitted"
  F45_LAST_Q2_WAITING="$waiting"
  F45_LAST_Q2_CLAIMS="$claims"
  F45_LAST_Q2_PROCESSING_REACHED="$processing_reached"
  F45_LAST_Q2_POST_OK="$post_ok"
  F45_LAST_Q2_TERMINAL_SUBMITTED="$terminal_submitted"
  F45_LAST_Q2_TERMINAL_EVENTS="$terminal_events"
  F45_LAST_Q2_POD_STABLE="$pod_stable"
  F45_LAST_Q2_TRAP_WATCHED="$trap_watched"
  F45_LAST_Q2_SAMPLE_COUNT="$sample_count"
  F45_LAST_Q2_BARRIER_READY="$barrier_ready"
  F45_LAST_Q2_CASE_RC="$case_rc"
  printf '[delivery-test] F45_Q2_RECEIPT label=%s ceiling=%s attempted=%s admitted=%s waiting=%s claims=%s processingReached=%s postOk=%s terminalSubmitted=%s terminalEvents=%s podStable=%s trapWatched=%s samples=%s barrierReady=%s caseRc=%s\n' \
    "$label" "$ceiling" "$attempted" "$admitted" "$waiting" "$claims" "$processing_reached" \
    "$post_ok" "$terminal_submitted" "$terminal_events" "$pod_stable" "$trap_watched" "$sample_count" "$barrier_ready" "$case_rc"
  if [ "$include_in_runs" -eq 1 ]; then
    F45_Q2_RUN_RECORDS+=("${attempted}/${admitted}/${waiting}")
  fi
  F45_Q2_CLAIM_REACHED_PROCESSING="$claims"
  if [ "$trap_watched" -ne 1 ]; then F45_Q2_TRAP_WATCHED=0; fi
  if [ "$post_ok" -ne 1 ] || [ "$terminal_submitted" -ne 3 ] || [ "$terminal_events" -ne 3 ] || [ "$pod_stable" -ne 1 ] || [ "$barrier_ready" -ne 1 ]; then
    return 1
  fi
  return 0
}

f45_run_q2_suite() {
  local parent_token="$1"
  local run_number=0
  local case_rc=0
  local result_file=''
  local red_rc=0

  F45_Q2_RUN_RECORDS=()
  F45_Q2_TRAP_WATCHED=1
  F45_Q2_CLAIM_REACHED_PROCESSING=0
  F45_P2_RED_WATCHED=0
  F45_P2_CEILING_ONE_TRIPLE='NOT_RUN'
  F45_P3_THREE_OF_THREE=0

  for run_number in 1 2 3; do
    result_file="$TMP_DIR/f45-q2-ceiling-two-run${run_number}.result"
    if f45_q2_run_case "$parent_token" "$run_number" "ceiling-two-run${run_number}" 2 2; then
      case_rc=0
    else
      case_rc=$?
    fi
    if ! f45_q2_record_result "$result_file"; then
      echo "[delivery-test] F45 Q2 ceiling-two run ${run_number} failed terminal/pod witness validation" >&2
      return 1
    fi
    if [ "$case_rc" -ne 0 ]; then
      F45_Q2_REGRESSION_FOUND=1
      echo "[delivery-test] LIMITER_REGRESSION_FOUND ceiling=2 run=${run_number}" >&2
      return 2
    fi
  done
  F45_P3_THREE_OF_THREE=1

  if ! upgrade_submit_timeout 1 1; then
    echo '[delivery-test] F45 Q2 could not apply the ceiling-one control setting' >&2
    return 1
  fi
  result_file="$TMP_DIR/f45-q2-ceiling-one-control.result"
  if f45_q2_run_case "$parent_token" 4 ceiling-one-control 1 2; then
    red_rc=0
  else
    red_rc=$?
  fi
  if [ "$red_rc" -eq 0 ]; then
    echo '[delivery-test] F45 P2 watched-red control did not fail under ceiling one' >&2
    return 1
  fi
  if ! f45_q2_record_result "$result_file" 0; then
    echo '[delivery-test] F45 P2 watched-red control lost terminal/pod witness validity' >&2
    return 1
  fi
  F45_P2_RED_WATCHED=1
  echo '[delivery-test] F45_P2_RED_WATCHED=YES reason=RESOLVER_CONCURRENCY_NOT_TWO'

  result_file="$TMP_DIR/f45-q2-ceiling-one-restored.result"
  if ! f45_q2_run_case "$parent_token" 5 ceiling-one-restored 1 1; then
    echo '[delivery-test] F45 P2 restored ceiling-one assertion failed' >&2
    return 1
  fi
  if ! f45_q2_record_result "$result_file" 0; then
    echo '[delivery-test] F45 P2 restored ceiling-one terminal/pod witness invalid' >&2
    return 1
  fi
  F45_P2_CEILING_ONE_TRIPLE="${F45_LAST_Q2_ATTEMPTED}/${F45_LAST_Q2_ADMITTED}/${F45_LAST_Q2_WAITING}"
  if [ "$F45_P2_CEILING_ONE_TRIPLE" != '3/1/2' ]; then
    echo "[delivery-test] F45 P2 restored ceiling-one triple invalid: ${F45_P2_CEILING_ONE_TRIPLE}" >&2
    return 1
  fi
  echo "[delivery-test] F45 P2 restored ceiling-one triple=${F45_P2_CEILING_ONE_TRIPLE}"

  if ! upgrade_submit_timeout 1 2; then
    echo '[delivery-test] F45 Q2 could not restore the production ceiling before F36' >&2
    return 1
  fi
  echo "[delivery-test] F45 Q2 three ceiling-two runs=${F45_Q2_RUN_RECORDS[*]} claimsReached=${F45_Q2_CLAIM_REACHED_PROCESSING}"
}

f35_capture_pod_witness() {
  local pod_payload=''
  local parsed=''
  F35_POD_CAPTURE_ERROR=''

  if ! pod_payload="$(kubectl get pods \
    --namespace "$NAMESPACE" \
    --output=json \
    --request-timeout=5s 2>/dev/null)"; then
    F35_POD_CAPTURE_ERROR='kubectl_get_pods_failed'
    F35_CAPTURED_POD_WITNESS_JSON='null'
    return 1
  fi
  if ! parsed="$(printf '%s' "$pod_payload" | F35_RELEASE_NAME="$RELEASE_NAME" node -e '
    let input = "";
    process.stdin.on("data", (chunk) => input += chunk).on("end", () => {
      let payload;
      try {
        payload = JSON.parse(input);
      } catch {
        process.exit(1);
      }
      const release = process.env.F35_RELEASE_NAME;
      const records = (items) => items.map((pod) => {
        const statuses = [
          ...(pod.status?.initContainerStatuses ?? []),
          ...(pod.status?.containerStatuses ?? []),
        ];
        const uid = pod.metadata?.uid;
        const name = pod.metadata?.name;
        if (typeof uid !== "string" || uid.length === 0 || typeof name !== "string") process.exit(1);
        const restartCount = statuses.reduce((total, status) => total + Number(status.restartCount ?? 0), 0);
        if (!Number.isInteger(restartCount) || restartCount < 0) process.exit(1);
        return {
          name,
          uid,
          restartCount,
        };
      }).sort((left, right) => left.name.localeCompare(right.name));
      const items = payload.items ?? [];
      const api = records(items.filter((pod) => {
        const labels = pod.metadata?.labels ?? {};
        return labels["app.kubernetes.io/instance"] === release
          && labels["app.kubernetes.io/component"] === "api";
      }));
      const postgres = records(items.filter((pod) => {
        const labels = pod.metadata?.labels ?? {};
        return labels["app.kubernetes.io/name"] === "tide-delivery-postgresql";
      }));
      if (api.length === 0 || postgres.length === 0) process.exit(1);
      process.stdout.write(JSON.stringify({ api, postgres }));
    });
  ' 2>/dev/null)"; then
    F35_POD_CAPTURE_ERROR='pod_payload_invalid'
    F35_CAPTURED_POD_WITNESS_JSON='null'
    return 1
  fi
  F35_CAPTURED_POD_WITNESS_JSON="$parsed"
  return 0
}

f35_pod_witnesses_equal() {
  local before="$1"
  local after="$2"
  if ! F35_POD_BEFORE="$before" F35_POD_AFTER="$after" node -e '
    let before;
    let after;
    try {
      before = JSON.parse(process.env.F35_POD_BEFORE);
      after = JSON.parse(process.env.F35_POD_AFTER);
    } catch {
      process.exit(1);
    }
    if (!before || !after || JSON.stringify(before.api) !== JSON.stringify(after.api)
      || JSON.stringify(before.postgres) !== JSON.stringify(after.postgres)) process.exit(1);
  ' 2>/dev/null; then
    return 1
  fi
  return 0
}

f35_capture_postgres_cgroup() {
  local cgroup_payload=''
  local parsed=''
  F35_CGROUP_CAPTURE_ERROR=''
  if ! cgroup_payload="$(kubectl exec --namespace "$NAMESPACE" \
    --request-timeout=5s deployment/postgresql -- \
    sh -c 'for candidate in /sys/fs/cgroup/cpu.stat /sys/fs/cgroup/cpu/cpu.stat; do
      if [ -r "$candidate" ]; then cat "$candidate"; exit 0; fi;
    done
    exit 1' 2>/dev/null)"; then
    F35_CGROUP_CAPTURE_ERROR='kubectl_exec_cgroup_failed'
    F35_CAPTURED_CGROUP_JSON='null'
    return 1
  fi
  if ! parsed="$(printf '%s' "$cgroup_payload" | node -e '
    let input = "";
    process.stdin.on("data", (chunk) => input += chunk).on("end", () => {
      const values = Object.fromEntries(input.trim().split(/\r?\n/u)
        .filter(Boolean)
        .map((line) => line.trim().split(/\s+/u)));
      const nrThrottled = values.nr_throttled;
      const throttledUsec = values.throttled_usec;
      if (!/^\d+$/u.test(nrThrottled ?? "") || !/^\d+$/u.test(throttledUsec ?? "")) process.exit(1);
      process.stdout.write(JSON.stringify({
        nrThrottled: Number(nrThrottled),
        throttledUsec: Number(throttledUsec),
      }));
    });
  ' 2>/dev/null)"; then
    F35_CGROUP_CAPTURE_ERROR='cgroup_cpu_stat_missing_throttled_usec'
    F35_CAPTURED_CGROUP_JSON='null'
    return 1
  fi
  F35_CAPTURED_CGROUP_JSON="$parsed"
  return 0
}

f35_compute_cgroup_delta() {
  F35_FORCED_CGROUP_DELTA_JSON='null'
  F35_FORCED_CGROUP_DELTA_REASON=''
  if [ "$F35_FORCED_CGROUP_BEFORE_JSON" = 'null' ] || [ "$F35_FORCED_CGROUP_AFTER_JSON" = 'null' ]; then
    F35_FORCED_CGROUP_DELTA_REASON='cgroup_sample_unavailable'
    return 0
  fi
  local delta=''
  if ! delta="$(F35_CGROUP_BEFORE="$F35_FORCED_CGROUP_BEFORE_JSON" \
    F35_CGROUP_AFTER="$F35_FORCED_CGROUP_AFTER_JSON" node -e '
      let before;
      let after;
      try {
        before = JSON.parse(process.env.F35_CGROUP_BEFORE);
        after = JSON.parse(process.env.F35_CGROUP_AFTER);
      } catch {
        process.exit(1);
      }
      if (!before || !after || after.nrThrottled < before.nrThrottled
        || after.throttledUsec < before.throttledUsec) process.exit(1);
      process.stdout.write(JSON.stringify({
        nrThrottledDelta: after.nrThrottled - before.nrThrottled,
        throttledUsecDelta: after.throttledUsec - before.throttledUsec,
      }));
    ' 2>/dev/null)"; then
    F35_FORCED_CGROUP_DELTA_REASON='cgroup_counter_invalid'
    return 0
  fi
  F35_FORCED_CGROUP_DELTA_JSON="$delta"
}

f35_run_observer_query() {
  local query="$1"
  local request_timeout="${2:-5s}"
  local statement_timeout_ms="${3:-1000}"
  F35_OBSERVER_QUERY_OUTPUT=''
  if ! F35_OBSERVER_QUERY_OUTPUT="$(kubectl exec --namespace "$NAMESPACE" \
    --request-timeout="$request_timeout" deployment/postgresql -- \
    env PGPASSWORD=tide_dev_password PGOPTIONS="-c statement_timeout=${statement_timeout_ms}" \
      psql --host=127.0.0.1 --username=tide --dbname=tide \
        --set=ON_ERROR_STOP=1 --tuples-only --no-align --quiet --pset=pager=off \
        --command="$query" 2>/dev/null)"; then
    F35_OBSERVER_QUERY_OUTPUT=''
    return 1
  fi
  return 0
}

f35_normalize_observer_sample() {
  local raw="$1"
  local job_id="$2"
  local submission_id="$3"
  local normalized=''
  if ! normalized="$(printf '%s' "$raw" | \
    F35_EXPECTED_JOB_ID="$job_id" F35_EXPECTED_SUBMISSION_ID="$submission_id" \
    F35_EXPECTED_TENANT_ID="$F35_DELIVERY_TENANT_ID" node -e '
      let input = "";
      process.stdin.on("data", (chunk) => input += chunk).on("end", () => {
        const lines = input.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
        if (lines.length !== 1) process.exit(1);
        let record;
        try {
          record = JSON.parse(lines[0]);
        } catch {
          process.exit(1);
        }
        const invalid = [];
        const expectedJobId = process.env.F35_EXPECTED_JOB_ID;
        const expectedSubmissionId = process.env.F35_EXPECTED_SUBMISSION_ID;
        const expectedTenantId = process.env.F35_EXPECTED_TENANT_ID;
        if (!record || Array.isArray(record) || typeof record !== "object") invalid.push("record");
        if (record.jobId !== expectedJobId || record.name !== "tide-submit-recalc") invalid.push("job");
        if (record.dataType !== "object" || record.dataTenantId !== expectedTenantId
          || record.dataSubmissionId !== expectedSubmissionId) invalid.push("data");
        if (record.claimEventCount !== 1 || record.claimEventId !== expectedJobId) invalid.push("claim");
        if (record.submissionRowCount !== 1) invalid.push("submission");
        if (!Number.isInteger(record.terminalEventCount) || record.terminalEventCount < 0) invalid.push("terminal");
        if (!["created", "retry", "active", "completed", "cancelled", "failed"].includes(record.jobState)) invalid.push("state");
        if (record.outputType !== null && record.outputType !== "object") invalid.push("output");
        if (record.outputCode !== null && typeof record.outputCode !== "string") invalid.push("output_code");
        for (const key of ["terminalEventId", "terminalEventFailureCode", "latestEventId", "latestFailureCode", "submissionState"]) {
          if (record[key] !== null && typeof record[key] !== "string") invalid.push(key);
        }
        if (!Number.isInteger(record.activeResolverSessions) || record.activeResolverSessions < 0) invalid.push("resolver_sessions");
        if (record.jobState === "failed" && (record.outputType !== "object" || record.outputCode !== "57014")) invalid.push("failed_output");
        if (invalid.length > 0) process.exit(1);
        process.stdout.write(JSON.stringify(record));
      });
    ' 2>/dev/null)"; then
    F35_NORMALIZED_SAMPLE_JSON=''
    return 1
  fi
  F35_NORMALIZED_SAMPLE_JSON="$normalized"
  return 0
}

f35_sample_fields() {
  F35_NORMALIZED_JSON="$1" node -e '
    const record = JSON.parse(process.env.F35_NORMALIZED_JSON);
    const nullable = (value) => value === null ? "__NULL__" : String(value);
    const fields = [
      "jobState", "submissionState", "claimEventCount", "claimEventId",
      "submissionRowCount", "terminalEventCount", "terminalEventId",
      "terminalEventFailureCode", "latestEventId", "latestFailureCode",
      "outputType", "outputCode", "activeResolverSessions",
    ];
    process.stdout.write(fields.map((field) => nullable(record[field])).join("|"));
  '
}

f35_fail_summary_serialization() {
  F35_SUMMARY_SERIALIZATION_FAILED=1
  F35_FORCED_OBSERVATION_OUTCOME='INVALID'
  F35_FORCED_INVALID_REASONS=('SUMMARY_SERIALIZATION_FAILED')
  F35_FORCED_FAILURE=1
  F35_SUMMARY_EMITTED=1
  printf 'F35_SUMMARY {"diagnostic":"F35","observer":"database","observationOutcome":"INVALID","invalidReasons":["SUMMARY_SERIALIZATION_FAILED"]}\n'
  return 1
}

f35_emit_summary() {
  if [ "$F35_SUMMARY_EMITTED" -eq 1 ]; then
    if [ "$F35_SUMMARY_SERIALIZATION_FAILED" -eq 1 ]; then
      return 1
    fi
    return 0
  fi
  local invalid_json=''
  local summary=''
  if ! invalid_json="$(printf '%s\n' "${F35_FORCED_INVALID_REASONS[@]-}" | node -e '
    let input = "";
    process.stdin.on("data", (chunk) => input += chunk).on("end", () => {
      process.stdout.write(JSON.stringify(input.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean)));
    });
  ')"; then
    f35_fail_summary_serialization
    return 1
  fi
  if ! summary="$(F35_SUMMARY_INVALID_REASONS="$invalid_json" \
    F35_SUMMARY_PODS_AFTER_ROLLOUT="$F35_FORCED_POD_AFTER_ROLLOUT_JSON" \
    F35_SUMMARY_PODS_BEFORE_POST="$F35_FORCED_POD_BEFORE_POST_JSON" \
    F35_SUMMARY_PODS_AFTER_TERMINAL="$F35_FORCED_POD_AFTER_TERMINAL_JSON" \
    F35_SUMMARY_CGROUP_BEFORE="$F35_FORCED_CGROUP_BEFORE_JSON" \
    F35_SUMMARY_CGROUP_AFTER="$F35_FORCED_CGROUP_AFTER_JSON" \
    F35_SUMMARY_CGROUP_DELTA="$F35_FORCED_CGROUP_DELTA_JSON" \
    F35_SUMMARY_CGROUP_BEFORE_REASON="$F35_FORCED_CGROUP_BEFORE_REASON" \
    F35_SUMMARY_CGROUP_AFTER_REASON="$F35_FORCED_CGROUP_AFTER_REASON" \
    F35_SUMMARY_CGROUP_DELTA_REASON="$F35_FORCED_CGROUP_DELTA_REASON" \
    F35_SUMMARY_INVALID_OUTCOME="$F35_FORCED_OBSERVATION_OUTCOME" \
    F35_SUMMARY_SUBMISSION_ID="$F35_FORCED_SUBMISSION_ID" \
    F35_SUMMARY_JOB_ID="$F35_FORCED_JOB_ID" \
    F35_SUMMARY_TERMINAL_SUBMISSION_STATE="$F35_FORCED_TERMINAL_SUBMISSION_STATE" \
    F35_SUMMARY_TERMINAL_EVENT_FAILURE_CODE="$F35_FORCED_TERMINAL_EVENT_FAILURE_CODE" \
    F35_SUMMARY_TERMINAL_JOB_STATE="$F35_FORCED_TERMINAL_PGBOSS_STATE" \
    F35_SUMMARY_TERMINAL_OUTPUT_CODE="$F35_FORCED_TERMINAL_PGBOSS_OUTPUT_CODE" \
    F35_SUMMARY_FINAL_HTTP_STATUS="$F35_FORCED_FINAL_HTTP_STATUS" \
    F35_SUMMARY_FINAL_STATE="$F35_FORCED_FINAL_STATE" \
    F35_SUMMARY_FINAL_FAILURE_CODE="$F35_FORCED_FINAL_FAILURE_CODE" \
    F35_SUMMARY_FINAL_DETAIL_GET_COUNT="$F35_FORCED_FINAL_DETAIL_GET_COUNT" \
    F35_SUMMARY_DETAIL_POLLS="$F35_FORCED_DETAIL_POLLS" \
    F35_SUMMARY_ELAPSED_MS="$F35_FORCED_ELAPSED_MS" \
    F35_SUMMARY_SAMPLE_COUNT="$F35_FORCED_SAMPLE_COUNT" \
    F35_SUMMARY_MAX_RESOLVER_SESSIONS="$F35_FORCED_MAX_RESOLVER_SESSIONS" \
    F35_SUMMARY_CADENCE_MS="$F45_Q1_POLL_DELAY_MS" \
    node -e '
      const nullable = (name) => process.env[name] === "" ? null : process.env[name];
      const json = (name) => JSON.parse(process.env[name]);
      const integerOrNull = (name) => process.env[name] === "" ? null : Number(process.env[name]);
      const beforeReason = nullable("F35_SUMMARY_CGROUP_BEFORE_REASON");
      const afterReason = nullable("F35_SUMMARY_CGROUP_AFTER_REASON");
      const deltaReason = nullable("F35_SUMMARY_CGROUP_DELTA_REASON");
      const unavailableReason = [beforeReason, afterReason, deltaReason].filter(Boolean).join(",") || null;
      const summary = {
        diagnostic: "F35",
        tenantId: "00000000-0000-4000-8000-000000000001",
        submissionId: process.env.F35_SUMMARY_SUBMISSION_ID || null,
        jobId: process.env.F35_SUMMARY_JOB_ID || null,
        observer: "database",
        detailPollsBeforeTerminal: Number(process.env.F35_SUMMARY_DETAIL_POLLS),
        elapsedMs: integerOrNull("F35_SUMMARY_ELAPSED_MS"),
        sampleCount: Number(process.env.F35_SUMMARY_SAMPLE_COUNT),
        cadenceMs: Number(process.env.F35_SUMMARY_CADENCE_MS),
        deadlineMs: 100000,
        terminalSubmissionState: nullable("F35_SUMMARY_TERMINAL_SUBMISSION_STATE"),
        terminalEventFailureCode: nullable("F35_SUMMARY_TERMINAL_EVENT_FAILURE_CODE"),
        terminalPgBossState: nullable("F35_SUMMARY_TERMINAL_JOB_STATE"),
        terminalPgBossOutputCode: nullable("F35_SUMMARY_TERMINAL_OUTPUT_CODE"),
        finalIngressHttpStatus: integerOrNull("F35_SUMMARY_FINAL_HTTP_STATUS"),
        finalIngressState: nullable("F35_SUMMARY_FINAL_STATE"),
        finalIngressFailureCode: nullable("F35_SUMMARY_FINAL_FAILURE_CODE"),
        finalDetailGetCount: Number(process.env.F35_SUMMARY_FINAL_DETAIL_GET_COUNT),
        maxActiveResolverSessions: integerOrNull("F35_SUMMARY_MAX_RESOLVER_SESSIONS"),
        postgresCgroup: {
          before: json("F35_SUMMARY_CGROUP_BEFORE"),
          after: json("F35_SUMMARY_CGROUP_AFTER"),
          delta: json("F35_SUMMARY_CGROUP_DELTA"),
          unavailableReason,
        },
        podWitness: {
          afterTimeoutRollout: json("F35_SUMMARY_PODS_AFTER_ROLLOUT"),
          beforePost: json("F35_SUMMARY_PODS_BEFORE_POST"),
          afterTerminal: json("F35_SUMMARY_PODS_AFTER_TERMINAL"),
        },
        observationOutcome: process.env.F35_SUMMARY_INVALID_OUTCOME,
        invalidReasons: JSON.parse(process.env.F35_SUMMARY_INVALID_REASONS),
      };
      process.stdout.write(JSON.stringify(summary));
    ' 2>/dev/null)"; then
    f35_fail_summary_serialization
    return 1
  fi
  F35_SUMMARY_EMITTED=1
  printf 'F35_SUMMARY %s\n' "$summary"
}

f35_extract_followup_post_claim_shape() {
  local response_file="$1"
  local leg="$2"
  local job_id="$3"
  local shape='INVALID'
  if shape="$(F35_POST_RESPONSE_FILE="$response_file" F35_POST_LEG="$leg" \
    F35_POST_JOB_ID="$job_id" node -e '
      const fs = require("node:fs");
      let response;
      try {
        response = JSON.parse(fs.readFileSync(process.env.F35_POST_RESPONSE_FILE, "utf8"));
      } catch {
        process.stdout.write("INVALID");
        process.exit(0);
      }
      const submissionState = response.submission?.state ?? null;
      const event = response.event ?? null;
      const eventId = event?.eventId ?? null;
      const toState = event?.toState ?? null;
      const leg = process.env.F35_POST_LEG;
      const jobId = process.env.F35_POST_JOB_ID;
      if (leg === "valid-submit" && submissionState === "PROCESSING"
        && toState === "PROCESSING" && eventId === jobId) {
        process.stdout.write("PROCESSING_CLAIM");
      } else if (leg === "replay" && eventId === jobId) {
        process.stdout.write("REPLAYED_CLAIM");
      } else {
        process.stdout.write("INVALID");
      }
    ' 2>/dev/null)"; then
    :
  fi
  printf '%s' "$shape"
}

f35_classify_followup_record() {
  local raw="$1"
  local leg="$2"
  local submission_id="$3"
  local job_id="$4"
  local post_status="$5"
  local post_claim_shape="$6"
  local elapsed_ms="$7"
  local base_reason="${8:-}"
  local classified=''

  if ! classified="$(printf '%s' "$raw" | \
    F35_FOLLOWUP_LEG="$leg" \
    F35_FOLLOWUP_SUBMISSION_ID="$submission_id" \
    F35_FOLLOWUP_JOB_ID="$job_id" \
    F35_FOLLOWUP_POST_STATUS="$post_status" \
    F35_FOLLOWUP_POST_CLAIM_SHAPE="$post_claim_shape" \
    F35_FOLLOWUP_ELAPSED_MS="$elapsed_ms" \
    F35_FOLLOWUP_BASE_REASON="$base_reason" \
    F35_FOLLOWUP_ROUND="${F35_FOLLOWUP_ROUND:-F35}" \
    F35_FOLLOWUP_DETAIL_POLLS="${F35_FOLLOWUP_DETAIL_POLLS:-}" \
    F35_FOLLOWUP_POLL_DELAY_MS="${F35_FOLLOWUP_POLL_DELAY_MS:-}" \
    F35_FOLLOWUP_DEADLINE_MS="${F35_FOLLOWUP_DEADLINE_MS:-}" \
    F35_FOLLOWUP_SAMPLE_COUNT="${F35_FOLLOWUP_SAMPLE_COUNT:-}" \
    F35_FOLLOWUP_MAX_RESOLVER_SESSIONS="${F35_FOLLOWUP_MAX_RESOLVER_SESSIONS:-}" \
    F35_FOLLOWUP_POD_BEFORE_JSON="${F35_FOLLOWUP_POD_BEFORE_JSON:-}" \
    F35_FOLLOWUP_POD_AFTER_JSON="${F35_FOLLOWUP_POD_AFTER_JSON:-}" \
    F35_FOLLOWUP_CGROUP_BEFORE_JSON="${F35_FOLLOWUP_CGROUP_BEFORE_JSON:-}" \
    F35_FOLLOWUP_CGROUP_AFTER_JSON="${F35_FOLLOWUP_CGROUP_AFTER_JSON:-}" \
    F35_FOLLOWUP_CGROUP_DELTA_JSON="${F35_FOLLOWUP_CGROUP_DELTA_JSON:-}" \
    F35_FOLLOWUP_CGROUP_UNAVAILABLE_REASON="${F35_FOLLOWUP_CGROUP_UNAVAILABLE_REASON:-}" \
    F35_FOLLOWUP_RETRY_COUNT="${F35_FOLLOWUP_RETRY_COUNT:-}" \
    F35_FOLLOWUP_JOB_STARTED_ON="${F35_FOLLOWUP_JOB_STARTED_ON:-}" \
    F35_FOLLOWUP_JOB_COMPLETED_ON="${F35_FOLLOWUP_JOB_COMPLETED_ON:-}" \
    F35_FOLLOWUP_FINAL_REQUIRED="${F35_FOLLOWUP_FINAL_REQUIRED:-0}" \
    F35_FOLLOWUP_FINAL_GET_COUNT="${F35_FOLLOWUP_FINAL_GET_COUNT:-}" \
    F35_FOLLOWUP_FINAL_HTTP_STATUS="${F35_FOLLOWUP_FINAL_HTTP_STATUS:-}" \
    F35_FOLLOWUP_FINAL_STATE="${F35_FOLLOWUP_FINAL_STATE:-}" \
    F35_FOLLOWUP_FINAL_FAILURE_CODE="${F35_FOLLOWUP_FINAL_FAILURE_CODE:-}" node -e '
      let input = "";
      process.stdin.on("data", (chunk) => input += chunk).on("end", () => {
        const env = process.env;
        const reasons = [];
        const add = (reason) => {
          if (!reasons.includes(reason)) reasons.push(reason);
        };
        if (env.F35_FOLLOWUP_BASE_REASON) add(env.F35_FOLLOWUP_BASE_REASON);

        const integerOrNull = (value) => /^\d+$/u.test(value ?? "") ? Number(value) : null;
        const nullable = (value) => value === undefined ? null : value;
        const envNullable = (value) => value === undefined || value === "" ? null : value;
        const postHttpStatus = integerOrNull(env.F35_FOLLOWUP_POST_STATUS);
        const elapsedMs = integerOrNull(env.F35_FOLLOWUP_ELAPSED_MS);
        const summary = {
          diagnostic: "F35",
          leg: env.F35_FOLLOWUP_LEG,
          observer: "database",
          submissionId: env.F35_FOLLOWUP_SUBMISSION_ID,
          jobId: env.F35_FOLLOWUP_JOB_ID,
          elapsedMs,
          postHttpStatus,
          postClaimShape: env.F35_FOLLOWUP_POST_CLAIM_SHAPE || null,
          jobRowCount: null,
          jobState: null,
          jobOutputCode: null,
          submissionState: null,
          claimEventCount: null,
          claimEventId: null,
          terminalEventCount: null,
          terminalEventId: null,
          terminalEventFromState: null,
          terminalEventToState: null,
          terminalEventFailureCode: null,
          latestEventId: null,
          latestEventFailureCode: null,
          observationOutcome: "INVALID",
          reasons: [],
          invalidReasons: [],
        };

        const round = env.F35_FOLLOWUP_ROUND || "F35";
        const isF36 = round === "F36";
        if (isF36) {
          summary.round = "F36";
          summary.sampleCount = integerOrNull(env.F35_FOLLOWUP_SAMPLE_COUNT);
          summary.cadenceMs = 2000;
          summary.pollDelayMs = integerOrNull(env.F35_FOLLOWUP_POLL_DELAY_MS);
          summary.deadlineMs = integerOrNull(env.F35_FOLLOWUP_DEADLINE_MS);
          summary.detailPollsBeforeTerminal = integerOrNull(env.F35_FOLLOWUP_DETAIL_POLLS);
          summary.maxActiveResolverSessions = integerOrNull(env.F35_FOLLOWUP_MAX_RESOLVER_SESSIONS);
          summary.jobRetryCount = null;
          summary.jobStartedOn = null;
          summary.jobCompletedOn = null;
          summary.finalDetailGetCount = integerOrNull(env.F35_FOLLOWUP_FINAL_GET_COUNT);
          summary.finalIngressHttpStatus = integerOrNull(env.F35_FOLLOWUP_FINAL_HTTP_STATUS);
          summary.finalIngressState = envNullable(env.F35_FOLLOWUP_FINAL_STATE);
          summary.finalIngressFailureCode = envNullable(env.F35_FOLLOWUP_FINAL_FAILURE_CODE);

          const parseWitness = (raw, reason) => {
            if (!raw || raw === "null") {
              add(reason);
              return null;
            }
            try {
              const value = JSON.parse(raw);
              if (!value || !Array.isArray(value.api) || !Array.isArray(value.postgres)
                || value.api.length === 0 || value.postgres.length === 0) throw new Error("witness");
              return value;
            } catch {
              add(reason);
              return null;
            }
          };
          const beforePod = parseWitness(env.F35_FOLLOWUP_POD_BEFORE_JSON, "POD_WITNESS_INVALID");
          const afterPod = parseWitness(env.F35_FOLLOWUP_POD_AFTER_JSON, "POD_WITNESS_INVALID");
          summary.podWitness = { beforeValidPost: beforePod, afterTerminal: afterPod };
          if (beforePod && afterPod && JSON.stringify(beforePod) !== JSON.stringify(afterPod)) {
            add("POD_UID_OR_RESTART_CHANGED");
          }

          const parseOptionalJson = (raw) => {
            if (!raw || raw === "null") return null;
            try { return JSON.parse(raw); } catch { add("CGROUP_WITNESS_INVALID"); return null; }
          };
          summary.postgresCgroup = {
            before: parseOptionalJson(env.F35_FOLLOWUP_CGROUP_BEFORE_JSON),
            after: parseOptionalJson(env.F35_FOLLOWUP_CGROUP_AFTER_JSON),
            delta: parseOptionalJson(env.F35_FOLLOWUP_CGROUP_DELTA_JSON),
            unavailableReason: envNullable(env.F35_FOLLOWUP_CGROUP_UNAVAILABLE_REASON),
          };

          if (summary.sampleCount === null || summary.sampleCount < 1) add("SAMPLE_COUNT_INVALID");
          if (summary.pollDelayMs !== 2000) add("POLL_DELAY_INVALID");
          if (summary.deadlineMs !== 120000) add("DEADLINE_INVALID");
          if (summary.detailPollsBeforeTerminal === null) add("DETAIL_POLL_COUNT_INVALID");
          else if (summary.detailPollsBeforeTerminal !== 0) add("DETAIL_POLLS_BEFORE_TERMINAL_NONZERO");
          if (summary.maxActiveResolverSessions === null) add("RESOLVER_CONCURRENCY_INVALID");
          // D28 defines this as a ceiling, not an exact-two invariant.  A
          // high-water mark of one means the experimental overlap was not
          // exercised, but it is still a valid F36 submit observation; only a
          // value above the configured ceiling is invalid here.
          else if (summary.maxActiveResolverSessions > 2) add("RESOLVER_CONCURRENCY_NOT_TWO");
          if (elapsedMs === null || (summary.deadlineMs !== null && elapsedMs > summary.deadlineMs)) {
            add("OBSERVER_DEADLINE_EXCEEDED");
          }
        }

        let record = null;
        const lines = input.split(/\\r?\\n/u).map((line) => line.trim()).filter(Boolean);
        if (lines.length !== 1) {
          add("OBSERVER_SAMPLE_INVALID");
        } else {
          try {
            record = JSON.parse(lines[0]);
          } catch {
            add("OBSERVER_SAMPLE_INVALID");
          }
        }
        if (!record || Array.isArray(record) || typeof record !== "object") {
          if (reasons.length === 0) add("OBSERVER_SAMPLE_INVALID");
        } else {
          for (const field of [
            "jobRowCount", "jobState", "submissionState",
            "claimEventCount", "claimEventId", "terminalEventCount",
            "terminalEventId", "terminalEventFromState", "terminalEventToState",
            "terminalEventFailureCode", "latestEventId", "latestEventFailureCode",
          ]) {
            if (field in record) summary[field] = nullable(record[field]);
          }
          if ("outputCode" in record) summary.jobOutputCode = nullable(record.outputCode);
          const requiredFields = [
            "jobRowCount", "jobId", "name", "jobState", "dataType", "dataTenantId", "dataSubmissionId",
            "outputType", "outputCode", "submissionRowCount", "submissionState",
            "claimEventCount", "claimEventId", "terminalEventCount",
            "terminalEventId", "terminalEventFromState", "terminalEventToState",
            "terminalEventFailureCode", "latestEventId", "latestEventFailureCode",
          ];
          if (isF36) requiredFields.push("retryCount", "startedOn", "completedOn", "activeResolverSessions");
          for (const field of requiredFields) {
            if (!(field in record)) add("OBSERVER_SAMPLE_SCHEMA_INVALID");
          }
          if (isF36) {
            summary.jobRetryCount = nullable(record.retryCount);
            summary.jobStartedOn = nullable(record.startedOn);
            summary.jobCompletedOn = nullable(record.completedOn);
            if (!Number.isInteger(record.retryCount) || record.retryCount < 0) {
              add("JOB_RETRY_COUNT_INVALID");
            }
            if (record.startedOn !== null && typeof record.startedOn !== "string") add("JOB_TIMESTAMP_INVALID");
            if (record.completedOn !== null && typeof record.completedOn !== "string") add("JOB_TIMESTAMP_INVALID");
            if (!Number.isInteger(record.activeResolverSessions) || record.activeResolverSessions < 0) {
              add("RESOLVER_SAMPLE_INVALID");
            }
          }
          if (!Number.isInteger(record.jobRowCount) || record.jobRowCount < 0) {
            add("JOB_ROW_COUNT_INVALID");
          } else if (record.jobRowCount !== 1) {
            add("JOB_ROW_MISSING_OR_AMBIGUOUS");
          } else {
            if (record.jobId !== env.F35_FOLLOWUP_JOB_ID || record.name !== "tide-submit-recalc") {
              add("JOB_ID_OR_NAME_MISMATCH");
            }
            if (record.dataType !== "object"
              || record.dataTenantId !== "00000000-0000-4000-8000-000000000001"
              || record.dataSubmissionId !== env.F35_FOLLOWUP_SUBMISSION_ID) {
              add("JOB_DATA_IDENTITY_MISMATCH");
            }
            if (record.claimEventCount !== 1 || record.claimEventId !== env.F35_FOLLOWUP_JOB_ID) {
              add("CLAIM_EVENT_MISMATCH");
            }
            if (record.submissionRowCount !== 1) add("SUBMISSION_ROW_MISSING_OR_AMBIGUOUS");
            if (!["created", "retry", "active", "completed", "cancelled", "failed"].includes(record.jobState)) {
              add("JOB_STATE_INVALID");
            }
            if (record.outputType !== null && record.outputType !== "object") {
              add("JOB_OUTPUT_TYPE_INVALID");
            }
            if (record.outputType === "object"
              && record.outputCode !== null && typeof record.outputCode !== "string") {
              add("JOB_OUTPUT_CODE_INVALID");
            }
            if (record.outputType === null && record.outputCode !== null) {
              add("JOB_OUTPUT_CODE_WITHOUT_OUTPUT");
            }
            if (record.jobState === "failed"
              && (record.outputType !== "object" || record.outputCode !== "57014")) {
              add("JOB_FAILED_OUTPUT_NOT_57014");
            }
          }
          if (!Number.isInteger(record.terminalEventCount) || record.terminalEventCount < 0) {
            add("TERMINAL_EVENT_COUNT_INVALID");
          } else if (record.terminalEventCount > 1) {
            add("TERMINAL_EVENT_AMBIGUOUS");
          } else if (record.terminalEventCount === 1
            && (typeof record.terminalEventId !== "string"
              || record.terminalEventFromState !== "PROCESSING"
              || !["SUBMITTED", "DRAFT"].includes(record.terminalEventToState))) {
            add("TERMINAL_EVENT_MISMATCH");
          }
          if (record.submissionRowCount === 1
            && (record.submissionState !== null && typeof record.submissionState !== "string")) {
            add("SUBMISSION_STATE_INVALID");
          }
          if ((record.claimEventId !== null && typeof record.claimEventId !== "string")
            || (record.terminalEventFromState !== null && typeof record.terminalEventFromState !== "string")
            || (record.terminalEventToState !== null && typeof record.terminalEventToState !== "string")
            || (record.terminalEventFailureCode !== null && typeof record.terminalEventFailureCode !== "string")
            || (record.latestEventId !== null && typeof record.latestEventId !== "string")
            || (record.latestEventFailureCode !== null && typeof record.latestEventFailureCode !== "string")) {
            add("LATEST_EVENT_INVALID");
          }
        }

        const terminalIs = (toState) => record?.terminalEventCount === 1
          && record.terminalEventToState === toState
          && typeof record.terminalEventId === "string"
          && record.terminalEventId === record.latestEventId;
        const postIs = (status, shape) => postHttpStatus === status
          && env.F35_FOLLOWUP_POST_CLAIM_SHAPE === shape;

        if (reasons.length === 0) {
          if (record.jobState === "failed") {
            summary.observationOutcome = "JOB_FAILED_57014";
          } else if (["created", "retry", "active"].includes(record.jobState)) {
            add("JOB_NOT_TERMINAL");
          } else if (record.jobState !== "completed") {
            add("JOB_STATE_NOT_COMPLETED");
          } else if (env.F35_FOLLOWUP_LEG === "valid-submit") {
            if (!postIs(201, "PROCESSING_CLAIM")) add("POST_CLAIM_MISMATCH");
            if (record.submissionState === "SUBMITTED" && terminalIs("SUBMITTED")
              && record.terminalEventFailureCode === null
              && record.latestEventFailureCode === null
              && postIs(201, "PROCESSING_CLAIM")) {
              summary.observationOutcome = "VALID_SUBMITTED";
            } else if (record.submissionState === "DRAFT" && terminalIs("DRAFT")
              && record.terminalEventFailureCode === record.latestEventFailureCode
              && typeof record.latestEventFailureCode === "string"
              && postIs(201, "PROCESSING_CLAIM")) {
              summary.observationOutcome = record.latestEventFailureCode === "WORKER_LOST"
                ? "DRAFT_WORKER_LOST" : "DRAFT_FAILURE";
            } else {
              add("SUBMISSION_EVENT_MISMATCH");
            }
          } else if (env.F35_FOLLOWUP_LEG === "replay") {
            if (postHttpStatus !== 201 || env.F35_FOLLOWUP_POST_CLAIM_SHAPE !== "REPLAYED_CLAIM") {
              summary.observationOutcome = "REPLAY_FAILURE";
              if (postHttpStatus !== 201) add("POST_STATUS_NOT_201");
              if (env.F35_FOLLOWUP_POST_CLAIM_SHAPE !== "REPLAYED_CLAIM") add("POST_CLAIM_MISMATCH");
            } else if (record.submissionState === "DRAFT" && terminalIs("DRAFT")
              && record.terminalEventFailureCode === record.latestEventFailureCode
              && typeof record.latestEventFailureCode === "string") {
              summary.observationOutcome = record.latestEventFailureCode === "WORKER_LOST"
                ? "DRAFT_WORKER_LOST" : "DRAFT_FAILURE";
            } else {
              add("REPLAY_EVIDENCE_MISMATCH");
            }
          } else {
            add("LEG_INVALID");
          }
        }

        if (isF36 && env.F35_FOLLOWUP_FINAL_REQUIRED === "1"
          && summary.observationOutcome === "VALID_SUBMITTED") {
          if (summary.finalDetailGetCount !== 1) add("FINAL_DETAIL_GET_COUNT_INVALID");
          if (summary.finalIngressHttpStatus !== 200
            || summary.finalIngressState !== "SUBMITTED"
            || summary.finalIngressFailureCode !== null) add("FINAL_DETAIL_GET_INVALID");
        }

        summary.reasons = [...reasons];
        summary.invalidReasons = summary.observationOutcome === "INVALID" ? [...reasons] : [];
        process.stdout.write(JSON.stringify(summary));
      });
    ' 2>/dev/null)"; then
    F35_FOLLOWUP_SUMMARY_JSON='{"diagnostic":"F35","leg":"unknown","observer":"database","observationOutcome":"INVALID","reasons":["FOLLOWUP_CLASSIFIER_FAILED"],"invalidReasons":["FOLLOWUP_CLASSIFIER_FAILED"]}'
    return 1
  fi
  F35_FOLLOWUP_SUMMARY_JSON="$classified"
  return 0
}

f35_emit_followup_summary() {
  local validated=''
  if ! validated="$(printf '%s' "${F35_FOLLOWUP_SUMMARY_JSON:-}" | node -e '
    let input = "";
    process.stdin.on("data", (chunk) => input += chunk).on("end", () => {
      let summary;
      try {
        summary = JSON.parse(input);
      } catch {
        process.exit(1);
      }
      if (!summary || Array.isArray(summary) || summary.diagnostic !== "F35"
        || typeof summary.leg !== "string" || typeof summary.observationOutcome !== "string"
        || !Array.isArray(summary.reasons) || !Array.isArray(summary.invalidReasons)) process.exit(1);
      process.stdout.write(JSON.stringify(summary));
    });
  ' 2>/dev/null)"; then
    F35_FORCED_FAILURE=1
    printf 'F35_FOLLOWUP_SUMMARY {"diagnostic":"F35","leg":"unknown","observer":"database","observationOutcome":"INVALID","reasons":["FOLLOWUP_SERIALIZATION_FAILED"],"invalidReasons":["FOLLOWUP_SERIALIZATION_FAILED"]}\n'
    return 1
  fi
  printf 'F35_FOLLOWUP_SUMMARY %s\n' "$validated"
  return 0
}

f36_initialize_followup_context() {
  F35_FOLLOWUP_ROUND='F36'
  F35_FOLLOWUP_SAMPLE_COUNT=0
  F35_FOLLOWUP_DETAIL_POLLS=0
  F35_FOLLOWUP_POLL_DELAY_MS=2000
  F35_FOLLOWUP_DEADLINE_MS=120000
  F35_FOLLOWUP_MAX_RESOLVER_SESSIONS=0
  F35_FOLLOWUP_POD_BEFORE_JSON="${1:-null}"
  F35_FOLLOWUP_POD_AFTER_JSON='null'
  F35_FOLLOWUP_CGROUP_BEFORE_JSON="${2:-null}"
  F35_FOLLOWUP_CGROUP_AFTER_JSON='null'
  F35_FOLLOWUP_CGROUP_DELTA_JSON='null'
  F35_FOLLOWUP_CGROUP_UNAVAILABLE_REASON=''
  F35_FOLLOWUP_FINAL_REQUIRED=0
  F35_FOLLOWUP_FINAL_GET_COUNT=0
  F35_FOLLOWUP_FINAL_HTTP_STATUS=''
  F35_FOLLOWUP_FINAL_STATE=''
  F35_FOLLOWUP_FINAL_FAILURE_CODE=''
  F35_FOLLOWUP_INITIAL_REASON="${3:-}"
}

f36_observer_sample_fields() {
  local raw="$1"
  local parsed=''
  if ! parsed="$(F36_OBSERVER_SAMPLE="$raw" node -e '
    let record;
    try {
      record = JSON.parse(process.env.F36_OBSERVER_SAMPLE);
    } catch {
      process.exit(1);
    }
    if (!record || Array.isArray(record) || typeof record !== "object"
      || record.jobRowCount !== 1
      || !["created", "retry", "active", "completed", "cancelled", "failed"].includes(record.jobState)
      || !Number.isInteger(record.activeResolverSessions)
      || record.activeResolverSessions < 0) process.exit(1);
    process.stdout.write(`${record.jobState}\t${record.activeResolverSessions}`);
  ' 2>/dev/null)"; then
    return 1
  fi
  printf '%s' "$parsed"
}

f36_observe_valid_submit() {
  local token="$1"
  local submission_id="$2"
  local job_id="$3"
  local started_ms="$4"
  local post_status="$5"
  local post_claim_shape="$6"
  local now_ms=''
  local elapsed_before=0
  local elapsed_ms=''
  local remaining_ms=0
  local observer_request_timeout_ms=0
  local sample_index=0
  local raw=''
  local sample_fields=''
  local job_state=''
  local active_resolver_sessions=0
  local terminal_observed=0
  local base_reason="${F35_FOLLOWUP_INITIAL_REASON:-}"
  local preliminary_outcome=''
  local final_status=''
  local final_fields=''
  local final_reason=''
  local final_body="$TMP_DIR/f36-valid-submit-final.body"
  local final_error="$TMP_DIR/f36-valid-submit-final.error"
  local query="WITH exact_job AS (
    SELECT id, name, state, retry_count, started_on, completed_on, data, output
      FROM pgboss.job
     WHERE name = 'tide-submit-recalc'
       AND id = '${job_id}'::uuid
  ), claim_event AS (
    SELECT e.*
      FROM submission_event e
      JOIN exact_job j ON j.id = e.event_id
     WHERE e.submission_id = '${submission_id}'::uuid
       AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
       AND e.from_state = 'DRAFT'
       AND e.to_state = 'PROCESSING'
  ), terminal_event AS (
    SELECT e.*
      FROM submission_event e
     WHERE e.submission_id = '${submission_id}'::uuid
       AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
       AND e.from_state = 'PROCESSING'
       AND e.to_state IN ('SUBMITTED', 'DRAFT')
       AND e.at >= (SELECT min(c.at) FROM claim_event c)
  ), latest_event AS (
    SELECT e.*
      FROM submission_event e
     WHERE e.submission_id = '${submission_id}'::uuid
       AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
     ORDER BY e.at DESC, e.event_id DESC
     LIMIT 1
  )
  SELECT json_build_object(
    'jobRowCount', (SELECT count(*)::int FROM exact_job),
    'jobId', j.id::text,
    'name', j.name,
    'jobState', j.state,
    'retryCount', j.retry_count,
    'startedOn', j.started_on,
    'completedOn', j.completed_on,
    'dataType', jsonb_typeof(j.data),
    'dataTenantId', j.data->>'tenantId',
    'dataSubmissionId', j.data->>'submissionId',
    'outputType', jsonb_typeof(j.output),
    'outputCode', CASE WHEN jsonb_typeof(j.output) = 'object' THEN j.output->>'code' ELSE NULL END,
    'claimEventCount', (SELECT count(*)::int FROM claim_event),
    'claimEventId', (SELECT c.event_id::text FROM claim_event c ORDER BY c.at, c.event_id LIMIT 1),
    'submissionRowCount', (SELECT count(*)::int
       FROM submission s
      WHERE s.submission_id = '${submission_id}'::uuid
        AND s.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid),
    'submissionState', (SELECT s.state
       FROM submission s
      WHERE s.submission_id = '${submission_id}'::uuid
        AND s.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
      LIMIT 1),
    'terminalEventCount', (SELECT count(*)::int FROM terminal_event),
    'terminalEventId', (SELECT t.event_id::text FROM terminal_event t ORDER BY t.at DESC, t.event_id DESC LIMIT 1),
    'terminalEventFromState', (SELECT t.from_state FROM terminal_event t ORDER BY t.at DESC, t.event_id DESC LIMIT 1),
    'terminalEventToState', (SELECT t.to_state FROM terminal_event t ORDER BY t.at DESC, t.event_id DESC LIMIT 1),
    'terminalEventFailureCode', (SELECT t.failure_code FROM terminal_event t ORDER BY t.at DESC, t.event_id DESC LIMIT 1),
    'latestEventId', (SELECT l.event_id::text FROM latest_event l),
    'latestEventFailureCode', (SELECT l.failure_code FROM latest_event l),
    'activeResolverSessions', (SELECT count(*)::int
       FROM pg_stat_activity a
      WHERE a.datname = current_database()
        AND a.usename = 'tide_runtime'
        AND a.state = 'active'
        AND a.pid <> pg_backend_pid()
        AND a.query ILIKE '%WITH RECURSIVE%'
        AND a.query ILIKE '%request_methods%'
        AND a.query ILIKE '%entity_scope%')
  )::text
    FROM (SELECT 1) anchor
    LEFT JOIN exact_job j ON TRUE;"

  if [ -z "$base_reason" ] && ! [[ "$started_ms" =~ ^[0-9]+$ ]]; then
    base_reason='OBSERVER_CLOCK_INVALID'
  fi

  while [ -z "$base_reason" ]; do
    if ! now_ms="$(f35_now_ms 2>/dev/null)"; then
      base_reason='OBSERVER_CLOCK_FAILED'
      break
    fi
    if ! [[ "$now_ms" =~ ^[0-9]+$ ]] || [ "$now_ms" -lt "$started_ms" ]; then
      base_reason='OBSERVER_CLOCK_INVALID'
      break
    fi
    elapsed_before=$((now_ms - started_ms))
    if [ "$elapsed_before" -ge 120000 ]; then
      elapsed_ms="$elapsed_before"
      base_reason='OBSERVER_DEADLINE_EXCEEDED'
      break
    fi
    remaining_ms=$((120000 - elapsed_before))
    sample_index=$((sample_index + 1))
    observer_request_timeout_ms=$remaining_ms
    if [ "$observer_request_timeout_ms" -gt 5000 ]; then
      observer_request_timeout_ms=5000
    fi
    if ! f35_run_observer_query "$query" "${observer_request_timeout_ms}ms" 1000; then
      if ! now_ms="$(f35_now_ms 2>/dev/null)" || ! [[ "$now_ms" =~ ^[0-9]+$ ]] || [ "$now_ms" -lt "$started_ms" ]; then
        base_reason='OBSERVER_QUERY_FAILED'
      elif [ "$((now_ms - started_ms))" -ge 120000 ]; then
        elapsed_ms=$((now_ms - started_ms))
        base_reason='OBSERVER_DEADLINE_EXCEEDED'
      else
        elapsed_ms=$((now_ms - started_ms))
        base_reason='OBSERVER_QUERY_FAILED'
      fi
      break
    fi
    raw="$F35_OBSERVER_QUERY_OUTPUT"
    if ! now_ms="$(f35_now_ms 2>/dev/null)" || ! [[ "$now_ms" =~ ^[0-9]+$ ]] || [ "$now_ms" -lt "$started_ms" ]; then
      base_reason='OBSERVER_CLOCK_INVALID'
      break
    fi
    elapsed_ms=$((now_ms - started_ms))
    if [ "$elapsed_ms" -ge 120000 ]; then
      base_reason='OBSERVER_DEADLINE_EXCEEDED'
      break
    fi
    if ! sample_fields="$(f36_observer_sample_fields "$raw" 2>/dev/null)"; then
      base_reason='OBSERVER_SAMPLE_INVALID'
      break
    fi
    IFS=$'\t' read -r job_state active_resolver_sessions <<< "$sample_fields"
    if [ "$active_resolver_sessions" -gt "$F35_FOLLOWUP_MAX_RESOLVER_SESSIONS" ]; then
      F35_FOLLOWUP_MAX_RESOLVER_SESSIONS="$active_resolver_sessions"
    fi
    if [ "$job_state" = 'created' ] || [ "$job_state" = 'retry' ] || [ "$job_state" = 'active' ]; then
      remaining_ms=$((120000 - elapsed_ms))
      if [ "$remaining_ms" -le 0 ]; then
        base_reason='OBSERVER_DEADLINE_EXCEEDED'
        break
      fi
      if [ "$remaining_ms" -gt 2000 ]; then sleep 2; fi
      continue
    fi
    terminal_observed=1
    break
  done

  F35_FOLLOWUP_SAMPLE_COUNT="$sample_index"
  if [ -z "${elapsed_ms:-}" ]; then
    if now_ms="$(f35_now_ms 2>/dev/null)" && [[ "$now_ms" =~ ^[0-9]+$ ]] && [[ "$started_ms" =~ ^[0-9]+$ ]] && [ "$now_ms" -ge "$started_ms" ]; then
      elapsed_ms=$((now_ms - started_ms))
    else
      elapsed_ms=''
    fi
  fi

  if [ "$terminal_observed" -eq 1 ]; then
    if ! f35_capture_pod_witness; then
      F35_FOLLOWUP_POD_AFTER_JSON='null'
      base_reason="${base_reason:-POD_WITNESS_UNAVAILABLE}"
    else
      F35_FOLLOWUP_POD_AFTER_JSON="$F35_CAPTURED_POD_WITNESS_JSON"
    fi
    if ! f35_capture_postgres_cgroup; then
      F35_FOLLOWUP_CGROUP_AFTER_JSON='null'
      F35_FOLLOWUP_CGROUP_UNAVAILABLE_REASON="$F35_CGROUP_CAPTURE_ERROR"
    else
      F35_FOLLOWUP_CGROUP_AFTER_JSON="$F35_CAPTURED_CGROUP_JSON"
    fi
    F35_FORCED_CGROUP_BEFORE_JSON="$F35_FOLLOWUP_CGROUP_BEFORE_JSON"
    F35_FORCED_CGROUP_AFTER_JSON="$F35_FOLLOWUP_CGROUP_AFTER_JSON"
    f35_compute_cgroup_delta
    F35_FOLLOWUP_CGROUP_DELTA_JSON="$F35_FORCED_CGROUP_DELTA_JSON"
    if [ -n "$F35_FORCED_CGROUP_DELTA_REASON" ]; then
      F35_FOLLOWUP_CGROUP_UNAVAILABLE_REASON="$F35_FORCED_CGROUP_DELTA_REASON"
    fi
  fi

  F35_FOLLOWUP_FINAL_REQUIRED=0
  f35_classify_followup_record "${raw:-}" valid-submit "$submission_id" "$job_id" \
    "$post_status" "$post_claim_shape" "${elapsed_ms:-}" "$base_reason" || true
  if ! preliminary_outcome="$(F35_FOLLOWUP_SUMMARY_JSON="$F35_FOLLOWUP_SUMMARY_JSON" node -e 'process.stdout.write(JSON.parse(process.env.F35_FOLLOWUP_SUMMARY_JSON).observationOutcome)' 2>/dev/null)"; then
    preliminary_outcome='INVALID'
  fi

  if [ "$preliminary_outcome" = 'VALID_SUBMITTED' ]; then
    F35_FOLLOWUP_FINAL_REQUIRED=1
    F35_FOLLOWUP_FINAL_GET_COUNT=1
    if ! final_status="$(curl --silent --show-error \
      --connect-timeout 2 --max-time 20 \
      --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
      --header "Authorization: Bearer ${token}" \
      --output "$final_body" --write-out '%{http_code}' \
      "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}" \
      2>"$final_error")"; then
      final_reason='FINAL_DETAIL_GET_FAILED'
      F35_FOLLOWUP_FINAL_HTTP_STATUS=''
      F35_FOLLOWUP_FINAL_STATE=''
      F35_FOLLOWUP_FINAL_FAILURE_CODE=''
    else
      F35_FOLLOWUP_FINAL_HTTP_STATUS="$final_status"
      if [ "$final_status" != '200' ]; then
        final_reason='FINAL_DETAIL_GET_INVALID'
      elif ! final_fields="$(node -e '
        let input = "";
        process.stdin.on("data", (chunk) => input += chunk).on("end", () => {
          try {
            const response = JSON.parse(input);
            const state = response.submission?.state ?? response.state ?? null;
            const code = response.latestEvent?.failureCode ?? null;
            if ((state !== null && typeof state !== "string") || (code !== null && typeof code !== "string")) process.exit(1);
            process.stdout.write(`${state ?? ""}\t${code ?? ""}`);
          } catch { process.exit(1); }
        });
      ' < "$final_body" 2>/dev/null)"; then
        final_reason='FINAL_DETAIL_BODY_INVALID'
        F35_FOLLOWUP_FINAL_STATE=''
        F35_FOLLOWUP_FINAL_FAILURE_CODE=''
      else
        IFS=$'\t' read -r F35_FOLLOWUP_FINAL_STATE F35_FOLLOWUP_FINAL_FAILURE_CODE <<< "$final_fields"
      fi
    fi
    f35_classify_followup_record "$raw" valid-submit "$submission_id" "$job_id" \
      "$post_status" "$post_claim_shape" "${elapsed_ms:-}" "${final_reason:-}" || true
  fi

  if ! preliminary_outcome="$(F35_FOLLOWUP_SUMMARY_JSON="$F35_FOLLOWUP_SUMMARY_JSON" node -e 'process.stdout.write(JSON.parse(process.env.F35_FOLLOWUP_SUMMARY_JSON).observationOutcome)' 2>/dev/null)"; then
    preliminary_outcome='INVALID'
  fi
  if [ "$preliminary_outcome" != 'VALID_SUBMITTED' ]; then
    F35_FORCED_FAILURE=1
  fi
  if ! f35_emit_followup_summary; then
    F35_FORCED_FAILURE=1
    return 1
  fi
  if [ "$preliminary_outcome" = 'VALID_SUBMITTED' ]; then
    return 0
  fi
  return 1
}

f35_observe_forced_followup() {
  local leg="$1"
  local submission_id="$2"
  local job_id="$3"
  local post_status="$4"
  local post_claim_shape="$5"
  local started_ms="$6"
  local now_ms=''
  local elapsed_ms=''
  local query=''
  local base_reason=''
  F35_FOLLOWUP_ROUND='F35'
  F35_FORCED_FAILURE=1
  F35_OBSERVER_QUERY_OUTPUT=''

  if ! now_ms="$(f35_now_ms 2>/dev/null)"; then
    base_reason='FOLLOWUP_CLOCK_FAILED'
  elif [[ ! "$started_ms" =~ ^[0-9]+$ ]] || [ "$now_ms" -lt "$started_ms" ]; then
    base_reason='FOLLOWUP_CLOCK_INVALID'
  else
    elapsed_ms=$((now_ms - started_ms))
  fi
  if ! [[ "$job_id" =~ ^[0-9a-fA-F-]{36}$ && "$submission_id" =~ ^[0-9a-fA-F-]{36}$ ]]; then
    base_reason='FOLLOWUP_IDENTITY_INVALID'
  fi

  query="WITH exact_job AS (
    SELECT id, name, state, data, output
      FROM pgboss.job
     WHERE name = 'tide-submit-recalc'
       AND id = '${job_id}'::uuid
  )
  SELECT json_build_object(
    'jobRowCount', (SELECT count(*)::int FROM exact_job),
    'jobId', j.id::text,
    'name', j.name,
    'jobState', j.state,
    'dataType', jsonb_typeof(j.data),
    'dataTenantId', j.data->>'tenantId',
    'dataSubmissionId', j.data->>'submissionId',
    'outputType', jsonb_typeof(j.output),
    'outputCode', CASE WHEN jsonb_typeof(j.output) = 'object' THEN j.output->>'code' ELSE NULL END,
    'claimEventCount', (SELECT count(*)::int
       FROM submission_event e
      WHERE e.event_id = j.id
        AND e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
        AND e.from_state = 'DRAFT'
        AND e.to_state = 'PROCESSING'),
    'claimEventId', (SELECT e.event_id::text
       FROM submission_event e
      WHERE e.event_id = j.id
        AND e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
        AND e.from_state = 'DRAFT'
        AND e.to_state = 'PROCESSING'
      LIMIT 1),
    'submissionRowCount', (SELECT count(*)::int
       FROM submission s
      WHERE s.submission_id = '${submission_id}'::uuid
        AND s.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid),
    'submissionState', (SELECT s.state
       FROM submission s
      WHERE s.submission_id = '${submission_id}'::uuid
        AND s.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
      LIMIT 1),
    'terminalEventCount', (SELECT count(*)::int
       FROM submission_event e
      WHERE e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
        AND e.from_state = 'PROCESSING'
        AND e.to_state IN ('SUBMITTED', 'DRAFT')
        AND e.at >= (SELECT min(claim.at)
                       FROM submission_event claim
                      WHERE claim.event_id = j.id
                        AND claim.submission_id = '${submission_id}'::uuid
                        AND claim.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
                        AND claim.from_state = 'DRAFT'
                        AND claim.to_state = 'PROCESSING')),
    'terminalEventId', (SELECT e.event_id::text
       FROM submission_event e
      WHERE e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
        AND e.from_state = 'PROCESSING'
        AND e.to_state IN ('SUBMITTED', 'DRAFT')
        AND e.at >= (SELECT min(claim.at)
                       FROM submission_event claim
                      WHERE claim.event_id = j.id
                        AND claim.submission_id = '${submission_id}'::uuid
                        AND claim.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
                        AND claim.from_state = 'DRAFT'
                        AND claim.to_state = 'PROCESSING')
      ORDER BY e.at DESC, e.event_id DESC
      LIMIT 1),
    'terminalEventFromState', (SELECT e.from_state
       FROM submission_event e
      WHERE e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
        AND e.from_state = 'PROCESSING'
        AND e.to_state IN ('SUBMITTED', 'DRAFT')
        AND e.at >= (SELECT min(claim.at)
                       FROM submission_event claim
                      WHERE claim.event_id = j.id
                        AND claim.submission_id = '${submission_id}'::uuid
                        AND claim.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
                        AND claim.from_state = 'DRAFT'
                        AND claim.to_state = 'PROCESSING')
      ORDER BY e.at DESC, e.event_id DESC
      LIMIT 1),
    'terminalEventToState', (SELECT e.to_state
       FROM submission_event e
      WHERE e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
        AND e.from_state = 'PROCESSING'
        AND e.to_state IN ('SUBMITTED', 'DRAFT')
        AND e.at >= (SELECT min(claim.at)
                       FROM submission_event claim
                      WHERE claim.event_id = j.id
                        AND claim.submission_id = '${submission_id}'::uuid
                        AND claim.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
                        AND claim.from_state = 'DRAFT'
                        AND claim.to_state = 'PROCESSING')
      ORDER BY e.at DESC, e.event_id DESC
      LIMIT 1),
    'terminalEventFailureCode', (SELECT e.failure_code
       FROM submission_event e
      WHERE e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
        AND e.from_state = 'PROCESSING'
        AND e.to_state IN ('SUBMITTED', 'DRAFT')
        AND e.at >= (SELECT min(claim.at)
                       FROM submission_event claim
                      WHERE claim.event_id = j.id
                        AND claim.submission_id = '${submission_id}'::uuid
                        AND claim.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
                        AND claim.from_state = 'DRAFT'
                        AND claim.to_state = 'PROCESSING')
      ORDER BY e.at DESC, e.event_id DESC
      LIMIT 1),
    'latestEventId', (SELECT e.event_id::text
       FROM submission_event e
      WHERE e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
      ORDER BY e.at DESC, e.event_id DESC
      LIMIT 1),
    'latestEventFailureCode', (SELECT e.failure_code
       FROM submission_event e
      WHERE e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
      ORDER BY e.at DESC, e.event_id DESC
      LIMIT 1)
  )::text
    FROM (SELECT 1) anchor
    LEFT JOIN exact_job j ON TRUE;"

  if [ -z "$base_reason" ] && ! f35_run_observer_query "$query"; then
    base_reason='FOLLOWUP_OBSERVER_QUERY_FAILED'
  fi
  if [ -z "${elapsed_ms:-}" ]; then elapsed_ms=''; fi
  f35_classify_followup_record "${F35_OBSERVER_QUERY_OUTPUT:-}" "$leg" \
    "$submission_id" "$job_id" "$post_status" "$post_claim_shape" "$elapsed_ms" "$base_reason" || true
  if ! f35_emit_followup_summary; then
    return 1
  fi
  return 1
}

f35_followup_classifier_probe() {
  local tenant='00000000-0000-4000-8000-000000000001'
  local failed_job='00000000-0000-4000-8000-00000000f352'
  local success_job='00000000-0000-4000-8000-00000000f353'
  local missing_job='00000000-0000-4000-8000-00000000f354'
  local mismatch_job='00000000-0000-4000-8000-00000000f355'
  local submission='00000000-0000-4000-8000-00000000f350'
  local expected_failed="${TIDE_F35_FOLLOWUP_PROBE_EXPECTED_FAILED_OUTCOME:-JOB_FAILED_57014}"
  local expected_success="${TIDE_F35_FOLLOWUP_PROBE_EXPECTED_SUCCESS_OUTCOME:-VALID_SUBMITTED}"
  local expected_missing="${TIDE_F35_FOLLOWUP_PROBE_EXPECTED_MISSING_OUTCOME:-INVALID}"
  local expected_mismatch="${TIDE_F35_FOLLOWUP_PROBE_EXPECTED_MISMATCH_OUTCOME:-INVALID}"
  local expected_replay="${TIDE_F35_FOLLOWUP_PROBE_EXPECTED_REPLAY_OUTCOME:-REPLAY_FAILURE}"
  local failed_record="{\"jobRowCount\":1,\"jobId\":\"$failed_job\",\"name\":\"tide-submit-recalc\",\"jobState\":\"failed\",\"dataType\":\"object\",\"dataTenantId\":\"$tenant\",\"dataSubmissionId\":\"$submission\",\"outputType\":\"object\",\"outputCode\":\"57014\",\"claimEventCount\":1,\"claimEventId\":\"$failed_job\",\"submissionRowCount\":1,\"submissionState\":\"PROCESSING\",\"terminalEventCount\":0,\"terminalEventId\":null,\"terminalEventFromState\":null,\"terminalEventToState\":null,\"terminalEventFailureCode\":null,\"latestEventId\":\"$failed_job\",\"latestEventFailureCode\":null}"
  local success_record="{\"jobRowCount\":1,\"jobId\":\"$success_job\",\"name\":\"tide-submit-recalc\",\"jobState\":\"completed\",\"dataType\":\"object\",\"dataTenantId\":\"$tenant\",\"dataSubmissionId\":\"$submission\",\"outputType\":null,\"outputCode\":null,\"claimEventCount\":1,\"claimEventId\":\"$success_job\",\"submissionRowCount\":1,\"submissionState\":\"SUBMITTED\",\"terminalEventCount\":1,\"terminalEventId\":\"00000000-0000-4000-8000-00000000f356\",\"terminalEventFromState\":\"PROCESSING\",\"terminalEventToState\":\"SUBMITTED\",\"terminalEventFailureCode\":null,\"latestEventId\":\"00000000-0000-4000-8000-00000000f356\",\"latestEventFailureCode\":null}"
  local missing_record="{\"jobRowCount\":0,\"jobId\":null,\"name\":null,\"jobState\":null,\"dataType\":null,\"dataTenantId\":null,\"dataSubmissionId\":null,\"outputType\":null,\"outputCode\":null,\"claimEventCount\":0,\"claimEventId\":null,\"submissionRowCount\":0,\"submissionState\":null,\"terminalEventCount\":0,\"terminalEventId\":null,\"terminalEventFromState\":null,\"terminalEventToState\":null,\"terminalEventFailureCode\":null,\"latestEventId\":null,\"latestEventFailureCode\":null}"
  local mismatch_record="{\"jobRowCount\":1,\"jobId\":\"$mismatch_job\",\"name\":\"tide-submit-recalc\",\"jobState\":\"completed\",\"dataType\":\"object\",\"dataTenantId\":\"$tenant\",\"dataSubmissionId\":\"00000000-0000-4000-8000-00000000f357\",\"outputType\":null,\"outputCode\":null,\"claimEventCount\":1,\"claimEventId\":\"00000000-0000-4000-8000-00000000f358\",\"submissionRowCount\":1,\"submissionState\":\"SUBMITTED\",\"terminalEventCount\":1,\"terminalEventId\":\"00000000-0000-4000-8000-00000000f359\",\"terminalEventFromState\":\"PROCESSING\",\"terminalEventToState\":\"SUBMITTED\",\"terminalEventFailureCode\":null,\"latestEventId\":\"00000000-0000-4000-8000-00000000f359\",\"latestEventFailureCode\":null}"
  local replay_record="$success_record"

  local case_name=''
  local record=''
  local job_id=''
  local expected=''
  local actual=''
  local post_status=''
  local post_claim_shape=''
  local expected_job_state=''
  local expected_row_count=''
  local expected_output='__NULL__'
  local expected_submission_state='__NULL__'
  local expected_reasons=''
  for case_name in failed-57014 completed-submitted missing-job mismatched-identity replay-failure; do
    case "$case_name" in
      failed-57014) record="$failed_record"; job_id="$failed_job"; expected="$expected_failed"; post_status='201'; post_claim_shape='PROCESSING_CLAIM'; expected_row_count='1'; expected_job_state='failed'; expected_output='57014'; expected_submission_state='PROCESSING'; expected_reasons=''; ;;
      completed-submitted) record="$success_record"; job_id="$success_job"; expected="$expected_success"; post_status='201'; post_claim_shape='PROCESSING_CLAIM'; expected_row_count='1'; expected_job_state='completed'; expected_output='__NULL__'; expected_submission_state='SUBMITTED'; expected_reasons=''; ;;
      missing-job) record="$missing_record"; job_id="$missing_job"; expected="$expected_missing"; post_status='201'; post_claim_shape='PROCESSING_CLAIM'; expected_row_count='0'; expected_job_state='__NULL__'; expected_output='__NULL__'; expected_submission_state='__NULL__'; expected_reasons='JOB_ROW_MISSING_OR_AMBIGUOUS'; ;;
      mismatched-identity) record="$mismatch_record"; job_id="$mismatch_job"; expected="$expected_mismatch"; post_status='201'; post_claim_shape='PROCESSING_CLAIM'; expected_row_count='1'; expected_job_state='completed'; expected_output='__NULL__'; expected_submission_state='SUBMITTED'; expected_reasons='JOB_DATA_IDENTITY_MISMATCH,CLAIM_EVENT_MISMATCH'; ;;
      replay-failure) record="$replay_record"; job_id="$success_job"; expected="$expected_replay"; post_status='500'; post_claim_shape='INVALID'; expected_row_count='1'; expected_job_state='completed'; expected_output='__NULL__'; expected_submission_state='SUBMITTED'; expected_reasons='POST_STATUS_NOT_201,POST_CLAIM_MISMATCH'; ;;
    esac
    if [ "$case_name" = 'replay-failure' ]; then
      f35_classify_followup_record "$record" replay "$submission" "$job_id" "$post_status" "$post_claim_shape" 25
    else
      f35_classify_followup_record "$record" valid-submit "$submission" "$job_id" "$post_status" "$post_claim_shape" 25
    fi
    actual="$(F35_FOLLOWUP_SUMMARY_JSON="$F35_FOLLOWUP_SUMMARY_JSON" node -e 'process.stdout.write(JSON.parse(process.env.F35_FOLLOWUP_SUMMARY_JSON).observationOutcome)')"
    f35_emit_followup_summary
    if [ "$actual" != "$expected" ]; then
      echo "[delivery-test] F35 follow-up classifier probe mismatch case=$case_name expected=$expected observed=$actual" >&2
      return 1
    fi
    if ! F35_PROBE_SUMMARY="$F35_FOLLOWUP_SUMMARY_JSON" \
      F35_PROBE_EXPECTED_JOB_ID="$job_id" \
      F35_PROBE_EXPECTED_SUBMISSION_ID="$submission" \
      F35_PROBE_EXPECTED_ROW_COUNT="$expected_row_count" \
      F35_PROBE_EXPECTED_STATUS="$post_status" \
      F35_PROBE_EXPECTED_SHAPE="$post_claim_shape" \
      F35_PROBE_EXPECTED_STATE="$expected_job_state" \
      F35_PROBE_EXPECTED_OUTPUT="$expected_output" \
      F35_PROBE_EXPECTED_SUBMISSION_STATE="$expected_submission_state" \
      F35_PROBE_EXPECTED_REASONS="$expected_reasons" node -e '
        const summary = JSON.parse(process.env.F35_PROBE_SUMMARY);
        const expectedOutput = process.env.F35_PROBE_EXPECTED_OUTPUT === "__NULL__"
          ? null : process.env.F35_PROBE_EXPECTED_OUTPUT;
        const expectedState = process.env.F35_PROBE_EXPECTED_STATE === "__NULL__"
          ? null : process.env.F35_PROBE_EXPECTED_STATE;
        const expectedSubmissionState = process.env.F35_PROBE_EXPECTED_SUBMISSION_STATE === "__NULL__"
          ? null : process.env.F35_PROBE_EXPECTED_SUBMISSION_STATE;
        const expectedReasons = process.env.F35_PROBE_EXPECTED_REASONS
          ? process.env.F35_PROBE_EXPECTED_REASONS.split(",") : [];
        if (summary.jobRowCount !== Number(process.env.F35_PROBE_EXPECTED_ROW_COUNT)
          || summary.jobId !== process.env.F35_PROBE_EXPECTED_JOB_ID
          || summary.submissionId !== process.env.F35_PROBE_EXPECTED_SUBMISSION_ID
          || summary.postHttpStatus !== Number(process.env.F35_PROBE_EXPECTED_STATUS)
          || summary.postClaimShape !== process.env.F35_PROBE_EXPECTED_SHAPE
          || summary.jobState !== expectedState
          || summary.jobOutputCode !== expectedOutput
          || summary.submissionState !== expectedSubmissionState
          || JSON.stringify(summary.reasons) !== JSON.stringify(expectedReasons)) process.exit(1);
      ' 2>/dev/null; then
      echo "[delivery-test] F35 follow-up classifier probe witness mismatch case=$case_name" >&2
      return 1
    fi
  done
  echo '[delivery-test] F35 follow-up classifier probe passed: failed 57014, completed success, replay failure, missing job, and mismatched identity are distinct.'
  return 0
}

f36_set_probe_context() {
  F35_FOLLOWUP_ROUND='F36'
  F35_FOLLOWUP_SAMPLE_COUNT=1
  F35_FOLLOWUP_DETAIL_POLLS="$3"
  F35_FOLLOWUP_POLL_DELAY_MS=2000
  F35_FOLLOWUP_DEADLINE_MS=120000
  F35_FOLLOWUP_MAX_RESOLVER_SESSIONS="$4"
  F35_FOLLOWUP_POD_BEFORE_JSON="$1"
  F35_FOLLOWUP_POD_AFTER_JSON="$2"
  F35_FOLLOWUP_CGROUP_BEFORE_JSON='{"nrThrottled":1,"throttledUsec":2}'
  F35_FOLLOWUP_CGROUP_AFTER_JSON='{"nrThrottled":2,"throttledUsec":4}'
  F35_FOLLOWUP_CGROUP_DELTA_JSON='{"nrThrottledDelta":1,"throttledUsecDelta":2}'
  F35_FOLLOWUP_CGROUP_UNAVAILABLE_REASON=''
  F35_FOLLOWUP_FINAL_REQUIRED="${5:-0}"
  F35_FOLLOWUP_FINAL_GET_COUNT="${6:-0}"
  F35_FOLLOWUP_FINAL_HTTP_STATUS="${7:-}"
  F35_FOLLOWUP_FINAL_STATE="${8:-}"
  F35_FOLLOWUP_FINAL_FAILURE_CODE="${9:-}"
  F35_FOLLOWUP_INITIAL_REASON=''
}

f36_observer_contract_probe() {
  local tenant='00000000-0000-4000-8000-000000000001'
  local submission='00000000-0000-4000-8000-00000000f360'
  local success_job='00000000-0000-4000-8000-00000000f361'
  local failed_job='00000000-0000-4000-8000-00000000f362'
  local missing_identity_job='00000000-0000-4000-8000-00000000f363'
  local mismatch_job='00000000-0000-4000-8000-00000000f364'
  local terminal_event='00000000-0000-4000-8000-00000000f365'
  local stable_pod='{"api":[{"name":"api-1","uid":"00000000-0000-4000-8000-00000000f366","restartCount":0}],"postgres":[{"name":"pg-1","uid":"00000000-0000-4000-8000-00000000f367","restartCount":0}]}'
  local changed_uid_pod='{"api":[{"name":"api-1","uid":"00000000-0000-4000-8000-00000000f368","restartCount":0}],"postgres":[{"name":"pg-1","uid":"00000000-0000-4000-8000-00000000f367","restartCount":0}]}'
  local changed_restart_pod='{"api":[{"name":"api-1","uid":"00000000-0000-4000-8000-00000000f366","restartCount":1}],"postgres":[{"name":"pg-1","uid":"00000000-0000-4000-8000-00000000f367","restartCount":0}]}'
  local expected_success_detail="${TIDE_F36_OBSERVER_PROBE_EXPECTED_SUCCESS_DETAIL_POLLS:-0}"
  local success_record="{\"jobRowCount\":1,\"jobId\":\"$success_job\",\"name\":\"tide-submit-recalc\",\"jobState\":\"completed\",\"retryCount\":0,\"startedOn\":\"2026-08-27T00:00:00.000Z\",\"completedOn\":\"2026-08-27T00:00:01.000Z\",\"dataType\":\"object\",\"dataTenantId\":\"$tenant\",\"dataSubmissionId\":\"$submission\",\"outputType\":null,\"outputCode\":null,\"claimEventCount\":1,\"claimEventId\":\"$success_job\",\"submissionRowCount\":1,\"submissionState\":\"SUBMITTED\",\"terminalEventCount\":1,\"terminalEventId\":\"$terminal_event\",\"terminalEventFromState\":\"PROCESSING\",\"terminalEventToState\":\"SUBMITTED\",\"terminalEventFailureCode\":null,\"latestEventId\":\"$terminal_event\",\"latestEventFailureCode\":null,\"activeResolverSessions\":2}"
  local failed_record="{\"jobRowCount\":1,\"jobId\":\"$failed_job\",\"name\":\"tide-submit-recalc\",\"jobState\":\"failed\",\"retryCount\":2,\"startedOn\":\"2026-08-27T00:00:00.000Z\",\"completedOn\":\"2026-08-27T00:00:31.000Z\",\"dataType\":\"object\",\"dataTenantId\":\"$tenant\",\"dataSubmissionId\":\"$submission\",\"outputType\":\"object\",\"outputCode\":\"57014\",\"claimEventCount\":1,\"claimEventId\":\"$failed_job\",\"submissionRowCount\":1,\"submissionState\":\"PROCESSING\",\"terminalEventCount\":0,\"terminalEventId\":null,\"terminalEventFromState\":null,\"terminalEventToState\":null,\"terminalEventFailureCode\":null,\"latestEventId\":\"$failed_job\",\"latestEventFailureCode\":null,\"activeResolverSessions\":2}"
  local missing_identity_record="{\"jobRowCount\":1,\"jobId\":\"$missing_identity_job\",\"name\":\"tide-submit-recalc\",\"jobState\":\"completed\",\"retryCount\":0,\"startedOn\":\"2026-08-27T00:00:00.000Z\",\"completedOn\":\"2026-08-27T00:00:01.000Z\",\"dataType\":\"object\",\"dataTenantId\":\"$tenant\",\"dataSubmissionId\":null,\"outputType\":null,\"outputCode\":null,\"claimEventCount\":1,\"claimEventId\":\"$missing_identity_job\",\"submissionRowCount\":1,\"submissionState\":\"SUBMITTED\",\"terminalEventCount\":1,\"terminalEventId\":\"$terminal_event\",\"terminalEventFromState\":\"PROCESSING\",\"terminalEventToState\":\"SUBMITTED\",\"terminalEventFailureCode\":null,\"latestEventId\":\"$terminal_event\",\"latestEventFailureCode\":null,\"activeResolverSessions\":2}"
  local mismatch_record="{\"jobRowCount\":1,\"jobId\":\"$success_job\",\"name\":\"wrong-submit-recalc\",\"jobState\":\"completed\",\"retryCount\":0,\"startedOn\":\"2026-08-27T00:00:00.000Z\",\"completedOn\":\"2026-08-27T00:00:01.000Z\",\"dataType\":\"object\",\"dataTenantId\":\"$tenant\",\"dataSubmissionId\":\"$submission\",\"outputType\":null,\"outputCode\":null,\"claimEventCount\":1,\"claimEventId\":\"$mismatch_job\",\"submissionRowCount\":1,\"submissionState\":\"SUBMITTED\",\"terminalEventCount\":1,\"terminalEventId\":\"$terminal_event\",\"terminalEventFromState\":\"PROCESSING\",\"terminalEventToState\":\"SUBMITTED\",\"terminalEventFailureCode\":null,\"latestEventId\":\"$terminal_event\",\"latestEventFailureCode\":null,\"activeResolverSessions\":2}"
  local case_name=''
  local record=''
  local job_id=''
  local expected_outcome=''
  local expected_reasons=''
  local expected_detail=''
  local expected_sessions=''
  local expected_before="$stable_pod"
  local expected_after="$stable_pod"
  local expected_retry='0'
  local expected_final_required='0'
  local expected_final_count='0'
  local expected_final_status=''
  local expected_final_state=''
  local expected_final_failure=''
  for case_name in completed-zero-detail completed-one-detail failed-57014 missing-identity mismatched-identity concurrency-one concurrency-three pod-uid-changed pod-restart-changed; do
    record="$success_record"
    job_id="$success_job"
    expected_outcome='INVALID'
    expected_reasons=''
    expected_detail='0'
    expected_sessions='2'
    expected_before="$stable_pod"
    expected_after="$stable_pod"
    expected_retry='0'
    expected_final_required='0'
    expected_final_count='0'
    expected_final_status=''
    expected_final_state=''
    expected_final_failure=''
    case "$case_name" in
      completed-zero-detail)
        expected_outcome='VALID_SUBMITTED'; expected_detail="$expected_success_detail"; expected_reasons=''; expected_final_required='1'; expected_final_count='1'; expected_final_status='200'; expected_final_state='SUBMITTED';;
      completed-one-detail)
        expected_detail='1'; expected_reasons='DETAIL_POLLS_BEFORE_TERMINAL_NONZERO';;
      failed-57014)
        record="$failed_record"; job_id="$failed_job"; expected_outcome='JOB_FAILED_57014'; expected_retry='2';;
      missing-identity)
        record="$missing_identity_record"; job_id="$missing_identity_job"; expected_reasons='JOB_DATA_IDENTITY_MISMATCH';;
      mismatched-identity)
        record="$mismatch_record"; job_id="$mismatch_job"; expected_reasons='JOB_ID_OR_NAME_MISMATCH';;
      concurrency-one)
        expected_outcome='VALID_SUBMITTED'; expected_sessions='1'; expected_reasons='';;
      concurrency-three)
        expected_sessions='3'; expected_reasons='RESOLVER_CONCURRENCY_NOT_TWO';;
      pod-uid-changed)
        expected_after="$changed_uid_pod"; expected_reasons='POD_UID_OR_RESTART_CHANGED';;
      pod-restart-changed)
        expected_after="$changed_restart_pod"; expected_reasons='POD_UID_OR_RESTART_CHANGED';;
    esac
    case "$case_name" in
      completed-zero-detail) f36_set_probe_context "$stable_pod" "$stable_pod" 0 2 1 1 200 SUBMITTED ''; ;;
      completed-one-detail) f36_set_probe_context "$stable_pod" "$stable_pod" 1 2 0 0 '' '' ''; ;;
      failed-57014) f36_set_probe_context "$stable_pod" "$stable_pod" 0 2 0 0 '' '' ''; ;;
      missing-identity) f36_set_probe_context "$stable_pod" "$stable_pod" 0 2 0 0 '' '' ''; ;;
      mismatched-identity) f36_set_probe_context "$stable_pod" "$stable_pod" 0 2 0 0 '' '' ''; ;;
      concurrency-one) f36_set_probe_context "$stable_pod" "$stable_pod" 0 1 0 0 '' '' ''; ;;
      concurrency-three) f36_set_probe_context "$stable_pod" "$stable_pod" 0 3 0 0 '' '' ''; ;;
      pod-uid-changed) f36_set_probe_context "$stable_pod" "$changed_uid_pod" 0 2 0 0 '' '' ''; ;;
      pod-restart-changed) f36_set_probe_context "$stable_pod" "$changed_restart_pod" 0 2 0 0 '' '' ''; ;;
    esac
    f35_classify_followup_record "$record" valid-submit "$submission" "$job_id" 201 PROCESSING_CLAIM 25
    f35_emit_followup_summary
    if ! F36_PROBE_SUMMARY="$F35_FOLLOWUP_SUMMARY_JSON" \
      F36_PROBE_EXPECTED_OUTCOME="$expected_outcome" \
      F36_PROBE_EXPECTED_REASONS="$expected_reasons" \
      F36_PROBE_EXPECTED_DETAIL="$expected_detail" \
      F36_PROBE_EXPECTED_SESSIONS="$expected_sessions" \
      F36_PROBE_EXPECTED_JOB_ID="$job_id" \
      F36_PROBE_EXPECTED_SUBMISSION_ID="$submission" \
      F36_PROBE_EXPECTED_BEFORE="$expected_before" \
      F36_PROBE_EXPECTED_AFTER="$expected_after" \
      F36_PROBE_EXPECTED_RETRY="$expected_retry" \
      F36_PROBE_EXPECTED_FINAL_REQUIRED="$expected_final_required" \
      F36_PROBE_EXPECTED_FINAL_COUNT="$expected_final_count" \
      F36_PROBE_EXPECTED_FINAL_STATUS="$expected_final_status" \
      F36_PROBE_EXPECTED_FINAL_STATE="$expected_final_state" \
      F36_PROBE_EXPECTED_FINAL_FAILURE="$expected_final_failure" node -e '
        const s = JSON.parse(process.env.F36_PROBE_SUMMARY);
        const expectedReasons = process.env.F36_PROBE_EXPECTED_REASONS
          ? process.env.F36_PROBE_EXPECTED_REASONS.split(",") : [];
        const expectedInvalidReasons = process.env.F36_PROBE_EXPECTED_OUTCOME === "INVALID"
          ? expectedReasons : [];
        const expectedFinalState = process.env.F36_PROBE_EXPECTED_FINAL_STATE || null;
        const expectedFinalFailure = process.env.F36_PROBE_EXPECTED_FINAL_FAILURE || null;
        if (s.round !== "F36" || s.observationOutcome !== process.env.F36_PROBE_EXPECTED_OUTCOME
          || JSON.stringify(s.reasons) !== JSON.stringify(expectedReasons)
          || JSON.stringify(s.invalidReasons) !== JSON.stringify(expectedInvalidReasons)
          || s.detailPollsBeforeTerminal !== Number(process.env.F36_PROBE_EXPECTED_DETAIL)
          || s.maxActiveResolverSessions !== Number(process.env.F36_PROBE_EXPECTED_SESSIONS)
          || s.pollDelayMs !== 2000 || s.deadlineMs !== 120000
          || s.jobId !== process.env.F36_PROBE_EXPECTED_JOB_ID
          || s.submissionId !== process.env.F36_PROBE_EXPECTED_SUBMISSION_ID
          || s.jobRetryCount !== Number(process.env.F36_PROBE_EXPECTED_RETRY)
          || JSON.stringify(s.podWitness?.beforeValidPost) !== process.env.F36_PROBE_EXPECTED_BEFORE
          || JSON.stringify(s.podWitness?.afterTerminal) !== process.env.F36_PROBE_EXPECTED_AFTER
          || s.finalDetailGetCount !== Number(process.env.F36_PROBE_EXPECTED_FINAL_COUNT)
          || s.finalIngressHttpStatus !== (process.env.F36_PROBE_EXPECTED_FINAL_STATUS ? Number(process.env.F36_PROBE_EXPECTED_FINAL_STATUS) : null)
          || s.finalIngressState !== expectedFinalState
          || s.finalIngressFailureCode !== expectedFinalFailure) process.exit(1);
      ' 2>/dev/null; then
      echo "[delivery-test] F36 observer-contract probe mismatch case=$case_name" >&2
      return 1
    fi
  done
  echo '[delivery-test] F36 observer-contract probe passed: zero-detail success and eight distinct fail-closed decoys.'
  return 0
}

f36_observer_actual_flow_probe() (
  set +e
  local submission='00000000-0000-4000-8000-00000000f370'
  local terminal_event='00000000-0000-4000-8000-00000000f375'
  local stable_pod='{"api":[{"name":"api-1","uid":"00000000-0000-4000-8000-00000000f376","restartCount":0}],"postgres":[{"name":"pg-1","uid":"00000000-0000-4000-8000-00000000f377","restartCount":0}]}'
  local changed_uid_pod='{"api":[{"name":"api-1","uid":"00000000-0000-4000-8000-00000000f378","restartCount":0}],"postgres":[{"name":"pg-1","uid":"00000000-0000-4000-8000-00000000f377","restartCount":0}]}'
  local changed_restart_pod='{"api":[{"name":"api-1","uid":"00000000-0000-4000-8000-00000000f376","restartCount":1}],"postgres":[{"name":"pg-1","uid":"00000000-0000-4000-8000-00000000f377","restartCount":0}]}'
  local before_cgroup='{"nrThrottled":10,"throttledUsec":20}'
  local after_cgroup='{"nrThrottled":11,"throttledUsec":23}'
  local success_template='{"jobRowCount":1,"jobId":"%JOB%","name":"tide-submit-recalc","jobState":"%STATE%","retryCount":0,"startedOn":"2026-08-27T00:00:00.000Z","completedOn":"2026-08-27T00:00:01.000Z","dataType":"object","dataTenantId":"00000000-0000-4000-8000-000000000001","dataSubmissionId":"00000000-0000-4000-8000-00000000f370","outputType":null,"outputCode":null,"claimEventCount":1,"claimEventId":"%JOB%","submissionRowCount":1,"submissionState":"SUBMITTED","terminalEventCount":1,"terminalEventId":"00000000-0000-4000-8000-00000000f375","terminalEventFromState":"PROCESSING","terminalEventToState":"SUBMITTED","terminalEventFailureCode":null,"latestEventId":"00000000-0000-4000-8000-00000000f375","latestEventFailureCode":null,"activeResolverSessions":%SESSIONS%}'
  local failed_template='{"jobRowCount":1,"jobId":"%JOB%","name":"tide-submit-recalc","jobState":"failed","retryCount":2,"startedOn":"2026-08-27T00:00:00.000Z","completedOn":"2026-08-27T00:00:31.000Z","dataType":"object","dataTenantId":"00000000-0000-4000-8000-000000000001","dataSubmissionId":"00000000-0000-4000-8000-00000000f370","outputType":"object","outputCode":"57014","claimEventCount":1,"claimEventId":"%JOB%","submissionRowCount":1,"submissionState":"PROCESSING","terminalEventCount":0,"terminalEventId":null,"terminalEventFromState":null,"terminalEventToState":null,"terminalEventFailureCode":null,"latestEventId":"%JOB%","latestEventFailureCode":null,"activeResolverSessions":%SESSIONS%}'
  local case_name=''
  local job_id=''
  local expected_rc=0
  local expected_outcome=''
  local expected_reasons=''
  local expected_curl_count=0
  local expected_order=''
  local expected_sessions=0
  local expected_before=''
  local expected_after=''
  local record=''
  local actual=''
  local actual_outcome=''
  local actual_reasons=''
  local actual_final_count=''
  local actual_final_status=''
  local actual_final_state=''
  local case_rc=0
  local case_output=''

  f35_now_ms() {
    local clock_index="$(cat "$F36_FLOW_CLOCK_FILE" 2>/dev/null || printf '0')"
    local value="${F36_FLOW_CLOCK_VALUES[$clock_index]-}"
    if [ -z "$value" ]; then
      printf '%s' 'CLOCK_SEQUENCE_EXHAUSTED' >"$F36_FLOW_BREAK_FILE"
      return 1
    fi
    printf '%s' "$((clock_index + 1))" >"$F36_FLOW_CLOCK_FILE"
    printf '%s' "$value"
  }

  f35_run_observer_query() {
    local request_timeout="$2"
    local statement_timeout_ms="$3"
    local query_index="$F36_FLOW_QUERY_INDEX"
    if [ "$request_timeout" != '5000ms' ] || [ "$statement_timeout_ms" != '1000' ]; then
      printf '%s' 'OBSERVER_TIMEOUT_ARGUMENT_INVALID' >"$F36_FLOW_BREAK_FILE"
      return 1
    fi
    record="${F36_FLOW_QUERY_RECORDS[$query_index]-}"
    if [ -z "$record" ]; then
      printf '%s' 'QUERY_SEQUENCE_EXHAUSTED' >"$F36_FLOW_BREAK_FILE"
      return 1
    fi
    printf '%s\n' "query:${F36_FLOW_QUERY_STATES[$query_index]}" >>"$F36_FLOW_CALLS_FILE"
    F36_FLOW_LAST_QUERY_STATE="${F36_FLOW_QUERY_STATES[$query_index]}"
    F36_FLOW_QUERY_INDEX=$((F36_FLOW_QUERY_INDEX + 1))
    F35_OBSERVER_QUERY_OUTPUT="$record"
    return 0
  }

  f35_capture_pod_witness() {
    printf '%s\n' 'pod' >>"$F36_FLOW_CALLS_FILE"
    F35_CAPTURED_POD_WITNESS_JSON="$F36_FLOW_POD_AFTER_JSON"
    return 0
  }

  f35_capture_postgres_cgroup() {
    printf '%s\n' 'cgroup' >>"$F36_FLOW_CALLS_FILE"
    F35_CAPTURED_CGROUP_JSON="$F36_FLOW_CGROUP_AFTER_JSON"
    return 0
  }

  sleep() {
    printf '%s\n' "sleep:$1" >>"$F36_FLOW_CALLS_FILE"
    return 0
  }

  curl() {
    local output=''
    while [ "$#" -gt 0 ]; do
      case "$1" in
        --output) output="${2:-}"; shift 2; continue ;;
        --write-out) shift 2; continue ;;
      esac
      shift
    done
    if [ "$F36_FLOW_LAST_QUERY_STATE" != 'completed' ]; then
      printf '%s' 'DETAIL_GET_BEFORE_TERMINAL' >"$F36_FLOW_BREAK_FILE"
      printf '%s\n' 'curl:before-terminal' >>"$F36_FLOW_CALLS_FILE"
      return 1
    fi
    local curl_count="$(cat "$F36_FLOW_CURL_FILE" 2>/dev/null || printf '0')"
    curl_count=$((curl_count + 1))
    printf '%s' "$curl_count" >"$F36_FLOW_CURL_FILE"
    if [ "$curl_count" -ne 1 ]; then
      printf '%s' 'FINAL_DETAIL_GET_COUNT_INVALID' >"$F36_FLOW_BREAK_FILE"
      printf '%s\n' 'curl:duplicate-final' >>"$F36_FLOW_CALLS_FILE"
      return 1
    fi
    if [ -z "$output" ]; then
      printf '%s' 'FINAL_DETAIL_OUTPUT_PATH_MISSING' >"$F36_FLOW_BREAK_FILE"
      return 1
    fi
    printf '%s\n' 'curl:final' >>"$F36_FLOW_CALLS_FILE"
    printf '%s\n' '{"submission":{"state":"SUBMITTED"},"latestEvent":{"failureCode":null}}' >"$output"
    printf '200'
  }

  f36_actual_make_success_record() {
    local result="${success_template//%JOB%/$1}"
    result="${result//%STATE%/$2}"
    result="${result//%SESSIONS%/$3}"
    printf '%s' "$result"
  }

  f36_actual_make_failed_record() {
    local result="${failed_template//%JOB%/$1}"
    result="${result//%SESSIONS%/$2}"
    printf '%s' "$result"
  }

  f36_actual_flow_run_case() {
    local name="$1"
    local expected_final_required=0
    F36_FLOW_QUERY_INDEX=0
    F36_FLOW_LAST_QUERY_STATE=''
    F36_FLOW_POD_AFTER_JSON="$stable_pod"
    F36_FLOW_CGROUP_AFTER_JSON="$after_cgroup"
    F36_FLOW_CLOCK_FILE="$TMP_DIR/f36-actual-flow-${name}.clock"
    F36_FLOW_CALLS_FILE="$TMP_DIR/f36-actual-flow-${name}.calls"
    F36_FLOW_CURL_FILE="$TMP_DIR/f36-actual-flow-${name}.curl"
    F36_FLOW_BREAK_FILE="$TMP_DIR/f36-actual-flow-${name}.break"
    : >"$F36_FLOW_CALLS_FILE"
    : >"$F36_FLOW_BREAK_FILE"
    printf '%s' '0' >"$F36_FLOW_CLOCK_FILE"
    printf '%s' '0' >"$F36_FLOW_CURL_FILE"
    expected_before="$stable_pod"
    expected_after="$stable_pod"
    expected_sessions=2
    case "$name" in
      live-no-detail)
        job_id='00000000-0000-4000-8000-00000000f371'
        F36_FLOW_QUERY_STATES=(created retry active completed)
        F36_FLOW_QUERY_RECORDS=(
          "$(f36_actual_make_success_record "$job_id" created 2)"
          "$(f36_actual_make_success_record "$job_id" retry 2)"
          "$(f36_actual_make_success_record "$job_id" active 2)"
          "$(f36_actual_make_success_record "$job_id" completed 2)"
        )
        F36_FLOW_CLOCK_VALUES=(0 10 2010 2020 4020 4030 6030 6040)
        expected_rc=0; expected_outcome='VALID_SUBMITTED'; expected_reasons=''
        expected_curl_count=1; expected_final_required=1
        expected_order='query:created,sleep:2,query:retry,sleep:2,query:active,sleep:2,query:completed,pod,cgroup,curl:final'
        ;;
      deadline-terminal)
        job_id='00000000-0000-4000-8000-00000000f372'
        F36_FLOW_QUERY_STATES=(completed)
        F36_FLOW_QUERY_RECORDS=("$(f36_actual_make_success_record "$job_id" completed 2)")
        F36_FLOW_CLOCK_VALUES=(0 120000)
        expected_after='null'
        expected_sessions=0
        expected_rc=1; expected_outcome='INVALID'; expected_reasons='OBSERVER_DEADLINE_EXCEEDED,POD_WITNESS_INVALID'
        expected_curl_count=0; expected_order='query:completed'
        ;;
      failed-concurrency-one)
        job_id='00000000-0000-4000-8000-00000000f373'
        F36_FLOW_QUERY_STATES=(failed)
        F36_FLOW_QUERY_RECORDS=("$(f36_actual_make_failed_record "$job_id" 1)")
        F36_FLOW_CLOCK_VALUES=(0 10)
        expected_rc=1; expected_outcome='JOB_FAILED_57014'; expected_reasons=''
        expected_curl_count=0; expected_sessions=1; expected_order='query:failed,pod,cgroup'
        ;;
      pod-uid-changed)
        job_id='00000000-0000-4000-8000-00000000f374'
        F36_FLOW_QUERY_STATES=(completed)
        F36_FLOW_QUERY_RECORDS=("$(f36_actual_make_success_record "$job_id" completed 2)")
        F36_FLOW_CLOCK_VALUES=(0 10)
        F36_FLOW_POD_AFTER_JSON="$changed_uid_pod"
        expected_after="$changed_uid_pod"
        expected_rc=1; expected_outcome='INVALID'; expected_reasons='POD_UID_OR_RESTART_CHANGED'
        expected_curl_count=0; expected_order='query:completed,pod,cgroup'
        ;;
      pod-restart-changed)
        job_id='00000000-0000-4000-8000-00000000f379'
        F36_FLOW_QUERY_STATES=(completed)
        F36_FLOW_QUERY_RECORDS=("$(f36_actual_make_success_record "$job_id" completed 2)")
        F36_FLOW_CLOCK_VALUES=(0 10)
        F36_FLOW_POD_AFTER_JSON="$changed_restart_pod"
        expected_after="$changed_restart_pod"
        expected_rc=1; expected_outcome='INVALID'; expected_reasons='POD_UID_OR_RESTART_CHANGED'
        expected_curl_count=0; expected_order='query:completed,pod,cgroup'
        ;;
      *)
        echo "[delivery-test] F36 actual-flow probe has unknown case=$name" >&2
        return 1
        ;;
    esac
    f36_initialize_followup_context "$expected_before" "$before_cgroup" ''
    F35_FORCED_FAILURE=0
    case_output="$TMP_DIR/f36-actual-flow-${name}.log"
    f36_observe_valid_submit 'f36-probe-token' "$submission" "$job_id" 0 201 PROCESSING_CLAIM >"$case_output" 2>&1
    case_rc=$?
    if ! actual="$(F36_FLOW_SUMMARY_JSON="$F35_FOLLOWUP_SUMMARY_JSON" node -e '
      const summary = JSON.parse(process.env.F36_FLOW_SUMMARY_JSON);
      process.stdout.write(JSON.stringify({
        outcome: summary.observationOutcome,
        reasons: summary.reasons,
        finalCount: summary.finalDetailGetCount,
        finalStatus: summary.finalIngressHttpStatus,
        finalState: summary.finalIngressState,
        before: summary.podWitness?.beforeValidPost ?? null,
        after: summary.podWitness?.afterTerminal ?? null,
        sessions: summary.maxActiveResolverSessions,
      }));
    ' 2>/dev/null)"; then
      actual='{}'
    fi
    actual_outcome="$(F36_FLOW_JSON="$actual" node -e 'process.stdout.write(JSON.parse(process.env.F36_FLOW_JSON).outcome ?? "")' 2>/dev/null || true)"
    actual_reasons="$(F36_FLOW_JSON="$actual" node -e 'process.stdout.write((JSON.parse(process.env.F36_FLOW_JSON).reasons ?? []).join(","))' 2>/dev/null || true)"
    actual_final_count="$(F36_FLOW_JSON="$actual" node -e 'process.stdout.write(String(JSON.parse(process.env.F36_FLOW_JSON).finalCount ?? ""))' 2>/dev/null || true)"
    actual_final_status="$(F36_FLOW_JSON="$actual" node -e 'process.stdout.write(String(JSON.parse(process.env.F36_FLOW_JSON).finalStatus ?? ""))' 2>/dev/null || true)"
    actual_final_state="$(F36_FLOW_JSON="$actual" node -e 'process.stdout.write(String(JSON.parse(process.env.F36_FLOW_JSON).finalState ?? ""))' 2>/dev/null || true)"
    local call_order="$(paste -sd, "$F36_FLOW_CALLS_FILE")"
    local curl_count="$(cat "$F36_FLOW_CURL_FILE")"
    local break_reason="$(cat "$F36_FLOW_BREAK_FILE")"
    if [ "$case_rc" -ne "$expected_rc" ] || [ "$actual_outcome" != "$expected_outcome" ] \
      || [ "$actual_reasons" != "$expected_reasons" ] || [ "$curl_count" -ne "$expected_curl_count" ] \
      || [ "$call_order" != "$expected_order" ] || [ "$actual_final_count" != "$expected_curl_count" ] \
      || { [ "$name" = 'live-no-detail' ] && { [ "$actual_final_status" != '200' ] || [ "$actual_final_state" != 'SUBMITTED' ]; }; } \
      || [ -n "$break_reason" ]; then
      echo "[delivery-test] F36 actual-flow probe mismatch case=$name rc=$case_rc outcome=$actual_outcome reasons=$actual_reasons callOrder=$call_order curlCount=$curl_count break=${break_reason:-none}" >&2
      return 1
    fi
    if ! F36_FLOW_SUMMARY_JSON="$F35_FOLLOWUP_SUMMARY_JSON" \
      F36_FLOW_EXPECTED_BEFORE="$expected_before" \
      F36_FLOW_EXPECTED_AFTER="$expected_after" \
      F36_FLOW_EXPECTED_SESSIONS="$expected_sessions" node -e '
        const summary = JSON.parse(process.env.F36_FLOW_SUMMARY_JSON);
        if (JSON.stringify(summary.podWitness?.beforeValidPost ?? null) !== process.env.F36_FLOW_EXPECTED_BEFORE
          || JSON.stringify(summary.podWitness?.afterTerminal ?? null) !== process.env.F36_FLOW_EXPECTED_AFTER
          || summary.maxActiveResolverSessions !== Number(process.env.F36_FLOW_EXPECTED_SESSIONS)) process.exit(1);
      ' 2>/dev/null; then
      echo "[delivery-test] F36 actual-flow probe witness mismatch case=$name" >&2
      return 1
    fi
    return 0
  }

  for case_name in live-no-detail deadline-terminal failed-concurrency-one pod-uid-changed pod-restart-changed; do
    if ! f36_actual_flow_run_case "$case_name"; then
      return 1
    fi
  done

  F36_FLOW_QUERY_INDEX=0
  F36_FLOW_LAST_QUERY_STATE=''
  F36_FLOW_CLOCK_VALUES=(0)
  F36_FLOW_CLOCK_FILE="$TMP_DIR/f36-actual-flow-reason.clock"
  F36_FLOW_CALLS_FILE="$TMP_DIR/f36-actual-flow-reason.calls"
  F36_FLOW_CURL_FILE="$TMP_DIR/f36-actual-flow-reason.curl"
  F36_FLOW_BREAK_FILE="$TMP_DIR/f36-actual-flow-reason.break"
  : >"$F36_FLOW_CALLS_FILE"
  : >"$F36_FLOW_BREAK_FILE"
  printf '%s' '0' >"$F36_FLOW_CLOCK_FILE"
  printf '%s' '0' >"$F36_FLOW_CURL_FILE"
  f36_initialize_followup_context 'null' "$before_cgroup" 'PRECONDITION_CAPTURE_FAILED'
  case_output="$TMP_DIR/f36-actual-flow-reason.log"
  f36_observe_valid_submit 'f36-probe-token' "$submission" '' '' 201 PROCESSING_CLAIM >"$case_output" 2>&1
  case_rc=$?
  actual_reasons="$(F36_FLOW_SUMMARY_JSON="$F35_FOLLOWUP_SUMMARY_JSON" node -e 'process.stdout.write(JSON.parse(process.env.F36_FLOW_SUMMARY_JSON).reasons.join(","))' 2>/dev/null || true)"
  local reason_call_order="$(paste -sd, "$F36_FLOW_CALLS_FILE")"
  local reason_curl_count="$(cat "$F36_FLOW_CURL_FILE")"
  if [ "$case_rc" -eq 0 ] || [ -n "$reason_call_order" ] || [ "$reason_curl_count" -ne 0 ] \
    || [[ ",$actual_reasons," != *',PRECONDITION_CAPTURE_FAILED,'* ]]; then
    echo "[delivery-test] F36 actual-flow probe reason-preservation mismatch rc=$case_rc reasons=$actual_reasons callOrder=$reason_call_order" >&2
    return 1
  fi
  echo '[delivery-test] F36 actual-flow probe passed: live-state ordering, final-read ordering, deadline, failed-job gates, pod brackets, and precondition reason preservation.'
  return 0
)

f35_observe_forced_failure() {
  local token="$1"
  local submission_id="$2"
  local job_id="$3"
  local expected_code="$4"
  local start_ms=''
  local now_ms=''
  local elapsed_ms=0
  local query=''
  local sample_fields=''
  local job_state=''
  local submission_state=''
  local claim_count=''
  local claim_event_id=''
  local submission_count=''
  local terminal_count=''
  local terminal_event_id=''
  local terminal_failure_code=''
  local latest_event_id=''
  local latest_failure_code=''
  local output_type=''
  local output_code=''
  local active_resolver_sessions=''
  local sample_index=0
  local final_response="$TMP_DIR/f35-forced-final.body"
  local final_error="$TMP_DIR/f35-forced-final.error"
  local final_status=''
  local final_fields=''

  if ! start_ms="$(f35_now_ms 2>/dev/null)"; then
    f35_add_invalid_reason 'OBSERVER_CLOCK_FAILED'
    f35_emit_summary
    return 1
  fi
  F35_FORCED_START_MS="$start_ms"

  if [[ ! "$job_id" =~ ^[0-9a-fA-F-]{36}$ ]] || [[ ! "$submission_id" =~ ^[0-9a-fA-F-]{36}$ ]]; then
    f35_add_invalid_reason 'IDENTITY_FORMAT_INVALID'
    F35_FORCED_OBSERVATION_OUTCOME='INVALID'
    f35_emit_summary
    return 1
  fi

  query="WITH exact_job AS (
    SELECT id, name, state, data, output
      FROM pgboss.job
     WHERE name = 'tide-submit-recalc'
       AND id = '${job_id}'::uuid
  )
  SELECT json_build_object(
    'jobId', j.id::text,
    'name', j.name,
    'jobState', j.state,
    'dataType', jsonb_typeof(j.data),
    'dataTenantId', j.data->>'tenantId',
    'dataSubmissionId', j.data->>'submissionId',
    'claimEventCount', (SELECT count(*)::int
       FROM submission_event e
      WHERE e.event_id = j.id
        AND e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
        AND e.from_state = 'DRAFT'
        AND e.to_state = 'PROCESSING'),
    'claimEventId', (SELECT e.event_id::text
       FROM submission_event e
      WHERE e.event_id = j.id
        AND e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
        AND e.from_state = 'DRAFT'
        AND e.to_state = 'PROCESSING'
      LIMIT 1),
    'submissionRowCount', (SELECT count(*)::int
       FROM submission s
      WHERE s.submission_id = '${submission_id}'::uuid
        AND s.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid),
    'submissionState', (SELECT s.state
       FROM submission s
      WHERE s.submission_id = '${submission_id}'::uuid
        AND s.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
      LIMIT 1),
    'terminalEventCount', (SELECT count(*)::int
       FROM submission_event e
      WHERE e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
        AND e.from_state = 'PROCESSING'
        AND e.to_state = 'DRAFT'
        AND e.at >= (SELECT min(claim.at)
                       FROM submission_event claim
                      WHERE claim.event_id = j.id
                        AND claim.submission_id = '${submission_id}'::uuid
                        AND claim.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
                        AND claim.from_state = 'DRAFT'
                        AND claim.to_state = 'PROCESSING')),
    'terminalEventId', (SELECT e.event_id::text
       FROM submission_event e
      WHERE e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
        AND e.from_state = 'PROCESSING'
        AND e.to_state = 'DRAFT'
        AND e.at >= (SELECT min(claim.at)
                       FROM submission_event claim
                      WHERE claim.event_id = j.id
                        AND claim.submission_id = '${submission_id}'::uuid
                        AND claim.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
                        AND claim.from_state = 'DRAFT'
                        AND claim.to_state = 'PROCESSING')
      ORDER BY e.at DESC, e.event_id DESC
      LIMIT 1),
    'terminalEventFailureCode', (SELECT e.failure_code
       FROM submission_event e
      WHERE e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
        AND e.from_state = 'PROCESSING'
        AND e.to_state = 'DRAFT'
        AND e.at >= (SELECT min(claim.at)
                       FROM submission_event claim
                      WHERE claim.event_id = j.id
                        AND claim.submission_id = '${submission_id}'::uuid
                        AND claim.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
                        AND claim.from_state = 'DRAFT'
                        AND claim.to_state = 'PROCESSING')
      ORDER BY e.at DESC, e.event_id DESC
      LIMIT 1),
    'latestEventId', (SELECT e.event_id::text
       FROM submission_event e
      WHERE e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
      ORDER BY e.at DESC, e.event_id DESC
      LIMIT 1),
    'latestFailureCode', (SELECT e.failure_code
       FROM submission_event e
      WHERE e.submission_id = '${submission_id}'::uuid
        AND e.tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid
      ORDER BY e.at DESC, e.event_id DESC
      LIMIT 1),
    'outputType', jsonb_typeof(j.output),
    'outputCode', CASE WHEN jsonb_typeof(j.output) = 'object' THEN j.output->>'code' ELSE NULL END,
    'activeResolverSessions', (SELECT count(*)::int
       FROM pg_stat_activity a
      WHERE a.datname = current_database()
        AND a.usename = 'tide_runtime'
        AND a.state = 'active'
        AND a.pid <> pg_backend_pid()
        AND a.query ILIKE '%WITH RECURSIVE%'
        AND a.query ILIKE '%request_methods%'
        AND a.query ILIKE '%entity_scope%')
  )::text
    FROM exact_job j;"

  for sample_index in $(seq 1 50); do
    if ! now_ms="$(f35_now_ms 2>/dev/null)"; then
      f35_add_invalid_reason 'OBSERVER_CLOCK_FAILED'
      F35_FORCED_OBSERVATION_OUTCOME='INVALID'
      f35_emit_summary
      return 1
    fi
    elapsed_ms=$((now_ms - start_ms))
    if [ "$elapsed_ms" -ge 100000 ]; then
      F35_FORCED_ELAPSED_MS="$elapsed_ms"
      F35_FORCED_SAMPLE_COUNT=$((sample_index - 1))
      f35_add_invalid_reason 'OBSERVER_DEADLINE_EXCEEDED'
      F35_FORCED_OBSERVATION_OUTCOME='INVALID'
      f35_emit_summary
      return 1
    fi
    F35_FORCED_SAMPLE_COUNT="$sample_index"

    if ! f35_run_observer_query "$query"; then
      f35_add_invalid_reason 'OBSERVER_QUERY_FAILED'
      F35_FORCED_ELAPSED_MS="$elapsed_ms"
      F35_FORCED_OBSERVATION_OUTCOME='INVALID'
      f35_emit_summary
      return 1
    fi
    if ! f35_normalize_observer_sample "$F35_OBSERVER_QUERY_OUTPUT" "$job_id" "$submission_id"; then
      f35_add_invalid_reason 'OBSERVER_SAMPLE_INVALID'
      F35_FORCED_ELAPSED_MS="$elapsed_ms"
      F35_FORCED_OBSERVATION_OUTCOME='INVALID'
      f35_emit_summary
      return 1
    fi
    if ! sample_fields="$(f35_sample_fields "$F35_NORMALIZED_SAMPLE_JSON" 2>/dev/null)"; then
      f35_add_invalid_reason 'OBSERVER_SAMPLE_INVALID'
      F35_FORCED_ELAPSED_MS="$elapsed_ms"
      F35_FORCED_OBSERVATION_OUTCOME='INVALID'
      f35_emit_summary
      return 1
    fi
    IFS='|' read -r job_state submission_state claim_count claim_event_id \
      submission_count terminal_count terminal_event_id terminal_failure_code \
      latest_event_id latest_failure_code output_type output_code active_resolver_sessions \
      <<< "$sample_fields"
    for nullable_field in submission_state claim_event_id terminal_event_id terminal_failure_code \
      latest_event_id latest_failure_code output_type output_code; do
      if [ "${!nullable_field}" = '__NULL__' ]; then
        printf -v "$nullable_field" '%s' ''
      fi
    done
    if [ "$active_resolver_sessions" -gt "$F35_FORCED_MAX_RESOLVER_SESSIONS" ]; then
      F35_FORCED_MAX_RESOLVER_SESSIONS="$active_resolver_sessions"
    fi

    if ! now_ms="$(f35_now_ms 2>/dev/null)"; then
      f35_add_invalid_reason 'OBSERVER_CLOCK_FAILED'
      F35_FORCED_ELAPSED_MS="$elapsed_ms"
      F35_FORCED_OBSERVATION_OUTCOME='INVALID'
      f35_emit_summary
      return 1
    fi
    elapsed_ms=$((now_ms - start_ms))
    if [ "$job_state" = 'created' ] || [ "$job_state" = 'retry' ] || [ "$job_state" = 'active' ]; then
      if [ "$elapsed_ms" -ge 100000 ]; then
        F35_FORCED_ELAPSED_MS="$elapsed_ms"
        f35_add_invalid_reason 'OBSERVER_DEADLINE_EXCEEDED'
        F35_FORCED_OBSERVATION_OUTCOME='INVALID'
        f35_emit_summary
        return 1
      fi
      f45_q1_sleep
      continue
    fi

    F35_FORCED_ELAPSED_MS="$elapsed_ms"
    F35_FORCED_TERMINAL_SUBMISSION_STATE="$submission_state"
    F35_FORCED_TERMINAL_EVENT_FAILURE_CODE="$terminal_failure_code"
    F35_FORCED_TERMINAL_PGBOSS_STATE="$job_state"
    F35_FORCED_TERMINAL_PGBOSS_OUTPUT_CODE="$output_code"

    if ! f35_capture_pod_witness; then
      f35_add_invalid_reason 'POD_WITNESS_UNAVAILABLE'
      F35_FORCED_POD_AFTER_TERMINAL_JSON='null'
    else
      F35_FORCED_POD_AFTER_TERMINAL_JSON="$F35_CAPTURED_POD_WITNESS_JSON"
      if ! f35_pod_witnesses_equal "$F35_FORCED_POD_BEFORE_POST_JSON" "$F35_FORCED_POD_AFTER_TERMINAL_JSON"; then
        f35_add_invalid_reason 'POD_UID_OR_RESTART_CHANGED'
      fi
    fi
    if ! f35_capture_postgres_cgroup; then
      F35_FORCED_CGROUP_AFTER_JSON='null'
      F35_FORCED_CGROUP_AFTER_REASON="$F35_CGROUP_CAPTURE_ERROR"
    else
      F35_FORCED_CGROUP_AFTER_JSON="$F35_CAPTURED_CGROUP_JSON"
    fi
    f35_compute_cgroup_delta
    if ! f35_pod_witnesses_equal "$F35_FORCED_POD_AFTER_ROLLOUT_JSON" "$F35_FORCED_POD_BEFORE_POST_JSON"; then
      f35_add_invalid_reason 'POD_CHANGED_BEFORE_POST'
    fi
    if [ "$job_state" = 'failed' ]; then
      if [ "${#F35_FORCED_INVALID_REASONS[@]}" -eq 0 ]; then
        F35_FORCED_OBSERVATION_OUTCOME='JOB_FAILED_57014'
      fi
      f35_emit_summary
      return 2
    fi
    if [ "$job_state" != 'completed' ]; then
      f35_add_invalid_reason 'PG_BOSS_TERMINAL_STATE_UNEXPECTED'
    fi
    if [ "$submission_state" != 'DRAFT' ] || [ "$terminal_count" -ne 1 ] \
      || [ "$terminal_event_id" != "$latest_event_id" ] \
      || [ -z "$terminal_failure_code" ] || [ "$terminal_failure_code" != "$latest_failure_code" ]; then
      f35_add_invalid_reason 'SUBMISSION_TERMINAL_EVENT_INVALID'
    fi
    if [ "$terminal_failure_code" != "$expected_code" ]; then
      f35_add_invalid_reason 'EXPECTED_FAILURE_CODE_MISMATCH'
    fi
    if [ "${#F35_FORCED_INVALID_REASONS[@]}" -ne 0 ]; then
      F35_FORCED_OBSERVATION_OUTCOME='INVALID'
      f35_emit_summary
      return 1
    fi

    F35_FORCED_FINAL_DETAIL_GET_COUNT=1
    if ! final_status="$(curl --silent --show-error \
      --connect-timeout 2 --max-time 20 \
      --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
      --header "Authorization: Bearer ${token}" \
      --output "$final_response" --write-out '%{http_code}' \
      "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}" \
      2>"$final_error")"; then
      f35_add_invalid_reason 'FINAL_INGRESS_GET_FAILED'
    else
      F35_FORCED_FINAL_HTTP_STATUS="$final_status"
      if [ "$final_status" = '200' ]; then
        if ! final_fields="$(node -e '
          let input = "";
          process.stdin.on("data", (chunk) => input += chunk).on("end", () => {
            try {
              const response = JSON.parse(input);
              const state = response.submission?.state ?? response.state ?? null;
              const code = response.latestEvent?.failureCode ?? null;
              if ((state !== null && typeof state !== "string") || (code !== null && typeof code !== "string")) process.exit(1);
              process.stdout.write(`${state ?? ""}\t${code ?? ""}`);
            } catch {
              process.exit(1);
            }
          });
        ' < "$final_response" 2>/dev/null)"; then
          f35_add_invalid_reason 'FINAL_INGRESS_BODY_INVALID'
        else
          IFS=$'\t' read -r F35_FORCED_FINAL_STATE F35_FORCED_FINAL_FAILURE_CODE <<< "$final_fields"
          if [ "$F35_FORCED_FINAL_STATE" != "$submission_state" ] \
            || [ "$F35_FORCED_FINAL_FAILURE_CODE" != "$terminal_failure_code" ]; then
            f35_add_invalid_reason 'FINAL_INGRESS_MISMATCH'
          fi
        fi
      else
        f35_add_invalid_reason 'FINAL_INGRESS_STATUS_INVALID'
      fi
    fi
    if [ "${#F35_FORCED_INVALID_REASONS[@]}" -ne 0 ]; then
      F35_FORCED_OBSERVATION_OUTCOME='INVALID'
      f35_emit_summary
      return 1
    fi
    F35_FORCED_OBSERVATION_OUTCOME='BUSINESS_REFUSAL_OBSERVED'
    if ! f35_emit_summary; then
      return 1
    fi
    return 0
  done

  if ! now_ms="$(f35_now_ms 2>/dev/null)"; then
    f35_add_invalid_reason 'OBSERVER_CLOCK_FAILED'
  else
    F35_FORCED_ELAPSED_MS=$((now_ms - start_ms))
  fi
  f35_add_invalid_reason 'OBSERVER_DEADLINE_EXCEEDED'
  F35_FORCED_OBSERVATION_OUTCOME='INVALID'
  f35_emit_summary
  return 1
}

# Capture the submit path before the forced-queue leg restores the API pods.
# This is deliberately best-effort: a diagnostic failure must not replace the
# original delivery-test failure with a second, less useful error.
dump_submit_diagnostics() {
  local token="$1"
  local submission_id="$2"
  local label="$3"
  local api_selector="app.kubernetes.io/instance=${RELEASE_NAME},app.kubernetes.io/component=api"
  local api_pods=""
  local submission_body="$TMP_DIR/submit-diagnostics-${label}.body"

  echo "[delivery-test] submit diagnostics: ${label}" >&2

  echo "--- API pods and current logs (${api_selector}) ---" >&2
  api_pods="$(kubectl get pods \
    --namespace "$NAMESPACE" \
    --selector "$api_selector" \
    --output jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}' \
    --request-timeout=15s 2>&1 || true)"
  if [ -z "$api_pods" ]; then
    echo "[delivery-test] no API pods returned by selector" >&2
  else
    printf '%s\n' "$api_pods" >&2
    while IFS= read -r api_pod; do
      [ -z "$api_pod" ] && continue
      echo "--- API pod ${api_pod} current logs ---" >&2
      kubectl logs --namespace "$NAMESPACE" "pod/$api_pod" \
        --tail=200 --timestamps --request-timeout=15s >&2 || true
      echo "--- API pod ${api_pod} previous logs ---" >&2
      kubectl logs --namespace "$NAMESPACE" "pod/$api_pod" \
        --previous --tail=200 --timestamps --request-timeout=15s >&2 || true
    done <<< "$api_pods"
  fi

  echo "--- submission from ingress (state and latestEvent) ---" >&2
  local ingress_status=0
  curl --silent --show-error \
    --connect-timeout 2 --max-time 10 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${token}" \
    --output "$submission_body" \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}" >&2 || ingress_status=$?
  if [ "$ingress_status" -eq 0 ]; then
    node -e "
      const response = JSON.parse(require('node:fs').readFileSync('$submission_body', 'utf8'));
      process.stdout.write(JSON.stringify({
        state: response.submission?.state ?? response.state ?? null,
        latestEvent: response.latestEvent ?? null,
      }, null, 2));
      process.stdout.write('\\n');
    " >&2 || cat "$submission_body" >&2 || true
  else
    # A saturated API is exactly when this dump runs, so this read is the one
    # capture that regularly cannot complete. Name the curl exit code — 28 is
    # the read timing out, and that is itself a finding — and never cat a file
    # curl never created.
    echo "[delivery-test] submission ingress read failed (curl exit ${ingress_status}); the database captures below carry the same state" >&2
    if [ -s "$submission_body" ]; then cat "$submission_body" >&2; fi
  fi

  echo "--- submission_event rows (${submission_id}) ---" >&2
  echo "event_id|submission_id|tenant_id|from_state|to_state|actor|comment|failure_code|at" >&2
  kubectl exec --namespace "$NAMESPACE" deployment/postgresql -- \
    env PGPASSWORD=tide_dev_password psql --host=127.0.0.1 --username=tide --dbname=tide \
      --tuples-only --no-align --field-separator='|' \
      --command="SELECT event_id, submission_id, tenant_id, from_state, to_state, actor, comment, failure_code, at FROM submission_event WHERE submission_id = '${submission_id}'::uuid ORDER BY at ASC, event_id ASC;" \
    >&2 || true

  echo "--- pg-boss submit rows (${submission_id}) ---" >&2
  echo "id|name|state|retry_count|created_on|started_on|completed_on|output" >&2
  kubectl exec --namespace "$NAMESPACE" deployment/postgresql -- \
    env PGPASSWORD=tide_dev_password psql --host=127.0.0.1 --username=tide --dbname=tide \
      --tuples-only --no-align --field-separator='|' \
      --command="SELECT id, name, state, retry_count, created_on, started_on, completed_on, output FROM pgboss.job WHERE name = 'tide-submit-recalc' AND data::text LIKE '%${submission_id}%' ORDER BY created_on DESC;" \
    >&2 || true

  echo "--- pg-boss submit archive rows (${submission_id}) ---" >&2
  echo "id|name|state|retry_count|created_on|started_on|completed_on|output" >&2
  local archive_table=""
  archive_table="$(kubectl exec --namespace "$NAMESPACE" deployment/postgresql -- \
    env PGPASSWORD=tide_dev_password psql --host=127.0.0.1 --username=tide --dbname=tide \
      --tuples-only --no-align \
      --command="SELECT to_regclass('pgboss.archive');" 2>/dev/null | tr -d '[:space:]' || true)"
  if [ "$archive_table" = "pgboss.archive" ]; then
    kubectl exec --namespace "$NAMESPACE" deployment/postgresql -- \
      env PGPASSWORD=tide_dev_password psql --host=127.0.0.1 --username=tide --dbname=tide \
        --tuples-only --no-align --field-separator='|' \
        --command="SELECT id, name, state, retry_count, created_on, started_on, completed_on, output FROM pgboss.archive WHERE name = 'tide-submit-recalc' AND data::text LIKE '%${submission_id}%' ORDER BY created_on DESC;" \
      >&2 || true
  else
    echo "[delivery-test] pgboss.archive is not present in the installed pg-boss schema" >&2
  fi
}

diagnostics_db_query() {
  local label="$1"
  local query="$2"

  echo "--- ${label} ---" >&2
  kubectl exec --namespace "$NAMESPACE" --request-timeout=20s deployment/postgresql -- \
    env PGPASSWORD=tide_dev_password PGOPTIONS='-c statement_timeout=15000' \
      psql --host=127.0.0.1 --username=tide --dbname=tide \
        --set=ON_ERROR_STOP=1 --pset=pager=off --command="$query" \
    >&2 || echo "[delivery-test] ${label} unavailable (bounded diagnostic query failed)" >&2
}

diagnostics_cluster_capacity() {
  local nodes_file="$TMP_DIR/diagnostics-nodes.json"
  local pods_file="$TMP_DIR/diagnostics-pods.json"

  echo "--- node allocatable versus pod CPU/memory requests ---" >&2
  if ! kubectl get nodes --output=json --request-timeout=15s >"$nodes_file" 2>&1; then
    echo "[delivery-test] node allocatable capture unavailable" >&2
    cat "$nodes_file" >&2 || true
    return 0
  fi
  if ! kubectl get pods --all-namespaces --output=json --request-timeout=15s >"$pods_file" 2>&1; then
    echo "[delivery-test] pod request capture unavailable" >&2
    cat "$pods_file" >&2 || true
    return 0
  fi

  node - "$nodes_file" "$pods_file" <<'NODE' >&2
const fs = require('node:fs');

const nodes = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const pods = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));

function cpuMillicores(value) {
  if (!value) return 0;
  const text = String(value);
  return text.endsWith('m') ? Number.parseFloat(text) : Number.parseFloat(text) * 1000;
}

function memoryBytes(value) {
  if (!value) return 0;
  const match = /^([0-9.]+)(Ki|Mi|Gi|Ti|K|M|G|T)?$/.exec(String(value));
  if (!match) return 0;
  const multipliers = { Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4, K: 1000, M: 1000 ** 2, G: 1000 ** 3, T: 1000 ** 4 };
  return Number.parseFloat(match[1]) * (multipliers[match[2] ?? ''] ?? 1);
}

function formatMemory(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)}Gi`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)}Mi`;
  return `${Math.round(bytes)}B`;
}

function requestForPod(pod) {
  const app = pod.spec?.containers ?? [];
  const init = pod.spec?.initContainers ?? [];
  const sum = (containers) => containers.reduce((total, container) => ({
    cpu: total.cpu + cpuMillicores(container.resources?.requests?.cpu),
    memory: total.memory + memoryBytes(container.resources?.requests?.memory),
  }), { cpu: 0, memory: 0 });
  const appSum = sum(app);
  const initMax = init.reduce((total, container) => ({
    cpu: Math.max(total.cpu, cpuMillicores(container.resources?.requests?.cpu)),
    memory: Math.max(total.memory, memoryBytes(container.resources?.requests?.memory)),
  }), { cpu: 0, memory: 0 });
  return {
    cpu: Math.max(appSum.cpu, initMax.cpu),
    memory: Math.max(appSum.memory, initMax.memory),
  };
}

for (const node of nodes.items ?? []) {
  const name = node.metadata?.name ?? '<unknown>';
  const requests = (pods.items ?? [])
    .filter((pod) => pod.spec?.nodeName === name)
    .map(requestForPod)
    .reduce((total, request) => ({
      cpu: total.cpu + request.cpu,
      memory: total.memory + request.memory,
    }), { cpu: 0, memory: 0 });
  const allocatable = node.status?.allocatable ?? {};
  console.log(
    `node=${name}`
    + ` cpu_allocatable=${cpuMillicores(allocatable.cpu).toFixed(0)}m`
    + ` cpu_requests=${requests.cpu.toFixed(0)}m`
    + ` memory_allocatable=${formatMemory(memoryBytes(allocatable.memory))}`
    + ` memory_requests=${formatMemory(requests.memory)}`,
  );
}
NODE
}

diagnostics_pod_health() {
  local label="$1"
  local selector="$2"
  local pods_file="$TMP_DIR/diagnostics-${label}-pods.json"

  echo "--- ${label} pod restart and OOM status (${selector}) ---" >&2
  if ! kubectl get pods --namespace "$NAMESPACE" --selector "$selector" \
    --output=json --request-timeout=15s >"$pods_file" 2>&1; then
    echo "[delivery-test] ${label} pod health capture unavailable" >&2
    cat "$pods_file" >&2 || true
    return 0
  fi

  node - "$pods_file" "$label" <<'NODE' >&2
const fs = require('node:fs');
const payload = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const label = process.argv[3];

for (const pod of payload.items ?? []) {
  const statuses = [
    ...(pod.status?.initContainerStatuses ?? []),
    ...(pod.status?.containerStatuses ?? []),
  ];
  if (statuses.length === 0) {
    console.log(`${label} pod=${pod.metadata?.name ?? '<unknown>'} container_status=missing`);
    continue;
  }
  for (const status of statuses) {
    const currentReason = status.state?.terminated?.reason
      ?? status.state?.waiting?.reason
      ?? (status.state?.running ? 'running' : 'unknown');
    const lastReason = status.lastState?.terminated?.reason ?? 'none';
    const oomKilled = currentReason === 'OOMKilled' || lastReason === 'OOMKilled';
    console.log(
      `${label} pod=${pod.metadata?.name ?? '<unknown>'}`
      + ` container=${status.name ?? '<unknown>'}`
      + ` restartCount=${status.restartCount ?? 0}`
      + ` oomKilled=${oomKilled}`
      + ` currentReason=${currentReason}`
      + ` lastReason=${lastReason}`,
    );
  }
}
NODE
}

upgrade_submit_timeout() {
  local timeout_ms="$1"
  local max_concurrent_recalculations="${2:-2}"
  local old_api_pod_records=""

  if ! [[ "$max_concurrent_recalculations" =~ ^[1-9][0-9]*$ ]]; then
    echo "[delivery-test] invalid SUBMIT_MAX_CONCURRENT_RECALCULATIONS=${max_concurrent_recalculations}" >&2
    return 1
  fi
  if ! old_api_pod_records="$(api_pod_records)" || [ -z "$old_api_pod_records" ]; then
    echo "[delivery-test] could not capture API pod UIDs before the settings upgrade" >&2
    return 1
  fi
  echo "[delivery-test] applying SUBMIT_TIMEOUT_MS=${timeout_ms} (SUBMIT_MAX_CONCURRENT_RECALCULATIONS=${max_concurrent_recalculations})"
  helm upgrade "$RELEASE_NAME" "$REPOSITORY_ROOT/deploy/helm/tide" \
    --namespace "$NAMESPACE" \
    --reuse-values \
    --set-string "api.submitTimeoutMs=${timeout_ms}" \
    --set-string "api.submitMaxConcurrentRecalculations=${max_concurrent_recalculations}" \
    --wait \
    --timeout 180s
  # The ConfigMap checksum makes this value change roll envFrom consumers.
  # Wait for rollout status and then require every captured old UID to be gone;
  # a pod name can be reused, but its UID cannot.
  if ! wait_for_old_api_pods_to_disappear "$old_api_pod_records"; then
    echo "[delivery-test] automatic API rollout did not replace every old pod UID" >&2
    return 1
  fi
  wait_for_ingress_consecutive api /api/healthz 5
}

f63_read_submit_settings() {
  kubectl exec --namespace "$NAMESPACE" --request-timeout=15s \
    deployment/"$RELEASE_NAME-tide-api" -- node -e '
      const { loadEnvironment } = require("/app/dist/config.js");
      const environment = loadEnvironment();
      process.stdout.write(JSON.stringify({
        submitTimeoutMs: environment.SUBMIT_TIMEOUT_MS,
        submitMaxConcurrentRecalculations: environment.SUBMIT_MAX_CONCURRENT_RECALCULATIONS,
      }));
    '
}

f63_assert_submit_settings() {
  local expected_timeout="$1"
  local expected_ceiling="$2"
  local actual=''
  if ! actual="$(f63_read_submit_settings)"; then
    echo '[delivery-test] F63 could not read submit settings inside the API container' >&2
    return 1
  fi
  echo "[delivery-test] F63 submit settings in container: ${actual}"
  F63_SETTINGS="$actual" F63_EXPECTED_TIMEOUT="$expected_timeout" F63_EXPECTED_CEILING="$expected_ceiling" node -e '
    const settings = JSON.parse(process.env.F63_SETTINGS);
    if (settings.submitTimeoutMs !== Number(process.env.F63_EXPECTED_TIMEOUT)
      || settings.submitMaxConcurrentRecalculations !== Number(process.env.F63_EXPECTED_CEILING)) process.exit(1);
  '
}

f63_release_holder() {
  if [ "${F63_HOLDER_FD_OPEN:-0}" -eq 1 ]; then
    printf 'ROLLBACK;\n' >&8 2>/dev/null || true
    exec 8>&-
    F63_HOLDER_FD_OPEN=0
  fi
  if [ -n "${F63_HOLDER_PID:-}" ]; then
    wait "$F63_HOLDER_PID" >/dev/null 2>&1 || true
    F63_HOLDER_PID=''
  fi
}

f45_signal_process_tree() {
  local parent_pid="$1"
  local signal="$2"
  local child_pids=''
  local child_pid=''

  child_pids="$(pgrep -P "$parent_pid" 2>/dev/null || true)"
  for child_pid in $child_pids; do
    f45_signal_process_tree "$child_pid" "$signal"
  done
  kill -s "$signal" "$parent_pid" 2>/dev/null || true
}

f45_report_docker_hung() {
  local image=''

  if [ "$F45_DOCKER_HUNG_REPORTED" -eq 1 ]; then
    return 0
  fi
  F45_DOCKER_HUNG_REPORTED=1
  echo '[delivery-test] Docker did not answer within the limit and is probably hung; finish cleanup by hand after it responds:' >&2

  if [ "${TIDE_KEEP_CLUSTER:-0}" != '1' ]; then
    if [ "$CLUSTER_WAS_PRESENT" -eq 0 ]; then
      printf '  k3d cluster delete %q\n' "$CLUSTER_NAME" >&2
      printf '  docker network rm %q\n' "k3d-${CLUSTER_NAME}" >&2
    fi
    if [ "$REGISTRY_WAS_PRESENT" -eq 0 ]; then
      printf '  k3d registry delete %q\n' "$REGISTRY_NAME" >&2
    fi
  fi

  if [ "${TIDE_KEEP_IMAGES:-0}" != '1' ]; then
    printf '  docker image rm -f' >&2
    for image in "$API_IMAGE" "$WEB_IMAGE" "$API_AMD64_IMAGE" "$WEB_AMD64_IMAGE" "$API_ARM64_IMAGE" "$WEB_ARM64_IMAGE"; do
      printf ' %q' "$image" >&2
    done
    printf '\n' >&2
  fi
}

f45_run_bounded() {
  local limit_seconds="$1"
  local output_file="$2"
  shift 2

  if [ "$F45_DOCKER_UNRESPONSIVE" -eq 1 ]; then
    return 125
  fi

  local status_file="${output_file}.status"
  local command_pid=''
  local started_at="$SECONDS"
  local term_started_at=0
  local command_status=0

  : > "$output_file" || return 1
  rm -f "$status_file"
  (
    trap 'exit 143' TERM
    set +e
    "$@" > "$output_file" 2>/dev/null
    command_status=$?
    printf '%s\n' "$command_status" > "$status_file"
    exit 0
  ) &
  command_pid=$!

  while [ ! -f "$status_file" ]; do
    if (( SECONDS - started_at >= limit_seconds )); then
      F45_DOCKER_UNRESPONSIVE=1
      f45_signal_process_tree "$command_pid" TERM
      term_started_at="$SECONDS"
      while [ ! -f "$status_file" ] && (( SECONDS - term_started_at < F45_COMMAND_TERM_GRACE_SECONDS )); do
        sleep 0.1
      done
      if [ ! -f "$status_file" ]; then
        f45_signal_process_tree "$command_pid" KILL
      fi
      wait "$command_pid" >/dev/null 2>&1 || true
      rm -f "$status_file"
      if [ "$F45_CLEANUP_ACTIVE" -eq 1 ]; then
        f45_report_docker_hung
      fi
      return 124
    fi
    sleep 0.1
  done

  wait "$command_pid" >/dev/null 2>&1 || true
  command_status="$(cat "$status_file")"
  rm -f "$status_file"
  return "$command_status"
}

f45_run_cleanup_command() {
  local limit_seconds="$1"
  shift
  local output_file=''
  local command_status=0

  output_file="$(mktemp "$TMP_DIR/f45-cleanup-command.XXXXXX")" || return 1
  if f45_run_bounded "$limit_seconds" "$output_file" "$@"; then
    command_status=0
  else
    command_status=$?
  fi
  rm -f "$output_file" "${output_file}.status"
  return "$command_status"
}

f45_docker_network_exists() {
  local output_file=''
  local exists_status=2
  local awk_status=0

  [ "$F45_DOCKER_UNRESPONSIVE" -eq 1 ] && return 2
  output_file="$(mktemp "$TMP_DIR/f45-network-list.XXXXXX")" || return 2
  if f45_run_bounded "$F45_DOCKER_NETWORK_RM_TIMEOUT_SECONDS" "$output_file" docker network ls --format '{{.Name}}'; then
    if awk -v expected="k3d-${CLUSTER_NAME}" '$1 == expected { found = 1 } END { exit(found ? 0 : 1) }' "$output_file"; then
      exists_status=0
    else
      awk_status=$?
      if [ "$awk_status" -eq 1 ]; then exists_status=1; else exists_status=2; fi
    fi
  fi
  rm -f "$output_file" "${output_file}.status"
  return "$exists_status"
}

f45_docker_images_exist() {
  local output_file=''
  local exists_status=1
  local grep_status=0
  local image=''

  [ "$F45_DOCKER_UNRESPONSIVE" -eq 1 ] && return 2
  output_file="$(mktemp "$TMP_DIR/f45-image-list.XXXXXX")" || return 2
  if f45_run_bounded "$F45_DOCKER_IMAGE_RM_TIMEOUT_SECONDS" "$output_file" docker image ls --format '{{.Repository}}:{{.Tag}}'; then
    for image in "$@"; do
      if grep -F -x -- "$image" "$output_file" >/dev/null; then
        exists_status=0
        break
      else
        grep_status=$?
        if [ "$grep_status" -ne 1 ]; then
          exists_status=2
          break
        fi
      fi
    done
  else
    exists_status=2
  fi
  rm -f "$output_file" "${output_file}.status"
  return "$exists_status"
}

registry_exists() {
  local output_file=''
  local exists_status=2

  output_file="$(mktemp "$TMP_DIR/f45-registry-list.XXXXXX")" || return 2
  if f45_run_bounded "$F45_REGISTRY_LIST_TIMEOUT_SECONDS" "$output_file" k3d registry list; then
    if awk -v expected="$REGISTRY_NAME" \
      '$1 == expected || $1 == "k3d-" expected { found = 1 } END { exit(found ? 0 : 1) }' "$output_file"; then
      exists_status=0
    else
      exists_status=1
    fi
  else
    exists_status=2
  fi
  rm -f "$output_file" "${output_file}.status"
  return "$exists_status"
}

cluster_exists() {
  local output_file=''
  local exists_status=2

  output_file="$(mktemp "$TMP_DIR/f45-cluster-list.XXXXXX")" || return 2
  if f45_run_bounded "$F45_CLUSTER_LIST_TIMEOUT_SECONDS" "$output_file" k3d cluster list; then
    if awk -v expected="$CLUSTER_NAME" \
      '$1 == expected { found = 1 } END { exit(found ? 0 : 1) }' "$output_file"; then
      exists_status=0
    else
      exists_status=1
    fi
  else
    exists_status=2
  fi
  rm -f "$output_file" "${output_file}.status"
  return "$exists_status"
}

f45_check_resource_ownership() {
  local list_status=0

  if cluster_exists; then
    CLUSTER_WAS_PRESENT=1
  else
    list_status=$?
    if [ "$list_status" -eq 2 ]; then
      echo '[delivery-test] k3d cluster list failed or timed out; refusing to start because resource ownership is unknown' >&2
      return 1
    fi
  fi

  if registry_exists; then
    REGISTRY_WAS_PRESENT=1
  else
    list_status=$?
    if [ "$list_status" -eq 2 ]; then
      echo '[delivery-test] k3d registry list failed or timed out; refusing to start because resource ownership is unknown' >&2
      return 1
    fi
  fi
}

diagnostics() {
  if [ "$CLUSTER_READY" -ne 1 ]; then
    return 0
  fi

  echo "[delivery-test] cluster diagnostics:" >&2
  kubectl get pods --all-namespaces -o wide --request-timeout=15s >&2 || true
  kubectl get events --all-namespaces --sort-by=.lastTimestamp --request-timeout=15s >&2 || true
  kubectl describe deployment --namespace "$NAMESPACE" \
    "$RELEASE_NAME-tide-api" "$RELEASE_NAME-tide-web" keycloak \
    --request-timeout=15s >&2 || true
  kubectl logs --namespace "$NAMESPACE" deployment/"$RELEASE_NAME-tide-api" \
    --tail=200 --timestamps --request-timeout=15s >&2 || true
  kubectl logs --namespace "$NAMESPACE" deployment/"$RELEASE_NAME-tide-api" \
    --previous --tail=200 --timestamps --request-timeout=15s >&2 || true
  kubectl logs --namespace "$NAMESPACE" "job/$BOOTSTRAP_JOB" \
    --tail=200 --timestamps --request-timeout=15s >&2 || true
  kubectl logs --namespace "$NAMESPACE" "job/object-store-buckets" \
    --tail=200 --timestamps --request-timeout=15s >&2 || true
  # The object store is a Deployment that can crash-loop before it ever serves:
  # CI run 36238659262 showed CrashLoopBackOff and no line saying why. Print
  # both the current and the previous container's log, and how it last ended.
  echo "--- object-store container state ---" >&2
  kubectl get pods --namespace "$NAMESPACE" -l app.kubernetes.io/name=tide-delivery-object-store \
    -o jsonpath='{range .items[*]}{.metadata.name} restarts={.status.containerStatuses[0].restartCount} lastReason={.status.containerStatuses[0].lastState.terminated.reason} lastExit={.status.containerStatuses[0].lastState.terminated.exitCode}{"\n"}{end}' \
    --request-timeout=15s >&2 || true
  kubectl logs --namespace "$NAMESPACE" deployment/object-store \
    --tail=80 --timestamps --request-timeout=15s >&2 || true
  kubectl logs --namespace "$NAMESPACE" deployment/object-store \
    --previous --tail=80 --timestamps --request-timeout=15s >&2 || true
  kubectl logs --namespace "$NAMESPACE" deployment/keycloak \
    --tail=200 --timestamps --request-timeout=15s >&2 || true
  kubectl logs --namespace "$NAMESPACE" "job/$APP_USER_CHECK_JOB" \
    --tail=200 --timestamps --request-timeout=15s >&2 || true

  echo "--- metrics-server pod usage ---" >&2
  kubectl top pod --all-namespaces --containers --request-timeout=15s >&2 \
    || echo "[delivery-test] metrics-server did not answer for pods" >&2
  kubectl top node --request-timeout=15s >&2 \
    || echo "[delivery-test] metrics-server did not answer for nodes" >&2
  diagnostics_cluster_capacity
  diagnostics_db_query \
    'PostgreSQL sessions running longer than 3 seconds' \
    "SELECT pid, usename, application_name, client_addr, state, wait_event_type, wait_event, query_start, clock_timestamp() - query_start AS elapsed, regexp_replace(query, E'[[:space:]]+', ' ', 'g') AS query_text
       FROM pg_stat_activity
      WHERE datname = current_database()
        AND state <> 'idle'
        AND query_start IS NOT NULL
        AND query_start < clock_timestamp() - interval '3 seconds'
      ORDER BY query_start ASC;"
  diagnostics_db_query \
    'PostgreSQL blocked sessions and blockers' \
    "SELECT blocked.pid AS blocked_pid,
            blocked.state AS blocked_state,
            blocked.wait_event_type AS blocked_wait_event_type,
            blocked.wait_event AS blocked_wait_event,
            blocked.query_start AS blocked_query_start,
            regexp_replace(blocked.query, E'[[:space:]]+', ' ', 'g') AS blocked_query,
            blocked_lock.locktype,
            blocked_lock.mode AS blocked_mode,
            blocked_lock.relation::regclass AS relation,
            blocker.pid AS blocker_pid,
            blocker.state AS blocker_state,
            blocker.query_start AS blocker_query_start,
            regexp_replace(blocker.query, E'[[:space:]]+', ' ', 'g') AS blocker_query
       FROM pg_locks blocked_lock
       JOIN pg_stat_activity blocked ON blocked.pid = blocked_lock.pid
       LEFT JOIN LATERAL unnest(pg_blocking_pids(blocked.pid)) AS blocker_pid(pid) ON TRUE
       LEFT JOIN pg_stat_activity blocker ON blocker.pid = blocker_pid.pid
      WHERE blocked_lock.granted = FALSE
      ORDER BY blocked.query_start ASC NULLS LAST;"
  diagnostics_db_query \
    'PostgreSQL connection count against the API pool max of 10 (pg-boss is separate)' \
    "SELECT 10 AS configured_pool_max,
            count(*) FILTER (WHERE usename = 'tide_runtime' AND coalesce(application_name, '') NOT LIKE 'pgboss%') AS api_database_pool_connections,
            count(*) FILTER (WHERE usename = 'tide_runtime' AND application_name LIKE 'pgboss%') AS pgboss_pool_connections,
            count(*) FILTER (WHERE usename = 'tide_runtime') AS runtime_user_connections,
            count(*) FILTER (WHERE usename = 'tide') AS owner_connections,
            count(*) AS all_client_connections
       FROM pg_stat_activity
      WHERE datname = current_database()
        AND backend_type = 'client backend';
     SELECT usename, application_name, client_addr, state, count(*) AS connections
       FROM pg_stat_activity
      WHERE datname = current_database()
        AND backend_type = 'client backend'
      GROUP BY usename, application_name, client_addr, state
      ORDER BY connections DESC, usename, application_name;"
  diagnostics_pod_health api "app.kubernetes.io/instance=${RELEASE_NAME},app.kubernetes.io/component=api"
  diagnostics_pod_health postgres 'app.kubernetes.io/name=tide-delivery-postgresql'
}

on_error() {
  status=$?
  trap - ERR
  echo "[delivery-test] FAILED at line ${BASH_LINENO[0]}: ${BASH_COMMAND}" >&2
  report_token_ages
  if [ "$F35_FORCED_FAILURE" -eq 1 ]; then
    echo "[delivery-test] F35 forced-failure diagnostics already emitted as a redacted summary" >&2
  else
    diagnostics
  fi
  exit "$status"
}

f45_dispose_owned() {
  local kind="$1"
  local name="$2"
  local was_present="$3"
  local marker=''
  local exists_function=''
  local exists_status=0
  local output_file=''

  case "$kind" in
    cluster)
      marker='F45_CLUSTER_DELETE'
      exists_function=cluster_exists
      ;;
    registry)
      marker='F45_REGISTRY_DELETE'
      exists_function=registry_exists
      ;;
    *)
      echo "[delivery-test] F45 unsupported cleanup kind: $kind" >&2
      return 2
      ;;
  esac

  if [ "$was_present" -eq 1 ]; then
    echo "[delivery-test] $marker=SKIPPED_PREEXISTING name=$name"
    return 0
  fi

  if "$exists_function"; then
    exists_status=0
  else
    exists_status=$?
  fi
  if [ "$exists_status" -eq 1 ]; then
    echo "[delivery-test] $marker=NOT_CREATED name=$name"
    return 0
  fi
  if [ "$exists_status" -eq 2 ]; then
    echo "[delivery-test] $marker=UNKNOWN name=$name" >&2
    F45_CLEANUP_UNCONFIRMED=1
    return 0
  fi

  output_file="$(mktemp "$TMP_DIR/f45-${kind}-delete.XXXXXX")" || {
    echo "[delivery-test] $marker=UNKNOWN name=$name" >&2
    F45_CLEANUP_UNCONFIRMED=1
    return 0
  }
  if [ "$kind" = "cluster" ]; then
    f45_run_bounded "$F45_CLUSTER_DELETE_TIMEOUT_SECONDS" "$output_file" k3d cluster delete "$name" || true
  else
    f45_run_bounded "$F45_REGISTRY_DELETE_TIMEOUT_SECONDS" "$output_file" k3d registry delete "$name" || true
  fi
  rm -f "$output_file" "${output_file}.status"

  if [ "$F45_DOCKER_UNRESPONSIVE" -eq 1 ]; then
    echo "[delivery-test] $marker=UNKNOWN name=$name" >&2
    F45_CLEANUP_UNCONFIRMED=1
    return 0
  fi

  if "$exists_function"; then
    exists_status=0
  else
    exists_status=$?
  fi
  case "$exists_status" in
    0)
      echo "[delivery-test] $marker=FAILED name=$name" >&2
      F45_CLEANUP_UNCONFIRMED=1
      ;;
    1)
      echo "[delivery-test] $marker=DELETED name=$name"
      ;;
    *)
      echo "[delivery-test] $marker=UNKNOWN name=$name" >&2
      F45_CLEANUP_UNCONFIRMED=1
      ;;
  esac
}

cleanup() {
  status=$?
  local cleanup_check_status=2
  set +e
  trap - EXIT ERR
  F45_DOCKER_UNRESPONSIVE=0
  F45_DOCKER_HUNG_REPORTED=0
  F45_CLEANUP_UNCONFIRMED=0
  F45_CLEANUP_ACTIVE=1
  f63_release_holder

  echo "[delivery-test] cleaning Helm release and namespace"
  helm uninstall "$RELEASE_NAME" --namespace "$NAMESPACE" --wait --timeout 120s >/dev/null 2>&1 || true
  kubectl delete namespace "$NAMESPACE" --wait=true --timeout=120s >/dev/null 2>&1 || true

  if [ "${TIDE_KEEP_CLUSTER:-0}" = "1" ]; then
    echo "[delivery-test] retaining cluster and registry because TIDE_KEEP_CLUSTER=1"
  else
    f45_dispose_owned cluster "$CLUSTER_NAME" "$CLUSTER_WAS_PRESENT"
    f45_dispose_owned registry "$REGISTRY_NAME" "$REGISTRY_WAS_PRESENT"
    if [ "$CLUSTER_WAS_PRESENT" -eq 0 ]; then
      # k3d can leave the labelled Docker network behind after deleting the
      # last node. Remove it after the registry, which may still be attached;
      # only the exact network we named is in scope here.
      if f45_run_cleanup_command "$F45_DOCKER_NETWORK_RM_TIMEOUT_SECONDS" docker network rm "k3d-${CLUSTER_NAME}"; then
        :
      else
        if [ "$F45_DOCKER_UNRESPONSIVE" -eq 1 ]; then
          cleanup_check_status=2
        else
          f45_docker_network_exists
          cleanup_check_status=$?
        fi
        case "$cleanup_check_status" in
          0)
            echo "[delivery-test] F45_DOCKER_NETWORK_RM=FAILED name=k3d-${CLUSTER_NAME}" >&2
            F45_CLEANUP_UNCONFIRMED=1
            ;;
          1)
            ;;
          *)
            echo "[delivery-test] F45_DOCKER_NETWORK_RM=UNKNOWN name=k3d-${CLUSTER_NAME}" >&2
            F45_CLEANUP_UNCONFIRMED=1
            ;;
        esac
      fi
    fi
  fi

  # The images this run tagged. They carry a per-commit tag, so they are never
  # dangling and `docker image prune` will not touch them — 69 runs left 138
  # tagged images and 22 GB on a laptop before anyone noticed. Only the exact
  # tags built above are named here; nothing else on the host is in scope.
  if [ "${TIDE_KEEP_IMAGES:-0}" = "1" ]; then
    echo "[delivery-test] retaining built images because TIDE_KEEP_IMAGES=1"
  else
    if f45_run_cleanup_command "$F45_DOCKER_IMAGE_RM_TIMEOUT_SECONDS" docker image rm -f \
      "$API_IMAGE" "$WEB_IMAGE" \
      "$API_AMD64_IMAGE" "$WEB_AMD64_IMAGE" \
      "$API_ARM64_IMAGE" "$WEB_ARM64_IMAGE"; then
      echo "[delivery-test] removed the images tagged $IMAGE_TAG"
    else
      if [ "$F45_DOCKER_UNRESPONSIVE" -eq 1 ]; then
        cleanup_check_status=2
      else
        f45_docker_images_exist \
          "$API_IMAGE" "$WEB_IMAGE" \
          "$API_AMD64_IMAGE" "$WEB_AMD64_IMAGE" \
          "$API_ARM64_IMAGE" "$WEB_ARM64_IMAGE"
        cleanup_check_status=$?
      fi
      case "$cleanup_check_status" in
        0)
          echo "[delivery-test] F45_DOCKER_IMAGE_RM=FAILED name=$IMAGE_TAG" >&2
          F45_CLEANUP_UNCONFIRMED=1
          ;;
        1)
          ;;
        *)
          echo "[delivery-test] F45_DOCKER_IMAGE_RM=UNKNOWN name=$IMAGE_TAG" >&2
          F45_CLEANUP_UNCONFIRMED=1
          ;;
      esac
    fi
  fi

  rm -rf "$TMP_DIR"
  F45_CLEANUP_ACTIVE=0
  # `AGENTS.md` said the final line is this script's verdict. It was not.
  # A run whose *parse* failed part-way — bash reads a script incrementally, so
  # editing the file while it runs does exactly that — reached this trap with
  # `$?` still 0 and printed "completed and cleaned up" after two of seven
  # steps. Exit 0, cluster torn down, nothing red.
  #
  # A verdict has to be set by reaching the end, not by the absence of a
  # failure. Nothing but the last line of the script sets this marker.
  if [ "$status" -eq 0 ] && [ "$DELIVERY_TEST_REACHED_THE_END" -ne 1 ]; then
    echo '[delivery-test] STOPPED BEFORE THE END with a zero status — the run proved nothing' >&2
    echo '[delivery-test] the usual cause is the script being edited while it ran' >&2
    status=1
  fi
  if [ "$status" -eq 0 ] && { [ "$F45_CLEANUP_UNCONFIRMED" -eq 1 ] || [ "$F45_DOCKER_UNRESPONSIVE" -eq 1 ]; }; then
    echo '[delivery-test] the run passed, but cleanup could not confirm it removed what it created — see the F45 markers above' >&2
    status=1
  fi
  if [ "$status" -eq 0 ]; then
    echo "[delivery-test] completed and cleaned up"
  else
    echo "[delivery-test] cleanup completed after failure (exit $status)" >&2
  fi
  exit "$status"
}

curl_keycloak() {
  curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 10 \
    --resolve "${KEYCLOAK_HOST}:${INGRESS_PORT}:127.0.0.1" \
    "$@"
}

wait_for_keycloak() {
  local config_file="$TMP_DIR/keycloak-oidc-config.json"
  local error_file="$TMP_DIR/keycloak-oidc-config.error"
  local attempt=1
  local status=""
  local curl_status=0
  local started_at=$SECONDS

  while [ "$attempt" -le 60 ]; do
    if status="$(curl_keycloak \
      --output "$config_file" \
      --write-out '%{http_code}' \
      "${KEYCLOAK_ISSUER_URL}/.well-known/openid-configuration" \
      2>"$error_file")"; then
      curl_status=0
    else
      curl_status=$?
      status="000"
    fi
    if [ "$status" = "200" ]; then
      echo "[delivery-test] Keycloak OIDC discovery reachable through its ingress"
      return 0
    fi
    echo "[delivery-test] Keycloak OIDC poll $attempt/60: curl=$curl_status http=$status; retrying" >&2
    sleep 2
    attempt=$((attempt + 1))
  done

  echo "[delivery-test] timed out waiting for Keycloak OIDC discovery after $((SECONDS - started_at))s ($((attempt - 1)) polls; last curl=$curl_status http=$status)" >&2
  sed -n '1,8p' "$error_file" >&2 || true
  if [ -s "$config_file" ]; then cat "$config_file" >&2; fi
  return 1
}

assert_issuer_strings() {
  # The trap this whole round exists for: the API validates `iss` as a string
  # and derives the JWKS URL from that same string, so one issuer URL for the
  # API and another for the browser passes every unit test and fails at the
  # demo. Compared byte for byte, not "did it return 200".
  #
  # What red looks like: install with a different api.keycloakIssuerUrl and
  #   issuer mismatch: discovery=http://... api=http://... expected=http://...
  local discovery_file="$TMP_DIR/keycloak-oidc-config.json"
  local api_issuer=""
  local discovered_issuer=""

  curl_keycloak --fail \
    --output "$discovery_file" \
    "${KEYCLOAK_ISSUER_URL}/.well-known/openid-configuration"
  discovered_issuer="$(node -e "const value=JSON.parse(require('node:fs').readFileSync(0,'utf8')); process.stdout.write(value.issuer || '');" < "$discovery_file")"
  api_issuer="$(kubectl get configmap "$RELEASE_NAME-tide-api-config" \
    --namespace "$NAMESPACE" --output jsonpath='{.data.KEYCLOAK_ISSUER_URL}')"

  if [ "$discovered_issuer" != "$api_issuer" ] || [ "$api_issuer" != "$KEYCLOAK_ISSUER_URL" ]; then
    echo "[delivery-test] issuer mismatch: discovery=$discovered_issuer api=$api_issuer expected=$KEYCLOAK_ISSUER_URL" >&2
    return 1
  fi
  echo "[delivery-test] issuer exact match through ingress: $discovered_issuer"
}

prove_spa_assets_load() {
  # `/` returns index.html no matter what the ingress does to the path, so a
  # 200 on the web root proves nothing about whether the SPA can actually boot.
  # The bundle is the first thing index.html asks for; if the rewrite rule
  # swallows it, the browser is handed HTML where it expected JavaScript and
  # the app is a blank page. Ask for the real asset the real page names.
  #
  # What red looks like, watched on purpose: put use-regex and rewrite-target
  # back into ingress.annotations in values.yaml, where they applied to the SPA
  # rule as well, and this reports
  #   the ingress served HTML where the SPA bundle should be: /assets/index-*.js
  # That is the state every gate was green in until round 23.
  local index_file="$TMP_DIR/spa-index.html"
  local asset_path=""
  local asset_file="$TMP_DIR/spa-asset.js"
  local first_line=""

  if ! curl --fail --silent --show-error --connect-timeout 2 --max-time 10 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --output "$index_file" \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/"; then
    echo "[delivery-test] could not fetch the SPA index through the ingress" >&2
    return 1
  fi

  asset_path="$(node -e "
    const html = require('node:fs').readFileSync('$index_file', 'utf8');
    const match = html.match(/src=\"(\/assets\/[^\"]+\.js)\"/);
    process.stdout.write(match ? match[1] : '');
  ")"
  if [ -z "$asset_path" ]; then
    echo "[delivery-test] the SPA index names no /assets/*.js bundle" >&2
    return 1
  fi

  if ! curl --fail --silent --show-error --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --output "$asset_file" \
    "http://${INGRESS_HOST}:${INGRESS_PORT}${asset_path}"; then
    echo "[delivery-test] the SPA bundle is not reachable through the ingress: $asset_path" >&2
    return 1
  fi

  first_line="$(head -c 200 "$asset_file")"
  case "$first_line" in
    *'<!doctype'*|*'<!DOCTYPE'*|*'<html'*)
      echo "[delivery-test] the ingress served HTML where the SPA bundle should be: $asset_path" >&2
      echo "[delivery-test] this is the rewrite rule swallowing the path; the app would be a blank page" >&2
      return 1
      ;;
  esac
  echo "[delivery-test] SPA bundle through ingress: $asset_path ($(wc -c < "$asset_file" | tr -d '[:space:]') bytes, not HTML)"
}

prove_api_readiness() {
  # What red looks like: returning 200 from the SPA fallback cannot pass this;
  # the JSON discriminator and all three checks are required, not status alone.
  local body="$TMP_DIR/api-readyz.json"
  local code=""
  code="$(curl --silent --show-error --connect-timeout 2 --max-time 10 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" --output "$body" --write-out '%{http_code}' "http://${INGRESS_HOST}:${INGRESS_PORT}/api/readyz")"
  if [ "$code" != 200 ]; then echo "[delivery-test] readiness status expected 200, got $code" >&2; return 1; fi
  if ! node -e "const b=require('node:fs').readFileSync('$body','utf8'); const x=JSON.parse(b); if(x.status!=='ready'||!x.checks?.database||!x.checks?.submitQueue||!x.checks?.exportQueue) process.exit(1)"; then
    echo '[delivery-test] readiness body lacks ready discriminator or required checks' >&2; return 1
  fi
  echo '[delivery-test] readiness through ingress has all checks'
}

prove_api_probe_paths() {
  # What red looks like: leaving readiness at /healthz fails here even though
  # prove_api_readiness still passes, proving ingress is not kubelet evidence.
  local paths
  paths="$(kubectl get deployment "${RELEASE_NAME}-tide-api" --namespace "$NAMESPACE" -o jsonpath='{.spec.template.spec.containers[0].livenessProbe.httpGet.path} {.spec.template.spec.containers[0].readinessProbe.httpGet.path}')"
  if [ "$paths" != '/healthz /readyz' ]; then echo "[delivery-test] API probe paths expected /healthz /readyz, got $paths" >&2; return 1; fi
  echo "[delivery-test] API probe paths: $paths"
}

prove_readiness_rejects_web_fallback() {
  # What red looks like: a status-only readiness check accepts this missing
  # web path because nginx deliberately returns index.html with HTTP 200.
  local body="$TMP_DIR/readyz-web-fallback.html"
  local code=""
  code="$(curl --silent --show-error --connect-timeout 2 --max-time 10 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" --output "$body" --write-out '%{http_code}' "http://${INGRESS_HOST}:${INGRESS_PORT}/readyz-web-fallback")"
  if [ "$code" != 200 ] || ! head -c 200 "$body" | grep -Eqi '<!doctype|<html'; then
    echo '[delivery-test] expected the web fallback to return 200 HTML' >&2; return 1
  fi
  if node -e "JSON.parse(require('node:fs').readFileSync('$body','utf8')); process.exit(0)"; then
    echo '[delivery-test] readiness discriminator accepted web fallback HTML' >&2; return 1
  fi
  echo '[delivery-test] web fallback is 200 HTML and rejected by readiness JSON discriminator'
}

prove_brand_assets_load() {
  # The brand files are the only images the app ships, and nginx serves this
  # SPA with `try_files $uri $uri/ /index.html`: a file that did not make it
  # into the image comes back as the HTML document with a 200, so the app
  # renders a broken image and no status code anywhere says why. Enumerated
  # from the repository, never from a list kept here — the first asset nobody
  # remembered to add would otherwise pass in silence.
  #
  # What red looks like, watched on purpose: delete one PNG from
  # apps/web/public/brand, rebuild the web image, and this reports
  #   the ingress served HTML where a brand asset should be: /brand/<name>.png
  local brand_dir="$REPOSITORY_ROOT/apps/web/public/brand"
  local asset_file="$TMP_DIR/brand-asset.bin"
  local signature=""
  local count=0
  local name=""

  if [ ! -d "$brand_dir" ]; then
    echo "[delivery-test] the brand asset directory is missing: $brand_dir" >&2
    return 1
  fi

  # `find`, not a `*.png` glob: under `set -u` an unmatched glob would reach
  # curl as the literal string `*.png`, and the failure would read as a missing
  # asset rather than as an empty directory.
  while IFS= read -r name; do
    [ -n "$name" ] || continue
    count=$((count + 1))
    if ! curl --fail --silent --show-error --connect-timeout 2 --max-time 20 \
      --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
      --output "$asset_file" \
      "http://${INGRESS_HOST}:${INGRESS_PORT}/brand/${name}"; then
      echo "[delivery-test] a brand asset is not reachable through the ingress: /brand/$name" >&2
      return 1
    fi
    signature="$(head -c 8 "$asset_file" | od -An -tx1 | tr -d ' \n')"
    if [ "$signature" != "89504e470d0a1a0a" ]; then
      echo "[delivery-test] the ingress served HTML where a brand asset should be: /brand/$name" >&2
      echo "[delivery-test] this is the SPA fallback answering for a file that never shipped" >&2
      return 1
    fi
  done <<< "$(find "$brand_dir" -maxdepth 1 -type f -name '*.png' -exec basename {} \; | sort)"

  if [ "$count" -eq 0 ]; then
    echo "[delivery-test] no brand asset was found to prove in $brand_dir" >&2
    return 1
  fi
  echo "[delivery-test] brand assets through ingress: $count PNG file(s), none served as HTML"
}

assert_runtime_config() {
  local config_file="$TMP_DIR/web-runtime-config.body"
  local runtime_issuer=""
  local runtime_api_base=""

  if ! wait_for_ingress web-runtime-config /config.json; then
    echo "[delivery-test] SPA runtime config is not reachable through the web ingress before timeout" >&2
    return 1
  fi
  runtime_issuer="$(node -e "const value=JSON.parse(require('node:fs').readFileSync(0,'utf8')); process.stdout.write(value.keycloak?.issuerUrl || '');" < "$config_file")"
  runtime_api_base="$(node -e "const value=JSON.parse(require('node:fs').readFileSync(0,'utf8')); process.stdout.write(value.apiBaseUrl || '');" < "$config_file")"
  if [ "$runtime_issuer" != "$KEYCLOAK_ISSUER_URL" ]; then
    echo "[delivery-test] SPA/API issuer mismatch: web=$runtime_issuer api=$KEYCLOAK_ISSUER_URL" >&2
    return 1
  fi
  if [ "$runtime_api_base" != "/api" ]; then
    echo "[delivery-test] SPA runtime API base is not /api: $runtime_api_base" >&2
    return 1
  fi
  echo "[delivery-test] SPA runtime config through ingress: issuer=$runtime_issuer apiBaseUrl=$runtime_api_base"
}

fetch_token_for_user() {
  local username="$1"
  # F73 — every caller but the aged-token negative wants the normal client.
  # That one wants a token that is already expired, which is a different
  # requirement from a token that expires after 300 seconds, and the realm
  # gives it its own client rather than moving the number F69 pins.
  local client="${2:-tide-api}"
  local response_file="$TMP_DIR/token-${username}-${client}.json"
  local error_file="$TMP_DIR/token-${username}-${client}.error"
  local status=""

  if ! status="$(curl_keycloak \
    --request POST \
    --header 'content-type: application/x-www-form-urlencoded' \
    --data-urlencode "client_id=${client}" \
    --data-urlencode 'grant_type=password' \
    --data-urlencode "username=${username}" \
    --data-urlencode 'password=tide-demo-password' \
    --output "$response_file" \
    --write-out '%{http_code}' \
    "${KEYCLOAK_ISSUER_URL}/protocol/openid-connect/token" 2>"$error_file")"; then
    echo "[delivery-test] token request failed for $username: $(sed -n '1,4p' "$error_file")" >&2
    return 1
  fi
  if [ "$status" != "200" ]; then
    echo "[delivery-test] token request for $username returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "const value=JSON.parse(require('node:fs').readFileSync(0,'utf8')); if(typeof value.access_token !== 'string' || value.access_token.length === 0) process.exit(1); process.stdout.write(value.access_token);" < "$response_file"
}

token_claims() {
  printf '%s' "$1" | node -e "let input=''; process.stdin.on('data', (chunk) => input += chunk).on('end', () => { const payload=JSON.parse(Buffer.from(input.trim().split('.')[1], 'base64url').toString('utf8')); process.stdout.write(JSON.stringify({iat:payload.iat ?? null, exp:payload.exp ?? null, sub:payload.sub ?? null, aud:payload.aud ?? null})); });"
}

fetch_wrong_audience_token() {
  local response_file="$TMP_DIR/f61-invalid-audience-token.json"
  local error_file="$TMP_DIR/f61-invalid-audience-token.error"
  local status=""

  # Keycloak's existing admin-cli client can mint a same-realm access token
  # without the tide-api audience. It is a fresh credential, and no realm
  # object is created or changed for this control.
  if ! status="$(curl_keycloak \
    --request POST \
    --header 'content-type: application/x-www-form-urlencoded' \
    --data-urlencode 'client_id=admin-cli' \
    --data-urlencode 'grant_type=password' \
    --data-urlencode 'username=parent-demo' \
    --data-urlencode 'password=tide-demo-password' \
    --output "$response_file" \
    --write-out '%{http_code}' \
    "${KEYCLOAK_ISSUER_URL}/protocol/openid-connect/token" 2>"$error_file")"; then
    echo '[delivery-test] wrong-audience token request could not reach Keycloak' >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != '200' ]; then
    echo "[delivery-test] wrong-audience token request returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "const value=JSON.parse(require('node:fs').readFileSync(0,'utf8')); if(typeof value.access_token !== 'string' || value.access_token.length === 0) process.exit(1); process.stdout.write(value.access_token);" < "$response_file"
}

mint_parent_token_at_boundary() {
  local section="$1"
  local token=""
  local subject=""

  if ! token="$(fetch_token_for_user parent-demo)"; then
    echo "[delivery-test] F61 could not re-mint the parent token at the ${section} boundary" >&2
    return 1
  fi
  subject="$(token_subject "$token")"
  if [ "$subject" != '00000000-0000-4000-8000-000000000961' ]; then
    echo "[delivery-test] F61 parent token changed actor at the ${section} boundary: subject=${subject}" >&2
    return 1
  fi
  PUBLISH_TOKEN="$token"
  echo "[delivery-test] F61 parent token re-minted at ${section} boundary: subject=${subject}"
}

mint_unit_ab_tokens_at_boundary() {
  local section="$1"
  local token_a=""
  local token_b=""

  if ! token_a="$(fetch_token_for_user unit-a-demo)"; then
    echo "[delivery-test] F63 could not re-mint the unit A token at the ${section} boundary" >&2
    return 1
  fi
  if [ "$(token_subject "$token_a")" != '00000000-0000-4000-8000-000000000962' ]; then
    echo "[delivery-test] F63 unit A token changed actor at the ${section} boundary" >&2
    return 1
  fi
  if ! token_b="$(fetch_token_for_user unit-b-demo)"; then
    echo "[delivery-test] F63 could not re-mint the unit B token at the ${section} boundary" >&2
    return 1
  fi
  if [ "$(token_subject "$token_b")" != '00000000-0000-4000-8000-000000000963' ]; then
    echo "[delivery-test] F63 unit B token changed actor at the ${section} boundary" >&2
    return 1
  fi
  unit_a_token="$token_a"
  unit_b_token="$token_b"
  echo "[delivery-test] F63 unit A and B tokens re-minted at ${section} boundary"
}

mint_unit_c_token_at_boundary() {
  local section="$1"
  local token=""
  local subject=""

  if ! token="$(fetch_token_for_user unit-c-demo)"; then
    echo "[delivery-test] F61 could not re-mint the unit C token at the ${section} boundary" >&2
    return 1
  fi
  subject="$(token_subject "$token")"
  if [ "$subject" != '00000000-0000-4000-8000-000000000964' ]; then
    echo "[delivery-test] F61 unit C token changed actor at the ${section} boundary: subject=${subject}" >&2
    return 1
  fi
  ACCESS_TOKEN="$token"
  echo "[delivery-test] F61 unit C token re-minted at ${section} boundary: subject=${subject}"
}

# Two subjects, not one. A resolver that ignored the request context and
# returned whichever app_user it found first would still satisfy a single
# UNIT_C assertion often enough to look green; it cannot satisfy both of these.
prove_me() {
  local token="$1"
  local expected_code="$2"
  local expected_name="$3"
  local response_file="$TMP_DIR/me-${expected_code}.body"
  local error_file="$TMP_DIR/me-${expected_code}.error"
  local status=""

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${token}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/me" 2>"$error_file")"; then
    echo "[delivery-test] /api/me request could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "200" ]; then
    echo "[delivery-test] /api/me returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$response_file', 'utf8'));
    if (response.entityCode !== '${expected_code}' || response.entityName !== '${expected_name}'
      || typeof response.displayName !== 'string' || typeof response.roleCode !== 'string') process.exit(1);
  "
  echo "[delivery-test] /api/me through ingress: HTTP 200 identity scoped to entity=${expected_code}"

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --output "${response_file}.anonymous" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/me" 2>"${error_file}.anonymous")"; then
    echo "[delivery-test] anonymous /api/me request could not reach the API" >&2
    sed -n '1,4p' "${error_file}.anonymous" >&2 || true
    return 1
  fi
  if [ "$status" != "401" ]; then
    echo "[delivery-test] anonymous /api/me returned HTTP $status instead of HTTP 401" >&2
    cat "${response_file}.anonymous" >&2
    return 1
  fi
  echo "[delivery-test] anonymous /api/me refused through ingress: HTTP 401"
}

prove_runtime_database_role() {
  local database_url=""
  local database_user=""
  local database_password=""
  local current_user=""
  local forbidden_write_error="$TMP_DIR/runtime-database-write.error"
  local forbidden_audit_error="$TMP_DIR/runtime-audit-write.error"

  database_url="$(kubectl get secret "${RELEASE_NAME}-tide-api-secrets" \
    --namespace "$NAMESPACE" \
    --output jsonpath='{.data.DATABASE_URL}' \
    --request-timeout=15s | node -e "let input=''; process.stdin.on('data', (chunk) => input += chunk).on('end', () => process.stdout.write(Buffer.from(input.trim(), 'base64').toString('utf8')));")"
  if [ -z "$database_url" ]; then
    echo "[delivery-test] API Secret did not expose DATABASE_URL" >&2
    return 1
  fi
  database_user="$(node -e "const url = new URL(process.argv[1]); process.stdout.write(decodeURIComponent(url.username));" "$database_url")"
  database_password="$(node -e "const url = new URL(process.argv[1]); process.stdout.write(decodeURIComponent(url.password));" "$database_url")"
  if [ -z "$database_user" ] || [ -z "$database_password" ] || [ "$database_user" = 'tide' ]; then
    echo "[delivery-test] API Secret still points at the schema owner" >&2
    return 1
  fi

  current_user="$(kubectl exec --namespace "$NAMESPACE" deployment/postgresql \
    --request-timeout=15s -- env PGPASSWORD="$database_password" \
      psql --host=127.0.0.1 --username="$database_user" --dbname=tide \
        --tuples-only --no-align --command='SELECT current_user;' | tr -d '[:space:]')"
  if [ "$current_user" != "$database_user" ]; then
    echo "[delivery-test] current_user=${current_user}, expected the API Secret role ${database_user}" >&2
    return 1
  fi
  echo "[delivery-test] runtime database credential connects as ${database_user}, not the schema owner"

  if kubectl exec --namespace "$NAMESPACE" deployment/postgresql \
    --request-timeout=15s -- env PGPASSWORD="$database_password" \
      psql --host=127.0.0.1 --username="$database_user" --dbname=tide \
        --set=ON_ERROR_STOP=1 \
        --command='UPDATE fact_value SET value_num = value_num WHERE false;' \
        >/dev/null 2>"$forbidden_write_error"; then
    echo "[delivery-test] runtime credential unexpectedly updated fact_value" >&2
    return 1
  fi
  if ! grep -qi 'permission denied' "$forbidden_write_error"; then
    echo "[delivery-test] forbidden fact_value write failed for an unexpected reason:" >&2
    sed -n '1,4p' "$forbidden_write_error" >&2
    return 1
  fi
  echo "[delivery-test] runtime UPDATE on fact_value refused by PostgreSQL"

  if kubectl exec --namespace "$NAMESPACE" deployment/postgresql \
    --request-timeout=15s -- env PGPASSWORD="$database_password" \
      psql --host=127.0.0.1 --username="$database_user" --dbname=tide \
        --set=ON_ERROR_STOP=1 \
        --command='DELETE FROM audit_log WHERE false;' \
        >/dev/null 2>"$forbidden_audit_error"; then
    echo "[delivery-test] runtime credential unexpectedly deleted from audit_log" >&2
    return 1
  fi
  if ! grep -qi 'permission denied' "$forbidden_audit_error"; then
    echo "[delivery-test] forbidden audit_log write failed for an unexpected reason:" >&2
    sed -n '1,4p' "$forbidden_audit_error" >&2
    return 1
  fi
  echo "[delivery-test] runtime DELETE on audit_log refused by PostgreSQL"
}

# D7-GAP — 0026's refusals, as the credential the deployed Secret carries.
#
# The fifteen-operation guard beside this one greps for `permission denied`,
# because those refusals are grants. These three are triggers, so they must
# say the trigger's own word, and they must target rows that exist: a BEFORE
# ROW trigger does not fire for an UPDATE that matches nothing, so the
# `WHERE false` shape the grant probes use would pass here without proving
# anything. Each statement is wrapped in an explicit transaction that rolls
# back, so a *missing* trigger is reported rather than committed.
d7_gap_count() {
  kubectl exec --namespace "$NAMESPACE" deployment/postgresql \
    --request-timeout=15s -- env PGPASSWORD="$2" \
      psql --host=127.0.0.1 --username="$1" --dbname=tide \
        --tuples-only --no-align --set=ON_ERROR_STOP=1 --command="$3" | tr -d '[:space:]'
}

d7_gap_expect_refusal() {
  local role="$1"
  local password="$2"
  local label="$3"
  local statement="$4"
  local error_file="$TMP_DIR/d7-gap-${label}.error"

  if kubectl exec --namespace "$NAMESPACE" deployment/postgresql \
    --request-timeout=15s -- env PGPASSWORD="$password" \
      psql --host=127.0.0.1 --username="$role" --dbname=tide \
        --set=ON_ERROR_STOP=1 --command="$statement" \
        >/dev/null 2>"$error_file"; then
    echo "[delivery-test] D7-GAP ${label} was NOT refused for role ${role}" >&2
    return 1
  fi
  if ! grep -q 'is refused' "$error_file"; then
    echo "[delivery-test] D7-GAP ${label} failed for an unexpected reason:" >&2
    sed -n '1,4p' "$error_file" >&2
    return 1
  fi
  echo "[delivery-test] D7-GAP ${label} refused as ${role}"
}

prove_approved_write_paths_refused() {
  local database_url database_user database_password
  local published_bindings published_versions approved_pins signed_cells

  database_url="$(kubectl get secret "${RELEASE_NAME}-tide-api-secrets" \
    --namespace "$NAMESPACE" \
    --output jsonpath='{.data.DATABASE_URL}' \
    --request-timeout=15s | node -e "let input=''; process.stdin.on('data', (chunk) => input += chunk).on('end', () => process.stdout.write(Buffer.from(input.trim(), 'base64').toString('utf8')));")"
  if [ -z "$database_url" ]; then
    echo "[delivery-test] D7-GAP: API Secret did not expose DATABASE_URL" >&2
    return 1
  fi
  database_user="$(node -e "const url = new URL(process.argv[1]); process.stdout.write(decodeURIComponent(url.username));" "$database_url")"
  database_password="$(node -e "const url = new URL(process.argv[1]); process.stdout.write(decodeURIComponent(url.password));" "$database_url")"
  if [ -z "$database_user" ] || [ "$database_user" = 'tide' ]; then
    echo "[delivery-test] D7-GAP: API Secret still points at the schema owner" >&2
    return 1
  fi

  # A probe over an empty set proves nothing and reads as a pass. Refuse to
  # report success unless each target actually has rows to refuse.
  published_bindings="$(d7_gap_count "$database_user" "$database_password" \
    "SELECT count(*) FROM cell_binding b JOIN template_version v ON v.tv_id = b.tv_id AND v.tenant_id = b.tenant_id WHERE v.status <> 'DRAFT';")"
  published_versions="$(d7_gap_count "$database_user" "$database_password" \
    "SELECT count(*) FROM template_version WHERE status <> 'DRAFT';")"
  approved_pins="$(d7_gap_count "$database_user" "$database_password" \
    "SELECT count(*) FROM consolidation_input ci JOIN submission s ON s.submission_id = ci.consolidated_submission_id AND s.tenant_id = ci.tenant_id WHERE s.state = 'APPROVED';")"
  signed_cells="$(d7_gap_count "$database_user" "$database_password" \
    "SELECT count(*) FROM submission_cell_value c JOIN submission s ON s.submission_id = c.submission_id AND s.tenant_id = c.tenant_id WHERE s.state NOT IN ('DRAFT', 'RETURNED');")"
  if [ "${published_bindings:-0}" -lt 1 ] || [ "${published_versions:-0}" -lt 1 ] || [ "${approved_pins:-0}" -lt 1 ] || [ "${signed_cells:-0}" -lt 1 ]; then
    echo "[delivery-test] D7-GAP has nothing to refuse: bindings=${published_bindings} versions=${published_versions} pins=${approved_pins} cells=${signed_cells}" >&2
    return 1
  fi
  echo "[delivery-test] D7-GAP targets: publishedBindings=${published_bindings} publishedVersions=${published_versions} approvedPins=${approved_pins} nonDraftCells=${signed_cells}"

  d7_gap_expect_refusal "$database_user" "$database_password" 'cell-binding-update' \
    "BEGIN; UPDATE cell_binding SET period_offset = period_offset + 1 WHERE tv_id IN (SELECT tv_id FROM template_version WHERE status <> 'DRAFT'); ROLLBACK;" || return 1
  d7_gap_expect_refusal "$database_user" "$database_password" 'platform-call-insert' \
    "BEGIN; INSERT INTO platform_call (call_id, tv_id, tenant_id, sheet_name, cell_ref, fn_name, args_json, call_key) SELECT gen_random_uuid(), tv_id, tenant_id, 'D7GAP', 'A1', 'TIDE_LOOKUP', '[]'::jsonb, 'd7-gap-witness' FROM template_version WHERE status <> 'DRAFT' LIMIT 1; ROLLBACK;" || return 1
  d7_gap_expect_refusal "$database_user" "$database_password" 'consolidation-pin-delete' \
    "BEGIN; DELETE FROM consolidation_input ci USING submission s WHERE s.submission_id = ci.consolidated_submission_id AND s.tenant_id = ci.tenant_id AND s.state = 'APPROVED'; ROLLBACK;" || return 1
  # F72 — the typed figures of a form that has left the unit's hands. Swapped
  # before approval they become a signed fact, which no control detects.
  d7_gap_expect_refusal "$database_user" "$database_password" 'typed-cell-update' \
    "BEGIN; UPDATE submission_cell_value c SET raw_value = '424242' FROM submission s WHERE s.submission_id = c.submission_id AND s.tenant_id = c.tenant_id AND s.state NOT IN ('DRAFT', 'RETURNED'); ROLLBACK;" || return 1
}

# D7-GAP — the nightly render-drift verification is a new path, and a path that
# has only ever run on a laptop has not been delivered. This is the deployed
# image saying it registered the queue on the boss it shares with export.
prove_render_drift_queue_registered() {
  local logs_file="$TMP_DIR/render-drift-queue.log"

  if ! kubectl logs --namespace "$NAMESPACE" deployment/"$RELEASE_NAME-tide-api" \
    --request-timeout=30s --tail=-1 >"$logs_file" 2>&1; then
    echo '[delivery-test] D7-GAP could not read API logs for the queue start line' >&2
    return 1
  fi
  if ! grep -q 'export_queue_started' "$logs_file"; then
    echo '[delivery-test] D7-GAP found no export_queue_started line in the API log' >&2
    return 1
  fi
  if ! grep 'export_queue_started' "$logs_file" | grep -q 'tide-render-drift'; then
    echo '[delivery-test] D7-GAP: the API started its queues without tide-render-drift' >&2
    grep 'export_queue_started' "$logs_file" | tail -1 >&2
    return 1
  fi
  echo '[delivery-test] D7-GAP render-drift queue registered by the deployed API'
}

prove_api_environment_database_credentials() {
  local selector="app.kubernetes.io/instance=${RELEASE_NAME},app.kubernetes.io/component=api"
  local expected_secret="${RELEASE_NAME}-tide-api-secrets"
  local pods=""
  local pod=""
  local env_file=""
  local env_count=0
  local total_env_count=0
  local variable_name=""
  local encoded_value=""
  local variable_value=""
  local parsed=""
  local database_user_encoded=""
  local database_password_encoded=""
  local database_host_encoded=""
  local database_port_encoded=""
  local database_name_encoded=""
  local database_user=""
  local database_password=""
  local database_host=""
  local database_port=""
  local database_name=""
  local operation_label=""
  local operation_sql=""
  local operation_error=""
  local roles_file="$TMP_DIR/api-environment-database-roles"
  local distinct_roles=""
  local pod_count=0

  if ! kubectl get deployment "${RELEASE_NAME}-tide-api" \
    --namespace "$NAMESPACE" \
    --output json \
    --request-timeout=15s | node -e '
      let input = "";
      process.stdin.on("data", (chunk) => input += chunk).on("end", () => {
        const expected = process.argv[1];
        const deployment = JSON.parse(input);
        const spec = deployment.spec?.template?.spec ?? {};
        const refs = [];
        for (const container of [...(spec.initContainers ?? []), ...(spec.containers ?? [])]) {
          for (const entry of container.env ?? []) {
            if (entry.valueFrom?.secretKeyRef?.name) refs.push(entry.valueFrom.secretKeyRef.name);
          }
          for (const entry of container.envFrom ?? []) {
            if (entry.secretRef?.name) refs.push(entry.secretRef.name);
          }
        }
        for (const volume of spec.volumes ?? []) {
          if (volume.secret?.secretName) refs.push(volume.secret.secretName);
          for (const source of volume.projected?.sources ?? []) {
            if (source.secret?.name) refs.push(source.secret.name);
          }
        }
        const distinct = [...new Set(refs)];
        if (!distinct.includes(expected) || distinct.some((name) => name !== expected)) {
          console.error(`[delivery-test] API Pod spec Secret references are not restricted to ${expected}: ${distinct.join(",") || "none"}`);
          process.exit(1);
        }
        console.log(`[delivery-test] API Pod spec Secret references restricted to ${expected}`);
      });
    ' "$expected_secret"; then
    return 1
  fi

  pods="$(kubectl get pods \
    --namespace "$NAMESPACE" \
    --selector "$selector" \
    --output jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}' \
    --request-timeout=15s)"
  if [ -z "$pods" ]; then
    echo "[delivery-test] no API pods found for credential enumeration" >&2
    return 1
  fi

  : >"$roles_file"
  while IFS= read -r pod; do
    [ -z "$pod" ] && continue
    pod_count=$((pod_count + 1))
    env_file="$TMP_DIR/api-environment-${pod}"
    if ! kubectl exec --namespace "$NAMESPACE" "pod/$pod" \
      --request-timeout=15s -- node -e '
        for (const [name, value] of Object.entries(process.env)) {
          process.stdout.write(`${name}\t${Buffer.from(value, "utf8").toString("base64")}\n`);
        }
      ' >"$env_file"; then
      echo "[delivery-test] could not enumerate environment for API pod ${pod}" >&2
      return 1
    fi
    env_count="$(wc -l <"$env_file" | tr -d '[:space:]')"
    total_env_count=$((total_env_count + env_count))

    while IFS=$'\t' read -r variable_name encoded_value; do
      [ -z "$variable_name" ] && continue
      if [ "$variable_name" = "MIGRATIONS_DATABASE_URL" ]; then
        echo "[delivery-test] exact-key control: API pod ${pod} exposes MIGRATIONS_DATABASE_URL" >&2
        return 1
      fi
      case "$variable_name" in
        PGUSER|PGPASSWORD|PGHOST|PGSERVICE|PGPASSFILE)
          echo "[delivery-test] API pod ${pod} exposes forbidden PostgreSQL environment variable ${variable_name}" >&2
          return 1
          ;;
      esac

      variable_value="$(node -e 'process.stdout.write(Buffer.from(process.argv[1], "base64").toString("utf8"));' "$encoded_value")"
      case "$variable_value" in
        postgres://*|postgresql://*)
          if ! parsed="$(node -e '
            try {
              const url = new URL(process.argv[1]);
              if (!url.username || !url.password || !url.hostname || !url.pathname.slice(1)) process.exit(2);
              const values = [
                decodeURIComponent(url.username),
                decodeURIComponent(url.password),
                url.hostname,
                url.port || "5432",
                decodeURIComponent(url.pathname.slice(1)),
              ];
              process.stdout.write(values.map((value) => Buffer.from(value, "utf8").toString("base64")).join("|"));
            } catch {
              process.exit(2);
            }
          ' "$variable_value")"; then
            echo "[delivery-test] PostgreSQL credential in ${variable_name} on pod ${pod} could not be parsed" >&2
            return 1
          fi
          IFS='|' read -r database_user_encoded database_password_encoded database_host_encoded database_port_encoded database_name_encoded <<<"$parsed"
          database_user="$(node -e 'process.stdout.write(Buffer.from(process.argv[1], "base64").toString("utf8"));' "$database_user_encoded")"
          database_password="$(node -e 'process.stdout.write(Buffer.from(process.argv[1], "base64").toString("utf8"));' "$database_password_encoded")"
          database_host="$(node -e 'process.stdout.write(Buffer.from(process.argv[1], "base64").toString("utf8"));' "$database_host_encoded")"
          database_port="$(node -e 'process.stdout.write(Buffer.from(process.argv[1], "base64").toString("utf8"));' "$database_port_encoded")"
          database_name="$(node -e 'process.stdout.write(Buffer.from(process.argv[1], "base64").toString("utf8"));' "$database_name_encoded")"
          printf '%s\n' "$database_user" >>"$roles_file"

          while IFS='|' read -r operation_label operation_sql; do
            [ -z "$operation_label" ] && continue
            operation_error="$TMP_DIR/api-environment-${pod}-${variable_name}-${operation_label}.error"
            if kubectl exec --namespace "$NAMESPACE" deployment/postgresql \
              --request-timeout=15s -- env PGPASSWORD="$database_password" \
                psql --host="$database_host" --port="$database_port" \
                  --username="$database_user" --dbname="$database_name" \
                  --set=ON_ERROR_STOP=1 --command="$operation_sql" \
                  >/dev/null 2>"$operation_error"; then
              echo "[delivery-test] credential role ${database_user} can ${operation_label}" >&2
              return 1
            fi
            if ! grep -qi 'permission denied' "$operation_error"; then
              echo "[delivery-test] ${operation_label} probe for credential role ${database_user} failed for an unexpected reason" >&2
              sed -n '1,4p' "$operation_error" >&2
              return 1
            fi
          done <<'OPERATIONS'
UPDATE fact_value|UPDATE fact_value SET value_num = value_num WHERE false;
DELETE fact_value|DELETE FROM fact_value WHERE false;
TRUNCATE fact_value|TRUNCATE fact_value;
UPDATE audit_log|UPDATE audit_log SET seq = seq WHERE false;
DELETE audit_log|DELETE FROM audit_log WHERE false;
TRUNCATE audit_log|TRUNCATE audit_log;
UPDATE approval|UPDATE approval SET decision = decision WHERE false;
DELETE approval|DELETE FROM approval WHERE false;
TRUNCATE approval|TRUNCATE approval;
UPDATE submission_event|UPDATE submission_event SET to_state = to_state WHERE false;
DELETE submission_event|DELETE FROM submission_event WHERE false;
TRUNCATE submission_event|TRUNCATE submission_event;
UPDATE derivation_snapshot|UPDATE derivation_snapshot SET fact_watermark = fact_watermark WHERE false;
DELETE derivation_snapshot|DELETE FROM derivation_snapshot WHERE false;
TRUNCATE derivation_snapshot|TRUNCATE derivation_snapshot;
OPERATIONS
          ;;
      esac
    done <"$env_file"
    echo "[delivery-test] API pod ${pod}: inspected ${env_count} environment variables"
  done <<<"$pods"

  distinct_roles="$(sort -u "$roles_file" | paste -sd ',' -)"
  if [ -z "$distinct_roles" ]; then
    echo "[delivery-test] no PostgreSQL credentials found in API pod environments" >&2
    return 1
  fi
  echo "[delivery-test] API environment credential guard: pods=${pod_count} variables=${total_env_count} roles=${distinct_roles}; all fifteen forbidden operations refused"
}

api_pod_records() {
  kubectl get pods \
    --namespace "$NAMESPACE" \
    --selector "app.kubernetes.io/instance=${RELEASE_NAME},app.kubernetes.io/component=api" \
    --output jsonpath='{range .items[*]}{.metadata.name}{"|"}{.metadata.uid}{"|"}{.metadata.labels.pod-template-hash}{"\n"}{end}' \
    --request-timeout=15s
}

wait_for_old_api_pods_to_disappear() {
  local old_records="$1"
  local old_name=""
  local old_uid=""
  local old_hash=""
  local current_uid=""
  local old_pods_remaining=1

  kubectl rollout status deployment/"$RELEASE_NAME-tide-api" --namespace "$NAMESPACE" --timeout=180s
  for _ in $(seq 1 180); do
    old_pods_remaining=0
    while IFS='|' read -r old_name old_uid old_hash; do
      [ -z "$old_name" ] && continue
      current_uid="$(kubectl get pod "$old_name" \
        --namespace "$NAMESPACE" \
        --ignore-not-found \
        --output jsonpath='{.metadata.uid}' \
        --request-timeout=15s)"
      if [ "$current_uid" = "$old_uid" ]; then
        old_pods_remaining=1
        break
      fi
    done <<<"$old_records"
    [ "$old_pods_remaining" -eq 0 ] && break
    sleep 1
  done
  if [ "$old_pods_remaining" -ne 0 ]; then
    echo "[delivery-test] old API pod UIDs survived the rollout:" >&2
    printf '%s\n' "$old_records" >&2
    return 1
  fi
  echo "[delivery-test] every old API pod UID has disappeared"
}

f60_pods_for_workload() {
  local workload="$1"
  local selector=""
  case "$workload" in
    api) selector="app.kubernetes.io/instance=${RELEASE_NAME},app.kubernetes.io/component=api" ;;
    web) selector="app.kubernetes.io/instance=${RELEASE_NAME},app.kubernetes.io/component=web" ;;
    *)
      echo "[delivery-test] F60 has no pod selector for workload=${workload}" >&2
      return 1
      ;;
  esac

  local pods=""
  if ! pods="$(kubectl get pods \
    --namespace "${NAMESPACE}" \
    --selector "$selector" \
    --field-selector=status.phase=Running \
    --output jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}' \
    --request-timeout=15s)"; then
    echo "[delivery-test] F60 could not enumerate ${workload} pods" >&2
    return 1
  fi
  if [ -z "$pods" ]; then
    echo "[delivery-test] F60 enumerated no Running ${workload} pods" >&2
    return 1
  fi
  printf '%s\n' "$pods"
}

f60_assert_default_automount_absent() {
  local workload="$1"
  local pods=""
  local pod=""
  local token_output=""
  local count=0

  if ! pods="$(f60_pods_for_workload "$workload")"; then
    return 1
  fi
  while IFS= read -r pod; do
    [ -z "$pod" ] && continue
    count=$((count + 1))
    if ! token_output="$(kubectl exec --namespace "${NAMESPACE}" "pod/$pod" \
      --request-timeout=15s -- sh -c '
        token_path=/var/run/secrets/kubernetes.io/serviceaccount/token
        if [ -f "$token_path" ]; then
          printf "F60_TOKEN_PRESENT path=%s\n" "$token_path"
          exit 42
        fi
        printf "F60_TOKEN_ABSENT path=%s\n" "$token_path"
      ' 2>&1)"; then
      if grep -Fq 'F60_TOKEN_PRESENT' <<<"$token_output"; then
        printf '%s\n' "$token_output"
        echo "[delivery-test] F60 ${workload} pod=${pod} has the default automounted ServiceAccount token" >&2
      else
        echo "[delivery-test] F60 ${workload} pod=${pod} token probe failed without the token-specific marker" >&2
        printf '%s\n' "$token_output" >&2
      fi
      return 1
    fi
    if ! grep -Fq 'F60_TOKEN_ABSENT' <<<"$token_output"; then
      echo "[delivery-test] F60 ${workload} pod=${pod} token probe returned an unrecognised success" >&2
      printf '%s\n' "$token_output" >&2
      return 1
    fi
    echo "[delivery-test] F60 ${workload} pod=${pod}: ${token_output}"
  done <<<"$pods"

  if [ "$count" -eq 0 ]; then
    echo "[delivery-test] F60 ${workload} pod enumeration produced no usable pods" >&2
    return 1
  fi
  case "$workload" in
    api) F60_API_PODS_CHECKED="$count" ;;
    web) F60_WEB_PODS_CHECKED="$count" ;;
  esac
  echo "[delivery-test] F60 ${workload} default automounted token absent: pods=${count}"
}

f60_prove_workloads_clean() {
  if ! f60_assert_default_automount_absent api; then
    return 1
  fi
  if ! f60_assert_default_automount_absent web; then
    return 1
  fi
  echo "[delivery-test] F60 clean in-container assertion: apiPods=${F60_API_PODS_CHECKED} webPods=${F60_WEB_PODS_CHECKED}"
}

f60_prove_watched_red_and_restore() {
  local old_api_pod_records=""
  local red_output="$TMP_DIR/f60-token-red.output"
  local live_setting=""

  if ! old_api_pod_records="$(api_pod_records)" || [ -z "$old_api_pod_records" ]; then
    echo "[delivery-test] F60 could not capture API pod UIDs before the live negative" >&2
    return 1
  fi
 echo "[delivery-test] F60 patching the live API Deployment to automountServiceAccountToken=true"
  kubectl patch deployment/"${RELEASE_NAME}-tide-api" \
    --namespace "${NAMESPACE}" \
    --type=merge \
    --patch '{"spec":{"template":{"spec":{"automountServiceAccountToken":true}}}}'
  live_setting="$(kubectl get deployment/"${RELEASE_NAME}-tide-api" \
    --namespace "${NAMESPACE}" \
    --output jsonpath='{.spec.template.spec.automountServiceAccountToken}' \
    --request-timeout=15s)"
  if [ "$live_setting" != "true" ]; then
    echo "[delivery-test] F60 live negative did not set the API Pod template to true: ${live_setting:-missing}" >&2
    return 1
  fi
  if ! wait_for_old_api_pods_to_disappear "$old_api_pod_records"; then
    echo "[delivery-test] F60 live negative rollout did not replace every old API pod UID" >&2
    return 1
  fi
  if f60_assert_default_automount_absent api >"$red_output" 2>&1; then
    echo "[delivery-test] F60 watched-red token negative did not fail" >&2
    cat "$red_output" >&2
    return 1
  fi
  if ! grep -Fq "F60_TOKEN_PRESENT path=${F60_TOKEN_PATH}" "$red_output"; then
    echo "[delivery-test] F60 watched-red token negative failed for the wrong reason" >&2
    cat "$red_output" >&2
    return 1
  fi
  echo "[delivery-test] F60_NEGATIVE_RED=YES reason=default automounted token present after live patch"
  cat "$red_output"

  if ! old_api_pod_records="$(api_pod_records)" || [ -z "$old_api_pod_records" ]; then
    echo "[delivery-test] F60 could not capture API pod UIDs before chart restoration" >&2
    return 1
  fi
  echo "[delivery-test] F60 restoring the corrected chart"
  apply_tide_release "$REPOSITORY_ROOT/deploy/helm/tide" yes no
  if ! wait_for_old_api_pods_to_disappear "$old_api_pod_records"; then
    echo "[delivery-test] F60 chart restoration did not replace every live-negative API pod UID" >&2
    return 1
  fi
  f60_prove_workloads_clean
}

f51_upgrade_api_config_value() {
  local values_path="$1"
  local value="$2"
  local old_api_pod_records=""

  if ! old_api_pod_records="$(api_pod_records)" || [ -z "$old_api_pod_records" ]; then
    echo "[delivery-test] F51 could not capture API pod UIDs before ${values_path} upgrade" >&2
    return 1
  fi
  echo "[delivery-test] F51 applying ${values_path}=${value} for an automatic-rollout proof"
  helm upgrade "$RELEASE_NAME" "$REPOSITORY_ROOT/deploy/helm/tide" \
    --namespace "$NAMESPACE" \
    --reuse-values \
    --set-string "${values_path}=${value}" \
    --wait \
    --timeout 180s
  if ! wait_for_old_api_pods_to_disappear "$old_api_pod_records"; then
    echo "[delivery-test] F51 automatic rollout did not replace every old API pod UID" >&2
    return 1
  fi
}

f51_post_timing_submit() {
  local token="$1"
  local submission_id="$2"
  local idempotency_key="$3"
  local response_file="$4"
  local status_file="$5"
  local error_file="$6"
  curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data "{\"submissionId\":\"${submission_id}\",\"idempotencyKey\":\"${idempotency_key}\",\"comment\":\"F51 queued timing witness.\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/submit" \
    > "$status_file" 2> "$error_file"
}

f51_wait_for_submit_queue_idle() {
  local query="SELECT count(*)::int FROM pgboss.job WHERE name = 'tide-submit-recalc' AND state IN ('created', 'retry', 'active');"
  local live_jobs=''
  for _ in $(seq 1 100); do
    live_jobs="$(kubectl exec --namespace "$NAMESPACE" --request-timeout=15s deployment/postgresql -- \
      env PGPASSWORD=tide_dev_password PGOPTIONS='-c statement_timeout=1000' \
        psql --host=127.0.0.1 --username=tide --dbname=tide --tuples-only --no-align --pset=pager=off \
          --command="$query" 2>/dev/null | sed -n '1p' | tr -d '[:space:]' || true)"
    if [ "$live_jobs" = '0' ]; then
      return 0
    fi
    f45_q1_sleep
  done
  echo "[delivery-test] F51 could not reach an idle submit queue before the timing burst (live jobs=${live_jobs:-unknown})" >&2
  return 1
}

f51_prepare_worker_timing_pair() {
  local parent_token="$1"
  local period_id='00000000-0000-4000-8000-00000000f516'
  local issue_response="$TMP_DIR/f51-timing-issue.body"
  local issue_error="$TMP_DIR/f51-timing-issue.error"
  local issue_status=''
  local ids_line=''
  local submission_a=''
  local submission_b=''
  local token_a=''
  local token_b=''
  local patch_payload=''
  local patch_response="$TMP_DIR/f51-timing-patch.body"
  local patch_error="$TMP_DIR/f51-timing-patch.error"
  local patch_status=''
  local key_a=''
  local key_b=''
  local response_a="$TMP_DIR/f51-timing-a.body"
  local response_b="$TMP_DIR/f51-timing-b.body"
  local status_a="$TMP_DIR/f51-timing-a.status"
  local status_b="$TMP_DIR/f51-timing-b.status"
  local error_a="$TMP_DIR/f51-timing-a.error"
  local error_b="$TMP_DIR/f51-timing-b.error"
  local post_a_pid=''
  local post_b_pid=''

  kubectl exec --namespace "$NAMESPACE" deployment/postgresql -- \
    env PGPASSWORD=tide_dev_password psql --host=127.0.0.1 --username=tide --dbname=tide \
      --set=ON_ERROR_STOP=1 --command="
        INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id)
        VALUES ('${period_id}'::uuid, '${F35_DELIVERY_TENANT_ID}'::uuid, 'MONTH', 'F51_TIMING', DATE '2026-08-10', DATE '2026-08-31', 2026, NULL)
        ON CONFLICT (period_id) DO NOTHING;
      "

  if ! issue_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"tvId\":\"${DEMO_TEMPLATE_VERSION_ID}\",\"periodId\":\"${period_id}\",\"scenarioId\":\"00000000-0000-4000-8000-000000000601\",\"hvId\":\"00000000-0000-4000-8000-000000000201\"}" \
    --output "$issue_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/issuances" 2>"$issue_error")"; then
    echo '[delivery-test] F51 timing-pair issuance could not reach the API' >&2
    sed -n '1,4p' "$issue_error" >&2 || true
    return 1
  fi
  if [ "$issue_status" != '201' ]; then
    echo "[delivery-test] F51 timing-pair issuance returned HTTP ${issue_status}" >&2
    cat "$issue_response" >&2
    return 1
  fi
  if ! ids_line="$(node -e '
    const response = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    if (response.issued?.length !== 5 || response.skipped?.length !== 0) process.exit(1);
    const ids = ["00000000-0000-4000-8000-000000000102", "00000000-0000-4000-8000-000000000103"].map((entityId) => {
      const row = response.issued.find((candidate) => candidate.entityId === entityId && candidate.kind === "UNIT");
      if (!row?.submissionId) process.exit(1);
      return row.submissionId;
    });
    process.stdout.write(ids.join("|"));
  ' < "$issue_response")"; then
    echo '[delivery-test] F51 timing-pair issuance did not contain two unit submissions' >&2
    return 1
  fi
  IFS='|' read -r submission_a submission_b <<< "$ids_line"
  token_a="$(fetch_token_for_user unit-a-demo)"
  token_b="$(fetch_token_for_user unit-b-demo)"
  patch_payload="$(build_six_month_input_payload "$submission_a" '100,110,120,130,140,150' '20,20,20,20,20,20' '0,0,0,0,0,0')"
  if ! patch_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request PATCH --header 'content-type: application/json' --header "Authorization: Bearer ${token_a}" \
    --data "$patch_payload" --output "$patch_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_a}/cells" 2>"$patch_error")" || [ "$patch_status" != '200' ]; then
    echo "[delivery-test] F51 timing-pair exact Unit A patch failed: HTTP ${patch_status}" >&2
    cat "$patch_response" >&2 || true
    return 1
  fi
  patch_payload="$(build_six_month_input_payload "$submission_b" '100,110,120,130,140,150' '20,20,20,20,20,20' '0,0,0,0,0,0')"
  if ! patch_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request PATCH --header 'content-type: application/json' --header "Authorization: Bearer ${token_b}" \
    --data "$patch_payload" --output "$patch_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_b}/cells" 2>"$patch_error")" || [ "$patch_status" != '200' ]; then
    echo "[delivery-test] F51 timing-pair exact Unit B patch failed: HTTP ${patch_status}" >&2
    cat "$patch_response" >&2 || true
    return 1
  fi

  if ! f51_wait_for_submit_queue_idle; then
    return 1
  fi
  key_a="$(new_idempotency_key)"
  key_b="$(new_idempotency_key)"
  f51_post_timing_submit "$token_a" "$submission_a" "$key_a" "$response_a" "$status_a" "$error_a" &
  post_a_pid="$!"
  f51_post_timing_submit "$token_b" "$submission_b" "$key_b" "$response_b" "$status_b" "$error_b" &
  post_b_pid="$!"
  if ! wait "$post_a_pid" || ! wait "$post_b_pid"; then
    echo '[delivery-test] F51 timing-pair ingress submit request failed' >&2
    sed -n '1,4p' "$error_a" >&2 || true
    sed -n '1,4p' "$error_b" >&2 || true
    return 1
  fi
  if [ "$(tr -d '[:space:]' < "$status_a")" != '201' ] || [ "$(tr -d '[:space:]' < "$status_b")" != '201' ]; then
    echo '[delivery-test] F51 timing-pair did not return HTTP 201 for both submits' >&2
    cat "$response_a" >&2 || true
    cat "$response_b" >&2 || true
    return 1
  fi
  if ! F51_TIMING_RESPONSE_A="$response_a" F51_TIMING_RESPONSE_B="$response_b" F51_TIMING_KEY_A="$key_a" F51_TIMING_KEY_B="$key_b" node -e '
    const fs = require("node:fs");
    const read = (name) => JSON.parse(fs.readFileSync(process.env[name], "utf8"));
    for (const [response, key] of [[read("F51_TIMING_RESPONSE_A"), process.env.F51_TIMING_KEY_A], [read("F51_TIMING_RESPONSE_B"), process.env.F51_TIMING_KEY_B]]) {
      if (response.submission?.state !== "PROCESSING" || response.event?.toState !== "PROCESSING" || response.event?.eventId !== key) process.exit(1);
    }
  '; then
    echo '[delivery-test] F51 timing-pair did not prove two queued PROCESSING claims' >&2
    return 1
  fi
  f51_record_worker_timing "$key_a" "$key_b"
}

f51_read_parsed_api_values() {
  kubectl exec --namespace "$NAMESPACE" --request-timeout=15s \
    deployment/"$RELEASE_NAME-tide-api" -- node -e '
      const { loadEnvironment } = require("/app/dist/config.js");
      const environment = loadEnvironment();
      process.stdout.write(JSON.stringify({
        DATABASE_MAX_CONNECTIONS: environment.DATABASE_MAX_CONNECTIONS,
        SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS: environment.SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS,
        SUBMIT_QUEUE_NOTIFY: environment.SUBMIT_QUEUE_NOTIFY,
        SUBMIT_QUEUE_BATCH_SIZE: environment.SUBMIT_QUEUE_BATCH_SIZE,
      }));
    '
}

f51_assert_parsed_api_values() {
  local expected_database_max_connections="$1"
  local actual=''
  if ! actual="$(f51_read_parsed_api_values)"; then
    echo '[delivery-test] F51 could not execute loadEnvironment() inside the API container' >&2
    return 1
  fi
  F51_PARSED_API_VALUES="$actual"
  echo "[delivery-test] F51 parsed API values in container: $actual"
  if ! F51_EXPECTED_DATABASE_MAX_CONNECTIONS="$expected_database_max_connections" \
    F51_PARSED_API_VALUES="$actual" node -e '
      const actual = JSON.parse(process.env.F51_PARSED_API_VALUES);
      const expected = {
        DATABASE_MAX_CONNECTIONS: Number(process.env.F51_EXPECTED_DATABASE_MAX_CONNECTIONS),
        SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS: 0.5,
        SUBMIT_QUEUE_NOTIFY: false,
        SUBMIT_QUEUE_BATCH_SIZE: 1,
      };
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        console.error(`expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
        process.exit(1);
      }
    '; then
    return 1
  fi
}

f51_prove_parsed_api_values() {
  if ! f51_assert_parsed_api_values 10; then
    echo '[delivery-test] F51 initial loadEnvironment() parse did not match the four decided values' >&2
    return 1
  fi

  if ! f51_upgrade_api_config_value api.databaseMaxConnections 11; then
    return 1
  fi
  local red_output=''
  local red_output_file="$TMP_DIR/f51-parse-control-red.output"
  if f51_assert_parsed_api_values 10 >"$red_output_file" 2>&1; then
    echo '[delivery-test] F51 parse watched-red control did not fail after changing databaseMaxConnections' >&2
    return 1
  fi
  red_output="$(<"$red_output_file")"
  F51_PARSE_CONTROL_RED=1
  echo '[delivery-test] F51_PARSE_CONTROL_RED=YES reason=DATABASE_MAX_CONNECTIONS_CHANGED'
  echo "$red_output"

  if ! f51_upgrade_api_config_value api.databaseMaxConnections 10; then
    return 1
  fi
  if ! f51_assert_parsed_api_values 10; then
    echo '[delivery-test] F51 parse control restore did not return the four decided values' >&2
    return 1
  fi
  echo '[delivery-test] F51 parse control restored'
}

f51_record_worker_timing() {
  local job_id_a="$1"
  local job_id_b="$2"
  local receipt=''
  local query="SELECT COALESCE(json_agg(json_build_object(
    'id', id::text,
    'createdMs', round((extract(epoch FROM created_on) * 1000)::numeric, 3),
    'startedMs', CASE WHEN started_on IS NULL THEN NULL ELSE round((extract(epoch FROM started_on) * 1000)::numeric, 3) END,
    'completedMs', CASE WHEN completed_on IS NULL THEN NULL ELSE round((extract(epoch FROM completed_on) * 1000)::numeric, 3) END
  ) ORDER BY CASE WHEN id = '${job_id_a}'::uuid THEN 0 ELSE 1 END), '[]'::json)::text
  FROM pgboss.job
  WHERE name = 'tide-submit-recalc' AND id IN ('${job_id_a}'::uuid, '${job_id_b}'::uuid);"

  for _ in $(seq 1 200); do
    receipt="$(kubectl exec --namespace "$NAMESPACE" --request-timeout=15s deployment/postgresql -- \
      env PGPASSWORD=tide_dev_password PGOPTIONS='-c statement_timeout=1000' \
        psql --host=127.0.0.1 --username=tide --dbname=tide --tuples-only --no-align --pset=pager=off \
          --command="$query" 2>/dev/null | sed -n '1p' | tr -d '[:space:]' || true)"
    if F51_TIMING_RECEIPT="$receipt" F51_TIMING_JOB_A="$job_id_a" F51_TIMING_JOB_B="$job_id_b" node -e '
      const jobs = JSON.parse(process.env.F51_TIMING_RECEIPT || "[]");
      const ids = new Set([process.env.F51_TIMING_JOB_A, process.env.F51_TIMING_JOB_B]);
      if (jobs.length !== 2 || jobs.some((job) => !ids.has(job.id) || job.startedMs === null || job.completedMs === null)) process.exit(1);
    ' 2>/dev/null; then
      break
    fi
    f45_q1_sleep
  done

  local timing_check=''
  if ! timing_check="$(F51_TIMING_RECEIPT="$receipt" F51_TIMING_JOB_A="$job_id_a" F51_TIMING_JOB_B="$job_id_b" node -e '
    const jobs = JSON.parse(process.env.F51_TIMING_RECEIPT || "[]");
    const ids = new Set([process.env.F51_TIMING_JOB_A, process.env.F51_TIMING_JOB_B]);
    const result = { jobs };
    const complete = jobs.length === 2
      && jobs.every((job) => ids.has(job.id) && job.createdMs !== null && job.startedMs !== null && job.completedMs !== null);
    if (complete) {
      const ordered = [...jobs].sort((left, right) => left.startedMs - right.startedMs);
      const first = ordered[0];
      const second = ordered[1];
      const duration = first.completedMs - first.startedMs;
      const gap = second.startedMs - first.completedMs;
      Object.assign(result, {
        firstId: first.id,
        secondId: second.id,
        duration,
        gap,
        secondCreatedDuringFirst: second.createdMs < first.completedMs,
        secondStartedAfterFirstCompletion: second.startedMs >= first.completedMs,
        durationInExistingBand: Number.isFinite(duration) && duration >= 400 && duration <= 1000,
        gapInExistingBand: Number.isFinite(gap) && gap >= 0 && gap < 500,
      });
    }
    process.stdout.write(JSON.stringify(result));
    if (!complete || !result.secondCreatedDuringFirst || !result.secondStartedAfterFirstCompletion
      || !result.durationInExistingBand || !result.gapInExistingBand) process.exit(1);
  ')"; then
    F51_WORKER_TIMING_WITNESS='UNRELIABLE'
    echo "[delivery-test] F51 timing receipt: $timing_check" >&2
    echo '[delivery-test] F51 worker timing witness is UNRELIABLE: the two-job ingress phase/duration/dispatch assertions did not hold' >&2
    return 1
  fi
  local timing_summary=''
  timing_summary="$(F51_TIMING_RECEIPT="$receipt" F51_TIMING_JOB_A="$job_id_a" F51_TIMING_JOB_B="$job_id_b" node -e '
    const jobs = JSON.parse(process.env.F51_TIMING_RECEIPT);
    const ordered = [...jobs].sort((left, right) => left.startedMs - right.startedMs);
    const first = ordered[0];
    const second = ordered[1];
    process.stdout.write(JSON.stringify({ duration: first.completedMs - first.startedMs, gap: second.startedMs - first.completedMs }));
  ' 2>/dev/null)"
  local duration_ms=''
  local gap_ms=''
  duration_ms="$(printf '%s' "$timing_summary" | node -e 'const input=JSON.parse(require("node:fs").readFileSync(0,"utf8")); process.stdout.write(String(input.duration));')"
  gap_ms="$(printf '%s' "$timing_summary" | node -e 'const input=JSON.parse(require("node:fs").readFileSync(0,"utf8")); process.stdout.write(String(input.gap));')"
  F51_WORKER_TIMING_WITNESS="${gap_ms}ms (first iteration ${duration_ms}ms; second job created during first; completed_on to next started_on; two queued submits through ingress)"
  echo "[delivery-test] F51 worker timing witness: dispatch gap=${gap_ms}ms; first iteration=${duration_ms}ms; fixed 0.5s-poll band gap<500ms, iteration 400-1000ms"
}

apply_tide_release() {
  local chart_path="$1"
  local reset_values="$2"
  local include_migrations_credential="$3"
  local -a optional_arguments=()

  if [ "$reset_values" = "yes" ]; then
    optional_arguments+=(--reset-values)
  fi
  if [ "$include_migrations_credential" = "yes" ]; then
    optional_arguments+=(--set-string "secret.migrationsDatabaseUrl=${DELIVERY_MIGRATIONS_DATABASE_URL}")
  fi

  helm upgrade --install "$RELEASE_NAME" "$chart_path" \
    --namespace "$NAMESPACE" \
    --create-namespace \
    "${optional_arguments[@]}" \
    --set-string api.nodeEnv=${TIDE_NODE_ENV:-production} \
    --set-string "api.keycloakIssuerUrl=${KEYCLOAK_ISSUER_URL}" \
    --set-string api.keycloakAudience=tide-api \
    --set-string "api.hostAliases[0].ip=${KEYCLOAK_SERVICE_IP}" \
    --set-string "api.hostAliases[0].hostnames[0]=${KEYCLOAK_HOST}" \
    --set-string "api.image.repository=${CLUSTER_REGISTRY}/tide-api" \
    --set-string "api.image.tag=${IMAGE_TAG}" \
    --set-string api.image.pullPolicy=Always \
    --set-string "api.exportStorageDriver=${EXPORT_STORAGE_DRIVER}" \
    --set-string "api.exportS3Endpoint=${DELIVERY_S3_ENDPOINT}" \
    --set-string "api.exportS3Bucket=${DELIVERY_S3_BUCKET}" \
    --set-string "api.exportS3Region=${DELIVERY_S3_REGION}" \
    --set-string "api.workbookStorageDriver=${WORKBOOK_STORAGE_DRIVER}" \
    --set-string "api.workbookS3Bucket=${DELIVERY_WORKBOOK_BUCKET}" \
    --set-string "web.image.repository=${CLUSTER_REGISTRY}/tide-web" \
    --set-string "web.image.tag=${IMAGE_TAG}" \
    --set-string web.image.pullPolicy=Always \
    --set-string "web.keycloakIssuerUrl=${KEYCLOAK_ISSUER_URL}" \
    --set-string web.keycloakClientId=tide-web \
    --set-string "secret.runtimeDatabaseUrl=${DELIVERY_RUNTIME_DATABASE_URL}" \
    --set-string "secret.exportS3AccessKeyId=${DELIVERY_S3_ACCESS_KEY_ID}" \
    --set-string "secret.exportS3SecretAccessKey=${DELIVERY_S3_SECRET_ACCESS_KEY}" \
    --set-string "ingress.host=${INGRESS_HOST}" \
    --set-string 'ingress.annotations.nginx\.ingress\.kubernetes\.io/ssl-redirect=false' \
    --wait \
    --timeout 180s
}

prove_api_credential_guard_controls() {
  local old_records=""
  local unexpected_output="$TMP_DIR/api-credential-guard-unexpected-name.output"
  local exact_key_output="$TMP_DIR/api-credential-guard-exact-key.output"

  old_records="$(api_pod_records)"
  kubectl set env deployment/"$RELEASE_NAME-tide-api" \
    --namespace "$NAMESPACE" \
    "DECOY_OWNER_DATABASE_URL=${DELIVERY_MIGRATIONS_DATABASE_URL}"
  wait_for_old_api_pods_to_disappear "$old_records"
  prove_runtime_database_role
  if prove_api_environment_database_credentials >"$unexpected_output" 2>&1; then
    echo "[delivery-test] unexpected-name owner credential did not make the new guard fail" >&2
    return 1
  fi
  if ! grep -Fq 'credential role tide can UPDATE fact_value' "$unexpected_output"; then
    echo "[delivery-test] unexpected-name control failed for the wrong reason:" >&2
    cat "$unexpected_output" >&2
    return 1
  fi
  echo "[delivery-test] watched red: unexpected-name privileged credential"
  cat "$unexpected_output"

  old_records="$(api_pod_records)"
  kubectl set env deployment/"$RELEASE_NAME-tide-api" \
    --namespace "$NAMESPACE" DECOY_OWNER_DATABASE_URL-
  wait_for_old_api_pods_to_disappear "$old_records"
  prove_runtime_database_role
  prove_api_environment_database_credentials

  old_records="$(api_pod_records)"
  kubectl set env deployment/"$RELEASE_NAME-tide-api" \
    --namespace "$NAMESPACE" \
    "MIGRATIONS_DATABASE_URL=${DELIVERY_MIGRATIONS_DATABASE_URL}"
  wait_for_old_api_pods_to_disappear "$old_records"
  prove_runtime_database_role
  if prove_api_environment_database_credentials >"$exact_key_output" 2>&1; then
    echo "[delivery-test] exact banned key did not make the new guard fail" >&2
    return 1
  fi
  if ! grep -Fq 'exact-key control:' "$exact_key_output"; then
    echo "[delivery-test] exact-key control failed for the wrong reason:" >&2
    cat "$exact_key_output" >&2
    return 1
  fi
  echo "[delivery-test] watched red: exact MIGRATIONS_DATABASE_URL key"
  cat "$exact_key_output"

  old_records="$(api_pod_records)"
  kubectl set env deployment/"$RELEASE_NAME-tide-api" \
    --namespace "$NAMESPACE" MIGRATIONS_DATABASE_URL-
  wait_for_old_api_pods_to_disappear "$old_records"
  prove_runtime_database_role
  prove_api_environment_database_credentials
}

token_subject() {
  printf '%s' "$1" | node -e "let input=''; process.stdin.on('data', (chunk) => input += chunk).on('end', () => { const payload=JSON.parse(Buffer.from(input.trim().split('.')[1], 'base64url').toString('utf8')); process.stdout.write(typeof payload.sub === 'string' ? payload.sub : ''); });"
}

# F65 — a 401 in this script has now been diagnosed by hand four times, and
# each time the diagnosis was one token decode and one subtraction:
# `PUBLISH_TOKEN` and `ACCESS_TOKEN` (F61), `unit_b_token` (3d39cbb), and
# `parent_token` inside prove_period_cycle, which aged out at 311.87 s once
# D7-GAP made the run before it longer.
#
# Patching the tokens one at a time is treating the symptom; the fifth was
# always going to arrive. This makes the failure state its own cause: on any
# error, every token still in scope reports its age against the ceiling. The
# ceiling is 300 s of realm access-token lifespan plus the API's 5 s of clock
# tolerance, both of which are facts about the environment rather than about
# any commit — which is precisely why a guard that depends on them has to say
# so itself.
TOKEN_CEILING_SECONDS=305

token_age_line() {
  local label="$1"
  local token="${2:-}"
  [ -n "$token" ] || return 0
  printf '%s' "$token" | node -e "
    let input = '';
    process.stdin.on('data', (chunk) => input += chunk).on('end', () => {
      const label = process.argv[1];
      const ceiling = Number(process.argv[2]);
      let payload;
      try {
        payload = JSON.parse(Buffer.from(input.trim().split('.')[1], 'base64url').toString('utf8'));
      } catch {
        process.stdout.write('[delivery-test] F65 ' + label + ': not a decodable JWT\n');
        return;
      }
      const now = Math.floor(Date.now() / 1000);
      const age = typeof payload.iat === 'number' ? now - payload.iat : null;
      const remaining = typeof payload.exp === 'number' ? payload.exp - now : null;
      process.stdout.write(
        '[delivery-test] F65 ' + label
        + ' age=' + (age === null ? 'unknown' : age + 's')
        + ' remaining=' + (remaining === null ? 'unknown' : remaining + 's')
        + ' ceiling=' + ceiling + 's'
        + (age !== null && age > ceiling ? ' PAST THE CEILING - this token is the cause' : '')
        + '\n');
    });
  " "$label" "$TOKEN_CEILING_SECONDS" >&2 || true
}

# Locals of the function that failed are visible here: bash scopes dynamically,
# and the trap runs while those frames are still on the stack. That is what
# lets this see `parent_token` and the unit tokens, which are locals of
# prove_period_cycle and never globals.
report_token_ages() {
  echo "[delivery-test] F65 token ages at failure (ceiling ${TOKEN_CEILING_SECONDS}s = 300s realm lifespan + 5s clock tolerance):" >&2
  token_age_line PUBLISH_TOKEN "${PUBLISH_TOKEN:-}"
  token_age_line ACCESS_TOKEN "${ACCESS_TOKEN:-}"
  token_age_line parent_token "${parent_token:-}"
  token_age_line unit_token "${unit_token:-}"
  token_age_line unit_a_token "${unit_a_token:-}"
  token_age_line unit_b_token "${unit_b_token:-}"
  token_age_line unit_c_token "${unit_c_token:-}"
}

# F69 — the 305 s ceiling rested on a default nobody had written down.
#
# `deploy/keycloak/tide-realm.json` declared no lifespan at all, so 300 s was
# whatever Keycloak 26.3.3 happens to default to: a base-image bump changes the
# number in silence and nothing goes red, while four rounds of token failures
# have already been diagnosed against it. The realm now declares it, and this
# leg proves three things agree — the committed declaration, what the running
# realm actually issues, and the ceiling this script reports against.
#
# The second is the one that matters: declaring a value proves the file, not
# the realm. Only a minted token proves the realm honoured it.
prove_token_lifespan_declared() {
  local token="$1"
  local declared=""
  local tolerance=""
  local observed=""

  declared="$(node -e "
    const realm = JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8'));
    process.stdout.write(String(realm.accessTokenLifespan ?? ''));
  " "$REPOSITORY_ROOT/deploy/keycloak/tide-realm.json")"
  if [ -z "$declared" ]; then
    echo '[delivery-test] F69 the realm declares no accessTokenLifespan; 305 s rests on a Keycloak default' >&2
    return 1
  fi

  tolerance="$(node -e "
    const source = require('node:fs').readFileSync(process.argv[1], 'utf8');
    const match = /const CLOCK_TOLERANCE_SECONDS = (\d+);/u.exec(source);
    process.stdout.write(match ? match[1] : '');
  " "$REPOSITORY_ROOT/apps/api/src/http/keycloak-context.middleware.ts")"
  if [ -z "$tolerance" ]; then
    echo '[delivery-test] F69 could not read CLOCK_TOLERANCE_SECONDS from the API source' >&2
    return 1
  fi

  observed="$(printf '%s' "$token" | node -e "
    let input = '';
    process.stdin.on('data', (chunk) => input += chunk).on('end', () => {
      const payload = JSON.parse(Buffer.from(input.trim().split('.')[1], 'base64url').toString('utf8'));
      process.stdout.write(String(payload.exp - payload.iat));
    });
  ")"
  if [ "$observed" != "$declared" ]; then
    echo "[delivery-test] F69 the realm issues ${observed}s tokens but declares ${declared}s" >&2
    return 1
  fi
  if [ "$((declared + tolerance))" -ne "$TOKEN_CEILING_SECONDS" ]; then
    echo "[delivery-test] F69 ceiling drifted: declared=${declared}s tolerance=${tolerance}s but TOKEN_CEILING_SECONDS=${TOKEN_CEILING_SECONDS}" >&2
    return 1
  fi
  echo "[delivery-test] F69 token lifespan declared=${declared}s issued=${observed}s tolerance=${tolerance}s ceiling=${TOKEN_CEILING_SECONDS}s"
}

# F70 — two endpoints had zero references in this script.
#
# `GET /administration` is the whole administration tab and `GET
# /submissions/:id/events` is the audit timeline the founder reads when a
# figure is questioned. Both had run only on a laptop, and `AGENTS.md` is blunt
# about what that means: four rounds shipped green and undeployable because a
# new path had never run anywhere else.
#
# Both assert the **body**, not the status. nginx answers a missing static file
# with `index.html` and a 200, and a route that silently returns an empty
# projection also answers 200 — a status code cannot tell those from working.
prove_administration() {
  local token="$1"
  local response_file="$TMP_DIR/administration.body"
  local error_file="$TMP_DIR/administration.error"
  local status=""

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${token}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/administration" 2>"$error_file")"; then
    echo '[delivery-test] F70 administration request could not reach the API' >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != '200' ]; then
    echo "[delivery-test] F70 administration returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8'));
    const shape = ['entities', 'hierarchyVersions', 'users', 'periods', 'workingCalendar', 'scenarios'];
    for (const key of shape) {
      if (!Array.isArray(response[key])) {
        console.error('[delivery-test] F70 administration response has no ' + key + ' array');
        process.exit(1);
      }
    }
    // Four demo entities, seven demo users and one PLAN scenario are seeded.
    // An empty projection answers 200 just as happily as a working one
    // (BRIEF-U2 added scenarios: the issue-a-period screen has no other way
    // to name one).
    if (response.entities.length < 4 || response.users.length < 7 || response.periods.length < 1
      || response.scenarios.length < 1) {
      console.error('[delivery-test] F70 administration returned an empty projection: '
        + JSON.stringify(shape.map((key) => key + '=' + response[key].length)));
      process.exit(1);
    }
    process.stdout.write('[delivery-test] F70 administration through ingress: '
      + shape.map((key) => key + '=' + response[key].length).join(' ') + '\n');
  " "$response_file"
}

prove_submission_events() {
  local token="$1"
  local submission_id="$2"
  local response_file="$TMP_DIR/submission-events.body"
  local error_file="$TMP_DIR/submission-events.error"
  local status=""

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${token}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/events" 2>"$error_file")"; then
    echo '[delivery-test] F70 submission events request could not reach the API' >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != '200' ]; then
    echo "[delivery-test] F70 submission events returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8'));
    if (response.submissionId !== process.argv[2]) {
      console.error('[delivery-test] F70 submission events answered for ' + response.submissionId);
      process.exit(1);
    }
    const states = (response.events ?? []).map((event) => event.toState);
    // This submission has been through the whole cycle by now, so the timeline
    // must show it. An empty array is the failure this leg exists to catch.
    if (!states.includes('SUBMITTED') || !states.includes('APPROVED')) {
      console.error('[delivery-test] F70 submission events timeline is missing the cycle: ' + JSON.stringify(states));
      process.exit(1);
    }
    process.stdout.write('[delivery-test] F70 submission events through ingress: ' + states.length
      + ' events ending ' + states[states.length - 1] + '\n');
  " "$response_file" "$submission_id"
}

# F70, second half — the route-coverage guard found two more the grep had not.
#
# `GET /submissions` is the list the user lands on and `GET /issuances/periods`
# fills the period picker above it. Neither had ever run in a cluster, and
# neither is obscure: between them they are the first screen of the product.
# Covering them rather than exempting them is the whole reason the guard
# enumerates from the controllers instead of from a list somebody maintains.
prove_submission_list() {
  local token="$1"
  local response_file="$TMP_DIR/submission-list.body"
  local error_file="$TMP_DIR/submission-list.error"
  local status=""

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${token}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions" 2>"$error_file")"; then
    echo '[delivery-test] F70 submission list request could not reach the API' >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != '200' ]; then
    echo "[delivery-test] F70 submission list returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8'));
    if (!Array.isArray(response.items) || response.items.length === 0) {
      console.error('[delivery-test] F70 submission list returned no rows');
      process.exit(1);
    }
    if (typeof response.total !== 'number' || response.total < response.items.length) {
      console.error('[delivery-test] F70 submission list total is not consistent with its page: '
        + JSON.stringify({ total: response.total, items: response.items.length }));
      process.exit(1);
    }
    process.stdout.write('[delivery-test] F70 submission list through ingress: items='
      + response.items.length + ' total=' + response.total + '\n');
  " "$response_file"
}

prove_issuance_periods() {
  local token="$1"
  local response_file="$TMP_DIR/issuance-periods.body"
  local error_file="$TMP_DIR/issuance-periods.error"
  local status=""

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${token}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/issuances/periods" 2>"$error_file")"; then
    echo '[delivery-test] F70 issuance periods request could not reach the API' >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != '200' ]; then
    echo "[delivery-test] F70 issuance periods returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8'));
    if (!Array.isArray(response.periods) || response.periods.length === 0) {
      console.error('[delivery-test] F70 issuance periods returned an empty picker');
      process.exit(1);
    }
    process.stdout.write('[delivery-test] F70 issuance periods through ingress: '
      + response.periods.length + ' issued period(s)\n');
  " "$response_file"
}

# D13 — the deployed audit chain, verified by following its links.
#
# `audit_log.seq` is BIGSERIAL and the application role holds INSERT on the
# table and USAGE on the sequence, so a verifier that walks `ORDER BY seq`
# walks in an order the writer chose. The chain is a linked list, so this walks
# it as one: a recursive CTE from the single head, and a separate count of
# entries claiming the same predecessor, which is what a concurrent insert
# produces if the advisory lock in `0007` ever goes missing.
#
# Written in SQL rather than calling the `@tide/db` verifier because there is
# no Node in the database pod, and because a second, independent expression of
# the same property is worth more here than a shared one: the tool proves what
# an operator can check, this proves what the cluster actually holds.
prove_audit_chain_links() {
  local result=""
  local total=""
  local reached=""
  local forks=""
  local heads=""

  result="$(kubectl exec --namespace "$NAMESPACE" deployment/postgresql \
    --request-timeout=30s -- env PGPASSWORD=tide_dev_password \
      psql --host=127.0.0.1 --username=tide --dbname=tide \
        --tuples-only --no-align --field-separator='|' --set=ON_ERROR_STOP=1 --command="
    WITH RECURSIVE walk AS (
      SELECT entry_hash FROM audit_log WHERE prev_hash = ''
      UNION ALL
      SELECT successor.entry_hash
        FROM audit_log successor
        JOIN walk ON successor.prev_hash = walk.entry_hash
    )
    SELECT (SELECT count(*) FROM audit_log),
           (SELECT count(*) FROM walk),
           (SELECT count(*) FROM (
              SELECT prev_hash FROM audit_log WHERE prev_hash <> ''
               GROUP BY prev_hash HAVING count(*) > 1) forked),
           (SELECT count(*) FROM audit_log WHERE prev_hash = '');
  ")"
  total="$(printf '%s' "$result" | cut -d'|' -f1)"
  reached="$(printf '%s' "$result" | cut -d'|' -f2)"
  forks="$(printf '%s' "$result" | cut -d'|' -f3)"
  heads="$(printf '%s' "$result" | cut -d'|' -f4)"

  if [ "${total:-0}" -lt 1 ]; then
    echo '[delivery-test] D13 audit chain is empty; the run wrote no audit entries' >&2
    return 1
  fi
  if [ "$heads" != '1' ]; then
    echo "[delivery-test] D13 audit chain has ${heads} heads, expected exactly one" >&2
    return 1
  fi
  if [ "$forks" != '0' ]; then
    echo "[delivery-test] D13 audit chain has ${forks} forked predecessor(s)" >&2
    return 1
  fi
  if [ "$total" != "$reached" ]; then
    echo "[delivery-test] D13 audit chain: ${reached} of ${total} entries reachable from the head" >&2
    return 1
  fi
  echo "[delivery-test] D13 audit chain linked: entries=${total} reachable=${reached} heads=1 forks=0"
}

f61_prove_d65_detail() {
  local token="$1"
  local submission_id="$2"
  local label="$3"
  local response_file="$TMP_DIR/f61-d65-detail.body"
  local error_file="$TMP_DIR/f61-d65-detail.error"
  local status=""

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${token}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}" 2>"$error_file")"; then
    echo "[delivery-test] ${label} could not reach the API" >&2
    return 1
  fi
  if [ "$status" != '200' ]; then
    echo "[delivery-test] ${label} returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$response_file', 'utf8'));
    const state = response.consolidation;
    const ids = new Set(state?.included?.map((child) => child.childSubmissionId));
    const versions = state?.included?.map((child) => child.versionNo) ?? [];
    if (response.submission?.state !== 'APPROVED' || state?.readiness !== 'READY'
      || state.pinnedCount !== 3 || ids.size !== 3 || versions.some((version) => version !== 1)
      || !ids.has('${F61_D65_UNIT_A_SUBMISSION_ID:-}') || !ids.has('${F61_D65_UNIT_B_SUBMISSION_ID:-}')
      || !ids.has('${F61_D65_UNIT_C_SUBMISSION_ID:-}')) process.exit(1);
  "
  echo "[delivery-test] ${label}: HTTP 200 state=APPROVED readiness=READY exact pins=A/B/C"
}

prove_f61_token_guard() {
  local consolidated_submission_id="$1"
  local dedicated_token=""
  local dedicated_claims=""
  local dedicated_iat=""
  local dedicated_exp=""
  local dedicated_lifespan=""
  local short_lifespan=""
  local aged_wait=""
  local invalid_token=""
  local invalid_claims=""
  local invalid_audience=""
  local response_file="$TMP_DIR/f61-token-negative.body"
  local error_file="$TMP_DIR/f61-token-negative.error"
  local status=""
  local error_code=""

  if [ -z "$consolidated_submission_id" ]; then
    echo '[delivery-test] F61 token negative has no approved consolidated submission' >&2
    return 1
  fi

  if ! invalid_token="$(fetch_wrong_audience_token)"; then
    return 1
  fi
  invalid_claims="$(token_claims "$invalid_token")"
  if ! invalid_audience="$(F61_TOKEN_CLAIMS="$invalid_claims" node -e '
    const claims = JSON.parse(process.env.F61_TOKEN_CLAIMS);
    const audience = claims.aud;
    if (audience === "tide-api" || (Array.isArray(audience) && audience.includes("tide-api"))) process.exit(1);
    process.stdout.write(Array.isArray(audience) ? audience.join(",") : (audience ?? "<none>"));
  ')"; then
    echo '[delivery-test] F61 invalid credential unexpectedly carries the tide-api audience' >&2
    return 1
  fi
  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${invalid_token}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${consolidated_submission_id}" 2>"$error_file")"; then
    echo '[delivery-test] F61 invalid credential request could not reach the API' >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  error_code="$(node -e "const response=JSON.parse(require('node:fs').readFileSync(0,'utf8')); process.stdout.write(response.error?.code || '');" < "$response_file")"
  if [ "$status" != '401' ] || [ "$error_code" != 'REQUEST_CONTEXT_INVALID' ]; then
    echo "[delivery-test] F61 invalid credential was accepted or failed on the wrong path: HTTP ${status} code=${error_code} audience=${invalid_audience}" >&2
    cat "$response_file" >&2
    return 1
  fi
  echo "[delivery-test] F61_INVALID_CREDENTIAL_FAILS=YES audience=${invalid_audience} HTTP 401 code=${error_code}"

  # F73 — the short-lived client, and its lifespan read from the committed
  # realm rather than repeated here. What this negative has to establish is
  # that the deployed API refuses a genuinely expired token through the
  # ingress; how long the *normal* token lives is proved without waiting at
  # all by prove_token_lifespan_declared. Holding those two in one assertion
  # is what cost the delivery job 5m10s.
  short_lifespan="$(node -e "
    const realm = JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8'));
    const client = realm.clients.find((candidate) => candidate.clientId === 'tide-api-shortlived');
    process.stdout.write(String(client?.attributes?.['access.token.lifespan'] ?? ''));
  " "$REPOSITORY_ROOT/deploy/keycloak/tide-realm.json")"
  if [ -z "$short_lifespan" ] || [ "$short_lifespan" -lt 1 ] || [ "$short_lifespan" -ge 300 ]; then
    echo "[delivery-test] F73 tide-api-shortlived declares no usable access.token.lifespan: '${short_lifespan}'" >&2
    return 1
  fi
  if ! dedicated_token="$(fetch_token_for_user parent-demo tide-api-shortlived)"; then
    return 1
  fi
  dedicated_claims="$(token_claims "$dedicated_token")"
  # The realm honouring the client override is the whole premise. If Keycloak
  # ignored it the token would live 300 s, the wait below would be far too
  # short, and the negative would pass for the wrong reason — reporting a
  # rejection that never happened. So this refuses rather than adapts.
  if ! F61_TOKEN_CLAIMS="$dedicated_claims" F73_LIFESPAN="$short_lifespan" node -e '
    const claims = JSON.parse(process.env.F61_TOKEN_CLAIMS);
    const expected = Number(process.env.F73_LIFESPAN);
    if (!Number.isInteger(claims.iat) || !Number.isInteger(claims.exp) || claims.exp - claims.iat !== expected) process.exit(1);
  '; then
    echo "[delivery-test] F73 short-lived client did not issue a ${short_lifespan}-second token: ${dedicated_claims}" >&2
    return 1
  fi
  dedicated_iat="$(F61_TOKEN_CLAIMS="$dedicated_claims" node -e 'process.stdout.write(String(JSON.parse(process.env.F61_TOKEN_CLAIMS).iat));')"
  dedicated_exp="$(F61_TOKEN_CLAIMS="$dedicated_claims" node -e 'process.stdout.write(String(JSON.parse(process.env.F61_TOKEN_CLAIMS).exp));')"
  dedicated_lifespan=$((dedicated_exp - dedicated_iat))
  echo "[delivery-test] F61_TOKEN_IAT_EXP=iat=${dedicated_iat} exp=${dedicated_exp} exp-iat=${dedicated_lifespan}"
  # Expiry plus the API's clock tolerance plus a five-second margin, derived
  # from the two numbers rather than written down again.
  aged_wait=$((short_lifespan + TOKEN_CEILING_SECONDS - 300 + 5))
  echo "[delivery-test] F61 aged-token negative waiting ${aged_wait}s past a ${short_lifespan}s token plus the API clock tolerance"
  sleep "$aged_wait"

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${dedicated_token}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${consolidated_submission_id}")"; then
    echo '[delivery-test] F61 aged-token negative could not reach the D65 detail path' >&2
    return 1
  fi
  error_code="$(node -e "const response=JSON.parse(require('node:fs').readFileSync(0,'utf8')); process.stdout.write(response.error?.code || '');" < "$response_file")"
  if [ "$status" != '401' ] || [ "$error_code" != 'REQUEST_CONTEXT_INVALID' ]; then
    echo "[delivery-test] F61 aged-token pre-fix control returned the wrong result: HTTP ${status} code=${error_code}" >&2
    cat "$response_file" >&2
    return 1
  fi
  echo "[delivery-test] F61_TOKEN_NEGATIVE_RED=aged token lifespan=${short_lifespan}s exp=${dedicated_exp} after ${aged_wait}s: HTTP ${status} code=${error_code} body=$(tr -d '\n' < "$response_file")"

  if ! mint_parent_token_at_boundary f61-aged-token; then
    return 1
  fi
  if ! f61_prove_d65_detail "$PUBLISH_TOKEN" "$consolidated_submission_id" 'F61 aged-token control after parent re-mint'; then
    return 1
  fi
  echo '[delivery-test] F61 aged-token negative restored: the same D65 detail path returned HTTP 200 after the boundary re-mint'
}

verify_realm_users_and_app_users() {
  local expected_app_users=""
  local actual_app_users=""
  local mapping=""
  local username=""
  local expected_subject=""
  local token=""
  local actual_subject=""

  kubectl create job "$APP_USER_CHECK_JOB" \
    --namespace "$NAMESPACE" \
    --image=postgres:17-alpine \
    -- /bin/sh -c "PGPASSWORD=tide_dev_password psql --host=postgresql --username=tide --dbname=tide --tuples-only --no-align --field-separator='|' --command=\"SELECT external_subject, entity_id, role_code, is_active FROM app_user WHERE tenant_id = '00000000-0000-4000-8000-000000000001' ORDER BY external_subject;\""
  kubectl wait --for=condition=complete job/"$APP_USER_CHECK_JOB" --namespace "$NAMESPACE" --timeout=120s

  expected_app_users="$(printf '%s\n' \
    '00000000-0000-4000-8000-000000000961|00000000-0000-4000-8000-000000000101|PARENT_APPROVER|t' \
    '00000000-0000-4000-8000-000000000962|00000000-0000-4000-8000-000000000102|UNIT_APPROVER|t' \
    '00000000-0000-4000-8000-000000000963|00000000-0000-4000-8000-000000000103|UNIT_APPROVER|t' \
    '00000000-0000-4000-8000-000000000964|00000000-0000-4000-8000-000000000104|UNIT_APPROVER|t' \
    '00000000-0000-4000-8000-000000000965|00000000-0000-4000-8000-000000000102|UNIT_PREPARER|t' \
    '00000000-0000-4000-8000-000000000966|00000000-0000-4000-8000-000000000103|UNIT_PREPARER|t' \
    '00000000-0000-4000-8000-000000000967|00000000-0000-4000-8000-000000000104|UNIT_PREPARER|t')"
  actual_app_users="$(kubectl logs --namespace "$NAMESPACE" "job/$APP_USER_CHECK_JOB" | sed '/^[[:space:]]*$/d')"
  if [ "$actual_app_users" != "$expected_app_users" ]; then
    echo "[delivery-test] seeded app_user mappings do not match the imported realm subjects" >&2
    echo "expected:" >&2
    printf '%s\n' "$expected_app_users" >&2
    echo "actual:" >&2
    printf '%s\n' "$actual_app_users" >&2
    return 1
  fi
  echo "[delivery-test] seeded app_user mappings match all seven realm subjects"

  for mapping in \
    'parent-demo|00000000-0000-4000-8000-000000000961' \
    'unit-a-demo|00000000-0000-4000-8000-000000000962' \
    'unit-b-demo|00000000-0000-4000-8000-000000000963' \
    'unit-c-demo|00000000-0000-4000-8000-000000000964' \
    'unit-a-preparer-demo|00000000-0000-4000-8000-000000000965' \
    'unit-b-preparer-demo|00000000-0000-4000-8000-000000000966' \
    'unit-c-preparer-demo|00000000-0000-4000-8000-000000000967'; do
    username="${mapping%%|*}"
    expected_subject="${mapping#*|}"
    token="$(fetch_token_for_user "$username")"
    actual_subject="$(token_subject "$token")"
    if [ "$actual_subject" != "$expected_subject" ]; then
      echo "[delivery-test] Keycloak subject mismatch for $username: token=$actual_subject expected=$expected_subject" >&2
      return 1
    fi
  done
  echo "[delivery-test] direct grants prove all seven Keycloak demo users were imported with the seeded subjects"
}

prove_dev_headers_rejected() {
  # Nothing else proves the header path is actually closed. The development
  # request context takes tenant, user and entity straight from x-tide-dev-*
  # and verifies no token at all; production must select Keycloak instead, and
  # this is the only place that is checked against a running cluster rather
  # than a unit test.
  #
  # What red looks like, watched on purpose before this was committed: rerun
  # with TIDE_NODE_ENV=development and the assertion reports
  #   development context was accepted in production: HTTP 202 code=
  # That override exists for exactly this — breaking the production selector to
  # watch the delivery witness fail.
  local body_file="$TMP_DIR/dev-header-rejection.body"
  local error_file="$TMP_DIR/dev-header-rejection.error"
  local status=""
  local code=""

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 10 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header 'x-tide-dev-tenant: 00000000-0000-4000-8000-000000000001' \
    --header 'x-tide-dev-user: delivery-test' \
    --header 'x-tide-dev-entity: 00000000-0000-4000-8000-000000000104' \
    --data '{"format":"XLSX"}' \
    --output "$body_file" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/00000000-0000-4000-8000-000000000903/export" 2>"$error_file")"; then
    echo "[delivery-test] development-header rejection request could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  code="$(node -e "const value=JSON.parse(require('node:fs').readFileSync(0,'utf8')); process.stdout.write(value.error?.code || '');" < "$body_file")"
  if [ "$status" != "401" ] || [ "$code" != "REQUEST_CONTEXT_INVALID" ]; then
    # Watched-red condition: if production accidentally selects the development
    # header adapter, this call returns 202 and queues an export instead of the
    # required 401/REQUEST_CONTEXT_INVALID response.
    echo "[delivery-test] development context was accepted in production: HTTP $status code=$code" >&2
    cat "$body_file" >&2
    return 1
  fi
  echo "[delivery-test] development-only headers rejected in production: HTTP 401 code=$code"
}

probe_ingress() {
  label="$1"
  path="$2"
  body_file="$TMP_DIR/${label}.body"
  error_file="$TMP_DIR/${label}.error"
  http_status=""
  curl_status=0

  if http_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 5 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --output "$body_file" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}${path}" 2>"$error_file")"; then
    curl_status=0
  else
    curl_status=$?
  fi

  if [ "$curl_status" -eq 0 ] && [ "$http_status" = "200" ]; then
    echo "[delivery-test] $label ingress response (HTTP 200):"
    cat "$body_file"
    return 0
  fi

  LAST_INGRESS_HTTP_STATUS="${http_status:-none}"
  LAST_INGRESS_CURL_STATUS="$curl_status"
  echo "[delivery-test] $label ingress probe not ready: curl=$curl_status http=${http_status:-none}" >&2
  if [ -s "$error_file" ]; then
    sed -n '1,4p' "$error_file" >&2
  fi
  return 1
}

wait_for_ingress() {
  label="$1"
  path="$2"
  attempt=1
  local started_at=$SECONDS

  while [ "$attempt" -le 60 ]; do
    if probe_ingress "$label" "$path"; then
      return 0
    fi
    sleep 2
    attempt=$((attempt + 1))
  done

  echo "[delivery-test] timed out waiting for ${label} through ingress after $((SECONDS - started_at))s ($((attempt - 1)) polls; last curl=${LAST_INGRESS_CURL_STATUS:-none} http=${LAST_INGRESS_HTTP_STATUS:-none})" >&2
  return 1
}

wait_for_ingress_consecutive() {
  local label="$1"
  local path="$2"
  local required_successes="${3:-5}"
  local consecutive_successes=0
  local started_at=$SECONDS

  for _ in $(seq 1 60); do
    if probe_ingress "$label" "$path"; then
      consecutive_successes=$((consecutive_successes + 1))
      if [ "$consecutive_successes" -ge "$required_successes" ]; then
        echo "[delivery-test] ${label} through ingress stayed healthy for ${required_successes} consecutive probes"
        return 0
      fi
    else
      consecutive_successes=0
    fi
    sleep 1
  done

  echo "[delivery-test] timed out waiting for ${label} through ingress to stay healthy after $((SECONDS - started_at))s (60 polls; last curl=${LAST_INGRESS_CURL_STATUS:-none} http=${LAST_INGRESS_HTTP_STATUS:-none})" >&2
  return 1
}

assert_xlsx_text_at_cell() {
  local workbook_file="$1"
  local sheet_name="$2"
  local cell_ref="$3"
  local expected_text="$4"
  EXPORT_FILE="$workbook_file" EXPECTED_SHEET="$sheet_name" EXPECTED_CELL="$cell_ref" EXPECTED_TEXT="$expected_text" XLSX_MODULE="$REPOSITORY_ROOT/apps/api/node_modules/xlsx" node <<'NODE'
const fs = require('node:fs');
const XLSX = require(process.env.XLSX_MODULE);
const workbook = XLSX.read(fs.readFileSync(process.env.EXPORT_FILE), { type: 'buffer' });
const sheet = workbook.Sheets[process.env.EXPECTED_SHEET];
const cell = sheet?.[process.env.EXPECTED_CELL];
if (!sheet || cell?.v !== process.env.EXPECTED_TEXT) process.exit(1);
NODE
}

prove_export() {
  # $1 = format (XLSX|PDF), $2 = expected leading magic bytes in hex.
  local export_format="${1:-XLSX}"
  local expected_magic="${2:-504b}"
  local export_username="${3:-}"
  local export_submission_id="${4:-$DEMO_APPROVED_SUBMISSION_ID}"
  local expected_text_cell="${5:-}"
  local expected_text="${6:-}"
  local export_create_body="$TMP_DIR/export-create.body"
  local export_create_error="$TMP_DIR/export-create.error"
  local export_create_status=""
  local export_id=""
  local export_status_body="$TMP_DIR/export-status.body"
  local export_status_error="$TMP_DIR/export-status.error"
  local export_state=""
  local export_file="$TMP_DIR/export-${export_format}.bin"
  local export_bytes=""
  local export_magic=""
  local export_token="$ACCESS_TOKEN"
  local refreshed=0
  local poll_count=0
  local started_at=$SECONDS

  if export_create_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 10 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${export_token}" \
    --data "{\"format\":\"${export_format}\"}" \
    --output "$export_create_body" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${export_submission_id}/export" 2>"$export_create_error")"; then
    :
  else
    echo "[delivery-test] export POST failed: $(sed -n '1,4p' "$export_create_error")" >&2
    return 1
  fi
  if [ "$export_create_status" != "202" ]; then
    echo "[delivery-test] export POST returned HTTP $export_create_status" >&2
    cat "$export_create_body" >&2
    return 1
  fi
  export_id="$(node -e "const response=JSON.parse(require('node:fs').readFileSync(0,'utf8')); process.stdout.write(response.exportId);" < "$export_create_body")"
  if [ -z "$export_id" ]; then
    echo "[delivery-test] export POST did not return an export id" >&2
    cat "$export_create_body" >&2
    return 1
  fi
  echo "[delivery-test] export queued: exportId=$export_id"

  for _ in $(seq 1 60); do
    poll_count=$((poll_count + 1))
    local export_status_code=""
    if export_status_code="$(curl --silent --show-error \
      --connect-timeout 2 \
      --max-time 10 \
      --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
      --header "Authorization: Bearer ${export_token}" \
      --output "$export_status_body" \
      --write-out '%{http_code}' \
      "http://${INGRESS_HOST}:${INGRESS_PORT}/api/exports/${export_id}" 2>"$export_status_error")"; then
      :
    else
      export_status_code="000"
    fi

    if [ "$export_status_code" != "200" ]; then
      if [ "$export_status_code" = "401" ] && [ -n "$export_username" ] && [ "$refreshed" -eq 0 ]; then
        if ! export_token="$(fetch_token_for_user "$export_username")"; then
          echo "[delivery-test] export poll token refresh failed after $((SECONDS - started_at))s (${poll_count} polls)" >&2
          return 1
        fi
        echo "[delivery-test] export poll refreshed an expired token for ${export_username} at poll ${poll_count}" >&2
        refreshed=1
        continue
      fi
      local error_code=""
      error_code="$(node -e "
        try {
          const response = JSON.parse(require('node:fs').readFileSync('$export_status_body', 'utf8'));
          process.stdout.write(response.error?.code ?? '');
        } catch {}
      " 2>/dev/null || true)"
      [ -n "$error_code" ] || error_code='unknown'
      echo "[delivery-test] export poll returned HTTP $export_status_code code=$error_code after $((SECONDS - started_at))s (${poll_count} polls)" >&2
      if [ -s "$export_status_error" ]; then sed -n '1,4p' "$export_status_error" >&2; fi
      if [ -s "$export_status_body" ]; then cat "$export_status_body" >&2; fi
      return 1
    fi

    if [ "$export_status_code" = "200" ]; then
      export_state="$(node -e "const response=JSON.parse(require('node:fs').readFileSync(0,'utf8')); process.stdout.write(response.state);" < "$export_status_body")"
      echo "[delivery-test] export poll ${poll_count}/60: state=$export_state elapsed=$((SECONDS - started_at))s"
      case "$export_state" in
        DONE)
          echo "[delivery-test] export completed after $((SECONDS - started_at))s (${poll_count} polls)"
          break
          ;;
        FAILED)
          echo "[delivery-test] export job failed:" >&2
          cat "$export_status_body" >&2
          return 1
          ;;
      esac
    fi
    sleep 2
  done
  if [ "$export_state" != "DONE" ]; then
    echo "[delivery-test] timed out waiting for export $export_id to become DONE after $((SECONDS - started_at))s (${poll_count} polls)" >&2
    cat "$export_status_body" >&2 || true
    return 1
  fi

  # The poll loop above may have refreshed the token; this download must use the
  # same one. It used the run-global ACCESS_TOKEN, which nothing refreshes, so a
  # token that expired mid-poll produced a bare "export file GET failed" with no
  # status — which is exactly the blindness the polling helpers were repaired for,
  # one line further down.
  local export_file_status=""
  local export_file_attempt=0
  while :; do
    export_file_attempt=$((export_file_attempt + 1))
    if export_file_status="$(curl --silent --show-error \
      --connect-timeout 2 \
      --max-time 20 \
      --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
      --header "Authorization: Bearer ${export_token}" \
      --output "$export_file" \
      --write-out '%{http_code}' \
      "http://${INGRESS_HOST}:${INGRESS_PORT}/api/exports/${export_id}/file")"; then
      :
    else
      export_file_status="000"
    fi
    if [ "$export_file_status" = "200" ]; then break; fi
    if [ "$export_file_status" = "401" ] && [ "$refreshed" -eq 0 ] && [ "$export_file_attempt" -eq 1 ]; then
      echo "[delivery-test] export file GET refreshing an expired token for ${export_username}" >&2
      if ! export_token="$(fetch_token_for_user "$export_username")"; then return 1; fi
      refreshed=1
      continue
    fi
    local export_file_code=""
    export_file_code="$(node -e "
      try {
        const response = JSON.parse(require('node:fs').readFileSync('$export_file', 'utf8'));
        process.stdout.write(response.error?.code ?? '');
      } catch {}
    " 2>/dev/null || true)"
    [ -n "$export_file_code" ] || export_file_code='unknown'
    echo "[delivery-test] export file GET returned HTTP $export_file_status code=$export_file_code after $((SECONDS - started_at))s" >&2
    return 1
  done
  export_bytes="$(wc -c < "$export_file" | tr -d '[:space:]')"
  export_magic="$(od -An -tx1 -N2 "$export_file" | tr -d '[:space:]')"
  if [ "$export_magic" != "$expected_magic" ] || [ "$export_bytes" -le 100 ]; then
    echo "[delivery-test] $export_format export is not a non-trivial file: bytes=$export_bytes magic=$export_magic expected=$expected_magic" >&2
    return 1
  fi
  if [ -n "$expected_text_cell" ]; then
    assert_xlsx_text_at_cell "$export_file" OBJECTIVES "$expected_text_cell" "$expected_text"
  fi
  echo "[delivery-test] $export_format export through ingress: HTTP 200 bytes=$export_bytes magic=$export_magic"
}

prove_catalogue() {
  local token="$1"
  local response_file="$TMP_DIR/catalogue.body"
  local error_file="$TMP_DIR/catalogue.error"
  local status=""

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${token}" \
    --output "$response_file" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/catalogue" 2>"$error_file")"; then
    echo "[delivery-test] catalogue request could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "200" ]; then
    echo "[delivery-test] catalogue returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi

  local counts=""
  counts="$(node -e "
    const response = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    if (!Array.isArray(response.indicators) || response.indicators.length < 5
      || !response.indicators.some((indicator) => indicator.code === 'CASH_OPENING')
      || !response.indicators.some((indicator) => indicator.code === 'CASH_CLOSING')
      || !Array.isArray(response.currencies) || response.currencies.length === 0
      || !Array.isArray(response.dimensionTuples)
      || response.indicators.some((indicator) => !Array.isArray(indicator.components))) process.exit(1);
    const componentCount = response.indicators.reduce((count, indicator) => count + indicator.components.length, 0);
    process.stdout.write([response.indicators.length, componentCount, response.currencies.length, response.dimensionTuples.length].join('|'));
  " < "$response_file")"
  echo "[delivery-test] catalogue through ingress: HTTP 200 indicators|components|currencies|dimensionTuples=$counts"
}

prove_template_publish() {
  local token="$1"
  local request_file="$REPOSITORY_ROOT/apps/api/test/fixtures/manual-template-10x6x2.json"
  local response_file="$TMP_DIR/template-publish.body"
  local error_file="$TMP_DIR/template-publish.error"
  local status=""

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data-binary "@${request_file}" \
    --output "$response_file" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/template-versions/${MANUAL_TEMPLATE_VERSION_ID}/publish" 2>"$error_file")"; then
    echo "[delivery-test] template publish request could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "200" ]; then
    echo "[delivery-test] template publish returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$response_file', 'utf8'));
    if (response.tvId !== '$MANUAL_TEMPLATE_VERSION_ID'
      || response.status !== 'PUBLISHED'
      || response.workbookFileId !== 'manual-template-10x6x2'
      || response.bindingCount !== 120
      || response.platformCallCount !== 0) process.exit(1);
  "
  echo "[delivery-test] template publish through ingress (database publish with supplied workbookFileId): HTTP 200 tvId=${MANUAL_TEMPLATE_VERSION_ID} bindings=120"

  local invalid_file="$TMP_DIR/template-publish-invalid.json"
  local invalid_response="$TMP_DIR/template-publish-invalid.body"
  local invalid_error="$TMP_DIR/template-publish-invalid.error"
  local invalid_status=""
  node -e "
    const fs = require('node:fs');
    const document = JSON.parse(fs.readFileSync('$request_file', 'utf8'));
    document.bindings[0].cellRef = 'Z99';
    fs.writeFileSync('$invalid_file', JSON.stringify(document));
  "
  if ! invalid_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data-binary "@${invalid_file}" \
    --output "$invalid_response" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/template-versions/${MANUAL_INVALID_TEMPLATE_VERSION_ID}/publish" 2>"$invalid_error")"; then
    echo "[delivery-test] invalid template publish request could not reach the API" >&2
    sed -n '1,4p' "$invalid_error" >&2 || true
    return 1
  fi
  if [ "$invalid_status" != "422" ]; then
    echo "[delivery-test] invalid template publish returned HTTP $invalid_status" >&2
    cat "$invalid_response" >&2
    return 1
  fi
  local invalid_cell=""
  invalid_cell="$(node -e "const response=JSON.parse(require('node:fs').readFileSync(0,'utf8')); process.stdout.write(response.issues?.[0]?.cellRef || '');" < "$invalid_response")"
  if [ "$invalid_cell" != "Z99" ]; then
    echo "[delivery-test] invalid publish did not return the located Z99 issue" >&2
    cat "$invalid_response" >&2
    return 1
  fi
  local invalid_counts=""
  invalid_counts="$(kubectl exec --namespace "$NAMESPACE" deployment/postgresql -- \
    env PGPASSWORD=tide_dev_password psql --host=127.0.0.1 --username=tide --dbname=tide \
      --tuples-only --no-align --field-separator='|' \
      --command="SELECT (SELECT count(*) FROM cell_binding WHERE tenant_id = '00000000-0000-4000-8000-000000000001' AND tv_id = '${MANUAL_INVALID_TEMPLATE_VERSION_ID}'), (SELECT count(*) FROM platform_call WHERE tenant_id = '00000000-0000-4000-8000-000000000001' AND tv_id = '${MANUAL_INVALID_TEMPLATE_VERSION_ID}');" \
    | tr -d '[:space:]')"
  if [ "$invalid_counts" != "0|0" ]; then
    echo "[delivery-test] invalid publish left rows behind: cell_binding|platform_call=$invalid_counts" >&2
    return 1
  fi
  echo "[delivery-test] invalid publish through ingress: HTTP 422 cell=Z99; rows cell_binding|platform_call=0|0"

  local generated_file="$TMP_DIR/template-publish-generated.json"
  local generated_response="$TMP_DIR/template-publish-generated.body"
  local generated_error="$TMP_DIR/template-publish-generated.error"
  local generated_status=""
  node -e "
    const fs = require('node:fs');
    const { randomUUID } = require('node:crypto');
    const document = JSON.parse(fs.readFileSync('$request_file', 'utf8'));
    delete document.workbookFileId;
    // The same hand-authored document is published to a second template
    // version. Binding ids are database identities, so give this independent
    // publish its own ids instead of turning the D61 proof into a duplicate
    // primary-key failure before the workbook store is reached.
    document.bindings = document.bindings.map((binding) => ({ ...binding, bindingId: randomUUID() }));
    fs.writeFileSync('$generated_file', JSON.stringify(document));
  "
  if ! generated_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data-binary "@${generated_file}" \
    --output "$generated_response" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/template-versions/${MANUAL_GENERATED_TEMPLATE_VERSION_ID}/publish" 2>"$generated_error")"; then
    echo "[delivery-test] generated-workbook publish request could not reach the API" >&2
    sed -n '1,4p' "$generated_error" >&2 || true
    return 1
  fi
  if [ "$generated_status" != "200" ]; then
    echo "[delivery-test] generated-workbook publish returned HTTP $generated_status" >&2
    cat "$generated_response" >&2
    return 1
  fi
  local generated_file_id=""
  generated_file_id="$(node -e "
    const response = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    const fileId = response.workbookFileId || '';
    if (response.tvId !== '$MANUAL_GENERATED_TEMPLATE_VERSION_ID'
      || response.status !== 'PUBLISHED'
      || !/^workbook-[0-9a-f-]{36}$/.test(fileId)
      || fileId === 'manual-template-10x6x2') process.exit(1);
    process.stdout.write(fileId);
  " < "$generated_response")"

  local read_response="$TMP_DIR/template-publish-generated-read.body"
  local read_error="$TMP_DIR/template-publish-generated-read.error"
  local read_status=""
  if ! read_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${token}" \
    --output "$read_response" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${MANUAL_GENERATED_SUBMISSION_ID}" 2>"$read_error")"; then
    echo "[delivery-test] generated workbook read request could not reach the API" >&2
    sed -n '1,4p' "$read_error" >&2 || true
    return 1
  fi
  if [ "$read_status" != "200" ]; then
    echo "[delivery-test] generated workbook read returned HTTP $read_status" >&2
    cat "$read_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$read_response', 'utf8'));
    if (response.submission?.tvId !== '$MANUAL_GENERATED_TEMPLATE_VERSION_ID'
      || !Array.isArray(response.workbook?.sheets)
      || response.workbook.sheets.length === 0) process.exit(1);
  "
  echo "[delivery-test] generated workbook publish/read through ingress: HTTP 200 workbookFileId=${generated_file_id} submission=${MANUAL_GENERATED_SUBMISSION_ID}"
}

prove_template_versioning() {
  local token="$1"
  local create_response="$TMP_DIR/template-version-create.body"
  local create_error="$TMP_DIR/template-version-create.error"
  local create_status=""

  if ! create_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data "{\"sourceVersionId\":\"${DEMO_TEMPLATE_VERSION_ID}\"}" \
    --output "$create_response" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/templates/${DEMO_TEMPLATE_ID}/versions" 2>"$create_error")"; then
    echo "[delivery-test] template version creation request could not reach the API" >&2
    sed -n '1,4p' "$create_error" >&2 || true
    return 1
  fi
  if [ "$create_status" != "201" ]; then
    echo "[delivery-test] template version creation returned HTTP $create_status" >&2
    cat "$create_response" >&2
    return 1
  fi

  local created_tv_id=""
  created_tv_id="$(node -e "
    const response = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    if (response.templateId !== '$DEMO_TEMPLATE_ID'
      || response.versionNo !== 2
      || response.status !== 'DRAFT'
      || !Array.isArray(response.document?.sheets)
      || !Array.isArray(response.document?.bindings)
      || !Array.isArray(response.document?.bands)) process.exit(1);
    process.stdout.write(response.tvId || '');
  " < "$create_response")"
  if [ -z "$created_tv_id" ]; then
    echo "[delivery-test] template version creation returned no version id" >&2
    cat "$create_response" >&2
    return 1
  fi

  local publish_document="$TMP_DIR/template-version-publish.json"
  node -e "
    const fs = require('node:fs');
    const response = JSON.parse(fs.readFileSync('$create_response', 'utf8'));
    fs.writeFileSync('$publish_document', JSON.stringify(response.document));
  "
  local publish_response="$TMP_DIR/template-version-publish.body"
  local publish_error="$TMP_DIR/template-version-publish.error"
  local publish_status=""
  if ! publish_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data-binary "@$publish_document" \
    --output "$publish_response" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/template-versions/${created_tv_id}/publish" 2>"$publish_error")"; then
    echo "[delivery-test] template version publish request could not reach the API" >&2
    sed -n '1,4p' "$publish_error" >&2 || true
    return 1
  fi
  if [ "$publish_status" != "200" ]; then
    echo "[delivery-test] template version publish returned HTTP $publish_status" >&2
    cat "$publish_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$publish_response', 'utf8'));
    if (response.tvId !== '$created_tv_id' || response.status !== 'PUBLISHED' || !response.workbookFileId) process.exit(1);
  "

  local statuses=""
  statuses="$(kubectl exec --namespace "$NAMESPACE" deployment/postgresql -- \
    env PGPASSWORD=tide_dev_password psql --host=127.0.0.1 --username=tide --dbname=tide \
      --tuples-only --no-align --field-separator='|' \
      --command="SELECT (SELECT status FROM template_version WHERE tenant_id = '00000000-0000-4000-8000-000000000001' AND tv_id = '${DEMO_TEMPLATE_VERSION_ID}'), (SELECT status FROM template_version WHERE tenant_id = '00000000-0000-4000-8000-000000000001' AND tv_id = '${created_tv_id}');" \
    | tr -d '[:space:]')"
  if [ "$statuses" != "RETIRED|PUBLISHED" ]; then
    echo "[delivery-test] template version statuses are not RETIRED|PUBLISHED: $statuses" >&2
    return 1
  fi

  local read_response="$TMP_DIR/template-version-retired-read.body"
  local read_error="$TMP_DIR/template-version-retired-read.error"
  local read_status=""
  if ! read_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${token}" \
    --output "$read_response" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${DEMO_APPROVED_SUBMISSION_ID}" 2>"$read_error")"; then
    echo "[delivery-test] retired v1 submission read request could not reach the API" >&2
    sed -n '1,4p' "$read_error" >&2 || true
    return 1
  fi
  if [ "$read_status" != "200" ]; then
    echo "[delivery-test] retired v1 submission read returned HTTP $read_status" >&2
    cat "$read_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$read_response', 'utf8'));
    if (response.submission?.tvId !== '$DEMO_TEMPLATE_VERSION_ID'
      || !Array.isArray(response.workbook?.sheets)
      || response.workbook.sheets.length === 0) process.exit(1);
  "
  echo "[delivery-test] template v2 create/publish and retired v1 read through ingress: HTTP 201/200; v1=RETIRED v2=PUBLISHED; submission=${DEMO_APPROVED_SUBMISSION_ID}"
}

prove_template_draft() {
  local token="$1"
  local list_response="$TMP_DIR/templates-list.body"
  local list_error="$TMP_DIR/templates-list.error"
  local list_status=""

  if ! list_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${token}" \
    --output "$list_response" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/templates" 2>"$list_error")"; then
    echo "[delivery-test] template list request could not reach the API" >&2
    sed -n '1,4p' "$list_error" >&2 || true
    return 1
  fi
  if [ "$list_status" != "200" ]; then
    echo "[delivery-test] template list returned HTTP $list_status" >&2
    cat "$list_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$list_response', 'utf8'));
    const template = response.templates?.find((item) => item.templateId === '$DEMO_TEMPLATE_ID');
    const version = template?.versions?.find((item) => item.tvId === '$DEMO_TEMPLATE_VERSION_ID');
    if (!version) process.exit(1);
    // BRIEF-U2: a generated result template is pinned to one unit and one
    // quarter (migration 0033); this demo cash-flow version carries no such
    // pin. 'in' rather than a falsy check — an absent key would pass a
    // falsy check just as happily as an explicit null.
    if (!('issuanceScope' in version) || version.issuanceScope !== null) {
      console.error('[delivery-test] template list issuanceScope missing or not null for an unscoped version');
      process.exit(1);
    }
  "

  local create_response="$TMP_DIR/template-draft-create.body"
  local create_error="$TMP_DIR/template-draft-create.error"
  local create_status=""
  if ! create_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data "{\"sourceVersionId\":\"${DEMO_TEMPLATE_VERSION_ID}\"}" \
    --output "$create_response" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/templates/${DEMO_TEMPLATE_ID}/versions" 2>"$create_error")"; then
    echo "[delivery-test] authoring draft creation request could not reach the API" >&2
    sed -n '1,4p' "$create_error" >&2 || true
    return 1
  fi
  if [ "$create_status" != "201" ]; then
    echo "[delivery-test] authoring draft creation returned HTTP $create_status" >&2
    cat "$create_response" >&2
    return 1
  fi

  local created_tv_id=""
  created_tv_id="$(node -e "
    const response = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    if (response.status !== 'DRAFT' || response.versionNo !== 3 || !response.document) process.exit(1);
    process.stdout.write(response.tvId || '');
  " < "$create_response")"
  if [ -z "$created_tv_id" ]; then
    echo "[delivery-test] authoring draft creation returned no version id" >&2
    cat "$create_response" >&2
    return 1
  fi

  local draft_document="$TMP_DIR/template-draft-document.json"
  node -e "
    const fs = require('node:fs');
    const response = JSON.parse(fs.readFileSync('$create_response', 'utf8'));
    const document = response.document;
    const sheet = document.sheets?.[0];
    if (!sheet) process.exit(1);
    const cell = sheet.cells?.find((item) => item.addr.row === 0 && item.addr.col === 0);
    if (cell) cell.value = 'DRAFT_SAVED';
    else sheet.cells = [...(sheet.cells || []), { addr: { sheet: sheet.name, row: 0, col: 0 }, value: 'DRAFT_SAVED' }];
    fs.writeFileSync('$draft_document', JSON.stringify(document));
  "

  local save_response="$TMP_DIR/template-draft-save.body"
  local save_error="$TMP_DIR/template-draft-save.error"
  local save_status=""
  if ! save_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request PUT \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data-binary "@$draft_document" \
    --output "$save_response" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/template-versions/${created_tv_id}/document" 2>"$save_error")"; then
    echo "[delivery-test] draft document save request could not reach the API" >&2
    sed -n '1,4p' "$save_error" >&2 || true
    return 1
  fi
  if [ "$save_status" != "200" ]; then
    echo "[delivery-test] draft document save returned HTTP $save_status" >&2
    cat "$save_response" >&2
    return 1
  fi

  local read_response="$TMP_DIR/template-draft-read.body"
  local read_error="$TMP_DIR/template-draft-read.error"
  local read_status=""
  if ! read_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${token}" \
    --output "$read_response" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/template-versions/${created_tv_id}" 2>"$read_error")"; then
    echo "[delivery-test] saved draft read request could not reach the API" >&2
    sed -n '1,4p' "$read_error" >&2 || true
    return 1
  fi
  if [ "$read_status" != "200" ]; then
    echo "[delivery-test] saved draft read returned HTTP $read_status" >&2
    cat "$read_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$read_response', 'utf8'));
    const hasMarker = response.document?.sheets?.some((sheet) => sheet.cells?.some((cell) => cell.value === 'DRAFT_SAVED'));
    if (response.tvId !== '$created_tv_id' || response.status !== 'DRAFT' || !hasMarker) process.exit(1);
    require('node:fs').writeFileSync('$draft_document', JSON.stringify(response.document));
  "

  local publish_response="$TMP_DIR/template-draft-publish.body"
  local publish_error="$TMP_DIR/template-draft-publish.error"
  local publish_status=""
  if ! publish_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data-binary "@$draft_document" \
    --output "$publish_response" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/template-versions/${created_tv_id}/publish" 2>"$publish_error")"; then
    echo "[delivery-test] saved draft publish request could not reach the API" >&2
    sed -n '1,4p' "$publish_error" >&2 || true
    return 1
  fi
  if [ "$publish_status" != "200" ]; then
    echo "[delivery-test] saved draft publish returned HTTP $publish_status" >&2
    cat "$publish_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$publish_response', 'utf8'));
    if (response.tvId !== '$created_tv_id' || response.status !== 'PUBLISHED' || !response.workbookFileId) process.exit(1);
  "
  echo "[delivery-test] template catalogue/list + draft save/reload/publish through ingress: HTTP 200/201/200/200; tvId=${created_tv_id}"
}

prove_template_creation() {
  local token="$1"
  local create_response="$TMP_DIR/template-create.body"
  local create_error="$TMP_DIR/template-create.error"
  local create_status=""

  # Watched-red condition: before POST /templates existed this exact bearer
  # request returned HTTP 404. Keep the response contract strict so a route
  # that creates only a template, or only a version, cannot pass silently.
  if ! create_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data '{"code":"SCREEN_CREATED_TEMPLATE","name":"SCREEN_CREATED_NAME"}' \
    --output "$create_response" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/templates" 2>"$create_error")"; then
    echo "[delivery-test] template creation request could not reach the API" >&2
    sed -n '1,4p' "$create_error" >&2 || true
    return 1
  fi
  if [ "$create_status" != "201" ]; then
    echo "[delivery-test] template creation returned HTTP $create_status" >&2
    cat "$create_response" >&2
    return 1
  fi
  local created_tv_id=""
  created_tv_id="$(node -e "
    const response = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    const sheet = response.document?.sheets?.[0];
    if (!response.templateId || !response.tvId || response.versionNo !== 1
      || response.status !== 'DRAFT'
      || !sheet || sheet.name !== 'SCREEN_CREATED_TEMPLATE' || sheet.cells?.length !== 0
      || response.document.bindings?.length !== 0 || response.document.bands?.length !== 0) process.exit(1);
    process.stdout.write(response.tvId);
  " < "$create_response")"
  if [ -z "$created_tv_id" ]; then
    echo "[delivery-test] template creation returned an invalid empty-draft contract" >&2
    cat "$create_response" >&2
    return 1
  fi

  local duplicate_response="$TMP_DIR/template-create-duplicate.body"
  local duplicate_error="$TMP_DIR/template-create-duplicate.error"
  local duplicate_status=""
  if ! duplicate_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data '{"code":"SCREEN_CREATED_TEMPLATE","name":"SCREEN_CREATED_OTHER_NAME"}' \
    --output "$duplicate_response" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/templates" 2>"$duplicate_error")"; then
    echo "[delivery-test] duplicate template creation request could not reach the API" >&2
    sed -n '1,4p' "$duplicate_error" >&2 || true
    return 1
  fi
  if [ "$duplicate_status" != "409" ]; then
    echo "[delivery-test] duplicate template creation returned HTTP $duplicate_status" >&2
    cat "$duplicate_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$duplicate_response', 'utf8'));
    if (response.error?.code !== 'TEMPLATE_CODE_EXISTS'
      || response.error?.params?.code !== 'SCREEN_CREATED_TEMPLATE') process.exit(1);
  "
  echo "[delivery-test] template creation through ingress: HTTP 201 with empty DRAFT, duplicate HTTP 409 TEMPLATE_CODE_EXISTS"

  local publish_document="$TMP_DIR/template-create-publish.json"
  node -e "
    const fs = require('node:fs');
    const response = JSON.parse(fs.readFileSync('$create_response', 'utf8'));
    if (response.tvId !== '$created_tv_id' || response.status !== 'DRAFT' || !response.document) process.exit(1);
    fs.writeFileSync('$publish_document', JSON.stringify(response.document));
  "

  local publish_response="$TMP_DIR/template-create-publish.body"
  local publish_error="$TMP_DIR/template-create-publish.error"
  local publish_status=""
  if ! publish_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data-binary "@${publish_document}" \
    --output "$publish_response" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/template-versions/${created_tv_id}/publish" 2>"$publish_error")"; then
    echo '[delivery-test] new template publish request could not reach the API' >&2
    sed -n '1,4p' "$publish_error" >&2 || true
    return 1
  fi
  if [ "$publish_status" != '200' ]; then
    echo "[delivery-test] new template publish returned HTTP $publish_status" >&2
    cat "$publish_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$publish_response', 'utf8'));
    if (response.tvId !== '$created_tv_id' || response.status !== 'PUBLISHED' || !response.workbookFileId) process.exit(1);
  "

  local issue_response="$TMP_DIR/template-create-issue.body"
  local issue_error="$TMP_DIR/template-create-issue.error"
  local issue_status=""
  if ! issue_status="$(curl --silent --show-error \
    --connect-timeout 2 \
    --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data "{\"tvId\":\"${created_tv_id}\",\"periodId\":\"${DR1_SEEDED_MONTH_PERIOD_ID}\",\"scenarioId\":\"00000000-0000-4000-8000-000000000601\",\"hvId\":\"00000000-0000-4000-8000-000000000201\",\"entityId\":\"00000000-0000-4000-8000-000000000102\"}" \
    --output "$issue_response" \
    --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/issuances" 2>"$issue_error")"; then
    echo '[delivery-test] new template issuance request could not reach the API' >&2
    sed -n '1,4p' "$issue_error" >&2 || true
    return 1
  fi
  if [ "$issue_status" != '201' ]; then
    echo "[delivery-test] new template issuance returned HTTP $issue_status" >&2
    cat "$issue_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$issue_response', 'utf8'));
    const issued = response.issued ?? [];
    const unit = issued.find((row) => row.kind === 'UNIT'
      && row.entityId === '00000000-0000-4000-8000-000000000102');
    if (issued.length !== 1 || (response.skipped ?? []).length !== 0
      || !unit?.submissionId || unit.dueAt !== '2026-01-09T04:00:00.000Z') {
      console.error('[delivery-test] new template issue did not return the seeded UNIT and 48h deadline: '
        + JSON.stringify({ issued, skipped: response.skipped }));
      process.exit(1);
    }
  "
  echo 'DR1_DELIVERY_NEW_TEMPLATE_ISSUE=PASS'
}

build_six_month_input_payload() {
  local submission_id="$1"
  local principal_values="$2"
  local receipt_values="$3"
  local supplier_values="$4"

  SUBMISSION_ID="$submission_id" \
  PRINCIPAL_VALUES="$principal_values" \
  RECEIPT_VALUES="$receipt_values" \
  SUPPLIER_VALUES="$supplier_values" \
    node <<'NODE'
const submissionId = process.env.SUBMISSION_ID;
const columns = ['B', 'C', 'D', 'E', 'F', 'G'];
const parseValues = (name) => {
  const values = String(process.env[name] ?? '').split(',');
  if (values.length !== columns.length || values.some((value) => !/^\d+$/.test(value))) {
    throw new Error(`${name} must contain six unsigned integer values`);
  }
  return values;
};
const cells = [];
const addRow = (row, values) => values.forEach((rawValue, index) => {
  cells.push({
    sheetName: 'Dòng tiền',
    cellRef: `${columns[index]}${row}`,
    rawValue,
    valueType: 'NUMBER',
    reason: null,
  });
});
addRow(7, parseValues('RECEIPT_VALUES'));
addRow(8, parseValues('SUPPLIER_VALUES'));
addRow(9, ['0', '0', '0', '0', '0', '0']);
addRow(10, ['0', '0', '0', '0', '0', '0']);
addRow(11, ['0', '0', '0', '0', '0', '0']);
addRow(15, ['0', '0', '0', '0', '0', '0']);
addRow(16, ['0', '0', '0', '0', '0', '0']);
addRow(20, parseValues('PRINCIPAL_VALUES'));
cells.push({
  sheetName: 'Dòng tiền',
  cellRef: 'B32',
  rawValue: '0',
  valueType: 'NUMBER',
  reason: 'Delivery fixture adjustment input.',
});
process.stdout.write(JSON.stringify({ submissionId, cells }));
NODE
}

prove_demo_approval() {
  local parent_token="$1"
  local unit_token=""
  local issue_response="$TMP_DIR/demo-approval-issue.body"
  local issue_error="$TMP_DIR/demo-approval-issue.error"
  local issue_status=""
  local submission_id=""
  local action_response="$TMP_DIR/demo-approval-action.body"
  local action_error="$TMP_DIR/demo-approval-action.error"
  local action_status=""
  local patch_payload=""
  local history_response="$TMP_DIR/demo-approval-history.body"
  local history_error="$TMP_DIR/demo-approval-history.error"
  local history_status=""

  if ! issue_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"tvId\":\"${DEMO_TEMPLATE_VERSION_ID}\",\"periodId\":\"${DEMO_PERIOD_ID}\",\"scenarioId\":\"00000000-0000-4000-8000-000000000601\",\"hvId\":\"00000000-0000-4000-8000-000000000201\"}" \
    --output "$issue_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/issuances" 2>"$issue_error")"; then
    echo "[delivery-test] demo issuance request could not reach the API" >&2
    sed -n '1,4p' "$issue_error" >&2 || true
    return 1
  fi
  if [ "$issue_status" != "201" ]; then
    echo "[delivery-test] demo issuance returned HTTP $issue_status" >&2
    cat "$issue_response" >&2
    return 1
  fi
  submission_id="$(node -e "
    const response = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    if (response.issued?.length !== 5 || response.skipped?.length !== 0) process.exit(1);
    const unit = response.issued.find((row) => row.entityId === '00000000-0000-4000-8000-000000000102' && row.kind === 'UNIT');
    if (!unit?.submissionId) process.exit(1);
    process.stdout.write(unit.submissionId);
  " < "$issue_response")"
  echo "[delivery-test] demo period issued through ingress: HTTP 201 unitA=${submission_id}"

  patch_payload="$(build_six_month_input_payload \
    "$submission_id" \
    '111001010,112001013,113001016,114001019,115001022,116001025' \
    '300000000,50000000,0,0,0,0' \
    '120000000,0,0,0,0,0')"
  unit_token="$(fetch_token_for_user unit-a-demo)"
  if ! action_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request PATCH \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_token}" \
    --data "$patch_payload" \
    --output "$action_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/cells" 2>"$action_error")"; then
    echo "[delivery-test] demo receipt/payment patch request could not reach the API" >&2
    sed -n '1,4p' "$action_error" >&2 || true
    return 1
  fi
  if [ "$action_status" != "200" ]; then
    echo "[delivery-test] demo receipt/payment patch returned HTTP $action_status" >&2
    cat "$action_response" >&2
    return 1
  fi
  echo "[delivery-test] demo receipt/payment inputs through ingress: HTTP 200"

  for transition in submit under-review; do
    local transition_target="SUBMITTED"
    local transition_path="submit"
    local transition_body="{\"submissionId\":\"${submission_id}\",\"idempotencyKey\":\"$(new_idempotency_key)\",\"comment\":\"Delivery fixture giải trình các kỳ dưới định mức.\"}"
    if [ "$transition" = "under-review" ]; then
      transition_target="UNDER_REVIEW"
      transition_path="transition"
      transition_body="{\"submissionId\":\"${submission_id}\",\"target\":\"${transition_target}\"}"
    fi
    if ! action_status="$(curl --silent --show-error \
      --connect-timeout 2 --max-time 20 \
      --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
      --request POST \
      --header 'content-type: application/json' \
      --header "Authorization: Bearer ${unit_token}" \
      --data "$transition_body" \
      --output "$action_response" --write-out '%{http_code}' \
      "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/${transition_path}" 2>"$action_error")"; then
      echo "[delivery-test] demo ${transition} request could not reach the API" >&2
      sed -n '1,4p' "$action_error" >&2 || true
      return 1
    fi
    if [ "$action_status" != "201" ]; then
      echo "[delivery-test] demo ${transition} returned HTTP $action_status" >&2
      cat "$action_response" >&2
      return 1
    fi
    if [ "$transition" = "submit" ]; then
      wait_until_submitted "$unit_token" "$submission_id" unit-a-demo || return 1
    fi
  done

  if ! action_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_token}" \
    --data "{\"submissionId\":\"${submission_id}\"}" \
    --output "$action_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/approve" 2>"$action_error")"; then
    echo "[delivery-test] demo approval request could not reach the API" >&2
    sed -n '1,4p' "$action_error" >&2 || true
    return 1
  fi
  if [ "$action_status" != "201" ]; then
    echo "[delivery-test] demo approval returned HTTP $action_status" >&2
    cat "$action_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$action_response', 'utf8'));
    if (response.submission?.state !== 'APPROVED' || response.event?.toState !== 'APPROVED') process.exit(1);
  "
  F58_APPROVED_SUBMISSION_ID="$submission_id"
  echo "[delivery-test] demo approval through ingress: HTTP 201 state=APPROVED"

  if ! history_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${unit_token}" \
    --output "$history_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/cell-history?sheetName=D%C3%B2ng%20ti%E1%BB%81n&cellRef=B26" 2>"$history_error")"; then
    echo "[delivery-test] demo closing history request could not reach the API" >&2
    sed -n '1,4p' "$history_error" >&2 || true
    return 1
  fi
  if [ "$history_status" != "200" ]; then
    echo "[delivery-test] demo closing history returned HTTP $history_status" >&2
    cat "$history_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$history_response', 'utf8'));
    if (response.totalValue !== '4402000000.000000000'
      || response.components?.length !== 1
      || response.components[0]?.componentKey !== 'closing-balance') process.exit(1);
  "
  # Watched-red condition: with the outflow added instead of subtracted, the
  # same request returns 4642000000.000000000, so this exact persisted-value
  # check catches the sign error through the ingress. The loan drawdown equals
  # the seeded principal so the proof isolates the operating cash movement.
  echo "[delivery-test] demo closing balance through ingress: HTTP 200 value=4402000000.000000000 (receipt 300m - supplier payment 120m)"

  # The C26 owner is the first future-period owner exercised through ingress.
  # B26 = 4,222,000,000 + (300,000,000 - 120,000,000) + 0 financing
  #     = 4,402,000,000.
  # C26 = B26 + (50,000,000 - 0) + 0 financing
  #     = 4,452,000,000. The distinct receipt keeps a silent B-to-C copy red.
  prove_cell_history_for "$unit_token" "$submission_id" C26 DERIVED closing-balance "4452000000.000000000"

  # D5 — a cell that names no component shows every live component at its
  # coordinate, and they sum to the figure. B4 carries February's seeded
  # closing, which is deliberately two components. This is the only submission
  # in the run whose B4 reaches that data: the DELIVERY_CYCLE period's
  # previous month holds a single injected fact and could not tell a working
  # sum from a query that returns the first row it finds.
  prove_cell_history_components_for "$unit_token" "$submission_id" B4 "4222000000.000000000"
  prove_debt_plan "$parent_token" "$unit_token"
}

prove_f58_revision() {
  local parent_token="$1"
  local source_id="${F58_APPROVED_SUBMISSION_ID:-}"
  local unit_approver_token=""
  local unit_preparer_token=""
  local source_before_response="$TMP_DIR/f58-revision-v1-before.body"
  local source_before_error="$TMP_DIR/f58-revision-v1-before.error"
  local generic_response="$TMP_DIR/f58-revision-generic.body"
  local generic_error="$TMP_DIR/f58-revision-generic.error"
  local refusal_response="$TMP_DIR/f58-revision-refusal.body"
  local refusal_error="$TMP_DIR/f58-revision-refusal.error"
  local parent_response="$TMP_DIR/f58-revision-parent.body"
  local parent_error="$TMP_DIR/f58-revision-parent.error"
  local superseded_response="$TMP_DIR/f58-revision-superseded.body"
  local superseded_error="$TMP_DIR/f58-revision-superseded.error"
  local patch_response="$TMP_DIR/f58-revision-patch.body"
  local patch_error="$TMP_DIR/f58-revision-patch.error"
  local action_response="$TMP_DIR/f58-revision-action.body"
  local action_error="$TMP_DIR/f58-revision-action.error"
  local v1_after_response="$TMP_DIR/f58-revision-v1-after.body"
  local v1_after_error="$TMP_DIR/f58-revision-v1-after.error"
  local v2_after_response="$TMP_DIR/f58-revision-v2-after.body"
  local v2_after_error="$TMP_DIR/f58-revision-v2-after.error"
  local status=""
  local successor_id=""
  local patch_payload=""

  if [ -z "$source_id" ]; then
    echo '[delivery-test] F58 revision proof has no approved submission from prove_demo_approval' >&2
    return 1
  fi
  unit_approver_token="$(fetch_token_for_user unit-a-demo)"
  unit_preparer_token="$(fetch_token_for_user unit-a-preparer-demo)"

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${parent_token}" \
    --output "$source_before_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${source_id}" 2>"$source_before_error")"; then
    echo '[delivery-test] F58 v1 detail request could not reach the API' >&2
    sed -n '1,4p' "$source_before_error" >&2 || true
    return 1
  fi
  if [ "$status" != "200" ]; then
    echo "[delivery-test] F58 v1 detail returned HTTP $status" >&2
    cat "$source_before_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$source_before_response', 'utf8'));
    const b7 = response.cells?.find((cell) => cell.sheetName === 'Dòng tiền' && cell.cellRef === 'B7');
    if (response.submission?.state !== 'APPROVED'
      || response.submission.versionNo !== 1
      || response.submission.isCurrent !== true
      || response.submission.entityId !== '00000000-0000-4000-8000-000000000102'
      || b7?.rawValue !== '300000000') process.exit(1);
  "
  echo "[delivery-test] F58 approved v1 witness through ingress: entity=UNIT_A version=1 B7=300000000"

  # Watched-red condition: removing the state-only guard makes this request
  # enter the revision path and return a successful version instead of the
  # required ILLEGAL_TRANSITION domain error.
  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"submissionId\":\"${source_id}\",\"target\":\"DRAFT\",\"comment\":\"Generic transition must not open a revision.\"}" \
    --output "$generic_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${source_id}/transition" 2>"$generic_error")"; then
    echo '[delivery-test] F58 generic transition request could not reach the API' >&2
    sed -n '1,4p' "$generic_error" >&2 || true
    return 1
  fi
  if [ "$status" != "409" ]; then
    echo "[delivery-test] F58 generic APPROVED to DRAFT returned HTTP $status, expected 409" >&2
    cat "$generic_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$generic_response', 'utf8'));
    if (response.error?.code !== 'ILLEGAL_TRANSITION') process.exit(1);
  "
  echo '[delivery-test] F58 generic APPROVED to DRAFT refused through ingress: HTTP 409 code=ILLEGAL_TRANSITION'

  # Both unit roles use the same approved submission. A database rejection
  # would be the wrong witness: these requests must stop at the submission
  # role gate before createApprovedSubmissionVersion claims the row.
  for role_username in unit-a-demo unit-a-preparer-demo; do
    local role_token="$unit_approver_token"
    if [ "$role_username" = 'unit-a-preparer-demo' ]; then role_token="$unit_preparer_token"; fi
    if ! status="$(curl --silent --show-error \
      --connect-timeout 2 --max-time 20 \
      --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
      --request POST \
      --header 'content-type: application/json' \
      --header "Authorization: Bearer ${role_token}" \
      --data "{\"submissionId\":\"${source_id}\",\"comment\":\"Unit role must not open a revision.\"}" \
      --output "$refusal_response" --write-out '%{http_code}' \
      "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${source_id}/revise" 2>"$refusal_error")"; then
      echo "[delivery-test] F58 ${role_username} revision request could not reach the API" >&2
      sed -n '1,4p' "$refusal_error" >&2 || true
      return 1
    fi
    if [ "$status" != "403" ]; then
      echo "[delivery-test] F58 ${role_username} revision returned HTTP $status, expected 403" >&2
      cat "$refusal_response" >&2
      return 1
    fi
    node -e "
      const response = JSON.parse(require('node:fs').readFileSync('$refusal_response', 'utf8'));
      if (response.error?.code !== 'UNAUTHORISED') process.exit(1);
    "
    echo "[delivery-test] F58 ${role_username} revision refused by submission gate: HTTP 403 code=UNAUTHORISED"
  done

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"submissionId\":\"${source_id}\",\"comment\":\"Parent approved a corrected forecast assumption.\"}" \
    --output "$parent_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${source_id}/revise" 2>"$parent_error")"; then
    echo '[delivery-test] F58 parent revision request could not reach the API' >&2
    sed -n '1,4p' "$parent_error" >&2 || true
    return 1
  fi
  if [ "$status" != "201" ]; then
    echo "[delivery-test] F58 parent revision returned HTTP $status" >&2
    cat "$parent_response" >&2
    return 1
  fi
  successor_id="$(node -e "
    const response = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    if (response.submission?.state !== 'DRAFT'
      || response.submission.versionNo !== 2
      || response.submission.supersedesId !== '$source_id'
      || response.submission.entityId !== '00000000-0000-4000-8000-000000000102'
      || response.submission.isCurrent !== true
      || response.event?.fromState !== 'APPROVED'
      || response.event?.toState !== 'DRAFT'
      || response.event?.comment !== 'Parent approved a corrected forecast assumption.') process.exit(1);
    process.stdout.write(response.submission.submissionId);
  " < "$parent_response")"
  if [ -z "$successor_id" ]; then
    echo '[delivery-test] F58 parent revision returned no unit-owned successor' >&2
    cat "$parent_response" >&2
    return 1
  fi
  echo "[delivery-test] F58 parent revision through ingress: HTTP 201 v2=${successor_id} owner=UNIT_A event=APPROVED-to-DRAFT"

  # The predecessor is now superseded. The parent role still reaches the
  # operation, but the row claim must refuse it because is_current is false.
  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"submissionId\":\"${source_id}\",\"comment\":\"A superseded version cannot be revised again.\"}" \
    --output "$superseded_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${source_id}/revise" 2>"$superseded_error")"; then
    echo '[delivery-test] F58 superseded revision request could not reach the API' >&2
    sed -n '1,4p' "$superseded_error" >&2 || true
    return 1
  fi
  if [ "$status" != "409" ]; then
    echo "[delivery-test] F58 superseded revision returned HTTP $status, expected 409" >&2
    cat "$superseded_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$superseded_response', 'utf8'));
    if (response.error?.code !== 'CONFLICT') process.exit(1);
  "
  echo '[delivery-test] F58 superseded v1 refused through ingress: HTTP 409 code=CONFLICT'

  patch_payload="$(build_six_month_input_payload \
    "$successor_id" \
    '111001010,112001013,113001016,114001019,115001022,116001025' \
    '700000000,75000000,0,0,0,0' \
    '120000000,0,0,0,0,0')"
  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request PATCH \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_preparer_token}" \
    --data "$patch_payload" \
    --output "$patch_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${successor_id}/cells" 2>"$patch_error")"; then
    echo '[delivery-test] F58 preparer draft patch could not reach the API' >&2
    sed -n '1,4p' "$patch_error" >&2 || true
    return 1
  fi
  if [ "$status" != "200" ]; then
    echo "[delivery-test] F58 preparer draft patch returned HTTP $status" >&2
    cat "$patch_response" >&2
    return 1
  fi
  echo '[delivery-test] F58 preparer edited the unit-owned v2 through ingress: HTTP 200'

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_preparer_token}" \
    --data "{\"submissionId\":\"${successor_id}\",\"idempotencyKey\":\"$(new_idempotency_key)\",\"comment\":\"Preparer submitted the corrected forecast.\"}" \
    --output "$action_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${successor_id}/submit" 2>"$action_error")"; then
    echo '[delivery-test] F58 preparer submit request could not reach the API' >&2
    sed -n '1,4p' "$action_error" >&2 || true
    return 1
  fi
  if [ "$status" != "201" ]; then
    echo "[delivery-test] F58 preparer submit returned HTTP $status" >&2
    cat "$action_response" >&2
    return 1
  fi
  wait_until_submitted "$unit_preparer_token" "$successor_id" unit-a-preparer-demo || return 1
  echo '[delivery-test] F58 preparer submitted v2 through ingress: HTTP 201 state=SUBMITTED'

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_approver_token}" \
    --data "{\"submissionId\":\"${successor_id}\",\"target\":\"UNDER_REVIEW\"}" \
    --output "$action_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${successor_id}/transition" 2>"$action_error")"; then
    echo '[delivery-test] F58 approver review transition could not reach the API' >&2
    sed -n '1,4p' "$action_error" >&2 || true
    return 1
  fi
  if [ "$status" != "201" ]; then
    echo "[delivery-test] F58 approver review transition returned HTTP $status" >&2
    cat "$action_response" >&2
    return 1
  fi
  echo '[delivery-test] F58 approver moved v2 to UNDER_REVIEW through ingress: HTTP 201'

  for preparer_action in approve return; do
    local preparer_action_path="$preparer_action"
    local preparer_action_body="{\"submissionId\":\"${successor_id}\"}"
    if [ "$preparer_action" = 'return' ]; then
      preparer_action_path='transition'
      preparer_action_body="{\"submissionId\":\"${successor_id}\",\"target\":\"RETURNED\",\"comment\":\"Only the approver may return this submission.\"}"
    fi
    if ! status="$(curl --silent --show-error \
      --connect-timeout 2 --max-time 20 \
      --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
      --request POST \
      --header 'content-type: application/json' \
      --header "Authorization: Bearer ${unit_preparer_token}" \
      --data "$preparer_action_body" \
      --output "$refusal_response" --write-out '%{http_code}' \
      "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${successor_id}/${preparer_action_path}" 2>"$refusal_error")"; then
      echo "[delivery-test] F58 preparer ${preparer_action} request could not reach the API" >&2
      sed -n '1,4p' "$refusal_error" >&2 || true
      return 1
    fi
    if [ "$status" != "403" ]; then
      echo "[delivery-test] F58 preparer ${preparer_action} returned HTTP $status, expected 403" >&2
      cat "$refusal_response" >&2
      return 1
    fi
    node -e "
      const response = JSON.parse(require('node:fs').readFileSync('$refusal_response', 'utf8'));
      if (response.error?.code !== 'UNAUTHORISED') process.exit(1);
    "
    echo "[delivery-test] F58 preparer ${preparer_action} refused by submission gate: HTTP 403 code=UNAUTHORISED"
  done

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_approver_token}" \
    --data "{\"submissionId\":\"${successor_id}\"}" \
    --output "$action_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${successor_id}/approve" 2>"$action_error")"; then
    echo '[delivery-test] F58 approver approval request could not reach the API' >&2
    sed -n '1,4p' "$action_error" >&2 || true
    return 1
  fi
  if [ "$status" != "201" ]; then
    echo "[delivery-test] F58 approver approval returned HTTP $status" >&2
    cat "$action_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$action_response', 'utf8'));
    if (response.submission?.state !== 'APPROVED' || response.event?.toState !== 'APPROVED') process.exit(1);
  "
  echo '[delivery-test] F58 approver approved edited v2 through ingress: HTTP 201 state=APPROVED'

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${parent_token}" \
    --output "$v1_after_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${source_id}" 2>"$v1_after_error")"; then
    echo '[delivery-test] F58 post-revision v1 detail request could not reach the API' >&2
    sed -n '1,4p' "$v1_after_error" >&2 || true
    return 1
  fi
  if [ "$status" != "200" ]; then
    echo "[delivery-test] F58 post-revision v1 detail returned HTTP $status" >&2
    cat "$v1_after_response" >&2
    return 1
  fi
  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${parent_token}" \
    --output "$v2_after_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${successor_id}" 2>"$v2_after_error")"; then
    echo '[delivery-test] F58 post-revision v2 detail request could not reach the API' >&2
    sed -n '1,4p' "$v2_after_error" >&2 || true
    return 1
  fi
  if [ "$status" != "200" ]; then
    echo "[delivery-test] F58 post-revision v2 detail returned HTTP $status" >&2
    cat "$v2_after_response" >&2
    return 1
  fi
  node -e "
    const fs = require('node:fs');
    const v1 = JSON.parse(fs.readFileSync('$v1_after_response', 'utf8'));
    const v2 = JSON.parse(fs.readFileSync('$v2_after_response', 'utf8'));
    const cell = (response) => response.cells?.find((item) => item.sheetName === 'Dòng tiền' && item.cellRef === 'B7');
    if (v1.submission?.state !== 'APPROVED'
      || v1.submission.versionNo !== 1
      || v1.submission.isCurrent !== false
      || cell(v1)?.rawValue !== '300000000'
      || v2.submission?.state !== 'APPROVED'
      || v2.submission.versionNo !== 2
      || v2.submission.supersedesId !== '$source_id'
      || v2.submission.entityId !== '00000000-0000-4000-8000-000000000102'
      || v2.submission.isCurrent !== true
      || cell(v2)?.rawValue !== '700000000') process.exit(1);
  "
  echo '[delivery-test] F58 v1 remained original while approved v2 carries different figure: v1 B7=300000000, v2 B7=700000000'
}

prove_debt_plan() {
  local parent_token="$1"
  local unit_token="$2"
  local issue_response="$TMP_DIR/demo-debt-issue.body"
  local issue_error="$TMP_DIR/demo-debt-issue.error"
  local issue_status=""
  local submission_id=""
  local detail_response="$TMP_DIR/demo-debt-detail.body"
  local detail_error="$TMP_DIR/demo-debt-detail.error"
  local detail_status=""

  if ! issue_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"tvId\":\"${DEBT_TEMPLATE_VERSION_ID}\",\"periodId\":\"${DEMO_PERIOD_ID}\",\"scenarioId\":\"00000000-0000-4000-8000-000000000601\",\"hvId\":\"00000000-0000-4000-8000-000000000201\"}" \
    --output "$issue_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/issuances" 2>"$issue_error")"; then
    echo "[delivery-test] debt-plan issuance request could not reach the API" >&2
    sed -n '1,4p' "$issue_error" >&2 || true
    return 1
  fi
  if [ "$issue_status" != "201" ]; then
    echo "[delivery-test] debt-plan issuance returned HTTP $issue_status" >&2
    cat "$issue_response" >&2
    return 1
  fi
  submission_id="$(node -e "
    const response = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    if (response.issued?.length !== 5 || response.skipped?.length !== 0) process.exit(1);
    const unit = response.issued.find((row) => row.entityId === '00000000-0000-4000-8000-000000000102' && row.kind === 'UNIT');
    if (!unit?.submissionId) process.exit(1);
    process.stdout.write(unit.submissionId);
  " < "$issue_response")"
  echo "[delivery-test] debt-plan issued through ingress: HTTP 201 unitA=${submission_id}"

  if ! detail_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${unit_token}" \
    --output "$detail_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}" 2>"$detail_error")"; then
    echo "[delivery-test] debt-plan detail request could not reach the API" >&2
    sed -n '1,4p' "$detail_error" >&2 || true
    return 1
  fi
  if [ "$detail_status" != "200" ]; then
    echo "[delivery-test] debt-plan detail returned HTTP $detail_status" >&2
    cat "$detail_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$detail_response', 'utf8'));
    const sheet = response.workbook?.sheets?.find((candidate) => candidate.name === 'Kế hoạch vay – trả nợ');
    const b4 = sheet?.cells?.find((cell) => cell.addr?.row === 3 && cell.addr?.col === 1);
    if (response.submission?.templateCode !== 'DEBT_PLAN'
      || response.submission?.templateName !== 'Kế hoạch vay – trả nợ'
      || b4?.value !== 4402000000) process.exit(1);
  "
  # Watched-red condition: pointing this GET at the cash-flow template, or
  # binding B4 to another indicator, returns the wrong template/value and the
  # exact identity-plus-value assertion exits 1.
  prove_cell_history_for "$unit_token" "$submission_id" B4 DERIVED closing-balance "4402000000.000000000" "Kế hoạch vay – trả nợ"
  echo "[delivery-test] debt-plan opens and reads approved cash closing through ingress: HTTP 200 value=4402000000.000000000"
}

prove_m6_objective_delivery() {
  local parent_token="$1"
  local unit_token="$(fetch_token_for_user unit-a-demo)"
  local response_file=""
  local error_file=""
  local status=""
  local hanoi_today_before=""
  local hanoi_today_after=""

  response_file="$TMP_DIR/m6-register-issue.body"
  error_file="$TMP_DIR/m6-register-issue.error"
  hanoi_today_before="$(node -e 'process.stdout.write(new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10))')"
  if ! status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"tvId\":\"${OBJECTIVE_REGISTER_TEMPLATE_VERSION_ID}\",\"periodId\":\"${OBJECTIVE_REGISTER_YEAR_PERIOD_ID}\",\"scenarioId\":\"00000000-0000-4000-8000-000000000601\",\"hvId\":\"00000000-0000-4000-8000-000000000201\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/issuances" 2>"$error_file")"; then
    hanoi_today_after="$(node -e 'process.stdout.write(new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10))')"
    echo '[delivery-test] M6 objective-register issuance could not reach the API' >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  hanoi_today_after="$(node -e 'process.stdout.write(new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10))')"
  if [ "$status" != '201' ]; then
    echo "[delivery-test] M6 objective-register issuance returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  M6_REGISTER_SUBMISSION_ID="$(node - "$hanoi_today_before" "$hanoi_today_after" "$response_file" <<'NODE'
    const fs = require('node:fs');
    const hanoiDates = process.argv.slice(2, 4);
    const response = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
    const issued = response.issued ?? [];
    const unit = response.issued?.find((row) => row.entityId === '00000000-0000-4000-8000-000000000102' && row.kind === 'UNIT');
    function expectedDueAt(hanoiDate) {
      const year = Number(hanoiDate.slice(0, 4));
      const month = Number(hanoiDate.slice(5, 7));
      const quarterEnd = new Date(Date.UTC(year, Math.ceil(month / 3) * 3, 0)).toISOString().slice(0, 10);
      const flooredDate = quarterEnd > '2026-03-31' ? quarterEnd : '2026-03-31';
      const dueDate = flooredDate < '2026-12-31' ? flooredDate : '2026-12-31';
      return `${dueDate}T16:59:59.000Z`;
    }
    const expectedBefore = expectedDueAt(hanoiDates[0]);
    const expectedAfter = expectedDueAt(hanoiDates[1]);
    const receivedDueDates = issued.map((row) => row.dueAt);
    const matchesBefore = issued.length === 5 && issued.every((row) => row.dueAt === expectedBefore);
    const matchesAfter = issued.length === 5 && issued.every((row) => row.dueAt === expectedAfter);
    if (
      !unit?.submissionId
      || issued.length !== 5
      || (response.skipped ?? []).length !== 0
      || (!matchesBefore && !matchesAfter)
    ) {
      console.error(`[delivery-test] M6 register dueAt expected ${expectedBefore} or ${expectedAfter}; received ${JSON.stringify(receivedDueDates)}`);
      process.exit(1);
    }
    process.stdout.write(unit.submissionId);
NODE
  )"

  local register_cells="$TMP_DIR/m6-register-cells.json"
  node - "$M6_REGISTER_SUBMISSION_ID" > "$register_cells" <<'NODE'
const submissionId = process.argv[2];
const rows = [
  ['M6-ALPHA-01', 'DELIVERY', 'L1_ALPHA', 'L2_ALPHA', 'L3_ALPHA', 'M6-TCT-ALPHA', 'MEASURE_ALPHA', 'Delivery alpha', '30'],
  ['M6-BETA-01', 'DELIVERY', 'L1_BETA', 'L2_BETA', 'L3_BETA', null, 'MEASURE_BETA', 'Delivery beta', '80'],
];
const cells = rows.flatMap((row, rowIndex) => row.map((rawValue, columnIndex) => ({
  sheetName: 'REGISTER',
  cellRef: `${String.fromCharCode(66 + columnIndex)}${rowIndex + 2}`,
  rawValue,
  valueType: 'TEXT',
  reason: null,
})));
process.stdout.write(JSON.stringify({ submissionId, cells }));
NODE
  response_file="$TMP_DIR/m6-register-patch.body"
  error_file="$TMP_DIR/m6-register-patch.error"
  if ! status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" --request PATCH \
    --header 'content-type: application/json' --header "Authorization: Bearer ${unit_token}" \
    --data-binary "@$register_cells" --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${M6_REGISTER_SUBMISSION_ID}/cells" 2>"$error_file")"; then
    echo '[delivery-test] M6 objective-register input could not reach the API' >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  [ "$status" = '200' ] || { echo "[delivery-test] M6 objective-register input returned HTTP $status" >&2; cat "$response_file" >&2; return 1; }

  response_file="$TMP_DIR/m6-register-submit.body"
  error_file="$TMP_DIR/m6-register-submit.error"
  if ! status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST --header 'content-type: application/json' --header "Authorization: Bearer ${unit_token}" \
    --data "{\"submissionId\":\"${M6_REGISTER_SUBMISSION_ID}\",\"idempotencyKey\":\"$(new_idempotency_key)\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${M6_REGISTER_SUBMISSION_ID}/submit" 2>"$error_file")"; then
    echo '[delivery-test] M6 objective-register submit could not reach the API' >&2
    return 1
  fi
  [ "$status" = '201' ] || { echo "[delivery-test] M6 objective-register submit returned HTTP $status" >&2; cat "$response_file" >&2; return 1; }
  wait_until_submitted "$unit_token" "$M6_REGISTER_SUBMISSION_ID" unit-a-demo
  if ! status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST --header 'content-type: application/json' --header "Authorization: Bearer ${unit_token}" \
    --data "{\"submissionId\":\"${M6_REGISTER_SUBMISSION_ID}\",\"target\":\"UNDER_REVIEW\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${M6_REGISTER_SUBMISSION_ID}/transition" 2>"$error_file")"; then
    return 1
  fi
  [ "$status" = '201' ] || { echo "[delivery-test] M6 objective-register review returned HTTP $status" >&2; cat "$response_file" >&2; return 1; }
  if ! status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST --header 'content-type: application/json' --header "Authorization: Bearer ${unit_token}" \
    --data "{\"submissionId\":\"${M6_REGISTER_SUBMISSION_ID}\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${M6_REGISTER_SUBMISSION_ID}/approve" 2>"$error_file")"; then
    return 1
  fi
  [ "$status" = '201' ] || { echo "[delivery-test] M6 objective-register approval returned HTTP $status" >&2; cat "$response_file" >&2; return 1; }
  node -e "const r=JSON.parse(require('node:fs').readFileSync('$response_file','utf8')); if (r.submission?.state !== 'APPROVED') process.exit(1);"

  response_file="$TMP_DIR/m6-register-version.body"
  error_file="$TMP_DIR/m6-register-version.error"
  if ! status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST --header 'content-type: application/json' --header "Authorization: Bearer ${parent_token}" \
    --data "{\"sourceVersionId\":\"${OBJECTIVE_REGISTER_TEMPLATE_VERSION_ID}\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/templates/${OBJECTIVE_REGISTER_TEMPLATE_ID}/versions" 2>"$error_file")"; then
    return 1
  fi
  [ "$status" = '201' ] || { echo "[delivery-test] M6 objective-register version creation returned HTTP $status" >&2; cat "$response_file" >&2; return 1; }
  M6_REGISTER_VERSION_DOCUMENT="$TMP_DIR/m6-register-version-document.json"
  M6_REGISTER_TEMPLATE_VERSION_ID="$(node -e "
    const fs=require('node:fs'); const r=JSON.parse(fs.readFileSync('$response_file','utf8'));
    if (r.status !== 'DRAFT' || r.versionNo !== 2 || r.document?.sheets?.[0]?.name !== 'REGISTER') process.exit(1);
    fs.writeFileSync('$M6_REGISTER_VERSION_DOCUMENT', JSON.stringify(r.document)); process.stdout.write(r.tvId);
  ")"
  response_file="$TMP_DIR/m6-register-publish.body"
  error_file="$TMP_DIR/m6-register-publish.error"
  if ! status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST --header 'content-type: application/json' --header "Authorization: Bearer ${parent_token}" \
    --data-binary "@$M6_REGISTER_VERSION_DOCUMENT" --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/template-versions/${M6_REGISTER_TEMPLATE_VERSION_ID}/publish" 2>"$error_file")"; then
    return 1
  fi
  [ "$status" = '200' ] || { echo "[delivery-test] M6 objective-register publish returned HTTP $status" >&2; cat "$response_file" >&2; return 1; }
  node -e "const r=JSON.parse(require('node:fs').readFileSync('$response_file','utf8')); if (r.status !== 'PUBLISHED' || r.bindingCount !== 900) process.exit(1);"
  echo 'M6_DELIVERY_REGISTER_PUBLISH=PASS'

  response_file="$TMP_DIR/m6-register-supplement-issue.body"
  error_file="$TMP_DIR/m6-register-supplement-issue.error"
  if ! status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST --header 'content-type: application/json' --header "Authorization: Bearer ${parent_token}" \
    --data "{\"tvId\":\"${M6_REGISTER_TEMPLATE_VERSION_ID}\",\"periodId\":\"${OBJECTIVE_REGISTER_YEAR_PERIOD_ID}\",\"scenarioId\":\"00000000-0000-4000-8000-000000000601\",\"hvId\":\"00000000-0000-4000-8000-000000000201\",\"entityId\":\"00000000-0000-4000-8000-000000000102\"}" \
    --output "$response_file" --write-out '%{http_code}' "http://${INGRESS_HOST}:${INGRESS_PORT}/api/issuances" 2>"$error_file")"; then
    echo '[delivery-test] M6 objective-register supplement issuance could not reach the API' >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  [ "$status" = '201' ] || { echo "[delivery-test] M6 objective-register supplement issuance returned HTTP $status" >&2; cat "$response_file" >&2; return 1; }
  node -e "const r=JSON.parse(require('node:fs').readFileSync('$response_file','utf8')); if (r.issued?.length !== 1 || r.issued[0]?.kind !== 'UNIT' || r.issued[0]?.entityId !== '00000000-0000-4000-8000-000000000102') process.exit(1);"
  echo 'M6_DELIVERY_REGISTER_SUPPLEMENT_ISSUE=PASS'

  response_file="$TMP_DIR/m6-result-template.body"
  error_file="$TMP_DIR/m6-result-template.error"
  if ! status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST --header 'content-type: application/json' --header "Authorization: Bearer ${parent_token}" \
    --data '{"code":"M6_DELIVERY_RESULT","name":"M6 delivery result"}' \
    --output "$response_file" --write-out '%{http_code}' "http://${INGRESS_HOST}:${INGRESS_PORT}/api/templates" 2>"$error_file")"; then
    return 1
  fi
  [ "$status" = '201' ] || { echo "[delivery-test] M6 result template creation returned HTTP $status" >&2; cat "$response_file" >&2; return 1; }
  M6_RESULT_TEMPLATE_ID="$(node -e "const r=JSON.parse(require('node:fs').readFileSync('$response_file','utf8')); if (r.status !== 'DRAFT') process.exit(1); process.stdout.write(r.templateId);" )"
  M6_RESULT_TEMPLATE_VERSION_ID="$(node -e "const r=JSON.parse(require('node:fs').readFileSync('$response_file','utf8')); process.stdout.write(r.tvId);" )"
  response_file="$TMP_DIR/m6-result-generate.body"
  error_file="$TMP_DIR/m6-result-generate.error"
  if ! status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST --header 'content-type: application/json' --header "Authorization: Bearer ${parent_token}" \
    --data "{\"entityId\":\"00000000-0000-4000-8000-000000000102\",\"quarterPeriodId\":\"${OBJECTIVE_REGISTER_QUARTER_PERIOD_ID}\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/template-versions/${M6_RESULT_TEMPLATE_VERSION_ID}/objective-result" 2>"$error_file")"; then
    return 1
  fi
  [ "$status" = '200' ] || { echo "[delivery-test] M6 objective-result generation returned HTTP $status" >&2; cat "$response_file" >&2; return 1; }
  node -e "const r=JSON.parse(require('node:fs').readFileSync('$response_file','utf8')); if (r.objectiveCount !== 2 || r.bindingCount !== 18 || r.status !== 'PUBLISHED' || r.quarterPeriodId !== '$OBJECTIVE_REGISTER_QUARTER_PERIOD_ID') process.exit(1);"

  # BRIEF-U2: the version just generated is pinned to one unit and one
  # quarter (migration 0033, template_version_issuance_scope). GET /templates
  # must carry that pin — the positive case, alongside prove_template_draft's
  # null case for an unscoped version — or the issue-a-period screen offers
  # 27 units when only one is valid.
  response_file="$TMP_DIR/m6-result-scope.body"
  error_file="$TMP_DIR/m6-result-scope.error"
  if ! status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${parent_token}" \
    --output "$response_file" --write-out '%{http_code}' "http://${INGRESS_HOST}:${INGRESS_PORT}/api/templates" 2>"$error_file")"; then
    echo '[delivery-test] M6 result issuanceScope list request could not reach the API' >&2
    return 1
  fi
  [ "$status" = '200' ] || { echo "[delivery-test] M6 result issuanceScope list returned HTTP $status" >&2; cat "$response_file" >&2; return 1; }
  node -e "
    const r = JSON.parse(require('node:fs').readFileSync('$response_file', 'utf8'));
    const template = r.templates?.find((item) => item.templateId === '$M6_RESULT_TEMPLATE_ID');
    const version = template?.versions?.find((item) => item.tvId === '$M6_RESULT_TEMPLATE_VERSION_ID');
    const scope = version?.issuanceScope;
    if (!scope || scope.entityId !== '00000000-0000-4000-8000-000000000102'
      || scope.periodId !== '$OBJECTIVE_REGISTER_QUARTER_PERIOD_ID') {
      console.error('[delivery-test] M6 generated result version has no matching issuanceScope: '
        + JSON.stringify(scope));
      process.exit(1);
    }
  "
  echo 'M6_DELIVERY_RESULT_ISSUANCE_SCOPE=PASS'

  response_file="$TMP_DIR/m6-result-issue.body"
  error_file="$TMP_DIR/m6-result-issue.error"
  if ! status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST --header 'content-type: application/json' --header "Authorization: Bearer ${parent_token}" \
    --data "{\"tvId\":\"${M6_RESULT_TEMPLATE_VERSION_ID}\",\"periodId\":\"${OBJECTIVE_REGISTER_QUARTER_PERIOD_ID}\",\"scenarioId\":\"00000000-0000-4000-8000-000000000601\",\"hvId\":\"00000000-0000-4000-8000-000000000201\",\"entityId\":\"00000000-0000-4000-8000-000000000102\"}" \
    --output "$response_file" --write-out '%{http_code}' "http://${INGRESS_HOST}:${INGRESS_PORT}/api/issuances" 2>"$error_file")"; then
    return 1
  fi
  [ "$status" = '201' ] || { echo "[delivery-test] M6 result issuance returned HTTP $status" >&2; cat "$response_file" >&2; return 1; }
  M6_RESULT_SUBMISSION_ID="$(node -e "const r=JSON.parse(require('node:fs').readFileSync(0,'utf8')); if (r.issued?.length !== 1 || r.issued[0]?.entityId !== '00000000-0000-4000-8000-000000000102' || r.issued[0]?.kind !== 'UNIT' || r.issued[0]?.dueAt !== '2026-04-30T16:59:59.000Z') process.exit(1); process.stdout.write(r.issued[0].submissionId);" < "$response_file")"
  echo 'M6_DELIVERY_RESULT_GENERATE=PASS'
  echo 'DL1_DELIVERY_RESULT_DUE_AT=PASS'

  local result_cells="$TMP_DIR/m6-result-cells.json"
  node - "$M6_RESULT_SUBMISSION_ID" > "$result_cells" <<'NODE'
const submissionId = process.argv[2];
const cells = [
  ['J3', '10'], ['K3', '20'], ['L3', '30'], ['M3', 'Đạt'], ['N3', 'Đang thực hiện'], ['O3', 'Không đạt'], ['Q3', 'M6 exact alpha explanation'],
  ['J4', '60'], ['K4', '70'], ['L4', '80'], ['M4', 'Chưa đánh giá'], ['N4', 'Chưa đánh giá'], ['O4', null], ['Q4', 'M6 exact beta explanation'],
].map(([cellRef, rawValue]) => ({ sheetName: 'OBJECTIVES', cellRef, rawValue, valueType: 'TEXT', reason: null }));
process.stdout.write(JSON.stringify({ submissionId, cells }));
NODE
  response_file="$TMP_DIR/m6-result-patch.body"
  error_file="$TMP_DIR/m6-result-patch.error"
  if ! status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" --request PATCH \
    --header 'content-type: application/json' --header "Authorization: Bearer ${unit_token}" --data-binary "@$result_cells" \
    --output "$response_file" --write-out '%{http_code}' "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${M6_RESULT_SUBMISSION_ID}/cells" 2>"$error_file")"; then
    return 1
  fi
  [ "$status" = '200' ] || { echo "[delivery-test] M6 result input returned HTTP $status" >&2; cat "$response_file" >&2; return 1; }
  if ! status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" --request POST \
    --header 'content-type: application/json' --header "Authorization: Bearer ${unit_token}" \
    --data "{\"submissionId\":\"${M6_RESULT_SUBMISSION_ID}\",\"idempotencyKey\":\"$(new_idempotency_key)\"}" \
    --output "$response_file" --write-out '%{http_code}' "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${M6_RESULT_SUBMISSION_ID}/submit" 2>"$error_file")"; then
    return 1
  fi
  [ "$status" = '201' ] || { echo "[delivery-test] M6 result submit returned HTTP $status" >&2; cat "$response_file" >&2; return 1; }
  wait_until_submitted "$unit_token" "$M6_RESULT_SUBMISSION_ID" unit-a-demo
  curl --silent --show-error --connect-timeout 2 --max-time 20 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" --request POST \
    --header 'content-type: application/json' --header "Authorization: Bearer ${unit_token}" \
    --data "{\"submissionId\":\"${M6_RESULT_SUBMISSION_ID}\",\"target\":\"UNDER_REVIEW\"}" \
    --output "$response_file" --write-out '%{http_code}' "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${M6_RESULT_SUBMISSION_ID}/transition" >/dev/null
  curl --silent --show-error --connect-timeout 2 --max-time 20 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" --request POST \
    --header 'content-type: application/json' --header "Authorization: Bearer ${unit_token}" \
    --data "{\"submissionId\":\"${M6_RESULT_SUBMISSION_ID}\"}" \
    --output "$response_file" --write-out '%{http_code}' "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${M6_RESULT_SUBMISSION_ID}/approve" >/dev/null
  node -e "const r=JSON.parse(require('node:fs').readFileSync('$response_file','utf8')); if (r.submission?.state !== 'APPROVED') process.exit(1);"

  response_file="$TMP_DIR/m6-objective-report.body"
  error_file="$TMP_DIR/m6-objective-report.error"
  if ! status="$(curl --silent --show-error --connect-timeout 2 --max-time 20 --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${parent_token}" --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/reports/objectives?periodId=${OBJECTIVE_REGISTER_QUARTER_PERIOD_ID}&scenarioId=00000000-0000-4000-8000-000000000601" 2>"$error_file")"; then
    return 1
  fi
  [ "$status" = '200' ] || { echo "[delivery-test] M6 objective report returned HTTP $status" >&2; cat "$response_file" >&2; return 1; }
  node -e "
    const r=JSON.parse(require('node:fs').readFileSync('$response_file','utf8'));
    const a=r.rows?.find((row)=>row.entityCode==='UNIT_A');
    const attention=r.attention ?? [];
    if (a?.objectiveCount !== 2 || r.summary?.objectiveCount !== 2 || r.summary?.linkedObjectiveCount !== 1 || r.summary?.linkedPercent !== 50
      || attention.length !== 2 || !attention.some((row)=>row.quarterResult === '30' && row.statusCode === 'Không đạt' && row.explanation === 'M6 exact alpha explanation')
      || !attention.some((row)=>row.quarterResult === '80' && row.statusCode === 'Chưa đánh giá' && row.explanation === 'M6 exact beta explanation')) process.exit(1);
  "
  echo 'M6_DELIVERY_OBJECTIVE_REPORT=PASS'

  local saved_access_token="$ACCESS_TOKEN"
  ACCESS_TOKEN="$unit_token"
  prove_export XLSX 504b unit-a-demo "$M6_RESULT_SUBMISSION_ID" Q3 'M6 exact alpha explanation'
  ACCESS_TOKEN="$saved_access_token"
  echo 'M6_DELIVERY_TEXT_XLSX=PASS'
}

prove_liquidity_report() {
  local parent_token="$1"
  local response_file="$TMP_DIR/liquidity-report.body"
  local error_file="$TMP_DIR/liquidity-report.error"
  local status=""
  local unit_token=""

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${parent_token}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/reports/liquidity?periodId=${PERIOD_CYCLE_PERIOD_ID}&scenarioId=00000000-0000-4000-8000-000000000601" 2>"$error_file")"; then
    echo "[delivery-test] liquidity report request could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "200" ]; then
    echo "[delivery-test] liquidity report returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$response_file', 'utf8'));
    const unitA = response.rows?.find((row) => row.entityCode === 'UNIT_A');
    const notReported = response.rows?.filter((row) => row.status === 'NOT_REPORTED');
    if (response.periods?.length !== 6 || response.rows?.length !== 4
      || unitA?.status !== 'REPORTED'
      || unitA.values?.some((value) => value.closingBalance === null || value.fundingNeed === null)
      || notReported?.length !== 3
      || notReported.some((row) => row.values.some((value) => value.closingBalance !== null || value.fundingNeed !== null))) process.exit(1);
  "
  echo "[delivery-test] parent liquidity report through ingress: HTTP 200 approved=UNIT_A not-reported=3 periods=6"

  unit_token="$(fetch_token_for_user unit-a-demo)"
  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${unit_token}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/reports/liquidity?periodId=${PERIOD_CYCLE_PERIOD_ID}&scenarioId=00000000-0000-4000-8000-000000000601" 2>"$error_file")"; then
    echo "[delivery-test] unit implicit liquidity report request could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "200" ]; then
    echo "[delivery-test] unit implicit liquidity report returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  # Watched-red condition: the old query returned the tenant-wide total here;
  # this assertion requires one row and a total equal to that row's own need.
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$response_file', 'utf8'));
    const row = response.rows?.[0];
    const total = response.totals?.[0]?.fundingNeed;
    if (response.rows?.length !== 1 || row?.entityCode !== 'UNIT_A' || row?.status !== 'REPORTED'
      || total === null || JSON.stringify(total) !== JSON.stringify(row.values?.[0]?.fundingNeed)) process.exit(1);
  "
  echo "[delivery-test] unit implicit liquidity report scoped: HTTP 200 rows=1 total=own funding need"

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${unit_token}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/reports/liquidity?periodId=${PERIOD_CYCLE_PERIOD_ID}&scenarioId=00000000-0000-4000-8000-000000000601&entityId=00000000-0000-4000-8000-000000000103" 2>"$error_file")"; then
    echo "[delivery-test] unit liquidity report authorization request could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  local error_code="$(node -e "const response=JSON.parse(require('node:fs').readFileSync(0,'utf8')); process.stdout.write(response.error?.code || '');" < "$response_file")"
  if [ "$status" != "403" ] || [ "$error_code" != "UNAUTHORISED" ]; then
    echo "[delivery-test] unit read of a neighbour was allowed: HTTP $status code=$error_code" >&2
    cat "$response_file" >&2
    return 1
  fi
  echo "[delivery-test] unit neighbour liquidity report refused: HTTP 403 code=UNAUTHORISED"
}

prove_d65_child_approval() {
  local parent_token="$1"
  local unit_token="$2"
  local submission_id="$3"
  local username="$4"
  local response_file="$TMP_DIR/d65-child-${submission_id}.body"
  local error_file="$TMP_DIR/d65-child-${submission_id}.error"
  local status=""

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"submissionId\":\"${submission_id}\",\"target\":\"UNDER_REVIEW\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/transition" 2>"$error_file")"; then
    echo "[delivery-test] D65 ${username} review request could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "201" ]; then
    echo "[delivery-test] D65 ${username} review returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_token}" \
    --data "{\"submissionId\":\"${submission_id}\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/approve" 2>"$error_file")"; then
    echo "[delivery-test] D65 ${username} approval request could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "201" ]; then
    echo "[delivery-test] D65 ${username} approval returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$response_file', 'utf8'));
    if (response.submission?.state !== 'APPROVED' || response.event?.toState !== 'APPROVED') process.exit(1);
  "
  echo "[delivery-test] D65 ${username} approved through ingress: HTTP 201 state=APPROVED"
}

prove_d65_consolidation() {
  local parent_token="$1"
  local unit_a_token="$2"
  local unit_b_token="$3"
  local unit_c_token="$4"
  local unit_a_submission_id="$5"
  local unit_b_submission_id="$6"
  local unit_c_submission_id="$7"
  local consolidated_submission_id="$8"
  local response_file="$TMP_DIR/d65-consolidation.body"
  local error_file="$TMP_DIR/d65-consolidation.error"
  local status=""
  local patch_payload=""
  F61_D65_CONSOLIDATED_SUBMISSION_ID="$consolidated_submission_id"
  F61_D65_UNIT_A_SUBMISSION_ID="$unit_a_submission_id"
  F61_D65_UNIT_B_SUBMISSION_ID="$unit_b_submission_id"
  F61_D65_UNIT_C_SUBMISSION_ID="$unit_c_submission_id"

  # UNIT_A is approved by the existing period cycle. B is already SUBMITTED
  # after its forced-queue proof; approve it before the deliberate 2/3 gate.
  prove_d65_child_approval "$parent_token" "$unit_b_token" "$unit_b_submission_id" unit-b-demo

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"submissionId\":\"${consolidated_submission_id}\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${consolidated_submission_id}/consolidation/refresh" 2>"$error_file")"; then
    echo "[delivery-test] D65 partial consolidation refresh could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "201" ]; then
    echo "[delivery-test] D65 partial consolidation refresh returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$response_file', 'utf8'));
    const state = response.consolidation;
    if (state?.readiness !== 'WAITING_FOR_UNIT_APPROVALS'
      || state.eligibleCount !== 3 || state.approvedCount !== 2 || state.pinnedCount !== 2
      || state.included?.length !== 2 || state.missing?.length !== 1) process.exit(1);
  "
  echo "[delivery-test] D65 partial refresh through ingress: HTTP 201 readiness=WAITING_FOR_UNIT_APPROVALS 2/3 pinned=2"

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"submissionId\":\"${consolidated_submission_id}\",\"idempotencyKey\":\"$(new_idempotency_key)\",\"comment\":\"D65 partial consolidation must wait for the last unit.\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${consolidated_submission_id}/submit" 2>"$error_file")"; then
    echo "[delivery-test] D65 partial consolidation submit could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  local partial_code="$(node -e "const response=JSON.parse(require('node:fs').readFileSync(0,'utf8')); process.stdout.write(response.error?.code || '');" < "$response_file")"
  if [ "$status" != "409" ] || [ "$partial_code" != "CONSOLIDATION_NOT_READY" ]; then
    echo "[delivery-test] D65 partial submit was not refused: HTTP $status code=$partial_code" >&2
    cat "$response_file" >&2
    return 1
  fi
  echo "[delivery-test] D65 partial submit through ingress: HTTP 409 code=CONSOLIDATION_NOT_READY"

  unit_c_token="$(fetch_token_for_user unit-c-demo)"
  patch_payload="$(build_six_month_input_payload \
    "$unit_c_submission_id" \
    '400,410,420,430,440,450' \
    '0,0,0,0,0,0' \
    '0,0,0,0,0,0')"
  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request PATCH \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_c_token}" \
    --data "$patch_payload" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${unit_c_submission_id}/cells" 2>"$error_file")"; then
    echo "[delivery-test] D65 unit C patch could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "200" ]; then
    echo "[delivery-test] D65 unit C patch returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_c_token}" \
    --data "{\"submissionId\":\"${unit_c_submission_id}\",\"idempotencyKey\":\"$(new_idempotency_key)\",\"comment\":\"D65 unit C has completed its distinct witness.\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${unit_c_submission_id}/submit" 2>"$error_file")"; then
    echo "[delivery-test] D65 unit C submit could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "201" ]; then
    echo "[delivery-test] D65 unit C submit returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  wait_until_submitted "$unit_c_token" "$unit_c_submission_id" unit-c-demo || return 1
  prove_d65_child_approval "$parent_token" "$unit_c_token" "$unit_c_submission_id" unit-c-demo

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"submissionId\":\"${consolidated_submission_id}\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${consolidated_submission_id}/consolidation/refresh" 2>"$error_file")"; then
    echo "[delivery-test] D65 full consolidation refresh could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "201" ]; then
    echo "[delivery-test] D65 full consolidation refresh returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$response_file', 'utf8'));
    const state = response.consolidation;
    const ids = new Set(state?.included?.map((child) => child.childSubmissionId));
    if (state?.readiness !== 'READY' || state.eligibleCount !== 3 || state.approvedCount !== 3
      || state.pinnedCount !== 3 || ids.size !== 3
      || !ids.has('$unit_a_submission_id') || !ids.has('$unit_b_submission_id') || !ids.has('$unit_c_submission_id')
      || state.missing?.length !== 0) process.exit(1);
  "
  echo "[delivery-test] D65 full refresh through ingress: HTTP 201 readiness=READY exact pins=A/B/C"

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"submissionId\":\"${consolidated_submission_id}\",\"idempotencyKey\":\"$(new_idempotency_key)\",\"comment\":\"D65 consolidated witness is ready.\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${consolidated_submission_id}/submit" 2>"$error_file")"; then
    echo "[delivery-test] D65 consolidated submit could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "201" ]; then
    echo "[delivery-test] D65 consolidated submit returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "const response=JSON.parse(require('node:fs').readFileSync('$response_file','utf8')); if (!['PROCESSING','SUBMITTED'].includes(response.submission?.state)) process.exit(1);"
  wait_until_submitted "$parent_token" "$consolidated_submission_id" parent-demo || return 1
  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"submissionId\":\"${consolidated_submission_id}\",\"target\":\"UNDER_REVIEW\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${consolidated_submission_id}/transition" 2>"$error_file")"; then
    echo "[delivery-test] D65 consolidated review request could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "201" ]; then
    echo "[delivery-test] D65 consolidated review returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"submissionId\":\"${consolidated_submission_id}\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${consolidated_submission_id}/approve" 2>"$error_file")"; then
    echo "[delivery-test] D65 consolidated approval request could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "201" ]; then
    echo "[delivery-test] D65 consolidated approval returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "const response=JSON.parse(require('node:fs').readFileSync('$response_file','utf8')); if (response.submission?.state !== 'APPROVED') process.exit(1);"

  f61_prove_d65_detail "$parent_token" "$consolidated_submission_id" \
    'D65 consolidated submit/review/approval through ingress'
}

prove_f63_submit_contended() {
  local unit_token="$1"
  local submission_id="$2"
  local event_id="$(new_idempotency_key)"
  local holder_fifo="$TMP_DIR/f63-holder.fifo"
  local holder_output="$TMP_DIR/f63-holder.output"
  local holder_error="$TMP_DIR/f63-holder.error"
  local winner_response="$TMP_DIR/f63-winner.body"
  local winner_error="$TMP_DIR/f63-winner.error"
  local winner_status_file="$TMP_DIR/f63-winner.status"
  local loser_response="$TMP_DIR/f63-loser.body"
  local loser_error="$TMP_DIR/f63-loser.error"
  local loser_status_file="$TMP_DIR/f63-loser.status"
  local winner_pid=''
  local loser_pid=''
  local holder_ready=0
  local wait_observed=0
  local wait_receipt=''
  local winner_status=''
  local loser_status=''
  local event_count=''
  local wait_query="SELECT count(*)::text, coalesce(max(wait_event_type), ''), coalesce(max(wait_event), '')
      FROM pg_stat_activity
     WHERE datname = current_database()
       AND usename = 'tide_runtime'
       AND state = 'active'
       AND wait_event_type = 'Lock'
       AND query ILIKE '%INSERT INTO submission_event%'
       AND query ILIKE '%ON CONFLICT (event_id)%';"

  F63_HOLDER_FD_OPEN=0
  F63_HOLDER_PID=''
  rm -f "$holder_fifo" "$holder_output" "$holder_error" \
    "$winner_response" "$winner_error" "$winner_status_file" \
    "$loser_response" "$loser_error" "$loser_status_file"

  if ! upgrade_submit_timeout 15000 1; then
    echo '[delivery-test] F63 could not apply submit settings 15000 1' >&2
    return 1
  fi
  f63_assert_submit_settings 15000 1

  if ! mkfifo "$holder_fifo"; then
    echo '[delivery-test] F63 could not create the holder FIFO' >&2
    return 1
  fi
  (
    exec 8>&-
    kubectl exec -i --namespace "$NAMESPACE" deployment/postgresql -- \
      env PGPASSWORD=tide_dev_password psql --host=127.0.0.1 --username=tide --dbname=tide \
        --set=ON_ERROR_STOP=1 --tuples-only --no-align --pset=pager=off \
        < "$holder_fifo" > "$holder_output" 2> "$holder_error"
  ) &
  F63_HOLDER_PID="$!"
  if ! exec 8> "$holder_fifo"; then
    echo '[delivery-test] F63 could not open the holder FIFO writer' >&2
    f63_release_holder
    return 1
  fi
  F63_HOLDER_FD_OPEN=1
  printf "BEGIN;\nINSERT INTO submission_event (event_id, submission_id, tenant_id, from_state, to_state, actor, comment) VALUES ('%s'::uuid, '%s'::uuid, '%s'::uuid, 'DRAFT', 'PROCESSING', 'f63-holder', NULL);\nSELECT 'F63_HOLDER_INSERTED';\n" \
    "$event_id" "$submission_id" "$F35_DELIVERY_TENANT_ID" >&8
  for _ in $(seq 1 200); do
    if grep -Fq 'F63_HOLDER_INSERTED' "$holder_output" 2>/dev/null; then
      holder_ready=1
      break
    fi
    if ! kill -0 "$F63_HOLDER_PID" 2>/dev/null; then
      echo '[delivery-test] F63 holder psql exited before the insert marker' >&2
      sed -n '1,8p' "$holder_error" >&2 || true
      f63_release_holder
      return 1
    fi
    sleep 0.05
  done
  if [ "$holder_ready" -ne 1 ]; then
    echo '[delivery-test] F63 holder did not prove its insert before the winner started' >&2
    f63_release_holder
    return 1
  fi
  echo '[delivery-test] F63 holder insert completed before winner started'

  curl --silent --show-error --connect-timeout 2 --max-time 60 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_token}" \
    --data "{\"submissionId\":\"${submission_id}\",\"idempotencyKey\":\"${event_id}\",\"comment\":\"F63 delivery contention witness.\"}" \
    --output "$winner_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/submit" 8>&- \
    > "$winner_status_file" 2> "$winner_error" &
  winner_pid="$!"

  for _ in $(seq 1 120); do
    wait_receipt="$(kubectl exec --namespace "$NAMESPACE" --request-timeout=15s deployment/postgresql -- \
      env PGPASSWORD=tide_dev_password PGOPTIONS='-c statement_timeout=1000' \
        psql --host=127.0.0.1 --username=tide --dbname=tide --tuples-only --no-align \
          --field-separator='|' --pset=pager=off --command="$wait_query" 2>/dev/null \
      | sed -n '1p' | tr -d '[:space:]' || true)"
    if [[ "$wait_receipt" == 1\|Lock\|* ]]; then
      wait_observed=1
      echo "[delivery-test] F63_DELIVERY_WAIT_OBSERVED=YES pg_stat_activity=${wait_receipt}"
      break
    fi
    if ! kill -0 "$winner_pid" 2>/dev/null; then
      echo '[delivery-test] F63 winner exited before its event insert wait was observed' >&2
      sed -n '1,8p' "$winner_error" >&2 || true
      f63_release_holder
      wait "$winner_pid" >/dev/null 2>&1 || true
      return 1
    fi
    sleep 0.25
  done
  if [ "$wait_observed" -ne 1 ]; then
    echo "[delivery-test] F63 did not observe the winner waiting in pg_stat_activity; last=${wait_receipt}" >&2
    f63_release_holder
    wait "$winner_pid" >/dev/null 2>&1 || true
    return 1
  fi

  curl --silent --show-error --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_token}" \
    --data "{\"submissionId\":\"${submission_id}\",\"idempotencyKey\":\"${event_id}\",\"comment\":\"F63 delivery contention witness.\"}" \
    --output "$loser_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/submit" 8>&- \
    > "$loser_status_file" 2> "$loser_error" &
  loser_pid="$!"
  if wait "$loser_pid"; then
    :
  else
    echo '[delivery-test] F63 loser request could not complete' >&2
    sed -n '1,8p' "$loser_error" >&2 || true
    f63_release_holder
    wait "$winner_pid" >/dev/null 2>&1 || true
    return 1
  fi
  loser_status="$(tr -d '[:space:]' < "$loser_status_file")"
  if [ "$loser_status" != '503' ] || ! f63_assert_submit_contended_response "$loser_status" "$loser_response"; then
    echo "[delivery-test] F63 loser response was not HTTP 503/SUBMIT_CONTENDED: HTTP ${loser_status}" >&2
    cat "$loser_response" >&2 || true
    f63_release_holder
    wait "$winner_pid" >/dev/null 2>&1 || true
    return 1
  fi
  echo "[delivery-test] F63 loser through ingress: HTTP 503 code=SUBMIT_CONTENDED body=$(tr -d '\n' < "$loser_response")"

  f63_release_holder
  if wait "$winner_pid"; then
    :
  else
    echo '[delivery-test] F63 winner request failed after holder rollback' >&2
    sed -n '1,8p' "$winner_error" >&2 || true
    return 1
  fi
  winner_status="$(tr -d '[:space:]' < "$winner_status_file")"
  if [ "$winner_status" != '201' ]; then
    echo "[delivery-test] F63 winner did not succeed after holder rollback: HTTP ${winner_status}" >&2
    cat "$winner_response" >&2 || true
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$winner_response', 'utf8'));
    if (!['PROCESSING', 'SUBMITTED'].includes(response.submission?.state)
      || (response.event?.submissionId !== undefined && response.event.submissionId !== '$submission_id')) process.exit(1);
  "
  echo "[delivery-test] F63 winner through ingress: HTTP 201 body=$(tr -d '\n' < "$winner_response")"
  event_count="$(kubectl exec --namespace "$NAMESPACE" deployment/postgresql -- \
    env PGPASSWORD=tide_dev_password PGOPTIONS='-c statement_timeout=1000' \
      psql --host=127.0.0.1 --username=tide --dbname=tide --tuples-only --no-align --pset=pager=off \
        --command="SELECT count(*) FROM submission_event WHERE event_id = '${event_id}'::uuid AND submission_id = '${submission_id}'::uuid AND tenant_id = '${F35_DELIVERY_TENANT_ID}'::uuid AND from_state = 'DRAFT' AND to_state = 'PROCESSING' AND actor = '00000000-0000-4000-8000-000000000952' AND comment = 'F63 delivery contention witness.';" \
    | sed -n '1p' | tr -d '[:space:]')"
  if [ "$event_count" != '1' ]; then
    echo "[delivery-test] F63 winner event identity count was ${event_count}, expected 1" >&2
    return 1
  fi
  echo '[delivery-test] F63 winner after holder rollback: HTTP 201 matching event count=1'
  wait_until_submitted "$unit_token" "$submission_id" unit-a-demo || return 1
  echo '[delivery-test] F63 winner processing cleaned up through ingress: state=SUBMITTED'

  if ! upgrade_submit_timeout 15000 4; then
    echo '[delivery-test] F63 could not restore submit settings 15000 4' >&2
    return 1
  fi
  f63_assert_submit_settings 15000 4
  echo '[delivery-test] F63 submit settings restored: timeout=15000 maxConcurrentRecalculations=4'
}

prove_period_cycle() {
  local parent_token="$1"
  local unit_a_token=""
  local unit_b_token=""
  local issue_response="$TMP_DIR/period-cycle-issue.body"
  local issue_error="$TMP_DIR/period-cycle-issue.error"
  local issue_status=""
  local unit_a_submission_id=""
  local progress_response="$TMP_DIR/period-cycle-progress.body"
  local progress_error="$TMP_DIR/period-cycle-progress.error"
  local progress_status=""
  local action_response="$TMP_DIR/period-cycle-action.body"
  local action_error="$TMP_DIR/period-cycle-action.error"
  local action_status=""
  local detail_response="$TMP_DIR/period-cycle-parent-detail.body"
  local detail_error="$TMP_DIR/period-cycle-parent-detail.error"
  local detail_status=""
  local patch_status=""
  local patch_payload=""
  local unit_b_submission_id=""
  local unit_c_submission_id=""
  local consolidated_submission_id=""

  # Use six short, deterministic MONTH periods so this proof exercises both
  # issuance and future-offset owners without colliding with the seeded month
  # starts. The dates are all covered by working_calendar, and the first
  # period follows the seeded June 1 period for its carry-forward read.
  kubectl exec --namespace "$NAMESPACE" deployment/postgresql -- \
    env PGPASSWORD=tide_dev_password psql --host=127.0.0.1 --username=tide --dbname=tide \
      --command="
        INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id)
        VALUES
          ('${PERIOD_CYCLE_PERIOD_ID}'::uuid, '00000000-0000-4000-8000-000000000001'::uuid, 'MONTH', 'DELIVERY_CYCLE_0', DATE '2026-06-02', DATE '2026-06-02', 2026, NULL),
          ('00000000-0000-4000-8000-00000000210b'::uuid, '00000000-0000-4000-8000-000000000001'::uuid, 'MONTH', 'DELIVERY_CYCLE_1', DATE '2026-06-03', DATE '2026-06-03', 2026, NULL),
          ('00000000-0000-4000-8000-00000000210c'::uuid, '00000000-0000-4000-8000-000000000001'::uuid, 'MONTH', 'DELIVERY_CYCLE_2', DATE '2026-06-04', DATE '2026-06-04', 2026, NULL),
          ('00000000-0000-4000-8000-00000000210d'::uuid, '00000000-0000-4000-8000-000000000001'::uuid, 'MONTH', 'DELIVERY_CYCLE_3', DATE '2026-06-05', DATE '2026-06-05', 2026, NULL),
          ('00000000-0000-4000-8000-00000000210e'::uuid, '00000000-0000-4000-8000-000000000001'::uuid, 'MONTH', 'DELIVERY_CYCLE_4', DATE '2026-06-06', DATE '2026-06-06', 2026, NULL),
          ('00000000-0000-4000-8000-00000000210f'::uuid, '00000000-0000-4000-8000-000000000001'::uuid, 'MONTH', 'DELIVERY_CYCLE_5', DATE '2026-06-07', DATE '2026-06-07', 2026, NULL)
        ON CONFLICT DO NOTHING;
        INSERT INTO fact_value (
          fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
          dim_tuple_id, fiscal_year, source_type, component_key, value_num,
          currency_code, valid_from, created_by, submission_id, snapshot_id, reason
        ) VALUES
          (gen_random_uuid(), '00000000-0000-4000-8000-000000000001'::uuid, '00000000-0000-4000-8000-000000000102'::uuid, '${PERIOD_CYCLE_PERIOD_ID}'::uuid, '00000000-0000-4000-8000-000000000501'::uuid, '00000000-0000-4000-8000-000000000601'::uuid, '00000000-0000-4000-8000-000000000701'::uuid, 2026, 'INPUT', 'opening-balance', 100, 'VND', TIMESTAMPTZ '2026-06-02 08:00:00+00', 'delivery-fixture', NULL, NULL, NULL),
          (gen_random_uuid(), '00000000-0000-4000-8000-000000000001'::uuid, '00000000-0000-4000-8000-000000000102'::uuid, '${PERIOD_CYCLE_PERIOD_ID}'::uuid, '00000000-0000-4000-8000-000000000502'::uuid, '00000000-0000-4000-8000-000000000601'::uuid, '00000000-0000-4000-8000-000000000701'::uuid, 2026, 'INPUT', 'receipts', 20, 'VND', TIMESTAMPTZ '2026-06-02 08:00:00+00', 'delivery-fixture', NULL, NULL, NULL),
          (gen_random_uuid(), '00000000-0000-4000-8000-000000000001'::uuid, '00000000-0000-4000-8000-000000000102'::uuid, '${PERIOD_CYCLE_PERIOD_ID}'::uuid, '00000000-0000-4000-8000-000000000504'::uuid, '00000000-0000-4000-8000-000000000601'::uuid, '00000000-0000-4000-8000-000000000701'::uuid, 2026, 'DERIVED', 'net-movement', 20, 'VND', TIMESTAMPTZ '2026-06-02 08:00:00+00', 'delivery-fixture', NULL, NULL, NULL),
          (gen_random_uuid(), '00000000-0000-4000-8000-000000000001'::uuid, '00000000-0000-4000-8000-000000000101'::uuid, '${PERIOD_CYCLE_PERIOD_ID}'::uuid, '00000000-0000-4000-8000-000000000504'::uuid, '00000000-0000-4000-8000-000000000601'::uuid, '00000000-0000-4000-8000-000000000701'::uuid, 2026, 'DERIVED', 'net-movement', 0, 'VND', TIMESTAMPTZ '2026-06-02 08:00:00+00', 'delivery-fixture', NULL, NULL, NULL),
          (gen_random_uuid(), '00000000-0000-4000-8000-000000000001'::uuid, '00000000-0000-4000-8000-000000000102'::uuid, '00000000-0000-4000-8000-000000000326'::uuid, '00000000-0000-4000-8000-000000000505'::uuid, '00000000-0000-4000-8000-000000000601'::uuid, '00000000-0000-4000-8000-000000000701'::uuid, 2026, 'DERIVED', 'closing-balance', 100, 'VND', TIMESTAMPTZ '2026-06-01 08:00:00+00', 'delivery-fixture', NULL, NULL, NULL)
        ON CONFLICT DO NOTHING;
        INSERT INTO fact_value (
          fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
          dim_tuple_id, fiscal_year, source_type, component_key, value_num,
          currency_code, valid_from, created_by, submission_id, snapshot_id, reason
        )
        SELECT gen_random_uuid(),
               '00000000-0000-4000-8000-000000000001'::uuid,
               '00000000-0000-4000-8000-000000000102'::uuid,
               source.period_id,
               source.indicator_id,
               '00000000-0000-4000-8000-000000000601'::uuid,
               '00000000-0000-4000-8000-000000000701'::uuid,
               2026, 'DERIVED', source.component_key, source.value_num, 'VND',
               TIMESTAMPTZ '2026-06-02 08:00:00+00', 'delivery-fixture', NULL, NULL,
               'Delivery fixture locked source.'
        FROM (VALUES
          ('${PERIOD_CYCLE_PERIOD_ID}'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 100::numeric),
          ('00000000-0000-4000-8000-00000000210b'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 110::numeric),
          ('00000000-0000-4000-8000-00000000210c'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 120::numeric),
          ('00000000-0000-4000-8000-00000000210d'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 130::numeric),
          ('00000000-0000-4000-8000-00000000210e'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 140::numeric),
          ('00000000-0000-4000-8000-00000000210f'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 150::numeric),
          ('${PERIOD_CYCLE_PERIOD_ID}'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 1000::numeric),
          ('00000000-0000-4000-8000-00000000210b'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 1010::numeric),
          ('00000000-0000-4000-8000-00000000210c'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 1020::numeric),
          ('00000000-0000-4000-8000-00000000210d'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 1030::numeric),
          ('00000000-0000-4000-8000-00000000210e'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 1040::numeric),
          ('00000000-0000-4000-8000-00000000210f'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 1050::numeric)
       ) AS source(period_id, indicator_id, component_key, value_num)
       ON CONFLICT DO NOTHING;
        INSERT INTO fact_value (
          fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
          dim_tuple_id, fiscal_year, source_type, component_key, value_num,
          currency_code, valid_from, created_by, submission_id, snapshot_id, reason
        )
        SELECT gen_random_uuid(),
               '00000000-0000-4000-8000-000000000001'::uuid,
               source.entity_id,
               source.period_id,
               source.indicator_id,
               '00000000-0000-4000-8000-000000000601'::uuid,
               '00000000-0000-4000-8000-000000000701'::uuid,
               2026, 'DERIVED', source.component_key, source.value_num, 'VND',
               TIMESTAMPTZ '2026-06-02 08:00:00+00',
               'delivery-fixture', NULL, NULL, 'Delivery fixture locked source.'
        FROM (VALUES
          ('00000000-0000-4000-8000-000000000103'::uuid, '${PERIOD_CYCLE_PERIOD_ID}'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 200::numeric),
          ('00000000-0000-4000-8000-000000000103'::uuid, '00000000-0000-4000-8000-00000000210b'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 210::numeric),
          ('00000000-0000-4000-8000-000000000103'::uuid, '00000000-0000-4000-8000-00000000210c'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 220::numeric),
          ('00000000-0000-4000-8000-000000000103'::uuid, '00000000-0000-4000-8000-00000000210d'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 230::numeric),
          ('00000000-0000-4000-8000-000000000103'::uuid, '00000000-0000-4000-8000-00000000210e'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 240::numeric),
          ('00000000-0000-4000-8000-000000000103'::uuid, '00000000-0000-4000-8000-00000000210f'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 250::numeric),
          ('00000000-0000-4000-8000-000000000103'::uuid, '${PERIOD_CYCLE_PERIOD_ID}'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 2000::numeric),
          ('00000000-0000-4000-8000-000000000103'::uuid, '00000000-0000-4000-8000-00000000210b'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 2010::numeric),
          ('00000000-0000-4000-8000-000000000103'::uuid, '00000000-0000-4000-8000-00000000210c'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 2020::numeric),
          ('00000000-0000-4000-8000-000000000103'::uuid, '00000000-0000-4000-8000-00000000210d'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 2030::numeric),
          ('00000000-0000-4000-8000-000000000103'::uuid, '00000000-0000-4000-8000-00000000210e'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 2040::numeric),
          ('00000000-0000-4000-8000-000000000103'::uuid, '00000000-0000-4000-8000-00000000210f'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 2050::numeric),
          ('00000000-0000-4000-8000-000000000104'::uuid, '${PERIOD_CYCLE_PERIOD_ID}'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 300::numeric),
          ('00000000-0000-4000-8000-000000000104'::uuid, '00000000-0000-4000-8000-00000000210b'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 310::numeric),
          ('00000000-0000-4000-8000-000000000104'::uuid, '00000000-0000-4000-8000-00000000210c'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 320::numeric),
          ('00000000-0000-4000-8000-000000000104'::uuid, '00000000-0000-4000-8000-00000000210d'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 330::numeric),
          ('00000000-0000-4000-8000-000000000104'::uuid, '00000000-0000-4000-8000-00000000210e'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 340::numeric),
          ('00000000-0000-4000-8000-000000000104'::uuid, '00000000-0000-4000-8000-00000000210f'::uuid, '00000000-0000-4000-8000-000000000515'::uuid, 'loan-principal', 350::numeric),
          ('00000000-0000-4000-8000-000000000104'::uuid, '${PERIOD_CYCLE_PERIOD_ID}'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 3000::numeric),
          ('00000000-0000-4000-8000-000000000104'::uuid, '00000000-0000-4000-8000-00000000210b'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 3010::numeric),
          ('00000000-0000-4000-8000-000000000104'::uuid, '00000000-0000-4000-8000-00000000210c'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 3020::numeric),
          ('00000000-0000-4000-8000-000000000104'::uuid, '00000000-0000-4000-8000-00000000210d'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 3030::numeric),
          ('00000000-0000-4000-8000-000000000104'::uuid, '00000000-0000-4000-8000-00000000210e'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 3040::numeric),
          ('00000000-0000-4000-8000-000000000104'::uuid, '00000000-0000-4000-8000-00000000210f'::uuid, '00000000-0000-4000-8000-000000000517'::uuid, 'min-buffer', 3050::numeric)
        ) AS source(entity_id, period_id, indicator_id, component_key, value_num)
        ON CONFLICT DO NOTHING;
     "

  if ! issue_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"tvId\":\"${DEMO_TEMPLATE_VERSION_ID}\",\"periodId\":\"${PERIOD_CYCLE_PERIOD_ID}\",\"scenarioId\":\"00000000-0000-4000-8000-000000000601\",\"hvId\":\"00000000-0000-4000-8000-000000000201\"}" \
    --output "$issue_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/issuances" 2>"$issue_error")"; then
    echo "[delivery-test] period issuance request could not reach the API" >&2
    sed -n '1,4p' "$issue_error" >&2 || true
    return 1
  fi
  if [ "$issue_status" != "201" ]; then
    echo "[delivery-test] period issuance returned HTTP $issue_status" >&2
    cat "$issue_response" >&2
    return 1
  fi
  unit_a_submission_id="$(node -e "
    const response = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    if (response.issued?.length !== 5 || response.skipped?.length !== 0) process.exit(1);
    const unit = response.issued.find((row) => row.entityId === '00000000-0000-4000-8000-000000000102' && row.kind === 'UNIT');
    if (!unit?.submissionId) process.exit(1);
    process.stdout.write(unit.submissionId);
  " < "$issue_response")"
  unit_b_submission_id="$(node -e "
    const response = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    const unit = response.issued?.find((row) => row.entityId === '00000000-0000-4000-8000-000000000103' && row.kind === 'UNIT');
    if (!unit?.submissionId) process.exit(1);
    process.stdout.write(unit.submissionId);
  " < "$issue_response")"
  unit_c_submission_id="$(node -e "
    const response = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    const unit = response.issued?.find((row) => row.entityId === '00000000-0000-4000-8000-000000000104' && row.kind === 'UNIT');
    if (!unit?.submissionId) process.exit(1);
    process.stdout.write(unit.submissionId);
  " < "$issue_response")"
  consolidated_submission_id="$(node -e "
    const response = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    const consolidated = response.issued?.find((row) => row.entityId === '00000000-0000-4000-8000-000000000101' && row.kind === 'CONSOLIDATED');
    if (!consolidated?.submissionId) process.exit(1);
    process.stdout.write(consolidated.submissionId);
  " < "$issue_response")"
  echo "[delivery-test] period issued through ingress: HTTP 201 submissions=5 unitA=${unit_a_submission_id}"

  if ! progress_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${parent_token}" \
    --output "$progress_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/issuances/progress?periodId=${PERIOD_CYCLE_PERIOD_ID}&scenarioId=00000000-0000-4000-8000-000000000601" 2>"$progress_error")"; then
    echo "[delivery-test] period progress request could not reach the API" >&2
    sed -n '1,4p' "$progress_error" >&2 || true
    return 1
  fi
  if [ "$progress_status" != "200" ]; then
    echo "[delivery-test] period progress returned HTTP $progress_status" >&2
    cat "$progress_response" >&2
    return 1
  fi
  # The summary must cover every submission state, including the ones at zero —
  # a state missing from it disappears from the parent's board without any row
  # changing. Enumerate the states from the source the image was built from
  # rather than counting them here: this assertion was written as `!== 6` and
  # D1's PROCESSING made it red for the one reason that is not a defect.
  node -e "
    const source = require('node:fs').readFileSync('$REPOSITORY_ROOT/packages/shared/src/submission.ts', 'utf8');
    const literal = /export const submissionStates = \[([^\]]*)\] as const;/.exec(source);
    if (!literal) process.exit(1);
    const states = [...literal[1].matchAll(/'([A-Z_]+)'/g)].map((match) => match[1]);
    if (states.length < 2) process.exit(1);
    const response = JSON.parse(require('node:fs').readFileSync('$progress_response', 'utf8'));
    const unit = response.items?.find((row) => row.entityCode === 'UNIT_A' && row.kind === 'UNIT');
    if (!unit || typeof unit.dueAt !== 'string') process.exit(1);
    const summarised = (response.summary ?? []).map((row) => row.state).sort();
    if (summarised.join(',') !== [...states].sort().join(',')) process.exit(1);
  "
  echo "[delivery-test] period progress through ingress: HTTP 200 unit=UNIT_A dueAt present, summary covers every state"

  unit_a_token="$(fetch_token_for_user unit-a-demo)"
  unit_b_token="$(fetch_token_for_user unit-b-demo)"
  patch_payload="$(build_six_month_input_payload \
    "$unit_a_submission_id" \
    '100,110,120,130,140,150' \
    '0,0,0,0,0,0' \
    '0,0,0,0,0,0')"
  if ! patch_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request PATCH \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_a_token}" \
    --data "$patch_payload" \
    --output "$action_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${unit_a_submission_id}/cells" 2>"$action_error")"; then
    echo "[delivery-test] adjustment patch request could not reach the API" >&2
    sed -n '1,4p' "$action_error" >&2 || true
    return 1
  fi
  if [ "$patch_status" != "200" ]; then
    echo "[delivery-test] adjustment patch returned HTTP $patch_status" >&2
    cat "$action_response" >&2
    return 1
  fi
  echo "[delivery-test] adjustment input through ingress: HTTP 200"
  # F63's contention leg performs this submission's ONLY submit through
  # ingress, and it polls to SUBMITTED exactly as the loop's submit arm did
  # before. Deleting it silently removes the submit proof from this leg, not
  # just the contention proof.
  prove_f63_submit_contended "$unit_a_token" "$unit_a_submission_id"
  for transition in under-review; do
    local transition_target="SUBMITTED"
    local transition_path="submit"
    local transition_token="$unit_a_token"
    local expected_status="201"
    local transition_body="{\"submissionId\":\"${unit_a_submission_id}\",\"idempotencyKey\":\"$(new_idempotency_key)\",\"comment\":\"Delivery fixture giải trình các kỳ dưới định mức.\"}"
    if [ "$transition" = "under-review" ]; then
      transition_target="UNDER_REVIEW"
      transition_path="transition"
      transition_token="$parent_token"
      transition_body="{\"submissionId\":\"${unit_a_submission_id}\",\"target\":\"${transition_target}\"}"
    fi
    if ! action_status="$(curl --silent --show-error \
      --connect-timeout 2 --max-time 20 \
      --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
      --request POST \
      --header 'content-type: application/json' \
      --header "Authorization: Bearer ${transition_token}" \
      --data "$transition_body" \
      --output "$action_response" --write-out '%{http_code}' \
      "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${unit_a_submission_id}/${transition_path}" 2>"$action_error")"; then
      echo "[delivery-test] ${transition} request could not reach the API" >&2
      sed -n '1,4p' "$action_error" >&2 || true
      return 1
    fi
    if [ "$action_status" != "$expected_status" ]; then
      echo "[delivery-test] ${transition} returned HTTP $action_status" >&2
      cat "$action_response" >&2
      return 1
    fi
    echo "[delivery-test] ${transition} through ingress: HTTP ${action_status}"
  done

  if ! detail_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${parent_token}" \
    --output "$detail_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${unit_a_submission_id}" 2>"$detail_error")"; then
    echo "[delivery-test] parent review detail request could not reach the API" >&2
    sed -n '1,4p' "$detail_error" >&2 || true
    return 1
  fi
  if [ "$detail_status" != "200" ]; then
    echo "[delivery-test] parent review detail returned HTTP $detail_status" >&2
    cat "$detail_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$detail_response', 'utf8'));
    if (response.submission?.state !== 'UNDER_REVIEW'
      || response.canEditCells !== false
      || JSON.stringify(response.legalNextStates) !== JSON.stringify(['RETURNED'])) process.exit(1);
  "
  echo "[delivery-test] parent review contract through ingress: state=UNDER_REVIEW canEditCells=false next=RETURNED"

  if ! action_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"submissionId\":\"${unit_a_submission_id}\",\"target\":\"RETURNED\",\"comment\":\"Bổ sung căn cứ cho dòng thu tháng đầu kỳ.\"}" \
    --output "$action_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${unit_a_submission_id}/transition" 2>"$action_error")"; then
    echo "[delivery-test] parent return request could not reach the API" >&2
    sed -n '1,4p' "$action_error" >&2 || true
    return 1
  fi
  if [ "$action_status" != "201" ]; then
    echo "[delivery-test] parent return returned HTTP $action_status" >&2
    cat "$action_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$action_response', 'utf8'));
    if (response.submission?.state !== 'RETURNED'
      || response.event?.toState !== 'RETURNED'
      || response.event?.comment !== 'Bổ sung căn cứ cho dòng thu tháng đầu kỳ.') process.exit(1);
  "
  echo "[delivery-test] parent return through ingress: HTTP 201 state=RETURNED comment persisted"

  if ! action_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_a_token}" \
    --data "{\"submissionId\":\"${unit_a_submission_id}\",\"idempotencyKey\":\"$(new_idempotency_key)\",\"comment\":\"Delivery fixture resubmission remains below the configured cash buffer.\"}" \
    --output "$action_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${unit_a_submission_id}/submit" 2>"$action_error")"; then
    echo "[delivery-test] unit resubmit after parent return could not reach the API" >&2
    sed -n '1,4p' "$action_error" >&2 || true
    return 1
  fi
  if [ "$action_status" != "201" ]; then
    echo "[delivery-test] unit resubmit after parent return returned HTTP $action_status" >&2
    cat "$action_response" >&2
    return 1
  fi
  wait_until_submitted "$unit_a_token" "$unit_a_submission_id" unit-a-demo || return 1

  if ! action_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"submissionId\":\"${unit_a_submission_id}\",\"target\":\"UNDER_REVIEW\"}" \
    --output "$action_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${unit_a_submission_id}/transition" 2>"$action_error")"; then
    echo "[delivery-test] parent second review request could not reach the API" >&2
    sed -n '1,4p' "$action_error" >&2 || true
    return 1
  fi
  if [ "$action_status" != "201" ]; then
    echo "[delivery-test] parent second review returned HTTP $action_status" >&2
    cat "$action_response" >&2
    return 1
  fi
  echo "[delivery-test] unit resubmit and parent second review through ingress: HTTP 201 state=UNDER_REVIEW"

  # Watched-red condition: if the entity guard is removed, this wrong-unit
  # call returns HTTP 201 and the proof prints the accepted approval instead
  # of the required 403/UNAUTHORISED response.
  if ! action_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_b_token}" \
    --data "{\"submissionId\":\"${unit_a_submission_id}\"}" \
    --output "$action_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${unit_a_submission_id}/approve" 2>"$action_error")"; then
    echo "[delivery-test] wrong-entity approval request could not reach the API" >&2
    sed -n '1,4p' "$action_error" >&2 || true
    return 1
  fi
  local wrong_code="$(node -e "const response=JSON.parse(require('node:fs').readFileSync(0,'utf8')); process.stdout.write(response.error?.code || '');" < "$action_response")"
  if [ "$action_status" != "403" ] || [ "$wrong_code" != "UNAUTHORISED" ]; then
    echo "[delivery-test] wrong entity was allowed: HTTP $action_status code=$wrong_code" >&2
    cat "$action_response" >&2
    return 1
  fi
  echo "[delivery-test] wrong-entity approval through ingress: HTTP 403 code=UNAUTHORISED"

  if ! action_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${parent_token}" \
    --data "{\"submissionId\":\"${unit_a_submission_id}\"}" \
    --output "$action_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${unit_a_submission_id}/approve" 2>"$action_error")"; then
    echo "[delivery-test] parent approval refusal request could not reach the API" >&2
    sed -n '1,4p' "$action_error" >&2 || true
    return 1
  fi
  local parent_approval_code="$(node -e "const response=JSON.parse(require('node:fs').readFileSync(0,'utf8')); process.stdout.write(response.error?.code || '');" < "$action_response")"
  if [ "$action_status" != "403" ] || [ "$parent_approval_code" != "UNAUTHORISED" ]; then
    echo "[delivery-test] parent was allowed to approve a unit submission: HTTP $action_status code=$parent_approval_code" >&2
    cat "$action_response" >&2
    return 1
  fi
  echo "[delivery-test] parent unit approval refused through ingress: HTTP 403 code=UNAUTHORISED"

  if ! action_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_a_token}" \
    --data "{\"submissionId\":\"${unit_a_submission_id}\"}" \
    --output "$action_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${unit_a_submission_id}/approve" 2>"$action_error")"; then
    echo "[delivery-test] right-entity approval request could not reach the API" >&2
    sed -n '1,4p' "$action_error" >&2 || true
    return 1
  fi
  if [ "$action_status" != "201" ]; then
    echo "[delivery-test] right-entity approval returned HTTP $action_status" >&2
    cat "$action_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$action_response', 'utf8'));
    if (response.submission?.state !== 'APPROVED' || response.event?.toState !== 'APPROVED') process.exit(1);
  "
  echo "[delivery-test] right-entity approval through ingress: HTTP 201 state=APPROVED"

  # Preserve the liquidity fixture's original state contrast: exactly UNIT_A
  # is reported while the other three rows are not. D65 approves UNIT_B and
  # UNIT_C later in this same period cycle, so running this proof afterwards
  # would make its decoy indistinguishable by changing the state it measures.
  prove_liquidity_report "$parent_token"

  # Keep the three child witnesses distinct. B still remains below the
  # configured buffer, so the existing minimum-cash refusal and forced queue
  # proof remain valid after this patch.
  patch_payload="$(build_six_month_input_payload \
    "$unit_b_submission_id" \
    '200,210,220,230,240,250' \
    '0,0,0,0,0,0' \
    '0,0,0,0,0,0')"
  if ! patch_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request PATCH \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_b_token}" \
    --data "$patch_payload" \
    --output "$action_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${unit_b_submission_id}/cells" 2>"$action_error")"; then
    echo "[delivery-test] D65 unit B patch request could not reach the API" >&2
    sed -n '1,4p' "$action_error" >&2 || true
    return 1
  fi
  if [ "$patch_status" != "200" ]; then
    echo "[delivery-test] D65 unit B patch returned HTTP $patch_status" >&2
    cat "$action_response" >&2
    return 1
  fi
  echo "[delivery-test] D65 distinct unit B witness through ingress: HTTP 200"

  prove_minimum_cash_comment "$unit_b_token" "$unit_b_submission_id" "$parent_token"
  # These two were minted 200-odd lines above, and F63's contention leg has
  # since spent ~56 s of their 305 s budget on two pod rollouts. CI crossed the
  # ceiling here on run 33943942999: minted just before 04:32:33, refused 401 at
  # 04:37:38 — 305 s exactly. Re-mint at the boundary, as F61 does for the
  # parent and unit C tokens.
  # The parent token is used again here — prove_d65_child_approval sends the
  # review transition with it — and it was minted at the period-cycle boundary,
  # 311.87 s earlier on run 33966245498. Re-mint it beside the unit tokens.
  mint_unit_ab_tokens_at_boundary d65-consolidation
  mint_parent_token_at_boundary d65-consolidation
  parent_token="$PUBLISH_TOKEN"
  prove_d65_consolidation "$parent_token" "$unit_a_token" "$unit_b_token" "" \
    "$unit_a_submission_id" "$unit_b_submission_id" "$unit_c_submission_id" "$consolidated_submission_id"

  # The valid cycle above provides the two-component history fixture. Keep the
  # refusal proof on a separate seeded submission so a blank DERIVED cell is
  # still refused at approval rather than being made approvable as zero.
  prove_cell_history "$unit_a_token" "$unit_a_submission_id"
  # F70 — the timeline of a submission that has actually been through the cycle.
  prove_submission_events "$unit_a_token" "$unit_a_submission_id"
  prove_noncomputing_approval "$parent_token"
}

prove_minimum_cash_comment() {
  local unit_token="$1"
  local submission_id="$2"
  local parent_token="${3:-}"
  local response_file="$TMP_DIR/minimum-cash-submit.body"
  local error_file="$TMP_DIR/minimum-cash-submit.error"
  local status=""

  # The seeded period-cycle buffer is above its carried closing balance. A
  # missing comment must therefore be refused at the public submit endpoint;
  # the follow-up request proves the existing submission_event comment path.
  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_token}" \
    --data "{\"submissionId\":\"${submission_id}\",\"idempotencyKey\":\"$(new_idempotency_key)\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/submit" 2>"$error_file")"; then
    echo "[delivery-test] minimum-cash refusal request could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "422" ]; then
    echo "[delivery-test] minimum-cash refusal returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$response_file', 'utf8'));
    if (response.error?.code !== 'MIN_CASH_COMMENT_REQUIRED'
      || !Array.isArray(response.error?.params?.periodOffsets)
      || response.error.params.periodOffsets.length === 0) process.exit(1);
  "
  # Watched-red condition: removing the server-side guard makes this request
  # return HTTP 201, so this ingress proof cannot be satisfied by a disabled
  # browser button alone.
  echo "[delivery-test] minimum-cash submit without comment through ingress: HTTP 422 code=MIN_CASH_COMMENT_REQUIRED"

  prove_forced_queue_paths "$unit_token" "$submission_id" "$parent_token"
}

prove_forced_queue_paths() {
  local unit_token="$1"
  local submission_id="$2"
  local parent_token="${3:-}"
  local response_file="$TMP_DIR/forced-submit.body"
  local error_file="$TMP_DIR/forced-submit.error"
  local status=""
  local forced_ok=1
  local valid_leg_attempted=0
  local replay_leg_attempted=0
  local valid_post_started_ms=''
  local replay_post_started_ms=''
  local valid_post_claim_shape='NOT_ATTEMPTED'
  local replay_post_claim_shape='NOT_ATTEMPTED'
  local valid_observer_attempted=0
  local f36_valid_pre_pod_json='null'
  local f36_valid_pre_cgroup_json='null'
  local f36_valid_pre_reason=''
  local f36_valid_pre_cgroup_reason=''

  # D2 delivery leg: the normal release ran the inline 422 above. A 1 ms
  # timeout now forces the same endpoint through the durable queue path while
  # keeping the configured process-local ceiling at its production value.
  local failure_key
  failure_key="$(new_idempotency_key)"
  f35_initialize_observer_state "$submission_id" "$failure_key" "$F35_EXPECTED_FAILURE_CODE"
  if ! upgrade_submit_timeout 1; then
    echo "[delivery-test] could not apply the forced-queue Helm values" >&2
    f35_add_invalid_reason 'FORCED_TIMEOUT_ROLLOUT_FAILED'
    F35_FORCED_OBSERVATION_OUTCOME='INVALID'
    f35_emit_summary
    F35_FORCED_FAILURE=1
    return 1
  fi

  if ! f35_capture_pod_witness; then
    echo "[delivery-test] F35 could not capture pod witnesses after the timeout rollout" >&2
    f35_add_invalid_reason 'POD_WITNESS_UNAVAILABLE'
    F35_FORCED_OBSERVATION_OUTCOME='INVALID'
    f35_emit_summary
    F35_FORCED_FAILURE=1
    upgrade_submit_timeout 15000 || true
    return 1
  fi
  F35_FORCED_POD_AFTER_ROLLOUT_JSON="$F35_CAPTURED_POD_WITNESS_JSON"
  if ! f35_capture_postgres_cgroup; then
    F35_FORCED_CGROUP_BEFORE_JSON='null'
    F35_FORCED_CGROUP_BEFORE_REASON="$F35_CGROUP_CAPTURE_ERROR"
  else
    F35_FORCED_CGROUP_BEFORE_JSON="$F35_CAPTURED_CGROUP_JSON"
  fi
  if ! f35_capture_pod_witness; then
    echo "[delivery-test] F35 could not capture pod witnesses immediately before the forced submit" >&2
    f35_add_invalid_reason 'POD_WITNESS_UNAVAILABLE'
    F35_FORCED_OBSERVATION_OUTCOME='INVALID'
    f35_emit_summary
    F35_FORCED_FAILURE=1
    upgrade_submit_timeout 15000 || true
    return 1
  fi
  F35_FORCED_POD_BEFORE_POST_JSON="$F35_CAPTURED_POD_WITNESS_JSON"
  if ! f35_pod_witnesses_equal "$F35_FORCED_POD_AFTER_ROLLOUT_JSON" "$F35_FORCED_POD_BEFORE_POST_JSON"; then
    f35_add_invalid_reason 'POD_CHANGED_BEFORE_POST'
    F35_FORCED_OBSERVATION_OUTCOME='INVALID'
    f35_emit_summary
    F35_FORCED_FAILURE=1
    upgrade_submit_timeout 15000 || true
    return 1
  fi

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_token}" \
    --data "{\"submissionId\":\"${submission_id}\",\"idempotencyKey\":\"${failure_key}\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/submit" 2>"$error_file")"; then
    echo "[delivery-test] forced queued failure request could not reach the API" >&2
    f35_add_invalid_reason 'FORCED_POST_FAILED'
    forced_ok=0
  elif [ "$status" != "201" ]; then
    echo "[delivery-test] forced queued failure returned HTTP $status" >&2
    f35_add_invalid_reason 'FORCED_POST_STATUS_INVALID'
    forced_ok=0
  else
    if ! node -e "
      const response = JSON.parse(require('node:fs').readFileSync('$response_file', 'utf8'));
      if (response.submission?.state !== 'PROCESSING' || response.event?.toState !== 'PROCESSING') process.exit(1);
    "; then
      f35_add_invalid_reason 'FORCED_POST_CLAIM_INVALID'
      forced_ok=0
    else
      local observer_status=0
      f35_observe_forced_failure "$unit_token" "$submission_id" "$failure_key" "$F35_EXPECTED_FAILURE_CODE" || observer_status=$?
      f45_record_q1_result "$observer_status"
      if [ "$observer_status" -ne 0 ]; then
        forced_ok=0
      fi
    fi
  fi
  if [ "$forced_ok" -ne 1 ] && [ "$F35_SUMMARY_EMITTED" -eq 0 ]; then
    F35_FORCED_OBSERVATION_OUTCOME='INVALID'
    f35_emit_summary
  fi
  if [ "$forced_ok" -eq 1 ]; then
    echo "[delivery-test] queued minimum-cash failure through ingress: HTTP 201 then DRAFT failureCode=MIN_CASH_COMMENT_REQUIRED"
    if [ -z "$parent_token" ]; then
      echo '[delivery-test] F45 Q2 requires the parent token from the period issuance fixture' >&2
      forced_ok=0
    elif ! f45_run_q2_suite "$parent_token"; then
      echo '[delivery-test] F45 Q2 suite failed; no later observer leg is valid' >&2
      forced_ok=0
    fi
  else
    # F35 has already emitted a redacted result. Do not invoke the old dump:
    # it performs another detail GET and prints unredacted queue/workbook data.
    F35_FORCED_FAILURE=1
    upgrade_submit_timeout 15000 || true
    return 1
  fi

  if [ "$forced_ok" -eq 1 ]; then
    # Diagnostic, deliberately not a gate. The dispatch gap can only separate a
    # 0.5s poll from a 2s one while the worker iteration is shorter than both:
    # the sleep is skipped whenever (interval - duration) <= 100, so a cluster
    # submit taking ~3.4s produces a near-zero gap under either value. F51
    # measured 3435.257ms here and correctly refused to call the near-zero gap
    # a proof. The discriminating alternative — idle first-job wait, which is
    # bounded by the interval however slow the work is — is uniform on
    # [0, interval] and so only probabilistic: at a threshold loose enough not
    # to flake on cluster overhead it still passes a 2s poll several percent of
    # the time. A flaky gate on the one check that has ever caught anything
    # costs more than this leg is worth. The chain is covered elsewhere:
    # loadEnvironment() parsed in the container above, and F50's collected
    # wiring tests from the parsed value to boss.work()'s options.
    if ! f51_prepare_worker_timing_pair "$parent_token"; then
      # It ran and could not produce a reading. NOT_ATTEMPTED would misreport
      # that as never having been tried.
      if [ "$F51_WORKER_TIMING_WITNESS" = 'NOT_ATTEMPTED' ]; then
        F51_WORKER_TIMING_WITNESS='UNRELIABLE (the two-job ingress setup did not produce a readable pair)'
      fi
    fi
  fi

  local submit_key=''
  if [ "$forced_ok" -eq 1 ]; then
    valid_leg_attempted=1
    status=''
    if ! submit_key="$(new_idempotency_key)"; then
      echo "[delivery-test] forced queued valid submit could not create an idempotency key" >&2
      f36_valid_pre_reason='VALID_IDEMPOTENCY_KEY_GENERATION_FAILED'
      forced_ok=0
    else
      if ! f35_capture_pod_witness; then
        f36_valid_pre_pod_json='null'
        f36_valid_pre_reason='POD_WITNESS_BEFORE_INVALID'
      else
        f36_valid_pre_pod_json="$F35_CAPTURED_POD_WITNESS_JSON"
      fi
      if ! f35_capture_postgres_cgroup; then
        f36_valid_pre_cgroup_json='null'
        f36_valid_pre_cgroup_reason="$F35_CGROUP_CAPTURE_ERROR"
      else
        f36_valid_pre_cgroup_json="$F35_CAPTURED_CGROUP_JSON"
      fi
    fi
    f36_initialize_followup_context "$f36_valid_pre_pod_json" "$f36_valid_pre_cgroup_json" "$f36_valid_pre_reason"
    F35_FOLLOWUP_CGROUP_UNAVAILABLE_REASON="$f36_valid_pre_cgroup_reason"
    if [ -z "$f36_valid_pre_reason" ]; then
      if ! valid_post_started_ms="$(f35_now_ms 2>/dev/null)" || ! [[ "$valid_post_started_ms" =~ ^[0-9]+$ ]]; then
        F35_FOLLOWUP_INITIAL_REASON='OBSERVER_CLOCK_INVALID'
        forced_ok=0
      fi
    fi
  fi
  if [ "$forced_ok" -eq 1 ] && ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_token}" \
    --data "{\"submissionId\":\"${submission_id}\",\"idempotencyKey\":\"${submit_key}\",\"comment\":\"Đã rà soát các tháng dưới định mức.\"}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/submit" 2>"$error_file")"; then
    echo "[delivery-test] forced queued valid submit could not reach the API" >&2
    valid_post_claim_shape='POST_FAILED'
    forced_ok=0
  elif [ "$forced_ok" -eq 1 ] && [ "$status" != "201" ]; then
    echo "[delivery-test] forced queued valid submit returned HTTP $status" >&2
    valid_post_claim_shape='HTTP_STATUS_FAILURE'
    forced_ok=0
  elif [ "$forced_ok" -eq 1 ]; then
    valid_post_claim_shape="$(f35_extract_followup_post_claim_shape "$response_file" valid-submit "$submit_key")"
    if [ "$valid_post_claim_shape" != 'PROCESSING_CLAIM' ]; then
      forced_ok=0
    elif ! node -e "
      const response = JSON.parse(require('node:fs').readFileSync('$response_file', 'utf8'));
      if (response.event?.comment !== 'Đã rà soát các tháng dưới định mức.') process.exit(1);
    "; then
      valid_post_claim_shape='CLAIM_COMMENT_INVALID'
      forced_ok=0
    elif ! f36_observe_valid_submit "$unit_token" "$submission_id" "$submit_key" \
      "$valid_post_started_ms" "$status" "$valid_post_claim_shape"; then
      valid_observer_attempted=1
      forced_ok=0
    else
      valid_observer_attempted=1
    fi
  fi
  if [ "$valid_leg_attempted" -eq 1 ] && [ "$forced_ok" -ne 1 ] && [ "$valid_observer_attempted" -eq 0 ]; then
    valid_observer_attempted=1
    if ! f36_observe_valid_submit "$unit_token" "$submission_id" "$submit_key" \
      "$valid_post_started_ms" "$status" "$valid_post_claim_shape"; then
      :
    fi
  fi
  if [ "$forced_ok" -eq 1 ]; then
    echo "[delivery-test] queued valid submit through ingress: HTTP 201 then SUBMITTED"
  fi

  if [ "$forced_ok" -eq 1 ]; then
    replay_leg_attempted=1
    replay_post_started_ms="$(f35_now_ms 2>/dev/null || true)"
    status=''
  fi
  if [ "$forced_ok" -eq 1 ] && ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${unit_token}" \
    --data "{\"submissionId\":\"${submission_id}\",\"idempotencyKey\":\"${submit_key}\",\"comment\":\"Đã rà soát các tháng dưới định mức.\"}" \
    --output "${response_file}.replay" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/submit" 2>"$error_file")"; then
    echo "[delivery-test] forced queued idempotent replay could not reach the API" >&2
    replay_post_claim_shape='POST_FAILED'
    forced_ok=0
  elif [ "$forced_ok" -eq 1 ] && [ "$status" != "201" ]; then
    echo "[delivery-test] forced queued idempotent replay returned HTTP $status" >&2
    replay_post_claim_shape='HTTP_STATUS_FAILURE'
    forced_ok=0
  elif [ "$forced_ok" -eq 1 ]; then
    replay_post_claim_shape="$(f35_extract_followup_post_claim_shape "${response_file}.replay" replay "$submit_key")"
    if [ "$replay_post_claim_shape" != 'REPLAYED_CLAIM' ]; then
      forced_ok=0
    fi
  fi
  if [ "$replay_leg_attempted" -eq 1 ] && [ "$forced_ok" -ne 1 ]; then
    f35_observe_forced_followup replay "$submission_id" "$submit_key" \
      "$status" "$replay_post_claim_shape" "$replay_post_started_ms" || true
  fi
  if [ "$forced_ok" -eq 1 ]; then
    echo "[delivery-test] forced queued idempotent replay through ingress: HTTP 201 claim event replayed"
  fi

  # Always return the release to the production-like 15,000 ms setting before
  # the remaining delivery proofs run. A failed assertion still attempts the
  # restore so the disposable release has the documented final shape.
  if ! upgrade_submit_timeout 15000; then
    echo "[delivery-test] could not restore production-like submit settings" >&2
    forced_ok=0
  fi
  if [ "$forced_ok" -ne 1 ]; then return 1; fi
}

prove_cell_history() {
  local token="$1"
  local submission_id="$2"
  # A cell's history is the provenance of what that cell displays. A binding
  # that owns a component displays only that component — `binding.repository`
  # has always filtered materialisation that way — so its history must be
  # scoped the same. Until 2026-08-11 this proof demanded TWO components on
  # B31 and its comment called scoping-to-the-binding a failure. That pinned the
  # wrong side of a fork: the read path returned every component at the
  # coordinate, so B32's panel reported 4,322,000,000 where its adjustment is
  # 100,000,000 — the whole indicator coordinate, on screen, to a finance
  # reader. The expected value is narrowed here because the old one asserted a
  # defect, and the replacement is stronger: both cells are checked, by exact
  # component key, and each must carry its own component and no other.
  prove_cell_history_for "$token" "$submission_id" B31 INPUT opening-balance
  prove_cell_history_for "$token" "$submission_id" B32 ADJUSTMENT legacy-coefficient
  # B4's proof is NOT here. This submission belongs to the DELIVERY_CYCLE
  # period, whose previous period holds one harness-injected closing fact, so
  # B4 resolves to a single component no matter how the read path behaves. The
  # seeded two-component February only reaches a submission on the demo March
  # period, and that is where the proof lives — `prove_demo_cycle`.
}

prove_cell_history_for() {
  local token="$1"
  local submission_id="$2"
  local cell_ref="$3"
  local expected_source_type="$4"
  local expected_component_key="$5"
  local expected_total="${6:-}"
  local response_file="$TMP_DIR/cell-history-${cell_ref}.body"
  local error_file="$TMP_DIR/cell-history-${cell_ref}.error"
  local status=""
  local sheet_name="${7:-Dòng tiền}"
  local encoded_sheet_name=""
  encoded_sheet_name="$(node -p "encodeURIComponent(process.argv[1])" "$sheet_name")"

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${token}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/cell-history?sheetName=${encoded_sheet_name}&cellRef=${cell_ref}" 2>"$error_file")"; then
    echo "[delivery-test] cell history request could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "200" ]; then
    echo "[delivery-test] cell history for ${cell_ref} returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$response_file', 'utf8'));
    const components = response.components ?? [];
    const matches = response.submissionId === '$submission_id'
      && response.sheetName === '$sheet_name'
      && response.cellRef === '$cell_ref'
      && components.length === 1
      && components[0].sourceType === '$expected_source_type'
      && components[0].componentKey === '$expected_component_key'
      && components.every((component) => component.rows?.length === 1)
      && (!'$expected_total' || response.totalValue === '$expected_total');
    if (!matches) {
      console.error('[delivery-test] cell history assertion payload:', JSON.stringify(response));
      process.exit(1);
    }
  "
  # Watched-red conditions, both reachable by a one-line change to the read
  # path: drop the component predicate and B31 comes back carrying the
  # ADJUSTMENT as well, so `length !== 1` fails; scope by source type alone and
  # the component key stops matching. The two calls together also fail if
  # history ever answers the same payload for every cell.
  echo "[delivery-test] cell history through ingress: HTTP 200 cell=${sheet_name}!${cell_ref} component=${expected_source_type}/${expected_component_key}"
}

prove_cell_history_components_for() {
  local token="$1"
  local submission_id="$2"
  local cell_ref="$3"
  local expected_total="$4"
  local response_file="$TMP_DIR/cell-history-${cell_ref}-components.body"
  local error_file="$TMP_DIR/cell-history-${cell_ref}-components.error"
  local status=""
  local sheet_name='Dòng tiền'
  local encoded_sheet_name=""
  encoded_sheet_name="$(node -p "encodeURIComponent(process.argv[1])" "$sheet_name")"

  if ! status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --header "Authorization: Bearer ${token}" \
    --output "$response_file" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${submission_id}/cell-history?sheetName=${encoded_sheet_name}&cellRef=${cell_ref}" 2>"$error_file")"; then
    echo "[delivery-test] cell history request could not reach the API" >&2
    sed -n '1,4p' "$error_file" >&2 || true
    return 1
  fi
  if [ "$status" != "200" ]; then
    echo "[delivery-test] multi-component cell history for ${cell_ref} returned HTTP $status" >&2
    cat "$response_file" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$response_file', 'utf8'));
    const components = response.components ?? [];
    const expected = new Map([
      ['DERIVED:closing-balance', '4200000000.000000000'],
      ['ADJUSTMENT:late-closing-adjustment', '22000000.000000000'],
    ]);
    const actual = new Map(components.map((component) => [
      component.sourceType + ':' + component.componentKey,
      component,
    ]));
    if (response.submissionId !== '$submission_id'
      || response.sheetName !== '$sheet_name'
      || response.cellRef !== '$cell_ref'
      || response.totalValue !== '$expected_total'
      || components.length !== expected.size
      || actual.size !== expected.size
      || [...expected.entries()].some(([key, value]) => actual.get(key)?.liveValue !== value)
      || components.some((component) => component.rows?.length !== 1
        || component.rows[0]?.value !== component.liveValue
        || component.rows[0]?.isLive !== true)) process.exit(1);
    const total = components
      .map((component) => BigInt(component.liveValue.split('.')[0]))
      .reduce((sum, value) => sum + value, 0n);
    if (total !== 4222000000n) process.exit(1);
  "
  # Watched-red condition: with only the DERIVED row seeded this exact check
  # sees one component, misses the late adjustment, and exits 1. The timeout
  # above keeps a stalled ingress request a bounded failure.
  echo "[delivery-test] cell history through ingress: HTTP 200 cell=${sheet_name}!${cell_ref} components=2 total=${expected_total}"
}

prove_noncomputing_approval() {
  local token="$1"
  local request_file="$TMP_DIR/noncomputing-template.json"
  local publish_response="$TMP_DIR/noncomputing-publish.body"
  local publish_error="$TMP_DIR/noncomputing-publish.error"
  local publish_status=""
  local action_response="$TMP_DIR/noncomputing-action.body"
  local action_error="$TMP_DIR/noncomputing-action.error"
  local action_status=""
  local invalid_template_version_id="$INVALID_APPROVAL_TEMPLATE_VERSION_ID"
  local invalid_submission_id="$INVALID_APPROVAL_SUBMISSION_ID"

  kubectl exec --namespace "$NAMESPACE" deployment/postgresql -- \
    env PGPASSWORD=tide_dev_password psql --host=127.0.0.1 --username=tide --dbname=tide \
      --command="
        INSERT INTO template_version (tv_id, template_id, tenant_id, version_no, status, workbook_file_id, published_at, published_by)
        VALUES ('${invalid_template_version_id}'::uuid, '00000000-0000-4000-8000-000000002001'::uuid, '00000000-0000-4000-8000-000000000001'::uuid, 4, 'DRAFT', NULL, NULL, NULL)
        ON CONFLICT (tv_id, tenant_id) DO NOTHING;
        INSERT INTO submission (
          submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state,
          due_at, created_at, kind, version_no, is_current
        ) VALUES (
          '${invalid_submission_id}'::uuid, '00000000-0000-4000-8000-000000000001'::uuid,
          '${invalid_template_version_id}'::uuid, '00000000-0000-4000-8000-000000000101'::uuid,
          '00000000-0000-4000-8000-000000000321'::uuid, '00000000-0000-4000-8000-000000000601'::uuid,
          'DRAFT', TIMESTAMPTZ '2026-02-05 08:00:00+00', TIMESTAMPTZ '2026-01-09 08:00:00+00', 'UNIT', 1, TRUE
        )
        ON CONFLICT (submission_id, tenant_id) DO NOTHING;
        INSERT INTO workflow_route (route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final)
        VALUES (gen_random_uuid(), '00000000-0000-4000-8000-000000000001'::uuid, '${invalid_template_version_id}'::uuid, 1, 'UNIT_APPROVER', 48, TRUE)
        ON CONFLICT (tv_id, step_no) DO NOTHING;
      "

  node -e "
    const fs = require('node:fs');
    fs.writeFileSync('$request_file', JSON.stringify({
      sheets: [{ name: 'Probe', cells: [{ addr: { sheet: 'Probe', row: 0, col: 0 }, value: null }] }],
      bindings: [{
        bindingId: '00000000-0000-4000-8000-00000000f001',
        sheetName: 'Probe',
        cellRef: 'A1',
        direction: 'READ',
        indicatorId: '00000000-0000-4000-8000-000000000504',
        dimTupleId: '00000000-0000-4000-8000-000000000701',
        periodOffset: 0,
        entityScope: 'SELF',
        inputMode: 'DERIVED_ONLY',
        sourceType: 'DERIVED',
        componentKey: 'net-movement',
        currencyCode: 'VND'
      }]
    }));
  "
  if ! publish_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data-binary "@$request_file" \
    --output "$publish_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/template-versions/${invalid_template_version_id}/publish" 2>"$publish_error")"; then
    echo "[delivery-test] non-computing template publish request could not reach the API" >&2
    sed -n '1,4p' "$publish_error" >&2 || true
    return 1
  fi
  if [ "$publish_status" != "200" ]; then
    echo "[delivery-test] non-computing template publish returned HTTP $publish_status" >&2
    cat "$publish_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$publish_response', 'utf8'));
    if (response.tvId !== '$invalid_template_version_id' || response.status !== 'PUBLISHED' || response.bindingCount !== 1) process.exit(1);
  "

  for transition in submit under-review; do
    local transition_path="submit"
    local transition_body="{\"submissionId\":\"${invalid_submission_id}\",\"idempotencyKey\":\"$(new_idempotency_key)\"}"
    if [ "$transition" = "under-review" ]; then
      transition_path="transition"
      transition_body="{\"submissionId\":\"${invalid_submission_id}\",\"target\":\"UNDER_REVIEW\"}"
    fi
    if ! action_status="$(curl --silent --show-error \
      --connect-timeout 2 --max-time 20 \
      --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
      --request POST \
      --header 'content-type: application/json' \
      --header "Authorization: Bearer ${token}" \
      --data "$transition_body" \
      --output "$action_response" --write-out '%{http_code}' \
      "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${invalid_submission_id}/${transition_path}" 2>"$action_error")"; then
      echo "[delivery-test] non-computing ${transition} request could not reach the API" >&2
      sed -n '1,4p' "$action_error" >&2 || true
      return 1
    fi
    if [ "$action_status" != "201" ]; then
      echo "[delivery-test] non-computing ${transition} returned HTTP $action_status" >&2
      cat "$action_response" >&2
      return 1
    fi
    if [ "$transition" = "submit" ]; then
      wait_until_submitted "$token" "$invalid_submission_id" parent-demo || return 1
    fi
  done

  if ! action_status="$(curl --silent --show-error \
    --connect-timeout 2 --max-time 20 \
    --resolve "${INGRESS_HOST}:${INGRESS_PORT}:127.0.0.1" \
    --request POST \
    --header 'content-type: application/json' \
    --header "Authorization: Bearer ${token}" \
    --data "{\"submissionId\":\"${invalid_submission_id}\"}" \
    --output "$action_response" --write-out '%{http_code}' \
    "http://${INGRESS_HOST}:${INGRESS_PORT}/api/submissions/${invalid_submission_id}/approve" 2>"$action_error")"; then
    echo "[delivery-test] non-computing approval request could not reach the API" >&2
    sed -n '1,4p' "$action_error" >&2 || true
    return 1
  fi
  if [ "$action_status" != "422" ]; then
    echo "[delivery-test] non-computing approval returned HTTP $action_status" >&2
    cat "$action_response" >&2
    return 1
  fi
  node -e "
    const response = JSON.parse(require('node:fs').readFileSync('$action_response', 'utf8'));
    const params = response.error?.params || {};
    if (response.error?.code !== 'VALUE_INVALID'
      || params.sheetName !== 'Probe'
      || params.cellRef !== 'A1'
      || params.cell !== 'Probe!A1') process.exit(1);
  "
  # Watched-red condition: before the Part 1 fix this was HTTP 422 with
  # VALUE_INVALID but empty params, so the API could not identify the cell.
  echo "[delivery-test] non-computing approval through ingress: HTTP 422 code=VALUE_INVALID cell=Probe!A1"
}

f35_summary_serialization_probe() {
  f35_initialize_observer_state \
    '00000000-0000-4000-8000-00000000f350' \
    '00000000-0000-4000-8000-00000000f351' \
    'MIN_CASH_COMMENT_REQUIRED'
  F35_FORCED_OBSERVATION_OUTCOME='BUSINESS_REFUSAL_OBSERVED'
  F35_FORCED_POD_AFTER_TERMINAL_JSON='{"corrupt":'

  if f35_emit_summary; then
    printf 'F35_SERIALIZATION_PROBE_EXIT=0\n'
    printf 'F35_INTERNAL_OUTCOME=%s\n' "$F35_FORCED_OBSERVATION_OUTCOME"
    echo '[delivery-test] F35 summary serialization probe expected a nonzero emitter result' >&2
    return 1
  fi
  if [ "$F35_FORCED_OBSERVATION_OUTCOME" != 'INVALID' ] \
    || [ "${#F35_FORCED_INVALID_REASONS[@]}" -ne 1 ] \
    || [ "${F35_FORCED_INVALID_REASONS[0]}" != 'SUMMARY_SERIALIZATION_FAILED' ] \
    || [ "$F35_FORCED_FAILURE" -ne 1 ]; then
    printf 'F35_SERIALIZATION_PROBE_EXIT=1\n'
    printf 'F35_INTERNAL_OUTCOME=%s\n' "$F35_FORCED_OBSERVATION_OUTCOME"
    printf 'F35_INTERNAL_REASONS=%s\n' "${F35_FORCED_INVALID_REASONS[*]-}"
    echo '[delivery-test] F35 summary serialization probe observed an invalid fail-closed state' >&2
    return 1
  fi
  printf 'F35_SERIALIZATION_PROBE_EXIT=1\n'
  printf 'F35_INTERNAL_OUTCOME=%s\n' "$F35_FORCED_OBSERVATION_OUTCOME"
  printf 'F35_INTERNAL_REASONS=%s\n' "${F35_FORCED_INVALID_REASONS[*]}"
  return 0
}

f45_q2_gate_probe() {
  local red_output=''
  if red_output="$(f45_assert_q2_counts ceiling-one 2 3 1 2 2>&1)"; then
    echo '[delivery-test] F45 Q2 gate probe expected the deliberately wrong ceiling-one expectation to fail' >&2
    return 1
  fi
  if [[ "$red_output" != *'RESOLVER_CONCURRENCY_NOT_TWO'* ]]; then
    echo "[delivery-test] F45 Q2 gate probe missing RESOLVER_CONCURRENCY_NOT_TWO: ${red_output}" >&2
    return 1
  fi
  if ! f45_assert_q2_counts ceiling-one 1 3 1 2; then
    echo '[delivery-test] F45 Q2 gate probe restored ceiling-one triple did not pass' >&2
    return 1
  fi
  red_output=''
  if red_output="$(f45_assert_q2_counts ceiling-two 2 3 1 2 2>&1)"; then
    echo '[delivery-test] F45 Q2 gate probe expected a ceiling-two under-admission to fail' >&2
    return 1
  fi
  if [[ "$red_output" != *'LIMITER_REGRESSION_FOUND'* ]]; then
    echo "[delivery-test] F45 Q2 gate probe missing LIMITER_REGRESSION_FOUND: ${red_output}" >&2
    return 1
  fi
  echo '[delivery-test] F45 Q2 gate probe passed: ceiling-one watched red/restored and ceiling-two regression classification.'
}

if [[ "${TIDE_DELIVERY_TEST_LIBRARY_ONLY:-0}" == '1' && "${BASH_SOURCE[0]}" != "$0" ]]; then
  if [[ "${TIDE_F35_SUMMARY_SERIALIZATION_PROBE:-0}" == '1' ]]; then
    if ! f35_summary_serialization_probe; then
      return 1
    fi
  fi
  if [[ "${TIDE_F35_FOLLOWUP_CLASSIFIER_PROBE:-0}" == '1' ]]; then
    if ! f35_followup_classifier_probe; then
      return 1
    fi
  fi
  if [[ "${TIDE_F36_OBSERVER_CONTRACT_PROBE:-0}" == '1' ]]; then
    if ! f36_observer_contract_probe; then
      return 1
    fi
  fi
  if [[ "${TIDE_F36_OBSERVER_ACTUAL_FLOW_PROBE:-0}" == '1' ]]; then
    if ! f36_observer_actual_flow_probe; then
      return 1
    fi
  fi
  if [[ "${TIDE_F45_Q2_GATE_PROBE:-0}" == '1' ]]; then
    if ! f45_q2_gate_probe; then
      return 1
    fi
  fi
  if [[ "${TIDE_F63_RESPONSE_VALIDATOR_PROBE:-0}" == '1' ]]; then
    if ! f63_response_validator_probe; then
      return 1
    fi
  fi
  return 0
fi

require_command docker
require_command k3d
require_command kubectl
require_command helm
require_helm_major
require_command curl
require_command git
require_command node
require_xlsx_module || exit 1

case "$EXPORT_STORAGE_DRIVER" in
  minio|filesystem) ;;
  *)
    echo "[delivery-test] TIDE_EXPORT_STORAGE_DRIVER must be minio or filesystem" >&2
    exit 1
    ;;
esac

case "$WORKBOOK_STORAGE_DRIVER" in
  minio|filesystem) ;;
  *)
    echo "[delivery-test] TIDE_WORKBOOK_STORAGE_DRIVER must be minio or filesystem" >&2
    exit 1
    ;;
esac

DOCKER_ARCH="$(docker info --format '{{.Architecture}}')"

f45_check_resource_ownership

if [ "$CLUSTER_WAS_PRESENT" -eq 1 ] && [ "$REGISTRY_WAS_PRESENT" -eq 0 ]; then
  echo "[delivery-test] refusing an existing cluster without the expected k3d registry; use a clean cluster or run cluster-setup.sh first" >&2
  exit 1
fi

echo "[delivery-test] F45_CLUSTER_WAS_PRESENT=${CLUSTER_WAS_PRESENT} F45_REGISTRY_WAS_PRESENT=${REGISTRY_WAS_PRESENT}"

trap on_error ERR
trap cleanup EXIT

f74_preflight_dependency_images

echo "[delivery-test] image tag=$IMAGE_TAG publish-registry=$PUBLISH_REGISTRY cluster-registry=$CLUSTER_REGISTRY platform=$BUILD_PLATFORM workbook-storage=$WORKBOOK_STORAGE_DRIVER export-storage=$EXPORT_STORAGE_DRIVER"

echo "[delivery-test] step 1/7: build API image (platform=$BUILD_PLATFORM)"
docker build --platform "$BUILD_PLATFORM" \
  --build-arg "TIDE_REVISION=$BUILD_REVISION" \
  --file "$REPOSITORY_ROOT/apps/api/Dockerfile" \
  --tag "$API_IMAGE" \
  "$REPOSITORY_ROOT"

echo "[delivery-test] step 1/7: build web image (platform=$BUILD_PLATFORM)"
docker build --platform "$BUILD_PLATFORM" \
  --build-arg "TIDE_REVISION=$BUILD_REVISION" \
  --file "$REPOSITORY_ROOT/apps/web/Dockerfile" \
  --tag "$WEB_IMAGE" \
  "$REPOSITORY_ROOT"

if [ "$DOCKER_ARCH" = "aarch64" ] || [ "$DOCKER_ARCH" = "arm64" ]; then
  echo "[delivery-test] Docker host is $DOCKER_ARCH; build ARM64 compatibility images for the local k3d node"

  docker tag "$API_IMAGE" "$API_AMD64_IMAGE"
  docker tag "$WEB_IMAGE" "$WEB_AMD64_IMAGE"

  echo "[delivery-test] step 1/7: build API compatibility image (platform=linux/arm64)"
  docker build --platform linux/arm64 \
    --build-arg "TIDE_REVISION=$BUILD_REVISION" \
    --file "$REPOSITORY_ROOT/apps/api/Dockerfile" \
    --tag "$API_ARM64_IMAGE" \
    "$REPOSITORY_ROOT"

  echo "[delivery-test] step 1/7: build web compatibility image (platform=linux/arm64)"
  docker build --platform linux/arm64 \
    --build-arg "TIDE_REVISION=$BUILD_REVISION" \
    --file "$REPOSITORY_ROOT/apps/web/Dockerfile" \
    --tag "$WEB_ARM64_IMAGE" \
    "$REPOSITORY_ROOT"
fi

echo "[delivery-test] preparing local cluster and ingress controller"
bash "$SCRIPT_DIR/cluster-setup.sh"
CLUSTER_READY=1

echo "[delivery-test] step 2/7: push images to local registry"
if [ "$DOCKER_ARCH" = "aarch64" ] || [ "$DOCKER_ARCH" = "arm64" ]; then
  docker push "$API_AMD64_IMAGE"
  docker push "$API_ARM64_IMAGE"
  docker buildx imagetools create --tag "$API_IMAGE" "$API_AMD64_IMAGE" "$API_ARM64_IMAGE"

  docker push "$WEB_AMD64_IMAGE"
  docker push "$WEB_ARM64_IMAGE"
  docker buildx imagetools create --tag "$WEB_IMAGE" "$WEB_AMD64_IMAGE" "$WEB_ARM64_IMAGE"
else
  docker push "$API_IMAGE"
  docker push "$WEB_IMAGE"
fi

echo "[delivery-test] preparing disposable PostgreSQL, object-store, and Keycloak endpoints"
kubectl delete namespace "$NAMESPACE" --wait=true --timeout=120s >/dev/null 2>&1 || true
kubectl create namespace "$NAMESPACE"

kubectl create configmap "$KEYCLOAK_REALM_CONFIGMAP" \
  --namespace "$NAMESPACE" \
  --from-file="tide-realm.json=$SCRIPT_DIR/keycloak/tide-realm.json" \
  --dry-run=client \
  --output=yaml | kubectl apply --namespace "$NAMESPACE" --filename=-
kubectl create configmap "$KEYCLOAK_SCHEMA_CONFIGMAP" \
  --namespace "$NAMESPACE" \
  --from-file="001-create-schema.sql=$SCRIPT_DIR/keycloak/001-create-schema.sql" \
  --dry-run=client \
  --output=yaml | kubectl apply --namespace "$NAMESPACE" --filename=-
kubectl create configmap tide-delivery-object-store-bootstrap \
  --namespace "$NAMESPACE" \
  --from-file="bootstrap.sh=$SCRIPT_DIR/object-store/bootstrap.sh" \
  --dry-run=client \
  --output=yaml | kubectl apply --namespace "$NAMESPACE" --filename=-
kubectl create configmap tide-delivery-object-store-create-bucket \
  --namespace "$NAMESPACE" \
  --from-file="create-bucket.sh=$SCRIPT_DIR/object-store/create-bucket.sh" \
  --dry-run=client \
  --output=yaml | kubectl apply --namespace "$NAMESPACE" --filename=-
kubectl apply --namespace "$NAMESPACE" --filename "$SCRIPT_DIR/delivery-dependencies.yaml"
kubectl rollout status deployment/postgresql --namespace "$NAMESPACE" --timeout=180s
kubectl rollout status deployment/object-store --namespace "$NAMESPACE" --timeout=180s
kubectl wait --for=condition=complete job/object-store-buckets --namespace "$NAMESPACE" --timeout=180s
kubectl patch service keycloak --namespace "$NAMESPACE" --type=merge \
  --patch "{\"spec\":{\"ports\":[{\"name\":\"http\",\"port\":${INGRESS_PORT},\"targetPort\":\"http\"}]}}"
kubectl set env deployment/keycloak --namespace "$NAMESPACE" \
  "KC_HOSTNAME=http://${KEYCLOAK_HOST}:${INGRESS_PORT}"
kubectl rollout status deployment/keycloak --namespace "$NAMESPACE" --timeout=240s
KEYCLOAK_SERVICE_IP="$(kubectl get service keycloak --namespace "$NAMESPACE" --output jsonpath='{.spec.clusterIP}')"
if [ -z "$KEYCLOAK_SERVICE_IP" ] || [ "$KEYCLOAK_SERVICE_IP" = "None" ]; then
  echo "[delivery-test] Keycloak Service has no ClusterIP for the API host alias" >&2
  exit 1
fi

echo "[delivery-test] preparing seeded database and published workbook"
kubectl create job "$BOOTSTRAP_JOB" \
  --namespace "$NAMESPACE" \
  --image="$CLUSTER_REGISTRY/tide-api:$IMAGE_TAG" \
  -- /bin/sh -c "set -eu; export NODE_ENV=production PORT=3000 DATABASE_URL=$DELIVERY_MIGRATIONS_DATABASE_URL KEYCLOAK_ISSUER_URL=$KEYCLOAK_ISSUER_URL KEYCLOAK_AUDIENCE=tide-api WORKBOOK_STORAGE_DRIVER=minio WORKBOOK_S3_BUCKET=$DELIVERY_WORKBOOK_BUCKET EXPORT_S3_ENDPOINT=$DELIVERY_S3_ENDPOINT EXPORT_S3_REGION=$DELIVERY_S3_REGION EXPORT_S3_ACCESS_KEY_ID=$DELIVERY_S3_ACCESS_KEY_ID EXPORT_S3_SECRET_ACCESS_KEY=$DELIVERY_S3_SECRET_ACCESS_KEY EXPORT_STORAGE_DRIVER=filesystem EXPORT_DIRECTORY=/tmp/tide-exports; node /app/node_modules/@tide/db/dist/cli.js; RUNTIME_DATABASE_URL=$DELIVERY_RUNTIME_DATABASE_URL PGBOSS_RUNTIME_ROLE=tide_runtime node /app/tools/provision-pgboss.mjs; node /app/node_modules/@tide/db/dist/seed.js; node /app/dist/publish-demo.js; node /app/dist/load-demo-opening-balances.js"
  kubectl wait --for=condition=complete job/"$BOOTSTRAP_JOB" --namespace "$NAMESPACE" --timeout=180s
MANUAL_TEMPLATE_SQL="$(tr '\n' ' ' < "$SCRIPT_DIR/template-publish-fixture.sql")"
kubectl exec --namespace "$NAMESPACE" deployment/postgresql -- \
  env PGPASSWORD=tide_dev_password psql --host=127.0.0.1 --username=tide --dbname=tide \
    --command="$MANUAL_TEMPLATE_SQL"
# The rollout only proves that the Keycloak pod is ready.  Its ingress route
# can still be serving a transient 503 while nginx discovers the new backend,
# so wait on the browser-facing OIDC endpoint before asking for demo tokens.
wait_for_keycloak
verify_realm_users_and_app_users

echo "[delivery-test] step 3/7: prove upgrade from pinned pre-S5 chart (storage-driver=$EXPORT_STORAGE_DRIVER)"
PRE_S5_CHART_ROOT="$TMP_DIR/pre-s5-chart"
PRE_S5_COMMIT="c6293b6"
mkdir -p "$PRE_S5_CHART_ROOT"
# This leg reads the pinned pre-S5 chart out of git history. A shallow clone
# does not have that commit, and the failure then surfaces as
# "tar: This does not look like a tar archive" several lines later, which
# reads like a corrupt archive rather than a missing object. CI checks out
# the delivery job with fetch-depth: 0 for this reason; say so plainly here
# rather than making the next reader work it out from tar's complaint.
if ! git -C "$REPOSITORY_ROOT" cat-file -e "${PRE_S5_COMMIT}^{commit}" 2>/dev/null; then
  echo "[delivery-test] pinned pre-S5 commit ${PRE_S5_COMMIT} is not in this clone." >&2
  echo "[delivery-test] the upgrade proof needs full git history — use fetch-depth: 0" >&2
  echo "[delivery-test] (checkout defaults to a shallow clone with only the tip commit)" >&2
  exit 1
fi
git -C "$REPOSITORY_ROOT" archive "$PRE_S5_COMMIT" deploy/helm/tide | tar -x -C "$PRE_S5_CHART_ROOT"
apply_tide_release "$PRE_S5_CHART_ROOT/deploy/helm/tide" no yes

kubectl rollout status deployment/"$RELEASE_NAME-tide-api" --namespace "$NAMESPACE" --timeout=180s
OLD_API_POD_RECORDS="$(api_pod_records)"
if [ -z "$OLD_API_POD_RECORDS" ]; then
  echo "[delivery-test] pinned pre-S5 release produced no API pods" >&2
  exit 1
fi
echo "[delivery-test] pinned pre-S5 API pod records (name|uid|template-hash):"
printf '%s\n' "$OLD_API_POD_RECORDS"
while IFS='|' read -r old_api_pod old_api_uid old_api_hash; do
  [ -z "$old_api_pod" ] && continue
  if ! kubectl exec --namespace "$NAMESPACE" "pod/$old_api_pod" \
    --request-timeout=15s -- node -e '
      const value = process.env.MIGRATIONS_DATABASE_URL;
      if (typeof value !== "string" || !/^postgres(?:ql)?:\/\//.test(value)) process.exit(1);
    '; then
    echo "[delivery-test] pinned pre-S5 API pod ${old_api_pod} did not carry the owner URL" >&2
    exit 1
  fi
  echo "[delivery-test] pinned pre-S5 API pod ${old_api_pod} carries MIGRATIONS_DATABASE_URL"
done <<<"$OLD_API_POD_RECORDS"

apply_tide_release "$REPOSITORY_ROOT/deploy/helm/tide" yes no
wait_for_old_api_pods_to_disappear "$OLD_API_POD_RECORDS"
NEW_API_POD_RECORDS="$(api_pod_records)"
if [ -z "$NEW_API_POD_RECORDS" ]; then
  echo "[delivery-test] S5 release produced no API pods" >&2
  exit 1
fi
NEW_API_HASH_COUNT="$(printf '%s\n' "$NEW_API_POD_RECORDS" | cut -d'|' -f3 | sort -u | wc -l | tr -d '[:space:]')"
if [ "$NEW_API_HASH_COUNT" -ne 1 ]; then
  echo "[delivery-test] S5 API pods do not share one current template hash:" >&2
  printf '%s\n' "$NEW_API_POD_RECORDS" >&2
  exit 1
fi
while IFS='|' read -r new_api_pod new_api_uid new_api_hash; do
  [ -z "$new_api_pod" ] && continue
  if printf '%s\n' "$OLD_API_POD_RECORDS" | cut -d'|' -f3 | grep -Fxq "$new_api_hash"; then
    echo "[delivery-test] S5 API pod ${new_api_pod} still uses the pre-S5 template hash ${new_api_hash}" >&2
    exit 1
  fi
done <<<"$NEW_API_POD_RECORDS"
echo "[delivery-test] S5 API pod records (name|uid|template-hash):"
printf '%s\n' "$NEW_API_POD_RECORDS"

HELM_CURRENT_VALUES="$TMP_DIR/helm-current-values.yaml"
helm get values "$RELEASE_NAME" --namespace "$NAMESPACE" --all --output yaml >"$HELM_CURRENT_VALUES"
if grep -q 'migrationsDatabaseUrl' "$HELM_CURRENT_VALUES"; then
  echo "[delivery-test] current Helm values still contain secret.migrationsDatabaseUrl" >&2
  exit 1
fi
echo "[delivery-test] current Helm values contain no secret.migrationsDatabaseUrl"

echo "[delivery-test] F60: prove the default automounted ServiceAccount token inside both workloads"
f60_prove_workloads_clean
f60_prove_watched_red_and_restore

echo "[delivery-test] step 4/7: wait for API and web deployments"
kubectl rollout status deployment/"$RELEASE_NAME-tide-api" --namespace "$NAMESPACE" --timeout=180s
kubectl rollout status deployment/"$RELEASE_NAME-tide-web" --namespace "$NAMESPACE" --timeout=180s
kubectl get pods --namespace "$NAMESPACE" -o wide
echo "[delivery-test] step 4/7: prove loadEnvironment() parsed the four F51 values"
f51_prove_parsed_api_values
echo "[delivery-test] step 4/7: prove the API database credential is least-privileged"
prove_runtime_database_role
echo "[delivery-test] step 4/7: prove every API environment credential is least-privileged"
prove_api_environment_database_credentials
echo "[delivery-test] step 4/7: prove both API credential guard controls"
prove_api_credential_guard_controls

echo "[delivery-test] step 5/7: prove Keycloak issuer and runtime configuration through ingress"
wait_for_keycloak
# Watched-red condition: changing api.keycloakIssuerUrl or KC_HOSTNAME makes
# discovery.issuer differ and this exact comparison fails before any token is
# accepted. Do not turn this into a contains/prefix check.
assert_issuer_strings
# Watched-red condition: removing the Helm web issuer override leaves the
# image's default in /config.json and this exact comparison fails. The SPA must
# receive the same browser-reachable URL as the API, at runtime.
assert_runtime_config

echo "[delivery-test] step 5/7: prove API through ingress with a real bearer token"
wait_for_ingress api /api/healthz
prove_api_readiness
prove_api_probe_paths
ACCESS_TOKEN="$(fetch_token_for_user unit-c-demo)"
if [ -z "$ACCESS_TOKEN" ]; then
  echo "[delivery-test] direct grant returned an empty bearer token" >&2
  exit 1
fi
prove_token_lifespan_declared "$ACCESS_TOKEN"
prove_me "$ACCESS_TOKEN" UNIT_C 'Đơn vị C'
echo "[delivery-test] step 5/7: prove template publish through ingress"
# The first publish keeps the existing supplied-file proof. The generated
# publish immediately after it is the D61 proof: the API writes to the separate
# workbook bucket, and a new submission forces a fresh read through that store.
PUBLISH_TOKEN="$(fetch_token_for_user parent-demo)"
prove_me "$PUBLISH_TOKEN" PARENT 'Tổng công ty'
prove_catalogue "$ACCESS_TOKEN"
prove_demo_approval "$PUBLISH_TOKEN"
mint_parent_token_at_boundary f58-revision
prove_f58_revision "$PUBLISH_TOKEN"
mint_parent_token_at_boundary period-cycle
prove_period_cycle "$PUBLISH_TOKEN"
mint_parent_token_at_boundary template-publish
prove_template_publish "$PUBLISH_TOKEN"
mint_parent_token_at_boundary template-versioning
prove_template_versioning "$PUBLISH_TOKEN"
# Watched-red condition: remove the PUT or make it point at a non-DRAFT row;
# the GET below must fail its DRAFT_SAVED marker assertion instead of claiming
# that a document was persisted. This is the proof for the authoring path.
mint_parent_token_at_boundary template-draft
prove_template_draft "$PUBLISH_TOKEN"
mint_parent_token_at_boundary template-creation
prove_template_creation "$PUBLISH_TOKEN"
echo "[delivery-test] M6: prove objective-register publish, generated result, objective report, and qualitative XLSX"
prove_m6_objective_delivery "$PUBLISH_TOKEN"
# This remains the export-storage negative proof. The workbook driver is now
# independent: set TIDE_WORKBOOK_STORAGE_DRIVER=filesystem to deliberately
# point a generated publish at the read-only image filesystem and watch the
# D61 publish/read assertion fail before the export checks.
#
# What red looks like, watched on purpose before this was committed: run with
# TIDE_EXPORT_STORAGE_DRIVER=filesystem and the poll ends
#   export poll 1/60: state=FAILED
#   export job failed: {"state":"FAILED","error":"GENERATION_FAILED"}
# A check nobody has seen fail is not a check. If you change this step, break
# it again and watch it.
mint_unit_c_token_at_boundary export
prove_export XLSX 504b unit-c-demo
# %PDF- in hex. The PDF generator loads a font file from the built image at
# request time, so this step is the only thing that proves the asset actually
# shipped. Round 21 taught this exact lesson with a filesystem write, and
# rounds 22 and 23 with a bucket and an ingress rule: a format that has never
# run in the cluster has not been delivered.
prove_export PDF 2550 unit-c-demo
prove_dev_headers_rejected
prove_audit_chain_links
prove_administration "$PUBLISH_TOKEN"
prove_submission_list "$PUBLISH_TOKEN"
prove_issuance_periods "$PUBLISH_TOKEN"
prove_f61_token_guard "$F61_D65_CONSOLIDATED_SUBMISSION_ID"
# D7-GAP — runs here because it needs what the steps above created: a PUBLISHED
# template version with bindings, and an APPROVED consolidated submission with
# its D6 pins. Both preconditions are counted before anything is attempted.
echo "[delivery-test] step 5/7: prove the approved-render write paths are refused"
prove_approved_write_paths_refused
prove_render_drift_queue_registered

echo "[delivery-test] step 6/7: prove web through ingress"
wait_for_ingress web /
prove_spa_assets_load
prove_brand_assets_load
prove_readiness_rejects_web_fallback

echo "[delivery-test] step 7/7: teardown is registered and will run on exit"
echo "[delivery-test] F51 worker timing diagnostic: ${F51_WORKER_TIMING_WITNESS}"
DELIVERY_TEST_REACHED_THE_END=1
