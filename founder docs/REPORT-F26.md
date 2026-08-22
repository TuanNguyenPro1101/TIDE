# F26 — partial result: the coarse branch is collapsed, but the acceptance metric still sees `candidates`

## Status

This round is intentionally handed back as **partial, not acceptance-complete**.

The authorized `coarse_candidates` branch now scans a tenant/scenario-scoped
materialized fact set once per partition, while preserving its original
`row_number()` newest-row semantics and the `ordinal = 1 AND is_void = FALSE`
guard. The coarse branch's own partition scans fell from 625,695 to 1.

The committed measurement metric, however, measures the maximum loop count over
all `fact_value_*` scans. The untouched `candidates` branch already runs each
partition 381,570 times at the baseline shape and 490,590 times at the
19-entity shape. Therefore the overall metric is still 381,570 / 490,590,
above the fixed 62,570 acceptance threshold. Reaching that threshold requires
changing `candidates`, which this brief explicitly forbids. I stopped there.

The equality matrix passes byte-for-byte. The latest pinned-Node-22 submit
measurement was 3,142.752 ms; an immediately preceding identical run was
2,994.219 ms. The threshold has no stable margin, so I do not report the
product target as reliably met either.

## What changed

1. `coarse_candidates` now contains a nested `MATERIALIZED` CTE,
   `coarse_fact_rows`, filtered by the request tenant and scenario. The outer
   join retains the explicit `coarse_fact_rows.tenant_id = request_methods.tenant_id`
   predicate for D11, and retains all original coordinate, watermark, snapshot,
   currency, source, component, ordering, and void semantics.
2. The new Part A integration fixture inserts an older live fact and a newer
   void fact at one ancestor coordinate, plus a newest-void-only coordinate. It
   requires both to produce no coarse pair.
3. The equality measurement fixture covers nine cases and compares the current
   canonical JSON to a committed before-SQL snapshot.
4. The F25 measurement fixture now records `resolveMs` in each scenario record,
   reports each partition scan, and supports an optional `F25_SCENARIO` filter;
   its default still runs all four scenarios and both statistics states.

Untouched: `candidates`, `live_components`, `component_values`,
`resolved_values`, `periodCoordinateCtes`, `periodScopeCte`,
`periodAggregateSql`, `getCellHistory`, seed data, migrations, indexes,
settings, thresholds, and the submission state machine. No second coarse copy
was found in `submission.repository.ts`.

## Rule IDs relied on

- D4 / D45 / R6: `fact_value` is INSERT-only; the fixture inserts correction
  and void rows and never updates or deletes facts.
- D11: every coarse fact row remains tenant-scoped, including the explicit
  tenant equality in the materialized-set join.
- D7: pinned-child snapshot/watermark behavior remains in the equality matrix.
- D24: currency is carried as native currency and the unconstrained/constrained
  cases are compared without conversion.
- R5 / D28: the real server submit handler and its server recalculation are
  measured; no calculation path was bypassed.

## Part A — watched-red control

Before the SQL change, the new fixture passed as 6/6. The temporary naive
rewrite replaced newest-row selection with a direct `is_void = FALSE` filter.
The first capture was normalized from colored Vitest output; a second run with
`FORCE_COLOR=0` under pinned Node `22.18.0` produced the exact output below:

```text
Preparing pnpm@11.18.0 for immediate activation...

 RUN  v3.2.7 /workspace/apps/api

 ❯ test/binding.repository.integration.test.ts (6 tests | 1 failed) 7899ms
   ✓ test/binding.repository.integration.test.ts > PostgresBindingRepository against seeded PostgreSQL > resolves the carried closing balance and adjustment with a watermark  4418ms
   ✓ test/binding.repository.integration.test.ts > PostgresBindingRepository against seeded PostgreSQL > maps AVG, LAST and NONE after live-row selection, and rejects a coarser fact explicitly 14ms
   × test/binding.repository.integration.test.ts > PostgresBindingRepository against seeded PostgreSQL > does not resurrect a coarser coordinate whose newest row is void 9ms
     → expected [ { …(6) } ] to deeply equal []
   ✓ test/binding.repository.integration.test.ts > PostgresBindingRepository against seeded PostgreSQL > keeps currency-specific live rows at a watermark and selects a declared currency 10ms
   ✓ test/binding.repository.integration.test.ts > PostgresBindingRepository against seeded PostgreSQL > surfaces an unresolved AGG lookup as #N/A instead of zero 46ms
   ✓ test/binding.repository.integration.test.ts > PostgresBindingRepository against seeded PostgreSQL > keeps materialise to five database round trips without platform calls  2922ms

 Failed Tests 1

 FAIL  test/binding.repository.integration.test.ts > PostgresBindingRepository against seeded PostgreSQL > does not resurrect a coarser coordinate whose newest row is void
AssertionError: expected [ { …(6) } ] to deeply equal []

- Expected
+ Received

- []
+ [
+   {
+     "bindingId": "8e46a686-ac86-4290-ab60-ffc798d81a60",
+     "currencyCode": "VND",
+     "errorCode": "#N/A",
+     "errorDetail": null,
+     "reason": null,
+     "valueNum": "",
+   },
+ ]

 ❯ test/binding.repository.integration.test.ts:544:18
    542|     });
    543|
    544|     expect(rows).toEqual([]);
       |                  ^
    545|   });
    546|

 Test Files 1 failed (1)
      Tests 1 failed | 5 passed (6)
   Duration 10.25s (transform 894ms, setup 2.22s, collect 2.22s, tests 7.90s, environment 0ms, prepare 55ms)

undefined
/workspace/apps/api:
[ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL] Command failed with exit code 1: vitest run test/binding.repository.integration.test.ts
```

The color-disabled rerun was:

```text

 RUN  v3.2.7 /workspace/apps/api

 ❯ test/binding.repository.integration.test.ts (6 tests | 1 failed) 8234ms
   ✓ PostgresBindingRepository against seeded PostgreSQL > resolves the carried closing balance and adjustment with a watermark  4551ms
   ✓ PostgresBindingRepository against seeded PostgreSQL > maps AVG, LAST and NONE after live-row selection, and rejects a coarser fact explicitly 14ms
   × PostgresBindingRepository against seeded PostgreSQL > does not resurrect a coarser coordinate whose newest row is void 9ms
     → expected [ { …(6) } ] to deeply equal []
   ✓ PostgresBindingRepository against seeded PostgreSQL > keeps currency-specific live rows at a watermark and selects a declared currency 10ms
   ✓ PostgresBindingRepository against seeded PostgreSQL > surfaces an unresolved AGG lookup as #N/A instead of zero 46ms
   ✓ PostgresBindingRepository against seeded PostgreSQL > keeps materialise to five database round trips without platform calls  3092ms

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯

 FAIL  test/binding.repository.integration.test.ts > PostgresBindingRepository against seeded PostgreSQL > does not resurrect a coarser coordinate whose newest row is void
AssertionError: expected [ { …(6) } ] to deeply equal []

- Expected
+ Received

- []
+ [
+   {
+     "bindingId": "45c522ca-ae4f-40d9-813e-8b7ef6befeb2",
+     "currencyCode": "VND",
+     "errorCode": "#N/A",
+     "errorDetail": null,
+     "reason": null,
+     "valueNum": "",
+   },
+ ]

 ❯ test/binding.repository.integration.test.ts:544:18
    542|     });
    543|
    544|     expect(rows).toEqual([]);
       |                  ^
    545|   });
    546|
⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯


 Test Files  1 failed (1)
      Tests  1 failed | 5 passed (6)
   Start at  09:53:57
   Duration  10.62s (transform 948ms, setup 2.22s, collect 2.22s, tests 8.23s, environment 0ms, prepare 71ms)

undefined
/workspace/apps/api:
[ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL] Command failed with exit code 1: vitest run test/binding.repository.integration.test.ts
```

The naive control resurrected the older live row as a `#N/A` / `VND` coarse
pair. The restored query passed the fixture, and the sibling newest-void-only
coordinate also produced no pair.

## Equality matrix

The comparison uses `resolve-bindings.equality.baseline.json`, captured from
the unchanged SQL, and compares `JSON.stringify({ facts, periods })` for every
case. The final pinned-Node-22 run printed:

```json
{"kind":"equality","equal":true,"cases":["normal","nothing","self","parent","children","pinnedChildren","voidedNewest","currencyUnconstrained","currencyUsd"]}
```

The cases are: normal resolution; no fact; `SELF`; `PARENT`; live `CHILDREN`;
consolidated pinned children; newest-voided ancestor; unconstrained USD/VND;
and USD-constrained. The constrained and unconstrained outputs both matched
the before snapshot exactly.

## Before/after measurement

Conditions for both sides: Apple silicon host with 10 logical CPUs, PostgreSQL
17 in the Docker Compose `postgres` service, private databases created by
`test-database.ts`, published `CASHFLOW_DEMO`, controlled opening-balance load,
159 facts, 101 bindings, Node `22.18.0`, pnpm `11.18.0`. Each row is one fresh
private database and one run; `resolveMs` is the real repository wall-clock,
not `EXPLAIN ANALYZE` time. The before run used the unchanged coarse SQL; the
after run used this branch's final SQL.

| Shape | Statistics | Before `resolveMs` | Before max fact loops | After `resolveMs` | After max fact loops |
|---|---|---:|---:|---:|---:|
| 4 entities / 66 periods | unanalysed | 3,107.425 ms | 625,695 | 5,809.880 ms | 381,570 |
| 4 entities / 66 periods | analysed | 5,754.880 ms | 625,695 | 2,226.898 ms | 381,570 |
| 19 entities / 66 periods | unanalysed | 3,963.389 ms | 804,465 | 7,510.549 ms | 490,590 |
| 19 entities / 66 periods | analysed | 6,360.840 ms | 804,465 | 2,422.076 ms | 490,590 |
| 4 entities / 132 periods | unanalysed | 2,989.071 ms | 625,695 | 5,790.278 ms | 381,570 |
| 4 entities / 132 periods | analysed | 5,711.320 ms | 625,695 | 2,253.425 ms | 381,570 |
| 19 entities / 132 periods | unanalysed | 4,144.253 ms | 804,465 | 7,458.346 ms | 490,590 |
| 19 entities / 132 periods | analysed | 6,297.719 ms | 804,465 | 2,369.221 ms | 490,590 |

The five first fact-partition leaves in the after plan are the untouched
`candidates` branch: 381,570 loops at four entities and 490,590 at nineteen.
The five leaves from `coarse_fact_rows` each run once. Thus the coarse branch
itself has achieved a reduction from 625,695 to 1, but the committed global
metric is still above 62,570. This is the named obstacle that requires an
authorized `candidates` change.

## Part C — whole handlers

The direct Nest route-handler measurements use the real application, repository
and calc engine, excluding network socket and queue latency. The final run was
the combined 19-entity / 132-period / 159-fact shape:

| Handler | Before | Final after |
|---|---:|---:|
| `GET /submissions/:id` | 6,397.210 ms | 2,393.621 ms |
| submit, including recalculation | 7,027.491 ms | 3,142.752 ms |

The final submit is 142.752 ms over §5b's hard 3,000 ms ceiling. A preceding
identical pinned-Node-22 run measured 2,994.219 ms, showing only 5.781 ms of
headroom; I do not claim a stable pass. No timing threshold was loosened.

## Verification

Final commands ran in bounded Node `22.18.0` containers with PostgreSQL 17 in
Compose:

- `pnpm lint` — exit 0. The negative lint fixtures printed their expected
  failures and the enclosing command passed.
- `pnpm typecheck` — exit 0; all workspace packages completed.
- `pnpm -F api test` — exit 0, 48 files / 270 tests passed; Vitest duration
  762.70 s. The additional test is the void-semantics fixture.
- `pnpm -F @tide/db test` — exit 0, 3 files / 76 tests passed; Vitest duration
  2.41 s.
- The equality guard — exit 0, `equal: true` for all nine cases.

The API suite includes expected fault-injection error logs from its existing
queue/export tests; they did not fail the suite.

## What I could not do

- I could not meet the fixed global `factPartitionLoops <= 62,570` target
  without changing `candidates`. The final global baseline-shape number is
  381,570; the coarse branch itself is 1. Per the brief, I stopped rather than
  edit the forbidden CTE.
- The final submit did not reliably meet the 3,000 ms hard ceiling: the last
  run was 3,142.752 ms, despite a previous 2,994.219 ms run. The remaining
  candidate probes are the relevant unmodified work.
- No delivery test was run, as required. The CI side is unproven and remains
  the founder's leg.
- `UAT.md` was not changed; nothing visible to a user changed.
