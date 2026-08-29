# BRIEF F40 — two candidates for the coarse diagnostic, measured side by side

**Version 1.** The founder opened architectural change on 2026-08-29 after F39.
This round still changes **no product source**: it measures two candidates in a
measurement file so the architectural decision is made on numbers.

## Revision

Written against `77a13bd` on `main`, with the commit adding this brief on top.
The identity check is **internal to this document**: header, this section and
any changelog must agree on the version. Commit subjects are not part of it, and
later documentation-only commits are expected. Before starting, confirm
`git diff 77a13bd..HEAD -- apps packages deploy` is empty; stop only if product
source has moved, or if this document disagrees with itself.

## The two quantities, written down first

`CLAUDE.md` now requires this pair on every brief, because three rounds in a row
measured something adjacent to what they wanted to learn.

- **What we want to learn:** does the resolver stop spending nearly all its time
  computing the coarse `#N/A` diagnostic?
- **What we will measure:** (i) the **executed loop count of the `fact_value`
  partition `Append`** in the analysed plan, and (ii) statement p95 — each for
  main and both candidates, in the same run.
- **What makes them the same:** that loop count is the direct multiplier behind
  the `10,155 ms` the `Append` costs; F38 measured `846,279` and F39's candidate
  measured `846,279` **to the digit** while its p95 moved 1.5%. Timing alone
  cannot separate "did nothing" from "did something that did not pay". The loop
  count separates them immediately, and it is why this round reports it first.

## Where this stands

F38 located the cost. F39 refuted the obvious remedy. Both are merged, and their
raw artifacts are in `founder docs/F38-results/` and `founder docs/F39-results/`.

Conditions for every number quoted here, unchanged since F37 R2: Node `22.18.0`,
Apple silicon `arm64`, PostgreSQL `17.10` in a worktree Compose service on
`127.0.0.1:15432`, 18 entities (1 `PARENT`, 17 `MEMBER_UNIT`), 66 periods,
CASHFLOW 101 bindings, period `2026-03`, cell C1.

| | analysed statement p95 | `fact_value` Append loops |
|---|---:|---:|
| main | `10,327.533 ms` | `846,279` |
| F39 candidate (both anti-joins pushed down) | `10,177.737 ms` | `846,279` |

F39's structural assertions passed — both `NOT EXISTS` predicates moved into
`coarse_candidates`, neither remained at `:712-721`, the compiled SQL hash
changed. **The rewrite happened and the plan did not.** PostgreSQL evaluated
`coarse_candidates` first and filtered afterwards. `6,363` outer rows is
`63 period_ancestors × 101 request_methods`; a pushdown applied before that join
would read `63 × 86`, because only 15 of 101 bindings resolve.

### What the expensive branch is for

`coarse_values` (`:675`) never produces a value. It produces one error code, and
`apps/api/src/binding/types.ts:182` states the intent: *"A coarser fact is
explicit `#N/A`, never a silently repeated value."* The branch exists to
distinguish "no data" from "data exists at a coarser period", which is a correct
and worthwhile behaviour for a finance reader.

**So 13.4 s of a 13.6 s statement computes an error message that applied to zero
cells in this measurement.** Neither candidate below may change that behaviour;
both must keep emitting `#N/A` in exactly the cases main does.

## Candidate A — defer the diagnostic to a second statement

Statement 1 resolves everything except the coarse `UNION ALL` branch. In
TypeScript, compute the binding ids that received neither a value nor an
`AGG_METHOD_UNSUPPORTED` error. **If that set is empty, stop** — no second
statement. Otherwise statement 2 performs the coarse lookup for **only those
ids**, passed as a parameter, and its rows are merged into the result.

Both statements run inside **one explicit `REPEATABLE READ` transaction**. This
is not a preference: F33 measured exactly this hazard and its report records
`SNAPSHOT-SAFE: YES` only under repeatable read, with a watched-red control
(`REPORT-F33.md:85-91`) showing `READ COMMITTED` lets the second statement see a
fact the first could not. Reuse that control shape.

F33 split the resolver at a **different** seam — coordinate resolution from fact
lookup — and its performance verdict was `NO`. That does not carry to this seam,
but it does mean a split is not a win by construction.

In C1, 15 of 101 bindings resolve, so statement 2 still runs for 86. **The
hypothesis is not that work is skipped; it is that a materialised id list removes
the planner's freedom to order the join badly.** Say so in your report, and if
the loop count does not move, that is the answer.

## Candidate B — make the diagnostic an existence check

`coarse_candidates` (`:634`) computes
`row_number() OVER (PARTITION BY binding_id, entity_id, source_type,
component_key, currency_code, period_id ORDER BY valid_from DESC, fact_id DESC)`
over the whole product, and `coarse_values` (`:675`) then keeps
`ordinal = 1 AND is_void = FALSE` and takes `DISTINCT binding_id, currency_code`.
That is a full window over the product to answer a per-binding question.

**Preserve exactly this meaning:** a `(binding_id, currency_code)` pair appears
if and only if, at some ancestor-period coordinate, the newest fact by
`(valid_from DESC, fact_id DESC)` is not void. Note "newest, then check void" —
**not** "exists a non-void fact"; a coordinate whose newest fact is void must not
qualify even if an older non-void fact exists there. Getting that backwards
changes results and the equality gate will catch it.

**Achieve this shape property:** fact access proportional to bindings ×
coordinates, not to the ancestor product. `DISTINCT ON`, `LATERAL`, or a
semi-join are all acceptable; **choose the form yourself.** The brief does not
prescribe SQL, because F39 prescribed a rewrite that PostgreSQL declined to
honour. What is required is that you **report the resulting loop count** so we
can see whether the shape actually changed.

## Pre-committed criteria — fixed now, before any measurement

**Equality gates everything**, per candidate, in both statistics states, and on
the coarse-emitting fixture F39 built. Compare FACT and PERIOD rows as sorted
canonical JSON with a SHA-256 witness per side. **A candidate that fails equality
publishes no timing number** and is reported as failed — a faster query that
answers differently is a defect, not a candidate.

Then, per candidate:

- `F40_<X>_APPEND_LOOPS` — the executed loop count of the `fact_value` partition
  `Append` in the analysed plan. **A candidate whose loop count is within 5% of
  main's `846,279` did not change the shape**, whatever its timing says, and must
  be reported `SHAPE_UNCHANGED`.
- `F40_<X>_ANALYSED_P95_MS` and the same for unanalysed, measured against main in
  the same run.
- `F40_<X>_STATEMENT_BELOW_3000_MS` and `F40_<X>_STATEMENT_BELOW_2000_MS` —
  named for what they measure. Statement time is a lower bound on detail
  latency, so `YES` means "not yet ruled out", never "meets the promise".
- `F40_<X>_UNANALYSED_REGRESSION` = candidate p95 ÷ main p95 in the same run.
  **> 1.20 is a `FAIL`** regardless of the analysed gain.

For candidate A, report statement 1 and statement 2 times separately **and their
sum**, and use the sum for every threshold above. A split that is fast in two
halves and slow together has not helped.

Report every number whatever it is. **Never loosen any of these.** The verdict
routes a next brief and authorises no product change; editing the resolver
remains **Ask first** and belongs to the founder.

## Controls

F39's harness (`apps/api/test/measurements/resolve-bindings.f39.ts`) already
carries the first four below, under **five** `F39_CONTROL` modes — `work`,
`timing-detail`, `timing-explain`, `workload` and `coarse` — and its helpers `coarseCteBounds`, `candidateStatement`,
`containsFactPartition` and `coarseCandidateRows` are the pieces you want.
Extend it or copy it into a new file; do not edit
`resolve-bindings.measurement-support.ts`, which has fourteen importers and
three `.test.ts` consumers running in CI's `validate` job.

Carry these forward and add two:

1. **Executed work, not output rows.** `Plan.Plans[13]` returns zero rows and
   costs `13,436 ms`; a guard keyed on output cardinality cannot see it. Key on
   `Actual Loops` and inclusive time. Red case: a node with `Actual Loops = 0`.
2. **Timing source is `STATEMENT`.** Red-case both `DETAIL` and
   `EXPLAIN_ANALYZE`.
3. **Same workload manifest** — entity, period `2026-03`, scenario, watermark,
   101 CASHFLOW bindings — and main's compiled SQL SHA-256 equals
   `659369e6…88ade712dd029540e755d12c`. If it differs, the resolver moved under
   you: stop and report.
4. **Coarse-emitting equality**, on a fixture where the branch actually emits.
   Both candidates must pass it. Red case: a candidate with the coarse branch
   removed.
5. **NEW — the isolation control, candidate A only.** Run A under
   `READ COMMITTED` with a fact inserted between the two statements and watch
   equality break; restore under `REPEATABLE READ` and watch it hold. Follow
   `REPORT-F33.md:85-91`. **A two-statement candidate with no isolation control
   is not measured, it is assumed.**
6. **NEW — the loop-count witness must be able to move.** Assert the extracted
   `Append` loop count differs between main and *at least one* candidate, or
   report plainly that both candidates left the shape unchanged. Red case: feed
   the extractor a plan with no `fact_value` partition and watch it refuse rather
   than return zero.

Watch each red on purpose, restore it, paste both outputs.

## Scope

**You may add:** one measurement file under `apps/api/test/measurements/`, plus
`founder docs/REPORT-F40.md` and its results directory.

**You may not touch:** `apps/api/src/**`, `packages/**`, `deploy/**`,
`.github/**`, any migration, seed, demo script, threshold, or existing
measurement script, `AGENTS.md`, `CLAUDE.md`. **No patch to
`binding.repository.ts`, temporary or otherwise** — F33 froze such a patch and
this round may not.

A defect found in `apps/api/src/data/` is **reported, not fixed**.

Tags `poc-demo-1` (`e375657`) and `poc-demo-2` (`84caf1c`) are frozen; prove
they did not move.

## Machine

Docker socket and a PostgreSQL your fixture can create databases in. **The
founder's primary stack is up and holds 5432, 8080, 8081 and 9000 — do not stop
it.** Use your worktree's Compose PostgreSQL on `127.0.0.1:15432`. Node
`22.18.0` (`.nvmrc`). No cluster, registry, image, egress or git history needed.

`tools/agent/worktree.sh new f40-coarse-candidates`, `tools/agent/dispose.sh`
before handing back, plus the two stray-worker checks in `AGENTS.md`. Never set
`TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Report

`founder docs/REPORT-F40.md`, machine-readable first, `<X>` being `A` and `B`:

```
F40_MAIN_APPEND_LOOPS=<number>
F40_A_EQUALITY=PASS | FAIL
F40_A_APPEND_LOOPS=<number>
F40_A_SHAPE=CHANGED | UNCHANGED
F40_A_ANALYSED_P95_MS=<number>
F40_A_UNANALYSED_REGRESSION=<ratio>
F40_A_STATEMENT_BELOW_3000_MS=YES | NO
F40_A_STATEMENT_BELOW_2000_MS=YES | NO
F40_B_… (same six)
F40_RECOMMENDED_NEXT=A | B | NEITHER
```

Then the conditions block; both candidates' SQL hashes; the equality witnesses;
the six controls red and restored; the timing tables with `timingSource` and the
realised ABBA order; and a node table per candidate **ranked by inclusive
cumulative time and buffers, never filtered by output rows** — every node with
`Actual Loops > 0` and inclusive time ≥ 50 ms. And **what you could not do.**

`NEITHER` is a correct and useful answer. F39 returned one and it closed a
direction in a single round.

## Ask first

Stop and ask before changing anything under `apps/api/src/` or `packages/`,
proposing a schema, index or statistics change, adding a dependency, or if this
brief contradicts `AGENTS.md` or a package `AGENTS.md`.

## What this round may not conclude

Nothing about x86_64, a third template, or pilot readiness. It does not touch
F37's C3 result — p95 `6,021.727 ms` on the *fast* plan under five concurrent
submits — which is a second, independent problem and the one that decides an
18-unit month-end. And it does not settle the plan flip itself: this round
removes or reshapes work, it does not fix a cardinality estimate.
