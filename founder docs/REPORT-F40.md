F40_MAIN_COARSE_LOOPS=846279
F40_MAIN_ANALYSED_P95_MS=10147.370
F40_MAIN_UNANALYSED_P95_MS=59.346
F40_MAIN_SQL_SHA256=659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c
F40_MAIN_BASELINE_PAIR=A

F40_A_PAIR_MAIN_ANALYSED_P95_MS=10147.370
F40_A_PAIR_MAIN_UNANALYSED_P95_MS=59.346
F40_A_EQUALITY=PASS
F40_A_ISOLATION=PASS
F40_A_COARSE_LOOPS=720594
F40_A_SHAPE=CHANGED
F40_A_MATERIAL_LOOP_REDUCTION=0.148515
F40_A_COARSE_INCLUSIVE_MS=11613.839
F40_A_COARSE_BLOCKS=18714440
F40_A_ANALYSED_P95_MS=8798.273
F40_A_UNANALYSED_P95_MS=132.641
F40_A_UNANALYSED_REGRESSION=2.235045
F40_A_BELOW_3000_MS=NO
F40_A_BELOW_2000_MS=NO
F40_A_TIMING_SOURCE=RESOLVER_PATH
F40_A_VALID=YES
F40_A_ELIGIBLE=NO

F40_B1_PAIR_MAIN_ANALYSED_P95_MS=10038.765
F40_B1_PAIR_MAIN_UNANALYSED_P95_MS=61.196
F40_B1_EQUALITY=PASS
F40_B1_ISOLATION=NA
F40_B1_COARSE_LOOPS=846279
F40_B1_SHAPE=UNCHANGED
F40_B1_MATERIAL_LOOP_REDUCTION=0.000000
F40_B1_COARSE_INCLUSIVE_MS=14187.492
F40_B1_COARSE_BLOCKS=21977889
F40_B1_ANALYSED_P95_MS=10258.712
F40_B1_UNANALYSED_P95_MS=62.495
F40_B1_UNANALYSED_REGRESSION=1.021227
F40_B1_BELOW_3000_MS=NO
F40_B1_BELOW_2000_MS=NO
F40_B1_TIMING_SOURCE=STATEMENT
F40_B1_VALID=YES
F40_B1_ELIGIBLE=NO

F40_B2_PAIR_MAIN_ANALYSED_P95_MS=10045.543
F40_B2_PAIR_MAIN_UNANALYSED_P95_MS=62.683
F40_B2_EQUALITY=PASS
F40_B2_ISOLATION=NA
F40_B2_COARSE_LOOPS=832
F40_B2_SHAPE=CHANGED
F40_B2_MATERIAL_LOOP_REDUCTION=0.999017
F40_B2_COARSE_INCLUSIVE_MS=131.244
F40_B2_COARSE_BLOCKS=4247
F40_B2_ANALYSED_P95_MS=175.879
F40_B2_UNANALYSED_P95_MS=63.103
F40_B2_UNANALYSED_REGRESSION=1.006700
F40_B2_BELOW_3000_MS=YES
F40_B2_BELOW_2000_MS=YES
F40_B2_TIMING_SOURCE=STATEMENT
F40_B2_VALID=YES
F40_B2_ELIGIBLE=YES

F40_ATTEMPTED_VARIANTS=A,B1,B2
F40_RECOMMENDED_NEXT=B2

# REPORT F40 — two coarse-diagnostic candidates, measured side by side

Date: 2026-08-29. Verdict: B2 is the only eligible predeclared variant and is
recommended for the next measurement/design brief. This report authorizes no
product change. A and B1 remain measured, valid negative outcomes; neither is
relabelled as a near-pass.

## Identity, scope, and conditions

The brief identity gate was performed inside `founder docs/BRIEF-F40.md` at
`99eafec`: its header says Version 3, its Revision section identifies this v3,
and both changelogs are `Changed from v1` and `Changed from v2`. Those internal
statements agree. The initial `git diff 77a13bd..HEAD -- apps packages deploy`
on `main` at `99eafec` was empty. The two frozen tags were also unchanged:
`poc-demo-1` resolves to `e3756574ddad3b60aeb9e9fdf8f523762dfe2a36`, and
`poc-demo-2` resolves to `84caf1c5f6193b11318b71977bfb87053bbf2e17`.

- Worktree: `/Users/zik/TIDE-f40-coarse-candidates`, branch
  `feature/f40-coarse-candidates`; main was not committed to, merged, or
  pushed.
- Runtime: Node `v22.18.0` selected with `fnm`; pnpm `11.18.0`.
- Host: Apple silicon `arm64`; database: PostgreSQL `17.10` in this worktree's
  Compose service at `127.0.0.1:15432`. The founder's primary stack on 5432,
  8080, 8081, and 9000 was not stopped or used.
- Workload: parent entity, period `2026-03`, `scenarioPlan`, watermark
  `2026-12-31T23:59:59.000Z`, CASHFLOW `101` bindings, `18` entities (`1`
  `PARENT`, `17` `MEMBER_UNIT`), `17` direct edges, `66` periods, and `577`
  facts. Every pair used a fresh private database.
- Statistics states: `five-tables-analysed-edge-unanalysed` and
  `five-tables-plus-edge-analysed`.
- Main SQL was captured from the product repository and matched the fixed
  SHA-256 above in every pair. The candidate SQL was generated only in
  `resolve-bindings.f40.ts`.
- The treatment manifest was committed before timing. It names A, B1, and B2
  with exact recipes; all three named variants were attempted. No treatment
  was added after observing a result.

The existing F37 provisioner required a temporary ignored root
`node_modules/pg-boss` link because pnpm's isolated layout exposes `pg-boss`
only under `apps/api/node_modules`; the link was not committed and is not
product or measurement source. The first matrix attempt was discarded after
its own extractor correctly exposed A's statement-2 plan topology; the final
matrix below was rerun completely from fresh databases after the measurement
file was corrected. No timing number from the discarded attempt is used.

## Decision rule

Validity was evaluated before performance. All six numbered controls were
watched red and restored, and each candidate passed equality in both statistics
states plus the coarse-emitting fixture. A's same-function isolation control
also passed under explicit `REPEATABLE READ`; B1 and B2 are single-statement
variants and therefore have `ISOLATION=NA`.

Eligibility used only the fixed performance rule: analysed candidate p95 must
be lower than that candidate's pair-specific main p95, and unanalysed
regression must be at most `1.20`. Shape, loop count, inclusive time, and
buffers are witnesses only.

- A: analysed p95 improved, but its `RESOLVER_PATH` unanalysed regression is
  `2.235045`, so it is ineligible.
- B1: unanalysed regression is acceptable, but analysed p95 is higher than
  main and its coarse loops are unchanged, so it is ineligible.
- B2: analysed p95 is lower than main and unanalysed regression is `1.006700`,
  so it is the sole eligible variant and the recommended next measurement or
  design target.

The top-level `F40_MAIN_*` baseline is A's pair because A is the first
predeclared variant. Pair-specific main baselines are machine-readable above;
eligibility uses each variant's own pair as required by the ABBA protocol.

## Candidate SQL hashes

| Variant | SQL statement | SHA-256 |
|---|---|---|
| main | product resolver | `659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c` |
| A | statement 1, coarse output suppressed | `9622518dfb3c2ecc45f6f6f9a724a72ad9065328fd94f2ade1a6a802f8f8a3d8` |
| A | statement 2, filtered coarse branch | `9df70d4680176f7c303410838d48c5b139a0a8346317932ab5482490acc363a0` |
| B1 | exact `DISTINCT ON` coarse candidate | `a2e245cadce51bffee24dcb02fa0aab71acf24ebe29634abd5b12eebba1ccd6a` |
| B2 | per-coordinate lateral `DISTINCT ON` coarse candidate | `e8a90c51771974cd7d46e5377e1de4cdf08888c8a79e14e4bf1cf79c44eca501` |

## Equality witnesses

Equality compares FACT and PERIOD rows after one shared raw-union mapper, with
sorted canonical JSON and a SHA-256 witness on each side. Timing was not
published until the per-pair equality passed.

| Variant | Statistics state | Main result SHA-256 | Candidate result SHA-256 | Raw rows |
|---|---|---|---|---:|
| A | edge unanalysed | `d1d338eee281ee200c7a2e4cdbdf85bdbd7fe5d58e96c680609a2609d2403aee` | `d1d338eee281ee200c7a2e4cdbdf85bdbd7fe5d58e96c680609a2609d2403aee` | 116 |
| A | edge analysed | `4e9b3e41d00966bf23326641019524233266e9345341e7896c604fa093bdd111` | `4e9b3e41d00966bf23326641019524233266e9345341e7896c604fa093bdd111` | 116 |
| B1 | edge unanalysed | `076df3bfac1afdb2a55b4525a152e13d7fb6da1609660091d89a26c8ca1b97ff` | `076df3bfac1afdb2a55b4525a152e13d7fb6da1609660091d89a26c8ca1b97ff` | 116 |
| B1 | edge analysed | `211b030f8e02ae3db72799e02c17025d74da35947d0372aaa2c00118fbbcbe58` | `211b030f8e02ae3db72799e02c17025d74da35947d0372aaa2c00118fbbcbe58` | 116 |
| B2 | edge unanalysed | `57c6268781998a835a1c3ab57c55bd8ba41908afe9eb2bcdbc16cab22b7dd296` | `57c6268781998a835a1c3ab57c55bd8ba41908afe9eb2bcdbc16cab22b7dd296` | 116 |
| B2 | edge analysed | `3fe5ae5ba13ec1d0b84c265ce0f64e0a221b365f22fbe610d993c01a568c311f` | `3fe5ae5ba13ec1d0b84c265ce0f64e0a221b365f22fbe610d993c01a568c311f` | 116 |

The separate coarse-emitting fixture used binding V1
(`00000000-0000-4000-8000-000000f40204`) with an older non-void fact
`f40105` and a strictly newer void fact `f40106`; it emitted no FACT row and
no `#N/A`. V2 (`00000000-0000-4000-8000-000000f40205`) used lower fact id
`f40107` non-void and higher fact id `f40108` void at the same
`valid_from`; it also emitted no FACT row and no `#N/A`. The ordinary coarse
binding emitted `#N/A`, and the unsupported binding emitted
`AGG_METHOD_UNSUPPORTED`, so the fixture could not pass by being empty.

| Variant | Coarse-fixture main SHA-256 | Candidate SHA-256 | Main/candidate rows | V1 FACT | V2 FACT | Ordinary coarse error |
|---|---|---|---:|---|---|---|
| A | `fd0a37eb76a7606257b85d6fd7c9313d4863e2273a0920624a722eab475a1277` | `fd0a37eb76a7606257b85d6fd7c9313d4863e2273a0920624a722eab475a1277` | 9 / 9 | none | none | `#N/A` |
| B1 | `fd0a37eb76a7606257b85d6fd7c9313d4863e2273a0920624a722eab475a1277` | `fd0a37eb76a7606257b85d6fd7c9313d4863e2273a0920624a722eab475a1277` | 9 / 9 | none | none | `#N/A` |
| B2 | `fd0a37eb76a7606257b85d6fd7c9313d4863e2273a0920624a722eab475a1277` | `fd0a37eb76a7606257b85d6fd7c9313d4863e2273a0920624a722eab475a1277` | 9 / 9 | none | none | `#N/A` |

## Timing protocol and results

Each main/candidate pair ran on its own fresh private database. It used two
discarded warm-ups per side, then 20 recorded observations per side, in
`main, candidate, candidate, main` repeated ten times. p95 is nearest rank 19
of 20; median is rank 10. The order below is the realised order for every
row. Main p95 is pair-specific; candidates are compared only to that row's
main.

| Pair/state | Timing source | Main warm-ups ms | Candidate warm-ups ms | Main median | Candidate median | Main p95 | Candidate p95 | Main max | Candidate max | Observations | Realised order |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| A / edge unanalysed | `STATEMENT` / `RESOLVER_PATH` | `[59.541,57.550]` | `[127.449,129.045]` | 58.373 | 130.508 | 59.346 | 132.641 | 60.938 | 132.898 | 20 / 20 | `M,C,C,M × 10` |
| A / edge analysed | `STATEMENT` / `RESOLVER_PATH` | `[9924.202,9959.562]` | `[8646.238,8749.267]` | 9971.479 | 8549.972 | 10147.370 | 8798.273 | 10506.812 | 8831.503 | 20 / 20 | `M,C,C,M × 10` |
| B1 / edge unanalysed | `STATEMENT` / `STATEMENT` | `[57.930,58.160]` | `[59.031,59.140]` | 59.213 | 59.785 | 61.196 | 62.495 | 62.652 | 62.867 | 20 / 20 | `M,C,C,M × 10` |
| B1 / edge analysed | `STATEMENT` / `STATEMENT` | `[9973.352,9977.424]` | `[9965.620,9942.046]` | 9965.893 | 9999.363 | 10038.765 | 10258.712 | 10266.676 | 11118.975 | 20 / 20 | `M,C,C,M × 10` |
| B2 / edge unanalysed | `STATEMENT` / `STATEMENT` | `[59.433,58.586]` | `[61.205,61.858]` | 59.819 | 61.343 | 62.683 | 63.103 | 63.129 | 64.333 | 20 / 20 | `M,C,C,M × 10` |
| B2 / edge analysed | `STATEMENT` / `STATEMENT` | `[9987.479,10029.331]` | `[175.357,175.656]` | 9972.677 | 174.046 | 10045.543 | 175.879 | 10103.692 | 177.240 | 20 / 20 | `M,C,C,M × 10` |

For A, the candidate number is the outer timer around transaction open, both
statements, unresolved-set calculation, and commit. It is therefore
`RESOLVER_PATH`, not statement time. Its inner p95 witnesses were:

| A state | Statement 1 p95 ms | Statement 2 p95 ms | Outer resolver-path p95 ms | Unresolved IDs | Isolation |
|---|---:|---:|---:|---:|---|
| edge unanalysed | 13.356 | 115.628 | 132.641 | 86 | `repeatable read` |
| edge analysed | 108.549 | 8690.824 | 8798.273 | 86 | `repeatable read` |

The recorded observations and complete plan JSON are retained in
`founder docs/F40-results/`. Each recorded A observation includes
`transactionIsolation`, and every timed A observation is `repeatable read`.

## Coarse branch witnesses

The main extractor selected the unique top-level UNION member whose raw
`Output` contains `'#N/A'::text`, not the normal-resolution member. Main's
coarse fact-partition Append was `846279` loops. Candidate A's statement-2
branch was selected by statement identity; its live subtree excludes only
`InitPlan` descendants belonging to suppressed branches. Candidate B1 kept
the same `846279` loop shape. Candidate B2 changed topology/shape to an
Append with `832` loops; its five leaf partition scans each ran `832` loops.

Inclusive branch-root time and shared blocks were taken once, at the branch
root, so descendants were not added a second time. Leaf scans are listed
separately in the node tables below.

## Watched controls

Every negative command exited nonzero with the labelled red message; every
restored command exited zero. The commands used Node `v22.18.0` and the
isolated database where a database was needed.

### Control 1 — executed work, not output rows

Red:

```text
{"kind":"f40-failed","message":"F40_CONTROL1_RED F40_CONTROL1_RED synthetic node requires executed work: loops=0, inclusiveMs=0."}
```

Restored:

```text
{"kind":"f40-control","control":"C1","restored":true,"coarseLoops":846279}
```

The restored guard reads the analysed B1 plan's actual coarse Append; the red
fixture has zero loops despite a zero-output shape being otherwise present.

### Control 2 — timing source

Red for `DETAIL`:

```text
{"kind":"f40-failed","message":"F40_CONTROL2_RED F40 timing source must be STATEMENT, got DETAIL."}
```

Red for `EXPLAIN_ANALYZE`:

```text
{"kind":"f40-failed","message":"F40_CONTROL2_RED F40 timing source must be STATEMENT, got EXPLAIN_ANALYZE."}
```

Restored:

```text
{"kind":"f40-control","control":"C2","restored":true,"timingSource":"STATEMENT"}
```

A is intentionally reported as `RESOLVER_PATH` under the separate A contract;
this control applies to the statement-timed main/B paths.

### Control 3 — workload, SQL hash, and A unresolved set

Red after changing the binding count from 101 to 100:

```text
{"kind":"f40-failed","message":"F40_CONTROL3_RED_manifest F40 workload manifest mismatch: {\"entityId\":\"00000000-0000-4000-8000-000000000101\",\"periodId\":\"00000000-0000-4000-8000-000000000323\",\"scenarioId\":\"00000000-0000-4000-8000-000000000601\",\"watermark\":\"2026-12-31T23:59:59.000Z\",\"cashflowBindingCount\":100,\"fixture\":{\"entityCount\":18,\"directEdgeCount\":17,\"periodCount\":66,\"factCount\":577}}"}
```

Red after altering the main SQL hash:

```text
{"kind":"f40-failed","message":"F40_CONTROL3_RED_sql F40 compiled SQL hash mismatch: 659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d120."}
```

Red after dropping one unresolved binding that has no output fact:

```text
{"kind":"f40-failed","message":"F40_CONTROL3_RED_unresolved equality stayed green while the set guard failed: F40 A unresolved set mismatch: expectedCount=86 expectedSha256=0111a74d6a4fe99fb479ccaef2a241b15195b5a62b8538a73f09b0e0588fef79 passedCount=85 passedSha256=f69f9cc91fbcfa220a8b9f006f212dc7ed3293d9d508e743ea7a74075fd5d977"}
```

The unguarded shrink first matched main equality, proving why output equality
alone is insufficient. The enforced `runCandidateA()` path then rejected the
85-ID parameter set.

Restored workload/hash:

```text
{"kind":"f40-control","control":"C3","restored":true,"manifest":{"entityId":"00000000-0000-4000-8000-000000000101","periodId":"00000000-0000-4000-8000-000000000323","scenarioId":"00000000-0000-4000-8000-000000000601","watermark":"2026-12-31T23:59:59.000Z","cashflowBindingCount":101,"fixture":{"entityCount":18,"directEdgeCount":17,"periodCount":66,"factCount":577}},"compiledSqlSha256":"659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c"}
```

Restored unresolved set:

```text
{"kind":"f40-control","control":"C3-unresolved","restored":true,"unresolvedCount":86,"parameterSha256":"3f3c9c2886e1fe9f0457e308ebf0d90a80f9de1b7f1d02018486c125e2e70047"}
```

The unresolved-set hash is per fresh fixture because the published binding
identities are regenerated; the guard compares the set within each run.

### Control 4 — coarse-emitting equality and newest-row semantics

Red after replacing V1 with an exists-only/non-void filter:

```text
{"kind":"f40-failed","message":"F40_CONTROL4_RED_exists-v1 F40 equality mismatch for F40 C4 exists-v1: 2dc837e6e33a2b0202931d1d541fb2daf3ea15b8feafd6c34d12e0c5b2edfec4/bf463582696a9baac1e9a29da64aa436387a711a71ff806eb5203ae006a8b4eb."}
```

Red after reversing the required V2 fact-id tie-break:

```text
{"kind":"f40-failed","message":"F40_CONTROL4_RED_tie-v2 F40 equality mismatch for F40 C4 tie-v2: 1ac87d7dc0e70cfe2673b80b032ffd4de143a0bc773a15d3252af455b1172015/ac5f6972c4a1a16362999d9da962475799d46471aead34627b080b3da7273947."}
```

Red after removing the coarse output branch:

```text
{"kind":"f40-failed","message":"F40_CONTROL4_RED_remove-branch F40 equality mismatch for F40 C4 remove-branch: fd0a37eb76a7606257b85d6fd7c9313d4863e2273a0920624a722eab475a1277/0b996fe8fdb5a5fe24073c547579e37446438c421b0c429bee73c1eff5064a8a."}
```

Restored output:

```text
{"kind":"f40-control","control":"C4","restored":true,"evidence":[{"variant":"A","mainResultHash":"fd0a37eb76a7606257b85d6fd7c9313d4863e2273a0920624a722eab475a1277","candidateResultHash":"fd0a37eb76a7606257b85d6fd7c9313d4863e2273a0920624a722eab475a1277","mainRows":9,"candidateRows":9,"voidNewestFact":null,"voidTieFact":null,"coarseFactError":"#N/A","statement2UnresolvedParameterSha256":"6d5ab67e13edc5d13c8040339883fb9dcc6dd2acbdeadcf2fa91e0f55495b4ef"},{"variant":"B1","mainResultHash":"fd0a37eb76a7606257b85d6fd7c9313d4863e2273a0920624a722eab475a1277","candidateResultHash":"fd0a37eb76a7606257b85d6fd7c9313d4863e2273a0920624a722eab475a1277","mainRows":9,"candidateRows":9,"voidNewestFact":null,"voidTieFact":null,"coarseFactError":"#N/A","statement2UnresolvedParameterSha256":null},{"variant":"B2","mainResultHash":"fd0a37eb76a7606257b85d6fd7c9313d4863e2273a0920624a722eab475a1277","candidateResultHash":"fd0a37eb76a7606257b85d6fd7c9313d4863e2273a0920624a722eab475a1277","mainRows":9,"candidateRows":9,"voidNewestFact":null,"voidTieFact":null,"coarseFactError":"#N/A","statement2UnresolvedParameterSha256":null}]}
```

V1 and V2 were run as separate inputs, so a qualifying coordinate in one
binding could not mask the other binding's newest-void result.

### Control 5 — A snapshot isolation

Red after inserting a fact between A's two statements under `READ COMMITTED`:

```text
{"kind":"f40-failed","message":"F40_CONTROL5_RED READ COMMITTED equality broke as expected: {\"baseline\":\"ca08e81970662ea5b0df9fe25e9c29f9f62ad619a33a2af16f1fb46f40cb602b\",\"candidate\":\"9d6da35bef1a28aeed930078a9324f2ba6256516297c229b10f9edde79d8ea10\",\"isolation\":\"read committed\"}"}
```

Restored under explicit `REPEATABLE READ`:

```text
{"kind":"f40-control","control":"C5","restored":true,"baseline":"ca08e81970662ea5b0df9fe25e9c29f9f62ad619a33a2af16f1fb46f40cb602b","candidate":"ca08e81970662ea5b0df9fe25e9c29f9f62ad619a33a2af16f1fb46f40cb602b","isolation":"repeatable read"}
```

### Control 6 — coarse-branch attribution and topology

Red for an empty plan:

```text
{"kind":"f40-failed","message":"F40_CONTROL6_RED F40 empty-plan coarse extractor found zero #N/A UNION members."}
```

Restored three-plan output:

```text
{"kind":"f40-control","control":"C6","restored":true,"both":{"branchPath":"Plan.Plans[1]","branchIndex":1,"branchNodeType":"Subquery Scan","branchInclusiveMs":0,"branchSharedBlocks":0,"appendPath":"Plan.Plans[1].Plans[0]","coarseLoops":846279,"commensurableWithMain":true,"shape":"UNCHANGED","leafScans":[{"path":"Plan.Plans[1].Plans[0].Plans[0]","nodeType":"Index Scan","parentRelationship":null,"relation":"fact_value_2026","cte":null,"planRows":null,"actualRows":null,"actualLoops":846279,"inclusiveMs":846279,"sharedHitBlocks":0,"sharedReadBlocks":0,"sharedBlocks":0,"tempReadBlocks":0,"tempWrittenBlocks":0}]},"twoNaRefused":true,"replacement":{"branchPath":"Plan.Plans[0]","branchIndex":0,"branchNodeType":"Subquery Scan","branchInclusiveMs":0,"branchSharedBlocks":0,"appendPath":null,"coarseLoops":null,"commensurableWithMain":false,"shape":"CHANGED","leafScans":[{"path":"Plan.Plans[0].Plans[0].Plans[0]","nodeType":"Index Scan","parentRelationship":null,"relation":"fact_value_2026","cte":null,"planRows":null,"actualRows":null,"actualLoops":123,"inclusiveMs":246,"sharedHitBlocks":0,"sharedReadBlocks":0,"sharedBlocks":0,"tempReadBlocks":0,"tempWrittenBlocks":0},{"path":"Plan.Plans[0].Plans[0].Plans[1]","nodeType":"Index Scan","parentRelationship":null,"relation":"fact_value_2027","cte":null,"planRows":null,"actualRows":null,"actualLoops":456,"inclusiveMs":456,"sharedHitBlocks":0,"sharedReadBlocks":0,"sharedBlocks":0,"tempReadBlocks":0,"tempWrittenBlocks":0}]}}
```

The restored extractor selected the `846279` branch when both normal and
coarse Appends were present, refused a plan with two `#N/A` members, and
reported replacement leaf scans as not commensurable rather than inventing a
loop comparison.

## Candidate node tables

These are the analysed candidate plans from the final fresh pair. The table is
ranked by inclusive cumulative time, then shared blocks, and includes every
node with `Actual Loops > 0` and inclusive time at least `50 ms`, including
zero-output nodes. `inclusive ms` is `Actual Total Time × Actual Loops`.

### A — statement 2 plan

| Path | Node | Parent | Plan rows | Actual rows | Loops | Inclusive ms | Shared blocks |
|---|---|---|---:|---:|---:|---:|---:|
| `Plan` | Nested Loop |  | 1 | 0 | 1 | 11613.839 | 18714440 |
| `Plan.Plans[11]` | Merge Join | Outer | 1 | 0 | 1 | 11613.802 | 18714440 |
| `Plan.Plans[11].Plans[0]` | Unique | Outer | 1 | 0 | 1 | 11613.801 | 18714440 |
| `Plan.Plans[11].Plans[0].Plans[0]` | Incremental Sort | Outer | 2 | 0 | 1 | 11613.801 | 18714440 |
| `Plan.Plans[11].Plans[0].Plans[0].Plans[0]` | Subquery Scan | Outer | 1 | 0 | 1 | 11613.792 | 18714440 |
| `Plan.Plans[11].Plans[0].Plans[0].Plans[0].Plans[0]` | WindowAgg | Subquery | 1 | 0 | 1 | 11613.791 | 18714440 |
| `Plan.Plans[11].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Sort | Outer | 1 | 0 | 1 | 11613.790 | 18714440 |
| `Plan.Plans[11].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Nested Loop | Outer | 1 | 0 | 1 | 11613.780 | 18714440 |
| `Plan.Plans[11].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1]` | Nested Loop | Inner | 1 | 4646 | 5418 | 10711.386 | 18713777 |
| `Plan.Plans[11].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1]` | Append | Inner | 19 | 35 | 720594 | 8647.128 | 18713772 |
| `Plan.Plans[11].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1].Plans[1]` | Index Scan | Member | 12 | 27 | 720594 | 5764.752 | 16682022 |
| `Plan.Plans[11].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1].Plans[2]` | Index Scan | Member | 3 | 8 | 720594 | 720.594 | 1300320 |
| `Plan.Plans[11].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[0]` | Hash Join | Outer | 1 | 133 | 5418 | 146.286 | 5 |
| `Plan.Plans[11].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[0].Plans[0]` | CTE Scan | Outer | 191 | 133 | 5418 | 54.180 | 5 |

### B1 — full statement plan

| Path | Node | Parent | Plan rows | Actual rows | Loops | Inclusive ms | Shared blocks |
|---|---|---|---:|---:|---:|---:|---:|
| `Plan` | Append |  | 5 | 116 | 1 | 14320.127 | 22287959 |
| `Plan.Plans[13]` | Nested Loop | Member | 1 | 0 | 1 | 14187.492 | 21977889 |
| `Plan.Plans[13].Plans[0]` | Merge Join | Outer | 1 | 0 | 1 | 14187.491 | 21977889 |
| `Plan.Plans[13].Plans[0].Plans[0]` | Unique | Outer | 1 | 0 | 1 | 14187.488 | 21977889 |
| `Plan.Plans[13].Plans[0].Plans[0].Plans[0]` | Incremental Sort | Outer | 2 | 0 | 1 | 14187.488 | 21977889 |
| `Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0]` | Subquery Scan | Outer | 1 | 0 | 1 | 14187.482 | 21977889 |
| `Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Unique | Subquery | 1 | 0 | 1 | 14187.481 | 21977889 |
| `Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Sort | Outer | 1 | 0 | 1 | 14187.475 | 21977889 |
| `Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Nested Loop | Outer | 1 | 0 | 1 | 14187.467 | 21977889 |
| `Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1]` | Nested Loop | Inner | 1 | 4646 | 6363 | 13044.150 | 21977802 |
| `Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1]` | Append | Inner | 19 | 35 | 846279 | 11001.627 | 21977802 |
| `Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1].Plans[1]` | Index Scan | Member | 12 | 27 | 846279 | 7616.511 | 19591677 |
| `Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1].Plans[2]` | Index Scan | Member | 3 | 8 | 846279 | 846.279 | 1527120 |
| `Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[0]` | Hash Join | Outer | 1 | 133 | 6363 | 197.253 | 0 |
| `Plan.Plans[10]` | Aggregate | InitPlan | 2 | 15 | 1 | 131.793 | 310070 |
| `Plan.Plans[10].Plans[0]` | Incremental Sort | Outer | 2 | 32 | 1 | 131.784 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0]` | Subquery Scan | Outer | 2 | 32 | 1 | 131.771 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0]` | Aggregate | Subquery | 2 | 32 | 1 | 131.765 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0]` | Incremental Sort | Outer | 2 | 32 | 1 | 131.741 | 310070 |
| `Plan.Plans[11]` | CTE Scan | Member | 2 | 15 | 1 | 131.740 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Subquery Scan | Outer | 2 | 32 | 1 | 131.727 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | WindowAgg | Subquery | 2 | 32 | 1 | 131.724 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Incremental Sort | Outer | 2 | 32 | 1 | 131.715 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | WindowAgg | Outer | 2 | 32 | 1 | 131.692 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Incremental Sort | Outer | 2 | 32 | 1 | 131.679 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Subquery Scan | Outer | 1 | 32 | 1 | 131.663 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | WindowAgg | Subquery | 1 | 32 | 1 | 131.659 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Sort | Outer | 1 | 33 | 1 | 131.639 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Nested Loop | Outer | 1 | 33 | 1 | 131.616 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1]` | Nested Loop | Inner | 1 | 33 | 689 | 129.532 | 309492 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1]` | Append | Inner | 6 | 2 | 91637 | 91.637 | 309487 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1].Plans[1]` | Index Scan | Member | 1 | 2 | 91637 | 91.637 | 309487 |
| `Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[0].Plans[0]` | CTE Scan | Outer | 191 | 133 | 6363 | 82.719 | 0 |

### B2 — full statement plan

| Path | Node | Parent | Plan rows | Actual rows | Loops | Inclusive ms | Shared blocks |
|---|---|---|---:|---:|---:|---:|---:|
| `Plan` | Append |  | 5 | 116 | 1 | 263.757 | 314317 |
| `Plan.Plans[10]` | Aggregate | InitPlan | 2 | 15 | 1 | 131.813 | 310070 |
| `Plan.Plans[11]` | CTE Scan | Member | 2 | 15 | 1 | 131.813 | 310070 |
| `Plan.Plans[10].Plans[0]` | Incremental Sort | Outer | 2 | 32 | 1 | 131.804 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0]` | Subquery Scan | Outer | 2 | 32 | 1 | 131.789 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0]` | Aggregate | Subquery | 2 | 32 | 1 | 131.787 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0]` | Incremental Sort | Outer | 2 | 32 | 1 | 131.762 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Subquery Scan | Outer | 2 | 32 | 1 | 131.748 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | WindowAgg | Subquery | 2 | 32 | 1 | 131.746 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Incremental Sort | Outer | 2 | 32 | 1 | 131.737 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | WindowAgg | Outer | 2 | 32 | 1 | 131.722 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Incremental Sort | Outer | 2 | 32 | 1 | 131.713 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Subquery Scan | Outer | 1 | 32 | 1 | 131.699 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | WindowAgg | Subquery | 1 | 32 | 1 | 131.696 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Sort | Outer | 1 | 33 | 1 | 131.683 | 310070 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Nested Loop | Outer | 1 | 33 | 1 | 131.659 | 310070 |
| `Plan.Plans[13]` | Nested Loop | Member | 1 | 0 | 1 | 131.244 | 4247 |
| `Plan.Plans[13].Plans[0]` | Merge Join | Outer | 1 | 0 | 1 | 131.244 | 4247 |
| `Plan.Plans[13].Plans[0].Plans[0]` | Unique | Outer | 2 | 0 | 1 | 131.243 | 4247 |
| `Plan.Plans[13].Plans[0].Plans[0].Plans[0]` | Sort | Outer | 2 | 0 | 1 | 131.243 | 4247 |
| `Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0]` | Nested Loop | Outer | 2 | 0 | 1 | 131.238 | 4247 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1]` | Nested Loop | Inner | 1 | 33 | 689 | 129.532 | 309492 |
| `Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]` | Nested Loop | Outer | 1 | 832 | 1 | 126.750 | 87 |
| `Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1]` | Hash Join | Inner | 1 | 133 | 6363 | 101.808 | 0 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1]` | Append | Inner | 6 | 2 | 91637 | 91.637 | 309487 |
| `Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1].Plans[1]` | Index Scan | Member | 1 | 2 | 91637 | 91.637 | 309487 |

## Files and verification

Added only the permitted measurement/report artifacts:

- `apps/api/test/measurements/resolve-bindings.f40.ts` — the committed
  preflight manifest, candidate builders, fixture, equality, timing, controls,
  and extractor.
- `founder docs/REPORT-F40.md` — this report.
- `founder docs/F40-results/` — six final pair artifacts, three coarse-fixture
  equality artifacts, and `summary.json`.

No file under `apps/api/src/`, `packages/`, `deploy/`, `.github/`, migrations,
seeds, demo scripts, or existing measurement support was touched. The resolver
danger zone was read and its compiled SQL measured; it was never patched.

The results directory is evidence only; all thresholds and comparisons live in
the measurement file.

## Required final gates and cleanup

- `pnpm lint` — PASS (including the intentional boundary/design-token/export
  negative fixtures).
- `pnpm typecheck` — PASS.
- `pnpm -F api test` — PASS: `54` test files and `287` tests, exit `0`, with
  `DATABASE_URL` pointed at `127.0.0.1:15432` and Node `v22.18.0`.
- Scope check — PASS: the only committed product-area file is the permitted
  `apps/api/test/measurements/resolve-bindings.f40.ts`; no product source,
  support file, resolver, package, migration, seed, deployment, or workflow was
  changed.
- Pre-disposal stray API process check — PASS: the required `ps aux | grep -E
  "tsx.*src/main.ts|node.*apps/api" | grep -v grep` produced no matching
  process (exit `1`, meaning no match).
- Pre-disposal `pgboss` client check — PASS: the required query against this
  worktree's Compose PostgreSQL returned `0 rows`; F40 started no queue worker,
  so there was no second worker consuming jobs.
- `tools/agent/dispose.sh` — PASS: run from this worktree after the checks; it
  removed this round's Compose PostgreSQL resources and volume; cleanup
  reported `0` untagged images to remove. The founder's primary stack was not
  stopped.
- Post-disposal stray API process check — PASS: the same required process check
  still produced no matching process.

No `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1` was set.

## What could not be done

- No product implementation was attempted. A winning B2 experiment would
  require a separate Ask-first decision and a founder-owned change to
  `apps/api/src/data/binding.repository.ts`.
- This is a local PostgreSQL `17.10` / Apple `arm64` statement or resolver-path
  measurement. It does not prove x86_64 behaviour, CI/cluster behaviour,
  `DETAIL` latency, concurrency, a third template, or pilot readiness.
- It does not settle the analysed/unanalysed planner flip or authorize an
  index, statistics, join-setting, schema, dependency, or threshold change.
- The inherited F37 fixture provisioner needed the temporary ignored
  `node_modules/pg-boss` link described above; a plain isolated pnpm layout
  cannot run that existing helper from `tools/provision-pgboss.mjs` without it.
  The link is not part of the committed result.
