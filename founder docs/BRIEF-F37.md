# Brief F37 — establish the pilot-shape lower bound before optimising anything

One round, one worktree, one branch. This is a **measurement-instrument round**.
It may add or extend code under `apps/api/test/measurements/`, but it may not
change product code. A failed measurement is a valid result; do not repair the
product inside this round.

## Read first

In this order:

1. `/AGENTS.md`
2. `/MEMORY.md`
3. `apps/api/AGENTS.md`
4. `packages/db/AGENTS.md`
5. `founder docs/REPORT-F25.md`
6. `founder docs/REPORT-F30.md` through `REPORT-F36.md`
7. the B1 and C sections of `founder docs/PLAN-PoC-Pilot.md`

Rule and decision IDs in play: D11, D16, D28, D65, R5 and R6. The resolver,
database and consolidation boundaries remain danger zones even though this
round only reads them.

## Revision and machine

Branch from local `main` as you find it. The tree reviewed for this brief is
`7c4d914`; the commit adding this brief will make `main` one commit newer.
`origin/main` is intentionally behind local `main`; only the founder pushes.

Use Node **22.18.0** from `.nvmrc`.

At briefing time there is one worktree, no container, no k3d cluster, no stray
API process, and ports 5432, 8080, 8081, 9000, 15432 and 18080 are free.

Create and work only in:

```bash
tools/agent/worktree.sh new f37-pilot-capacity
cd ../TIDE-f37-pilot-capacity
POSTGRES_HOST_PORT=15432 docker compose up -d postgres
```

Keep that port for the whole round. Point `DATABASE_URL` at the worktree's
PostgreSQL on 15432. Do not start `demo-up.sh`; the demo is not the fixture.

## Why this round exists

F36 closed an observability question, not a capacity question. On GitHub's
runner the forced valid queued submit completed in 33.2 seconds after the
pre-terminal detail GETs were removed. That supports observer amplification as
a plausible contributor to the earlier `57014`, but it does not establish a
pilot capacity envelope or meet the submit budget.

The old F25 measurement is also not the pilot gate:

- it built **19 total entities** (one parent and eighteen children), while the
  current intended pilot shape is **18 total entities** (one parent and
  seventeen children);
- it ran on ARM64 with Node 24, not the pinned Node 22 or production-like x86;
- its detail and submit figures were one direct handler observation each, not
  p95 samples;
- it excluded the load-shed limiter, real pg-boss handoff, queue backlog and
  terminal completion time; and
- it measured only `CASHFLOW_DEMO`.

Do not discard F25. Reuse its neutral hierarchy fixture and its warnings, but
do not relabel its numbers as current pilot evidence.

## What this round can and cannot conclude

This round answers two bounded questions:

1. On the current Mac, what is the lower-bound behavior at exactly 18 total
   entities for the two real templates that exist today?
2. Can one portable instrument distinguish one submit from a simultaneous
   five-submit burst and observe the real load-shed/pg-boss path through durable
   terminal state?

It **cannot close B1.2 or B1.4**. PTSC has not named the final three-to-five
pilot templates, and this machine is ARM64 rather than production-like x86.
Duplicating one workbook three times does not create three representative
templates. The first two lines of the report must therefore be:

```text
F37_LOCAL_SCREEN=PASS|FAIL|INVALID
F37_PILOT_GATE_CLOSED=NO
```

`PASS` means only that the two-template local screen met its pre-committed
criteria. It must never be written as “pilot performance passed.”

## Scope

Allowed changes:

- new or extended instruments under `apps/api/test/measurements/`;
- a reusable neutral measurement helper under that same directory;
- an explicit `apps/api/package.json` measurement script, with no dependency
  change;
- raw F37 JSON evidence under `founder docs/F37-results/`;
- `founder docs/REPORT-F37.md`.

Do not change:

- anything under `apps/api/src/`, including `src/data/`;
- anything under `packages/`, including DB seed data and migrations;
- `deploy/`, Helm, workflow files or timeout/poll configuration;
- demo scripts, demo accounts, demo periods, either published workbook, UAT or
  the frozen `poc-demo-1` tag;
- any SQL used by `resolveBindings`, `getCellHistory`, consolidation or
  submission commit;
- the submission state machine, queue semantics, worker concurrency,
  `SUBMIT_TIMEOUT_MS`, PostgreSQL `statement_timeout`, or any threshold;
- dependencies or the licence allowlist.

If the real queue path cannot be exercised without one of those changes, stop
and report the missing seam. Do not replace it with `Promise.all` over
`commit.submit`: that bypasses the limiter and queue and would answer a
different question.

## Part A — fixture identity before timing

Build each statistics state in its own fresh private database through
`createTestDatabase()`. Do not modify the development or demo database.

For each private database:

1. Publish the real `CASHFLOW_DEMO` and `DEBT_PLAN` workbooks through their
   existing publisher functions.
2. Starting from the seeded parent plus three member units, add exactly
   **fourteen** neutral direct children using the existing F33 measurement
   helper or a test-only extension beside it. The final identity must be:
   - 18 tenant entities total;
   - one parent;
   - seventeen `MEMBER_UNIT` direct children;
   - seventeen active-hierarchy direct edges.
3. Use only neutral test tokens such as `UNIT_D`; no real entity, project,
   customer or sheet name may appear under `apps/` or `packages/`.
4. Create measurement submissions through the existing issuance/product path
   where possible. Hand-written state transitions are forbidden. Test-only row
   creation is acceptable only for initial `DRAFT` fixture setup, must be named
   in the report, and must not be presented as proof of issuance behavior.
5. Load a distinguishable opening balance for every measured owning
   entity/period through `OpeningBalanceLoaderService` and
   `PostgresOpeningBalanceRepository`, following the existing F33 measurement
   precedent. Do not insert `fact_value` directly. Before timing, assert one
   live opening component per measured coordinate and a zero reconciliation
   witness where that form requires it. A new measurement entity with no fact
   is not a valid capacity witness.
6. Prepare `DEBT_PLAN` detail evidence through the real cross-template
   dependency: approve the required cash-flow source first and assert at least
   one distinguishable linked value. An all-empty debt form is an invalid
   performance decoy because it avoids the work the template exists to do.
7. Record before timing: Node version, architecture, available CPU count,
   PostgreSQL version, Compose resource limits, entity/direct-edge counts,
   period count, fact count, submission count, template-version IDs and the
   actual binding count of each template.

### Private-database pg-boss ownership

`createTestDatabase()` migrates and seeds; it does **not** construct the
pg-boss schema. Before starting the real queue in each private database, invoke
the existing owner-only `tools/provision-pgboss.mjs` against that database.
Supply a private-test `RUNTIME_DATABASE_URL` for a `tide_runtime` login on the
same database; never let the queue connect as the schema owner. Do not copy the
provisioner or let pg-boss create/migrate its own schema: the product queue
deliberately uses `createSchema: false` and `migrate: false`.

Before timing, assert without printing either URL or password:

- queue connection `current_user = tide_runtime`;
- `tide_runtime` is a member of `tide_app`;
- the expected pg-boss schema/version and submit queue exist; and
- the active-resolver observer counts only this private database and the
  `tide_runtime` role, using the same recursive-query identity markers as F36.

If owner-connected application work or a test-created pg-boss schema is
observed, the result is `INVALID_RUNTIME_IDENTITY`.

Run two independent states using the same statistics protocol as the committed
F29/F30 instruments. In **both** private databases first run `ANALYZE` on
`tenant`, `entity`, `period`, `indicator` and `fact_value`. Then capture:

- `five-tables-analysed-edge-unanalysed`: verify the five named relations have
  the intended explicit-analysis witness and both `last_analyze` and
  `last_autoanalyze` are null for `entity_edge` immediately before the first
  measured call;
- `five-tables-plus-edge-analysed`: after the same five-table preparation, run
  `ANALYZE entity_edge` in that private database and verify its `last_analyze`
  is non-null and `last_autoanalyze` is null.

Reuse the committed statistics-preparation/witness helpers where possible. Do
not fork a second definition of these two states. Record partition-level fact
statistics as the existing instrument does; a parent-table label alone is not
proof that the fact partitions received statistics.

Each manifest must enumerate the complete relation set owned by the shared
measurement support, not a hand-written subset. Record for every relation:
`last_analyze`, `last_autoanalyze`, `reltuples`, `relpages` and `pg_stats` row
count; record `entity_edge` column statistics and fact-partition row counts.
The state name, manifest and actual catalogue witnesses must agree exactly.

If a manifest claims the wrong statistics state, the entire result is
`INVALID`. Do not work around it or absorb it into variance.

## Part B — prove the instrument is measuring the claimed thing

Before any performance result, run the committed resolver equality instrument:

```bash
pnpm -F api exec tsx test/measurements/resolve-bindings.equality.ts
```

It is not a CI guard today, but F37 must not proceed if its scalar, batch or
duplicate-binding equality case fails.

The F37 instrument needs four watched-red controls:

1. **Shape decoy.** Run the real fixture while requiring 19 total entities.
   It must exit nonzero and name the observed 18 versus expected 19. Restore
   the expected value to 18 and rerun green. This prevents F25's old shape from
   being silently reused.
2. **Terminal-time decoy.** Feed the summariser synthetic observations whose
   HTTP acknowledgements are all fast but whose durable terminal times breach
   the budget. If the summariser uses acknowledgement time as submit latency,
  the control must go red. It must also prove the exact nearest-rank p95 rule
   used by the report: sort ascending and select the one-based observation at
   `ceil(0.95 * N)` (the 19th of 20 and the 24th of 25).

It also needs two watched-red validity controls, executed through the same
result verifier used for C3:

3. **Broken barrier.** Supply a five-result record in which one submit starts
   before all five participants reached the barrier. The verifier must exit
   nonzero with `FIVE_WAY_START_BARRIER_NOT_PROVEN`.
4. **Queue not exercised.** Supply five success-shaped synchronous results
   with no `PROCESSING` claim or exact pg-boss row. The verifier must exit
   nonzero with `INVALID_CONCURRENCY_NOT_EXERCISED`.

Paste all four failing outputs verbatim and then rerun every restored control
green. A guard not watched red is not accepted.

Paste both failing outputs verbatim. A helper-only control is not enough if the
production measurement path uses different aggregation code; the control must
call the same summariser used for the raw results.

Before a five-way result is valid, prove that all five requests crossed one
start barrier and at least one exercised the real `PROCESSING`/pg-boss path.
If every call stayed synchronous, classify that cell `INVALID_CONCURRENCY_NOT_EXERCISED`.

## Part C — measurement matrix

### C1. Detail open

Measure both real template versions in each statistics state.

- two excluded warm-ups;
- twenty recorded observations per template/state;
- same submission and database for repeated detail reads is allowed, but say
  so;
- record every observation, nearest-rank p95, median and maximum;
- include the complete application materialisation path used by submission
  detail, excluding only browser rendering and network transport.

Compare p95 and maximum with the pilot screen fixed in
`PLAN-PoC-Pilot.md`: p95 below 2,000 ms and every observation below 3,000 ms.
`DEBT_PLAN` is measured in C1 only. C2 through C4 are explicitly
`CASHFLOW_DEMO` submit evidence and must not be described as multi-template
submit capacity.

### C2. One valid submit at a time

Use `CASHFLOW_DEMO`, the current 101-binding representative. Use distinct valid
`DRAFT` submissions so a transition, idempotency replay or warmed already-
submitted row cannot masquerade as a new submit.

- two excluded warm-ups on distinct disposable submissions;
- twenty recorded submissions per statistics state;
- time from immediately before the submit call until the durable business
  terminal state, not merely until an HTTP `201 PROCESSING` acknowledgement;
- also record response latency, response state, synchronous versus queued path,
  exact pg-boss terminal state for queued work, final submission state and
  failure code;
- a successful sample must end `SUBMITTED` exactly once and may not be an
  idempotent replay.

The same p95 below 2,000 ms and hard maximum below 3,000 ms are the local-screen
criteria. A fast acknowledgement followed by a 30-second queued completion is
a slow submit, not a pass.

### C3. Five simultaneous valid submits

Run five waves of five distinct `CASHFLOW_DEMO` submissions in each statistics
state. All five requests in a wave must cross one barrier before any is allowed
to start its submit call.

For every request record the same response and durable-terminal fields as C2.
For every wave also record:

- number completed synchronously and number load-shed to `PROCESSING`;
- peak active resolver count;
- peak exact submit-queue backlog (`created`, `retry`, `active` separately);
- first response time, last response time and last durable-terminal time;
- count of `SUBMITTED`, deterministic business failures, `WORKER_LOST`,
  `57014`, other failures and unfinished rows.

Calculate median, nearest-rank p95 and maximum over all 25 durable-terminal
times in each statistics state. Apply the same 2,000/3,000 ms local screen, but
report acknowledgement latency separately. Do not invent a different
asynchronous SLA after seeing the result.

### C4. Seventeen-submit stress/recovery characterization

Run one seventeen-request wave in the unanalysed state only. This is not a
pilot gate and has no latency pass threshold. Bound it to fifteen minutes.
Record the same queue, terminal-state and failure-code evidence as C3, plus the
state of every unfinished submission at the bound. Never turn an unfinished
row into a pass by excluding it from the percentile.

The purpose is to learn the backlog and recovery shape, not to require that all
seventeen units submit simultaneously in real life.

## Result validity and stopping rules

Mark the result `INVALID` and stop rather than repairing around it if:

- exact entity/direct-edge/template/binding identity is not proven;
- either statistics-state witness is wrong;
- the existing equality instrument fails;
- the five-way barrier or real queued path is not exercised;
- a required sample disappears from the denominator;
- the same submission or idempotency token is reused as a new submit sample;
- a measurement error is reported as latency or success;
- the instrument needs product, data-access, DB, queue or state-machine source
  changes;
- any result file contains a credential, URL password, bearer token, query
  text, workbook JSON, cell values or raw pg-boss output.

If one timed cell hits the existing 30-second PostgreSQL statement timeout,
record its exact failure class and continue only if the private database and
remaining samples are still trustworthy. Never increase the timeout.

## Raw evidence and report

Commit machine-readable JSON for each valid cell. Every file must carry its
fixture manifest, statistics witness, raw observations and derived values. The
comparison and pass/fail calculation belong in code, not only in prose.

`founder docs/REPORT-F37.md` must begin with the two status lines above, then
answer:

1. Which cell failed first, if any: detail, single submit, five-way response,
   queue handoff, durable completion or recovery?
2. Did `ANALYZE entity_edge` change the plan fingerprint or the wall result?
3. Under five-way load, how many submissions were synchronous versus queued,
   what backlog formed, and did all reach an honest terminal state?
4. What did the seventeen-way characterization leave behind at fifteen
   minutes?
5. What remains unmeasured because only two real templates and ARM64 were
   available?

Include exact PowerShell and POSIX commands for replaying the same instrument
against PostgreSQL on port 15432. The future Windows/x86 run must consume the
same committed instrument and verifier; it must not fork a Windows-specific
copy.

No optimisation recommendation may be called a fix. You may name the measured
bottleneck and one next experiment, but implementation requires a separate
founder decision and brief.

## Verification

Run, on Node 22.18.0:

```bash
pnpm lint
pnpm typecheck
pnpm -F api test
pnpm -F @tide/db test
pnpm licence-check
pnpm dep-check
```

Do not run `deploy/delivery-test.sh`; this round changes no delivery or product
path, and Actions usage is limited. Do not push.

Before handback:

```bash
git status --short
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
docker compose exec -T postgres psql -U tide -d tide \
  -c "select client_addr, count(*) from pg_stat_activity where application_name='pgboss' group by client_addr;"
tools/agent/dispose.sh
```

Run the pg-boss query once while the owned measurement worker is intentionally
live and once after the instrument has shut it down. The first may show exactly
one client address; the second must show none. Two addresses, or any surviving
client after shutdown, invalidates machine hygiene and must be resolved before
disposal. Report both outputs and any remaining container, volume, process,
port or worktree. Commit on your branch; never commit or merge to `main`.

## Ask first

Any product-source change · anything under `apps/api/src/data/` beyond reading
and invoking its existing interfaces · anything under `packages/db/` · a new
dependency · a schema, migration, index or statistics-policy change · a resolver
or consolidation change · a submission/queue/state-machine change · a timeout,
worker-count, replica or resource-limit change · a different performance
threshold · a fake third-to-fifth template · any change to the frozen demo.
