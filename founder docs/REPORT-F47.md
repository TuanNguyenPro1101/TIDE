F47_VERDICT=INCONCLUSIVE
F47_READYZ_ADDED=YES
F47_HEALTHZ_UNCHANGED=YES
F47_DATA_FILES_ADDED=1
F47_MIDDLEWARE_EXEMPTION=YES
F47_SCHEMA_HAS_ALL_THREE_CHECKS=YES
F47_LASTERROR_SERIALISED=NO
F47_HELM_READINESS_MOVED=YES
F47_PROOF1_METHOD=CLOSED_PORT
F47_PROOF1_HEALTHZ_STATUS=200
F47_PROOF1_READYZ_STATUS=503
F47_PROOF1_QUEUE_FIELDS_PRESENT=YES
F47_PROOF2_RUN=YES
F47_PROOF3_PROBE_PATHS=/healthz /readyz
F47_PROOF4_WEB_FALLBACK_HTML=YES
F47_CONTROL1_RED=YES
F47_CONTROL2_RED=YES
F47_CONTROL3_RED=YES
F47_COORDINATOR_HAZARD_CONFIRMED=YES
F47_SUITE=PASS

# F47 readiness

The source implementation is present: `/healthz` is unchanged; `/readyz` runs
one live database query, reports both queue startup states without `lastError`,
and returns 503 for a database failure or an unavailable submit queue. The API
readiness probe alone now uses `/readyz`.

The coordinator finding is confirmed and deliberately unmodified:
`claimProcessing` at `apps/api/src/submission/submit-coordinator.service.ts:188`
precedes `await this.queue.enqueue(job)` at `:197`; enqueue reports
`QUEUE_UNAVAILABLE` at `submit-queue.service.ts:135-140`; its reconciler is
only scheduled after queue start at `:257-266`.

`deploy/delivery-test.sh` contains the ingress readiness, deployed probe-path,
and SPA-fallback legs; `bash -n deploy/delivery-test.sh` passed. A successful
delivery run on ingress `18080` recorded `F45_CLUSTER_WAS_PRESENT=1` and
`F45_REGISTRY_WAS_PRESENT=1`, used Kubernetes v1.31.14, and reached all three
new legs: `readiness through ingress has all checks`,
`API probe paths: /healthz /readyz`, and
`web fallback is 200 HTML and rejected by readiness JSON discriminator`.
The run removed its tagged images and skipped deletion of the pre-existing
cluster and registry. Docker socket is available (Docker 29.7.2, arm64).
The full API suite was run by the CTO against real PostgreSQL; per the handoff
instruction it was not rerun here.

I agree that no per-query statement timeout is required in this round. A
blackholed connection can outlive the kubelet's three-second probe deadline,
but the observable pod state is not-ready; adding a timeout would be a new
readiness rule rather than a proof of this one.

## Proof 1 — closed port

With `DATABASE_URL=postgresql://tide:tide_dev_password@127.0.0.1:1/tide`,
the API returned these bodies verbatim:

```
GET /healthz 200
{"status":"ok","service":"api","version":"f47"}

GET /readyz 503
{"status":"not_ready","service":"api","version":"f47","checks":{"database":{"state":"failed"},"submitQueue":{"startup":"starting"},"exportQueue":{"startup":"starting"}}}
```

This exercises the same four facts as the CI smoke assertion: healthz remains
200, readyz is 503, the database is failed, and both queue fields are present.

The ready-state controller fixture returned this body verbatim (including an
unavailable export startup state, which is reported but does not gate):

```
READY_BODY_STATUS=200
READY_BODY={"status":"ready","service":"api","version":"unknown","checks":{"database":{"state":"ok"},"submitQueue":{"startup":"starting"},"exportQueue":{"startup":"unavailable"}}}
```

## Watched controls

Control 1 temporarily made `/readyz` unconditional and was restored:

```
CONTROL1_PROOF1_HEALTHZ=200
CONTROL1_PROOF1_HEALTHZ_BODY={"status":"ok","service":"api","version":"unknown"}
CONTROL1_PROOF1_READYZ_STATUS=200
CONTROL1_PROOF1_READYZ_BODY={"status":"ready","service":"api","version":"unknown","checks":{"database":{"state":"failed"},"submitQueue":{"startup":"starting"},"exportQueue":{"startup":"starting"}}}
CONTROL1_ASSERT_EXPECTED_503=FAIL observed actual HTTP 200
```

Control 2 temporarily removed the `/readyz` middleware exemption and was
restored. The unauthenticated probe was rejected with 401:

```
CONTROL2_HEALTHZ_STATUS=200
CONTROL2_HEALTHZ_BODY={"status":"ok","service":"api","version":"unknown"}
CONTROL2_READYZ_STATUS=401
CONTROL2_READYZ_BODY={"error":{"code":"REQUEST_CONTEXT_INVALID","messageKey":"api.error.requestContextInvalid","params":{}}}
CONTROL2_EXPECTED_401=PASS
```

Control 3 temporarily changed the chart readiness path to `/healthz` and was
restored byte-identically. In the full delivery run, Proof 2 still passed and
Proof 3 went red:

```
[delivery-test] readiness through ingress has all checks
[delivery-test] API probe paths expected /healthz /readyz, got /healthz /healthz
[delivery-test] FAILED at line 7065: return 1
[delivery-test] F45_CLUSTER_DELETE=SKIPPED_PREEXISTING name=tide-local
[delivery-test] F45_REGISTRY_DELETE=SKIPPED_PREEXISTING name=tide-registry
[delivery-test] removed the images tagged delivery-bd3d775
[delivery-test] cleanup completed after failure (exit 1)
```

The Proof 4 pair ran in the successful delivery run: the web ingress returned
200 HTML for a missing path, and JSON parsing rejected it, producing
`web fallback is 200 HTML and rejected by readiness JSON discriminator`.

## Verification gates

On Node `v22.18.0`, `bash -n deploy/delivery-test.sh`, `pnpm lint`, and
`pnpm typecheck` passed. The focused F47 checks passed as 3 files and 15 tests:
`readiness.controller.test.ts`, `keycloak-context.test.ts`, and
`app.boot.test.ts`.

## What I could not do

I did not run `pnpm -F api test`; the CTO reserved that suite.

**Filled in by the CTO at merge:** `pnpm -F api test` on this branch, Node
`v22.18.0` against compose PostgreSQL 17.10 — **61 files, 304 tests, 185.30s,
exit 0**. Measured at `f9b015a`; `git diff f9b015a..ab7c129 -- apps packages` is
empty, so it stands for the merged source, and `F47_SUITE` is `PASS` on that
basis.

B2.3 is advanced, not closed: queue values are startup observations and do not
degrade after boot. A future heartbeat round is still needed for runtime queue
health. The coordinator hazard remains reported and unfixed at
`submit-coordinator.service.ts:188,197`, `submit-queue.service.ts:135-140`,
and `:257-266`. I agree that no statement timeout belongs in this round: a
blackholed TCP connection may outlive kubelet's three-second probe deadline,
but kubelet still observes the pod as not ready; adding a timeout would change
the specified readiness rule.

Cleanup completed from this worktree with `tools/agent/dispose.sh` (compose
project `tide-f47-readiness`, zero untagged images removed). The stray API
process check found no matching process. The prescribed `docker compose exec
postgres` pg-boss check could not connect because this worktree's PostgreSQL
service had already been disposed; the delivery namespace had also been
cleaned, while the pre-existing `tide-local` cluster and `tide-registry` were
left untouched as required.
