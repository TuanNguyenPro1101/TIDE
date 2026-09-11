# BRIEF-M4b — an approved register becomes rows in the `objective` collection

**Version 2.** Packages: `packages/db` (seed, schema types, one new exported
function — **danger zone**), `apps/api/src/data/` (**danger zone**),
`apps/api/src/submission/` (the approve path — freeze-on-approve, D6, **danger
zone**), `apps/api/src/demo/`, `packages/shared`, `apps/web` (messages only).

Rules that bind: rule **#2** (`tenant_id` on every table), rule **#6** (approved
data is immutable), **D43** (the tuple is an *interned identity*), *"a fixture
that cannot tell the right answer from the wrong one is not a fixture"*, *"is the
decoy distinguishable?"*, *"an authorisation fixture must use a subject that has
something to hide"*, *"find the second copy before you write it"*.

**The highest-risk round in the workstream.** It is the first product code path
that writes a `record`, a `record_value`, a non-empty `dim_tuple`, a
`dim_tuple_member` or a `dimension_member`. Until now only migrations, the seed and
test fixtures have written any of them. Every task gets a line-by-line founder
review.

## Revision

**v2**, written against `06d9dd8` on local `main`. **Run
`git rev-list --count origin/main..HEAD` yourself** and report it — it was **14**
when measured, and the commit carrying this brief makes it 15.

Design: `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md` §1.1, §1.2, §2.2, §4.1.

## Changed from v1

A review returned **NO-GO with eleven blockers**. Each was checked against the
source and each held. Two of them were my own reasoning being wrong, not my
citations.

1. **The signature literal could not tell a correct generator from a broken one.**
   Its pairs sorted the same way whether dimension and member ids were sorted
   together or separately, so *sort each list, then zip* passed. v2 uses crossed
   pairs. And the schema does not make `arity`, `signature` and the
   `dim_tuple_member` rows agree, nor check that a member belongs to the dimension
   it is filed under (`0002_master_data.sql:190-210`) — so the application is the
   only thing guaranteeing it, and v2 asserts the member rows against the
   signature.
2. **Concurrent interning was required and never tested**, and v1's
   `M4B_RED_SHARED_TUPLE` described a red that cannot happen: the unique index
   (`:198`) makes a second row with the same signature impossible, so bypassing
   interning produces a unique violation, not a second row. The way to get two
   rows for one coordinate is **two different signatures for the same content** —
   a non-canonical generator. v2's red breaks the canonicalisation instead, and
   adds a genuinely concurrent fixture.
3. **"Detect before writing" was racy.** `withTransaction`
   (`apps/api/src/data/submission.repository.ts:1312-1318`) opens a default
   READ COMMITTED transaction with no lock, so two approvals for one entity and
   period could both see nothing and both write. v2 takes a transaction-scoped
   advisory lock on the projection's scope before reading.
4. **The conflict rule contradicted the spec's supplementary registration**
   (§2.2, line 234: a mid-year supplementary register is approved and takes effect
   next quarter). v1 refused every second projection for an entity and year, which
   would make that impossible. v2 **appends by key** — see the founder decision
   below.
5. **The main fixture was wrong-green five ways**: the two-dimension decoy could
   still be resolved correctly by luck, no filled row sat on row 100, there was no
   foreign-tenant decoy although these tables do not enforce tenant consistency
   across tuple members or values, the `dim_tuple_member` contents and the
   `record`'s `collection_id` / `tenant_id` / `ingest_batch_id` were never
   asserted, and the non-events asserted only record counts, so a leaked member or
   tuple passed.
6. **The rollback red could stay green with the projection outside the
   transaction.** Deleting the measure member made the projection fail while
   resolving ids — before writing anything — so a projection moved out of the
   transaction still left every count unchanged. v2 injects the failure **after**
   the projection has written, and compares exact rows, not counts.
7. **The file list was incomplete.** Exporting from `@tide/db` needs
   `packages/db/src/index.ts`, and `packages/db/src/schema.ts` declares **none** of
   the tables this round writes except `dim_tuple` — `apps/api/AGENTS.md` says to
   extend it, never hand-write a table type beside it.
8. **`owner_department` was dropped on wrong reasoning — mine, twice.** v1 said
   the owner is `record.entity_id`, and `BRIEF-M4` said the same to justify an
   eight-column form. The client's own register has a **"Ban Đầu mối"** column
   beside **"Ban/Đơn vị phối hợp"**, and its own instructions define the code as
   *"[Mục tiêu cấp 1]-[Mã Ban/Đơn Vị đảm nhận (phối hợp)]-[Số thứ tự]"* — the owner
   is a department that can differ from the unit reporting the row. Read-only from
   the workbook in `~/Downloads`, 2026-09-11. v2 restores it, as a ninth column.
9. **v1's Task 3 red was partly impossible.** The current validator already refuses
   two rows with the same code, so it already refuses the same code *and* measure —
   that case is green before any change unless it asserts the new `measure`
   parameter.
10. **The statement count was a number, not a gate.** One sample cannot show it
    does not grow; v2 compares a 1-row and a 100-row projection.
11. **One revoked grant proves one grant.** A list that silently omits a table
    still goes red when an included one is revoked. v2 revokes each of the five
    in turn, and pins the list.

Also corrected: the spec's multi-measure migration rule is at lines **471 and 482**
now (v1 cited 464-476, which my own §4.2 correction shifted); the M4 submit file
has **12** cases, not eleven; `SEED_IDS` holds **203** UUID values once the
tenant's is counted.

## Two founder decisions this brief assumes — confirm or overrule before it runs

**A — a second approved register for the same unit and year appends by key.**
When a unit's register for a year is approved and that unit already has projected
rows for that year, each new `(code, measure)` pair is added and **any pair that
already exists refuses the whole approval** by name —
`OBJECTIVE_REGISTER_KEY_CONFLICT` (409), listing the pairs, no partial write.

- It is what §2.2 needs: a supplementary registration adds objectives.
- **A revision of an approved register is therefore not supported in the pilot.**
  `createApprovedSubmissionVersion` (`commit.service.ts:1391-1392`) copies the rows into
  a DRAFT successor, so its approval repeats the keys and is refused. Correcting a
  typo in an approved register has no path this year.
- The alternative — *replace*: delete the unit's projection and write the new one
  — supports revision and breaks supplementary registration (a supplement would
  erase the original objectives), and deletes records that already-issued result
  forms still point at by tuple. Telling a revision from a supplement needs to know
  which submission wrote each record, and `record` has no such column; adding one
  is a migration.
- There is no mechanism today that issues a supplementary register: issuance skips
  an existing `(template version, entity, period, scenario)`. Append is the policy
  ready for when there is one.

**B — `owner_department` is a ninth column, free text, required.** The client's
register has it (changelog 8). Free text, as §1.1 says — the workbook also has a
Ban/unit catalogue, and a dropdown over it would be better data, but that is a
dimension nobody has designed. **Required** because every objective has an owner;
if ATCL says a unit may leave it blank, that is one line in the required list.

## Decisions already taken — implement these, do not re-open them

**Only a final approval projects.** Inside the `route.isFinal` branch of `approve`
— `commit.service.ts:1266` returns early for a non-final step — **after**
`engine.recalcAll(session)` at `:1319`, because the projection reads calculated
cells through that session, and in the same transaction as `insertFacts` at
`:1333`. If anything later in that transaction throws, the projection rolls back
with it.

**A `CONSOLIDATED` register projects nothing and says nothing.** Skip on
`submission.kind === 'CONSOLIDATED'` before any read. Issuance adds one
unconditionally (`M4_ISSUED_KINDS = 4 UNIT + 1 CONSOLIDATED`); a register is one
unit's own list and there is nothing to roll up.

**One record per filled row; a blank row writes nothing.** "Filled" is exactly
what the submit validator accepted — the two share one reader (Task 4).

**The record.** `tenant_id` and `entity_id` and `period_id` from the submission
(`period` is YEAR grain), `collection_id` = the `objective` collection,
`created_by` = the approving actor, `ingest_batch_id = NULL` (nullable in
`0004_record_store.sql`; D33/D35 make `ingest_batch` the door for files and Data
Platform syncs, and a projection from an approved submission is neither),
`business_key = '<objective code>:<measure code>'`, `dim_tuple_id` = the interned
tuple `{objective, objective_measure}`, arity 2.

**Eight fields.** The measure is **not** a field — it is in the tuple, and §1.1
defers a parallel `MEMBER` field until `AGG` is used over this collection.

| `collection_field.code` | `data_type` | column | into |
|---|---|---|---|
| `objective_code` | `TEXT` | `OBJ_CODE` | `value_text` |
| `owner_department` | `TEXT` | `OBJ_OWNER` (new) | `value_text` |
| `level_1` | `MEMBER` → `objective_level_1` | `OBJ_LEVEL_1` | `value_member` |
| `level_2` | `MEMBER` → `objective_level_2` | `OBJ_LEVEL_2` | `value_member` |
| `level_3` | `MEMBER` → `objective_level_3` | `OBJ_LEVEL_3` | `value_member` |
| `tct_objective_link` | `TEXT` | `OBJ_TCT_LINK` | `value_text`; **no row** when blank |
| `detail` | `TEXT` | `OBJ_DETAIL` | `value_text` |
| `target_text` | `TEXT` | `OBJ_TARGET` | `value_text` |

**The objective code becomes a member of a new `objective` dimension, created at
approval, insert-if-absent.** `dimension_member` is unique on
`(dimension_id, code)` (`0002_master_data.sql:176`), so the same code next year
reuses the member — §1.1: *"Mã lặp lại qua các năm không sao"*. The measure is
**not** created: it must already be a member of `objective_measure`, which M1b's
validator enforced at submit.

**The tuple signature — fixed here, once, forever.** D43 fixes the content (*"cặp
`dimension_id:member_id` đã sắp xếp"*) and the unique index exists
(`0002_master_data.sql:198`). The generator has never been written. Its syntax:

```
<dimension_id>:<member_id>|<dimension_id>:<member_id>
```

UUIDs lower-cased; **each pair kept together** and the pairs sorted by
`dimension_id`; joined with `|`; no trailing separator; `arity` = the number of
pairs; the empty set is `''` with arity 0, as the seed already wrote and
`CHECK ((arity = 0) = (signature = ''))` requires. `:` and `|` cannot occur in a
UUID; no escaping.

**The one place where pinning a literal is the right test.** `AGENTS.md` calls a
fixture that only an intentional decision can break a change detector. Here the
literal **is** the identity: change the separator and every tuple interned
afterwards gets a new id for an old coordinate, silently, forever. The test must
make that change impossible without someone choosing it.

**The projection's scope is locked before it is read.** Take
`pg_advisory_xact_lock` on one `bigint` derived from
`(tenant_id, collection_id, entity_id, period_id)` — for example
`hashtextextended(concat_ws(':', …), 0)` — then read the existing business keys.
Two approvals for one scope then run one after the other; a hash collision between
two scopes only makes one wait, never makes either wrong. **Do not catch the
unique violation instead** — with the lock it cannot happen for one scope, and a
catch would hide the day it does.

## The work

### Task 1 — the collection, its eight fields, the `objective` dimension, the ninth indicator — DANGER ZONE

**Files:** `packages/db/src/seed.ts` · `packages/db/test/seed.test.ts`

- [ ] **Step 1 — the precedent**: M4's inserts in `seedDemo` and its ids in
  `SEED_IDS`. New ids in unused ranges; `SEED_IDS` must keep no repeated UUID.
- [ ] **Step 2 — extend the seed test first**: the collection's exact fields as
  `(code, data_type, dimension code)` triples with `toEqual`; the `objective`
  dimension with **zero** members; `OBJ_OWNER` as `TEXT`, `INPUT_ONLY`, `NONE`,
  no dimension. **Update M4's existing indicator assertion to nine rows.**
- [ ] **Step 3 — run, watch it fail. Step 4 — add the rows. Step 5 — run, watch it
  pass**, then point `level_2` at `objective_level_1` and confirm the field
  assertion is what goes red: `M4B_RED_FIELD_PAIRING`. Restore.
- [ ] **Step 6 — commit.** Danger zone, seed data.

### Task 2 — the form's ninth column

**Files:** `apps/api/src/demo/publish-objective-register.ts` ·
`apps/api/test/objective-register-publish.integration.test.ts` ·
`tools/demo-preflight.mjs` only if a count it checks changes (it checks dossiers,
not columns, so it should not)

- [ ] **Step 1 — the published workbook is immutable, so bump its file id.**
  `ensureWorkbookFile` reads an existing file rather than overwriting it, and the
  store keeps `seed-workbook-objective-register-v1`. A nine-column band over an
  eight-column stale file fails publish on `binding.service.ts:394` — or worse,
  on a machine without the stale file, succeeds while another machine fails.
  Change it to `-v2`, and the authored-document id with it.
- [ ] **Step 2 — the test first**: the publish fixture's matrix becomes **100 × 9**,
  `OBJ_OWNER` second in column order (after the code, before level 1 — the order
  the client's sheet reads), every heading present. Watch it fail.
- [ ] **Step 3 — implement**: the band's indicator axis gains `OBJ_OWNER`, the
  headings gain *"Ban đầu mối"*. **Step 4 — watch it pass.**
- [ ] **Step 5 — commit.**

### Task 3 — the tuple signature and interning — DANGER ZONE (D43)

**Files:**
- Create: `packages/db/src/tuple-signature.ts`
- Modify: `packages/db/src/index.ts` — add `export * from './tuple-signature';`
  beside the five `export *` lines
- Modify: `packages/db/src/schema.ts` — table types for **every table this round
  inserts into**: `record`, `record_value`, `dim_tuple_member`, `dimension_member`
  (`dim_tuple` is already declared). The mirror test compares them against the
  database column by column, which makes them a guard, not a convenience. Reads may
  stay raw `sql`, as the neighbouring `findKnownMemberValues` does.
- Test: `packages/db/test/tuple-signature.test.ts`
- Modify: `apps/api/src/data/submission.repository.ts` — **danger zone**

**One function, one home.** M5 and the migration round both need tuples. A second
implementation is how two correct-looking formats come to coexist; nothing outside
`tupleSignature` may build a signature.

- [ ] **Step 1 — the pinned literal, before the function exists, with crossed
  pairs:**

```ts
// The format IS the identity. Changing it re-ids every tuple interned afterwards
// for coordinates that already exist. Do not edit this literal without a data
// migration of every existing signature (D43).
//
// The pairs are CROSSED: the dimension that sorts first carries the member that
// sorts last. A generator that sorts dimension ids and member ids separately and
// zips them produces aaaa:cccc|bbbb:dddd here, and fails.
expect(tupleSignature([
  { dimensionId: 'BBBBBBBB-0000-4000-8000-000000000002', memberId: 'cccccccc-0000-4000-8000-000000000003' },
  { dimensionId: 'aaaaaaaa-0000-4000-8000-000000000001', memberId: 'DDDDDDDD-0000-4000-8000-000000000004' },
])).toEqual({
  signature: 'aaaaaaaa-0000-4000-8000-000000000001:dddddddd-0000-4000-8000-000000000004'
    + '|bbbbbbbb-0000-4000-8000-000000000002:cccccccc-0000-4000-8000-000000000003',
  arity: 2,
});
```

  Also: the empty set is `{ signature: '', arity: 0 }`; the same pairs in the
  other input order give the same result; two pairs on one dimension are refused.
- [ ] **Step 2 — run, watch it fail. Step 3 — implement. Step 4 — watch it pass.**
- [ ] **Step 5 — break the canonicalisation** — remove the lower-casing, or the
  sort — and confirm the literal is what goes red: `M4B_RED_SIGNATURE_CANON`.
  Restore.
- [ ] **Step 6 — interning.** `INSERT … ON CONFLICT (tenant_id, signature) DO
  NOTHING`, read the id, then the member rows with `ON CONFLICT DO NOTHING` on
  `(tuple_id, dimension_id)`. **Before inserting a member row, the member must
  belong to the dimension named beside it, and to the tenant** — the schema checks
  neither, so this is the only check there is. Batched: one statement per table for
  a whole register.
- [ ] **Step 7 — the concurrent fixture.** Two transactions on **two separate
  connections**, both interning the same pairs, started together: both must
  succeed, both must return the same `tuple_id`, and exactly one `dim_tuple` row and
  exactly `arity` member rows must exist. A select-then-insert implementation
  throws a unique violation in one of them — that is the red it exists to catch.
- [ ] **Step 8 — commit.**

### Task 4 — one reader for "a register row", and the validator corrected

**Files:** `apps/api/src/submission/commit.service.ts` (`:292-388`) ·
`apps/web/src/i18n.ts` · `apps/api/test/objective-register-submit.integration.test.ts`

1. **The duplicate rule is on `(code, measure)`.** Same code, two measures —
   accepted. Same code and same measure twice — refused, `OBJECTIVE_CODE_DUPLICATE`,
   and the error **carries the measure** and both cells. The spec's §4.2 already
   says so.
2. **A row with anything in it is populated** — any of the **nine** columns, the
   TCT link included. Today a TCT-link-only row is accepted and this round's
   projection would drop its text.
3. **`OBJ_OWNER` is required.**
4. **Extract the row reader** that groups bindings by `addressFor` and reads
   through `calculatedValue`, so the validator and the projection read the same
   rows.

- [ ] **Step 1 — the cases, through the real `patchDraftCells` → `submit` path**:
  one code with two measures **accepted**; the same pair twice refused **with the
  `measure` parameter asserted**; a TCT-link-only row refused
  `REGISTRATION_ROW_INCOMPLETE`; a row missing only the owner refused.
- [ ] **Step 2 — run.** Before the change: the two-measure acceptance fails, the
  TCT-only and owner refusals fail, and the same-pair refusal fails **only on its
  `measure` parameter** — the refusal itself already happens, so that is the one
  assertion that can go red. The blank-row control passes throughout.
- [ ] **Step 3 — implement. Step 4 — watch them pass**, and the twelve existing M4
  cases stay green.
- [ ] **Step 5 — render the changed Vietnamese messages with real params and paste
  them.** Rule #10.
- [ ] **Step 6 — commit.**

### Task 5 — the projection — DANGER ZONE

**Files:**
- Modify: `apps/api/src/submission/types.ts` (`SubmissionTransactionRepository`)
- Modify: `apps/api/src/data/submission.repository.ts` — **danger zone**
- Modify: `apps/api/src/submission/commit.service.ts` — the final-approval branch
- Modify: `apps/api/src/http/api-errors.ts` · `packages/shared/src/submission.ts` ·
  `apps/web/src/i18n.ts` — `OBJECTIVE_REGISTER_KEY_CONFLICT`, both keys
- Test: a new integration test

**Resolve every member through its own dimension and its own tenant.** A level code
in the **level's** dimension, the measure in `objective_measure`, the objective code
in `objective` — each for the submission's tenant.

- [ ] **Step 1 — the fixture, with decoys that can actually be seen.** Build it so
  each wrong implementation has a way to be wrong:
  - **the dimension decoy**: a code `SHARED` that is a member of **both**
    `objective_level_1` and `objective_level_2`, placed in **both** columns of
    **one** row. Assert the two `value_member`s **differ**, and that each belongs to
    its own dimension. One occurrence can be resolved correctly by luck; two in one
    row cannot.
  - **the tenant decoy**: a second tenant holding the same dimension codes and the
    same member codes. A lookup without the tenant predicate resolves into it, and
    no constraint in these tables refuses that.
  - **row 100 filled**, rows 1 and 50 filled, and blank rows between them. An
    implementation that stops at 99 misses one.

  Assert, exactly:
  1. **exactly the filled rows' records** — not one, not 100;
  2. per record: `tenant_id`, `collection_id`, `entity_id`, `period_id`,
     `created_by`, `business_key`, `ingest_batch_id IS NULL`;
  3. per record: the `dim_tuple`'s `arity = 2`, its `signature` equal to
     `tupleSignature(...)` of **the member rows actually stored for it** — so the
     signature and the content cannot disagree;
  4. per record: the `record_value` rows against the field table, `level_1/2/3` as
     `member_id`s with their dimension, and **no** `tct_objective_link` row where it
     was blank;
  5. one code with two measures → two records, two tuples, **one** `objective`
     member;
  6. two units registering the same `(code, measure)` → two records, **one**
     `dim_tuple` row.
- [ ] **Step 2 — run, watch it fail. Step 3 — implement**, batched. **Step 4 — watch
  it pass.**
- [ ] **Step 5 — the statement budget, as a gate.** Count the SQL statements a
  1-row and a 100-row projection issue, the way `binding.repository.integration.test.ts:680-704`
  already counts queries with a Kysely plugin. **They must be equal**, and at most **12**. A count that
  grows with the rows is a query per row, and a hundred-row register is a hundred
  round trips inside an approval.
- [ ] **Step 6 — the non-events and the refusal.** Each asserts **exact rows** in
  `record`, `record_value`, `dim_tuple`, `dim_tuple_member` and `dimension_member`
  before and after — not counts:
  - a non-final route (seed one for the fixture's template version) — nothing
    written;
  - a `CONSOLIDATED` register — nothing written, nothing raised;
  - a second register for the same unit and year with **one** colliding pair →
    `OBJECTIVE_REGISTER_KEY_CONFLICT` naming it, and nothing written — not even the
    non-colliding pairs, not even the `objective` members.
  - a second register with **only new** pairs → appended.
- [ ] **Step 7 — the concurrent conflict.** Two approvals of two registers for **one
  unit and year**, on two connections, started together: with **disjoint** keys both
  succeed; with **one overlapping** key exactly one succeeds and the other is refused
  by name — **never** a unique violation, never a 500. Drive it at the repository
  method if two full approvals are awkward to start together; the lock lives there.
- [ ] **Step 8 — rollback, after the writes.** Wrap the transaction repository so
  **`insertApproval` throws** — it runs after the projection in the same
  transaction. Snapshot the exact rows of all five tables, plus the submission's
  state and its facts, before the call; approve; assert the error, then assert every
  snapshot is unchanged. A projection moved outside the transaction leaves its rows
  behind here, which is the only way this case can go red — so move it out on
  purpose and watch: `M4B_RED_ROLLBACK`. Restore.
- [ ] **Step 9 — commit.**

### Task 6 — the runtime credential

**Files:** `packages/db/test/schema.test.ts`

`0008_roles_and_grants.sql` grants `tide_app` `INSERT` on all five tables, and the
application-role guard checks **`SELECT` only** (`schema.test.ts:234-238`). A later
migration tightening any of the five leaves every test green and approval broken in
production, where the API connects as `tide_app`.

- [ ] **Step 1** — one test over a **literal** list of exactly the five tables:
  `has_table_privilege('tide_app', <table>, 'INSERT')` for each.
- [ ] **Step 2** — assert the list is exactly those five, so omitting one is itself
  a failure.
- [ ] **Step 3** — **revoke each of the five in turn**, inside the test's own
  transaction, and confirm the assertion goes red for each: `M4B_RED_GRANT` × 5.
  Restore.
- [ ] **Step 4 — commit.**

## Out of scope — do not touch

- **Any migration.** If you need a column — a source-submission id on `record`,
  say — **stop and ask**. Provenance is a known gap: a record names its approver
  and nothing names its submission.
- Replacing an existing projection; deleting or updating any existing `record`,
  `record_value`, `dim_tuple`, `dim_tuple_member` or `dimension_member` row.
- The result template, the generator, the report.
- `issuance.repository.ts` and the issuance contract.
- `audit_log`, `insertApprovalAudit`, the hash chain (D13).
- `packages/grid/`, `packages/calc-engine/`.
- A Ban/unit dimension or dropdown for the owner column.

## Ask first — stop and say so

- Any change to the signature format after its literal is committed, or a second
  implementation of it anywhere.
- Any new column or table.
- Catching `record_business_key_uq`'s violation.
- Projecting from anywhere but the final-approval branch.

For everything else: **rule, do not stall.**
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

## Machine state

- **5432 is held by an unrelated container (`ptsc-postgres`). Do not stop it.**
  `POSTGRES_HOST_PORT=15432 docker compose up -d postgres`, and export
  `DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:15432/tide` in **every**
  shell that runs a suite — the tests otherwise default to 5432, another project's
  server.
- Two concurrent fixtures need two connections: open a second pool **from
  `@tide/db`'s `createDatabase()`**, never a raw `pg` Pool (`apps/api/AGENTS.md`),
  and close it in the test's cleanup.
- No browser, no `demo-up.sh`.
- Node: `eval "$(fnm env)" && fnm use 22.18.0` in every shell.
- **A papercut, reported not fixed:** `tools/agent/stray-processes.sh` counts the
  pipeline it is invoked through; run it with no pipe.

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

Baselines on `06d9dd8`, measured on this machine: **db 5 files / 105 tests**;
**api 83 files / 420 tests**; **web 21 files / 130 tests**. A number below a
baseline is a deleted test, not a passing round.

This round changes one screen: the register's ninth column. `UAT.md` is not yours
to edit — say in the report what a tester now sees.

Do not commit to `main`, do not merge, do not push. Do not set
`TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Acceptance — fail closed

```
M4B_OUTCOME=<PASS|BLOCKED|FAIL>
M4B_TYPECHECK=<PASS|FAIL>
M4B_LINT=<PASS|FAIL>
M4B_DB_SUITE=<n files / n tests>          # baseline 5 / 105
M4B_API_SUITE=<n files / n tests>         # baseline 83 / 420
M4B_WEB_SUITE=<n files / n tests>         # baseline 21 / 130
M4B_MIGRATION_CHECK=<PASS|FAIL>           # 31 migrations; none new
M4B_SIGNATURE_LITERAL=<paste the pinned test>
M4B_STATEMENTS_1_ROW=<n>                  # must equal the next line
M4B_STATEMENTS_100_ROWS=<n>               # must equal the line above, and be <= 12
M4B_RED_FIELD_PAIRING=<paste>             # Task 1
M4B_RED_SIGNATURE_CANON=<paste>           # Task 3 Step 5
M4B_RED_CONCURRENT_INTERN=<paste>         # Task 3 Step 7, against a select-then-insert
M4B_RED_WRONG_DIMENSION=<paste>           # Task 5 — dimension dropped from the member lookup
M4B_RED_WRONG_TENANT=<paste>              # Task 5 — tenant dropped from the member lookup
M4B_RED_CONCURRENT_CONFLICT=<paste>       # Task 5 Step 7, against the lock removed
M4B_RED_ROLLBACK=<paste>                  # Task 5 Step 8
M4B_RED_GRANT=<paste all five>            # Task 6
M4B_I18N_RENDERED=<the changed and new Vietnamese messages, rendered with real params>
M4B_UNPUSHED=<git rev-list --count origin/main..HEAD>
```

Report what changed, which rule IDs it relies on, every `Ruling`, and **what you
could not do**. Never report success for work that is partly done.
