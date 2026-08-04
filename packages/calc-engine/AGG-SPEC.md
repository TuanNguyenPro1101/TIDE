# `AGG()` — behavioural specification

**Status: proposed, awaiting approval.** Nothing implements this yet.

`AGG` is the replacement for `GETPIVOTDATA`, which Appendix A commits us not to
support. It is the single most important platform function: it is how a form
cell reads an aggregate of business records, and it is what steps 3 and 5 of
the acceptance scenario depend on.

## The contract it has to replace

All 23 real calls in the pilot corpus have the same shape (every one of them
currently evaluates to `#REF!`, which is why stratum B2 cannot be a golden-file
test — see `test/stratum-b.test.ts`):

```
GETPIVOTDATA(<measure>, <pivot anchor>, <field>, <value>[, <field>, <value>]…)
```

- **measure** — `"Sum of Phát sinh nợ nt - Thu"` (receipts), `"…có nt - Chi"`
  (payments), `"Số tiền"` (amount). Two different measures over one source.
- **filters** — one to three field/value pairs, combined with AND:
  customer, or business case, or bank × project × expected-timing.
- **aggregation** — always SUM. Never a count, never an average.
- **filter values** — free-text display labels. They contain commas, embedded
  quotes, and at least one trailing space (`"Dự án "` is a *field name* with a
  trailing space). This is the single largest source of fragility in the
  original and the thing the replacement must not inherit.

## Signature

```
AGG(collection, field, dimension, member [, dimension, member]…)
```

Field/value pairs rather than a filter expression, deliberately: it mirrors
`GETPIVOTDATA` closely enough that a TCKT author converting a form recognises
it. That matters — "the owning department designed a form unaided" is a Phase 1
pass condition, not a nicety.

The cost of that choice is that a trailing optional argument can never be added
without ambiguity. Accepted: if Phase 2 needs a different aggregation, it gets
a **new function name**, not an overload of this one.

## Resolution — at load, never during evaluation

`AGG` resolves like every platform function (D36). The binding layer walks the
template, collects every `AGG` call, resolves them in one batch query against
the record store, and hands the engine a finished `PlatformDataset`. The engine
looks values up in memory and never touches a database.

This is what allows the same workbook to recalculate instantly in the browser,
which has no database at all.

## Filters address codes, not labels

`dimension` and `member` are **`dimension_member.code` values from TIDE's own
registry** (D1, D34), never display labels.

This kills an entire failure class. `"Dự án "` with a trailing space and
`"Dự án"` without it are two different filters in Excel and produce a silent
zero; against a code registry the second one does not exist and is rejected at
design time. It also means a member can be renamed — which the client's
catalogue does — without breaking a single form.

## Empty is not the same as unknown

This is the most important rule here.

| Situation | Result | Why |
|---|---|---|
| Filters valid, **no records match** | `0` | A legitimate business answer: no receipts planned for that bank this month |
| **Unknown dimension or unknown member code** | `#N/A` | A configuration error. It must be loud |
| Call missing from the resolved dataset | `#N/A` | A resolver bug, never a zero |

The original workbook is the argument for this rule. It carries 411 `#REF!`
formulas, most of them wrapped in `IFERROR`/`IFNA`, so they render as blank
cells and nobody knows they exist. A misspelled filter that silently returns
zero in a cash-flow forecast is the same failure wearing a different hat, and a
zero is more dangerous than an error because it looks like an answer.

## Scope is implicit, and visible

`AGG` is scoped to the **entity and period of the submission it is evaluated
in**, unless the binding overrides it (D10 `entity_scope`, `period_offset`).

Implicit scoping is what lets one template serve all 18 units and every period
— the entire argument for D10. Implicit scoping is also how people get
surprised, so the template designer must show the effective scope of every
`AGG` cell at design time. The rule is not "make it implicit", it is "make it
implicit and show it".

## SUM only in Phase 1

`AGG` sums. It does not count and it does not average.

Anything else is expressed as a **derived field on the collection**, configured
by an administrator (D12), not as a new aggregation mode. The scenario's
`Giá trị × Xác suất` is exactly this: a derived field, summed.

This keeps the function small and pushes business definition into
configuration, where the client can change it without us.

## Proposed amendment to D40

D40 requires platform-function arguments to be literals, because the resolver
must know what to fetch before evaluation begins. Proposed refinement:

> An argument may reference a cell **whose value is known at load** — a literal
> input cell or a cell filled by binding. It may not reference a cell whose
> value is produced by a formula. The template validator enforces this by
> rejecting a reference to a cell that contains a formula.

The resolver reads static inputs at load, so the guarantee D40 protects is
intact. What this buys is worth having: it lets a row's filter follow the row.

```
        A                    B                          C
5   PROJ_CHW2204   =AGG("receipts","amount","project",$A5)
6   PROJ_OMM_LDV   =AGG("receipts","amount","project",$A5)
```

In the source workbook these two rows are byte-identical formulas, both
filtered to `CHW2204`, on rows labelled with two different projects — a
copy-paste that was never re-pointed, so one project silently reports another's
figure. With the filter bound to the row's own cell, that defect cannot be
written. The product should be better than the spreadsheet at precisely the
point where the spreadsheet failed.

## Worked example

The real call:

```
GETPIVOTDATA("Số tiền", '[2]Dự kiến Chi tại từng Bank'!$A$3,
             "Ngân hàng", "Vietinbank",
             "Dự án ", "CHW2204",
             "Thời gian dự kiến thực hiện", "Chi trong tháng")
```

becomes:

```
AGG("planned_disbursement", "amount",
    "bank", "VTB",
    "project", "CHW2204",
    "timing", "IN_MONTH")
```

resolved at load to a `PlatformDataset` entry keyed by `platformCallKey`, with
the submission's entity and period applied implicitly.

## Open questions for stratum B2

B2 cases are hand-authored against this specification, so they prove `AGG`
implements the semantics we chose — **not** that it matches Excel. That is a
weaker claim than the rest of the corpus and the Gate 1 report must say so.

Cases must cover: single filter · multiple filters (AND) · valid filters with
no matching records → `0` · unknown member code → `#N/A` · missing dataset
entry → `#N/A` · two measures over one collection · a derived field.
