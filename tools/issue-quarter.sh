#!/usr/bin/env bash
set -Eeuo pipefail

# Issue an already-generated objective result template to one entity for one
# quarter, against a running migration stack (tools/migration-up.sh).
#
# BRIEF-U2 added a screen for this (Mẫu biểu → Phát hành kỳ, PARENT_APPROVER
# only), so this script is no longer the only way to issue a period. It stays
# as the terminal path — the only one that works when nobody is signed in.
# Everything here goes through the real product API with a real Keycloak
# token — no dev headers, no SQL writes. The database is read only to turn
# codes you know (a unit code, a quarter code) into the ids the API wants.
#
# Usage: tools/issue-quarter.sh <ENTITY_CODE> <QUARTER_CODE>
#   e.g. tools/issue-quarter.sh KHDT 2026-Q3
#
# It asks for the parent approver's password and never echoes or stores it.
# Set TIDE_ISSUE_PASSWORD to skip the prompt (your shell history will hold it).

entity_code=${1:-}
quarter_code=${2:-}
if [[ -z "$entity_code" || -z "$quarter_code" ]]; then
  echo 'Usage: tools/issue-quarter.sh <ENTITY_CODE> <QUARTER_CODE>' >&2
  exit 1
fi

tenant_code=${TIDE_ISSUE_TENANT:-MIGRATION_2026}
username=${TIDE_ISSUE_USER:-parent-demo}
postgres_container=${TIDE_ISSUE_POSTGRES:-tide-migration-postgres-1}
api_base=${TIDE_ISSUE_API:-http://localhost:8080/api}
keycloak_base=${TIDE_ISSUE_KEYCLOAK:-http://keycloak.localhost:8081}

for binary in docker curl; do
  command -v "$binary" >/dev/null || { echo "missing prerequisite: $binary" >&2; exit 1; }
done
docker ps --format '{{.Names}}' | grep -qx "$postgres_container" \
  || { echo "the migration stack is not running (no container ${postgres_container}); run tools/migration-up.sh first" >&2; exit 1; }

psql() { docker exec -i "$postgres_container" psql -U tide -d tide -At -c "$1"; }

# One row: the four ids the issuance needs, plus the template version that was
# generated for exactly this entity and quarter. Picking the version by its own
# issuance scope is what makes the script refuse a mismatch instead of issuing
# the wrong form: an ungenerated quarter simply has no row here.
read -r tv_id period_id scenario_id hv_id entity_id <<<"$(psql "
  SELECT scope.tv_id, period.period_id, scenario.scenario_id, hv.hv_id, entity.entity_id
    FROM tenant
    JOIN entity ON entity.tenant_id = tenant.tenant_id AND entity.code = '${entity_code}'
    JOIN period ON period.tenant_id = tenant.tenant_id AND period.code = '${quarter_code}'
    JOIN scenario ON scenario.tenant_id = tenant.tenant_id AND scenario.kind = 'PLAN'
    JOIN hierarchy_version hv ON hv.tenant_id = tenant.tenant_id AND hv.status = 'ACTIVE'
    JOIN template_version_issuance_scope scope
      ON scope.tenant_id = tenant.tenant_id
     AND scope.entity_id = entity.entity_id
     AND scope.period_id = period.period_id
    JOIN template_version tv ON tv.tv_id = scope.tv_id AND tv.status = 'PUBLISHED'
   WHERE tenant.code = '${tenant_code}'
   ORDER BY tv.published_at DESC NULLS LAST
   LIMIT 1
" | tr '|' ' ')"

if [[ -z "${tv_id:-}" ]]; then
  echo "no published result template is scoped to ${entity_code} / ${quarter_code}." >&2
  echo "Generate it first: Mẫu biểu → tạo bản nháp → Sinh biểu mẫu kết quả mục tiêu." >&2
  exit 1
fi

if [[ -n "${TIDE_ISSUE_PASSWORD:-}" ]]; then
  password=$TIDE_ISSUE_PASSWORD
else
  read -rsp "Password for ${username}: " password
  echo
fi

token=$(curl -sS -X POST "${keycloak_base}/realms/tide/protocol/openid-connect/token" \
  -d grant_type=password -d client_id=tide-api \
  -d "username=${username}" --data-urlencode "password=${password}" \
  | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')
unset password
[[ -n "$token" ]] || { echo 'could not obtain a token — check the username and password' >&2; exit 1; }

response=$(curl -sS -w '\n%{http_code}' -X POST "${api_base}/issuances" \
  -H "Authorization: Bearer ${token}" -H 'Content-Type: application/json' \
  -d "{\"tvId\":\"${tv_id}\",\"periodId\":\"${period_id}\",\"scenarioId\":\"${scenario_id}\",\"hvId\":\"${hv_id}\",\"entityId\":\"${entity_id}\"}")
status=$(printf '%s' "$response" | tail -n1)
body=$(printf '%s' "$response" | sed '$d')

if [[ "$status" != 2* ]]; then
  echo "issuance failed (HTTP ${status}): ${body}" >&2
  exit 1
fi
echo "issued ${entity_code} / ${quarter_code}"
echo "$body"
