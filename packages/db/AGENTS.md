# packages/db

Adds to `/AGENTS.md`. Never overrides it.

Schema, migrations, and the Kysely connection. **Danger zone — reviewed line by
line.** A mistake here does not surface until there is real data from 18 units,
and then it is a migration against signed financial records.

**`ERD.md` in this directory is the table-level design.** It is `PROPOSED` until
its status line says otherwise, and while it says `PROPOSED` no migration may be
written from it. It also carries three open questions whose answers change the
schema — read them before touching anything here.

## Migrations

- Hand-written SQL in `migrations/`, numbered `NNNN_name.sql`, each with an
  `-- up` and a `-- down` section. Never generated from a schema, never edited
  after it has been applied anywhere — write a new one.
- **No ORM** (D39). Kysely only: typed builder, SQL stays visible.
- Every migration must be reviewed as SQL by a human. If a change is too large
  to read, it is too large to apply.
- The `-- down` section is executed, not decoration: `pnpm -F @tide/db test`
  rolls every migration back and re-applies it. Write it as carefully as the
  `-- up`.
- `0008` owns the **role** and the baseline grants. A table created later
  carries its own grant **in the migration that creates it** — `0009` does this
  for `consolidation_input`, `0014` for `app_user`. The rule used to say all
  grants live in `0008`; that was never true after `0008` was applied, because
  editing an applied migration is rewriting history, and an agent stopped on
  the contradiction rather than guess. **A new table with no grant line is an
  unfinished migration.**
- The reason the old rule existed — scattered grants get granted twice and
  revoked once — is real, and the answer is a check rather than a prohibition:
  every table must be granted to `tide_app` or named in the exclusion list, and
  a test asserts it. The exclusions today are the `fact_value` partitions,
  which are deliberately reachable only through the parent, and
  `schema_migrations`, which the app role must never touch.
- **`tide_app` is only worth anything if the application is actually a member of
  it.** `tide_app` is `NOLOGIN`; the running API connects as a separate login
  role that holds it, while migrations keep the schema owner. Until S2
  (2026-08-19) both were the owner, who bypasses every `REVOKE`, so the grants
  in `0008` were decorative in every deployed environment while the tests proved
  them under a hand-written `SET ROLE`. `deploy/delivery-test.sh` now asserts
  `current_user` and the refused writes on every run; `deploy/database-roles.md`
  says what a DBA has to provision. **A grant added to make something work at
  runtime is a finding, not a fix** — if the application appears to need
  `UPDATE` or `DELETE` on `fact_value` or `audit_log`, something is reaching the
  database from the wrong place.

## Running the tests

They need a real PostgreSQL, because constraints, grants and the audit trigger
only exist once a server has accepted them.

```bash
docker compose up -d postgres
pnpm -F @tide/db test          # creates and drops its own `tide_test` database
```

The suite never writes to the development database. CI runs it against a
`postgres:17-alpine` service on every push.

## Rules that outlive any single table

- `fact_value` is **INSERT-only**, partitioned by fiscal year (D4, D45, R6).
  **Never `UPDATE`, never `DELETE`** — and there is no `valid_to` to close,
  because closing one would itself be an `UPDATE`. The live row for a
  coordinate is the newest `valid_from`, derived in the `fact_current` view.
  `UPDATE` and `DELETE` are revoked from the application role in the migration.
- A component's identity is **`(coordinate, source_type, component_key)`**.
  Correcting one means inserting a new row with the same `component_key`;
  several adjustments coexist because each carries its own. Without this rule
  "INSERT-only" and "a value is the sum of its components" contradict each
  other on the first row of data.
- The fact's open dimensional coordinate is an **interned tuple**:
  `dim_tuple_id` → `dim_tuple` + `dim_tuple_member`, with a real foreign key to
  `dimension_member` (D43). Never `JSONB`, never one FK column per dimension.
  Phase 1 writes the empty tuple (`arity = 0`) on every fact.
- The **opening cash balance is a fact at `DAY` grain** — `CASH_OPENING`,
  `agg_method = LAST`, arriving through `ingest_batch` (D44, D35). Not a
  record collection.
- `period` **has** `parent_period_id`; `entity` **must not** have `parent_id`
  (D44, D2). The two trees look alike and are not: an org tree changes over
  time and is versioned, a day belongs to its month permanently. Do not
  "harmonise" them.
- **A cell's value is the sum of its components**, not a single number:
  `DERIVED` + `INPUT` + `ADJUSTMENT` + `ROLLUP` (D5). Never overwrite a
  component. An adjustment carries a reason and an accountable person — the
  approver has to be able to see where a difference came from without ringing
  the unit up.
- **Consolidated figures freeze on approval** — snapshot as
  `source_type=ROLLUP` (D6). A signed report must not change its numbers
  because a subsidiary resubmitted afterwards.
- **Pin the source data version at submission** (`derivation_snapshot`, D7).
  Detail records edited later must not silently restate an approved report.
- An indicator with a `parent_id` is **computed by the system**; a template may
  only READ it (D9). One source of truth per number — this is what resolves the
  conflict between an indicator tree and template formulas.
- `cell_binding` carries `period_offset` and `entity_scope` (D10). Data anchors
  to an **indicator**, never to a cell coordinate. The pilot workbook puts the
  opening-balance row at ten different addresses across eight sheets; binding
  to coordinates would break on the first form change.
- `working_calendar` is a **table**, not constants in code (D30) — holidays,
  Tết and office hours change annually and SLA arithmetic depends on them.
- An unexplained coefficient inherited from a legacy workbook is stored as a
  **visible adjustment component** with provenance marked unknown, never folded
  into a number (D38).
- **`tenant_id` on every table**, enforced in one data-access layer (D11).
  Not RLS yet — but never write a query that could not later be constrained by
  it.
- `audit_log` is hash-chained, and `UPDATE`/`DELETE` are revoked from the
  application role in a migration (D13). Proving immutability technically is
  the point; a promise is not a control — and until 2026-09-06 the chain could
  not actually be proved, in two independent ways:
  - **The preimage must not depend on the writing session.** `0007` hashed
    `NEW.at::text`, which renders through `DateStyle` and `TimeZone`, and
    nothing anywhere pins either; `0028` renders through
    `to_char(at AT TIME ZONE 'UTC', ...)`. Rows written before it do not
    reproduce and their links still verify. **Never put a
    session-dependent expression in a hash preimage.**
  - **Verify by the links, never by `seq`.** `seq` is `BIGSERIAL`, and
    switching it to `GENERATED ALWAYS AS IDENTITY` would *not* close that:
    PostgreSQL allows `OVERRIDING SYSTEM VALUE` to anyone who may insert. The
    chain is a linked list — `packages/db/src/audit-chain.ts` walks it as one
    and reports forks, orphans, missing predecessors and any disagreement
    between link order and `seq`, which is itself the signal that a `seq` was
    written by hand.
  `audit_anchor` has still never held a row, and an anchor is worth nothing
  until it leaves this database — deferred with its conditions in the todo.
- **D7 pins identifiers, so rule #6 needs more than D7.** `tv_id` and
  `fact_watermark` say *which* template version and *which* moment; neither
  says what those resolved to, and every table the resolver walks in between
  carries CRUD for `tide_app`. Two controls stand on that, and a change to
  either is Ask first:
  - `cell_binding` and `platform_call` are **immutable once their
    `template_version` leaves `DRAFT`**, and `consolidation_input` is immutable
    once its consolidated `submission` is `APPROVED` — triggers, not grants,
    because both rules are conditional on another table's row (`0026`). A
    blanket `REVOKE` on `consolidation_input` breaks the product:
    `refreshConsolidationInputs` deletes and re-inserts the whole pin set, and
    it is the only way that set is ever built.
    **Both of `0026`'s triggers check one direction only, and that is an open
    defect — `D7-GAP-2`.** Their `ELSE` branch carries INSERT *and* UPDATE and
    reads `NEW`, so they see where a row is going and never where it came from:
    `UPDATE cell_binding SET tv_id = '<a DRAFT tv>'` lifts a binding out of a
    published version's set, and the same shape lifts a D6 pin out of an
    approved consolidation. Neither is refused. `0027` below gets this right
    with a `UNION ALL` of `OLD` and `NEW` — **copy that block, do not invent a
    third shape** — and no probe in the delivery test or the suite drives an
    UPDATE that changes those two columns. Reported, not fixed, on 2026-09-07:
    this file is a danger zone and the founder decides. `rendered_hash` below
    detects the result overnight, which is why this is late, not blind.
  - **`submission_cell_value` is writable only while its submission is DRAFT or
    RETURNED** (`0027`) — `isSubmissionCellEditable`, moved out of application
    code. The resolver reads the overlay whatever the state
    (`binding.service.ts:875`), so a swapped row after approval makes the
    approved form contradict the fact store, and a swapped row *before* it
    becomes a signed `fact_value` — permanent, and undetectable, because the
    render hash has no baseline until the poisoned approval has happened.
  - `approval.rendered_hash` records every cell the approved workbook rendered
    (`0025`), and `RenderDriftService` recomputes it at the pinned watermark.
    **It enumerates no table, verb or grant**, which is the whole point: the
    controls above close the paths we can name, and this one is what catches
    the next one. Never make the drift record depend on a list. It runs
    nightly and says the result out loud; verifying and staying silent is the
    same as not verifying.
  - **`valid_from` is not constrained at the database, and that is a measured
    decision, not an omission.** A trigger refusing any insert dated at or
    behind an approved watermark in the same tenant and scenario turns twenty
    existing fixtures red, starting with the seed — that predicate cannot tell
    the product's own history loading and corrections from the attack, and one
    that could would have to resolve `period_offset`, `entity_scope` and the
    org tree on every fact insert. The product route is closed in the
    opening-balance loader instead; the rest is detection. Do not re-open this
    without new evidence.
- Business dimensions live in `dimension` + `dimension_member` (D1).
  `entity`, `period`, `indicator`, `scenario`, `currency` keep their own tables.
- The org tree is versioned — `hierarchy_version` + `entity_edge` with
  `ownership_pct`. **Never a `parent_id` column on `entity`** (D2).
- **Cash-flow consolidation is `FULL` regardless of `ownership_pct`** — founder,
  from PTSC, 2026-09-01. A 51%-owned unit contributes **100%** of its cash flow
  to the parent. So `ownership_pct` is **not** a multiplier anywhere in the
  roll-up, and the unweighted `SUM` in the resolver is correct rather than
  provisional. The column is a true fact about the org, kept for reporting that
  does not exist yet; it is not a consolidation input, whatever
  `founder docs/BRIEF-ADM1.md` said when the Administration screen was built.
  `entity_edge.method` still permits `PROPORTIONAL` and `EQUITY` and **nothing
  implements them**, which is the live hazard: set a unit to `PROPORTIONAL` and
  it consolidates at 100% in silence. The refusal belongs at issuance.
- `indicator.agg_method` is **NOT NULL** (D3). Missing it makes every time
  roll-up silently wrong, which is worse than a crash.
- Facts store **native currency** plus the code. **Never store a converted
  value** (D24) — rates change and history must remain recomputable.
- **An FX rate is dimensional**: `(from_ccy, to_ccy, period, rate_scenario)`
  (D25). `rate_scenario` is what lets a plan be run under more than one rate
  assumption; a single rate per period cannot express that.
- **A Data Platform code is a mapping attribute, never a foreign key** (D34).
  When they merge two units or renumber a catalogue, every historical fact
  keyed on their code loses its reference.
- **Holidays and working hours are rows, never constants** (D30).
- `period` supports **DAY** grain (D15): the pilot's opening balance comes from
  a per-day source.
- A fact carries an **open dimensional coordinate**. Adding a dimension in
  Phase 2 must be inserting `dimension_member` rows, not migrating
  `fact_value` (D37).
- Projects and departments are **dimensions, never rows in `entity`** (D37).

## Ask first

Any new table or column. Any change to `audit_log` or its hash chain. Any
partitioning or indexing change on `fact_value`. The ERD is approved before it
is implemented — if what you need is not in it, stop and ask.
