# BRIEF-M4b — an approved register becomes rows in the `objective` collection

**Version 1.** Packages: `packages/db` (seed **and** a new exported function —
**danger zone**), `apps/api/src/data/` (**danger zone**),
`apps/api/src/submission/` (the approve path — freeze-on-approve, D6, **danger
zone**), `packages/shared`, `apps/web` (one message).

Rules that bind: rule **#2** (`tenant_id` on every table), rule **#6** (approved
data is immutable), **D43** (the tuple is an *interned identity*), *"a fixture
that cannot tell the right answer from the wrong one is not a fixture"*, *"is
the decoy distinguishable?"*, *"find the second copy before you write it"*, and
**"an instrument must own the work it measures"**.

**This is the highest-risk round in the workstream.** It is the first product
code path that writes a `record`, a `record_value`, a non-empty `dim_tuple`, a
`dim_tuple_member`, or a `dimension_member`. Every one of those has, until now,
been written only by migrations, the seed, and test fixtures. Every task below
gets a line-by-line founder review.

## Revision

**v1**, written against `8311192` on local `main`. **Run
`git rev-list --count origin/main..HEAD` yourself** and report it — it was
**13** when measured, and the commit carrying this brief makes it 14.

Design this round implements: `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`
§1.1, §1.2 and §4.1. Read §1.1 in full first; it says why the objective and the
measure sit in the tuple and not in a field.

## A contradiction in the spec, which M4 shipped — Task 3 corrects it

The spec disagrees with itself about duplicate codes, and I wrote both halves:

- §0, line 21: *"Một mã mục tiêu mang nhiều chỉ số — **Có**"* — the founder's
  decision that one objective code may carry several measures;
- §1.1, line 62: `business_key = '<mã mục tiêu>:<mã chỉ số>'` — a key built for
  exactly that;
- §8.1, lines 464-476: the migration rule registers **N measures under one code**
  when a code is "genuinely multi-measure";
- **§4.2, line 303: *"Mã trùng trong cùng hồ sơ → `OBJECTIVE_CODE_DUPLICATE`,
  422"*** — which refuses the same code twice in one register.

`BRIEF-M4` copied §4.2, and `assertObjectiveRegisterValues`
(`apps/api/src/submission/commit.service.ts:320`) now refuses any register in
which one objective carries two measures — the case the founder said yes to, and
the case the historical migration depends on. **The uniqueness is on the pair,
not the code.** Task 3 makes it so. The founder's decision in §0 wins over the
line in §4.2; the spec is corrected in the same commit as this brief.

## Decisions already taken — implement these, do not re-open them

**Only a final approval projects.** The projection sits in the `route.isFinal`
branch of `approve` (`commit.service.ts:1266` returns early for a non-final step),
inside the same transaction as `transaction.insertFacts(facts)` at `:1333`. If the
projection throws, the approval rolls back with it — the state stays where it
was, and no fact, no record, no tuple survives.

**A `CONSOLIDATED` register projects nothing, and says nothing.** Issuance adds
one unconditionally (`M4_ISSUED_KINDS = 4 UNIT + 1 CONSOLIDATED`). A register is
one unit's own list; there is nothing to roll up. Skip on
`submission.kind === 'CONSOLIDATED'`, before any read.

**One record per filled row. A blank row writes nothing.** "Filled" means exactly
what the submit validator accepted — see Task 3, which makes the two share one
reader.

**The record's shape.** `record.entity_id` = the submission's entity,
`period_id` = the submission's period (YEAR grain), `created_by` = the approving
actor, `ingest_batch_id` = `NULL` (nullable, `0004_record_store.sql`; D33/D35 make
`ingest_batch` the door for files and Data Platform syncs, and a projection from
an approved submission is neither). `business_key` =
`'<objective code>:<measure code>'`. `dim_tuple_id` = the interned tuple
`{objective, objective_measure}`, arity 2.

**Seven fields, not eight.** §1.1 lists `owner_department`. It is not created:
the owner is `record.entity_id`, and a second copy of it in a text field is a copy
that can disagree with the first. The measure is **not** a field either — it is in
the tuple, and §1.1 explicitly defers a parallel `MEMBER` field until `AGG` is
used over this collection.

| `collection_field.code` | `data_type` | from column | into |
|---|---|---|---|
| `objective_code` | `TEXT` | `OBJ_CODE` | `value_text` |
| `level_1` | `MEMBER` → `objective_level_1` | `OBJ_LEVEL_1` | `value_member` |
| `level_2` | `MEMBER` → `objective_level_2` | `OBJ_LEVEL_2` | `value_member` |
| `level_3` | `MEMBER` → `objective_level_3` | `OBJ_LEVEL_3` | `value_member` |
| `tct_objective_link` | `TEXT` | `OBJ_TCT_LINK` | `value_text`, or no row when blank |
| `detail` | `TEXT` | `OBJ_DETAIL` | `value_text` |
| `target_text` | `TEXT` | `OBJ_TARGET` | `value_text` |

**The objective code becomes a member of a new `objective` dimension, created at
approval, insert-if-absent.** `dimension_member` is unique on
`(dimension_id, code)` (`0002_master_data.sql:176`), so the same code registered
again next year reuses the member — the spec says this is intended: *"Mã lặp lại
qua các năm không sao"*, because `record.period_id` and `fact_value.period_id`
already tell the years apart. The measure is **not** created: it must already be a
member of `objective_measure`, which M1b's validator enforced at submit.

**The tuple signature format — fixed here, once, forever.** D43 fixes the content:
*"`dim_tuple.signature` cần hàm sinh tất định (cặp `dimension_id:member_id` đã sắp
xếp) kèm unique index, nếu không sẽ có hai bộ trùng nội dung khác id."* The unique
index exists (`0002_master_data.sql:198`). **The generator has never been
written** — every tuple in every environment is the empty one, whose signature is
`''`. This round writes it, and its syntax is:

```
<dimension_id>:<member_id>|<dimension_id>:<member_id>
```

- UUIDs **lower-cased**; pairs **sorted by `dimension_id`** as strings; joined with
  `|`; no trailing separator; `arity` = the number of pairs.
- An empty set is `''` with `arity = 0` — which is what the seed already wrote and
  what `CHECK ((arity = 0) = (signature = ''))` requires.
- `:` and `|` cannot occur in a UUID, so no escaping is needed and none may be
  added.

**This is the one place in this repository where a test that pins a literal is
the right test.** `AGENTS.md` calls a fixture that only an intentional decision
can break a change detector, and it usually is one. Here the literal **is** the
identity: change the separator and every tuple interned afterwards gets a new id
for an old coordinate, silently, forever. A change to this format must be
impossible without a data migration of every existing signature — so the test
that forces that decision to be made on purpose is the test we want.

**An entity that already has projected register rows for the period is
refused.** A revision of an approved register (`createApprovedSubmissionVersion`)
goes back through `approve`, and re-projecting its keys would violate
`record_business_key_uq` (`0030_record_business_key.sql`). Left alone that is a
PostgreSQL unique violation, an unmapped error, and an opaque 500 for the approver.
**Detect it before writing and refuse with `OBJECTIVE_REGISTER_ALREADY_PROJECTED`
(409)**, with no partial write. What a revision *should* do — replace the
projection, or append to it — is **a founder decision this round surfaces and does
not take**: replacing it deletes records that result forms issued from the old
register still point at by tuple, and that consequence belongs with M5 and M6 in
view.

## The work

### Task 1 — the collection, its fields, and the `objective` dimension — DANGER ZONE

**Files:** `packages/db/src/seed.ts` · `packages/db/test/seed.test.ts`

**Produces:** the `objective` dimension with **no** members; the `objective`
collection; its seven `collection_field` rows, the three `MEMBER` ones naming the
three level dimensions M4 seeded.

- [ ] **Step 1 — read the precedent**: M4's dimension and indicator inserts in
  `seedDemo`, and the ids it added to `SEED_IDS`. Add new ids in unused ranges and
  keep the file's no-duplicate property — `SEED_IDS` holds 202 UUIDs today and none
  repeats.
- [ ] **Step 2 — extend the seed test first**: the collection's exact field set as
  `(code, data_type, dimension code)` triples, compared with `toEqual`. **The
  pairing, not the presence** — three `MEMBER` fields all naming `objective_level_1`
  pass a presence check. And the `objective` dimension exists with **zero** members.
- [ ] **Step 3 — run, watch it fail. Step 4 — add the rows. Step 5 — run, watch it
  pass**, then point `level_2` at `objective_level_1` on purpose and confirm the
  assertion is what goes red. Record as `M4B_RED_FIELD_PAIRING`. Restore.
- [ ] **Step 6 — commit**, saying the file is a danger zone and the change is seed
  data.

### Task 2 — the tuple signature, and interning — DANGER ZONE (D43)

**Files:**
- Create: `packages/db/src/tuple-signature.ts`, exported from `@tide/db`
- Test: `packages/db/test/tuple-signature.test.ts`
- Modify: `apps/api/src/data/submission.repository.ts` — **danger zone** (interning)

**Produces:** `tupleSignature(pairs: readonly { dimensionId: string; memberId:
string }[]): { signature: string; arity: number }`, and a repository step that
returns the id of the tuple for a set of pairs — creating it and its
`dim_tuple_member` rows if absent, reusing it if present.

**One function, one home.** The generator in M5 and the migration round will both
need tuples. If a second copy of this function is ever written, two correct-looking
formats can coexist and the coordinate stops being an identity — so it lives in
`packages/db`, beside the schema whose unique index depends on it, and nothing else
may compute a signature.

- [ ] **Step 1 — the pinned literal**, first, before the function exists:

```ts
// The format IS the identity. Changing it re-ids every tuple interned afterwards
// for coordinates that already exist. Do not edit this literal without a data
// migration of every existing signature (D43).
expect(tupleSignature([
  { dimensionId: 'BBBBBBBB-0000-4000-8000-000000000002', memberId: 'DDDDDDDD-0000-4000-8000-000000000004' },
  { dimensionId: 'aaaaaaaa-0000-4000-8000-000000000001', memberId: 'cccccccc-0000-4000-8000-000000000003' },
])).toEqual({
  signature: 'aaaaaaaa-0000-4000-8000-000000000001:cccccccc-0000-4000-8000-000000000003'
    + '|bbbbbbbb-0000-4000-8000-000000000002:dddddddd-0000-4000-8000-000000000004',
  arity: 2,
});
```

  The input is deliberately **out of order and mixed case**: a function that forgets
  to sort, or to lower-case, fails it. Add: the empty set is `{ signature: '',
  arity: 0 }`; the same pairs in the other order give the same result; two pairs on
  the **same** dimension are refused (a tuple has one member per dimension —
  `dim_tuple_member`'s primary key is `(tuple_id, dimension_id)`).
- [ ] **Step 2 — run, watch it fail. Step 3 — implement. Step 4 — run, watch it
  pass.**
- [ ] **Step 5 — interning.** `INSERT … ON CONFLICT (tenant_id, signature) DO
  NOTHING`, then read the id, then the `dim_tuple_member` rows with `ON CONFLICT DO
  NOTHING` on their primary key. Two concurrent approvals interning one tuple must
  end with **one** `dim_tuple` row. Batched: one statement per table for all rows of
  a register, never one per row.
- [ ] **Step 6 — commit.**

### Task 3 — one reader for "a register row", and the corrected duplicate rule

**Files:** `apps/api/src/submission/commit.service.ts` (`:292-388`) ·
`apps/web/src/i18n.ts` · the M4 submit test

**Two corrections to M4's validator, and one extraction.**

1. **The duplicate rule is on `(code, measure)`, not on `code`.** Same code with two
   different measures — accepted. Same code and same measure twice — refused,
   `OBJECTIVE_CODE_DUPLICATE`, and the message names the measure as well as both
   cells. Keep the code; change the rule and the two messages.
2. **A row holding only a TCT link is incomplete.** Today a row is "populated" only
   when a *required* column is filled, and the TCT link is not required — so a unit
   that types a link and nothing else is accepted, and this round's projection would
   then drop that text in silence. A row is populated when **any** of the eight
   columns is filled.
3. **Extract the row reader.** `assertObjectiveRegisterValues` groups bindings into
   rows by `addressFor` and reads each cell through `calculatedValue`. The projection
   must read **the same rows**. Pull that grouping into one function both call.
   Two implementations of "what is a row" is how the validator accepts a row the
   projection then reads differently.

- [ ] **Step 1 — the failing cases**, through the real `patchDraftCells` → `submit`
  path the M4 test already uses: one code with two measures is **accepted**; the
  same code and measure twice is refused; a TCT-link-only row is refused
  `REGISTRATION_ROW_INCOMPLETE`. The blank-row control stays green throughout.
- [ ] **Step 2 — run, watch the two new refusals and the new acceptance fail.**
- [ ] **Step 3 — implement. Step 4 — run, watch them pass**, and the eleven existing
  M4 cases stay green.
- [ ] **Step 5 — render the changed Vietnamese messages with real params and paste
  them.**
- [ ] **Step 6 — commit.** The spec's §4.2 was corrected in the commit that carries
  this brief; `founder docs/` is not yours to edit.

### Task 4 — the projection — DANGER ZONE

**Files:**
- Modify: `apps/api/src/submission/types.ts` (`SubmissionTransactionRepository`)
- Modify: `apps/api/src/data/submission.repository.ts` — **danger zone**
- Modify: `apps/api/src/submission/commit.service.ts` — the final-approval branch
- Modify: `apps/api/src/http/api-errors.ts` · `packages/shared/src/submission.ts` ·
  `apps/web/src/i18n.ts` (the new 409 code, both keys)
- Test: a new integration test

**Consumes:** Tasks 1–3.
**Produces:** on the final approval of a `UNIT` register, one `record` per filled
row, its `record_value` rows, the `objective` members it needs, and the tuples.

**Resolve every member through its own dimension.** A level code is looked up in the
**level's** dimension, the measure in `objective_measure`, the objective code in
`objective`. This is the third round in a row where "the right code in the wrong
dimension" is the defect to fear — M1c shipped it and M4 would have.

- [ ] **Step 1 — write the fixture, and make its decoy real.** M4's seed prefixes
  every member code by dimension (`L1_ALPHA`, `L2_ALPHA`, …), so a lookup that
  **ignores the dimension** still finds the right member by code alone and passes
  everything. **Add, in the fixture, one code that exists in two level dimensions**
  and use it in a row. A dimension-blind lookup then resolves it to the wrong
  `member_id`, and only a fixture that can see that is a fixture.

  Assert, for a register with three filled rows and ninety-seven blank ones:
  1. **exactly three** `record` rows for the entity and period — not one, not 100;
  2. each record's `business_key`, `entity_id`, `period_id`, `created_by`, and a
     non-empty tuple of arity 2;
  3. each `record_value` against the table above — **`level_1/2/3` compared as
     `member_id`s with the dimension they belong to**, not as codes;
  4. **one objective code with two measures → two records, two different tuples,
     and one shared `objective` member**;
  5. **two units registering the same `(code, measure)` → two records and one shared
     `dim_tuple` row.** This is D43's identity property and the reason this whole
     design exists: count the `dim_tuple` rows, and a duplicate is a red.
- [ ] **Step 2 — run, watch it fail.**
- [ ] **Step 3 — implement**, batched: the member inserts, the tuple interning, the
  records and the values in a bounded number of statements for the whole register,
  never one round trip per row. **Report the number of SQL statements a
  100-row projection issues**; a number that grows with the row count is a finding.
- [ ] **Step 4 — run, watch it pass.**
- [ ] **Step 5 — the four refusals and non-events, each its own case:**
  - a non-final route writes **no** record (seed a non-final route for the fixture's
    template version);
  - a `CONSOLIDATED` register writes no record and raises nothing;
  - approving a register when the entity already has projected rows for the period
    → `OBJECTIVE_REGISTER_ALREADY_PROJECTED`, and **the record count is unchanged**;
  - **rollback**: delete the measure member between submit and approve — the
    vocabulary changed under a submitted register — and approve. The approval must
    fail, and afterwards the submission's state, its facts, its records, its tuples
    and the `objective` members must all be **exactly as before the call**. Count
    each; do not assert on the error alone. A projection that half-writes and then
    throws is the defect this case exists for.
- [ ] **Step 6 — commit.**

### Task 5 — the runtime credential

**Files:** `packages/db/test/schema.test.ts`

The application connects as a member of `tide_app` (`0008_roles_and_grants.sql`),
and until S2 a whole class of defect shipped because tests ran as the owner, who
bypasses every grant. `0008` does grant `INSERT` on all five tables this round
writes — `record`, `record_value`, `dim_tuple`, `dim_tuple_member`,
`dimension_member` — and the application-role guard asserts `SELECT` on every
table, **not `INSERT`** (`packages/db/test/schema.test.ts:234-238`). So a later migration that tightened any of those five
would leave every test green and the approval broken in production.

- [ ] **Step 1** — assert `has_table_privilege('tide_app', <table>, 'INSERT')` for
  each of the five, as one test over the list.
- [ ] **Step 2** — revoke one inside the test's own transaction and confirm the
  assertion is what goes red. Record as `M4B_RED_GRANT`. Restore.
- [ ] **Step 3 — commit.**

## Out of scope — do not touch

- Any migration. The schema this round needs exists; if you find you need a column
  — a source-submission id on `record`, say — **stop and ask**. Provenance is a
  known gap: a record names its approver in `created_by` and nothing names its
  submission.
- What a revision does to an existing projection (see Decisions).
- The result template, the generator, the report.
- `issuance.repository.ts` and the issuance contract.
- `audit_log`, `insertApprovalAudit`, the hash chain (D13).
- `packages/grid/`, `packages/calc-engine/`.
- Weakening `record_business_key_uq`, or catching its violation instead of
  detecting the conflict first.

## Ask first — stop and say so

- Any change to the signature format after Task 2's literal is committed.
- A second implementation of the signature anywhere.
- Deleting or updating an existing `record`, `record_value`, `dim_tuple` or
  `dimension_member` row.
- Any new column or table.
- Projecting from anywhere but the final-approval branch.

For everything else: **rule, do not stall.** Write
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

## Machine state

- **5432 is held by an unrelated container (`ptsc-postgres`). Do not stop it.**
  `POSTGRES_HOST_PORT=15432 docker compose up -d postgres`, and export
  `DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:15432/tide` in every
  shell that runs a suite. **Without it the tests connect to 5432 — another
  project's server.**
- Nothing in this round is on screen except one error message; you need no
  browser and no `demo-up.sh`.
- Node: `eval "$(fnm env)" && fnm use 22.18.0` in every shell. `node -v` must print
  `v22.18.0`.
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

Baselines on `8311192`, measured on this machine: **db 5 files / 105 tests**;
**api 83 files / 420 tests**; **web 21 files / 130 tests**. A number below a
baseline is a deleted test, not a passing round.

Do not commit to `main`, do not merge, do not push. Do not set
`TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Acceptance — fail closed

```
M4B_OUTCOME=<PASS|BLOCKED|FAIL>
M4B_TYPECHECK=<PASS|FAIL>
M4B_LINT=<PASS|FAIL>
M4B_DB_SUITE=<n files / n tests>        # baseline 5 / 105
M4B_API_SUITE=<n files / n tests>       # baseline 83 / 420
M4B_WEB_SUITE=<n files / n tests>       # baseline 21 / 130
M4B_MIGRATION_CHECK=<PASS|FAIL>         # 31 migrations; none new
M4B_SIGNATURE_LITERAL=<paste the pinned test>
M4B_STATEMENTS_PER_100_ROWS=<n>         # must not grow with the row count
M4B_RED_FIELD_PAIRING=<paste>           # Task 1 Step 5
M4B_RED_SIGNATURE_ORDER=<paste>         # Task 2 — the sort removed
M4B_RED_WRONG_DIMENSION=<paste>         # Task 4 — the dimension dropped from the member lookup
M4B_RED_SHARED_TUPLE=<paste>            # Task 4 — interning bypassed, a second dim_tuple row
M4B_RED_ROLLBACK=<paste>                # Task 4 — the projection moved outside the transaction
M4B_RED_GRANT=<paste>                   # Task 5
M4B_I18N_RENDERED=<the changed and new Vietnamese messages, rendered with real params>
M4B_UNPUSHED=<git rev-list --count origin/main..HEAD>
```

Report what changed, which rule IDs it relies on, every `Ruling`, and **what you
could not do**. Never report success for work that is partly done.
