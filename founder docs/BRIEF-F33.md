# Brief F33 — screen a two-statement resolver without shipping it

One round, one worktree, one branch. **Measurement prototype only.** This round
tests whether separating coordinate resolution from fact resolution removes the
planner cliff without changing a figure or weakening snapshot semantics. Product
source is restored byte-identical regardless of the result.

Package: `apps/api`. Rule IDs in play: D4/D45/R6 (INSERT-only and immutable
approved facts), D7 (snapshot pinning), D11 (tenant-scoped data access), R5
(server recalculation) and D28 (the deployed submit path, which this prototype
does not claim to prove).

## Revision, CI and machine state

Branch from local `main` as found. When this brief was written, local `main` was
`e3369c4`; `origin/main` was `851e7db`. This brief will be one commit ahead of
the revision it describes. The local commits after `origin/main` contain F32
briefs and measurement evidence, not shipped resolver SQL.

CI run `32820530548` on remote `851e7db` has three green jobs and a red
`Kubernetes delivery path`. The API log shows the known resolver statement
timeout in the forced-queue leg, followed by `WORKER_LOST`. F33 cannot close CI;
only a later product round, founder push and green delivery job can.

Node is `22.18.0`. At brief time Docker had no containers; ports 5432, 8080,
8081, 9000, 15432 and 18080 were free; no API process was running. The
orchestrator's brief worktree is retired before handoff, so the implementer must
see only the primary checkout before creating `f33-two-statement`. If machine
state differs, report it and choose only an unused database port as allowed
below; do not stop someone else's resources.

Read first, in order:

1. `/AGENTS.md`
2. `/MEMORY.md`, the performance section
3. `apps/api/AGENTS.md`
4. `founder docs/REPORT-F30.md`
5. `founder docs/REPORT-F31.md`
6. `founder docs/REPORT-F32.md`
7. `apps/api/test/measurements/resolve-bindings.fanout.ts`
8. the merge message of `e3369c4`

Use:

```bash
tools/agent/worktree.sh new f33-two-statement
cd ../TIDE-f33-two-statement
POSTGRES_HOST_PORT=15432 docker compose up -d postgres
export DATABASE_URL=postgresql://tide:tide_dev_password@127.0.0.1:15432/tide
```

If 15432 is occupied, choose one free port before the first measurement and
keep it for the whole round. Print the redacted connection target. Do not start
the demo stack or delivery test.

## What F32 established

F32 added a 105-row `scoped_binding_periods AS MATERIALIZED` relation. Its
producer ran once and the one measured cell fell from about 711 ms to 43 ms,
but the two consumers still scanned that relation 3,634 and 5,959 times. The
candidate therefore failed its experimental-isolation precondition and no
36-cell gate ran.

That result rules out the claim that another materialised CTE alone guarantees
plan stability. `AS MATERIALIZED` controls production of a relation, not how
often a nested-loop consumer scans it.

F33 tests a different boundary:

```text
statement 1: request + period + hierarchy -> concrete coordinates
Node boundary: typed coordinate payloads
statement 2: concrete coordinates + fact_value -> resolved facts
```

The second statement must contain no hierarchy, recursive scope or period-tree
planning. `entity_edge` statistics must therefore be unable to change its plan.
This is a hypothesis until measured.

## Part A — snapshot semantics before performance

The current resolver is one SQL statement and therefore one PostgreSQL
statement snapshot. Splitting it can change answers even if both statements run
inside one ordinary `READ COMMITTED` transaction, because each statement gets a
new snapshot.

The watermark does not remove this risk:

- submission fact writes use `now()` in
  `apps/api/src/data/submission.repository.ts`;
- the controlled opening-balance writer accepts an explicit `validFrom` in
  `apps/api/src/data/opening-balance.repository.ts`.

A valid opening-balance load can therefore insert between the two statements
with `valid_from <= watermark`. Statement 2 could see a fact that statement 1's
snapshot did not. Do not call “same transaction” sufficient without testing
this exact case.

### Required concurrency control

Build the smallest temporary two-statement prototype needed for this probe,
then use a fresh database and an opening-balance coordinate that a published
demo binding actually reads. Record its baseline numeric witness as `X`; insert
`X + 1,000,003` at the same coordinate with a `validFrom` later than every
existing fact at that coordinate but still strictly earlier than `W`. This
makes both an inert insert and selection of the old row distinguishable.

1. record main's one-statement answer at watermark `W`;
2. begin the candidate's coordinate statement;
3. after statement 1 completes and before statement 2 begins, use a **second
   database connection** and the real controlled opening-balance repository to
   insert the `X + 1,000,003` value at the same coordinate with `validFrom`
   later than every existing coordinate fact and strictly earlier than `W`;
4. under ordinary `READ COMMITTED`, prove the candidate sees the new witness;
5. prove a control query after the insert can also see it, so an inert insert
   cannot masquerade as snapshot safety;
6. repeat from a fresh database with the candidate wrapped in an outer
   `REPEATABLE READ` transaction begun before statement 1; insert the same kind
   of distinguishable row between statements; the candidate must retain the
   pre-insert answer;
7. after the repeatable-read transaction ends, prove a new resolver call sees
   the inserted witness.

The READ COMMITTED leg is the watched-red control. Paste the exact differing
value. The REPEATABLE READ leg is the required green control.

Implement the barrier in the measurement harness, not as a product hook. Capture
the coordinate statement by its compiled SQL and prove that SQL contains no fact
relation; await its successful result; run and await the controlled loader on a
second `TideDatabase` created from `TestDatabase.connectionString`; only then
allow the captured fact statement to execute. The harness must assert exactly
that order from the two captured resolver SQL texts. A timer, a sleep or a
generic “first query seen” counter is insufficient. Construct all resolver
inputs before opening the candidate transaction, destroy the second database
handle in `finally`, and keep the barrier entirely out of the frozen product
patch used for performance.

### Part A interpretation

- If READ COMMITTED changes the answer and REPEATABLE READ does not, the split
  is **prototype snapshot-safe only under REPEATABLE READ**. Continue Part B
  under an explicit outer REPEATABLE READ transaction for both main and
  candidate. Report that production integration remains Ask first.
- If REPEATABLE READ also changes the answer, stop and restore. The shape is
  semantically invalid.
- If the READ COMMITTED leg does not change while the post-insert control does,
  explain the actual protection before continuing. Do not assume it.
- If the insert/control is not distinguishable, the fixture is invalid; stop.

Do **not** change production transaction isolation in this round.
`PostgresBindingRepository.fromTransaction()` is used inside submission
transactions whose earlier queries have already begun. Raising their isolation
or moving their boundary affects concurrency and the submit/approval path. It
requires a founder decision after F33 numbers exist.

## Part B — exact prototype shape

Temporarily change only
`apps/api/src/data/binding.repository.ts`. Measurement instruments and evidence
may change under `apps/api/test/measurements/` and `founder docs/`.

`periodCoordinateCtes()` remains byte-identical and is not copied.
`apps/api/src/data/period-coordinate.ts` and
`apps/api/src/data/submission.repository.ts` remain byte-identical.
`getCellHistory` is out of scope and must remain unchanged.

### Statement 1 — coordinate resolution

Statement 1 owns the existing logic through:

- `requests` and `request_methods`;
- `periodCoordinateCtes()` and `periodScopeCte()`;
- unsupported aggregate methods;
- active hierarchy, pinned children, subtree and entity scope;
- normal and coarse coordinate construction;
- period-resolution rows.

It must not reference `fact_value`, a `fact_value_*` partition, `fact_current`,
`fact_cell`, or any other fact-bearing view or function.

Return one tagged row stream with four kinds:

1. `NORMAL_COORDINATE` carrying tenant, binding, entity, resolved period,
   fiscal year, aggregate method, watermark, snapshot, indicator, dimension
   tuple, currency, source type, component key and period start;
2. `COARSE_COORDINATE` carrying the same fact predicate, ancestor period,
   fiscal year, watermark/snapshot and ancestor depth;
3. `PERIOD` carrying the exact current `binding_id`, `period_id` and
   `fiscal_year` multiplicity, including the characterised duplicate-input
   behaviour;
4. `UNSUPPORTED` carrying the exact current binding, indicator unit and
   aggregate method.

At the demo workload the expected distinguishable counts are 725 normal, 202
coarse, 101 period and zero unsupported rows. These counts establish the
fixture; they are not a general product limit.

### Statement 2 — fact resolution

Node separates statement 1's tagged rows into normal and coarse arrays and
passes them back as **two JSONB parameters**. Statement 2 reads each with an
explicit `jsonb_to_recordset` column definition.

Statement 2 owns only:

- normal/coarse candidate fact lookup;
- newest-row selection at each complete coordinate, followed by removal of the
  whole coordinate when that newest row is void. Do **not** skip a newest void
  row and revive an older value;
- FIRST/LAST/SUM/AVG/NONE component aggregation;
- resolved values and coarse `#N/A` detection.

It must not reference `entity_edge`, `hierarchy_version`, `period`,
`consolidation_input`, `submission`, `derivation_snapshot`, `indicator`, or any
recursive CTE. It must read the base `fact_value` relation directly, not
`fact_current`, `fact_cell` or another fact-bearing view/function, because those
cannot express this input's watermark and pinned-snapshot predicate. It joins
`fact_value` with explicit tenant, entity, period, fiscal year, indicator,
scenario, dimension, watermark/snapshot, currency, source and component
predicates.

Node combines statement 2 facts with statement 1's unsupported and period rows
into the existing `BindingResolution`. Do not change the public interface or
deduplicate inputs.

### Query and payload accounting

Capture both compiled SQL texts and hashes. A candidate invocation must execute
exactly two resolver statements; main executes one. Record for each candidate
cell:

- statement 1 rows by kind;
- normal/coarse JSON byte lengths and row counts;
- Node separation/serialization time;
- statement 1 and statement 2 planning/execution/shared/temp metrics from
  separate `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON)` calls;
- total wrapper wall time, including the transaction and Node boundary.

The total wrapper wall time is the product comparison. EXPLAIN time is
diagnostic only.

Do not loosen the existing query-count fixture. This prototype intentionally
adds one statement. While the candidate patch is applied, run only the existing
`keeps materialise to five database round trips without platform calls` test
and paste its expected-versus-received failure. Report the exact old/new count.
Changing the budget is a later founder decision; the full suite runs only after
source restoration.

## Equality runs before timing

Run the existing nine scalar and three batch cases against main, then against
the prototype inside the explicit repeatable-read wrapper. The duplicate case
must retain witness 11 and four period rows.

Add two cases to the measurement equality matrix:

- the controlled backdated-insert snapshot case from Part A;
- a mixed batch in which one binding resolves normally, one produces coarse
  `#N/A`, one is unsupported and one period offset is out of range. Give every
  branch a distinct binding id so dropped/swapped outputs are visible. Use the
  schema-valid `WEIGHTED` aggregate method for the unsupported branch; do not
  invent a value rejected by `indicator_agg_method_check`.

A changed result stops the round before performance.

## Part C — fresh-database performance screen

### Demo matrix

Use:

```text
2 variants x 3 fact volumes x 2 entity_edge states x 3 replicates
= 36 fresh private databases
```

Both main and candidate run inside the same explicit outer REPEATABLE READ
wrapper so transaction overhead is comparable. A database contributes to one
cell only and is destroyed. No state transition occurs inside a database and no
cells run in parallel.

For each volume, execute exactly:

```text
r1: main-U, candidate-U, main-A, candidate-A
r2: candidate-A, main-A, candidate-U, main-U
r3: main-U, candidate-U, candidate-A, main-A
```

Use the same 159/359/1,159 fact population and five-table analysis state as
F31/F32. An analysed cell additionally runs `ANALYZE entity_edge` before the
first resolver call. Record and validate `last_analyze`/`last_autoanalyze`.

Each cell is one `(variant, volume, statistics state, replicate)` fresh
database. It is valid only if its first execution, five observations and
complete raw plan all finish; every observation is at most 0.20 from that
cell's observation median; and, for each fixed
`(variant, volume, statistics state)`, the three valid replicate medians have
`max / min <= 1.15`. No cell is rerun or replaced after seeing it. A failed
condition marks that cell `INVALID`. Any invalid demo cell makes `PERFORMANCE
SURVIVOR` `INCONCLUSIVE`; any invalid hierarchy cell makes
`PILOT-HIERARCHY-SHAPE SURVIVOR` `INCONCLUSIVE`. It can never become YES by
dropping or replacing the invalid cell.

### Pilot hierarchy matrix — only after the demo matrix is valid

Reuse the population logic from
`resolve-bindings.fanout.ts` for 19 entities and 66 periods. Extract shared
test-only fixture helpers if needed; do not create a second hierarchy generator.
Give every added child one distinguishable opening-balance fact through the
real controlled loader at a coordinate the parent workload reads. A hierarchy
of fifteen empty added units is not a pilot-shaped fact workload. Record the
exact entity, period, fact and returned-resolution counts. Name this honestly
as a hierarchy/planner shape: it does not prove consolidation correctness or a
full 18-unit reporting volume.

Run the same 2 variants x 2 statistics states x 3 replicates = 12 fresh
databases, with the same alternating order and repeatable-read wrapper.

Record direct resolver time and the existing parent detail/submit handler times.
The existing harness constructs `SubmissionApplicationService` without
`SUBMISSION_SUBMIT_COORDINATOR`, so its submit call measures the direct
`SubmissionCommitService` recalculation path, not the deployed D28
coordinator/queue/HTTP path. For every submit sample assert that both the
returned submission summary and event reach `SUBMITTED`; `PROCESSING`, a queued
job, replay or an error invalidates that sample. Name it a direct-commit
diagnostic, never delivery evidence. Do not add 132 periods or a new workload
after seeing results.

## Gates fixed before measurement

For each valid cell, aggregate timing and root shared blocks as the median of
the three replicate medians/plan values. Let `M` be main and `C` candidate.
Candidate buffers are the sum of both statement roots.

Hard decision legs:

1. scalar/batch/snapshot equality: exact;
2. statement separation: statement 1 contains no fact-bearing relation and
   statement 2 contains none of the prohibited scope relations or fact views.
   The verifier enumerates referenced identifiers from each compiled SQL text
   and every `Relation Name` in each raw plan; a substring check alone is not
   evidence and an unknown relation fails closed;
3. exactly one main resolver statement and two candidate resolver statements;
4. candidate statistics ratio `max(C(U), C(A)) / min(C(U), C(A)) <= 1.25`
   at every demo volume and at the pilot hierarchy shape;
5. bounded wall regression `C / M <= 1.25` in every comparable cell;
6. bounded shared-block regression `candidate two-statement sum / main <= 1.25`
   in every comparable cell;
7. zero temp reads/writes, JIT and launched/planned workers unless main has the
   identical value in the paired cell; a parallelism difference is invalid;
8. every first candidate execution below 10 seconds. If one is at least 10
   seconds, repeat once on a new fresh same-shape database. Two breaches are
   `NO`; exactly one breach is `INCONCLUSIVE`, regardless of order;
9. `submission.commit.integration.test.ts`, three main and three candidate
    runs, candidate parent-process median <= 1.25 x main. Use the exact
    `performance.now()`-around-child-process metric specified in F30/F32.

Separately record the 19-entity direct-detail and direct-commit medians against
the 3,000 ms pilot ceiling and report the <2,000 ms target. These are diagnostic
targets, not survivor legs. A later production-integration brief must prove the
coordinator and queue path.

If either member of a paired main/candidate cell times out or cannot produce a
complete raw plan, the pair is `INVALID`. Record a timeout as a censored lower
bound, but do not compute wall, buffer, worker/JIT or plan-comparison legs from
it and do not substitute an older artefact. Any invalid demo pair makes
`PERFORMANCE SURVIVOR` `INCONCLUSIVE`; any invalid hierarchy pair makes
`PILOT-HIERARCHY-SHAPE SURVIVOR` `INCONCLUSIVE`. A candidate U/A ratio may be
reported diagnostically but cannot turn either verdict YES.

Never change 1.25, 10 seconds, 3 seconds, `statement_timeout`, submit timeout or
poll budgets.

For a valid measurement, breaching any hard decision leg makes the relevant
survivor verdict `NO`. Use `INCONCLUSIVE` only for the invalid/one-of-two cases
named above, never to soften a measured threshold failure. Any scalar, batch or
snapshot equality difference is a semantic failure: stop, restore, and report
the affected prototype verdict `NO` before any performance claim.

Report three verdicts:

1. `SNAPSHOT-SAFE PROTOTYPE: YES/NO/INCONCLUSIVE` — for the explicit
   repeatable-read measurement wrapper only;
2. `PERFORMANCE SURVIVOR: YES/NO/INCONCLUSIVE` — all demo hard legs;
3. `PILOT-HIERARCHY-SHAPE SURVIVOR: YES/NO/INCONCLUSIVE` — all valid hierarchy
   resolver legs. Direct handler measurements are diagnostics, not delivery
   evidence or verdict legs. This is not a full 18-unit fact-volume claim.

Even three `YES` verdicts do **not** authorise product source to remain. They
authorise a later brief to decide production transaction isolation/query budget
and implement the survivor.

## Artefacts and watched-red controls

Commit exact raw JSON for the 36 demo cells and, if reached, 12 pilot cells:

```text
demo-{main|candidate}-{159|359|1159}-r{1|2|3}-{unanalysed|analysed}.json
pilot-{main|candidate}-r{1|2|3}-{unanalysed|analysed}.json
```

The artefact verifier enumerates the exact expected set, recomputes every
median, ratio, buffer sum and verdict from raw observations/plans, and hashes
both compiled candidate statements from their retained SQL text. It must not
trust summary fields. Its database-free mode verifies all raw artefacts. A
separate patch-reproduction mode runs while the worktree PostgreSQL is still
available: create a clean temporary worktree or copy at the report's recorded
starting SHA, run `git apply --check`, apply the full patch, record the resulting
`binding.repository.ts` SHA-256, execute the exact retained F33 input against a
fresh private database to capture both compiled resolver statements, require
their hashes to match the raw artefacts, run `git apply --reverse --check`,
reverse the patch and require the starting source hash, then dispose the database
and temporary copy. A stored SQL text without a reproducible source patch is not
evidence.

Watch it red before the full sweep using temporary copies:

1. delete statement 2 from one candidate artefact;
2. mutate raw timing observations across a 1.25 leg while leaving summaries;
3. mutate the repeatable-read snapshot witness to the inserted value;
4. remove one required filename.

Paste all four failures verbatim and restore. State what wrong answer every new
guard would still accept.

## What may be committed

- focused measurement/equality/verifier code under
  `apps/api/test/measurements/`;
- a frozen full candidate patch generated as the complete diff from the
  recorded starting SHA under `founder docs/`;
- raw JSON plans/manifests and `founder docs/REPORT-F33.md`.

No product source remains changed. Restore and paste starting/ending SHA-256 for:

- `apps/api/src/data/binding.repository.ts`;
- `apps/api/src/data/period-coordinate.ts`;
- `apps/api/src/data/submission.repository.ts`.

The existing test assertions remain unchanged. If the candidate makes a
query-count guard red, that red is evidence and is reported, not loosened.

## Ask first and hard boundaries

Ask first before changing production transaction isolation or transaction
boundaries, the repository interface, query-count budgets, duplicate-input
semantics, `periodCoordinateCtes()`, `getCellHistory`, any fixed threshold, an
index, migration, schema, planner setting, dependency, cache/table, timeout,
submission state machine, snapshot watermark, consolidation or audit trail.

Do not touch `packages/db/`, `packages/calc-engine/`,
`apps/api/src/data/period-coordinate.ts`,
`apps/api/src/data/submission.repository.ts`, consolidation, freeze-on-approve,
snapshot pinning, audit hash chain or the submission state machine. Findings
there are reported, not fixed.

## Final verification and handback

After restoring product source, run under Node 22.18.0:

```bash
pnpm lint
pnpm typecheck
pnpm -F api test
pnpm licence-check
pnpm dep-check
```

Do not run `deploy/delivery-test.sh`; no product change ships.

First three report lines are the three verdicts. Then report Part A's exact
interleaving, transaction limitation, statement shapes/hashes, equality, all
valid/invalid cells, stage timings and payload bytes, real-path measurements,
watched-red output, restoration hashes, verification commands, rule IDs and
everything unproven. Say plainly that production REPEATABLE READ remains a
founder decision even if the prototype wins.

Before handback:

```bash
git status --short
docker compose exec -T postgres psql -U tide -d tide \
  -c "select client_addr, count(*) from pg_stat_activity where application_name='pgboss' group by client_addr;"
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

The pg-boss query must return zero rows because no API is started. Commit only
on the feature branch. Do not merge, push or edit `main`.
