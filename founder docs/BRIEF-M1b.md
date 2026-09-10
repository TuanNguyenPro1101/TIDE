# BRIEF-M1b — a status cell only accepts a word the catalogue declares

**Version 1.** Packages: `packages/db` (**danger zone**),
`apps/api/src/data/` (**danger zone**), `apps/api`, `packages/shared`,
`apps/web` (i18n only).
Rules that bind: `AGENTS.md` — the **Ask first** list (core data model), rule
**#4**, rule **#10**, the danger-zone rule for `packages/db/` and
`apps/api/src/data/`, *"a fixture that cannot tell the right answer from the wrong
one is not a fixture"*, *"is the decoy distinguishable?"*, and *"an authorisation
fixture must use a subject that has something to hide."*

## Revision

This is **v1**, written against `1a0476b` on local `main`, which carries M1
(`2d47c5b`) and M2 (`f9a93a5`). **Run `git rev-list --count origin/main..HEAD`
yourself** and report it.

**M3 is in flight on another branch.** It touches `packages/shared/src/api-contract.ts`
and `apps/api/src/binding/bands.ts`; this round touches neither. If you find
yourself in either file, stop.

**Approvals this round needs, and they exist.** `packages/db/ERD.md` carries
`indicator.dimension_id` and `value_type = 'MEMBER'`, founder-authorised
2026-09-10 — `packages/db/AGENTS.md` puts *any new column* on the Ask-first list
and the ERD is where that approval lives. The Univer dependency that makes a
member **selectable** is `ENGINEERING-DECISIONS.md` **D70**, and it belongs to
round M1c, not to this one.

Design this round implements: `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`
§1.3, the M1b row of §7.

## What this round is, and what it deliberately is not

M1 made a cell hold **words**. This round makes a cell hold **one of a declared
set of words**, refused at the server when it is not.

It does **not** build the dropdown. That is M1c: three Univer packages, a
vocabulary field on `CellDef`, and the catalogue exposing members. A user in this
round types `Đạt` and the server accepts it, or types `Chưa đạt` and the server
refuses with a 422. That is already strictly better than the workbook this
replaces, where a dropdown exists and paste walks straight past it — Ban ATCL's
own Q1 sheet holds `'0'`, blank, `'chưa đánh giá'` in lower case, and `'Chưa đạt'`
which is not in their catalogue at all.

## The precedent to copy, and the branch it settles

`AGG` already resolves a member by vocabulary
(`apps/api/src/data/binding.repository.ts:866-876`):

```sql
                FROM collection_field filter_field
                JOIN dimension_member member
                  ON member.dimension_id = filter_field.dimension_id
                 AND member.tenant_id = s.tenant_id
                 AND member.code = s.args ->> (pair.ordinal::int)
```

Three predicates: dimension, tenant, code. **No validity filter**, even though
`dimension_member` carries `valid_from` and `valid_to`. Match that exactly.
Adding a validity predicate here would create a branch **no fixture in this
repository has ever taken** — nothing sets `valid_to` — and an untaken branch is
the F42 scar by another name. Verify the claim yourself:

```bash
grep -rn "valid_to" packages/db/src apps/api/src | grep -i "dimension_member"
```

Report what you find. If something does set it, this brief is wrong and you
should stop.

## The work

### Task 1 — the migration

**Files:**
- Create: `packages/db/migrations/0031_indicator_member_value_type.sql`
- Test: `packages/db/test/schema.test.ts` (extend the `M1` describe or add `M1b`)

**Produces:** `indicator.value_type` additionally accepts `'MEMBER'`;
`indicator.dimension_id UUID NULL REFERENCES dimension (dimension_id)`;
`indicator_member_needs_dimension`; and the two qualitative CHECKs from `0029`
rewritten so they cover **every** non-numeric type rather than `'TEXT'` alone.

**That rewrite is the point of this task, not a tidy-up.** `0029` wrote
`value_type <> 'TEXT' OR agg_method = 'NONE'`. Adding `'MEMBER'` to the vocabulary
without touching those leaves a `MEMBER` indicator free to claim `SUM` and free to
be `DERIVED_PLUS_ADJUSTMENT` — and `commit.service.ts`'s early skip is documented
as safe *because* a qualitative binding cannot be an adjustment. Widen them to a
positive numeric list so the next qualitative type is covered on the day it is
added, not on the day someone remembers.

- [ ] **Step 1 — write the failing tests.** Six cases. Cases 1 and 6 are controls.

```ts
describe('M1b — a MEMBER indicator names its vocabulary', () => {
  let dimensionId: string;

  beforeAll(async () => {
    const { rows: [dimension] } = await pool.query<{ dimension_id: string }>(
      `INSERT INTO dimension (tenant_id, code, name)
       VALUES ($1, 'objective_status', 'Objective status') RETURNING dimension_id`,
      [seeded.tenantId],
    );
    dimensionId = dimension.dimension_id;
  });

  const insert = (code: string, agg: string, mode: string, type: string, dim: string | null) =>
    pool.query(
      `INSERT INTO indicator (tenant_id, code, name, agg_method, input_mode, value_type, dimension_id)
       VALUES ($1, $2, $2, $3, $4, $5, $6)`,
      [seeded.tenantId, code, agg, mode, type, dim],
    );

  it('accepts a MEMBER indicator that names its dimension', async () => {
    await expect(insert('OBJ_STATUS', 'NONE', 'INPUT_ONLY', 'MEMBER', dimensionId)).resolves.toBeDefined();
  });

  it('refuses a MEMBER indicator with no dimension', async () => {
    await expect(insert('OBJ_STATUS_NODIM', 'NONE', 'INPUT_ONLY', 'MEMBER', null))
      .rejects.toThrow(/indicator_member_needs_dimension/i);
  });

  it('refuses a numeric indicator that claims a dimension', async () => {
    await expect(insert('CASH_WITH_DIM', 'SUM', 'INPUT_ONLY', 'MONEY', dimensionId))
      .rejects.toThrow(/indicator_member_needs_dimension/i);
  });

  it('refuses a MEMBER indicator that claims an aggregation', async () => {
    await expect(insert('OBJ_STATUS_AGG', 'SUM', 'INPUT_ONLY', 'MEMBER', dimensionId))
      .rejects.toThrow(/indicator_qualitative_is_not_aggregated/i);
  });

  it('refuses a MEMBER indicator that is not INPUT_ONLY', async () => {
    await expect(insert('OBJ_STATUS_MODE', 'NONE', 'DERIVED_PLUS_ADJUSTMENT', 'MEMBER', dimensionId))
      .rejects.toThrow(/indicator_qualitative_is_input_only/i);
  });

  // The control that keeps the CHECK rewrite honest: every numeric indicator in
  // the product is DERIVED_PLUS_ADJUSTMENT or SUM, and none of them may break.
  it('leaves numeric indicators alone', async () => {
    await expect(insert('CASH_STILL_FINE_M1B', 'SUM', 'DERIVED_PLUS_ADJUSTMENT', 'MONEY', null))
      .resolves.toBeDefined();
  });
});
```

- [ ] **Step 2 — run and read the failures.** Cases 1, 2, 4 and 5 fail on the
  existing `indicator_value_type_check` from `0029` — `'MEMBER'` is not in it yet.
  Case 3 fails because `dimension_id` is not a column. Case 6 passes already.
  **None of this is watched-red evidence for the new constraints**; that is Step 5.
  Paste it anyway.

- [ ] **Step 3 — write the migration.**

```sql
-- up
-- M1b — a MEMBER indicator names the dimension its vocabulary comes from.
-- ERD approved 2026-09-10.
--
-- dimension_id copies collection_field (0004:30-43) exactly, including the
-- biconditional CHECK: a member-typed thing must name its dimension, and a
-- numeric one must not claim one.
--
-- 0029's two qualitative constraints named 'TEXT' literally. Rewritten here as a
-- positive numeric list, so the next non-numeric value type is covered the day it
-- is added rather than the day someone remembers. This matters beyond tidiness:
-- commit.service.ts skips a qualitative binding before the adjustment-reason and
-- currency machinery, and the comment there says that is safe *because* a
-- qualitative indicator cannot be DERIVED_PLUS_ADJUSTMENT.
ALTER TABLE indicator DROP CONSTRAINT indicator_value_type_check;
ALTER TABLE indicator ADD CONSTRAINT indicator_value_type_check
  CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT', 'TEXT', 'MEMBER'));

ALTER TABLE indicator ADD COLUMN dimension_id UUID REFERENCES dimension (dimension_id);

ALTER TABLE indicator ADD CONSTRAINT indicator_member_needs_dimension
  CHECK ((value_type = 'MEMBER') = (dimension_id IS NOT NULL));

ALTER TABLE indicator DROP CONSTRAINT indicator_qualitative_is_not_aggregated;
ALTER TABLE indicator ADD CONSTRAINT indicator_qualitative_is_not_aggregated
  CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT') OR agg_method = 'NONE');

ALTER TABLE indicator DROP CONSTRAINT indicator_qualitative_is_input_only;
ALTER TABLE indicator ADD CONSTRAINT indicator_qualitative_is_input_only
  CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT') OR input_mode = 'INPUT_ONLY');

-- down
ALTER TABLE indicator DROP CONSTRAINT indicator_qualitative_is_input_only;
ALTER TABLE indicator ADD CONSTRAINT indicator_qualitative_is_input_only
  CHECK (value_type <> 'TEXT' OR input_mode = 'INPUT_ONLY');

ALTER TABLE indicator DROP CONSTRAINT indicator_qualitative_is_not_aggregated;
ALTER TABLE indicator ADD CONSTRAINT indicator_qualitative_is_not_aggregated
  CHECK (value_type <> 'TEXT' OR agg_method = 'NONE');

ALTER TABLE indicator DROP CONSTRAINT indicator_member_needs_dimension;
ALTER TABLE indicator DROP COLUMN dimension_id;

ALTER TABLE indicator DROP CONSTRAINT indicator_value_type_check;
ALTER TABLE indicator ADD CONSTRAINT indicator_value_type_check
  CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT', 'TEXT'));
```

**No grant line** — `0008` already grants `indicator`, and this creates no table.

The `-- down` restores `0029`'s exact constraint text, not an approximation. It
narrows the vocabulary, so it fails if a `MEMBER` indicator exists — correct, and
clean on the reset database the rollback test uses. Run the **full** db suite and
report what the rollback did.

- [ ] **Step 4 — `pnpm -F @tide/db test && pnpm migration-check`.**

- [ ] **Step 5 — watch each new or rewritten constraint red, one at a time.** For
  `indicator_member_needs_dimension`, `indicator_qualitative_is_not_aggregated`
  and `indicator_qualitative_is_input_only`: drop it, insert the bad row, confirm
  it is **accepted**, restore, confirm it is refused. **Paste all six
  observations.** A constraint whose absence you have not seen permit the bad row
  is a constraint nobody has tested.

- [ ] **Step 6 — commit.**

### Task 2 — the schema mirror

**Files:**
- Modify: `packages/db/src/schema.ts` — `IndicatorTable`, which is at `:120-131`

`schema-types.test.ts` compares every declared relation to
`information_schema.columns` **column for column**, so this is not optional and
the db suite tells you immediately.

- [ ] **Step 1 — run `pnpm -F @tide/db test` before touching it** and paste the
  failure. It is the guard doing its job, and it is worth seeing.
- [ ] **Step 2 — add `dimension_id: string | null;`** in the position the migration
  puts it (after `sign_convention`? confirm against `information_schema` ordinal
  position — the test may or may not care about order; read it and say which).
- [ ] **Step 3 — green, then commit.**

### Task 3 — the repository carries the dimension, and can answer for a member

**Files:**
- Modify: `apps/api/src/binding/types.ts` — `IndicatorRecord` at `:132-140`
- Modify: `apps/api/src/data/binding.repository.ts` — `getIndicators` at `:214-234`
- Modify: `apps/api/src/binding/types.ts` — `BindingRepository`, add one method
- Test: `apps/api/test/binding.repository.integration.test.ts` (extend)

**This is a danger zone.** Two changes, both narrow:

**3a — `IndicatorRecord.dimensionId`.** `getIndicators` selects an explicit column
list; add `dimension_id` to it and map it. Nothing else in that method changes.

**3b — a member-vocabulary lookup.** One new repository method taking a tenant and
a set of `(dimensionId, code)` pairs and returning which pairs exist. **One
batched query**, not one per cell — the objective form has up to 73 rows × 3
months of status cells, and a query per cell is 219 round trips per submit.

Copy `binding.repository.ts:866-876` for the predicates: dimension, tenant, code,
**no validity filter**. Cite it in the code comment.

- [ ] **Step 1 — write the failing integration test.** Seed **two** dimensions and
  **two** tenants, then assert four things about one call:

```
  (dimA, 'Đạt')        under tenant 1  → found
  (dimA, 'Chưa đạt')   under tenant 1  → not found   (absent everywhere)
  (dimB, 'Đạt')        under tenant 1  → not found   (right code, wrong dimension)
  (dimA, 'Đạt')        under tenant 2  → not found   (right code and dimension, foreign tenant)
```

The last two are the decoys. Without them, a lookup that ignores `dimension_id`,
or ignores `tenant_id`, returns the right answer for the first two and passes.
`AGENTS.md`: *"an authorisation fixture must use a subject that has something to
hide"* — so tenant 2 must genuinely hold a member with that code.

- [ ] **Step 2 — run, watch it fail, implement, run green.**
- [ ] **Step 3 — break each predicate on purpose.** Remove the `dimension_id`
  condition → case 3 red. Remove the `tenant_id` condition → case 4 red. Restore
  after each. **Paste both.**
- [ ] **Step 4 — commit.**

### Task 4 — the server refuses a word the catalogue does not declare

**Files:**
- Modify: `packages/shared/src/submission.ts:16-34` — add `'MEMBER_VALUE_UNKNOWN'`
- Modify: `apps/api/src/http/api-errors.ts:18` — `COMMIT_ERROR_DEFINITIONS`
- Modify: `apps/api/src/submission/commit.service.ts` — a new assertion beside
  `assertMinimumCashComment`, which begins at `:206`
- Modify: `apps/web/src/i18n.ts` — `detail.submitFailure.MEMBER_VALUE_UNKNOWN`
  **and** `submission.error.memberValueUnknown`
- Test: `apps/api/test/m1b-member-values.integration.test.ts` (create)

`COMMIT_ERROR_DEFINITIONS` is `Readonly<Record<SubmissionCommitError['code'], …>>`,
so `pnpm typecheck` finds that one for you. **`apps/web/test/vocabulary.test.ts:57`
does not** — it enumerates `submissionFailureCodeSchema.options` at runtime and
requires a real Vietnamese sentence for each. M1's brief learned that the hard
way; do not rediscover it.

Status: **422**, matching `MIN_CASH_COMMENT_REQUIRED`. It is a deterministic
validation of what the unit typed, not a conflict and not a server fault.

- [ ] **Step 1 — write the failing tests. Four cases, and two of them are why this
  task is not one line.**

```ts
it('refuses a status outside the declared vocabulary', async () => {
  // 'Chưa đạt' is a real value from Ban ATCL's own Q1 sheet that is absent from
  // their own catalogue — the exact defect this guard exists to stop.
  await expect(approveWithStatus('Chưa đạt')).rejects.toThrow(/MEMBER_VALUE_UNKNOWN/);
});

it('accepts a status that is in the vocabulary', async () => {
  await expect(approveWithStatus('Đạt')).resolves.toBeDefined();
});

// THE CASE THAT DECIDES WHETHER THE REGISTER WORKS AT ALL. The registration form
// is 100 rows and a unit with 20 objectives leaves 80 blank; commit.service.ts:370
// already skips an empty INPUT cell for exactly that reason. A validator that
// walks "every MEMBER binding" without this exception refuses every partly filled
// register — which is every register.
it('accepts a blank member cell', async () => {
  await expect(approveWithStatus(null)).resolves.toBeDefined();
});

// The decoy. A validator that looks up the code without the indicator's dimension
// passes the first two cases and this one too — unless the neighbouring dimension
// genuinely holds the code.
it('refuses a code that belongs to another dimension', async () => {
  await expect(approveWithStatus('Tài chính')).rejects.toThrow(/MEMBER_VALUE_UNKNOWN/);
});
```

- [ ] **Step 2 — run, watch cases 1 and 4 fail** while 2 and 3 pass.
- [ ] **Step 3 — implement `assertMemberValues`**, following
  `assertMinimumCashComment`'s shape: collect from `materialised.bindings`, decide,
  throw once naming the sheet, the cell and the value. Use Task 3b's batched
  lookup. Skip a cell whose value is null or empty.
- [ ] **Step 4 — green, then run `pnpm -F api test && pnpm -F web test`.**
- [ ] **Step 5 — break the blank exception on purpose** — validate every MEMBER
  binding including empty ones — and confirm case 3 goes red. Restore. **Paste
  it.** This is the assertion standing between the design and a register nobody
  can submit.
- [ ] **Step 6 — commit.**

### Task 5 — the scope refusal covers MEMBER, not only TEXT

**Files:**
- Test: `apps/api/test/binding.service.test.ts` (extend)

M1 added `BINDING_QUALITATIVE_SCOPE_INVALID` keyed on `!NUMERIC_VALUE_TYPES.has(...)`,
so `MEMBER` is covered by construction. **Nothing asserts it**, and a brief review
of M1 named exactly this: *"M1 TEXT/CHILDREN refused → DATE and MEMBER scopes
remain unrestricted."* One case plus its `SELF` control.

This task writes no source. If both cases pass immediately, say so — then break
the guard (`if (false && …)`) and confirm the new case goes red, so the round
knows the assertion can fail.

- [ ] **Run, paste, commit.**

## Acceptance — machine-readable block first

Run every gate **again after the last edit**.

```
M1B_OUTCOME=PASS|FAIL|BLOCKED
M1B_MIGRATION=PASS|FAIL         # pnpm -F @tide/db test, full suite, up and down
M1B_MIGRATION_CHECK=PASS|FAIL
M1B_TYPECHECK=PASS|FAIL         # after the last edit
M1B_LINT=PASS|FAIL              # after the last edit
M1B_API_SUITE=PASS|FAIL         # pnpm -F api test, full suite
M1B_WEB_SUITE=PASS|FAIL         # pnpm -F web test, full suite
M1B_RED_CONSTRAINTS=<paste>     # Task 1 Step 5, six observations
M1B_RED_SCHEMA_MIRROR=<paste>   # Task 2 Step 1, the schema-types failure
M1B_RED_DIMENSION=<paste>       # Task 3 Step 3, case 3 red without the dimension predicate
M1B_RED_TENANT=<paste>          # Task 3 Step 3, case 4 red without the tenant predicate
M1B_RED_BLANK=<paste>           # Task 4 Step 5, case 3 red without the blank exception
M1B_RED_SCOPE=<paste>           # Task 5, the MEMBER scope case red on a broken guard
M1B_VALIDITY_GREP=<paste>       # the valid_to grep from "The precedent to copy"
M1B_UNPUSHED=<number>
```

## Out of scope — do not touch

- **The dropdown, and everything that serves it**: the three Univer packages of
  D70, `CellDef`'s vocabulary field, `catalogueIndicatorSchema`, any change under
  `packages/grid/` or `packages/calc-engine/`. That is **round M1c**.
- `packages/shared/src/api-contract.ts` and `apps/api/src/binding/bands.ts` —
  **M3 is in flight there.**
- `record`, `collection`, `business_key`, the register itself.
- `dimension_member`'s `valid_from`/`valid_to` semantics — see the precedent
  section. Report if you disagree; do not implement it.
- Seeding real dimension members for the product. This round's members are
  fixtures.
- Any **production** template, seed or demo workbook.

## Ask first — stop, do not rule

- Editing an applied migration, including `0029`. Widening its constraints happens
  in `0031` by DROP + ADD, never by rewriting the file.
- Adding a validity predicate to the member lookup.
- Any change to `commit.service.ts`'s qualitative skip, or to
  `NUMERIC_VALUE_TYPES`.
- One query per cell instead of a batch.
- A defect in `packages/db/` or `apps/api/src/data/` that is not in this brief:
  **report it, do not fix it.**

## Machine

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v   # must print v22.18.0
tools/agent/worktree.sh new m1b-member-vocabulary
docker compose up -d postgres
```

**Port 5432 must be free of anything but that container.** The db suite uses the
fixed database `tide_test` and the cluster-global role `tide_app`, so **nothing
else may run a db suite at the same time** — including M3's round if it is still
open.

Before handing back, from your own worktree, **without a pipe**:

```bash
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

`stray-processes.sh` enumerates by working directory and counts the pipeline it is
invoked through, so `dispose.sh | tail` reports a false stray. Known papercut.

**Never commit to `main`, never merge, never push.**

## Deliverables

1. Five commits on `feature/m1b-member-vocabulary`, in task order.
2. A session report with the acceptance block filled in, all six pastes, every
   `Ruling:` line, and **what you could not do**.
