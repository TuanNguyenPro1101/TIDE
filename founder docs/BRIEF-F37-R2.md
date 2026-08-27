# Brief F37 Round 2 — measure real current unit submissions at pilot shape

One round, one worktree, one branch. This is a **measurement-instrument round**.
Round 1 is invalid evidence; preserve it as history, but do not reuse its
non-current submission workload or its performance conclusion.

This round may add test-only neutral source facts inside fresh private test
databases. That exception was authorised by the founder on 2026-08-27 so the
instrument can measure different current unit submissions rather than recycled
versions of three coordinates. It does not authorise any product, schema, seed,
demo or threshold change.

## Read first

In this order:

1. `/AGENTS.md`
2. `/MEMORY.md`
3. `apps/api/AGENTS.md`
4. `packages/db/AGENTS.md`
5. `founder docs/REPORT-F37-R1.md`
6. `founder docs/BRIEF-F37.md`
7. `founder docs/REPORT-F25.md`
8. `founder docs/REPORT-F30.md` through `REPORT-F36.md`
9. the B1 and C sections of `founder docs/PLAN-PoC-Pilot.md`

Rule and decision IDs in play: D4, D11, D16, D24, D28, D45, D65, R5 and
R6. The resolver, database, submission and consolidation boundaries remain
danger zones even though this round only invokes their existing interfaces.

## Revision and machine

Branch from local `main` as you find it. At briefing time, `main` is expected to
contain the F37 Round 1 rejection and this brief; `origin/main` is intentionally
behind. Only the founder pushes.

Use Node **22.18.0** from `.nvmrc`.

Create and work only in:

```bash
tools/agent/worktree.sh new f37-r2-real-entities
cd ../TIDE-f37-r2-real-entities
POSTGRES_HOST_PORT=15432 docker compose up -d postgres
export DATABASE_URL=postgresql://tide:tide_dev_password@127.0.0.1:15432/tide
```

That exported `DATABASE_URL` is mandatory for the equality instrument, every
control, all seven cells and every verification command. `createTestDatabase()`
otherwise defaults silently to 5432. Do not run any F37-R2 command without it.

Before the first private database is created, require both of these preflights:

```bash
test "$(docker compose port postgres 5432)" = "127.0.0.1:15432"
docker compose exec -T postgres psql -U tide -d tide -Atqc \
  "select current_database() || '|' || current_user || '|' || current_setting('server_version_num')"
```

The first command must succeed exactly; the second must report database `tide`,
user `tide` and PostgreSQL 17. The instrument itself must also fail closed before
any database write unless `DATABASE_URL` is present and parses to host
`127.0.0.1`, port `15432` and database `/tide`. Do not print the URL or its
password in either success or failure output.

Keep port 15432 for the whole round. Point every private test database at that
PostgreSQL instance. Do not start `demo-up.sh`; the demo is not the fixture. If
15432 is occupied when you begin, stop and report it rather than choosing a new
port: the committed POSIX and PowerShell replay contract is fixed to 15432.

## Why Round 1 is invalid

Round 1 at `feature/f37-pilot-capacity` created 64 extra submissions by cycling
`PARENT`, `UNIT_B` and `UNIT_C` at one template/period coordinate. The extra
rows were `is_current = false`; one five-request wave could therefore contain
multiple versions of the same logical submission. Users cannot create that
concurrent workload. The new facts were also concentrated in three coordinates
rather than distributed over the units supposedly under load.

The corrected response clock, terminal-state, pg-boss, barrier and B33 controls
from that branch are useful implementation references. They are not permission
to cherry-pick its raw results or repeat its fixture shape. Rebuild the workload
identity first and regenerate all evidence.

## What this round can and cannot conclude

This round answers two bounded questions:

1. On the current Mac, what is the lower-bound behavior at exactly 18 total
   entities for the two real templates that exist today?
2. Can one portable instrument measure one submit, five simultaneous submits
   from five different units, and a seventeen-unit stress wave through the real
   limiter and pg-boss handoff to durable terminal state?

It **cannot close B1.2 or B1.4**. Only two real templates exist and this machine
is ARM64 rather than production-like x86. The first two lines of the report
must therefore be exactly:

```text
F37_R2_LOCAL_SCREEN=PASS|FAIL|INVALID
F37_PILOT_GATE_CLOSED=NO
```

`PASS` means only that the two-template local screen met its pre-committed
criteria. It must never be described as “pilot performance passed.”

## Scope

Allowed changes:

- new or extended code under `apps/api/test/measurements/`;
- an explicit `apps/api/package.json` measurement script, with no dependency
  change;
- raw F37-R2 JSON under `founder docs/F37-R2-results/`;
- `founder docs/REPORT-F37-R2.md`.

The test-only database fixture may:

- add fourteen neutral member entities and their direct hierarchy edges;
- issue current `DRAFT` submissions through the existing issuance repository;
- load opening balances through `OpeningBalanceLoaderService` and
  `PostgresOpeningBalanceRepository`; and
- insert neutral source facts directly into `fact_value` in its private test
  database only, using Kysely through the test database handle.

The direct fact inserts must obey the existing model exactly:

- INSERT only — never `UPDATE`, `DELETE`, `TRUNCATE` or a cleanup mutation;
- `tenant_id` on every row;
- native value plus `currency_code = 'VND'`, never a converted value;
- the seeded scenario and empty dimension tuple;
- only registered indicator/component pairs and existing source types;
- `valid_from` is the recording time, not the business period start; and
- neutral, distinguishable values by entity, period, indicator and component.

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

If the real workload cannot be created under this scope, stop with
`F37_R2_LOCAL_SCREEN=INVALID` and name the missing seam. Do not restore Round
1's non-current rows and do not substitute `Promise.all` over `commit.submit`,
which bypasses the coordinator behavior under test.

## Part A — exact fixture identity before timing

### A1. Seven fresh databases, not one evolving database

Create a fresh private database through `createTestDatabase()` for each of the
following cells:

1. C1 detail, edge unanalysed;
2. C1 detail, edge analysed;
3. C2 single submit, edge unanalysed;
4. C2 single submit, edge analysed;
5. C3 five-way submit, edge unanalysed;
6. C3 five-way submit, edge analysed;
7. C4 seventeen-way stress, edge unanalysed.

Do not run C1, C2 and C3 sequentially in one database. Earlier approvals and
submitted rows would make later cells a different workload. Each raw artifact
must identify exactly one of these seven databases and one statistics state.

### A2. Hierarchy and published templates

In every database:

1. Publish the real `CASHFLOW_DEMO` and `DEBT_PLAN` workbooks through their
   existing publisher functions.
2. Starting from the seeded parent plus three member units, add exactly fourteen
   neutral direct children using the existing F33 measurement helper or one
   test-only extension beside it.
3. Assert exactly:
   - 18 tenant entities total;
   - one `PARENT` entity;
   - seventeen `MEMBER_UNIT` entities;
   - seventeen active-hierarchy direct edges from those members to the parent;
   - one published version of each measured template; and
   - the actual binding count of each version, including 101 for
     `CASHFLOW_DEMO`.
4. Assert every selected base and offset period has the expected 2026 code and
   `grain = MONTH`; a UUID that happens to exist is not a period-identity proof.

Use neutral codes such as `UNIT_D`. No real entity, project, customer or sheet
name may appear under `apps/` or `packages/`.

### A3. Source facts that make every unit a real witness

Derive the required month set from the issued base periods and the published
bindings. The base periods are fixed before measurement: C1 uses March 2026;
C2 uses March and April 2026; C3 uses March through July 2026, one period per
wave; C4 uses March 2026. This leaves every issuance and six-month forecast
offset inside the seeded 2026 working calendar. For every entity used by
C1–C4, including the parent where C1 uses it, prepare the locked source
coordinates required by the six-month form:

- `cashLoanPrincipal` / `DERIVED` / `loan-principal` for every needed forecast
  month (`publish.ts:93-96`);
- `cashMinBuffer` / `DERIVED` / `min-buffer` for every needed forecast month
  (`publish.ts:117-120`);
- `cashClosing` / `DERIVED` / `closing-balance` for the month immediately before
  each issued base period (`publish.ts:190-192`).

B4 is a whole-cell read, not a read of only the `closing-balance` component.
The seeded parent, UNIT_A, UNIT_B and UNIT_C February coordinates also carry a
live `ADJUSTMENT/late-closing-adjustment` component. After inserting the new
DERIVED source row, resolve B4 through the existing product resolver and use
that **whole-cell sum of all live components** as the matching current-period
opening value passed to the controlled opening loader. Never equate the opening
to only the DERIVED component. The actual calc-engine result for B33 must then
be numeric zero.

For C1 only, after the member CASHFLOW source approval described in A4 and
before statistics preparation, insert one distinguishable `cashReceipts` /
`INPUT` / `receipts` live fact for every child at the March base period. Assert
that the parent's materialised B35 equals the sum of those seventeen current
witnesses. Inserting these after the approval prevents that approval from
superseding one receipt coordinate with its draft value. This makes the parent
detail exercise a populated CHILDREN scope rather than an empty hierarchy
traversal.

Do not invent a new component key and do not register a new component in the
fixture. The seed already registers the three locked-source component keys.

Use one deterministic value function whose output is distinguishable by entity,
period and indicator. The matching opening and prior closing for one base period
may intentionally share a value because that equality is the reconciliation
contract; they must still differ from every other entity/period pair. Insert
the source facts after seeding, with a recording timestamp later than seeded
facts, and record that timestamp in the manifest without recording any values.

Before timing, enumerate the complete expected source-coordinate set and prove:

- exactly one live row per expected coordinate/component/currency;
- its tenant, entity, period, indicator, scenario, tuple, source type,
  component and currency match the expected coordinate;
- its value matches the deterministic value for that entity/period/indicator;
- no expected coordinate is missing or doubled; and
- for each B4 coordinate, the live component-key/source-type set is enumerated,
  the product-resolved B4 whole-cell value equals the product-resolved B31
  opening value, and the actual calc-engine B33 result is exactly numeric zero
  for every timed cash-flow submission after draft cells are prepared.

The verifier may store canonical hashes, component identities, counts and
equality booleans in raw artifacts. It must not store cell values or fact values
there. The hash must cover enough canonical coordinate and component data to
distinguish a missing adjustment from a correct whole-cell aggregate.

### A4. Current submissions through the real issuance path

Create every measured submission through `PostgresIssuanceRepository.issue`.
No hand-written `submission` or `submission_event` rows are allowed in Round 2.
Select only `kind = UNIT` rows for submit measurements.

Use two explicit workload verifiers. The **submit-workload verifier**, used only
for C2–C4, must prove before each timed call:

- `state = DRAFT` and `is_current = true`;
- `version_no = 1`, `supersedes_id IS NULL` and no other current row exists at
  the logical coordinate;
- the entity is a direct `MEMBER_UNIT` child in the measured hierarchy;
- the submission, idempotency token and logical coordinate have not appeared in
  any earlier timed or warm-up sample in that database; and
- the actor's entity equals the submission entity.

The **detail-workload verifier**, used only for C1, must instead prove the exact
two intended shapes: a current parent `UNIT` CASHFLOW submission and a current
member `UNIT` DEBT_PLAN submission, both at March 2026. It must reject a
consolidated row, a non-current row, a wrong template/period, or a DEBT_PLAN row
owned by the parent. Do not weaken the submit verifier to make C1 pass.

Prepare every submission through the normal application service before timing:

- call `SubmissionApplicationService.patch`, not the repository directly;
- patch every owning WRITE cell in B:G with deterministic neutral numeric
  inputs derived from entity, period and cell, and patch B32 with numeric zero
  plus a non-empty neutral adjustment reason;
- verify the application returns the complete patched batch;
- perform this patch before the submit clock starts; and
- supply a non-empty neutral submit comment on every submit so the minimum-cash
  predicate cannot turn an otherwise valid workload into an avoidable business
  refusal.

Cell-specific identities:

- **C1 CASHFLOW detail:** use the parent's `UNIT` submission so the CHILDREN
  read traverses all seventeen edges. Detail reads do not transition it.
- **C1 DEBT_PLAN detail:** use one member submission. Approve that member's
  CASHFLOW submission first through the real submit/review/approve path and
  assert at least one distinguishable linked debt-plan value. That approval and
  the C1 receipt-witness inserts must complete before either CASHFLOW or
  DEBT_PLAN timing loop begins. An all-empty debt form is invalid.
- **C2:** use 22 different member/template/period coordinates — eleven neutral
  added members in March and the same eleven in April, split into two excluded
  warm-ups and twenty recorded samples. Never create extra versions.
- **C3:** use five waves over March, April, May, June and July. Each wave has
  the same five neutral added members and its one fixed period. Across all five
  waves, all 25 logical coordinates are therefore different.
- **C4:** use exactly all seventeen different member entities at one period.
  The parent and consolidated row are excluded.

Record only IDs/hashes needed to prove uniqueness. Raw evidence must not include
display names or financial values.

### A5. Private-database runtime and pg-boss ownership

`createTestDatabase()` migrates and seeds; it does not construct pg-boss. For
each C2–C4 private database, invoke the existing owner-only
`tools/provision-pgboss.mjs`. Supply a private-test `RUNTIME_DATABASE_URL` for a
`tide_runtime` login on that database. The product queue must retain
`createSchema: false` and `migrate: false`.

Before timing, assert without printing a URL or password:

- queue connection `current_user = tide_runtime`;
- `tide_runtime` is a member of `tide_app`;
- the expected pg-boss schema/version and submit queue exist;
- limiter ceiling is the product default of 2; and
- the active-resolver observer is restricted to this database, `tide_runtime`
  and the same recursive-query identity markers used by F36.

Owner-connected application work, a test-created pg-boss schema, or a resolver
observer that can see another database makes the cell `INVALID`.

### A6. Exact statistics states

Use the shared F29/F30 statistics support; do not fork it. In every database,
first run `ANALYZE` on `tenant`, `entity`, `period`, `indicator` and
`fact_value`. Then capture:

- `five-tables-analysed-edge-unanalysed`: both `last_analyze` and
  `last_autoanalyze` for `entity_edge` are null immediately before the first
  measured call;
- `five-tables-plus-edge-analysed`: run `ANALYZE entity_edge`; its
  `last_analyze` is non-null and `last_autoanalyze` remains null.

Every artifact must enumerate the complete relation set owned by the shared
support and include `last_analyze`, `last_autoanalyze`, `reltuples`, `relpages`
and `pg_stats` row count, plus entity-edge column statistics and fact-partition
row counts. A state name that disagrees with its catalogue witness invalidates
that cell.

For each C1/C2/C3 analysed-versus-unanalysed pair, compare a canonical fixture
manifest that excludes generated UUIDs, timestamps and statistics. Entity,
edge, period, binding, source-coordinate and workload-coordinate identities and
counts must be exactly equal across the pair. A pair with different logical
data is `INVALID`, not a statistics comparison.

Capture the resolver's compiled-SQL SHA-256 and structural V2 plan fingerprint
for each cell without storing query text. These are evidence for the report's
plan question; a wall-time change alone is not plan attribution.

Record before timing: Node version, architecture, CPU count, PostgreSQL version,
Compose resource limits, entity/direct-edge counts, period count, fact count,
submission count, template-version IDs, binding counts, selected periods and
runtime identity. Never print credentials.

## Part B — watched-red controls before performance

Run the committed resolver equality instrument first:

```bash
pnpm -F api exec tsx test/measurements/resolve-bindings.equality.ts
```

It is not a CI guard, but F37-R2 stops if its scalar, batch or duplicate-binding
case fails.

Every control below must invoke the same verifier or summariser as the real
measurement. Paste the failing output verbatim, restore, and rerun green.

1. **Shape:** require 19 total entities against the real 18-entity fixture. It
   must fail naming observed 18 and expected 19.
2. **Source-coordinate identity:** change one expected entity/period witness to
   another entity's distinguishable value. It must fail with
   `SOURCE_FACT_IDENTITY_MISMATCH`. A constant-value decoy is forbidden. A
   second assertion must remove the seeded `late-closing-adjustment` component
   from the expected B4 component set and fail with
   `CLOSING_COMPONENT_SET_MISMATCH`; this proves the whole-cell semantics rather
   than only the new DERIVED row.
3. **Current-row identity:** mark one synthetic workload record
   `isCurrent: false`. It must fail with `NON_CURRENT_SUBMISSION_SAMPLE`.
4. **Logical-coordinate uniqueness:** duplicate one entity/template/period
  coordinate under a different submission ID. It must fail with
  `DUPLICATE_SUBMISSION_COORDINATE`.
5. **Reconciliation:** supply a nonzero or missing B33 result. It must fail with
   `CASHFLOW_RECONCILIATION_NOT_ZERO_OR_MISSING`.
6. **Response clock:** use an injected clock where the response occurs before a
   long terminal wait. It must prove the response timestamp was captured before
   waiting, not copied from terminal time.
7. **Terminal timing and percentile:** use fast acknowledgements and slow
   durable terminals. The screen must fail on durable time, and the same helper
   must select nearest-rank p95 as the 19th of 20 and 24th of 25.
8. **Terminal outcome:** feed one DRAFT/failed-job observation. It must fail even
   when its timing is under budget; a successful queued sample ends
   `SUBMITTED`, has no failure code, and has an exact completed pg-boss row with
   null output code.
9. **Barrier:** make one of five submit calls start before all five arrivals. It
   must fail with `FIVE_WAY_START_BARRIER_NOT_PROVEN`.
10. **Queue path:** provide five synchronous success-shaped observations with no
    PROCESSING claim or exact pg-boss row. It must fail with
    `INVALID_CONCURRENCY_NOT_EXERCISED`.

If a deliberate break does not go red, distinguish an inert break from a blind
fixture before changing the control.

## Part C — measurement matrix

All latency comparisons use **durable business terminal time**, measured from
immediately before the submit call. Response/acknowledgement latency is recorded
separately and never substituted for completion. A successful sample ends
`SUBMITTED` exactly once and is not an idempotent replay.

### C1. Detail open

Measure `CASHFLOW_DEMO` and `DEBT_PLAN` in both statistics states:

- two excluded warm-ups;
- twenty recorded observations per template/state;
- one unchanged submission per template/database for repeated reads;
- the complete application materialisation path used by submission detail,
  excluding only browser rendering and network transport; and
- every raw observation, median, nearest-rank p95 and maximum.

For each template/state, require p95 below 2,000 ms and every observation below
3,000 ms. `DEBT_PLAN` is measured only here; C2–C4 are explicitly cash-flow
submit evidence.

### C2. One valid submit at a time

In each statistics state, run two excluded warm-ups and twenty recorded submits
on the 22 distinct current submissions prepared for C2. For every call record:

- response latency and state;
- synchronous versus queued path;
- durable terminal latency and final submission state;
- exact pg-boss terminal state and redacted output code for queued work; and
- latest failure code, if any.

Require p95 below 2,000 ms and maximum below 3,000 ms over the twenty recorded
durable-terminal times. A warm-up is excluded from the percentile, but must
still be a valid unique submit and reach an honest terminal state.

### C3. Five simultaneous valid submits

In each statistics state, run five waves of five submissions. All five requests
in one wave must reach a real start barrier before any submit call begins. The
shared workload verifier must prove the five different entities, one period per
wave and 25 unique coordinates across the cell.

For every request record the same response and durable fields as C2. For every
wave also record:

- synchronous and load-shed counts;
- peak active resolver count;
- peak exact queue backlog, separated into `created`, `retry` and `active`;
- first and last response time and last durable-terminal time; and
- counts of `SUBMITTED`, deterministic business failures, `WORKER_LOST`,
  `57014`, other failures and unfinished rows.

The cell is invalid if no request exercises the real PROCESSING/pg-boss path.
Over all 25 durable-terminal times, require p95 below 2,000 ms and maximum below
3,000 ms. Do not invent an asynchronous SLA after seeing the result.

### C4. Seventeen-unit stress/recovery characterization

In the edge-unanalysed state only, run one barrier wave containing exactly one
current CASHFLOW submission for each of the seventeen member units. Exclude the
parent and consolidated submission. Bound the cell to fifteen minutes.

This cell has no latency pass threshold and does not block the local screen by
being slower than 3,000 ms. Record the same queue, response, terminal-state and
failure evidence as C3, plus every unfinished submission and exact durable state
at the bound. Never remove an unfinished row from the denominator. The purpose
is backlog and recovery characterization, not an assumption that all units will
submit simultaneously.

## Result validity and stopping rules

Set `F37_R2_LOCAL_SCREEN=INVALID` and stop rather than repairing around it if:

- any of the seven databases has the wrong entity, edge, template, binding,
  source-fact, current-submission or statistics identity;
- a timed submit is parent, consolidated, non-current, not DRAFT before the
  call, a reused version/token/coordinate, or acted on by another entity;
- the resolver equality instrument fails;
- the five-way barrier or real queued path is not exercised;
- a required sample disappears from the denominator;
- a failed/unfinished result is summarised as latency or success;
- the instrument needs product, data-access, DB, queue or state-machine source
  changes; or
- an artifact contains a credential, URL password, bearer token, query text,
  workbook JSON, cell value, fact value or raw pg-boss output.

If one call hits the existing 30-second PostgreSQL `statement_timeout`, record
the exact failure class and continue only if the database and remaining samples
are still trustworthy. Never increase a timeout or loosen a threshold.

## Raw evidence and report

Commit exactly these seven machine-readable cell artifacts, one per database,
plus `founder docs/F37-R2-results/index.json` produced by the verifier:

```text
founder docs/F37-R2-results/c1-edge-unanalysed.json
founder docs/F37-R2-results/c1-edge-analysed.json
founder docs/F37-R2-results/c2-edge-unanalysed.json
founder docs/F37-R2-results/c2-edge-analysed.json
founder docs/F37-R2-results/c3-edge-unanalysed.json
founder docs/F37-R2-results/c3-edge-analysed.json
founder docs/F37-R2-results/c4-edge-unanalysed.json
```

Every cell artifact must carry its fixture manifest, statistics witness,
workload-identity hashes, raw observations and derived values. Pass/fail/invalid
calculation belongs in code, not only in prose.

`founder docs/REPORT-F37-R2.md` must begin with the two status lines above and
answer:

1. Which cell failed first, if any: detail, single submit, five-way response,
   queue handoff, durable completion or recovery?
2. Did `ANALYZE entity_edge` change each cell's plan fingerprint or wall result?
3. Under five-way load, how many submissions were synchronous versus queued,
   what backlog formed, and did all reach `SUBMITTED`?
4. What did the seventeen-unit characterization leave behind at fifteen
   minutes?
5. What remains unmeasured because only two templates and ARM64 were available?

State plainly that the test source inserted private-database facts and that
`fact_value` was never updated or deleted. Include exact POSIX and PowerShell
commands for replaying the same committed instrument against PostgreSQL on
port 15432. Windows/x86 must use the same instrument and verifier; do not fork a
Windows-specific copy.

No optimisation recommendation may be called a fix. Name at most one measured
bottleneck and one next experiment; implementation needs a separate founder
decision and brief.

## Verification

Run on Node 22.18.0:

```bash
pnpm brief-language-check
pnpm lint
pnpm typecheck
pnpm -F api test
pnpm -F @tide/db test
pnpm -F api exec tsx test/measurements/resolve-bindings.equality.ts
pnpm licence-check
pnpm dep-check
```

Do not run `deploy/delivery-test.sh`; the round changes no delivery or product
path and Actions usage is limited. Do not push.

Before handback:

```bash
git status --short
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
docker compose exec -T postgres psql -U tide -d tide \
  -c "select client_addr, count(*) from pg_stat_activity where application_name='pgboss' group by client_addr;"
tools/agent/dispose.sh
```

Run the pg-boss query once while the owned worker is intentionally live and once
after the instrument has shut it down. The first may show exactly one client
address; the second must show none. Two addresses, or any surviving client after
shutdown, invalidates machine hygiene and must be resolved before disposal.
Report containers, volumes, processes, ports and worktrees left behind. Commit
on the branch; never commit or merge to `main`.

## Handback

Report:

- the two status lines;
- the seven artifact filenames and database identities;
- the exact current-submission and source-fact manifests;
- every watched-red output verbatim and its restored green output;
- every C1–C4 cell as PASS, FAIL or INVALID;
- response and durable-terminal numbers separately;
- rule IDs and every file changed;
- round-base versus `poc-demo-1` diff evidence for the protected demo surfaces;
- the POSIX and PowerShell replay commands; and
- what could not be measured or proved.

## Ask first

Any product-source change · anything under `apps/api/src/data/` beyond reading
and invoking existing interfaces · anything under `packages/db/` · any direct
fact mutation other than the authorised test-only INSERTs above · a new
component or source type · a new dependency · a schema, migration, index or
statistics-policy change · a resolver or consolidation change · a
submission/queue/state-machine change · a timeout, worker-count, replica or
resource-limit change · a different performance threshold · a fake third-to-
fifth template · any change to the frozen demo.
