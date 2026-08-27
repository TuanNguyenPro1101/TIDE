F36_CI_ACCEPTED=YES — GitHub Actions run `33036028687` passed all four jobs on exact SHA `3ec662906548f69852a6dec746f1afc2f688e175`; the runner-side zero-detail valid-submit observer returned `VALID_SUBMITTED`.
F36_PRODUCT_PATH_CHANGED=NO — only `deploy/delivery-test.sh` and this report changed; no application, package, product, Helm, workflow, demo, or threshold path changed.

# F36 — observe the valid queued submit without loading the API that is doing it

## CI acceptance — 2026-08-27

Founder push run [`33036028687`](https://github.com/TuanNguyenPro1101/TIDE/actions/runs/33036028687)
tested exact feature SHA `3ec662906548f69852a6dec746f1afc2f688e175`.
`validate`, `images`, `Gate 1 fixture and browser parity`, and `Kubernetes
delivery path` all completed successfully. The delivery job ran from
2026-08-27 03:33:20Z to 03:46:04Z and ended with the authoritative line
`[delivery-test] completed and cleaned up`.

The runner produced these acceptance witnesses:

- The F35 minimum-cash control used zero pre-terminal detail GETs, observed the
  exact job `completed`, reached `DRAFT / MIN_CASH_COMMENT_REQUIRED`, sampled a
  maximum of two active resolver sessions, retained stable API/PostgreSQL pod
  UIDs with zero restarts, and classified `BUSINESS_REFUSAL_OBSERVED` with no
  invalid reasons.
- The F36 valid-submit leg used zero pre-terminal detail GETs and classified
  `VALID_SUBMITTED` after 33,197 ms. Its exact pg-boss job completed with no
  output failure code; the exact terminal event was `PROCESSING -> SUBMITTED`;
  maximum active resolver sessions was two; pod UIDs and restart counts were
  stable; and only then did one final detail GET return HTTP 200 / `SUBMITTED`.
  The summary carried `round: "F36"` and no invalid reasons.
- The forced idempotent replay passed immediately after the valid submit. Every
  later delivery proof ran: D65 partial refusal and exact A/B/C consolidation,
  provenance for B31/B32, non-computing approval refusal, template paths, both
  XLSX and PDF exports, production-header rejection, and the SPA bundle.

This run supports observer amplification as a plausible contributor under the
measured runner conditions: the prior run failed the valid job with `57014`
while four detail GETs overlapped it; this exact run removed those reads and the
job completed. It does not establish necessity or causality, prove that the
reads were the sole cause, or establish a general capacity limit from one green
run. No product performance change shipped in F36.

## Round identity and scope

This round was run in `/Users/zik/TIDE-f36-valid-observer` on branch
`feature/f36-valid-observer`.

| item | value |
|---|---|
| round base (`ROUND_BASE_SHA`) | `e2d8c796524734404e5d3857a3fb5feac5383dd7` |
| starting branch | `main` |
| changed files | `deploy/delivery-test.sh`, `founder docs/REPORT-F36.md` |
| frozen tag | `poc-demo-1` → `e3756574ddad3b60aeb9e9fdf8f523762dfe2a36` |
| Node | `v22.18.0` |
| pnpm | `11.18.0` |

The original F35 behavior, including its `F35_SUMMARY` and serialization
contract, remains on the default `F35` classifier path. F36 extends the same
structured follow-up emitter and retains its machine-readable prefix
`F35_FOLLOWUP_SUMMARY`; the JSON now carries `round: "F36"` for the new path.

No delivery test was run locally. The F36 brief reserves the one delivery
execution for the founder's push because the question is runner-specific.

## Observer shape

The forced valid-submit leg no longer calls `wait_until_submitted` or performs a
submission-detail GET before the queue reaches a terminal record. It now:

1. captures fresh API/PostgreSQL pod UID and restart witnesses and PostgreSQL
   cgroup counters immediately before the valid POST;
2. records time zero immediately before `curl` starts;
3. verifies the HTTP `201` response and exact `PROCESSING` claim whose event id
   is the new idempotency key/job id;
4. polls one owner-connected SQL observer query for the exact
   `pgboss.job(name = 'tide-submit-recalc', id = <idempotency key>)` row;
5. joins that exact row to the tenant/submission data identity, claim event,
   submission row, terminal event and latest event, and samples active resolver
   sessions using the retained F35 runtime-role/query markers;
6. captures the second pod/cgroup witness immediately after the terminal
   record; and
7. only after a valid `SUBMITTED` database record makes exactly one final
   authenticated detail GET, requiring HTTP 200 and `SUBMITTED`.

Every observer sample uses PostgreSQL `statement_timeout=1000`. Its
`kubectl exec --request-timeout` is `min(5 seconds, remaining absolute
deadline)`. A completed sample is followed by a 2,000 ms delay while the job is
live; this is reported as `pollDelayMs`, not as a start-to-start cadence. The
absolute deadline is 120,000 ms from the timestamp before the POST, and a
terminal query that completes at or beyond that deadline is invalid. No
pre-terminal detail GET is allowed (`detailPollsBeforeTerminal=0`).

The summary retains the F35 identity and event fields and adds:

```text
round
sampleCount
pollDelayMs
deadlineMs
detailPollsBeforeTerminal
maxActiveResolverSessions
podWitness.beforeValidPost
podWitness.afterTerminal
postgresCgroup.before
postgresCgroup.after
postgresCgroup.delta
postgresCgroup.unavailableReason
jobRetryCount
jobStartedOn
jobCompletedOn
finalDetailGetCount
finalIngressHttpStatus
finalIngressState
finalIngressFailureCode
```

The legacy `cadenceMs: 2000` is retained only for F35-compatible consumers;
it is not described as a start-to-start measurement.

The classifier is fail-closed. It accepts `VALID_SUBMITTED` only for the exact
completed job, exact claim, one `PROCESSING -> SUBMITTED` event, current
`SUBMITTED` state, zero pre-terminal detail GETs, exactly two active resolver
sessions, valid bracket witnesses and no invalid reason. A failed exact job
with object output code `57014` is classified as `JOB_FAILED_57014` without
waiting for a submission terminal event, but it is still subject to every F36
experimental-condition gate. Live pg-boss states remain nonterminal. DRAFT
terminal events retain the F35 `DRAFT_WORKER_LOST` / `DRAFT_FAILURE` split.
Missing, malformed, ambiguous, mismatched or failed observer evidence is
`INVALID`. No query text, token, URL, password, workbook JSON, cell value, raw
pg-boss output or full response body is emitted.

## Watched-red control

The committed sourced-library control has nine independently distinguishable
cases: zero-detail success, one-detail success-shaped decoy, exact failed
`57014`, missing identity, mismatched identity, resolver concurrency one,
resolver concurrency three, changed pod UID, and changed pod restart count.

The deliberate break set
`TIDE_F36_OBSERVER_PROBE_EXPECTED_SUCCESS_DETAIL_POLLS=1`, so the genuine
zero-detail success was expected to have one detail poll. The command was
bounded to 60 seconds, exited 1, and emitted this exact output:

```text
F35_FOLLOWUP_SUMMARY {"diagnostic":"F35","leg":"valid-submit","observer":"database","submissionId":"00000000-0000-4000-8000-00000000f360","jobId":"00000000-0000-4000-8000-00000000f361","elapsedMs":25,"postHttpStatus":201,"postClaimShape":"PROCESSING_CLAIM","jobRowCount":1,"jobState":"completed","jobOutputCode":null,"submissionState":"SUBMITTED","claimEventCount":1,"claimEventId":"00000000-0000-4000-8000-00000000f361","terminalEventCount":1,"terminalEventId":"00000000-0000-4000-8000-00000000f365","terminalEventFromState":"PROCESSING","terminalEventToState":"SUBMITTED","terminalEventFailureCode":null,"latestEventId":"00000000-0000-4000-8000-00000000f365","latestEventFailureCode":null,"observationOutcome":"VALID_SUBMITTED","reasons":[],"invalidReasons":[],"round":"F36","sampleCount":1,"cadenceMs":2000,"pollDelayMs":2000,"deadlineMs":120000,"detailPollsBeforeTerminal":0,"maxActiveResolverSessions":2,"jobRetryCount":0,"jobStartedOn":"2026-08-27T00:00:00.000Z","jobCompletedOn":"2026-08-27T00:00:01.000Z","finalDetailGetCount":1,"finalIngressHttpStatus":200,"finalIngressState":"SUBMITTED","finalIngressFailureCode":null,"podWitness":{"beforeValidPost":{"api":[{"name":"api-1","uid":"00000000-0000-4000-8000-00000000f366","restartCount":0}],"postgres":[{"name":"pg-1","uid":"00000000-0000-4000-8000-00000000f367","restartCount":0}]},"afterTerminal":{"api":[{"name":"api-1","uid":"00000000-0000-4000-8000-00000000f366","restartCount":0}],"postgres":[{"name":"pg-1","uid":"00000000-0000-4000-8000-00000000f367","restartCount":0}]}},"postgresCgroup":{"before":{"nrThrottled":1,"throttledUsec":2},"after":{"nrThrottled":2,"throttledUsec":4},"delta":{"nrThrottledDelta":1,"throttledUsecDelta":2},"unavailableReason":null}}
[delivery-test] F36 observer-contract probe mismatch case=completed-zero-detail
F36_BROKEN_CONTROL_EXIT=1
```

After restoring the default expectation, the exact final line was:

```text
[delivery-test] F36 observer-contract probe passed: zero-detail success and eight distinct fail-closed decoys.
```

The restored cases produced these exact outcome/reason witnesses:

| case | outcome | ordered reasons | detail polls | resolver sessions |
|---|---|---|---:|---:|
| `completed-zero-detail` | `VALID_SUBMITTED` | `[]` | 0 | 2 |
| `completed-one-detail` | `INVALID` | `[DETAIL_POLLS_BEFORE_TERMINAL_NONZERO]` | 1 | 2 |
| `failed-57014` | `JOB_FAILED_57014` | `[]` | 0 | 2 |
| `missing-identity` | `INVALID` | `[JOB_DATA_IDENTITY_MISMATCH]` | 0 | 2 |
| `mismatched-identity` | `INVALID` | `[JOB_ID_OR_NAME_MISMATCH]` | 0 | 2 |
| `concurrency-one` | `INVALID` | `[RESOLVER_CONCURRENCY_NOT_TWO]` | 0 | 1 |
| `concurrency-three` | `INVALID` | `[RESOLVER_CONCURRENCY_NOT_TWO]` | 0 | 3 |
| `pod-uid-changed` | `INVALID` | `[POD_UID_OR_RESTART_CHANGED]` | 0 | 2 |
| `pod-restart-changed` | `INVALID` | `[POD_UID_OR_RESTART_CHANGED]` | 0 | 2 |

All nine summaries carried the exact synthetic submission/job identity and
before/after pod witnesses required by the control. The success case also
carried one final HTTP 200 `SUBMITTED` read; the failed job carried retry count
2 and did not require a terminal submission event.

## Existing F35 controls

The existing F35 controls were rerun after the F36 changes.

The serialization probe remained fail-closed. Exact output:

```text
F35_SUMMARY {"diagnostic":"F35","observer":"database","observationOutcome":"INVALID","invalidReasons":["SUMMARY_SERIALIZATION_FAILED"]}
F35_SERIALIZATION_PROBE_EXIT=1
F35_INTERNAL_OUTCOME=INVALID
F35_INTERNAL_REASONS=SUMMARY_SERIALIZATION_FAILED
```

The existing classifier probe exited 0 and retained its distinct failed
`57014`, completed success, missing job, mismatched identity and replay-failure
cases. Its exact final line was:

```text
[delivery-test] F35 follow-up classifier probe passed: failed 57014, completed success, replay failure, missing job, and mismatched identity are distinct.
```

The default F35 path therefore does not receive the F36-only fields, and the
F35 serialization failure still returns nonzero with internal outcome
`INVALID`.

## Fixture blind spots

The control deliberately asserts the experimental gates and classification
contract, not every scalar in the emitted record. A fixture that still accepts
the following wrong answer is not evidence for those unasserted fields:

| fixture | wrong answer it would still accept |
|---|---|
| `completed-zero-detail` | A `VALID_SUBMITTED` summary with an incorrect `sampleCount`, job timestamps, cgroup values, legacy `cadenceMs`, or terminal-event scalar, provided the asserted outcome, IDs, retry, detail count, concurrency, pod witnesses and final read remain correct. |
| `completed-one-detail` | An `INVALID` summary with the exact dedicated detail-count reason but incorrect unasserted timestamps, cgroup fields or other F35 scalars. It cannot accept the one-detail case as success. |
| `failed-57014` | A `JOB_FAILED_57014` summary with wrong unasserted timestamp/cgroup/output-detail fields, provided the exact failed-job outcome, retry, identity and experimental gates remain. It intentionally does not require a submission terminal event. |
| `missing-identity` | The exact identity-mismatch outcome/reason while an unasserted job/output/event scalar is wrong. It cannot accept a success outcome for the missing identity. |
| `mismatched-identity` | The exact job/name mismatch outcome/reason while an unasserted secondary field is wrong. |
| `concurrency-one` | The exact concurrency reason while unasserted job/timestamp/cgroup fields are wrong. |
| `concurrency-three` | The exact concurrency reason while unasserted job/timestamp/cgroup fields are wrong. |
| `pod-uid-changed` | The exact pod-change reason while unasserted cgroup/timestamp fields are wrong; the pod before/after witness itself is asserted. |
| `pod-restart-changed` | The exact pod-change reason while unasserted cgroup/timestamp fields are wrong; the increased restart witness itself is asserted. |

The production classifier still validates the F35 identity, state, output,
claim, terminal-event and latest-event fields before assigning an outcome; the
blind spots above describe only what this pure library control would not catch
if the emitted secondary evidence were corrupted.

## Verification commands and exits

Every command below used Node `22.18.0` and a bounded alarm where the command
could run longer than a shell parse. No full delivery test was run.

| command | exit/result |
|---|---|
| `bash -n deploy/delivery-test.sh` | `0` |
| `node tools/delivery-test-tests/check-delivery-test.mjs` | `0` — `delivery-test fixtures distinguish export poll and file-GET failures, one-refresh recovery, and refresh failure.` |
| `TIDE_DELIVERY_TEST_LIBRARY_ONLY=1 TIDE_F35_SUMMARY_SERIALIZATION_PROBE=1 source deploy/delivery-test.sh` | `0`; the inner serialization assertion returned `1` as designed and the outer probe passed. |
| `TIDE_DELIVERY_TEST_LIBRARY_ONLY=1 TIDE_F35_FOLLOWUP_CLASSIFIER_PROBE=1 source deploy/delivery-test.sh` | `0` |
| `TIDE_DELIVERY_TEST_LIBRARY_ONLY=1 TIDE_F36_OBSERVER_CONTRACT_PROBE=1 TIDE_F36_OBSERVER_PROBE_EXPECTED_SUCCESS_DETAIL_POLLS=1 source deploy/delivery-test.sh` | `1` as watched red; `F36_BROKEN_CONTROL_EXIT=1`. |
| `TIDE_DELIVERY_TEST_LIBRARY_ONLY=1 TIDE_F36_OBSERVER_CONTRACT_PROBE=1 source deploy/delivery-test.sh` | `0` |
| `pnpm brief-language-check` | `0` — `Brief language check passed: 47 handoff documents, 2 exempted.` |
| `pnpm lint` | `0` — ESLint and boundary/design/display-string fixtures passed. |
| `pnpm typecheck` | `0` — all six participating workspaces passed. |
| `git diff --check` | `0` before report creation. |

The focused guard also ran with exit 0 and printed:

```text
delivery-test fixtures distinguish export poll and file-GET failures, one-refresh recovery, and refresh failure.
```

The full API suite was not run in this instrument-only round: no package or API
source was touched, and the F36 brief's required verification set is the shell
guard, F35/F36 probes, language check, lint and typecheck. This is not being
presented as new API-suite evidence; the existing F35 report's prior API result
remains separate evidence.

## Causal and CI boundary

If the founder's one runner execution reaches the observer and produces
`VALID_SUBMITTED`, that demonstrates that the zero-detail observer can deliver
this path on that runner and supports the observer-amplification explanation.
It does **not** prove causality or prove that the old detail GETs alone caused
the earlier failure. If the exact valid job instead produces `JOB_FAILED_57014`
before any detail GET, observer amplification was not necessary for that run.
If image build, cluster/bootstrap rollout, or the earlier minimum-cash leg
stops first, the result is `UNREACHED_INFRASTRUCTURE`, not either branch of the
F36 question; no automatic rerun should be requested.

The valid-submit observer result, the one final ingress detail read in a real
cluster, all later delivery proofs, and the runner-side causal interpretation
remain CI-only and unproven locally. No local synthetic probe can substitute
for that run.

## Acceptance follow-up — actual function-flow control

The original nine-case F36 control remains useful unit-level classifier
coverage, but it did not execute `f36_observe_valid_submit`. This follow-up adds
a separate bounded sourced-library control that invokes that real function.
Within a subshell it overrides only the clock, observer query, pod/cgroup
capture, sleep and `curl` functions. It supplies synthetic exact-job rows for
the real polling loop and records every call in files so shell command
substitutions cannot hide the ordering.

The restored actual-flow cases prove:

| case | result and call-order witness |
|---|---|
| live job `created -> retry -> active -> completed` | `VALID_SUBMITTED`; `query:created,sleep:2,query:retry,sleep:2,query:active,sleep:2,query:completed,pod,cgroup,curl:final`; exactly one final HTTP 200/SUBMITTED GET and no earlier `curl` |
| terminal query completes at exactly 120,000 ms | `INVALID`; reasons begin with `OBSERVER_DEADLINE_EXCEEDED`; `query:completed` only and zero final GETs |
| failed exact job with output `57014`, resolver maximum 1 | `INVALID`; `RESOLVER_CONCURRENCY_NOT_TWO`; `query:failed,pod,cgroup` and zero final GETs, so the validity gate overrides the otherwise accepted failed-job outcome |
| stable completed pod witness | exact stable before/after witness; final read only in the success case |
| changed UID | `INVALID`; `POD_UID_OR_RESTART_CHANGED`; no final GET |
| changed restart count | `INVALID`; `POD_UID_OR_RESTART_CHANGED`; no final GET |
| precise precondition plus nonnumeric start time | `INVALID`; `PRECONDITION_CAPTURE_FAILED` is preserved as the first reason, with zero observer-query/detail calls |

The deadline case also records the expected fail-closed secondary reasons
`POD_WITNESS_INVALID` and `RESOLVER_CONCURRENCY_NOT_TWO`: the terminal sample is
rejected before it can become a valid terminal observation, so no after-terminal
pod witness or resolver maximum exists. The required deadline reason is still
first and explicit. The precondition case is the focused regression assertion
for the earlier bug where an empty/invalid clock replaced a more precise
precondition reason; the code now assigns `OBSERVER_CLOCK_INVALID` only when no
earlier reason exists.

The temporary source break inserted a `curl` before the first observer sample.
The real-flow control caught the call-order violation. This is the exact
watched-red output; the source line was removed before the restored run and is
not in the commit:

```text
[delivery-test] F36 actual-flow probe mismatch case=live-no-detail rc=0 outcome=VALID_SUBMITTED reasons= callOrder=curl:before-terminal,query:created,sleep:2,curl:before-terminal,query:retry,sleep:2,curl:before-terminal,query:active,sleep:2,curl:before-terminal,query:completed,pod,cgroup,curl:final curlCount=1 break=DETAIL_GET_BEFORE_TERMINAL
F36_ACTUAL_FLOW_BROKEN_CONTROL_EXIT=1
```

The focused reason-preservation assertion was also watched red by temporarily
restoring the old unconditional clock assignment. Exact output:

```text
[delivery-test] F36 actual-flow probe reason-preservation mismatch rc=1 reasons=OBSERVER_CLOCK_INVALID,POD_WITNESS_INVALID,SAMPLE_COUNT_INVALID,RESOLVER_CONCURRENCY_NOT_TWO,OBSERVER_DEADLINE_EXCEEDED,OBSERVER_SAMPLE_INVALID callOrder=
F36_REASON_BROKEN_CONTROL_EXIT=1
```

That source break was removed before the restored run. The restored run keeps
`PRECONDITION_CAPTURE_FAILED` as the first reason and does not replace it with
`OBSERVER_CLOCK_INVALID`.

The restored actual-flow control exited 0 with this exact final line:

```text
[delivery-test] F36 actual-flow probe passed: live-state ordering, final-read ordering, deadline, failed-job gates, pod brackets, and precondition reason preservation.
```

## Acceptance follow-up commands

All follow-up commands used Node `v22.18.0`, and the sourced probes were
bounded. The full delivery test was not run, as required by F36.

| command | result |
|---|---|
| `bash -n deploy/delivery-test.sh` | exit 0 |
| `node tools/delivery-test-tests/check-delivery-test.mjs` | exit 0 — export poll/file GET and token-refresh fixtures passed |
| `TIDE_DELIVERY_TEST_LIBRARY_ONLY=1 TIDE_F35_SUMMARY_SERIALIZATION_PROBE=1 source deploy/delivery-test.sh` | exit 0; serialization remains fail-closed |
| `TIDE_DELIVERY_TEST_LIBRARY_ONLY=1 TIDE_F35_FOLLOWUP_CLASSIFIER_PROBE=1 source deploy/delivery-test.sh` | exit 0 |
| `TIDE_DELIVERY_TEST_LIBRARY_ONLY=1 TIDE_F36_OBSERVER_CONTRACT_PROBE=1 source deploy/delivery-test.sh` | exit 0; the original eight classifier decoys remain green |
| `TIDE_DELIVERY_TEST_LIBRARY_ONLY=1 TIDE_F36_OBSERVER_ACTUAL_FLOW_PROBE=1 source deploy/delivery-test.sh` | exit 0; the actual function-flow control above is green |
| same actual-flow probe with temporary early-detail `curl` source break | exit 1; exact red output above |
| `pnpm brief-language-check` | exit 0 — 47 handoff documents, 2 exempted |
| `pnpm lint` | exit 0 |
| `pnpm typecheck` | exit 0 |
| `git diff --check` after restoring the temporary source break | exit 0 |

No API/package test was run in this delivery-instrument follow-up; no API or
package source changed. This is not new API-suite evidence.

## Final handback

The follow-up commit is recorded after this report is updated. Before handoff I
will verify that the round diff contains only the two allowed files, that the
frozen tag still resolves to
`e3756574ddad3b60aeb9e9fdf8f523762dfe2a36`, and that the worktree is clean after
commit. `tools/agent/dispose.sh` and the stray API/container/port checks are
part of the final cleanup receipt.
