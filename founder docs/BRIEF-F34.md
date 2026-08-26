# Brief F34 — establish a runner-class resolver baseline before another SQL candidate

One round, one worktree, one branch. **Measurement and CI instrumentation only.**
Do not change product SQL, runtime behaviour, the demo, or any pre-committed
threshold. The output of this round is a small runner-class diagnostic. It
tests whether a bare GitHub-hosted runner is sufficient to reproduce F21; it
does **not** claim to reproduce the separate Kubernetes delivery job.

Package: `apps/api` test measurements and `.github/workflows/ci.yml` only.
Rule IDs in play: D4/D45/R6 (facts remain INSERT-only and approved data stays
immutable), D7 (the resolver watermark remains untouched), D11 (tenant-scoped
data access remains untouched), D28 (the failing submit path is observed, not
changed).

## Why this round, not another resolver candidate

CI run `32923549611` on exact `main` revision `f8c22a0` has three green jobs and
a red `Kubernetes delivery path`:

```text
queued failed submit did not return to DRAFT with MIN_CASH_COMMENT_REQUIRED
after 384s
```

The submission did return to `DRAFT`, but with `WORKER_LOST`. Both pg-boss
retries failed in `PostgresBindingRepository.resolveBindings` with PostgreSQL
SQLSTATE `57014`, `canceling statement due to statement timeout`. The API pod
did not restart or run out of memory. PostgreSQL's delivery-test pod is limited
to 500m CPU and shares a two-CPU runner with the cluster.

Local delivery on acceptance revision `6da981b` completed end to end. The
failure has therefore only been observed in CI; its cause remains unproved.

Do not repeat the dead candidates:

- F30's explicit materialised coordinate relations flattened the catastrophic
  cells but failed the unchanged 1.25 statistics and bounded-regression gates.
- F32's additional materialised scoped relation did not isolate its consumers.
- F33's two-statement resolver preserved snapshot semantics only under an
  explicit `REPEATABLE READ` boundary and failed the performance gates.

The next SQL shape must be informed by runner evidence. A fourth local candidate
before that evidence is speculation.

The exact historical F21 workload is in `founder docs/REPORT-F21.md`: `UNIT_B`,
period `2026-03`, scenario `PLAN`, 101 bindings, 14 resolved facts, 101 resolved
periods and 115 total rows. Do not use the parent/first-period 11-fact workload
hardcoded by the current shared helper; a plan from that input does not explain
F21.

## Revision and machine state

Branch from local `main` as found. At brief authoring, local `main` and
`origin/main` were both `f8c22a0`; this brief commit will move local `main` one
commit ahead. Only the founder pushes.

Node is exactly `22.18.0` from `.nvmrc`. At brief authoring there was one
worktree (the primary checkout), no Docker container, no k3d cluster, no API
process, and ports 5432, 8080, 8081, 9000, 15432 and 18080 were free.

Read first, in order:

1. `/AGENTS.md`
2. `/MEMORY.md`, especially `Performance evidence that still governs F31`
3. `apps/api/AGENTS.md`
4. `founder docs/REPORT-F30.md`
5. `founder docs/REPORT-F31.md`
6. `founder docs/REPORT-F32.md`
7. `founder docs/REPORT-F33.md`
8. `apps/api/test/measurements/resolve-bindings.volume.ts`
9. `apps/api/test/measurements/resolve-bindings.measurement-support.ts`

Create the worktree from the brief-bearing local main:

```bash
tools/agent/worktree.sh new f34-runner-attribution
cd ../TIDE-f34-runner-attribution
docker compose up -d postgres
```

If 5432 is occupied when you start, use `POSTGRES_HOST_PORT=15432` and the
matching `DATABASE_URL` before the first measurement. Keep that port for the
whole round. Do not stop resources you did not start.

## The two questions

The first two lines of the report must answer these, using `YES`, `NO`, or
`UNPROVED`:

1. On the `ubuntu-24.04` GitHub-hosted **runner class**, against the `validate`
   job's bare PostgreSQL service and without k3d contention, does the exact F21
   workload reach SQLSTATE `57014` at the unchanged 30,000 ms statement
   timeout?
2. Which planned fingerprint does that runner-class cell select before
   execution, and is the complete required fresh statistics state valid at
   capture time?

Interpretation is fixed in advance:

- If question 1 is `YES`, this runner class plus the fresh planner state is
  sufficient to reproduce the timeout in isolation. It still does not prove
  the delivery job used the same VM load, plan or chronology.
- If question 1 is `NO`, do **not** claim the resolver is healthy. It means the
  bare runner-class cell is insufficient; workload mismatch, runner variance,
  k3d resource limits, co-tenancy or request chronology may still be necessary
  conditions and must be measured next.
- If the statistics witness or planned plan cannot be captured before execution,
  answer `UNPROVED` and stop. Do not infer it from elapsed time.

## Part A — build one bounded diagnostic

Create one standalone measurement entrypoint under
`apps/api/test/measurements/`. Reuse the existing setup and support modules; do
not fork the workbook publication, opening-balance loader, noise-fact generator,
plan traversal or canonicalisation into a second implementation.

Name the entrypoint
`apps/api/test/measurements/resolve-bindings.f34.ts` and expose exactly one
package script:

```json
"measure:f34": "tsx test/measurements/resolve-bindings.f34.ts"
```

The command is `pnpm -F api measure:f34`. It requires `F34_OUTPUT_PATH` and
refuses to run if the path is absent; it overwrites only that exact file.

The diagnostic owns one cell only:

```text
entity: SEED_IDS.unitB
period: SEED_IDS.months[2] (2026-03)
scenario: SEED_IDS.scenarioPlan
template version: SEED_IDS.templateVersion
watermark: captured immediately after the controlled opening-balance load
bindings: 101
resolved facts: 14
resolved periods: 101
resolved total rows: 115
statistics: the exact fresh F21 state named below; no manual ANALYZE
statement_timeout: 30000 ms, unchanged
```

Before executing the resolver, capture the exact compiled SQL and parameters
without allowing the resolver statement to run. The existing Kysely compilation
capture may be extended with a deliberate sentinel thrown after compilation;
catch only that sentinel. Do not use a timer or copy the SQL text by hand.

Use one dedicated Kysely connection for compilation capture, planned EXPLAIN
and resolver execution. With that exact compiled statement and parameter array:

1. run `EXPLAIN (VERBOSE, SETTINGS, FORMAT JSON)` **without `ANALYZE`** and save
   the complete raw planned plan;
2. record the compiled-SQL SHA-256 and canonical-parameter SHA-256;
3. record the compiled-SQL SHA-256, canonical binding-payload SHA-256 and
   canonical resolver-output SHA-256 in a committed baseline generated once
   from the unmodified resolver on `f8c22a0`, before the workflow is changed;
   the diagnostic checks all three independently of its row-count witnesses;
4. record PostgreSQL version and planner settings;
5. record `last_analyze`, `last_autoanalyze`, `reltuples`, `relpages` and
   `pg_stats` row count for every relation already enumerated by the shared
   measurement support, with `entity_edge` called out explicitly;
6. assert the exact `fact_value` total and per-partition counts from the
   committed baseline before planning; a different data volume is invalid;
7. execute the normal repository call once and time it with `performance.now()`;
8. if it completes, record row witnesses: 101 bindings, 14 resolved facts,
   101 resolved periods and 115 total rows, then compare the canonical output
   hash to the committed baseline;
9. if and only if the normal resolver call returns SQLSTATE `57014`, record
   `executionStatus: "TIMED_OUT"`, the SQLSTATE and elapsed time, and exit zero
   because timeout is a valid measurement outcome for this diagnostic;
10. rethrow every other error and fail if any pre-execution witness is missing.

Catch `57014` only around the resolver call. A timeout during database creation,
publication, binding load, statistics capture or EXPLAIN is not a F21 result;
fail it with `timeoutPhase` naming the actual phase. A valid timeout artifact
must say `timeoutPhase: "resolver"`.

Record `planCapturedAt` after EXPLAIN returns and `resolverStartedAt` immediately
before the resolver call; assert `planCapturedAt < resolverStartedAt`. The
artifact also records phase sequence numbers. The plan must therefore precede
execution by evidence, not by source-reading.

The local raw JSON artifact contains the full plan and manifest together and
stays outside the repository. The runner file is also ephemeral and is not
uploaded. **Do not print either full raw plan:** `EXPLAIN VERBOSE` includes the
JSON binding payload in its function call.

The console prints a redacted plan projection only. It may contain the fields
in the shared structural fingerprint plus `Plan Rows`, node path and node depth.
This projection has its own stricter redaction after fingerprinting: replace
every SQL single-quoted literal, UUID, timestamp, numeric literal and embedded
JSON fragment with typed placeholders. Do not weaken F31's fingerprint
normalisation to achieve redaction. Before printing, scan the serialised
projection for every string value from the binding payload and for PostgreSQL
URLs, credential patterns and bearer-token patterns; any match fails closed.
It must contain no credential, bearer token, fact value, raw parameter, binding
payload, component key or client name. Print the raw-plan SHA-256 so the
ephemeral full plan still has an identity.

Move F31's exact `normaliseStructuralString`, retained-field set and structural
fingerprint implementation into the shared measurement-support module, and
make **both** `resolve-bindings.f31.ts` and
`resolve-bindings.f31.verify.ts` import it. No second implementation remains.
Do not fork or weaken it. The retained fields include `Recheck Cond` and
`Sort Key`. The fingerprint strips estimates, timing and buffers and hashes the
canonical pre-order tree. The redacted diagnostic may add estimates beside that
tree, but estimates do not enter the fingerprint. Do not change this definition
after seeing the runner result.

Run the existing F31 offline verifier after the extraction. Its committed raw
plans must reproduce the same fingerprints and `PERSISTS` verdict as before.

The diagnostic records total setup + planning + resolver wall time. If that
total exceeds 40 seconds, the measurement result is `UNPROVED_WALL_BUDGET`, not
a valid resolver-timeout classification, even if the resolver itself returned
`57014`. A shell or workflow timeout caps the process at 45 seconds so a broken
probe reports failure rather than consuming the job.

## Part B — prove the instrument can distinguish its state

Every new guard needs watched-red evidence.

Before trusting the diagnostic, deliberately run `ANALYZE entity_edge` after
bootstrap and before capture while leaving the expected state `unanalysed`.
The command must fail before resolver execution, naming the non-null
`last_analyze` or `last_autoanalyze` witness. Paste the exact failure output in
the report, then remove the deliberate break.

Also change the expected binding count from 101 to 100 and run the diagnostic.
It must fail naming `expected 100, got 101`. Paste that output, then restore 101.
This proves an empty or wrong workbook cannot produce a plausible plan artifact.

Temporarily reverse the actual EXPLAIN and resolver calls in the diagnostic
path while leaving the ordering assertion intact; do not merely relabel phase
metadata. The command must fail naming the observed sequence or timestamps;
restore the correct order. This proves a post-execution plan cannot masquerade
as the pre-execution plan.

Mutate one retained structural field in a copied in-memory plan and assert that
the fingerprint changes. Keep this as a small committed unit fixture for the
shared fingerprint; no database is needed. A mutation of a stripped timing or
cost field must leave the fingerprint unchanged.

The intended fresh statistics state is the historical F21 state: `period`,
`indicator`, `cell_binding`, `entity_edge` and `fact_value_2026` each have both
`last_analyze IS NULL` and `last_autoanalyze IS NULL` before planning. Record
all other relations enumerated by the support module, but do not gate them.
If any of those five required relations has either timestamp, emit
`executionStatus: "INVALID_STATISTICS_STATE"`, do not plan or execute the
resolver, and exit zero as a valid unproved measurement outcome. Name every
offending relation. Do not silently absorb autovacuum variance.

Ask of the final probe what wrong answer it still accepts. At minimum, state
plainly that a bare PostgreSQL service cannot reproduce k3d CPU limits,
co-tenancy, API pool contention, pg-boss concurrency or the exact forced-queue
request chronology.

## Part C — wire the runner observation without adding a job

Add one step to the existing `validate` job after the normal test suite. Do not
create a fifth job and do not add an action. The existing PostgreSQL service and
installed dependencies are the instrument's environment. This is a separate VM
from the delivery job; call it a runner-class baseline everywhere.

The step must:

- run the exact package command for the one F34 cell under a 45-second bound;
- write its raw JSON to `$RUNNER_TEMP/f34-runner-attribution.json`;
- print `uname -a`, architecture, `nproc`, `/sys/fs/cgroup/cpu.max` when
  available, memory, `RUNNER_NAME`, `RUNNER_ARCH`, `GITHUB_RUN_ID` and
  `GITHUB_JOB` without printing any secret;
- print the redacted one-line summary even when execution status is
  `TIMED_OUT`, then print the redacted plan projection between literal
  `F34_REDACTED_PLAN_BEGIN` and `F34_REDACTED_PLAN_END` markers;
- fail for a malformed/missing artifact or any error other than SQLSTATE
  `57014`;
- leave the existing `Kubernetes delivery path` job eligible to run.

Do not use `continue-on-error`, `|| true`, or an ignored exit code. A timed-out
resolver is data handled explicitly inside the diagnostic; a broken diagnostic
is a failed `validate` job.

The runner's full raw artefact is intentionally ephemeral. Only its hashes,
manifest, redacted structural projection and outcome survive in the job log.
Do not add `actions/upload-artifact`, a new dependency, or a permanent CI job.
The committed report contains only the local control; the GitHub-runner result
cannot exist until the founder pushes and must be reported as unproved at Luna
handback.

## Fixed boundaries

May change:

- one focused entrypoint under `apps/api/test/measurements/`;
- the shared measurement-support module only where reuse requires it;
- `apps/api/test/measurements/resolve-bindings.f31.ts` only to import the exact
  shared fingerprint after its implementation moves without semantic change;
- `apps/api/test/measurements/resolve-bindings.f31.verify.ts` only to import the
  same shared fingerprint; its verdict and accepted artefacts stay unchanged;
- one committed baseline/fixture under `apps/api/test/measurements/`;
- `apps/api/package.json` only to name the exact diagnostic command;
- `.github/workflows/ci.yml` only for the one bounded step;
- `founder docs/REPORT-F34.md`.

May not change:

- anything under `apps/api/src/`, including `apps/api/src/data/`;
- `packages/db/`, migrations, schema, seed data or indexes;
- `periodCoordinateCtes`, `periodScopeCte`, `resolveBindings` or
  `getCellHistory` SQL;
- `statement_timeout`, submit timeout, poll budgets, reconciler timing or queue
  behaviour;
- Helm, delivery-test manifests or `deploy/delivery-test.sh`;
- demo scripts, demo data, accounts, periods, templates, UAT expectations or
  tag `poc-demo-1`;
- dependencies, licence allowlist, product APIs or visible UI.

If the diagnostic requires any forbidden source change, stop and report what
was missing. Do not widen the round.

## Acceptance

Run under Node `22.18.0`:

```bash
F34_OUTPUT_PATH=/private/tmp/f34-local.json pnpm -F api measure:f34
pnpm lint
pnpm typecheck
pnpm -F api test
pnpm licence-check
pnpm dep-check
pnpm brief-language-check
```

Record exact exit status and duration. The API suite is the existing full suite;
do not delete or loosen an assertion to accommodate the new instrument.

Before committing, prove the round did not alter the demonstration or product
runtime:

```bash
git diff --name-only f8c22a0...HEAD -- apps/api/src apps/web packages tools/demo-up.sh tools/demo-reset.sh tools/demo-period.sh deploy
```

The expected output is empty. `.github/workflows/ci.yml` and test measurement
files are outside that list by design; if any listed path appears, stop.

Commit on the round branch. Do not commit to `main`, merge, or push. Only the
founder's later push can answer the runner questions.

## Handback

The report must include:

- the two `UNPROVED` runner answers on its first two lines;
- local machine conditions and the local planned fingerprint;
- the complete local manifest, baseline hashes and local completion/timeout
  result;
- all three watched-red outputs verbatim, plus the retained/stripped
  fingerprint unit-fixture result;
- the exact workflow diff and why it does not mask a timeout;
- shared instrument changes, if any;
- every command result;
- what the probe still accepts and what only the founder's push can prove;
- branch commit SHA and all files changed.

Before handback:

```bash
git status --short
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

Also query the worktree PostgreSQL for pg-boss connections before disposal if
PostgreSQL is still running. Zero is expected because this round starts no API.
