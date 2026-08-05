# The binding layer — design for review

**Status: approved 2026-08-05. Schema landed; the code is not written.** The
binding layer is an *Ask first* item (`/AGENTS.md`) because it is where the
template meets the data model — a mistake here does not surface until there is
real data from 18 units, and then it is a migration.

Both open decisions were taken: **D50** (a bound cell addresses one component)
and **D51** (approved `DERIVED` figures are written as facts). Migration `0010`
implements D50 with five tests that watch each constraint refuse. What §1 and
§2 below argue for is now settled — they are kept because the rejected
alternatives are what stop a later session re-proposing them.

Read `packages/db/ERD.md` §L3 first. This document does not restate the schema;
it defines the **code** that turns a template into a calculating workbook and
turns the result back into facts.

## What it is

Four operations, one module, `apps/api/src/binding/`:

| Operation | When | Direction |
|---|---|---|
| **publish** | template author publishes a version | workbook → `cell_binding`, `platform_call`, `template_issue` |
| **materialise** | a user opens a submission; the server recalculates | template + facts → `WorkbookDef` + inputs + `PlatformDataset` |
| **draft** | autosave, batched (D17) | engine deltas → `submission_cell_value` |
| **commit** | approval | server-recalculated values → `fact_value` |

`materialise` and `commit` are the two that carry risk. The others are
mechanical.

---

## R-4 · The browser never materialises

**One materialise, on the server. The browser receives the result.**

R5 says the figures entering approval are recalculated by the server. Gate 1
proved Node and Chromium evaluate a workbook identically — but that guarantee
covers **evaluation**, not **assembly**. If the browser built its own
`WorkbookDef` and its own input map, two code paths would decide what the
inputs are, and the server could silently recalculate a different number from
the one the user approved. Bit-parity would still pass and the product would
still be wrong.

So the API returns the materialised `WorkbookDef`, the `CellValueMap` and the
`PlatformDataset`; `apps/web` feeds them to `@tide/grid` and never assembles
anything. That is what makes Gate 1's parity result mean something end to end.

*Rejected: materialise in `packages/shared` so both sides can call it.* Shared
code is not one execution — the browser would still be resolving against data
it fetched separately, at a different moment, and "the same function" would
hide that.

## R-5 · Materialise takes a watermark, always

```ts
materialise(input: {
  tvId: TemplateVersionId;
  entityId: EntityId; periodId: PeriodId; scenarioId: ScenarioId;
  watermark: Date;          // D7 — which version of the source data
  evalContext: EvalContext; // D41 — TODAY, pinned; never the system clock
}): Promise<MaterialisedWorkbook>
```

Not optional, and not defaulted to `now()`. A default is how an approved
submission silently restates itself two years later: someone recalculates to
answer a question, gets today's facts, and the new number looks authoritative.
The caller must say which moment it wants, and `derivation_snapshot` records
what was used.

For a live draft the caller passes `now()` explicitly. For anything at or past
`APPROVED` it passes the snapshot's `fact_watermark`.

## R-6 · A PUBLISHED workbook file is immutable, so cache it

`template_version` with `status = 'PUBLISHED'` requires `workbook_file_id`
(migration `0005` enforces it) and never changes. Fetching that JSON from the
file store on every submission open is a network round trip for a byte-identical
answer.

Cache it in process, keyed by `workbook_file_id`, bounded, read-only.

**This does not contradict D16.** D16 forbids caching *sessions* — live engine
state, which forces sticky routing and loses data on restart. This caches an
immutable file that any instance can re-fetch. A `DRAFT` template version is
never cached, because it is still being edited.

---

## The four things this design has to get right

### 1. `cell_binding` cannot say which component it writes

`fact_value` carries `component_key`, because D5 says a cell's value is the sum
of its components — that is what makes the unverified-coefficient row visible on
screen instead of buried in a formula. `cell_binding` has no such column.

So a `DERIVED_PLUS_ADJUSTMENT` cell has no way to say *which* component the user
is typing into. The pilot's opening balance is exactly this shape: a system
figure plus a manual adjustment carrying a reason.

**Decided (D50), migration `0010`.** `cell_binding` gains `component_key` **and
`source_type`** — both, because D45 made component identity
`(coordinate, source_type, component_key)` and half of it identifies nothing.
Both NULL means "the whole cell", which only a `READ` may say; a `WRITE` must
name one component and may only claim `INPUT` or `ADJUSTMENT`.

*The `source_type` half went beyond what was asked and follows from D45 — say
if you want it otherwise.*

A `DERIVED_PLUS_ADJUSTMENT` indicator therefore occupies **two bound cells**,
one per component, which is what the grid already shows.

*Rejected: infer the component from `input_mode` at commit time.* It works for
two components and breaks at three, and the inference lives in code rather than
in the template — so the template author cannot see what their form will write.

**One question this opened, not yet answered.** `fact_value` requires a
non-empty `reason` on every `ADJUSTMENT`. The seed's reason is written by the
seed, but when a *user* types an adjustment there is nowhere for their reason to
go: `submission_cell_value` has no `reason` column. Either the binding carries a
fixed i18n key (the template explains the adjustment) or the draft store gains a
column (the user explains it) — probably both, for different adjustments. It
touches the draft store, so it is Ask first and it is not guessed here.

### 2. Do approved DERIVED figures become facts?

The consequential one.

A submission's computed cells — subtotals, net movement, anything with a
formula — are recalculated by the server at approval. The question is whether
they are **written to `fact_value` as `source_type = 'DERIVED'`**, or left to be
recomputed whenever someone asks.

**Decided (D51): write them.**

- R6 says approved data is immutable. A figure that is recomputed on demand is
  only as immutable as the engine version, the template, and the reference data
  it depends on. Storing it makes the approved number a *fact*, not a
  reproduction.
- Reports, consolidation and the export path can then be plain SQL over
  `fact_cell`. Otherwise every report needs the calc engine in its path, which
  is exactly the coupling `ICalcEngine` exists to keep out of the product.
- `derivation_snapshot` already exists to let us *prove* the stored figure is
  reproducible. Reproducible on demand is not the same as recomputed on demand.

The cost, and it is real: two representations of one number can diverge. The
mitigation is that they cannot be *edited* into divergence — rule #1 makes
`fact_value` INSERT-only, and a recomputation that disagrees is a new row with
`source_type = 'DERIVED'` and a reason, visible as a correction rather than a
silent overwrite.

*Rejected: store INPUT only, recompute the rest.* Cheapest to build, and it
makes "what did we approve in March" answerable only by replaying the engine
against a snapshot. Two years from now that is an unanswerable question in
practice.

**D51 carries a UI obligation, and it is a screen someone has to design.** When
the stored approved figure differs from what today's data would produce, both
are shown with the reason — never one silently. A user who is never told about
the difference is a user being misled by a system that knows better.

### 3. Multi-currency reads have no defined answer yet

`fact_cell` groups by `currency_code`, deliberately — D24 forbids storing a
converted value. So a READ binding can legitimately match **more than one row**
for the same coordinate, and there is currently no rule for what the cell shows.

**Proposed for Phase 1:** a READ binding resolves in the submission's currency.
If the coordinate has facts in more than one currency, `materialise` does not
guess and does not convert silently — it fails the cell to `#N/A` and records a
`template_issue`. The pilot is VND only, so this costs nothing now and refuses
to be wrong later.

Conversion through `fx_rate` at the watermark is the Phase 2 shape. It is not
built now, but nothing here blocks it.

### 4. Who is `created_by` on a fact written at approval?

The facts appear at approval, so the actor at hand is the approver — but the
data is the unit's. Proposed: `created_by` is **the approver** (they are the one
whose act created the fact), with `submission_id` carrying the provenance back
to who typed it. The audit chain (D13) holds the sequence.

Say if you want it the other way; it is one line, and it is much cheaper to
decide now than after there are signed facts.

---

## What `materialise` returns

```ts
interface MaterialisedWorkbook {
  readonly def: WorkbookDef;            // layout + formulas + locked flags
  readonly inputs: CellValueMap;        // resolved READ bindings and draft values
  readonly platformData: PlatformDataset;
  readonly editable: readonly CellAddr[]; // derived from bindings, not from the UI
  readonly issues: readonly TemplateIssue[];
}
```

`WorkbookDef`, `CellValueMap`, `PlatformDataset`, `CellAddr` and `CellDef`
already exist in `@tide/calc-engine`. `TemplateIssue` and `EvalContext` do not
yet — they belong in `@tide/shared`, because the SPA renders the issues and the
snapshot stores the context.

`locked` on each `CellDef` comes from the binding, never from the client:

| `direction` | `input_mode` | cell |
|---|---|---|
| READ | any | locked |
| WRITE | `INPUT_ONLY` | editable |
| WRITE | `DERIVED_PLUS_ADJUSTMENT` | editable **only** on the adjustment component (§1) |
| WRITE | `DERIVED_ONLY` | rejected at publish — migration `0005` already has the CHECK |
| WRITE | `CALCULATED` | locked; the formula owns it |

And it is intersected with the submission state: editable only in `DRAFT` and
`RETURNED` (D46), through `isSubmissionCellEditable` in `@tide/shared` — not
re-derived here.

`numberFormat` on each `CellDef` is chosen from `indicator.value_type`, which is
why round 8 made it an Excel format code rather than a TIDE enum: the semantic
choice lives in the data model, the format code is the transport.

## The resolver, in one pass

Platform calls are read from `platform_call`, not re-parsed from the workbook —
they were extracted and validated at publish, where D40 is enforced. So
`materialise` is:

1. load the workbook JSON (cached, §R-6)
2. `SELECT` all `cell_binding` for the `tv_id` — one query
3. `SELECT` all `platform_call` for the `tv_id` — one query
4. resolve every binding against `fact_cell` at the watermark — **one query**,
   not one per binding
5. resolve every distinct `call_key` — one query per function family
6. overlay `submission_cell_value` for a live draft
7. assemble

Step 4 and step 5 are where an N+1 would hide. The acceptance for this round
must count queries, not just check the values — a correct answer produced by
1,500 round trips is a defect that only shows up at period close, with 5,000
users, on the day it matters most.

---

## `commit` — two rules settled before it was written

**The snapshot is pinned at submit, not at approval.** If approval pinned it,
the figures could move between submit and approve without anyone editing
anything, and the reviewer would approve a number the preparer never saw. A
resubmit from `RETURNED` pins a fresh one, because the preparer changed the
numbers and the watermark moves with them.

**A computed cell is bound `READ` with `source_type = 'DERIVED'`,** and
approval writes the `DERIVED` fact anyway (D51). Migration `0010` lets only a
`WRITE` claim `INPUT` or `ADJUSTMENT`, which reads at first like a ban on
storing computed figures. It is not: `direction` describes what the **template**
does — nobody types a computed cell — while writing the fact is the **server's**
act under R5. The form never claims a computed figure; the server produces it.

## Open after round 9

- ~~A user-typed adjustment's `reason` has nowhere to go.~~ **Settled as D52,
  migration `0012`.** Two columns: `cell_binding.adjustment_reason` is the
  template's standing explanation, `submission_cell_value.reason` is the unit's
  own words. The rule is **the reason must belong to the number it explains**,
  so a changed value requires the unit's own. The schema is in; the resolution
  order below and the grid surface are the next round.

  Resolution order at approval, most specific first:

  1. the unit's `submission_cell_value.reason` — always valid, it was written
     about what they typed
  2. otherwise the reason on the prior adjustment fact, **only if the value is
     unchanged**
  3. otherwise `cell_binding.adjustment_reason`, **only if the value is
     unchanged** or there is no prior fact
  4. otherwise refuse — `ADJUSTMENT_REASON_STALE`

  And the stop belongs at typing time, not approval: changing an adjustment
  without a reason must fail to submit. The predicate goes in `@tide/shared` so
  the SPA and the API cannot disagree about it.
- **A deferred platform call has no stored key.** `resolvePlatformCalls` now
  returns `deferred` for a call whose argument is a *binding-filled* cell —
  static under D40, but with no value until materialise. `platform_call.call_key`
  is `NOT NULL`, so publish cannot store one. Either the column becomes
  nullable, or it stores a key over the *unresolved* args and the dataset key is
  computed separately at materialise. The second is probably right — they are
  two different identities doing two different jobs — but it is a schema
  question and it is not decided here.

## Not in this design

Consolidation roll-up (`source_type = 'ROLLUP'`) is its own object with its own
approval (D46) and its own review. The binding layer feeds it and does not
perform it.
