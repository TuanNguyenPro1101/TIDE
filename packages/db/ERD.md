# TIDE — the 5-layer ERD

**Status: APPROVED — 2026-08-04, and implemented.** All three open questions
were answered as proposed and are now decisions **D43**, **D44** and **D45** in
`founder docs/ENGINEERING-DECISIONS.md`. Changing anything below is an
**Ask first** item, not a refactor.

**Amended 2026-09-10, founder-authorised.** Two rows changed for the objective
register — `record.business_key` and `indicator.value_type` gaining `'TEXT'`.
The business design is `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`, agreed
with the founder across four rounds on 2026-09-09; this file is the table-level
approval that `AGENTS.md`'s **Ask first** rule requires before a migration may be
written, and it is recorded here rather than assumed. `indicator.dimension_id`
and `value_type = 'MEMBER'` are **deliberately not approved yet**: nothing in the
repository can read a dimension's members into a form today, so approving the
column before the round that uses it would put an unusable shape in the schema.
A brief review found that gap; it did not find itself.

**Amended 2026-09-13, founder-authorised.** `cell_binding.period_grain` is an
optional selector for a period grain contained by the submission period. `NULL`
keeps D10's existing same-grain relative offset. A non-NULL value selects the
ordered descendants of that grain within the submission period; it cannot spill
into the next enclosing period. This is the table-level approval for M5a and is
recorded as D72 before migration `0032` is written.

**Amended 2026-09-15, founder-authorised (confirmed in writing 2026-09-19).**
`template_version_issuance_scope` binds a generated objective-result version to
the one entity and quarter it was generated for. The runtime role may only
`SELECT` and `INSERT`, and `0034` accepts the `INSERT` only while the version is
`DRAFT`. This is the table-level approval for M5b's migration `0033`; the
reasoning is D73. The founder approved it when the table was built; it is
recorded here only afterwards, later than `packages/db/AGENTS.md` asks.

The schema lives in `migrations/0002`–`0008`, one file per layer plus a grants
file. `test/schema.test.ts` verifies it against a real PostgreSQL — including
that the revocations actually refuse writes, which was confirmed by removing
them and watching the tests go red.

Visual version for review: published as an artifact (Vietnamese).
Rules that govern it: `packages/db/AGENTS.md`. Rationale: `founder docs/ENGINEERING-DECISIONS.md` §4.

37 tables. `tenant_id` on every one of them (rule #2, D11).

---

## The three questions, and how they were answered

All three were approved as proposed on 2026-08-04. The reasoning is kept here
rather than deleted, because the rejected alternatives are what stop a future
session re-proposing them.

### R-1 → D43 — the shape of the open dimensional coordinate (D37)

**Decided: an interned tuple.** `fact_value.dim_tuple_id` → `dim_tuple`, whose
members are rows in `dim_tuple_member` with a real foreign key to
`dimension_member`.

Rejected, with reasons:

| Alternative | Why not |
|---|---|
| `dim_key JSONB` on the fact | No foreign key. A mistyped dimension code lands in the fact store and nothing catches it — the same silent-zero failure class D42 was designed to prevent. Validating in the data-access layer is a promise; a foreign key is a control |
| One FK column per dimension | Every new dimension is a migration on the fact table. This is exactly what D37 forbids |

The decisive argument is not integrity, it is **identity**. Append-only means a
new row supersedes an older one at the same coordinate, so the coordinate has to
be comparable and indexable. An integer does that; a JSONB does it badly.

Second benefit: **Phase 1 uses the empty tuple** (`arity = 0`) for every fact.
The mechanism runs from the first commit instead of waiting for Phase 2. A path
nobody has walked is a path that does not work.

Cost, stated plainly: dimension-filtered reads carry one extra join, and
`dim_tuple.signature` needs a deterministic generator (sorted
`dimension_id:member_id` pairs) with a unique index, or two tuples with the same
content get two ids. In Phase 1 the cost is zero — every fact points at one row.

### R-2 → D44 — DAY grain, and where the daily cash balance lives (D15)

**Decided: facts at DAY grain.** Indicator `CASH_OPENING`, `agg_method = LAST`,
loaded through `ingest_batch` (D35), never a live link. The monthly form reads it
through `cell_binding.period_offset`.

Not the record store: a record collection is for business records with many
attributes that `AGG` aggregates. An opening balance is one number for one
indicator at one point in time — the definition of a fact.

**An asymmetry that must be written down or an agent will "fix" it:** `period`
*has* `parent_period_id`; `entity` *has no* `parent_id` (D2). The two trees look
alike and are not. An org tree changes over time, so it is versioned in
`hierarchy_version` + `entity_edge`. A day belongs to its month permanently.

Volume: 365 + 12 + 4 + 1 ≈ **382 rows per year per tenant**. Negligible. This is
also where `agg_method NOT NULL` (D3) earns its keep — summing a balance across
days is wrong, and without the column the error is silent.

**`CASH_OPENING` is `FIRST`, and D44 had it wrong (D53, migration `0013`).**
D44 reasoned from "you do not sum a balance" straight to `LAST`, and that step
does not follow: January's *opening* balance is the balance on **1 January**,
the first child day. `LAST` over a full month returns 31 January's opening
balance — roughly January's *closing* balance, wrong by an entire period, in
the direction nobody checks. The column was mandatory and the value in it was
wrong, which is the failure D3 exists to prevent walking in through the front
door.

**The seed now holds two daily balances, on different days, with different
values**, and a test asserts both. With one row `FIRST` and `LAST` agree, so
nothing could tell the right answer from the wrong one — a fixture that cannot
distinguish them is not a fixture.

Found in round 12, when the first monthly form tried to read a DAY-grain fact
and there was no time roll-up to read it with. **That roll-up still does not
exist** — it is its own round, and it is the danger zone `/AGENTS.md` names.

### R-3 → D45 — a contradiction in the rules: `valid_to` required an UPDATE

`packages/db/AGENTS.md` says both *"append-only with `valid_from`/`valid_to`"*
and *"never `UPDATE`, never `DELETE`"*. Closing the old row's `valid_to` **is**
an `UPDATE`. Both cannot hold literally, and rule #1 is currently prose rather
than a control.

**Proposed:** `fact_value` is strictly INSERT-only. Drop the `valid_to` column;
the live row for a coordinate is the newest one, derived in a `fact_current`
view with `DISTINCT ON`. Then `REVOKE UPDATE, DELETE ON fact_value` from the
application role in the migration — the same technique D13 already applies to
`audit_log`.

That moves rule #1 out of the prose table and into **Machine-enforced**. No
agent can violate it, including one that never reads the rules.

Cost: reading current values is a `DISTINCT ON` plus a covering index rather
than `WHERE valid_to IS NULL`. The hot read path at approval time is the frozen
`ROLLUP` snapshot (D6), so this cost does not land where the crowd is.

---

## L1 — Master data

Dimensions with their own logic keep their own tables; business dimensions go
through the registry (D1). A Data Platform code is a **mapping attribute**,
never a foreign key (D34).

| Table | Key columns | Notes |
|---|---|---|
| `tenant` | `tenant_id` PK, `code`, `name` | |
| `entity` | `entity_id` PK, `code`, `name`, `entity_type`, `valid_from`, `valid_to` | **No `parent_id`** (D2) |
| `hierarchy_version` | `hv_id` PK, `code`, `status`, `valid_from`, `valid_to` | |
| `entity_edge` | (`hv_id`, `child_entity_id`) PK, `parent_entity_id`, `ownership_pct`, `method` | The org tree, per version |
| `period` | `period_id` PK, `grain`, `start_date`, `end_date`, `fiscal_year`, `is_closed`, `parent_period_id` | `grain ∈ DAY, MONTH, QUARTER, YEAR` (D15) |
| `indicator` | `indicator_id` PK, `code`, `name`, `parent_id`, `agg_method` **NOT NULL**, `input_mode`, `value_type`, `unit`, `sign_convention` | `parent_id` set ⇒ system-computed, template may only READ (D9). `value_type` gains `'TEXT'` (approved 2026-09-10, `SPEC-MUC-TIEU-ATCL-2026-09-09.md` §1.3): a qualitative indicator must be `agg_method = 'NONE'` and `input_mode = 'INPUT_ONLY'`, and never becomes a `fact_value` row. `'MEMBER'` and `indicator.dimension_id` **approved 2026-09-10** for round M1b, once the founder authorised the Univer data-validation dependency that makes a member selectable (D70): `dimension_id` is nullable with `CHECK ((value_type = 'MEMBER') = (dimension_id IS NOT NULL))`, copying `collection_field`, and a `'MEMBER'` indicator carries the same `agg_method = 'NONE'` / `input_mode = 'INPUT_ONLY'` constraints as `'TEXT'` |
| `scenario` | `scenario_id` PK, `kind`, `version_no` | `kind ∈ PLAN, ACTUAL, FORECAST` |
| `currency` | `code` PK, `minor_unit`, `name` | |
| `fx_rate` | (`from_ccy`, `to_ccy`, `period_id`, `rate_scenario`) PK, `rate`, `source` | D25 |
| `dimension` | `dimension_id` PK, `code`, `name`, `is_hierarchical` | D1 |
| `dimension_member` | `member_id` PK, `dimension_id`, `code`, `name`, `parent_member_id`, `valid_from`, `valid_to` | `code` is what `AGG` filters on, never `name` (D42) |
| `dim_tuple` | `tuple_id` PK, `signature` UNIQUE, `arity` | R-1. Phase 1 writes `arity = 0` |
| `dim_tuple_member` | (`tuple_id`, `dimension_id`) PK, `member_id` → `dimension_member` | The FK that makes R-1 a control |
| `working_calendar` | (`tenant_id`, `cal_date`) PK, `is_working_day`, `day_type`, `office_open`, `office_close` | D30 |
| `external_ref` | `ref_id` PK, `object_type`, `object_id`, `system`, `external_code`, `valid_from`, `valid_to` | D34 |

## L2 — Fact store

| Table | Key columns | Notes |
|---|---|---|
| `fact_value` | `fact_id` PK, `entity_id`, `period_id`, `indicator_id`, `scenario_id`, `dim_tuple_id`, `source_type`, `component_key`, `value_num`, `currency_code`, `valid_from`, `created_by`, `submission_id`, `snapshot_id`, `reason` | INSERT-only (R-3). `PARTITION BY fiscal_year` (D4). `source_type ∈ INPUT, DERIVED, ADJUSTMENT, ROLLUP` (D5). `reason` required when `ADJUSTMENT` |
| `fact_current` | view | `DISTINCT ON (coordinate, source_type, component_key) … ORDER BY valid_from DESC, fact_id DESC` |
| `derivation_snapshot` | `snapshot_id` PK, `submission_id`, `tv_id`, `fact_watermark`, `eval_context`, `fx_rate_scenario`, `calendar_version` | D7. `eval_context` carries `TODAY` (D41) |

**Component identity is `(coordinate, source_type, component_key)`.** Correcting
a component means inserting a new row with the same `component_key`. Several
adjustments coexist because each carries its own. Without this rule,
"append-only" and "a value is the sum of its components" contradict each other
on the first row of data.

A cell's value is `SUM(value_num)` over the live components at a coordinate —
never a single stored number.

## L2b — Record store

`AGG("planned_disbursement", "amount", "bank", "VTB", …)` maps directly onto
`collection.code`, `collection_field.code`, and dimension filters.

| Table | Key columns | Notes |
|---|---|---|
| `collection` | `collection_id` PK, `code`, `name`, `config` | `code` is `AGG`'s first argument. Admin configuration, no UI in Phase 1 (D12) |
| `collection_field` | `field_id` PK, `collection_id`, `code`, `data_type`, `dimension_id`, `is_derived`, `expression` | `code` is `AGG`'s second argument. `Giá trị × Xác suất` is a derived field here, never an expression inside the call |
| `record` | `record_id` PK, `collection_id`, `entity_id`, `period_id`, `dim_tuple_id`, `ingest_batch_id`, `business_key` | `business_key` NULL = a list (`AGG` sums many records at one coordinate); NOT NULL = a register, unique per `(tenant, collection, entity, period, business_key)`. Approved 2026-09-10 for the objective register, `SPEC-MUC-TIEU-ATCL-2026-09-09.md` §1.2 |
| `record_value` | (`record_id`, `field_id`) PK, `value_num`, `value_text`, `value_date`, `currency_code` | |
| `ingest_batch` | `batch_id` PK, `source_kind`, `source_ref`, `file_id`, `checksum`, `row_count`, `loaded_by`, `loaded_at` | `source_kind ∈ FILE, DP_SYNC`. Every file enters here (D33, D35) |

## L3 — Template and binding

Workbook JSON is **layout**, held in the file store, never the source of truth.
Data anchors to an indicator, never to a cell coordinate — the pilot workbook
puts the opening-balance row at ten different addresses across eight sheets.

| Table | Key columns | Notes |
|---|---|---|
| `template` | `template_id` PK, `code`, `name` | |
| `template_version` | `tv_id` PK, `template_id`, `version_no`, `status`, `workbook_file_id`, `published_at`, `published_by` | |
| `template_version_issuance_scope` | `tv_id` PK, `tenant_id`, `entity_id`, `period_id` | M5b/D73 generated result versions may be issued only to the selected entity and quarter; runtime INSERT is accepted only while the referenced version is DRAFT, and UPDATE/DELETE/TRUNCATE are unavailable |
| `cell_binding` | `binding_id` PK, `tv_id`, `sheet_name`, `cell_ref`, `direction`, `indicator_id`, `dim_tuple_id`, `period_offset`, `period_grain`, `entity_scope`, `input_mode`, `source_type`, `component_key` | D10, D8, **D50**, **D72** |
| `platform_call` | `call_id` PK, `tv_id`, `sheet_name`, `cell_ref`, `fn_name`, `args_json`, `call_key` | Extracted at publish. What the resolver batch-queries, and where D40 is enforced |
| `template_issue` | `issue_id` PK, `tv_id`, `severity`, `code`, `sheet_name`, `cell_ref`, `message_key`, `params` | Validator output at design time. `message_key`, not a string (D29) |

**A bound cell addresses one component, not the whole cell (D50).** Component
identity is `(coordinate, source_type, component_key)` — D45 — so a binding
that omits them cannot say what it writes. Both columns NULL means "the whole
cell, every live component summed", which only a `READ` may say. A `WRITE` must
name exactly one, and may only claim `INPUT` or `ADJUSTMENT`: `DERIVED` belongs
to the server recalculation (D51) and `ROLLUP` to consolidation (D46). A
`DERIVED_PLUS_ADJUSTMENT` indicator therefore occupies two bound cells plus a
formula cell holding the total, which is what makes the adjustment and its
reason visible to a reviewer instead of buried in a formula.

**An adjustment's reason has two sources, and only one of them is the user's
(D52).** `cell_binding.adjustment_reason` is the template's standing
explanation — it covers an inherited coefficient that genuinely is the same
sentence for every unit. `submission_cell_value.reason` is the unit's own
words. **The reason must belong to the number it explains:** a unit that
changes an adjustment must write its own, because the template default was
written about a different figure. A single shared sentence on every unit's
adjustment satisfies the constraint and destroys what the constraint is for —
the reviewer stops reading a column that always says the same thing.

## L4 — Submission and workflow

**Draft and truth are different spaces.** `submission_cell_value` is the grid
being typed into; it never touches the fact store until approval, and the server
recalculates before writing facts (R5).

| Table | Key columns | Notes |
|---|---|---|
| `submission` | `submission_id` PK, `tv_id`, `entity_id`, `period_id`, `scenario_id`, `state`, `locked_by`, `lock_expires_at`, `due_at`, `submitted_at`, `snapshot_id` | Pessimistic lock (D14). **`state` machine is a separate Ask-first item** |
| `submission_cell_value` | (`submission_id`, `sheet_name`, `cell_ref`) PK, `raw_value`, `value_type`, `updated_by`, `updated_at` | Batched autosave, 3–5 s debounce (D17) |
| `submission_event` | `event_id` PK, `submission_id`, `from_state`, `to_state`, `actor`, `comment`, `at`, `failure_code` | `failure_code` is null on every event a human caused. It is set only on `PROCESSING → DRAFT`, and it is a code, not a sentence — the screen turns it into words (#10) |
| `workflow_route` | `route_id` PK, `tv_id`, `step_no`, `role_code`, `sla_hours`, `is_final` | SLA counted against `working_calendar` |
| `approval` | `approval_id` PK, `submission_id`, `step_no`, `actor`, `decision`, `at`, `signature_ref` | |
| `export_request` | `export_id` PK, `submission_id`, `format`, `state`, `file_id`, `requested_by` | Async through pg-boss (D18) |
| `consolidation_input` | (`consolidated_submission_id`, `child_submission_id`) PK | Which version of each unit went into a signed group report (D6) |

### The submission state machine (D46)

Decided at the Gate 2 review. Migration `0009`.

**Two kinds, one machine.** `kind = 'UNIT'` is a form someone types into.
`kind = 'CONSOLIDATED'` is the group figure, and it is **approved separately**
— consolidation is an approvable object, not a view over approved units. The
parent company files a `UNIT` submission like everyone else *and* owns the
`CONSOLIDATED` one. Both use the same states, the same `approval` table and the
same audit trail; only the source of the numbers differs (typed for `UNIT`,
`source_type = 'ROLLUP'` for `CONSOLIDATED`).

The corpus corroborates the split: sheet the parent's own operating sheet is the parent's own
operations, and a separate sheet pulls 355 cross-sheet references to
consolidate.

```
DRAFT ──submit──▶ PROCESSING ──▶ SUBMITTED ──pick up──▶ UNDER_REVIEW ──approve──▶ APPROVED
  ▲                    │              ▲                       │                       │
  └── failed ──────────┘              │ resubmit       return │ (comment required)    │
      (failure_code)                  └───── RETURNED ◀───────┘                       │
                                                                                      │
   DRAFT (new row, version_no + 1, supersedes the old) ◀───────────────revise─────────┘

CANCELLED  ← from DRAFT, SUBMITTED, UNDER_REVIEW or RETURNED.
```

`PROCESSING` is the server holding the submit while it recalculates (D28). It
is normally over in under a second; it lasts only when the request timed out or
was shed to the queue, and it is the one state no user can ask for.

**`RETURNED` is a state you rest in, not an action that lands in `DRAFT`.**
The row is the same one, the draft survives, and the preparer edits in place —
but the submission does not become `DRAFT` again, because the moment it did,
"sent back to us" would be indistinguishable from "never started". A unit's
worklist needs that difference, and so does any measure of how long a
correction took. `RETURNED` goes straight back to `SUBMITTED` on resubmit; it
never passes through `DRAFT`.

**And it keeps its version number (D64, 18/08/2026).** The illustrative scenario
sold to the client used to promise "saved as version 2" on every return; the
wording was corrected rather than the code. A version number has to answer one
question — *which one was approved and signed* — and if a return bumps it, the
number is counting draft edits instead. `APPROVED → DRAFT` is the only
`NEW_VERSION` transition, because reopening something already frozen is the one
case where the old figures must stay reachable untouched (D6, D7, R6).

**A failed submit does land in `DRAFT`, and that is not a contradiction.**
`RETURNED` exists because a reviewer's decision is a workflow fact: someone read
the numbers, sent them back, and a clock runs on the correction. A submit that
fails validation is not that — nobody reviewed anything, and the preparer never
left the drafting seat. Giving it a resting state of its own would put a second
state in the machine to describe the absence of an event.

But the argument that created `RETURNED` still applies to the record: "my submit
was refused" must not be indistinguishable from "never started". That is what
`failure_code` is for. The state says where the work is; the event says what
happened to it. Without the code the transition would be silent, and silence is
exactly the failure this transition was added to fix.

**And one of those events is written by no request at all.** D3 added a
reconciler that returns a submission whose queue ticket is gone to `DRAFT` with
`WORKER_LOST`. Nobody clicked anything, so there is a temptation to attribute it
to a system principal — and there is no such row. Identity comes from `app_user`
and nowhere else (#11, D62), so the actor is read back from the event that wrote
`PROCESSING`: **the person told their submit failed is the person who made it.**
That also keeps `assertActorOwnsSubmission` meaningful, because the entity on
the recovery is still the entity that owns the submission.

**Cells are editable in `DRAFT` and in `RETURNED`, and in no other state.**

**When `version_no` moves, and when it does not.** A version is a *signed*
artefact. Returning stays on the same row, so no version. Revising something
already `APPROVED` creates a new row at `version_no + 1` linked by
`supersedes_id`, with `is_current` cleared on the old one, and it is visible to
users as a version. A partial unique index allows exactly one live version per
slot; superseded rows stay readable, because a version people signed does not
disappear.

**Who may do what.** A unit's director, or a delegate, approves that unit's own
submission — `approval.on_behalf_of` records the delegation, or the signature
proves nothing. **The parent never edits a unit's numbers.** A wrong figure is
sent back and the unit files the next version; there is no path where TCT
rewrites someone else's submission. That rule is authorisation, not a
constraint — the API layer must check the actor's unit against
`submission.entity_id`, and it is the strongest candidate for the first RLS
policy when D11 stops deferring it.

**Transitions live in `packages/shared`**, as one exported map the API and the
SPA both read. Not a table: it is a contract, not configuration, and D12's
"configuration not hardcode" is about *record structure*, not about which
buttons exist.

**Open with the client — O26.** Can TCT send back an already-approved unit
submission, forcing a v2? The schema supports it and the API should offer it,
because otherwise a group report cannot be corrected without someone editing a
number they do not own. Assumed yes; confirm.

## L5 — Audit

| Table | Key columns | Notes |
|---|---|---|
| `audit_log` | `seq` BIGSERIAL PK, `at`, `actor`, `action`, `object_type`, `object_id`, `payload`, `payload_hash`, `prev_hash`, `entry_hash` | `REVOKE UPDATE, DELETE` in the migration (D13) |
| `audit_anchor` | `anchor_id` PK, `seq_from`, `seq_to`, `root_hash`, `sealed_at` | Added here: without periodic seals, verifying the chain replays from row 1, and an integrity check nobody can afford to run is not a check |

---

## Smaller decisions, recorded so they are not re-argued

**Currency.** `packages/shared` requires money as an integer of minor units. In
the database `value_num` is `NUMERIC(38,9)`, because indicators include ratios,
volumes and counts, not only money. `NUMERIC` is exact decimal, not a float, so
the rule's intent holds. Conversion to minor units happens at the **API
boundary**, where the indicator's type is known.

**`tenant_id` is on every table, including `currency`.** Rule #2 has no
exception, and a "reasonable" exception is where RLS breaks later. Phase 1 does
not use RLS (D11), but no query is written that could not later be constrained
by it.

**Not in this ERD.** Users and roles — identity is Keycloak's, TIDE stores a
`subject_id` only. `pg-boss` owns its own tables. The `submission.state` machine
is its own Ask-first item and is proposed separately.

## What this design is tested against

Adding `project` as a dimension in Phase 2 must not touch `fact_value`:

| Phase 2 change | With `dim_tuple` | With fixed FK columns |
|---|---|---|
| Add dimension `project` | `INSERT` one `dimension` row + n `dimension_member` rows | `ALTER TABLE fact_value` across every fiscal-year partition |
| Existing Phase 1 facts | Untouched — still the empty tuple, still meaningful | `NULL` in a new column, and nobody defined what that `NULL` means |
| Rename a project | `UPDATE dimension_member.name`; forms filter on `code` and do not change | Depends where the label was stored — the `"Dự án "` trailing-space failure class |
| Two units merged upstream | `external_ref` remaps; historical facts keep their reference | References lost if a DP code was ever used as a key (D34) |
