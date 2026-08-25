SNAPSHOT-SAFE PROTOTYPE: YES
PERFORMANCE SURVIVOR: NO
PILOT-HIERARCHY-SHAPE SURVIVOR: INCONCLUSIVE

# F33 — two-statement resolver measurement

This is a measurement-only prototype. No production source remains changed.
The work was performed on `feature/f33-two-statement` at starting commit
`0576b3c8718d27fce6a5e282bcdb67b622f68c05`, on Apple silicon with 10 logical
CPUs, Node `22.18.0`, and PostgreSQL 17 in the worktree Compose service exposed
at `127.0.0.1:15432`. Every cell used one fresh private database, ran
sequentially, and destroyed that database afterwards. No delivery test was run.

## What changed

Committed evidence/instruments only:

- `resolve-bindings.f33-snapshot.ts` — the barrier-controlled snapshot fixture.
- `resolve-bindings.f33-equality.ts` and `resolve-bindings.f33-mixed-equality.ts` —
  repeatable-read equality evidence, including the normal/coarse/unsupported/
  out-of-range mixed batch.
- `resolve-bindings.f33-cell.ts`, `resolve-bindings.f33-fixtures.ts` and
  `resolve-bindings.f33-run.ts` — fresh-database cells, shared 19-entity fixture,
  exact 36-cell order, raw plans and manifests.
- `resolve-bindings.f33-verify.ts` — database-free raw-artifact verifier and
  watched-red controls.
- `resolve-bindings.f33-integration.ts` — the exact six parent-process timing
  runs, retaining failed candidate exits.
- `resolve-bindings.f33-reproduce.ts` — clean-start-commit apply/reverse and
  compiled-SQL reproduction.
- `founder docs/F33-candidate.patch` — the frozen temporary candidate only.
- `founder docs/F33-plans/*.json`, `F33-snapshot.json`,
  `F33-integration.json` and `F33-reproduction.json` — raw evidence.

The temporary candidate split the resolver into coordinate resolution and fact
resolution. Statement 1 produced `NORMAL_COORDINATE`, `COARSE_COORDINATE`,
`PERIOD` and `UNSUPPORTED` rows and contained no fact-bearing relation.
Statement 2 consumed normal/coarse JSONB recordsets and read only the
`fact_value` partitions. The candidate compiled hashes were:

```text
a5c4fdfeed320bb03f97da43ff8c1dac3c552fdc7e9b48426ebfb6a7493e8785
3d41e11995fb663d995fe03cae321fd21f477e7dcc18c70fd2ddb673a9a6c848
```

The main compiled hash was:

```text
659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c
```

The existing five-round-trip assertion was not changed. The candidate
necessarily adds one resolver statement and therefore exposes that budget
red, as required.

## Part A — snapshot semantics

The fixture used the published demo opening-balance binding
`00000000-0000-4000-8000-000000000818`, entity C, the real opening-balance
coordinate, and a watermark strictly after the inserted fact. The baseline was

```text
X = 4444000000.000000000
X + 1,000,003 = 4445000003.000000000
```

The second connection used the real controlled opening-balance repository. The
harness keyed its barrier on the compiled SQL: it proved statement 1 had no
fact relation, awaited its result, committed the insert, then allowed statement
2. The exact observed event order was:

```text
statement-1-compiled
coordinate-result-committed
insert-committed
statement-2-compiled
```

Results:

| leg | baseline | inserted | resolver answer | post-transaction control |
|---|---:|---:|---:|---:|
| main, one statement | 4444000000.000000000 | — | 4444000000.000000000 | — |
| candidate, READ COMMITTED | 4444000000.000000000 | 4445000003.000000000 | 4445000003.000000000 | 4445000003.000000000 |
| candidate, REPEATABLE READ | 4444000000.000000000 | 4445000003.000000000 | 4444000000.000000000 | 4445000003.000000000 |

The READ COMMITTED leg is the required watched-red control: the split sees a
fact that the first statement's snapshot could not see. The repeatable-read
transaction retains the old answer, and a new resolver call after that
transaction sees the inserted value. Therefore the prototype is snapshot-safe
only under an explicit outer `REPEATABLE READ` transaction. Production
transaction boundaries and isolation were not changed; that remains Ask first.

The fixture's exact main and control outputs are committed in
`founder docs/F33-snapshot.json`. The verifier reads that committed file by
default; it does not depend on the run's `/private/tmp` copy.

## Equality before performance

The existing nine scalar and three batch cases were run against main and the
candidate, with the candidate inside an explicit outer repeatable-read
transaction. Main output:

```text
{"kind":"equality","equal":true,"cases":["normal","nothing","self","parent","children","pinnedChildren","voidedNewest","currencyUnconstrained","currencyUsd"]}
{"kind":"batch-equality","equal":true,"cases":["liveMixedScopes","pinnedChildren","duplicateBinding"]}
```

Candidate output was identical. The mixed matrix also matched exactly:

```text
{"kind":"f33-mixed-equality","variant":"main","resultHash":"db019bb6306630148f7eaa9b41376642b88805960a0b3708f28aa244d10b9d4e","resolverStatementCount":1,"witnesses":{"normal":"7001.000000000","coarse":"#N/A","unsupported":"AGG_METHOD_UNSUPPORTED","outOfRangePeriodId":null}}
{"kind":"f33-mixed-equality","variant":"candidate","resultHash":"db019bb6306630148f7eaa9b41376642b88805960a0b3708f28aa244d10b9d4e","resolverStatementCount":2,"witnesses":{"normal":"7001.000000000","coarse":"#N/A","unsupported":"AGG_METHOD_UNSUPPORTED","outOfRangePeriodId":null}}
```

This is exact equality evidence for the scalar/batch/snapshot matrix; the
performance cells independently carried their own compiled-SQL, raw-result and
plan witnesses. The full equality matrix was not rerun 36 times.

## Query-count watched red

With the candidate patch applied, the unchanged exact fixture

```text
pnpm -F api exec vitest run test/binding.repository.integration.test.ts -t "keeps materialise to five database round trips without platform calls"
```

failed verbatim:

```text
 RUN  v3.2.7 /Users/zik/TIDE-f33-two-statement/apps/api

 ❯ test/binding.repository.integration.test.ts (6 tests | 1 failed | 5 skipped) 694ms
   × PostgresBindingRepository against seeded PostgreSQL > keeps materialise to five database round trips without platform calls 155ms
     → expected 6 to be 5 // Object.is equality

AssertionError: expected 6 to be 5 // Object.is equality

- Expected
+ Received

- 5
+ 6

 ❯ test/binding.repository.integration.test.ts:704:21
```

The six is intentional evidence of the second resolver statement. No budget
was loosened.

## Part B — demo matrix

The exact prescribed order was used for every volume:

```text
r1: main-U, candidate-U, main-A, candidate-A
r2: candidate-A, main-A, candidate-U, main-U
r3: main-U, candidate-U, candidate-A, main-A
```

Each raw artifact contains 4 entities, 66 periods, its stated fact volume, 101
bindings, 11 resolved facts and 101 periods. Candidate statement 1 consistently
returned 725 normal coordinates, 202 coarse coordinates and 101 period rows;
statement 2 returned 11 resolved rows. The normal/coarse/period payloads were
33,031 / 458,332 / 122,847 bytes respectively. Temp blocks, planned/launched
workers and JIT were zero in every retained plan.

The table uses the median of the three raw cell medians. Candidate buffer is
the sum of both candidate statement root shared-block values.

| facts | statistics | main ms | candidate ms | wall C/M | main root blocks | candidate root blocks | buffer C/M |
|---:|---|---:|---:|---:|---:|---:|---:|
| 159 | unanalysed | 742.410 | 132.522 | 0.178502 | 726,678 | 2,053 | 0.002825 |
| 159 | analysed | 5,237.693 | 100.661 | 0.019219 | 11,488,110 | 2,049 | 0.000178 |
| 359 | unanalysed | 269.890 | 133.025 | 0.492886 | 507,543 | 2,063 | 0.004065 |
| 359 | analysed | 12,681.485 | 101.807 | 0.008028 | 49,961,775 | 2,059 | 0.000041 |
| 1,159 | unanalysed | 70.764 | 133.480 | **1.886270** | 7,047 | 2,107 | 0.298992 |
| 1,159 | analysed | 2,430.798 | 100.722 | 0.041436 | 9,180,531 | 2,103 | 0.000229 |

The valid 1,159-unanalysed wall cell breaches the fixed 1.25 gate. Candidate
statistics stability breaches the fixed 1.25 gate in both fully valid volume
pairs; the 1,159 ratio is diagnostic only because its analysed group contains
an invalid cell:

```text
159: 1.316518
359: 1.306639
1159: 1.325232 (diagnostic; not a hard-gate result)
```

One cell was invalid and was not rerun or replaced:

```text
demo-candidate-1159-r2-analysed.json: maxRelativeSpread=0.641187 > 0.20
```

The fail-closed verifier recomputed the verdict from raw observations and raw
plans:

```text
{"kind":"f33-artifact-verification","valid":false,"files":36,"snapshotSafeUnder":"repeatable read","performanceVerdict":"NO","invalidCells":["demo:1159:candidate:analysed: observation spread=0.6411867297482199 > 0.20"],"candidateFirstExecutionBreaches":[],"hardGateBreaches":["demo candidate statistics ratio=1.316517817228122 > 1.25 at 159","demo candidate statistics ratio=1.306639032679482 > 1.25 at 359","demo wall gate=1.886269854728393 > 1.25 at 1159/unanalysed","integration run did not pass all six exact commands"],"notComparable":["demo:1159:analysed: paired wall/buffer gate skipped because a group is invalid","demo:1159:candidate statistics gate skipped because a group is invalid"]}
```

The valid hard-gate breaches independently make the performance verdict `NO`;
the invalid cell is retained and prevents any attempt to rescue the result by
dropping it. Since the demo matrix was not valid, the brief's stop condition
prevented the 12-cell 19-entity pilot matrix. No direct-detail or direct-commit
handler measurement was claimed.

## Part C — real integration timing

The exact command was run in six sequential child processes, with
`performance.now()` around each parent process:

```text
cd apps/api && pnpm exec vitest run test/submission.commit.integration.test.ts --reporter=default
```

| variant | run 1 ms | run 2 ms | run 3 ms | median |
|---|---:|---:|---:|---:|
| main | 21,343.745 | 17,879.809 | 18,005.181 | 18,005.181 |
| candidate | 5,360.986 | 5,050.202 | 5,069.133 | 5,069.133 |

All three main runs exited 0. All three candidate runs exited 1 because the
unchanged approval query-count assertion saw 13 rather than 12. The exact
candidate failure was:

```text
× submission submit and approve against seeded PostgreSQL > keeps approve to a fixed twelve-query budget including the workflow route lookup
  → expected 13 to be 12 // Object.is equality

AssertionError: expected 13 to be 12 // Object.is equality

- Expected
+ Received

- 12
+ 13

❯ test/submission.commit.integration.test.ts:1136:21
```

The timing ratio is 0.281537, but it is not a passing integration gate because
the candidate command did not pass. This is the prototype's expected query
budget red, not a reason to alter the production assertion.

## Watched-red controls

All controls used temporary copies outside the repository and were removed.

### Control 1 — delete candidate statement 2

```text
Error: statement count mismatch: expected 2, got 1
    at fail (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:39:9)
    at assertStatementSeparation (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:146:44)
    at validateArtifact (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:205:3)
    at validatePreflight (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:260:21)
```

This would still accept a two-statement artifact with a semantically wrong
result if its equality/raw-result witnesses were also falsified consistently;
the equality matrix and SQL/result hashes are separate evidence for that risk.

### Control 2 — mutate raw timing observations across 1.25

```text
Error: preflight wall ratio exceeded 1.25
    at fail (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:39:9)
    at validatePreflight (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:261:64)
    at a (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:319:27)
    at Object.<anonymous> (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:320:19)
```

This would still accept a consistently biased timing source that was not
tampered with after capture; it guards raw-artifact tampering, not an external
clock calibration.

### Control 3 — mutate the repeatable-read snapshot witness

```text
Error: snapshot REPEATABLE READ observed inserted value
    at fail (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:39:9)
    at validateSnapshot (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:249:88)
    at validatePreflight (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:256:3)
    at a (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:319:27)
```

This would still accept a different interleaving in which the insert happened
before statement 1; the barrier specifically proves the dangerous between-
statements case required by F33.

### Control 4 — remove one required filename

```text
Error: filename set mismatch: expected 2, got 1; missing=["candidate-159-r1-unanalysed.json"]; unexpected=[]
    at fail (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:39:9)
    at assertFileSet (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:81:5)
    at validatePreflight (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:258:3)
    at a (/Users/zik/TIDE-f33-two-statement/apps/api/test/measurements/resolve-bindings.f33-verify.ts:319:27)
```

This would still ignore non-JSON files in the directory; the guard's scope is
the exact JSON artifact set.

The unmodified preflight verifier passed after the controls were restored:

```text
{"kind":"f33-preflight-verification","valid":true,"wallRatio":0.189386,"bufferRatio":0.002825,"snapshotSafeUnder":"repeatable read"}
```

## Patch reproduction

The reproduction mode created a clean detached worktree at the recorded start
commit, ran `git apply --check`, applied the frozen patch, executed the exact
159-fact candidate cell, checked both compiled SQL hashes, ran
`git apply --reverse --check`, reversed the patch, and removed the temporary
worktree. Its committed output was:

```text
{"kind":"f33-reproduction","schemaVersion":1,"startCommit":"0576b3c8718d27fce6a5e282bcdb67b622f68c05","patchSha256":"bff95236001353511ba14399eaffe9e4ed6be955c39959ee39c47ea8db00ffb3","candidateSourceHash":"571e8200035a730fe221d940a34c66ac99962de831498a4f84c30e6ea90385ae","compiledSqlSha256":["a5c4fdfeed320bb03f97da43ff8c1dac3c552fdc7e9b48426ebfb6a7493e8785","3d41e11995fb663d995fe03cae321fd21f477e7dcc18c70fd2ddb673a9a6c848"],"restoredSourceHash":"e7d7bc8e92866c28aa251ad6fde4a8ceeb1edec1af8b88b3611dba236fdc4de2","cellWitness":{"shape":"demo","volume":159,"facts":159,"bindings":101,"resolvedFacts":11,"resolvedPeriods":101,"node":"v22.18.0"}}
```

## Restored-source gates

All final gates were run after candidate restoration under Node `22.18.0`:

- `pnpm lint`: PASS. The boundary fixtures correctly failed their deliberate
  bad inputs and the real scan passed.
- `pnpm typecheck`: PASS for all six workspaces.
- `DATABASE_URL=postgresql://tide:tide_dev_password@127.0.0.1:15432/tide pnpm -F api test`:
  PASS — 49 files, 271 tests, 337.94 s.
- `pnpm licence-check`: PASS — 301 production packages; SPDX expression checks
  passed and the deliberate allowlist fixture failed as expected.
- `pnpm dep-check`: PASS — 7 `package.json` files; the deliberate fixture
  reported `redis`, `@univerjs-pro/exchange-client` and `next` as expected.

Starting and ending hashes:

```text
apps/api/src/data/binding.repository.ts
  e7d7bc8e92866c28aa251ad6fde4a8ceeb1edec1af8b88b3611dba236fdc4de2
apps/api/src/data/period-coordinate.ts
  3ca818b6dcd0da4903a272c7d6000917919b0430903488f1b50bb621c5783454
apps/api/src/data/submission.repository.ts
  8b77cdf0ede845a722beb44cb7b398a03fab6e24da66b673799ae0ba51ce1104
```

## Orchestrator acceptance correction

Independent acceptance did not trust the handback summary. It reran the raw
artefact verifier and separately recomputed all six aggregate cells directly
from the 36 JSON files. That audit found six evidence defects while leaving
the candidate verdict unchanged:

1. paired wall and buffer gates used the first replicate instead of the brief's
   median of three replicate medians;
2. per-cell spread trusted `maxRelativeSpread` instead of recomputing it from
   the five observations;
3. snapshot evidence existed only under `/private/tmp`, so a later checkout
   could not run the verifier;
4. filename/capture order and the five-table statistics state were not checked
   again by the offline verifier;
5. the invalid 1,159-analysed group still contributed a statistics hard gate;
6. a hard `NO` with no invalid cell would have printed `NO` and exited zero,
   and the committed integration failure was optional unless an environment
   variable named it.

The orchestrator fixed those evidence-only defects inline after the round had
already used its two implementation round-trips. The verifier now defaults to
the committed snapshot and integration artefacts, checks filename/capture/order
and statistics witnesses, recomputes paired medians and raw spread, checks both
candidate plan fingerprints, excludes invalid groups from paired hard gates,
and exits non-zero for a hard `NO` as well as an invalid matrix. No product
source or threshold changed.

The corrected database-free verifier returned exit 1 with the exact output
shown in Part B. An additional acceptance watched-red control changed one raw
observation to `9999` while falsely setting the stored spread summary to zero;
the corrected verifier rejected the raw/summary mismatch and independently
recomputed the 74.73164081434804 spread:

```text
"demo:159:candidate:unanalysed: stored spread does not match raw observations"
"demo:159:candidate:unanalysed: observation spread=74.73164081434804 > 0.20"
```

The corrected aggregate calculation reproduces the table above, including the
decisive 1,159-unanalysed wall ratio `1.886269854728393`. The original verifier's
first-replicate value was `1.892727940760839`; both fail, but only the former is
the protocol the brief specified.

After that correction, independent acceptance ran under Node `22.18.0`:

- `pnpm lint`: PASS;
- `pnpm typecheck`: PASS;
- `DATABASE_URL=postgresql://tide:tide_dev_password@127.0.0.1:15432/tide pnpm -F api test`:
  PASS — 49 files, 271 tests, 335.25 s;
- `pnpm licence-check`: PASS — 301 production packages;
- `pnpm dep-check`: PASS — 7 package manifests;
- corrected F33 artefact verifier: expected exit 1, `PERFORMANCE SURVIVOR: NO`.

## Rules and boundaries

The evidence relies on D4/D45/R6 (INSERT-only and immutable facts), D7
(snapshot pinning), D11 (tenant-scoped access), R5 (server recalculation) and
D28 (the deployed submit path, which this prototype does not prove). No
production transaction isolation, transaction boundary, query-count budget,
period-coordinate SQL, cell history, schema, index, setting, timeout, or
dependency was changed.

Not proven: the 19-entity pilot hierarchy matrix and its direct detail/commit
diagnostics, because the demo matrix's fixed validity gate failed; production
integration of an outer repeatable-read boundary; coordinator/queue/HTTP D28
delivery behaviour; and any CI or Kubernetes delivery result. The delivery test
was expressly not run. The candidate is not a shipping recommendation.
