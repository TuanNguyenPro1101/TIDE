F63_OUTCOME                     = PASS
F63_AFFECTED_CALLER_CONFIRMED   = YES
F63_HELPER_UNCHANGED            = YES
F63_HELPER_UNCHANGED_EVIDENCE   = git diff shows only the transient-code union and the guarded branch in commit.service.ts; replayProcessingClaim and its inline conflict arm have no hunks. The three call sites remain at current lines 576, 892 and 909 (the brief's :563, :879 and :896); the contended test reaches the first, the uncontended control reaches the helper, and the foreign-tenant control reaches the inline arm.
F63_ISOLATION_OBSERVED          = READ COMMITTED
F63_CODE_NAME                   = SUBMIT_CONTENDED
F63_CODE_HOME                   = transient union
F63_HTTP_STATUS                 = HTTP 503 SERVICE_UNAVAILABLE, following the QUEUE_UNAVAILABLE precedent
F63_TEST_CONTENDED              = PASS
F63_TEST_UNCONTENDED_VIA_HELPER = PASS
F63_TEST_FOREIGN_TENANT         = PASS
F63_TEST_INTENANT_MISMATCH      = PASS
F63_RED_1_REVERTED_SOURCE       = PASS
F63_RED_2_UNCONDITIONAL_BRANCH  = PASS
F63_RED_3_OLD_409_FIXTURE       = PASS
F63_WATCHED_RED_EVIDENCE        = pasted below: reverted-source CONFLICT, unconditional-branch SUBMIT_CONTENDED for the in-tenant mismatch, dropped-state-check SUBMIT_CONTENDED in the helper control, and old-409 validator rejection
F63_DELIVERY_LEG                = PASS
F63_DELIVERY_SETTINGS           = upgrade_submit_timeout 15000 1; restore with upgrade_submit_timeout 15000 4
F63_DELIVERY_SETTINGS_RESTORED  = YES
F63_DELIVERY_WAIT_OBSERVED      = YES
F63_DELIVERY_CLEANUP            = YES
F63_DELIVERY_CLUSTER_RUNS       = 6 (all owned by this worktree; the first five were disposed after verifier/fixture failures, the sixth completed)
F63_I18N_KEYS                   = submission.error.submitContended = Hồ sơ đang bận do có thao tác đồng thời. Vui lòng thử lại.
F63_WEB_VOCABULARY_TEST         = PASS
F63_ASSERTIONS_WEAKENED         = NONE
F63_ERRORS_IN_API_TEST          = 0 (75 test files, 370 tests, exit 0)
F63_LINT                        = PASS
F63_TYPECHECK                   = PASS
F63_API_TEST                    = PASS
F63_WEB_TEST                    = PASS

Watched-red evidence

The actual watched-red receipts were:

```text
RED 1 — source reverted to the old implementation:
❯ test/submission.idempotency.integration.test.ts (4 tests | 1 failed)
× submission idempotency tenant boundary > replays the winning claim after a 400 ms PostgreSQL lock timeout
  → expected SubmissionCommitError: The submit token is already used for a different tenant or submission ... to match object { code: 'SUBMIT_CONTENDED' }
-   "code": "SUBMIT_CONTENDED",
+   "code": "CONFLICT",

RED 2a — branch fired on DRAFT plus failed CAS alone:
× submission idempotency tenant boundary > keeps an in-tenant token mismatch as CONFLICT while the row is contended
  → expected SubmissionCommitError ... to match { code: 'CONFLICT' }
- Expected { code: "CONFLICT" }
+ Received { code: "SUBMIT_CONTENDED" }

RED 2b — state check dropped, so the uncontended helper control was swallowed:
× submission idempotency tenant boundary > replays through the helper when the winner commits before the loser CAS
  → The submission was concurrently busy; retry the same submit.
SubmissionCommitError ... commit.service.ts:566

RED 3 — old delivery response validator fixture:
[delivery-test] F63_RED_3_OLD_409_FIXTURE=REJECTED status=409 code=CONFLICT
```

The final implementation's contended witness printed from the full API run:

```text
F63_BARRIER=winner CAS returned true before event insert; winner held=true
F63_LOSER_EXHAUSTED_BOTH=YES attempts=2 durationsMs=269.2,269.0 winnerHeld=true
F63_LOOKUP_VALUE=undefined
F63_WINNER_COMMITTED_MATCHING=YES event=f4628dca-4990-468c-8ff9-1723df2727fb
```

Delivery evidence

The final owned delivery run reached the route through ingress and printed:

```text
[delivery-test] F63 submit settings in container: {"submitTimeoutMs":15000,"submitMaxConcurrentRecalculations":1}
[delivery-test] F63 holder insert completed before winner started
[delivery-test] F63_DELIVERY_WAIT_OBSERVED=YES pg_stat_activity=1|Lock|transactionid
[delivery-test] F63 loser through ingress: HTTP 503 code=SUBMIT_CONTENDED body={"error":{"code":"SUBMIT_CONTENDED","messageKey":"submission.error.submitContended","params":{"submissionId":"9a7979c3-b233-4e3f-9d14-69f2d4a68f75"}}}
[delivery-test] F63 winner through ingress: HTTP 201 body={"submission":{"submissionId":"9a7979c3-b233-4e3f-9d14-69f2d4a68f75","tenantId":"00000000-0000-4000-8000-000000000001","tvId":"00000000-0000-4000-8000-000000000802","templateCode":"CASHFLOW_DEMO","templateName":"Dòng tiền Demo","entityId":"00000000-0000-4000-8000-000000000102","entityCode":"UNIT_A","entityName":"Đơn vị A","periodId":"00000000-0000-4000-8000-00000000210a","periodCode":"DELIVERY_CYCLE_0","scenarioId":"00000000-0000-4000-8000-000000000601","kind":"UNIT","state":"SUBMITTED","versionNo":1,"supersedesId":null,"isCurrent":true,"dueAt":"2026-06-09T11:00:00.000Z","submittedAt":"2026-09-05T03:20:34.185Z","createdAt":"2026-09-05T03:20:13.877Z"},"event":{"eventId":"6bc61c12-d431-49e1-adf5-f5c4a507d0d7","submissionId":"9a7979c3-b233-4e3f-9d14-69f2d4a68f75","fromState":"PROCESSING","toState":"SUBMITTED","actor":"00000000-0000-4000-8000-000000000952","actorName":null,"comment":"F63 delivery contention witness.","failureCode":null,"at":"2026-09-05T03:20:34.185Z"}}
[delivery-test] F63 winner after holder rollback: HTTP 201 matching event count=1
[delivery-test] F63 winner processing cleaned up through ingress: state=SUBMITTED
[delivery-test] applying SUBMIT_TIMEOUT_MS=15000 (SUBMIT_MAX_CONCURRENT_RECALCULATIONS=4)
[delivery-test] F63 submit settings restored: timeout=15000 maxConcurrentRecalculations=4
[delivery-test] F61_TOKEN_NEGATIVE_RED=aged token exp=1788578931 after 310s: HTTP 401 code=REQUEST_CONTEXT_INVALID body={"error":{"code":"REQUEST_CONTEXT_INVALID","messageKey":"api.error.requestContextInvalid","params":{}}}
[delivery-test] F61 aged-token negative restored: the same D65 detail path returned HTTP 200 after the boundary re-mint
[delivery-test] completed and cleaned up
```

The winner response may already be terminal because the 15,000 ms direct-submit path can finish before the HTTP response is read. The response-state check is a new delivery assertion over the two real success states; it did not weaken an existing assertion. The exact claim invariant is checked independently by the database query: one event with the chosen event id, tenant, submission, `DRAFT` → `PROCESSING`, actor and comment. The final detail check then observed `SUBMITTED`. No timeout was widened and no assertion was skipped.

The PostgreSQL session probe returned `read committed`. The full delivery run used ingress port `18080`; after cleanup, manual checks returned an empty `k3d cluster list` and an empty `k3d registry list`. The worktree Compose PostgreSQL was the only remaining service and listened on `127.0.0.1:15432`.

The foreign-tenant fixture reaches the post-insert inline conflict copy in `claimProcessing` (the brief's `:591-604` arm). It does not behaviorally cover the process-submit callers at `:879` and `:896`; no such claim is made. Those call sites and both replay bodies remain source-identical, while the helper and inline arms are exercised by the controls described above.

Rulings

Ruling: classify only `current.state === 'DRAFT'` plus an undefined tenant-scoped event lookup as `SUBMIT_CONTENDED` — why: a failed CAS also covers a non-submit row lock, a rolled-back holder, and a token owned by another submission, so only these observations distinguish the retryable contention answer — what it costs if I am wrong: a missed edge case would leave that request on the existing conflict path rather than misdirecting a permanently invalid token.

Ruling: keep `SUBMIT_CONTENDED` in a transient union — why: this is a request-time concurrency outcome and does not belong in the persisted/shared failure vocabulary — what it costs if I am wrong: a future caller that needs durable serialization would have to promote the code deliberately in another round.

Ruling: map the transient code to HTTP 503 using the existing `QUEUE_UNAVAILABLE` service-unavailable precedent — why: the submission remains DRAFT and retrying the same submit is the intended client action — what it costs if I am wrong: clients that classify all 503 responses as queue-only would need the new message key to distinguish this case.

Ruling: accept `PROCESSING` or `SUBMITTED` in the winner's immediate HTTP success response while asserting the claim event exactly in PostgreSQL and the final state through ingress — why: the real 15,000 ms direct path can finish before the response is consumed, and forcing a transient response state would make the delivery proof timing-dependent — what it costs if I am wrong: a requirement for the response itself to expose the claim event would need an explicit server-side pause, while the current proof still checks the durable claim identity and terminal result.

Ruling: reuse the patched Unit A submission for the later period-cycle review instead of submitting it twice — why: the F63 leg legitimately leaves that submission SUBMITTED, so a second submit would be an invalid duplicate rather than an independent delivery witness — what it costs if I am wrong: the period-cycle receipt has one fewer ordinary submit line, but F63 itself is the real submit proof and the remaining under-review/approval path is unchanged.

Ruling: count six owned delivery-test cluster runs — why: five earlier runs were intentionally stopped by verifier or fixture-shape failures and each cleaned its owned cluster and registry; the sixth passed after the SQL type correction — what it costs if I am wrong: the report would overcount attempts, but it would not conceal a shared cluster because the final manual lists were empty.

what you could not do

I did not run a remote CI job or push/merge this branch; the brief required local delivery evidence and explicitly prohibited pushing or merging. I did not add a separate behavioral fixture for the out-of-scope `:879` and `:896` callers; their unchanged source plus the two helper-arm controls are the specified proof. The natural race was not needed because the deterministic holder/barrier construction produced the required watched ordering.
