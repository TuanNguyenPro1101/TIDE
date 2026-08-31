F49_VERDICT=COST_ATTRIBUTED
F49_BOTTLENECK=MIXED
F49_QUEUE_WAIT_MS=1852.734
F49_LIMITER_WAIT_MS=0.139
F49_PROCESSOR_MS=835.905
F49_DB_ELAPSED_MS=192.620
F49_CPU_MS=99.692
F49_POLL_PREDICTION=HELD
F49_CAL_CPU=1.002
F49_CAL_SLEEP=0.999
F49_CAL_OVERLAP=DB_CALL_ELAPSED_DOMINANT
F49_CAL_QUEUE_WAIT=252.266/250
F49_CAL_LIMITER_WAIT=252.782/250
F49_CAL_ZEROED_QUEUE_RED=YES
F49_CAL_ZEROED_LIMITER_RED=YES
F49_POINTS=2:FAILED_GATE:6060.793:6751.643:10/15,3:FAILED_GATE:4003.913:4781.160:15/10,5:VALID:882.699:883.696:25/0
F49_POOL_SIZE=10
F49_POOL_WAITING_PEAK=0
F49_LOWEST_PASSING=5
F49_BEST_POINT=5
F49_BEST_P95_MS=882.699
F49_BEST_MAX_MS=883.696
F49_DIMINISHING_AT=NONE_OBSERVED
F49_DISPATCH_GAPS_MS=1179.110,1172.692,1184.542,1182.955,1175.893,1205.881,1162.367,1181.990,1186.996,1185.042,1214.946,1182.982,1208.161,1191.897,1172.427,1180.351,1176.362,1178.383,1192.893,1193.027,1188.919,1178.354,1193.736
F49_SERVICE_DEMAND_MS=3x835.905=2507.715;2x835.905=1671.810
F49_STRANDED_SUBMISSIONS=0
F49_WIRING_CONTROL_RED=YES
F49_STATS_STATE=five-tables-plus-edge-analysed
F49_ARCH=arm64
F49_SUITE=PASS

# F49 report — admission and recalculation cost

## Conditions and preflight

The brief is internally consistent as Version 3: its header, `Revision`,
`Changed from v1`, and `Changed from v2` all agree. Commit subjects were not
used for that identity check. At the start,
`git diff b981357..HEAD -- apps packages deploy` was empty, so product source
had not moved into the round.

The document's historical receipt says `git rev-list --count
origin/main..b981357` returns 22; the command on this checkout returned 21.
That is an external receipt discrepancy, not an internal version disagreement;
the run did not use commit subjects to resolve it.

The worktree used Node `v22.18.0` and only its Compose PostgreSQL at
`127.0.0.1:15432`. The founder's stack was not stopped. The pre-edit baseline,
run before changing a line, was:

- `pnpm lint`: PASS
- `pnpm typecheck`: PASS
- `DATABASE_URL=postgresql://tide:tide_dev_password@127.0.0.1:15432/tide pnpm -F api test`:
  PASS, 62 files and 308 tests.

The baseline ran with the repository's existing pool default of 10. No file
under `packages/db/`, `apps/api/src/data/`, `apps/api/src/submission/`,
`apps/api/src/export/`, `deploy/`, or `.github/` was changed.

## Changes

The four-file product boundary is exactly the one in the brief:

- `packages/shared/src/index.ts` adds positive integer
  `DATABASE_MAX_CONNECTIONS` with default 10.
- `apps/api/src/app.module.ts` passes that value to the existing
  `createDatabase` factory.
- `apps/api/test/measurements/f37-support.ts` threads the pool ceiling through
  the F37 runtime fixture and exposes a measurement-local runtime factory;
  existing two-argument callers retain their defaults. Its second optional
  argument only selects the F49 admission ceiling.
- `apps/api/test/app.boot.test.ts` adds the inferred environment field to its
  fixture literal and changes no assertion.

The new measurement and validator files are under
`apps/api/test/measurements/`. The measurement uses the existing F37 fixture,
the existing C3 five-wave workload, and the fixed statistics state
`five-tables-plus-edge-analysed`. It does not change pg-boss `localConcurrency`,
`batchSize`, polling, notify, or any other worker option.

The raw final artifact is
`founder docs/F49-results/f49-measurement.json`. It contains the full
observations, job witnesses, pool samples, PostgreSQL wait-event samples, and
the exact per-wave results behind this report.

## Part A — one witnessed queued recalculation

The fixture used the two-participant start barrier at admission 1. One request
took the synchronous path; the other returned `PROCESSING` with a job present
in pg-boss. The queued job was `created` at response time, later reached
`completed`, and its submission reached `SUBMITTED` with no failure code. The
witness therefore proves the queued path actually ran.

| Interval | Milliseconds | Share of processor execution |
|---|---:|---:|
| Queue wait | 1852.734 | 221.64% |
| Limiter wait | 0.139 | 0.02% |
| Processor execution | 835.905 | 100.00% |
| Database elapsed | 192.620 | 23.04% |
| Process CPU | 99.692 | 11.93% |

The database value is summed client-observed elapsed time around awaited
`pg.Client.query` calls inside the processor execution. It includes time for
Node to resume and process a response; it is not PostgreSQL-only time. The
queue wait is the largest interval and is 147.266 ms below the 2,000 ms poll
prediction's order of magnitude. The prediction is therefore `HELD`.

The fixed classification is `MIXED`: database elapsed is below 0.6 of
processor execution and process CPU is below 0.6. The largest interval is
queue wait. No `DATABASE_BOUND` claim is made.

## Calibration controls — bands and watched red cases

| Control | Observed | Fixed band | Result |
|---|---:|---:|---|
| Pure CPU loop | CPU share 1.002; database 0 ms | CPU >= 0.9; DB <= 50 ms | PASS |
| `SELECT pg_sleep(1)` | DB share 0.999; CPU share 0.005 | DB >= 0.9; CPU <= 0.1 | PASS |
| Overlap | DB share 0.968; CPU share 1.001 | Both high; `DB_CALL_ELAPSED_DOMINANT` | PASS |
| Queue wait | 252.266 / 250 ms | Within +/-20% and >0 | PASS |
| Limiter wait | 252.782 / 250 ms | Within +/-20% and >0 | PASS |

The queue clock control was a measurement-local FIFO: it enqueued a deferred
handler, held the worker for the injected delay, and then released that
handler. The limiter control occupied a real `SubmitRecalculationLimiter(1)`
slot and released it after the same known delay.

Both required clock negatives were watched red and restored. For the queue
control, zeroing the measured channel produced `0 / 250` and failed the
positive-within-band assertion. For the limiter control, the same deliberate
zero produced `0 / 250` and failed. The normal values above were then rerun in
the final artifact. No calibration gate or result was changed to obtain a
positive verdict.

## Part B — fixed five-wide admission sweep

Every point used pool max 10, held constant for the whole sweep. Every point
ran five waves of five; every wave passed the F49-specific validator, every
submission reached a terminal state, and stranded submissions were zero.
`FAILED_GATE` below means the workload and equality/terminal checks were valid
but the fixed p95/max gate was missed.

| Admission | Inline / queued per wave | Point result | p95 ms | Max ms | Pool waiting peak | Pool total range | Server active peak |
|---:|---|---|---:|---:|---:|---|---:|
| 2 | 2 / 3 | `FAILED_GATE` | 6060.793 | 6751.643 | 0 | 1..5 | 3 |
| 3 | 3 / 2 | `FAILED_GATE` | 4003.913 | 4781.160 | 0 | 1..5 | 4 |
| 5 | 5 / 0 | `VALID` | 882.699 | 883.696 | 0 | 1..5 | 5 |

The five-wave inline/queued counts are respectively `2/3` for all five waves
at admission 2, `3/2` for all five at admission 3, and `5/0` for all five at
admission 5. The pool `waitingCount` peak was zero at every point; the observed
server wait keys were client reads and normal idle/no-wait samples, with WAL
sync appearing in the admission-2/3 samples. No point had a stranded
submission.

The first matching verdict row is `COST_ATTRIBUTED`: Part A classified, and
admission 5 is a valid point meeting the unchanged gate `p95 < 2000 ms` and
`max < 3000 ms`. `F49_LOWEST_PASSING=5` and the same point is the best point.
The p95 improvement from 2 to 3 and from 3 to 5 both exceeded 10%, so no
diminishing point was observed across the adjacent valid points.

## Part C — service demand and dispatch gaps

`c` is Part A processor execution, `835.905 ms`, and excludes queue wait. The
idealised service demand is `3 x c = 2507.715 ms` for each queued admission-2
wave and `2 x c = 1671.810 ms` for each queued admission-3 wave. Admission 5
has no queued work. These are service-demand arithmetic, not predicted p95 or
completion times.

The actual dispatch-gap series, in milliseconds, is:

```text
1179.110, 1172.692, 1184.542, 1182.955, 1175.893, 1205.881,
1162.367, 1181.990, 1186.996, 1185.042, 1214.946, 1182.982,
1208.161, 1191.897, 1172.427, 1180.351, 1176.362, 1178.383,
1192.893, 1193.027, 1188.919, 1178.354, 1193.736
```

These are absolute-clock `handler entry of job n - processor exit of job
n-1` values from the queued observations. They are not evidence that a worker
option has been changed.

Hypotheses for F50, not conclusions from F49, are to test worker concurrencies
`k` in `{1, 2, 3, 5}` and polling intervals around the observed cadence, for
example `{500, 1000, 2000}` ms, while holding the admission ceiling fixed and
proving worker overlap, handoff, retry, and idempotency. F49 does not select a
required `k` or polling value.

## Wiring control

The distinctive schema input `DATABASE_MAX_CONNECTIONS='17'` parsed to number
17. The wiring test observed `maxConnections: 17` in both the F37 harness
runtime factory call and the `AppModule.forEnvironment` database factory call.

Two deliberate negatives were watched red and restored:

1. Removing the app-module `maxConnections` property left the harness call
   correct but failed the app-pool expectation.
2. Removing the harness `maxConnections` property left the app-module call
   correct but failed the harness-pool expectation.

The focused collected wiring and validator tests passed after restoration.
The production arithmetic remains one API pool plus two pg-boss instances, up
to 30 connections per pod; F49 did not change or measure that deployment
configuration.

## Rulings

Ruling: observe the existing `pg.Client.query` driver seam — the product's
Kysely transaction path awaits that call, while the root Kysely executor does
not see transaction queries — because the interval must include every awaited
driver round trip in `processor.process()`; the cost if I am wrong is a
dependency-internal test hook that can break on a `pg` upgrade and is not
production observability.

Ruling: observe the existing application pool by recording each pool on
`pg.Pool.prototype.connect`, then sample its public `totalCount`, `idleCount`,
`waitingCount`, and configured max every 25 ms — because a pool waiter never
reaches PostgreSQL and `pg_stat_activity` cannot show it; the cost if I am
wrong is that a short-lived client backlog between samples could be missed.
No second pool was constructed.

Ruling: convert `process.cpuUsage()` microseconds to milliseconds by dividing by
1,000 — because Node reports user plus system CPU in microseconds and the brief
requires process CPU, not a ratio invented from wall time; the cost if I am
wrong is a unit error in every CPU share. The overlap control uses a
measurement-local worker thread so the 1,000 ms CPU loop and the awaited 1 s
driver call overlap while retaining process-wide CPU accounting.

Ruling: take queue acceptance after the real enqueue promise resolves, handler
entry at the decorated processor call, limiter entry at `acquire()` invocation,
and processor entry immediately after the limiter resolves — because those
are the closest measurement-local boundaries to the brief's transitions; the
cost if I am wrong is a small queue-side scheduling boundary included in the
corresponding interval.

Ruling: keep `DATABASE_MAX_CONNECTIONS` defaulted to 10 and do not touch any
pg-boss drain setting — because F49 measures admission and cost before F50
chooses a knob; the cost if I am wrong is that the next round must retest a
different option rather than treating this result as one.

## Invalid preliminary attempts and final checks

The first instrumented attempt was not used: its pool observer dropped the
callback overload of `pg.Pool.connect`, which made setup hang. The exact
temporary database was removed. A second attempt was also not used: a root
Kysely executor hook missed transaction driver calls and the same-thread overlap
control missed its fixed band. Both issues were corrected before the final
artifact. The final measurement process exited cleanly and left no temporary
database.

The first non-elevated final-suite invocation was blocked by the sandbox with
`connect EPERM 127.0.0.1:15432`; it was not treated as a test result. The exact
required command was then rerun with local access and passed:

```text
pnpm lint && pnpm typecheck && pnpm -F api test
Test Files 64 passed (64)
Tests 314 passed (314)
```

## What I could not do

This is an ARM64 laptop measurement, not x86_64 production evidence. F49 did
not measure replicas, production hardware, production database capacity, a
third template, the drain rate, or any F50 worker-concurrency/polling/notify
candidate. It did not claim that the admission-5 result is the pilot gate.
The measurement-local `pg` seam is not a production telemetry design.

The isolated F49 stack has PostgreSQL only, so the pre-disposal pg-boss query
returned zero rows after all temporary workers were shut down; there was no
second client address and no stray API process. The founder stack was not
touched.

## Cleanup receipt

Immediately before disposal:

- `ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep` returned
  no process.
- The required pg-boss query on the isolated stack returned zero rows, not a
  second client address.
- The temporary-database query returned zero rows.

`tools/agent/dispose.sh` was then run from this worktree and returned:

```text
disposing of compose project tide-f49-admission-and-cost
removed 0 untagged image(s)
disposed. Build cache is not touched here
```

The primary checkout and its PostgreSQL stack were not touched. Neither
`TIDE_KEEP_CLUSTER=1` nor `TIDE_KEEP_IMAGES=1` was set.
