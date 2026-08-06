#!/bin/sh
set -eu

api_base_url="${TIDE_API_BASE_URL:-/api}"
keycloak_issuer_url="${TIDE_KEYCLOAK_ISSUER_URL:-http://localhost:8081/realms/tide}"
keycloak_client_id="${TIDE_KEYCLOAK_CLIENT_ID:-tide-web}"
api_proxy_target="${TIDE_API_PROXY_TARGET:-http://127.0.0.1:3000/}"

json_escape() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'
}

escaped_api_base_url="$(json_escape "$api_base_url")"
escaped_keycloak_issuer_url="$(json_escape "$keycloak_issuer_url")"
escaped_keycloak_client_id="$(json_escape "$keycloak_client_id")"

printf '{"apiBaseUrl":"%s","keycloak":{"issuerUrl":"%s","clientId":"%s"}}\n' \
  "$escaped_api_base_url" "$escaped_keycloak_issuer_url" "$escaped_keycloak_client_id" \
  > /tmp/tide-runtime-config.json

sed "s|__TIDE_API_PROXY_TARGET__|$api_proxy_target|g" /etc/nginx/nginx.conf > /tmp/tide-nginx.conf

exec nginx -c /tmp/tide-nginx.conf -g 'daemon off;'
