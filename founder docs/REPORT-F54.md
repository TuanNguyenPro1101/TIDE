# REPORT F54 — raise the admission ceiling, and give the queue a runtime signal

Round run against `BRIEF-F54.md` **v1** at `1e980b7`. Worktree
`feature/f54-ceiling-and-heartbeat`. `git rev-list --count origin/main..HEAD` = 1
(the brief commit itself). Implementer, not orchestrator.

```
F54_VERDICT=WIRED
F54_DEPLOYED_ADMISSION=4
F54_SCHEMA_ADMISSION_DEFAULT=2
F54_VALUES_COMMENT_PRESENT=YES
F54_F45_Q2_SETS_OWN_CEILING=YES
F54_CONNECTION_BUDGET_UNCHANGED=YES
F54_HEARTBEAT_BOTH_QUEUES=YES
F54_HEARTBEAT_INTERVAL_MS=60000
F54_HEARTBEAT_UNKNOWN_BEFORE_FIRST_SAMPLE=YES
F54_HEARTBEAT_FIXTURE_RED=YES
F54_HEARTBEAT_DOES_NOT_GATE_FIXTURE_RED=YES
F54_READY_EXPRESSION_UNCHANGED=YES
F54_BACKLOG_IN_READYZ_BODY=YES
F54_BACKLOG_STDOUT_LINE=YES
F54_BACKLOG_FIXTURE_RED=YES
F54_ONE_CALL_SERVES_BOTH=YES
F54_NO_NEW_ENDPOINT=YES
F54_LAST_ERROR_NOT_SERIALISED=YES
F54_SURFACE_GUARD=PASS
F54_SUITE=PASS
```

`F54_SUITE` = `pnpm lint && pnpm typecheck && pnpm -F api test` — all green: lint
passes, typecheck passes, `pnpm -F api test` is 73 files / 346 tests.

## Part A — admission ceiling 2 → 4

`submitMaxConcurrentRecalculations: 4` in `deploy/helm/tide/values.yaml` and
`SUBMIT_MAX_CONCURRENT_RECALCULATIONS: ${...:-4}` in `docker-compose.yml`. The
memory limit stays **512Mi**. **`packages/shared/src/index.ts` is unchanged** —
the schema default is still `2` (`SUBMIT_MAX_CONCURRENT_RECALCULATIONS:
z.coerce.number().int().positive().default(2)`). Those are two facts: the schema
is what the app does when nobody has said anything; the chart and Compose are
the deployed override. `F54_DEPLOYED_ADMISSION=4`,
`F54_SCHEMA_ADMISSION_DEFAULT=2`.

The `values.yaml` comment carries the reason and the numbers: 4 is the lowest
admission F50 measured meeting the gate with queuing exercised, and F52 Part B
measured its container memory peak at **148.07 Mi against a 358.4 Mi allowance**
(`0.70 × 512Mi`), idle baseline `131.16 Mi`, the whole 1→4 sweep spanning
**3.97 Mi**. Founder-approved 2026-09-01. `F54_VALUES_COMMENT_PRESENT=YES`.

**F45 Q2 check (a read, not a run).** Every F45 Q2 case sets its own ceiling:
`f45_q2_run_case` → `upgrade_submit_timeout` does
`helm upgrade ... --set-string api.submitMaxConcurrentRecalculations=<N>`
(`deploy/delivery-test.sh:3289`), with `ceiling-two*` cases passing `2`
(`:945`), `ceiling-one-control` passing `1` (`:967`), `ceiling-one-restored`
passing `1` (`:984`). The gate probe at `:7099-7113` asserts the count triples
directly, not the chart default. So the chart default moving to 4 does not
disturb the F45 Q2 guard. `F54_F45_Q2_SETS_OWN_CEILING=YES`.

**Connection budget unchanged.** The admission ceiling bounds concurrent
recalculations, not pool size; `deploy/database-roles.md`'s `R × 30` arithmetic
(`DATABASE_MAX_CONNECTIONS + SUBMIT_QUEUE_MAX_CONNECTIONS +
EXPORT_QUEUE_MAX_CONNECTIONS`, all 10) is untouched and that document was not
edited. `F54_CONNECTION_BUDGET_UNCHANGED=YES`.

## Parts B and C — one probe, two answers: heartbeat and backlog

`boss.getQueue(name)` is the heartbeat *and* returns
`queuedCount / activeCount / readyCount / deferredCount` in the same call. One
call per sample, both queues. `F54_ONE_CALL_SERVES_BOTH=YES`.

**Shape.** `apps/api/src/queue/start-retry.ts` gains `QueueHeartbeat`
(`'ok' | 'failed' | 'unknown'`), `QueueBacklog` (the four counts), `QueueHealth`
(`{ startup, heartbeat, backlog }`), and `QUEUE_HEARTBEAT_INTERVAL_MS = 60_000`
— one constant for both queues. `packages/shared/src/index.ts`'s per-queue
readiness object goes from `{ startup }` to `{ startup, heartbeat, backlog }`,
`backlog` being the nullable four-count object. `startup` is **not** overloaded —
it stays exactly what F47 made it. `F54_HEARTBEAT_INTERVAL_MS=60000`.

**Ruling — `backlog` as one nullable object, not four nullable numbers.** The
brief sketches `{ startup, heartbeat, ...counts }`. I grouped the counts under a
nullable `backlog` key beside `heartbeat`. *Why:* "null before the first sample"
maps to one field, not four; `backlog` is the concept Part C names. *Cost if
wrong:* a flat-vs-nested reshape — one schema edit, one controller line, the
fixtures' literals.

**The sampler.** Each queue service gains a 60,000 ms `setInterval`, `unref`'d,
armed in `startWithClient` after the reconciler timer, cleared in
`onApplicationShutdown` and the `startInternal` failure path — the exact shape
of the reconcilers already in both files. On each tick it calls
`boss.getQueue(<work queue name>)`:

- resolves → `heartbeat = 'ok'`, `backlog` = the four counts, and a JSON line to
  stdout: `{ event: '<submit|export>_queue_backlog', queue, queuedCount,
  activeCount, readyCount, deferredCount }`. `F54_BACKLOG_STDOUT_LINE=YES`.
- throws, or returns `null` (the queue we created is missing) → `heartbeat =
  'failed'`, the message recorded on `heartbeatError` and logged as
  `<...>_queue_heartbeat_failed`, **never serialised into the response body** —
  `QueueHealth` has no field that could carry it. `F54_LAST_ERROR_NOT_SERIALISED=YES`.

`heartbeat` is `'unknown'` and `backlog` is `null` until the first tick lands;
there is no eager sample at arm time. `F54_HEARTBEAT_UNKNOWN_BEFORE_FIRST_SAMPLE=YES`.

**Ruling — no eager first sample.** The interval is the only trigger; `unknown`
persists up to 60 s after boot. *Why:* the brief tolerates a minute's lag
because nothing gates on it, and a purely interval-driven timer keeps the
fixture's call-count assertions clean. *Cost if wrong:* `/readyz` shows
`heartbeat: unknown` for up to a minute after a pod starts.

**Ruling — the export service samples `tide-export-xlsx` only.** Not the
retention queue. *Why:* the retention queue is a once-a-day cron; its backlog
carries no operational signal, and F53 already treats it as the non-worked
queue. *Cost if wrong:* the retention queue's (near-always-zero) backlog is not
surfaced.

### The heartbeat does not gate readiness — deliberate, and commented

`ready` stays **exactly** `databaseReady && submitHealth.startup ===
'connected'`. `F54_READY_EXPRESSION_UNCHANGED=YES`. The reasoning is in a comment
beside the expression next to F53's asymmetry note: F53 made `/readyz` require
`=== 'connected'` one CI run ago, and with one replica that is already a
continuous 503 while the queue is down; a second gate driven by a periodic probe
a transient database blip can fail compounds that blast radius before anyone has
operated the first change. Gating is a later call on operational evidence.

`exportHealth` and both queues' `heartbeat` / `backlog` are reported in the body
regardless. `F54_BACKLOG_IN_READYZ_BODY=YES`.

### Watched red

- **Heartbeat, both ways** (`F54_HEARTBEAT_FIXTURE_RED=YES`,
  `F54_HEARTBEAT_DOES_NOT_GATE_FIXTURE_RED=YES`):
  - *always `ok`* — the sampler's catch set `heartbeat = 'ok'` instead of
    `'failed'`: `queue-heartbeat.test.ts` "reports failed on a rejecting
    getQueue" went red.
  - *make it gate* — added `&& submitHealth.heartbeat !== 'failed'` to `ready`:
    `readiness.controller.test.ts` "reports a failed heartbeat without gating
    readiness" went red on the `status: 'ready'` assertion.
- **Backlog** (`F54_BACKLOG_FIXTURE_RED=YES`):
  - *zero the sampler* — forced the sampled counts to `0`:
    `queue-heartbeat.test.ts` "reports ok with the four counts and a stdout
    line" went red on both the `backlog` equality and the stdout-line counts.
  - *drop the stdout line* — removed the `<...>_queue_backlog` `logger.log`
    call: the same test went red on the `.find(event === backlogEvent)`
    assertion.

  Each break was on the submit service and restored; the export service's
  sampler is structurally identical and the `describe.each` covers both.

**No new deployed surface.** No `/metrics`, no Prometheus format, no scraper.
The backlog is the stdout JSON line and the cached `/readyz` field.
`F54_NO_NEW_ENDPOINT=YES`.

## Ruling — the surface guard's Compose expectation moved with the value

`tools/deployment-surface-check.mjs` is not in the brief's In-scope list, and the
brief predicted the guard "should never go red ... no schema keys change". It
went red: `Compose SUBMIT_MAX_CONCURRENT_RECALCULATIONS resolved to 4, expected
2`. The guard pins Compose **values** as well as schema **keys** (F53 set the
export-queue value expectations the same way), and Part A changes a Compose
value the founder approved. I bumped `COMPOSE_EXPECTED.SUBMIT_MAX_CONCURRENT_RECALCULATIONS`
from `'2'` to `'4'` with a comment. *Why:* the guard's pinned expectation must
track the deployed value or it fails CI on a correct change; the brief's "never
go red" was about the schema-key axis and did not account for the value axis.
*Cost if wrong:* if the orchestrator wants the expectation left at 2, the guard
is red on `main` until reverted — one line, visible. The HELM side renders with
sentinels, not the real number, so `values.yaml` needed no guard change.

Guard and its six-fixture test are green after the bump. `F54_SURFACE_GUARD=PASS`.

## What this round could not do

- **Nothing was blocked.** Every deliverable was produced.
- **B1.2 in full** — Part A closes the C3 cell's performance question on one
  template; B1.2 needs three to five and B4.10 has not delivered a third. Not
  this round's to answer.
- **Whether the heartbeat should gate readiness** — deliberately deferred to
  operational evidence, per the brief.
- **What the backlog looks like under real load** — this round exposes the
  number; nobody has watched it yet.

## Orchestrator corrections at merge

Added by Claude while verifying this handback. Nothing in the round's work
changed; two things are settled.

**Ruling 3 is upheld, and the brief was wrong, not the round.** I wrote that
`deployment-surface-check` "should never go red — no schema keys change in this
round". It pins Compose **values** as well as schema keys, and F51 built it that
way on purpose: `COMPOSE_EXPECTED` is what `docker-compose.yml` must resolve to,
so changing the deployed ceiling necessarily changes the expectation. Bumping it
to `4` is the correct change, not a workaround, and leaving it at `2` would have
made CI red on a correct deployment. The round was right to touch a file outside
the In-scope list, right to rule rather than stall, and right to flag it.

**Verified by running, not by reading**, at the merge commit:

- `pnpm lint`, `pnpm typecheck`, `pnpm -F api test` — 73 files, 346 tests.
- `pnpm deployment-surface-check` — `F51_SURFACE_GUARD=PASS`, pod-template hash
  moving on a value change.
- **The non-gating fixture, broken by hand.** I added
  `&& submitHealth.heartbeat !== 'failed'` to the `ready` expression and the
  `heartbeat: 'failed'` case went red, then restored. That is the fixture doing
  the job the brief asked of it: proving the heartbeat is reported *and* that it
  deliberately does not gate.
- `ready` reads `databaseReady && submitHealth.startup === 'connected'`,
  byte-identical to F53's, with the deferral reasoning commented beside it.
- `values.yaml` carries the reason, the two measurements and the founder's date,
  and states that the schema default stays 2.

**Rulings 1 and 2 stand as taken.** One nullable `backlog` object is the better
shape — "null before the first sample" is one fact, not four — and no eager
sample means `unknown` can persist for up to 60 s after boot, which is honest and
which nothing gates on.

