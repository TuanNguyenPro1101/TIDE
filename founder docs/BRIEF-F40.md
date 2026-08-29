# BRIEF F40 — two candidates for the coarse diagnostic, measured side by side

**Version 3.** v1 (`54b3284`) and v2 (`b368072`) were each reviewed and each
returned `NO-GO` — eight findings then seven, all fifteen upheld. Three were
confirmed against the artifacts rather than conceded. Two review rounds is this
project's limit, so v3's corrections were made inline and this version ships. What changed is listed at the end. The founder opened architectural change on 2026-08-29 after F39.
This round still changes **no product source**: it measures two candidates in a
measurement file so the architectural decision is made on numbers.

## Revision

Written against `77a13bd` on `main`; `54b3284` carried v1, `b368072` carried v2,
and the commit adding this v3 sits on top.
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
- **What we will measure:** for the fact-partition scan nodes **inside the
  coarse subtree only**, their executed loop count, inclusive cumulative time and
  shared block counts; plus statement p95 — each for main and both candidates, in
  the same run.
- **What makes them the same:** loops are the multiplier behind the `10,155 ms`
  the coarse `Append` costs, time and buffers say whether each loop got cheaper,
  and p95 says whether any of it paid. F38 measured `846,279` and F39's candidate
  measured `846,279` **to the digit** while p95 moved 1.5%, so timing alone cannot
  separate "did nothing" from "did something that did not pay" — and loops alone
  cannot either, since fewer loops each reading more can be slower.

**There are two fact-partition `Append` nodes in this plan and you must not
confuse them.** In `F38-results/c1-edge-analysed.json`:

| subtree | loops | what it is |
|---|---:|---|
| `Plan.Plans[10]…` | `91,637` | normal resolution (`resolved_values`) |
| `Plan.Plans[13]…` | `846,279` | **the coarse diagnostic** |

Only the second is this round's subject.

**Extraction rule, and it must survive a rewrite that inlines `coarse_values`:**
identify the diagnostic branch as the `UNION ALL` member whose raw `Output`
contains the literal `'#N/A'::text`. In `F38-results/c1-edge-analysed.json`
exactly one member carries it, and it is `Plan.Plans[13]`. **Fail closed on zero
or more than one such member.** For candidate A the diagnostic branch is
statement 2 by identity, not by search.

Then:

- take **inclusive time and shared blocks from the branch root**, once —
  summing a node with its own descendants double-counts both;
- **enumerate every leaf `fact_value_*` scan inside that branch separately** and
  report each one's loops.

A candidate that no longer contains an `Append` there has changed topology,
which is a valid outcome and not an extraction failure — report the replacement's
leaf scans, and say plainly that its loop count is **not commensurable** with
main's `846,279` when the topology differs.

v1 pointed at "the `UNION ALL` member fed by `coarse_values`", which stops being
findable the moment a candidate inlines that CTE, and F39's
`coarseCandidateRows()` (`resolve-bindings.f39.ts:389`) takes the first
qualifying member and is not safe for a new topology.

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

Statement 1 resolves everything except the coarse `UNION ALL` branch. **If the
unresolved set is empty, stop** — no second statement. Otherwise statement 2
performs the coarse lookup for **only those ids**, passed as a parameter.

**The set is defined, not described:** sorted `all input binding ids − distinct
binding ids appearing in statement 1's FACT rows`. Persist it, hash its
parameter encoding, and **assert statement 2 received exactly that set**. Without
this, A can quietly shrink its own workload: dropping an unresolved binding that
has no ancestor fact changes no output, so equality stays green while the loop
count and p95 improve. Red case: remove one such binding and confirm equality
stays green **while the set guard fails**.

**Merge contract, exactly:** both statements return the **original raw union row
shape**; concatenate the raw rows; then apply **one** shared canonical mapper
reproducing `binding.repository.ts:738-759` — the `value_num` normalisation and
the `errorCode` restriction at `:747` — **once**, over the concatenation. v1 said
only "rows are merged", which lets a candidate pass the seeded fixtures while
handling a different error code or a duplicate binding differently.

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
coordinates, not to the ancestor product.

`DISTINCT ON`, `LATERAL` and a semi-join are three different experiments that can
produce materially different plans, and v1 called them one candidate. That is
wrong in a way that matters: a failed arbitrary pick cannot justify
`NEITHER` for forms never run, and trying several then keeping the best is
post-measurement selection.

So: **write a preflight manifest before any timing runs** — a committed file
naming each variant `B1`, `B2`, … with its exact structural recipe, not a family
name. "`DISTINCT ON`", "`LATERAL`" and "semi-join" are families; the manifest
must say what the SQL does. The verifier reads that manifest and **refuses any
variant not named in it**, so treatment selection provably precedes results.

Report every variant separately with its own equality, loops, time, buffers and
p95. Do not generalise one form's result to another, and do not add a form after
seeing a result.

**A verdict may never close a form that was never run.** Report
`F40_ATTEMPTED_VARIANTS` and use `NEITHER_TESTED` — not `NEITHER` — when the
attempted variants all failed; the machine header must not read as though
unattempted forms were rejected.

The brief does not prescribe the SQL because F39 prescribed a rewrite PostgreSQL
declined to honour. It does require that each form's numbers be reported on its
own line.

## Pre-committed criteria — fixed now, before any measurement

**Equality gates everything**, per candidate, in both statistics states, and on
the coarse-emitting fixture F39 built. Compare FACT and PERIOD rows as sorted
canonical JSON with a SHA-256 witness per side. **A candidate that fails equality
publishes no timing number** and is reported as failed — a faster query that
answers differently is a defect, not a candidate.

Then, per candidate:

- `F40_<X>_COARSE_LOOPS`, `F40_<X>_COARSE_INCLUSIVE_MS`, `F40_<X>_COARSE_BLOCKS`
  — for the fact-partition scans inside the coarse subtree.
- `F40_<X>_SHAPE` is `CHANGED` on **exact structural inequality** against main's
  `846,279`, and `UNCHANGED` only on exact equality. That count reproduced to the
  digit across F38 and F39: it is a deterministic structural quantity, not a
  noisy timing one, so a 5% band would have labelled a real 41,468-loop reduction
  "unchanged". v1 had that band; it is gone.
- `F40_<X>_MATERIAL_LOOP_REDUCTION` = `1 − candidate loops ÷ main loops`,
  reported separately as a materiality figure and never used to decide `SHAPE`.
- `F40_<X>_ANALYSED_P95_MS` and the same for unanalysed, measured against main in
  the same run.
- `F40_<X>_BELOW_3000_MS` and `F40_<X>_BELOW_2000_MS`, beside
  `F40_<X>_TIMING_SOURCE` so a reader knows whether the number is statement time
  or candidate A's whole resolver path. Statement time is a lower bound on detail
  latency, so `YES` means "not yet ruled out", never "meets the promise".
- `F40_<X>_UNANALYSED_REGRESSION` = candidate p95 ÷ main p95 in the same run.
  **> 1.20 is a `FAIL`** regardless of the analysed gain.

**Timing protocol, pre-committed: measure each candidate against main
pairwise**, never in one multi-variant rotation. Each pair — main against exactly
one candidate — runs on its **own fresh database**, two discarded warm-ups then
**20 recorded observations** each, nearest-rank p95, in **ABBA order**
(`main, candidate, candidate, main` repeated). Compare candidates to each other
only through their **normalised ratio to their own pair's main**.

v1 asked for a round-robin that rotated only the starting variant, which does not
balance predecessors at all: over 20 cycles of `main, A, B1` the pair `A→B1`
occurs 14 times and `B1→A` 7, so order effects stay attached to specific
variants. ABBA over a pair is balanced by construction, and it is what F39
already implements.

For candidate A, report statement 1 and statement 2 separately **and an outer
timer wrapping the entire `REPEATABLE READ` invocation** — transaction open, both
statements, the unresolved-set computation between them, and commit. **The outer
timer is what every threshold uses.** The sum of two statement times is a lower
bound on A's cost, not A's cost.

**That quantity is not statement time, so it is not labelled `STATEMENT`.**
Candidate A's `timingSource` is `RESOLVER_PATH`; main and every B form are
`STATEMENT`. The threshold fields are named `F40_<X>_BELOW_3000_MS` and
`F40_<X>_BELOW_2000_MS` accordingly. v1 required `STATEMENT` on a measurement
that wraps a transaction and a JavaScript computation.

**One function, both purposes.** The controls and the timed observations must
call the **same** `runCandidateA()`; a standalone isolation probe can pass while
the timed path uses a different transaction wrapper. Every A observation records
`transactionIsolation`, and the red case runs that same function under
`READ COMMITTED`.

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
   Every candidate must pass it. Red case: a candidate with the coarse branch
   removed.

   **NEW — and this control did not exist:** neither the F37 C1 fixture nor
   F39's coarse fixture contains a single `is_void = TRUE` row. `is_void: true`
   appears only in `resolve-bindings.equality.ts:121` and
   `resolve-bindings.f33-equality.ts:121`, neither of which this round uses. So
   an implementation of B written as *"a non-void fact exists"* — the exact error
   the semantics section warns about — **passes every equality fixture currently
   available.** Add to the coarse fixture **two bindings, kept separate** so
   another qualifying coordinate cannot mask either:

   - **binding V1** — one ancestor coordinate with an **older non-void** row and
     a **newer void** row (`valid_from` strictly later). Expected: **no `#N/A`**.
   - **binding V2** — one ancestor coordinate with two rows at the **same
     `valid_from`**: the **lower `fact_id` non-void**, the **higher `fact_id`
     void**. Expected: **no `#N/A`**.

   V1 reddens an `EXISTS(non-void)` form. V2 reddens a form that drops
   `fact_id DESC` from the ordering. **Watch both go red independently**, then
   restore. v1 asked for "a tie" without saying which id is larger, which row is
   void, or what the expected output is — a round could seed two equivalent rows
   and truthfully claim the tie was covered.
5. **NEW — the isolation control, candidate A only.** Run A under
   `READ COMMITTED` with a fact inserted between the two statements and watch
   equality break; restore under `REPEATABLE READ` and watch it hold. Follow
   `REPORT-F33.md:85-91`. **A two-statement candidate with no isolation control
   is not measured, it is assumed.**
6. **NEW — the extractor picks the coarse branch, not merely some branch.**
   Absence is not attribution: a guard that only refuses an empty plan can still
   confidently report the normal-resolution scans. Give the extractor **three
   synthetic plans** and assert on each:

   - one containing **both** known `Append` nodes — `91,637` and `846,279` — and
     require it to select **only** the `'#N/A'::text` branch and return
     `846,279`;
   - one with **two** members carrying `'#N/A'::text`, and require it to refuse;
   - one **replacement topology** with no `Append` in the diagnostic branch but
     known leaf-scan counts, and require it to report those leaves and mark the
     count **not commensurable** with main's.

   Then the empty-plan red case. Restore each.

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
F40_MAIN_COARSE_LOOPS=<number>
F40_MAIN_ANALYSED_P95_MS=<number>
F40_MAIN_UNANALYSED_P95_MS=<number>

# repeated for each variant <X> in A, B1, B2, … :
F40_<X>_EQUALITY=PASS | FAIL
F40_<X>_ISOLATION=PASS | FAIL | NA        # NA for every variant except A
F40_<X>_COARSE_LOOPS=<number> | NA
F40_<X>_SHAPE=CHANGED | UNCHANGED | NA
F40_<X>_MATERIAL_LOOP_REDUCTION=<ratio> | NA
F40_<X>_COARSE_INCLUSIVE_MS=<number> | NA
F40_<X>_COARSE_BLOCKS=<number> | NA
F40_<X>_ANALYSED_P95_MS=<number> | NA
F40_<X>_UNANALYSED_P95_MS=<number> | NA
F40_<X>_UNANALYSED_REGRESSION=<ratio> | NA
F40_<X>_BELOW_3000_MS=YES | NO | NA
F40_<X>_BELOW_2000_MS=YES | NO | NA
F40_<X>_TIMING_SOURCE=STATEMENT | RESOLVER_PATH
F40_<X>_VALID=YES | NO
F40_<X>_ELIGIBLE=YES | NO

F40_ATTEMPTED_VARIANTS=<comma-separated variant names>
F40_RECOMMENDED_NEXT=<variant name> | NEITHER_TESTED | INCONCLUSIVE
```

`NA` is required wherever a gate stopped the measurement — a variant that fails
equality publishes no timing, so those fields are `NA`, not zero. v1 demanded
numbers it had elsewhere forbidden.

**The decision rule, in two independent stages.** v1 collapsed them and
produced two wrong answers: a variant that left the loop count untouched but cut
p95 from 10.3 s to 100 ms was **ineligible**, while a variant with more loops and
a 20 s analysed p95 was **eligible and recommendable** so long as the unanalysed
side held. Correctness gates; performance ranks; shape is a witness and never a
gate.

**Stage 1 — validity.** `F40_<X>_VALID=YES` requires `EQUALITY=PASS`,
`ISOLATION=PASS` where applicable, and every control green for that variant.
`VALID=NO` means the variant was not measured; its performance fields are `NA`
and it takes no part in stage 2.

**Stage 2 — ranking, over valid variants only.**
`F40_<X>_ELIGIBLE=YES` requires `analysed p95 < main's analysed p95` **and**
`UNANALYSED_REGRESSION ≤ 1.20`. `SHAPE`, `COARSE_LOOPS`, `COARSE_INCLUSIVE_MS`
and `COARSE_BLOCKS` are reported as diagnostic witnesses that explain *why* a
variant did or did not help; **none of them gates eligibility.**

3. `F40_RECOMMENDED_NEXT` is the eligible variant with the lowest analysed p95;
   ties break toward the lower `COARSE_LOOPS`.
4. If every variant is valid and none is eligible, the answer is
   `NEITHER_TESTED` with `F40_ATTEMPTED_VARIANTS` listing what actually ran.
5. `INCONCLUSIVE` when **no** variant reached `VALID=YES`, or when the run could
   not complete. Say which. v1 defined it so that it could never occur.

**Recommending a variant means "measure or design the product change next", never
"implement it".** Editing the resolver is Ask first and belongs to the founder.

A recommendation must be reproducible from the header alone. If it is not, the
header is missing a field and you should say so rather than explain it in prose.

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


## Changed from v1

1. **There are two fact-partition `Append` nodes**, not one — `91,637` loops for
   normal resolution and `846,279` for the coarse diagnostic. v1 named "the"
   Append. The measured quantity is now scoped to the coarse subtree
   structurally, and adds inclusive time and buffers, because loops alone cannot
   say whether each loop got cheaper.
2. **No fixture available to this round contains an `is_void = TRUE` row**, so a
   candidate B written as "a non-void fact exists" — the precise error the brief
   warns about — passed every equality check. The coarse fixture now needs an
   older-non-void/newer-void coordinate and a `fact_id` tie-break, with the wrong
   form watched red.
3. **Candidate A could shrink its own workload undetected:** dropping an
   unresolved binding with no ancestor fact changes no output. The unresolved set
   is now defined by formula, hashed and asserted, with a red case.
4. **A's merge contract is specified**: raw union row shape from both statements,
   concatenated, then one shared mapper reproducing `:738-759` exactly once.
5. **B was a family presented as one candidate.** Forms are enumerated `B1/B2/B3`
   before running and reported separately; no generalising, no adding a form
   after seeing a result.
6. **Timing protocol pre-committed** — two warm-ups, 20 observations,
   nearest-rank p95, balanced round-robin over all variants ("ABBA" only defines
   two). A's thresholds now use an **outer timer** around the whole repeatable-read
   invocation, not the sum of two statement times.
7. **`SHAPE` is exact structural inequality.** The 5% band would have called a
   41,468-loop reduction "unchanged" on a count that reproduced to the digit
   twice. Materiality moved to its own field.
8. **`RECOMMENDED_NEXT` has an explicit decision rule**, `NA` is permitted after
   a gated failure, `INCONCLUSIVE` exists, and the header carries the main
   baselines and A's isolation status so the recommendation is reproducible from
   the header alone.


## Changed from v2

Seven findings, all upheld. Fixed inline: two review rounds is the limit.

1. **The decision rule contradicted the brief's own measurement pair.** It gated
   eligibility on `SHAPE=CHANGED`, so a variant that cut p95 from 10.3 s to
   100 ms with unchanged loops was ineligible, while one with more loops and a
   20 s p95 was recommendable. Split into validity (correctness gates) and
   ranking (performance); shape is now a witness, never a gate. `INCONCLUSIVE`
   was also unreachable as defined.
2. **The extraction rule was not reproducible** once a candidate inlines
   `coarse_values`. The diagnostic branch is now identified by the `UNION ALL`
   member whose `Output` carries `'#N/A'::text` — exactly one does in F38's
   artifact — failing closed on zero or several, with inclusive time and blocks
   taken once at the branch root and leaf scans enumerated separately.
3. **The "balanced round-robin" was not balanced**: rotating the start of a
   cyclic order leaves `A→B1` occurring twice as often as `B1→A`. Replaced with
   pairwise ABBA against main on independent fresh databases, compared by
   normalised ratio.
4. **Candidate A's number is not statement time.** It is `RESOLVER_PATH`, the
   threshold fields are renamed, and the controls and the timed observations must
   call the same `runCandidateA()` so the isolation proof binds to the measured
   path.
5. **The tie fixture was indistinguishable.** Now two separate bindings with
   stated `fact_id` order, `is_void` per row and expected output, reddening
   `EXISTS(non-void)` and a dropped `fact_id DESC` independently.
6. **B forms were still chosen after the brief.** A preflight manifest is
   committed before timing and the verifier refuses any variant not in it;
   `NEITHER_TESTED` and `F40_ATTEMPTED_VARIANTS` replace a `NEITHER` that read as
   though unattempted forms had been rejected.
7. **Control 6 tested absence, not attribution.** Three synthetic plans now
   require the extractor to pick the coarse branch out of two, refuse two
   `#N/A` members, and handle a replacement topology.
