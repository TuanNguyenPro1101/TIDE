# BRIEF F50 — which drain knob actually moves the queue, and whether the queued path can meet the gate

**Version 2.** v1 (`7b4d8df`) returned `NO-GO` with nine blockers and one
advisory. **I checked every one on the source and every one holds.** Two review
rounds is this project's limit and the founder has directed that the next step is
implementation, so v2's corrections are inline and this version ships.

Three of the nine changed the round's shape rather than its wording: enabling
`notify` on an existing queue **silently does nothing**, `batchSize` is a
genuinely competitive knob I excluded for a wrong reason, and the F49 helpers I
told the round to reuse **are not exported and run `main()` on import**. Each is
recorded below where it bites.

Measurement round with one small product change, `apps/api` + `packages/shared`.
Target model: **terra**. Advances **B1.3** and **B1.5**.

Read this brief with `founder docs/REPORT-F49.md` open. Everything numeric here
comes from that round or from pg-boss 12.27.0's own source, and every claim
about the source names the file and line so you can refuse the brief if it is
wrong. **A brief that is wrong about the source is the orchestrator's fault, and
stopping on it is the protocol working.**

## Revision

This is **v2**, written against `7b4d8df` on local `main`, which is v1's own
commit. `git rev-list --count origin/main..7b4d8df` returns **1**; the commit
adding v2 makes it 2. Nothing else is in flight.

The last green CI is `cff0ffe`: run `33402382513`, all four jobs `success`
(`validate`, `Kubernetes delivery path`, `Gate 1 fixture and browser parity`,
`images`). Since then `main` has gained only `founder docs`. No file this round
reads has changed.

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
the gate; it is evidence that the queued path was avoided.
`f37-verifier.ts:277` raises `INVALID_CONCURRENCY_NOT_EXERCISED` for exactly
that shape. F49 reported the point honestly and this round must not treat it as
a pilot answer.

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

**Where the interval comes from.** `manager.work()` destructures
`pollingInterval` and `notifyPollingInterval` from the options object that
`Attorney.checkWorkArgs` built (`manager.js:537`), and `checkWorkArgs` calls
`applyPollingInterval` on **the options passed to `work()`**
(`attorney.js:325`). That function sets `config.pollingInterval = 2000` whenever
`pollingIntervalSeconds` is absent (`attorney.js:499-501`) — it does not consult
the constructor. Nothing in `manager.js` or `boss.js` reads
`this.config.pollingInterval`; the only other caller passes its own value
explicitly (`timekeeper.js:59`).

**So the poll interval is a `work()` option, not a constructor option.** Setting
`pollingIntervalSeconds` on `new PgBoss({...})` is predicted to change nothing
for our worker. That is a claim about a library, it is cheap to be wrong about,
and this round tests it rather than trusting it — see arm A1.

**NOTIFY, and why it is not the same remedy.** Two things must both be true for
NOTIFY to be active: the instance opts in with `useListenNotify`
(`types.d.ts:191-203`, default false) and the queue row opts in with `notify`
(`types.d.ts:426-432`, default false, column default at `plans.js:144`). Today
`submit-queue.service.ts:253` calls `createQueue(SUBMIT_QUEUE_NAME)` with no
options, so both are off.

When they are on, the producer fires one `pg_notify` per insert, committed
atomically with it (`plans.js:1554-1568`), and the listener wakes every worker
on that queue (`manager.js:684-690` → `worker.js:88-93`), which sets
`beenNotified = true` and aborts the pending sleep.

**And here is the trap.** `beenNotified` is reset to `false` at the top of every
loop iteration, *before* the fetch (`worker.js:53`). A NOTIFY only suppresses
the sleep of the iteration it lands in — one notification and four
notifications suppress exactly the same single sleep. For jobs already sitting
in the queue there is no new NOTIFY, so the worker sleeps the notify interval
between them, and that interval defaults to `Math.max(30000, pollingInterval)`
(`attorney.js:513`), thirty seconds. **Turning notify on by itself is predicted
to take the inter-job gap from 1,164 ms to about 29,164 ms.**

NOTIFY buys the *first* job's wait on an idle worker. It does not drain a
backlog. A burst of five is a backlog.

**The review confirmed the two paths that could have refuted this, and neither
does:** the queue-cache refresh does not wake workers, and
`forceFetchLnWorkers()` (`manager.js:693-700`) is a listener reconnect path, not
a normal backlog notification. P3 stands as reasoning; the round measures it
anyway.

### `createQueue` cannot turn notify on for a queue that already exists

**v1's largest hole.** `createQueue`'s SQL ends `ON CONFLICT DO NOTHING`
(`plans.js:523`), so on any installation where `tide-submit-recalc` already
exists — every upgrade, and every re-run against a database that was not
dropped — passing `{ notify: true }` writes nothing. The queue row stays
`notify = false`, the listener has nothing to act on, **and a wiring test that
asserts the argument reached pg-boss passes while the behaviour is absent.**
Turning it back off afterwards fails the same way.

`updateQueue(name, options)` exists for this (`index.d.ts:62`,
`manager.js:1430`) and rejects only `policy` and `partition`.

So the notify arm is: `createQueue(name, { notify })` **then**
`updateQueue(name, { notify })`, and its proof is **not** an argument
assertion — see the live upgrade control in Part A.

## Five predictions, registered before the measurement

Every number below is fixed by this brief. **None may be adjusted after a
measurement.** A prediction that is refuted and reported as refuted is a good
outcome and the round says so plainly. Each may also be reported `NOT_RUN` if
its arm never produced a reading; `NOT_RUN` is honest and `HELD` on absent data
is not.

Let `D` be the asynchronous handler duration in Part A, fixed at **800 ms**.

| # | Claim | Test |
|---|---|---|
| **P1** | The constructor's `pollingIntervalSeconds` is inert for our worker: arm A1's S1 maximum gap lands inside arm A0's band | Part A |
| **P2** | A `work()` poll below the handler duration removes the sleep entirely: arm A2's S1 gaps are `< 100 ms` | Part A |
| **P3** | Notify alone does not drain a backlog: arm A3's S1 gaps are `28,000–30,000 ms` | Part A |
| **P4** | Notify does remove the *first* job's wait: arm A3's S1 first-job wait is `< 100 ms` while A0's is not | Part A |
| **P5** | Removing the poll is not by itself enough at admission 2: the selected arm's p95 lands in `2,300–3,200 ms`, still above the 2,000 ms gate | Part B |

P5 is the one I most expect to be uncomfortable, and it is stated in advance for
exactly that reason: `3 × 835.905 = 2507.715 ms` of sequential work has to
happen on the three-queued wave no matter how fast the worker wakes up.

## Part A — the knob witness

**Measurement-local, no product code.** Part A tests a library, so it builds its
own `PgBoss` against its own queue. Do not route it through
`SubmissionSubmitQueueService`: the point is to isolate the mechanism.

**The handler must be asynchronous — `await` a timer for `D`, never a busy
loop.** v1 said busy-wait and then asked the fixture to enqueue jobs partway
through it; a busy loop blocks the same event loop that has to send the job and
receive the NOTIFY callback, so v1's S2 was unimplementable as written and S1's
timings would have been distorted. This correction is not optional.

Six arms, each constructed fresh and stopped before the next:

| Arm | Constructor | queue options | `work()` |
|---|---|---|---|
| **A0** | as today | none | `(name, handler)` |
| **A1** | `+ pollingIntervalSeconds: 0.5` | none | `(name, handler)` |
| **A2** | as today | none | `(name, { pollingIntervalSeconds: 0.5 }, handler)` |
| **A3** | `+ useListenNotify: true` | `createQueue` **and** `updateQueue` with `{ notify: true }` | `(name, handler)` |
| **A4** | `+ useListenNotify: true` | same as A3 | `(name, { pollingIntervalSeconds: 0.5, notifyPollingIntervalSeconds: 0.5 }, handler)` |
| **A5** | as today | none | `(name, { batchSize: 4 }, handler)` |

**A4 runs unconditionally.** v1 gated it behind a 400 ms trigger, which could
have hidden a real improvement in the 100–399 ms range for no saving worth
having.

**A5 is new, and v1's reason for excluding it was wrong.** `batchSize` is not
`localConcurrency`. `localConcurrency` spawns *N* workers whose callbacks run
concurrently and pile up against the admission limiter. `batchSize` fetches *N*
jobs in **one** fetch and hands them to **one** callback (`manager.js:569-571`),
which our `process()` already walks sequentially, acquiring the limiter per job
(`submit-queue.service.ts:339-341`). That removes the inter-fetch sleep **while
leaving the idle polling rate exactly where it is today** — which is the one
thing the poll arm cannot do. Excluding it risked recommending a permanent
fourfold idle cost without ever testing the cheaper answer.

A5 carries a hazard the other arms do not, and it must be evidenced rather than
assumed: **all four jobs become `active` at fetch time**, so job 4's expiry clock
runs while jobs 1–3 are processed. Record, for A5 only, each job's active
duration and the queue's effective expiry, and say plainly whether the margin
holds at `D = 800 ms` and whether it would hold at F49's real
`835.905 ms × 4`.

### Two scenarios, and the sequence each must actually establish

- **S1, pre-loaded backlog.** Start the worker on an empty queue and **witness
  one empty fetch entering its sleep** before enqueueing anything — otherwise
  the enqueue races the first fetch and the reading means nothing. Then insert
  **four jobs in one atomic statement**, so exactly one NOTIFY fires and A3/A4
  are tested on the sequence they actually claim.
- **S2, arriving.** Enqueue job 1. Then enqueue job *n+1* **200 ms into handler
  *n***, separately for each iteration — not all three at once. Enqueuing them
  together delivers every notification inside one iteration, where a single
  boolean suppresses a single sleep, and the result would falsify P3 for the
  wrong reason.

Measure two quantities per arm per scenario:

- **First-job wait** — handler entry of job 1 minus the resolved enqueue (for
  S1, minus the atomic insert's commit).
- **Inter-job gaps** — handler entry of job *n* minus handler exit of job *n−1*,
  for *n* in 2..4. Report all three values, never a mean alone.

Fixed bands, pre-committed:

| Arm | S1 inter-job gaps | S1 first-job wait |
|---|---|---|
| A0 | `1,000–1,400 ms` | report, no band |
| A1 | maximum inside A0's band | report, no band |
| A2 | `< 100 ms` | `< 600 ms` |
| A3 | `28,000–30,000 ms` | `< 100 ms` |
| A4 | `< 100 ms` | `< 100 ms` |
| A5 | `< 100 ms` between jobs of one batch | report, no band |

S2 has one pre-committed band: **A3's inter-job gaps are `< 100 ms`.** Everything
else in S2 is reported without a band, because I am not confident enough in the
arrival timing to pre-commit numbers I would then be tempted to explain away.

**A3's S1 arm will take about ninety seconds to drain.** That is the finding, not
a hang. Give it a five-minute timeout and let it run; shortening the scenario to
save time destroys the round's most important negative.

### The live upgrade control, and it is not optional

Separately from the arms, and **against a real database**: create
`tide-submit-recalc` with notify off, start a worker, then call
`updateQueue(name, { notify: true })` on the **existing** row and prove a
subsequently-inserted job wakes the worker — by a first-job wait under 100 ms,
not by asserting an argument. Then call `updateQueue(name, { notify: false })`
and prove the wait returns to the polling band. Report both directions.

**A mock argument assertion is explicitly insufficient here**, because that is
precisely the test that would have passed while `ON CONFLICT DO NOTHING`
silently discarded the option.

### Selecting the arms that go on to Part B

Two rules, both fixed now, before any number exists:

- **The comparison scalar is the arm's maximum S1 inter-job gap** — not the
  mean, median or minimum. v1 said "lowest gap" over a three-value series, which
  is not a rule anyone can apply twice the same way. Ties are broken by the
  lower S1 first-job wait; a remaining tie is broken by the lower arm number,
  and the report says a tie decided it.
- **An arm is *viable* if its maximum S1 gap is below half of A0's.** Every
  viable arm gets a product-path screening point in Part B, not only the winner.

If no arm is viable, P2 is refuted, Part B runs baseline-only, and the round
reports that no tested knob moved the queue.

## Part B — the product path, at the founder's load

This is the expensive part and it uses the real
`SubmissionSubmitQueueService` (`f37-support.ts:666` constructs it), the C3
five-wave five-wide workload and the F37 verifier. Hold pool max at **10** and
the statistics state at **`five-tables-plus-edge-analysed`** for every point,
exactly as F49 did.

### Reusing F49's instrument, which v1 got wrong

`f49.ts` **exports none of** `runObservedSubmit` (`:360`), `runWave` (`:521`),
`runPoint` (`:779`) or `deriveDispatchGaps` (`:834`), and it calls `main()`
unconditionally at `:898`. Importing it runs a measurement. v1 told the round to
reuse those functions *and* to touch no file outside the seven it named — a
contradiction, and the round would have been right to stop.

**This brief authorises the extraction.** Move the reusable helpers into a new
shared module under `apps/api/test/measurements/`, leave `f49.ts` a thin entry
point that still runs the same measurement, and change no observable F49
behaviour. That file is not a danger zone and no product code moves.

**And the validator v1 named does not check what v1 claimed.**
`verifyF49Wave` (`f49-verifier.ts:12`) deliberately does **not** require a
queued observation; the queued check lives in `verifyFiveWayResults`
(`f37-verifier.ts:263-277`). So write an F50 wave validator that requires **at
least one genuine queued observation in every wave** — `path === 'queued'`,
`responseState === 'PROCESSING'`, and the pg-boss job present — on top of
everything `verifyF49Wave` already asserts. A wave without one is `INVALID`, not
`FAILED_GATE`. Without this the sweep could reproduce F49's admission-5 mistake
silently, which is the whole reason the sweep was chosen.

### The baseline control — structural, not a latency band

v1 made `INSTRUMENT_FAILED` hinge on reproducing F49's p95 within ±15%, a band
chosen with no variance data. A changed mechanism can land inside it by
coincidence and an unchanged one can fall outside it from host noise, so it
distinguishes nothing. **Replaced.**

Run admission 2 with the product change present and every value at its default.
The control is **structural**, and all four must hold or the round reports
`INSTRUMENT_FAILED` and stops:

1. The defaults parse as polling interval **2** and notify **false**, read back
   from the running configuration.
2. Every wave splits exactly **2 inline / 3 queued**.
3. Every queued job reaches `completed` and every submission a terminal state.
4. The dispatch gaps reproduce the polling mechanism — every gap in
   `1,000–1,400 ms`.

p95 is **reported** beside F49's `6060.793 ms` as a comparability note. If it
sits outside `5,151.7–6,969.9 ms`, say so prominently and carry the warning into
every later conclusion — but that alone does not stop the round, because a
single prior observation cannot define a failure band.

### The screening points, then the sweep

**Screen.** Run one admission-2 point for **each viable Part A arm**, five waves
of five. A synthetic backlog is not the product's arrival pattern — real jobs
come from separate submit transactions and may resemble S2 — so an arm that
loses S1 can still win here. Report every screening point.

**Sweep.** The arm with the lowest screening p95 takes the full sweep: admission
**{2, 3, 4}**, five waves of five at each point.

That set is deliberate: at 2 three jobs queue per wave, at 3 two queue, at 4 one
queues. **Every point exercises the queued path**, enforced by the F50 validator
above. Do not add admission 5; it produces `INVALID_CONCURRENCY_NOT_EXERCISED`
and answers nothing.

The gate is unchanged and is not this round's to move: **p95 < 2,000 ms and
max < 3,000 ms**. Report `F50_LOWEST_PASSING` as the smallest admission ceiling
meeting it with queuing exercised, or `NONE`.

Report the dispatch-gap series for each point, the inline/queued split per wave,
the pool `waitingCount` peak and the stranded-submission count — the same
receipts F49 produced, so the two rounds read side by side.

## Part C — what the recommended arm costs when nothing is happening

A knob only ever measured under load is a knob whose bill arrives later. With
the sweep's arm configured and the product queue started, run a **fixed
60-second idle window** with no jobs enqueued, then repeat it with the defaults,
and report the pair as a difference.

**The instrument v1 named cannot do this.** `installF49ClientQueryClock`
(`f49-pool-instrumentation.ts:75`) accumulates elapsed time and a longest call
into `F49QueryTiming` (`:22`) — **there is no counter**, and it cannot tell a
pg-boss fetch from Kysely, owner or monitoring traffic. A wrong answer it would
accept: unrelated database traffic changes while the worker's fetch frequency
does not, and the brief attributes the difference to polling.

So build a measurement-local **counter**, filtered to the pg-boss client
identity **and** the worker's fetch SQL, and ship it with a negative control: an
unrelated query issued during the window must **not** increment it. Report that
control's result.

Measure the connection cost separately, and do not conflate two different
numbers:

- **Measured:** `select count(*) from pg_stat_activity where application_name =
  'pgboss'`, sampled at the start and end of each window. Report the delta.
- **Arithmetic:** a pod opens at most 30 connections today — Kysely 10, submit
  pg-boss 10, export pg-boss 10. If the recommendation carries notify, the
  listener holds one dedicated connection (`types.d.ts:191-197`), making it 31.
  Label this as arithmetic, not as something this round measured on a pod.

Two things to say plainly in the report:

- A 0.5-second poll is four times today's idle query rate on this queue,
  forever, on every pod. A batch arm is not.
- Whether the measured connection delta matches the arithmetic, and if not, why.

## The quantity this round exists to learn, and the quantity it measures

Written out on one line each, because substituting one for the other is the
mistake I make most often:

- **To learn:** which drain configuration lets a *queued* submit meet
  `p95 < 2,000 ms` at the founder-agreed pilot load of five concurrent
  submissions (B1.3), and what that configuration costs at idle.
- **To measure:** end-to-end submit latency p95 and max over the C3 five-wave
  five-wide workload at admission ceilings where queuing is forced and proven,
  for every viable arm, plus the dispatch-gap series, plus a counted 60-second
  idle fetch and connection window.

**What makes them the same:** the gate is stated on end-to-end submit latency;
the workload is the one B1.2 and F49 already use at the shape B1.3 fixed; the
admission set {2, 3, 4} plus the F50 validator guarantees every measured point
actually queues; every viable arm reaches the product path rather than only the
synthetic winner; and the only thing differing between baseline and arm is the
drain configuration.

**Where they could still come apart, and say so if it happens:** this is one
process on one ARM64 laptop. If an arm's benefit depends on the worker being the
only consumer, or on a local database, that is a limit on the answer and belongs
in "what I could not do".

## Verdict — exhaustive, first matching row

```
F50_VERDICT=INSTRUMENT_FAILED | KNOB_IDENTIFIED | NO_VIABLE_ARM_PASSED | SELECTED_ARM_DID_NOT_PASS | INCONCLUSIVE
```

| Verdict | When |
|---|---|
| `INSTRUMENT_FAILED` | A structural baseline check failed, the live upgrade control did not prove both directions, the Part C counter's negative control did not hold, or a Part A arm produced no reading at all |
| `KNOB_IDENTIFIED` | Part A separated the arms, and the sweep produced at least one point that is valid, has a proven queued observation in every wave, and meets the unchanged gate |
| `NO_VIABLE_ARM_PASSED` | **Every viable arm** was screened on the product path, all points were valid with queuing proven, and none met the gate |
| `SELECTED_ARM_DID_NOT_PASS` | The swept arm failed the gate but at least one viable arm never reached the product path — a weaker claim, and say which arm is missing |
| `INCONCLUSIVE` | Anything else — name the point you could not produce |

The split between the middle two rows is v1's ninth blocker: a synthetic winner
failing on the product path does not license the sentence "no configuration
works". Say only what was measured.

## Report

`founder docs/REPORT-F50.md`, machine-readable block first, raw artifact at
`founder docs/F50-results/f50-measurement.json`.

```
F50_VERDICT=INSTRUMENT_FAILED|KNOB_IDENTIFIED|NO_VIABLE_ARM_PASSED|SELECTED_ARM_DID_NOT_PASS|INCONCLUSIVE
F50_PART_A_VALID=YES|NO
F50_PART_B_VALID=YES|NO|NOT_RUN
F50_P1_CONSTRUCTOR_INERT=HELD|REFUTED|NOT_RUN
F50_P2_WORK_POLL_REMOVES_SLEEP=HELD|REFUTED|NOT_RUN
F50_P3_NOTIFY_BACKLOG_PENALTY=HELD|REFUTED|NOT_RUN
F50_P4_NOTIFY_REMOVES_FIRST_WAIT=HELD|REFUTED|NOT_RUN
F50_P5_POLL_ALONE_INSUFFICIENT=HELD|REFUTED|NOT_RUN
F50_A<n>_S1_GAPS_MS=<three values>          # one line per arm A0..A5
F50_A<n>_S1_FIRST_WAIT_MS=<n>               # one line per arm A0..A5
F50_A<n>_S2_GAPS_MS=<three values>          # one line per arm A0..A5
F50_A5_ACTIVE_DURATIONS_MS=<four values>
F50_A5_EXPIRY_MARGIN=<seconds spare>|UNSAFE
F50_UPGRADE_CONTROL_ON_MS=<first-job wait after updateQueue true>
F50_UPGRADE_CONTROL_OFF_MS=<first-job wait after updateQueue false>
F50_UPGRADE_CONTROL=BOTH_DIRECTIONS_PROVEN|FAILED
F50_VIABLE_ARMS=<list>|NONE
F50_SELECTED_ARM=A0|A1|A2|A3|A4|A5|NONE
F50_SELECTION_TIE=YES|NO
F50_BASELINE_STRUCTURAL=PASS|FAIL
F50_BASELINE_P95_MS=<n>
F50_BASELINE_COMPARABLE=YES|NO
F50_SCREENING=<arm:p95:max:inline/queued, one per viable arm>
F50_POINTS=<admission:VALID|FAILED_GATE|INVALID_reason:p95:max:inline/queued, one per point>
F50_LOWEST_PASSING=<admission>|NONE
F50_DISPATCH_GAPS_MS=<series from the swept arm>
F50_STRANDED_SUBMISSIONS=<n>
F50_POOL_WAITING_PEAK=<n>
F50_IDLE_FETCHES_DEFAULT=<n per 60 s>
F50_IDLE_FETCHES_ARM=<n per 60 s>
F50_IDLE_COUNTER_CONTROL=HELD|FAILED
F50_IDLE_PGBOSS_CONNECTIONS_DELTA=<n measured>
F50_WIRING_CONTROLS_RED=<n watched red>
F50_DEFAULTS_UNCHANGED=YES|NO
F50_STATS_STATE=five-tables-plus-edge-analysed
F50_ARCH=arm64|x86_64
F50_SUITE=PASS|FAIL
```

`F50_DEFAULTS_UNCHANGED` is `YES` only if a checkout with no environment
variables set behaves exactly as `cff0ffe` does: base poll 2,000 ms, notify off,
`useListenNotify` off, batch size 1. **This round proposes a value; it does not
ship one.**

`F50_SUITE` is `pnpm lint && pnpm typecheck && pnpm -F api test` — the suite, not
a measurement's outcome.

Then, in prose: the Part A table with every band and whether it was met; the
live upgrade control in both directions; each prediction with `HELD`, `REFUTED`
or `NOT_RUN` and the number that decided it; the screening table; the sweep
table; the idle-cost pair with its negative control; **your recommendation with
the cost stated beside it**; and **what you could not do**.

Every millisecond is a number **on an ARM64 laptop**. Say so in those words.

## The product change, and its exact boundary

Defaults preserve today's behaviour exactly, so merging changes nothing in
production until someone sets a variable. The precedent is F49's
`DATABASE_MAX_CONNECTIONS`, which took the same path one round ago; follow it
rather than inventing a second shape.

**Eleven files.** v1 said seven and was wrong: a sixth constructor parameter
breaks every direct construction of the service, and there are eight of those in
five files.

1. **`packages/shared/src/index.ts`** — three fields beside
   `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` (`:93`) and
   `DATABASE_MAX_CONNECTIONS` (`:95`):
   `SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS` (positive number, default **2**),
   `SUBMIT_QUEUE_NOTIFY` (boolean, default **false**) and
   `SUBMIT_QUEUE_BATCH_SIZE` (positive integer, default **1**). Configuration
   comes from environment variables only, validated with zod at boot
   (`apps/api/AGENTS.md:46`), which is why these are not module constants.

   **`SUBMIT_QUEUE_NOTIFY` would be the first boolean in that schema — there is
   no precedent to copy, so the brief names the shape rather than leaving it to
   be invented.** Do **not** write `z.coerce.boolean()`: it applies JavaScript
   truthiness, so the string `'false'` becomes `true` and the variable cannot be
   turned off. Use an explicit string enum that transforms —
   `z.enum(['true', 'false']).default('false').transform((value) => value === 'true')`
   — and cover both spellings plus the default in a test. Getting this wrong is
   silent and would make Part C's default arm measure the notify arm.
2. **`apps/api/src/submission/tokens.ts`** — one new token carrying all three
   values as a single object. One token, not three: they are one decision about
   how the submit queue drains.
3. **`apps/api/src/submission/submission.module.ts`** — one field on
   `SubmissionModuleOptions` (`:28-36`) and one provider beside
   `SUBMIT_QUEUE_DATABASE_URL` (`:67`).
4. **`apps/api/src/app.module.ts`** — pass the three environment values in the
   `SubmissionModule.forRoot({...})` call (`:117-126`).
5. **`apps/api/src/submission/submit-queue.service.ts`** — a sixth `@Inject`ed
   constructor parameter (`:66-77`; every parameter names its token, and
   `apps/api/AGENTS.md` explains why that is not optional); widen the local
   `BossClient` interface (`:42-43`) so `createQueue` takes optional options,
   `work` takes optional options, and **`updateQueue` exists**; then call
   `createQueue(name, { notify })` **and** `updateQueue(name, { notify })`
   (`:253`), pass `{ pollingIntervalSeconds, batchSize }` to `work` (`:255`),
   and set `useListenNotify` on the constructor (`:222`) **only when notify is
   true**.
6. **`apps/api/test/measurements/f37-support.ts`** — thread the drain
   configuration through `new SubmissionSubmitQueueService(...)` (`:666`).
7. **`apps/api/test/queue.start.test.ts:31`**
8. **`apps/api/test/d65.queue.test.ts:35`**
9. **`apps/api/test/submit.fallbacks.test.ts:329, 376, 524, 585`**
10. **`apps/api/test/submit.reconciler.test.ts:177`**
11. **`apps/api/test/app.boot.test.ts`** — the environment fixture literal gains
    the three inferred fields. No assertion changes.

For files 6–10, **pass an explicit object holding today's values at each call
site.** Do **not** give the constructor parameter a default. A default in the
constructor plus a default in the zod schema is two independently maintained
copies of one rule, and this project's scar list already records three times a
rule lived in two places and only one was repaired.

Plus the new measurement files under `apps/api/test/measurements/`, named
`f50*`, and the extraction of F49's reusable helpers described in Part B.

**Wiring controls, watched red, in a collected `.test.ts`.** F49's
`f49-wiring.test.ts` is the shape to copy. Feed distinctive values — polling
interval `1.5`, notify `true`, batch size `3` — and assert each reaches its
pg-boss call: the interval and batch size on `work`'s options, notify on
**both** `createQueue` and `updateQueue`. Break each deliberately, watch it go
red, restore it, and record every negative in the report. **B2.7's lesson
applies: it must be a `.test.ts` that vitest collects, not a script with a
`main()`, or it is not a guard.** And remember why the `updateQueue` assertion
is not enough on its own — the live control in Part A is what proves behaviour.

## Scope

**In:** the eleven files above, the F49 helper extraction, new `f50*`
measurement files, `REPORT-F50.md`, and `F50-results/f50-measurement.json`.

**Out, and a defect found in any of these is reported, not fixed:**
`packages/db/`, `apps/api/src/data/`, `packages/calc-engine/`, `deploy/`,
`.github/`, the export queue (`apps/api/src/export/queue.service.ts`), the
submission state machine, and `audit_log`.

**Deliberately not tested, with the reason:**

- **`localConcurrency`.** It spawns *N* concurrent workers whose callbacks pile
  up against the admission limiter (`submit-queue.service.ts:341`), where the
  surplus sits parked while pg-boss counts the jobs `active` and their expiry
  clock runs. That is a correctness hazard, not a tuning knob, and it deserves
  its own round. **This is not the reason `batchSize` was excluded in v1 — that
  exclusion was wrong and A5 now tests it.**
- **`burstWhenReadyExceeds`.** It reads a stats cache refreshed every 60 seconds
  (`attorney.js:531`), so it cannot react inside a burst lasting seconds.

**Do not loosen the gate.** `p95 < 2,000 ms` and `max < 3,000 ms` are fixed and
predate this round.

### The deployment surface, and an F49 gap this review found

Helm and Compose enumerate configuration explicitly, and **neither carries the
new variables** (`deploy/helm/tide/templates/configmap.yaml:7`,
`deploy/helm/tide/values.yaml:27`, `docker-compose.yml:135`). `deploy/` is out of
scope for a measurement round, so **F50's result is code-only**: say so in the
report, and say that applying the recommendation needs a deployment round.

While checking that, I found the same gap one round back: **F49's
`DATABASE_MAX_CONNECTIONS` is in neither the ConfigMap nor Compose** —
`SUBMIT_MAX_CONCURRENT_RECALCULATIONS` is in both, so the omission is visible in
a two-line diff nobody read. Record it in the report as a finding for the
deployment round. **Do not fix it here.**

## Machine

I checked this rather than asserting it, immediately before writing this
section: **nothing is listening on 5432, 8080, 8081, 9000 or 15432**,
`docker ps` is empty, and `git worktree list` shows only the primary checkout.
The machine is yours.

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
- **Whether the recommendation can be deployed.** Neither new variable has a
  ConfigMap or Compose surface; that is a deployment round.
- **Notify's behaviour across a rolling upgrade or a dropped listener
  connection**, both of which pg-boss documents as fallback-to-polling paths.
- **The export queue.** Out of scope by choice; D18 answers its timeout question
  differently.

## Changed from v1

All nine blockers and the advisory were checked on the source and all hold.

1. **`notify` on an existing queue.** `createQueue` is `ON CONFLICT DO NOTHING`
   (`plans.js:523`), so the option is discarded for every queue that already
   exists. Added `updateQueue` to the interface and the start path, and added a
   **live upgrade control** proving both directions against a real database —
   with an explicit statement that an argument assertion is insufficient, since
   that is exactly the test that would have passed while the behaviour was
   absent.
2. **Part A's fixtures could not produce the sequences they claimed.** The
   handler is now asynchronous rather than a busy loop that blocks the event
   loop sending the jobs; S1 witnesses an empty fetch entering sleep and then
   inserts four jobs atomically so exactly one NOTIFY fires; S2 enqueues job
   *n+1* 200 ms into handler *n*, separately per iteration.
3. **`batchSize` restored as arm A5.** v1 excluded it as "the same interaction"
   as `localConcurrency`; it is not. One fetch, one callback, our own sequential
   loop — it removes the inter-fetch sleep at today's idle polling cost. A5
   carries active-duration and expiry receipts for the hazard it does have.
4. **Selection made reproducible and widened.** The scalar is now the maximum S1
   gap with a stated tie-break; A4 runs unconditionally; every *viable* arm gets
   a product-path screening point before the sweep, so a synthetic winner is no
   longer the only arm the product path sees.
5. **The F49 reuse path.** Those four functions are not exported and `f49.ts`
   runs `main()` on import, so v1's instruction contradicted its own scope. The
   extraction is now authorised. `verifyF49Wave` also does **not** require a
   queued observation — that check is in `verifyFiveWayResults` — so an F50 wave
   validator requiring one per wave is now mandatory.
6. **Part C's instrument.** `installF49ClientQueryClock` has no counter and no
   client filter, so it cannot measure fetch frequency. Replaced with a filtered
   counter carrying its own negative control, and the measured connection delta
   separated from the arithmetic 30→31.
7. **The baseline control is structural**, not a ±15% latency band: defaults
   read back, exact 2/3 split, queued jobs completed, gaps reproducing the
   polling mechanism. p95 stays as a reported comparability warning.
8. **The boundary is eleven files, not seven.** Eight direct constructions of
   `SubmissionSubmitQueueService` live in five files; each gets an explicit
   current-default object rather than a constructor default, so one rule does
   not acquire a second copy.
9. **Verdict and report states.** Added `NOT_RUN` to every prediction, `NONE` to
   `F50_SELECTED_ARM`, separate Part A and Part B validity, and split the
   negative verdict into `NO_VIABLE_ARM_PASSED` and
   `SELECTED_ARM_DID_NOT_PASS`.
10. **Deployment surface (advisory).** Recorded that the result is code-only,
    and recorded the gap this review exposed one round back: F49's
    `DATABASE_MAX_CONNECTIONS` reached neither the ConfigMap nor Compose.
