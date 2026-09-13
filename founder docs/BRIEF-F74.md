# BRIEF-F74 — keep the same MinIO release, move its immutable images to Quay

**Version 1.** Package: `deploy` and the root development Compose surface.
Rules that bind: `AGENTS.md` R1, R3, D61, the container-licence rule, and the
delivery-test rule.

## Revision

This is **v1**, written against `3054736` on `main`. The founder pushed that
commit; CI run `34742338989` completed with three green jobs and one red job.
Run `git rev-list --count origin/main..HEAD` yourself rather than trusting a
number here.

## Why this round exists

The pushed M4b tree passed `validate`, `Gate 1 fixture and browser parity`, and
`images`. `Kubernetes delivery path` failed before the TIDE chart was installed.
The disposable MinIO Deployment never became ready:

```text
[delivery-test] FAILED at line 8789: kubectl rollout status deployment/minio ...
Failed to pull image "minio/minio:RELEASE.2024-11-07T00-52-20Z": ... insufficient_scope
Failed to pull image "minio/mc:RELEASE.2024-11-21T17-21-54Z": ... insufficient_scope
```

The two dead Docker Hub references occur on both runtime surfaces:

- `docker-compose.yml:63` and `:81` — local demo MinIO and its bucket initializer;
- `deploy/delivery-dependencies.yaml:109` and `:147` — the disposable delivery
  cluster MinIO and its bucket Job.

The exact releases still exist in MinIO's official Quay namespace. Measured on
2026-09-13:

| Image | Multi-arch index digest | linux/amd64 child | linux/arm64 child |
| --- | --- | --- | --- |
| `quay.io/minio/minio:RELEASE.2024-11-07T00-52-20Z` | `sha256:ac591851803a79aee64bc37f66d77c56b0a4b6e12d9e5356380f4105510f2332` | `sha256:d051d800a3025588f37f69f132bb5ef718547a9a4ee95ddee44e04ad952a0a96` | `sha256:a82ee35c74846c9a3f9c7d2535e666e7bb82ce54de4e2c377566fa6ba2152b5d` |
| `quay.io/minio/mc:RELEASE.2024-11-21T17-21-54Z` | `sha256:993e8c454a7ec632923f7e3e61adf1d473261da6354cefd641aedd33a2cfe112` | `sha256:771f5ad7925a6b5e069786d8e847a292de320f1e3e3203647e29f47ec9b3d93b` | `sha256:25abaf60c1654a0c36089eb6885b966496bfe2766a44a8b2941d50aa8bc2d73c` |

The server's ARM64 child digest is the image the M4b Compose stack actually ran.
This is a registry relocation of content-addressed artifacts, not a MinIO
upgrade, service replacement, or data-format change.

These two containers are not installed by the production TIDE Helm chart.
Compose uses them for local development and `delivery-dependencies.yaml` creates
them only inside the disposable delivery-test namespace; D61's deployed TIDE
application points at the client's external S3-compatible MinIO. Preserving the
test/dev release here does not approve or select the client's MinIO version.

## Founder ruling

Use MinIO's official `quay.io/minio` namespace and pin the existing release tag
**and** its multi-arch index digest. The tag keeps the human-readable release;
the digest prevents the registry from changing what the tag means. Pin the
index, not one platform child, because development is ARM64 and delivery is
linux/amd64.

Do not mirror the images into a TIDE-controlled registry in this round. A mirror
needs ownership, retention, credentials, and an update process. Quay already
holds the same immutable artifacts and is the smallest recovery of the broken
path.

## Scope

### Task 1 — make both runtime surfaces name the same immutable images

**Files:** `docker-compose.yml` · `deploy/delivery-dependencies.yaml` ·
`tools/delivery-test-tests/check-delivery-test.mjs`

- [ ] Replace the two Docker Hub references in both configuration files with
  these exact OCI references:

  ```text
  quay.io/minio/minio:RELEASE.2024-11-07T00-52-20Z@sha256:ac591851803a79aee64bc37f66d77c56b0a4b6e12d9e5356380f4105510f2332
  quay.io/minio/mc:RELEASE.2024-11-21T17-21-54Z@sha256:993e8c454a7ec632923f7e3e61adf1d473261da6354cefd641aedd33a2cfe112
  ```

- [ ] Add a committed fixture that reads both real files and proves all of the
  following in one assertion boundary:
  1. Compose and Kubernetes use the same server reference and the same client
     reference;
  2. each reference is in the official `quay.io/minio` namespace;
  3. each carries its existing `RELEASE.*` tag and a 64-hex `sha256` digest;
  4. the digest is the multi-arch **index** digest above, not the AMD64 or ARM64
     child digest;
  5. no live `minio/minio:` or `minio/mc:` Docker Hub reference remains in the
     two runtime files.

The wrong implementations this fixture must reject are: changing only the
cluster; changing only Compose; using a tag without a digest; pinning the AMD64
child so CI passes while ARM development breaks; and substituting a different
registry or MinIO release that happens to start.

- [ ] Watch it go red by restoring **one** Compose reference to its dead Docker
  Hub value. The failure must name the mismatched surface and reference. Restore
  it and watch the fixture pass.

Do not derive the expected references from either file under test. The expected
registry, tags and index digests are the supply-chain decision and must be
committed literals.

### Task 2 — fail before building a cluster when a dependency image is unavailable

**Files:** `deploy/delivery-test.sh` ·
`tools/delivery-test-tests/check-delivery-test.mjs`

`delivery-test.sh:8755` currently starts k3d before it learns whether the
dependency images can be resolved, and the failure surfaces only at the MinIO
rollout on `:8789`. Add one narrow preflight for the two F74 image references
before `cluster-setup.sh` runs.

- [ ] Define the two exact pinned references once in the delivery script and
  call a small function that executes `docker manifest inspect` for each. A
  failure exits non-zero and prints:

  ```text
  [delivery-test] dependency image unavailable: <exact reference>
  ```

  A success prints one line naming the resolved reference. The preflight does
  not pull or retag the image and does not create a cluster.

- [ ] The static fixture from Task 1 must also prove the two constants inspected
  by the preflight are the references that the two runtime files use. A green
  check of an unused constant is not evidence.

- [ ] Extend the existing library-only delivery fixture with a fake `docker`
  executable. Prove a manifest denial makes the function fail with the exact
  reference, and a successful inspect makes it pass. The fixture must not call a
  real registry.

- [ ] Watched red: make the fake `docker manifest inspect` fail and require the
  test to fail because the preflight accepted it. Restore and pass. A network
  outage during the full delivery test is not this watched-red; that would test
  Quay, not the guard.

Do not enumerate PostgreSQL, Keycloak, API, or web images into this preflight.
This round diagnoses the two references that failed. A broad image-policy tool
would be a different round and could block delivery on an unrelated registry.

### Task 3 — prove both architectures and both real workflows

**No product files.** Verification is the deliverable.

- [ ] Run `docker buildx imagetools inspect` on both pinned Quay references.
  Record the index digest and the AMD64/ARM64 child digests in the report. All
  six values must equal the table above. If they do not, stop.
- [ ] Run the focused delivery fixture and the repository gates:

  ```bash
  node tools/delivery-test-tests/check-delivery-test.mjs
  pnpm lint
  pnpm typecheck
  pnpm test
  pnpm container-licences
  ```

- [ ] Run `POSTGRES_HOST_PORT=15432 ./tools/demo-up.sh` twice consecutively from
  this worktree. Both runs must end in `TIDE DEMO READY`; the second run proves
  the pinned ARM64 image and `mc` initializer survive a real reset rather than a
  cached first boot.
- [ ] Stop the worktree Compose stack before delivery. Run
  `bash deploy/delivery-test.sh` once. It must reach the final
  `DELIVERY_TEST_REACHED_THE_END=1` path and clean its own cluster, registry and
  images. Quote the F74 preflight lines and the final delivery verdict.

One successful local delivery run proves the script on this machine. Native
linux/amd64 CI remains `NOT_RUN` until the founder pushes the merge and reads the
new run.

## What must not become possible

- A tag without a digest can silently change bytes.
- The cluster can be fixed while `demo-up.sh` still names the dead registry, or
  vice versa.
- An AMD64-only digest can make CI green while ARM64 development fails.
- A preflight can inspect a constant that no runtime consumes.
- A report can call the old failed CI green, or call a local run CI proof.
- A second delivery run can leak the first run's cluster.

## Acceptance — machine-readable block first

Every field is required. Use `NOT_RUN` when an earlier stop made it unreachable.

```text
F74_OUTCOME                    = PASS | FAIL | INCOMPLETE
F74_TRIGGER_CI_RUN             = 34742338989 / Kubernetes delivery path / failure
F74_SERVER_REFERENCE           = <full tag@digest>
F74_CLIENT_REFERENCE           = <full tag@digest>
F74_SERVER_INDEX_DIGEST        = <digest>
F74_SERVER_AMD64_DIGEST        = <digest>
F74_SERVER_ARM64_DIGEST        = <digest>
F74_CLIENT_INDEX_DIGEST        = <digest>
F74_CLIENT_AMD64_DIGEST        = <digest>
F74_CLIENT_ARM64_DIGEST        = <digest>
F74_SURFACES                   = docker-compose.yml + deploy/delivery-dependencies.yaml
F74_TAG_AND_INDEX_PINNED       = YES | NO | NOT_RUN
F74_CONFIG_MISMATCH_RED        = YES | NO | NOT_RUN
F74_PREFLIGHT_DENIAL_RED       = YES | NO | NOT_RUN
F74_PREFLIGHT_RESTORED         = PASS | FAIL | NOT_RUN
F74_DEMO_UP_FIRST              = PASS | FAIL | NOT_RUN
F74_DEMO_UP_SECOND             = PASS | FAIL | NOT_RUN
F74_DELIVERY_TEST              = PASS | FAIL | NOT_RUN
F74_DELIVERY_CLUSTER_RUNS      = <count> | NOT_RUN
F74_DELIVERY_END_MARKER        = YES | NO | NOT_RUN
F74_CI_PROOF                   = NOT_RUN
F74_LINT                       = PASS | FAIL | NOT_RUN
F74_TYPECHECK                  = PASS | FAIL | NOT_RUN
F74_ROOT_TEST                  = PASS | FAIL | NOT_RUN
F74_CONTAINER_LICENCES         = PASS | FAIL | NOT_RUN
F74_UNPUSHED                   = <git rev-list --count origin/main..HEAD>
```

`F74_OUTCOME = PASS` requires both real `demo-up` runs, one completed delivery
run, both watched-reds, all repository gates, and no unreported resource left.
It does not permit `F74_CI_PROOF` to say anything except `NOT_RUN`.

## Out of scope

`apps/` · `packages/` · migrations · Helm chart templates or values ·
`.github/workflows/ci.yml` · `package.json` · changing MinIO or `mc` release ·
changing S3 endpoints, buckets, credentials or health probes · a private mirror
or registry credentials · replacing MinIO · M5 documents · browser UAT ·
`deploy/container-licences.json` or its package baselines.

The report may add one sentence to `deploy/container-licences.md` only if the
existing document makes a false claim about these external dependency images.
Otherwise leave it unchanged: this round does not change the image bytes or the
two shipping TIDE Dockerfiles.

## Ask first — stop, do not rule

The Quay index or either required platform child differs from the table · Quay
requires credentials · a newer MinIO release is needed · the change needs a
private mirror · any product, schema, Helm, CI-workflow or licence-baseline file
must change · the delivery test reaches MinIO and then exposes a different live
defect that needs a code change.

For ordinary ambiguity, rule and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

## Machine

At brief creation: `main` is `3054736`, clean and equal to `origin/main`; no k3d
cluster or registry exists; ports 8080, 8081, 9000 and 15432 are free. The
unrelated `ptsc-postgres` owns 5432 and the `supabase_*` containers are running.
Do not stop or remove them.

Use Node `v22.18.0` in every shell. The worktree owns its Compose project. Never
set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

If the delivery test runs more than once, inspect `k3d cluster list` and
`k3d registry list` before handback and report which resources were created by
this round. Before handback, run the no-pipe stray-process check and pg-boss
query, then `tools/agent/dispose.sh` from the worktree.

## Deliverables

The four runtime image replacements · the fail-fast preflight · the exact
surface/parity and library-only fixtures · watched-red output for both wrong
config and ignored denial · one completed delivery run ·
`founder docs/REPORT-F74.md`, with the machine-readable block first, rulings,
cleanup evidence, and **what you could not do**, in those words.
