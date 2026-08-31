# BRIEF F47 — a readiness endpoint that tells the truth, and a liveness probe that stays dumb

**Version 2.** v1 (`14511ca`) was reviewed and returned `NO-GO`: six blockers
and one advisory, **all seven upheld after I checked each against the source**.
Three were my own repeated faults — an acceptance that was a proxy for what it
claimed, a claim about the source I had not opened, and a control that could not
fail for the reason it named. One review round this time, so v2's corrections
are inline and this version ships.

Product round, `apps/api` + Helm + delivery test. Target model: **terra**.
Advances **B2.3**; see "What this does not close" — it does not finish it, and
v1 said it did.

## Revision

This is **v2**, written against `14511ca` on local `main` — the commit that
added v1 of this brief together with BRIEF-F48 and both review prompts. v1
claimed its commit added only itself, which was wrong. No product source landed
between v1 and v2.

`59c9951`, `4460c20` and `14511ca` are on local `main` and **not yet pushed**,
so CI has not run on them. The last green CI is `9599da2`, all four jobs.
`4460c20` adds a `prove_brand_assets_load` leg to `deploy/delivery-test.sh`,
which this round also edits, so expect it to be there.

## Why this round exists

`PLAN-PoC-Pilot.md:169` records B2.3 as open: *"`/healthz` thật: database,
pg-boss, worker"*. Re-checked, line by line:

- `apps/api/src/app.controller.ts:6-13` — `GET /healthz` returns
  `{status, service, version}` parsed by `healthResponseSchema`. `version` is
  `process.env.TIDE_REVISION`. **It touches nothing.**
- `deploy/helm/tide/templates/api-deployment.yaml:44-58` — `/healthz` is
  **both** the livenessProbe and the readinessProbe for the API pod.

So Kubernetes has no way to distinguish *this process is alive* from *this
process can serve a request*. A pod whose database is unreachable is routed
traffic and answers 500s for as long as the pod runs.

## What the queue status actually is — v1 got this wrong

v1 said the queue state B2.3 asks for "is already computed every few seconds".
**It is not.** `queueStatus` is assigned only inside the start path —
`apps/api/src/submission/submit-queue.service.ts:85`, `:90`, `:93`, `:96`,
`:109`, and the same five lines at `apps/api/src/export/queue.service.ts:114`,
`:119`, `:122`, `:125`, `:138`. After a successful start it reads `connected`
and **nothing ever moves it again**: the runtime error handlers at
`submit-queue.service.ts:230` and `queue.service.ts:196` write a log line and
nothing else.

`getStatus()` is therefore a **startup** fact, not a health signal. A pg-boss
connection that dies an hour after boot leaves it reading `connected` forever.

That changes what this round may claim. It is not a reason to skip the queue:
startup failure is real, it is what `QUEUE_START_MAX_ATTEMPTS = 6`
(`apps/api/src/queue/start-retry.ts:1`) exists to decide, and surfacing it beats
the nothing we surface today.

## The plumbing that does exist

| What | Where | Note |
|---|---|---|
| `QueueStartStatus` | `apps/api/src/queue/start-retry.ts:4-11` | `state: 'starting' \| 'connected' \| 'unavailable'`, plus `attempt`, `maxAttempts`, `lastError` |
| `getStatus(): QueueStartStatus` | `apps/api/src/submission/submit-queue.service.ts:79`, `apps/api/src/export/queue.service.ts:108` | On both queues, and read by **no production code** |
| The services are exported | `apps/api/src/submission/submission.module.ts:70`, `apps/api/src/export/export.module.ts:70` | So a controller in the root module can inject them |

**There is no separate worker process.** `submit-queue.service.ts:255` registers
`boss.work(...)` inside the API process, so "worker" in B2.3 is the same object
`getStatus()` describes. Do not go looking for a worker deployment.

## What this round changes

### Fixed decisions — implement these, do not redesign them

**1. `/healthz` does not change. At all.** It stays dependency-free and stays
the livenessProbe. `apps/api/src/main.ts:20-21` states the reason in the source:
*"Health is available before this optional queue connection is ready. A queue
outage therefore does not turn a live API into a dead container."* A liveness
probe that checks a database restarts pods during a database blip, and a restart
loop is a worse outage than the blip.

**2. A new `GET /readyz` carries the checks**, and the Helm **readinessProbe
only** moves to it (`api-deployment.yaml:52-58`). The livenessProbe stays.

**3. The database check lives in `src/data/`, because that is the rule.**
`apps/api/AGENTS.md:74-76` — *"`src/data/` — the only place that talks to the
database"*. v1 told the round to run `select 1` on the handle from
`app.module.ts:64` while forbidding `src/data/`, contradicting the package's own
rules. The review caught it; it was mine to catch.

Add **one new file**, `apps/api/src/data/readiness.repository.ts`: a single
`select 1` round trip, **no tenant argument, no product table, no `fact_value`,
no `audit_log`**. `apps/api/src/data/` is a danger zone, so this is the one
addition the round is authorised to make there and **nothing else in that
directory may be touched.** I review that file line by line at merge. If it
needs to be much larger than fifteen lines, stop and say why.

**4. What gates readiness, and what only reports.**

| Dependency | Signal | Gates? |
|---|---|---|
| PostgreSQL | live `select 1` | **yes** — not ready if it fails |
| submit queue | `getStatus().state`, a **startup** fact | **yes**, and only on `unavailable` |
| export queue | `getStatus().state`, a **startup** fact | no — reported only |

v1 pre-committed "the queues never gate" and the review was right to reject it.
The submit queue gates because of a hazard v1 did not know about — see the next
section. `unavailable` is reached only after `QUEUE_START_MAX_ATTEMPTS` exhausted
retries (`submit-queue.service.ts:109`), so it is a considered signal, not a
flapping one. `starting` is **ready**: it is the normal state during boot and
during a retry, and gating on it would make every restart a rolling outage.

The export queue does not gate because a failed export strands nothing — it is a
retryable artefact, not a workflow state.

**5. The exact response contract, and no infrastructure detail on the wire.**
`/readyz` is unauthenticated (decision 8). `QueueStartStatus.lastError` is a raw
pg-boss error string and can carry a connection string. **It must not be
serialised.** The schema is exactly:

```
200 { "status": "ready",    "service": "api", "version": "<rev>",
      "checks": { "database":    { "state":   "ok" | "failed" },
                  "submitQueue": { "startup": "starting"|"connected"|"unavailable" },
                  "exportQueue": { "startup": "starting"|"connected"|"unavailable" } } }
503 { "status": "not_ready", ... the same object, the same three checks ... }
```

Three checks, always all three, in both states. States and nothing else — no
`lastError`, no `attempt`, no host, no URL. `status` is the discriminator the
delivery test asserts on.

**6. Status codes.** Ready → `200`. Not ready → `503`. Fixed before anything was
run: any non-2xx fails a Kubernetes probe, and 503 is what a dependency failure
is.

**7. Name the queue fields for what they are** — `startup`, not `state` and not
`health`. Someone reading this endpoint during an incident must not believe it
says the queue is working *now*. Put the reason in a comment beside it, with the
two line numbers from the section above.

**8. `/readyz` must be exempt from authentication.**
`apps/api/src/http/keycloak-context.middleware.ts:264` special-cases
`GET /healthz`. The kubelet sends no bearer token, so without the same exemption
every probe gets 401 and the pod never becomes ready.

**9. A new controller, not `AppController`.**
`apps/api/test/app.controller.test.ts:6` constructs `new AppController()` with no
arguments; adding injection there breaks that test for no reason. Declare a new
controller in the root module's `controllers` array (`app.module.ts:104`) so it
can inject the two exported queue services, with the readiness repository passed
through a provider beside the existing one (`app.module.ts:105`). **Name the
injection token explicitly** — `apps/api/AGENTS.md:60-62` records that an
inferred parameter is `undefined` at runtime while `tsc`-built tests still pass.

**10. `app.boot.test.ts` gets the new route, and the check stays per-request.**
That test boots the real module graph and asserts the mapped routes; its comment
at `:12-16` records the round that shipped 27 green tests over an application
that answered only `/healthz`. Add `GET /readyz`. Its environment points
`DATABASE_URL` at `tide_boot_check`, a database that need not exist, so the
round trip must happen **when the endpoint is called**, never during module
construction.

**11. The response schema is a zod schema in `@tide/shared`**, beside
`healthResponseSchema` (`packages/shared/src/index.ts:17-23`), parsed exactly as
`app.controller.ts:8` does. Do not name it `readiness` alone: that word already
means `ConsolidationReadiness` here (`apps/api/src/submission/types.ts:132`,
`apps/api/src/submission/submission.controller.ts:412`).

### A defect this round found and must NOT fix

Checking the gating decision surfaced a real hole. Confirm it, **report it, and
change none of it:**

`apps/api/src/submission/submit-coordinator.service.ts:188` commits the
submission to `PROCESSING` via `claimProcessing`, and only then does `:197`
`await this.queue.enqueue(job)`. `enqueue` throws `QUEUE_UNAVAILABLE` when the
boss is absent (`submit-queue.service.ts:135-140`). The only reconciler,
`reconcilePendingSubmissions`, is scheduled inside the queue service and runs
only after the boss has started (`submit-queue.service.ts:257-266`).

So with PostgreSQL healthy and pg-boss down, a load-shed submit can be left
`PROCESSING` with nothing to finish it. **The `submission` state machine is
Ask first**, so this round does not touch it. Gating readiness on the submit
queue's `unavailable` state reduces the exposure; it does not close it. Put it
in the report as a finding, with these line numbers, and I decide whether it
becomes its own round.

### Deliberately not changed — say so in the report, do not "fix" these

- **The web deployment's probes**
  (`deploy/helm/tide/templates/web-deployment.yaml:48,56`). nginx serves a static
  SPA with no dependency to be un-ready about, and its `/healthz` is a literal
  `return 200` in `apps/web/nginx.conf`.
- **The compose healthcheck for the api service** (`docker-compose.yml:168`).
  Its job is "did the container come up", which is liveness, and `demo-up.sh`
  waits on it.
- **Everything in `apps/api/src/data/` except the one new file** in decision 3.

## The proofs

**A guard that only ever sees a working system cannot tell a real readiness
check from `return 200`.** Four legs, three of them in environments this project
already has.

**Proof 1 — not ready, no database.** CI's `images` job starts the API container
with no environment at all (`.github/workflows/ci.yml:189`), and the image's own
default `DATABASE_URL=postgresql://localhost:5432/tide`
(`apps/api/Dockerfile:25`) points at a port nothing listens on inside it. After
this round, in that container:

- `GET /healthz` → **200** (liveness stayed dependency-free), and
- `GET /readyz` → **503**, with `checks.database.state = "failed"` **and both
  queue fields present**.

Assert all four facts beside `wait_for_http tide-api-ci` (`ci.yml:215`), with a
`timeout` as every other step there has.

**This pair is the decoy.** An unconditional `ready` fails the second; a
`/healthz` that started checking the database fails the first; and an endpoint
that omits the queue checks — which every one of v1's proofs would have passed —
fails the field assertion.

**Proof 2 — ready, in a real cluster.** Add a leg to `deploy/delivery-test.sh`
fetching readiness through the ingress the way `/api/healthz` already is
(`deploy/delivery-test.sh:7026`, and the consecutive-success variant at `:3327`).
Require `200` **and** `status == "ready"` **and** all three check fields present.
Assert on the parsed body, never the status alone.

**Proof 3 — the probe actually moved.** v1 stopped at Proof 2, and the review was
right: an ingress request proves the endpoint exists, not that the kubelet uses
it. A round could add `/readyz`, never touch the chart, and stay green.

In the same delivery run, read it from the cluster:

```bash
kubectl get deployment <api> -o jsonpath='{.spec.template.spec.containers[0].livenessProbe.httpGet.path} {.spec.template.spec.containers[0].readinessProbe.httpGet.path}'
```

Require exactly `/healthz /readyz`. The chart already carries the Pod-template
checksum that makes an upgrade roll the pods (S5), so nothing extra is needed
for the change to take effect.

**Proof 4 — the SPA-200 trap is real, and this leg is not fooled by it.** v1's
control used `/api/readyz-not-a-route`, and the review is right that it was
worthless: `deploy/helm/tide/templates/ingress.yaml:35` routes `/api(/|$)(.*)`
to the API service, so that path reaches Nest and gets a 404 — a status-only
check would have gone red too, proving nothing about body assertion. Two steps
instead:

1. Request a missing path on the **web** ingress (no `/api` prefix) and record
   that it returns **200 with HTML** — `apps/web/nginx.conf:50` is
   `try_files $uri $uri/ /index.html`. That establishes the trap exists.
2. Point the readiness leg at that path and record that it fails on the JSON
   discriminator rather than passing on the 200.

## Controls — watch each go red, and paste the output

1. **Ready unconditionally.** Make `/readyz` return ready whatever the checks
   say, run Proof 1, record the 503 expectation failing. Restore.
2. **Remove the middleware exemption for `/readyz`** (decision 8) and record what
   the probe path answers — it must be 401, not ready. Restore. This is the
   failure most likely to reach production.
3. **Revert the chart's readinessProbe to `/healthz`**, leaving the endpoint in
   place, and record that Proof 3 goes red **while Proof 2 still passes**.
   Restore. That divergence is the whole reason Proof 3 exists.
4. **The Proof 4 pair**, which is a control in its own right.

## Scope

**May change:** `packages/shared/src/index.ts` (the new schema only);
`apps/api/src/app.module.ts`; a new controller and its provider wiring under
`apps/api/src/`; **one new file** `apps/api/src/data/readiness.repository.ts`;
`apps/api/src/http/keycloak-context.middleware.ts` (the exemption only); tests
under `apps/api/test/`; `deploy/helm/tide/templates/api-deployment.yaml` (the
readinessProbe path only); `deploy/delivery-test.sh`; `.github/workflows/ci.yml`
(the container smoke step only); `founder docs/REPORT-F47.md`.

**May not change:** `apps/api/src/app.controller.ts`; anything else under
`apps/api/src/data/`; `apps/api/src/submission/` and `apps/api/src/export/`,
including the coordinator hazard above; `packages/db/`; `packages/calc-engine/`;
the livenessProbe on either deployment; `web-deployment.yaml`;
`docker-compose.yml`; any migration; `AGENTS.md`; `CLAUDE.md`.

**A defect found in a danger zone is reported, not fixed.**

## Machine

Node `22.18.0` through `fnm`, in every shell including a background one:

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v   # must print v22.18.0
```

The founder's primary Compose stack is **down** and its volumes removed, so
5432, 8080, 8081 and 9000 are free. Start PostgreSQL from **your worktree's own**
compose project, not the primary checkout, where `dispose.sh` refuses to run.

**`deploy/delivery-test.sh` and `demo-up.sh` cannot both run** — both bind 8080.
The delivery test accepts another ingress port; a previous round used 18080.

**Two legs need something a worktree may not have. Say so rather than working
around it:**

- Proof 1 needs a **Docker socket**. Without one, produce the same four facts by
  starting the built API with `DATABASE_URL` pointing at a closed local port.
  Report which method you used.
- Proofs 2, 3 and 4 need **k3d and a full delivery run**, which is long. Write
  the legs either way. If your machine cannot complete the run, hand back with
  them written and unrun and say so — **I will run them myself.** A blocked
  acceptance is my debt, not yours.

```bash
tools/agent/worktree.sh new f47-readiness
# ... and before handing back:
tools/agent/dispose.sh
```

Then the two stray-worker checks in `AGENTS.md`: a `pnpm -F api dev` left running
becomes a second pg-boss worker and has cost this project three rounds. Never set
`TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1` in a round you hand back.

## Report

`founder docs/REPORT-F47.md`, machine-readable block first:

```
F47_VERDICT=LANDED|BLOCKED|INCONCLUSIVE
F47_READYZ_ADDED=YES|NO
F47_HEALTHZ_UNCHANGED=YES|NO
F47_DATA_FILES_ADDED=<count>
F47_MIDDLEWARE_EXEMPTION=YES|NO
F47_SCHEMA_HAS_ALL_THREE_CHECKS=YES|NO
F47_LASTERROR_SERIALISED=YES|NO
F47_HELM_READINESS_MOVED=YES|NO
F47_PROOF1_METHOD=DOCKER|CLOSED_PORT
F47_PROOF1_HEALTHZ_STATUS=<http status>
F47_PROOF1_READYZ_STATUS=<http status>
F47_PROOF1_QUEUE_FIELDS_PRESENT=YES|NO
F47_PROOF2_RUN=YES|NO|BLOCKED
F47_PROOF3_PROBE_PATHS=<liveness> <readiness>
F47_PROOF4_WEB_FALLBACK_HTML=YES|NO
F47_CONTROL1_RED=YES|NO
F47_CONTROL2_RED=YES|NO
F47_CONTROL3_RED=YES|NO
F47_COORDINATOR_HAZARD_CONFIRMED=YES|NO|NOT_CHECKED
F47_SUITE=PASS|FAIL
```

`F47_LASTERROR_SERIALISED` must be `NO`. `F47_DATA_FILES_ADDED` must be `1`.
`F47_SUITE` is `pnpm lint && pnpm typecheck && pnpm -F api test` — the suite, not
a control's outcome. Then: both `/readyz` bodies verbatim; the four controls with
their red output; the coordinator finding; what you left unchanged; and **what
you could not do.**

## Ask first

Anything touching the `submission` state machine, `audit_log`, a migration, or a
dependency. Any change to a liveness probe. Any second file under
`apps/api/src/data/`. Any readiness rule beyond the three in the table — in
particular do **not** add MinIO or Keycloak:
`apps/api/src/export/file-store.ts:124` records that assembly and `/healthz`
deliberately never contact the client's MinIO endpoint, and R3 forbids an
external call on boot.

And if this brief contradicts `AGENTS.md` or `apps/api/AGENTS.md`, stop and say
so. v1 contradicted the second one. A round that stops on a contradiction is the
protocol working, and the cost of that stop is mine.

## What this does not close

**B2.3 is not finished by this round, and v1 was wrong to say it was.** The
database leg is a live check. The queue legs are **startup** facts that never
degrade, so a pg-boss connection that dies after boot is invisible to `/readyz`.
Real runtime queue health needs a heartbeat — a periodic probe writing the
observed state back into `queueStatus` — and that is its own round against
`apps/api/src/submission/` and `apps/api/src/export/`. Say so plainly in the
report, so the plan is corrected rather than quietly marked done.

It also says nothing about latency, queue drain or the pilot gate; it does not
prove behaviour under a *partial* database failure, only a total one; and a
readiness probe on one replica cannot provide availability — it can only stop a
broken pod from claiming it is fine.

## Changed from v1

Every item is an upheld review blocker, checked against the source before it was
accepted.

- **Data boundary.** v1 required the readiness query outside `src/data/` while
  forbidding that directory — contradicting `apps/api/AGENTS.md:74-76`. Now one
  named, minimal file inside it, authorised explicitly, everything else there
  still forbidden.
- **Startup, not health.** v1 claimed the queue state "is already computed every
  few seconds". It is written only in the start path and never again; runtime
  errors only log. The fields are renamed `startup`, and B2.3 is recorded as
  advanced, not closed.
- **One of the queues does gate.** v1 pre-committed "never gates" from a
  single-replica argument. `submit-coordinator.service.ts:188`/`:197` can leave a
  submission `PROCESSING` with no reconciler when pg-boss is down — a workflow
  handoff failure, not a disabled button. The submit queue now gates on
  `unavailable`; the hazard itself is reported, not fixed.
- **An exact contract.** v1 named two queue statuses in prose and proved neither:
  an endpoint omitting both queues passed every stated proof, and nothing forbade
  serialising `lastError` — a raw pg-boss string — on an unauthenticated route.
  The schema is now written out, all three checks are asserted in both states,
  and `lastError` is banned from the wire.
- **Proof 3 is new.** v1's cluster leg proved `/readyz` answers through the
  ingress, which is not the kubelet using it; the chart could have been left
  untouched and the leg still passed. The deployed Deployment's probe paths are
  now read and asserted, with a control that reverts the chart.
- **Control 3 replaced, now Proof 4.** v1 used `/api/readyz-not-a-route` to
  exercise the SPA-200 fallback. `ingress.yaml:35` routes `/api(/|$)(.*)` to the
  API, so that path never reaches the fallback and a status-only check would have
  gone red too. The trap is now established on the web ingress first, then used.
- **Revision provenance.** v1 said its commit added only itself; `14511ca` added
  two briefs and two prompts.
