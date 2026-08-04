# `AGG()` — behavioural specification

**Status: approved (D42). Nothing implements it yet** — Phase 1 builds `AGG`; the rest of the family is specified and reports as unsupported until something needs it.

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

## Signature — a family, not one function

```
AGG(collection, field, dimension, member [, dimension, member]…)   sum
AGGCOUNT(collection, field, …)                                     count
AGGAVG(collection, field, …)                                       average
AGGMIN / AGGMAX(collection, field, …)                              extremes
```

Every member of the family takes the **same argument shape**. Only the
aggregation differs, and it is carried by the name.

Two reasons this is the right shape, and neither is about the pilot:

**It is already the users' mental model.** Excel splits aggregation by function
name — `SUMIFS`, `COUNTIFS`, `AVERAGEIFS`, `MAXIFS` — and Appendix A already
commits us to that whole family. A TCKT author converting a form meets an
idiom they use every day. That is a Phase 1 pass condition ("the owning
department designed a form unaided"), not a nicety.

**It stays open.** Field/value varargs mean a trailing optional argument can
never be added without ambiguity. Putting the aggregation in a trailing
parameter would therefore have foreclosed every aggregation but the first —
and forced Phase 2 to invent a second, differently-shaped function for the same
job. Two ways to do one thing is the drift this project exists to avoid. In the
name, extension is purely additive: same arguments, same resolution path, one
shared implementation with a parameter.

### What Phase 1 builds

**`AGG` only.** The others are specified now and implemented when something
needs them — building `AGGMIN` before a form asks for it is speculative work,
and Gate 1 does not need it.

The distinction that matters: **design for the family, build one member.**
Adding `AGGCOUNT` later is a new export over an existing implementation, not a
redesign. Nothing in the resolver, the dataset key, the validator or the
fixture format changes.

Phase 1's own evaluation outputs already reach past summing — §4.5 of the scope
document asks for how many submissions were returned and what share of units
filed on time — so the family will be needed, and sooner than the pilot.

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

## Computation belongs in the field, not in the call

`AGG` and its siblings aggregate a field. They never compute one.

The scenario's `Giá trị × Xác suất` is a **derived field configured on the
collection** (D12), then summed — not an expression inlined into the call.

This is a separate axis from the aggregation family and both are needed: the
family says *how* values combine, the derived field says *what* the value is.
Keeping computation in configuration is what keeps "no form required custom
code" true, because the client can change a definition without us.

## D40, as amended

D40 originally required platform-function arguments to be literals, because the
resolver must know what to fetch before evaluation begins. It now reads:

> An argument may reference a cell **whose value is known at load** — a literal
> input cell or a cell filled by binding. It may not reference a cell whose
> value is produced by a formula. The template validator enforces this by
> rejecting a reference to a cell that contains a formula.

The resolver reads static inputs at load, so the guarantee D40 protects is
intact. What this buys is worth having: it lets a row's filter follow the row.

```
        A                    B                          C
5   PROJ_PRJ_ALPHA   =AGG("receipts","amount","project",$A5)
6   PROJ_OMM_LDV   =AGG("receipts","amount","project",$A5)
```

In the source workbook these two rows are byte-identical formulas, both
filtered to `PRJ_ALPHA`, on rows labelled with two different projects — a
copy-paste that was never re-pointed, so one project silently reports another's
figure. With the filter bound to the row's own cell, that defect cannot be
written. The product should be better than the spreadsheet at precisely the
point where the spreadsheet failed.

## Worked example

The real call:

```
GETPIVOTDATA("Số tiền", '[2]Dự kiến Chi tại từng Bank'!$A$3,
             "Ngân hàng", "Vietinbank",
             "Dự án ", "PRJ_ALPHA",
             "Thời gian dự kiến thực hiện", "Chi trong tháng")
```

becomes:

```
AGG("planned_disbursement", "amount",
    "bank", "VTB",
    "project", "PRJ_ALPHA",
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

Add one case per unimplemented family member (`AGGCOUNT`, `AGGAVG`, `AGGMIN`,
`AGGMAX`) marked as expected-unsupported. They should appear in the Gate 1
report as `unsupported` rather than being invisible: a specified function that
nothing tests is a function that quietly stops matching its specification.

Note that `0` from an empty match set is the right answer for `AGG` but the
wrong one for `AGGAVG` — the average of no records is `#N/A`, not zero. The
empty-set result belongs to each family member, not to the family.
