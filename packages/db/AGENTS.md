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

## Rules that outlive any single table

- `fact_value` is **append-only** with `valid_from`/`valid_to`, partitioned by
  fiscal year. **Never `UPDATE`, never `DELETE`** (D4, R6). A correction is a
  new row.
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
  the point; a promise is not a control.
- Business dimensions live in `dimension` + `dimension_member` (D1).
  `entity`, `period`, `indicator`, `scenario`, `currency` keep their own tables.
- The org tree is versioned — `hierarchy_version` + `entity_edge` with
  `ownership_pct`. **Never a `parent_id` column on `entity`** (D2).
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
