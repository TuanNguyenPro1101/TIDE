Review `founder docs/BRIEF-F50.md` on `main`, version 1, against
`founder docs/CODEX-REVIEW-PROMPT.md`.

This is the first review round for this brief; there are at most two.

The brief follows F49, which found that the largest interval in a queued submit
is not the recalculation but a poll: queue wait `1,852.734 ms` against a
processor execution of `835.905 ms`, and 23 dispatch gaps whose mean
`1,185.648 ms` sits 1.9% above the `2000 − 835.905 = 1164.095 ms` predicted from
library source before the series existed. F50 turns that into a decision — which
configuration removes the wait, what it costs at idle, and what admission
ceiling the gate then needs **with queuing actually exercised**.

Weigh six things above the checklist.

**First, the five predictions, and P3 hardest.** Every one is derived by reading
`node_modules/.pnpm/pg-boss@12.27.0/node_modules/pg-boss/dist/`, not by
measuring. P3 claims that enabling NOTIFY *alone* takes the inter-job gap from
about 1,164 ms to about 29,164 ms, because `beenNotified` is reset at the top of
each loop iteration before the fetch (`worker.js:53`), a backlog produces no new
NOTIFY, and `notifyPollingInterval` defaults to `Math.max(30000, pollingInterval)`
(`attorney.js:513`). That claim is the reason the brief says the two knobs are
not two spellings of one remedy, and it reverses advice I already gave the
founder. **Attack it on the source.** Is there any path — `forceFetchLnWorkers`,
the queue cache, a second worker, the fetch's own timing — by which a job
already sitting in the queue gets re-notified? If there is, P3 is wrong and the
brief's central narrative goes with it.

**Second, whether Part A is a proxy for the thing it claims.** Part A
deliberately does **not** use the product's `SubmissionSubmitQueueService`; it
builds its own `PgBoss` with a synthetic 800 ms handler, to isolate the library
mechanism. That is a proxy by construction. The bridge back to the product is
Part B's baseline reproduction. Judge whether that bridge holds: can Part A
select an arm that then behaves differently on the real path, and would Part B
as specified notice? Substituting an adjacent quantity for the one I care about
is my most repeated error and I would rather you found this one.

**Third, the arm-selection rule and the admission set.** The winner carried into
Part B is fixed as "lowest S1 inter-job gap, ties broken by lowest S1 first-job
wait", written before any number exists. The sweep is admission {2, 3, 4},
chosen so every point queues at least one job and no point can be valid the way
F49's admission 5 was — it passed the gate by not queuing at all, which
`f37-verifier.ts:277` would itself have called
`INVALID_CONCURRENCY_NOT_EXERCISED`. Check that the rule is unambiguous for
every outcome including a tie at zero, that {2, 3, 4} really does force queuing
at each point on a five-wide wave, and that nothing in the acceptance lets a
non-queuing point count.

**Fourth, the ±15% reproduction control.** Part B refuses to continue unless
re-running admission 2 at defaults reproduces F49's `6060.793 ms` p95 within
`5,151.7–6,969.9 ms`. The brief admits F49 measured that point exactly once, so
the band is a judgement about variance nobody has data for. Is a
single-observation band a control at all, or is it theatre that will either
always pass or fail for the wrong reason? If you can name a better control that
does not cost another full sweep, say so.

**Fifth, every claim the brief makes about our own source.** It names seven
files as the exact product boundary and cites line numbers in each:
`packages/shared/src/index.ts:93,95`, `submit-queue.service.ts:42-43, 66-77,
222, 253, 255, 341`, `submission.module.ts:28-36, 67`, `app.module.ts:117-126`,
`f37-support.ts:666`. It also asserts that a new constructor parameter needs its
own `@Inject` token because `emitDecoratorMetadata` is not implemented by
esbuild, that the queued handler acquires the admission limiter, and that
`SUBMIT_QUEUE_NOTIFY` would be the first boolean in the environment schema — so
the brief specifies an enum-and-transform shape rather than `z.coerce.boolean()`,
which would make `'false'` parse as `true`. If any of those is wrong the round
stops, and the cost is mine.

**Sixth, what the brief refuses to test, and whether each refusal is right
rather than convenient.** It excludes `localConcurrency` (surplus jobs would
park in the limiter at `submit-queue.service.ts:341` while pg-boss counts them
active and their expiry clock runs), `batchSize`, `burstWhenReadyExceeds` (reads
a 60-second stats cache), and `notifyPollingIntervalSeconds` on its own (the
assert at `attorney.js:510` couples it to the base poll). It also ships defaults
identical to today's, so merging changes nothing in production. Check that no
exclusion quietly removes the arm most likely to be the real answer, and that
the conditional fifth arm A4 — triggered only when A2's first-job wait exceeds
400 ms — is specified tightly enough that a round cannot reach for it or skip it
by preference.

The gate is `p95 < 2,000 ms` and `max < 3,000 ms`. It predates this round and is
not this round's to move; flag anything in the brief that would let it drift.

Background it rests on: `founder docs/BRIEF-F49.md`,
`founder docs/REPORT-F49.md`, `founder docs/F49-results/f49-measurement.json`,
`apps/api/src/submission/submit-queue.service.ts`,
`apps/api/src/submission/submit-processing.service.ts`,
`apps/api/src/submission/submission.module.ts`, `apps/api/src/app.module.ts`,
`apps/api/test/measurements/f49.ts`,
`apps/api/test/measurements/f49-verifier.ts`,
`apps/api/test/measurements/f49-pool-instrumentation.ts`,
`apps/api/test/measurements/f37-support.ts`,
`apps/api/test/measurements/f37-verifier.ts`, `packages/shared/src/index.ts`,
`node_modules/.pnpm/pg-boss@12.27.0/node_modules/pg-boss/dist/` (`worker.js`,
`manager.js`, `attorney.js`, `plans.js`, `types.d.ts`),
`founder docs/PLAN-PoC-Pilot.md` (B1.3, B1.5), `apps/api/AGENTS.md`,
`AGENTS.md`.
