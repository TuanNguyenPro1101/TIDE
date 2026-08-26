# D65 handback — consolidation completeness

**ACCEPTED on 2026-08-26.** Independent acceptance passed the package gates and the complete Kubernetes delivery path on `6da981b`; D65 reached `APPROVED` with the exact current A/B/C pins and the script ended `completed and cleaned up`. Browser evidence is Luna's five distinct screenshots, per founder direction; the orchestrator did not repeat that browser run.

## Orchestrator acceptance

The accepted delivery run used `TIDE_INGRESS_PORT=18080
./deploy/delivery-test.sh` without either keep flag. Its D65 and final evidence was:

```text
[delivery-test] D65 partial refresh through ingress: HTTP 201 readiness=WAITING_FOR_UNIT_APPROVALS 2/3 pinned=2
[delivery-test] D65 partial submit through ingress: HTTP 409 code=CONSOLIDATION_NOT_READY
[delivery-test] D65 unit-c-demo approved through ingress: HTTP 201 state=APPROVED
[delivery-test] D65 full refresh through ingress: HTTP 201 readiness=READY exact pins=A/B/C
[delivery-test] D65 consolidated submit/review/approval through ingress: APPROVED exact current pins A/B/C
[delivery-test] XLSX export through ingress: HTTP 200 bytes=10750 magic=504b
[delivery-test] PDF export through ingress: HTTP 200 bytes=17156 magic=2550
[delivery-test] completed and cleaned up
```

Acceptance caught three delivery-fixture defects before the green run:

1. `UNIT_B`/`UNIT_C` lacked their six-period `DERIVED_ONLY` B21 and minimum-cash
   sources. The red was `HTTP 422 VALUE_INVALID ... Dòng tiền!B21`. The fixture
   now writes 24 distinct B/C facts; demo seed and product code are unchanged.
2. The refresh proof expected HTTP 200 although the existing NestJS POST returns
   201. The red showed a correct `WAITING_FOR_UNIT_APPROVALS`, `2/3` body beside
   `D65 partial consolidation refresh returned HTTP 201`. Both partial and full
   refresh assertions now require 201.
3. Running D65 before the old liquidity proof changed that proof's starting
   state from one approved unit to three. Its unchanged assertion went red.
   Liquidity now runs before D65, preserving the original `UNIT_A reported / 3
   not reported` contrast rather than re-baselining it.

Independent Node 22.18.0 results: lint and typecheck passed; shared `16`, web
`122`, API `281`; licence and dependency checks passed. The D65 API suite
includes the PostgreSQL child-revision race. All five implementation controls
were watched red by Luna and then restored; the orchestrator's attempt to
repeat the lock-removal control was blocked by the danger-zone safety policy,
so it is not claimed as independently watched red.

## Historical acceptance attempts (superseded)

The follow-up was performed on branch `feature/d65-consolidation-gate` in this
worktree, from the committed D65 implementation `e409a8b`. The only follow-up
source change is `deploy/delivery-test.sh`: the period-cycle fixture now writes
six `loan-principal` and six `min-buffer` `DERIVED` facts for each of `UNIT_B`
and `UNIT_C`. The witnesses are distinct from `UNIT_A` (principal bands
`100..150`, `200..250`, `300..350`; buffer bands `1000..1050`, `2000..2050`,
`3000..3050`). The fixture remains delivery-only; no demo seed, product source,
migration, schema, state machine or threshold changed. The SQL ran in the
post-fix delivery attempt and reported `INSERT 0 24` for the new B/C rows.

### Existing watched-red control

The independent acceptance run supplied this control before the follow-up. It
is reproduced verbatim:

```text
[delivery-test] D65 unit-b-demo approval returned HTTP 422
{"error":{"code":"VALUE_INVALID","messageKey":"submission.error.valueInvalid","params":{"bindingId":"3109baa7-91a0-447b-a8c3-2c063dbfff1f","sheetName":"Dòng tiền","cellRef":"B21","cell":"Dòng tiền!B21"}}}
[delivery-test] FAILED at line 2590: return 1
...
[delivery-test] cleanup completed after failure (exit 1)
```

### Consistency diagnosis

This is a missing-fixture condition, not a separate submit/approval product
defect. `processSubmit()` routes a `DRAFT` submission through `processDraft()`
and its queued `PROCESSING` counterpart through `processSubmittedTransition()`;
both call `recalculateSubmission()` (the submit-specific materialisation,
adjustment and minimum-cash checks). That path does not call
`factsFromCalculation()`. Approval does: `approve()` materialises using the
snapshot and then `factsFromCalculation()` iterates derived bindings; its
`numericValue()` rejects the missing `DERIVED_ONLY` `Dòng tiền!B21` with
`VALUE_INVALID`. The client cannot provide B21 because it is not an owning
input. The approval transaction rolls back on that exception, so a submit that
has reached `SUBMITTED` has not become `APPROVED`. Adding the complete locked
source matrix makes the delivery fixture provide the data the approval path
requires; no product change is indicated.

### Follow-up checks and delivery result

Under Node `v22.18.0`, `bash -n deploy/delivery-test.sh` and
`node tools/delivery-test-tests/check-delivery-test.mjs` passed:

```text
v22.18.0
delivery-test fixtures distinguish export poll and file-GET failures, one-refresh recovery, and refresh failure.
```

The required single post-fix command was bounded by a 45-minute alarm and ran
without either keep flag:

```text
TIDE_INGRESS_PORT=18080 ./deploy/delivery-test.sh
```

It built the images, created the cluster, completed bootstrap and the earlier
ingress proofs, then failed in the existing forced-queue failure leg. The API
logs showed `canceling statement due to statement timeout` in
`PostgresBindingRepository.resolveBindings`; the poll returned HTTP 500 before
the script could reach `prove_d65_consolidation()`.

The final delivery lines were:

```text
[delivery-test] failed-submit poll returned HTTP 500 code=INTERNAL_ERROR
{"error":{"code":"INTERNAL_ERROR","messageKey":"api.error.internal","params":{}}}[delivery-test] submit diagnostics: forced-queue-failure
[delivery-test] FAILED at line 3276: return 1
[delivery-test] cleaning Helm release and namespace
[delivery-test] removed the images tagged delivery-e409a8b
[delivery-test] cleanup completed after failure (exit 1)
```

Because the known F21 failure occurred before D65, the post-fix live proof of
unit B/C approval, full refresh, consolidated submit and exact-pin approval is
not claimed. The existing independent run had reached D65 but used the
pre-fix fixture; it is not evidence for the corrected fixture.

## Scope and base

- Worktree: `/Users/zik/TIDE-d65-consolidation-gate`
- Branch: `feature/d65-consolidation-gate`
- Round base: `ac68c0c`
- Node gates: `v22.18.0`, pnpm `11.18.0`
- No edit, reset, merge, push, or tag operation was performed in the primary checkout.
- Rule IDs used: D6, D7, D11, D29, D46, D62/P9, D65, R5 and R6.

## Readiness contract and serialization

The shared contract now carries one server-owned readiness value:

`WAITING_FOR_UNIT_APPROVALS | READY_TO_REFRESH | READY | STALE | INVALID_HIERARCHY`

It also carries `eligibleCount`, `approvedCount`, `pinnedCount`, the existing
included rows and missing rows. The eligible set is derived from the
consolidated submission's own `hv_id`, not the currently active hierarchy: direct
child edges only, same tenant/template version/period/scenario, `UNIT`, and
`is_current = TRUE`. The parent entity's own UNIT row is excluded.

`READY` requires a non-empty eligible set, every eligible current child to be
`APPROVED`, and the pin set to match those current child submission IDs exactly
once. A non-current, extra, missing, successor-backed, or ineligible pin makes
the set non-ready. Zero eligible children is `INVALID_HIERARCHY`, not vacuous
`0/0` success.

The one repository helper `loadConsolidationState` is shared by the detail path
and the transaction path. The transaction readiness check locks the consolidated
parent with `FOR UPDATE`, then locks every current direct child with
`FOR UPDATE OF child` before re-reading the same readiness query. No transaction
isolation change was made. Submit/resubmit checks run inside the existing commit
transaction before recalculation/state transition; approval checks immediately
before the existing `UNDER_REVIEW -> APPROVED` compare-and-set. The existing
queue recovery path maps the deterministic failure to `DRAFT` with
`CONSOLIDATION_NOT_READY`; no new queue type or state was added.

The state transition map is unchanged. No migration, table, column, dependency,
seed/demo file, audit/hash-chain, snapshot-watermark or roll-up semantic change
was made.

## Files changed

- Shared contract: `packages/shared/src/submission.ts`,
  `packages/shared/src/api-contract.ts`.
- API error/contract plumbing: `apps/api/src/http/api-errors.ts`,
  `apps/api/src/submission/types.ts`,
  `apps/api/src/submission/submission.controller.ts`.
- Readiness query and transaction locks:
  `apps/api/src/data/submission.repository.ts`.
- Submit/approval guards and effective legal actions:
  `apps/api/src/submission/commit.service.ts`,
  `apps/api/src/submission/action-authorization.ts`.
- Web status/action presentation and i18n:
  `apps/web/src/features/submissions/SubmissionDetail.tsx`,
  `apps/web/src/i18n.ts`.
- Delivery proof: `deploy/delivery-test.sh`.
- API/web fixtures and regression updates under `apps/api/test/` and
  `apps/web/test/`.
- Pilot-only UAT addition: `founder docs/UAT.md`.
- Browser evidence: `founder docs/d65-screenshots/`.

The frozen PoC surface diff against `ac68c0c` was empty (exit 0) for all paths
named by the brief. The final hashes are recorded by the preflight command; for
example, `packages/db/src/seed.ts` remains
`7b0b15114251504d85a5e126cbb6059d88b95f78ef9e0a645ec42df1e0f27110`.

## Watched-red controls — exact failing output

Each mutation was temporary, the source was restored immediately, and the
focused green fixtures were rerun.

### 1. Submit readiness bypass

Temporary mutation: `assertConsolidationReady` returned before checking the
consolidated submission.

```text
.                                        | [WARN] Unsupported engine: wanted: {"node":"22.18.0"} (current: {"node":"v24.15.0","pnpm":"11.18.0"})

 RUN  v3.2.7 /Users/zik/TIDE-d65-consolidation-gate/apps/api

 ❯ test/d65.consolidation.integration.test.ts (8 tests | 1 failed | 7 skipped) 6256ms
   ↓ D65 consolidation readiness > refuses 0/3 synchronously, with no submit writes
   × D65 consolidation readiness > shows the 2/3 partial preview and refuses submit 6256ms
     → promise resolved "{ …(4) }" instead of rejecting

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  test/d65.consolidation.integration.test.ts > D65 consolidation readiness > shows the 2/3 partial preview and refuses submit
AssertionError: promise resolved "{ …(4) }" instead of rejecting

- Expected
+ Received

- Error {
-   "message": "rejected promise",
+ {
    "event": {
      "actor": "d65-parent",
      "actorName": null,
      "at": 2026-08-25T15:19:35.411Z,
      "comment": "D65 partial preview fixture.",
      "eventId": "ffbdd16b-9f49-47b0-9d5b-2ce20e602c03",
      "failureCode": null,
      "fromState": "PROCESSING",
      "submissionId": "00000000-0000-4000-8000-000000000904",
      "toState": "SUBMITTED",
    },
    "factsWritten": 0,
    "snapshotId": "ebf6f4d8-4e3d-4a86-8eb4-35d2417a5e9c",
    "submissionId": "00000000-0000-4000-8000-000000000904",
  }

 ❯ test/d65.consolidation.integration.test.ts:193:6
    191|       parentActor,
    192|       'D65 partial preview fixture.',
    193|     )).rejects.toMatchObject({ code: 'CONSOLIDATION_NOT_READY' });
       |      ^
    194|   });

undefined
/Users/zik/TIDE-d65-consolidation-gate/apps/api:
[ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL] Command failed with exit code 1: vitest run test/d65.consolidation.integration.test.ts -t 'shows the 2/3 partial preview'
```

### 2. Approval recheck bypass

Temporary mutation: the approval-only `assertConsolidationReady` call was
skipped after a child v2 became current.

```text
.                                        | [WARN] Unsupported engine: wanted: {"node":"22.18.0"} (current: {"node":"v24.15.0","pnpm":"11.18.0"})

 RUN  v3.2.7 /Users/zik/TIDE-d65-consolidation-gate/apps/api

 ❯ test/d65.consolidation.integration.test.ts (8 tests | 1 failed | 7 skipped) 6983ms
   ↓ D65 consolidation readiness > refuses 0/3 synchronously, with no submit writes
   ↓ D65 consolidation readiness > shows the 2/3 partial preview and refuses submit
   ↓ D65 consolidation readiness > requires refresh after 3/3 approvals, then allows the exact full path
   × D65 consolidation readiness > blocks approval after a child becomes a newer current draft and still permits return 6982ms
     → promise resolved "{ …(4) }" instead of rejecting

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  test/d65.consolidation.integration.test.ts > D65 consolidation readiness > blocks approval after a child becomes a newer current draft and still permits return
AssertionError: promise resolved "{ …(4) }" instead of rejecting

- Expected
+ Received

- Error {
-   "message": "rejected promise",
+ {
    "event": {
      "actor": "d65-parent",
      "actorName": null,
      "at": 2026-08-25T15:20:17.308Z,
      "comment": null,
      "eventId": "b7d00487-a743-4a65-bd04-8080413e943d",
      "failureCode": null,
      "fromState": "UNDER_REVIEW",
      "submissionId": "00000000-0000-4000-8000-000000000904",
      "toState": "APPROVED",
    },
    "factsWritten": 0,
    "snapshotId": "464e21f1-b214-4564-b4f1-0ca0e87d9eba",
    "submissionId": "00000000-0000-4000-8000-000000000904",
  }

 ❯ test/d65.consolidation.integration.test.ts:282:80
    280|        WHERE submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
    281|      `.execute(testDatabase.database);
    282|     await expect(commit.approve(SEED_IDS.submissions.consolidated, par…
       |                                                                                ^
    283|       .rejects.toMatchObject({ code: 'CONSOLIDATION_NOT_READY' });

undefined
/Users/zik/TIDE-d65-consolidation-gate/apps/api:
[ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL] Command failed with exit code 1: vitest run test/d65.consolidation.integration.test.ts -t 'blocks approval after'
```

### 3. Unfiltered legal transitions

Temporary mutation: the readiness filter returned the unfiltered state-map
transitions.

```text
.                                        | [WARN] Unsupported engine: wanted: {"node":"22.18.0"} (current: {"node":"v24.15.0","pnpm":"11.18.0"})

 RUN  v3.2.7 /Users/zik/TIDE-d65-consolidation-gate/apps/api

 ❯ test/d65.action-authorization.test.ts (1 test | 1 failed) 4ms
   × D65 effective action authorization > removes submit and approve until the server readiness is READY 4ms
     → expected [ 'PROCESSING', 'CANCELLED' ] to deeply equal [ 'CANCELLED' ]

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

AssertionError: expected [ 'PROCESSING', 'CANCELLED' ] to deeply equal [ 'CANCELLED' ]

- Expected
+ Received

  [
+   "PROCESSING",
    "CANCELLED",
  ]

 ❯ test/d65.action-authorization.test.ts:16:54
     14|       kind: 'CONSOLIDATED',
     15|       state: 'DRAFT',
     16|     }, { readiness: 'WAITING_FOR_UNIT_APPROVALS' })).toEqual(['CANCELLED']);
       |                                                      ^
    17|     expect(legalTransitionsForActor(context, {

undefined
/Users/zik/TIDE-d65-consolidation-gate/apps/api:
[ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL] Command failed with exit code 1: vitest run test/d65.action-authorization.test.ts
```

### 4. Zero-child invalid-hierarchy guard

Temporary mutation: `eligibleCount === 0` was changed to `eligibleCount < 0`.

```text
.                                        | [WARN] Unsupported engine: wanted: {"node":"22.18.0"} (current: {"node":"v24.15.0","pnpm":"11.18.0"})

 RUN  v3.2.7 /Users/zik/TIDE-d65-consolidation-gate/apps/api

 ❯ test/d65.consolidation.integration.test.ts (8 tests | 1 failed | 7 skipped) 599ms
   ↓ D65 consolidation readiness > refuses 0/3 synchronously, with no submit writes
   ↓ D65 consolidation readiness > shows the 2/3 partial preview and refuses submit
   ↓ D65 consolidation readiness > requires refresh after 3/3 approvals, then allows the exact full path
   ↓ D65 consolidation readiness > blocks approval after a child becomes a newer current draft and still permits return
   ↓ D65 consolidation readiness > uses the consolidated submission hierarchy rather than a newer active decoy
   × D65 consolidation readiness > marks a consolidation with no direct children invalid and refuses submit 599ms
     → expected { …(12) } to match object { Object (readiness, eligibleCount, ...) }

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

AssertionError: expected { …(12) } to match object { Object (readiness, eligibleCount, ...) }
(9 matching properties omitted from actual)

- Expected
+ Received

  {
    "approvedCount": 0,
    "eligibleCount": 0,
-   "readiness": "INVALID_HIERARCHY",
+   "readiness": "READY_TO_REFRESH",
  }

 ❯ test/d65.consolidation.integration.test.ts:334:19
    332|     `.execute(testDatabase.database);
    333|     const state = await repository.getConsolidationState(SEED_IDS.submissions.consolidated);
    334|     expect(state).toMatchObject({ readiness: 'INVALID_HIERARCHY', elig…
       |                   ^
    335|     await expect(commit.submit(SEED_IDS.submissions.consolidated, pare…

undefined
/Users/zik/TIDE-d65-consolidation-gate/apps/api:
[ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL] Command failed with exit code 1: vitest run test/d65.consolidation.integration.test.ts -t 'no direct children'
```

### 5. Serialization lock

Temporary mutation: the `FOR UPDATE OF child` clause was removed.

```text
.                                        | [WARN] Unsupported engine: wanted: {"node":"22.18.0"} (current: {"node":"v24.15.0","pnpm":"11.18.0"})

 RUN  v3.2.7 /Users/zik/TIDE-d65-consolidation-gate/apps/api

 ❯ test/d65.consolidation.integration.test.ts (8 tests | 1 failed | 7 skipped) 3952ms
   ↓ D65 consolidation readiness > refuses 0/3 synchronously, with no submit writes
   ↓ D65 consolidation readiness > shows the 2/3 partial preview and refuses submit
   ↓ D65 consolidation readiness > requires refresh after 3/3 approvals, then allows the exact full path
   ↓ D65 consolidation readiness > blocks approval after a child becomes a newer current draft and still permits return
   ↓ D65 consolidation readiness > uses the consolidated submission hierarchy rather than a newer active decoy
   ↓ D65 consolidation readiness > marks a consolidation with no direct children invalid and refuses submit
   ↓ D65 consolidation readiness > keeps the ownership boundary for a unit actor
   × D65 consolidation readiness > serializes approval against a child revision and rejects the forbidden outcome 3952ms
     → promise resolved "{ …(4) }" instead of rejecting

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

AssertionError: promise resolved "{ …(4) }" instead of rejecting

- Expected
+ Received

- Error {
-   "message": "rejected promise",
+ {
    "event": {
      "actor": "d65-parent",
      "actorName": null,
      "at": 2026-08-25T15:21:32.247Z,
      "comment": null,
      "eventId": "bfb002d0-fc27-4802-a0a5-f564948a3c57",
      "failureCode": null,
      "fromState": "UNDER_REVIEW",
      "submissionId": "00000000-0000-4000-8000-000000000904",
      "toState": "APPROVED",
    },
    "factsWritten": 0,
    "snapshotId": "e9eeba47-e990-4832-abce-4667575a8525",
    "submissionId": "00000000-0000-4000-8000-000000000904",
  }

 ❯ test/d65.consolidation.integration.test.ts:389:7
      387|       approval,
      388|       new Promise<never>((_, reject) => setTimeout(() => reject(new Er…
      389|     ]).rejects.toMatchObject({ code: 'CONSOLIDATION_NOT_READY' });
       |       ^

undefined
/Users/zik/TIDE-d65-consolidation-gate/apps/api:
[ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL] Command failed with exit code 1: vitest run test/d65.consolidation.integration.test.ts -t 'serializes approval'
```

### Control coverage and remaining blind spots

The 0/3 fixture checks the direct commit code, unchanged state and no successful
event; the separate delivery assertion is the HTTP 409/code proof. The 2/3
fixture checks the exact A/B inclusion, C missing row and a distinct 3-billion
partial value. The old-pin fixture checks `READY_TO_REFRESH`; its exact-ID
post-refresh proof is in the full-path fixture. The full-path fixture checks
distinct 1/2/4-billion child witnesses (seeded C receipt components are voided
with INSERT-only rows), the 7-billion consolidated value, exact three pins and
zero parent facts. The stale-child fixture checks no approval/event and keeps
`RETURNED` legal; it does not independently count every unchanged fact table.
The decoy fixture checks the issued `hv_id` and a distinguishable decoy entity.
The zero-child fixture checks both submit and approval refusal. The ownership
fixture checks a unit actor's direct action boundary; the action-authorization
fixture checks the visible effective action set. The queue fixture checks the
existing deterministic recovery hook, not a live pg-boss cluster; the delivery
path is the separate live-token proof and is currently unproven for the
infrastructure reason below.

## Browser acceptance

The isolated stack was rebuilt with `./tools/demo-up.sh` and the printed URL and
browser URL were both `http://localhost:8080/`. The derived period was
`2026-09`; the form was `CASHFLOW_DEMO`; the parent display was Nguyễn Văn An.
All web actions were performed in the Codex in-app Browser through visible
clicks, typing, and navigation. Full-page captures are 1280px wide; the normal
in-app viewport was not overridden.

| Step | Result | Screenshot |
|---|---|---|
| 1 | Parent saw `Tạm tính · 0/3 đơn vị đã phê duyệt`, missing UNIT_A/B/C, no legal submit | [d65-step1-parent-consolidated-0-of-3.png](d65-screenshots/d65-step1-parent-consolidated-0-of-3.png) — SHA-256 `93ff452f9782ec4b58da89b19e14d27c7e2e9ee084827244c6af12c2cb854c6` |
| 2 | After unit A owner approval and parent refresh: `Tạm tính · 1/3`, A version 1 included, B/C missing, submit blocked | [d65-step2-parent-consolidated-1-of-3-blocked.png](d65-screenshots/d65-step2-parent-consolidated-1-of-3-blocked.png) — SHA-256 `48b1971130b5075228aa77080312a38fb66e48666c2b1aeb0a879879b59fc2da` |
| 3 | After B/C owner approvals: `Đủ 3/3 đơn vị · Cần làm mới dữ liệu hợp nhất`; B/C approved but not yet pinned | [d65-step3-parent-consolidated-3-of-3-needs-refresh.png](d65-screenshots/d65-step3-parent-consolidated-3-of-3-needs-refresh.png) — SHA-256 `1c91e5f583137738738e7ae897e222c1f9071481bb78d0913b26368af6d270eb` |
| 4 | Parent refresh showed exact UNIT_A/B/C version 1 rows, no missing units, `Đã pin 3/3 đơn vị · Sẵn sàng gửi duyệt` | [d65-step4-parent-consolidated-ready-3-of-3.png](d65-screenshots/d65-step4-parent-consolidated-ready-3-of-3.png) — SHA-256 `c165ac67f62e160a299b09d92a557d49082205f750bfaafab19f125c0b4d2c02` |
| 5 | Parent submit → take → approve ended visibly `Đã phê duyệt`, approver Nguyễn Văn An, pinned 3/3 version 1 rows | [d65-step5-parent-consolidated-approved-3-of-3.png](d65-screenshots/d65-step5-parent-consolidated-approved-3-of-3.png) — SHA-256 `3b251e4608abe8d6a54d384f405ba471991a1c3e7a2cdbd9e003736cbd332302` |

No `-not-captured` file was needed. The pilot-only UAT section was appended
without changing the frozen 1..63 PoC path.

## Gates

Final exact Node 22 results:

- `pnpm lint`: PASS, including all negative lint fixtures.
- `pnpm typecheck`: PASS.
- `pnpm -F @tide/shared test`: PASS, 1 file / 16 tests.
- `pnpm -F api test`: PASS, 52 files / 281 tests; final run duration 375.48s
  inside the Node 22 container.
- `pnpm -F web test`: PASS, 21 files / 122 tests; contrast negative fixture
  correctly failed during the test command.
- `pnpm licence-check`: PASS, 301 production packages; the existing telemetry
  note remains informational.
- `pnpm dep-check`: PASS; the existing banned-dependency fixture correctly
  failed inside its negative control.
- `git diff --check`: PASS.
- `bash -n deploy/delivery-test.sh`: PASS.

## Delivery-path result and diagnostics

Command: `TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh`, bounded by a
45-minute alarm. It built the amd64 and arm64 compatibility images and created
the disposable k3d cluster. It stopped at:

```text
error: timed out waiting for the condition
[delivery-test] FAILED at line 3821: kubectl rollout status deployment/keycloak --namespace "$NAMESPACE" --timeout=240s
...
tide-delivery   keycloak-76bc7886bb-8k9dq                   0/1     ContainerCreating
tide-delivery   keycloak-969fcf5df-294fm                    0/1     ContainerCreating
...
The push refers to repository [localhost:5111/tide-api]
...
Error from server (NotFound): deployments.apps "tide-delivery-tide-api" not found
...
[delivery-test] removed the images tagged delivery-ac68c0c
[delivery-test] cleanup completed after failure (exit 1)
```

The pod event was:

```text
Normal  Pulling  ...  kubelet  spec.containers{keycloak}: Pulling image "quay.io/keycloak/keycloak:26.3.3"
```

The failure happened before API/web deployments and before any D65 ingress
assertion. It is not evidence that the D65 path passed or failed. The required
diagnostics capture from inside the cluster was watched and produced:

```text
--- metrics-server pod usage ---
NAMESPACE       POD                                         NAME                     CPU(cores)   MEMORY(bytes)
ingress-nginx   ingress-nginx-controller-5c7768d769-56xxd   controller               4m           117Mi
kube-system     coredns-5c5cd8fc79-bpxc5                    coredns                  4m           14Mi
kube-system     local-path-provisioner-646d4d78cb-xh69d     local-path-provisioner   1m           28Mi
kube-system     metrics-server-564cb4ff68-xjmxj             metrics-server           9m           22Mi
tide-delivery   minio-6c5cf654cb-vbvp6                      minio                    2m           99Mi
tide-delivery   postgresql-75fcbf54dd-j28zd                 postgres                 7m           27Mi
NAME                      CPU(cores)   CPU(%)   MEMORY(bytes)   MEMORY(%)
k3d-tide-local-agent-0    67m          0%         445Mi          5%
k3d-tide-local-server-0   109m         1%         814Mi          10%
--- node allocatable versus pod CPU/memory requests ---
node=k3d-tide-local-agent-0 cpu_allocatable=10000m cpu_requests=300m memory_allocatable=7.7Gi memory_requests=730.0Mi
node=k3d-tide-local-server-0 cpu_allocatable=10000m cpu_requests=300m memory_allocatable=7.7Gi memory_requests=524.0Mi
--- PostgreSQL sessions running longer than 3 seconds ---
 pid | usename | application_name | client_addr | state | wait_event_type | wait_event | query_start | elapsed | query_text
-----+---------+------------------+-------------+-------+-----------------+------------+-------------+---------+------------
(0 rows)
--- PostgreSQL blocked sessions and blockers ---
 blocked_pid | blocked_state | blocked_wait_event_type | blocked_wait_event | blocked_query_start | blocked_query | locktype | blocked_mode | relation | blocker_pid | blocker_state | blocker_query_start | blocker_query
-------------+---------------+--------------------------+-------------------+---------------------+---------------+----------+--------------+----------+-------------+---------------+---------------------+---------+---------------
(0 rows)
--- PostgreSQL connection count against the API pool max of 10 (pg-boss is separate) ---
 configured_pool_max | api_database_pool_connections | pgboss_pool_connections | runtime_user_connections | owner_connections | all_client_connections
--------------------+--------------------------------+-------------------------+--------------------------+-------------------+------------------------
                  10 |                              0 |                       0 |                        0 |                 1 |                      1
(1 row)
 usename | application_name | client_addr | state  | connections
---------+------------------+-------------+--------+-------------
 tide    | psql            | 127.0.0.1   | active |           1
(1 row)
--- api pod restart and OOM status (app.kubernetes.io/instance=tide-delivery,app.kubernetes.io/component=api) ---
--- postgres pod restart and OOM status (app.kubernetes.io/name=tide-delivery-postgresql) ---
postgres pod=postgresql-75fcbf54dd-j28zd container=postgres restartCount=0 oomKilled=false currentReason=running lastReason=none
```

The Keycloak rollout failure was cleaned by the delivery script. No delivery
assertion or D65 real-token result can be claimed from this run.

## What could not be completed

- The live ingress proof of partial HTTP 409 and the full exact-pin approval
  path could not run because Keycloak never became ready; rerunning delivery on
  this laptop would repeat the same infrastructure/image-pull uncertainty and
  is not being represented as a product result.
- The first disposable `demo-reset.sh` retry was not a product failure: host
  Node `v24.15.0` reached its pg-boss provisioning step and failed with
  `Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'pg-boss'`. The disposable
  stack was then removed and rebuilt successfully with the supported Node
  `v22.18.0` `demo-up.sh` image before browser acceptance.
- No export artefact was created or committed; D65 did not require an export
  browser step.
- The browser run proves the visible parent consolidation flow, not remote CI
  timing or a successful Kubernetes deployment.

## Cleanup

`./tools/demo-down.sh` removed the worktree demo stack and volumes before the
delivery run. The delivery script removed its tagged images and cleaned the
k3d cluster/namespace after failure. The remaining isolated PostgreSQL service
was started only for the final Node 22 API gates and must be stopped by
`tools/agent/dispose.sh` before handback.
