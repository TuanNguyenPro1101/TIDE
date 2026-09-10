# BRIEF-M1 — an indicator may be qualitative, and a qualitative cell never becomes a fact

**Version 1.** Packages: `packages/db` (**danger zone**), `apps/api`,
`packages/shared`.
Rules that bind: `AGENTS.md` — the **Ask first** list (core data model), rule
**#1** (`fact_value` is INSERT-only), rule **#4** (`agg_method` is mandatory),
rule **#6** (approved data is immutable), the danger-zone rule for
`packages/db/`, *"every guard ships with a negative fixture that has been
watched to fail, and something has to run it"*, and *"a fixture that cannot tell
the right answer from the wrong one is not a fixture."*
Also binding: `packages/db/AGENTS.md` — hand-written numbered SQL, `-- up` and
`-- down`, **the down section is executed by `pnpm -F @tide/db test`**.

## Revision

This is **v1**, written against `a2ff145` on local `main`. `origin/main` is 4
commits behind that; **run `git rev-list --count origin/main..HEAD` yourself and
report what it says** rather than trusting this number, which is one commit old
the moment this brief lands.

Design this round implements: `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`
§1.3. Read §0 and §1 of that spec before starting — this brief does not repeat
why the objective report needs qualitative cells.

## Why this round exists

TIDE has no cell a unit can type words into. Two rules, in different files,
combine to forbid it:

- `apps/api/src/binding/binding.service.ts:862` —
  `editableNow = Boolean(binding && isWritableInState(binding, overlay.state) && cell.formula === undefined)`.
  **A cell with no binding is `locked: true`.** So a typable cell must be bound.
- `apps/api/src/submission/commit.service.ts:191-200` — `numericValue()` throws
  `VALUE_INVALID` for anything that is not a finite number, and every
  `WRITE`/`INPUT` binding reaches it at approval.

So a typable cell must be bound, and a bound cell must approve to a number.
The objective report has nine typed cells per row and **at most three are
numeric**; the rest are a status, a date, an explanation and an evidence note.

The storage is not what blocks this. `submission_cell_value` already holds
`raw_value TEXT` with `value_type IN ('NUMBER','TEXT','BOOLEAN','DATE','EMPTY')`
(`0006_submission_workflow.sql:52-53`), the `0027` trigger already freezes those
cells outside `DRAFT`/`RETURNED`, and `0025`'s `rendered_hash` is a hash over
*"every cell the approved workbook rendered"* — **cells, not facts**. A
qualitative cell therefore inherits rule #6 with no new mechanism. What is
missing is a way to say *this indicator is not a number*, and a commit path that
believes it.

## The precedent to copy, not to invent around

`0013_agg_method_first.sql` widened `indicator.agg_method`'s CHECK by dropping
the constraint and adding it back, in both directions. **This migration is the
same shape on the same table.** Read `0013` before writing `0029`.

The `MEMBER` column pair also has an exact precedent: `collection_field`
(`0004_record_store.sql:30-43`) carries `data_type` plus a nullable
`dimension_id` and the CHECK `((data_type = 'MEMBER') = (dimension_id IS NOT NULL))`.
`indicator` gets the same pair for the same reason: a member-typed thing must
say which dimension its vocabulary comes from.

## The work

### Task 1 — the migration

**Files:**
- Create: `packages/db/migrations/0029_indicator_qualitative_value_types.sql`
- Test: `packages/db/test/schema.test.ts` (append a `describe`)

**Produces:** `indicator.value_type` additionally accepts `'TEXT'`, `'DATE'`,
`'MEMBER'`; `indicator.dimension_id UUID NULL` referencing
`dimension (dimension_id)`; two CHECK constraints named
`indicator_member_needs_dimension` and `indicator_qualitative_is_not_aggregated`.

- [ ] **Step 1 — write the failing tests first.** Append to
  `packages/db/test/schema.test.ts`. Four cases, and **two of them are
  controls** — a migration that rejected everything would pass the negatives
  alone:

```ts
describe('D69 / M1 — an indicator may be qualitative', () => {
  it('accepts a TEXT indicator that aggregates nothing', async () => {
    await expect(pool.query(
      `INSERT INTO indicator (tenant_id, code, name, agg_method, input_mode, value_type)
       VALUES ($1, 'OBJ_EXPLANATION', 'Objective explanation', 'NONE', 'INPUT_ONLY', 'TEXT')`,
      [seeded.tenantId],
    )).resolves.toBeDefined();
  });

  it('refuses a qualitative indicator that claims an aggregation', async () => {
    await expect(pool.query(
      `INSERT INTO indicator (tenant_id, code, name, agg_method, input_mode, value_type)
       VALUES ($1, 'OBJ_BAD_AGG', 'Bad', 'SUM', 'INPUT_ONLY', 'TEXT')`,
      [seeded.tenantId],
    )).rejects.toThrow(/indicator_qualitative_is_not_aggregated/i);
  });

  it('refuses a MEMBER indicator with no dimension', async () => {
    await expect(pool.query(
      `INSERT INTO indicator (tenant_id, code, name, agg_method, input_mode, value_type)
       VALUES ($1, 'OBJ_STATUS_BAD', 'Status', 'NONE', 'INPUT_ONLY', 'MEMBER')`,
      [seeded.tenantId],
    )).rejects.toThrow(/indicator_member_needs_dimension/i);
  });

  it('refuses a numeric indicator that claims a dimension', async () => {
    const { rows: [dimension] } = await pool.query<{ dimension_id: string }>(
      `INSERT INTO dimension (tenant_id, code, name) VALUES ($1, 'objective_status', 'Objective status')
       RETURNING dimension_id`,
      [seeded.tenantId],
    );
    await expect(pool.query(
      `INSERT INTO indicator (tenant_id, code, name, agg_method, input_mode, value_type, dimension_id)
       VALUES ($1, 'CASH_BAD_DIM', 'Bad', 'SUM', 'INPUT_ONLY', 'MONEY', $2)`,
      [seeded.tenantId, dimension.dimension_id],
    )).rejects.toThrow(/indicator_member_needs_dimension/i);
  });
});
```

- [ ] **Step 2 — run them and watch all four fail.**

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v
docker compose up -d postgres
pnpm -F @tide/db test -- schema.test.ts
```

Expected: the first case fails with `violates check constraint
"indicator_value_type_check"`; the other three fail because the constraints do
not exist yet, so the inserts **succeed** and `rejects.toThrow` fails. **Both
failure shapes are required evidence — paste both into the report.** A negative
case that fails for the wrong reason is not yet a guard.

- [ ] **Step 3 — write the migration.**

```sql
-- up
-- M1 — an indicator may be qualitative, and a qualitative one aggregates nothing.
--
-- Rule #4 makes agg_method mandatory because a missing one makes every time
-- roll-up silently wrong. 'NONE' is the honest answer for a sentence, and it is
-- a different fact from "left blank" — which is why it is a CHECK and not a
-- convention.
--
-- dimension_id copies collection_field (0004:30-43) exactly: a member-typed
-- thing must name the dimension its vocabulary comes from, or the validator has
-- nothing to check against.
--
-- Widening by DROP + ADD follows 0013_agg_method_first.sql on this same table.
ALTER TABLE indicator DROP CONSTRAINT indicator_value_type_check;
ALTER TABLE indicator ADD CONSTRAINT indicator_value_type_check
  CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT', 'TEXT', 'DATE', 'MEMBER'));

ALTER TABLE indicator ADD COLUMN dimension_id UUID REFERENCES dimension (dimension_id);

ALTER TABLE indicator ADD CONSTRAINT indicator_member_needs_dimension
  CHECK ((value_type = 'MEMBER') = (dimension_id IS NOT NULL));

ALTER TABLE indicator ADD CONSTRAINT indicator_qualitative_is_not_aggregated
  CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT') OR agg_method = 'NONE');

-- down
ALTER TABLE indicator DROP CONSTRAINT indicator_qualitative_is_not_aggregated;
ALTER TABLE indicator DROP CONSTRAINT indicator_member_needs_dimension;
ALTER TABLE indicator DROP COLUMN dimension_id;
ALTER TABLE indicator DROP CONSTRAINT indicator_value_type_check;
ALTER TABLE indicator ADD CONSTRAINT indicator_value_type_check
  CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT'));
```

**No grant line.** `packages/db/AGENTS.md` requires a grant in the migration
that creates a **table**; this creates a column on a table `0008` already
granted, and a spurious grant here would be a second place the rule lives.

**The `-- down` narrows the CHECK, so it fails if a qualitative indicator
exists.** That is correct — a down that silently discarded rows would be worse —
but it means the rollback is only clean on a database with none. `pnpm -F
@tide/db test` rolls every migration back, so **run the full db suite, not only
`schema.test.ts`**, and report what the rollback did.

- [ ] **Step 4 — run the tests and the checkers.**

```bash
pnpm -F @tide/db test
pnpm migration-check
```

Expected: all four new cases pass, the existing suite is unchanged, and
`migration-check` reports symmetry.

- [ ] **Step 5 — commit.**

```bash
git add packages/db/migrations/0029_indicator_qualitative_value_types.sql packages/db/test/schema.test.ts
git commit -m "feat(db): an indicator may be qualitative, and a qualitative one aggregates nothing"
```

### Task 2 — widen the TypeScript surface and let the compiler enumerate the call sites

**Files:**
- Modify: `apps/api/src/binding/types.ts:138`, `apps/api/src/binding/types.ts:157`
- Modify: `apps/api/src/binding/binding.service.ts:47-52`

**Consumes:** nothing from Task 1 at compile time.
**Produces:** `IndicatorRecord['valueType']` and `BindingRecord['valueType']`
both become `'MONEY' | 'RATIO' | 'QUANTITY' | 'COUNT' | 'TEXT' | 'DATE' | 'MEMBER'`;
an exported `NUMERIC_VALUE_TYPES: ReadonlySet<BindingRecord['valueType']>` in
`apps/api/src/binding/types.ts`.

- [ ] **Step 1 — widen the two unions.** Both lines currently read
  `readonly valueType: 'MONEY' | 'RATIO' | 'QUANTITY' | 'COUNT';`. Replace both
  with the seven-member union, and add beneath them:

```ts
/**
 * The value types that have a home in fact_value, whose value_num is
 * NUMERIC(38,9) NOT NULL. Everything else is a qualitative cell: frozen in
 * submission_cell_value by the 0027 trigger and covered by 0025's render hash,
 * but never a fact.
 */
export const NUMERIC_VALUE_TYPES: ReadonlySet<BindingRecord['valueType']> =
  new Set(['MONEY', 'RATIO', 'QUANTITY', 'COUNT']);
```

- [ ] **Step 2 — run `typecheck` and let it list the call sites.**

```bash
pnpm typecheck
```

Expected: **at least one error**, in `binding.service.ts:47`, because
`NUMBER_FORMATS` is `Readonly<Record<IndicatorRecord['valueType'], string>>` and
three keys are now missing. **Paste the full error list into the report** — it
is the authoritative enumeration of consumers, and it is more trustworthy than
any grep in this brief. If it names a file this brief does not mention, **stop
and say so** rather than editing it.

- [ ] **Step 3 — add the three formats.**

```ts
const NUMBER_FORMATS: Readonly<Record<IndicatorRecord['valueType'], string>> = {
  MONEY: '#,##0',
  RATIO: '0.00%',
  QUANTITY: '#,##0.00',
  COUNT: '#,##0',
  // '@' is Excel's text format: it stops a code like TC-GS-01 being read as a
  // formula or a date. DD/MM/YYYY is the format Ban ATCL's own instruction
  // sheet mandates.
  TEXT: '@',
  MEMBER: '@',
  DATE: 'dd/mm/yyyy',
};
```

- [ ] **Step 4 — `pnpm typecheck && pnpm lint`.** Expected: clean.

- [ ] **Step 5 — commit.**

```bash
git add apps/api/src/binding/types.ts apps/api/src/binding/binding.service.ts
git commit -m "feat(api): the binding layer knows which value types are numeric"
```

### Task 3 — a qualitative binding never reaches `fact_value`

**Files:**
- Modify: `apps/api/src/submission/commit.service.ts` — inside
  `for (const binding of materialised.bindings)`, which begins at **line 342**
  and pushes at **line 416**
- Test: `apps/api/test/m1-qualitative-cells.integration.test.ts` (create)

**Consumes:** `NUMERIC_VALUE_TYPES` from Task 2.

- [ ] **Step 1 — confirm the type before editing.** `materialised.bindings` must
  be `BindingRecord[]` for `binding.valueType` to exist. Verify it:

```bash
grep -n "bindings" apps/api/src/binding/types.ts | head
```

If `materialised.bindings` is **not** `BindingRecord`, the field is not there
and this brief is wrong about the shape — **stop and report it**, do not add a
lookup to work around it.

- [ ] **Step 2 — write the failing test.** Create
  `apps/api/test/m1-qualitative-cells.integration.test.ts`, modelled on
  `apps/api/test/approved-write-paths.integration.test.ts:1-45` for its
  `createTestDatabase` + `publishDemoWorkbook` setup. The test publishes a
  workbook carrying **one extra `TEXT` binding** beside the demo's numeric ones,
  types a sentence into it, approves, and asserts **both halves**:

```ts
it('freezes a qualitative cell without writing a fact', async () => {
  // ... type WITNESS into the TEXT cell, submit and approve as the unit ...

  // Half one: no fact. On its own this passes for an implementation that
  // silently discarded the cell.
  const facts = await applicationDatabase
    .selectFrom('fact_value')
    .select('fact_id')
    .where('indicator_id', '=', textIndicatorId)
    .execute();
  expect(facts).toHaveLength(0);

  // Half two — the control that makes half one mean something: the words are
  // still there, in the approved submission.
  const cells = await applicationDatabase
    .selectFrom('submission_cell_value')
    .select(['raw_value', 'value_type'])
    .where('submission_id', '=', submissionId)
    .where('cell_ref', '=', textCellRef)
    .execute();
  expect(cells).toEqual([{ raw_value: WITNESS, value_type: 'TEXT' }]);
});
```

Use a witness string no other fixture could produce, e.g.
`const WITNESS = 'M1 witness — giải trình của đơn vị';`.

- [ ] **Step 3 — run it and watch it fail with `VALUE_INVALID`.**

```bash
pnpm -F api test -- m1-qualitative-cells
```

Expected: the approval throws `SubmissionCommitError: VALUE_INVALID`, from
`commit.service.ts:191`. **That exact error is the proof the round is needed** —
paste it into the report.

- [ ] **Step 4 — add the skip.** Immediately after the `if/else if/else` chain
  that sets `sourceType` (it ends with `continue;` around line 352) and
  **before** the `if (!binding.componentKey)` check:

```ts
    // A qualitative binding carries the unit's own words, a date, or a declared
    // member. fact_value.value_num is NUMERIC(38,9) NOT NULL, so there is no
    // coordinate for it there — and it needs none: the 0027 trigger freezes the
    // cell outside DRAFT/RETURNED, and 0025's rendered_hash is a hash over every
    // cell the approved workbook rendered, not over the facts it wrote. This is
    // what lets one form carry a figure and the sentence that explains it.
    if (!NUMERIC_VALUE_TYPES.has(binding.valueType)) {
      continue;
    }
```

- [ ] **Step 5 — run it and watch both halves pass, then run the whole suite.**

```bash
pnpm -F api test -- m1-qualitative-cells
pnpm -F api test
```

The full run matters more than the new file: this edit sits in the approval
path, and **twelve existing commit cases run through the same loop**.

- [ ] **Step 6 — break it on purpose and watch the control fire.** Comment out
  the `continue` and re-run: the test must go red with `VALUE_INVALID`. Then
  change the skip to `continue` **unconditionally** and re-run: half two must go
  red while half one stays green. **Report both observations.** Without the
  second, half one is a fixture that accepts an implementation which threw the
  words away.

- [ ] **Step 7 — commit.**

```bash
git add apps/api/src/submission/commit.service.ts apps/api/test/m1-qualitative-cells.integration.test.ts
git commit -m "feat(api): a qualitative binding is frozen with the submission, never written as a fact"
```

### Task 4 — a `MEMBER` cell only accepts declared vocabulary

**Files:**
- Modify: `packages/shared/src/submission.ts:16-34` (add one code)
- Modify: `apps/api/src/submission/commit.service.ts` (add an assertion beside
  `assertMinimumCashComment`, which begins at line 206)
- Test: `apps/api/test/m1-qualitative-cells.integration.test.ts` (extend)

- [ ] **Step 1 — add the failure code.** Insert `'MEMBER_VALUE_UNKNOWN',` into
  the `submissionFailureCodes` array at `packages/shared/src/submission.ts`.
  Then check the exported *surface*, not just the array name:

```bash
grep -rn "submissionFailureCodeSchema\|submissionFailureCodes" apps packages | grep -v "packages/shared/src/submission.ts"
```

F63 shipped a brief that grepped the array's name and missed the consumer that
imports the **schema**. Report every hit and whether it needed a change.

- [ ] **Step 2 — write the failing test.** Two cases, and the positive one is
  what stops the guard from simply refusing everything:

```ts
it('refuses a status outside the declared vocabulary', async () => {
  // 'Chưa đạt' is a real value from Ban ATCL's own Q1 sheet that is absent from
  // their own catalogue. Reject it.
  await expect(approveWithStatus('Chưa đạt')).rejects.toThrow(/MEMBER_VALUE_UNKNOWN/);
});

it('accepts a status that is in the vocabulary', async () => {
  await expect(approveWithStatus('Đạt')).resolves.toBeDefined();
});
```

- [ ] **Step 3 — run both and watch the first fail.**

```bash
pnpm -F api test -- m1-qualitative-cells
```

Expected: the first case fails because nothing rejects the value; the second
already passes.

- [ ] **Step 4 — implement the assertion.** Beside `assertMinimumCashComment`,
  add `assertMemberValues`: for every binding whose `valueType` is `'MEMBER'`,
  read the cell's value and require a `dimension_member` row with that `code`
  under the indicator's `dimension_id`. Throw
  `new SubmissionCommitError('MEMBER_VALUE_UNKNOWN', …)` naming the sheet, the
  cell and the value. Follow `assertMinimumCashComment`'s shape: it collects
  from `materialised.bindings`, decides, and throws once.

**Ruling you may make:** whether the member lookup is one batched query before
the loop or one per cell. Batch it if the shape allows; record the choice as a
`Ruling:` line either way.

- [ ] **Step 5 — run both cases, then the full API suite.**

```bash
pnpm -F api test -- m1-qualitative-cells
pnpm -F api test
```

- [ ] **Step 6 — commit.**

```bash
git add packages/shared/src/submission.ts apps/api/src/submission/commit.service.ts apps/api/test/m1-qualitative-cells.integration.test.ts
git commit -m "feat(api): a MEMBER cell only accepts a declared dimension member"
```

### Task 5 — a qualitative indicator may not be bound outside `SELF`

**Files:**
- Modify: `apps/api/src/binding/binding.service.ts` — the publish-time issue
  block; `issues.push(issue({…}))` sites run from line 330 to line 475
- Test: `apps/api/test/binding.service.test.ts` (extend)

- [ ] **Step 1 — write the failing test.** A published band with
  `entityScope: 'CHILDREN'` on a `TEXT` indicator must produce an issue with
  `severity: 'ERROR'` and a code of `BINDING_QUALITATIVE_SCOPE_INVALID`. Assert
  the code and the severity, not the message.

- [ ] **Step 2 — run it and watch it fail** — no issue is raised today.

```bash
pnpm -F api test -- binding.service
```

- [ ] **Step 3 — implement.** Read the neighbouring `issues.push(issue({…}))`
  calls at lines 374-475 and follow their exact shape, including how they build
  `messageKey` (rule #10 — every visible string goes through an i18n key).

- [ ] **Step 4 — add the control.** The **same** band with
  `entityScope: 'SELF'` must publish with no issue. A guard that rejects every
  qualitative binding would pass step 1 alone.

- [ ] **Step 5 — run, then commit.**

```bash
pnpm -F api test
git add apps/api/src/binding/binding.service.ts apps/api/test/binding.service.test.ts
git commit -m "feat(api): publishing refuses a qualitative binding outside SELF scope"
```

## Acceptance — machine-readable block first

```
M1_MIGRATION=PASS|FAIL          # pnpm -F @tide/db test, full suite, up and down
M1_MIGRATION_CHECK=PASS|FAIL    # pnpm migration-check
M1_TYPECHECK=PASS|FAIL          # pnpm typecheck
M1_LINT=PASS|FAIL               # pnpm lint
M1_API_SUITE=PASS|FAIL          # pnpm -F api test, full suite
M1_WATCHED_RED_NO_FACT=<paste>  # Task 3 Step 6, first observation
M1_WATCHED_RED_NO_WORDS=<paste> # Task 3 Step 6, second observation
M1_MEMBER_POSITIVE=PASS|FAIL    # Task 4, 'Đạt' still approves
M1_SCOPE_POSITIVE=PASS|FAIL     # Task 5, SELF still publishes
M1_UNPUSHED=<number>            # git rev-list --count origin/main..HEAD
```

Then, in prose: what the `pnpm typecheck` error list in Task 2 Step 2 named, and
whether it matched this brief.

## Out of scope — do not touch

- `record`, `collection`, `collection_field` — that is **round M2**, a separate
  brief. Adding `business_key` here merges two danger-zone migrations into one
  review.
- The band axis `dimTupleId` — round M3.
- Any template, seed, or demo workbook. This round adds a **capability**; the
  objective form that uses it is round M4/M5.
- `packages/shared/src/values.ts`. Its `valueTypeSchema` looks like the same
  vocabulary and **is not the indicator column** — it has no consumer outside
  its own file. Leave it. Say in the report that you found it and left it.
- Consolidation, `consolidation_input`, `entity_scope` behaviour beyond the
  publish-time refusal in Task 5.
- `fact_value`, its partitions, its grants, its triggers.

## Ask first — stop, do not rule

- Anything that requires **editing an applied migration**. Write a new one.
- Anything that would let a qualitative value reach `fact_value` — including
  coercing text to a number, or defaulting it to `0`.
- Any change to `isWritableInState` or `isApprovalInputBinding`. This round does
  not change **which** cells are editable; it changes what happens to their
  values at approval. If you believe editability must change, stop and say why.
- Any relaxation of an existing CHECK, trigger or revoke.
- A finding in `packages/db/` that is not in this brief: **report it, do not
  fix it.**

## Machine

`docker compose up -d postgres` is enough for the db suite; the API suite
creates its own databases. **Port 5432 must be free of anything but that
container** — if it is not, say so and stop, do not stop what is holding it.

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v   # must print v22.18.0
tools/agent/worktree.sh new m1-qualitative
```

Before handing back, from your own worktree:

```bash
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

**Never commit to `main`, never merge, never push.**

## Deliverables

1. Five commits on `feature/m1-qualitative`, in the task order above.
2. A session report with the acceptance block, both watched-red pastes, the
   `typecheck` error list, every `Ruling:` line, and **what you could not do**.
