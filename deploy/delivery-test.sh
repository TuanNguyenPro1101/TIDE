#!/usr/bin/env bash

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPOSITORY_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

CLUSTER_NAME="${TIDE_CLUSTER_NAME:-tide-local}"
REGISTRY_NAME="${TIDE_REGISTRY_NAME:-tide-registry}"
REGISTRY_PORT="${TIDE_REGISTRY_PORT:-5111}"
PUBLISH_REGISTRY="${TIDE_REGISTRY_HOST:-localhost}:${REGISTRY_PORT}"
CLUSTER_REGISTRY="${TIDE_REGISTRY_ENDPOINT:-k3d-${REGISTRY_NAME}:${REGISTRY_PORT}}"
INGRESS_HOST="${TIDE_INGRESS_HOST:-tide.example.internal}"
INGRESS_PORT="${TIDE_INGRESS_PORT:-8080}"
NAMESPACE="${TIDE_NAMESPACE:-tide-delivery}"
RELEASE_NAME="${TIDE_RELEASE_NAME:-tide-delivery}"
IMAGE_TAG="${TIDE_IMAGE_TAG:-delivery-$(git -C "$REPOSITORY_ROOT" rev-parse --short HEAD 2>/dev/null || echo local)}"
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/tide-delivery.XXXXXX")"

CLUSTER_WAS_PRESENT=0
REGISTRY_WAS_PRESENT=0
CLUSTER_READY=0

BUILD_PLATFORM="linux/amd64"
DOCKER_ARCH=""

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

registry_exists() {
  k3d registry list 2>/dev/null | awk -v expected="$REGISTRY_NAME" \
    '$1 == expected || $1 == "k3d-" expected { found = 1 } END { exit(found ? 0 : 1) }'
}

cluster_exists() {
  k3d cluster list 2>/dev/null | awk -v expected="$CLUSTER_NAME" \
    '$1 == expected { found = 1 } END { exit(found ? 0 : 1) }'
}

diagnostics() {
  if [ "$CLUSTER_READY" -ne 1 ]; then
    return 0
  fi

  echo "[delivery-test] cluster diagnostics:" >&2
  kubectl get pods --all-namespaces -o wide >&2 || true
  kubectl get events --all-namespaces --sort-by=.lastTimestamp >&2 || true
  kubectl describe deployment --namespace "$NAMESPACE" \
    "$RELEASE_NAME-tide-api" "$RELEASE_NAME-tide-web" >&2 || true
}

on_error() {
  status=$?
  trap - ERR
  echo "[delivery-test] FAILED at line ${BASH_LINENO[0]}: ${BASH_COMMAND}" >&2
  diagnostics
  exit "$status"
}

cleanup() {
  status=$?
  set +e
  trap - EXIT ERR

  echo "[delivery-test] cleaning Helm release and namespace"
  helm uninstall "$RELEASE_NAME" --namespace "$NAMESPACE" --wait --timeout 120s >/dev/null 2>&1 || true
  kubectl delete namespace "$NAMESPACE" --wait=true --timeout=120s >/dev/null 2>&1 || true

  if [ "${TIDE_KEEP_CLUSTER:-0}" = "1" ]; then
    echo "[delivery-test] retaining cluster and registry because TIDE_KEEP_CLUSTER=1"
  else
    if [ "$CLUSTER_WAS_PRESENT" -eq 0 ]; then
      k3d cluster delete "$CLUSTER_NAME" >/dev/null 2>&1 || true
    fi
    if [ "$REGISTRY_WAS_PRESENT" -eq 0 ]; then
      k3d registry delete "$REGISTRY_NAME" >/dev/null 2>&1 || true
    fi
  fi

  rm -rf "$TMP_DIR"
  if [ "$status" -eq 0 ]; then
    echo "[delivery-test] completed and cleaned up"
  else
    echo "[delivery-test] cleanup completed after failure (exit $status)" >&2
  fi
  exit "$status"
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

  while [ "$attempt" -le 60 ]; do
    if probe_ingress "$label" "$path"; then
      return 0
    fi
    sleep 2
    attempt=$((attempt + 1))
  done

  echo "[delivery-test] timed out waiting for ${label} through ingress" >&2
  return 1
}

require_command docker
require_command k3d
require_command kubectl
require_command helm
require_command curl
require_command git

DOCKER_ARCH="$(docker info --format '{{.Architecture}}')"

if cluster_exists; then
  CLUSTER_WAS_PRESENT=1
fi
if registry_exists; then
  REGISTRY_WAS_PRESENT=1
fi

if [ "$CLUSTER_WAS_PRESENT" -eq 1 ] && [ "$REGISTRY_WAS_PRESENT" -eq 0 ]; then
  echo "[delivery-test] refusing an existing cluster without the expected k3d registry; use a clean cluster or run cluster-setup.sh first" >&2
  exit 1
fi

trap on_error ERR
trap cleanup EXIT

echo "[delivery-test] image tag=$IMAGE_TAG publish-registry=$PUBLISH_REGISTRY cluster-registry=$CLUSTER_REGISTRY platform=$BUILD_PLATFORM"

echo "[delivery-test] step 1/7: build API image (platform=$BUILD_PLATFORM)"
docker build --platform "$BUILD_PLATFORM" \
  --file "$REPOSITORY_ROOT/apps/api/Dockerfile" \
  --tag "$API_IMAGE" \
  "$REPOSITORY_ROOT"

echo "[delivery-test] step 1/7: build web image (platform=$BUILD_PLATFORM)"
docker build --platform "$BUILD_PLATFORM" \
  --build-arg VITE_API_BASE_URL=/api \
  --file "$REPOSITORY_ROOT/apps/web/Dockerfile" \
  --tag "$WEB_IMAGE" \
  "$REPOSITORY_ROOT"

if [ "$DOCKER_ARCH" = "aarch64" ] || [ "$DOCKER_ARCH" = "arm64" ]; then
  echo "[delivery-test] Docker host is $DOCKER_ARCH; build ARM64 compatibility images for the local k3d node"

  docker tag "$API_IMAGE" "$API_AMD64_IMAGE"
  docker tag "$WEB_IMAGE" "$WEB_AMD64_IMAGE"

  echo "[delivery-test] step 1/7: build API compatibility image (platform=linux/arm64)"
  docker build --platform linux/arm64 \
    --file "$REPOSITORY_ROOT/apps/api/Dockerfile" \
    --tag "$API_ARM64_IMAGE" \
    "$REPOSITORY_ROOT"

  echo "[delivery-test] step 1/7: build web compatibility image (platform=linux/arm64)"
  docker build --platform linux/arm64 \
    --build-arg VITE_API_BASE_URL=/api \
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

echo "[delivery-test] step 3/7: install Helm release"
helm upgrade --install "$RELEASE_NAME" "$REPOSITORY_ROOT/deploy/helm/tide" \
  --namespace "$NAMESPACE" \
  --create-namespace \
  --set-string "api.image.repository=${CLUSTER_REGISTRY}/tide-api" \
  --set-string "api.image.tag=${IMAGE_TAG}" \
  --set-string api.image.pullPolicy=Always \
  --set-string "web.image.repository=${CLUSTER_REGISTRY}/tide-web" \
  --set-string "web.image.tag=${IMAGE_TAG}" \
  --set-string web.image.pullPolicy=Always \
  --set-string "ingress.host=${INGRESS_HOST}" \
  --set-string 'ingress.annotations.nginx\.ingress\.kubernetes\.io/ssl-redirect=false' \
  --wait \
  --timeout 180s

echo "[delivery-test] step 4/7: wait for API and web deployments"
kubectl rollout status deployment/"$RELEASE_NAME-tide-api" --namespace "$NAMESPACE" --timeout=180s
kubectl rollout status deployment/"$RELEASE_NAME-tide-web" --namespace "$NAMESPACE" --timeout=180s
kubectl get pods --namespace "$NAMESPACE" -o wide

echo "[delivery-test] step 5/7: prove API through ingress"
wait_for_ingress api /api/healthz

echo "[delivery-test] step 6/7: prove web through ingress"
wait_for_ingress web /

echo "[delivery-test] step 7/7: teardown is registered and will run on exit"
