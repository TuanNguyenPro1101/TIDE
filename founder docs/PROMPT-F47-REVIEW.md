Review `founder docs/BRIEF-F47.md` on `main`, version 1, against
`founder docs/CODEX-REVIEW-PROMPT.md`.

This is the first review round for this brief; there are at most two.

The brief closes B2.3: `/healthz` on the API answers from environment variables
and is currently both the liveness and the readiness probe. The round adds a
`/readyz` that checks the database and reports both pg-boss queues, moves the
readinessProbe only, and leaves `/healthz` untouched.

Weigh four things above the checklist.

First, the readiness policy is a judgement I made, not a fact I measured: a
failed database round trip makes the pod not-ready, while a dead submit or
export queue is reported in the body and never gates. My reason is that the
chart runs one API replica (`deploy/helm/tide/values.yaml:5`), so gating on the
queue turns a partial outage into a total one. Attack that reasoning. In
particular: is there a state in which the API keeps serving traffic it cannot
honour because readiness said yes, and is that worse than the alternative?

Second, check whether the two proofs can actually separate a real readiness
check from `return 200`. Proof 1 asserts `/readyz` answers 503 and `/healthz`
answers 200 inside the `tide-api:ci` container that CI already starts with no
database (`.github/workflows/ci.yml:189`, and the image's placeholder
`DATABASE_URL` at `apps/api/Dockerfile:25`). Proof 2 asserts a 200 and a body
through the ingress in the delivery test. I claim that pair is the decoy and
that neither an unconditional `ready` nor a database-checking `/healthz` can go
green. Test that claim, and check that the delivery-test leg asserts the body
rather than the status — `apps/web/nginx.conf:50` answers unknown paths with the
SPA document and a 200.

Third, check the shape claims against the source. The brief asserts that
`getStatus()` already exists on both queue services and that both modules
already export them, so the round writes no new plumbing; that a new controller
is needed because `apps/api/test/app.controller.test.ts:6` constructs
`AppController` with no arguments; that the auth exemption at
`apps/api/src/http/keycloak-context.middleware.ts:264` must be extended or every
probe gets 401; and that the readiness round trip can use the Kysely handle from
`apps/api/src/app.module.ts:64` without touching `apps/api/src/data/`, which is a
danger zone. If any of those is wrong the round stops, and the cost is mine.

Fourth, the brief names three things it deliberately does not change — the web
deployment's probes, the compose healthcheck, and `/healthz` itself. Check that
each exclusion is right rather than convenient, and that nothing in the round's
acceptance quietly depends on one of them changing.

Background it rests on: `apps/api/src/app.controller.ts`,
`apps/api/src/app.module.ts`, `apps/api/src/main.ts`,
`apps/api/src/queue/start-retry.ts`,
`apps/api/src/submission/submit-queue.service.ts`,
`apps/api/src/export/queue.service.ts`,
`apps/api/src/http/keycloak-context.middleware.ts`,
`apps/api/test/app.boot.test.ts`, `packages/shared/src/index.ts`,
`deploy/helm/tide/templates/api-deployment.yaml`, `deploy/delivery-test.sh`,
`.github/workflows/ci.yml`, `founder docs/PLAN-PoC-Pilot.md` (B2.3), `AGENTS.md`.
