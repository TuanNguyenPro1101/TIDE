#!/usr/bin/env bash

set -Eeuo pipefail

CLUSTER_NAME="${TIDE_CLUSTER_NAME:-tide-local}"
REGISTRY_NAME="${TIDE_REGISTRY_NAME:-tide-registry}"
REGISTRY_PORT="${TIDE_REGISTRY_PORT:-5111}"
REGISTRY_ENDPOINT="${TIDE_REGISTRY_ENDPOINT:-k3d-${REGISTRY_NAME}:${REGISTRY_PORT}}"
INGRESS_PORT="${TIDE_INGRESS_PORT:-8080}"
INGRESS_NODE_PORT="${TIDE_INGRESS_NODE_PORT:-30080}"
# Pin the K3s release while letting Docker select the host-native node
# architecture. The delivery test publishes an ARM64 compatibility manifest
# on ARM64 development hosts so these nodes can run the amd64 build too.
K3S_IMAGE="${TIDE_K3S_IMAGE:-rancher/k3s:v1.31.14-k3s1}"
INGRESS_NGINX_CHART_VERSION="${TIDE_INGRESS_NGINX_CHART_VERSION:-4.12.1}"
KUBE_CONTEXT="k3d-${CLUSTER_NAME}"

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "[cluster-setup] missing prerequisite: $1" >&2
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

# The ingress-nginx install/rollout steps below have failed locally on a
# plain "context deadline exceeded" with no indication of why. Every
# diagnostic here is best-effort (`|| true`): it must never mask the
# original failure, only explain it.
diagnose_ingress_nginx_failure() {
  echo "[cluster-setup] ingress-nginx step failed; collecting diagnostics" >&2
  kubectl get pods --namespace ingress-nginx -o wide >&2 || true
  local events
  events="$(kubectl describe pods --namespace ingress-nginx 2>/dev/null | sed -n '/^Events:/,$p')" || true
  echo "$events" >&2
  if printf '%s\n' "$events" | grep -Eq 'ErrImagePull|ImagePullBackOff'; then
    echo "[cluster-setup] hint: the controller image pull failed outright — check registry reachability from the node, not the chart" >&2
  elif printf '%s\n' "$events" | grep -wq Pulling \
    && ! printf '%s\n' "$events" | grep -wq Pulled; then
    echo "[cluster-setup] hint: the controller image pull had not finished within the timeout — this looks like network/pull speed, not the chart" >&2
  fi
}

require_command docker
require_command k3d
require_command kubectl
require_command helm

echo "[cluster-setup] cluster=$CLUSTER_NAME registry=$REGISTRY_ENDPOINT ingress-port=$INGRESS_PORT"

if registry_exists; then
  echo "[cluster-setup] reusing registry $REGISTRY_NAME"
else
  echo "[cluster-setup] creating registry $REGISTRY_NAME"
  k3d registry create "$REGISTRY_NAME" --port "0.0.0.0:${REGISTRY_PORT}"
fi

if cluster_exists; then
  echo "[cluster-setup] reusing cluster $CLUSTER_NAME"
  k3d cluster start "$CLUSTER_NAME" --wait --timeout 180s
else
  echo "[cluster-setup] creating cluster $CLUSTER_NAME with $K3S_IMAGE"
  k3d cluster create "$CLUSTER_NAME" \
    --image "$K3S_IMAGE" \
    --servers 1 \
    --agents 1 \
    --registry-use "$REGISTRY_ENDPOINT" \
    --port "${INGRESS_PORT}:${INGRESS_NODE_PORT}@loadbalancer" \
    --k3s-arg "--disable=traefik@server:0" \
    --wait \
    --timeout 180s
fi

kubectl config use-context "$KUBE_CONTEXT" >/dev/null
kubectl cluster-info --request-timeout=30s

echo "[cluster-setup] installing ingress-nginx chart $INGRESS_NGINX_CHART_VERSION"
helm repo add ingress-nginx https://kubernetes.github.io/ingress-nginx --force-update >/dev/null
helm repo update >/dev/null
if ! helm upgrade --install ingress-nginx ingress-nginx/ingress-nginx \
  --namespace ingress-nginx \
  --create-namespace \
  --version "$INGRESS_NGINX_CHART_VERSION" \
  --set controller.kind=Deployment \
  --set controller.service.type=NodePort \
  --set controller.service.nodePorts.http="$INGRESS_NODE_PORT" \
  --set controller.service.nodePorts.https=30443 \
  --set controller.admissionWebhooks.enabled=false \
  --wait \
  --timeout 180s; then
  diagnose_ingress_nginx_failure
  exit 1
fi

if ! kubectl rollout status deployment/ingress-nginx-controller \
  --namespace ingress-nginx \
  --timeout=180s; then
  diagnose_ingress_nginx_failure
  exit 1
fi

kubectl get nodes -o wide
kubectl get pods --namespace ingress-nginx -o wide
echo "[cluster-setup] ready: http://127.0.0.1:${INGRESS_PORT} with Host tide.example.internal"
