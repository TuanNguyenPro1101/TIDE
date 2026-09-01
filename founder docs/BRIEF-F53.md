# BRIEF F53 — the export queue is the second copy nobody fixed

**Version 3.** v2 added one item at the founder's direction on 2026-09-01: the
`dispose.sh` image leak in Part D below. Nothing else changed; the review
corrections that produced v2 stand.

v1 (`d322001`) returned `NO-GO` with three blockers and seven
advisories from an adversarial review. **I checked every one on the source and
every one holds.** All three blockers were corrections to the brief, not to the
round's shape. v2's corrections are inline.

F49, F50 and F51 spent three rounds finding, measuring and
deploying a fix for one fact: pg-boss defaults its worker poll to 2,000 ms, and
the submit queue was paying it on every queued job. **The export queue still
pays it.** `apps/api/src/export/queue.service.ts:232-233` calls `boss.work()`
with no options and `:229-230` calls `createQueue()` bare — the same two calls,
unchanged, in the same file shape.

`AGENTS.md` has a rule for this and I broke it on the three most recent rounds:
*"the same applies to the fix: find the second copy before you write it."* An
adversarial audit found it on 2026-09-01, and it also found why the guard F51
built cannot see it: that guard enumerates from `apiEnvironmentSchema`, and the
export knobs are not in the schema to be missed.

This round closes that, gives the export reconciler a periodic run it currently
lacks, and takes two one-line fixes from the same audit.

Delivery round with a small product change, `apps/api` + `packages/shared` +
`deploy/`. **Nothing is measured.** Target model: **terra**.

**It advances neither B2.3 nor B2.4, and v1 claimed both.** B2.3's open half
needs a runtime heartbeat loop, because `queueStatus` is written only in the
start branch — a pg-boss that dies after boot still reads `connected` with or
without this round (`founder docs/PLAN-PoC-Pilot.md:170`). B2.4's open half is
queue-backlog metrics, which are not in scope (`:171`). What C1 tightens is the
**boot** window only. B2.8 is the item this round actually touches, and it
narrows exposure rather than closing it.

**Sequencing: this round runs after F52 merges.** F52 touches
`apps/api/src/export/queue.service.ts` for a connection cap and a distinct
`application_name`. If F52 has not merged when you pick this up, **stop and
say so** rather than working around it.

## Revision

This is **v3**. **F52 Part A has merged** (`204197d`), so this round's
sequencing dependency is discharged — start immediately. Part A renamed the
pg-boss clients to `pgboss-submit` and `pgboss-export` and added per-client pool
caps, so `export/queue.service.ts` has moved since v2 was written: **read it
before you edit it.**

Run `git rev-list --count origin/main..HEAD` yourself rather than trusting a
number here.

v2 was written against `11700a0` on local `main`, which is F52 v2's
commit. `git rev-list --count origin/main..11700a0` returns **4**; the commit
adding v2 makes it 5.

**v1 quoted 3 and 4 here and both were stale by one** — `origin/main` had moved
to `5f994c0`, the very commit v1 named two lines later as the last green CI. Run
the command rather than carrying a number forward; an agent that runs it and
gets a different answer is right to stop.

The last green CI is `5f994c0`: run `33467930615`, all four jobs `success`.
Since then `main` has gained only `founder docs` and a `UAT.md` correction.

## Danger zone, declared up front

This round touches **`apps/api/src/data/export.repository.ts`** so the reconciler
can see `requested_at`. **v1 called that "one column" and it is three sites** —
the review opened the file and I had not:

| Site | What changes |
|---|---|
| `ExportRequestRow` (`:21-29`) | the row interface gains `requested_at: Date` |
| `record()` (`:35-45`) | the mapper gains `requestedAt: row.requested_at` |
| `columns` (`:47`) | the projection gains `requested_at` |

Plus **`ExportRequestRecord` in `apps/api/src/export/types.ts`**, which is
outside the danger zone.

`columns` is shared by `create()` (`:65`), `get()` (`:74`), `findPending()`
(`:84`) and `claimQueued()` (`:113`), so all four projections widen. That is
fine and expected — it is not a fourth decision.

`requested_at` is the right anchor and it already exists:
`packages/db/migrations/0006_submission_workflow.sql:118` declares it
`TIMESTAMPTZ NOT NULL DEFAULT now()`, indexed at `:122`.

Those three sites get **line-by-line review at handback**. Anything in
`apps/api/src/data/` beyond them: **stop and say so.**

Widening the record does **not** leak into the HTTP contract —
`export.controller.ts:43-46` and `:80-86` project named fields into their
response schemas — so no API surface changes.

Everything else in this round is outside the danger zones.

## Part A — the export queue's drain knobs

Mirror exactly what F51 shipped for the submit queue; do not invent a second
shape.

1. **`packages/shared/src/index.ts`** — three fields beside the submit ones
   (`:101-105`): `EXPORT_QUEUE_POLLING_INTERVAL_SECONDS` (number, **min 0.5**,
   default 2), `EXPORT_QUEUE_NOTIFY` (boolean, default false) and
   `EXPORT_QUEUE_BATCH_SIZE` (positive integer, default 1).

   The `min(0.5)` is not decoration: pg-boss asserts `pollingIntervalSeconds >= 0.5`
   (`pg-boss/dist/attorney.js:498`), and without the bound a value of `0.25`
   passes zod and kills the pod inside the library naming no variable. The submit
   key already carries it for that reason.

   **`EXPORT_QUEUE_NOTIFY` must use the enum-and-transform shape**, not
   `z.coerce.boolean()`, which parses the string `'false'` as `true`. Copy
   `SUBMIT_QUEUE_NOTIFY`.

2. **`apps/api/src/export/queue.service.ts`** — one injected configuration
   object, one token, one module option, exactly as
   `SUBMIT_QUEUE_DRAIN_CONFIGURATION` is wired. Then:
   - `createQueue(name, { notify })` **and** `updateQueue(name, { notify })` for
     **both** queues (`:229-230`). `createQueue`'s SQL ends
     `ON CONFLICT DO NOTHING` (`pg-boss/dist/plans.js:523`), so on any database
     where the queue already exists the option is silently discarded — F51 found
     this the hard way and a wiring test that asserts the argument reached
     pg-boss passes while the behaviour is absent.
   - `work(name, { pollingIntervalSeconds, batchSize }, handler)` for
     **`EXPORT_QUEUE_NAME` only** (`:232`). The poll interval is a **`work()`
     option, not a constructor option**: `checkWorkArgs` re-applies the 2,000 ms
     default to the options passed to `work()` (`attorney.js:325`, `:499-501`)
     and nothing reads the constructor's value.
   - **`EXPORT_RETENTION_QUEUE_NAME` keeps pg-boss's 2,000 ms default** (`:233`)
     and takes no options. v1 applied the fast poll to both, and that was wrong:
     the retention queue is fed by `EXPORT_RETENTION_CRON = '0 3 * * *'` (`:22`)
     — **one job per day, at 03:00**, with nobody waiting on it. Polling it four
     times as often buys exactly nothing and doubles the idle cost this round
     ships.
   - `useListenNotify` on the constructor **only when notify is true**.

3. **Deployed values:** poll **0.5**, notify **false**, batch **1** — in
   `values.yaml`, `configmap.yaml` and `docker-compose.yml`.

**Why 0.5 is being deployed on an unmeasured queue, stated plainly.** F50
measured the *magnitude* of the saving for a 836 ms submit handler; nobody has
measured an export handler. What F50 also proved is the *mechanism*, and the
mechanism is a property of pg-boss 12.27.0, not of the workload: the worker
sleeps `interval − duration` whenever that exceeds 100 ms (`worker.js:77-82`).
A shorter interval can only reduce the wait, never increase it, and the cost is
the one we already accepted on this same database for the submit queue: 60/2 = 30
fetches a minute becomes 60/0.5 = 120, so **about `+90` per worked queue per
pod**. **So: certain direction, known cost, unmeasured magnitude.** Write that
sentence in the report rather than implying the saving was measured.

**That figure is per queue, and v1 imported it from `BRIEF-F51.md:47` without
its condition** — where it was measured for the submit queue alone. Applying the
fast poll to the export queue only, as corrected above, keeps this round's added
cost at one queue's worth. Had v1 shipped as written it would have added roughly
**double**, half of it on a worker that receives one job a day.

**F51's surface guard does the wiring enforcement for free**, and this is what it
was built for: add the three keys to `apiEnvironmentSchema` and
`pnpm deployment-surface-check` fails until they are in `HELM_MAPPING` and
`COMPOSE_EXPECTED` and reach the rendered ConfigMap. Watch it go red first.

**Watched red, in a collected `.test.ts`** — `f50-wiring.test.ts` is the shape.
Feed distinctive values (poll `1.5`, notify `true`, batch `3`) and assert each
reaches its pg-boss call, including `notify` on **both** `createQueue` and
`updateQueue` for **both** queue names. Break each, watch it fail, restore,
record every one.

## Part B — the export reconciler runs once, and the obvious fix is a bug

`reconcilePendingExports` is called exactly once, at start (`:231`). There is no
`setInterval`; the submit queue has one at 60 seconds
(`submit-queue.service.ts:28`, `:275`). So an export whose worker dies after
boot stays `QUEUED` or `RUNNING` until the pod restarts.

**The naive fix — copy the 60-second interval — introduces a regression, and
this is the part of the round to get right.**

`ExportApplicationService.create()` writes the row and *then* enqueues, in two
separate commits (`apps/api/src/export/application.service.ts:39` then `:50`).
`findPending()` selects `state IN ('QUEUED', 'RUNNING')`
(`apps/api/src/data/export.repository.ts:82-90`). A reconciler tick landing
between those two commits sees a `QUEUED` row with no live pg-boss job and marks
it `FAILED / WORKER_LOST` (`queue.service.ts:311`) — **failing an export that
was about to be enqueued perfectly normally.**

The submit queue solved exactly this: `SUBMIT_PROCESSING_HANDOFF_GRACE_MS`
(`submit-queue.service.ts:33`) is twice the reconcile interval, and the comment
above it says why. Do the same:

- Add a periodic run at **60,000 ms**, `unref`'d, cleared on shutdown, matching
  the submit queue's shape.
- Add a **handoff grace of twice that**, and skip any pending export whose
  `requested_at` is inside it. Log the skip the way the submit queue logs
  `submit_reconcile_handoff_pending`, so a stuck export is visible rather than
  silent.

**Three fixtures. v1 had two, and neither could tell whether the timer exists.**

| # | Fixture | Must |
|---|---|---|
| 1 | A `QUEUED` export with no live job, `requested_at` **older** than the grace | be marked `FAILED / WORKER_LOST` |
| 2 | A `QUEUED` export with no live job, `requested_at` **inside** the grace | be left untouched |
| 3 | Fake timers: start, advance **60,000 ms**, advance **again**, then `onApplicationShutdown()` and advance once more | `findJobs` called once, then twice, then **three times**, then **not** a fourth |

Fixture 2 is the control on the regression this brief exists to avoid. **Watch
it red**: remove the grace check, confirm the fresh export is failed, restore.

**Fixture 3 is the one v1 was missing, and its absence was the bigger hole.**
**Two advances before shutdown, not one** — with a single advance a `setTimeout`,
which fires once and is exactly the defect this fixture guards, satisfies every
assertion. That was found at F53's merge by breaking the source by hand.
Both of v1's fixtures exercise the grace predicate *inside*
`reconcilePendingExports` — so **a build that adds the grace and never installs
the timer passes both of them and the whole existing suite**, which is exactly
the defect Part B exists to fix. The round could then report
`F53_RECONCILE_INTERVAL_MS=60000` with no periodic reconciler in the pod. That is
the F48 shape `AGENTS.md` records: an instrument that was never run.

There is no precedent to inherit — `grep` for `setInterval|clearInterval` across
`apps/api/test/` returns nothing, so the submit queue's own timer has no fixture
either. Fixture 3 covers the interval, its period, and the clear on shutdown, in
one test.

**Note for fixture 1:** `apps/api/test/export.queue.test.ts:333-395` already
asserts an orphan is failed and a live-job record is left alone, and both records
spread a shared base (`:335`, `:340`). Once the record carries `requestedAt`,
whatever that base takes decides the existing test. **Age the orphan's own
`requestedAt`, not the shared base** — making the base stale leaves a fixture
that passes either way.

## Part C — two one-line fixes from the same audit

**C1 — `/readyz` reports ready throughout a 31-second retry window.**
`apps/api/src/readiness.controller.ts:22` reads:

```ts
    const ready = databaseReady && submitStartup !== 'unavailable';
```

`'starting'` passes. `startWithRetry` gives six attempts with backoff
`1_000 * 2**(attempt-1)` (`queue/start-retry.ts:1-2`, `:40-50`) — 1+2+4+8+16 =
**31 seconds** before the state becomes `'unavailable'`. And
`submit-queue.service.ts:129-133` clears `startPromise` on exhaustion, so the
**next** enqueue starts a fresh `'starting'` window and flips readiness back to
200.

`founder docs/PLAN-PoC-Pilot.md` B2.8 credits this gate with reducing exposure to
the stranded-`PROCESSING` hole. **It is open during exactly the window in which
the stranding happens.** Change it to `submitStartup === 'connected'`.

**Leave `exportStartup` out of the expression, and write the reason down** —
today it is computed at `:20` and reported at `:25` but excluded from `ready`
with nothing saying why, which is how a deliberate choice becomes an accident.
The reason is asymmetry: a dead **submit** queue makes the pod actively create
broken state, because a load-shed submit commits `PROCESSING` before the enqueue
that then fails. A dead **export** queue fails exports cleanly with a recorded
state and a reconciler that will retry the reconciliation. The chart runs one API
replica, so gating on export would turn a degraded export path into a total
outage of submit, draft-saving and reporting.

**State the trade, because it is real and v1 omitted it.** Today a re-armed
`'starting'` window returns the pod to the Service endpoints for ~31 s at a
time, so reads, drafts and reporting stay reachable while the queue is down.
After the change the pod is **503 continuously**, and the chart runs **one**
replica with `readinessProbe` on `/readyz`
(`deploy/helm/tide/templates/api-deployment.yaml:53-60`). So this converts a
degraded submit path into a total outage of that replica — the same shape the
paragraph above uses to *exclude* export.

I still think the change is right: a pod that answers submits it will strand is
worse than a pod that answers nothing, and B2.8 is open. But it ships as a
recorded decision, not an unremarked one-liner. v1's "cannot answer" line had
this backwards — **one replica is the case where gating is most dangerous**;
more replicas make it safer.

**Reverse the existing test deliberately, and name it.**
`apps/api/test/readiness.controller.test.ts:15` is titled *"reports every check
without serialising queue errors and allows startup queues"* and asserts
`statusCode: 200` for `submitQueue: { startup: 'starting' }` at `:25-31`. That
title records today's behaviour as **intended**. Reversing it is the decision;
say so in the report rather than letting it read as a test that happened to
break.

Watched red: a fixture asserting `'starting'` yields **503** — write it, watch it
fail against the unchanged source, then make the change and watch it pass.

**C2 — a guard that cannot fail. DESCOPED 2026-09-01**, after the implementing
session's Edit classifier refused the deletion as weakening a production guard.
It is **not** part of `WIRED`: report it as a confirmed finding with
`F53_DEAD_GUARD_REMOVED=NO` and a one-line reason. The real safety property is
the ternary and the check that bites is `prove_dev_headers_rejected`, so nothing
about the system changes either way. What follows is the finding, kept for the
round that picks it up.

**C2 — a guard that cannot fail.** *(One reference survives outside the round's
scope: `deploy/delivery-test.sh:4542` names the function in a comment. That file
is Out. **Report the stale comment; do not edit it.**)* `apps/api/src/app.module.ts:94-105` selects
the request-context middleware with a ternary on
`environment.NODE_ENV === 'production'`, and calls
`assertDevelopmentContextAllowed(environment)` on the non-production branch. That
function's whole body is `if (environment.NODE_ENV === 'production') throw`
(`apps/api/src/http/development-context.middleware.ts:58-67`), so it is only ever
called where its condition is already false.

Its own doc comment claims it is the safety property. **The ternary is.** Delete
the function, its export, and the test that exercises it, and put a comment at
the ternary saying which branch is the property and naming the check that
actually bites: `prove_dev_headers_rejected` in `deploy/delivery-test.sh`, which
proves through the ingress that `x-tide-dev-*` headers are refused.

Deleting a test looks like losing coverage and is not: `AGENTS.md` records that
*"a fixture only an intentional decision can break is a change detector"*, and
this one cannot be broken even by an intentional decision.

## Part D — the `dispose.sh` image leak, added by the founder

`tools/agent/dispose.sh` runs `docker compose down --volumes --rmi local`
(`:37`), whose comment at `:33-35` says it removes images with no custom tag —
which is what Compose builds for the `api` and `web` services. **It did not.**
F52's round built with `docker compose build api` from its worktree, ran
`dispose.sh`, and found `tide-f52-resource-envelope-api:latest` still present;
it had to be removed with an explicit `docker rmi`.

Every round that builds an image walks into this, and disposal that silently
leaves a 574 MB image behind is how forty gigabytes accumulated once already.

**Reproduce it before you fix it, and report the mechanism you actually found —
do not take mine, because I do not have one.** In order:

1. From your worktree, `docker compose build api`, then `docker images` and
   record the exact repository and tag.
2. Run `tools/agent/dispose.sh` and record whether that image survives. **This
   is the watched-red**: the leak must be observed, not assumed.
3. Fix it in `dispose.sh`. Keep the existing scoping discipline — the script
   deliberately never uses `image prune -a` (`:41-43`), and it must go on
   leaving Postgres, Keycloak and MinIO alone.
4. Rebuild, dispose again, and show the image is gone.
5. Say in the report **why** `--rmi local` missed it. If you cannot establish the
   mechanism, say that too and describe the fix as empirical.

`tools/agent/dispose.sh` is in scope for this round for that change only.

## Verdict — exhaustive, first matching row

```
F53_VERDICT=WIRED | GUARD_FAILED | REGRESSION_FOUND | INCONCLUSIVE
```

| Verdict | When |
|---|---|
| `GUARD_FAILED` | Any watched-red control could not be produced, or the surface guard is red on the real tree |
| `REGRESSION_FOUND` | The grace fixture shows the periodic reconciler failing a fresh export, and you could not make it pass without weakening the fixture |
| `WIRED` | All of: three export knobs reaching both queues through `work`, `createQueue` **and** `updateQueue`; the periodic reconciler with its grace and **all three** fixtures, the second watched red and the third proving the timer and its clear; the retention queue left on pg-boss's default poll; `/readyz` returning 503 on `'starting'` with its fixture watched red; the surface guard green; and the suite green |
| `INCONCLUSIVE` | Anything else — name the step you could not produce |

## Report

`founder docs/REPORT-F53.md`, machine-readable block first. Any field whose step
was not reached is `NOT_RUN`.

```
F53_VERDICT=WIRED|GUARD_FAILED|REGRESSION_FOUND|INCONCLUSIVE
F53_F52_MERGED=YES|NO
F53_EXPORT_POLL_SECONDS=0.5
F53_EXPORT_NOTIFY=false
F53_EXPORT_BATCH_SIZE=1
F53_WORK_OPTIONS_BOTH_QUEUES=YES|NO
F53_UPDATE_QUEUE_BOTH_QUEUES=YES|NO
F53_WIRING_CONTROLS_RED=<n watched red, and what each was>
F53_SURFACE_GUARD=PASS|FAIL
F53_SURFACE_GUARD_RED_FIRST=YES|NO
F53_RECONCILE_INTERVAL_MS=60000
F53_RECONCILE_GRACE_MS=120000
F53_TIMER_FIXTURE_PROVES_INTERVAL=YES|NO
F53_TIMER_FIXTURE_PROVES_CLEAR=YES|NO
F53_RETENTION_QUEUE_POLL_UNCHANGED=YES|NO
F53_READINESS_TRADE_RECORDED=YES|NO
F53_EXISTING_READINESS_TEST_REVERSED=YES|NO
F53_STALE_DELIVERY_TEST_COMMENT_REPORTED=YES|NO
F53_DISPOSE_LEAK_REPRODUCED=YES|NO
F53_DISPOSE_LEAK_IMAGE=<exact repository:tag observed surviving>
F53_DISPOSE_LEAK_MECHANISM=<why --rmi local missed it>|EMPIRICAL_FIX_ONLY
F53_DISPOSE_LEAK_FIXED=YES|NO
F53_GRACE_FIXTURE_STALE_FAILED=YES|NO
F53_GRACE_FIXTURE_FRESH_UNTOUCHED=YES|NO
F53_GRACE_CONTROL_RED=YES|NO
F53_READYZ_STARTING_IS_503=YES|NO
F53_READYZ_CONTROL_RED=YES|NO
F53_EXPORT_STARTUP_STILL_UNGATED=YES|NO
F53_DEAD_GUARD_REMOVED=YES|NO
F53_DANGER_ZONE_TOUCH=<file and the exact change>
F53_DEFAULTS_UNCHANGED_IN_SCHEMA=YES|NO
F53_SUITE=PASS|FAIL
```

`F53_DEFAULTS_UNCHANGED_IN_SCHEMA` is `YES` when the three new schema fields
default to `2`, `false` and `1` — today's pg-boss behaviour — so a checkout with
no environment variables is unchanged. The **deployment** deliberately overrides
the poll to `0.5`; those are two different facts and the report keeps them apart.

`F53_SUITE` is exactly `pnpm lint && pnpm typecheck && pnpm -F api test`.

Then, in prose: the wiring controls; both reconciler fixtures and the watched-red
grace control; the readiness fixture; the sentence about 0.5 being a certain
direction with an unmeasured magnitude; the exact danger-zone change; and **what
you could not do**.

## Scope

**In:** `packages/shared/src/index.ts`; `apps/api/src/export/` (queue service,
tokens, module, application service if the grace needs it);
`apps/api/src/app.module.ts`; `apps/api/src/readiness.controller.ts`;
`apps/api/src/http/development-context.middleware.ts` (deletion);
`tools/agent/dispose.sh` (Part D only);
`apps/api/src/export/types.ts`; `apps/api/src/data/export.repository.ts` (**the three sites declared above**);
`tools/deployment-surface-check.mjs` (three rows); `deploy/helm/tide/values.yaml`;
`deploy/helm/tide/templates/configmap.yaml`; `docker-compose.yml`; new and
updated tests; `founder docs/REPORT-F53.md`. Test call sites that construct
`ExportQueueService` directly must be updated — `grep` for them rather than
trusting this list.

**Out, and a defect found in any of these is reported, not fixed:**
`packages/db/`, `packages/calc-engine/`, the submit queue's drain configuration,
the submission state machine, `audit_log`, `deploy/delivery-test.sh`, `.github/`,
and everything in `apps/api/src/data/` except the three sites named above.

**Explicitly not done here**, each because it belongs to a named later round:

- **The consolidation-method guard.** The founder confirmed on 2026-09-01 that
  the method is **`FULL` for now** and ownership percentages arrive pre-pilot.
  Refusing `method <> 'FULL'` at issuance needs a read in
  `apps/api/src/data/issuance.repository.ts` and belongs with the `approval`
  grants migration in **F54**, the declared danger-zone round.
- **Revoking `UPDATE`/`DELETE`/`TRUNCATE` on `approval`, `submission_event` and
  `derivation_snapshot`.** F54.
- **Any measurement.** F52 owns the resource envelope.

## Machine

Free, and I checked rather than assumed: nothing listening on 5432, 8080, 8081,
9000 or 15432, `docker ps` empty, one worktree.

- `eval "$(fnm env)" && fnm use 22.18.0`, then `node -v` must print `v22.18.0`,
  in **every** shell including a background job's.
- `tools/agent/worktree.sh new f53-export-drain`.
- Bring up your own Compose PostgreSQL from that worktree; `127.0.0.1:15432` is
  free and is what F50–F52 used.
- You need **no cluster and no delivery-test run**: `pnpm deployment-surface-check`
  needs `helm` and `docker compose config`, both of which are local. If either is
  missing, say so — a blocked step is my debt, not yours.
- Before handing back: `tools/agent/dispose.sh` from your worktree, plus the
  stray-process and `pgboss` client-address checks in `AGENTS.md`. One address is
  correct. Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Rulings, not stalls

For ordinary ambiguity, decide and record it in the session report:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

Stop, and do not rule, for anything on **Ask first**, for a danger zone beyond
the one column declared above, for a brief that contradicts itself or
`AGENTS.md`, and if **F52 has not merged**.

## Ask first

- Changing any shipped default other than the export poll decided above.
- Any change to the submission state machine, or to `audit_log`.
- Any new queue job type, or any new dependency.
- Any change in `apps/api/src/data/` beyond the three declared sites.

## What this round cannot answer

- **How much the export poll actually costs.** The direction is certain and the
  magnitude is unmeasured; measuring it would need an export-latency round and
  the knob is cheap enough not to wait for one.
- **Whether the readiness change is right in a real outage.** The trade is
  stated above and taken deliberately; nothing here measures it.
- **Whether a periodic reconciler can fire mid-generation on a long export.**
  `queue/job-state.ts:1` counts only `created`, `retry` and `active` as live, and
  pg-boss's default `expire_seconds` is fifteen minutes (`plans.js:47`). An
  export whose job expires while the handler still runs leaves a `RUNNING` row
  with a non-live job; a boot-only reconciler could never see it, a 60-second one
  can, and a `requested_at` grace of 120 s does not cover it — `markDone` would
  then throw (`export.repository.ts:128-130`). **Nobody has measured export
  generation time and this round measures nothing**, so this is a named risk, not
  a finding. If you see it in a fixture, report it.
- **Anything about `ownership_pct`, consolidation methods, or the resource
  envelope.** F54 and F52.
- **x86 production-like infrastructure.** Still blocked on **B3.5**.

## Changed from v1

All three blockers and seven advisories were checked on the source and all hold.

1. **The retention queue is no longer given the fast poll.** It is fed by
   `EXPORT_RETENTION_CRON = '0 3 * * *'` — one job a day, nobody waiting — so
   polling it four times as often buys nothing. v1 would have added roughly
   double the intended idle load, half of it pure waste, in the same paragraph
   that justified the value by quoting a cost measured for **one** queue.
2. **A third fixture proves the timer exists.** v1's two fixtures both exercised
   the grace predicate inside `reconcilePendingExports`, so a build with the
   grace and no `setInterval` passed both and the whole suite — the exact defect
   Part B exists to fix. Fake timers now cover the interval, its period and the
   clear on shutdown.
3. **The danger-zone touch is three sites, not one.** `ExportRequestRow`,
   `record()` and `columns` all change, plus `ExportRequestRecord` outside the
   zone. v1's stop rule would have fired on its own instruction and cost a
   round-trip.
4. **The readiness trade is stated** — one replica means 503 continuously rather
   than intermittently — and v1's "cannot answer" line had it backwards.
5. **The existing readiness test is named**, so reversing an assertion titled
   *"allows startup queues"* reads as a decision, not an accident.
6. **The existing export reconciler test is flagged**: age the orphan's own
   `requestedAt`, not the shared base.
7. **A named risk added**: a periodic reconciler can now see a `RUNNING` row
   whose job expired mid-generation, which the grace does not cover.
8. **The B2.3 / B2.4 claim is withdrawn.** Neither open half is in scope.
9. **The Revision counts are corrected**; v1's were stale by one against the
   very commit it named as the last green CI.
10. **The stale `delivery-test.sh` comment** referencing the deleted function is
    to be reported, not edited — that file is Out.

## Changed from v2

One addition, at the founder's direction on 2026-09-01: **Part D**, the
`dispose.sh` image leak F52's round hit. It is specified as reproduce, then fix,
then prove — the round reports the mechanism rather than inheriting a guess I do
not have.

Also recorded: **F52 Part A merged at `204197d`**, so this round's sequencing
dependency on F52 is discharged. Part A renamed the pg-boss clients and added
per-client pool caps, so `export/queue.service.ts` differs from what v2 was
written against. Read it before editing it.

Every review correction that produced v2 stands unchanged.
