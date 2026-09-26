# Local delivery test

This directory contains the local Kubernetes delivery path for TIDE:

```text
Docker image -> k3d registry -> Helm release -> ingress-nginx -> HTTP/export probe
```

## Prerequisites

- Docker Desktop or Docker Engine **24+** with Buildx and the Compose plugin.
  The required shipping build is `linux/amd64`. On an ARM64 development host
  the test also builds a temporary `linux/arm64` compatibility image and
  publishes a multi-platform tag so the host-native k3d node can run the same
  delivery test. This was verified with Docker `29.5.3`, Buildx `0.34.1`, and
  Compose `5.1.4`.
- `k3d` **5.9.0**.
- `kubectl` **1.31 or newer**. The cluster is pinned to K3s
  `v1.31.14-k3s1` (Kubernetes 1.31.14).
- Helm **3.x**, and the delivery test refuses anything else. F62 pinned CI to
  `3.21.4` by SHA256 in both the `validate` and delivery jobs after F60 shipped
  `--force-conflicts` — a flag Helm 4 has and Helm 3 does not — and CI answered
  `unknown flag` the first time it ever ran that leg. `deploy/delivery-test.sh`
  now reads `helm version` and stops on any major but 3, so a laptop running
  Helm 4 must put a 3.x binary earlier on `PATH` for a local run. The chart
  itself is not the constraint; the guard's own environment is.
- Bash **3.2 or newer**, `curl`, and `git`.
- Internet access on the first run so k3d can pull K3s/ingress-nginx images
  and Helm can fetch the pinned ingress-nginx chart.

The scripts use these defaults:

| Item | Value |
|---|---|
| k3d cluster | `tide-local` |
| local registry | `tide-registry` |
| registry push endpoint | `localhost:5111` |
| registry endpoint inside k3s | `k3d-tide-registry:5111` |
| ingress host port | `8080` -> Kubernetes NodePort `30080` |
| ingress host header | `tide.example.internal` |
| ingress-nginx chart | `4.12.1` |

## Setup and test

The setup script is idempotent. It creates the registry and cluster if they do
not exist, reuses them if they do, disables the k3s Traefik default, and
installs/upgrades ingress-nginx as a NodePort service on `30080`; k3d maps
the host port to that node port through its load balancer.

```bash
bash deploy/cluster-setup.sh
```

The delivery test invokes the setup script, builds and pushes both images,
starts disposable PostgreSQL, an object store, and Keycloak dependencies,
seeds a database and published workbook, installs the chart, waits for both
product deployments, and proves a bearer-authenticated XLSX export through
ingress. It also checks the Keycloak discovery issuer and the SPA's runtime
config, and asserts that development-only identity headers are rejected.
Cleanup is registered before the first mutating step and also runs after a
failed step.

```bash
bash deploy/delivery-test.sh
```

The Helm chart does not deploy an object store. `api.exportS3Endpoint` points
at the client-operated S3-compatible service — **Ceph RGW** in production
(LGPL 2.1/GPL 2.0; `AGENTS.md` #12 governs what we *ship*, and this dev/CI
fixture is not shipped) — while the two `secret.exportS3*` values are supplied
through the Kubernetes Secret at install time. The delivery script deploys a
disposable PostgreSQL, object-store, and Keycloak fixture only for its local
proof; they are deleted with the test namespace. Compose is the
development-only alternative and starts the object store plus its bucket
provisioner for the local demo. Both fixtures run a single Ceph RGW container
— MinIO withdrew its public images in 2026-09 — bootstrapped by
`deploy/object-store/bootstrap.sh`. The Kubernetes and CI fixtures are
ephemeral on purpose (`OBJECT_STORE_OSD_BACKEND=memstore`: no persistent
volume, a fresh container every run, reseeded each time and never the store of
record). Compose is different: the founder's PoC runs on a laptop that gets
rebooted, so its `object-store` service keeps bootstrap.sh's default
`bluestore` backend — a regular file inside the named volume
`object-store-data` — and survives `restart`, `stop`/`start` and `down`
(without `-v`)/`up -d`; see that file for how.

The chart accepts only the API's least-privileged runtime database credential.
The schema-owner credential belongs in the operator's external migration or
bootstrap process and must not be copied into Helm values. Operators upgrading
from a release that set `secret.migrationsDatabaseUrl` must remove that value
from their values file and pass it directly to that external process instead;
the S5 upgrade must use sanitized values or `--reset-values`, never
`--reuse-values`. Helm retains old revision manifests, so rolling back to a
pre-S5 revision restores the old credential-bearing API environment.

To verify the guard is real, run `TIDE_EXPORT_STORAGE_DRIVER=filesystem bash
deploy/delivery-test.sh` once: the export step must go red with a failed export
after the API tries to write on the read-only cluster filesystem. The normal
run uses the object store and must reach `DONE` and download a non-trivial XLSX.

## One-time pg-boss 7 to 12 upgrade

pg-boss owns the `pgboss` schema. pg-boss 12 cannot migrate the schema created
by pg-boss 7, so do not add pg-boss tables or a forged version bridge to
`packages/db/migrations`. This is a one-time pre-pilot maintenance operation;
stop the API first so no worker writes to the schema while it is being reset:

```bash
docker compose stop api
docker compose exec -T postgres psql -U tide -d tide -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
DROP SCHEMA IF EXISTS pgboss CASCADE;
CREATE SCHEMA pgboss;
COMMIT;
SQL
docker compose start api
```

This drops only pg-boss work tickets. In-flight export jobs are lost; the TIDE
truth remains in `export_request`, including every submitted request and its
current state. On the next API startup the export worker compares pending
`QUEUED`/`RUNNING` rows with the new queue and marks rows with no matching job
`FAILED` with `WORKER_LOST`. A row whose job survived is left alone. The
one-time SQL has been exercised against a disposable database carrying the
pg-boss 7 schema before starting pg-boss 12; the delivery path starts from a
fresh database and does not run this step.

## Local authenticated demo

The Compose Keycloak service imports `deploy/keycloak/tide-realm.json` on its
first start. The realm contains the `tide-api` public client, the public
`tide-web` code-plus-PKCE client, and four demo users whose subjects are also
seeded into `app_user`. The demo password is `tide-demo-password` for each
user. Compose publishes Keycloak as `keycloak.localhost:8081`: browsers resolve
the `.localhost` name to the host, while Docker resolves the same name to the
Keycloak service, so the token issuer stays identical on both sides.

After the three database/bootstrap commands documented in `/AGENTS.md`, start
the stack and obtain a token for the parent user:

```bash
export DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:5432/tide
mkdir -p var/exports
docker compose up -d
pnpm -F @tide/db migrate
pnpm -F @tide/db seed
NODE_ENV=development PORT=3117 \
  DATABASE_URL="$DATABASE_URL" \
  KEYCLOAK_ISSUER_URL=http://keycloak.localhost:8081/realms/tide \
  KEYCLOAK_AUDIENCE=tide-api \
  WORKBOOK_STORAGE_DRIVER=minio \
  WORKBOOK_S3_BUCKET=tide-workbooks \
  EXPORT_S3_ENDPOINT=http://127.0.0.1:9000 \
  EXPORT_S3_REGION=us-east-1 \
  EXPORT_S3_ACCESS_KEY_ID=tide-object-store \
  EXPORT_S3_SECRET_ACCESS_KEY=tide_object_store_password \
  EXPORT_STORAGE_DRIVER=filesystem \
  EXPORT_DIRECTORY="$PWD/var/exports" \
  pnpm -F api publish:demo

TOKEN="$(curl -fsS -X POST http://keycloak.localhost:8081/realms/tide/protocol/openid-connect/token \
  -d client_id=tide-api \
  -d grant_type=password \
  -d username=parent-demo \
  -d password=tide-demo-password | node -e "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>process.stdout.write(JSON.parse(s).access_token))")"
curl -fsS -H "Authorization: Bearer $TOKEN" http://127.0.0.1:3000/submissions
```

The API does not contact Keycloak while booting. `/healthz` is unauthenticated;
the first bearer request fetches and caches the realm JWKS. If that fetch is
unavailable, authenticated routes return `503` while the process remains
healthy.

Use `TIDE_KEEP_CLUSTER=1` to retain the cluster and registry for debugging;
the Helm release and test namespace are still removed. The main knobs are
`TIDE_CLUSTER_NAME`, `TIDE_REGISTRY_NAME`, `TIDE_REGISTRY_PORT`,
`TIDE_INGRESS_PORT`, `TIDE_INGRESS_NODE_PORT`, `TIDE_IMAGE_TAG`, and
`TIDE_K3S_IMAGE`.

The test uses `curl --resolve` so the request carries the chart’s ingress host
without requiring a `/etc/hosts` edit. The local test disables the chart’s
TLS redirect because the local ingress has no TLS certificate; production
values remain unchanged.

## Production authentication contract

A real deployment supplies a browser-reachable Keycloak issuer URL, byte
identical in the API's `KEYCLOAK_ISSUER_URL` and the SPA's runtime
`/config.json`; the API audience is `tide-api`. The deployment also provisions
the matching `app_user.external_subject` rows with their tenant, entity, and
role mapping. The throwaway Keycloak in `delivery-test.sh` exercises this
contract without putting Keycloak in the product Helm chart.
