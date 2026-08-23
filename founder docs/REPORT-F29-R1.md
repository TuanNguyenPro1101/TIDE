# F29 Round 1 — repaired instruments and characterisation guard

## Status

Round 1 is complete on `feature/f29-instruments`. Round 2 and Round 3 were not
started: BRIEF-F29 v3 says to hand out Round 1 only, and Round 2 depends on these
instruments being merged first.

This round does not close F21 or F29. It changes tests and measurement tooling
only; `apps/api/src/data/binding.repository.ts` and all product code are
unchanged.

## What changed

### Batch equality

`resolve-bindings.equality.ts` keeps its nine existing single-binding cases and
their unchanged baseline. It now also runs two canonical, sorted batch cases:

- live `SELF`, `PARENT`, `CHILDREN` and `SUBTREE` bindings resolve to distinct
  non-empty values 11, 22, 33 and 44;
- a separate pinned-children call resolves two snapshot-bound values, 55 and
  66.

The committed batch baseline is
`resolve-bindings.batch-equality.baseline.json`. The live fixture adds a neutral
synthetic child below the seeded unit so every scope has a distinguishable
target. Pinned facts have `valid_from` after the pinned watermark and the pinned
snapshot id, so they exercise the snapshot branch rather than passing only by
date.

Final positive output:

```text
{"kind":"equality","equal":true,"cases":["normal","nothing","self","parent","children","pinnedChildren","voidedNewest","currencyUnconstrained","currencyUsd"]}
{"kind":"batch-equality","equal":true,"cases":["liveMixedScopes","pinnedChildren"]}
```

### Volume instrument

The plan parser and probe counter moved without semantic change into
`resolve-bindings.measurement-support.ts`, shared by the volume instrument and
the new guard. `volume.ts` now names its two executions explicitly:

```json
{"repositoryExecutionMs":708.211,"explainAnalyzeExecutionMs":825.865,"executionRelationship":"separate executions of the same compiled resolveBindings SQL"}
```

That observation was Node 22.18.0, 159 facts, 101 bindings, five tables analysed
and `entity_edge` unanalysed. The same EXPLAIN returned 112 rows and 381,570
candidate probes.

### Characterisation guard

`resolve-bindings.characterization.integration.test.ts` is in the default API
suite. It creates one private 159-fact database, analyses the five neutral
tables, proves `entity_edge` has neither manual nor automatic statistics, runs
three repository executions, analyses `entity_edge` exactly once, proves the
statistics appeared, then runs three more executions. A seventh, separately
labelled EXPLAIN execution supplies the structural count.

Final observation inside the whole API suite:

```json
{"kind":"f29-resolve-bindings-characterisation","node":"v22.18.0","facts":159,"bindings":101,"resolvedFacts":11,"resolvedPeriods":101,"unanalysedMs":[723.872,711.367,719.245],"analysedMs":[5134.228,5152.995,5099.953],"unanalysedMedianMs":719.245,"analysedMedianMs":5134.228,"analysedToUnanalysedRatio":7.138,"unanalysedMaxRelativeSpread":0.011,"candidateFactPartitionProbes":381570,"structuralCeiling":460000,"ratioCeiling":10,"observationModel":"three repository executions per state; EXPLAIN ANALYZE is a separate seventh execution"}
```

All three characterisation legs passed. The 1.1% spread is inside the fixed 20%
stability gate. This is deliberately a green ceiling over the current defect,
not evidence that a 7.247x sensitivity is acceptable product behaviour.

The guard adds about 32 seconds of test work. The whole API suite increased
from 303.49 s to 332.82 s (9.66%), so it remains in the default suite instead of
becoming a separate command people can omit.

## Watched-red controls

### Batch association

Temporary break: swap the values 11 and 22 between the live `SELF` and `PARENT`
binding ids. The old nine-case matrix stayed green and the batch guard failed:

```text
{"kind":"equality","equal":true,"cases":["normal","nothing","self","parent","children","pinnedChildren","voidedNewest","currencyUnconstrained","currencyUsd"]}
{"kind":"batch-equality","equal":false,"cases":["liveMixedScopes","pinnedChildren"]}
Error: Batch equality matrix differs from /Users/zik/TIDE-f29-instruments/apps/api/test/measurements/resolve-bindings.batch-equality.baseline.json.
    at main (/Users/zik/TIDE-f29-instruments/apps/api/test/measurements/resolve-bindings.equality.ts:425:30)
    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)
undefined
/Users/zik/TIDE-f29-instruments/apps/api:
[ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL] Command failed with exit code 1: tsx test/measurements/resolve-bindings.equality.ts
```

### Characterisation output leg

Temporary break: corrupt the first analysed canonical output while leaving all
figures and timings intact.

```text
FAIL  test/resolve-bindings.characterization.integration.test.ts > resolveBindings planner characterisation > freezes the current 159-fact sensitivity to analysing entity_edge
AssertionError: expected 2 to be 1 // Object.is equality

- Expected
+ Received

- 1
+ 2

 ❯ test/resolve-bindings.characterization.integration.test.ts:89:37
     87|       const analysedMs = [await measure(), await measure(), await meas…
     88|
     89|       expect(new Set(outputs).size).toBe(1);
       |                                     ^
```

### Characterisation ratio leg

Temporary break: set the ratio ceiling to 1 while leaving the query untouched.

```text
{"kind":"f29-resolve-bindings-characterisation","node":"v22.18.0","facts":159,"bindings":101,"resolvedFacts":11,"resolvedPeriods":101,"unanalysedMs":[711.727,709.853,713.631],"analysedMs":[5150.182,5177.945,5128.296],"unanalysedMedianMs":711.727,"analysedMedianMs":5150.182,"analysedToUnanalysedRatio":7.236,"unanalysedMaxRelativeSpread":0.003,"candidateFactPartitionProbes":381570,"structuralCeiling":460000,"ratioCeiling":1,"observationModel":"three repository executions per state; EXPLAIN ANALYZE is a separate seventh execution"}
AssertionError: expected 7.23617815146197 to be less than or equal to 1
 ❯ test/resolve-bindings.characterization.integration.test.ts:121:21
```

### Characterisation structural leg

Temporary break: set the candidate-probe ceiling to 1 while leaving the query
untouched.

```text
{"kind":"f29-resolve-bindings-characterisation","node":"v22.18.0","facts":159,"bindings":101,"resolvedFacts":11,"resolvedPeriods":101,"unanalysedMs":[707.32,706.267,723.338],"analysedMs":[5212.469,5169.932,5136.18],"unanalysedMedianMs":707.32,"analysedMedianMs":5169.932,"analysedToUnanalysedRatio":7.309,"unanalysedMaxRelativeSpread":0.023,"candidateFactPartitionProbes":381570,"structuralCeiling":1,"ratioCeiling":10,"observationModel":"three repository executions per state; EXPLAIN ANALYZE is a separate seventh execution"}
AssertionError: expected 381570 to be less than or equal to 1
 ❯ test/resolve-bindings.characterization.integration.test.ts:122:43
```

Every temporary break was restored before the final gates.

## What wrong answer the guard still accepts

The characterisation guard would accept a consistently wrong set of eleven fact
values if the same wrong answer appeared before and after `ANALYZE`, stayed under
the runtime ratio and retained the same probe budget. It asserts the data shape
and cross-state equality, not a canonical value baseline. The separate batch
equality instrument covers four distinguishable live scopes and the pinned call
shape, but it does not make the performance guard a full 101-binding semantic
oracle.

It also deliberately accepts the current 7.138x regression and 381,570 probes;
its purpose is to detect worsening. A later implementation must tighten both
ceilings.

## Node 22 baselines and gates

The first attempted isolated baseline command used `pnpm test -- <file>`; that
syntax invoked the whole suite. It was stopped after 4m35s and excluded. The
correct command was `pnpm -F api exec vitest run
test/submission.commit.integration.test.ts`.

| Measurement | Before | After | Result |
|---|---:|---:|---|
| isolated Vitest duration | 19.51 s | 17.53 s | no regression |
| isolated test time | 17.612 s | 15.843 s | no regression |
| isolated real time | 20.09 s | 18.00 s | no regression |
| whole API Vitest duration | 303.49 s, 48 files / 270 tests | 332.82 s, 49 files / 271 tests | +9.66%, the new 32.22 s guard is visible |

Final commands:

```text
pnpm lint                                      exit 0
pnpm typecheck                                 exit 0
pnpm -F api test                               49 files / 271 tests, exit 0
pnpm -F @tide/db test                          3 files / 76 tests, exit 0
pnpm -F api exec tsx test/measurements/resolve-bindings.equality.ts
                                                 old matrix true; both batch cases true; exit 0
```

## Rule IDs

- D4 / D45 / R6: fixture facts are inserted; none is updated or deleted.
- D7: the pinned batch uses a real derivation snapshot and snapshot-specific
  facts beyond the watermark.
- D11: every synthetic entity, edge and fact carries the same explicit tenant,
  and the repository under measurement remains the tenant-scoped production
  implementation.

## Not done

- No product SQL, schema, migration, seed, index, statistics policy, dependency,
  planner setting or threshold was changed.
- Round 2 attribution and Round 3 candidate screening were not started because
  the brief requires this round to merge first.
- No push or CI run; only the founder pushes, so CI has not proved this branch.
- No delivery test, as explicitly forbidden by the brief.
