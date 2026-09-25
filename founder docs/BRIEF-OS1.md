# BRIEF-OS1 — replace the MinIO fixture in dev and CI with a maintained S3 server

**Version 1.** Implementation round. Target model: **Sonnet 5** (Claude
subagent), effort high.

## Revision

**v1.** Measured against local `main` at `ee4fbe5`. The planning commit that
adds this brief and its prompt is necessarily one commit later; record that SHA
as your base.

Read in full: `AGENTS.md`, `apps/api/AGENTS.md`, `deploy/README.md`, `MEMORY.md`,
and `ENGINEERING-DECISIONS.md` **D55** (why the API uses the `minio` npm SDK)
and **D61** (why workbooks live in the object store).

## Why

MinIO withdrew its public images in two steps: the Docker Hub repositories
`minio/minio` and `minio/mc` went around 2026-09-11, and anonymous pulls from
`quay.io/minio/*` stopped around 2026-09-25. CI run `36092661007` (commit
`da29382`) failed in `Kubernetes delivery path` at the F74 preflight,
`deploy/delivery-test.sh:133-143`, with `dependency image unavailable:
quay.io/minio/minio:RELEASE.2024-11-07T00-52-20Z@sha256:ac5918…`. Every other
job was green. The same `docker manifest inspect` fails from the orchestrator's
laptop for both images on both registries, and `docker.io/minio/minio:latest`
answers `denied`. The copies cached on the laptop are **arm64 only**, so
mirroring them cannot serve the amd64 CI runner.

**The product does not ship MinIO.** The Helm chart never deployed it
(`deploy/README.md:66`). The production target is now the client's **Ceph RGW**
(the founder said so on 2026-09-25; it replaces the MinIO in R8). MinIO
appears only as a **test and development fixture**: Compose, the delivery
test's dependency manifests, and the scripts around them. The PoC runs on the
founder's machine. This round replaces the fixture only.

**What the API needs from any S3 server.** The API talks S3 through the `minio`
npm SDK (Apache-2.0, `apps/api/package.json:31`), and it uses four operations:
`putObject`, `getObject`, `statObject` and `removeObject`
(`apps/api/src/binding/file-store.ts`, `apps/api/src/export/file-store.ts`).
Two behaviours are server-dependent, and the fixture must reproduce both:

1. **A missing object answers an error whose `code` is in `MISSING_OBJECT_CODES`**
   = `NoSuchKey | NoSuchObject | NotFound`
   (`binding/file-store.ts:123`, `export/file-store.ts:104`). The workbook
   store's write-once rule depends on this: `writeJson` calls `statObject`
   first and treats only a missing-object code as "free to write"
   (`binding/file-store.ts:190-197`). A server that answers a different code
   turns every publish into `FILE_STORE_UNAVAILABLE`.
2. **A missing bucket is *not* a missing object.** `NoSuchBucket` is deliberately
   outside the set (`export/file-store.ts:100-102, 113-118`), so a missing
   bucket must surface as `FILE_STORE_UNAVAILABLE`, not `FILE_NOT_FOUND`.

**No existing test exercises a real server.** `binding.file-store.test.ts` and
`export.file-store.test.ts` use a `vi.fn` client factory. The only real-server
proof today is `demo-up.sh` and the delivery test, and both reach these
behaviours only indirectly.

## What to build

### Part A — choose the server, by measurement, against criteria fixed now

Try the candidates **in this order** and **stop at the first one that meets every
criterion**. Record each attempt, with the numbers, in the handback.

1. **Ceph RGW** — the production target, so a pass here is worth most. The
   image is `quay.io/ceph/ceph:v19.2.3` (multi-arch). **Timebox: 60 minutes.** A
   single-container RGW normally needs a monitor, a manager and an OSD
   bootstrapped first. If you cannot make it meet C2 and C3 inside the timebox,
   record what you measured and move on. Do not use `quay.io/ceph/demo`: its
   manifest lists no architecture, so C1 cannot be shown.
2. **SeaweedFS** — `docker.io/chrislusf/seaweedfs:3.97`, running its S3 gateway.
3. **Versity S3 Gateway** — `docker.io/versity/versitygw:v1.0.16`, POSIX backend.

**Criteria, pre-committed. Do not loosen any of them after measuring:**

- **C1:** an image the project itself publishes, with both `linux/amd64` and
  `linux/arm64`, pinned by **digest** everywhere it appears.
- **C2:** one container, no `privileged`, no host devices, no host networking —
  so it runs unchanged under Compose and in the delivery test's k3d namespace.
- **C3:** ready (its health or readiness endpoint answering) within **60
  seconds** of container start on the laptop, with the image already pulled.
  Report the measured time.
- **C4:** the conformance test from Part C passes against it.
- **C5:** both buckets (`tide-exports`, `tide-workbooks`) can be created
  without the `mc` client. Use the server's own mechanism, or a one-shot
  container you can pin by digest, or the API image already present in the
  stack.

If **no** candidate meets all five, stop and report; do not pick the "closest".

### Part B — replace the fixture everywhere it is used

The set, found with `grep -ril minio` at `ee4fbe5`. Leave out `founder docs/`
history, `pnpm-lock.yaml`, and `apps/`, which is out of scope below. Every file
here must end with **no** reference to a MinIO image or to `mc`:

| File | What is there now |
|---|---|
| `docker-compose.yml` | the `minio` and `minio-init` services (`:62-102`), the `minio-data` volume (`:220`), and the API environment `EXPORT_S3_*` pointing at `http://minio:9000` (`:141`, `:169-174`) |
| `deploy/delivery-dependencies.yaml` | the storage Secret with `MINIO_ROOT_*` (`:7-13`), the `minio` Service (`:80-90`) and Deployment (`:92-134`), and the `minio-bucket` Job (`:136-166`) |
| `deploy/delivery-test.sh` | `F74_MINIO_*_REFERENCE` (`:36-37`) and their preflight (`:133-143`); `DELIVERY_S3_*` (`:30-35`); the `minio-bucket` log dump (`:3457`); the rollout and wait lines (`:9085-9102`) |
| `tools/delivery-test-tests/check-delivery-test.mjs` | the F74 guard (`:14-150`), which pins both references to `quay.io/minio` |
| `tools/demo-up.sh` | the startup, health and bucket waits (`:205-218`), and the demo-workbook reset that deletes ten seed objects with `mc rm` (`:238-256`) |
| `tools/migration-up.sh` | the startup and health waits (`:187-200`) and the loader's credentials (`:238-257`) |
| `tools/p5-measure.mjs` | `minioWorkbookStore()`, which points at host `minio` (`:71-77`) |
| `tools/deployment-surface-check.mjs` | the Compose environment it expects (`:54-80`) and the `MINIO_ROOT_*` names (`:310-311`) |
| `tools/agent/dispose.sh`, `tools/agent/worktree.sh` | comments that name MinIO (`dispose.sh:8, 47, 66`; `worktree.sh:105, 113, 118`) |
| `deploy/README.md` | the dependency description (`:55-86`, `:138-143`) |
| `AGENTS.md` | the stack table row `Files: IFileStore → MinIO/S3` (`:35`) — make it `IFileStore → S3 (the client runs Ceph RGW)` |

**Keep the F74 guard's invariants when you rewrite it.** Every fixture image is
pinned by digest; the same reference appears on every surface (Compose and
Kubernetes); and the preflight resolves each reference before the cluster is
built. Keep its negative fixtures and their watched-red property: a mismatched
reference, an unpinned tag and an unresolvable digest must each still fail.
**A preflight that cannot resolve an image must say which image, as it does
now.** That message is the only reason run `36092661007` could be read in one
line.

**Names that stay.** The value `minio` of `WORKBOOK_STORAGE_DRIVER` and
`EXPORT_STORAGE_DRIVER`, the `EXPORT_S3_*` variable names, and the class names
`MinioWorkbookFileStore` and `MinioExportFileStore` name the **SDK**, not the
server, and they are part of the chart's contract (`deploy/helm/tide/values.yaml:27, 61`).
Do not rename them. Rename the **Compose service, volume and credential
variables** to neutral names, since a service called `minio` running something
else is a lie the next reader pays for. Keep the host port `127.0.0.1:9000`,
which the scripts and `deploy/README.md` use.

### Part C — a conformance test through the product's own store classes

Add `apps/api/test/object-store.conformance.test.ts`. It drives the real
`MinioWorkbookFileStore` and `MinioExportFileStore`, **not** the raw SDK,
against a live server, and proves the following:

1. A workbook round trip: `writeJson` then `readJson` returns the value.
2. A second `writeJson` to the same id fails with `FILE_ALREADY_EXISTS`. This
   proves `statObject` on an existing key succeeds.
3. `readJson` of an absent id fails with `FILE_NOT_FOUND`. This proves the
   missing-object code is in the set, from `getObject`.
4. A first `writeJson` to a fresh id succeeds. This proves `statObject` on an
   absent key yields a code in the set, from the `statObject` path, which is a
   different branch from case 3.
5. The export store: `write`, `open`, and a byte-for-byte read-back; then
   `delete`, and `open` fails with `FILE_NOT_FOUND`.
6. **The decoy: a store configured with a bucket that does not exist.**
   `readJson` and the export store's `open` must fail with
   `FILE_STORE_UNAVAILABLE`, not `FILE_NOT_FOUND`. Both are `getObject`, whose
   error carries a body and therefore a real code. Without this case, a server
   that answers `NotFound` for everything passes cases 1–5. Do **not** assert
   the code for `writeJson` or `write` against a missing bucket. `statObject`
   is a HEAD request with no body, so the SDK may synthesise `NotFound` for a
   missing bucket, and export `write` maps every failure to
   `FILE_WRITE_FAILED` (`export/file-store.ts:134-146`). Assert only that each
   rejects, and record the code you saw in the handback. It is evidence for
   part 2, not a defect for this round.

**Something must run it.** A test that skips when its endpoint variable is unset
never runs in CI unless CI sets that variable (`AGENTS.md`, "A guard that is
never run is not a guard"). Wire it so it runs on **every push**. One way: add
the chosen server as a service container in `ci.yml`'s `validate` job, beside
`postgres` (`ci.yml:23-29`), and set the endpoint variable there. If you wire it
differently, say what runs it and show the CI log line that proves it ran.
When the endpoint variable is unset locally, the test must say so in its
output. A silent skip reads as a pass.

This test is also what the orchestrator will point at the client's Ceph later,
so keep its endpoint, credentials, region and TLS settings environment-driven.

## Out of scope — do not touch

- Anything under `apps/api/src/`, `apps/web/`, `packages/`, and
  `deploy/helm/`. The `minio` npm dependency stays.
- A CA-bundle parameter for the chart. That is part 2, when the client's Ceph
  arrives.
- **The founder's running stack `tide-migration`** and its volumes: its
  workbooks live in the old `minio-data` volume. Moving them to the new server
  is the orchestrator's step after merge, not yours. Never run `docker compose`
  against project `tide-migration`.
- Copying or mirroring any MinIO image.

## Acceptance

1. Part A: the attempt log, with measured numbers for every candidate tried,
   and C1–C5 shown for the one chosen.
2. `grep -ril 'minio/minio\|minio/mc\|quay.io/minio\|\bmc \(alias\|mb\|rm\)'`
   over the Part B set returns nothing.
3. **A clean `./tools/demo-up.sh` from your worktree reaches its success line**,
   with the new server and no MinIO image involved. Before running it, list
   `docker images` and show that the new server's image was pulled by digest.
   Then `./tools/demo-down.sh`.
4. The conformance test green against the chosen server. Then break the
   fixture on purpose and watch it go red, once per case family: point the
   bucket at a missing one while the expected code stays `FILE_NOT_FOUND`, and
   make the store map every error to missing. Restore, and rerun green.
5. `node tools/delivery-test-tests/check-delivery-test.mjs` green, with its
   negative fixtures watched red as above.
6. `node tools/deployment-surface-check.mjs` green.
7. The delivery test: see Machine state for whether you run it.
8. `pnpm lint && pnpm typecheck && pnpm -F api test` green.

## Ask first — stop, do not decide

- Any change under `apps/api/src/`, `packages/`, or `deploy/helm/`.
- A new npm dependency.
- Loosening C1–C5, or choosing a server that misses one.
- A fixture image that is not published by the server's own project.

Everything else is ordinary ambiguity: rule on it and record
`Ruling: <decision> — <reason> — <cost if wrong>`.

## Machine state

*(Filled in by the orchestrator at handoff.)*
