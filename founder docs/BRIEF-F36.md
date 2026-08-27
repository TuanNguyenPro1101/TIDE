# Brief F36 — observe the valid queued submit without loading the API that is doing it

One round, one worktree, one branch. Measurement and delivery-instrument repair
only. No product change.

## Read first

1. `/AGENTS.md`, `/MEMORY.md`, `/CLAUDE.md`.
2. `apps/api/AGENTS.md`, because this round measures the submission fallback
   while keeping all API source read-only.
3. `founder docs/REPORT-F35.md` and CI run `33024265612`.
4. `deploy/delivery-test.sh`, especially `prove_forced_queue_paths`,
   `wait_until_submitted`, the F35 database observer, and the F35 follow-up
   classifier/emitter.

Use Node `22.18.0` from `.nvmrc`.

## Accepted evidence

Run `33024265612` exercised exact SHA `07d65e0` on the GitHub runner:

- `validate`, `images`, and `Gate 1 fixture and browser parity` passed;
- the forced minimum-cash leg made zero detail GETs before terminal and
  completed in 31,862 ms as `BUSINESS_REFUSAL_OBSERVED`;
- it observed a maximum of exactly two resolver sessions, stable
  API/PostgreSQL pods, and no restart;
- the following valid-submit POST returned `201/PROCESSING` and then retained
  the old detail-GET polling path;
- four GETs each timed out at 20 seconds;
- the exact valid-submit pg-boss job failed with output code `57014`;
- the reconciler later wrote `PROCESSING -> DRAFT / WORKER_LOST`;
- `F35_FOLLOWUP_SUMMARY` classified the result as `JOB_FAILED_57014` after
  198,206 ms, with exact job, claim, terminal event, tenant and submission
  identity and no invalid reason.

F35 therefore closed the attribution gap. It did not separate work intrinsic
to the queued submit from load added by the valid leg's own repeated detail
GETs. Running `07d65e0` again cannot answer that question and is forbidden.

## Question

With the forced timeout and process-local concurrency limiter unchanged, does
the valid queued submit reach `SUBMITTED` when its observer performs no
submission-detail GET before terminal?

This is not a claim of a perfect same-run A/B experiment. The business-refusal
and valid-submit legs differ after recalculation. The result is still decisive
for the delivery gate:

- if the exact valid job completes and the submission reaches `SUBMITTED`, the
  result proves that the zero-detail harness can deliver this path on that
  runner and supports, but does not by itself prove, the observer-amplification
  explanation; the repaired observer is then the correct delivery proof;
- if the exact job still fails with `57014` before any detail GET, observer
  amplification was not necessary for failure in that run; report that and
  stop without changing product code or a threshold;
- missing, ambiguous or mismatched evidence is `INVALID`, not either answer.

## Scope

Change only:

- `deploy/delivery-test.sh`;
- `founder docs/REPORT-F36.md`.

The frozen PoC tag `poc-demo-1` is not moved. No file under `apps/`,
`packages/`, `tools/`, Helm or `.github/` may change. No dependency, migration,
seed, UAT, demo, product behavior, resource request/limit, timeout, retry,
reconciler interval, queue setting, or poll budget may change.

This round relies on D28's exact idempotency-key/job identity and R3's real
delivery proof. It does not authorize a submission-state-machine decision or a
change in `apps/api/src/data/`.

## Implementation contract

### 1. Replace only the forced valid-submit observer

After the forced valid-submit POST has proved `201/PROCESSING` and an exact
claim event whose id equals the new idempotency key, do not call
`wait_until_submitted` for that forced leg.

Observe the exact pg-boss job, submission and events through the same bounded,
owner-connected database mechanism F35 already uses. Reuse its identity and
redaction rules; do not create a second interpretation of pg-boss state or a
second raw diagnostic path. Other callers of `wait_until_submitted` remain
unchanged.

Fixed before measurement:

- time zero: immediately before dispatching the valid POST, recorded before
  `curl` begins;
- poll delay: 2,000 ms after each completed observer sample; do not call this a
  start-to-start cadence;
- absolute deadline: 120,000 ms from time zero. Check the remaining wall time
  before every sample, bound the sample to that remainder, and reject a
  terminal sample whose completion timestamp is later than the deadline;
- observer SQL `statement_timeout`: 1,000 ms;
- bounded `kubectl exec --request-timeout`: 5 seconds;
- detail GETs before a valid terminal record: exactly zero;
- expected maximum active resolver sessions: exactly two, defined by the same
  retained runtime-role/query markers as F35;
- API and PostgreSQL pod UID and restart count must remain stable.

The timing budget is deliberate: pg-boss `retryLimit=2` permits three attempts,
and the runtime database `statement_timeout` is 30 seconds, so a failing path
can spend about 90 seconds in SQL before queue and observer overhead. The
120-second deadline provides bounded diagnostic headroom; it is not a product
latency target.

Do not loosen any value after seeing CI. A deadline expiry is a measured
failure, not permission to wait longer.

Capture fresh API/PostgreSQL pod and PostgreSQL cgroup witnesses immediately
before the valid POST, then again immediately after the terminal record. Do
not reuse the minimum-cash leg's before snapshot: its counters include a
different job and leave an unwitnessed restart interval before the valid POST.

### 2. Terminal outcomes

Extend the existing structured follow-up evidence rather than forking another
classifier. The summary for the valid leg must retain the exact F35 fields and
add the observation witnesses needed here: sample count, poll delay, deadline,
detail GET count before terminal, maximum active resolver sessions, pod
before/after witnesses, and PostgreSQL cgroup throttling counters when
available. Add an explicit `round: "F36"` discriminator, pg-boss retry count,
and the job's started/completed timestamps so the report shows whether a
`57014` followed retry exhaustion. These are evidence fields, not new gates.
Retain legacy `cadenceMs` only for F35 schema compatibility and do not describe
it as start-to-start cadence. Add the truthful `pollDelayMs: 2000` field and
use that name in the F36 report and assertions.

Classify fail-closed. The experimental-condition gates apply to every accepted
outcome, including `JOB_FAILED_57014`: pre-terminal detail count must be zero,
maximum sampled resolver concurrency must be exactly two, and the bracketed
API/PostgreSQL pod UIDs and restart counts must be stable. If any condition is
not satisfied, the outcome is `INVALID` even when the job output contains
`57014`.

Terminal classifications:

- exact job `completed`, exact claim, one `PROCESSING -> SUBMITTED` event,
  current state `SUBMITTED`, zero pre-terminal detail GETs, concurrency exactly
  two and stable pods: valid observer terminal;
- exact job `failed` with object output code `57014`:
  `JOB_FAILED_57014`, red immediately without waiting for reconciler recovery;
- exact `PROCESSING -> DRAFT` terminal event: retain the F35
  `DRAFT_WORKER_LOST` or `DRAFT_FAILURE` distinction;
- any missing/ambiguous job, claim, terminal event, identity, observer command,
  concurrency witness or pod witness: `INVALID` with exact structured reasons.

An exact terminal failed pg-boss job does not require a submission terminal
event: `JOB_FAILED_57014` is emitted immediately and the current submission
state/event fields may still show `PROCESSING` and no terminal event. A terminal
submission event is required only when accepting `SUBMITTED`,
`DRAFT_WORKER_LOST`, or `DRAFT_FAILURE`. Missing or ambiguous terminal-event
evidence is `INVALID` only for those submission-terminal classifications.

Never print query text, bearer tokens, database URLs, passwords, raw pg-boss
output, full response bodies, workbook JSON or cell values. The old raw
diagnostic remains available to unrelated callers and is not invoked here.

### 3. One user-path read after success

Only after the database observer has validated the successful terminal record,
perform exactly one authenticated ingress detail GET. It must return HTTP 200
and `SUBMITTED`. Record that final GET count and result in the summary.

Then retain the existing idempotent replay proof and every later delivery leg.
Do not weaken or delete them. A green run must still finish with
`completed and cleaned up`; an ERR-trap line caught and retried is not the final
result.

## Fixtures and watched red

Add a bounded sourced-library control for the observer contract. It must have
independently distinguishable records for:

1. completed job + exact terminal submission with zero detail polls;
2. the same success record with one pre-terminal detail poll;
3. failed job with exact `57014`;
4. missing identity;
5. mismatched identity;
6. concurrency one instead of two;
7. concurrency three instead of two;
8. changed pod UID with unchanged restart count;
9. unchanged pod UID with an increased restart count.

The committed control passes only case 1 as the successful valid terminal.
Break the expected detail-poll count or concurrency outcome deliberately,
watch the command exit nonzero, and paste the exact red output. Restore it.
For every decoy assert the exact outcome, exact ordered reason list, detail
count, concurrency value, and before/after pod witnesses—not merely that the
case was unsuccessful. The one-detail-GET decoy must carry one dedicated named
detail-count reason. State what wrong answer every fixture would still accept.

Do not delete or loosen any existing assertion. The original F35 summary,
serialization probe and follow-up classifier probe must continue to pass.

## Verification

Run under Node `22.18.0`:

```bash
bash -n deploy/delivery-test.sh
node tools/delivery-test-tests/check-delivery-test.mjs
TIDE_DELIVERY_TEST_LIBRARY_ONLY=1 TIDE_F35_SUMMARY_SERIALIZATION_PROBE=1 source deploy/delivery-test.sh
TIDE_DELIVERY_TEST_LIBRARY_ONLY=1 TIDE_F35_FOLLOWUP_CLASSIFIER_PROBE=1 source deploy/delivery-test.sh
# plus the new F36 observer-contract probe and its deliberate watched-red form
pnpm brief-language-check
pnpm lint
pnpm typecheck
```

Do not run `deploy/delivery-test.sh` locally. The question is specific to the
GitHub runner, and the founder has limited Actions capacity. The founder will
push the finished branch once; that single run is the acceptance execution.

`UNREACHED_INFRASTRUCTURE` is a report boundary, not an observer outcome. If
the one push stops during image build, cluster/bootstrap rollout, or the
earlier minimum-cash leg, it answers neither branch of the F36 question. Report
the exact stop and do not start or request an automatic second run.

At worktree creation, record the exact starting `HEAD` supplied in the
assignment as `ROUND_BASE_SHA` and stop if it differs. Before handback run:

```bash
git diff --name-only "$ROUND_BASE_SHA"...HEAD
git diff --check "$ROUND_BASE_SHA"...HEAD
git rev-parse 'poc-demo-1^{commit}'
```

The round diff must contain only `deploy/delivery-test.sh` and
`founder docs/REPORT-F36.md`. The frozen tag must still resolve exactly to
`e3756574ddad3b60aeb9e9fdf8f523762dfe2a36`.

Commit on the feature branch. Do not merge or push. Run
`tools/agent/dispose.sh` from the worktree and verify no stray API process,
container or port before handback.

## Stop conditions

Stop and report rather than working around any of these:

- the observer cannot be built by reusing the existing F35 identity and
  redaction machinery;
- the exact valid POST does not produce the expected idempotency-key claim;
- implementing the observer requires changing a product, Helm, workflow,
  resource or threshold file;
- an existing F35 control fails;
- evidence contradicts the accepted CI record above.

## Report

On the first two lines, state whether the implementation is ready for the one
founder push and whether any product path changed. Then report the exact
observer shape, every watched-red output, all command exits, fixture blind
spots, cleanup state, commit SHA, and what remains CI-only.
