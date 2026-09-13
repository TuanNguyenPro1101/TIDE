# F74 MinIO Registry Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restore the local Compose and disposable delivery MinIO paths by pinning the unchanged official MinIO and mc releases to Quay multi-architecture index digests, then fail before cluster creation when either dependency manifest is unavailable.

**Architecture:** Keep the existing release tags and runtime commands unchanged. Put the two immutable references in both runtime surfaces and in two delivery-script constants; a static fixture compares all three copies against committed supply-chain literals. A small shell preflight runs `docker manifest inspect` for only those two references before any build or cluster setup, with a library-only fake-docker fixture covering denial and success.

**Tech Stack:** Bash, Docker Compose, Kubernetes YAML, Node.js ESM fixture, `node:assert/strict`, Docker Buildx, k3d, pnpm.

**Spec:** `founder docs/BRIEF-F74.md` and `founder docs/PROMPT-F74-IMPLEMENT.md`

## Global Constraints

- Keep `RELEASE.2024-11-07T00-52-20Z` and `RELEASE.2024-11-21T17-21-54Z` unchanged.
- Use the exact Quay multi-architecture index references and do not use platform-child digests or a private mirror.
- Change only the two Compose/Kubernetes dependency surfaces, `deploy/delivery-test.sh`, its focused fixture, and the required F74 report plus this implementation plan.
- Do not touch `apps/`, `packages/`, migrations, Helm, CI workflow, package manifests, licence baselines, M5 documents, or the unrelated `ptsc-postgres`/`supabase_*` containers.
- Use Node `v22.18.0` in every shell; never set `TIDE_KEEP_CLUSTER` or `TIDE_KEEP_IMAGES`.
- Local delivery is not CI proof; `F74_CI_PROOF` remains `NOT_RUN`.

---

### Task 1: Add the red surface-parity fixture

**Files:**
- Modify: `tools/delivery-test-tests/check-delivery-test.mjs`
- Read: `docker-compose.yml`, `deploy/delivery-dependencies.yaml`, `deploy/delivery-test.sh`

**Interfaces:**
- Produces a committed assertion that compares Compose, Kubernetes, and delivery-script references to independent expected literals.
- Produces helper output that names a mismatched surface and exact reference when a live Docker Hub MinIO reference or wrong digest is introduced.

- [ ] **Step 1: Add independent F74 expected literals and extractors.** Read each real file, extract the server/client `image:` values and the two delivery-script constants, compute namespace/tag/digest shape, and collect any `minio/minio:` or `minio/mc:` Docker Hub references with their file names.
- [ ] **Step 2: Run the focused fixture before changing runtime files.** Run `eval "$(fnm env)" && fnm use 22.18.0 && node tools/delivery-test-tests/check-delivery-test.mjs`; expected: the new parity assertion fails because both runtime files still use Docker Hub tags and the script constants do not yet exist.
- [ ] **Step 3: Replace the two Compose and two Kubernetes image values with the exact Quay tag@index-digest references.** Do not alter commands, health probes, credentials, buckets, or release tags.
- [ ] **Step 4: Add the two delivery-script constants and the library-callable preflight function skeleton.** Keep the constants as the single values consumed by the preflight and exposed to the fixture through source inspection.
- [ ] **Step 5: Run the focused fixture to green the parity assertion.** Confirm the expected object proves equal surfaces, official namespace, release-tag/digest shape, index rather than either child digest, no live Docker Hub references, and script constants equal the runtime references.
- [ ] **Step 6: Commit the green surface change.** Commit the runtime replacements, constants, parity fixture, and plan with a focused message.

### Task 2: Implement and test the fail-fast dependency preflight

**Files:**
- Modify: `deploy/delivery-test.sh`
- Modify: `tools/delivery-test-tests/check-delivery-test.mjs`

**Interfaces:**
- `f74_preflight_dependency_images` runs `docker manifest inspect` once for each F74 constant, prints a resolved line on success, and returns non-zero with the exact unavailable reference on denial.
- The main delivery path calls that function after registering cleanup and before image builds or `cluster-setup.sh`; library-only sourcing does not create a cluster or run the full script.

- [ ] **Step 1: Extend the fixture fake-docker command.** Log `docker manifest inspect <reference>` calls, return a controlled denial for one exact F74 reference, and return success without contacting a registry in the success mode.
- [ ] **Step 2: Add the denial and success fixture cases before implementation.** The denial case must be non-zero, name the exact reference, and show the first reference was resolved; the success case must be zero, print both resolved references, and make exactly two manifest calls.
- [ ] **Step 3: Run the fixture to verify the new cases fail for the missing shell function.** Correct any harness error until the failure is specifically that `f74_preflight_dependency_images` is unavailable.
- [ ] **Step 4: Implement the minimal shell function and call it before the first image build.** Use `if docker manifest inspect "$reference" >/dev/null 2>&1; then ... else ... return 1; fi`; do not pull, retag, inspect unrelated images, or create a cluster.
- [ ] **Step 5: Run the focused fixture to green.** Confirm both fake denial and fake success are observed without a real registry call.
- [ ] **Step 6: Commit the preflight and fake-docker fixture.** Keep this separate from later verification/report edits.

### Task 3: Watch both guards fail and restore them

**Files:**
- Temporary edits only to: `docker-compose.yml`, `deploy/delivery-test.sh`
- Evidence: `founder docs/REPORT-F74.md`

- [ ] **Step 1: Temporarily restore only the Compose server image to its old Docker Hub tag.** Run the focused fixture, capture the failing assertion naming the Compose server surface and old reference, then restore the exact Quay value and rerun green.
- [ ] **Step 2: Temporarily make the preflight ignore a fake manifest denial.** Run the focused fixture, capture the assertion that denial was incorrectly accepted, then restore the failure path and rerun green.
- [ ] **Step 3: Verify `git diff` contains no temporary break and record both actual red outputs in the report.** Do not report a red inferred from source inspection.

### Task 4: Prove architectures and real workflows

**Files:**
- Create: `founder docs/REPORT-F74.md`

- [ ] **Step 1: Record the already-verified `docker buildx imagetools inspect` output for both pinned references.** Stop if any index or platform child differs from the brief.
- [ ] **Step 2: Run the focused fixture and repository gates in the brief.** Record each exit/result separately and do not turn a partial gate set into PASS.
- [ ] **Step 3: Run `POSTGRES_HOST_PORT=15432 ./tools/demo-up.sh` twice consecutively from this worktree.** Confirm both end with `TIDE DEMO READY`; leave the unrelated 5432 owner and `supabase_*` containers untouched.
- [ ] **Step 4: Stop only this worktree Compose stack, then run `bash deploy/delivery-test.sh` once.** Use the prescribed ingress escape hatch if 8080 is occupied, quote the two F74 preflight lines and final completion marker, and let the script clean its own k3d resources.
- [ ] **Step 5: Before handback, manually inspect k3d cluster/registry lists if the delivery script ran more than once, run the no-pipe stray-process check and pg-boss query, then `tools/agent/dispose.sh`.** Record what was owned by this round and what was not.
- [ ] **Step 6: Write the report with the exact acceptance fields first, rulings, cleanup evidence, watched-red output, and the literal heading `What I could not do`.** Set `F74_OUTCOME=INCOMPLETE` or `FAIL` for any unmet requirement; `F74_CI_PROOF=NOT_RUN`.
