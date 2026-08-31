# BRIEF F49 — what one queued recalculation costs, and whether admitting the burst inline meets the gate

**Version 3.** v1 (`b5e2b74`) returned `NO-GO` with six blockers and two
advisories; v2 (`b981357`) returned `NO-GO` with four more, six of the original
eight marked fixed. **All twelve upheld after I checked each on the source.** Two
review rounds is this project's limit, so v3's corrections are inline and this
version ships.

Verifying v2's first blocker found the thing this whole line has been looking
for — see "The two-second poll" below. It is the strongest reason to run the
round, and it is now a **prediction registered before the measurement**.

Measurement round with one small product change, `apps/api` + `packages/shared`.
Target model: **terra**. Advances **B1.5**.

## Revision

This is **v3**, written against `b981357` on local `main`, which is v2's own
commit. `git rev-list --count origin/main..b981357` returns **22**; the commit
adding v3 makes it 23. v1 claimed fourteen without running that command and
claimed its commit held only the brief, when it held three documents — both
corrected in v2 and stated here so the correction survives.

The last green CI is `9b69b85`. Since then `main` gained the PDF number-format
fix (`163a7fa`) and the queue-drain corrections below. No file this round reads
changed except `founder docs`.

## What v1 got wrong, because the round has to start from the right model

`SUBMIT_MAX_CONCURRENT_RECALCULATIONS` is a **process-local admission ceiling
shared by the synchronous and queued paths** —
`apps/api/src/submission/submit-processing.service.ts:68` says so in the source.
It is not a drain rate. On the queue side:

- `boss.work(...)` is called **once, with no options**
  (`submit-queue.service.ts:255`);
- pg-boss defaults `localConcurrency` to **1**
  (`pg-boss/dist/attorney.js:298`);
- and the handler is a **sequential `for` loop that awaits each job**
  (`submit-queue.service.ts:339`).

**Queued jobs therefore drain one at a time.** The semaphore's second slot can
only ever hold an *inline* submit. Raising it admits more work inline; it does
**not** make the worker drain faster. v1's sweep would have measured admission
policy while reporting it as drain capacity.

Two consequences v1 also missed:

- **C3 would call the good outcome invalid.** `f37-verifier.ts:277` adds
  `INVALID_CONCURRENCY_NOT_EXERCISED` unless at least one observation in a wave
  really queued. At admission 5 all five run inline, so the wave is INVALID under
  F37's own guard — while v1 said "run C3 unchanged" and expected exactly that.
- **Admission 8 is untestable on this workload.** `f37.ts:546` runs one wave of
  five and waits for it, so nothing ever offers a sixth concurrent submission.

## The two-second poll — found while checking v2's review, and now a prediction

`boss.work(...)` takes the base polling interval, and pg-boss defaults
`pollingInterval` to **2,000 ms** (`pg-boss/dist/attorney.js:499-501`). The fast
path that would bypass it is NOTIFY, and it is active only when the **queue row**
opted in — `notify bool NOT NULL DEFAULT false` (`pg-boss/dist/plans.js:144`),
and `submit-queue.service.ts:253` calls `createQueue(SUBMIT_QUEUE_NAME)` with no
options. So **notify is off and the worker falls back to the two-second poll**;
after each job the loop delays the remainder of the interval
(`pg-boss/dist/worker.js:76-80`).

F46 measured the queued path at `1,966` → `3,963` → `6,260 ms`. Those are close
to one, two and three two-second polls. **That fit is a hypothesis, not a
finding** — it is also what a per-job cost near 2,000 ms would produce, which is
exactly why it has to be measured rather than argued.

**Registered before measuring, so Part A is a test and not a fishing trip:** I
predict the queued job's **queue wait** will be the largest of Part A's four
intervals, on the order of the polling interval, and that processor execution
will be a minority of the queued path's wall-clock. **If the queue wait comes
back small, this prediction is wrong and the report must say so plainly** — a
prediction that cannot be wrong is not one.

If it holds, the drain knob is neither replicas nor worker concurrency but a
configuration value, and F50 becomes a much smaller round.

## The decision I made, and why

The founder left this to me. **This round does not touch pg-boss's
`localConcurrency` or `batchSize`.**

Widening the worker is **not** the only change that would raise the drain rate —
the polling interval and the queue's notify flag are two others, and v2 said
otherwise. It is still refused here, for two reasons:

1. **We do not yet know what one queued job costs or where the cost goes.**
   Choosing a concurrency before that is the same error v1 made one level up —
   picking the knob before the diagnosis. If a job is CPU-bound in a
   single-threaded process, more worker concurrency buys interleaving and no
   throughput.
2. `submit-queue.service.ts` is where **B2.8** lives — a load-shed submit can
   strand as `PROCESSING` when pg-boss is down. **That is a scope boundary, not
   a causal claim**: v2 asserted that raising concurrency makes B2.8 likelier to
   fire and the review was right that the code does not establish it. The reason
   to leave the file alone is that an open hazard in it makes any change there
   harder to attribute, not that this change would trigger it.

So every drain knob stays closed and this round produces the numbers that decide
which one to reach for. A round that changes a setting before measuring the
interval it governs is guessing with extra steps.

## Part A — what one queued recalculation costs, and where

**Force a real queued job; do not hope for one.** A lone submission takes the
free limiter slot and runs **inline** (`submit-coordinator.service.ts:186`), so
v1's "one submission" would never have measured the queued path. Use the
existing start barrier with **two** participants at admission **1**: one goes
inline, one queues. Witness it the way `f37-verifier.ts:272-277` does —
`path === 'queued'`, `responseState === 'PROCESSING'`, `job.exists`.

**Measure four intervals for that queued job, not one ratio:**

| Interval | From → to |
|---|---|
| queue wait | enqueue accepted → the worker's handler receives the job |
| limiter wait | handler entered → `limiter.acquire()` resolves |
| processor execution | `processor.process()` entry → exit |
| database time | summed duration of the round trips inside that execution |

Report each in milliseconds and as a share of processor execution. Report process
CPU beside them, and **label a low CPU share `UNATTRIBUTED_NON_CPU`, never
`DATABASE_BOUND`** — `process.cpuUsage()` covers the whole process, so timers,
polling and the queue's own work all land in the denominator. Only the database
interval may support a `DATABASE_BOUND` reading, and only if it dominates.

**Classification, fixed before any measurement. Note what the database interval
is and is not:** it is *client-observed elapsed time around an awaited driver
call*, so it includes the time Node takes to resume and process the response. A
fast query outstanding while a long CPU callback blocks the loop shows up as a
long database call. It is therefore never on its own evidence about PostgreSQL.

| Condition | Verdict |
|---|---|
| database elapsed ≥ **0.6** × processor execution **and** CPU < **0.3** × it | `DATABASE_BOUND` |
| database elapsed ≥ **0.6** × processor execution **and** CPU ≥ **0.3** × it | `DB_CALL_ELAPSED_DOMINANT` — the calls are long, the cause is not established |
| process CPU ≥ **0.6** × processor execution **and** database < **0.3** × it | `CPU_BOUND` |
| neither | `MIXED` — say which interval is largest |

**High CPU and high call duration together are never reported as database-bound.**
That combination is the counterexample the second review raised, and it is the
one an event-loop stall produces.

**Every channel carries its own control, with numeric bands.** Two controls
calibrate scale; two more calibrate the clocks the round invents. **v2 had only
the first pair, and an instrument reporting a flat zero for queue wait and
limiter wait would have passed both and still published four intervals.**

| Control | Band |
|---|---|
| a pure-CPU loop of ~1,000 ms | CPU share **≥ 0.9**, database elapsed **≤ 50 ms** |
| `SELECT pg_sleep(1)` | database share **≥ 0.9**, CPU share **≤ 0.1** |
| **overlap**: a `pg_sleep(1)` outstanding while a ~1,000 ms CPU loop runs | both shares high; the verdict must be `DB_CALL_ELAPSED_DOMINANT`, **not** `DATABASE_BOUND` |
| **queue wait**: enqueue, then hold the worker off for a known delay | measured queue wait within **±20%** of that delay, and **> 0** |
| **limiter wait**: occupy the admission ceiling for a known delay, then release | measured limiter wait within **±20%** of that delay, and **> 0** |

**Watch the last two fail**: zero out each channel in turn and show its control
going red. A channel that reads zero under every condition is not a measurement,
and a queued-job existence witness proves routing, not clocks.

If any band is missed the verdict is `INSTRUMENT_FAILED` and **no classification
is reported**. An instrument that fails its own control does not get to name a
bottleneck.

## Part B — does admitting the whole burst inline meet the gate

This is an **admission-policy sweep for a fixed five-wide burst**. It is not a
drain measurement and the report must not call it one.

Run C3's workload — five waves of five, the same barrier, the same terminal wait
— at `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` ∈ **{2, 3, 5}**. **Not 8**: the
workload never offers a sixth concurrent submission, so a plateau at 8 would mean
nothing.

**An F49-specific validator is explicitly authorised**, because F37's rejects the
outcome this round is looking for. It keeps everything except the queued-job
requirement: the five-way barrier proven, five distinct submissions, unique
idempotency keys, every submission reaching `SUBMITTED`, no unfinished
observation. `f37-verifier.ts` itself **is not modified** — F37's guard stays as
it is for F37's experiment.

**Hold the pool at one adequate size for the whole sweep** rather than moving it
per point: changing two settings and attributing the result to one is how a sweep
lies. Pick a size that is at least twice the largest admission (so ≥ 10, and
state the value once).

Record per point:

| Field | Why |
|---|---|
| p95 and max of durable terminal time | The committed gate |
| Count inline against queued, per wave | This is the quantity the knob actually moves |
| `pool.totalCount`, `idleCount`, **`waitingCount`** sampled during the run | A request waiting for a pool connection has **not reached PostgreSQL**, so `pg_stat_activity` cannot see it — `waitingCount` (`pg-pool/index.js:501`) is the only place a client-side backlog is visible |
| PostgreSQL active connections and wait events | The server side, which is a different question from the pool |
| Longest statement time | `statement_timeout` is 30 s; touching it is a failure, not a slow number |

**Fixed before measuring:**

- The gate is **`p95 < 2,000 ms` and `max < 3,000 ms`**, from `f37.ts:590`.
  **Unchanged, and not restated in a report as anything else.**
- **Statistics state: `five-tables-plus-edge-analysed`, one state, for every
  point.** `createF37Fixture` requires one (`f37-support.ts:604`) and v1 never
  chose; the analysed state is the one B2 was landed to survive and the one an
  ordinary reorg produces. Running both would double the cost and answer a
  question this round is not asking.
- **A point counts only if all 25 submissions reach a terminal state.** A run
  with a stranded submission is a failure, not a slow number — and it is B2.8
  showing itself. Say so; do not retry it away.

## Part C — service demand, dispatch gaps, and candidate knobs

No new measurement; two things to write down and one to stop short of.

**Define `c` as processor service time** — Part A's `processor.process()`
interval, and nothing else. It must not include queue wait, or the first job's
polling phase would be folded into a per-job constant and every later job
inherits it.

**`q × c` is idealised service demand, not a predicted completion.** With `q`
the queued count per wave, `q × c` is what the work would take on a worker that
never waited. The real sequence adds a **dispatch gap** before each job — the
poll — and queued work can start as soon as **one** admission slot frees, not
after all inline work ends. So:

- **Record the actual dispatch gaps** from Part B's waves: handler entry of job
  *n* minus completion of job *n−1*. That series, beside `c`, is the useful
  output.
- State candidate worker concurrencies `k`, and candidate polling intervals,
  **as hypotheses for F50 to test**. Do not write "the required concurrency is
  `k`", and do not publish a predicted p95. v2 did the first and the review was
  right that the arithmetic does not support it.

Whichever knob the numbers point at, F50 tests it against witnessed worker
overlap and a fixed admission ceiling, with the handoff, retry and idempotency
protections intact — a larger option value on its own is not the experiment.

## Reporting the sweep — three separate quantities, each tied to a named point

v1 had a single "ceiling" rule that could discard a passing configuration: on a
sweep of 2 → 2,100 ms, 3 → 1,950 ms, 5 → 1,800 ms, the improvement at 3 is 7.14%,
so the rule selected 2 — which fails the gate — while 3 and 5 pass. Replaced by
three quantities that cannot disagree:

- **`F49_LOWEST_PASSING`** — the smallest admission whose point meets the gate,
  or `NONE`.
- **`F49_BEST_POINT`** — the admission with the lowest p95; its p95 and max are
  reported **from that same point**, never picked independently.
- **`F49_DIMINISHING_AT`** — the first admission whose p95 improves by less than
  10% over the previous, or `NONE_OBSERVED` if improvement continued through the
  last point.

**An error at one point does not end the sweep.** Run every planned admission;
a point that errors is recorded and the next one still runs, because the points
are independent configurations and a gap in the middle is information.

Every quantity is derived from **valid points only** — a point is valid when all
25 submissions reached a terminal state and the F49 validator accepted every
wave:

- `F49_LOWEST_PASSING` and `F49_BEST_POINT` consider valid points only, and are
  `NONE` when no valid point exists.
- `F49_DIMINISHING_AT` needs **adjacent valid points**. If the neighbour is
  invalid — 2 valid, 3 errored, 5 valid — it is **`NOT_DETERMINABLE`**, never
  `NONE_OBSERVED` and never a silent comparison of 5 against 2. `NONE_OBSERVED`
  means improvement continued across every adjacent valid pair through the last
  one.
- Each point is `VALID`, `FAILED_<reason>` for one that ran and did not qualify,
  or `NOT_ATTEMPTED` for one never run. These are three different things and the
  report keeps them apart.

## Verdict — exhaustive, first matching row

```
F49_VERDICT=INSTRUMENT_FAILED | COST_ATTRIBUTED | NO_TESTED_ADMISSION_PASSED | INCONCLUSIVE
```

| Verdict | When |
|---|---|
| `INSTRUMENT_FAILED` | Any calibration control missed its band, including the two clock controls |
| `COST_ATTRIBUTED` | Part A classified, and Part B produced at least one **valid** point that meets the gate. It says nothing about the other points — read `F49_POINTS` for those |
| `NO_TESTED_ADMISSION_PASSED` | Part A classified, **at least one point was valid**, and no valid point meets the gate |
| `INCONCLUSIVE` | Anything else — name the point you could not produce |

`NO_TESTED_ADMISSION_PASSED` is deliberately **not** called "unreachable on one
process": this round tests three admission settings on one workload, and it
cannot speak for a worker that was never widened. **A round that measures a
failure and reports it precisely is a good round.**

## Report

`founder docs/REPORT-F49.md`, machine-readable block first. **v2 shipped without
this section — the report contract was lost in the rebuild, and a round with no
named fields writes whatever it likes.**

```
F49_VERDICT=INSTRUMENT_FAILED|COST_ATTRIBUTED|NO_TESTED_ADMISSION_PASSED|INCONCLUSIVE
F49_BOTTLENECK=DATABASE_BOUND|DB_CALL_ELAPSED_DOMINANT|CPU_BOUND|MIXED|UNKNOWN
F49_QUEUE_WAIT_MS=<n>
F49_LIMITER_WAIT_MS=<n>
F49_PROCESSOR_MS=<n>
F49_DB_ELAPSED_MS=<n>
F49_CPU_MS=<n>
F49_POLL_PREDICTION=HELD|REFUTED
F49_CAL_CPU=<ratio>
F49_CAL_SLEEP=<ratio>
F49_CAL_OVERLAP=<verdict it produced>
F49_CAL_QUEUE_WAIT=<measured>/<injected>
F49_CAL_LIMITER_WAIT=<measured>/<injected>
F49_CAL_ZEROED_QUEUE_RED=YES|NO
F49_CAL_ZEROED_LIMITER_RED=YES|NO
F49_POINTS=<admission:VALID|FAILED_reason|NOT_ATTEMPTED:p95:max:inline/queued, one per point>
F49_POOL_SIZE=<n held for the whole sweep>
F49_POOL_WAITING_PEAK=<n>
F49_LOWEST_PASSING=<admission>|NONE
F49_BEST_POINT=<admission>
F49_BEST_P95_MS=<n from that point>
F49_BEST_MAX_MS=<n from that point>
F49_DIMINISHING_AT=<admission>|NONE_OBSERVED|NOT_DETERMINABLE
F49_DISPATCH_GAPS_MS=<series>
F49_SERVICE_DEMAND_MS=<q × c, idealised>
F49_STRANDED_SUBMISSIONS=<n>
F49_WIRING_CONTROL_RED=YES|NO
F49_STATS_STATE=five-tables-plus-edge-analysed
F49_ARCH=arm64|x86_64
F49_SUITE=PASS|FAIL
```

`F49_POLL_PREDICTION` is `REFUTED` whenever the queue wait is **not** the largest
of Part A's four intervals. Recording a refuted prediction is the point of having
made it.

`F49_BEST_P95_MS` and `F49_BEST_MAX_MS` come from `F49_BEST_POINT` and from no
other point. `F49_SUITE` is `pnpm lint && pnpm typecheck && pnpm -F api test` —
the suite, not a measurement's outcome.

Then: the five calibration results with their bands; the four intervals with
their shares; the per-point table; the dispatch-gap series; the candidate knobs
as hypotheses; the verdict row that decided; and **what you could not do.**

Every millisecond is a number **on an ARM64 laptop**. Say so in those words.

## The product change, and its exact boundary

`createDatabase` already takes `maxConnections` (`packages/db/src/database.ts:27`)
and the default of 10 is a **stated design position** — the comment at `:23-26`
says Kubernetes schedules more replicas rather than bigger ones. The founder
authorised parameterising it on 2026-08-31; the default does not move.

**May change, and nothing else:**

- `packages/shared/src/index.ts` — `DATABASE_MAX_CONNECTIONS`, coerced positive
  integer, **`.default(10)`**, beside `SUBMIT_MAX_CONCURRENT_RECALCULATIONS`
  at `:93`.
- `apps/api/src/app.module.ts:66` — pass it into `createDatabase`.
- `apps/api/test/measurements/f37-support.ts:622` — the harness's
  `runtimeDatabase`, so the sweep can hold a wider pool.
- `apps/api/test/app.boot.test.ts` — **fixture only.** A `.default()` field is
  **required in the inferred output type** (`ApiEnvironment` is
  `z.infer<typeof apiEnvironmentSchema>`, `packages/shared/src/index.ts:155`),
  and that test builds the environment as a literal, so `pnpm typecheck` breaks
  without it. v1 forbade this file and would have made itself unimplementable.
  Add the field; change no assertion.

**A negative control for the wiring, because a passing sweep proves nothing about
the product if only the harness honours the setting:** set
`DATABASE_MAX_CONNECTIONS` to a distinctive non-default value and show it reaching
**both** the harness's pool and an `AppModule.forEnvironment` database. A test
that fails when either ignores the variable is the deliverable; watch it fail.

**`packages/db/` is not touched** — the parameter is already there. Neither is
`statement_timeout`, nor pg-boss's pool (`new pg.Pool(config)` with no `max`,
`pg-boss/dist/db.js:29`, `pg-pool` default 10). **Report the production count —
one API pool plus two pg-boss instances is up to 30 connections per pod — and
change none of it.**

## Scope

**May change:** the four files above; new measurement and instrumentation files
under `apps/api/test/measurements/`; `founder docs/REPORT-F49.md` and
`founder docs/F49-results/`.

**May not change:** the gate's numbers in any recorded run; `f37-verifier.ts`;
C3's waves, width or terminal wait (`f37-support.ts:55-58`); `packages/db/`;
`apps/api/src/data/`; `apps/api/src/submission/` and `apps/api/src/export/` —
including B2.8 and pg-boss's worker options; `deploy/`; `.github/`; any
migration; `AGENTS.md`; `CLAUDE.md`; anything under `founder docs/F37-R2-results/`.

**A defect found in a danger zone is reported, not fixed.**

## Machine

Node `22.18.0` through `fnm`, in every shell including a background one:

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v   # must print v22.18.0
```

A PostgreSQL you can create databases in, from **your worktree's own** compose
project — not the primary checkout, where `dispose.sh` refuses to run. The
founder's stack is down; a previous round used 15432. **A Docker socket is
needed only for that PostgreSQL**; there is no image build, no k3d and no
delivery run in this round. If you have no socket at all, say so and stop —
that is a blocked acceptance and it is my debt, not yours.

**Budget for the wall-clock.** Three sweep points, each 25 submissions with a
180,000 ms per-submit terminal wait, plus Part A and its calibration. A truncated
wave is not a measurement.

```bash
tools/agent/worktree.sh new f49-admission-and-cost
# ... and before handing back:
tools/agent/dispose.sh
```

Then the two stray-worker checks in `AGENTS.md`. That matters more than usual
here: a stray worker is a **second queue consumer**, and it would move every
number in this report.

## Rulings, not stalls

Decide and record, in the report:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`. Anything this
brief leaves open — the exact instrumentation seam, how you sample the pool, the
CPU-unit conversion — is yours to settle.

Stop and ask only for the **Ask first** list, a danger zone, or a brief that
contradicts itself or `AGENTS.md`. A correct stop is the protocol working and its
cost is mine; a round parked on something you could have ruled on costs the round.

## Ask first

`packages/db/`, `apps/api/src/data/`, a migration, or a dependency. **pg-boss's
`localConcurrency`, `batchSize` or any worker option** — that is the drain knob
and it is deliberately closed until this round produces its number.
`statement_timeout`. The gate's numbers. `f37-verifier.ts`. Any fifth file.

## What this round cannot answer

**Replicas, and the drain rate itself.** One process has one sequential worker;
widening it is refused here on purpose and belongs to F50 with Part C's
arithmetic in hand.

Every millisecond is a number **on an ARM64 laptop**, and production is x86 — the
report must say so in those words and must not claim the pilot gate is met.
It says nothing about three to five templates (the product has two, B4.10), about
PTSC's hardware, or about the production connection count, which it reports as
arithmetic and does not measure.

## Changed from v2

Four upheld blockers from the second review, plus what checking the first of them
turned up.

- **The two-second poll.** Checking v2's Part C blocker found pg-boss's default
  `pollingInterval` of 2,000 ms and `notify` defaulting to false on the queue
  row, with `createQueue` called bare. That plausibly explains F46's queued
  ladder better than any per-job cost, so it is now a **prediction registered
  before the measurement**, refutable, with a field of its own.
- **Part C no longer prescribes a required concurrency.** `c` is defined as
  processor service time, `q × c` is labelled idealised service demand, actual
  dispatch gaps are recorded, and candidate knobs are hypotheses for F50. v2's
  arithmetic ignored the dispatch gap entirely and could not have predicted a
  completion.
- **A long database call is not a PostgreSQL finding.** The interval is
  client-observed elapsed time around an awaited driver call, so an event-loop
  stall inflates it. High CPU with high call duration now reports
  `DB_CALL_ELAPSED_DOMINANT`, never `DATABASE_BOUND`, and an overlap control
  proves the instrument makes that distinction.
- **All four channels are calibrated, and two of them watched to fail.** v2
  calibrated CPU and SQL scale only, so an instrument reading a flat zero for
  queue wait and limiter wait would have passed and still published four
  intervals.
- **An interrupted sweep has defined outcomes.** Points continue after an error;
  every quantity derives from valid points only; a missing adjacent comparison is
  `NOT_DETERMINABLE`; and `VALID`, `FAILED_<reason>` and `NOT_ATTEMPTED` are kept
  apart. `COST_ATTRIBUTED` no longer implies a clean sweep.
- **The report contract is back.** v2 lost the machine-readable block in the
  rebuild, which the second review did not flag and I should have caught.
- **The B2.8 causal claim is withdrawn.** The scope boundary stands — an open
  hazard in that file makes any change there hard to attribute — but v2 asserted
  that raising concurrency would make the hazard likelier, and the code does not
  establish that. v2's "widening the worker is the only change that would raise
  the drain rate" is also wrong: the polling interval and the notify flag are two
  others.

## Changed from v1

Every item is an upheld review blocker, checked on the source before acceptance.

- **The premise.** v1 called the semaphore the drain rate. It is an admission
  ceiling; the queue has one worker with a sequential handler. The round is
  rebuilt around that, and the wrong model was corrected in the five documents it
  had already reached.
- **Part A measures four intervals, not one ratio**, and forces a **witnessed
  queued** job — v1's lone submission would have run inline, and
  `process.cpuUsage()` is process-wide, so 100 ms of CPU behind 900 ms of timer
  would have been reported as `DATABASE_BOUND`. Low CPU is now
  `UNATTRIBUTED_NON_CPU`, and the calibration has numeric bands.
- **The sweep is named for what it is** — admission policy for a fixed five-wide
  burst — drops the untestable 8, and gets an explicitly authorised F49-only
  validator, because F37's own guard calls an all-inline wave
  `INVALID_CONCURRENCY_NOT_EXERCISED`.
- **The pool is observed client-side.** v1 claimed `pg_stat_activity` separates
  server capacity from pool exhaustion; a request waiting on the pool never
  reaches PostgreSQL. `waitingCount` is now required, the pool is held at one
  size for the whole sweep, and a negative control proves the setting reaches the
  **application**, not only the harness.
- **The ceiling rule is gone.** It could select a failing configuration while
  passing ones existed. Three defined quantities replace it, each tied to a named
  point, with censored cases spelled out.
- **`app.boot.test.ts` is in scope.** A defaulted field is required in the output
  type, so v1's three-file limit made itself unimplementable.
- **The statistics state is chosen** — `five-tables-plus-edge-analysed` — where
  v1 left a required fixture argument unspecified.
- **The revision paragraph is checked**, with the command that checks it. v1 was
  wrong about the commit count and about what its own commit contained.
