Implement `founder docs/BRIEF-F49.md`, **version 3**, on `main`.

Read `AGENTS.md` and `apps/api/AGENTS.md` first, then the brief in full. Two
review rounds found twelve faults in v1 and v2, all mine and all upheld, so read
"Changed from v2" and "Changed from v1" as well — they say what the earlier
versions would have measured wrongly, and they are the cheapest way to see what
this round is actually for.

Work in your own worktree:

    tools/agent/worktree.sh new f49-admission-and-cost

The round answers two things and refuses a third. It measures **what one queued
recalculation costs and where the cost goes**, and **whether admitting a
five-wide burst inline meets the gate**. It does **not** change any drain knob —
not pg-boss's `localConcurrency`, not `batchSize`, not the polling interval, not
the queue's notify flag. Those are Ask first, deliberately, until this round
produces the numbers that say which one is worth reaching for.

Five things the brief is strict about, and each exists because an earlier version
got it wrong:

- **Force a witnessed queued job.** A lone submission takes the free limiter slot
  and runs inline, so it would never measure the queued path. Use the barrier
  with two participants at admission 1 and witness the job the way
  `f37-verifier.ts:272-277` does.
- **Four intervals, not one CPU ratio.** `process.cpuUsage()` covers the whole
  process, and the database interval is client-observed elapsed time around an
  awaited driver call — an event-loop stall inflates it. High CPU together with
  high call duration is `DB_CALL_ELAPSED_DOMINANT`, never `DATABASE_BOUND`.
- **Five calibration controls, two of them watched failing.** Zero out the queue-
  wait channel and the limiter-wait channel in turn and show each control going
  red. An instrument that reads zero under every condition is not a measurement,
  and a queued-job witness proves routing, not clocks.
- **The sweep is admission policy for a fixed five-wide burst**, not a drain
  measurement, and it needs the F49-only validator: F37's own guard calls an
  all-inline wave `INVALID_CONCURRENCY_NOT_EXERCISED`, which is exactly the
  outcome being looked for. **`f37-verifier.ts` is not modified.**
- **Hold the pool at one size for the whole sweep**, and observe
  `pool.waitingCount`. A request waiting on the pool has not reached PostgreSQL,
  so `pg_stat_activity` cannot see it.

**The prediction matters as much as the measurement.** The brief predicts, before
any number exists, that the queue wait will be the largest of the four intervals
and near pg-boss's 2,000 ms default poll. Record `F49_POLL_PREDICTION=REFUTED` if
it is not. A prediction that only ever comes back `HELD` was not a prediction,
and a refuted one here is a genuinely useful result.

The product change is four files and its boundary is written out. The wiring
negative control is part of the deliverable: prove `DATABASE_MAX_CONNECTIONS`
reaches **both** the harness pool and an `AppModule.forEnvironment` database, and
watch it fail when either ignores it. A sweep that only the harness honours
proves nothing about what we would deploy.

Rule rather than stall on anything the brief leaves open — the instrumentation
seam, how you sample the pool, the CPU-unit conversion — and record each as
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`. Stop only for
the Ask first list, a danger zone, or a brief that contradicts itself.

Before handing back: `pnpm lint && pnpm typecheck && pnpm -F api test`, then
`tools/agent/dispose.sh` from your worktree and the two stray-worker checks in
`AGENTS.md`. A stray worker is a second queue consumer and would move every
number in this report. Do not commit to `main`, do not merge, do not push.

Report to `founder docs/REPORT-F49.md` in the format the brief specifies, machine
-readable block first, ending with what you could not do.
