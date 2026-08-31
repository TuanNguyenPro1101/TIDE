# BRIEF F49 — where a submit's cost goes, and how far one process can be pushed

**Version 1.**

Measurement round with one small product change, `apps/api` + `packages/shared`.
Target model: **terra**. Advances **B1.5**; it cannot finish it — see "What this
round cannot answer".

## Revision

This is **v1**, written against `28b58a4` on local `main`. The commit adding this
brief sits on top and adds only this document.

Fourteen commits on local `main` are **not yet pushed**, so CI has not run on
them. The last green CI is `9b69b85`, all four jobs, which includes F47 and F48.
Nothing this round touches changed after that.

## Why this round exists

F38–F46 moved the wall off the resolver and located it at **queue drain**: in
F37's C3, the ten synchronous submits sit at ~724 ms — three times inside the
2,000 ms budget — while all of the p95 and max come from the fifteen queued ones.
The drain rate is `SUBMIT_MAX_CONCURRENT_RECALCULATIONS = 2` on one process.

The arithmetic says more concurrency fixes it. **The arithmetic is not evidence,
and this round exists because two different mechanisms produce the same
arithmetic:**

- if a recalculation is **CPU-bound** in the Node process, raising in-process
  concurrency buys nothing — the event loop is one thread — and the answer is
  more replicas;
- if it is **waiting on PostgreSQL**, raising in-process concurrency helps until
  the pool or the server saturates.

Nothing measured so far separates those. The harness records wall-clock only.

## What the harness is — opened, not assumed

`apps/api/test/measurements/f37-support.ts` builds the real submit path in one
process: `provisionPgBoss` at `:621`, `runtimeDatabase = createDatabase(...)` at
`:622`, `new SubmitRecalculationLimiter(2)` at `:647`,
`SubmissionSubmitQueueService` at `:650` with `queue.start()` at `:651`, and
the coordinator at `:652`. There is no Nest and no HTTP, but the **queue, the
limiter and pg-boss are real**.

Three consequences the round must work with:

1. **The concurrency ceiling is hardcoded.** `:647` passes a literal `2`. It is
   not read from the environment, so the sweep needs the harness changed.
2. **The pool the application uses is `runtimeDatabase`** (`:622`), built by
   `createDatabase` with no `maxConnections`, so `packages/db/src/database.ts:34`
   gives it **10**. `ownerDatabase` builds fixtures and witnesses and is not the
   knob. Do not touch `apps/api/test/support/test-database.ts`.
3. **Replicas are unmeasurable here.** A replica is another process; this
   instrument has one. That branch is F50's, not this round's.

## The product change, and its exact boundary

`createDatabase` already takes `maxConnections`
(`packages/db/src/database.ts:27`), and the default of 10 is a **stated design
position**, not an oversight — the comment at `:23-26` says Kubernetes schedules
more replicas rather than bigger ones, and that `max` is per process while
Postgres counts processes. The founder authorised parameterising it on
2026-08-31; the default does not move.

**May change, and nothing else:**

- `packages/shared/src/index.ts` — add `DATABASE_MAX_CONNECTIONS`, coerced
  positive integer, **`.default(10)`**, beside
  `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` at `:93`.
- `apps/api/src/app.module.ts:66` — pass it into `createDatabase`.
- `apps/api/test/measurements/f37-support.ts:622` — let the harness pass it too,
  so the sweep can widen the pool.

**`packages/db/` is not touched.** The parameter is already there. Neither is
`statement_timeout`, and neither is pg-boss's own pool — pg-boss calls
`new pg.Pool(config)` without `max` (`pg-boss/dist/db.js:29`) and `pg-pool`
defaults to 10 (`pg-pool/index.js:89`), which is a real production fact but a
different round's change. **Report the number; do not change it.**

## Part A — where the cost goes

One submission, alone, on the C3 fixture. Record wall-clock and
`process.cpuUsage()` across it, and report the ratio
`(user + system CPU) ÷ wall`.

**Classification, fixed before any measurement is taken:**

| Ratio | Verdict |
|---|---|
| **> 0.6** | `CPU_BOUND` |
| **< 0.3** | `DATABASE_BOUND` |
| between | `MIXED` — both knobs must be tried |

**The instrument needs its own control, because instruments are where this
project has produced false findings three times.** Calibrate it against two
synthetic workloads in the harness — **not** on the product path:

- a pure-CPU loop with no database access — the instrument must report a ratio
  near 1;
- a `SELECT pg_sleep(...)` of comparable wall time — the instrument must report
  a ratio near 0.

Paste both numbers. If the calibration does not come out that way, **the
instrument is wrong and Part A's verdict is `INCONCLUSIVE`** — do not report a
classification from an instrument that failed its own control.

## Part B — how far one process goes

Run C3 unchanged — five waves of five, 25 submissions, the same terminal wait —
at `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` ∈ **{2, 3, 5, 8}**.

**At every point, set the runtime pool to at least twice the semaphore** (so 16
at 8). Without that, a recalculation holding more than one connection hits the
pool of 10 first and the measurement reports "concurrency does not help" having
never tested it. Record the pool size beside every point; a point whose pool was
not at least 2× is **not a measurement**, it is a note.

Record per point:

| Field | Why |
|---|---|
| C3 p95 and max | The committed gate |
| Split by path, synchronous against queued | F46 showed all of p95 comes from the queued path; if that share does not move, the knob is not the one we think |
| PostgreSQL active connections and wait events, sampled during the run | Separates "the server coped" from "the pool ran out" |
| Longest statement time | `statement_timeout` is 30 s; touching it is a failure, not a slow number |
| Process CPU ratio, as in Part A | Ties the sweep back to the classification |

**Fixed before measuring:**

- The gate is **`p95 < 2,000 ms` and `max < 3,000 ms`**, unchanged, taken from
  `f37.ts:590`. **Not loosened, and not restated in a report as anything else.**
- **The ceiling is the first point where p95 improves by less than 10% over the
  previous point, or where any timeout or database error appears.** Take the
  point **before** it.
- **A point counts only if all 25 submissions reach a terminal state.** A run
  with a stranded submission is a failure, not a slow number — and note that
  `submit-coordinator.service.ts:188` commits `PROCESSING` before `:197`
  enqueues, so a stranded row is exactly the B2.8 hazard showing itself. If that
  happens, say so; do not retry it away.

## Verdict — exhaustive, first matching row

```
F49_VERDICT=ENVELOPE_FOUND | GATE_UNREACHABLE_SINGLE_PROCESS | INSTRUMENT_FAILED | INCONCLUSIVE
```

| Verdict | When |
|---|---|
| `INSTRUMENT_FAILED` | Part A's calibration did not produce ~1 and ~0 |
| `ENVELOPE_FOUND` | Some swept point meets the gate with all 25 terminal, and the ceiling rule identifies it |
| `GATE_UNREACHABLE_SINGLE_PROCESS` | Calibration passed, every point measured cleanly, and **none** meets the gate |
| `INCONCLUSIVE` | Anything else — name the point you could not produce |

`GATE_UNREACHABLE_SINGLE_PROCESS` is a **useful** result, not a failure: it says
the answer is replicas or a cheaper recalculation, and it is what makes F50
worth running. **A round that measures a failure and reports it clearly is a
good round; one that is made to pass is not.**

## Report

`founder docs/REPORT-F49.md`, machine-readable block first:

```
F49_VERDICT=...
F49_BOTTLENECK=CPU_BOUND|DATABASE_BOUND|MIXED|UNKNOWN
F49_CALIBRATION_CPU_RATIO=<n>
F49_CALIBRATION_SLEEP_RATIO=<n>
F49_SWEEP_POINTS=<semaphore:pool:p95:max:allTerminal, one per point>
F49_CEILING_SEMAPHORE=<n>
F49_CEILING_RULE_TRIGGERED=DIMINISHING_RETURNS|DB_ERROR|NONE
F49_BEST_P95_MS=<n>
F49_BEST_MAX_MS=<n>
F49_GATE_MET=YES|NO
F49_DB_POOL_AT_BEST=<n>
F49_PGBOSS_POOL_UNCHANGED=YES
F49_STRANDED_SUBMISSIONS=<n>
F49_ARCH=arm64|x86_64
F49_SUITE=PASS|FAIL
```

`F49_ARCH` exists because **this machine is ARM64 and production is x86**. Every
millisecond in this report is a number *on this machine*; the report must say so
in those words, and must not claim the pilot gate is met. It produces a **shape
and a candidate envelope**, and B1.4 produces the number.

`F49_SUITE` is `pnpm lint && pnpm typecheck && pnpm -F api test` — the suite, not
a measurement's outcome.

Then: the calibration pair, the per-point table with pool sizes, the PostgreSQL
observations, the verdict row that decided, and **what you could not do.**

## Scope

**May change:** the three files named under "The product change"; new
measurement and instrumentation files under `apps/api/test/measurements/`;
`founder docs/REPORT-F49.md` and `founder docs/F49-results/`.

**May not change:** the budget in any recorded run; C3's waves, width or
terminal wait (`f37-support.ts:55-58`); `packages/db/`; `apps/api/src/data/`;
`apps/api/src/submission/` and `apps/api/src/export/` — including the B2.8
hazard, which stays reported and unfixed; pg-boss's pool; `deploy/`;
`.github/`; any migration; `AGENTS.md`; `CLAUDE.md`; anything under
`founder docs/F37-R2-results/`, which is a baseline this round must not write
into.

**A defect found in a danger zone is reported, not fixed.**

## Machine

Node `22.18.0` through `fnm`, in every shell including a background one:

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v   # must print v22.18.0
```

A PostgreSQL you can create databases in, started from **your worktree's own**
compose project — not the primary checkout, where `dispose.sh` refuses to run.
The founder's stack is down, so 5432 is free; a previous round used 15432.

**No k3d, no delivery run, no image build.** This round is one machine and one
harness.

**Budget for the wall-clock.** Four sweep points, each 25 submissions with a
180,000 ms per-submit terminal wait, plus Part A and the calibration. Plan for it
rather than truncating a wave — a truncated wave is not a measurement.

```bash
tools/agent/worktree.sh new f49-concurrency-envelope
# ... and before handing back:
tools/agent/dispose.sh
```

Then the two stray-worker checks in `AGENTS.md`: a `pnpm -F api dev` left running
becomes a second pg-boss worker and has cost this project three rounds. That
matters more than usual here — a stray worker would drain your queue and move
every number in this report.

## Rulings, not stalls

Decide and record, in the report, anything this brief does not settle:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

Stop and ask only for the **Ask first** list below, a danger zone, or a brief
that contradicts itself or `AGENTS.md`. A correct stop is still the protocol
working and its cost is mine — but a round parked on something you could have
ruled on costs the whole round.

## Ask first

Any change to `packages/db/`, `apps/api/src/data/`, a migration, or a
dependency. Any change to pg-boss's pool or to `statement_timeout`. Any change
to the gate's numbers. Any fourth file beyond the three named.

## What this round cannot answer

**Replicas.** One process is one process; F50 takes that, and it needs a cluster
or several processes. If Part A says `CPU_BOUND`, expect this round's sweep to be
flat and expect that to be the finding.

It also says nothing about x86 timing, about three to five templates — the
product has two, tracked as B4.10 — about PTSC's own hardware, or about the pilot
gate itself. And it does not measure the **production** connection count: a pod
runs the API pool plus **two** pg-boss instances, up to 30 connections, while
this harness runs one application pool plus one pg-boss. Report the arithmetic;
do not claim to have measured it.
