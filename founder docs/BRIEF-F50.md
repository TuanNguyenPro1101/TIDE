# BRIEF F50 — which drain knob actually moves the queue, and whether the queued path can meet the gate

**Version 1.** F49 measured what one queued recalculation costs and found that
the largest interval is not the work — it is a poll. This round turns that
finding into a decision: which configuration removes the poll wait, what it
costs when nothing is happening, and what admission ceiling the gate then needs
**with the queued path genuinely exercised**.

Measurement round with one small product change, `apps/api` + `packages/shared`.
Target model: **terra**. Advances **B1.3** and **B1.5**.

Read this brief with `founder docs/REPORT-F49.md` open. Everything numeric here
comes from that round or from pg-boss 12.27.0's own source, and every claim
about the source names the file and line so you can refuse the brief if it is
wrong. **A brief that is wrong about the source is the orchestrator's fault, and
stopping on it is the protocol working.**

## Revision

This is **v1**, written against `cff0ffe` on local `main`. At the time of
writing `git rev-list --count origin/main..HEAD` returns **0** — `main` and
`origin/main` are the same commit — so the commit that adds this brief will make
this document one commit newer than the tree it describes. Nothing else is in
flight.

`cff0ffe` is the last green CI: run `33402382513`, all four jobs `success`
(`validate`, `Kubernetes delivery path`, `Gate 1 fixture and browser parity`,
`images`). No file this round reads has changed since.

## What F49 established, and the one sentence of mine it corrects

F49's verdict was `COST_ATTRIBUTED`. Its Part A witnessed one real queued
recalculation and split it four ways:

| Interval | Milliseconds |
|---|---:|
| Queue wait | 1852.734 |
| Limiter wait | 0.139 |
| Processor execution | 835.905 |
| Database elapsed (client-observed) | 192.620 |
| Process CPU | 99.692 |

Its Part B swept the admission ceiling over five waves of five:

| Admission | Inline / queued per wave | p95 ms | Max ms | Result |
|---:|---|---:|---:|---|
| 2 | 2 / 3 | 6060.793 | 6751.643 | `FAILED_GATE` |
| 3 | 3 / 2 | 4003.913 | 4781.160 | `FAILED_GATE` |
| 5 | 5 / 0 | 882.699 | 883.696 | `VALID` |

Every one of those numbers was taken on an **ARM64 Apple-silicon laptop**, Node
`v22.18.0`, Compose PostgreSQL 17.10 reached at `127.0.0.1:15432`, pool max 10,
statistics state `five-tables-plus-edge-analysed`, on the C3 workload. They are
not production numbers and this round does not make them into any.

Its Part C recorded 23 dispatch gaps — `handler entry of job n − processor exit
of job n−1` — with a mean of `1185.648 ms`, a minimum of `1162.367` and a
maximum of `1214.946`. The value predicted from library source before that
series existed was `2000 − 835.905 = 1164.095 ms`. The observed mean is **1.9%
above** it.

**Two things follow, and the second corrects me.**

First: the admission-5 row passes the gate by **not queuing at all**. Five
inline submits and zero queued jobs is not evidence that the queued path meets
the gate; it is evidence that the queued path was avoided. F37's own verifier
agrees — `f37-verifier.ts:277` raises `INVALID_CONCURRENCY_NOT_EXERCISED` when
no observation in a wave queued. F49 reported that point honestly and this round
must not treat it as a pilot answer.

Second: I told the founder the fix was "`pollingIntervalSeconds` or the queue's
`notify` flag", as though those were two spellings of one remedy. **Reading the
source to write this brief, they are not.** One of them, applied on its own, is
predicted to make burst drain roughly twenty-five times *worse*. That is the
sharpest reason to run F50 rather than simply set a value.

## The mechanism, read from pg-boss 12.27.0 source

Paths below are relative to
`node_modules/.pnpm/pg-boss@12.27.0/node_modules/pg-boss/dist/`.

**The worker's sleep.** After each iteration the worker computes
`interval = resolveInterval(fetchedCount)` and sleeps only when
`(interval − duration) > 100` (`worker.js:77-82`). With a 2,000 ms interval and
835.905 ms of work that is a 1,164 ms sleep — the gap F49 measured. **When the
interval is smaller than the work, the subtraction goes negative and the worker
re-fetches with no delay at all.**

**Which interval it uses.** `resolveInterval` returns `0` in burst mode, else
`notifyPollingInterval` when NOTIFY is active for the queue, else
`pollingInterval` (`manager.js:556-562`).

**Where the interval comes from — and this is the part that decides the shape of
the round.** `manager.work()` destructures `pollingInterval` and
`notifyPollingInterval` from the options object that `Attorney.checkWorkArgs`
built (`manager.js:537`), and `checkWorkArgs` calls `applyPollingInterval` on
**the options passed to `work()`** (`attorney.js:325`). That function sets
`config.pollingInterval = 2000` whenever `pollingIntervalSeconds` is absent
(`attorney.js:499-501`) — it does not consult the constructor. Nothing in
`manager.js` or `boss.js` reads `this.config.pollingInterval`; the only other
caller passes its own value explicitly (`timekeeper.js:59`).

**So the poll interval is a `work()` option, not a constructor option.** Setting
`pollingIntervalSeconds` on `new PgBoss({...})` is predicted to change nothing
for our worker. That is a claim about a library, it is cheap to be wrong about,
and this round tests it rather than trusting it — see arm A1.

**NOTIFY, and why it is not the same remedy.** Two things must both be true for
NOTIFY to be active: the instance opts in with `useListenNotify` (`types.d.ts`
`ConstructorOptions`, documented at `types.d.ts:191-203`, default false) and the
queue row opts in with `notify` (`types.d.ts:426-432`, default false, column
default at `plans.js:144`). Today `submit-queue.service.ts:253` calls
`createQueue(SUBMIT_QUEUE_NAME)` with no options, so both are off.

When they are on, the producer fires one `pg_notify` per insert, committed
atomically with it (`plans.js:1554-1568`), and the listener wakes every worker
on that queue (`manager.js:684-690` → `worker.js:88-93`), which sets
`beenNotified = true` and aborts the pending sleep.

**And here is the trap.** `beenNotified` is reset to `false` at the top of every
loop iteration, *before* the fetch (`worker.js:53`). A NOTIFY only suppresses
the sleep of the iteration it lands in. For jobs already sitting in the queue
there is no new NOTIFY, so the worker sleeps the notify interval between them —
and that interval defaults to `Math.max(30000, pollingInterval)`
(`attorney.js:513`), thirty seconds. **Turning notify on by itself is predicted
to take the inter-job gap from 1,164 ms to about 29,164 ms.**

NOTIFY buys the *first* job's wait on an idle worker. It does not drain a
backlog. A burst of five is a backlog.

## Five predictions, registered before the measurement

Every number below is fixed by this brief. **None of them may be adjusted after
a measurement.** A prediction that is refuted and reported as refuted is a good
outcome and the round says so plainly.

Let `D` be the synthetic handler duration in Part A, fixed at **800 ms**.

| # | Claim | Test |
|---|---|---|
| **P1** | The constructor's `pollingIntervalSeconds` is inert for our worker: arm A1's gaps land inside arm A0's band | Part A |
| **P2** | A `work()` poll below the handler duration removes the sleep entirely: arm A2's gaps are `< 100 ms` | Part A |
| **P3** | Notify alone does not drain a backlog: arm A3's gaps in the pre-loaded scenario are `28,000–30,000 ms` | Part A |
| **P4** | Notify does remove the *first* job's wait: arm A3's first-job wait is `< 100 ms` while A0's is not | Part A |
| **P5** | Removing the poll is not by itself enough at admission 2: the chosen arm's p95 lands in `2,300–3,200 ms`, still above the 2,000 ms gate | Part B |

P5 is the one I most expect to be uncomfortable, and it is stated in advance for
exactly that reason: `3 × 835.905 = 2507.715 ms` of sequential work has to
happen on the three-queued wave no matter how fast the worker wakes up.

## Part A — the knob witness

**Measurement-local, no product code.** Part A tests a library, so it builds its
own `PgBoss` against its own queue with a synthetic handler that busy-waits `D`
milliseconds. Do not route it through `SubmissionSubmitQueueService`: the point
is to isolate the mechanism from everything the product does around it.

Four arms, each constructed fresh and stopped before the next:

| Arm | Constructor | `createQueue` | `work()` |
|---|---|---|---|
| **A0** | as today | `(name)` | `(name, handler)` |
| **A1** | `+ pollingIntervalSeconds: 0.5` | `(name)` | `(name, handler)` |
| **A2** | as today | `(name)` | `(name, { pollingIntervalSeconds: 0.5 }, handler)` |
| **A3** | `+ useListenNotify: true` | `(name, { notify: true })` | `(name, handler)` |

Two scenarios per arm, because the answer differs between them and the real
burst sits somewhere in between:

- **S1, pre-loaded.** Enqueue four jobs while the worker is idle, then measure.
  This is the backlog case and it is the one the pilot burst resembles.
- **S2, arriving.** Enqueue job 1, wait until its handler has been running for
  200 ms, then enqueue jobs 2–4. This is the trickle case, where each NOTIFY
  lands inside the iteration it can suppress.

Measure two quantities per arm per scenario:

- **First-job wait** — handler entry of job 1 minus the resolved enqueue of
  job 1.
- **Inter-job gaps** — handler entry of job *n* minus handler exit of job *n−1*,
  for *n* in 2..4. Report all three, not a mean alone.

Fixed bands, pre-committed:

| Arm | S1 inter-job gap | S1 first-job wait |
|---|---|---|
| A0 | `1,000–1,400 ms` | report, no band |
| A1 | inside A0's band | report, no band |
| A2 | `< 100 ms` | `< 600 ms` |
| A3 | `28,000–30,000 ms` | `< 100 ms` |

S2 has one pre-committed band: **A3's inter-job gaps are `< 100 ms`.** Everything
else in S2 is reported without a band, because I am not confident enough in the
arrival race to pre-commit numbers I would then be tempted to explain away.

**A3's S1 arm will take about ninety seconds to drain.** That is the finding, not
a hang. Give it a timeout of five minutes and let it run; if you shorten the
scenario to save time, the result is not comparable to the others and the round
has lost its most important negative.

**Conditional arm A4.** Run it only if **A2's S1 first-job wait exceeds 400 ms**.
In that case, and only then, run a fifth arm combining
`useListenNotify: true` + `createQueue(name, { notify: true })` +
`work(name, { pollingIntervalSeconds: 0.5, notifyPollingIntervalSeconds: 0.5 }, handler)`,
under S1, and report its two quantities with no pre-committed band. The trigger
is fixed here; do not run A4 for any other reason and do not skip it if the
trigger fires.

**Selecting the arm for Part B.** The arm that carries into Part B is the one
with the **lowest S1 inter-job gap**, ties broken by the lowest S1 first-job
wait. That rule is fixed now, before any number exists. If the winner is A0 or
A1, then P2 is refuted, Part B runs baseline-only, and the round reports that no
tested knob moved the queue.

## Part B — the product path, at the founder's load

This is the expensive part and it uses F49's own instrument: the real
`SubmissionSubmitQueueService` (`f37-support.ts:666` constructs it), the C3
five-wave five-wide workload, the F37 verifier, and `f49.ts`'s existing
`runObservedSubmit` (`:360`), `runWave` (`:521`), `runPoint` (`:779`) and
`deriveDispatchGaps` (`:834`). Hold pool max at **10** and the statistics state
at **`five-tables-plus-edge-analysed`** for every point, exactly as F49 did.

**B-baseline, and it is the round's own control.** First, with the product
change present but every value at its default, re-run admission 2. It must
reproduce F49 within **±15%** on p95 — that is `5,151.7–6,969.9 ms` against
F49's `6060.793`. **If it does not reproduce, stop and report
`INSTRUMENT_FAILED`.** Nothing measured afterwards is comparable to F49, and a
round that quietly continues past a broken control is worse than one that stops.

**Be suspicious of that band, and say so in the report.** F49 measured
admission 2 exactly once, so ±15% is a judgement about run-to-run variance that
nobody has data for — not a confidence interval. It is fixed here, before any
number exists, and it will not be widened afterwards. If your run lands just
outside it, that is a finding about variance worth reporting in full, not a
reason to negotiate the band.

**B-arm.** With the Part A winner configured, sweep the admission ceiling over
**{2, 3, 4}**, five waves of five at each point.

That set is deliberate: at 2 three jobs queue per wave, at 3 two queue, at 4 one
queues. **Every point exercises the queued path**, so no point can be `VALID`
for the reason admission 5 was in F49. Do not add admission 5; it produces
`INVALID_CONCURRENCY_NOT_EXERCISED` and answers nothing.

The gate is unchanged and is not this round's to move: **p95 < 2,000 ms and
max < 3,000 ms**. Report `F50_LOWEST_PASSING` as the smallest admission ceiling
that meets it with queuing exercised, or `NONE`.

Report the dispatch-gap series for each point, the inline/queued split per wave,
the pool `waitingCount` peak, and the stranded-submission count — the same
receipts F49 produced, so the two rounds can be read side by side.

## Part C — what the recommended arm costs when nothing is happening

A knob that is only ever measured under load is a knob whose bill arrives later.
With the Part A winner configured and the product queue started, run a **fixed
60-second idle window** with no jobs enqueued, and record:

- **Fetch count** — the number of queries issued against the `pgboss` schema
  during the window, using the existing client query clock
  (`f49-pool-instrumentation.ts:75`).
- **Connection count** — `select count(*) from pg_stat_activity where
  application_name = 'pgboss'`, sampled at the start and the end of the window.

Then repeat both with the **defaults** and report the pair, so the cost is a
difference rather than an absolute nobody can interpret.

Two things to say plainly in the report:

- A 0.5-second poll is four times today's idle query rate on this queue,
  forever, on every pod.
- `useListenNotify` **holds one dedicated database connection** for listening
  (`types.d.ts:191-197`). Today a pod opens at most 30 connections — Kysely 10,
  submit pg-boss 10, export pg-boss 10. If the recommendation carries notify,
  say the new number and show the `pg_stat_activity` count that supports it.

## The quantity this round exists to learn, and the quantity it measures

Written out on one line each, because substituting one for the other is the
mistake I make most often:

- **To learn:** which drain configuration lets a *queued* submit meet
  `p95 < 2,000 ms` at the founder-agreed pilot load of five concurrent
  submissions (B1.3), and what that configuration costs at idle.
- **To measure:** end-to-end submit latency p95 and max over the C3 five-wave
  five-wide workload at admission ceilings where queuing is forced, plus the
  dispatch-gap series, plus a 60-second idle fetch and connection count.

**What makes them the same:** the gate is stated on end-to-end submit latency;
the workload is the one B1.2 and F49 already use at the shape B1.3 fixed; the
admission set {2, 3, 4} guarantees every measured point actually queues; and the
only thing that differs between B-baseline and B-arm is the drain configuration.

**Where they could still come apart, and say so if it happens:** this is one
process on one ARM64 laptop. If the winning arm's benefit turns out to depend on
the worker being the only consumer, or on the fixture's database being local,
that is a limit on the answer and it belongs in "what I could not do", not in a
footnote.

## Verdict — exhaustive, first matching row

```
F50_VERDICT=INSTRUMENT_FAILED | KNOB_IDENTIFIED | NO_TESTED_ARM_PASSED | INCONCLUSIVE
```

| Verdict | When |
|---|---|
| `INSTRUMENT_FAILED` | B-baseline missed the ±15% reproduction band, or a Part A arm could not produce its two quantities at all |
| `KNOB_IDENTIFIED` | Part A separated the arms, and Part B produced at least one point that is valid, exercises queuing, and meets the unchanged gate |
| `NO_TESTED_ARM_PASSED` | Part A separated the arms, every Part B point was valid and exercised queuing, and none met the gate |
| `INCONCLUSIVE` | Anything else — name the point you could not produce |

`NO_TESTED_ARM_PASSED` is a real and useful result. It would mean the queued
path needs more than a poll setting at this admission ceiling on this hardware,
and that is a sentence the founder can act on.

## Report

`founder docs/REPORT-F50.md`, machine-readable block first, raw artifact at
`founder docs/F50-results/f50-measurement.json`.

```
F50_VERDICT=INSTRUMENT_FAILED|KNOB_IDENTIFIED|NO_TESTED_ARM_PASSED|INCONCLUSIVE
F50_P1_CONSTRUCTOR_INERT=HELD|REFUTED
F50_P2_WORK_POLL_REMOVES_SLEEP=HELD|REFUTED
F50_P3_NOTIFY_BACKLOG_PENALTY=HELD|REFUTED
F50_P4_NOTIFY_REMOVES_FIRST_WAIT=HELD|REFUTED
F50_P5_POLL_ALONE_INSUFFICIENT=HELD|REFUTED
F50_A0_S1_GAPS_MS=<three values>
F50_A1_S1_GAPS_MS=<three values>
F50_A2_S1_GAPS_MS=<three values>
F50_A3_S1_GAPS_MS=<three values>
F50_A0_S1_FIRST_WAIT_MS=<n>
F50_A1_S1_FIRST_WAIT_MS=<n>
F50_A2_S1_FIRST_WAIT_MS=<n>
F50_A3_S1_FIRST_WAIT_MS=<n>
F50_A3_S2_GAPS_MS=<three values>
F50_A4_RUN=YES|NO
F50_A4_S1_GAPS_MS=<three values>|NOT_RUN
F50_SELECTED_ARM=A0|A1|A2|A3|A4
F50_BASELINE_P95_MS=<n>
F50_BASELINE_REPRODUCED=YES|NO
F50_POINTS=<admission:VALID|FAILED_GATE|INVALID_reason:p95:max:inline/queued, one per point>
F50_LOWEST_PASSING=<admission>|NONE
F50_DISPATCH_GAPS_MS=<series from the selected arm's sweep>
F50_STRANDED_SUBMISSIONS=<n>
F50_POOL_WAITING_PEAK=<n>
F50_IDLE_FETCHES_DEFAULT=<n per 60 s>
F50_IDLE_FETCHES_ARM=<n per 60 s>
F50_IDLE_PGBOSS_CONNECTIONS_DEFAULT=<n>
F50_IDLE_PGBOSS_CONNECTIONS_ARM=<n>
F50_DEFAULTS_UNCHANGED=YES|NO
F50_STATS_STATE=five-tables-plus-edge-analysed
F50_ARCH=arm64|x86_64
F50_SUITE=PASS|FAIL
```

`F50_DEFAULTS_UNCHANGED` is `YES` only if a checkout with no environment
variables set behaves exactly as `cff0ffe` does: base poll 2,000 ms, notify off,
`useListenNotify` off. **This round proposes a value; it does not ship one.**

`F50_SUITE` is `pnpm lint && pnpm typecheck && pnpm -F api test` — the suite, not
a measurement's outcome.

Then, in prose: the Part A table with every band and whether it was met; each of
the five predictions with `HELD` or `REFUTED` and the number that decided it;
the Part B per-point table; the idle-cost pair; **your recommendation, with the
cost stated beside it**; and **what you could not do**.

Every millisecond is a number **on an ARM64 laptop**. Say so in those words.

## The product change, and its exact boundary

Defaults preserve today's behaviour exactly, so merging this changes nothing in
production until someone sets a variable. The precedent is F49's
`DATABASE_MAX_CONNECTIONS`, which took the same path one round ago; follow it
rather than inventing a second shape.

Seven files, and no others:

1. **`packages/shared/src/index.ts`** — two fields beside
   `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` (`:93`) and
   `DATABASE_MAX_CONNECTIONS` (`:95`):
   `SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS`, a positive number defaulting to
   **2**, and `SUBMIT_QUEUE_NOTIFY`, a boolean defaulting to **false**. The
   package rule is that configuration comes from environment variables only,
   validated with zod at boot (`apps/api/AGENTS.md:46`), which is why these are
   not module constants.

   **`SUBMIT_QUEUE_NOTIFY` would be the first boolean in that schema — there is
   no precedent to copy, so the brief names the shape rather than leaving it to
   be invented.** Do **not** write `z.coerce.boolean()`: it applies JavaScript
   truthiness, so the string `'false'` becomes `true` and the variable cannot be
   turned off. Use an explicit string enum that transforms —
   `z.enum(['true', 'false']).default('false').transform((value) => value === 'true')`
   — and cover both spellings plus the default in a test. Getting this wrong is
   silent and would make Part C's default arm measure the notify arm.
2. **`apps/api/src/submission/tokens.ts`** — one new token carrying both values
   as a single object. One token, not two: they are one decision about how the
   submit queue drains.
3. **`apps/api/src/submission/submission.module.ts`** — one field on
   `SubmissionModuleOptions` (`:28-36`) and one provider beside
   `SUBMIT_QUEUE_DATABASE_URL` (`:67`).
4. **`apps/api/src/app.module.ts`** — pass the two environment values in the
   `SubmissionModule.forRoot({...})` call (`:117-126`).
5. **`apps/api/src/submission/submit-queue.service.ts`** — a sixth `@Inject`ed
   constructor parameter (`:66-77`; every parameter names its token, and
   `apps/api/AGENTS.md` explains why that is not optional); widen the local
   `BossClient` interface (`:42-43`) so `createQueue` takes optional options and
   `work` takes optional options; pass `{ notify }` to `createQueue` (`:253`),
   `{ pollingIntervalSeconds }` to `work` (`:255`), and set `useListenNotify`
   on the constructor (`:222`) **only when notify is true**.
6. **`apps/api/test/measurements/f37-support.ts`** — thread the drain
   configuration through `new SubmissionSubmitQueueService(...)` (`:666`), with
   existing callers keeping today's behaviour by default.
7. **`apps/api/test/app.boot.test.ts`** — the environment fixture literal gains
   the two inferred fields. No assertion changes.

Plus the new measurement files under `apps/api/test/measurements/`, named
`f50*`.

**A wiring control, watched red, in a collected `.test.ts`.** F49's
`f49-wiring.test.ts` is the shape to copy. Feed a distinctive value — a polling
interval of `1.5` and notify `true` — and assert both reach the pg-boss calls:
the interval on `work`'s options and `notify` on `createQueue`'s. Then break each
one deliberately, watch it go red, restore it, and record both negatives in the
report. **B2.7's lesson applies: it must be a `.test.ts` that vitest collects,
not a script with a `main()`, or it is not a guard.**

## Scope

**In:** the seven files above, new `f50*` measurement files, `REPORT-F50.md`,
and `F50-results/f50-measurement.json`.

**Out, and a defect found in any of these is reported, not fixed:**
`packages/db/`, `apps/api/src/data/`, `packages/calc-engine/`, `deploy/`,
`.github/`, the export queue (`apps/api/src/export/queue.service.ts`), the
submission state machine, and `audit_log`.

**Deliberately not tested, with the reason, because silence would read as an
oversight:**

- **`localConcurrency`.** Raising it puts more jobs in flight than the admission
  limiter will admit — the queued handler acquires that limiter at
  `submit-queue.service.ts:341` — so the surplus jobs sit parked in `acquire()`
  while pg-boss counts them `active` and their expiry clock runs. That is a
  correctness hazard, not a tuning knob, and it deserves its own round.
- **`batchSize`.** Same interaction, and `burstWhenBatchFull` is ignored at
  batch size 1 by construction (`manager.js:559`).
- **`burstWhenReadyExceeds`.** It reads a stats cache refreshed every 60 seconds
  (`attorney.js:531`), so it cannot react inside a burst that lasts seconds.
- **`notifyPollingIntervalSeconds` on its own.** The assert at `attorney.js:510`
  couples it to the base poll, so varying it alone is not one variable. It
  appears only inside conditional arm A4.

**Do not loosen the gate.** `p95 < 2,000 ms` and `max < 3,000 ms` are fixed and
predate this round.

## Machine

I checked this rather than asserting it, at `cff0ffe`, immediately before
writing this section: **nothing is listening on 5432, 8080, 8081, 9000 or
15432**, `docker ps` is empty, and `git worktree list` shows only the primary
checkout. The machine is yours.

- `eval "$(fnm env)" && fnm use 22.18.0`, then `node -v` must print `v22.18.0`,
  **in every shell including the one a background job runs in**. F49's harness
  and several measurement scripts refuse other versions outright.
- Work in your own worktree: `tools/agent/worktree.sh new f50-drain-knob`.
- Bring up your own Compose PostgreSQL from that worktree. F49 used
  `127.0.0.1:15432`; that port is free.
- You need nothing this brief has not given you: no Docker socket beyond
  Compose, no cluster, no git history, no credential, no built image. F49's raw
  artifact is committed at `founder docs/F49-results/f49-measurement.json` if you
  want its per-observation detail.
- Before handing back: `tools/agent/dispose.sh` from your worktree, and the two
  stray-process checks in `AGENTS.md` — `ps aux | grep -E "tsx.*src/main.ts|node.*apps/api"`
  and the `pgboss` client-address query. One address is correct. Never set
  `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Rulings, not stalls

For ordinary ambiguity, decide and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`, in the
session report. A wrong ruling costs one visible, reversible thing. A round
parked on a question I could have answered costs the whole round.

Stop, and do not rule, for anything on **Ask first**, for anything in a danger
zone, and for a brief that contradicts itself or `AGENTS.md`.

## Ask first

- Any change to the submission state machine, or to `audit_log`.
- Any new queue job type (`apps/api/AGENTS.md:92`).
- Changing a shipped default — this round proposes a value in the report and
  ships defaults identical to today's.
- Any new dependency.

## What this round cannot answer

- **Production hardware.** Everything here is one ARM64 laptop. B1.4 still needs
  x86 and is still blocked on B3.5.
- **More than one replica or one worker process.** Every measurement is a single
  process, and the deployed chart runs one API replica today.
- **The 18-unit stress shape.** B1.3 fixes the pilot acceptance load at five
  concurrent submissions and treats 17 as stress and recovery, not as a gate.
  This round measures the gate shape only.
- **Whether notify is the right production choice at scale.** Part C measures
  its idle cost on one pod; it says nothing about a listener's behaviour across
  a rolling upgrade or a dropped connection, both of which pg-boss documents as
  fallback-to-polling paths.
- **The export queue.** Out of scope by choice; its timeout tolerance is a
  different question and D18 answers it differently.
