# Brief F35 — distinguish observer amplification from a failing queue fallback

One round, one worktree, one branch. This is a delivery-instrument round, not a
resolver optimisation round. It gets one watched-red local delivery run, one
restored local delivery run and, after the founder pushes, one CI observation.
Do not add another SQL candidate.

## Revision and evidence

Branch from `main` as found. At brief authoring, `main` and `origin/main` are
`ff7d9ae`. CI run `32947390944` on that exact SHA has three green jobs and one
red job, `Kubernetes delivery path`.

Read, in order:

1. `/AGENTS.md`, `/MEMORY.md`, `/CLAUDE.md`.
2. `apps/api/AGENTS.md` because the behaviour being measured is submission
   fallback, even though product API source is out of scope.
3. `founder docs/REPORT-F34.md` and CI run `32947390944`'s validate and delivery
   logs.
4. `deploy/delivery-test.sh`, especially `wait_until_failed_submit`,
   `prove_forced_queue_paths`, `dump_submit_diagnostics`, and
   `upgrade_submit_timeout`.

The accepted facts from that run are:

- the bare `ubuntu-24.04` runner completed the fresh 159-fact resolver in
  5,094.954696 ms;
- its V2 plan fingerprint was
  `f5fdc88f360ff1195a974aa3eb5372ac559014cce99557c89d4a4e219c999754`,
  exactly the local fingerprint;
- the forced-queue delivery leg set `SUBMIT_TIMEOUT_MS=1`, returned
  `PROCESSING`, then the abandoned inline recalculation, the queue worker, and
  submission-detail polls all ran `resolveBindings`;
- the first detail curl timed out at 20 seconds, while the inline, detail, and
  worker resolver calls reported PostgreSQL `57014` at about 30 seconds;
- the pg-boss job failed after retry 2 and the reconciler eventually wrote
  `PROCESSING -> DRAFT` with `WORKER_LOST`, not the expected
  `MIN_CASH_COMMENT_REQUIRED`;
- PostgreSQL was observed at 407m CPU under its 500m limit; neither API nor
  PostgreSQL restarted or OOM-killed, and the final diagnostics found no lock
  blocker.

These facts reject two explanations: the bare runner class alone is not enough,
and a runner-only plan flip did not occur. They do not distinguish whether the
two product recalculations already fail under the delivery resource envelope or
whether repeated detail polling supplies the load that tips them over.

## Founder decision that bounds this round

Pilot acceptance is now 1 and 5 simultaneous submissions. Seventeen is a
non-blocking stress/recovery characterization, not the pilot gate. This round
does not implement that capacity test; it restores a trustworthy delivery
instrument first. The PoC remains frozen at `poc-demo-1` and is out of scope.

## Question

With the forced timeout and production-like process-local limiter unchanged,
does the queued minimum-cash refusal complete when its observer does not execute
the expensive submission-detail materialisation repeatedly?

The report has two levels. Each execution emits one `observationOutcome`; the
report's first line carries the separate authorization verdict.

- `BUSINESS_REFUSAL_OBSERVED`: the exact job reaches `completed`, a lightweight
  observer reaches
  `DRAFT / MIN_CASH_COMMENT_REQUIRED`, and one final ingress detail GET shows
  the same terminal state and code.
- `JOB_FAILED_57014`: without detail polling, the exact pg-boss job reaches
  terminal `failed` with `output.code === "57014"`.
- `INVALID`: anything else, including `WORKER_LOST` without the exact failed-job
  witness, an absent/ambiguous job, invalid identity, unexpected concurrency,
  restart, malformed output, or disagreement between database and ingress.

A `BUSINESS_REFUSAL_OBSERVED` on the next runner, compared with the red detail-
poll run on `ff7d9ae`, supports observer amplification strongly enough to repair
the delivery instrument, but it is not a same-run causal A/B experiment. Say
that limitation plainly; do not write `confirmed`.

Before the founder's push, the report verdict is `CI_UNPROVED`, followed by the
local `observationOutcome`. After the exact-SHA CI run is read, the orchestrator
may classify the delivery result; the implementer does not infer CI from local.

## Scope

Allowed product-path change:

- `deploy/delivery-test.sh` only.

Allowed evidence:

- `founder docs/REPORT-F35.md`;
- compact redacted evidence files under `founder docs/F35-evidence/` only if a
  committed file is necessary to make the handback independently checkable.

Do not change `.github/workflows/ci.yml`: the existing delivery job is the
runner instrument and already has `fetch-depth: 0`. Do not change anything
under `apps/`, `packages/`, Helm, migrations, seed, demo scripts, UAT, the
submission state machine, queue implementation, resolver SQL, resource
requests/limits, or the frozen demo tag.

No new dependency. Do not change `statement_timeout`, `SUBMIT_TIMEOUT_MS=1` in
the forced leg, its restoration to 15,000 ms, the pg-boss retry count, the
reconciler interval/grace, curl bounds, or the delivery job's 30-minute bound.

## Implementation contract

### 1. Add a forced-failure observer that does not materialise the submission

For the minimum-cash failure leg only, replace repeated
`GET /api/submissions/:id` observation with a narrowly named helper that polls
PostgreSQL from the disposable delivery cluster.

The query must:

- look up exactly one `pgboss.job` row by
  `name = 'tide-submit-recalc' AND id = <forced-failure idempotency key>`;
- require `data` to be a JSON object whose `tenantId` and `submissionId` exactly
  match the fixture, and require the `DRAFT -> PROCESSING` claim event whose
  `event_id` equals that same job id;
- read `submission.state`, the latest event's `failure_code`, and the exact
  pg-boss job's state and output SQLSTATE/code;
- stay lightweight: no workbook, facts, binding, snapshot, consolidation, or
  resolver query;
- return a single parseable record per poll and never print a credential or SQL
  body;
- fail closed on malformed, empty, duplicated, or contradictory output.

Do not locate the job with `data::text LIKE`, do not guess at an archive table,
and do not accept a row belonging to another tenant or submission. Row count
other than one, a missing relation/column, non-object `data`, or non-null
non-object `output` is `INVALID`. A `completed` job may have null output; a
`failed` job is valid for attribution only when output is an object with the
exact string code `57014`. Extract only that code, never the stack or full
output. Require exactly one post-claim terminal event for this transition; zero
or multiple matching terminal events is `INVALID`, not a successful refusal.

Do not generalise or replace `wait_until_submitted`; other delivery paths still
prove their public contract. Do not silently change every poll helper to direct
database access.

### 2. Preserve the public delivery proof

The database observer is attribution, not the user-facing acceptance. Once it
observes a terminal result, make exactly one authenticated ingress
`GET /api/submissions/:id` and assert that the visible response carries the same
submission state and `latestEvent.failureCode`.

There must be zero submission-detail GETs between the forced submit response
and the database observer's terminal result. Count them in the structured
summary; a claim that the observer is lightweight with an uncounted detail call
is not evidence.

Capture API and PostgreSQL pod UIDs and restart counts after the timeout rollout
and immediately before the POST. Any UID or restart-count change before the
terminal observation is `INVALID`, not queue evidence.

### 3. Stop early on a terminal queue failure

Do not spend the reconciler grace waiting for a result already known to be
wrong. If the exact pg-boss job reaches terminal `failed`, record its redacted
SQLSTATE/code and classify `JOB_FAILED_57014`. Restore
`SUBMIT_TIMEOUT_MS=15000` immediately and keep the delivery job red. Do not wait
for `WORKER_LOST` and do not issue the final detail GET on this path.

A pg-boss row in `created`, `retry`, or `active` is not terminal. A null row is
not ownership. Follow the current `apps/api/AGENTS.md` job-state vocabulary.
`WORKER_LOST` alone is generic reconciler recovery and proves neither queue
identity nor contention.

The fixed observer protocol is:

- sample every 2 seconds;
- stop 100 seconds after the forced POST response if no valid terminal record
  exists;
- bound each handled `kubectl exec`/psql sample to 5 seconds and set a 1-second
  statement timeout for the lightweight SQL;
- permit no unbounded retry; an empty, malformed, duplicated or failed sample is
  `INVALID`;
- after a valid business terminal record, allow exactly one existing 20-second
  ingress GET; therefore the F35 observation path is hard-bounded to 120 seconds
  after the POST response.

Run every possibly failing observer command inside an explicitly handled shell
conditional. An observer failure must produce redacted `INVALID` evidence, not
fall into the global ERR trap with a credential-bearing `BASH_COMMAND`.

### 4. Emit one bounded, machine-readable result

Emit one `F35_SUMMARY` JSON line containing at least:

- exact submission and job identity in a non-secret form;
- observer type (`database`), detail polls before terminal, elapsed
  milliseconds, sample count and the fixed cadence/deadline;
- terminal submission state and event failure code;
- terminal pg-boss state and output SQLSTATE/code when present;
- final ingress HTTP status, state and failure code when captured;
- maximum simultaneously active runtime resolver sessions sampled by the
  observer;
- PostgreSQL cgroup `nr_throttled` and `throttled_usec` deltas when readable,
  otherwise explicit `null` plus a reason;
- API/PostgreSQL pod UID and restart-count before/after witnesses;
- `observationOutcome` and a structured `invalidReasons` array.

Do not log query text, bearer tokens, database URLs, passwords, full submission
details, workbook JSON, or cell values. The previous failed run printed the
entire workbook while diagnosing one state; F35 must not repeat that.

The validity witness requires maximum sampled active resolver concurrency to be
exactly two: the abandoned inline recalculation and the queue worker. One means
the intended race was not exercised; more than two means an unexpected
amplifier remained. Either is `INVALID`. The summary is diagnostic evidence,
not a new permanent performance threshold. Do not invent a pass number after
seeing the run. Define a resolver session before sampling as an active
`tide_runtime` backend whose query carries the retained `resolveBindings`
structural markers (`WITH RECURSIVE`, `request_methods`, and `entity_scope`);
do not count the owner-connected observer query itself.

### 5. Keep the delivery gate honest

- `BUSINESS_REFUSAL_OBSERVED` lets the shell continue to the valid submit,
  replay and every later delivery proof, because the queue delivered the same
  business refusal and the final ingress read proved it.
- `JOB_FAILED_57014` must keep the delivery job red. Do not
  translate `WORKER_LOST` into `MIN_CASH_COMMENT_REQUIRED` and do not weaken the
  expected business result.
- `INVALID` must keep the delivery job red.
- All later delivery proofs must still run when the forced leg passes. A green
  job means the script reached its existing `completed and cleaned up` line,
  not merely that F35 printed a summary.

## Controls — watched red is mandatory

Provide an explicit, delivery-test-only control switch whose default is off.
It may alter only the observer's expected failure code. With the server still
producing `MIN_CASH_COMMENT_REQUIRED`, set the control expectation to a distinct
sentinel such as `F35_WRONG_FAILURE_CODE` and run the real local delivery path.

Required red:

- the observer sees the real terminal record;
- the exact expected-versus-observed assertion fails;
- `F35_SUMMARY` has `observationOutcome="INVALID"`, observed failure code
  exactly `MIN_CASH_COMMENT_REQUIRED`, and
  `invalidReasons=["EXPECTED_FAILURE_CODE_MISMATCH"]` with no other invalid
  reason; job identity, `completed` state, claim event, concurrency and pod
  witnesses must otherwise be valid;
- the script ends with `cleanup completed after failure (exit 1)`;
- no later success line is reported.

The control failure must not issue the final detail GET and must not call the
current raw `dump_submit_diagnostics` path. For every F35 failure, use the
structured redacted summary or add an explicit forced-leg diagnostic mode that
does no ingress read, no `data::text LIKE`, no archive guess, no raw-body
fallback, and never prints full pg-boss output. Leave unrelated diagnostic
callers unchanged.

Restore the default and run the full local delivery path once. Paste the exact
red summary/final line and the green or product-failure summary/final line into
the report. A unit parser test alone is not the watched-red control for this
round because it cannot prove the disposable cluster query is the observer
actually used.

## Acceptance before handback

Run on Node `22.18.0`:

```bash
bash -n deploy/delivery-test.sh
node tools/delivery-test-tests/check-delivery-test.mjs
pnpm lint
pnpm typecheck
pnpm -F api test
pnpm licence-check
pnpm dep-check
pnpm brief-language-check
TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh
```

The full delivery run is required because this round changes the gate itself.
Read its last line: trapped `FAILED at line` messages from caught probes are not
the run result.

The local machine does not reproduce the runner failure reliably. Therefore a
local green report is `CI_UNPROVED — local observationOutcome=
BUSINESS_REFUSAL_OBSERVED`. That report-level verdict does not control the local
shell: the shell continues only for `BUSINESS_REFUSAL_OBSERVED` and fails for
the other two outcomes. Commit on the F35 branch, but do not merge or push. The
orchestrator will verify the handback, merge if valid, and the founder alone
will push and supply the decisive CI observation.

Report the measured local durations. The ARM64 laptop's emulated image build is
not comparable with the native runner and may exceed the CI job's 30-minute
bound; that alone is not a stop condition. Do not raise the workflow timeout in
this round.

## Ask first / stop conditions

Stop rather than changing any of:

- product API or repository code, submission coordinator/queue/reconciler, or
  state machine;
- resolver SQL, `apps/api/src/data/`, `packages/db/`, calc engine, facts,
  snapshots, consolidation, or audit chain;
- Helm resources, replica count, PostgreSQL settings, submit/statement/poll
  thresholds, retries, grace, or CI timeout;
- the user-facing endpoint contract or a new status endpoint;
- any demo path or `poc-demo-1`.

If the database observer itself materially changes the product outcome, or if
the exact queue job cannot be joined without guessing at pg-boss internals,
classify `INVALID` and report what evidence is missing.

## Machine state at handoff

At authoring there is one worktree, no Compose service, no API process, and
ports 5432, 8080, 8081, 9000, 15432 and 18080 are free. Create:

```bash
tools/agent/worktree.sh new f35-observer
```

Use that worktree's Compose/cluster ownership only. Never set
`TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1` on a handed-back run.

Before reporting:

```bash
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

Report what changed, rule IDs, the exact watched-red output, the full local
delivery result, `F35_SUMMARY`, runtime, cleanup, and what could not be proved
without the founder's CI push.
