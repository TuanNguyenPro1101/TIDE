```text
M4_OUTCOME=PASS
M4_TYPECHECK=PASS
M4_LINT=PASS
M4_DB_SUITE=5 files / 105 tests
M4_API_SUITE=83 files / 420 tests
M4_WEB_SUITE=21 files / 130 tests
M4_MIGRATION_CHECK=PASS
M4_BINDING_COUNT=800
M4_BAND_COUNT=1
M4_PUBLISH_SECONDS=0.084
M4_YEAR_ISSUANCE=PASS — HTTP 201; issued 5; skipped 0
M4_ISSUED_KINDS=4 UNIT + 1 CONSOLIDATED
M4_DEMO_PREFLIGHT=PASS — Node v22.18.0; issuance 2026-03 + 2026-10 + YEAR 2026; 25 DRAFT dossiers; Keycloak/API/web healthy
M4_DEMO_WALKED=PASS — Codex In-app Browser at http://localhost:8080/, viewport 682x835; Unit A register opened editable and showed the seeded level dropdown control after the HTTP vocabulary serializer fix
M4_RED_PAIRING=FAIL — OBJ_LEVEL_2 temporarily pointed to objective_level_1; assertion reported objective_level_2 versus objective_level_1; restored
M4_RED_INCOMPLETE=FAIL — inverted the incomplete-row guard; the control and refusal cases reddened; restored
M4_RED_DUPLICATE=FAIL — temporarily skipped the duplicate-code throw; duplicate case resolved instead of rejecting; restored
M4_RED_MALFORMED=FAIL — temporarily skipped the malformed-code throw; malformed case resolved instead of rejecting; restored
M4_RED_SEVERITY=FAIL — temporarily emitted ERROR; submit rejected with MATERIALISE_FAILED and OBJECTIVE_TCT_LINK_MISSING; restored WARNING
M4_I18N_RENDERED=registration/error, detail failure, and TCT warning Vietnamese messages rendered with real params; full output below
M4_UNPUSHED=10
```

## Result

Implemented M4 in six feature commits on `feature/m4-objective-register`, with no migration and no writes to the `objective` record projection. The branch is isolated from `main` and was not pushed.

The six commits are:

- `4aa8a10` — seed objective-register dimensions and members
- `d362150` — seed the eight indicators with own-dimension pairings
- `0b79c20` — seed/publish the one-band 100×8 register
- `9073658` — issue YEAR 2026 in the demo and make the real HTTP serializer preserve vocabulary
- `d367140` — add submit-time row, duplicate, and shape validators
- `0ebcdb1` — add the non-blocking TCT warning and SubmissionDetail renderer

## Measured YEAR issuance and demo preflight

The hand-issued YEAR response was HTTP 201 and returned four `UNIT` rows plus one `CONSOLIDATED` row; the exact response was:

```json
{"issued":[{"submissionId":"145cd5ac-130e-4617-b4cf-b7e047b4d403","entityId":"00000000-0000-4000-8000-000000000101","kind":"CONSOLIDATED","state":"DRAFT","dueAt":"2026-01-09T11:00:00.000Z"},{"submissionId":"98b05ef8-c6e8-4775-99c9-432a16e3f5d1","entityId":"00000000-0000-4000-8000-000000000101","kind":"UNIT","state":"DRAFT","dueAt":"2026-01-09T11:00:00.000Z"},{"submissionId":"020c2b1f-75f9-4b39-ac2d-cc1172ef13ea","entityId":"00000000-0000-4000-8000-000000000102","kind":"UNIT","state":"DRAFT","dueAt":"2026-01-09T11:00:00.000Z"},{"submissionId":"3b31f853-8f79-453f-9257-67a331ef7130","entityId":"00000000-0000-4000-8000-000000000103","kind":"UNIT","state":"DRAFT","dueAt":"2026-01-09T11:00:00.000Z"},{"submissionId":"e211f0c1-83ba-405a-aee8-5be285ac912d","entityId":"00000000-0000-4000-8000-000000000104","kind":"UNIT","state":"DRAFT","dueAt":"2026-01-09T11:00:00.000Z"}],"skipped":[]}
```

The end-to-end demo run printed:

```text
demo-preflight: PASS — Node v22.18.0
demo-preflight: PASS — issuance contract thật đúng end state 2026-03 + 2026-10 + YEAR 2026, 25 hồ sơ trên 3 mẫu biểu/kỳ phát hành, tất cả DRAFT
demo-preflight: PASS — Keycloak issuer http://keycloak.localhost:8081/realms/tide
demo-preflight: PASS — API Compose healthy
demo-preflight: PASS — web Compose healthy

TIDE DEMO READY
URL: http://localhost:8080/
Periods: 2026-03, 2026-10
```

The publish measurement was a real PostgreSQL test-database call through `publishObjectiveRegisterWorkbook`: `0.084s`, 800 materialised bindings, one band.

The browser walk used the Codex In-app Browser at `http://localhost:8080/`, actual viewport approximately `682 × 835` CSS pixels, logged in as `unit-a-preparer-demo`. The Objective Register list contained the YEAR 2026 Unit A dossier. Its detail screen showed `Bản nháp`, `Phiên bản 1`, `Cho phép chỉnh sửa`, and after the approved serializer rebuild the level-1 cell rendered as a vocabulary-backed dropdown control. The earlier live API response had dropped `vocabulary`; the focused controller test went red for that omission, the serializer was approved, and the rebuilt browser showed the dropdown control.

## Watched-red evidence

### Pairing

Temporary break: `OBJ_LEVEL_2` was seeded with `objective_level_1` instead of `objective_level_2`.

```text
FAIL test/seed.test.ts > deterministic demo seed > seeds each objective register indicator with its own type and vocabulary
AssertionError: expected [ { code: 'OBJ_CODE', …(4) }, …(7) ] to deeply equal [ { code: 'OBJ_CODE', …(4) }, …(7) ]
@@
     "code": "OBJ_LEVEL_2",
-    "dimension_code": "objective_level_2",
+    "dimension_code": "objective_level_1",
@@
Test Files  1 failed (1)
Tests  1 failed | 9 passed (10)
```

### Initial validator red before implementation

The real `patchDraftCells` → `submit` fixture was run before the three validators. The blank-row control passed, while all ten refusal cases resolved instead of rejecting:

```text
Test Files  1 failed (1)
Tests  10 failed | 1 passed (11)
→ promise resolved "undefined" instead of rejecting
```

### `M4_RED_INCOMPLETE`

Temporary break: the incomplete-row branch was inverted. The command output named the control failure and the validator code:

```text
FAIL test/objective-register-submit.integration.test.ts > M4 objective register submit validators > accepts a wholly blank row among filled rows
AssertionError: promise rejected "SubmissionCommitError: An objective regis…" instead of resolving
Caused by: SubmissionCommitError: An objective register row is partially filled.
Serialized Error: { code: 'REGISTRATION_ROW_INCOMPLETE', params: { cell: 'REGISTER!B2', row: 2, missing: '' } }
Test Files  1 failed (1)
Tests  11 failed (11)
```

### `M4_RED_DUPLICATE`

Temporary break: the duplicate branch continued instead of throwing.

```text
FAIL test/objective-register-submit.integration.test.ts > M4 objective register submit validators > refuses duplicate objective codes at submit
AssertionError: promise resolved "undefined" instead of rejecting
Test Files  1 failed (1)
Tests  1 failed | 10 passed (11)
```

### `M4_RED_MALFORMED`

Temporary break: the malformed-code branch continued instead of throwing.

```text
FAIL test/objective-register-submit.integration.test.ts > M4 objective register submit validators > refuses a malformed objective code at submit
AssertionError: promise resolved "undefined" instead of rejecting
Test Files  1 failed (1)
Tests  1 failed | 10 passed (11)
```

### `M4_RED_SEVERITY`

Temporary break: the detector emitted `ERROR` and the test expectation was adjusted only for this watched-red. The submit path then failed in the blocking-issue gate:

```text
FAIL test/objective-register-submit.integration.test.ts > M4 objective register submit validators > reports one non-blocking warning for the unlinked filled row and still submits and approves
AssertionError: promise rejected "SubmissionCommitError: Submission materia…" instead of resolving
Caused by: SubmissionCommitError: Submission materialisation failed with 1 error(s).
Serialized Error: { code: 'MATERIALISE_FAILED', params: { issueCodes: [ 'OBJECTIVE_TCT_LINK_MISSING' ], issues: [ { code: 'OBJECTIVE_TCT_LINK_MISSING', sheetName: 'REGISTER', cellRef: 'F3', messageKey: 'binding.materialise.objectiveTctLinkMissing', params: { cell: 'REGISTER!F3', row: 3 } } ] } }
Test Files  1 failed (1)
Tests  1 failed | 11 passed (12)
```

All temporary breaks were restored. The final API warning fixture passed 12/12, including materialise exactly one warning at `REGISTER!F3`, submit, and approve.

## Rendered Vietnamese messages

The actual translation render output was:

```json
{"incomplete":"Dòng đăng ký tại ô REGISTER!B2 chưa đầy đủ. Còn thiếu: OBJ_LEVEL_1, OBJ_TARGET.","duplicate":"Mã mục tiêu \"L1-UNIT-01\" tại ô REGISTER!B3 bị trùng với ô REGISTER!B2.","malformed":"Mã mục tiêu \"MALFORMED\" tại ô REGISTER!B2 không đúng định dạng [cấp]-[đơn vị]-[số thứ tự].","tctWarning":"Ô REGISTER!F3 chưa nối tới mục tiêu cấp trên."}
{"detailIncomplete":"Dòng đăng ký tại REGISTER!B2 chưa đầy đủ (còn thiếu: OBJ_LEVEL_1, OBJ_TARGET).","detailDuplicate":"Mã mục tiêu tại REGISTER!B3 bị trùng với REGISTER!B2.","detailMalformed":"Mã mục tiêu tại REGISTER!B2 không đúng định dạng."}
```

## Machine and cleanup

- Node was `v22.18.0` in every shell.
- PostgreSQL for this worktree used host port `15432`; unrelated `ptsc-postgres` remained on host port `5432` and was not touched.
- Before disposal: no stray processes rooted in the worktree; pg-boss had one client address (`172.20.0.5`) with four sessions, not two clients.
- `tools/agent/dispose.sh` removed the `tide-m4-objective-register` Compose project, its volumes, and built images. The final worktree process check was clean.
- After disposal: ports `15432`, `8080`, `8081`, and `9000` were free. `ptsc-postgres` and the unrelated `AI_brain_for_teams` containers remained. No worktree volume remained. `k3d cluster list` and `k3d registry list` showed no clusters or registries; no k3d run was needed for M4.

## Rulings

- `Ruling: issue the annual register exactly as the existing issuance operation returns it — the brief explicitly forbids an issuance mode and the measured response is 4 UNIT + 1 CONSOLIDATED — the cost if wrong is one visible extra consolidated draft that a later issuance round must remove.`
- `Ruling: use host port 15432 for this worktree — host port 5432 belonged to unrelated ptsc-postgres — the cost if wrong is only a local test connection failure, while using 5432 would risk stopping another project.`
- `Ruling: trim qualitative register values before blank, duplicate, and shape checks — spreadsheet edits can carry surrounding whitespace and whitespace is not meaningful for these codes — the cost if wrong is accepting a value the founder wanted rejected for surrounding spaces.`
- `Ruling: name the TCT warning at the unlinked TCT cell — that is the cell a preparer can act on and it distinguishes the row from the code cell — the cost if wrong is one extra click in the warning panel.`
- `Ruling: reuse the existing template-issue presentation class in SubmissionDetail — it keeps the new panel aligned with the established issue renderer without a styling-scope expansion — the cost if wrong is a later CSS rename, not a data or workflow change.`
- `Ruling: preserve the vocabulary in the HTTP submission serializer — BindingService and the shared contract already carried it, but the controller dropped it and the live browser could not render the dropdown — the cost if wrong is one additional serializer/test change, which was explicitly approved.`

Rule IDs relied upon: AGENTS.md #10 and the no-real-client-name ban; D29 for all visible strings through i18n; D52/R5 for server-side recalculation before submit; the immutable qualitative-cell path; the exact-band and materialisation rules; and the no-migration/out-of-scope M4b decision.

## what you could not do

- `NOT_RUN: k3d delivery test` — it is outside this M4 brief; no k3d resources were created.
- I could not save an expanded dropdown-options screenshot as a file; Codex Browser exposed the screenshot inline only. I recorded the actual viewport and the visible populated dropdown control instead of claiming a file capture.
- I did not run a k3d delivery test; it is outside this M4 brief and no k3d resources were created.
- I did not implement the `objective` collection projection, `record` writes, result template, report, consolidation, or any migration; those are explicitly outside this round.
