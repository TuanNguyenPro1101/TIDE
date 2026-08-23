Q1 — The first structural mismatch in the 1,159-fact `candidates` branch is `Incremental Sort` (five-table state) versus `Sort` (`entity_edge` analysed); the first join beneath it changes from “join all four scopes, then probe facts” to “join `period_scope × request_methods`, then repeatedly join `entity_scope × binding_period × fact_value`”. This is a join-order change around `entity_scope` and the fact append, not a separate effect: candidate `entity_scope` loops move 1 → 3,634 and candidate fact probes 725 → 381,570.
Q2 — The plans do explain the non-monotonic run. The three five-table volumes have three distinct, replicate-stable plan fingerprints: 159 is on the 381,570-probe side of the first cliff, 359 is on a 69,195-probe middle plan, and 1,159 is on the 725-probe side of the second cliff. Their measured repository medians are 710.011 / 271.312 / 71.898 ms, matching 728 / 277 / 74 ms in direction and scale.

# F29 Round 2 — attribution

Branch `feature/f29-attribution`, based on `7a79c9f`. This round changed no
product code and did not run Round 3. The only TypeScript change extends the
shared Round 1 measurement support with `VERBOSE`, `SETTINGS`, database and
workload manifest capture, and SHA-256 evidence for the compiled SQL and
canonical parameters. The existing Round 1 guard remains unchanged.

Rules relied on: D4/D45 (the measured facts remain append-only), D11 (the real
tenant-scoped repository query is measured), the root evidence rules (real
fixture shape, distinguishable witness and watched red), and the explicit F29
authorisation for the shared measurement module. No source under
`apps/api/src/data/` was changed.

## Conditions and method

- Node `22.18.0`; PostgreSQL
  `17.10 on aarch64-unknown-linux-musl`; Compose PostgreSQL owned by this
  worktree; Apple silicon host.
- Three replicate sets, each with three fresh private databases: 159, 359 and
  1,159 facts. The 1,159 database alone was captured again after
  `ANALYZE entity_edge`: nine databases and twelve plans.
- Every database was populated completely before `ANALYZE tenant`, `entity`,
  `period`, `indicator`, and partitioned parent `fact_value` ran. Every named
  table and fact partition has non-null `last_analyze`; `last_autoanalyze` is
  null. Empty partitions have non-null `last_analyze` and zero `pg_stats` rows,
  which is an honest analysed-empty state.
- Every plan is the full result of
  `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON)`. The explicit
  `pg_settings` manifest contains all fourteen requested settings; all use the
  PostgreSQL defaults. `Settings` in the EXPLAIN result is `{}`, as expected
  when none differs from a built-in default.
- Each repository execution and its following EXPLAIN use the same captured
  compiled SQL and parameters. The SQL hash is
  `659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c`
  in all twelve captures. Parameters include freshly published binding ids, so
  their hashes differ across fresh databases; each 1,159 fast/slow pair has an
  identical parameter hash, which is the comparison that must be byte-equal.
- The stable branch roots are the `Subquery Scan` aliases `candidates` and
  `coarse`. A structural signature contains Node Type, Join Type, Parent
  Relationship, Relation Name, Alias, Index Name, CTE Name and ordered child
  signatures, excluding every cost, estimate, actual, loop, timing and buffer.
  Fingerprints are SHA-256 of that normalised JSON. A join child anchor is the
  direct child signature plus the fingerprint of its complete normalised
  subtree.

## Attribution

The stable `candidates` root is
`$.Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]`.
From that root, deterministic depth-first comparison finds the first mismatch
at relative path `.Plans[0].Plans[0]` (absolute path ending in
`Plans[0].Plans[0]`):

- five-table state: `Incremental Sort / Parent Relationship Outer`;
- plus-`entity_edge`: `Sort / Parent Relationship Outer`.

The first join with different ordered child anchors is the following inner
`Nested Loop` at relative path `.Plans[0].Plans[0].Plans[0]`:

- five-table: child anchors are `Nested Loop` then the `fact_value` `Append`;
  the first child joins `(entity_scope × binding_period)` with
  `(period_scope × request_methods)` before the append is entered;
- plus-`entity_edge`: child anchors are `Hash Join` then `Nested Loop`; the
  first child is `(period_scope × request_methods)`, while the second contains
  `(entity_scope × binding_period)` and the fact append.

That reordered nesting is the measured multiplier. It changes these executor
counts, identically in all three replicates:

| state at 1,159 | estimated / actual `entity_scope` rows | candidates `entity_scope` loops | coarse `entity_scope` loops | candidate fact probes |
|---|---:|---:|---:|---:|
| five tables analysed; `entity_edge` unanalysed | 15 / 105 | 1 | 1 | 725 |
| plus `entity_edge` analysed | 37 / 105 | 3,634 | 5,959 | 381,570 |

The planner learns the three-row edge table accurately (`reltuples=3`, six
`pg_stats` rows) but increases the `entity_scope` estimate from 15 to 37; the
actual result stays 105. The plans show the estimate change and the resulting
join reordering. They do not show a recursive-CTE execution explosion:
`entity_scope` itself is still materialised once; its scans are moved inside
the repeated joins.

The other requested estimates are stable across the 1,159 pair:

| node | estimated rows | actual rows |
|---|---:|---:|
| `requests` (`jsonb_to_recordset`) | 100 | 101 |
| `request_methods` | 1 | 101 |
| `binding_period` | 1 | 101 |
| `period_scope` | 51 | 114 |
| `entity_scope` | 15 before / 37 after | 105 |

## The two volume cliffs

All three volumes are in the five-table state with `entity_edge` unanalysed.
The relation and workload shape is deterministic, but analysing `fact_value`
after final population gives the planner a different fact cardinality at each
volume. The candidate branch changes twice:

| facts | plan fingerprint | candidate fingerprint | candidate probes | repository ms, r1/r2/r3 |
|---:|---|---|---:|---|
| 159 | `27a21c2a...e851c2` | `5041299e...22e08e` | 381,570 | 710.011 / 706.612 / 713.317 |
| 359 | `d8469859...342aaf` | `e8513ca9...c990f9` | 69,195 | 270.996 / 273.496 / 271.312 |
| 1,159 | `9b40ed78...30602` | `1da89dd8...980b5f` | 725 | 71.724 / 71.898 / 72.019 |

The 159→359 first structural mismatch is a reordered
`binding_period`/`request_methods` scan under the candidate join. The 359→1,159
first mismatch is `Merge Join` versus `Nested Loop`, followed by a child-order
change that moves the fact append after the scope joins. Therefore the old
non-monotonic figures are not cache noise hiding behind one plan: each volume
sits on a different structural plan and its probe count moves in the same
direction as wall time.

## Twelve manifests

Each linked JSON contains, beside the untouched raw plan, the full fourteen-row
planner settings manifest; statistics timestamps, `pg_stats` presence,
`reltuples` and `relpages` for all six named relations and every fact partition;
full `entity_edge` column statistics; PostgreSQL version; workload counts and
hashes; buffers; rows removed; worker inventory; JIT state; branch paths and
fingerprints. Partition counts below are 2025/2026/2027/2028/default. Every row
has workload `101 bindings / 11 facts / 101 periods / 112 root rows`.

| artifact | order | partitions | edge stats | params SHA-256 | repository / EXPLAIN ms | plan / candidate / coarse fingerprint | loops candidate/coarse; probes |
|---|---:|---|---|---|---:|---|---:|
| [r1 159 five](F29-plans/r1-facts-159-five-tables.json) | 1 | 2/117/40/0/0 | absent | `c529e205b6840d4989d85f8fb5fe81d013723f7c57c010e13c7c7eae7c352b67` | 710.011 / 814.919 | `27a21c2a` / `5041299e` / `a6d53260` | 1/1; 381,570 |
| [r1 359 five](F29-plans/r1-facts-359-five-tables.json) | 1 | 2/317/40/0/0 | absent | `b952e43293726dde13084765828968f299c38e4ca8fce4d1518b39182d9d4042` | 270.996 / 327.233 | `d8469859` / `e8513ca9` / `a6d53260` | 1/1; 69,195 |
| [r1 1159 five](F29-plans/r1-facts-1159-five-tables.json) | 1 | 2/1117/40/0/0 | absent | `a90e688d57022951251ab49daf20b1566b66ca2ecc7fecd21e56a57fb72b9f48` | 71.724 / 101.447 | `9b40ed78` / `1da89dd8` / `a6d53260` | 1/1; 725 |
| [r1 1159 + edge](F29-plans/r1-facts-1159-plus-entity-edge.json) | 2 | 2/1117/40/0/0 | manual | `a90e688d57022951251ab49daf20b1566b66ca2ecc7fecd21e56a57fb72b9f48` | 2425.254 / 3145.905 | `db58301e` / `6aa37303` / `89da3931` | 3634/5959; 381,570 |
| [r2 159 five](F29-plans/r2-facts-159-five-tables.json) | 1 | 2/117/40/0/0 | absent | `590c47f1cf1df95116a4d7337c809667d795e267ad56a9ae168ad1aa6f3a5414` | 706.612 / 816.088 | `27a21c2a` / `5041299e` / `a6d53260` | 1/1; 381,570 |
| [r2 359 five](F29-plans/r2-facts-359-five-tables.json) | 1 | 2/317/40/0/0 | absent | `f76e937739e4d2960b619a521667da1ca3dcdb0ffd4acaec544b4ec9e72f1182` | 273.496 / 329.104 | `d8469859` / `e8513ca9` / `a6d53260` | 1/1; 69,195 |
| [r2 1159 five](F29-plans/r2-facts-1159-five-tables.json) | 1 | 2/1117/40/0/0 | absent | `31c7144292f90ccde4b0d01422009160b3a811ccd488b53ea97eb18d15193105` | 71.898 / 102.351 | `9b40ed78` / `1da89dd8` / `a6d53260` | 1/1; 725 |
| [r2 1159 + edge](F29-plans/r2-facts-1159-plus-entity-edge.json) | 2 | 2/1117/40/0/0 | manual | `31c7144292f90ccde4b0d01422009160b3a811ccd488b53ea97eb18d15193105` | 2409.452 / 3162.596 | `db58301e` / `6aa37303` / `89da3931` | 3634/5959; 381,570 |
| [r3 159 five](F29-plans/r3-facts-159-five-tables.json) | 1 | 2/117/40/0/0 | absent | `55b3693792fb0dabfe413b9a43b1e3ba75f797b5b2765a50087477d347372cba` | 713.317 / 823.633 | `27a21c2a` / `5041299e` / `a6d53260` | 1/1; 381,570 |
| [r3 359 five](F29-plans/r3-facts-359-five-tables.json) | 1 | 2/317/40/0/0 | absent | `7d531ea684052268976fb09b01062b7eb4ca2f20758e5221680705c950e77cab` | 271.312 / 327.226 | `d8469859` / `e8513ca9` / `a6d53260` | 1/1; 69,195 |
| [r3 1159 five](F29-plans/r3-facts-1159-five-tables.json) | 1 | 2/1117/40/0/0 | absent | `da79ba7992d17cf57537bb94778705dbcd5b25d926990882cbb0944db3223f3c` | 72.019 / 100.595 | `9b40ed78` / `1da89dd8` / `a6d53260` | 1/1; 725 |
| [r3 1159 + edge](F29-plans/r3-facts-1159-plus-entity-edge.json) | 2 | 2/1117/40/0/0 | manual | `da79ba7992d17cf57537bb94778705dbcd5b25d926990882cbb0944db3223f3c` | 2412.588 / 3168.700 | `db58301e` / `6aa37303` / `89da3931` | 3634/5959; 381,570 |

The three replicate tuples are exactly equal for each state on full plan
fingerprint, candidate and coarse `entity_scope` loops, and candidate probes.
No parallel node appears, so no post-hoc aggregation rule or tolerance was
needed.

JIT is absent in all twelve plans. Shared reads are zero throughout. Replicate
1 root/candidate/coarse shared hits are respectively:

| state | root | candidates | coarse |
|---|---:|---:|---:|
| 159 five | 726,678 | 724,007 | 2,671 |
| 359 five | 507,543 | 504,872 | 2,671 |
| 1,159 five | 7,047 | 4,376 | 2,671 |
| 1,159 + edge | 9,180,531 | 2,161,558 | 7,018,973 |

Every per-node `Rows Removed by Filter` and `Rows Removed by Join Filter` value
is retained in `analysis.rowsRemoved`. The largest stable coarse-branch join
removal in the five-table plans is 625,047 rows. In the 1,159 fast candidate
plan the two largest join removals are 380,845 and 2,311; after analysing
`entity_edge`, the principal candidate removal is 153,927 while repeated scope
and fact scans account for the much larger buffer/probe totals.

## Execution-order bias

The plus-`entity_edge` capture necessarily follows the five-table capture on
the same 1,159 database. Its buffers are therefore warmer, which favours the
slow capture. The 1,159 pair is used only to attribute the plan flip. Its
repository ratio (about 33.7×) and EXPLAIN timings are observations, not a clean
A/B performance acceptance; Round 3 owns that screen.

## Controls and watched red

The first attempted capture stopped before writing any artifact because the
measurement validator incorrectly treated “no `pg_stats` row” as “not
analysed” for an empty partition. Exact output:

```text
Error: STATISTICS_STATE_MISMATCH: fact_value_2028 was not demonstrably analysed.
    at requireStatisticsState (/Users/zik/TIDE-f29-attribution/apps/api/test/measurements/.f29-attribution.runner.ts:253:13)
```

The validator was corrected to use `last_analyze` for state and to record
`pg_stats` presence independently. Accepted artifacts show
`fact_value_2028.last_analyze` non-null, zero rows and zero `pg_stats` rows.

Round 1 guard after changing the shared instrument, unchanged fixture:

```text
{"kind":"f29-resolve-bindings-characterisation","node":"v22.18.0","facts":159,"bindings":101,"resolvedFacts":11,"resolvedPeriods":101,"unanalysedMs":[709.383,704.4,702.895],"analysedMs":[5188.701,5241.224,5180.034],"unanalysedMedianMs":704.4,"analysedMedianMs":5188.701,"analysedToUnanalysedRatio":7.366,"unanalysedMaxRelativeSpread":0.007,"candidateFactPartitionProbes":381570,"structuralCeiling":460000,"ratioCeiling":10,"observationModel":"three repository executions per state; EXPLAIN ANALYZE is a separate seventh execution"}

 ✓ test/resolve-bindings.characterization.integration.test.ts > resolveBindings planner characterisation > freezes the current 159-fact sensitivity to analysing entity_edge 31779ms

 Test Files  1 passed (1)
      Tests  1 passed (1)
   Duration  33.45s
```

Artifact control watched red by changing only the in-memory witness from 11
resolved facts to 10; no artifact on disk was edited:

```text
Error: F29_ARTIFACT_CONTROL: r1-facts-1159-five-tables.json workload is {"bindings":101,"resolvedFacts":10,"resolvedPeriods":101,"resolvedRows":112,"compiledSqlSha256":"659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c","canonicalParametersSha256":"a90e688d57022951251ab49daf20b1566b66ca2ecc7fecd21e56a57fb72b9f48","repositoryExecutionMs":71.724,"executionRelationship":"repository and EXPLAIN are separate executions of identical compiled SQL and parameters"}
    at fail (file:///private/tmp/f29-artifact-control.mjs:6:35)
    at file:///private/tmp/f29-artifact-control.mjs:24:5

Node.js v22.18.0
```

The same control without the break:

```text
F29_ARTIFACT_CONTROL PASS: 12 plans; 9 fresh databases; workloads 101/11/101/112; statistics manifests match filenames; VERBOSE and SETTINGS present; no parallel nodes; fingerprints, branch loops and probes are exactly equal across all three replicates; each 1,159 pair hashes identical SQL and parameters.
```

## Gates

```text
pnpm lint
exit 0
Design token CSS scan passed: 2 stylesheet(s) checked.

pnpm typecheck
exit 0
Scope: 6 of 7 workspace projects; all six typechecks Done.

pnpm -F api test
exit 0
Test Files  49 passed (49)
Tests       271 passed (271)
Duration    328.64s

pnpm licence-check
exit 0
Licence allowlist passed: 301 production packages.

pnpm dep-check
exit 0
Dependency allowlist passed: scanned 7 package.json files.
```

The full-suite Round 1 guard observation was also green: ratio 7.170×, spread
2.2%, 381,570 probes.

## Not done / could not prove

- No SQL, index, schema, migration, GUC, population-path `ANALYZE`, dependency,
  prototype or optimisation was attempted.
- Round 3 was not started. These measurements identify its candidate screen;
  they do not select or validate a repair.
- `deploy/delivery-test.sh` was not run, as required. CI has not seen this
  branch because it was not pushed; closure of F21 on the CI runner remains the
  founder's later leg.
- The 1,159 timing pair is not a clean A/B due to mandated capture order and
  warm buffers. It proves plan attribution, not production latency.
