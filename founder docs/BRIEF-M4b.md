# BRIEF-M4b — an approved register becomes rows in the `objective` collection

**Version 3.** v1 (`06d9dd8`) and v2 (`d3d6a6b`) were each reviewed and each
returned **NO-GO** — eleven blockers, then eight — and every one held when I
checked it against the source. Two review rounds is this project's limit, so v3's
corrections are inline and this version ships. Implementation round. Target
model: **terra**.

Packages: `packages/db` (seed, schema types, one new exported function — **danger
zone**), `apps/api/src/data/` (**danger zone**), `apps/api/src/submission/` (the
approve path — freeze-on-approve, D6, **danger zone** — and the revision path),
`apps/api/src/demo/`, `packages/shared`, `apps/web` (messages only).

Rules that bind: rule **#2** (`tenant_id` on every table), rule **#6** (approved
data is immutable), **D43** (the tuple is an *interned identity*), **D71** (the
two founder decisions below), *"a fixture that cannot tell the right answer from
the wrong one is not a fixture"*, *"is the decoy distinguishable?"*, *"an
authorisation fixture must use a subject that has something to hide"*, *"prove the
arm, not a neighbour"*, *"find the second copy before you write it"*.

**The highest-risk round in the workstream.** It is the first product code path
that writes a `record`, a `record_value`, a non-empty `dim_tuple`, a
`dim_tuple_member` or a `dimension_member`. Until now only migrations, the seed and
test fixtures have written any of them. Every task gets a line-by-line founder
review.

## Revision

**v3**, written against `4be33c6` on local `main`. **Run
`git rev-list --count origin/main..HEAD` yourself** and report it — it was **17**
when measured, and the commit carrying this brief makes it 18.

Landed after v2, both small: `7a8aacb` records the founder decisions as **D71**;
`4be33c6` replaces a literal NUL byte in `commit.service.ts:270` (and one in its
repository test) with the backslash-u-0000 escape. Until then `grep` called that file
binary and ripgrep skipped it in silence, so a search of the file this round edits
most returned nothing. **If a search of a source file ever answers "Binary file
matches", report it** — it is that defect again.

Design: `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md` §1.1, §1.2, §2.2, §4.1.

## Changed from v2

A second review returned **NO-GO with eight blockers**, and each held. Seven of them
are one fault in seven places — a fixture a wrong implementation could still pass —
which is the first fault this brief's own rules name. The other is a mechanism I
asserted and never opened.

1. **"A revision is not supported" was a claim, not a mechanism.** v2 said a
   revision's approval repeats the approved keys and is refused. The successor is
   created `DRAFT` (`submission.repository.ts:1430-1445`), the predecessor's cells
   are copied onto it (`:1451`), and a `DRAFT` is editable (`patchDraftCells`,
   `:1796`; `0027_submission_cells_editable_only.sql:29`) — so a unit can blank or
   change every copied row, submit only new keys, and append beside the old rows.
   v3 refuses to **open** a revision of a register (Task 6). That makes D71-A
   true; it is not a new decision, but it is visible, so it is named below.
2. **Both concurrency fixtures were scheduler-dependent.** Two calls "started
   together" can still run one after the other, and a select-then-insert passes
   whenever they do. v3 requires an **observed lock wait** as the barrier.
3. **The tenant decoy could not see a missing tenant predicate.** A second tenant
   holding the same codes under its **own** dimensions is invisible to a lookup
   that keeps `dimension_id` and drops `tenant_id` — that lookup still finds only
   this tenant's row. v3's decoys are rows **this tenant lacks and another tenant
   has**, one for each read that can leak.
4. **The append and conflict cases could not tell pair identity from code
   identity**, and one collision could not tell "every conflicting pair named" from
   "the first one". v3 appends an existing code with a new measure and a new code
   with an existing measure, and collides on two pairs at once.
5. **The rollback could pass with the projection after `insertApproval`**: the
   injected throw then fires before the projection, and every snapshot is unchanged
   for the wrong reason. v3's wrapper first reads the projection's keys through the
   same transaction and throws the injected error only if they are there.
6. **The stale-file failure was described wrongly and not tested.** v2 said a
   stale workbook fails publish at `binding.service.ts:394`. It does not:
   `ensureWorkbookFile` ignores the stored file's content, publish validates the
   in-memory document and succeeds, and the stale eight-column definition is what
   **materialisation** reads (`:779`), failing every ninth-column cell at `:875`.
   A stale authored-document id fails publish at the immutable `writeJson`
   (`:725-728`). An empty in-memory store passes either way; v3 pre-seeds it.
7. **The heading fixture accepted any text, and "row 100" was ambiguous.** The
   publish test checks only that headings are non-blank — my fixture, from
   `1a05761` — so any word passes where *"Ban đầu mối"* is required. And the band
   starts at `B2`, so its last row is sheet row **101**: a fixture filling row 100
   cannot see a projection that stops one short.
8. **The statement budget could be met by a counter on the wrong connection**
   (zero equals zero) **or by repeated keys** (a per-code query deduplicates to a
   handful). v3 counts on the connection the projection uses, requires a non-zero
   count, and uses 100 distinct codes.

Also: a case-variant duplicate dimension in the signature fixture (checking for
duplicates before lower-casing passes the plain case); `DECLARED_RELATIONS` is
named, because the schema mirror test compares only what that list holds;
`M4_ISSUED_KINDS` was not a name in the code — the four `UNIT` and one
`CONSOLIDATED` come from the issuance query at `issuance.repository.ts:258-278`;
a submission that is not a register, and a register with no filled row, issue no
projection statement; the `objective` member's `name`; how to get a second
register for one unit and year; the column shift the ninth column causes in the
M4 submit test.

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

## The founder decisions — D71, confirmed 2026-09-11

**A — a second approved register for the same unit and year appends by key.**
When a unit's register for a year is approved and that unit already has projected
rows for that year, each new `(code, measure)` pair is added and **any pair that
already exists refuses the whole approval** by name —
`OBJECTIVE_REGISTER_KEY_CONFLICT` (409), naming every such pair, no partial write.

- It is what §2.2 needs: a supplementary registration adds objectives.
- **A revision of an approved register is not supported in the pilot, and v3 makes
  the product say so.** `revise()` (`commit.service.ts:1370`) refuses a register
  before it creates the successor — `OBJECTIVE_REGISTER_REVISION_UNSUPPORTED`
  (409). Refusing at the door rather than at approval keeps the approved register
  current: a successor refused only at approval leaves the unit an open revision
  that can never be approved, and an approved register that is no longer current.
  Correcting a typo in an approved register has no path this year; D71 names that
  cost.
- The alternative — *replace*: delete the unit's projection and write the new one
  — supports revision and breaks supplementary registration (a supplement would
  erase the original objectives), and deletes records that already-issued result
  forms still point at by tuple. Telling a revision from a supplement needs to know
  which submission wrote each record, and `record` has no such column; adding one
  is a migration.
- **There is no designed supplementary register, but there is a path to a second
  one.** `submission` is unique per template version
  (`0009_submission_versions_and_consolidation.sql:41`) and issuance takes the
  version it issues (`issuance.repository.ts:161`) and skips only that version's
  existing slot (`:307`), so a second published version
  of the register template, issued for a year that already has registers, gives
  every unit a second one. Append-by-key is what that path gets.

**B — `owner_department` is a ninth column, free text, required.** The client's
register has it (v1 changelog 8). Free text, as §1.1 says — the workbook also has a
Ban/unit catalogue, and a dropdown over it would be better data, but that is a
dimension nobody has designed. **Required** because every objective has an owner;
if ATCL says a unit may leave it blank, that is one line in the required list.

## Decisions already taken — implement these, do not re-open them

**Only a final approval of a register projects.** Inside the `route.isFinal`
branch of `approve` — `commit.service.ts:1266` returns early for a non-final step —
**after** `engine.recalcAll(session)` at `:1319`, because the projection reads
calculated cells through that session; **before** `insertApproval` at `:1334`; and
in the same transaction as `insertFacts` at `:1333`. If anything later in that
transaction throws, the projection rolls back with it.

**A register is a submission with a binding on a registration indicator** — the
predicate the submit validator already uses (`REGISTRATION_INDICATORS`,
`commit.service.ts:301`). **A submission that is not a register, and a register
with no filled row, issue no projection statement at all**: every cash-flow
approval stays exactly as it is.

**A `CONSOLIDATED` register projects nothing and says nothing.** Skip on
`submission.kind === 'CONSOLIDATED'` before any read. Issuance creates one for
every parent in the hierarchy (`issuance.repository.ts:258-278`); a register is one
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

**The objective code becomes a member of the `objective` dimension.** The dimension
is seeded, empty (Task 1), and the projection only finds it — **it never creates a
dimension**. Each member is created at approval, insert-if-absent, with `name` = the
code — the column is `NOT NULL`, and the code is the only name the register gives
it. `dimension_member` is unique on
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
UUID, so there is no escaping — **and an id that is not a UUID is refused**, because
that rule depends on it.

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

**Every read names the tenant, and the schema will not catch one that does not.**
`dimension_member.dimension_id` references `dimension` alone
(`0002_master_data.sql:167-170`), and `dim_tuple_member.member_id` and
`record_value.value_member` reference a member by id alone (`0002:207`,
`0004_record_store.sql:91`) — so another tenant's member can sit under this
tenant's dimension and be signed into this tenant's record. Only `record` itself
carries composite tenant keys (`0004:77-81`). The application is the check (rule
#2), and the fixtures in Tasks 3 and 5 are how anyone will know it is there.

**The barrier for every concurrent fixture is an observed lock wait**, never two
calls started together. The precedent is
`apps/api/test/audit-chain-serialisation.integration.test.ts:84-125`: two
databases from `createDatabase()`; the holder does its work inside a transaction
and then awaits a promise the test controls; the contender starts **after** the
holder has signalled its work is done — no sleep; the test polls `pg_stat_activity`
for the test database until the contender shows `wait_event_type = 'Lock'`, and
only then releases the holder, **in a `finally`**, so a failed wait fails the test
rather than hanging its teardown. A contender that is not seen waiting within 5 s
fails the test: the fixture never reached the seam, and that is a finding, not a
pass.

## The work

### Task 1 — the collection, its eight fields, the `objective` dimension, the ninth indicator — DANGER ZONE

**Files:** `packages/db/src/seed.ts` · `packages/db/test/seed.test.ts`

- [ ] **Step 1 — the precedent**: M4's inserts in `seedDemo` and its ids in
  `SEED_IDS`. New ids in unused ranges; `SEED_IDS` must keep no repeated UUID.
- [ ] **Step 2 — extend the seed test first**: the collection's exact fields as
  `(code, data_type, dimension code)` triples with `toEqual`; the `objective`
  dimension with **zero** members; `OBJ_OWNER` as `TEXT`, `INPUT_ONLY`, `NONE`,
  no dimension, named *"Ban đầu mối"*. **Update M4's existing indicator assertion
  to nine rows.**
- [ ] **Step 3 — run, watch it fail. Step 4 — add the rows. Step 5 — run, watch it
  pass**, then point `level_2` at `objective_level_1` and confirm the field
  assertion is what goes red: `M4B_RED_FIELD_PAIRING`. Restore.
- [ ] **Step 6 — commit.** Danger zone, seed data.

### Task 2 — the form's ninth column

**Files:** `apps/api/src/demo/publish-objective-register.ts` ·
`apps/api/test/objective-register-publish.integration.test.ts` ·
`apps/api/test/objective-register-submit.integration.test.ts` (column letters only)
· `tools/demo-preflight.mjs` stays untouched — it checks dossiers, not columns.

- [ ] **Step 1 — both published file ids change, and a stale store is the test.**
  Every machine that ran `publish:demo` since M4 holds M4's two files, and each
  goes wrong differently if its id is kept:
  - `ensureWorkbookFile` (`publish-objective-register.ts:99-106`) finds
    `seed-workbook-objective-register-v1` and **ignores what is in it**. Publish
    validates the in-memory nine-column document and succeeds; materialisation then
    reads the stored eight-column definition (`binding.service.ts:779`, and the
    service caches it by that id) and every ninth-column binding fails as
    `BINDING_CELL_MISSING` (`:875`).
  - The authored document is written by `writeJson(authored,
    authoredDocumentFileId)` (`binding.service.ts:725-728`), and both stores refuse
    an id that exists (`file-store.ts:71-75` in memory; `flag: 'wx'` at `:93-104` on
    disk), so publish fails.

  Change both to `-v2`. The test: an `InMemoryWorkbookFileStore` **pre-seeded** with
  a definition that has no cell in column J under the v1 workbook id and any document
  under the v1 authored id; publish; assert publish succeeded, that the template
  version's persisted `workbook_file_id` and `authored_document_file_id` are
  **neither** of the pre-seeded ids, and that materialisation returns the 100 × 9
  matrix with no issue. Then leave each id at `-v1` in turn and watch the test go
  red: `M4B_RED_STALE_FILE` × 2. An empty store cannot tell.
- [ ] **Step 2 — the test first**: the matrix becomes **100 × 9**, rows **2 to 101**,
  columns **B to J**, and the heading row is a **committed literal** of
  `(column, heading, indicator code)` triples, replacing the non-blank check at
  `objective-register-publish.integration.test.ts:108-119`:

  ```
  B  Mã mục tiêu                  OBJ_CODE
  C  Ban đầu mối                  OBJ_OWNER
  D  Mục tiêu cấp 1               OBJ_LEVEL_1
  E  Mục tiêu cấp 2               OBJ_LEVEL_2
  F  Mục tiêu cấp 3               OBJ_LEVEL_3
  G  Liên kết mục tiêu cấp trên   OBJ_TCT_LINK
  H  Chỉ số đo lường              OBJ_MEASURE
  I  Chi tiết                     OBJ_DETAIL
  J  Chỉ tiêu                     OBJ_TARGET
  ```

  The heading comes from row 1 of the definition, the indicator from the binding in
  row 2 of the same column — so a heading over the wrong column is red, not only a
  missing one. The order is the client's (spec §2.1). Watch it fail.
- [ ] **Step 3 — implement**: the band's indicator axis gains `OBJ_OWNER` second, the
  headings gain *"Ban đầu mối"*. **Every column from `OBJ_LEVEL_1` on moves one to
  the right**, so every test that addresses a register cell by letter moves with it —
  `CELL_BY_INDICATOR` in the M4 submit test is one; grep for the rest.
- [ ] **Step 4 — watch it pass**; then swap two headings and watch the literal go
  red: `M4B_RED_HEADINGS`. Restore.
- [ ] **Step 5 — commit.**

### Task 3 — the tuple signature and interning — DANGER ZONE (D43)

**Files:**
- Create: `packages/db/src/tuple-signature.ts`
- Modify: `packages/db/src/index.ts` — add `export * from './tuple-signature';`
  beside the five `export *` lines
- Modify: `packages/db/src/schema.ts` — a table type for **every table this round
  inserts into**: `record` (with 0030's `business_key`), `record_value`,
  `dim_tuple_member`, `dimension_member` (`dim_tuple` is already declared) — each
  in the `Database` interface **and in `DECLARED_RELATIONS` (`schema.ts:436-442`)**.
  The mirror test (`packages/db/test/schema-types.test.ts`) compares only the
  relations that list names, column by column; a type left out of it is never
  compared. Reads may stay raw `sql`, as the neighbouring `findKnownMemberValues`
  does.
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

  Also: the empty set is `{ signature: '', arity: 0 }`; the same pairs in the other
  input order give the same result; two pairs on one dimension are refused, **and so
  are two pairs whose dimension ids differ only in case** (`AAAAAAAA-…-000000000001`
  and `aaaaaaaa-…-000000000001`) — a check made before lower-casing passes the plain
  case and misses this one; an id that is not a UUID is refused.
- [ ] **Step 2 — run, watch it fail. Step 3 — implement. Step 4 — watch it pass.**
- [ ] **Step 5 — break the canonicalisation** — remove the lower-casing, or the
  sort — and confirm the literal is what goes red: `M4B_RED_SIGNATURE_CANON`.
  Restore.
- [ ] **Step 6 — interning.** `INSERT … ON CONFLICT (tenant_id, signature) DO
  NOTHING`, read the id, then the member rows with `ON CONFLICT DO NOTHING` on
  `(tuple_id, dimension_id)`. **Before inserting, check every pair in one
  statement**: the member exists with the pair's `dimension_id` and the tenant's
  `tenant_id`, and that dimension's `tenant_id` is the tenant. The schema checks
  none of it. Batched: one statement per table for a whole register.
- [ ] **Step 7 — the membership fixture.** Three refusals, each asserting that no
  `dim_tuple` row was created, and **each built so that exactly one predicate stands
  between it and acceptance** — a case that two predicates refuse cannot show either
  one missing. Plant the rows by SQL, as M1b's fixture plants a second tenant, its
  dimensions and its members (`apps/api/test/binding.repository.integration.test.ts:706-748`);
  the schema allows all of them:
  - a **second tenant's member filed under the seeded tenant's dimension** — only
    the member's tenant is wrong;
  - a **seeded-tenant member filed under the second tenant's dimension** — only the
    dimension's tenant is wrong;
  - a seeded-tenant member of **another of its dimensions** than the one named —
    only the dimension match is wrong.

  Remove each predicate in turn and watch its own case go red:
  `M4B_RED_INTERN_MEMBERSHIP` × 3. Restore.
- [ ] **Step 8 — the concurrent fixture**, with the barrier above. Holder: intern the
  pairs, signal, wait. Contender: intern the same pairs. Correct interning waits
  inside `INSERT … ON CONFLICT` on the holder's uncommitted `dim_tuple` row and then
  finds it; a select-then-insert has already read nothing, waits at its insert, and
  gets a unique violation when the holder commits. Assert both return the same
  `tuple_id`, exactly one `dim_tuple` row and exactly `arity` member rows. Swap in a
  select-then-insert and watch it go red **with the contender's wait observed**:
  `M4B_RED_CONCURRENT_INTERN`. Restore.
- [ ] **Step 9 — commit.**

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
  `REGISTRATION_ROW_INCOMPLETE`; a row missing only the owner refused (an eighth
  row in the existing `it.each`).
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
  `apps/web/src/i18n.ts` — `OBJECTIVE_REGISTER_KEY_CONFLICT`: the failure-code
  list, the status and message key, and **both** Vietnamese keys (the one keyed by
  code and the one keyed by message key — `OBJECTIVE_CODE_DUPLICATE` is the
  precedent in all four places)
- Test: a new integration test

**Resolve every member through its own dimension and its own tenant.** A level code
in the **level's** dimension, the measure in `objective_measure`, the objective code
in `objective` — each for the submission's tenant.

- [ ] **Step 1 — the fixture, with decoys that can actually be seen.**
  - **the wrong-dimension decoy**: a code `SHARED` that is a member of **both**
    `objective_level_1` and `objective_level_2`, placed in **both** columns of
    **one** row. Assert the two `value_member`s **differ**, and that each belongs to
    its own dimension. One occurrence can be resolved correctly by luck; two in one
    row cannot.
  - **the first, a middle and the last band row filled** — sheet rows **2**, **51**
    and **101** (address rows 1, 50 and 100) — and the rows between them blank. The
    last band row is **101**, not 100: the band is anchored at `B2`
    (`publish-objective-register.ts:66`).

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
     member, named by its code;
  6. two units registering the same `(code, measure)` → two records, **one**
     `dim_tuple` row.
- [ ] **Step 2 — run, watch it fail. Step 3 — implement**, batched. **Step 4 — watch
  it pass**, then drop the dimension from the member lookup and watch the `SHARED`
  row go red: `M4B_RED_WRONG_DIMENSION`. Restore.
- [ ] **Step 5 — the statement budget, as a gate.** Drive the projection method
  directly, inside a transaction opened from a database handle carrying a counting
  plugin — the shape of `binding.repository.integration.test.ts:679-705` — so the
  count is that method's statements and nothing else's. Two legs, each on a scope of
  its own: **1 row**, and **100 rows with 100 distinct objective codes** (so 100 new
  `objective` members, 100 new tuples and 100 records — the worst case for every
  insert), every row one the submit validator would accept. The counts must be
  **non-zero** — a zero means the counter is not on the connection the projection
  used — **equal**, and **at most 12**. A count that grows with the rows is a query
  per row, and a hundred-row register is a hundred round trips inside an approval.
- [ ] **Step 6 — the tenant decoys: a row this tenant lacks and another tenant
  has.** A second tenant holding the same codes under its own dimensions is **not**
  one: a lookup that keeps `dimension_id` and drops `tenant_id` still finds only this
  tenant's row, and a lookup by code without the tenant finds this tenant's row first
  by physical order. Each case in its own test database (`createTestDatabase()`
  makes a fresh one per call) or restored in a `finally`. **Each red needs two
  removals**, because Task 3's interner refuses these rows on its own — that is the
  design, not redundancy to trim: the interner guards every later caller (M5, the
  migration round), the projection's reads guard this one. Remove both, watch the
  red, then remove each alone and report which layer caught it.
  - **the dimension**: rename the seeded tenant's `objective` dimension and give a
    second tenant a dimension coded `objective`. Approve a filled register → refused,
    and every exact-row snapshot unchanged. Red: the tenant dropped from the lookup
    that finds the dimension **and** the dimension-tenant predicate dropped from the
    interner — `M4B_RED_WRONG_TENANT_DIMENSION`. Every dimension the projection finds
    by code gets this decoy; say in a Ruling which those are (the measure's may come
    through the `OBJ_MEASURE` indicator instead).
  - **the member**: as a second tenant, insert a `dimension_member` under the seeded
    tenant's `objective` dimension, with a code a register row uses. The schema
    allows it, and `UNIQUE (dimension_id, code)` then stops the seeded tenant creating
    its own. Approve → refused, snapshots unchanged, and nothing references the
    planted member. Red: the tenant dropped from the objective member read-back
    **and** the member-tenant predicate dropped from the interner —
    `M4B_RED_WRONG_TENANT_MEMBER`.
  - **Why the level and measure members get no decoy of their own:** the submit
    validator has already found each code under the tenant
    (`findKnownMemberValues`, `binding.repository.ts:238-266`), and
    `UNIQUE (dimension_id, code)` leaves one row per code in a dimension, so a lookup
    without the tenant returns the same row. Keep the predicate anyway — rule #2 —
    and say in the report that no fixture can see it.
- [ ] **Step 7 — the non-events, the append and the refusal.** Each asserts **exact
  rows** in `record`, `record_value`, `dim_tuple`, `dim_tuple_member` and
  `dimension_member` before and after — not counts. A second register for one unit
  and year: a second published version of the register template issued for the same
  year is a real path (see D71-A); inserting the submission directly is a fixture
  shortcut — either, with a Ruling.
  - a non-final route (seed one for the fixture's template version) — nothing
    written;
  - a `CONSOLIDATED` register — nothing written, nothing raised; through a real
    approval if the consolidation path allows it in the fixture, otherwise at the
    projection method with a `CONSOLIDATED` submission — Ruling;
  - **append**: a second register holding **an existing code with a new measure**
    and **a new code with an existing measure** → both appended, and the first
    register's rows untouched. A conflict keyed on the code alone refuses the first;
    one keyed on the measure alone refuses the second;
  - **conflict**: a second register holding **two** pairs that already exist and one
    new pair → `OBJECTIVE_REGISTER_KEY_CONFLICT`, whose params name **exactly** the
    two, in a deterministic order, and nothing written — not the new pair, not its
    `objective` member.

  Key the conflict on the code alone, then on the measure alone, and watch the
  append case go red each time: `M4B_RED_KEY_IDENTITY` × 2. Restore.
- [ ] **Step 8 — the concurrent conflict**, with the barrier above, at the repository
  method: two databases, two transactions, one unit and year. Holder: project
  register 1, signal, wait. Contender: project register 2.
  - **one overlapping pair** (and one new pair each side): the contender must be
    **seen waiting**, then refused by name, naming the overlapping pair, writing
    nothing — **never** a unique violation, never a 500. Without the lock the
    contender reads before the holder commits, then waits at — or collides with —
    the holder's rows.
  - **disjoint pairs**: both succeed. Here release the holder once the contender is
    waiting **or has finished** — a design that serialises differently need not
    wait, but it must not refuse.

  Remove the lock and watch the overlap case go red **with the contender's wait
  observed**: `M4B_RED_CONCURRENT_CONFLICT`. Restore.
- [ ] **Step 9 — rollback, proved to be after the writes.** Wrap the transaction
  repository so `insertApproval` first reads the scope's business keys **through the
  transaction it wraps** — for example the key read the conflict check uses, if that
  is its own method — and throws the injected error only if every key the register
  should have written is there; otherwise it throws `projection had not run before
  insertApproval`. Snapshot the exact rows of all five tables, plus the submission's
  state and its facts, before the call; approve; assert **the injected** error, then
  every snapshot unchanged. Two ways to be wrong, two reds:
  - move the projection out of the transaction → its rows survive:
    `M4B_RED_ROLLBACK`;
  - move it after `insertApproval` → the wrapper finds nothing and the error is the
    other one: `M4B_RED_ROLLBACK_ORDER`.

  Restore.
- [ ] **Step 10 — commit.**

### Task 6 — a register cannot be revised

**Files:** `apps/api/src/submission/commit.service.ts` (`revise`, `:1370-1404`) ·
`apps/api/src/http/api-errors.ts` · `packages/shared/src/submission.ts` ·
`apps/web/src/i18n.ts` — `OBJECTIVE_REGISTER_REVISION_UNSUPPORTED`, 409, in the same
four places · a test

- [ ] **Step 1 — the test first.** Approve a unit's register (final, so it has
  projected). As `PARENT_APPROVER`, `revise` it with a comment →
  `OBJECTIVE_REGISTER_REVISION_UNSUPPORTED`. Assert: the submission is still
  `APPROVED` and `is_current`; no submission has `supersedes_id` equal to it; no new
  `submission_event`; the five tables' exact rows unchanged. Watch it fail — today
  the revision opens.
- [ ] **Step 2 — implement.** Inside the transaction, **before**
  `createApprovedSubmissionVersion` (`:1391-1392`): read the submission
  (`getSubmission`) and its bindings (`bindingRepository.getBindings`, which carries
  each binding's `indicatorCode`), and refuse when any is on a registration
  indicator — the same predicate as the projection. The comment and role checks
  above it stay first.
- [ ] **Step 3 — watch it pass**; the existing cash-flow revision tests
  (`f57.new-version.integration.test.ts`) stay green — they are the control that the
  refusal belongs to registers only. Remove the refusal and watch Step 1 go red:
  `M4B_RED_REVISION`. Restore.
- [ ] **Step 4 — render the message with real params and paste it. Step 5 —
  commit.**

### Task 7 — the runtime credential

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
- Hiding the revision button for a register — the server's refusal and its message
  are this round.
- `REGISTRATION_ROW_INCOMPLETE`'s `missing` parameter still names indicator codes
  (`OBJ_OWNER` will now appear in it). A known defect, reported, not this round's.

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
- Concurrent fixtures open their extra connections **with `@tide/db`'s
  `createDatabase()`**, never a raw `pg` Pool (`apps/api/AGENTS.md`), and destroy
  them in the test's cleanup.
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
**api 83 files / 420 tests**; **web 21 files / 130 tests**. `7a8aacb` and `4be33c6`
add or remove no test. A number below a baseline is a deleted test, not a passing
round.

This round changes two things on screen: the register's ninth column, and what a
parent approver sees on asking to revise an approved register. `UAT.md` is not
yours to edit — say in the report what a tester now sees.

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
M4B_STATEMENTS_1_ROW=<n>                  # non-zero; must equal the next line
M4B_STATEMENTS_100_ROWS=<n>               # 100 distinct codes; equal to the line above, and <= 12
M4B_RED_FIELD_PAIRING=<paste>             # Task 1
M4B_RED_STALE_FILE=<paste both>           # Task 2 Step 1 — workbook id, then authored id, left at -v1
M4B_RED_HEADINGS=<paste>                  # Task 2 Step 4
M4B_RED_SIGNATURE_CANON=<paste>           # Task 3 Step 5
M4B_RED_INTERN_MEMBERSHIP=<paste all three> # Task 3 Step 7
M4B_RED_CONCURRENT_INTERN=<paste>         # Task 3 Step 8 — with the contender's wait observed
M4B_RED_WRONG_DIMENSION=<paste>           # Task 5 Step 4
M4B_RED_WRONG_TENANT_DIMENSION=<paste>    # Task 5 Step 6
M4B_RED_WRONG_TENANT_MEMBER=<paste>       # Task 5 Step 6 — and which layer caught each single removal
M4B_RED_KEY_IDENTITY=<paste both>         # Task 5 Step 7 — code alone, then measure alone
M4B_RED_CONCURRENT_CONFLICT=<paste>       # Task 5 Step 8 — with the contender's wait observed
M4B_RED_ROLLBACK=<paste>                  # Task 5 Step 9 — projection outside the transaction
M4B_RED_ROLLBACK_ORDER=<paste>            # Task 5 Step 9 — projection after insertApproval
M4B_RED_REVISION=<paste>                  # Task 6
M4B_RED_GRANT=<paste all five>            # Task 7
M4B_I18N_RENDERED=<every changed and new Vietnamese message, rendered with real params>
M4B_UNPUSHED=<git rev-list --count origin/main..HEAD>
```

Report what changed, which rule IDs it relies on, every `Ruling`, and **what you
could not do**. Never report success for work that is partly done.
