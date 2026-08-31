# BRIEF F47 — a readiness endpoint that tells the truth, and a liveness probe that stays dumb

**Version 1.**

Product round, `apps/api` + Helm + delivery test. Target model: **terra**.
Closes **B2.3**. No measurement, no threshold, no danger-zone edit.

## Revision

This is **v1**, written against `4460c20` on local `main`. The commit adding
this brief sits on top and adds only this document.

Two commits on local `main` are **not yet pushed** — `59c9951` (the F38–F46
report) and `4460c20` (the brand assets). CI has therefore not run on them. The
last green CI is `9599da2`, all four jobs. Nothing in this round depends on
either commit; `4460c20` does add a `prove_brand_assets_load` leg to
`deploy/delivery-test.sh`, which is the file this round also edits, so expect it
to be there.

## Why this round exists

`PLAN-PoC-Pilot.md:169` records B2.3 as open: *"`/healthz` thật: database,
pg-boss, worker"*. Re-checked today, line by line:

- `apps/api/src/app.controller.ts:6-13` — `GET /healthz` returns
  `{status, service, version}` parsed by `healthResponseSchema`. `version` is
  `process.env.TIDE_REVISION`. **It touches nothing.**
- `deploy/helm/tide/templates/api-deployment.yaml:44-58` — `/healthz` is
  **both** the livenessProbe and the readinessProbe for the API pod.

So Kubernetes currently has no way to distinguish *this process is alive* from
*this process can serve a request*. A pod whose database is unreachable is
routed traffic and answers 500s, and it does that for as long as the pod runs.

## The shape is already half-built — do not rebuild it

Three things exist and this round consumes them rather than writing new
plumbing. Each was opened before it went into this brief:

| What | Where | Note |
|---|---|---|
| `QueueStartStatus` | `apps/api/src/queue/start-retry.ts:4-11` | `state: 'starting' \| 'connected' \| 'unavailable'`, plus `attempt`, `maxAttempts`, `lastError` |
| `getStatus(): QueueStartStatus` | `apps/api/src/submission/submit-queue.service.ts:79`, `apps/api/src/export/queue.service.ts:108` | Already implemented on **both** queues |
| The services are exported | `apps/api/src/submission/submission.module.ts:70`, `apps/api/src/export/export.module.ts:70` | So a controller declared in the root module can inject them |

`getStatus()` is asserted by `apps/api/test/queue.start.test.ts:80` and `:103`
and is read by **no production code at all**. The state B2.3 asks for is already
computed every few seconds; nothing surfaces it. That is the actual gap.

**There is no separate worker process.** `submit-queue.service.ts:255` registers
`boss.work(...)` inside the API process, so "worker" in B2.3 is the same object
`getStatus()` already describes. Do not go looking for a worker deployment.

## What this round changes, and what it deliberately does not

### Fixed decisions — implement these, do not redesign them

**1. `/healthz` does not change. At all.** It stays dependency-free and stays
the livenessProbe. `apps/api/src/main.ts:21-22` already states the reason in the
source: *"Health is available before this optional queue connection is ready. A
queue outage therefore does not turn a live API into a dead container."* A
liveness probe that checks a database restarts pods during a database blip, and
a restart loop is a worse outage than the blip.

**2. A new `GET /readyz` carries the dependency checks**, and the Helm
**readinessProbe only** moves to it (`api-deployment.yaml:52-58`). The
livenessProbe stays on `/healthz`.

**3. What gates readiness, and what only reports.** This is a judgement and it
is mine, not the round's:

| Dependency | How it is checked | Effect on readiness |
|---|---|---|
| PostgreSQL | one trivial round trip (`select 1`) on the existing Kysely handle | **not ready** if it fails |
| submit queue | `SubmissionSubmitQueueService.getStatus()` | reported; **never gates** |
| export queue | `ExportQueueService.getStatus()` | reported; **never gates** |

The queues report but do not gate because the chart runs **one** API replica
(`values.yaml`, `api.replicaCount`). Marking the single pod not-ready over a
dead queue removes *all* traffic — including the reads and the report screens
that work perfectly — and there is no second pod to take over. A partial outage
would become a total one. Revisit when there is more than one replica or a
separate worker deployment; write that sentence into the code as a comment, so
the next person sees the reasoning rather than the rule.

**4. Status codes.** Ready → `200`. Not ready → `503`, with the same body shape
and the failing check described. Fixed before anything was measured, because any
non-2xx fails a Kubernetes probe and 503 is what a dependency failure is.

**5. `/readyz` must be exempt from authentication.**
`apps/api/src/http/keycloak-context.middleware.ts:264` special-cases
`GET /healthz` and lets it through. The kubelet sends no bearer token, so
without the same exemption for `/readyz` every probe gets 401 and the pod never
becomes ready. **This is the single most likely way to ship this round broken.**

**6. A new controller, not `AppController`.**
`apps/api/test/app.controller.test.ts:6` constructs `new AppController()` with
no arguments. Adding constructor injection there breaks that test for no reason.
Declare a new controller in the root module's `controllers` array
(`app.module.ts:104`) so it can inject the two exported queue services, and pass
the database through a provider beside the existing
`REQUEST_CONTEXT_MIDDLEWARE` one (`app.module.ts:105`).

**7. `app.boot.test.ts` gets the new route, and the check stays per-request.**
`apps/api/test/app.boot.test.ts` boots the real module graph and asserts the
mapped route list — it exists because a round once shipped 27 green tests over
an application that answered only `/healthz` (its own comment says so at
`:12-16`). Add `GET /readyz` to that list. And note that this test's environment
points `DATABASE_URL` at `tide_boot_check`, a database that need not exist: the
readiness round trip must happen **when the endpoint is called**, never during
module construction, or booting the graph starts failing.

**8. The response shape is a zod schema in `@tide/shared`**, beside
`healthResponseSchema` (`packages/shared/src/index.ts:17-23`), and the
controller parses through it exactly as `app.controller.ts:8` does. Name it for
readiness, and **not** `readiness` alone: `ConsolidationReadiness` already means
something else in this codebase (`apps/api/src/submission/types.ts:132`,
`apps/api/src/submission/submission.controller.ts:412`). A collision here would be genuinely confusing.

### Deliberately not changed — say so in the report, do not "fix" these

- **The web deployment's probes** (`deploy/helm/tide/templates/web-deployment.yaml:48,56`). nginx serves a
  static SPA; it has no dependency to be un-ready about, and its `/healthz` is a
  literal `return 200` in `apps/web/nginx.conf`. Correct as it is.
- **The compose healthcheck for the api service** (`docker-compose.yml:168`).
  Its job is "did the container come up", which is liveness. `demo-up.sh` waits
  on it, and moving it to `/readyz` would change what "api healthy" means in a
  script this project demos from.
- **Anything under `apps/api/src/data/`.** It is a danger zone. The readiness
  round trip uses the Kysely handle built at `app.module.ts:64`; it does not go
  through a repository, and it does not read a product table.

## The two proofs, and the decoy already exists

**A guard that only ever sees a working system cannot tell a real readiness
check from `return 200`.** Both halves are needed, and this project already has
an environment for each:

**Proof 1 — not ready, with no database.** The CI `images` job starts the API
container with no environment at all:
`.github/workflows/ci.yml:189` — `docker run -d --name tide-api-ci -p 13000:3000 tide-api:ci`.
The image's own default is `DATABASE_URL=postgresql://localhost:5432/tide`
(`apps/api/Dockerfile:25`), pointing at a port nothing listens on inside that
container. So in that container, after this round:

- `GET /healthz` → **200** (proving liveness stayed dependency-free), and
- `GET /readyz` → **503**.

Add the second assertion to that job beside `wait_for_http tide-api-ci`
(`ci.yml:215`). Give it a `timeout`, as every other step there does — a guard
that hangs is not reporting.

**This pair is the decoy.** An unconditional `ready` passes the cluster leg and
fails here; a `/healthz` that started checking the database passes here and
fails the first assertion. Neither mistake can go green.

**Proof 2 — ready, in a real cluster.** Add a leg to `deploy/delivery-test.sh`
that fetches readiness through the ingress the way `/api/healthz` is already
fetched (`deploy/delivery-test.sh:7026`, and the consecutive-success variant at
`:3327`), and requires `200` **and** a body reporting the database check as
passing. A 200 alone is not enough: `location / { try_files $uri $uri/ /index.html; }`
in `apps/web/nginx.conf` answers unknown paths with the SPA document and a 200,
which is the trap `prove_spa_assets_load` and `prove_brand_assets_load` in that
same file already exist for. **Assert on the body.**

Point the chart's readinessProbe at `/readyz` in the same change, so the
delivery test is exercising the probe path the cluster actually uses. The chart
already has the Pod-template checksum that makes an upgrade roll the pods (S5),
so no extra work is needed to make the new probe take effect.

## Controls — watch each one go red, and put the output in the report

1. **Break the readiness check, keep the endpoint.** Make `/readyz` return ready
   unconditionally, run the container leg from Proof 1, and record that it
   reports `503 expected, got 200` or equivalent. Restore.
2. **Remove the middleware exemption for `/readyz`** (item 5 above), and record
   what the probe path answers — it must be 401, not ready. Restore. This is the
   control for the failure mode most likely to reach production.
3. **Point the delivery-test leg at a path that does not exist** (for example
   `/api/readyz-not-a-route`) and record that it fails on the body check rather
   than passing on nginx's 200. Restore.

Control 3 is the one that proves the leg is not a status-code check wearing a
body check's name.

## Scope

**May change:** `packages/shared/src/index.ts` (the new schema only);
`apps/api/src/app.module.ts`; a new controller and its module/provider wiring
under `apps/api/src/`; `apps/api/src/http/keycloak-context.middleware.ts` (the
exemption only); tests under `apps/api/test/`;
`deploy/helm/tide/templates/api-deployment.yaml` (the readinessProbe path only);
`deploy/delivery-test.sh`; `.github/workflows/ci.yml` (the container smoke step
only); `founder docs/REPORT-F47.md`.

**May not change:** `apps/api/src/app.controller.ts`; anything under
`apps/api/src/data/`, `packages/db/` or `packages/calc-engine/`; the livenessProbe
on either deployment; `web-deployment.yaml`; `docker-compose.yml`; any
migration; `AGENTS.md`; `CLAUDE.md`.

**If you find a defect in a danger zone, report it. Do not fix it here.**

## Machine

Node `22.18.0` through `fnm`, in every shell including a background one:

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v   # must print v22.18.0
```

The founder's primary Compose stack is **down** — I stopped it and removed its
volumes after this session's brand round, so 5432, 8080, 8081 and 9000 are free.
Bring up your own PostgreSQL from your worktree's own compose project rather
than the primary checkout, where `dispose.sh` refuses to run.

**`deploy/delivery-test.sh` and `demo-up.sh` cannot both run** — both bind 8080.
The delivery test accepts another ingress port; a previous round used 18080.

**Two acceptance legs need something a worktree may not have.** Say so plainly
rather than working around it:

- Proof 1 needs a **Docker socket** to build and run `tide-api:ci`. If you have
  none, produce the same evidence without Docker: start the built API with
  `DATABASE_URL` pointing at a closed local port and record both endpoints'
  responses. Say in the report which of the two you did.
- Proof 2 needs **k3d and a full delivery run**, which is long. Add the leg
  either way. If your machine cannot complete the run, hand back with the leg
  written and unrun and say so — **I will run that leg myself.** A blocked
  acceptance is my debt, not yours.

```bash
tools/agent/worktree.sh new f47-readiness
# ... and before handing back:
tools/agent/dispose.sh
```

Then the two stray-worker checks in `AGENTS.md` — a `pnpm -F api dev` left
running becomes a second pg-boss worker and has cost this project three rounds.

Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1` in a round you hand back.

## Report

`founder docs/REPORT-F47.md`, machine-readable block first:

```
F47_READYZ_ADDED=YES|NO
F47_HEALTHZ_UNCHANGED=YES|NO
F47_MIDDLEWARE_EXEMPTION=YES|NO
F47_HELM_READINESS_MOVED=YES|NO
F47_PROOF1_METHOD=DOCKER|CLOSED_PORT
F47_PROOF1_HEALTHZ_STATUS=<http status>
F47_PROOF1_READYZ_STATUS=<http status>
F47_PROOF2_RUN=YES|NO|BLOCKED
F47_PROOF2_BODY_ASSERTED=YES|NO
F47_CONTROL1_RED=YES|NO
F47_CONTROL2_RED=YES|NO
F47_CONTROL3_RED=YES|NO
F47_SUITE=PASS|FAIL
```

`F47_SUITE` is `pnpm lint && pnpm typecheck && pnpm -F api test` — the suite,
not a control's outcome. Then: the response body of `/readyz` in both states,
verbatim; the three controls with their red output; what you left unchanged from
the "deliberately not changed" list; and **what you could not do.**

## Ask first

Anything that changes the `submission` state machine, `audit_log`, a migration,
or a dependency. Any change to a liveness probe. Any readiness rule beyond the
three dependencies in the table — in particular, do **not** add MinIO or
Keycloak to readiness without asking: `apps/api/src/export/file-store.ts:124`
records that assembly and `/healthz` deliberately never contact the client's
MinIO endpoint, and R3 forbids an external call on boot.

And if this brief contradicts `AGENTS.md`, stop and say so. A round that stops on
a contradiction is the protocol working, and the cost of that stop is mine.

## What this round may not conclude

It says nothing about how fast the API is, about queue drain, or about the pilot
gate. It does not prove the readiness signal is correct under a *partial*
database failure — only a total one. And a readiness probe on one replica cannot
provide availability; it can only stop a broken pod from claiming it is fine.
