# Brief F32 — join binding period to entity scope once

One round, one worktree, one branch. This is a single product candidate in the
`resolveBindings` danger zone. Equality runs before timing. A candidate that
misses any hard gate is restored byte-identical and handed back as evidence,
not tuned into a pass.

## Revision, CI and machine state

Branch from local `main` as found. When this brief was written, local and remote
`main` were both `851e7db`; this brief will therefore be one commit ahead of the
revision it describes.

GitHub Actions run `32820530548` on `851e7db` has `validate`, `images`, and
`Gate 1 fixture and browser parity` green. `Kubernetes delivery path` is red.
The API pod log, not the node warnings, shows `resolveBindings` exceeding the
30-second PostgreSQL `statement_timeout` on both forced-queue retries; the
reconciler then returns `PROCESSING -> DRAFT` with `WORKER_LOST` instead of the
expected `MIN_CASH_COMMENT_REQUIRED`. No product file under `apps/`,
`packages/`, `deploy/`, or `tools/` differs from the previous green product
revision. Do not rerun or modify the delivery path in this round and do not
push.

Node is `22.18.0` from `.nvmrc`. At brief time Docker was running with no
containers; ports 5432, 8080, 8081, 9000, 15432 and 18080 were free; there was
one additional orchestrator worktree for this brief and no API dev process.
Measure again before starting. Use `POSTGRES_HOST_PORT=15432` for this
worktree's Compose PostgreSQL unless it is occupied. Once chosen, keep that port
for the entire round.

Read first, in order:

1. `/AGENTS.md`
2. `/MEMORY.md`, section `Performance evidence that still governs F31`
3. `apps/api/AGENTS.md`
4. `founder docs/REPORT-F30.md`
5. `founder docs/REPORT-F31.md`
6. the merge message of `851e7db`

Work in `tools/agent/worktree.sh new f32-scoped-period`. Do not work in the
primary checkout.

Start only PostgreSQL, on the chosen port, and point every database command at
that same port. The literal commands for the preferred port are:

```bash
POSTGRES_HOST_PORT=15432 docker compose up -d postgres
export DATABASE_URL=postgresql://tide:tide_dev_password@127.0.0.1:15432/tide
```

Do not silently fall back to 5432: `createTestDatabase()` reads
`DATABASE_URL`, whose default is 5432. Print the redacted host/port/database at
the start of the report.

## Why this candidate, and what is still only a hypothesis

F30's two explicit materialised coordinate relations removed the catastrophic
plan cliff, but failed the unchanged 1.25 gates. F31 then measured the exact F30
candidate using a fresh database per statistics state. The residual persisted:

| facts | symmetric statistics ratio |
|---:|---:|
| 159 | 1.339825 |
| 359 | 1.357527 |
| 1,159 | 1.346789 |

Every valid plan has the same first structural divergence inside
`entity_scope`, where PostgreSQL exchanges two nested-loop orders after
`ANALYZE entity_edge`. That node itself emits zero rows in the demo workload.
The large measured cost remains downstream: the join between `entity_scope`
and `binding_period` runs 5,959 times, flipping Merge Join/Hash Join between
statistics states. Its inclusive loop-weighted timing explains 54–69% of the
EXPLAIN gap, but inclusive timings are not additive and this does **not** prove
causality.

The candidate hypothesis is therefore narrow:

> Materialise the binding-period/entity-scope correlation once, before either
> normal or coarse period expansion, so the downstream relations consume a
> fixed 105-row relation instead of allowing that join to run 5,959 times.

Equality, wall clock, buffers and the real submit-path integration gate decide
whether that hypothesis is safe and useful. The existence of a CTE or a lower
loop counter does not; structural counters only establish that this experiment
measured the candidate it claims to measure.

## Product shape authorised

The exact F30 base diff is committed beside this brief as
`founder docs/F32-f30-base.patch`. Apply that file; do not reconstruct F30 from
prose. Before adding F32, the following two compiled-query hashes must hold:

```text
current main: 659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c
F30 base:     6acdf43d7de7b5d6eb15fcc50aa8f4d20bb238bda0139b8935cdd69b3d148dbc
```

The canonical patch file and its applied product source are also fixed:

```text
F32-f30-base.patch:             b1c02000139c091e329fba148f37996cf4ed0ed9661b3e60893041ee768d9cbf
patched binding.repository.ts:  a40755bd18a450f14be89fc279e5ed7b9e0f88a57590ad1c98f09a85e6c12a6c
```

The first execution of this brief stopped because an earlier patch captured
F31's initial reconstruction but omitted its two subsequent source-shape
corrections. The corrected file here includes those corrections: one-line
`SELECT DISTINCT`, the canonical ancestor join order/predicates, and canonical
fact-predicate indentation. This provenance is why both source hashes are now
part of the preflight.

If the patch does not apply cleanly to the starting revision, or either hash
does not reproduce, stop. A hash is an identity check, not a substitute for the
committed patch.

Add one new relation before F30's exact normal and coarse relations:

```sql
scoped_binding_periods AS MATERIALIZED (
  binding_period JOIN entity_scope ON binding_id
)
```

The relation is specified as follows:

- it consumes the existing `binding_period` and `entity_scope` CTEs and does
  not rederive either;
- it joins `binding_period bp` to `entity_scope es` on
  `es.binding_id = bp.binding_id` exactly once;
- it carries `binding_id`, `tenant_id`, `period_id`, `fiscal_year`,
  `agg_method`, `entity_id`, `fact_watermark`, and `snapshot_id`;
- it uses `SELECT DISTINCT` across every carried column. Under the current
  repository-produced binding and pinned-input workload, the intended logical
  key is `(binding_id, entity_id, period_id)`. `DISTINCT` alone does not prove
  that key. Before timing, inspect the constraints behind pinned inputs and
  report why two rows cannot carry different watermark/snapshot values at the
  same logical key. If they can, stop; do not use `DISTINCT ON` or choose one;
- its expected demo cardinality is 105 rows and it materialises once;
- the existing F30 `normal_coordinates AS MATERIALIZED` and
  `coarse_coordinates AS MATERIALIZED` consume this relation instead of
  joining `binding_period` and `entity_scope` separately;
- both consumers join `request_methods r` to `scoped_binding_periods scoped`
  on all three predicates:
  `scoped.binding_id = r.binding_id`,
  `scoped.tenant_id = r.tenant_id`, and
  `scoped.agg_method = r.agg_method`;
- the normal relation joins `period_scope ps` on
  `ps.root_period_id = scoped.period_id`,
  `ps.tenant_id = scoped.tenant_id`, and
  `ps.agg_method = scoped.agg_method`;
- the coarse relation joins `period_ancestors ancestor` on
  `ancestor.root_period_id = scoped.period_id`,
  `ancestor.tenant_id = scoped.tenant_id`, and
  `ancestor.period_id <> scoped.period_id`; its `period ancestor_period` join
  remains tenant-scoped exactly as in the F30 base patch;
- the normal relation still joins `period_scope` and carries
  `period_start_date`; the coarse relation still joins `period_ancestors` and
  carries ancestor depth;
- both F30 relations still carry the complete fact predicate and still join
  each `fact_value` path once;
- expected coordinate cardinalities remain 725 normal and 202 coarse, with 927
  total fact-partition loops.

The normal projection is the F30 projection with `bp`/`es` values taken from
`scoped`: tenant, binding, entity, scoped root period, period-scope period and
fiscal year, aggregate method, fact watermark, snapshot, all request fact
predicates, and period start. The coarse projection is likewise the F30
projection with `scoped` supplying tenant, binding, entity, root period,
aggregate method, watermark and snapshot; ancestor supplies period/depth and
`ancestor_period` supplies fiscal year. No other column or predicate changes.

`request_methods` remains the source of request fact predicates. Tenant joins
remain explicit at every table boundary (D11). Snapshot watermark and
pinned-child semantics remain unchanged (D7). Facts remain INSERT-only and
approval semantics remain unchanged (D4, D45, R5, R6).

This round does **not** authorise a second interpretation of duplicate input.
The existing duplicate-binding equality case is the contract: main returns the
characterised witness 11 and four period rows. If the relation shape cannot
preserve that result, stop; changing duplicate semantics is Ask first.

### Shared helper and second caller

`periodCoordinateCtes()` has two callers. It must finish byte-identical and may
not be copied. Do not create another `period_order`, `base_period`,
`binding_period`, or equivalent under another name.

Only `apps/api/src/data/binding.repository.ts` may remain changed in product
source. `apps/api/src/data/period-coordinate.ts` and
`apps/api/src/data/submission.repository.ts` must remain byte-identical to the
starting revision. If the candidate needs either file, stop and report; that is
a different danger-zone round.

## Equality and structural controls run first

Before editing, record the starting SHA-256 of the three product files above.
Run the merged equality instrument on unmodified main, including all nine
scalar cases and the batch cases `liveMixedScopes`, `pinnedChildren`, and
`duplicateBinding`. Then run it again after the candidate is built. A mismatch
kills the candidate before timing.

Add an offline verifier before the full sweep. It must derive every gate from
each raw plan and raw timing observation, never trust a summary field written
into the same JSON. It must recompute the compiled-SQL hash from the compiled
SQL text retained in each artefact. The known main hash above is exact. Freeze
the candidate hash after the first candidate preflight and require that exact
hash in every candidate artefact. Parameter and output hashes are
database-specific evidence and must not be compared across private databases.

Reuse F31's plan fingerprint definition exactly: pre-order traversal over node
type, join type, relation, index, CTE name, join/filter condition, sort key and
child order after removing timing, buffer, cost and row-estimate fields; a child
count difference diverges at the parent. Do not invent another normaliser.

Structural controls for every candidate raw plan:

- exactly one `scoped_binding_periods` producer: 105 actual rows and one actual
  loop;
- exactly two `CTE Scan` consumers of `scoped_binding_periods`, one under each
  coordinate producer; record each consumer's actual loops and require one;
- `normal_coordinates`: 725 actual rows and one materialisation;
- `coarse_coordinates`: 202 actual rows and one materialisation;
- total fact-partition loops: 927, as an experimental-isolation condition;
- the normal and coarse coordinate subplans consume
  `scoped_binding_periods`; neither separately consumes both
  `binding_period` and `entity_scope`;
- the binding-period/entity-scope correlation is executed once inside
  `scoped_binding_periods`, not under a 5,959-loop descendant;
- temp reads/writes are zero, JIT is absent, and summed `Workers Planned` and
  summed `Workers Launched` are both zero.

If PostgreSQL changes an alias or commutes an equality, use F31's existing
normalisation. Do not weaken the relation or cardinality requirement. If a node
disappears, report it as unmeasurable rather than zero. A changed 927 loop count
does not prove a product regression; it makes the experimental comparison
`INCONCLUSIVE` because the candidate no longer isolates only the intended join.

After one candidate preflight artefact exists, use temporary copies to watch
the offline verifier fail four independent ways before the full sweep. Keep all
generated summary fields unchanged while mutating the raw source of truth:

1. change `scoped_binding_periods` `Actual Rows` from 105 to 104;
2. change raw timing observations enough to cross a 1.25 wall gate;
3. change raw root shared blocks enough to cross a 1.25 buffer gate;
4. remove one filename required by the artefact manifest.

Paste all four verbatim red outputs, restore the preflight artefact, and rerun
green. The preflight is not a measurement replicate and is not committed among
the final 36 files.

State what wrong answer the equality fixture and the artefact verifier would
still accept.

## Measurement topology

F31 proved that statistics states may not share a database. Use:

```text
2 variants x 3 volumes x 2 statistics states x 3 replicates
= 36 fresh private databases
```

A database contributes to one cell only and is destroyed. No database moves
from unanalysed to analysed. Do not run cells in parallel.

Each replicate consists of four separate fresh databases. Within **each
volume**, use this exact twelve-cell order:

```text
r1: main-U, candidate-U, main-A, candidate-A
r2: candidate-A, main-A, candidate-U, main-U
r3: main-U, candidate-U, candidate-A, main-A
```

Complete 159, then 359, then 1,159. This preserves U/A, A/U, U/A state order
inside both variants and counterbalances which variant runs first. Every cell
runs in its own Node process. Before every process, mechanically switch the
single product file to the exact main or candidate patch state, then assert both
its source SHA-256 and the compiled-SQL hash. A mismatch stops the round. Record
the actual execution order and timestamp. Do not substitute another order after
seeing timings.

After equality and the candidate preflight, save the exact **full diff from
starting main to the complete F32 candidate** as
`founder docs/F32-candidate.patch` and freeze its SHA-256. Restore main. The
measurement driver switches only by applying or reversing that one frozen full
patch. `F32-f30-base.patch` remains the independently checkable base used to
construct and verify F30; it is not layered by the driver. The driver may not
rewrite SQL per cell or select two SQL strings at runtime. Commit the full
candidate patch as reproducibility evidence whether the candidate passes or is
restored.

The base 36 artefacts are named exactly:

```text
{main|candidate}-{159|359|1159}-r{1|2|3}-{unanalysed|analysed}.json
```

The offline verifier must require exactly those 36 base filenames. A conditional
cold retry uses:

```text
candidate-{volume}-r{replicate}-{state}-cold-retry.json
```

It is legal only when the corresponding base candidate artefact has a first
execution above 10 seconds, and exactly one retry file is then required. No
other JSON filename is accepted.

For every database:

1. create, migrate, seed, publish the real demo workbook, load opening balances,
   and add noise to reach 159, 359, or 1,159 facts;
2. run `ANALYZE` on exactly tenant, entity, period, indicator, and fact_value;
3. for an analysed cell only, run `ANALYZE entity_edge` before the first
   resolver call;
4. prove `entity_edge.last_analyze` and `last_autoanalyze` match the filename;
5. prove 101 bindings resolve 11 facts and 101 period rows;
6. record one first execution separately;
7. run two excluded warm-ups;
8. record five observations and their median;
9. capture `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON)`;
10. record database manifest, compiled-SQL hash, canonical parameter hash, and
    canonical output hash.

The unanalysed manifest must show both analyse timestamps null for
`entity_edge`. The analysed manifest must show manual analyse non-null and
autoanalyse null. A filename disagreeing with its manifest is invalid.

Within every replicate, the largest absolute deviation of the five observations
from their median divided by that median must be at most 0.20. Across the three
replicates of a `(variant, volume, state)` cell, the plan fingerprint must be
identical and max/min replicate medians must be at most 1.15. Do not replace a
replicate after seeing it. A failed control makes the cell invalid.

The first execution is not a production cold-pod measurement. Report it
separately. A candidate first execution above 10 seconds requires exactly one
fresh retry. Two consecutive values above 10 seconds make the candidate `NO`;
one slow then one fast makes the round `INCONCLUSIVE`, never `YES`. Do not change
the 15-second submit timeout, 30-second statement timeout, or any poll/test
budget.

## Gates fixed before measurement

For a valid cell, use the median of the three replicate medians. Let `M(v,s)`
and `C(v,s)` be main and candidate values for volume `v` and statistics state
`s`. For buffers, take root `Shared Hit Blocks + Shared Read Blocks` from each
raw plan, then let `MB(v,s)` and `CB(v,s)` be the median of those three raw-plan
values.

Measure the integration command three times on exact main and three times on
the candidate in the same session:

```bash
cd apps/api
pnpm exec vitest run test/submission.commit.integration.test.ts --reporter=default
```

The duration metric is parent-process wall time: a committed Node driver records
`performance.now()` immediately before spawning that exact child command and
immediately after its exit. It rejects non-zero exits and reports all six raw
durations plus each median. Do not parse Vitest's printed `Duration` or one
test-file duration.

Hard gates:

1. equality, including duplicate input: exact match;
2. all experimental-isolation controls above: exact match; a mismatch yields
   `INCONCLUSIVE`, not a product regression claim;
3. candidate statistics insensitivity at every volume:
   `max(C(v,U), C(v,A)) / min(C(v,U), C(v,A)) <= 1.25`;
4. bounded regression in every cell:
   `C(v,s) / M(v,s) <= 1.25`;
5. candidate shared blocks: `CB(v,s) / MB(v,s) <= 1.25` in every cell; temp
   blocks remain zero;
6. `submission.commit.integration.test.ts`: median of three candidate suite
   durations no more than 1.25 times the median of three main durations, exact
   command and durations reported;
7. all equality, manifest, output-cardinality, plan-fingerprint, spread,
   no-parallelism, no-JIT, and no-temp controls are valid.

The 1.25 gates are unchanged from F30 and may not be loosened. A measurement
that fails is a useful result.

Report, but do not gate on, an improvement target:

```text
For 159 and 359, both candidate statistics states must be no slower than
1.25 x M(1159,U).
```

This target asks whether the small-volume cliff has become no slower than
main's healthy large-volume plan. It never overrides a hard-gate failure.

Return two verdicts. Any invalid cell, failed experimental-isolation control,
or slow-then-fast cold retry makes both verdicts `INCONCLUSIVE`. An equality,
wall, buffer, integration, or two-slow-cold hard failure makes both `NO`.

- **Structural survivor:** every hard gate passes and product source may remain
  on the branch for orchestrator review.
- **Ship candidate:** a structural survivor that also meets the improvement
  target.

If a hard gate fails or a cell is invalid, restore all three product files
byte-identical to their starting SHA-256 and commit only evidence, instruments,
the canonical F30 patch, and the report. Do not tune a failed candidate within
this round.

## What may be committed

- the one authorised product change in
  `apps/api/src/data/binding.repository.ts`, only if every hard gate passes;
- focused F32 measurement and offline-verification code under
  `apps/api/test/measurements/`;
- `founder docs/F32-f30-base.patch` and the frozen
  `founder docs/F32-candidate.patch`;
- raw JSON plans/manifests under `founder docs/F32-plans/`;
- `founder docs/REPORT-F32.md`.

Do not edit UAT; this candidate changes no visible contract. Do not run
`deploy/delivery-test.sh`; local delivery runs do not reproduce the runner-only
failure, and only CI after a founder push can close it.

## Ask first and hard boundaries

Ask first before changing the relation shape above, duplicate-input semantics,
`periodCoordinateCtes()`, either 1.25 gate, a product timeout, an index,
migration, schema, planner setting, dependency, state machine, queue, audit
chain, snapshot watermark, or consolidation rule.

Do not touch `packages/db/`, `packages/calc-engine/`,
`apps/api/src/data/submission.repository.ts`,
`apps/api/src/data/period-coordinate.ts`, consolidation, freeze-on-approve,
snapshot pinning, the audit hash chain, or the submission state machine. A
defect found there is reported, not fixed.

## Acceptance and handback

Run under Node 22.18.0:

```bash
pnpm lint
pnpm typecheck
pnpm -F api test
pnpm licence-check
pnpm dep-check
```

Run the exact F32 offline verifier from a package script or committed command,
not a similar ad hoc command. Report its green output and watched-red output.

First two report lines:

1. `STRUCTURAL SURVIVOR: YES/NO/INCONCLUSIVE` and the failed hard leg if not
   yes;
2. `SHIP CANDIDATE: YES/NO/INCONCLUSIVE` and the improvement-target result.

Then report the relation as built; equality; all 36 cells;
first executions separately; every hard-gate calculation; structural plan
evidence; watched-red output; exact source hashes before and after; verification
commands; rule IDs; and what could not be proven. Explicitly state that local
success cannot close the Kubernetes delivery path.

Before handback:

```bash
git status --short
docker compose exec -T postgres psql -U tide -d tide \
  -c "select client_addr, count(*) from pg_stat_activity where application_name='pgboss' group by client_addr;"
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

The pg-boss query must return zero rows because this round starts no API. Run it
while PostgreSQL is still up, before `dispose.sh`, and paste the output.

Commit on the branch. Do not commit to `main`, merge, or push.
