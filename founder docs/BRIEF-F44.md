# BRIEF F44 — land B2, with the gate D66 replaced and the legs F43 never reached

**Version 1.** Implementation round. Target model: **terra**.
`apps/api/src/data/binding.repository.ts` is a danger zone (`AGENTS.md`), so
every line is reviewed by hand and a defect found in that file outside the one
CTE below is **reported, not fixed**.

## Revision

This is **v1**. Written against `32894f7` on `main`; the commit adding this
brief sits on top, and it adds only this document and D66. F43's evidence is
already merged: the committed before-states under `founder docs/F43-baseline/`,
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
  `factPartitionProbes` sums `Actual Loops` over **every** fact partition in the
  whole statement (`resolve-bindings.measurement-support.ts:472`), not the
  coarse branch alone, so it stays flat while that branch collapses.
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
count at 381,570 because the metric spans the whole statement. Instead,
**report a new figure**: the summed `Actual Loops` of the fact-partition nodes
**inside `coarse_candidates` only**, for `main` and for B2, on the seeded
`CASHFLOW_DEMO` workload. That is the quantity F38 actually measured
(846,279 on F37's fixture) and nobody has ever measured it on this one.

It is **reported, not gated** — no threshold, because I have no honest way to
pre-commit one for a number nobody has seen. A later round may commit a ceiling
once it exists.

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

**P2b — the absolute wall, unchanged from `BRIEF-F30.md:201`.**

```
max(B2 unanalysedMedianMs, B2 analysedMedianMs) ÷ main unanalysedMedianMs ≤ 1.25
```

Same session, same machine, same workload, **`main` measured by you in that
session** — not my numbers above.

This is the leg that killed `binding_period AS NOT MATERIALIZED`
(`REPORT-F29-R3.md:10-12`) when it made both states about 25× slower while the
ratio looked excellent. It is a **hard gate**: fail it and the verdict is
`B2_REJECTED`, whatever else passed.

**P3 — equality against the committed before-states.** Byte equality of the
canonical resolver output and input witnesses, B2 versus `F43-baseline/`, on:

- `CASHFLOW_DEMO` (`…802`), both statistics states;
- `DEBT_PLAN` (`…804`, 37 bindings), both statistics states;
- the pinned consolidated read.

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

**P7 — the suite.** `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`. `main`
today is 56 files / 290 tests including F43's merged additions.

## Machine-readable header

```
F44_G0_BASELINES_MATCH_MAIN=YES | NO
F44_PROBES_MAIN=<integer>
F44_PROBES_B2=<integer>
F44_COARSE_LOOPS_MAIN=<integer>
F44_COARSE_LOOPS_B2=<integer>
F44_UNANALYSED_MEDIAN_MAIN_MS=<3 dp>
F44_ANALYSED_MEDIAN_MAIN_MS=<3 dp>
F44_UNANALYSED_MEDIAN_B2_MS=<3 dp>
F44_ANALYSED_MEDIAN_B2_MS=<3 dp>
F44_DIRECTIONAL_RATIO_B2=<4 dp>
F44_P2=PASS | FAIL
F44_ABSOLUTE_WALL_RATIO=<4 dp>
F44_P2B=PASS | FAIL
F44_EQUALITY_CASHFLOW=PASS | DIVERGES | INVALID
F44_EQUALITY_DEBT_PLAN=PASS | DIVERGES | INVALID
F44_EQUALITY_PINNED_CONSOLIDATED=PASS | DIVERGES | INVALID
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

| # | condition | verdict |
|---|---|---|
| 1 | any semantic field is `DIVERGES` | **`B2_REJECTED`** |
| 2 | P2b `FAIL` | **`B2_REJECTED`** |
| 3 | `F44_G0_BASELINES_MATCH_MAIN=NO` | `INCONCLUSIVE` |
| 4 | any semantic field is `INVALID`, `F44_SNAPSHOT_ARM_GUARDED=NO`, or a control could not be watched red | `INCONCLUSIVE` |
| 5 | P2 `FAIL` | `INCONCLUSIVE` |
| 6 | P5 not satisfied — either hash guard, the source revision, or the artefact | `INCONCLUSIVE` |
| 7 | P7 `FAIL` | `INCONCLUSIVE` |
| 8 | everything above passes; delivery `PASS`, `FAIL` **or** `UNAVAILABLE` | **`B2_LANDED`** |

Semantic fields: `F44_EQUALITY_CASHFLOW`, `F44_EQUALITY_DEBT_PLAN`,
`F44_EQUALITY_PINNED_CONSOLIDATED`, `F44_WRITE_OUTCOME_MULTI_CURRENCY`,
`F44_MATERIALISATION_WITNESS_NA`. `INVALID` means the fixture could not be
built or the evidence is blind — say which.

**P2 sits at row 5, not row 2, and that is deliberate.** Its form was chosen
after B2's numbers were known (D66), so it cannot honestly reject the candidate
it was reshaped around. If B2 misses it, that is a surprise worth stopping for —
`INCONCLUSIVE`, and I decide. **P2b is the hard performance gate** because its
form and its number both predate B2.

Name in one line the row that decided.

**Never loosen a threshold in this brief.** D66 already spent the one loosening
this line of work gets, and it was the founder's to spend.

## Controls — watch each red, restore, paste both

1. **The comparator can see a wrong answer.** Run P3 against a deliberately
   wrong candidate — the `fact_id ASC` tie reversal — and require it to report
   `DIVERGES`.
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

**`fact_value` is INSERT-only (rule #1).** Every negative control omits rows
during fixture construction or inserts a new row; **none deletes a fact.**

## The known flake, so you do not spend a round-trip on it

`MAX_UNANALYSED_SPREAD = 0.2`
(`resolve-bindings.characterization.integration.test.ts:124`) is already flaky on
a loaded machine. On `main`, before anything changed, two of my runs scored
`0.571` and `0.011`; `0.571 > 0.2` fails that assertion. **If it goes red, it is
not your change.** Report the observed spread and move on. Do not loosen it.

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
- One new committed file holding the current expected `compiledSqlSha256`.
- New test and measurement files under `apps/api/test/`.
- `founder docs/REPORT-F44.md` and its results directory.

**May not change:** any other product source; `resolved_values`, `entity_scope`,
`coarse_values`, or the `#N/A` gate; the visibility predicate — **except** P6's
temporary watched-red break, restored byte-identical and never committed;
`STRUCTURAL_CEILING`; `MAX_UNANALYSED_SPREAD`; anything under
`founder docs/F43-baseline/`; `resolve-bindings.f34.baseline.json`; the F33–F43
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
both write-path documents, the six controls red and restored, the coarse-loop
figures for `main` and B2, the observed margin on the new `RATIO_CEILING`, the
delivery-test result, the verdict row that decided, and **what you could not
do.**

## Ask first

Stop and ask before: changing anything outside the "may change" list; touching a
migration; adding a dependency; altering **any** threshold, including the ones
D66 just set; regenerating a `F43-baseline/` document; or if this brief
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
