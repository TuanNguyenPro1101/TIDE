# BRIEF-OS1 — replace the MinIO fixture in dev and CI with a maintained S3 server

**Version 2.** Implementation round. Target model: **Sonnet 5** (Claude
subagent), effort high.

## Revision

**v2.** A second-model review found nineteen faults. Each was checked against
the source, and all are fixed below. The decision itself is unchanged.

**v1.** Measured against local `main` at `ee4fbe5`. The planning commit that
adds this brief and its prompt is necessarily later than that; record the SHA
your worktree starts from as your base.

Read in full: `AGENTS.md`, `apps/api/AGENTS.md`, `deploy/README.md`, `MEMORY.md`,
`founder docs/REPORT-F74.md`, and `ENGINEERING-DECISIONS.md` **D55** (why the
API uses the `minio` npm SDK) and **D61** (why workbooks live in the object
store).

## Changed from v1

**Machine and proof**
- v1 asked for a demo stack on ports the founder's stack holds. Machine state
  now says what is free.
- v1 left the Kubernetes surface unprovable without Helm 3. There is now a
  Helm-free k3d leg, and the brief states what merges ahead of CI.

**CI wiring**
- v1 proposed a GitHub Actions service container. Those cannot take the
  command the candidates need.
- v1 put the new check in `validate`. A red there would have skipped
  `delivery`, the job this round exists to unblock.

**Scope and rules**
- The fixture licence question is now ruled.
- The deliberate breaks now go through the injected client factory, not
  product source.
- The out-of-scope list now matches the scope.

**The conformance test**
- The wording about HEAD errors was wrong. The SDK synthesises `NotFound` for
  any 404 on HEAD (`xml-parser.js:83-85`).
- The missing-bucket decoy could pass with no server at all. It now asserts the
  underlying S3 code, with the region pinned.
- There is a new wrong-credentials case.

**The F74 guard**
- Its invariants are now stated exactly.
- The `docker.io` ban is re-scoped. Its reason was MinIO leaving Hub
  (`REPORT-F74.md:57-66`).
- Committed negative fixtures for mismatch and platform-child pins are
  required.

**Acceptance and naming**
- The acceptance grep now catches every server-named identifier.
- Renaming is specified per surface.
- "Ready" means an authenticated S3 call.
- The API image is barred from the Kubernetes bucket step.

**Housekeeping**
- There are explicit rules protecting the founder's MinIO data.
- The worktree name is fixed.
- A CI run with the endpoint unset now fails instead of skipping.
- Bucket names are environment-driven, and the test cleans up after itself.
- Line citations are corrected.

## Why

MinIO withdrew its public images in two steps: the Docker Hub repositories
`minio/minio` and `minio/mc` went around 2026-09-11, and anonymous pulls from
`quay.io/minio/*` stopped around 2026-09-25. CI run `36092661007` (commit
`da29382`) failed in `Kubernetes delivery path` at the F74 preflight,
`deploy/delivery-test.sh:133-143`, with `dependency image unavailable:
quay.io/minio/minio:RELEASE.2024-11-07T00-52-20Z@sha256:ac5918…`. Every other
job was green. The copies cached on the orchestrator's laptop are **arm64
only**, so mirroring them cannot serve the amd64 CI runner.

**The product does not ship MinIO.** The Helm chart never deployed it
(`deploy/README.md:66`). The production target is now the client's **Ceph RGW**
(founder, 2026-09-25), which replaces the MinIO named in R8. MinIO is only a
**test and development fixture**. The PoC runs on the founder's machine. This
round replaces the fixture only.

**What the API needs from any S3 server.** The API talks S3 through the `minio`
npm SDK 8.0.7 (Apache-2.0, `apps/api/package.json:31`), and it uses four
operations: `putObject`, `getObject`, `statObject` and `removeObject`
(`apps/api/src/binding/file-store.ts`, `apps/api/src/export/file-store.ts`).
What the server decides, and what the SDK decides:

- **`getObject` of a missing key.** GET returns an XML body, so the S3 code
  comes from the server. It must be in `MISSING_OBJECT_CODES`
  (`binding/file-store.ts:123`, `export/file-store.ts:104`), or a missing
  workbook reads as `FILE_STORE_UNAVAILABLE` instead of `FILE_NOT_FOUND`.
- **`statObject`.** This is HEAD, which has no body. The SDK sets
  `code = 'NotFound'` for **any** 404 (`xml-parser.js:83-85`) and `AccessDenied`
  for any 403. The server decides only the status. The workbook store's
  write-once rule (`binding/file-store.ts:190-197`) therefore needs "HEAD on an
  absent key → 404" and "HEAD on a present key → 200".
- **A missing bucket must not look like a missing object.** `NoSuchBucket` is
  deliberately outside the set (`export/file-store.ts:101-103, 113-119`).
  Through `getObject`, the server's code decides this.
- **Signatures must be checked.** A fixture that accepts any credentials hides
  every signing and region fault until the client's Ceph.

The SDK looks up a bucket's region with `GET ?location` whenever no region is
configured (`client.js:495, 538-547`). Every surface configures `us-east-1`
(`docker-compose.yml:172`, `deploy/helm/tide/values.yaml:60`,
`deploy/delivery-test.sh:33`), so the test must pin it too.

**No existing test exercises a real server.** `binding.file-store.test.ts` and
`export.file-store.test.ts` use a `vi.fn` client factory.

## What to build

### Part A — choose the server, by measurement, against criteria fixed now

Try the candidates **in this order**, and **stop at the first one that meets
every criterion**. Record every attempt with its numbers in the handback. Run
every Part A container on **`127.0.0.1:19000`**, never 9000.

1. **Ceph RGW** — the production target, so a pass here is worth most. The
   image is `quay.io/ceph/ceph:v19.2.3` (multi-arch). **Timebox: 60 minutes.** A
   single-container RGW normally needs a monitor, a manager and an OSD
   bootstrapped first. If you cannot make it meet C2 and C3 inside the timebox,
   record what you measured and move on. Do not use `quay.io/ceph/demo`: it is
   a single-platform manifest, so it fails C1.
2. **SeaweedFS** — `docker.io/chrislusf/seaweedfs:3.97`, running its S3 gateway.
3. **Versity S3 Gateway** — `docker.io/versity/versitygw:v1.0.16`, POSIX backend.

**Criteria, pre-committed. Do not loosen any of them after measuring:**

- **C1: the image.** Published by the server's own project, as a multi-arch
  **index** covering `linux/amd64` and `linux/arm64`, and pinned by the
  **index** digest (not a platform child) everywhere it appears.
- **C2: how it runs.** One container: no `privileged`, no host devices, no host
  networking. It must run unchanged under Compose, under `docker run` in CI,
  and in a k3d namespace.
- **C3: ready means serving S3.** "Ready" is an **authenticated S3 request
  succeeding**, for example a signed bucket listing, within **60 seconds** of
  container start on the laptop, with the image already pulled. Measure it with
  the same probe the Compose healthcheck will use. That probe must use only
  tools present in the image: SeaweedFS and Versity are Alpine-based and ship
  busybox `wget`, not `curl`. Report the measured time.
- **C4: correctness.** The Part C conformance test passes against it.
- **C5: bucket creation.** Both buckets can be created without `mc`, using the
  server's own mechanism or a one-shot container pinned under C1. In **Compose
  only**, the API image may do it, following the existing precedent
  `database-provision` (`docker-compose.yml:107-127`). In **Kubernetes** the API
  image is not allowed: it is `delivery-<sha>`, unpinned, and outside the
  static manifest.

**Licence ruling.** Fixture images are not shipped: `AGENTS.md` #12 governs what
we ship. MinIO (AGPL-3.0) served as this fixture on that basis, so Ceph's
LGPL/GPL image is acceptable here. Record the chosen image's licence in
`deploy/README.md`.

If **no** candidate meets all five, stop and report. Do not pick the "closest".

### Part B — replace the fixture everywhere it is used

The set at `ee4fbe5`. Every file here must end with no reference to a MinIO
image, to `mc`, or to a **server-named** identifier:

| File | What is there now |
|---|---|
| `docker-compose.yml` | the `minio` and `minio-init` services (`:62-105`), `depends_on: minio-init` (`:182-183`), the `minio-data` volume (`:220`), and the API's `EXPORT_S3_*` pointing at `http://minio:9000` (`:169-174`) |
| `deploy/delivery-dependencies.yaml` | the Secret with `MINIO_ROOT_*` (`:7-13`), the `minio` Service (`:79-89`) and Deployment (`:91-133`), and the `minio-bucket` Job (`:135-165`) |
| `deploy/delivery-test.sh` | `DELIVERY_S3_*` (`:30-35`), `F74_MINIO_*_REFERENCE` (`:36-37`) and their preflight (`:133-143`), the `minio-bucket` log dump (`:3457`), and the rollout and wait lines (`:9085-9102`) |
| `tools/delivery-test-tests/check-delivery-test.mjs` | the F74 guard: `:14-160`, `:165-178`, `:290-301`, `:344-374` |
| `.github/workflows/ci.yml` | gains the new job (Part C). It becomes the **third** surface that names the image. |
| `tools/demo-up.sh` | the startup, health and bucket waits (`:205-218`), and the demo-workbook reset that deletes ten seed objects with `mc rm` (`:238-256`) |
| `tools/migration-up.sh` | the startup and health waits (`:187-200`) and the loader's credentials (`:238-257`) |
| `tools/p5-measure.mjs` | `minioWorkbookStore()` with host `minio` (`:71-77`) |
| `tools/deployment-surface-check.mjs` | `COMPOSE_EXPECTED` (`:48-81`) and the `MINIO_ROOT_*` names (`:310-311`) |
| `tools/agent/dispose.sh`, `tools/agent/worktree.sh` | comments naming MinIO (`dispose.sh:8, 47, 66`; `worktree.sh:105, 113, 118`) |
| `deploy/README.md` | the dependency description (`:55-86`, `:138-143`) |
| `AGENTS.md` | the stack table row `Files: IFileStore → MinIO/S3` (`:35`) — make it `IFileStore → S3 (the client runs Ceph RGW)` |

**Deliberately kept — do not change:**
- `packages/shared/src/index.ts:94, 101`.
- `deploy/helm/tide/values.yaml:58`, the example endpoint `minio.example.internal`.
- `tools/licence-check.mjs:35`.
- `apps/api/src/**`, including `app.module.ts`.
- The `minio` npm dependency.

**Renaming, per surface.**
- **Server-named identifiers are renamed.** Rename every one, in Compose and
  Kubernetes alike, to neutral names. Use `object-store` for the Compose
  service, the Kubernetes Service and the Deployment; `object-store-init` or
  `object-store-buckets` for the bucket step; `object-store-data` for the
  volume; and `tide-delivery-object-store` for the labels.
- **Credentials change too.** The credential variables become
  `OBJECT_STORE_ACCESS_KEY` and `OBJECT_STORE_SECRET_KEY`, with values
  `tide-object-store` and `tide_object_store_password`. Update the pinned
  copies in `deployment-surface-check.mjs:61-62`, `delivery-test.sh:34-35` and
  `README:142-143`.
- **SDK-named identifiers stay.** Those are the value `minio` of
  `WORKBOOK_STORAGE_DRIVER` and `EXPORT_STORAGE_DRIVER`, the `EXPORT_S3_*`
  variable names, and the `Minio*FileStore` class names. They are the chart's
  contract (`values.yaml:27, 61`).
- **Keep the host port** `127.0.0.1:9000`.
- **The new volume must not be named `minio-data`.**

**The F74 guard's invariants — keep all of these, on all three surfaces
(Compose, Kubernetes, `ci.yml`):**

1. Every fixture image is pinned by its multi-arch **index** digest, never a
   platform child (`check-delivery-test.mjs:19-24, 47`).
2. The same reference appears on every surface, and the guard enumerates all
   three.
3. The preflight resolves each reference before the cluster is built, and a
   failure **names the image**, as `delivery-test.sh:138` does now.

**The `docker.io` ban (`:51-54, 152`) is re-scoped, not kept.** Its reason was
MinIO leaving Docker Hub (`REPORT-F74.md:57-66`), and it was never about Docker
Hub in general. Replace it with "the reference is on the registry its project
publishes to", and say so in a comment.

**Negative fixtures.** Today exactly one is committed and watched red:
`manifest-denied` (`:344-374`). It denies the client reference and asserts one
inspect per image, in order, so adapt it to the new image count.

Add two more, committed and watched red:
- a surface whose reference differs from the others;
- a reference pinned to a platform child.

### Part C — a conformance test through the product's own store classes

Add `apps/api/test/object-store.conformance.test.ts`. It drives the real
`MinioWorkbookFileStore` and `MinioExportFileStore`, not the raw SDK.

**Settings.** Endpoint, credentials, bucket names, TLS and region all come from
the environment. The region defaults to `us-east-1`. Bucket names must be valid
S3 names: lowercase, no underscore. Otherwise the SDK rejects them on the
client with `InvalidBucketNameError` (`client.js:780-782`) before any request,
and a case can pass without a server.

**Wrap the injected client factory.** Wrap the injected `clientFactory` (`binding/file-store.ts:165-168`,
`export/file-store.ts:129-132`) so it records every error the SDK raises, and
assert on the recorded error as well as the store's code.

The cases:

1. **Workbook round trip.** A first `writeJson` to a fresh id succeeds, and
   `readJson` returns the value. The recorded HEAD error for that first write
   has `statusCode === 404`.
2. **Write-once.** A second `writeJson` to the same id fails with
   `FILE_ALREADY_EXISTS`: HEAD on a present key returned 200.
3. **Missing workbook.** `readJson` of an absent id fails with `FILE_NOT_FOUND`,
   and the recorded error's code is in the set. It comes from the server's XML.
4. **Export round trip.** `write`, `open`, and a byte-for-byte read-back. Then
   `delete`, and `open` fails with `FILE_NOT_FOUND`.
5. **The missing-bucket decoy.** Use a valid, unique bucket name that does not
   exist.
   - `readJson` and `open` fail with `FILE_STORE_UNAVAILABLE`, **and the
     recorded error is an S3 error with `code === 'NoSuchBucket'`**. The store
     code alone also passes on `ECONNREFUSED`, so it proves nothing about the
     server.
   - For `writeJson` and `write`, assert only that each rejects, and record
     the code. With the region pinned, the expected path is HEAD 404 →
     `NotFound` → `putObject` → `FILE_WRITE_FAILED`
     (`binding/file-store.ts:199-204`).
6. **Wrong credentials.** A store built with a wrong secret: `readJson` and
   `open` fail with `FILE_STORE_UNAVAILABLE`. The recorded code is one of
   `SignatureDoesNotMatch`, `InvalidAccessKeyId` or `AccessDenied`. Record
   which.

**Clean up in `afterAll`.** Use the raw SDK to remove every object the test
wrote. The workbook store has no delete. The same test will run against the
client's Ceph later.

**Breaks go through the factory, not product source.** Examples:
- rewrite `NoSuchBucket` to `NoSuchKey`, and case 5 must go red;
- rewrite every error to `NotFound`, and cases 2, 5 and 6 must go red;
- accept any credential by stubbing the error away, and case 6 must go red.

Watch each go red, restore it, and rerun green.

**Something must run it, and not in `validate`.** `delivery` and `images` have
`needs: validate` (`ci.yml:207, 277`), so a red in `validate` would skip the
very job this round exists to unblock. Add a **separate job**, `object-store`,
that nothing depends on. The job:
- checks out the code and installs dependencies;
- starts the server with a `docker run -d <ref@digest> …` step, because Actions
  service containers accept no command;
- waits on the C3 probe;
- creates the buckets;
- runs only this test file, with `CI=true`.

**No silent skips.** When the endpoint variable is unset, the test must **fail
if `CI` is set** and say so if it is not. A silent skip is the "test-shaped
hole" `binding.repository.integration.test.ts:36-42` warns about. Record the
image size and the job's pull time. `validate` runs about 11 minutes of its 30
(`ci.yml:19`); state this job's budget.

## Out of scope — do not touch

- `apps/api/src/`, `apps/web/`, `packages/`, `deploy/helm/`. `apps/api/test/`
  **is** in scope for Part C.
- A CA-bundle parameter for the chart. That is part 2, when the client's Ceph
  arrives.
- Copying or mirroring any MinIO image.

**The founder's MinIO data — hard rules:**
- The founder's stack `tide-migration` holds its workbooks in the volume
  `tide-migration_minio-data`. Only the cached arm64 images
  `ac591851803a` (server) and `993e8c454a7e` (client) can read it, and those
  images are now tagged `tide-keep/*`.
- **Never** remove those images or any volume whose name contains
  `minio-data`.
- **Never** run a Compose command against project `tide-migration`.
- Moving that data to the new server is the orchestrator's step after merge.

## Acceptance

1. **Part A.** The attempt log, with measured numbers for every candidate
   tried, and C1–C5 shown for the one chosen.
2. **No server-named identifier survives.** Over the Part B set:
   `grep -rniE 'minio/(minio|mc)|quay\.io/minio|\bmc (alias|mb|rm)|MINIO_ROOT_|minio-(init|data|bucket)|/minio/health|http://minio:|host: .minio.|F74_MINIO_|tide-delivery-minio'`
   returns nothing. The driver value `minio` and `EXPORT_S3_*` are the only
   remaining `minio` tokens; list them in the handback.
3. **The Compose path, end to end.** A clean `./tools/demo-up.sh` from your
   worktree reaches its success line with the new server. First show from
   `docker images` that the new image was pulled by digest. Then run
   `./tools/demo-down.sh`. *(See Machine state.)*
4. **Conformance green, and each break seen red.** The test passes against the
   chosen server, and each break listed in Part C was watched red, restored,
   and rerun green.
5. **The F74 guard.** `node tools/delivery-test-tests/check-delivery-test.mjs`
   is green, and each of its three negative fixtures was watched red.
6. **The deployment surface.** `node tools/deployment-surface-check.mjs` is
   green.
7. **The Kubernetes surface.**
   - **Helm-free:** create a throwaway k3d cluster named `os1-probe`. Apply
     only the storage objects from `deploy/delivery-dependencies.yaml` (Secret,
     Service, Deployment, bucket Job) into a namespace, and wait for the
     rollout and for the Job to complete. Then delete the cluster, and confirm
     with `k3d cluster list`.
   - **The full delivery test** runs only if Machine state says Helm 3 is
     available.
   - **What merges ahead of proof.** The `ci.yml` job and the delivery test
     on the amd64 runner are proven only once the founder pushes. The
     orchestrator reads that CI run.
8. **The standard gates.** `pnpm lint && pnpm typecheck && pnpm -F api test`
   green.

## Ask first — stop, do not decide

- Any change under `apps/api/src/`, `packages/`, or `deploy/helm/`.
- A new npm dependency.
- Loosening C1–C5, or choosing a server that misses one.
- Anything that would touch the founder's MinIO images, volumes, or project
  `tide-migration`.

Everything else is ordinary ambiguity: rule on it and record
`Ruling: <decision> — <reason> — <cost if wrong>`.

## Machine state

*(Filled in by the orchestrator at handoff.)*
