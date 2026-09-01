# REPORT F52 — what one pod costs, in connections (memory deferred)

**Scope delivered: Part A only.** Part B (the container memory sweep) was
deferred to its own round by founder decision on 2026-09-01, after Part A was
complete and green. The brief names this outcome explicitly — "Finishing this
round with Part A complete and `F52_MEMORY=MEMORY_NOT_MEASURED` is a good
outcome, not a failure." Part B was **not blocked**: the API image built cleanly
from the worktree (`tide-f52-resource-envelope-api:latest`, 574 MB). It was
simply out of scope for this round.

Brief: `BRIEF-F52.md` v3 at `ddd94f4`. Branch `feature/f52-resource-envelope`,
head `f550db9` (two commits: `b937f60`, `f550db9`).

Every number below is from an **ARM64 Apple-silicon laptop in a Docker Desktop
Linux VM**, Node `v22.18.0`, Compose PostgreSQL 17 on `127.0.0.1:15432`.

## Machine-readable block

```
F52_VALIDITY=INCOMPLETE
F52_MEMORY=MEMORY_NOT_MEASURED
F52_MEMORY_DECISION_SOURCE=NONE
F52_CGROUP_FILE=NOT_RUN
F52_CONTAINER_NODE_ENV=NOT_RUN
F52_POINTS=NOT_RUN
F52_PEAK_MB=NOT_RUN
F52_LIMIT_MB=512
F52_FRESH_CONTAINER_PER_POINT=NOT_RUN
F52_HEADROOM_RULE=0.70
F52_P4_ROW=NOT_MEASURED
F52_P2_ROW=NOT_MEASURED
F52_RECOMMENDED_LIMIT_MB=NO_RECOMMENDATION
F52_MEMORY_CONTROL_ALLOCATION_DELTA_MB=NOT_RUN
F52_MEMORY_CONTROL_DISABLED_RED=NOT_RUN
F52_MEMORY_OBSERVER_RESTORED_GREEN=NOT_RUN
F52_OOM_KILLED=NOT_RUN
F52_MEMORY_EVENTS=NOT_RUN
F52_DIAGNOSTIC_RERUN_LIMIT_MB=NOT_RUN
F52_NO_HOST_WORKER=NOT_RUN
F52_WAVE_SPLIT_EXACT=NOT_RUN
F52_SEQUENTIAL_DRIVE_NEGATIVE_RED=NOT_RUN
F52_TERMINAL_OBSERVED_VIA=NOT_RUN
F52_CONFIGURED_MAX_CONNECTION_BUDGET=R*(DATABASE_MAX_CONNECTIONS+SUBMIT_QUEUE_MAX_CONNECTIONS+EXPORT_QUEUE_MAX_CONNECTIONS)=R*30 shipped; R*31 notify-enabled; R=1:30/31 R=2:60/62 R=3:90/93
F52_OBSERVED_C3_CONNECTION_DEMAND=pgboss-submit:8, pgboss-export:8
F52_BOTH_QUEUE_CLIENTS_STARTED=YES
F52_CAP_PROOF_RED=YES
F52_CAP_PROOF_RESTORED_GREEN=YES
F52_CAP_SATURATION_ALL_SIX_COMPLETED=YES
F52_APPLICATION_NAMES_DISTINCT=YES
F52_CONNECTION_SAMPLE_CADENCE_MS=25
F52_WIRING_CONTROLS_RED=4 (AppModule hardcode 10 -> "expected 10 to be 17"; SubmissionModule drop -> "expected 10 to be 17"; ExportModule drop -> "expected 10 to be 19"; drop application_name -> "expected [] to have a length of 1" and "[ 'pgboss-export', undefined ] to include 'pgboss-submit'")
F52_SURFACE_GUARD=PASS
F52_SURFACE_GUARD_RED_FIRST=YES
F52_RENAME_CONSUMERS_UPDATED=5
F52_AGENTS_MD_HYGIENE_QUERY_UPDATED=YES
F52_DBA_DOC_UPDATED=YES
F52_CAP_AND_ADMISSION_DEFAULTS_UNCHANGED=YES
F52_SESSION_LABELS_CHANGED=YES
F52_STRANDED_SUBMISSIONS=NOT_RUN
F52_IMAGE_REMOVED_AFTER_DISPOSE=YES (dispose.sh --rmi local left tide-f52-resource-envelope-api:latest behind — buildx tagged it :latest, not a bare service name — so it was removed with an explicit docker rmi; worth a look before the next build round)
F52_B12_STILL_OPEN=YES
F52_STATS_STATE=NOT_RUN (Part A tests run against the seeded demo database, not the F37 statistics-controlled shape)
F52_ARCH=arm64
F52_SUITE=PASS
```

Raw artifact: `founder docs/F52-results/f52-measurement.json`.

`F52_VALIDITY=INCOMPLETE` because the `VALID` checklist in the brief includes
every Part B control (calibration, disabled-reader, sequential-drive, the sweep
points), and those were not attempted. Every Part A field it names is green.

## Part A — the connection budget

### The product change, defaults preserving today's behaviour

- `packages/shared/src/index.ts` — `SUBMIT_QUEUE_MAX_CONNECTIONS` and
  `EXPORT_QUEUE_MAX_CONNECTIONS`, positive integers, **default 10**. Ten is not
  a new choice: node-postgres already applies `max: 10` when nothing sets it, so
  this only names the value.
- Both threaded schema → `AppModule.forEnvironment` → module providers → the
  `new PgBoss({...})` call in each queue service, passed as `max` **and** a
  distinct `application_name`:
  - `apps/api/src/submission/submit-queue.service.ts` — `pgboss-submit`, new
    scalar token `SUBMIT_QUEUE_MAX_CONNECTIONS`.
  - `apps/api/src/export/queue.service.ts` — `pgboss-export`, new scalar token
    `EXPORT_QUEUE_MAX_CONNECTIONS`; `apps/api/src/export/export.module.ts` in
    scope for the provider.
- `deploy/helm/tide/values.yaml`, `templates/configmap.yaml`,
  `docker-compose.yml` — both keys at 10.
- `tools/deployment-surface-check.mjs` — two rows added to `HELM_MAPPING` and
  `COMPOSE_EXPECTED` (and the two keys added to the compose-env scrub list so a
  shell export cannot fail the guard spuriously — see Ruling 2).

### Ruling 1 — scalar DI tokens, not fields on `SubmitQueueDrainConfiguration`

`Ruling: threaded the two caps as their own scalar DI tokens
(SUBMIT_QUEUE_MAX_CONNECTIONS, EXPORT_QUEUE_MAX_CONNECTIONS), matching the
existing SUBMIT_TIMEOUT_MS / SUBMIT_MAX_CONCURRENT_RECALCULATIONS style — rather
than adding a maxConnections field to SubmitQueueDrainConfiguration. Why: "drain
configuration" means poll interval / notify / batch size; a pool cap is a
different concern and the export side has no drain-config object at all. Cost if
wrong: a token rename, one reversible mechanical change.`

### Ruling 2 — compose-env scrub list

`Ruling: also added SUBMIT_QUEUE_MAX_CONNECTIONS and EXPORT_QUEUE_MAX_CONNECTIONS
to the composeEnvironment() scrub list in deployment-surface-check.mjs, beside
the other queue keys. Why: that list deletes env vars from the child process so
compose defaults apply; without the two new keys a developer with either
exported would fail the guard for a reason unrelated to the deploy surface.
Cost if wrong: three extra lines in one tool, trivially reverted.`

### Ruling 3 — `f37-support.ts:638` label left as `'pgboss'`

`Ruling: left runtimeConnectionString(..., 'pgboss') at f37-support.ts:638
untouched. It forces application_name=pgboss via the connection string, and
node-postgres resolves connection-string params ahead of the explicit
application_name option (pg connection-parameters.js: Object.assign({}, config,
parse(connectionString))), so F37/F50 keep reporting their queue pool as bare
'pgboss'. The five rename predicates all now match with LIKE 'pgboss%' /
startsWith('pgboss'), and F37/F50 historical artifacts stay comparable. The
brief scoped exactly the five predicate edits "and nothing else". Cost if wrong:
F37's queue pool is not observable as 'pgboss-submit' specifically — but no
F37/F50 assertion needs that, only F52's own demand test does, and that test
uses a clean URL where the explicit option wins.`

### The rename — five consumers of the exact string `pgboss`

Each predicate changed to `LIKE 'pgboss%'` (SQL) / `.startsWith('pgboss')` (JS),
**nothing else**:

| Consumer | Change |
|---|---|
| `AGENTS.md:288` hygiene query | `application_name='pgboss'` → `application_name like 'pgboss%'` |
| `deploy/delivery-test.sh:3375-3376` | `<> 'pgboss'` → `NOT LIKE 'pgboss%'`; `= 'pgboss'` → `LIKE 'pgboss%'` |
| `apps/api/test/measurements/f37.ts:736,741` | `application_name = 'pgboss'` → `application_name LIKE 'pgboss%'` |
| `apps/api/test/measurements/f50.ts:583` | `application_name = 'pgboss'` → `application_name LIKE 'pgboss%'` |
| `apps/api/test/measurements/f50-pool-instrumentation.ts:55` | `this.options?.application_name === 'pgboss'` → `String(this.options?.application_name ?? '').startsWith('pgboss')` |

**`AGENTS.md` was edited** — one line, the hygiene-command query only. Flagged
here because a round that quietly edits the rule file is worse than one that
breaks a guard.

Nineteen test call sites that construct `SubmissionSubmitQueueService` /
`ExportQueueService` directly, plus `apps/api/test/app.boot.test.ts`'s hardcoded
environment, were updated for the new constructor arg / schema key. `grep`
confirmed no `*.forRoot` call sites outside `app.module.ts`.

### A2 — the middle link, sentinel-driven

`apps/api/test/measurements/f52-connection-wiring.test.ts` boots the real
`AppModule.forEnvironment` graph from an `apiEnvironmentSchema.parse(...)`
environment carrying `SUBMIT_QUEUE_MAX_CONNECTIONS=17`,
`EXPORT_QUEUE_MAX_CONNECTIONS=19`, starts both queue services exactly as
`main.ts` does, and asserts (with a mocked pg-boss capturing every constructor
call) that `max` and the distinct `application_name` reach each `new PgBoss`.
Four tests, all green. `pg-boss` was NOT a new dependency — `@nestjs/testing` is
absent and was not added; the test uses `NestFactory` directly.

**Four wiring negatives, each watched red then restored** (live source
mutations, reverted after each run):

| Negative | Observed red |
|---|---|
| `AppModule` hardcodes `submitQueueMaxConnections: 10` | `AssertionError: expected 10 to be 17` |
| `SubmissionModule` provides `SUBMIT_QUEUE_MAX_CONNECTIONS` `useValue: 10` | `AssertionError: expected 10 to be 17` |
| `ExportModule` provides `EXPORT_QUEUE_MAX_CONNECTIONS` `useValue: 10` | `AssertionError: expected 10 to be 19` |
| `submit-queue.service` drops `application_name` from the `new PgBoss` options | `exactly one new PgBoss({ application_name: 'pgboss-submit' }): expected [] to have a length of 1 but got +0`; `expected [ 'pgboss-export', undefined ] to include 'pgboss-submit'` |

`F52_SURFACE_GUARD_RED_FIRST=YES` — before the two `HELM_MAPPING` /
`COMPOSE_EXPECTED` rows were added, `pnpm deployment-surface-check` failed with
`schema key SUBMIT_QUEUE_MAX_CONNECTIONS is neither mapped nor excluded on Helm`.
After the rows: `F51_SURFACE_GUARD=PASS`, and `deployment-surface-check:test`
(the six F51 watched-red fixtures) still green.

### A3 — configured budget and the cap, separated

`apps/api/test/measurements/f52-connection-budget.test.ts`.

**Configured worst case (the number PTSC provisions against):**

```
per replica (shipped)        = DATABASE_MAX_CONNECTIONS
                             + SUBMIT_QUEUE_MAX_CONNECTIONS
                             + EXPORT_QUEUE_MAX_CONNECTIONS
                             = 10 + 10 + 10 = 30
per replica (notify-enabled) = 30 + 1     (one LISTEN connection, submit only,
                                           when SUBMIT_QUEUE_NOTIFY=true; ships false)
```

| Replicas `R` | Shipped `R×30` | Notify-enabled `R×31` |
|---:|---:|---:|
| 1 | 30 | 31 |
| 2 | 60 | 62 |
| 3 | 90 | 93 |

Keycloak, interactive admin sessions and PostgreSQL's
`superuser_reserved_connections` (default 3) are **additional and additive** —
not folded in. PostgreSQL `max_connections` defaults to 100; nothing in
`deploy/` sets it. The test asserts the three schema defaults are 10, the
per-replica sum is 30, `SUBMIT_QUEUE_NOTIFY` ships `false`, and both formulae at
R = 1, 2, 3.

**The cap is proved by exceeding it.** A raw pg-boss client is booted at a
distinctive cap; an owner transaction takes `ACCESS EXCLUSIVE` on `pgboss.job`
so every `send()` blocks holding its pool connection; six concurrent `send()`
calls are fired; `pg_stat_activity` for that client's `application_name` is
sampled every **25 ms**; the lock is released and all six are required to
complete.

| Cap | Peak sessions observed | All six `send()` completed |
|---:|---:|:--:|
| 3 | **3** | yes |
| 6 | **6** | yes |

**Watched red:** applying the cap-3 assertion (`expect(peakSessions).toBe(3)`)
to the cap-6 run fails — `AssertionError: expected 6 to be 3`. Restored to
`toBeGreaterThan(3)`, green. `F52_CAP_PROOF_RED=YES`,
`F52_CAP_PROOF_RESTORED_GREEN=YES`, `F52_CAP_SATURATION_ALL_SIX_COMPLETED=YES`.
Without the lock the cap-6 negative could stay green because only three sessions
were ever needed — the lock is what makes the control able to fail.

**Observed demand, both clients booted.** Because the C3 fixture starts no
export client, demand for both is observed here rather than off a C3 run: both
pg-boss clients booted at the shipped `max: 10` with the production application
names, an **8 + 8 concurrent `send()` burst** driven at each,
`pg_stat_activity` sampled every 25 ms with `datname` + `usename` +
`application_name` predicates.

| Client | Peak concurrent sessions |
|---|---:|
| `pgboss-submit` | 8 |
| `pgboss-export` | 8 |

**This is demand under one synthetic workload, not the C3 HTTP sweep** — that
sweep's per-client demand is a Part B deliverable. The gap between configured
(10 each) and observed (8 each) here is the pool headroom that one 8-wide burst
did not consume; it is not a statement about the cap.

### A4 — `deploy/database-roles.md`

New section **"How many connections a pod opens — what to size `max_connections`
for"**: the pool table, both formulae, worked numbers at R = 1, 2, 3, the
explicit Keycloak / admin / superuser-reserve caveat, `max_connections`
guidance, and the observed 8/8 demand clearly labelled as context, not a cap.

## Part B — not run

No container was started, no cgroup file was read, no HTTP wave was driven, no
memory instrument control was attempted. `F52_MEMORY=MEMORY_NOT_MEASURED`,
`F52_MEMORY_DECISION_SOURCE=NONE`, **no `CEILING_*` recommendation is made** and
neither `P4` nor `P2` was measured. The decision rule (70 % of 512 Mi) is
untouched and un-applied. The API image built without error, so a follow-up
round starts from a working build; the deferral was a scope decision, not a
blocker.

`SUBMIT_MAX_CONCURRENT_RECALCULATIONS` still defaults to 2 in the chart and the
schema. Nothing about the admission ceiling or the memory limit changed
(`F52_CAP_AND_ADMISSION_DEFAULTS_UNCHANGED=YES`).

## B1.2 stays open

F52 advances **B1.3 and B1.5 for the CASHFLOW C3 connection question only**.
**B1.2 stays open** — it requires measurement at 18 entities × 3–5 templates,
and no third template exists yet (B4.10 has not delivered one). A green Part A
result must not acquire a headline it did not earn. `F52_B12_STILL_OPEN=YES`.

## The export queue poll is still there

This round touched `apps/api/src/export/queue.service.ts` only for the pool cap
and the `application_name`. The export queue's `boss.work()` is still bare and
still takes pg-boss's 2,000 ms default poll — **that is F53's job, not this
round's**, and it is called out here so the next round does not assume F52 fixed
it.

## The quantity this round was to learn vs. what it measured

- **To learn (Part A):** how many connections PTSC must provision per pod.
- **Measured:** the configured worst case from the three pool caps
  (`R × 30` / `R × 31`), proved that each `max` actually bounds its pool by
  saturating a distinctive small cap past its limit, and observed per-client
  demand under one synthetic burst. These are the same quantity: the
  provisioning number is configuration, evaluated at the shipped defaults, not
  one workload's demand — and the cap proof shows the configuration is real.
- **Not learned:** whether the admission ceiling can rise to 4 without an
  OOMKill. That is the whole of Part B and is unanswered.

## Suite

`pnpm lint` ✓ · `pnpm typecheck` ✓ (all 6 packages) · `pnpm -F api test` ✓
**70 files / 330 tests** (was 68 / 322 on `main`; +2 files, +8 tests from the
two new `f52-*` measurement files) · `pnpm deployment-surface-check` ✓ ·
`pnpm deployment-surface-check:test` ✓.

`F52_SUITE=PASS`.

## Rule IDs relied on

- `apps/api/AGENTS.md` module-boundary rule — *"Never import `pg` here and never
  construct a `Pool`: two places creating pools is how a service holds twice the
  connections it declared, and finds out at period close."* F52 makes each of
  those three pools' maxima an explicit, provisionable number.
- `apps/api/AGENTS.md` wiring rule — *"Every injected constructor parameter needs
  an explicit `@Inject(Token)`."* Both new tokens follow it.
- `AGENTS.md` "Machine-enforced" — the F51 deployment-surface guard was extended,
  not bypassed; the *"every guard ships with a negative fixture watched to
  fail"* convention was applied to A2's four wiring negatives and A3's cap proof.
- D28 / `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` — untouched; admission ceiling
  stays at 2.

## Files changed

```
AGENTS.md                                              (hygiene query, 1 line)
apps/api/src/app.module.ts
apps/api/src/export/export.module.ts
apps/api/src/export/queue.service.ts
apps/api/src/submission/submission.module.ts
apps/api/src/submission/submit-queue.service.ts
apps/api/src/submission/tokens.ts
apps/api/test/app.boot.test.ts
apps/api/test/d65.queue.test.ts
apps/api/test/export.queue.test.ts
apps/api/test/measurements/f37-support.ts
apps/api/test/measurements/f37.ts
apps/api/test/measurements/f50-pool-instrumentation.ts
apps/api/test/measurements/f50-wiring.test.ts
apps/api/test/measurements/f50.ts
apps/api/test/measurements/f52-connection-budget.test.ts   (new)
apps/api/test/measurements/f52-connection-wiring.test.ts   (new)
apps/api/test/queue.start.test.ts
apps/api/test/submit.fallbacks.test.ts
apps/api/test/submit.reconciler.test.ts
deploy/database-roles.md
deploy/delivery-test.sh                                (2 predicate lines)
deploy/helm/tide/templates/configmap.yaml
deploy/helm/tide/values.yaml
docker-compose.yml
tools/deployment-surface-check.mjs
founder docs/REPORT-F52.md                             (new)
founder docs/F52-results/f52-measurement.json          (new)
```

## What I could not do

- **Part B in its entirety** — the container memory sweep, the F37→container
  workbook/worker bridge, the client-barrier HTTP wave drive, the cgroup
  `memory.peak` read, the calibration / disabled-reader / sequential-drive
  controls, and the decision rule. Deferred to its own round by founder decision
  2026-09-01. No memory recommendation is made.
- **The C3 workload's real per-client connection demand** — the 8/8 figure is a
  synthetic burst, not the five-wave five-wide C3 sweep. The real number needs
  the Part B HTTP drive.
- **Any x86 / production-like measurement** — everything here is an ARM64 laptop
  in a Docker Desktop Linux VM.

## Disposal

`tools/agent/dispose.sh` took the worktree Compose project
(`tide-f52-resource-envelope`) down with its postgres volume. It reported
`removed 0 untagged image(s)` and **left `tide-f52-resource-envelope-api:latest`
behind** — buildx tagged the image `:latest` rather than the bare service name
`--rmi local` looks for. Removed with an explicit `docker rmi`; the worktree now
holds no f52 images or containers. Stray-process and `pgboss%` client-address
checks were clean **before** disposal (no queue clients connected, no stray API
process). Build cache not pruned (shared across projects).
