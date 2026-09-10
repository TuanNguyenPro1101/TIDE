# BRIEF-M1 — a unit can type words into a form, and those words never become a fact

**Version 2.** Packages: `packages/db` (**danger zone**), `apps/api`,
`packages/grid`, `apps/web` (i18n only).
Rules that bind: `AGENTS.md` — the **Ask first** list (core data model), rule
**#1**, rule **#4**, rule **#6**, rule **#10**, the danger-zone rule for
`packages/db/`, *"every guard ships with a negative fixture that has been
watched to fail, and something has to run it"*, *"a fixture that cannot tell the
right answer from the wrong one is not a fixture"*, and **"a green suite is not
evidence a human can use the thing."**
Also binding: `packages/db/AGENTS.md` — hand-written numbered SQL, `-- up` and
`-- down`, **the down section is executed by `pnpm -F @tide/db test`**.

## Revision

This is **v2**, written against `e3f0fde` on local `main`. **Run
`git rev-list --count origin/main..HEAD` yourself** and report it.

A brief review returned **NO-GO on v1 with eleven blockers, and all eleven held
against the source.** None was a matter of taste. v2 is not a patch of v1: two
of those blockers showed v1 was carrying two capabilities in one round, so the
scope is **smaller**, and the vocabulary half has moved to a round of its own.

**ERD approval, which v1 lacked.** `packages/db/AGENTS.md` puts *any new column*
on the Ask-first list and says the ERD is approved before it is implemented. The
founder-approved business design was not that approval. `packages/db/ERD.md` now
carries it, dated 2026-09-10: `indicator.value_type` gains `'TEXT'`, and
`record.business_key` for M2. **This round adds no column at all**, so it needs
only the vocabulary line.

## Changed from v1

- **`'MEMBER'`, `indicator.dimension_id` and the whole vocabulary validator are
  gone from this round.** v1's Task 4 needed the dimension of a MEMBER indicator
  and neither `IndicatorRecord` (`apps/api/src/binding/types.ts:132-139`) nor
  `getIndicators` (`apps/api/src/data/binding.repository.ts:214-234`) carries
  one — so it required a change in `apps/api/src/data/`, a second danger zone,
  in a round whose out-of-scope list forbade it. The review also found that
  nothing can render a member dropdown at all: `CellDef` has no vocabulary field
  (`packages/calc-engine/src/types.ts:108`) and the catalogue exposes no
  dimension members (`packages/shared/src/catalogue.ts:8`) — **and no round in
  the plan owned that gap.** It is now round **M1b**, which owns the column, the
  validator, the catalogue, the dropdown and the i18n together.
- **`'DATE'` is dropped, deliberately.** With no `numberFormat` (see below) a
  DATE indicator behaves exactly like a TEXT one, so nothing in this round could
  tell them apart. A capability nobody has watched work is not a capability.
- **v1's `NUMBER_FORMATS` entries were the defect this round exists to
  remove.** v1 added `TEXT: '@'`, `MEMBER: '@'`, `DATE: 'dd/mm/yyyy'`.
  `binding.service.ts:867` attaches a `numberFormat` to every bound cell, and
  the grid treats **any** cell carrying one as numeric: it stores it through
  `numericCellValue` (`packages/grid/src/native-instance.ts:151`), lists it in
  `numericFormats` (`:483`), and **reverts an edit that fails numeric parsing**
  (`:376`). v1 would have shipped an API suite that passed while a user could
  not type a word. v2 **suppresses** the format instead, and proves it in the
  grid.
- **v1's Task 1 demanded evidence that cannot exist.** It said three negative
  inserts would succeed before the migration. They do not: `value_type = 'TEXT'`
  already violates `indicator_value_type_check`
  (`packages/db/migrations/0002_master_data.sql:103`), so those cases fail on the
  old constraint, not by being accepted. v2 watches each new constraint red
  **after** the widening.
- **v1's second control was inert.** An unconditional `continue` empties the fact
  array; `insertFacts` returns early on an empty array
  (`apps/api/src/data/submission.repository.ts:1755-1757`) and approval proceeds,
  so the autosaved text row survives and **both halves stayed green** — the exact
  wrong answer the control claimed to catch. v2 asserts a numeric sibling fact
  count and reads the witness back out of the **approved render**.
- **v1's `continue` skipped more than the fact write** — component-key checks,
  period resolution, empty-input handling, adjustment reasons, currency
  resolution. v2 forbids qualitative `ADJUSTMENT` and `DERIVED` at the database,
  so the skip is provably safe rather than argued to be.
- **v1 said M1 and M2 could run in parallel. They cannot.** Both edit
  `packages/db/test/schema.test.ts`, both bind 5432, and the db suite uses the
  fixed database `tide_test` and the cluster-global role `tide_app`
  (`packages/db/test/support/database.ts:11,39`). **M1 then M2, sequentially.**
- **Acceptance is now fail-closed** (`M1_OUTCOME`), and the out-of-scope list no
  longer forbids the round's own fixtures.

## Why this round exists

TIDE has no cell a unit can type words into. Two rules in two files combine to
forbid it:

- `apps/api/src/binding/binding.service.ts:862` —
  `editableNow = Boolean(binding && …)`. **An unbound cell is `locked: true`**,
  so a typable cell must be bound.
- `apps/api/src/submission/commit.service.ts:191-200` — `numericValue()` throws
  `VALUE_INVALID` for anything that is not a finite number, and every
  `WRITE`/`INPUT` binding reaches it at approval.

And a third, which the review found and v1 did not: even if both were solved,
`binding.service.ts:867` gives every bound cell a `numberFormat`, and the grid
reads that as *this cell is numeric* — so the browser would revert the words as
the user typed them.

The storage is not the obstacle. `submission_cell_value` already holds
`raw_value TEXT` with `value_type IN ('NUMBER','TEXT','BOOLEAN','DATE','EMPTY')`
(`0006_submission_workflow.sql:52-53`); `0027`'s trigger already freezes those
cells outside `DRAFT`/`RETURNED`; `0025`'s `rendered_hash` is a hash over *"every
cell the approved workbook rendered"* — **cells, not facts**. A qualitative cell
inherits rule #6 with no new mechanism.

## The work

### Task 1 — the migration

**Files:**
- Create: `packages/db/migrations/0029_indicator_text_value_type.sql`
- Test: `packages/db/test/schema.test.ts` (append a `describe`)

**Produces:** `indicator.value_type` additionally accepts `'TEXT'`; two CHECK
constraints, `indicator_qualitative_is_not_aggregated` and
`indicator_qualitative_is_input_only`.

**No column is added**, so `packages/db/src/schema.ts` needs no change —
`value_type` is already typed `string` there (`schema.ts:128`) and
`schema-types.test.ts` compares columns, not vocabularies. **Confirm that
yourself** before concluding this brief is right about it.

- [ ] **Step 1 — write the failing tests.** Four cases; the first is the control
  that stops a migration which rejects everything.

```ts
describe('M1 — an indicator may be qualitative', () => {
  const insertIndicator = (code: string, agg: string, mode: string, type: string) => pool.query(
    `INSERT INTO indicator (tenant_id, code, name, agg_method, input_mode, value_type)
     VALUES ($1, $2, $2, $3, $4, $5)`,
    [seeded.tenantId, code, agg, mode, type],
  );

  it('accepts a TEXT indicator that aggregates nothing and is typed by a person', async () => {
    await expect(insertIndicator('OBJ_EXPLANATION', 'NONE', 'INPUT_ONLY', 'TEXT')).resolves.toBeDefined();
  });

  it('refuses a qualitative indicator that claims an aggregation', async () => {
    await expect(insertIndicator('OBJ_BAD_AGG', 'SUM', 'INPUT_ONLY', 'TEXT'))
      .rejects.toThrow(/indicator_qualitative_is_not_aggregated/i);
  });

  it('refuses a qualitative indicator that is not INPUT_ONLY', async () => {
    await expect(insertIndicator('OBJ_BAD_MODE', 'NONE', 'DERIVED_PLUS_ADJUSTMENT', 'TEXT'))
      .rejects.toThrow(/indicator_qualitative_is_input_only/i);
  });

  it('leaves numeric indicators alone', async () => {
    await expect(insertIndicator('CASH_STILL_FINE', 'SUM', 'DERIVED_PLUS_ADJUSTMENT', 'MONEY'))
      .resolves.toBeDefined();
  });
});
```

- [ ] **Step 2 — run them and read the failures carefully.**

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v
docker compose up -d postgres
pnpm -F @tide/db test -- schema.test.ts
```

Expected: cases 1–3 fail with `violates check constraint
"indicator_value_type_check"` — **the existing one, from `0002:103`**. Case 4
passes already. **None of these is watched-red evidence for the new
constraints**; that comes in Step 5. Paste the errors anyway, because they are
the proof the old CHECK is what blocks TEXT today.

- [ ] **Step 3 — write the migration.**

```sql
-- up
-- M1 — an indicator may be qualitative. ERD approved 2026-09-10.
--
-- fact_value.value_num is NUMERIC(38,9) NOT NULL, so a sentence has no
-- coordinate there and needs none: 0027 freezes submission_cell_value outside
-- DRAFT/RETURNED, and 0025's rendered_hash covers every cell the approved
-- workbook rendered. Rule #6 holds with no new mechanism.
--
-- Two CHECKs, and the second is what makes the commit-path skip safe rather
-- than merely argued. Rule #4 makes agg_method mandatory; 'NONE' is the honest
-- answer for a sentence and a different fact from "left blank". INPUT_ONLY
-- forbids a qualitative ADJUSTMENT or DERIVED binding, whose reason and
-- currency handling the approval path would otherwise have to answer for.
--
-- Widening by DROP + ADD follows 0013_agg_method_first.sql on this same table.
ALTER TABLE indicator DROP CONSTRAINT indicator_value_type_check;
ALTER TABLE indicator ADD CONSTRAINT indicator_value_type_check
  CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT', 'TEXT'));

ALTER TABLE indicator ADD CONSTRAINT indicator_qualitative_is_not_aggregated
  CHECK (value_type <> 'TEXT' OR agg_method = 'NONE');

ALTER TABLE indicator ADD CONSTRAINT indicator_qualitative_is_input_only
  CHECK (value_type <> 'TEXT' OR input_mode = 'INPUT_ONLY');

-- down
ALTER TABLE indicator DROP CONSTRAINT indicator_qualitative_is_input_only;
ALTER TABLE indicator DROP CONSTRAINT indicator_qualitative_is_not_aggregated;
ALTER TABLE indicator DROP CONSTRAINT indicator_value_type_check;
ALTER TABLE indicator ADD CONSTRAINT indicator_value_type_check
  CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT'));
```

**No grant line.** `0008` already grants `indicator`
(`0008_roles_and_grants.sql:25`); the grant-completeness fixture checks table
coverage, and this migration creates no table.

**The `-- down` narrows the CHECK**, so it fails if a TEXT indicator exists. That
is correct — a down that silently discarded rows would be worse — but it means
the rollback is clean only on a database with none. `pnpm -F @tide/db test` rolls
every migration back: run the **full** db suite and report what the rollback did.

- [ ] **Step 4 — run the suite.** `pnpm -F @tide/db test && pnpm migration-check`.
  All four cases pass.

- [ ] **Step 5 — watch each new constraint red, one at a time.** This is the
  evidence v1 asked for and could not have obtained. For each of the two new
  constraints:

```sql
-- in psql against the test database, after the migration has run
ALTER TABLE indicator DROP CONSTRAINT indicator_qualitative_is_not_aggregated;
INSERT INTO indicator (tenant_id, code, name, agg_method, input_mode, value_type)
  VALUES ('<tenant>', 'PROBE', 'PROBE', 'SUM', 'INPUT_ONLY', 'TEXT');   -- must SUCCEED
```

Then restore the constraint and confirm the same insert is refused. Repeat for
`indicator_qualitative_is_input_only`. **Paste both successes and both
refusals.** A constraint whose absence you have not seen permit the bad row is a
constraint nobody has tested.

- [ ] **Step 6 — commit.**

```bash
git add packages/db/migrations/0029_indicator_text_value_type.sql packages/db/test/schema.test.ts
git commit -m "feat(db): an indicator may be qualitative, and a qualitative one is typed and never aggregated"
```

### Task 2 — the API stops calling a sentence a number

**Files:**
- Modify: `apps/api/src/binding/types.ts:138`, `:157`
- Modify: `apps/api/src/binding/binding.service.ts:47-52` and `:867-869`

**Produces:** both `valueType` unions gain `'TEXT'`; an exported
`NUMERIC_VALUE_TYPES: ReadonlySet<BindingRecord['valueType']>` in
`apps/api/src/binding/types.ts`; a bound cell whose binding is qualitative
carries **no** `numberFormat`.

- [ ] **Step 1 — widen the two unions** to
  `'MONEY' | 'RATIO' | 'QUANTITY' | 'COUNT' | 'TEXT'` and add beneath them:

```ts
/**
 * The value types that have a home in fact_value, whose value_num is
 * NUMERIC(38,9) NOT NULL. Everything else is a qualitative cell: typed by a
 * person, frozen by the 0027 trigger, covered by 0025's render hash, and never
 * a fact.
 */
export const NUMERIC_VALUE_TYPES: ReadonlySet<BindingRecord['valueType']> =
  new Set(['MONEY', 'RATIO', 'QUANTITY', 'COUNT']);
```

- [ ] **Step 2 — run `pnpm typecheck` and let it list the call sites.**
  Expected: an error at `binding.service.ts:47`, because `NUMBER_FORMATS` is
  `Readonly<Record<IndicatorRecord['valueType'], string>>` and `TEXT` is now
  missing. **Paste the full error list.** If it names a file this brief does not
  mention, **stop and say so** rather than editing it.

- [ ] **Step 3 — narrow the type of `NUMBER_FORMATS` instead of adding a key.**
  This is the correction the review forced; do not reach for `TEXT: '@'`.

```ts
type NumericValueType = 'MONEY' | 'RATIO' | 'QUANTITY' | 'COUNT';

// A number format is a claim that the cell is a number, and packages/grid
// believes it: native-instance.ts:151 stores any formatted cell through
// numericCellValue, :483 lists it in numericFormats, and :376 reverts an edit
// that fails numeric parsing. Giving a qualitative cell a format — even '@' —
// makes the browser refuse the words this round exists to allow.
const NUMBER_FORMATS: Readonly<Record<NumericValueType, string>> = {
  MONEY: '#,##0',
  RATIO: '0.00%',
  QUANTITY: '#,##0.00',
  COUNT: '#,##0',
};
```

- [ ] **Step 4 — stop attaching a format to a qualitative cell.** At
  `binding.service.ts:867-869` the spread is currently
  `...(binding && cell.numberFormat === undefined ? { numberFormat: NUMBER_FORMATS[binding.valueType] } : {})`.
  Add `&& NUMERIC_VALUE_TYPES.has(binding.valueType)` to the condition, so a
  qualitative binding falls through to `{}`.

- [ ] **Step 5 — `pnpm typecheck && pnpm lint && pnpm -F api test`.** The API
  suite matters here: every existing bound cell must still get its format.

- [ ] **Step 6 — commit.**

```bash
git add apps/api/src/binding/types.ts apps/api/src/binding/binding.service.ts
git commit -m "feat(api): only a numeric binding claims a number format"
```

### Task 3 — the grid accepts the words

**Files:**
- Test: `packages/grid/test/native-instance.test.ts` (extend)

This task writes **no source**. It exists because the review found that an API
suite can pass while the browser reverts every keystroke, and the only thing
that would have caught it is a test in this package.

- [ ] **Step 1 — read the mechanism before testing it.**
  `packages/grid/src/native-instance.ts:151`, `:376`, `:483`, and
  `parseGridNumericInput` at `:67`. Then read the neighbouring cases in
  `native-instance.test.ts` and follow their setup exactly.

- [ ] **Step 2 — write two cases, and the second is the control.**

```ts
it('keeps a typed sentence in a cell that declares no number format', async () => {
  // ... build a workbook whose cell has numberFormat: undefined, type the witness ...
  expect(readCellValue(/* the cell */)).toBe('Đơn vị đã hoàn thành 3/5 hạng mục');
});

// The control, and the reason this task exists: with a number format the same
// input is reverted. If this case ever goes green, the suppression in Task 2 has
// stopped mattering and the round's whole point is gone.
it('reverts the same sentence when the cell declares a number format', async () => {
  // ... same workbook, numberFormat: '@' ...
  expect(readCellValue(/* the cell */)).not.toBe('Đơn vị đã hoàn thành 3/5 hạng mục');
});
```

**Ruling you may make:** how far down to drive the edit — through the public
`parseGridNumericInput`/`readCellValue` surface, or through the instance the
existing tests build. Take whichever the neighbouring tests already do, and
record a `Ruling:` line saying which and why.

- [ ] **Step 3 — run `pnpm -F @tide/grid test`** (confirm the package name from
  `packages/grid/package.json`). Both cases pass.

- [ ] **Step 4 — break Task 2's suppression on purpose** — remove the
  `NUMERIC_VALUE_TYPES.has(...)` clause — and confirm case 1 goes red. Restore
  it. **Paste both runs.**

- [ ] **Step 5 — commit.**

```bash
git add packages/grid/test/native-instance.test.ts
git commit -m "test(grid): a cell with no number format keeps the words a person typed"
```

### Task 4 — a qualitative binding never reaches `fact_value`

**Files:**
- Modify: `apps/api/src/submission/commit.service.ts`, inside
  `for (const binding of materialised.bindings)` — the loop begins at **line
  342** and pushes at **line 416**
- Test: `apps/api/test/m1-qualitative-cells.integration.test.ts` (create)

- [ ] **Step 1 — confirm the shape before editing.** `binding.valueType` must
  exist on the members of `materialised.bindings`. If it does not, this brief is
  wrong and you should **stop and report it**, not add a lookup to work around
  it.

- [ ] **Step 2 — write the failing test.** Model the setup on
  `apps/api/test/approved-write-paths.integration.test.ts:1-45`
  (`createTestDatabase` + `publishDemoWorkbook`). Publish a workbook carrying
  **one extra TEXT binding** beside the demo's numeric ones, type the witness,
  approve, and assert **three** things — v1 asserted two of them and the review
  proved the pair was inert:

```ts
const WITNESS = 'M1 witness — giải trình của đơn vị';

it('freezes a qualitative cell without writing a fact, and without dropping the others', async () => {
  // 1 — no fact at the qualitative coordinate.
  const textFacts = await applicationDatabase.selectFrom('fact_value').select('fact_id')
    .where('indicator_id', '=', textIndicatorId).execute();
  expect(textFacts).toHaveLength(0);

  // 2 — THE CONTROL v1 MISSED. An unconditional `continue` also produces zero
  // text facts: insertFacts returns early on an empty array
  // (submission.repository.ts:1755-1757) and approval proceeds regardless. Only
  // an exact numeric count separates "skipped the sentence" from "skipped
  // everything". Derive this number by counting the demo's own numeric input
  // bindings, and write it as a literal — never from the code under test.
  const allFacts = await applicationDatabase.selectFrom('fact_value')
    .select(({ fn }) => fn.countAll<number>().as('n')).executeTakeFirstOrThrow();
  expect(Number(allFacts.n)).toBe(EXPECTED_NUMERIC_FACTS);

  // 3 — the words survived, read back through the APPROVED RENDER rather than
  // from the row the unit autosaved. A row still sitting in the table does not
  // prove the approved workbook shows it.
  expect(approvedRender.cellAt(textCellRef)).toBe(WITNESS);
});
```

**Ruling you may make:** how to reach the approved render — the export
materialiser, the approval's own render, or `BindingService`'s materialised
workbook at the pinned watermark. Any of the three answers the question; record
which and why.

- [ ] **Step 3 — run it and watch it fail with `VALUE_INVALID`** from
  `commit.service.ts:191`. Paste it — it is the proof the round is needed.

- [ ] **Step 4 — add the skip**, immediately after the `if/else if/else` chain
  that sets `sourceType` (it ends with `continue;` near line 352) and **before**
  the `if (!binding.componentKey)` check:

```ts
    // A qualitative binding carries the unit's own words. fact_value.value_num
    // is NUMERIC(38,9) NOT NULL, so there is no coordinate for it — and it needs
    // none: 0027 freezes the cell outside DRAFT/RETURNED and 0025's
    // rendered_hash covers every cell the approved workbook rendered.
    //
    // This skip also bypasses the component-key, period, adjustment-reason and
    // currency machinery below, which is safe only because
    // indicator_qualitative_is_input_only forbids a qualitative ADJUSTMENT or
    // DERIVED binding at the database. If that constraint is ever relaxed, this
    // early exit becomes wrong.
    if (!NUMERIC_VALUE_TYPES.has(binding.valueType)) {
      continue;
    }
```

- [ ] **Step 5 — run the new file, then the whole API suite.** The full run
  matters more: this edit sits in the approval path and twelve existing commit
  cases run through the same loop.

- [ ] **Step 6 — break it in both directions and watch each assertion fire.**
  Remove the `continue` → assertion 1 red with `VALUE_INVALID`. Make it
  unconditional → **assertion 2 red while 1 and 3 stay green**. Paste both.

- [ ] **Step 7 — commit.**

```bash
git add apps/api/src/submission/commit.service.ts apps/api/test/m1-qualitative-cells.integration.test.ts
git commit -m "feat(api): a qualitative binding is frozen with the submission, never written as a fact"
```

### Task 5 — publishing refuses a qualitative binding outside `SELF`

**Files:**
- Modify: `apps/api/src/binding/binding.service.ts` — the issue block runs from
  line 330 to line 475
- Modify: `apps/web/src/i18n.ts` — a Vietnamese string under `binding.publish`
- Modify: `apps/web/test/template-i18n.test.ts:78-90` — add the key to
  `publishMessageKeys`
- Test: `apps/api/test/binding.service.test.ts` (extend)

`entity_scope = 'CHILDREN'` on a TEXT indicator means summing sentences. A CHECK
cannot express it because it is cross-table, so it is refused at publish.

**The i18n half is not optional.** `apps/web/test/template-i18n.test.ts:93-97`
enumerates `publishMessageKeys` and requires a real Vietnamese string for each —
and `messageKey` is an untyped string, so **`pnpm typecheck` cannot find this for
you.** The review found it; v1 would have shipped an untranslated key or a red
web suite.

- [ ] **Step 1 — write the failing test.** A published band with
  `entityScope: 'CHILDREN'` on a TEXT indicator produces an issue with
  `code: 'BINDING_QUALITATIVE_SCOPE_INVALID'` and `severity: 'ERROR'`. Assert the
  code and the severity, never the message.

- [ ] **Step 2 — add the positive control in the same file.** The **same** band
  with `entityScope: 'SELF'` publishes with no issue. Without it, a guard that
  refuses every qualitative binding passes step 1.

- [ ] **Step 3 — run `pnpm -F api test -- binding.service`** and watch case 1
  fail while case 2 already passes.

- [ ] **Step 4 — implement**, following the neighbouring `issues.push(issue({…}))`
  calls at `:330-475` exactly, including how they build `messageKey`
  (`'binding.publish.qualitativeScopeInvalid'`).

- [ ] **Step 5 — add the Vietnamese string and register the key**, then run
  `pnpm -F web test -- template-i18n`.

- [ ] **Step 6 — run everything and commit.**

```bash
pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test
git add apps/api/src/binding/binding.service.ts apps/api/test/binding.service.test.ts apps/web/src/i18n.ts apps/web/test/template-i18n.test.ts
git commit -m "feat(api): publishing refuses a qualitative binding outside SELF scope"
```

## Acceptance — machine-readable block first

Run every gate **again after the last edit**, not once per task.

```
M1_OUTCOME=PASS|FAIL|BLOCKED    # PASS only when every field below is PASS or a
                                # pasted witness; BLOCKED if you stopped
M1_MIGRATION=PASS|FAIL          # pnpm -F @tide/db test, full suite, up and down
M1_MIGRATION_CHECK=PASS|FAIL    # pnpm migration-check
M1_TYPECHECK=PASS|FAIL          # pnpm typecheck, after the last edit
M1_LINT=PASS|FAIL               # pnpm lint, after the last edit
M1_API_SUITE=PASS|FAIL          # pnpm -F api test, full suite
M1_GRID_SUITE=PASS|FAIL         # the grid package suite, full
M1_WEB_SUITE=PASS|FAIL          # pnpm -F web test, full suite
M1_RED_AGG_CHECK=<paste>        # Task 1 Step 5, bad row accepted then refused
M1_RED_MODE_CHECK=<paste>       # Task 1 Step 5, bad row accepted then refused
M1_RED_GRID=<paste>             # Task 3 Step 4, case 1 red without the suppression
M1_RED_NO_SKIP=<paste>          # Task 4 Step 6, assertion 1 red
M1_RED_SKIP_ALL=<paste>         # Task 4 Step 6, assertion 2 red, 1 and 3 green
M1_SCOPE_POSITIVE=PASS|FAIL     # Task 5 Step 2, SELF still publishes
M1_UNPUSHED=<number>            # git rev-list --count origin/main..HEAD
```

Then, in prose: what `pnpm typecheck` named in Task 2, every `Ruling:` line, and
**what you could not do**.

## Out of scope — do not touch

- `'MEMBER'`, `indicator.dimension_id`, dimension vocabulary, member dropdowns,
  `MEMBER_VALUE_UNKNOWN`, `apps/api/src/data/` — **round M1b**.
- `'DATE'` as an indicator value type — dropped, see *Changed from v1*.
- `record`, `collection`, `business_key` — **round M2**, which runs after this
  one and edits the same test file.
- Any **production** template, seed or demo workbook. A test-local published
  workbook is required by Task 4 and is not covered by this line.
- Consolidation, `consolidation_input`, `entity_scope` behaviour beyond the
  publish-time refusal in Task 5.
- `fact_value`, its partitions, grants and triggers.
- `packages/shared/src/values.ts`. Its `valueTypeSchema` looks like the same
  vocabulary and **is not the indicator column** — it has no consumer outside its
  own file. Leave it; say in the report that you found it and left it.

## Ask first — stop, do not rule

- Editing an applied migration. Write a new one.
- Anything that lets a qualitative value reach `fact_value`, including coercion
  or a `0` default.
- Any change to `isWritableInState` or `isApprovalInputBinding`. This round does
  not change **which** cells are editable.
- Relaxing an existing CHECK, trigger or revoke — including the two this round
  adds, if a fixture becomes inconvenient.
- A defect in `packages/db/` that is not in this brief: **report it, do not fix
  it.**

## Machine

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v   # must print v22.18.0
tools/agent/worktree.sh new m1-qualitative
docker compose up -d postgres
```

**Port 5432 must be free of anything but that container** — if it is not, say so
and stop; do not stop what is holding it. The db suite uses the fixed database
`tide_test` and the cluster-global role `tide_app`, so **nothing else may run a
db suite at the same time.**

Before handing back, from your own worktree:

```bash
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

**Never commit to `main`, never merge, never push.**

## Deliverables

1. Five commits on `feature/m1-qualitative`, in task order.
2. A session report with the acceptance block filled in, all five watched-red
   pastes, the `typecheck` list, every `Ruling:` line, and **what you could not
   do**.
