# BRIEF F44 — land B2, with the gate D66 replaced and the legs F43 never reached

**Version 3.** v1 (`d161156`) and v2 (`dad3bd7`) were each reviewed and each
returned `NO-GO` — six blockers then one, plus five advisories, **all upheld
after I checked them against the source**. Two review rounds is this project's
limit, so v3's corrections are inline and this version ships. Implementation round. Target model: **terra**.
`apps/api/src/data/binding.repository.ts` is a danger zone (`AGENTS.md`), so
every line is reviewed by hand and a defect found in that file outside the one
CTE below is **reported, not fixed**.

## Revision

This is **v3**. Written against `dad3bd7` on `main`; the commit adding this
revision sits on top, and it adds only this document and a correction to D66.

F43's evidence is already merged: the committed before-states under `founder docs/F43-baseline/`,
the comparator, and `REPORT-F43.md`.

## Why this round exists, and what changed since F43

F43 applied B2 and stopped at a pre-committed gate. **Terra was right to stop,
the measurement was correct, and I reproduced it myself.** What was wrong was
the gate.

| | main | B2 |
|---|---|---|
| probes | 381,570 | 381,570 |
| unanalysed median | 714.689 ms | 709.138 ms |
| analysed median | 5,102.838 ms | **290.108 ms** |

B2 is faster than `main` in **both** statistics states. It failed on two gates I
wrote badly:

- **P1** rejected it on a probe count B2 does not move on this workbook.
  **v1 described that counter wrongly and D66 inherited the error; both are
  corrected here.** `factPartitionProbes` does *not* sum `Actual Loops` over
  every fact partition. It filters to nodes whose predicates mention
  `fiscal_year`, takes the **maximum** loop count per partition, then sums those
  maxima (`resolve-bindings.measurement-support.ts:425-443`, `:472`). It is an
  F29-era counter, not a cost measure for the coarse branch, so it sits flat
  while that branch collapses.
- **P2** rejected it for being asymmetric *in the good direction*.

**The founder decided on 2026-08-30** to accept the 2.44 asymmetry and replace
the gate's form. That decision is `D66` in
`founder docs/ENGINEERING-DECISIONS.md` — read it before starting. The number
1.25 is unchanged; the *shape* is directional now, and the absolute-wall leg
stands beside it.

**Say the cost out loud, because this round must not pretend otherwise.** The
gate's form was chosen after B2's numbers were known, so **performance is no
longer a blind acceptance test for B2.** Accepting B2 is a recorded founder
decision. **What F44 gates on is correctness**, and the performance legs are
kept as *regression bars for the future* plus a floor that a silently worse
candidate would still hit.

## The two quantities

- **What we want to learn:** does B2, as product source, give byte-identical
  answers to the ones `main` gives today — on both seeded workbooks, both
  statistics states, the pinned consolidated read, and the write path?
- **What we will measure:** equality against the **committed** `F43-baseline/`
  documents, plus the directional and absolute performance legs, plus the two
  F34 guards and the snapshot-arm product test.
- **What makes them the same:** the before-states in `F43-baseline/` were
  produced on `main` at `ff9f95b` through the product path, and `main` has not
  moved a line of product source since. **Prove that** — see G0.

## What changes — one CTE

`coarse_candidates` (`binding.repository.ts:634-672`): replace the
`JOIN fact_value fv` with a `LATERAL` subquery selecting
`DISTINCT ON (source_type, component_key, currency_code)` ordered
`valid_from DESC, fact_id DESC`, keeping the **entire predicate unchanged**, and
emit `1::bigint AS ordinal` in place of the `row_number()` window.
`coarse_values` (`:675-679`) still filters `ordinal = 1 AND is_void = FALSE` and
**is not edited**.

`LEFT JOIN LATERAL` is already this file's idiom — `binding.repository.ts:854` —
and appears four more times in `apps/api/src/data/`. **Copy the neighbour.**

**Two traps, both of which cost me time when I applied this by hand:**

- **The same `row_number()` block appears twice.** `candidates` (`:546`) has one
  and `coarse_candidates` (`:634`) has the other. Scope your edit to the coarse
  CTE by its boundaries, not by a text match.
- **Keep the CTE's closing `),`.** Dropping it produces
  `syntax error at or near "coarse_values"`, which reads like a problem in the
  next CTE rather than in yours.

**The predicate must survive verbatim, including this line:**

```sql
OR (es.snapshot_id IS NOT NULL AND fv.snapshot_id = es.snapshot_id)
```

That arm is the subject of P6.

## G0 — the before-states must still describe `main`

Before anything else: re-run `F43-baseline/`'s comparator against unmodified
`main` and require every document to match. The baselines were measured at
`ff9f95b`; `main` is now `32894f7`, and although no product source moved between
them, **a baseline nobody re-checked is an assumption.** If any document
disagrees, stop and report — do not regenerate it. A regenerated baseline
proves nothing, because the thing it would be regenerated from is the thing
under test.

## Pre-committed criteria

**P1 — probes. `STRUCTURAL_CEILING` stays `460_000`, and this is deliberate.**

Do not tighten it and do not reject on it. F43 established that B2 leaves the
count at 381,570, for the reason corrected above.

**Report two new figures instead, and keep three counters apart.** v1 asked for
one and called it F38's number; they differ by a factor of five. I recomputed
this from the committed artefact without running SQL:

| counter | on F38's fixture (`F38-results/c1-edge-analysed.json`) |
|---|---|
| `factPartitionProbes` — legacy, `fiscal_year`-filtered, max per partition then summed | — |
| coarse **`Append`** executions | **846,279** ← the number F38 published |
| the five partition scans beneath that `Append`, summed | **4,231,395** |

So report, for `main` and for B2 on the seeded `CASHFLOW_DEMO` workload:

- `F44_COARSE_APPEND_LOOPS_*` — the `Actual Loops` of the `Append` node inside
  the `coarse_candidates` subtree;
- `F44_COARSE_SCAN_LOOPS_*` — the summed `Actual Loops` of the `fact_value_*`
  scans beneath it.

**Define the subtree locator and fail closed.** Say how you identify the
`coarse_candidates` subtree in the plan — a CTE node name, a distinguishing
predicate — and if the locator cannot find exactly one such subtree, report
`F44_COARSE_LOCATOR=AMBIGUOUS` and route the round to `INCONCLUSIVE` rather than
printing a number from the wrong subtree. B2 replaces the window with a
`LATERAL`, so the subtree's shape changes between the two sides; a locator that
works on `main` and silently matches nothing on B2 would print `0` and read as a
triumph.

Both are **reported, not gated** — no threshold, because nobody has seen these
numbers on this workload and inventing one would be the post-hoc habit again. A
later round may commit a ceiling once they exist.

**P2 — the directional sensitivity gate, per D66.**

```
analysedMedianMs ÷ unanalysedMedianMs ≤ 1.25
```

Commit `RATIO_CEILING = 1.25` in that directional form in
`resolve-bindings.characterization.integration.test.ts`. Today the value is 10
and `main` scores 7.14; B2 scored 0.409 in F43 and in my own reproduction, so
the committed guard tightens **8×** while leaving roughly 3× of headroom.
**Report the observed value and its margin** — a guard nobody watches the margin
of fails on a date of its own choosing.

**P2b — the absolute wall.**

```
max(B2 unanalysedMedianMs, B2 analysedMedianMs) ÷ main unanalysedMedianMs ≤ 1.25
```

Same session, same machine, same workload, **`main` measured by you in that
session** — not my numbers above.

**Provenance, corrected.** v1 cited `BRIEF-F30.md:201`; that line is the
`getCellHistory` leg. F30's bounded-regression leg is `:202`, and it compares
**each candidate cell against its corresponding `main` cell**, which is not this
formula. The worst-candidate-state ÷ good-`main`-state form comes from F29's
history: it is the leg that killed `binding_period AS NOT MATERIALIZED`
(`REPORT-F29-R3.md:10-12`) when that candidate made both states about 25×
slower while the ratio looked excellent. The formula stands; only the citation
was wrong.

It is a **hard gate**: fail it and the verdict is `B2_REJECTED`, whatever else
passed — **provided the timing is valid.** See P8.

**P3 — equality against the committed before-states. Answer identity and source
identity are separate things, and v1 conflated them.**

`resolve-bindings.f43.baseline.ts:93` throws when
`expected.compiledSqlSha256 !== actual.compiledSqlSha256`, **inside the same
check as the resolution**, and the pinned product test compares the whole
artefact the same way (`resolve-bindings.f43.product.integration.test.ts:509`).
B2 changes the SQL by design. **So v1 was unrunnable: a perfectly correct B2
fails P3 and P6 because its SQL text differs, and the verdict would print
`B2_REJECTED` for a divergence that does not exist.**

Split them:

- **Answer identity** — `canonicalResolutionSha256`, the canonical resolution,
  and `canonicalParametersSha256` — compared against the frozen
  `F43-baseline/` document. This is what P3 gates on.
- **Source identity** — `compiledSqlSha256` — validated **separately**, against
  the committed current-hash file introduced by P5.

G0 keeps the historical SQL check, because there `main` is unmodified and the
old hash is exactly what should appear.

Byte equality of the canonical resolver output and input witnesses, B2 versus
`F43-baseline/`, on:

- `CASHFLOW_DEMO` (`…802`), both statistics states;
- `DEBT_PLAN` (`…804`, 37 bindings), both statistics states — **but see below,
  the committed document does not currently hold two states**;
- the pinned consolidated read.

**`F43-baseline/debt-plan.json` mislabels one of its states, and G0 would
reproduce the mistake faithfully.** `captureCase` captures the unanalysed state,
runs `ANALYZE entity_edge`, then captures the analysed state
(`resolve-bindings.f43.baseline.integration.test.ts:40-42`). The test then calls
`captureCase` for `CASHFLOW_DEMO` and for `DEBT_PLAN` **on the same database**,
in that order (`:67-68`). So `DEBT_PLAN`'s "unanalysed" capture happens after
`CASHFLOW_DEMO` already analysed `entity_edge`: **both of its captures are
analysed**, and F44 would have claimed two-state coverage it does not have.

Fix the capture: take both templates' unanalysed states first, then `ANALYZE`,
then both analysed states — or give each template its own database. **Assert the
statistics state at each capture** rather than trusting call order.

**Preserve the historical artefacts and record the mislabelling** in the report;
regenerating `debt-plan.json` is permitted **for this defect only**, and the
report must show the old and new documents side by side with the reason.

On `CASHFLOW_DEMO` these invariants must survive: 101 bindings, 11 resolved
facts, 101 resolved periods.

**P4 — the write path.** Byte equality against
`F43-baseline/write-multi-currency.json` and
`F43-baseline/materialisation-witness.json`.

The blocking case is the one that carries the weight: a binding with
`currency_code = NULL`, no fact at its own period, and eligible ancestor facts
in **two** currencies. `binding.service.ts:788-793` counts the currency of every
fact row — coarse diagnostics included — **before** any `errorCode` handling, so
it raises `FACT_MULTIPLE_CURRENCIES` at severity `ERROR` (`:207`) and
`assertMaterialisationSucceeded` (`commit.service.ts:237`) **rejects the
submit**. Require `outcome = MATERIALISE_FAILED` and
`issueCodes = ['FACT_MULTIPLE_CURRENCIES']` identically before and after.

The materialisation witness is a **read-path observation** and the report must
label it as one. It is not write-path evidence.

**P5 — the F34 CI leg. Two hash checks, and the artefact's own identity.**

`f34.ts` throws on a compiled-SQL hash mismatch in **two** places — `:502` and
`:568-573` — and CI runs `pnpm -F api measure:f34` at `.github/workflows/ci.yml:83`.
After B2 both throw unless both are addressed. Fixing one leaves CI red at the
other.

`EXPECTED_SOURCE_REVISION = 'f8c22a0'` (`:32`) is stamped into every emitted
artefact as `sourceRevision` (`:361`), and the verifier only checks that the
field is non-empty — so a new plan would ship labelled as the old product
source.

- `resolve-bindings.f34.baseline.json` stays **frozen**. It is the record of the
  plan being removed, and `canonicalResolverOutputSha256` and
  `canonicalBindingPayloadSha256` must still match — B2 changes neither.
- Add **one new committed file** holding the *current* expected
  `compiledSqlSha256`. **Both** checks compare against it and still throw on a
  mismatch, so an accidental SQL change stays red; the baseline comparison is
  reported as a truthful `false`.
- Split the identities: the baseline's revision stays historical, the artefact's
  `sourceRevision` names the current one. Assert the emitted artefact no longer
  claims `f8c22a0`.

**P6 — the snapshot arm.** `F43-baseline/pinned-consolidated.json` and the
product integration test that reads it are already on `main`
(`apps/api/test/resolve-bindings.f43.product.integration.test.ts`). Under B2 it
must still return the exact binding as `#N/A`/`VND`.

**Watched-red:** remove **only** the snapshot arm and require that exact binding
and currency to change. **This is the one permitted temporary exception to the
scope line forbidding changes to the visibility predicate** — temporary, watched
red, restored **byte-identical**, never committed. Show the restored file
differing from `main` by the CTE change and nothing else.

**P8 — timing validity, which v1 had no notion of.**

Every timing observation set — `main` and B2, each statistics state — carries a
validity field. **The two header fields are aggregates: `VALID` only when both
of that side's constituent states are valid**, so a clean unanalysed run cannot
mask a noisy analysed one. A set whose `maxRelativeSpread` exceeds the existing `0.2` is
**`INVALID`**, and an `INVALID` set routes the round to `INCONCLUSIVE`
**before** any performance classification.

v1 said an out-of-spread reading "is not your change" and to move on. That is
half right and dangerously incomplete: it is a correct statement about
*attribution* and a wrong one about *usability*. An unstable `main` measurement
inflates P2b's denominator. Concretely — `main` observations
`[1000, 1000, 1600]` blow the spread ceiling, yet their median `1000` lets a
candidate at `1200 ms` pass P2b at `1.20`.

So: prior flakiness excuses the candidate, it does not license using the
number. **Do not loosen `0.2`, do not waive P7, and do not classify performance
from an `INVALID` set.** Re-run the set once; if it is still `INVALID`, say so
and stop there.

Every field the round did not reach because of an earlier stop is reported as
`NOT_RUN`, never as a pass and never as a failure.

**P7 — the suite.** `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`. `main`
today is 56 files / 290 tests including F43's merged additions.

## Machine-readable header

```
F44_G0_BASELINES_MATCH_MAIN=YES | NO
F44_PROBES_MAIN=<integer>
F44_PROBES_B2=<integer>
F44_COARSE_LOCATOR=RESOLVED | AMBIGUOUS
F44_COARSE_APPEND_LOOPS_MAIN=<integer>
F44_COARSE_APPEND_LOOPS_B2=<integer>
F44_COARSE_SCAN_LOOPS_MAIN=<integer>
F44_COARSE_SCAN_LOOPS_B2=<integer>
F44_UNANALYSED_MEDIAN_MAIN_MS=<3 dp>
F44_ANALYSED_MEDIAN_MAIN_MS=<3 dp>
F44_UNANALYSED_MEDIAN_B2_MS=<3 dp>
F44_ANALYSED_MEDIAN_B2_MS=<3 dp>
F44_TIMING_VALIDITY_MAIN=VALID | INVALID
F44_TIMING_VALIDITY_B2=VALID | INVALID
F44_DIRECTIONAL_RATIO_B2=<4 dp>
F44_P2=PASS | FAIL | NOT_RUN
F44_ABSOLUTE_WALL_RATIO=<4 dp>
F44_P2B=PASS | FAIL | NOT_RUN
F44_EQUALITY_CASHFLOW=PASS | DIVERGES | INVALID
F44_EQUALITY_DEBT_PLAN=PASS | DIVERGES | INVALID
F44_DEBT_PLAN_TWO_STATES=YES | NO
F44_EQUALITY_PINNED_CONSOLIDATED=PASS | DIVERGES | INVALID
F44_SOURCE_IDENTITY_CHECKED_SEPARATELY=YES | NO
F44_WRITE_OUTCOME_MULTI_CURRENCY=PASS | DIVERGES | INVALID
F44_MATERIALISATION_WITNESS_NA=PASS | DIVERGES | INVALID
F44_SNAPSHOT_ARM_GUARDED=YES | NO
F44_F34_HASH_GUARD_502=PASS | FAIL
F44_F34_HASH_GUARD_568=PASS | FAIL
F44_F34_SOURCE_REVISION_CURRENT=YES | NO
F44_F34_ARTIFACT_VALID=YES | NO
F44_RATIO_CEILING_COMMITTED=1.25
F44_SPREAD_OBSERVED=<values>
F44_DELIVERY_TEST=PASS | FAIL | UNAVAILABLE
F44_NEW_MAIN_SQL_SHA256=<hex>
F44_SUITE=PASS | FAIL
F44_VERDICT=B2_LANDED | B2_REJECTED | INCONCLUSIVE
```

## Verdict — exhaustive, in order; the first matching row decides

**Validity attaches to the evidence it belongs to, and to nothing else.** v2 put
timing validity and the subtree locator *above* every rejection row, so an
`INVALID` timing set erased a semantic counterexample that had already been
demonstrated on matching inputs. That is the proxy error again in a new
direction — one measurement's validity standing in for the whole body of
evidence — and it would have printed `INCONCLUSIVE` over a proved wrong answer.

A semantic `DIVERGES` established on verified matching inputs is **independent
of timing and of the locator**. Noisy milliseconds cannot unprove it.

| # | condition | verdict |
|---|---|---|
| 1 | any semantic field is `DIVERGES`, with G0 `YES` and source/input identity verified | **`B2_REJECTED`** |
| 2 | P2b `FAIL` **and** both timing validity fields `VALID` | **`B2_REJECTED`** |
| 3 | either timing validity field is `INVALID` | `INCONCLUSIVE` |
| 4 | `F44_COARSE_LOCATOR=AMBIGUOUS` | `INCONCLUSIVE` |
| 5 | `F44_G0_BASELINES_MATCH_MAIN=NO` | `INCONCLUSIVE` |
| 6 | any semantic field is `INVALID`, `F44_DEBT_PLAN_TWO_STATES=NO`, `F44_SNAPSHOT_ARM_GUARDED=NO`, or a control could not be watched red | `INCONCLUSIVE` |
| 7 | P2 `FAIL` | `INCONCLUSIVE` |
| 8 | P5 not satisfied — either hash guard, the source revision, or the artefact | `INCONCLUSIVE` |
| 9 | P7 `FAIL` | `INCONCLUSIVE` |
| 10 | everything above passes; delivery `PASS`, `FAIL` **or** `UNAVAILABLE` | **`B2_LANDED`** |

Row 1 requires its own validity conditions — G0 green and the input witness
verified — because a divergence measured against an unverified baseline is not
established either. Row 2 requires valid timing, because P2b *is* the timing.
Rows 3 and 4 catch missing evidence **only when no valid rejection already
stands**, which is what putting them below rows 1 and 2 means.

Semantic fields: `F44_EQUALITY_CASHFLOW`, `F44_EQUALITY_DEBT_PLAN`,
`F44_EQUALITY_PINNED_CONSOLIDATED`, `F44_WRITE_OUTCOME_MULTI_CURRENCY`,
`F44_MATERIALISATION_WITNESS_NA`. `INVALID` means the fixture could not be
built or the evidence is blind — say which.

**P2 sits at row 7, not among the rejections, and that is deliberate.** Its form was chosen
after B2's numbers were known (D66), so it cannot honestly reject the candidate
it was reshaped around. If B2 misses it, that is a surprise worth stopping for —
`INCONCLUSIVE`, and I decide. **P2b is the hard performance gate** because its
form and its number both predate B2.

Name in one line the row that decided.

**Never loosen a threshold in this brief.** D66 already spent the one loosening
this line of work gets, and it was the founder's to spend.

## Controls — watch each red, restore, paste both

1. **The comparator can see a wrong answer — and v1's version could not.**
   The tie reversal changes which fact the coarse branch selects, but that
   branch emits only `binding_id`, `currency_code` and `#N/A`
   (`binding.repository.ts:675-679`): **selecting a different non-void row at the
   same coordinate changes nothing observable.** Worse, under v1 the control
   would have gone red anyway — because the SQL hash changed (finding 1) — and
   that red would have falsely certified semantic sensitivity.

   So build the distinguishing data first. Add committed product-path fixtures,
   following F40's witnesses (`resolve-bindings.f40.ts:889`):

   - **older non-void, newer void** at one coordinate — correct ordering yields
     no row, the wrong one yields `#N/A`;
   - **equal `valid_from`, larger `fact_id` void** — the tie the reversal
     actually flips.

   Note the existing fixture constructor always sets `is_void: false`
   (`resolve-bindings.f43.product.integration.test.ts:274-287`), which is why
   neither case exists today. Then require the wrong ordering to change the
   **semantic output**, with source identity excluded from the comparison.
2. **The plan you measured is the workload you claim.** Record
   `compiledSqlSha256` **and** `canonicalParametersSha256`
   (`resolve-bindings.measurement-support.ts:534`) **and** the template version
   id **and** the binding count, together. Red-case: a different binding payload
   through the same compiled SQL, and require the witness to refuse.
3. **The snapshot arm is guarded.** P6's watched-red, on the exact binding.
4. **The multi-currency case really blocks.** Seed only one ancestor currency
   and require the submit to succeed. If both variants submit fine, the control
   is blind and `F44_WRITE_OUTCOME_MULTI_CURRENCY` is `INVALID`.
5. **Both F34 hash guards fire.** One watched-red per check — `:502` and
   `:568-573` — plus the assertion that the emitted `sourceRevision` is no
   longer `f8c22a0`.
6. **The new `RATIO_CEILING` can fail.** Set it temporarily below the observed
   value, watch the characterisation test go red, restore. A committed ceiling
   nobody has seen fire is not a guard.
7. **P2b's own arithmetic and boundary.** P2b is now the only hard performance
   gate and v1 gave it no control at all. A `min` written where `max` belongs
   would accept this concrete regression:

   ```
   main unanalysed = 715 ms · B2 unanalysed = 2,000 ms · B2 analysed = 300 ms
   directional P2   = 0.150  passes
   correct P2b      = 2.797  rejects
   min-based P2b    = 0.420  passes
   ```

   Equality would not catch it, and neither would Control 6. **Name an
   executable test**, feed it that slow-unanalysed/fast-analysed case, and watch
   it reject; then check the `1.25` boundary itself from both sides.
8. **An `INVALID` timing set stops the round — but only the performance part of
   it.** Two cases, and the second is the one v2 got backwards:

   - invalid timing, everything else clean → `INCONCLUSIVE`;
   - invalid timing **plus** a valid semantic counterexample → `B2_REJECTED`.

   Assert both.

**`fact_value` is INSERT-only (rule #1).** Every negative control omits rows
during fixture construction or inserts a new row; **none deletes a fact.**

## The known flake — what it excuses, and what it does not

`MAX_UNANALYSED_SPREAD = 0.2`
(`resolve-bindings.characterization.integration.test.ts:124`) is already flaky on
a loaded machine. On `main`, before anything changed, two of my runs scored
`0.571` and `0.011`; `0.571 > 0.2` fails that assertion.

**This failure has occurred on `main`, before any candidate existed. Do not
attribute a new occurrence to your change without comparable evidence — and do
not attribute it away either.** A baseline failure proves the problem *can*
predate B2; it does not prove B2 cannot introduce or amplify variance. v2 said
flatly "it is not your change", which is an exoneration nothing supports.

Either way it is **not** permission to use the reading. P8 governs what happens next: an
out-of-spread set is `INVALID`, and the round reports `INCONCLUSIVE` rather than
classifying performance from it. Do not loosen `0.2`.

## What the committed guard cannot catch, said plainly

P2 goes into CI as a committed directional ceiling. **P2b does not, and this
round does not implement one.** It needs a same-session `main` measurement, and
a committed millisecond baseline in CI would be flakier than the assertion
above. That is a scope decision, not an impossibility: CI could run a pinned
base and the candidate under one protocol and compare them. v2 called it
impossible, which overstated the case. It is simply not built here.

So the standing CI guard **cannot detect a uniform slowdown** — a future change
making both statistics states equally slower passes the directional ratio. That
gap is real, it is why the absolute leg stays a round-level measurement, and it
is recorded here rather than left for someone to discover.

## Delivery test — diagnostic

B2 adds no path, so `AGENTS.md`'s "adding a path means adding its proof here"
does not apply. The reason to run it is R2: every number in F38–F44 comes from
an ARM64 laptop, and `deploy/delivery-test.sh:90-93` records the demo form —
101 bindings, 761 ms on an M4 — **tripping `submit_timeout` in the cluster on its
first run**.

Run it once on ingress port `18080`, because the founder's stack holds 8080, and
report the result and elapsed numbers. It **cannot change the verdict**. If your
machine has no k3d or Docker socket, report `UNAVAILABLE` with the reason and
stop on that step — do not work around it. That leg is then mine, read from CI
after the founder pushes, and the merge message will say so.

Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Scope

**May change:**

- `apps/api/src/data/binding.repository.ts` — the `coarse_candidates` CTE only.
- `apps/api/test/resolve-bindings.characterization.integration.test.ts` —
  `RATIO_CEILING` to the directional 1.25, and the coarse-loop reporting.
- `apps/api/test/measurements/resolve-bindings.f34.ts` — P5 only: both hash
  checks and the source-revision identity.
- `apps/api/test/measurements/resolve-bindings.f43.baseline.ts` and
  `apps/api/test/resolve-bindings.f43.baseline.integration.test.ts` — P3's
  answer/source split and the DEBT_PLAN capture ordering.
- `apps/api/test/resolve-bindings.f43.product.integration.test.ts` — the same
  split, plus Control 1's void and tie fixtures.
- `founder docs/F43-baseline/debt-plan.json` — **only** to correct the
  mislabelled statistics state, with both documents shown in the report.
- One new committed file holding the current expected `compiledSqlSha256`.
- New test and measurement files under `apps/api/test/`.
- `founder docs/REPORT-F44.md` and its results directory.

**May not change:** any other product source; `resolved_values`, `entity_scope`,
`coarse_values`, or the `#N/A` gate; the visibility predicate — **except** P6's
temporary watched-red break, restored byte-identical and never committed;
`STRUCTURAL_CEILING`; `MAX_UNANALYSED_SPREAD`; anything under `founder docs/F43-baseline/` **other
than `debt-plan.json`'s state correction**; `resolve-bindings.f34.baseline.json`; the F33–F43
measurement scripts; `AGENTS.md`; `CLAUDE.md`; any migration; anything under
`packages/`.

A defect found in `binding.repository.ts` outside the one CTE, or anywhere else
in a danger zone, is **reported, not fixed**.

## Machine

Docker socket and a PostgreSQL your fixture can create databases in. **The
founder's primary stack is up on 5432, 8080, 8081 and 9000 — do not stop it.**
Use `127.0.0.1:15432` and delivery ingress `18080`. Node `22.18.0`.

`tools/agent/worktree.sh new f44-resolver-b2`, then `tools/agent/dispose.sh` and
the two stray-worker checks in `AGENTS.md` before handing back.

## Report

`founder docs/REPORT-F44.md`: the machine-readable block first, then the
conditions, the diff of the CTE, G0's result, all three equality witnesses,
both write-path documents, the **eight** controls red and restored, the two
coarse-loop figures for `main` and B2 with the subtree locator you used, the
`debt-plan.json` correction with both documents, the observed margin on the new
`RATIO_CEILING`, the delivery-test result, the verdict row that decided, and
**what you could not do.**

## Ask first

Stop and ask before: changing anything outside the "may change" list; touching a
migration; adding a dependency; altering **any** threshold, including the ones
D66 just set; regenerating any `F43-baseline/` document **other than the
`debt-plan.json` statistics-state correction this brief authorises**; or if this brief
contradicts `AGENTS.md` or a package `AGENTS.md`. **Stopping on a contradiction
is the behaviour this project most wants** — F43 stopped correctly and that
round was a success, not a failure.

## What this round may not conclude

It says nothing about **x86_64 timing** beyond one diagnostic delivery-test run,
nothing about the **plan flip's trigger** (auto-analyse fires around the fourth
hierarchy version), and nothing about **concurrency** — F37's C3 measured p95
`6,021.727 ms` on the *fast* plan under five concurrent submits, and no round in
the F38–F44 line has touched it. Eighteen units submitting at period end is the
pilot's real shape, and B2 landing does not answer it.


## Changed from v1

Six blockers and two advisories, all upheld after I checked each against the
source. The first made the round unrunnable.

1. **The comparator treated source identity as answer identity.**
   `resolve-bindings.f43.baseline.ts:93` throws on a `compiledSqlSha256`
   mismatch inside the same check as the resolution, and the pinned product
   test compares the whole artefact (`:509`). B2 changes the SQL by design, so a
   perfectly correct candidate would have been reported `B2_REJECTED` for a
   divergence that does not exist. P3 now splits the two, and both comparators
   are in scope.
2. **Control 1 was blind, and would have gone red for the wrong reason.** The
   coarse branch emits only binding, currency and `#N/A`
   (`binding.repository.ts:675-679`), so reversing the tie changes nothing
   observable; the existing fixture constructor never sets `is_void: true`
   (`resolve-bindings.f43.product.integration.test.ts:274-287`). Under v1 the
   control would have reddened on the SQL hash and falsely certified semantic
   sensitivity. Void and tie fixtures added, following
   `resolve-bindings.f40.ts:889`.
3. **`F43-baseline/debt-plan.json` mislabels a statistics state.** `captureCase`
   analyses between its two captures (`:40-42`) and the test reuses one database
   across both templates (`:67-68`), so DEBT_PLAN's "unanalysed" capture is
   analysed. G0 would have reproduced that faithfully while F44 claimed
   two-state coverage. Capture order fixed, state asserted at each capture, the
   correction scoped and reported.
4. **An invalid timing set could decide the verdict.** v1's flake paragraph
   excused attribution and accidentally licensed use: `main` at
   `[1000, 1000, 1600]` blows the spread ceiling yet its median lets a 1,200 ms
   candidate pass P2b at 1.20. P8 adds validity fields, `NOT_RUN` states, and
   routes an `INVALID` set to `INCONCLUSIVE` before any performance
   classification.
5. **P1's counter description was wrong and D66 inherited it.**
   `factPartitionProbes` filters on `fiscal_year` predicates and sums the
   **maximum** loops per partition (`measurement-support.ts:425-443`, `:472`).
   And F38's `846,279` is the coarse `Append` executions, not the summed
   partition scans — I recomputed the committed artefact: those five scans sum
   to `4,231,395`, a factor of five out. Three counters are now named
   separately, both are reported, and the subtree locator must fail closed.
6. **P2b had no control at all**, while being the only hard performance gate. A
   `min` for a `max` would accept a candidate at 2,000 ms unanalysed and 300 ms
   analysed. Control 7 names an executable test and both sides of the boundary.
7. *(advisory, taken)* The committed CI guard cannot detect a uniform slowdown;
   said plainly in its own section rather than implied by the phrase
   "regression bars for the future".
8. *(advisory, taken)* P2b's provenance is F29's history, not `BRIEF-F30.md:201`
   — which is the `getCellHistory` leg. F30's bounded-regression leg is `:202`
   and compares each candidate cell to its own `main` cell.


## Changed from v2

One blocker and three advisories, all upheld. The blocker was my own
overcorrection of a v1 finding.

1. **Validity of one measurement was standing in for validity of all the
   evidence.** v2 put timing validity and the subtree locator above every
   rejection row, so this internally consistent result printed `INCONCLUSIVE`:

   ```
   G0 = YES · source and input identity verified
   pinned consolidated equality = DIVERGES (expected #N/A/VND, observed no fact)
   main timing validity = INVALID
   ```

   Correctness there is not inconclusive — B2 returns the wrong answer on
   matching inputs, and noisy milliseconds cannot unprove it. A valid semantic
   `DIVERGES` now rejects independently; P2b rejects only from valid timing;
   missing evidence routes to `INCONCLUSIVE` only when no valid rejection
   already stands. Control 8 asserts both cases.

   Fixing a proxy by inverting it is still a proxy. This is the second time in
   this brief's life I have corrected one error into its mirror image.
2. *(advisory, taken)* "If it goes red, it is not your change" is an exoneration
   nothing supports. A baseline failure proves the problem *can* predate B2, not
   that B2 cannot amplify it. Replaced with an instruction not to attribute in
   either direction without comparable evidence.
3. *(advisory, taken)* D66 still credited `BRIEF-F30.md:201` for the
   absolute-wall formula. Corrected there as it was in the brief: `:201` is the
   `getCellHistory` leg, F30's regression leg at `:202` is per-cell, and the
   formula's provenance is F29's history. The authorised formula is unchanged.
4. *(advisory, taken)* "No honest way to put P2b in CI" overstated it. A paired
   base-and-candidate CI measurement is possible; it is simply not built in this
   round. Said that way instead.
5. Housekeeping from the checklist: the stale "P2 sits at row 5" now reads row
   7; the two timing-validity header fields are defined as aggregates, `VALID`
   only when both constituent states are; and the blanket Ask-first sentence now
   names the `debt-plan.json` exception this brief authorises.
