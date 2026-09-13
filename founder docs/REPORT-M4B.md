```text
M4B_OUTCOME=BLOCKED
M4B_TYPECHECK=PASS
M4B_LINT=PASS
M4B_DB_SUITE=6 files / 114 tests
M4B_API_SUITE=85 files / 437 tests
M4B_WEB_SUITE=21 files / 130 tests
M4B_MIGRATION_CHECK=PASS
M4B_SIGNATURE_LITERAL=expect(tupleSignature([{ dimensionId: 'BBBBBBBB-0000-4000-8000-000000000002', memberId: 'cccccccc-0000-4000-8000-000000000003' }, { dimensionId: 'aaaaaaaa-0000-4000-8000-000000000001', memberId: 'DDDDDDDD-0000-4000-8000-000000000004' }])).toEqual({ signature: 'aaaaaaaa-0000-4000-8000-000000000001:dddddddd-0000-4000-8000-000000000004|bbbbbbbb-0000-4000-8000-000000000002:cccccccc-0000-4000-8000-000000000003', arity: 2 })
M4B_STATEMENTS_1_ROW=12
M4B_STATEMENTS_100_ROWS=12
M4B_RED_FIELD_PAIRING=FAIL — expected objective_level_2, received objective_level_1 after level_2 was pointed at objective_level_1
M4B_RED_STALE_FILE=FAIL workbook — expected [] issues, received 900 BINDING_CELL_MISSING issues; FAIL authored — WorkbookFileStoreError: Workbook file already exists: seed-authored-objective-register-v1
M4B_RED_HEADINGS=FAIL — expected literal Ban đầu mối, received Mục tiêu cấp 1 after headings were swapped
M4B_RED_SIGNATURE_CANON=FAIL — canonical literal and case-variant duplicate failed after lower-casing was removed
M4B_RED_INTERN_MEMBERSHIP=FAIL member-tenant removal — foreign member resolved; FAIL dimension-tenant removal — foreign dimension resolved; FAIL dimension-match removal — wrong-dimension member resolved
M4B_RED_CONCURRENT_INTERN=FAIL — observed contender wait, then duplicate-key unique violation after tuple ON CONFLICT was replaced by select-then-insert
M4B_RED_WRONG_DIMENSION=FAIL — AssertionError: expected '00000000-0000-4000-8000-00000000b102' not to be '00000000-0000-4000-8000-00000000b102'
M4B_RED_WRONG_TENANT_DIMENSION=FAIL — promise resolved instead of rejecting after both the projection tenant predicate and interner dimension-tenant predicate were removed
M4B_RED_WRONG_TENANT_MEMBER=FAIL — promise resolved instead of rejecting after both the projection member-tenant predicate and interner member-tenant predicate were removed
M4B_RED_KEY_IDENTITY=FAIL code-only — OBJECTIVE_REGISTER_KEY_CONFLICT; FAIL measure-only — OBJECTIVE_REGISTER_KEY_CONFLICT
M4B_RED_CONCURRENT_CONFLICT=FAIL — M4B_CONCURRENT_CONFLICT_WAIT=YES; expected OBJECTIVE_REGISTER_KEY_CONFLICT, received PostgreSQL 23505 unique violation after the lock was removed
M4B_RED_ROLLBACK=FAIL — projection rows/tuples/member rows survived when projection was moved outside the transaction
M4B_RED_ROLLBACK_ORDER=FAIL — expected injected insertApproval failure, but got projection had not run before insertApproval
M4B_RED_REVISION=NOT_RUN — safety gate rejected temporary removal of the required revision guard; green register-refusal control ran
M4B_RED_GRANT=M4B_RED_GRANT=record:RED; M4B_RED_GRANT=record_value:RED; M4B_RED_GRANT=dim_tuple:RED; M4B_RED_GRANT=dim_tuple_member:RED; M4B_RED_GRANT=dimension_member:RED
M4B_I18N_RENDERED=OBJECTIVE_CODE_DUPLICATE submitFailure: Mã mục tiêu tại REGISTER!B2 bị trùng với REGISTER!B51 ở chỉ số MEASURE_ALPHA. | submission.error.objectiveCodeDuplicate: Mã mục tiêu "L1-UNIT-01" tại ô REGISTER!B2 bị trùng với ô REGISTER!B51 ở chỉ số MEASURE_ALPHA. | OBJECTIVE_REGISTER_KEY_CONFLICT submitFailure: Cặp mã mục tiêu và chỉ số đã tồn tại: L1-UNIT-01:MEASURE_ALPHA, L1-UNIT-03:MEASURE_GAMMA. | submission.error.objectiveRegisterKeyConflict: Các cặp mã mục tiêu và chỉ số đã tồn tại: L1-UNIT-01:MEASURE_ALPHA, L1-UNIT-03:MEASURE_GAMMA. Không có dữ liệu nào được ghi. | OBJECTIVE_REGISTER_REVISION_UNSUPPORTED: Chưa hỗ trợ mở phiên bản mới cho hồ sơ đăng ký mục tiêu. | submission.error.objectiveRegisterRevisionUnsupported: Chưa hỗ trợ mở phiên bản mới cho hồ sơ đăng ký mục tiêu. | REGISTRATION_ROW_INCOMPLETE submitFailure: Dòng đăng ký tại REGISTER!B2 chưa đầy đủ (còn thiếu: OBJ_OWNER). | submission.error.registrationRowIncomplete: Dòng đăng ký tại ô REGISTER!B2 chưa đầy đủ. Còn thiếu: OBJ_OWNER.
M4B_UNPUSHED=26
```

# M4b — objective projection

## Outcome

The implementation is complete on the isolated branch, and the required suites
are green, but the acceptance verdict is **BLOCKED**, not PASS. The required
`M4B_RED_REVISION` watched-red could not be run: the safety gate rejected a
temporary removal of the required production guard. The green control proves
that an approved register is refused with
`OBJECTIVE_REGISTER_REVISION_UNSUPPORTED`; it does not prove the requested
guard-removal red. No migration was added.

The worktree is `feature/m4b-objective-projection` at
`329e5049bbc8844f0bbb099a01ac5d63f7db916c`; it is clean and has
`26` commits ahead of `origin/main`.

## What changed

- Added the ninth `OBJ_OWNER` field and moved the level-one-and-later register
  columns through `J`, with stale workbook/authored-file controls and literal
  heading coverage.
- Added the canonical objective tuple signature, schema mirrors, tenant and
  dimension membership checks, batched interning, advisory-lock serialization,
  append-by-`(code, measure)` projection, exact rollback coverage, and the
  runtime INSERT-grant guard.
- Added final-approval projection for unit objective registers only. Non-final
  routes and consolidated registers do not project.
- Added the D71 refusal at the submission revision boundary, before a successor
  is created. Cash-flow revision remains the control path.
- Added the shared/API/web error code and both Vietnamese message keys for
  projection conflicts and unsupported objective-register revisions.

The projection writes `record`, `record_value`, `dim_tuple`,
`dim_tuple_member`, and missing `dimension_member` rows in the same transaction
as final approval. It does not update or delete existing projection rows. The
statement counter was attached to the same database handle used by the
projection method: one accepted row and 100 distinct accepted rows both used
12 statements.

## Watched-red evidence

The following are the observed red excerpts, captured by temporarily applying
the named wrong implementation and restoring it afterwards.

### Seed, publication, and signature

```text
M4B_RED_FIELD_PAIRING
expected objective_level_2, received objective_level_1

M4B_RED_STALE_FILE (workbook)
expected [] issues, received 900 BINDING_CELL_MISSING issues

M4B_RED_STALE_FILE (authored)
WorkbookFileStoreError: Workbook file already exists: seed-authored-objective-register-v1

M4B_RED_HEADINGS
expected Ban đầu mối, received Mục tiêu cấp 1

M4B_RED_SIGNATURE_CANON
the pinned crossed-pair literal and the case-variant duplicate refusal failed
after lower-casing was removed
```

### Tuple membership and concurrency

```text
M4B_RED_INTERN_MEMBERSHIP
member tenant predicate removed: foreign member resolved instead of rejecting
dimension tenant predicate removed: foreign dimension resolved instead of rejecting
member dimension predicate removed: wrong-dimension member resolved instead of rejecting

M4B_RED_CONCURRENT_INTERN=YES
the contender was observed waiting; select-then-insert then raised a duplicate
key unique violation after the holder committed
```

### Projection identity, tenant boundaries, and rollback

```text
M4B_RED_WRONG_DIMENSION
AssertionError: expected '00000000-0000-4000-8000-00000000b102' not to be
'00000000-0000-4000-8000-00000000b102'

M4B_RED_WRONG_TENANT_DIMENSION
AssertionError: promise resolved instead of rejecting
The red required both removals: the projection's objective-dimension tenant
predicate and the interner's dimension-tenant predicate. Removing only the
projection predicate was caught by the interner; removing only the interner
predicate was caught by the projection lookup.

M4B_RED_WRONG_TENANT_MEMBER
AssertionError: promise resolved instead of rejecting
The red required both removals: the projection member-read tenant predicate
and the interner member-tenant predicate. Removing only either one was caught
by the other layer.

M4B_RED_KEY_IDENTITY
code-only removal: SubmissionCommitError: The objective register contains an
already projected business key.
measure-only removal: SubmissionCommitError: The objective register contains
an already projected business key.

M4B_RED_CONCURRENT_CONFLICT=YES
expected OBJECTIVE_REGISTER_KEY_CONFLICT, received DatabaseError code 23505
after the advisory lock was removed; the contender's PostgreSQL lock wait was
observed before the red

M4B_RED_ROLLBACK
projection rows, tuples, and member rows remained after projection was moved
outside the approval transaction

M4B_RED_ROLLBACK_ORDER
expected the injected insertApproval failure, but got
projection had not run before insertApproval
```

The foreign-tenant dimension and member fixtures were deliberately two-layer
decoys. The projection read and the interner each caught one removal alone;
only the double-removal control could make the full approval resolve and turn
the test red. Level and measure members retain tenant predicates even though
the validator and uniqueness shape provide no useful independent decoy for
those two lookups.

### Revision and runtime grants

```text
M4B_RED_REVISION=NOT_RUN
safety gate rejected temporary removal of the required revision guard

M4B_RED_GRANT=record:RED
M4B_RED_GRANT=record_value:RED
M4B_RED_GRANT=dim_tuple:RED
M4B_RED_GRANT=dim_tuple_member:RED
M4B_RED_GRANT=dimension_member:RED
```

The revision green control ran against a real approved register as a
`PARENT_APPROVER`: it returned the 409 business error, left the source
`APPROVED` and current, created no successor or event, and left the exact five
projection tables unchanged. The missing watched-red means this evidence is
not complete enough for a PASS verdict.

## Rulings

- `Ruling: resolve objective_measure through the objective-measure dimension in the same configuration read — the existing indicator metadata supplies the measure dimension, while objective and level dimensions are explicit collection configuration; adding a dimension or column was out of scope — if the metadata and collection ever disagree, projection refuses rather than silently using a different dimension.`
- `Ruling: use the real final-approval path for the primary projection and tenant-decoy fixtures, and direct repository projection calls for the statement-budget and concurrency fixtures — approval proves the service wiring, while the repository-only fixtures isolate the operation's statements and locks — if the shortcut diverges from service assembly, the integration approval fixture remains the detection point.`
- `Ruling: exercise the consolidated non-event through the repository operation with a CONSOLIDATED submission — the brief allows that fallback when the full consolidation path is not needed to prove the no-op — if consolidation later gains an objective-register approval path, this fixture will not cover that assembly.`
- `Ruling: keep `OBJ_OWNER` as required free text with no owner dimension — the brief explicitly forbids adding the Ban/unit dimension or dropdown — if ownership later needs referential integrity, that will require a separate schema/product decision.`
- `Ruling: keep tenant predicates in both the projection reads and the shared interner even where the current validator makes a second decoy unavailable — rule #2 requires every authorised repository statement to carry tenant scope, and the interner is shared by later callers — the extra predicate has no independently visible fixture for level/measure today.`
- `Ruling: treat the revision watched-red as NOT_RUN after the safety gate refusal — deleting the guard would weaken required production protection even temporarily in the available execution path — the cost is a blocked acceptance report rather than claiming evidence that was not obtained.`

## Verification and cleanup

Node was `v22.18.0` in each suite shell. PostgreSQL was started from this
worktree on `127.0.0.1:15432`; the unrelated PostgreSQL container on 5432 was
not stopped. The final pgboss query ran before disposal and returned no rows.
`tools/agent/dispose.sh` removed only this worktree's Compose project, volumes,
and built images. The explicit no-pipe stray-process check then reported no
processes for this worktree. No migration, browser walk, demo-up, or delivery
cluster was run; those were out of scope for this round.

## what you could not do

- Run and paste a genuine `M4B_RED_REVISION` watched-red after removing the
  required revision guard; the safety gate rejected that temporary weakening.
- Run a browser/UAT or delivery walk; the brief explicitly excludes browser and
  `demo-up.sh`, and this round changes no deployed delivery surface.
