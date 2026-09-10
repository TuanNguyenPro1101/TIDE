# BRIEF-M2 — a collection may declare that its records are a register, not a list

**Version 1.** Packages: `packages/db` (**danger zone**).
Rules that bind: `AGENTS.md` — the **Ask first** list (core data model), the
danger-zone rule for `packages/db/`, *"every guard ships with a negative fixture
that has been watched to fail"*, and *"is the decoy distinguishable?"*
Also binding: `packages/db/AGENTS.md` — hand-written numbered SQL, `-- up` and
`-- down`, **the down section is executed by `pnpm -F @tide/db test`**.

## Revision

This is **v1**, written against `a2ff145` on local `main`, the same revision as
`BRIEF-M1`. **Run `git rev-list --count origin/main..HEAD` yourself.**

**M2 does not depend on M1** — different tables, no shared code. It may run in
parallel in its own worktree, or after. It must not be folded into M1: two
danger-zone migrations in one review is exactly the thing the danger-zone rule
exists to prevent.

Design this round implements: `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`
§1.2. Read it before starting.

## Why this round exists, and why the obvious constraint is wrong

`record` has **no unique constraint of any kind** on its coordinate. Its only
indexes are `record_agg_scope_idx` and `record_dim_tuple_idx`
(`0004_record_store.sql:101-102`), both non-unique. So the objective register
would readmit the exact defect measured in Ban ATCL's own workbook: 47 of 493
codes in Q1 and 60 of 442 in Q2 appear more than once, and a duplicated
registration produces two identical rows on a form where nobody can tell them
apart.

**The reflex fix is wrong, and this is the whole point of the round.**

```sql
-- DO NOT WRITE THIS
CREATE UNIQUE INDEX ON record (tenant_id, collection_id, entity_id, period_id, dim_tuple_id);
```

`AGG` exists **to sum many records at one coordinate**. `0004`'s own opening
comment gives the example — `AGG("planned_disbursement", "amount", "bank", "VTB", …)`
— and the resolver is a `SUM` over exactly that scope
(`apps/api/src/data/binding.repository.ts:909-918`). Ten disbursements to one
bank in one period are ten records at one coordinate. A global unique index
forbids the shape the record store was built for.

Uniqueness is a property of **a collection**, not of the table. `business_key`
plus a partial index is how a collection opts in without a data-dependent UUID
appearing in a migration file.

**No backfill is needed.** Nothing in the repository inserts into `record`
today — verify it yourself and report the result:

```bash
grep -rn "INSERT INTO record\|insertInto('record'" apps packages
```

Expected: no hits. If there are hits, this brief is wrong about the state of the
tree — **stop and say so.**

## The work

### Task 1 — the migration, with both halves of the fixture

**Files:**
- Create: `packages/db/migrations/0030_record_business_key.sql`
- Test: `packages/db/test/schema.test.ts` (append a `describe`)

**Produces:** `record.business_key TEXT NULL`; a partial unique index
`record_business_key_uq` on
`(tenant_id, collection_id, entity_id, period_id, business_key)`
`WHERE business_key IS NOT NULL`.

- [ ] **Step 1 — write the failing tests.** Three cases. **Case 2 is the one
  that matters** — without it, the global index this round exists to reject
  would pass the suite.

```ts
describe('M2 — a collection may declare its records a register', () => {
  let collectionId: string;

  beforeAll(async () => {
    const { rows: [collection] } = await pool.query<{ collection_id: string }>(
      `INSERT INTO collection (tenant_id, code, name) VALUES ($1, 'objective', 'Objective register')
       RETURNING collection_id`,
      [seeded.tenantId],
    );
    collectionId = collection.collection_id;
  });

  const insertRecord = (businessKey: string | null) => pool.query(
    `INSERT INTO record (tenant_id, collection_id, entity_id, period_id, dim_tuple_id,
                         created_by, business_key)
     VALUES ($1, $2, $3, $4, $5, 'm2-fixture', $6)`,
    [seeded.tenantId, collectionId, seeded.entityId, seeded.yearId, seeded.tupleId, businessKey],
  );

  it('refuses a second record at the same key', async () => {
    await expect(insertRecord('TC-GS-01:DOANH_THU')).resolves.toBeDefined();
    await expect(insertRecord('TC-GS-01:DOANH_THU')).rejects.toThrow(/record_business_key_uq/i);
  });

  // The control. AGG sums many records at one coordinate — that is what the
  // record store is for — so a global unique index on the coordinate would be a
  // regression wearing a green tick. This case is what tells the two apart.
  it('still allows many records at one coordinate when no key is declared', async () => {
    await expect(insertRecord(null)).resolves.toBeDefined();
    await expect(insertRecord(null)).resolves.toBeDefined();
  });

  it('allows the same key under a different measure', async () => {
    await expect(insertRecord('TC-GS-01:LOI_NHUAN')).resolves.toBeDefined();
  });
});
```

`seeded.yearId` and `seeded.tupleId` come from the `seed()` helper at the top of
`schema.test.ts` (the `YEAR '2026'` period at line 42 and the empty tuple at line
73). **Check what that helper actually returns** — if it does not expose the year
period id, extend its return object rather than inserting a second period.

- [ ] **Step 2 — run them and watch case 1 fail.**

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v
docker compose up -d postgres
pnpm -F @tide/db test -- schema.test.ts
```

Expected: case 1 fails because `business_key` is not a column at all — a
`column "business_key" of relation "record" does not exist` error, **not** a
duplicate-key failure. Cases 2 and 3 fail the same way. Paste the error.

- [ ] **Step 3 — write the migration.**

```sql
-- up
-- M2 — uniqueness belongs to a collection, not to the record table.
--
-- AGG exists to sum many records at one (collection, entity, period) scope:
-- 0004's own opening comment gives planned_disbursement as the example, and
-- binding.repository.ts:909-918 is that SUM. So a unique index on the
-- coordinate would forbid the shape this table was built for.
--
-- A register is the other case. The objective register must refuse a second row
-- for one (objective, measure) — Ban ATCL's own workbook shows what happens
-- without it: 47 of 493 codes duplicated in Q1, 60 of 442 in Q2, and no way to
-- tell a resubmission from a real second figure.
--
-- Partial, so a collection opts in by setting the column. The alternative —
-- a partial index naming a collection_id — would put a gen_random_uuid() value
-- into a migration file, where it is different on every install.
ALTER TABLE record ADD COLUMN business_key TEXT;

CREATE UNIQUE INDEX record_business_key_uq
  ON record (tenant_id, collection_id, entity_id, period_id, business_key)
  WHERE business_key IS NOT NULL;

-- down
DROP INDEX record_business_key_uq;
ALTER TABLE record DROP COLUMN business_key;
```

**No grant line.** `packages/db/AGENTS.md` requires a grant in the migration that
creates a **table**; `0008` already granted `record`, and a second grant here
would be a second place the rule lives.

- [ ] **Step 4 — run the db suite and the checkers.**

```bash
pnpm -F @tide/db test
pnpm migration-check
```

Expected: all three cases pass; the existing suite is unchanged; `migration-check`
reports symmetry; the rollback in the suite applies the `-- down` cleanly.

- [ ] **Step 5 — prove it as the credential the application runs with.** The
  index binds every role, but the house rule is that a control is asserted as
  `tide_app`, not as the schema owner. Add a fourth case that opens a connection
  with `options=-c role=tide_app` — copy `asApplicationRole()` from
  `apps/api/test/approved-write-paths.integration.test.ts:30-34` — inserts the
  duplicate, and requires the same `record_business_key_uq` failure.

- [ ] **Step 6 — break it on purpose and watch case 2 go red.** Temporarily
  change the index to the global form (drop the `WHERE` clause), re-run, and
  confirm **case 2 fails while case 1 still passes**. Then restore the partial
  form. **Paste both runs into the report.** This is the observation the round
  exists to produce: it is the only evidence that the fixture can tell the
  correct index from the plausible wrong one.

- [ ] **Step 7 — commit.**

```bash
git add packages/db/migrations/0030_record_business_key.sql packages/db/test/schema.test.ts
git commit -m "feat(db): a collection may declare its records a register, not a list"
```

## Acceptance — machine-readable block first

```
M2_MIGRATION=PASS|FAIL           # pnpm -F @tide/db test, full suite, up and down
M2_MIGRATION_CHECK=PASS|FAIL     # pnpm migration-check
M2_TYPECHECK=PASS|FAIL           # pnpm typecheck
M2_LINT=PASS|FAIL                # pnpm lint
M2_APP_ROLE=PASS|FAIL            # Step 5, refused as tide_app
M2_WATCHED_RED_GLOBAL=<paste>    # Step 6, case 2 red under the global index
M2_WATCHED_GREEN_PARTIAL=<paste> # Step 6, case 2 green under the partial index
M2_NO_RECORD_WRITERS=<paste>     # the grep from "Why this round exists"
M2_UNPUSHED=<number>             # git rev-list --count origin/main..HEAD
```

## Out of scope — do not touch

- `indicator`, `cell_binding`, `commit.service.ts` — that is **round M1**.
- Any writer of records. Nothing writes them today and nothing should start
  here; the projection from an approved registration submission is **round M4**.
- `collection.config`. Opting in is done by setting `business_key`, not by a flag.
- `AGG`, the resolver, `binding.repository.ts`.
- Backfill, data migration, or anything touching `fact_value`.

## Ask first — stop, do not rule

- Any index on `record` other than the partial one specified here.
- Making `business_key` `NOT NULL`, or defaulting it.
- Editing an applied migration.
- A finding in `packages/db/` that is not in this brief: **report it, do not fix
  it.**

## Machine

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v   # must print v22.18.0
tools/agent/worktree.sh new m2-business-key
docker compose up -d postgres
```

**Port 5432 must be free of anything but that container** — if it is not, say so
and stop, do not stop what is holding it.

Before handing back, from your own worktree:

```bash
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

**Never commit to `main`, never merge, never push.**

## Deliverables

1. One commit on `feature/m2-business-key`.
2. A session report with the acceptance block, both Step 6 pastes, every
   `Ruling:` line, and **what you could not do**.
