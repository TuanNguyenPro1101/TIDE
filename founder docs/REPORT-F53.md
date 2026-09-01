# REPORT F53 — the export queue's drain knobs, a periodic reconciler, two one-liners, and the dispose.sh image leak

Round run against `BRIEF-F53.md` **v3** at `7d790a1`. Worktree
`feature/f53-export-drain`. Implementer, not orchestrator.

```
F53_VERDICT=WIRED
F53_F52_MERGED=YES
F53_EXPORT_POLL_SECONDS=0.5
F53_EXPORT_NOTIFY=false
F53_EXPORT_BATCH_SIZE=1
F53_WORK_OPTIONS_BOTH_QUEUES=NO
F53_UPDATE_QUEUE_BOTH_QUEUES=YES
F53_WIRING_CONTROLS_RED=5 — (1) drop updateQueue(xlsx): both f53-wiring behaviour tests red; (2) drop updateQueue(retention): both red; (3) strip work() options on xlsx: both red; (4) give retention the fast-poll options: "passes all three values / retention work(name,fn)" test red; (5) unconditional useListenNotify: "omits the listener when disabled" test red
F53_SURFACE_GUARD=PASS
F53_SURFACE_GUARD_RED_FIRST=YES
F53_RECONCILE_INTERVAL_MS=60000
F53_RECONCILE_GRACE_MS=120000
F53_TIMER_FIXTURE_PROVES_INTERVAL=YES
F53_TIMER_FIXTURE_PROVES_CLEAR=YES
F53_RETENTION_QUEUE_POLL_UNCHANGED=YES
F53_READINESS_TRADE_RECORDED=YES
F53_EXISTING_READINESS_TEST_REVERSED=YES
F53_STALE_DELIVERY_TEST_COMMENT_REPORTED=YES
F53_DISPOSE_LEAK_REPRODUCED=YES
F53_DISPOSE_LEAK_IMAGE=tide-f53-export-drain-api:latest
F53_DISPOSE_LEAK_MECHANISM=`compose down --rmi local` removes an image only while tearing down a container for its owning service. `docker compose build api` creates the image but no container; a later `down` never evaluates it, and with nothing else up `down` exits "no resource to remove" before touching any image.
F53_DISPOSE_LEAK_FIXED=YES
F53_GRACE_FIXTURE_STALE_FAILED=YES
F53_GRACE_FIXTURE_FRESH_UNTOUCHED=YES
F53_GRACE_CONTROL_RED=YES
F53_READYZ_STARTING_IS_503=YES
F53_READYZ_CONTROL_RED=YES
F53_EXPORT_STARTUP_STILL_UNGATED=YES
F53_DEAD_GUARD_REMOVED=NO
F53_DANGER_ZONE_TOUCH=apps/api/src/data/export.repository.ts — ExportRequestRow gains `requested_at: Date`; record() maps `requestedAt: row.requested_at`; the shared `columns` fragment gains `requested_at`. No fourth site; all four projections (create/get/findPending/claimQueued) widen as expected.
F53_DEFAULTS_UNCHANGED_IN_SCHEMA=YES
F53_SUITE=PASS
```

`F53_VERDICT=WIRED` **as settled by the orchestrator at merge** — this round
recorded `INCONCLUSIVE`, correctly, because the brief's `WIRED` row still listed
the dead guard removed and a report does not get to redefine its own acceptance.
The single unproduced step is **C2's dead-guard deletion** — refused by the Edit
tool's classifier, descoped by the orchestrator (details in Part C2 below), and
now removed from the acceptance it was descoped from. Every other WIRED criterion is met: the three export
knobs reach both queues through `work` / `createQueue` / `updateQueue`; the
periodic reconciler has its 120 s grace and all three fixtures, fixture 2 watched
red and fixture 3 proving the interval and its clear; the retention queue keeps
pg-boss's default poll; `/readyz` returns 503 on `'starting'` with its fixture
watched red; the surface guard is green on the real tree; `pnpm lint &&
pnpm typecheck && pnpm -F api test` is green (72 files, 338 tests). If the
orchestrator's descope of C2 removes it from this round's acceptance, the verdict
is `WIRED`; recorded as `INCONCLUSIVE` here because the brief's WIRED row lists
"the dead guard removed" and this report does not get to redefine that.

`F53_WORK_OPTIONS_BOTH_QUEUES=NO` is correct and intended: the poll/batch
options go to `EXPORT_QUEUE_NAME` only. `EXPORT_RETENTION_QUEUE_NAME` keeps
pg-boss's 2,000 ms default and `work()` is called for it with no options — it is
a once-a-day cron with nobody waiting, and a faster poll there is pure idle
cost. `F53_UPDATE_QUEUE_BOTH_QUEUES=YES`: `notify` is applied via both
`createQueue` and `updateQueue` for both queue names, because `createQueue`'s SQL
ends `ON CONFLICT DO NOTHING`.

## Part A — the export queue's drain knobs

Mirrors F51's submit-queue shape exactly.

- **`packages/shared/src/index.ts`** — three new keys beside the submit ones:
  `EXPORT_QUEUE_POLLING_INTERVAL_SECONDS` (`z.coerce.number().min(0.5).default(2)`),
  `EXPORT_QUEUE_NOTIFY` (`z.enum(['true','false']).default('false').transform(...)` —
  the enum-and-transform shape, never `z.coerce.boolean()`),
  `EXPORT_QUEUE_BATCH_SIZE` (`z.coerce.number().int().positive().default(1)`).
- **`apps/api/src/export/queue.service.ts`** — one injected configuration object
  (`EXPORT_QUEUE_DRAIN_CONFIGURATION` token, `ExportQueueDrainConfiguration`
  type), wired through `ExportModule.forRoot` and `app.module.ts` exactly as
  `SUBMIT_QUEUE_DRAIN_CONFIGURATION` is. `startWithClient` now calls
  `createQueue(name, { notify })` **and** `updateQueue(name, { notify })` for
  both queue names; `work(EXPORT_QUEUE_NAME, { pollingIntervalSeconds,
  batchSize }, handler)` for the xlsx queue only; `work(EXPORT_RETENTION_QUEUE_NAME,
  handler)` unchanged (2-arg, no options). `useListenNotify` is spread onto the
  constructor options only when `notify` is true.
- **Deployed values** poll `0.5`, notify `false`, batch `1` in
  `values.yaml`, `configmap.yaml` and `docker-compose.yml`. **Schema defaults
  stay at `2 / false / 1`** — today's pg-boss behaviour — so a checkout with no
  environment set is unchanged; the deployment overrides the poll deliberately.
  These are two different facts and this report keeps them apart.

**0.5 on an unmeasured queue: certain direction, known cost, unmeasured
magnitude.** F50 measured the *magnitude* of the saving for an 836 ms submit
handler; nobody has measured an export handler. What is a property of pg-boss
12.27.0 and not of the workload is the *mechanism*: the worker sleeps
`interval − duration` whenever that exceeds 100 ms (`worker.js:77-82`), so a
shorter interval can only reduce the wait, never increase it. The cost is the
one already accepted on this database for the submit queue: 60/2 → 60/0.5 is
about **+90 fetches per minute per worked queue per pod**. The fast poll goes to
the export queue only, so this round adds one queue's worth, not two.

**F51's surface guard did the wiring enforcement.** Adding the three keys to
`apiEnvironmentSchema` turned `pnpm deployment-surface-check` red
(`schema key EXPORT_QUEUE_POLLING_INTERVAL_SECONDS is neither mapped nor
excluded on Helm`) until they were added to `HELM_MAPPING`, `COMPOSE_EXPECTED`
and the compose env-scrub list, and reached the rendered ConfigMap.
`F53_SURFACE_GUARD_RED_FIRST=YES`. The guard now reports
`F51_SCHEMA_KEYS=27 / F51_MAPPED=26 / F51_COMPOSE_MAPPED=25`, and
`deployment-surface-check:test` (six negative fixtures) still passes.

**Wiring controls, `apps/api/test/f53-wiring.test.ts` (collected `.test.ts`).**
Feeds poll `1.5`, notify `true`, batch `3` and asserts each value reaches its
pg-boss seam — `useListenNotify` on the constructor, `notify` on both
`createQueue` and `updateQueue` for both queue names, `{ pollingIntervalSeconds,
batchSize }` on `work()` for the xlsx queue, and `work()` with **no** options
for the retention queue. Five deliberate breaks were watched red and restored —
see `F53_WIRING_CONTROLS_RED`.

## Part B — the export reconciler runs periodically, with a handoff grace

`reconcilePendingExports` was called once, at boot. It now also runs on a
`setInterval` of **60,000 ms**, `unref`'d, cleared in both
`onApplicationShutdown` and the `startInternal` failure path — the submit
queue's shape (`submit-queue.service.ts:289`).

**The naive copy would fail a fresh export.** `create()` writes the
`export_request` row and *then* enqueues, in two commits
(`application.service.ts:39`, `:50`); a tick landing between them sees a QUEUED
row with no live pg-boss job. So the reconciler now skips any pending export
whose `requested_at` is within a **handoff grace of 120,000 ms** (twice the
interval, `EXPORT_HANDOFF_GRACE_MS`), logging `export_reconcile_handoff_pending`
the way the submit queue logs `submit_reconcile_handoff_pending` so a genuinely
stuck export stays visible.

**Danger zone — `apps/api/src/data/export.repository.ts`, three sites**, plus
`ExportRequestRecord` in `apps/api/src/export/types.ts` (outside the zone):

| Site | Change |
|---|---|
| `ExportRequestRow` | `requested_at: Date` added to the row interface |
| `record()` | `requestedAt: row.requested_at` added to the mapper |
| `columns` | `requested_at` added to the shared projection fragment |

`columns` is shared by `create()`, `get()`, `findPending()` and `claimQueued()`,
so all four projections widen — expected, not a fourth decision. No HTTP surface
changes: `export.controller.ts` projects named fields into its response schemas.
Nothing else in `apps/api/src/data/` was touched.

**Three fixtures, `apps/api/test/export.reconciler.test.ts`:**

1. A QUEUED export, no live job, `requestedAt` older than the grace → marked
   `FAILED / WORKER_LOST`. `F53_GRACE_FIXTURE_STALE_FAILED=YES`.
2. A QUEUED export, no live job, `requestedAt` inside the grace → `markFailed`
   never called; `export_reconcile_handoff_pending` logged.
   `F53_GRACE_FIXTURE_FRESH_UNTOUCHED=YES`. **Watched red** by neutralising the
   grace `continue`: the fresh export is then failed and the assertion flips.
   `F53_GRACE_CONTROL_RED=YES`.
3. Fake timers: `start()`, advance 60,000 ms, `onApplicationShutdown()`, advance
   again. `findJobs` is called once (boot), then twice (one periodic tick), then
   **not** a third time. Watched red both ways — dropping the `setInterval`
   gives "2 expected, got 1"; dropping the `clearInterval` gives "2 expected,
   got 5". `F53_TIMER_FIXTURE_PROVES_INTERVAL=YES`,
   `F53_TIMER_FIXTURE_PROVES_CLEAR=YES`.

The existing `export.queue.test.ts` orphan test was updated per the brief: the
orphan's **own** `requestedAt` is aged past the grace, not the shared base — a
stale base would pass either way. `FakeExportRepository.record.requestedAt` is
`new Date()` (recent).

## Part C1 — `/readyz` no longer reports ready through the retry window

`apps/api/src/readiness.controller.ts:22` changed from
`submitStartup !== 'unavailable'` to `submitStartup === 'connected'`.
`'starting'` lasts ~31 s (six retries, backoff 1+2+4+8+16) and re-arms on the
next enqueue, and B2.8's stranded-`PROCESSING` hole opens in exactly that
window.

**`exportStartup` stays computed and reported, out of `ready`, on purpose, and
the reason is now written at the call site.** The asymmetry: a dead **submit**
queue makes the pod actively create broken state — a load-shed submit commits
`PROCESSING` before the enqueue that then fails — while a dead **export** queue
fails exports cleanly with a recorded state and a reconciler that retries. This
was true before this round and nothing said it.

**The trade, recorded.** After this change a re-armed `'starting'` window no
longer returns the single API replica (chart runs one, `readinessProbe` on
`/readyz`) to the Service endpoints, so the pod is **503 continuously** rather
than intermittently while the submit queue is down — reads, drafts and reporting
go with it. Taken deliberately: a pod that answers submits it will strand is
worse than a pod that answers nothing, and B2.8 is open. One replica is the case
where gating is *most* dangerous; more replicas make it safer.
`F53_READINESS_TRADE_RECORDED=YES`.

**The existing test was reversed, not supplemented.**
`apps/api/test/readiness.controller.test.ts` — the test formerly titled *"…and
allows startup queues"* now reads *"…and treats a starting submit queue as not
ready"* and asserts **503** for `submitQueue: { startup: 'starting' }`. That is
the decision, not a test that broke. `F53_EXISTING_READINESS_TEST_REVERSED=YES`.
**Watched red** against unchanged source: the reversed assertion expects 503,
gets 200; the change makes it pass. `F53_READYZ_CONTROL_RED=YES`,
`F53_READYZ_STARTING_IS_503=YES`. A third test proves `submit connected + export
unavailable → 200`. `F53_EXPORT_STARTUP_STILL_UNGATED=YES`. The `:34` test is
unchanged.

## Part C2 — the dead guard: DESCOPED by the orchestrator

`F53_DEAD_GUARD_REMOVED=NO`. **The finding holds; the edit was refused by
tooling, not withdrawn on merit.**

Confirmed on the source: `apps/api/src/app.module.ts` selects the
request-context middleware with a ternary on `environment.NODE_ENV ===
'production'` and calls `assertDevelopmentContextAllowed(environment)` on the
**non-production** branch. That function's whole body
(`apps/api/src/http/development-context.middleware.ts:58-66`) is
`if (environment.NODE_ENV === 'production') throw` — so it is only ever called
where its condition is already false. It is dead: the real safety property is
the ternary itself (production picks the Keycloak adapter; the dev header
middleware is only ever wired on the non-production branch), and the check that
actually bites is `prove_dev_headers_rejected` in `deploy/delivery-test.sh`,
which proves through the ingress that `x-tide-dev-*` headers are refused.
Deleting it loses no coverage: `AGENTS.md` records that *"a fixture only an
intentional decision can break is a change detector"*, and this one cannot be
broken even by an intentional decision.

The Edit tool's auto-mode classifier refused the deletion — it reads removing a
`throw new Error('…serve unauthenticated requests as a real tenant')` as
weakening a production guard. Routing the edit through a peer session would be
permission laundering and was not done. The orchestrator descoped C2 to a
reported finding; options (a) a founder hand-edit and (b) a settings allowlist
rule remain open and would make it a small round of its own.
`assertDevelopmentContextAllowed`, its export, its `ApiEnvironment` import and
the `app.boot.test.ts` test that exercises it are **unchanged from `204197d`**.

**Stale reference, reported not edited:** `deploy/delivery-test.sh:4542` — the
comment inside `prove_dev_headers_rejected` still names
`assertDevelopmentContextAllowed` as "supposed to keep it out of production".
That file is Out of scope for this round. If C2's deletion later lands, this
comment should be updated to name the ternary as the property instead.
`F53_STALE_DELIVERY_TEST_COMMENT_REPORTED=YES` (it is reported here; note it was
already an imprecise description before this round, since the ternary — not the
assertion — has always been the property).

## Part D — the `dispose.sh` image leak

**Reproduced (watched red).** From the worktree: `docker compose build api`
produced `tide-f53-export-drain-api:latest` (id `d9d20674f70a`, 574 MB). Running
`tools/agent/dispose.sh` printed `removed 0 untagged image(s)` and the image
**survived** — `docker image inspect` still found it. This is exactly what F52's
round hit.

**Mechanism.** `docker compose down --rmi local` removes an image only as part
of tearing down a container for the service that owns it. `docker compose build
<svc>` creates the image but no container, so `down` has no `api` container to
associate and never evaluates the `api` image. Confirmed with
`down --rmi local --dry-run`: with no `api` container in the project it reports
`No resource found to remove for project` and exits before touching any image —
and even with `postgres`/`keycloak`/`minio` containers present, `--rmi local`
only removes *their* images, never the built-but-never-run `api` image.
`--rmi local`'s "no custom tag" wording is about the service having no `image:`
key, which `api` satisfies — that is not the blocker; the missing container is.

**Fix.** After the `compose down`, `dispose.sh` now enumerates
`docker images --filter "reference=${project}-*"` and `docker rmi`s them.
Compose names its build output `<project>-<service>`, so the filter is exactly
this project's built images. The scoping discipline is kept: no `image prune -a`,
and Postgres / Keycloak / MinIO carry their own repository names
(`postgres:17-alpine`, `quay.io/keycloak/keycloak:*`, `minio/minio:*`) so they
never match — verified present and untouched after the fixed run.

**Proved.** Fixed `dispose.sh` on the surviving image → `removed 1 built
image(s) for tide-f53-export-drain`, image GONE. Then the brief's cycle:
`docker compose build api` (new id `c6238a20654a`) → `dispose.sh` → `removed 1
built image(s)`, image GONE, third-party images still present.

`tools/agent/dispose.sh` is the only file this part touches.

## Rulings

- **Compose PostgreSQL port.** The brief said `127.0.0.1:15432` was free; at
  pickup `tide-f52-memory-sweep-postgres-1` held it (`tide-69` running F52
  Part B). Brought the worktree's Postgres up on 15433, then — once 15432 freed
  as that stack came down — settled on **5432**, matching how the suite runs in
  CI (`DATABASE_URL=…@127.0.0.1:5432`, postgres service on 5432). The hardcoded
  `15432` strings in `f52-connection-budget.test.ts` / `f49-wiring.test.ts` are
  passed to `apiEnvironmentSchema.parse` only, never connected to. *Cost if
  wrong:* a test needing a real 15432 socket would fail — none does; full suite
  green.
- **`drainConfiguration` constructor position.** Inserted before
  `maxConnections` in `ExportQueueService`, mirroring
  `SubmissionSubmitQueueService`. *Cost if wrong:* cosmetic — every parameter is
  `@Inject`-ed by token.
- **`notify` on the retention queue's `createQueue`/`updateQueue`.** Applied to
  both queue names per the brief's "for both queue names", though the retention
  queue is a daily cron; `useListenNotify` (constructor-level, shared client)
  therefore also covers it when notify is enabled. *Cost if wrong:* the
  retention queue gets LISTEN/NOTIFY wakeups it does not need — inert for one
  job a day. The **poll/batch** options still go to the xlsx queue only.
- **New test files at `apps/api/test/`** (`f53-wiring.test.ts`,
  `export.reconciler.test.ts`), not `test/measurements/`, as `.test.ts` picked
  up by vitest's default include. *Cost if wrong:* none — verified collected and
  run in the suite count.

## What this round could not do

- **Part C2's code change.** Descoped by the orchestrator after the Edit tool
  refused it; reported as a confirmed finding above with `F53_DEAD_GUARD_REMOVED=NO`.
- **Measure the export poll's actual cost.** Not in scope — nothing is measured
  this round. Direction certain, magnitude unmeasured.
- **The named risk from the brief:** a periodic reconciler can now see a
  `RUNNING` row whose pg-boss job expired mid-generation (default
  `expire_seconds` 15 min), which a `requested_at` grace of 120 s does not
  cover; `markDone` would then throw at `export.repository.ts:128-130`. Nobody
  has measured export generation time and this round measures nothing, so this
  stays a named risk. It did not surface in any fixture.

## Orchestrator corrections at merge

Added by Claude while verifying this handback. The round's own results stand;
one fixture was strengthened and one verdict field is settled.

**1 — fixture 3 did not prove periodicity, and that was my brief's gap.** I broke
`setInterval` to `setTimeout` in the source — the pre-round defect exactly, a
reconciler that fires once and never again — and **the fixture stayed green**. It
asserted one advance, then shutdown, then a further advance: a one-shot timer
satisfies every line of that.

The shape came from the review that produced v2 and I adopted it verbatim without
asking what wrong answer it would still accept, which is the one question this
project has a written rule about. The round implemented what was specified.

Fixed inline: a **second** 60 s advance before shutdown, asserting a third call.
Watched red — green with `setInterval`, red with `setTimeout`, restored, and the
full suite re-run at 72 files and 338 tests.

**2 — the verdict is `WIRED`, not `INCONCLUSIVE`.** The round was right to refuse
to grade itself against a criterion I descoped in conversation rather than in the
brief; a report does not get to redefine its own acceptance. But C2 was descoped
by me, on the record, because its edit was refused by tooling and its value is
tidiness — the real safety property is the ternary at `app.module.ts:94` and the
check that bites is `prove_dev_headers_rejected`. **The brief's `WIRED` row no
longer requires the dead guard removed**; `F53_DEAD_GUARD_REMOVED=NO` stands as a
recorded finding for a later round.

**Verified by running, not by reading**, at the merge commit: `pnpm lint`,
`pnpm typecheck`, `pnpm -F api test` — 72 files, 338 tests; the danger-zone diff
is exactly the three declared sites and nothing else; and the timer control
above, broken and restored by hand.

