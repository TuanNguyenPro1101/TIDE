F38_VERDICT=MIS-ESTIMATE
F38_WORST_NODE_ERROR=17
F38_GLOBAL_MAX_ERROR=6363

# F38 — `entity_edge` plan attribution

## Result

The two C1 plans first differ at `Plan.Plans[8].Plans[1]`, exactly the
`entity_scope` node named by the brief. The analysed-side worst cardinality
error over that node and its input subtree is `17`, so the fixed verdict is
`MIS-ESTIMATE` (`17 >= 10`). The separate maximum over every analysed-plan
node is `6363`; it is reported but is not part of the verdict rule.

This identifies an order-of-magnitude cardinality error in the subtree that
feeds the changed join strategy. It does not choose a statistics object, an
index, a materialisation boundary or a SQL rewrite. Those remain Ask-first
questions for a later brief. It also does not establish anything about an
x86_64 production shape, a third template, concurrency, or pilot capacity.

## Conditions and identity

- Worktree: `/Users/zik/TIDE-f38-plan-attribution`, branch
  `feature/f38-plan-attribution`.
- Measurement base: local `main` at
  `ce5247ebe0de05c6eaedc9c1a0b673a6b3745594`; this is the corrected F38 v3
  issue. The primary checkout remained on that commit and its stack was not
  stopped.
- Runtime: Node `v22.18.0`, `arm64`, 10 logical CPUs.
- Database: PostgreSQL `17.10`, worktree Compose service, owner connection at
  `127.0.0.1:15432`; no Compose CPU or memory limit.
- Fixture: 18 entities (1 `PARENT`, 17 `MEMBER_UNIT`), 17 direct active edges,
  66 periods, 577 fact rows, 38 submissions, CASHFLOW 101 bindings and
  DEBT_PLAN 37 bindings. The detail workload was the current March parent
  `UNIT` CASHFLOW submission plus the current March member `UNIT` DEBT_PLAN
  submission, both DRAFT v1 before timing. The measured resolver input was
  parent entity, period `2026-03`, scenario plan, watermark
  `2026-12-31T23:59:59.000Z`, and 101 CASHFLOW bindings.
- Statistics execution order: fresh database with the five ordinary tables
  analysed and `entity_edge` unanalysed first; independent fresh database with
  the same five tables plus `entity_edge` analysed second. No database was
  reused between states.
- Timing protocol: `application.detail(submissionId)`, two discarded warm-ups,
  then 20 recorded observations, nearest-rank median and p95. Timing source is
  `DETAIL`; `EXPLAIN ANALYZE` execution time below is plan instrumentation, not
  the detail timing source.
- A first implementation attempt was discarded because it incorrectly required
  canonical parameter hashes to be equal across independent fresh databases.
  Fresh publication generates different binding UUID parameters. The corrected
  run binds each parameter hash to its own raw artifact and reran both fresh
  cells; it does not claim cross-database parameter-hash equality.

The fixture identity hashes in both raw artifacts are:

| identity | value |
|---|---|
| entity identity | `c27d1bfb019f0c3875e34192258f8f720f1092e4b972598e0c561dd852268215` |
| edge identity | `716e1b2c6be42535b2857fb3353f524d5a10967aed89b270209516db623b444d` |
| selected-period identity | `152db44904cb892490f091171ca5ff2c465eae72749b92e82cc921f7fb745855` |

The two frozen PoC tags were not changed: `poc-demo-1` remains `e375657` and
`poc-demo-2` remains `84caf1c`.

## Plan and artifact identity

Both artifacts are raw `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS,
FORMAT JSON)` captures. Each artifact stores its compiled SQL, canonicalized
parameters, raw plan, derived node table and hashes; the verifier recomputes
the latter from the same raw object.

| state | plan fingerprint V2 | compiled SQL SHA-256 | canonical parameters SHA-256 | EXPLAIN planning ms | EXPLAIN execution ms |
|---|---|---|---|---:|---:|
| `entity_edge` unanalysed | `9567ab6e7a20ab3828bdbf693fe4b8f764d27ae32c1c79a8579b5e3e6acff078` | `659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c` | `4175a554c91172d048bc5da2b3a11f15a330c244eca255bdb12f08ac792c3bb3` | 7.819 | 92.005 |
| `entity_edge` analysed | `3fe37a609921e8d5b2a263229f24ebf2c52e287846826df41f9b16f8dcb7bd8b` | `659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c` | `8e231b0d6b0f464ee9ed656025a1d6cbafe05b2fed0739eb6ec5daa186849e7b` | 52.148 | 13,587.714 |

The SQL hash is identical, while the parameter hashes are intentionally
reported per fresh database. The fingerprints differ and match the two
published F37 values.

## Divergence and cardinality table

The analysed plan changes the D node's join filter from
`(edge.parent_entity_id = s.entity_id)` to `(edge.hv_id = ah.hv_id)`. Its
input subtree changes from a nested loop over a bitmap probe plus a worktable
scan to a CTE scan plus a hash join whose `entity_edge` input is a sequential
scan. The table below is the union of the D subtree paths in the two plans;
`N/A` means that structural path does not exist in that plan. The error is

```
max(planRows, actualRows) / max(1, min(planRows, actualRows))
```

using per-execution rows exactly as PostgreSQL reports them. `Actual Loops = 0`
is `N/A` and is excluded from maxima. The rows between the markers are the
verdict set: D plus descendants, never its ancestors.

| path | unanalysed node | unanalysed plan / actual / loops / error | analysed node | analysed plan / actual / loops / error |
|---|---|---:|---|---:|
| **D** `Plan.Plans[8].Plans[1]` | Nested Loop / Inner | `1 / 0 / 1 / 1` | Nested Loop / Inner | `17 / 0 / 1 / 17` |
| `D.Plans[0]` | Nested Loop / Inner | `1 / 17 / 1 / 17` | CTE Scan | `1 / 1 / 1 / 1` |
| `D.Plans[0].Plans[0]` | CTE Scan | `1 / 1 / 1 / 1` | N/A | `N/A` |
| `D.Plans[0].Plans[1]` | Bitmap Heap Scan / `entity_edge` | `1 / 17 / 1 / 17` | Hash Join / Inner | `17 / 0 / 1 / 17` |
| `D.Plans[0].Plans[1].Plans[0]` | Bitmap Index Scan | `3 / 17 / 1 / 5.666667` | Seq Scan / `entity_edge` | `17 / 1 / 1 / 17` |
| `D.Plans[1]` | WorkTable Scan / `subtree` | `10 / 0 / 17 / 10` | Hash Join / Inner | `17 / 0 / 1 / 17` |
| `D.Plans[1].Plans[0]` | N/A | `N/A` | Seq Scan / `entity_edge` | `17 / 1 / 1 / 17` |
| `D.Plans[1].Plans[1]` | N/A | `N/A` | Hash | `10 / 0 / 1 / 10` |
| `D.Plans[1].Plans[1].Plans[0]` | N/A | `N/A` | WorkTable Scan / `subtree` | `10 / 0 / 1 / 10` |

**End of verdict set.** The analysed-side worst value is `17`, attained at the
D node, its `Hash Join` input, and its `entity_edge` sequential scan. The
analysed-side global maximum `6363` is at
`Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0]`
(`Hash Join`, plan rows 1, actual rows 6363, loops 1), outside the verdict set.

## Detail timing

| state | timingSource | warm-ups ms | observations | count | nearest-rank median (rank 10) ms | nearest-rank p95 (rank 19) ms | max ms |
|---|---|---|---|---:|---:|---:|---:|
| `entity_edge` unanalysed | `DETAIL` | `69.770, 66.422` | recorded in `c1-edge-unanalysed.json` | 20 | 66.076 | 68.648 | 69.193 |
| `entity_edge` analysed | `DETAIL` | `9962.968, 9935.741` | recorded in `c1-edge-analysed.json` | 20 | 10,063.142 | 11,768.438 | 12,786.237 |

Control 3's fixed reproduction calculation is
`11,768.438 / 68.648 = 171.431622`, which is above the required 20x floor.
The raw artifacts are committed under `founder docs/F38-results/`.

The F37 C3 fast-plan p95 of `6,021.727 ms` under five concurrent submits is a
separate problem. This one-cell diagnostic does not address or clear it.

## Watched controls

Each red command was deliberate and exited 1. Each restored command exited 0.
The commands were run with Node `v22.18.0`, `DATABASE_URL` targeting the
worktree PostgreSQL on 15432, and the two captured artifacts already present.

### Control 1 — raw artifact binding

The control changed the first derived node-table row without changing the raw
EXPLAIN plan. Exact red output:

```text
exit=1
{"kind":"f38-failed","message":"F38_ARTIFACT_CONTROL F38 node table is not derived from the same raw EXPLAIN ANALYZE artifact."}
```

Restored output:

```text
exit=0
[f38-control] C1 raw-artifact binding restored.
```

### Control 2 — timing source

The control relabelled the detail artifact as `EXPLAIN_ANALYZE`. Exact red
output:

```text
exit=1
{"kind":"f38-failed","message":"F38_TIMING_CONTROL F38 timing source must be DETAIL, got EXPLAIN_ANALYZE."}
```

Restored output:

```text
exit=0
[f38-control] C2 DETAIL timing source restored.
```

### Control 3 — magnitude reproduction

The control replaced the analysed p95 with a deliberately sub-20x value
(`137.296 ms`). Exact red output:

```text
exit=1
{"kind":"f38-failed","message":"F38_MAGNITUDE_CONTROL F38 magnitude reproduction failed: analysed p95 137.296ms is below 20x unanalysed p95 68.648ms."}
```

Restored output:

```text
exit=0
[f38-control] C3 20x magnitude witness restored.
```

## Verification commands

All required gates ran under Node `v22.18.0` against the worktree database
where a database target was needed:

| command | result |
|---|---|
| `pnpm lint` | exit 0; ESLint, Univer boundary, package boundary, design-token and hardcoded-display-string checks passed, including their negative fixtures |
| `pnpm typecheck` | exit 0; all six present workspace typechecks passed |
| `pnpm -F api test` | exit 0; `54` test files and `287` tests passed; Vitest duration `359.76s` |

The F38-specific source and artifact checks completed before those gates:

- the measurement file typechecked under Node `v22.18.0`;
- both raw artifacts validated from their own compiled SQL, canonical
  parameters, raw `EXPLAIN ANALYZE` plan, V2 fingerprint and node table;
- the three red controls above were watched fail and restore;
- no tracked file under `apps/api/src/`, `packages/`, `deploy/`, `.github/`,
  `AGENTS.md`, `CLAUDE.md`, or any existing measurement script was changed.

## What could not be done

This is local ARM64 evidence only. The round did not and could not prove the
x86_64 runner/production plan, production autovacuum timing, another template,
concurrency, pilot capacity, or a causal performance explanation beyond the
observed cardinality estimate at the divergent subtree. No delivery test was
run; it is outside this brief. No product fix was attempted, and no schema,
statistics, index, threshold, or dependency change was authorised.
