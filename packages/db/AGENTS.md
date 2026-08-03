# packages/db

Adds to `/AGENTS.md`. Never overrides it.

Schema, migrations, and the Kysely connection. **Danger zone — reviewed line by
line.** A mistake here does not surface until there is real data from 18 units,
and then it is a migration against signed financial records.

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
