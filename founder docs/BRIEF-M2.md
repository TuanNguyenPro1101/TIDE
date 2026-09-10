# BRIEF-M2 — a collection may declare that its records are a register, not a list

**Version 2.** Packages: `packages/db` (**danger zone**).
Rules that bind: `AGENTS.md` — the **Ask first** list (core data model), the
danger-zone rule for `packages/db/`, *"every guard ships with a negative fixture
that has been watched to fail"*, and *"is the decoy distinguishable?"*
Also binding: `packages/db/AGENTS.md` — hand-written numbered SQL, `-- up` and
`-- down`, **the down section is executed by `pnpm -F @tide/db test`**.

## Revision

This is **v2**, written against `e3f0fde` on local `main`, the same revision as
`BRIEF-M1` v2. **Run `git rev-list --count origin/main..HEAD` yourself.**

A brief review returned **NO-GO on v1** with four findings against this brief,
and all four held.

**M2 runs after M1, never beside it.** v1 said the two were independent because
they touch different tables. They are not independent in *execution*: both edit
`packages/db/test/schema.test.ts`, both bind host port 5432
(`docker-compose.yml:9`), and the db suite uses the fixed database `tide_test`
and the cluster-global role `tide_app`
(`packages/db/test/support/database.ts:11,39`). A second concurrent round either
cannot bind the port or drops the first round's database and role underneath it.
Start this round from a local `main` that already carries M1.

They still must not be **folded into one round**: two danger-zone migrations in
one review is what the danger-zone rule exists to prevent.

**ERD approval, which v1 lacked.** `packages/db/AGENTS.md` puts *any new column*
on the Ask-first list and says the ERD is approved before it is implemented.
`packages/db/ERD.md` now carries `record.business_key`, dated 2026-09-10 and
founder-authorised. Read that row before writing the migration.

Design this round implements: `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`
§1.2. Read it before starting.

## Changed from v1

- **The deliberate break in Step 6 was inert.** v1 said to drop only the
  `WHERE business_key IS NOT NULL` clause. That leaves `business_key` inside the
  unique key, and PostgreSQL permits many NULLs in a unique index, so case 2
  stayed green and the mutation never constructed the candidate the round exists
  to reject. v2 replaces the index with the **coordinate-only** form instead.
- **The fixture proved one scope instance, not the index's scope.** Every v1 case
  used one tenant, collection, entity, period and tuple, so a partial
  `UNIQUE (business_key)` alone — or one missing entity or period — passed
  everything. That matters directly: the same objective key must be reusable by
  27 entities and registered again every year. v2 adds four same-key inserts that
  must all succeed.
- **"May run in parallel with M1" was false**, see above.
- **Acceptance is now fail-closed** (`M2_OUTCOME`), and the out-of-scope list no
  longer forbids the round's own fixtures.
- v1 called `record_agg_scope_idx` and `record_dim_tuple_idx` its "only indexes".
  `record_id UUID PRIMARY KEY` also creates `record_pkey`. The substantive claim
  — **no uniqueness on the coordinate** — is unchanged and correct.

## Why this round exists, and why the obvious constraint is wrong

`record` has **no uniqueness of any kind on its coordinate**. `record_pkey`
covers the surrogate `record_id`; the two explicit secondary indexes,
`record_agg_scope_idx` and `record_dim_tuple_idx` (`0004_record_store.sql:101-102`),
are non-unique. So the objective register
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

  // The scope cases. Without these, a partial UNIQUE (business_key) on its own —
  // or one that omits entity, or period, or collection — passes everything
  // above. The design requires the same objective key to be reusable by 27
  // reporting units and registered again every year, so each of these four must
  // succeed with the byte-identical key.
  it('allows the same key for another entity, period, collection and tenant', async () => {
    const KEY = 'TC-GS-01:DOANH_THU';
    await expect(insertRecordAt({ entityId: otherEntityId, businessKey: KEY })).resolves.toBeDefined();
    await expect(insertRecordAt({ periodId: nextYearId, businessKey: KEY })).resolves.toBeDefined();
    await expect(insertRecordAt({ collectionId: otherCollectionId, businessKey: KEY })).resolves.toBeDefined();
    await expect(insertRecordAt({ tenantId: otherTenantId, businessKey: KEY })).resolves.toBeDefined();
  });
});
```

`insertRecordAt` is `insertRecord` with one coordinate overridden. Create the
second entity (`'U2'`), the `YEAR '2027'` period, a second collection
(`'objective_other'`) and a second tenant in this `describe`'s own `beforeAll`, so
no other test in the file changes what it runs against.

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

- [ ] **Step 6 — build the actual wrong candidate and watch case 2 go red.**
  Dropping only the `WHERE` clause **does not work** and v1 was wrong to ask for
  it: `business_key` stays in the key, and PostgreSQL permits many NULLs in a
  unique index, so case 2 stays green. Replace the index with the **coordinate-only**
  form — the one this round exists to reject:

```sql
DROP INDEX record_business_key_uq;
CREATE UNIQUE INDEX record_business_key_uq
  ON record (tenant_id, collection_id, entity_id, period_id);
```

  Re-run. **Case 2 must fail while case 1 still passes.** Then restore the
  specified index and confirm case 2 is green again. **Paste both runs.** This is
  the observation the round exists to produce — it is the only evidence the
  fixture can tell the correct index from the plausible wrong one.

- [ ] **Step 6b — build the too-narrow candidate too.** Replace the index with
  `ON record (tenant_id, business_key) WHERE business_key IS NOT NULL` and re-run.
  **The scope case must fail.** Restore, confirm green, paste. Step 6 catches an
  index that is too broad; this catches one that is too narrow, and the two
  failures are what pin the column list.

- [ ] **Step 7 — commit.**

```bash
git add packages/db/migrations/0030_record_business_key.sql packages/db/test/schema.test.ts
git commit -m "feat(db): a collection may declare its records a register, not a list"
```

## Acceptance — machine-readable block first

Run every gate **again after the last edit**, not once per step.

```
M2_OUTCOME=PASS|FAIL|BLOCKED     # PASS only when every field below is PASS or a
                                 # pasted witness; BLOCKED if you stopped
M2_MIGRATION=PASS|FAIL           # pnpm -F @tide/db test, full suite, up and down
M2_MIGRATION_CHECK=PASS|FAIL     # pnpm migration-check
M2_TYPECHECK=PASS|FAIL           # pnpm typecheck, after the last edit
M2_LINT=PASS|FAIL                # pnpm lint, after the last edit
M2_APP_ROLE=PASS|FAIL            # Step 5, refused as tide_app
M2_SCOPE_CASE=PASS|FAIL          # all four same-key inserts accepted
M2_RED_TOO_BROAD=<paste>         # Step 6, case 2 red under the coordinate-only index
M2_RED_TOO_NARROW=<paste>        # Step 6b, scope case red under (tenant, business_key)
M2_GREEN_RESTORED=<paste>        # both cases green again on the specified index
M2_NO_RECORD_WRITERS=<paste>     # the grep from "Why this round exists"
M2_UNPUSHED=<number>             # git rev-list --count origin/main..HEAD
```

## Out of scope — do not touch

- `indicator`, `cell_binding`, `commit.service.ts` — that is **round M1**.
- Any **production** writer of records. Nothing writes them today and nothing
  should start here; the projection from an approved registration submission is
  **round M4**. The fixture's own inserts are required by this round and are not
  covered by this line.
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
