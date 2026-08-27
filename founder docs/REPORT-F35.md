F35_CI_ATTRIBUTED — CI run `33024265612` on `07d65e0` proved the new follow-up diagnostic and named the queued valid-submit failure: exact pg-boss job `failed` with PostgreSQL `57014`, followed by `PROCESSING -> DRAFT / WORKER_LOST`.
F35_LOCAL_NORMAL_OBSERVATION=UNPROVEN_INFRASTRUCTURE — the prior restored local attempts ended before API deployment; this follow-up did not rerun delivery by instruction.

# F35 — distinguish observer amplification from a failing queue fallback

## Scope and branch

This round is on `feature/f35-observer`, worktree `/Users/zik/TIDE-f35-observer`,
with the original round based at `ec94328a36166357559b965821778e5918f369b5`
(`ec94328`) and this acceptance follow-up starting from `a5a9f91`. It changes only
`deploy/delivery-test.sh` and adds this report. No application, package, Helm,
CI, migration, seed, demo, UAT, resolver, queue implementation, resource,
threshold, retry, grace, or timeout source was changed. No merge, push, or
primary-checkout edit was performed.

The instrument relies on the existing D28 one-idempotency-key/pg-boss identity
contract, D11/#2 tenant scoping, R3's real delivery-path proof, and root rules
#1/#10/#12 where the delivery gate already applies them. It does not alter any
of those product rules.

## Implementation

The forced minimum-cash failure path now uses a narrowly named database observer
instead of repeated submission-detail requests. Each sample is one bounded
owner-connected PostgreSQL query with `statement_timeout=1000` and a bounded
`kubectl exec --request-timeout=5s`. The query joins exactly
`pgboss.job(name = 'tide-submit-recalc', id = forced idempotency key)` to the
fixture's tenant/submission, the matching `DRAFT -> PROCESSING` claim event,
the submission's state/latest event, and the exact pg-boss output code. It does
not materialise workbook data or query facts, bindings, snapshots,
consolidation, or resolver data.

The observer fails closed for missing/ambiguous rows, malformed JSON, wrong
tenant/submission/job identity, non-object data, non-object output, invalid
pg-boss state/output, missing or multiple terminal events, unexpected resolver
concurrency, pod UID/restart changes, or a failed observer command. It samples
every 2 seconds for at most 100 seconds after the POST, records a maximum of
exactly two active runtime resolver sessions using the retained query markers,
and records PostgreSQL cgroup throttling counters when available. It permits
one final authenticated detail GET only after a valid business terminal record;
the pre-terminal count is explicitly included in `F35_SUMMARY`. A terminal
pg-boss failure with object output code `57014` is classified as
`JOB_FAILED_57014`, restores `SUBMIT_TIMEOUT_MS=15000`, and does not issue the
final detail GET or wait for reconciler recovery.

When the forced observer fails, the old raw diagnostic path is suppressed for
that leg. Later valid-submit and replay proofs remain on the existing public
path and are only reached after a successful forced observation.

## Runtime and conditions

The delivery runs used the native pinned Node `v22.18.0` runtime from the
official Darwin ARM64 archive, pnpm `11.18.0`, Docker Desktop on an Apple
silicon ARM64 host, k3d with Kubernetes `v1.31.14+k3s1`, and
`TIDE_INGRESS_PORT=18080`. The delivery script built both `linux/amd64` images
and ARM64 compatibility images for the local k3d node. No keep-cluster or
keep-images flag was set. The forced observer's actual database was PostgreSQL
17 in the disposable delivery cluster; the observer was not run against the
worktree Compose database.

## Watched-red control

Command conditions: exact Node 22.18.0, native local runtime, disposable k3d
cluster, `TIDE_INGRESS_PORT=18080`, and
`F35_EXPECTED_FAILURE_CODE=F35_WRONG_FAILURE_CODE`. The server still produced
the real `MIN_CASH_COMMENT_REQUIRED`. The command exited 1 after about 446
seconds. The following is the exact machine-readable result emitted by the
real observer:

```text
F35_SUMMARY {"diagnostic":"F35","tenantId":"00000000-0000-4000-8000-000000000001","submissionId":"cf9b437a-b9ad-4260-a7e2-409284fca5eb","jobId":"c3887ddf-85d1-4421-a38a-1a989ad61546","observer":"database","detailPollsBeforeTerminal":0,"elapsedMs":13420,"sampleCount":7,"cadenceMs":2000,"deadlineMs":100000,"terminalSubmissionState":"DRAFT","terminalEventFailureCode":"MIN_CASH_COMMENT_REQUIRED","terminalPgBossState":"completed","terminalPgBossOutputCode":null,"finalIngressHttpStatus":null,"finalIngressState":null,"finalIngressFailureCode":null,"finalDetailGetCount":0,"maxActiveResolverSessions":2,"postgresCgroup":{"before":{"nrThrottled":336,"throttledUsec":10922937},"after":{"nrThrottled":461,"throttledUsec":22785581},"delta":{"nrThrottledDelta":125,"throttledUsecDelta":11862644},"unavailableReason":null},"podWitness":{"afterTimeoutRollout":{"api":[{"name":"tide-delivery-tide-api-cc6b7d7db-qqlz9","uid":"c1fc94d7-9d02-40d4-8652-c9c2fad1221d","restartCount":0}],"postgres":[{"name":"postgresql-75fcbf54dd-ngmw4","uid":"cd36c04d-a76b-464f-b1e2-311b284d5710","restartCount":0}]},"beforePost":{"api":[{"name":"tide-delivery-tide-api-cc6b7d7db-qqlz9","uid":"c1fc94d7-9d02-40d4-8652-c9c2fad1221d","restartCount":0}],"postgres":[{"name":"postgresql-75fcbf54dd-ngmw4","uid":"cd36c04d-a76b-464f-b1e2-311b284d5710","restartCount":0}]},"afterTerminal":{"api":[{"name":"tide-delivery-tide-api-cc6b7d7db-qqlz9","uid":"c1fc94d7-9d02-40d4-8652-c9c2fad1221d","restartCount":0}],"postgres":[{"name":"postgresql-75fcbf54dd-ngmw4","uid":"cd36c04d-a76b-464f-b1e2-311b284d5710","restartCount":0}]}},"observationOutcome":"INVALID","invalidReasons":["EXPECTED_FAILURE_CODE_MISMATCH"]}
[delivery-test] FAILED at line 3997: return 1
[delivery-test] F35 forced-failure diagnostics already emitted as a redacted summary
[delivery-test] cleanup completed after failure (exit 1)
```

The summary proves the control reached the exact job and claim, saw the real
business code, saw `completed`, observed exactly two active resolver sessions,
stable API/PostgreSQL pod UIDs and zero restarts, and made zero detail GETs
before or after the mismatch. The only invalid reason is the deliberate
`EXPECTED_FAILURE_CODE_MISMATCH`. No raw detail/workbook dump was emitted.

The exact control log is retained outside the repository at
`/private/tmp/f35-control-3.log`; no credential, token, SQL body, workbook,
fact value, or cell value is committed.

### Preliminary delivery attempts

Two earlier bounded attempts were not counted as F35 controls: one stopped on
an external Keycloak image pull (`short read ... unexpected EOF`), and one used
a temporary Docker Node wrapper and reached the existing S5 environment
credential guard. Neither reached the F35 observer. They were cleaned up by the
delivery script.

## Restored default run

The default was restored by omitting `F35_EXPECTED_FAILURE_CODE`; the expected
code therefore remained `MIN_CASH_COMMENT_REQUIRED`. Two full bounded local
attempts were made with the same pinned runtime and ingress port. Both stopped
before API deployment because both Keycloak replicas remained
`ContainerCreating`; neither emitted `F35_SUMMARY`, so there is no honest local
normal observation outcome to report.

The exact authoritative final lines from the first attempt were:

```text
[delivery-test] FAILED at line 4617: kubectl rollout status deployment/keycloak --namespace "$NAMESPACE" --timeout=240s
[delivery-test] removed the images tagged delivery-ec94328
[delivery-test] cleanup completed after failure (exit 1)
F35_DEFAULT_EXIT=1 F35_DEFAULT_WALL_SECONDS=452
```

The exact authoritative final lines from the retry were:

```text
[delivery-test] FAILED at line 4617: kubectl rollout status deployment/keycloak --namespace "$NAMESPACE" --timeout=240s
[delivery-test] removed the images tagged delivery-ec94328
[delivery-test] cleanup completed after failure (exit 1)
F35_DEFAULT2_EXIT=1 F35_DEFAULT2_WALL_SECONDS=697
```

The script's diagnostics showed no API pods, PostgreSQL restart/OOM was
`restartCount=0 oomKilled=false`, and the rollout failure occurred before the
F35 forced POST. The cluster and images were cleaned by the script. This is an
infrastructure-unreached result, not `JOB_FAILED_57014`, `INVALID`, or a green
delivery result.

Consequently the following F35 acceptance remains unproven locally: the normal
observer's `BUSINESS_REFUSAL_OBSERVED` summary, its one final detail GET, the
continuation through valid queued submit and idempotent replay, and all later
delivery proofs after a successful forced leg. The code path is structured to
continue only after that outcome, but a static review is not execution proof.

## Exact gates

All commands below used Node `v22.18.0` and were explicitly bounded. The first
unprivileged attempts at the licence gate and API suite hit the sandbox's
temporary-file/localhost restrictions; they were rerun with the required host
permission. The final results are:

| command | result |
|---|---|
| `bash -n deploy/delivery-test.sh` | exit 0 |
| `node tools/delivery-test-tests/check-delivery-test.mjs` | exit 0 — `delivery-test fixtures distinguish export poll and file-GET failures, one-refresh recovery, and refresh failure.` |
| `pnpm lint` | exit 0 — ESLint and all boundary/design/display-string fixtures passed |
| `pnpm typecheck` | exit 0 — all six participating workspaces passed |
| `pnpm -F api test` | exit 0 — 54 files, 287 tests passed, 370.48s Vitest duration |
| `pnpm licence-check` | exit 0 — 301 production packages; SPDX 13 cases passed |
| `pnpm dep-check` | exit 0 — dependency allowlist and banned-dependency fixture passed |
| `pnpm brief-language-check` | exit 0 — 46 handoff documents, 2 exempted |
| control delivery | exit 1 as required; F35 red summary above |
| restored delivery attempt 1 | exit 1 before observer, 452s |
| restored delivery attempt 2 | exit 1 before observer, 697s |

The exact API-suite completion was:

```text
Test Files  54 passed (54)
Tests  287 passed (287)
Duration  370.48s (transform 1.08s, setup 0ms, collect 27.28s, tests 337.56s, environment 3ms, prepare 1.36s)
```

The exact licence result included:

```text
Licence allowlist passed: 301 production packages.
Licence allowlist fixture correctly fails the check.
SPDX expression parsing passed: 13 cases, disjunction and conjunction both.
```

The exact dependency/language results included:

```text
Dependency allowlist passed: scanned 7 package.json files.
Dependency allowlist fixture correctly fails the check.
Banned dependencies found:
- tools/dep-check-fixtures/banned-package.json: dependencies.redis
- tools/dep-check-fixtures/banned-package.json: dependencies.@univerjs-pro/exchange-client
- tools/dep-check-fixtures/banned-package.json: devDependencies.next
Brief language check passed: 46 handoff documents, 2 exempted.
```

## Acceptance follow-up — forced valid-submit and replay attribution

### CI receipt that required this follow-up

The founder supplied this exact evidence from CI run `32982199413`, on SHA
`a5a9f91`: `validate`, `images`, and `Gate 1` were green; the Kubernetes
delivery job was red. The first forced minimum-cash leg was genuinely
successful: `F35_SUMMARY` classified `BUSINESS_REFUSAL_OBSERVED`, the exact
pg-boss job was `completed`, terminal and final ingress were
`DRAFT/MIN_CASH_COMMENT_REQUIRED`, `detailPollsBeforeTerminal=0`,
`finalDetailGetCount=1`, `maxActiveResolverSessions=2`, API/PostgreSQL pod UIDs
were stable with `restartCount=0`, and elapsed time was `44,654 ms`.

The next `forced-queue-valid-submit` POST reached the existing HTTP
`201/PROCESSING` assertion. Four detail GETs then timed out at 20 seconds, and
the next readable response was `DRAFT`, not `SUBMITTED`. The script emitted
the following old diagnostic message and cleaned up with exit 1:

```text
[delivery-test] F35 forced-leg follow-up failed: forced-queue-valid-submit; the redacted F35_SUMMARY is the only forced-leg diagnostic
```

That message was false as a diagnostic contract: the preceding
`F35_SUMMARY` described only the minimum-cash leg and contained no valid-submit
job or submission-event evidence. It could not distinguish an exact failed
pg-boss job with PostgreSQL `57014` from `WORKER_LOST`, another named failure,
or missing evidence. The post-fix CI result remains unproven until the founder
runs the next delivery job.

### What changed

Only `deploy/delivery-test.sh` and this report changed. The forced valid-submit
and replay legs now record their exact submission id and idempotency key/job id,
POST HTTP status and claim shape when available, elapsed milliseconds, and a
single redacted `F35_FOLLOWUP_SUMMARY` built from exact rows:

- `pgboss.job` is selected by the exact `name='tide-submit-recalc'` and UUID
  id; its `data` tenant/submission identity, state, and output code are
  checked.
- `submission_event` is checked for the exact `DRAFT -> PROCESSING` claim and
  the exact post-claim `SUBMITTED` or `DRAFT` terminal event. The latest event's
  failure code is carried separately.
- The new observer does not use `data::text LIKE`, archive guesses, detail
  GETs, raw pg-boss output, full response bodies, query text, bearer tokens,
  URLs, passwords, workbook JSON, or cell values. The existing raw diagnostic
  helper remains available to unrelated callers; forced valid-submit/replay
  failures do not call it. The forced valid-submit polling call uses the same
  poll budget but suppresses its old response-body dump.

The classifier is fail-closed. It reports `VALID_SUBMITTED`,
`JOB_FAILED_57014`, `DRAFT_WORKER_LOST`, `DRAFT_FAILURE`, `REPLAY_FAILURE`,
`JOB_NOT_TERMINAL`, or `INVALID` with a structured `reasons`/
`invalidReasons` list. A failed job is accepted as `JOB_FAILED_57014` only when
its exact output code is `57014`; an active/created/retry row is not treated as
ownership completion. Missing, ambiguous, mismatched, malformed, or
serialization-failed evidence stays invalid. The existing first-leg
`F35_SUMMARY` serialization contract and probe remain unchanged.

### Watched-red and restored library control

The committed sourced-library control was run with Node `v22.18.0`. It uses
distinguishable synthetic records for an exact failed `57014` job, a completed
successful job, a replay POST failure, a missing job, and mismatched job/data /
claim identity. The deliberate break was an expected-outcome override, not a
source edit: `TIDE_F35_FOLLOWUP_PROBE_EXPECTED_FAILED_OUTCOME=VALID_SUBMITTED`.
The exact red output was:

```text
F35_FOLLOWUP_SUMMARY {"diagnostic":"F35","leg":"valid-submit","observer":"database","submissionId":"00000000-0000-4000-8000-00000000f350","jobId":"00000000-0000-4000-8000-00000000f352","elapsedMs":25,"postHttpStatus":201,"postClaimShape":"PROCESSING_CLAIM","jobRowCount":1,"jobState":"failed","jobOutputCode":"57014","submissionState":"PROCESSING","claimEventCount":1,"claimEventId":"00000000-0000-4000-8000-00000000f352","terminalEventCount":0,"terminalEventId":null,"terminalEventFromState":null,"terminalEventToState":null,"terminalEventFailureCode":null,"latestEventId":"00000000-0000-4000-8000-00000000f352","latestEventFailureCode":null,"observationOutcome":"JOB_FAILED_57014","reasons":[],"invalidReasons":[]}
[delivery-test] F35 follow-up classifier probe mismatch case=failed-57014 expected=VALID_SUBMITTED observed=JOB_FAILED_57014
BROKEN_CONTROL_EXIT=1
```

After restoring the default expectation, the exact focused classifier output
was:

```text
F35_FOLLOWUP_SUMMARY {"diagnostic":"F35","leg":"valid-submit","observer":"database","submissionId":"00000000-0000-4000-8000-00000000f350","jobId":"00000000-0000-4000-8000-00000000f352","elapsedMs":25,"postHttpStatus":201,"postClaimShape":"PROCESSING_CLAIM","jobRowCount":1,"jobState":"failed","jobOutputCode":"57014","submissionState":"PROCESSING","claimEventCount":1,"claimEventId":"00000000-0000-4000-8000-00000000f352","terminalEventCount":0,"terminalEventId":null,"terminalEventFromState":null,"terminalEventToState":null,"terminalEventFailureCode":null,"latestEventId":"00000000-0000-4000-8000-00000000f352","latestEventFailureCode":null,"observationOutcome":"JOB_FAILED_57014","reasons":[],"invalidReasons":[]}
F35_FOLLOWUP_SUMMARY {"diagnostic":"F35","leg":"valid-submit","observer":"database","submissionId":"00000000-0000-4000-8000-00000000f350","jobId":"00000000-0000-4000-8000-00000000f353","elapsedMs":25,"postHttpStatus":201,"postClaimShape":"PROCESSING_CLAIM","jobRowCount":1,"jobState":"completed","jobOutputCode":null,"submissionState":"SUBMITTED","claimEventCount":1,"claimEventId":"00000000-0000-4000-8000-00000000f353","terminalEventCount":1,"terminalEventId":"00000000-0000-4000-8000-00000000f356","terminalEventFromState":"PROCESSING","terminalEventToState":"SUBMITTED","terminalEventFailureCode":null,"latestEventId":"00000000-0000-4000-8000-00000000f356","latestEventFailureCode":null,"observationOutcome":"VALID_SUBMITTED","reasons":[],"invalidReasons":[]}
F35_FOLLOWUP_SUMMARY {"diagnostic":"F35","leg":"valid-submit","observer":"database","submissionId":"00000000-0000-4000-8000-00000000f350","jobId":"00000000-0000-4000-8000-00000000f354","elapsedMs":25,"postHttpStatus":201,"postClaimShape":"PROCESSING_CLAIM","jobRowCount":0,"jobState":null,"jobOutputCode":null,"submissionState":null,"claimEventCount":0,"claimEventId":null,"terminalEventCount":0,"terminalEventId":null,"terminalEventFromState":null,"terminalEventToState":null,"terminalEventFailureCode":null,"latestEventId":null,"latestEventFailureCode":null,"observationOutcome":"INVALID","reasons":["JOB_ROW_MISSING_OR_AMBIGUOUS"],"invalidReasons":["JOB_ROW_MISSING_OR_AMBIGUOUS"]}
F35_FOLLOWUP_SUMMARY {"diagnostic":"F35","leg":"valid-submit","observer":"database","submissionId":"00000000-0000-4000-8000-00000000f350","jobId":"00000000-0000-4000-8000-00000000f355","elapsedMs":25,"postHttpStatus":201,"postClaimShape":"PROCESSING_CLAIM","jobRowCount":1,"jobState":"completed","jobOutputCode":null,"submissionState":"SUBMITTED","claimEventCount":1,"claimEventId":"00000000-0000-4000-8000-00000000f358","terminalEventCount":1,"terminalEventId":"00000000-0000-4000-8000-00000000f359","terminalEventFromState":"PROCESSING","terminalEventToState":"SUBMITTED","terminalEventFailureCode":null,"latestEventId":"00000000-0000-4000-8000-00000000f359","latestEventFailureCode":null,"observationOutcome":"INVALID","reasons":["JOB_DATA_IDENTITY_MISMATCH","CLAIM_EVENT_MISMATCH"],"invalidReasons":["JOB_DATA_IDENTITY_MISMATCH","CLAIM_EVENT_MISMATCH"]}
F35_FOLLOWUP_SUMMARY {"diagnostic":"F35","leg":"replay","observer":"database","submissionId":"00000000-0000-4000-8000-00000000f350","jobId":"00000000-0000-4000-8000-00000000f353","elapsedMs":25,"postHttpStatus":500,"postClaimShape":"INVALID","jobRowCount":1,"jobState":"completed","jobOutputCode":null,"submissionState":"SUBMITTED","claimEventCount":1,"claimEventId":"00000000-0000-4000-8000-00000000f353","terminalEventCount":1,"terminalEventId":"00000000-0000-4000-8000-00000000f356","terminalEventFromState":"PROCESSING","terminalEventToState":"SUBMITTED","terminalEventFailureCode":null,"latestEventId":"00000000-0000-4000-8000-00000000f356","latestEventFailureCode":null,"observationOutcome":"REPLAY_FAILURE","reasons":["POST_STATUS_NOT_201","POST_CLAIM_MISMATCH"],"invalidReasons":[]}
[delivery-test] F35 follow-up classifier probe passed: failed 57014, completed success, replay failure, missing job, and mismatched identity are distinct.
FOLLOWUP_EXIT=0
```

The separate existing serialization probe still passed after this change:

```text
F35_SUMMARY {"diagnostic":"F35","observer":"database","observationOutcome":"INVALID","invalidReasons":["SUMMARY_SERIALIZATION_FAILED"]}
F35_SERIALIZATION_PROBE_EXIT=1
F35_INTERNAL_OUTCOME=INVALID
F35_INTERNAL_REASONS=SUMMARY_SERIALIZATION_FAILED
F35_SERIALIZATION_COMMAND_EXIT=0
```

The probe verifies the primary identity, outcome, POST witness, state, output
code, submission state, and expected reason list for each decoy. It would still
accept a defect in an unasserted secondary field such as a terminal event's
timestamp or `terminalEventFromState`; those fields are emitted by the
classifier and are validated by the production evidence path, but the pure
probe's gate is intentionally focused on the identity/outcome witnesses. It
would not accept a changed job id, submission id, POST witness, state, output
code, or reason list without going red.

Per fixture, the remaining blind spot is:

| fixture | wrong answer it would still accept |
|---|---|
| exact failed `57014` | The correct `JOB_FAILED_57014` outcome with a wrong unasserted terminal-event detail. |
| completed success | The correct `VALID_SUBMITTED` outcome with a wrong terminal-event timestamp or `fromState`. |
| replay failure | The correct `REPLAY_FAILURE` outcome with an incorrect unasserted successful-job terminal-event detail. |
| missing job | The correct `INVALID` outcome and reason with an unasserted null-row field changed. |
| mismatched identity | The two expected identity reasons while an unasserted mismatched field is wrong. |

Those are probe coverage limits, not accepted production evidence: the emitted
summary carries the additional fields so a CI artifact can expose them.

### Follow-up gates and boundary

| command | result |
|---|---|
| `bash -n deploy/delivery-test.sh` | exit 0 |
| `node tools/delivery-test-tests/check-delivery-test.mjs` | exit 0 — export-poll/file-GET and token-refresh fixtures passed |
| `TIDE_DELIVERY_TEST_LIBRARY_ONLY=1 TIDE_F35_SUMMARY_SERIALIZATION_PROBE=1 source deploy/delivery-test.sh` | exit 0; fail-closed serialization output above |
| `TIDE_DELIVERY_TEST_LIBRARY_ONLY=1 TIDE_F35_FOLLOWUP_CLASSIFIER_PROBE=1 source deploy/delivery-test.sh` | exit 0; five classifier decoys passed |
| deliberate classifier expected-outcome override | exit 1; exact red output above |
| `pnpm brief-language-check` | exit 0 — 46 handoff documents, 2 exempted; closest to threshold 14.1% |
| `pnpm lint` | exit 0 |
| `pnpm typecheck` | exit 0 |

All follow-up commands used the pinned Node `v22.18.0` and a bounded alarm.
The full delivery test was deliberately not rerun in this follow-up, exactly as
instructed; the next cluster run must be the founder's single push. The new
diagnostic's live classification, the post-fix CI behavior, and whether the
runner's valid-submit failure is `JOB_FAILED_57014`, `WORKER_LOST`, another
named failure, or invalid evidence remain CI-unproven. No product behavior was
diagnosed or changed.

The banned dependency lines are the committed negative fixture's expected
diagnostic; the enclosing command exited 0.

## CI boundary and handback

The decisive runner observation remains unproven until the founder pushes the
branch. In particular, this local control is not a same-run causal A/B test;
it only demonstrates that the database observer reaches the intended queue
identity and that the expected-code control fails without raw detail polling.
No local result justifies inferring the Ubuntu runner's behaviour. The report
verdict therefore remains `CI_UNPROVED`, and the restored default leg is also
locally unproven because of Keycloak image/rollout availability.

The branch commit and final cleanup receipt are supplied in the handback. The
worktree Compose PostgreSQL service used for the API suite was disposed after
the gates; the delivery script disposed both disposable k3d runs. No stray
`tsx.*src/main.ts` or `node.*apps/api` process was left running.

## Acceptance follow-up — one restored attempt at `fa66a55`

The existing worktree was clean at `fa66a55` before this attempt. The host
shell did not select `.nvmrc` automatically (`node --version` was
`v24.15.0`), so the required command was executed through the verified
`fnm exec --using 22.18.0` runtime; both `node --version` and `pnpm --version`
reported `v22.18.0` and `11.18.0`.

Exactly one restored/default attempt was run, with no control override:

```text
TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh
```

Operationally it was invoked as
`fnm exec --using 22.18.0 -- env TIDE_INGRESS_PORT=18080 ./deploy/delivery-test.sh`
and bounded to 1,800 seconds. It reached the API amd64 image, web amd64
image, API ARM64 compatibility image, and then stopped while building the web
ARM64 compatibility image. The build's Node 22 process reported the external
registry connection termination:

```text
TypeError: terminated
    at Fetch.onAborted (node:internal/deps/undici/undici:11132:53)
    ...
    [cause]: SocketError: other side closed
      code: 'UND_ERR_SOCKET'
...
Node.js v22.18.0
ERROR: failed to build: failed to solve: process "/bin/sh -c corepack enable   && corepack prepare pnpm@11.18.0 --activate   && pnpm install --frozen-lockfile   && pnpm --filter web build" did not complete successfully: exit code: 1
[delivery-test] FAILED at line 4632: docker build --platform linux/arm64 --build-arg "TIDE_REVISION=$BUILD_REVISION" --file "$REPOSITORY_ROOT/apps/web/Dockerfile" --tag "$WEB_ARM64_IMAGE" "$REPOSITORY_ROOT"
[delivery-test] cleaning Helm release and namespace
[delivery-test] removed the images tagged delivery-fa66a55
[delivery-test] cleanup completed after failure (exit 1)
F35_FOLLOWUP_EXIT=1 F35_FOLLOWUP_WALL_SECONDS=912
```

No `F35_SUMMARY` was emitted because the run never created the disposable
cluster or deployed the API. This is a web-image build/network blocker, not an
F35 `BUSINESS_REFUSAL_OBSERVED`, `JOB_FAILED_57014`, or `INVALID` observation.
Per the acceptance instruction, no second restored attempt was made. The
normal F35 observer path and later delivery proofs therefore remain unproven
locally. The attempt's delivery log is outside the repository at
`/private/tmp/f35-delivery-followup.log`.

## Acceptance follow-up — summary serialization is fail-closed

The acceptance reproduction identified that the previous fallback printed an
`INVALID` summary but returned zero and left the internal outcome as
`BUSINESS_REFUSAL_OBSERVED`. The fix adds `F35_SUMMARY_SERIALIZATION_FAILED`
state, resets the internal outcome to `INVALID`, replaces all prior invalid
reasons with only `SUMMARY_SERIALIZATION_FAILED`, sets `F35_FORCED_FAILURE=1`,
marks the summary emitted, and returns nonzero. A repeated call after this
failure also returns nonzero. The business-success path now checks and
propagates the emitter result, so it cannot continue to the later delivery
proofs after summary serialization fails.

The focused control is available through the existing sourced-library mode:
`TIDE_DELIVERY_TEST_LIBRARY_ONLY=1 TIDE_F35_SUMMARY_SERIALIZATION_PROBE=1`.
It deliberately corrupts one retained JSON witness. The fixed source produced
this exact output and exit 0 for the probe command:

```text
F35_SUMMARY {"diagnostic":"F35","observer":"database","observationOutcome":"INVALID","invalidReasons":["SUMMARY_SERIALIZATION_FAILED"]}
F35_SERIALIZATION_PROBE_EXIT=1
F35_INTERNAL_OUTCOME=INVALID
F35_INTERNAL_REASONS=SUMMARY_SERIALIZATION_FAILED
```

The watched-red control used the same library probe but overrode the sourced
emitter with the pre-fix behavior: it printed the invalid fallback and returned
zero. The probe caught that and made the command fail with this exact output:

```text
F35_SUMMARY {"diagnostic":"F35","observer":"database","observationOutcome":"INVALID","invalidReasons":["SUMMARY_SERIALIZATION_FAILED"]}
F35_SERIALIZATION_PROBE_EXIT=0
F35_INTERNAL_OUTCOME=BUSINESS_REFUSAL_OBSERVED
[delivery-test] F35 summary serialization probe expected a nonzero emitter result
F35_BROKEN_CONTROL_EXIT=1
```

No product/API or delivery run was repeated for this isolated shell-control
correction. Final focused checks were run with Node `v22.18.0`:

```text
delivery-test fixtures distinguish export poll and file-GET failures, one-refresh recovery, and refresh failure.
$ node tools/brief-language-check.mjs
Brief language check passed: 46 handoff documents, 2 exempted.
```

`bash -n deploy/delivery-test.sh`, `git diff --check`, and the focused library
control all passed after the correction; the full API and delivery results
remain the ones recorded above.

## CI attribution — 2026-08-27

Founder push run `33024265612` exercised exact SHA `07d65e0`. `validate`,
`images`, and `Gate 1 fixture and browser parity` passed. `Kubernetes delivery
path` failed, and the authoritative final line was
`cleanup completed after failure (exit 1)`.

The no-detail-poll minimum-cash leg completed with
`observationOutcome=BUSINESS_REFUSAL_OBSERVED`: exact job `completed`, terminal
and final ingress `DRAFT / MIN_CASH_COMMENT_REQUIRED`, zero detail polls before
terminal, one final detail GET, exactly two sampled resolver sessions, stable
API/PostgreSQL pod UIDs and zero restarts. It took 31,862 ms.

The following valid-submit leg retained the old detail-GET polling path. Four
GETs each timed out at 20 seconds. The next readable response was `DRAFT`, and
the new exact-row observer emitted:

```text
F35_FOLLOWUP_SUMMARY {"diagnostic":"F35","leg":"valid-submit","observer":"database","elapsedMs":198206,"postHttpStatus":201,"postClaimShape":"PROCESSING_CLAIM","jobRowCount":1,"jobState":"failed","jobOutputCode":"57014","submissionState":"DRAFT","claimEventCount":1,"terminalEventCount":1,"terminalEventFromState":"PROCESSING","terminalEventToState":"DRAFT","terminalEventFailureCode":"WORKER_LOST","latestEventFailureCode":"WORKER_LOST","observationOutcome":"JOB_FAILED_57014","reasons":[],"invalidReasons":[]}
```

The committed log holds the full non-secret submission, job and event IDs.
They are omitted from the shortened line above because the identity checks are
already represented by `jobRowCount=1`, `claimEventCount=1` and the empty
reason arrays. This run closes F35's attribution question. It does not yet
separate product cost from load added by the valid leg's own repeated detail
GETs; that requires one observer-only valid-submit run, not another run of this
same revision.
