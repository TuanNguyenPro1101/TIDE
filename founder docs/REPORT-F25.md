# F25 — resolveBindings fan-out measurement

## Result

The fan-out is driven by the entity scope produced for `CHILDREN` bindings. At
the parent shape, adding 15 member units changes `entity_scope` from 105 to
135 rows and the fact-partition probe count from 625,695 to 804,465, a
deterministic 1.285714x multiplier. Doubling the tenant's period table from 66
to 132 rows does not change the probe count or total node-execution count: the
requested period offsets still produce the same 21 requested periods and 59
period ancestors. The entity axis wins.

The 19-entity `resolveBindings` statement stayed below the fixed 30,000 ms
product-blocker threshold, but the whole direct detail handler took 6,257.510
ms and the whole direct submit handler took 7,003.408 ms. The submit observation
is outside both the §5b p95 target of 2,000 ms and its hard 3,000 ms ceiling.
A single observation cannot establish a statistical p95; it does establish a
hard-ceiling breach on this machine and shape.

No product SQL, seed data, migration, index, setting, threshold, or delivery
path was changed.

## Conditions

- Checkout at measurement time: `f3a5c6c` plus the F25 fixture/report in this
  branch; the fixture itself is committed below.
- Machine: macOS arm64, 10 logical CPUs (`os.availableParallelism()` reported
  10), no API/Keycloak/MinIO stack running. PostgreSQL was the Docker Compose
  `postgres` service, with one measurement process and no CPU limit.
- Runtime: Node `v24.15.0`, pnpm `11.18.0`. The repository asks for Node
  `22.18.0`; the run emitted the repository's unsupported-engine warning. This
  is a measurement condition, not a runtime change.
- Each scenario used `createTestDatabase()` to create a private database,
  migrate it, seed it, publish the real `CASHFLOW_DEMO` workbook, and run the
  existing controlled demo opening-balance loader. That gives 159
  `fact_value` rows, matching the F21 comparison shape; the raw seed alone is
  151 rows. The fixture then inserted only neutral `UNIT_D` through `UNIT_R`
  hierarchy members and synthetic `MONTH` periods when required.
- Every plan was captured with `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` against
  the exact compiled Kysely statement. `total node executions` below is the
  sum of `Actual Loops` across the plan tree. `fact partition loops` is the
  `Actual Loops` count on each `fact_value_*` leaf scan. `rows returned` is the
  root plan's `Actual Rows` (the application result was 11 fact rows plus 101
  period rows = 112 rows).
- The unanalysed pass was run before any explicit `ANALYZE`; the fixture also
  recorded `last_analyze=null` and `last_autoanalyze=null` for `period`,
  `indicator`, `entity_edge`, and `fact_value_2026`. The analysed pass then
  ran `ANALYZE` on the relevant dimension and fact tables in that private
  database only.

The bounded command was:

```text
perl -e 'alarm 1800; exec @ARGV' pnpm -F api exec tsx test/measurements/resolve-bindings.fanout.ts
```

## Part A — factorization of 629,937

The source CTE is `coarse_candidates` in
`apps/api/src/data/binding.repository.ts`. The evidence is in the committed
F21 raw plans, measured for `UNIT_B`, 101 bindings, 66 periods, 159 facts and
the seeded four-entity hierarchy:

| CTE/plan node | Actual rows | Actual loops | Role in the product |
|---|---:|---:|---|
| `request_methods` | 101 | 1 | One row per binding after the indicator join |
| `binding_period` | 101 | 1 | One resolved period coordinate per binding |
| `requested_periods` | 21 | 1 | Distinct roots selected by the binding offsets |
| `period_ancestors` | 63 | 3 work-table iterations | 21 roots × three ancestor levels |
| `entity_scope` | 99 | 1 | 99 scope rows: 101 requests minus the two `CHILDREN` requests that have no children for `UNIT_B` |
| `coarse_candidates` hash join | 6,363 per outer scope loop | 99 | 63 `period_ancestors` × 101 `binding_period`/request rows, repeated for each `entity_scope` row |
| each `fact_value_*` partition leaf | 3 rows in the unanalysed plan | 629,937 | The partition probe is repeated once for every coarse candidate |

The arithmetic is therefore:

```text
coarse_candidates per entity scope = 63 period_ancestors × 101 bindings = 6,363
fact partition probes              = 6,363 × 99 entity_scope rows = 629,937
average per binding                = 629,937 ÷ 101 = 6,237 = 63 × 99
```

The 6,237 is not a number of facts, components, or partitions. It is the
period-ancestor fan-out multiplied by the entity-scope fan-out for one binding.
The five partition leaves (`fact_value_2025`, `_2026`, `_2027`, `_2028`, and
`_default`) each received the same 629,937 loop count; the partition pruning
does not remove the repeated probe shape.

The old plans report 4,190,079 total node executions before `ANALYZE` and
4,210,700 after `ANALYZE`. The root returned 115 rows. The loop count was
identical in both plans, which is why statistics can change the price of the
shape but not the shape itself:

- [unanalysed F21 plan](F21-plans/resolve-unanalysed.json)
- [analysed F21 plan](F21-plans/resolve-analysed.json)

## Part B — one-axis sweeps

All rows below are on the same machine and database conditions above. The
baseline uses the parent entity with four total entities and 66 periods. The
entity sweep adds 15 member units and 15 active-hierarchy edges. The period
sweep adds 66 synthetic `MONTH` rows, leaving the hierarchy unchanged. The
combined case applies both insert sets.

| Scenario | Statistics | Entities | Periods | Facts | Bindings | `entity_scope` rows | `period_ancestors` rows | Fact loops / partition | Total node executions | Statement ms | Plan rows |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| baseline | unanalysed | 4 | 66 | 159 | 101 | 105 | 59 | 625,695 | 6,044,817 | 3,479.555 | 112 |
| baseline | analysed | 4 | 66 | 159 | 101 | 105 | 59 | 625,695 | 6,073,062 | 8,615.780 | 112 |
| entity sweep | unanalysed | 19 | 66 | 159 | 101 | 135 | 59 | 804,465 | 7,771,752 | 4,458.086 | 112 |
| entity sweep | analysed | 19 | 66 | 159 | 101 | 135 | 59 | 804,465 | 7,799,806 | 9,191.501 | 112 |
| period sweep | unanalysed | 4 | 132 | 159 | 101 | 105 | 59 | 625,695 | 6,044,817 | 3,443.028 | 112 |
| period sweep | analysed | 4 | 132 | 159 | 101 | 105 | 59 | 625,695 | 6,073,062 | 8,722.582 | 112 |
| combined | unanalysed | 19 | 132 | 159 | 101 | 135 | 59 | 804,465 | 7,771,752 | 4,452.048 | 112 |
| combined | analysed | 19 | 132 | 159 | 101 | 135 | 59 | 804,465 | 7,799,806 | 9,237.404 | 112 |

The current parent-shaped factorization is visible directly in these plans:

```text
101 bindings × 59 period_ancestors × 105 entity_scope rows = 625,695
101 bindings × 59 period_ancestors × 135 entity_scope rows = 804,465
```

The 19-entity scope multiplier is `135 / 105 = 1.285714x` in both statistics
states. Doubling `period_order` from 66 to 132 changes that CTE's actual row
count, but not the 21 requested roots, 59 ancestor rows, or fact-partition
loop count. The combined plan is therefore the entity result, not an entity ×
period multiplication.

## Part C — whole request paths at 19 entities

These are one direct invocation each of the real Nest route handlers on the
combined 19-entity/132-period/159-fact/101-binding database. They include the
application and repository work; they exclude a network socket and queue
latency. The submit call uses the real `createCalcEngine` and includes the
server recalculation and transaction.

| Path | Elapsed |
|---|---:|
| `GET /submissions/:id` route handler | 6,257.510 ms |
| submit route handler, including recalculation | 7,003.408 ms |

The submit result is outside §5b's hard `<3,000 ms` ceiling. The direct GET is
also materially above the roughly two-second demo-scale experience described
in the brief. The measurement is not a p95 sample; more runs would be needed
to estimate p95, but no threshold was moved and the hard ceiling is already
breached by this observed submit.

## Verification

- `pnpm lint` — exit 0. The negative lint fixtures printed their expected
  failures and the enclosing check passed.
- `pnpm typecheck` — exit 0 across the workspace.
- `pnpm -F api test` — exit 0, 48 files / 269 tests passed; Vitest duration
  319.78 s.
- `pnpm -F @tide/db test` — exit 0, 3 files / 76 tests passed; Vitest duration
  2.12 s.
- All commands were bounded with a shell alarm. The known Node `22.18.0`
  engine warning was emitted on each pnpm command.
- `pnpm -F web test` was not run because F25 touches no web package and does
  not require that suite.
- `deploy/delivery-test.sh` was not run, exactly as the brief requires. The
  CI forced-queue leg is therefore not proven by this round; only the founder's
  push can close that evidence boundary.

## Fixture and scope

The re-runnable fixture is
[`apps/api/test/measurements/resolve-bindings.fanout.ts`](../apps/api/test/measurements/resolve-bindings.fanout.ts).
It is intentionally not named `*.test.ts`, so Vitest's default API suite does
not run an eight-plan, multi-database measurement during ordinary CI. It
belongs to the explicit API measurement suite and is run by the command above.
Each scenario owns and drops its private database, so rerunning it does not
modify demo data.

No delivery test was run, as the F25 brief explicitly forbids it. Therefore
this round cannot prove the CI-side forced-queue leg; that remains the
founder's push/CI responsibility. No two-CPU constrained run was attempted;
this round's required sweep is a local 10-CPU host measurement, and imposing a
new resource condition would answer a different question.

## Recommendation, not a patch

The next measurement/fix round should target the repeated `coarse_candidates`
fact-partition probe and its `entity_scope` fan-out, with special attention to
the two `CHILDREN` bindings that turn three pilot children into eighteen. A
materialisation/reordering/index idea may be worth testing, but it is data
resolution/consolidation work in a danger zone and was not attempted here.
