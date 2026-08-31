Review `founder docs/BRIEF-F49.md` on `main`, version 1, against
`founder docs/CODEX-REVIEW-PROMPT.md`.

This is the first review round for this brief; there are at most two.

The round asks where a queued submit's cost goes — CPU inside the Node process
or waiting on PostgreSQL — and then sweeps the in-process concurrency ceiling to
find how far one process can be pushed against F37's C3 workload. It also makes
the database pool size configurable, which is the one product change and was
authorised by the founder after the plan showed the sweep would otherwise
measure the pool rather than the database.

Weigh five things above the checklist.

First, the two parts are folded into one round on purpose, and the earlier plan
said they should be two. My reason is that they share one instrument and one
machine, and that only the *conclusion* branches, never what gets run. Check
that. In particular: does Part A's classification actually change anything Part B
executes? If it does, the round is choosing its own knob and should be split
again.

Second, Part A introduces a new instrument, and instruments are where this
project has produced false findings three times. Its control calibrates against
a pure-CPU loop and a `pg_sleep` of comparable wall time, expecting ratios near 1
and near 0, and the brief says a failed calibration makes the verdict
`INSTRUMENT_FAILED` rather than a classification. Check whether that pair can
actually fail for the reason it names, and whether `process.cpuUsage()` over a
whole submission can distinguish the two mechanisms at all — the process runs
pg-boss and a queue alongside the work being measured.

Third, the sweep's ceiling rule and the pool rule are the load-bearing
pre-commitments: the ceiling is the first point where p95 improves by less than
10% or a database error appears, take the point before; and every point must run
with a pool at least twice the semaphore or it is not a measurement. Check that
those two rules cannot be satisfied vacuously, and that the four points
{2, 3, 5, 8} are the right ones given the pool ceiling of 10 that exists today.

Fourth, check the shape claims against the source. The brief asserts the
concurrency ceiling is a literal `2` at `f37-support.ts:647`; that the
application's pool is `runtimeDatabase` at `:622` and not `ownerDatabase`; that
the harness runs pg-boss for every cell except `c1-detail`; that `createDatabase`
already takes `maxConnections` and its default of 10 is a documented design
position rather than an oversight; and that replicas are unmeasurable in this
instrument. If any of those is wrong the round stops, and the cost is mine.

Fifth, the brief says the round advances B1.5 but cannot finish it, that every
millisecond is a number on an ARM64 laptop and not a production number, and that
`GATE_UNREACHABLE_SINGLE_PROCESS` is a useful result. Check that nothing else in
the brief quietly claims more than that — particularly the verdict table and the
machine-readable block.

Background it rests on: `founder docs/PLAN-B1-PERFORMANCE-2026-08-31.md`,
`founder docs/REPORT-PERFORMANCE-LINE-F38-F46.md`,
`apps/api/test/measurements/f37-support.ts`,
`apps/api/test/measurements/f37.ts`,
`apps/api/src/submission/submit-processing.service.ts`,
`apps/api/src/submission/submit-coordinator.service.ts`,
`packages/db/src/database.ts`, `packages/shared/src/index.ts`,
`apps/api/src/app.module.ts`,
`founder docs/ENGINEERING-DECISIONS.md` (§5b, D28), `AGENTS.md`.
