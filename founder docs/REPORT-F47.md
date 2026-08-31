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
F47_PROOF2_RUN=NO
F47_PROOF3_PROBE_PATHS=NOT_RUN
F47_PROOF4_WEB_FALLBACK_HTML=NOT_RUN
F47_CONTROL1_RED=NO
F47_CONTROL2_RED=NO
F47_CONTROL3_RED=NO
F47_COORDINATOR_HAZARD_CONFIRMED=YES
F47_SUITE=NOT_RUN_BY_AGENT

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

`deploy/delivery-test.sh` now contains unrun ingress readiness and deployed
probe-path legs; `bash -n` passed. Docker socket is available (Docker 29.7.2),
but no worktree PostgreSQL was started after disposal. CTO ran the full suite
against real PostgreSQL: it is deliberately recorded as `NOT_RUN_BY_AGENT`.

I agree that no per-query statement timeout is required in this round. A
blackholed connection can outlive the kubelet's three-second probe deadline,
but the observable pod state is not-ready; adding a timeout would be a new
readiness rule rather than a proof of this one.

## What I could not do

Closed-port Proof 1 ran with `DATABASE_URL` at `127.0.0.1:1`: `/healthz` body
was `{"status":"ok","service":"api","version":"f47"}` with 200 and
`/readyz` body was `{"status":"not_ready","service":"api","version":"f47","checks":{"database":{"state":"failed"},"submitQueue":{"startup":"starting"},"exportQueue":{"startup":"starting"}}}` with 503. This is the same four-fact assertion as the CI leg.

The delivery legs are written and `bash -n deploy/delivery-test.sh` passes.
The real k3d run reached a healthy v1.31.14 cluster, then stopped at registry
push with `error getting credentials - err: signal: interrupt`; the delivery
trap cleaned its namespace and skipped deletion of the pre-existing cluster
and registry. Proofs 2–4 and watched-red controls were not reached. Proof 4's
web-fallback leg is implemented but unrun.
