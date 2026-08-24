# F30 — explicit coordinate relations

## Verdict

**Structural survivor: NO. Ship candidate: NO. Product source restored.**

The two materialised coordinate relations removed the catastrophic plan cliff
and made the real submit integration file about four times faster, but the
candidate fails two pre-committed hard legs:

- statistics insensitivity is **1.372× / 1.332× / 1.324×** at 159 / 359 / 1,159
  facts, all above 1.25×;
- 1,159 facts with `entity_edge` unanalysed is **121.028 ms**, 1.693× its
  same-session main baseline of 71.482 ms.

It also misses the improvement target in both unanalysed small-volume cells.
The candidate is therefore dead under the brief even though it is a large
improvement in five of six wall-clock cells.

Rules relied on: D4/D45/R6 (facts remain INSERT-only), D7 (snapshot-pinned
children preserved), D11 (production tenant-scoped repository query), and the
danger-zone/evidence rules in the root and API `AGENTS.md` files.

## Relation shape measured

The temporary product patch changed only `binding.repository.ts`:

- `normal_coordinates AS MATERIALIZED` consumed the existing
  `request_methods`, `binding_period`, `period_scope` and `entity_scope`; it
  carried the complete fact predicate plus `period_start_date`.
- `coarse_coordinates AS MATERIALIZED` consumed the same existing request,
  binding and entity relations plus `period_ancestors`; it carried the complete
  fact predicate, the ancestor period, fiscal year and depth.
- Each relation used `SELECT DISTINCT`. For repository-provided bindings, where
  a binding id names one predicate, this and the existing `UNION`-based entity
  scope guarantee at most one row per `(binding_id, entity_id, period_id)`.
  Both relations materialised once with stable cardinalities: 725 normal and
  202 coarse rows in all six candidate plans.
- `candidates` joined `fact_value` once to the normal relation;
  `coarse_candidates` joined it once to the coarse relation. Both were explicit
  planner boundaries, not planner-selected inlining.
- `periodCoordinateCtes()` was neither changed nor copied.

The duplicate-input control passes the same identical binding twice. Main
deterministically returns one fact with witness **11**, not 0 or 22, plus four
identical period rows; the candidate preserved that exact result. The four
period rows are surprising but are now characterised, not redefined. A policy
to de-duplicate inputs or change period multiplicity remains an Ask-first
contract decision and was not made here.

## Equality and watched red

Main baseline, then candidate:

```text
{"kind":"equality","equal":true,"cases":["normal","nothing","self","parent","children","pinnedChildren","voidedNewest","currencyUnconstrained","currencyUsd"]}
{"kind":"batch-equality","equal":true,"cases":["liveMixedScopes","pinnedChildren","duplicateBinding"]}
```

The new duplicate guard was watched failing by changing only its committed
expected witness from 11 to 22:

```text
{"kind":"equality","equal":true,"cases":["normal","nothing","self","parent","children","pinnedChildren","voidedNewest","currencyUnconstrained","currencyUsd"]}
{"kind":"batch-equality","equal":false,"cases":["liveMixedScopes","pinnedChildren","duplicateBinding"]}
Error: Batch equality matrix differs from /Users/zik/TIDE-f30-coordinates/apps/api/test/measurements/resolve-bindings.batch-equality.baseline.json.
    at main (/Users/zik/TIDE-f30-coordinates/apps/api/test/measurements/resolve-bindings.equality.ts:431:30)
```

The expected witness was restored before candidate work.

## Measurement conditions

- Apple silicon; PostgreSQL 17 in this worktree's Compose project; Node
  22.18.0; pnpm 11.18.0.
- One fresh private database per `(variant, volume)`.
- Per database: populate; analyse tenant/entity/period/indicator/fact_value;
  first execution; two excluded warm-ups; three observations; analyse
  `entity_edge` exactly once; repeat.
- 101 bindings, 11 facts and 101 period results in every execution.
- Every candidate first execution was below 10 seconds, so the policy retry was
  not triggered.
- All twelve raw plans are retained as two states in each of six JSON artefacts
  under `founder docs/F30-plans/`, with manifests, settings, SQL/parameter
  hashes and full `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON)`.
- No cell exceeded 20% spread; none is invalid. JIT was absent and workers
  launched were zero in every main and candidate plan.

## Gate matrix

`U` means `entity_edge` unanalysed; `A` means analysed. Every comparison uses
the exact same-session main cell.

| facts | state | main first / median ms | candidate first / median ms | wall ratio | main / candidate shared blocks | buffer ratio | temp R/W | status |
|---:|:---:|---:|---:|---:|---:|---:|---:|---|
| 159 | U | 753.822 / 711.605 | 132.364 / 121.903 | 0.171× | 726,678 / 3,000 | 0.004× | 0 / 0 | PASS |
| 159 | A | 5,726.421 / 5,292.973 | 88.896 / 88.852 | 0.017× | 11,488,110 / 2,996 | 0.0003× | 0 / 0 | PASS |
| 359 | U | 282.695 / 273.904 | 127.804 / 117.149 | 0.428× | 507,543 / 3,897 | 0.008× | 0 / 0 | PASS |
| 359 | A | 13,604.711 / 13,295.702 | 88.442 / 87.969 | 0.007× | 49,961,775 / 3,893 | 0.00008× | 0 / 0 | PASS |
| 1,159 | U | 77.136 / 71.482 | 123.398 / 121.028 | **1.693×** | 7,047 / 3,897 | 0.553× | 0 / 0 | **FAIL — bounded regression** |
| 1,159 | A | 2,441.020 / 2,477.364 | 90.815 / 91.380 | 0.037× | 9,180,531 / 3,893 | 0.0004× | 0 / 0 | PASS |

Statistics-insensitivity hard leg:

| facts | candidate max/min | status |
|---:|---:|---|
| 159 | **1.372×** | FAIL |
| 359 | **1.332×** | FAIL |
| 1,159 | **1.324×** | FAIL |

Every buffer comparison passes 1.25×; every temp count is zero; every worker
comparison is 0 versus 0. Candidate warm spreads were 1.57% / 0.33%, 0.86% /
0.34%, and 3.62% / 0.90% for U/A at 159, 359 and 1,159 respectively.

The fact-partition diagnostic is structurally measurable: 927 total loops in
every candidate state. `Actual Rows × Actual Loops` is zero, demonstrating again
why it cannot be a gate. Four empty-year partitions use sequential scans. The
2026 partition uses
`fact_value_2026_tenant_id_indicator_id_period_id_idx` at 159 and
`fact_value_2026_tenant_id_entity_id_period_id_indicator_id__idx` at 359/1,159.

## Improvement target

The target ceiling is 1.25 × main 1,159-U = **89.352 ms**.

| facts | state | candidate ms | candidate / reference | target |
|---:|:---:|---:|---:|---|
| 159 | U | 121.903 | 1.705× | MISS |
| 159 | A | 88.852 | 1.243× | MEET |
| 359 | U | 117.149 | 1.639× | MISS |
| 359 | A | 87.969 | 1.231× | MEET |

Overall improvement target: **missed**.

## Real-path integration and cell history

Exact command, run three times before and three times after in this session:

```text
cd apps/api
pnpm exec vitest run test/submission.commit.integration.test.ts --reporter=default
```

- main Vitest durations: 21.45 s, 18.39 s, 18.23 s; median **18.39 s**.
- candidate: 5.22 s, 4.54 s, 4.43 s; median **4.54 s**.
- ratio **0.247×**, PASS against 1.25×.

The own-path cell-history proof and the merged Round 1 guard both passed:

```text
Test Files  2 passed (2)
Tests       8 passed (8)
cell-history.integration.test.ts (7 tests) 652ms
f29-resolve-bindings-characterisation: ratio=0.74 spread=0.032 probes=725
```

Hashes before the candidate and after mandatory restoration:

```text
e7d7bc8e92866c28aa251ad6fde4a8ceeb1edec1af8b88b3611dba236fdc4de2  apps/api/src/data/binding.repository.ts
3ca818b6dcd0da4903a272c7d6000917919b0430903488f1b50bb621c5783454  apps/api/src/data/period-coordinate.ts
8b77cdf0ede845a722beb44cb7b398a03fab6e24da66b673799ae0ba51ce1104  apps/api/src/data/submission.repository.ts
```

`git diff --exit-code` for all three product files is empty. The shared
measurement-support module was not changed or forked.

## Final gates on restored product source

All commands ran under Node 22.18.0:

```text
pnpm lint
exit 0
Design token CSS scan passed: 2 stylesheet(s) checked.

pnpm typecheck
exit 0
Scope: 6 of 7 workspace projects; all typechecks Done.

pnpm licence-check
exit 0
Licence allowlist passed: 301 production packages.

pnpm dep-check
exit 0
Dependency allowlist passed: scanned 7 package.json files.

jq empty founder docs/F30-plans/*.json
exit 0

pnpm -F api test
exit 0
Test Files  49 passed (49)
Tests       271 passed (271)
Duration    346.68s
Round 1 characterisation: ratio=7.238 spread=0.004 probes=381570
```

## What remains / recommendation

- Nothing from the candidate remains in product source. Only the duplicate
  guard, F30 measurement instrument, raw plans and this report remain.
- The explicit-relation direction is materially better but not yet a survivor.
  The next measurement should explain why the unanalysed relation takes roughly
  121 ms while the analysed relation takes roughly 89 ms even though both emit
  exactly 725/202 coordinate rows and 927 fact-partition loops. Do not ship this
  patch or tune a threshold first.
- A plausible next experiment is to attribute that residual 32 ms inside the
  coordinate materialisation itself, with node timings and estimates, before
  considering a narrower relation key or a different de-duplication boundary.
  That remains danger-zone work and needs a new founder-approved brief.
- No delivery test, push, merge or CI run was performed, as required. Therefore
  nothing here proves the 2-CPU runner or cold-pod delivery path.
