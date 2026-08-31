Review `founder docs/BRIEF-F49.md` on `main`, **version 2**, against
`founder docs/CODEX-REVIEW-PROMPT.md`.

This is the second and final review round for this brief.

Your first review returned `NO-GO` with six blockers and two advisories. **All
eight were upheld after I checked each on the source, and the brief is rebuilt
rather than patched** — the premise was wrong, not the details. The correction
also went into the five documents that had inherited it: `MEMORY.md`, the todo
list, the B1 plan, and an appended note on `REPORT-F46.md` and the F38–F46 line
report, whose measurements stand while the mechanism attributed to them did not.

What changed, so you can attack the changes rather than re-derive them:

- The semaphore is now named as an **admission ceiling**, the queue is described
  as one worker with a sequential handler, and the sweep is called an
  admission-policy sweep for a fixed five-wide burst. The 8 point is dropped.
- Part A forces a **witnessed queued** job through a two-participant barrier at
  admission 1, measures **four intervals** rather than a CPU ratio, labels low
  CPU `UNATTRIBUTED_NON_CPU`, and its calibration has numeric bands with
  `INSTRUMENT_FAILED` as a verdict.
- An **F49-only validator** is explicitly authorised for all-inline waves, with
  `f37-verifier.ts` untouched.
- Pool observation moved client-side to `waitingCount`, the pool is held at one
  size for the whole sweep, and a negative control must prove the new setting
  reaches `AppModule`, not only the harness.
- The ceiling rule is replaced by three separately defined quantities.
- `app.boot.test.ts` is in scope, because a defaulted field is required in the
  inferred output type.
- The statistics state is chosen and the revision paragraph is corrected.

Weigh four things above the checklist.

First, the decision I made on the founder's behalf and which the brief argues
for: **pg-boss's worker concurrency stays closed in this round**, because we do
not yet know what a job costs and because `submit-queue.service.ts` holds the
open B2.8 stranding hazard. Attack that. If the right move is to widen the worker
now and measure the drain directly, say so and say what would make that safe.

Second, Part C states an arithmetic requirement rather than measuring anything —
per-job cost times queued count, and the worker concurrency a five-wide burst
would need. Check that it is honestly labelled as arithmetic, that it follows
from Part A's intervals, and that nothing downstream treats it as a measurement.

Third, check that Part B can still fail. With an F49-only validator that accepts
all-inline waves and an admission of 5 against a five-wide burst, is there any
outcome this sweep cannot produce? In particular: can `NO_TESTED_ADMISSION_PASSED`
and `COST_ATTRIBUTED` both be unreachable for some real run, and does the
three-quantity reporting cover a sweep that errors midway.

Fourth, check the shape claims on the source once more, since v1's failure was a
wrong model rather than a wrong line number: that the limiter ceiling is shared
by both paths; that `boss.work` is called once with no options and pg-boss
defaults `localConcurrency` to 1; that the handler awaits jobs sequentially; that
a lone submission runs inline; that `f37-verifier.ts` rejects an all-inline wave;
that `f37.ts` waits for each wave; and that a defaulted zod field is required in
`ApiEnvironment`.

Background it rests on: `founder docs/PLAN-B1-PERFORMANCE-2026-08-31.md`,
`apps/api/src/submission/submit-queue.service.ts`,
`apps/api/src/submission/submit-processing.service.ts`,
`apps/api/src/submission/submit-coordinator.service.ts`,
`apps/api/test/measurements/f37-support.ts`,
`apps/api/test/measurements/f37.ts`,
`apps/api/test/measurements/f37-verifier.ts`,
`apps/api/test/app.boot.test.ts`, `packages/shared/src/index.ts`,
`packages/db/src/database.ts`, `apps/api/src/app.module.ts`,
`founder docs/ENGINEERING-DECISIONS.md` (§5b, D28), `AGENTS.md`.
