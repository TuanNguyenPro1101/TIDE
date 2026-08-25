PERSISTS
First structural divergence: `Plan.Plans[8].Plans[1]`, where the `entity_scope` Nested Loop changes its join filter; the later `es_1.binding_id = bp_3.binding_id` Merge/Hash flip remains downstream in all six Part A plans and all 18 valid Part B replicates.

# F31 — state-isolated measurement report

Date: 2026-08-25
Branch: `feature/f31-state-isolation`
Starting revision: `48397db94a732c1c27a41f3499888d4888da35a0`
Measurement commit: final evidence commit on this branch; SHA is reported at handback.
Scope: measurement only; no product optimisation, threshold change, delivery-test run, push, merge, or main-worktree edit.

## Conditions

The run used the F31 worktree's PostgreSQL Compose service on an Apple-silicon
machine with 10 logical CPUs. PostgreSQL reported:

```text
PostgreSQL 17.10 on aarch64-unknown-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit
```

The runtime was the pinned Node `v22.18.0`. The Compose PostgreSQL service was
the only service started for the measurement; no API or web server was running.
Each cell used a fresh private database from
`apps/api/test/support/test-database.ts`, then destroyed it before the next
cell. The database was created, migrated, seeded, published with the real
`CASHFLOW_DEMO` workbook, loaded with opening balances, and given the committed
F31 noise workload. No `packages/db/src/seed.ts` change was made.

The three volumes contained 101 bindings, 66 periods, and 159, 359, or 1,159
`fact_value` rows respectively. The 359 and 1,159 cases add 200 and 1,000
neutral measurement facts; the shipped seed and product SQL are unchanged.
For every cell, `tenant`, `entity`, `period`, `indicator`, and `fact_value` were
analysed. The `unanalysed` state means only that `entity_edge` was left without
manual analysis; the `analysed` state additionally ran `ANALYZE entity_edge`
before the first resolver call. Each cell recorded one first execution, two
excluded warm-ups, five observations, then `EXPLAIN (ANALYZE, BUFFERS, VERBOSE,
SETTINGS, FORMAT JSON)`.

## Part A — committed F30 plan comparison

I read the six states in the committed
`founder docs/F30-plans/candidate-{159,359,1159}.json` files and did not
regenerate them. Structural comparison was pre-order after removing timing,
buffer, cost, and row-estimate fields. The first same-position structural field
difference is the following in every volume pair:

| Volume | State | Path | Node / join | Structural condition | Plan rows | Actual rows / loops | Startup / total ms |
|---:|---|---|---|---|---:|---:|---:|
| 159 | unanalysed | `Plan.Plans[8].Plans[1]` | Nested Loop / Inner | `edge.parent_entity_id = s.entity_id` | 1 | 0 / 1 | 0.007 / 0.008 |
| 159 | analysed | same | Nested Loop / Inner | `edge.hv_id = ah.hv_id` | 3 | 0 / 1 | 0.001 / 0.003 |
| 359 | unanalysed | same | Nested Loop / Inner | `edge.parent_entity_id = s.entity_id` | 1 | 0 / 1 | 0.003 / 0.004 |
| 359 | analysed | same | Nested Loop / Inner | `edge.hv_id = ah.hv_id` | 3 | 0 / 1 | 0.001 / 0.002 |
| 1159 | unanalysed | same | Nested Loop / Inner | `edge.parent_entity_id = s.entity_id` | 1 | 0 / 1 | 0.003 / 0.004 |
| 1159 | analysed | same | Nested Loop / Inner | `edge.hv_id = ah.hv_id` | 3 | 0 / 1 | 0.001 / 0.001 |

The later target join is present in all six plans at
`Plan.Plans[11].Plans[0].Plans[0].Plans[0].Plans[1]`. It has condition
`(es_1.binding_id = bp_3.binding_id)`, estimated rows 1, actual rows 105, and
5,959 actual loops in every state:

| Volume | State | Node / join | Startup / total ms | Inclusive total × loops |
|---:|---|---|---:|---:|
| 159 | unanalysed | Merge Join / Inner | 0 / 0.019 | 113.221 ms |
| 159 | analysed | Hash Join / Inner | 0 / 0.013 | 77.467 ms |
| 359 | unanalysed | Merge Join / Inner | 0 / 0.020 | 119.180 ms |
| 359 | analysed | Hash Join / Inner | 0 / 0.013 | 77.467 ms |
| 1159 | unanalysed | Merge Join / Inner | 0 / 0.020 | 119.180 ms |
| 1159 | analysed | Hash Join / Inner | 0 / 0.013 | 77.467 ms |

The last column is an inclusive diagnostic for that node only. It is not
summed with parent or child node times.

| Volume | State | Planning ms | EXPLAIN execution ms | Shared blocks | Temp read/write | Workers planned/launched | F30 wall median ms |
|---:|---|---:|---:|---:|---:|---:|---:|
| 159 | unanalysed | 2.395 | 228.402 | 3000 | 0 / 0 | 0 / 0 | 121.903 |
| 159 | analysed | 2.301 | 162.318 | 2996 | 0 / 0 | 0 / 0 | 88.852 |
| 359 | unanalysed | 2.351 | 225.854 | 3897 | 0 / 0 | 0 / 0 | 117.149 |
| 359 | analysed | 2.439 | 165.423 | 3893 | 0 / 0 | 0 / 0 | 87.969 |
| 1159 | unanalysed | 2.415 | 227.582 | 3897 | 0 / 0 | 0 / 0 | 121.028 |
| 1159 | analysed | 2.383 | 159.052 | 3893 | 0 / 0 | 0 / 0 | 91.380 |

The downstream target's loop-weighted difference was 35.754 ms of a 66.084 ms
EXPLAIN gap at volume 159 (54.10%), 41.713 ms of a 60.431 ms gap at 359
(69.03%), and 41.713 ms of a 68.530 ms gap at 1159 (60.87%). Against the F30
wall medians, the same inclusive diagnostic is 35.754 ms / 33.051 ms = 108.18%,
41.713 ms / 29.180 ms = 142.95%, and 41.713 ms / 29.648 ms = 140.69%. These
fractions are descriptive only; the ordered plans' inclusive node times are not
additive. Part A's stop condition passed: all volume pairs share the same first
divergence, and the target join has 5,959 loops in all six plans.

## Part B — exact reconstruction and state-isolated sweep

The temporary reconstruction reproduced the required compiled SQL hash before
the sweep:

```text
compiledSqlSha256=6acdf43d7de7b5d6eb15fcc50aa8f4d20bb238bda0139b8935cdd69b3d148dbc
```

The scalar and batch equality control passed once at reconstruction level,
before the sweep; it did not run 18 times. Its two control lines were:

```text
{"kind":"equality","equal":true,"cases":["normal","nothing","self","parent","children","pinnedChildren","voidedNewest","currencyUnconstrained","currencyUsd"]}
{"kind":"batch-equality","equal":true,"cases":["liveMixedScopes","pinnedChildren","duplicateBinding"]}
```

The sweep's exact order was prescribed and observed. Timestamps below are UTC;
`orderIndex` is 0 for the first state in a replicate and 1 for the second.

| Volume | Replicate | State | Order | Started | Completed |
|---:|---:|---|---:|---|---|
| 159 | 1 | unanalysed | 0 | 06:11:23.193 | 06:11:24.899 |
| 159 | 1 | analysed | 1 | 06:11:24.917 | 06:11:26.230 |
| 159 | 2 | analysed | 0 | 06:11:26.248 | 06:11:27.582 |
| 159 | 2 | unanalysed | 1 | 06:11:27.598 | 06:11:29.274 |
| 159 | 3 | unanalysed | 0 | 06:11:29.290 | 06:11:30.938 |
| 159 | 3 | analysed | 1 | 06:11:30.953 | 06:11:32.266 |
| 359 | 1 | unanalysed | 0 | 06:11:32.283 | 06:11:33.944 |
| 359 | 1 | analysed | 1 | 06:11:33.961 | 06:11:35.300 |
| 359 | 2 | analysed | 0 | 06:11:35.316 | 06:11:36.655 |
| 359 | 2 | unanalysed | 1 | 06:11:36.670 | 06:11:38.357 |
| 359 | 3 | unanalysed | 0 | 06:11:38.372 | 06:11:40.049 |
| 359 | 3 | analysed | 1 | 06:11:40.064 | 06:11:41.403 |
| 1159 | 1 | unanalysed | 0 | 06:11:41.420 | 06:11:43.137 |
| 1159 | 1 | analysed | 1 | 06:11:43.154 | 06:11:44.561 |
| 1159 | 2 | analysed | 0 | 06:11:44.576 | 06:11:45.974 |
| 1159 | 2 | unanalysed | 1 | 06:11:45.989 | 06:11:47.699 |
| 1159 | 3 | unanalysed | 0 | 06:11:47.717 | 06:11:49.459 |
| 1159 | 3 | analysed | 1 | 06:11:49.474 | 06:11:50.882 |

### Raw timing cells

Each row contains the first execution, the two excluded warm-ups, all five
observations, the observation median, and the maximum relative spread. The
complete raw plan, manifest, canonical parameter hash, and canonical output
hash for the row are in the correspondingly named JSON file under
`founder docs/F31-plans/`.

| Volume | Rep | State | First ms | Warm-ups ms | Five observations ms | Median ms | Max relative spread |
|---:|---:|---|---:|---|---|---:|---:|
| 159 | 1 | U | 119.727 | 118.158, 113.908 | 116.611, 115.697, 117.086, 114.439, 115.848 | 115.848 | 0.012165 |
| 159 | 1 | A | 87.030 | 86.116, 86.839 | 85.199, 85.847, 88.603, 84.614, 88.268 | 85.847 | 0.032102 |
| 159 | 2 | A | 88.380 | 86.266, 86.046 | 84.903, 86.465, 88.835, 87.086, 85.953 | 86.465 | 0.027413 |
| 159 | 2 | U | 118.328 | 118.052, 116.335 | 116.983, 114.491, 116.558, 119.044, 119.441 | 116.983 | 0.021303 |
| 159 | 3 | U | 119.064 | 117.803, 113.365 | 117.711, 115.190, 115.599, 114.948, 115.220 | 115.220 | 0.021615 |
| 159 | 3 | A | 89.188 | 85.166, 85.601 | 84.982, 86.033, 88.214, 87.520, 88.011 | 87.520 | 0.029002 |
| 359 | 1 | U | 118.866 | 119.549, 119.754 | 118.274, 117.459, 117.667, 125.569, 114.687 | 117.667 | 0.067150 |
| 359 | 1 | A | 89.084 | 85.376, 86.991 | 86.288, 86.998, 86.732, 87.026, 86.167 | 86.732 | 0.006514 |
| 359 | 2 | A | 92.479 | 85.044, 87.292 | 92.375, 86.035, 87.235, 86.229, 85.782 | 86.229 | 0.071283 |
| 359 | 2 | U | 119.076 | 116.793, 116.716 | 116.862, 118.171, 118.704, 131.030, 115.037 | 118.171 | 0.108813 |
| 359 | 3 | U | 119.002 | 117.882, 120.483 | 118.110, 117.741, 113.894, 123.050, 117.227 | 117.741 | 0.045093 |
| 359 | 3 | A | 93.932 | 87.213, 86.185 | 91.805, 86.816, 87.870, 87.518, 86.033 | 87.518 | 0.048981 |
| 1159 | 1 | U | 120.166 | 117.236, 118.879 | 120.456, 118.674, 114.797, 116.407, 114.027 | 116.407 | 0.034786 |
| 1159 | 1 | A | 87.778 | 87.519, 84.996 | 86.218, 85.175, 86.156, 86.886, 85.924 | 86.156 | 0.011382 |
| 1159 | 2 | A | 87.137 | 86.711, 87.736 | 86.121, 86.433, 87.429, 86.312, 87.257 | 86.433 | 0.011521 |
| 1159 | 2 | U | 118.611 | 119.338, 117.047 | 118.363, 117.048, 115.160, 116.041, 115.217 | 116.041 | 0.020013 |
| 1159 | 3 | U | 122.336 | 121.125, 118.385 | 117.518, 118.187, 115.291, 119.887, 116.075 | 117.518 | 0.020159 |
| 1159 | 3 | A | 90.134 | 87.820, 88.596 | 87.111, 87.601, 89.369, 89.763, 87.603 | 87.603 | 0.024659 |

The parameter and output hashes below are intentionally database-specific
manifests. They were recorded, but not compared across fresh databases and are
not cross-database gates.

| Artifact | State | Canonical parameters SHA-256 | Canonical output SHA-256 |
|---|---|---|---|
| `candidate-159-r1-analysed.json` | A | `0e2b83f96f1fcf8d248ed4f7e39b4350f19a1bc77f571042f8f31b396d0755ea` | `193963dc1f9612e804f7173500d090d80704e11a0493bb6d5aa8c1213cbc18f4` |
| `candidate-159-r1-unanalysed.json` | U | `a714bdccbccf58819d2d196404beb3fa9ba0b7084c84c3817e694ca8f73c7968` | `d7c603a452f46a26f94dd465c5f97d90eef4587775cb6c657a349dad70ec9b1c` |
| `candidate-159-r2-analysed.json` | A | `0438387e311526da439fb0cf42ae2c9f51807c2c5d32cfcce63ae9c80e852164` | `2c1906dea3fdd76b53c7c8370c7f3df6f602f8d540f4f8bc7c4538ecc7fef12b` |
| `candidate-159-r2-unanalysed.json` | U | `ecd381349da56cd527f3d456c960400db2d1ec4b5417e7f73fd226b512577041` | `73f614f84dece9fc7b6ce5f441e2ef0c56b7077e2f56eeca29e5770a240b8991` |
| `candidate-159-r3-analysed.json` | A | `2909cb30475768bbeef3c2016d7cf1d6c8a552909f9602c97456729e91c7e67e` | `a288001c5a928c4fd39eb9e0939c398d9e58065c99dbb38b72228f9c5a68c404` |
| `candidate-159-r3-unanalysed.json` | U | `b0f9ea50d2a59c4c7776e663abe4e6a244abbabbf4de36e6ca9ae286050fc073` | `631d9b0bcbb02bb2d2aa85dc6ab013825d724603ea6a3a5c2fa86a5ca53ebfdc` |
| `candidate-359-r1-analysed.json` | A | `1d19d08c20026e2e960117b1df34b0a14c87d8dc82dc9c36d90583c4e8c3d1d2` | `c3e1c2f6b8dd7c807f5b6a3f68efd2b14f07b66c8c71022e474e60ca93f52593` |
| `candidate-359-r1-unanalysed.json` | U | `f1cd35442452bdc5fa0acac490b94941962a85a858daf64ae5b66610b8b37dc8` | `cf5d3e763d30bcc44b2a045caedfc8541812a4eb814c80e97e7c124f2a4333f0` |
| `candidate-359-r2-analysed.json` | A | `68e0e0d160d1a35afb1a07580a8693290e52916a6c15ec801eb91b897408dea2` | `45f408d0fbfa2b1fd46209ab66c41e9de1e2ed91821eb0529e809e82cc6be3ba` |
| `candidate-359-r2-unanalysed.json` | U | `6fdeed70b461a5391667e184d1bfcaba2586de7be6f10308d49074ff296d0885` | `eec8f4142a3fb737c811b0086a0afc0e1b0f1469fbd4a7b1371899c937e4646c` |
| `candidate-359-r3-analysed.json` | A | `4cece189b3ee2374a94f706b651d2600781eae0e81f9014e6298d8a9ae66a8c7` | `551e0ebcf3347f36d473348cd2224a0cc996d656a6d920cdf80e716d1fb1bd90` |
| `candidate-359-r3-unanalysed.json` | U | `d1289d0cd83c9009bfca79213a99a29afff8fc824e59e2119da9c10c5e7a85c7` | `43d37cccf06a94e8acb90f954419427415b5c6da0a6c1c1bb337bfaece74db17` |
| `candidate-1159-r1-analysed.json` | A | `22e9110cb228d3e9a3721c76366b8f343186bb668dea13c668ca46116610d932` | `ec275b4aadea4378966e6838645f19a1c988c99ac79205bd465e75ad1a78c022` |
| `candidate-1159-r1-unanalysed.json` | U | `414b1818b868b3c20bdd83d56ae7ca6f77409c42d17af8140f8203a2b607a4eb` | `289ad7feb0dd24f8636c49b1edcefd300ac0fdb31b526b38fc2c68ac10e1850a` |
| `candidate-1159-r2-analysed.json` | A | `3e9b7eee13b905048c64074fc21bf91a9624a7b5b45c01edbddfa629d5037fc8` | `3ccd18c7d022b4fcc7229e4af29a68ad58f18dbf4374a6a12c5c990558d5727b` |
| `candidate-1159-r2-unanalysed.json` | U | `eab5d764881e826419e9753c898ee67ef2d9192c8d5339894942ea294c016606` | `edb04a9d58714a05f67a1135753236b36c10c8643aa477eebe51bac5c66ec638` |
| `candidate-1159-r3-analysed.json` | A | `6c5e954ab3194780f1f873f662fff32310dee37a98afb0d12c7517f5e0ad2fd6` | `eb0d899fffd065a4a4b39df2cd9a89633fd6975fd271ace190a2cbd36381cc50` |
| `candidate-1159-r3-unanalysed.json` | U | `888f303c28f6d961efd85c2bf01dc21e3e31f62bd9eed0ce12c37750645fffab` | `71b33b7eef3770820fc8cf2ef49a85715dccae091bc63eb23e748bd5caa0178d` |

### Per-volume result and fixed controls

All 18 cells had 101 bindings, 11 resolved facts, 101 resolved periods, the
expected compiled SQL SHA, 725 normal-coordinate rows, 202 coarse-coordinate
rows, and 927 fact-partition loops. All had zero temporary reads/writes, zero
planned/launched workers, and no JIT object. The invariant scan over the 18
artifacts returned `0` violations.

Plan fingerprints were stable across replicates within each volume and state:

| Volume | Unanalysed fingerprint | Analysed fingerprint | U replicate median range | A replicate median range | U max/min | A max/min |
|---:|---|---|---:|---:|---:|---:|
| 159 | `26cff9b6…063887` | `cccf8fb6…90df07e7` | 115.220–116.983 | 85.847–87.520 | 1.0153 | 1.0195 |
| 359 | `95f336c4…2881b2b` | `8b6185b8…ba36a` | 117.667–118.171 | 86.229–87.518 | 1.0043 | 1.0149 |
| 1159 | `95f336c4…2881b2b` | `8b6185b8…ba36a` | 116.041–117.518 | 86.156–87.603 | 1.0127 | 1.0168 |

The omitted fingerprint characters and every database-specific hash are in the
raw JSON artifacts; the abbreviated values above are only for readability.

| Volume | U = median of U replicates | A = median of A replicates | Symmetric ratio | Signed gap U−A | Lowest U > highest A |
|---:|---:|---:|---:|---:|---|
| 159 | 115.848 ms | 86.465 ms | 1.339825 | 29.383 ms | 115.220 > 87.520: yes |
| 359 | 117.741 ms | 86.732 ms | 1.357527 | 31.009 ms | 117.667 > 87.518: yes |
| 1159 | 116.407 ms | 86.433 ms | 1.346789 | 29.974 ms | 116.041 > 87.603: yes |

The reconstruction-level scalar/batch equality control passed. Separately, each
of the 18 cells carried its own compiled-SQL SHA, result-count witness,
canonical output SHA, plan shape, and fresh-DB statistics-state proof. Every
symmetric ratio is above 1.25, every signed gap is positive, and the replicate
ranges do not overlap. Under the fixed F31 definition, the residual
**PERSISTS**.

The exact sweep conclusion line was:

```text
{"kind":"f31-verdict","verdict":"PERSISTS","summaries":[{"volume":159,"unanalysed":[115.848,116.983,115.22],"analysed":[85.847,86.465,87.52],"U":115.848,"A":86.465,"symmetricRatio":1.339825,"signedGap":29.383,"maxMinSpread":1.362692,"firstDivergence":{"path":"Plan.Plans[8].Plans[1]","unanalysed":{"Node Type":"Nested Loop","Join Type":"Inner","Parent Relationship":"Inner","Join Filter":"(edge.parent_entity_id = s.entity_id)"},"analysed":{"Node Type":"Nested Loop","Join Type":"Inner","Parent Relationship":"Inner","Join Filter":"(edge.hv_id = ah.hv_id)"}}},{"volume":359,"unanalysed":[117.667,118.171,117.741],"analysed":[86.732,86.229,87.518],"U":117.741,"A":86.732,"symmetricRatio":1.357527,"signedGap":31.009,"maxMinSpread":1.370432,"firstDivergence":{"path":"Plan.Plans[8].Plans[1]","unanalysed":{"Node Type":"Nested Loop","Join Type":"Inner","Parent Relationship":"Inner","Join Filter":"(edge.parent_entity_id = s.entity_id)"},"analysed":{"Node Type":"Nested Loop","Join Type":"Inner","Parent Relationship":"Inner","Join Filter":"(edge.hv_id = ah.hv_id)"}}},{"volume":1159,"unanalysed":[116.407,116.041,117.518],"analysed":[86.156,86.433,87.603],"U":116.407,"A":86.433,"symmetricRatio":1.346789,"signedGap":29.974,"maxMinSpread":1.364014,"firstDivergence":{"path":"Plan.Plans[8].Plans[1]","unanalysed":{"Node Type":"Nested Loop","Join Type":"Inner","Parent Relationship":"Inner","Join Filter":"(edge.parent_entity_id = s.entity_id)"},"analysed":{"Node Type":"Nested Loop","Join Type":"Inner","Parent Relationship":"Inner","Join Filter":"(edge.hv_id = ah.hv_id)"}}}]}
```

## Watched-red control

Before the full run I changed only `EXPECTED_TARGET_LOOPS` from `5959` to
`5958`. The command failed as expected; this is the observed output verbatim:

```text
Error: Expected target join loops 5958, got 5959.
    at targetSummary (/Users/zik/TIDE-f31-state-isolation/apps/api/test/measurements/resolve-bindings.f31.ts:262:11)
    at measureCell (/Users/zik/TIDE-f31-state-isolation/apps/api/test/measurements/resolve-bindings.f31.ts:373:24)
    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)
    at async main (/Users/zik/TIDE-f31-state-isolation/apps/api/test/measurements/resolve-bindings.f31.ts:505:26)
undefined
/Users/zik/TIDE-f31-state-isolation/apps/api:
[ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL] Command failed with exit code 1: tsx test/measurements/resolve-bindings.f31.ts
```

The expected value was restored to `5959` before the successful sweep. The
control would still accept a wrong answer that preserved the target join's
loop count while changing a different part of the plan; that is why the fixed
compiled SQL SHA, equality cases, coordinate cardinalities, fact loop count,
plan fingerprint, and output witnesses are all required together. The equality
fixture covers the nine scalar cases and three batch cases named above, but no
finite fixture proves every possible resolver input outside that matrix.

## Follow-up artifact verifier

`apps/api/test/measurements/resolve-bindings.f31.verify.ts` is an offline,
standalone verifier. It reads exactly the expected 18 JSON filenames from
`founder docs/F31-plans/`; it does not import the resolver, reconstruct SQL, or
connect to PostgreSQL. It fail-closes on the filename set, three cells per
volume/state, one stable fingerprint per state, the compiled SQL SHA, 101/11/101
workload witnesses, entity-edge statistics state, 725/202 coordinates, 927 fact
loops, target path/type/5,959 loops, zero temp blocks/JIT/workers, timing shape,
replicate spread, prescribed execution order, and the recomputed `PERSISTS`
verdict. The acceptance review strengthened this further: the verifier now
recomputes the structural fingerprint, coordinate cardinalities, fact loops,
target join, worker/temp/JIT state and first divergence from each `rawPlan`
instead of trusting the adjacent summary fields.

The committed-artifact command passed:

```text
{"kind":"f31-artifact-verification","valid":true,"files":18,"verdict":"PERSISTS","summaries":[{"volume":159,"U":115.848,"A":86.465,"symmetricRatio":1.339825,"signedGap":29.383,"lowestU":115.22,"highestA":87.52},{"volume":359,"U":117.741,"A":86.732,"symmetricRatio":1.357527,"signedGap":31.009,"lowestU":117.667,"highestA":87.518},{"volume":1159,"U":116.407,"A":86.433,"symmetricRatio":1.346789,"signedGap":29.974,"lowestU":116.041,"highestA":87.603}]}
```

The per-state fingerprint guard in `resolve-bindings.f31.ts` now checks each
state's fingerprint set independently before any cross-state comparison. The
watched-red verifier used a temporary copy outside the repository with only
`candidate-159-r1-unanalysed.json.plan.targetJoin.actualLoops` changed to 5958.
Its exact failure was:

```text
/Users/zik/TIDE-f31-state-isolation/apps/api/test/measurements/resolve-bindings.f31.verify.ts:33
  throw new Error(message);
        ^


Error: candidate-159-r1-unanalysed.json.plan.targetJoin.actualLoops expected 5959, got 5958.
    at fail (/Users/zik/TIDE-f31-state-isolation/apps/api/test/measurements/resolve-bindings.f31.verify.ts:33:9)
    at equalNumber (/Users/zik/TIDE-f31-state-isolation/apps/api/test/measurements/resolve-bindings.f31.verify.ts:75:28)
    at readCell (/Users/zik/TIDE-f31-state-isolation/apps/api/test/measurements/resolve-bindings.f31.verify.ts:185:3)
    at <anonymous> (/Users/zik/TIDE-f31-state-isolation/apps/api/test/measurements/resolve-bindings.f31.verify.ts:224:31)
    at Array.map (<anonymous>)
    at verifyDirectory (/Users/zik/TIDE-f31-state-isolation/apps/api/test/measurements/resolve-bindings.f31.verify.ts:224:17)
    at main (/Users/zik/TIDE-f31-state-isolation/apps/api/test/measurements/resolve-bindings.f31.verify.ts:276:17)
    at path (/Users/zik/TIDE-f31-state-isolation/apps/api/test/measurements/resolve-bindings.f31.verify.ts:281:1)
    at Object.<anonymous> (/Users/zik/TIDE-f31-state-isolation/apps/api/test/measurements/resolve-bindings.f31.verify.ts:281:6)

Node.js v22.18.0
```

The temporary copy was removed. The 18-database sweep was not rerun.

The acceptance review also watched the raw-plan boundary fail independently.
It left the summary witness at 5,959, changed only the target node's
`rawPlan.Actual Loops` to 5,958 in another temporary copy, and observed:

```text
Error: candidate-159-r1-unanalysed.json.rawPlan.target.Actual Loops expected 5959, got 5958.
```

That proves a truthful-looking summary cannot hide a changed raw plan. The
temporary acceptance copy was removed. This verifier-only hardening was made
after the implementer's second handback; no measurement artefact or product
source changed.

The hardened verifier then passed against the committed artefacts under exact
Node `22.18.0` in a read-only container and recomputed the same three ratios and
`PERSISTS` verdict.

## Temporary source and restoration proof

The only product SQL temporarily changed was the exact F30 reconstruction in
`apps/api/src/data/binding.repository.ts`. `periodCoordinateCtes()` was not
copied or changed. The temporary source reproduced the required compiled SQL
SHA; it was restored before validation and commit.

SHA-256 recorded before reconstruction and after restoration:

```text
e7d7bc8e92866c28aa251ad6fde4a8ceeb1edec1af8b88b3611dba236fdc4de2  apps/api/src/data/binding.repository.ts
3ca818b6dcd0da4903a272c7d6000917919b0430903488f1b50bb621c5783454  apps/api/src/data/period-coordinate.ts
8b77cdf0ede845a722beb44cb7b398a03fab6e24da66b673799ae0ba51ce1104  apps/api/src/data/submission.repository.ts
```

`git diff --exit-code HEAD --` for those three paths was empty after
restoration. The remaining source changes are measurement-only:

- `apps/api/test/measurements/resolve-bindings.measurement-support.ts` exposes
  the compiled SQL text so the exact-SHA mismatch path can save evidence;
- `apps/api/test/measurements/resolve-bindings.f31.ts` is a standalone script,
  not a Vitest file and not wired into the default suite. It creates the 18
  fresh-DB cells, records raw plans/manifests, and emits the verdict;
- `apps/api/test/measurements/resolve-bindings.f31.verify.ts` is the offline
  committed-artifact verifier described above;
- `founder docs/F31-plans/` contains the 18 raw JSON plans and database-specific
  manifests.

## Verification

All commands below ran under Node `22.18.0` from the worktree. The initial
unprivileged attempt to launch `tsx` was blocked by an IPC-pipe `EPERM`; it ran
successfully with the same command under the permitted local runtime context.
No measurement cell ran during the failed attempt.

| Command | Result |
|---|---|
| `pnpm lint` | PASS. ESLint and all boundary/design/i18n fixtures passed. |
| `pnpm typecheck` | PASS. All six applicable workspace projects completed. |
| `pnpm -F api test` | PASS, 49 files / 271 tests, 334.98 s, exit 0. |
| `pnpm licence-check` | PASS, 301 production packages; allowlist and SPDX fixtures passed. |
| `pnpm dep-check` | PASS; dependency allowlist passed and banned-dependency fixture correctly failed. |

The API suite's final Vitest summary was:

```text
Test Files  49 passed (49)
Tests       271 passed (271)
Duration    334.98s (transform 1.09s, setup 0ms, collect 24.33s, tests 305.64s, environment 3ms, prepare 1.21s)
```

## What this does not prove

The brief prohibits `deploy/delivery-test.sh`, so the Kubernetes/CI runner side
was not proven here. The F30 bounded-regression leg against main was also not
run, and this measurement does not promote the temporary reconstruction or any
future SQL candidate. The result is local, fresh-database evidence that the
statistics residual survives order-independent state isolation; it is not a
claim about the CI runner's absolute wall-clock.

No product threshold, planner setting, index, migration, seed, data-layer
design, or production SQL remains changed. The rules relied on are the
measurement/evidence rules in `AGENTS.md`, plus D4/D45/R6 for preserving
insert-only fact semantics, D7 for snapshot boundaries, and D11 for tenant
scoping. No delivery path was exercised.
