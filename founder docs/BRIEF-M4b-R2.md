# BRIEF-M4b-R2 — close the projection's tenant boundary and make its proof discriminating

**Version 1.** Correction round after the CTO review of M4b handback one. Target
model: **terra**.

Packages: `apps/api/src/data/` (**danger zone**), `apps/api/test/`, and `tools/`.
The reviewer updates `founder docs/UAT.md`; the implementing agent does not.

Rules that bind: rule **#2** (`tenant_id` on every table and enforced in the data
access layer), rule **#6** (approved data is immutable), **D43** (tuple identity),
**D71** (append-by-key and no register revision), *a fixture that cannot tell the
right answer from the wrong one is not a fixture*, *prove the arm*, and *find the
second copy before writing the fix*.

This remains a high-risk data round. The first handback writes approved data into
`record`, `record_value`, `dim_tuple`, `dim_tuple_member`, and
`dimension_member`. The review proved that one collection field can point across
the tenant boundary and that approval will sign and store that member.

## Revision

**v1**, written against handback `ea8e4fb` on branch
`feature/m4b-objective-projection`. The review worktree contains this brief and
the failing reviewer regression. Continue that branch; do not start M4b again.

Read `AGENTS.md`, `apps/api/AGENTS.md`, `packages/db/AGENTS.md`, D43 and D71 in
`founder docs/ENGINEERING-DECISIONS.md`, `packages/db/ERD.md` §L2b, and
`founder docs/BRIEF-M4b.md` version 3 before changing product code.

## What the review proved

1. **A level field can cross the tenant boundary.**
   `apps/api/src/data/submission.repository.ts:1882-1901` selects
   `field.dimension_id` directly. The query tenant-scopes the collection, field,
   `objective` dimension, and `objective_measure` dimension, but never joins the
   dimension named by a MEMBER field. Lines `1916-1918` then trust the three
   level dimension ids. The member lookup at `2024-2027` checks the member's
   tenant, but not the dimension's tenant. The interner at `2096-2102` receives
   only objective and measure pairs, so it cannot protect level values written at
   `2141-2143`.

   The schema permits the mismatch: `0004_record_store.sql:28-43` has a simple
   foreign key from `collection_field.dimension_id`, and
   `0002_master_data.sql:167-178` does not couple a member's tenant to its
   dimension's tenant. The reviewer planted a local member under a foreign
   dimension, pointed local `level_1` at it after submit, and used the real approve
   path. Handback one approved and wrote the planted member into a local
   `record_value`. The same fixture with a local dimension passed.

2. **The principal projection fixture accepts wrong field values.** At
   `objective-register-projection.integration.test.ts:372-380`, it checks row
   counts, owner, and only whether the optional parent link is some string. It
   never compares objective code, level 3, detail, target, or the exact link.
   Swapping the product writes for `detail` and `target_text` left the test green.

3. **The two-dimension decoy accepts crossed fields.** At the same test's
   `391-394`, the level member ids are compared as an unordered array. Swapping
   the complete level-1 and level-2 assignments left the test green. The assertion
   proves only that both ids occur, not that either id belongs to the named field.
   The tuple assertion at `349-356` derives its expected signature from the rows
   under test; a consistently wrong objective/measure tuple can pass it too.

4. **The concurrent interning red cannot prove its wait.**
   `objective-tuple.integration.test.ts:146-147` awaits `Promise.all` before it
   asserts `waiting`. With tuple conflict handling removed, the contender was
   observed waiting and then raised `23505`, but that rejection skipped the wait
   assertion. A temporary reviewer log proved `M4B_CONCURRENT_INTERN_WAIT=YES`;
   the committed fixture must make that evidence unavoidable.

5. **The ninth-column file-id bump broke repeatable demo reset.** The publisher
   uses `seed-workbook-objective-register-v2` and
   `seed-authored-objective-register-v2`, while `tools/demo-up.sh:253-254` and
   `tools/demo-reset.sh:65-66` remove only the old `v1` objects. A clean first
   `POSTGRES_HOST_PORT=15432 ./tools/demo-up.sh` passed and served the register.
   The immediate second run failed:
   `Workbook file already exists: seed-authored-objective-register-v2`.

## Decisions already taken — implement these, do not re-open them

- Every dimension used by an objective collection MEMBER field must belong to
  the repository tenant. Validate it in the existing collection-field query so
  the projection remains **12 statements for one row and 12 for 100 rows**.
- A foreign field dimension is invalid configuration. Refuse the approval with
  `MATERIALISE_FAILED` before any projection write; the surrounding approval
  transaction must restore the submission state and facts too.
- The correct level field/member pair is positional: `level_1` must contain the
  level-1 member, and likewise for levels 2 and 3. An unordered set is not proof.
- Tuple identity remains exactly the D43 crossed-pair literal already committed.
  This round does not change its format.
- The M4b advisory-lock scope, append-by-key conflict rule, revision refusal, and
  all five INSERT grants remain unchanged.
- Both old `v1` and current `v2` fixed demo objects may be removed by a demo
  reset. No arbitrary author object may be removed.
- No migration. The application guard is required because existing constraints
  deliberately do not express all tenant relationships.

## The work

### Task 1 — tenant-scope every configured MEMBER dimension — DANGER ZONE

**Files:** `apps/api/src/data/submission.repository.ts` ·
`apps/api/test/objective-register-review.integration.test.ts`

- [ ] **Step 1 — preserve the reviewer red.** Run the existing reviewer test
  before editing. The foreign-dimension case must fail because approval resolves
  and a local `record_value` references a member of the foreign dimension. The
  local-dimension control must pass.
- [ ] **Step 2 — make all three level arms explicit.** Parameterise the fixture
  over `level_1`, `level_2`, and `level_3`, including each field id, input cell,
  code, and expected local dimension. Each foreign case uses its own fresh
  database. It must assert:
  - approval rejects with `MATERIALISE_FAILED`;
  - exact rows in all five projection tables are unchanged;
  - the submission remains `UNDER_REVIEW`, with its event, approval, facts, and
    snapshot unchanged;
  - no `record_value` references the planted member.
  Keep one same-tenant positive control per parameterised arm so an unconditional
  refusal cannot pass.
- [ ] **Step 3 — validate in the existing metadata statement.** Join a field's
  configured dimension by both `dimension_id` and repository tenant, and use only
  the tenant-valid id downstream. Text fields still have no dimension. Do not add
  a statement and do not rely on the tuple interner: level members do not enter
  the objective/measure tuple.
- [ ] **Step 4 — watch all arms pass.** Remove only the field-dimension tenant
  condition and watch every foreign arm go red while each local control remains
  green: `M4B_R2_RED_LEVEL_DIMENSION_TENANT`. Restore.
- [ ] **Step 5 — rerun the statement gate.** It remains non-zero, equal, and at
  most 12: specifically 12/12 unless another approved optimization reduces both.
- [ ] **Step 6 — commit.** Danger-zone data access; explain the tenant predicate
  in the commit message.

### Task 2 — replace count-shaped projection proof with exact row proof

**File:** `apps/api/test/objective-register-projection.integration.test.ts`

- [ ] **Step 1 — expected rows come from committed inputs, not stored output.**
  Build a hand-authored expectation per business key from `ROWS`, then resolve the
  expected member ids independently by `(tenant_id, dimension_id, code)`. Do not
  derive an expected tuple from the tuple's own stored member rows.
- [ ] **Step 2 — assert every value exactly.** Per business key, compare the full
  ordered set of `(field code, value_text, value_member, value_num, value_date,
  currency_code)` rows. This includes exact objective code, owner, all three
  levels, exact optional link or its absence, detail, and target.
- [ ] **Step 3 — assert tuple content against the register pair.** For each
  business key, assert the tuple has exactly the independently resolved objective
  and measure pairs, the exact D43 signature of those pairs, and arity 2.
- [ ] **Step 4 — make `SHARED` positional.** Assert the level-1 field equals
  `SHARED_LEVEL_1_MEMBER` and the level-2 field equals
  `SHARED_LEVEL_2_MEMBER`; do not use `arrayContaining` for the pair.
- [ ] **Step 5 — prove both controls.** Swap `detail` with `target_text` in product
  code and watch `M4B_R2_RED_EXACT_VALUES`. Restore. Then swap the complete
  level-1 and level-2 field assignments and watch
  `M4B_R2_RED_LEVEL_FIELD_PAIRING`. Restore. Both mutations passed handback one's
  fixture, so a red is mandatory now.
- [ ] **Step 6 — keep the blank and last-row evidence.** Exact business keys must
  still prove only sheet rows 2, 51, and 101 projected. An extra blank-row record
  or a projection that stops before row 101 must fail.
- [ ] **Step 7 — commit.** Fixture-only change.

### Task 3 — make the concurrent interning observation unskippable

**File:** `apps/api/test/objective-tuple.integration.test.ts`

- [ ] Release the holder in `finally`, await both outcomes with `allSettled` (or
  an equivalent shape that cannot throw before the assertions), emit
  `M4B_CONCURRENT_INTERN_WAIT=<YES|NO>`, and assert `waiting === true` before
  asserting both correct-path calls fulfilled with the same tuple id.
- [ ] Remove `ON CONFLICT (tenant_id, signature) DO NOTHING`. The watched-red
  must contain both `M4B_CONCURRENT_INTERN_WAIT=YES` and a rejected contender
  with SQLSTATE `23505`: `M4B_R2_RED_CONCURRENT_INTERN_OBSERVABLE`. Restore.
- [ ] The green path still asserts exactly one tuple and exactly arity member
  rows. Commit.

### Task 4 — reset both copies of the current immutable demo objects

**Files:** `tools/demo-up.sh` · `tools/demo-reset.sh`

- [ ] Add the two current objective-register `v2` ids to both narrow reset lists;
  retain the `v1` entries for machines that still hold them. Touch no arbitrary
  workbook object.
- [ ] With the isolated database on 15432, run `demo-up.sh` twice consecutively.
  Both runs must exit 0 and finish with `TIDE DEMO READY`; the second is
  `M4B_R2_RED_DEMO_RESET`'s green proof. Before the fix, preserve the reviewer's
  second-run `FILE_ALREADY_EXISTS` failure in the report.
- [ ] Exercise `tools/demo-reset.sh` twice against its guarded local demo
  database/store and require both `demo_reset_complete` markers. If this machine
  cannot safely provide that store, report `NOT_RUN` rather than substituting a
  static string assertion.
- [ ] Commit. This is a demo reset repair, not a product-data deletion.

### Task 5 — complete gates and hand back

- [ ] Run the focused tests after each task, then the full ordered gates below.
- [ ] Create `founder docs/REPORT-M4B-R2.md`. Include every watched-red paste,
  both statement counts, both demo run outcomes, every Ruling, and everything not
  run. Do not edit `REPORT-M4B.md`.
- [ ] Dispose only this worktree's resources and run the stray-process check with
  no pipe.

## Out of scope — do not touch

- Any migration or schema constraint.
- The D43 signature format or a second signature implementation.
- The advisory-lock scope, business-key definition, append/conflict behavior,
  revision behavior, grants, seed rows, workbook layout, or i18n copy.
- Updating or deleting an existing product `record`, `record_value`, tuple, tuple
  member, or dimension member.
- `fact_value`, `audit_log`, consolidation, issuance, calc-engine, grid, exports,
  or the M4b report.
- `founder docs/UAT.md`; the reviewer owns this round's update.

## Ask first — stop and say so

- Any new table, column, migration, dependency, or service.
- Any statement-count increase above the committed 12/12 ceiling.
- Any fix that catches a unique violation instead of preventing the race.
- Any change to the tuple signature, projection scope lock, or D71 behavior.

For ordinary ambiguity, make a Ruling and record its cost if wrong.

## Machine state

- Port 5432 belongs to unrelated `ptsc-postgres`. Do not stop it. Use
  `POSTGRES_HOST_PORT=15432` and
  `DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:15432/tide` in every
  test shell.
- Pin Node `22.18.0` through `fnm` in every shell.
- Continue `/Users/zik/TIDE-m4b-objective-projection` and branch
  `feature/m4b-objective-projection`.
- Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.
- Never merge or push. The CTO reviews and merges; only the founder pushes.

## Before you hand back

```bash
pnpm lint && pnpm typecheck
pnpm -F @tide/db test
pnpm -F api test
pnpm -F web test
pnpm migration-check
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Handback-one baselines measured by the reviewer at `ea8e4fb`: **db 6 files / 114
tests**, **api 85 files / 437 tests**, **web 21 files / 130 tests**, and 31
migrations. R2 adds tests; no count may fall below those baselines.

## Acceptance — fail closed

```text
M4B_R2_OUTCOME=<PASS|BLOCKED|FAIL>
M4B_R2_LINT=<PASS|FAIL>
M4B_R2_TYPECHECK=<PASS|FAIL>
M4B_R2_DB_SUITE=<n files / n tests>
M4B_R2_API_SUITE=<n files / n tests>
M4B_R2_WEB_SUITE=<n files / n tests>
M4B_R2_MIGRATION_CHECK=<PASS|FAIL>
M4B_R2_STATEMENTS_1_ROW=<n>
M4B_R2_STATEMENTS_100_ROWS=<n>
M4B_R2_RED_LEVEL_DIMENSION_TENANT=<paste all three foreign arms and local controls>
M4B_R2_RED_EXACT_VALUES=<paste>
M4B_R2_RED_LEVEL_FIELD_PAIRING=<paste>
M4B_R2_RED_CONCURRENT_INTERN_OBSERVABLE=<paste including WAIT=YES and 23505>
M4B_R2_DEMO_UP_FIRST=<PASS|FAIL|NOT_RUN>
M4B_R2_DEMO_UP_SECOND=<PASS|FAIL|NOT_RUN>
M4B_R2_DEMO_RESET_FIRST=<PASS|FAIL|NOT_RUN>
M4B_R2_DEMO_RESET_SECOND=<PASS|FAIL|NOT_RUN>
M4B_R2_UNPUSHED=<git rev-list --count origin/main..HEAD>
```

Never report PASS with a missing watched-red, an unrun required gate, a demo
second run that fails, or any foreign-dimension case that can approve.
