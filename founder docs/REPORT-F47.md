F47_VERDICT=BLOCKED
F47_READYZ_ADDED=YES
F47_HEALTHZ_UNCHANGED=YES
F47_DATA_FILES_ADDED=1
F47_MIDDLEWARE_EXEMPTION=YES
F47_SCHEMA_HAS_ALL_THREE_CHECKS=YES
F47_LASTERROR_SERIALISED=NO
F47_HELM_READINESS_MOVED=YES
F47_PROOF1_METHOD=CLOSED_PORT
F47_PROOF1_HEALTHZ_STATUS=NOT_RUN
F47_PROOF1_READYZ_STATUS=NOT_RUN
F47_PROOF1_QUEUE_FIELDS_PRESENT=NO
F47_PROOF2_RUN=BLOCKED
F47_PROOF3_PROBE_PATHS=NOT_RUN
F47_PROOF4_WEB_FALLBACK_HTML=NOT_RUN
F47_CONTROL1_RED=NO
F47_CONTROL2_RED=NO
F47_CONTROL3_RED=NO
F47_COORDINATOR_HAZARD_CONFIRMED=YES
F47_SUITE=FAIL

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

Focused controller and boot tests passed. The required full API suite was not
run against PostgreSQL. It instead reached repository-wide integration tests
without PostgreSQL and failed with `ECONNREFUSED 127.0.0.1:5432`.

## What I could not do

I could not run Proof 1, the k3d delivery proofs 2–4, their watched-red
controls, or the full database-backed API suite. This is a blocked handoff,
not a landed readiness change.
