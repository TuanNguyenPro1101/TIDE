# REPORT F43 — B2 product-source gate

```
F43_PROBES_MAIN=381570
F43_PROBES_B2=381570
F43_STRUCTURAL_CEILING_SET=38157
F43_P1=FAIL
F43_UNANALYSED_MEDIAN_MAIN_MS=NOT_RUN_AFTER_B2_P2_FAIL
F43_ANALYSED_MEDIAN_MAIN_MS=NOT_RUN_AFTER_B2_P2_FAIL
F43_UNANALYSED_MEDIAN_B2_MS=723.017
F43_ANALYSED_MEDIAN_B2_MS=290.380
F43_SYMMETRIC_RATIO_MAIN=NOT_RUN_AFTER_B2_P2_FAIL
F43_SYMMETRIC_RATIO_B2=2.4899
F43_P2=FAIL
F43_ABSOLUTE_WALL_RATIO=NOT_RUN_AFTER_B2_P2_FAIL
F43_P2B=NOT_RUN_AFTER_B2_P2_FAIL
F43_EQUALITY_CASHFLOW=INVALID
F43_EQUALITY_DEBT_PLAN=INVALID
F43_EQUALITY_PINNED_CONSOLIDATED=INVALID
F43_DEBT_PLAN_BINDINGS=37
F43_SNAPSHOT_ARM_GUARDED=NO
F43_WRITE_OUTCOME_MULTI_CURRENCY=INVALID
F43_MATERIALISATION_WITNESS_NA=INVALID
F43_F34_HASH_GUARD_502=NOT_RUN_AFTER_B2_P2_FAIL
F43_F34_HASH_GUARD_568=NOT_RUN_AFTER_B2_P2_FAIL
F43_F34_SOURCE_REVISION_CURRENT=NOT_RUN_AFTER_B2_P2_FAIL
F43_F34_ARTIFACT_VALID=NOT_RUN_AFTER_B2_P2_FAIL
F43_SPREAD_OBSERVED=0.031
F43_DELIVERY_TEST=NOT_RUN_AFTER_B2_P2_FAIL
F43_NEW_MAIN_SQL_SHA256=NOT_CAPTURED_AFTER_B2_P2_FAIL
F43_SUITE=PASS
F43_VERDICT=B2_REJECTED
```

## Verdict

**B2_REJECTED.** Verdict table row 2 decides: P1 and P2 both failed on the
first candidate run. F43 forbids a second candidate, a threshold change, P2b,
P5, P6, or a delivery run after that result.

The temporary product-source B2 change was restored byte-identically. No
candidate source change, F34 change, or new P6 candidate integration test is
in the post-rejection working tree. The P3/P4 before-state checkpoint
`c8b1d50` remains committed.

## Conditions

- Base: `ff9f95b` on `main`; isolated worktree branch
  `feature/f43-resolver-b2`.
- Runtime: Node `v22.18.0`, pnpm `11.18.0`, PostgreSQL 17 Compose service at
  `127.0.0.1:15432`. The founder-owned service on 5432 was not stopped.
- Workload: the existing 159-fact CASHFLOW characterisation, 101 bindings,
  parent read, unanalysed then analysed `entity_edge` in one fresh database.
- Candidate: the F40 B2 `LATERAL DISTINCT ON` replacement restricted to the
  `coarse_candidates` CTE. Its predicate, including the pinned-snapshot arm,
  was copied unchanged for the one measured run, then restored.

## P1 and P2 evidence

The candidate test emitted the following machine record before its assertion
stopped the test:

```json
{
  "unanalysedMs": [745.128, 723.017, 721.262],
  "analysedMs": [290.38, 288.812, 307.239],
  "unanalysedMedianMs": 723.017,
  "analysedMedianMs": 290.38,
  "symmetricStatisticsRatio": 2.49,
  "unanalysedMaxRelativeSpread": 0.031,
  "candidateFactPartitionProbes": 381570,
  "structuralCeiling": 38157,
  "ratioCeiling": 1.25
}
```

- P1 failed: `381570 > 38157`.
- P2 failed: `723.017 / 290.380 = 2.4899 > 1.25`.
- The observed spread was within the pre-existing `0.2` control, so it did not
  invalidate the candidate cell.

The characterisation assertion stopped at P2. P2b was not measured because the
brief requires a stop after P2 failure; no main-versus-B2 wall comparison was
run post-rejection.

`F43_PROBES_MAIN=381570` is the fixed main baseline printed in F43, not a
fresh paired main measurement in this round; P1 does not require that paired
run. The `F43_*_MAIN_MS`, main symmetric ratio, and P2b fields remain explicitly
unmeasured rather than being inferred from it.

## Before-state checkpoint

Before editing product source, commit `c8b1d50` recorded and then re-read from
fresh databases:

- `F43-baseline/cashflow.json`: CASHFLOW resolver output and input witnesses
  under unanalysed and analysed `entity_edge`.
- `F43-baseline/debt-plan.json`: DEBT_PLAN equivalent, with 37 bindings.
- `F43-baseline/pinned-consolidated.json`: product-built issuance, unit
  approval, refresh, and pinned-child snapshot-arm read.
- `F43-baseline/write-multi-currency.json`: blocking write outcome.
- `F43-baseline/materialisation-witness.json`: separately labelled read-path
  coarse diagnostic witness.

The comparator canonicalises generated binding IDs before hashing parameters;
without that normalisation a fresh disposable database would falsely report a
different input payload. It still records the binding payload, template role,
binding count, compiled SQL and canonical resolver output.

## Controls and omitted legs

No post-B2 equality or watched-red control was run. This is intentional, not a
missing result: F43's row 2 rejection stopped the candidate before the
candidate P3--P6 legs.
Consequently no semantic claim is made about CASHFLOW, DEBT_PLAN, the pinned
snapshot arm, the write outcome, or the materialisation witness under B2.

P5 was not started, so the frozen F34 baseline remains untouched and neither
of its two hash guards was changed or watched red. P6 was not started, so no
temporary removal of the snapshot arm occurred. `deploy/delivery-test.sh` was
not run because it is diagnostic only and cannot overturn the rejection.

## What I could not do

- I could not report a P2b, equality, write-path, F34, snapshot-arm, delivery,
  CI, x86_64, concurrency, or production result for B2: the fixed P2 gate
  rejected it first.
- I did not tune the candidate, rerun it to seek a better number, alter the
  `1.25` thresholds, or test another candidate.
- This result does not identify why this source-level B2 shape retained the
  old probe count; diagnosing it would be a new, separately authorised round.
