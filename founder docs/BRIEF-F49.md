# BRIEF F49 — what one queued recalculation costs, and whether admitting the burst inline meets the gate

**Version 2.** v1 (`b5e2b74`) was reviewed and returned `NO-GO`: six blockers and
two advisories, **all eight upheld after I checked each against the source**.
They were not detail faults. **v1's premise was wrong** — it called
`SUBMIT_MAX_CONCURRENT_RECALCULATIONS` the drain rate, and it is an admission
ceiling. The round is rebuilt around what the instrument can actually establish.

Measurement round with one small product change, `apps/api` + `packages/shared`.
Target model: **terra**. Advances **B1.5**.

## Revision

This is **v2**, written against `01f5136` on local `main`. **Twenty commits are
unpushed at the time of writing** — v1 said fourteen, and at v1's own commit the
count was ten; `git rev-list --count origin/main..main` is the command, and I did
not run it. v1 also said its commit added only the brief; `b5e2b74` added the
brief, the B1 plan and the review prompt.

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

## The decision I made, and why

The founder left this to me. **This round does not touch pg-boss's
`localConcurrency` or `batchSize`.**

Widening the worker is the only change that would raise the drain rate, and it
is tempting because it is one option object. It is refused here for two reasons,
and the first is the stronger:

1. **We do not yet know what one queued job costs or where the cost goes.**
   Choosing a concurrency before that is the same error v1 made one level up —
   picking the knob before the diagnosis. If a job is CPU-bound in a
   single-threaded process, more worker concurrency buys interleaving and no
   throughput.
2. `submit-queue.service.ts` is where **B2.8** lives — a load-shed submit can
   strand as `PROCESSING` when pg-boss is down. Raising concurrency in that file
   while a stranding hazard is open makes the hazard more likely to fire and
   harder to attribute.

So the drain knob stays closed and this round produces the number that decides
it. **If Part A shows the per-job cost, the required concurrency is arithmetic,
not a sweep.**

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

**Classification, fixed before any measurement:**

| Condition | Verdict |
|---|---|
| database time ≥ **0.6** × processor execution | `DATABASE_BOUND` |
| process CPU ≥ **0.6** × processor execution **and** database < 0.3 × it | `CPU_BOUND` |
| neither | `MIXED` — say which interval is largest |

**The instrument carries its own control, with numeric bands.** Calibrate
against two synthetic workloads in the harness, never on the product path:

- a pure-CPU loop of ~1,000 ms: the CPU share must be **≥ 0.9** and the measured
  database time **≤ 50 ms**;
- a `SELECT pg_sleep(1)`: the database share must be **≥ 0.9** and the CPU share
  **≤ 0.1**.

If either band is missed the verdict is `INSTRUMENT_FAILED` and **no
classification is reported**. An instrument that fails its own control does not
get to name a bottleneck.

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

## Part C — the arithmetic the sequential drain implies

No measurement. From Part A's per-job cost `c` and the observed queued count per
wave `q`, state what a sequential worker implies for wave completion (`q × c`
after the inline work), and what worker concurrency `k` would be needed to bring
a five-wide burst inside the gate. **Write it as a requirement for F50 to test,
labelled arithmetic, not as a result.** This is the number the closed drain knob
is waiting for.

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

Any point that could not be measured is `NOT_MEASURED` with its reason; a sweep
that errored at the first point reports `NONE` for the first two.

## Verdict — exhaustive, first matching row

```
F49_VERDICT=INSTRUMENT_FAILED | COST_ATTRIBUTED | NO_TESTED_ADMISSION_PASSED | INCONCLUSIVE
```

| Verdict | When |
|---|---|
| `INSTRUMENT_FAILED` | Part A's calibration missed either band |
| `COST_ATTRIBUTED` | Part A classified, and Part B produced at least one measured point that meets the gate |
| `NO_TESTED_ADMISSION_PASSED` | Part A classified, every point measured cleanly, and none meets the gate |
| `INCONCLUSIVE` | Anything else — name the point you could not produce |

`NO_TESTED_ADMISSION_PASSED` is deliberately **not** called "unreachable on one
process": this round tests three admission settings on one workload, and it
cannot speak for a worker that was never widened. **A round that measures a
failure and reports it precisely is a good round.**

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
