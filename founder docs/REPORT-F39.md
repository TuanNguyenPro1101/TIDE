F39_EQUALITY=PASS
F39_ANALYSED_MAIN_P95_MS=10327.533
F39_ANALYSED_CANDIDATE_P95_MS=10177.737
F39_UNANALYSED_MAIN_P95_MS=60.685
F39_UNANALYSED_CANDIDATE_P95_MS=59.804
F39_UNANALYSED_REGRESSION=0.985482
F39_STATEMENT_BELOW_3000_MS=NO
F39_STATEMENT_BELOW_2000_MS=NO

# F39 report — coarse anti-join candidate measurement

Date: 2026-08-29. Verdict: equality passed in both C1 statistics states and
on the coarse-emitting control fixture. The candidate did not come below either
statement reference bar in the analysed state, so this round produces no
product patch and does not authorize one.

## Conditions and scope

- Host: Apple silicon, `arm64`; runtime: Node `v22.18.0` from `.nvmrc`.
- Database: PostgreSQL 17 in the isolated worktree Compose service at
  `127.0.0.1:15432`. The founder's primary stack was left running and was not
  used. Each C1 statistics state used a fresh private database created by the
  existing `createTestDatabase` helper. The coarse-emitting control used a
  separate fresh private database.
- C1 workload: parent entity, period `2026-03`, `scenarioPlan`, watermark
  `2026-12-31T23:59:59.000Z`, CASHFLOW `101` bindings, `18` entities (`1`
  `PARENT`, `17` `MEMBER_UNIT`), `17` direct hierarchy edges, `66` periods and
  `577` facts. `five-tables-analysed-edge-unanalysed` means the five ordinary
  relations were analysed and `entity_edge` was not; the other state also
  analysed `entity_edge`.
- The main statement was captured from the product repository and was asserted
  before timing. Its SHA-256 is the F38 witness
  `659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c`.
- The candidate was derived only in the new measurement file by moving both
  `binding_id`-only anti-joins into `coarse_candidates`, then removing both
  anti-joins from the final coarse branch. No product source, existing
  measurement helper, schema, seed, index, setting or threshold was changed.
  Candidate SQL SHA-256:
  `0e9dc9d69fe6276ce29612499a570425b35f002d7f0ca58012c3db873e3a3afe`.
- Timing source is `STATEMENT`, not `DETAIL` or `EXPLAIN ANALYZE`. The protocol
  used one discarded `main,candidate,candidate,main` group (two warm-ups per
  side), followed by ten recorded ABBA groups (20 observations per side).
  Each execution recorded and checked its statement SHA-256 and result hash;
  exactly one raw statement execution was made per observation.
- Rule IDs and boundaries relied on: root rule #1/D4/D45 (fixture facts were
  insert-only), root rule #2/D11 (tenant-scoped product query and fixtures),
  §5b's fixed `<2,000 ms`/`<3,000 ms` reference bars, and the F38 compiled-SQL
  witness. The `apps/api/src/data/` danger-zone boundary was respected: the
  resolver was read and its compiled SQL was measured, never edited.

## Equality witnesses

Results were mapped exactly as the repository maps FACT and PERIOD rows, sorted
into canonical JSON, and compared byte-for-byte before timing. The hashes were:

| Fixture/state | Main result SHA-256 | Candidate result SHA-256 | Rows |
|---|---|---|---:|
| C1, edge unanalysed | `a13b666b1e66e7315ebd26f1f9a339f0d69ed2ee9691b9dc85da9c7e22f625c3` | `a13b666b1e66e7315ebd26f1f9a339f0d69ed2ee9691b9dc85da9c7e22f625c3` | 116 |
| C1, edge analysed | `b826c8986e04c5b1cbcf078194957d237e10594b8c151accdafc4182e98d69e5` | `b826c8986e04c5b1cbcf078194957d237e10594b8c151accdafc4182e98d69e5` | 116 |
| Coarse-emitting fixture | `036093983ebbed7b20f7bd55bce6ecd3c88466a1dfd75a3d7a491971755b7d6d` | `036093983ebbed7b20f7bd55bce6ecd3c88466a1dfd75a3d7a491971755b7d6d` | 6 |

The C1 main/candidate result equality was checked separately in each statistics
state. The coarse fixture contained a normally resolved binding, a binding with
only an ancestor-period fact producing `#N/A`, and an `AGG_METHOD_UNSUPPORTED`
binding with its own ancestor-period fact. It therefore exercises both moved
anti-joins and the output branch rather than accepting a C1-only zero-row
coarse branch.

The two predicates depend only on `binding_id`. Applying them before
`row_number()` and `DISTINCT` removes only bindings that the final branch would
already suppress; it does not alter row ordering, the newest-row selection, or
the `(binding_id, currency_code)` pair for a retained binding. The equality
matrix above and the coarse fixture witness this claim.

The full candidate has one `resolved_values` pushdown and one
`unsupported_values` pushdown inside `coarse_candidates`, with zero matching
anti-joins left in the final coarse branch. On the coarse-emitting fixture the
full candidate's executed coarse subquery returned `1` row versus `2` for the
one-predicate candidate. The normal resolved value, `#N/A`, and
`AGG_METHOD_UNSUPPORTED` outputs remained equal.

## Timing results

These are direct statement times from the same fixture/session per row, not
F38's detail p95 and not `EXPLAIN ANALYZE` execution time. Nearest-rank p95 is
rank 19 of 20; median is rank 10.

| Statistics state | Side | Discarded warm-ups (ms) | Median (ms) | p95 (ms) | Max (ms) |
|---|---|---|---:|---:|---:|
| five tables analysed, edge unanalysed | main | `[57.394, 58.695]` | 57.884 | 60.685 | 60.821 |
| five tables analysed, edge unanalysed | candidate | `[58.478, 59.309]` | 58.842 | 59.804 | 60.182 |
| five tables plus edge analysed | main | `[10126.329, 10022.930]` | 10032.844 | 10327.533 | 10372.742 |
| five tables plus edge analysed | candidate | `[9905.031, 10050.924]` | 9980.957 | 10177.737 | 11312.963 |

Raw recorded observations, in realised ABBA order, were:

```text
unanalysed main:
[58.382,57.728,57.738,57.842,57.819,57.625,57.884,57.040,58.151,57.810,57.986,57.975,59.302,60.067,58.177,57.707,57.399,60.685,58.294,60.821]
unanalysed candidate:
[58.284,58.326,58.492,58.934,58.236,59.461,60.182,59.171,58.573,59.804,59.739,58.058,58.842,57.808,58.770,59.010,59.002,59.013,59.047,58.609]
analysed main:
[9992.936,10025.820,9992.264,10035.840,10262.258,10026.501,10057.432,10049.115,10045.397,9852.274,9963.929,10052.958,9879.615,10327.533,10032.844,10001.150,10372.742,9907.851,10033.766,10115.913]
analysed candidate:
[10041.041,9906.970,9906.233,9909.770,9887.414,10008.534,10084.386,9950.424,9941.413,9869.316,9914.331,10008.901,11312.963,10177.737,9980.957,10094.431,10137.118,10048.044,9929.410,10093.135]
```

The fixed unanalysed regression is candidate p95 / main p95 =
`59.804 / 60.685 = 0.985482`, below the `1.20` failure threshold. The
analysed candidate is only modestly lower than analysed main at this machine
and shape, but its p95 remains `10,177.737 ms`; both statement bars therefore
remain `NO`. Because statement time is only a lower bound on detail latency,
this does not clear §5b.

## Candidate analysed plan attribution

The candidate `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON)` had
planning time `6.074 ms` and execution time `13,707.631 ms`. The table is fixed
at inclusive cumulative time `>= 50 ms` and `Actual Loops > 0`, ranked by
inclusive cumulative time and then shared buffers. It intentionally includes
zero-output nodes. Inclusive time is `Actual Total Time × Actual Loops`, not
exclusive self time.

| Path | Node | Parent | Plan rows | Actual rows | Loops | Inclusive ms | Shared blocks |
|---|---|---|---:|---:|---:|---:|---:|
| Plan | Append |  | 5 | 116 | 1 | 13706.078 | 22287959 |
| Plan.Plans[13] | Subquery Scan | Member | 1 | 0 | 1 | 13570.140 | 21977889 |
| Plan.Plans[13].Plans[0] | Unique | Subquery | 1 | 0 | 1 | 13570.137 | 21977889 |
| Plan.Plans[13].Plans[0].Plans[0] | Incremental Sort | Outer | 2 | 0 | 1 | 13570.136 | 21977889 |
| Plan.Plans[13].Plans[0].Plans[0].Plans[0] | Subquery Scan | Outer | 1 | 0 | 1 | 13570.129 | 21977889 |
| Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0] | WindowAgg | Subquery | 1 | 0 | 1 | 13570.128 | 21977889 |
| Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0] | Sort | Outer | 1 | 0 | 1 | 13570.126 | 21977889 |
| Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0] | Nested Loop | Outer | 1 | 0 | 1 | 13570.113 | 21977889 |
| Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0] | Nested Loop | Outer | 1 | 0 | 1 | 13570.112 | 21977889 |
| Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0] | Nested Loop | Outer | 1 | 0 | 1 | 13570.111 | 21977889 |
| Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1] | Nested Loop | Inner | 1 | 4646 | 6363 | 12528.747 | 21977802 |
| Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1] | Append | Inner | 19 | 35 | 846279 | 10155.348 | 21977802 |
| Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1].Plans[1] | Index Scan | Member | 12 | 27 | 846279 | 6770.232 | 19591677 |
| Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1].Plans[2] | Index Scan | Member | 3 | 8 | 846279 | 846.279 | 1527120 |
| Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[0] | Hash Join | Outer | 1 | 133 | 6363 | 171.801 | 0 |
| Plan.Plans[10] | Aggregate | InitPlan | 2 | 15 | 1 | 135.214 | 310070 |
| Plan.Plans[10].Plans[0] | Incremental Sort | Outer | 2 | 32 | 1 | 135.203 | 310070 |
| Plan.Plans[11] | CTE Scan | Member | 2 | 15 | 1 | 135.197 | 310070 |
| Plan.Plans[10].Plans[0].Plans[0] | Subquery Scan | Outer | 2 | 32 | 1 | 135.182 | 310070 |
| Plan.Plans[10].Plans[0].Plans[0].Plans[0] | Aggregate | Subquery | 2 | 32 | 1 | 135.180 | 310070 |
| Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0] | Incremental Sort | Outer | 2 | 32 | 1 | 135.156 | 310070 |
| Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0] | Subquery Scan | Outer | 2 | 32 | 1 | 135.122 | 310070 |
| Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0] | WindowAgg | Subquery | 2 | 32 | 1 | 135.119 | 310070 |
| Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0] | Incremental Sort | Outer | 2 | 32 | 1 | 135.110 | 310070 |
| Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0] | WindowAgg | Outer | 2 | 32 | 1 | 135.075 | 310070 |
| Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0] | Incremental Sort | Outer | 2 | 32 | 1 | 135.065 | 310070 |
| Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0] | Subquery Scan | Outer | 1 | 32 | 1 | 135.022 | 310070 |
| Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0] | WindowAgg | Subquery | 1 | 32 | 1 | 135.016 | 310070 |
| Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0] | Sort | Outer | 1 | 33 | 1 | 135.003 | 310070 |
| Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0] | Nested Loop | Outer | 1 | 33 | 1 | 134.961 | 310070 |
| Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1] | Nested Loop | Inner | 1 | 33 | 689 | 132.977 | 309492 |
| Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1] | Append | Inner | 6 | 2 | 91637 | 91.637 | 309487 |
| Plan.Plans[10].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1].Plans[1] | Index Scan | Member | 1 | 2 | 91637 | 91.637 | 309487 |
| Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[0].Plans[0] | CTE Scan | Outer | 191 | 133 | 6363 | 57.267 | 0 |

The hot node is still the `Plan.Plans[13]` coarse branch: it returns zero rows
but consumes `13,570.140 ms` inclusive and `21,977,889` shared blocks. Its
`fact_value_2026` child still ran `846,279` loops. This is why the candidate's
structural pushdown does not produce a material statement improvement in this
run; the optimizer still performs the large physical scan before the anti-join
has eliminated the rows. This is a measurement observation, not a diagnosis or
authorization to alter the resolver.

## Watched controls

Each negative command was run against Node `v22.18.0` with an explicit bounded
tool wait, and each restored command exited zero.

### Control 1 — executed work, not output rows

Red output, by pointing the guard at an actual zero-loop node from the analysed
candidate plan:

```text
{"kind":"f39-failed","message":"F39_CONTROL1_RED selected node Plan.Plans[9].Plans[0].Plans[1].Plans[0].Plans[1] has Actual Loops=0; executed work is required."}
```

Restored output:

```text
[f39-control] C1 executed-work guard restored.
```

### Control 2 — coarse-emitting equality and both anti-joins

Red output, after suppressing the coarse output branch and using a candidate
that moved only the resolved-binding predicate:

```text
{"kind":"f39-failed","message":"F39_CONTROL2_RED F39 equality mismatch for coarse-branch removal control: 036093983ebbed7b20f7bd55bce6ecd3c88466a1dfd75a3d7a491971755b7d6d/c9f3b3bb3bdb31e44bb2a2b3a5b27ec944ba03c53dbbca2c47012f758d8482c7. | one-predicate structural witness found unsupported pushdown count=0, expected 1."}
```

Restored output:

```text
[f39-control] C2 coarse-emitting equality and dual anti-join guard restored.
```

The same control's work witness observed `coarse_candidates` subquery rows
`2` for the one-predicate candidate and `1` for the full candidate. The
unsupported binding had an ancestor-period fact, so the structural/work red
case was not inert.

### Control 3 — statement timing source

Red output for `DETAIL`:

```text
{"kind":"f39-failed","message":"F39_CONTROL3_RED F39 timing source must be STATEMENT, got DETAIL."}
```

Red output for `EXPLAIN_ANALYZE`:

```text
{"kind":"f39-failed","message":"F39_CONTROL3_RED F39 timing source must be STATEMENT, got EXPLAIN_ANALYZE."}
```

Restored output for each source control:

```text
[f39-control] C3 STATEMENT timing source restored.
```

### Control 4 — same workload

Red output, after changing the binding-count witness from `101` to `100`:

```text
{"kind":"f39-failed","message":"F39_CONTROL4_RED F39 workload manifest mismatch: {\"entityId\":\"00000000-0000-4000-8000-000000000101\",\"periodId\":\"00000000-0000-4000-8000-000000000323\",\"scenarioId\":\"00000000-0000-4000-8000-000000000601\",\"watermark\":\"2026-12-31T23:59:59.000Z\",\"cashflowBindingCount\":100,\"fixture\":{\"entityCount\":18,\"directEdgeCount\":17,\"periodCount\":66,\"factCount\":577}}"}
```

Restored output:

```text
[f39-control] C4 same-workload manifest guard restored.
```

## Files and verification

Added only:

- `apps/api/test/measurements/resolve-bindings.f39.ts` — standalone candidate,
  fresh-fixture setup, equality, timing, plan attribution and control runner.
- `founder docs/REPORT-F39.md` — this report.
- `founder docs/F39-results/` — the C1 state artifacts, coarse-emitting
  artifact and summary generated by the measurement.

The results directory is not a source of acceptance criteria; the criteria are
implemented in the measurement file. `UAT.md` was not changed because nothing
in this measurement changes what a user sees.

## What could not be done

- No product implementation was attempted. A winning candidate would require a
  separate Ask-first review of `apps/api/src/data/binding.repository.ts`.
- This statement measurement cannot prove user-visible `DETAIL` latency, x86_64
  behaviour, CI runner behaviour, a third template, concurrency, or whether a
  pilot gate can open. No delivery test was run, as the F39 brief explicitly
  excludes it; the CI side is therefore unproven here.
- The plan shows the candidate still doing the large coarse fact-partition scan.
  The report does not infer a planner fix or propose a threshold/setting/index
  change; those remain outside this round.
