# Brief F31 — determine whether F30's residual survives an order-independent measurement

One round, one worktree, one branch. **Measurement only.** This round validates
whether the residual exists before another SQL candidate is designed. It does
not optimise the resolver and it cannot produce a ship candidate.

## Revision and machine state

Branch from local `main` as found. At the time this brief was written, `main`
was `01f7ae2`; `origin/main` was `7d09832`, two documentation commits behind.
CI run `32742552955` on `7d09832` was green in all four jobs. Do not push.

Node is `22.18.0` from `.nvmrc`. Docker is running. Ports 5432, 8080, 8081,
9000, 15432 and 18080 were free. Start PostgreSQL from your own worktree and
keep its host port fixed for the whole round.

Read first, in order:

1. `/AGENTS.md`
2. `/MEMORY.md`, section `Performance evidence that still governs F31`
3. `apps/api/AGENTS.md`
4. `founder docs/REPORT-F30.md`
5. the merge message of `76a9d41`

## Why this round exists

F30's two explicit materialised coordinate relations were a large structural
improvement but failed the pre-committed gate. Product source was restored.
The candidate made all six cells flat at 88–122 ms and reduced the worst cell
from 13,295 ms / 49,961,775 shared blocks to 88 ms / 3,893 blocks, but:

- statistics-insensitivity remained 1.372 / 1.332 / 1.324 against 1.25;
- 1,159 facts, `entity_edge` unanalysed, regressed 71.482 → 121.028 ms;
- the product candidate was therefore dead and must not be relabelled a pass.

F30 always measured the unanalysed state first, then ran `ANALYZE entity_edge`
on the same database and measured the analysed state second. Both states had
warm-ups, but the second state still inherited a database and machine already
exercised by the first. The observed ~30 ms gap may therefore be a real plan
difference, an execution-order effect, or both.

The committed plans also correct the previous diagnosis. The repeated join at
`es_1.binding_id = bp_3.binding_id` does flip from Merge Join to Hash Join and
its loop-weighted timing differs by 36–42 ms, but it is **not** the first
structural divergence. In every volume pair the earlier divergence is under
`entity_scope`, where two Nested Loops exchange join order and join filter:

```text
edge.parent_entity_id = s.entity_id
edge.hv_id = ah.hv_id
```

The later Merge/Hash flip is downstream evidence, not yet a root cause. F31
does not force either join method. PostgreSQL's `enable_*join` settings are
session-global and would change other executed joins, so they cannot isolate
this target honestly.

## Questions

The first two lines of the report must answer:

1. `PERSISTS`, `DISAPPEARS`, or `INCONCLUSIVE`: does the F30 candidate's
   statistics residual survive when each state owns a fresh database?
2. Name the first structural divergence and state whether the later
   Merge/Hash flip remains downstream in every valid replicate.

## Part A — re-read the committed evidence before running anything

Read all six candidate states under
`founder docs/F30-plans/candidate-{159,359,1159}.json`. Do not regenerate them.

For every volume and statistics state, record:

- the exact plan-tree path from root to the first structural divergence;
- node type, join filter/condition, estimated rows, actual rows and loops;
- the same fields for the later join at
  `es_1.binding_id = bp_3.binding_id`;
- startup and total time exactly as PostgreSQL emitted them;
- `Actual Total Time × Actual Loops`, labelled as an inclusive diagnostic and
  never summed across parent and child nodes;
- plan-level planning time, execution time and shared/temp blocks;
- F30's wall-clock median for the same state.

Define the first structural divergence reproducibly: traverse both plan trees
in pre-order after removing timing, buffer, cost and row-estimate fields; the
first same-position pair whose structural fields differ is the first
divergence. Structural fields are node type, join type, relation, index, CTE
name, join/filter condition, sort key and child order. If child counts differ,
the parent is the divergence.

Report, but do not gate on, the later join's loop-weighted time difference as a
fraction of both the EXPLAIN execution gap and the wall-clock median gap. The
committed plans are ordered captures and inclusive node times are not additive;
this fraction is descriptive only.

### Part A stop condition

Stop if the three volume pairs do not have the same first structural
divergence, or if the later target join is absent or does not have 5,959 loops
in all six plans. A different baseline means the round's question is stale.

## Part B — state-isolated measurement, only if Part A passes

Temporarily reconstruct the exact F30 candidate in
`apps/api/src/data/binding.repository.ts` from the relation shape recorded in
`REPORT-F30.md`:

- `normal_coordinates AS MATERIALIZED` and
  `coarse_coordinates AS MATERIALIZED`;
- the existing request, binding-period, period-scope, entity-scope and
  period-ancestor relations are consumed, not copied;
- candidate cardinalities are 725 normal and 202 coarse rows;
- fact-partition loops total 927;
- `periodCoordinateCtes()` remains byte-identical and is not copied.

The reconstructed query must reproduce the committed compiled-SQL hash before
measurement:

```text
compiledSqlSha256: 6acdf43d7de7b5d6eb15fcc50aa8f4d20bb238bda0139b8935cdd69b3d148dbc
```

`canonicalParametersSha256` is recorded but is not a gate. Published bindings
receive fresh UUIDs in every database, so the parameter hash legitimately
differs across databases and already differs among F30's three committed
volumes. A fixed parameter hash would test random identifiers, not workload
identity. Exact source-shape reproduction is instead proved by the compiled SQL
hash, then by scalar and batch equality (including duplicate input), coordinate
cardinality, loop count and plan shape. If any of those differs, stop and
restore the file. Do not tune the reconstruction until a similar-looking query
passes.

### Database topology

Use 3 volumes × 2 statistics states × 3 replicates = **18 fresh private
databases**. A database contributes to exactly one cell and is then destroyed.
No state transition from unanalysed to analysed is allowed inside a database.

Each replicate pair consists of **two separate fresh databases**: one database
is created and destroyed for the unanalysed state, and another is created and
destroyed for the analysed state. Alternate only the order in which those two
independent databases are created and measured, to counter machine drift:

- replicate 1: unanalysed, then analysed;
- replicate 2: analysed, then unanalysed;
- replicate 3: unanalysed, then analysed.

Complete both states for one volume before moving to the next volume. Record
the actual execution order and timestamps; do not run cells in parallel.

For each database:

1. create, migrate, seed, publish, load opening balances and add noise;
2. run `ANALYZE` on tenant, entity, period, indicator and fact_value;
3. for the analysed cell only, run `ANALYZE entity_edge` **before the first
   resolver call**;
4. prove the statistics state with `last_analyze` and `last_autoanalyze`;
5. record one first execution;
6. run two excluded warm-ups;
7. record five observations and their median;
8. capture `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON)` after
   the observations;
9. record the F30 database manifest, SQL hash, parameter hash and canonical
   output hash. The latter two identify the database-specific capture and are
   not compared across fresh databases.

The unanalysed cell must show both `last_analyze` and `last_autoanalyze` null for
`entity_edge`; the analysed cell must show `last_analyze` non-null and
`last_autoanalyze` null. A filename whose manifest disagrees is invalid.

## Controls and interpretation fixed before measurement

Every cell must satisfy:

- 101 bindings resolve 11 facts and 101 period rows on every execution;
- scalar and batch equality, including duplicate input, remain `equal:true`;
- all three replicates have the same stripped plan fingerprint;
- the first divergence and downstream target join match Part A;
- candidate coordinate rows remain 725 normal / 202 coarse;
- fact-partition loops remain 927;
- max/min of the three replicate medians is at most 1.15;
- temp reads/writes are zero, JIT is absent and workers launched are zero.

Any failed control makes that volume invalid. Do not replace a replicate or
loosen a bound after seeing it.

For each volume, define:

```text
U = median of the three unanalysed replicate medians
A = median of the three analysed replicate medians
symmetric ratio = max(U, A) / min(U, A)
signed gap = U - A
```

The round verdict is:

- `PERSISTS`: all three volumes are valid, every symmetric ratio is greater
  than 1.25, every signed gap is positive, and the lowest unanalysed replicate
  median is greater than the highest analysed replicate median at each volume.
- `DISAPPEARS`: all three volumes are valid and every symmetric ratio is at
  most 1.25.
- `INCONCLUSIVE`: a volume is invalid, the volumes disagree, the ranges
  overlap while a ratio exceeds 1.25, or any other result falls between the two
  definitions.

This round does **not** run F30's bounded-regression leg against main and cannot
promote the candidate. If the residual disappears, the next round reruns the
complete F30 product gate with the corrected topology. If it persists, the next
round may design a candidate around the first divergence. In both cases the
founder decides whether another product round starts.

The product gates remain symmetric statistics ratio ≤ 1.25 and bounded
regression ≤ 1.25. Never loosen either.

## What may be committed

- a focused measurement instrument under `apps/api/test/measurements/`;
- eighteen raw JSON plans/manifests under `founder docs/F31-plans/`;
- `founder docs/REPORT-F31.md`.

No product source may remain changed. Before committing evidence, restore and
paste SHA-256 for:

- `apps/api/src/data/binding.repository.ts`;
- `apps/api/src/data/period-coordinate.ts`;
- `apps/api/src/data/submission.repository.ts`.

The restored hashes must equal the main hashes recorded before the temporary
reconstruction, and `git diff --exit-code main --` for those files must be
empty.

## Watched red and verification

Watch one guard fail deliberately: change the expected target loop count from
5,959 to 5,958 and paste the verbatim failure. Restore it before measurement.
State what wrong answer each new fixture would still accept.

Run under Node 22.18.0:

```bash
pnpm lint
pnpm typecheck
pnpm -F api test
pnpm licence-check
pnpm dep-check
```

Do not run `deploy/delivery-test.sh`; this round changes no product path. Do not
push, merge or modify `main`.

## Ask first / hard boundaries

Ask first before any proposed product SQL change beyond the temporary exact
F30 reconstruction, changing `periodCoordinateCtes()`, changing duplicate-input
semantics, a new index, schema or migration, a production planner setting, a
new dependency, or changing either 1.25 product gate.

Do not touch `packages/db/`, `packages/calc-engine/`, consolidation,
freeze-on-approve, snapshot pinning, the audit chain or the submission state
machine. `apps/api/src/data/` is a danger zone; only the temporary, fully
restored F30 reconstruction named above is authorised.

## Handback

First two lines answer the two questions. Then report Part A's structural
comparison, all eighteen Part B cells, actual execution order, every invalid
cell, watched-red output, source-restoration hashes, verification commands and
what could not be proven.

Before handing back:

```bash
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```
