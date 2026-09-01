# BRIEF F52 — what one pod actually costs, in memory and in connections

**Version 3.** v1 (`6ad316b`) returned `NO-GO` with six blockers; v2 (`11700a0`)
returned `NO-GO` with six more. **I checked all twelve on the source and all
twelve hold.** Two review rounds is this project's limit, so v3's corrections are
inline and this version ships.

**Read "Changed from v2" before anything else.** v2's replacement instrument was
not executable as written: the fixture publishes workbooks to an *in-memory*
store the container cannot read, and it starts its own submit worker that would
have claimed the container's jobs and run the recalculation **outside the
measured cgroup** — producing a low container peak while the work happened
somewhere else. And giving the pg-boss clients distinct names would have broken
**five** active consumers of the exact string `pgboss`, including the mandatory
stray-worker check in `AGENTS.md:288`, all of which v2 placed out of scope.

**Order of work is now fixed: Part A first, complete and green, before Part B is
started.** Part A produces the number PTSC provisions against and it is the
round's guaranteed deliverable. Part B is the harder half; finishing this round
with Part A complete and `F52_MEMORY=MEMORY_NOT_MEASURED` is a **good outcome**,
not a failure.

v1's three shape-changing findings, for the record:

- **v1's memory formula double-counted.** It measured a container's idle
  footprint as a "constant" and then added the harness process's full peak RSS —
  but the idle container reading *already contains* an idle Node RSS. It also
  added a macOS process to a Linux container as though allocator behaviour were
  a load-independent constant. **The sum is deleted, not weakened.** v2 measures
  the container directly or reports no recommendation at all.
- **v1's memory instrument had no control.** A sampler that reported the idle
  value throughout, or missed every short peak, produced every required field
  and a `CEILING_FITS` verdict. The only mandatory watched-red controls were
  about pg-boss wiring.
- **v1's connection proof could not observe the export pool.** The C3 fixture
  constructs only `SubmissionSubmitQueueService` (`f37-support.ts:668`) and
  never `ExportQueueService`, so the observation v1 asked for cannot exist. And
  an observed peak below 10 does not prove a cap of 10 — a wrongly wired 20
  produces the same reading. That is my own "what wrong answer would this still
  accept?" rule, failed on my own brief.

Measurement round with a small product change, `apps/api` + `packages/shared` +
`deploy/`. Target model: **terra**. Advances **B1.3** and **B1.5**.
**It does not close B1.2** — see below.

## Revision

This is **v3**, written against `fd004d5` on local `main`, which is F53 v2's
commit — documentation only, no product source. Run
`git rev-list --count origin/main..fd004d5` yourself rather than trusting a
number here; **v2 quoted 4 and 5 for `d322001` and the true values were 3 and
4.** I have now got that arithmetic wrong in two consecutive briefs, which is
why this line tells you to run the command instead.

No implementation round is in flight. F53's brief is in the tree and **waits for
this round to merge** — it touches the same `export/queue.service.ts`
constructor.

The last green CI is `5f994c0`: run `33467930615`, all four jobs `success`.
Since then `main` has gained only `founder docs` and a `UAT.md` correction.

## What v1 claimed about B1.2, and why that was wrong

v1 said a good memory result would close **B1.2's C3 cell**. It would not.
B1.2 requires measurement at **18 entities × 3–5 templates**
(`founder docs/PLAN-PoC-Pilot.md:136`), and C3's workload is
`cashflowSubmissions` filtered to five `UNIT` rows
(`f37-support.ts:685-686`) — **one template**. The fixture seeds `DEBT_PLAN` too,
so the database shape is not single-template, but the *measured submissions* are.

So: **F52 advances B1.3 and B1.5 for the CASHFLOW C3 workload. B1.2 stays open**
until a three-to-five-template shape exists — B4.10 has not delivered a third
template — and is measured. Say that in the report in those words; do not let a
green memory result acquire a headline it did not earn.

## What is already known, and under which conditions

From `founder docs/REPORT-F50.md`, all on an **ARM64 Apple-silicon laptop**,
Node `v22.18.0`, Compose PostgreSQL 17.10, pool max 10, statistics state
`five-tables-plus-edge-analysed`, C3 five-wave five-wide workload:

| Admission | Inline / queued per wave | p95 ms | Max ms | Result |
|---:|---|---:|---:|---|
| 2 | 2 / 3 | 3273.850 | 3303.292 | `FAILED_GATE` |
| 3 | 3 / 2 | 2507.851 | 2516.559 | `FAILED_GATE` |
| 4 | 4 / 1 | 1660.581 | 1671.233 | **`VALID`** |

Pool `waitingCount` peak was **0** at every point; stranded submissions **0**.
**No memory figure exists at any admission ceiling.** That is the gap.

## The connection arithmetic, verified on the source

Three independent pools per API pod:

1. **The application pool.** `packages/db/src/database.ts:34` —
   `max: options.maxConnections ?? 10`, fed by `DATABASE_MAX_CONNECTIONS`
   (`packages/shared/src/index.ts:95`; chart default 10 at
   `deploy/helm/tide/values.yaml:31`). Declared, deployed, visible.
2. **The submit queue's pool.** `apps/api/src/submission/submit-queue.service.ts:231`
   constructs `new PgBoss({...})` with no `max`.
3. **The export queue's pool.** `apps/api/src/export/queue.service.ts:188`
   constructs a **second** `new PgBoss({...})`, also with no `max`.

pg-boss passes its whole config object to the pool: `getConfig` spreads
`{ ...value }` and adds keys without stripping any
(`pg-boss/dist/attorney.js:346-356`), and `Db.open()` does
`this.pool = new pg.Pool(this.config)` (`pg-boss/dist/db.js:29`). **So a `max`
in the PgBoss constructor options reaches the pool** — one property per client.

Without it, node-postgres applies `max: 10` (`pg@8.22.0`,
`lib/defaults.js:42`). **10 + 10 + 10 = 30 per pod at the shipped defaults.**

**Two formulae, not one — v1 conflated them.** `SUBMIT_QUEUE_NOTIFY` ships
`false` (`deploy/helm/tide/values.yaml:37`) and only the submit queue has a
notify setting today, so:

- **shipped:** `R × 30`
- **notify-enabled:** `R × 31` — one dedicated LISTEN connection for the submit
  client only

v1 wrote "~93 for three replicas", which is the notify-enabled number presented
as the current one. Three replicas at the shipped defaults is **90**. Keycloak,
admin sessions and PostgreSQL's own superuser reserve are **separate demand** and
must be added separately, not folded in.

`deploy/database-roles.md` — the document a DBA provisions from — says nothing
about connections, and a `grep` for `max_connections` across `deploy/` returns
nothing. PostgreSQL's default is 100 with 3 reserved, and in the Compose
topology Keycloak shares the server.

## Part A — the connection budget

### A1. The product change, defaults preserving today's behaviour

1. **`packages/shared/src/index.ts`** — `SUBMIT_QUEUE_MAX_CONNECTIONS` and
   `EXPORT_QUEUE_MAX_CONNECTIONS`, positive integers defaulting to **10** each.
   Ten is not a new choice; it is what node-postgres already applies.
2. Pass each as `max` in the corresponding `new PgBoss({...})`
   (`submit-queue.service.ts:231`, `export/queue.service.ts:188`), and set a
   **distinct `application_name` per client** in the same options — pg-boss only
   defaults it (`config.application_name = config.application_name || 'pgboss'`,
   `db.js:18`), so a supplied name wins. Both clients call themselves `pgboss`
   today, which is why no observation can currently tell them apart.

   **The names are `pgboss-submit` and `pgboss-export`, and the prefix is
   load-bearing.** Five active places consume the exact string `pgboss`, and v2
   put every one of them out of scope while renaming underneath them:

   | Consumer | What breaks on a bare rename |
   |---|---|
   | `AGENTS.md:288` | the **mandatory** stray-worker check returns zero rows and certifies a dirty machine |
   | `deploy/delivery-test.sh:3375-3376` | both queue pools get counted as application-pool connections |
   | `apps/api/test/measurements/f37.ts:736`, `:741` | queue lifecycle observation goes blind |
   | `apps/api/test/measurements/f50.ts:583` | the connection count goes blind |
   | `apps/api/test/measurements/f50-pool-instrumentation.ts:55` | the query-instrumentation gate never fires |

   **All five are in scope for this round**, and each predicate becomes
   `LIKE 'pgboss%'` — which is why the names keep the prefix rather than becoming
   `submit-queue` and `export-queue`. Historical reports are not touched.

   `AGENTS.md` is edited for one thing only: the query in the hygiene command.
   **Say in the report that you changed it**, because a round that quietly edits
   the rule file is worse than one that breaks a guard.
3. Thread both through the token-and-module path
   `SUBMIT_QUEUE_DRAIN_CONFIGURATION` already uses. **`export/export.module.ts`
   is in scope** — `ExportQueueService`'s dependencies come through
   `ExportModule.forRoot()` (`:25-44`), which v1's Scope omitted while requiring
   the cap.
4. **`apps/api/src/app.module.ts`** — pass both values from `environment`.
5. `deploy/helm/tide/values.yaml`, `templates/configmap.yaml`,
   `docker-compose.yml` — the two keys at 10. Add the two rows to
   `HELM_MAPPING` and `COMPOSE_EXPECTED` in `tools/deployment-surface-check.mjs`
   and **watch that guard go red first**.

### A2. The wiring proof must cover the middle link, which nothing covers today

F51's guard proves *schema key → rendered ConfigMap/Compose → container
`envFrom`*. A queue-service test with a mocked pg-boss proves *injected value →
`new PgBoss`*. **Neither proves `AppModule` passes the environment value
through**, so `AppModule` could hardcode `10` and both stay green. That is the
exact middle-link hole this project keeps finding elsewhere.

Write one collected `.test.ts` that drives a **distinctive, non-default
sentinel** — `SUBMIT_QUEUE_MAX_CONNECTIONS=17`, `EXPORT_QUEUE_MAX_CONNECTIONS=19`
— through `apiEnvironmentSchema` to `AppModule.forEnvironment` (`:65`), to both
module providers, to both `new PgBoss({...})` calls, asserting `max` and the
distinct `application_name` arrive at each.

**Watched red, four negatives, each restored:** hardcode `10` in `AppModule`;
drop the value in `SubmissionModule`; drop it in `ExportModule`; drop the
`application_name`. Record each.

### A3. Proving the cap, and observing demand — two different things

**v1 asked for one measurement and called it both. It is neither.**

- **`F52_CONFIGURED_MAX_CONNECTION_BUDGET`** comes from **configuration**, not
  observation: the worst case a pod can reach, as a formula in the three
  variables, evaluated at the shipped defaults and at `R` = 1, 2, 3. **This is
  the number PTSC provisions against.** An observed peak under load is not a
  substitute — a workload that opens two connections cannot tell a cap of 10
  from a cap of 20.
- **The cap itself is proved by breaking it**, not by staying under it — and v2
  never said how to saturate the pool. pg-boss exposes queue operations, not an
  arbitrary-query method, so "hold more concurrent queries" is not an
  instruction. Use a **lock-backed saturation**:

  1. Boot a queue client with a distinctive cap of **3**.
  2. From an **owner** connection, take a transaction lock that blocks the row
     or advisory key six concurrent unique `send()` operations will contend on.
  3. Launch all six. Observe `pg_stat_activity` for that client's
     `application_name` and require **exactly 3** runtime sessions while all six
     are outstanding — proof the fourth is queued in the pool, not at the server.
  4. Release the lock and require **all six operations to complete**. A cap that
     deadlocks is not a cap that works.
  5. **Watched red:** repeat at cap **6** with the `≤ 3` assertion unchanged and
     watch it fail. Then restore cap 3 and require the assertion green again —
     `F52_CAP_PROOF_RESTORED_GREEN`.

  Without step 2 the cap-6 negative can stay green simply because only three
  sessions were ever needed, which is a control that cannot fail.
- **`F52_OBSERVED_C3_CONNECTION_DEMAND`** is what the C3 workload actually asks
  for. Because the C3 fixture starts no export client, **boot both real queue
  services against the test database for this observation** rather than reading
  it off the C3 run. Label it *demand under one workload*, never as a cap proof.

Sample every **25 ms** — the cadence F49's pool observer already uses — with

```sql
SELECT application_name, count(*)
  FROM pg_stat_activity
 WHERE datname = <the fixture's database>
   AND usename = <the runtime user the queue clients authenticate as>
 GROUP BY application_name;
```

The `datname` predicate is not optional: v1's SQL was server-global and would
have counted the founder's other databases. **But v2's `usename = current_user`
was wrong in the other direction** — F37 observes through the *owner* database
while the queue clients authenticate as `tide_runtime`
(`f37-support.ts` builds `runtimeConnectionString`), so that predicate would have
excluded every connection under test and reported zero. **Capture the runtime
username explicitly and filter on it**; do not use the observer's own identity.

### A4. The deliverable PTSC receives

Add a section to `deploy/database-roles.md`: both formulae — shipped `R × 30`,
notify-enabled `R × 31` — the worked numbers at `R` = 1, 2, 3, an explicit note
that Keycloak, admin sessions and the superuser reserve are additional, and the
observed C3 demand beside them as context. **A comment in a chart is not this.**

## Part B — memory against the ceiling

### The instrument, and the sum that is no longer in this brief

The decision is stated on **container** memory, so the round measures container
memory or it makes no recommendation. There is no derived `P4` in v2.

**Primary instrument.** Build the API image from the worktree
(`docker compose build api`, so `dispose.sh` owns it), and for **each admission
point** run a **fresh container** with:

- a memory limit of **512Mi**, matching `deploy/helm/tide/values.yaml:51`;
- `DATABASE_URL` pointing at the fixture's own test database in the worktree's
  Compose PostgreSQL;
- `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` set to that point's ceiling;
- its API port published to the host.

**Do Part A first. If Part A is not complete and green, do not start Part B** —
report `MEMORY_NOT_MEASURED` and hand back. Part A is the deliverable PTSC needs.

### Bridging the fixture to the container — v2 said "as today" and that cannot work

Three things stand between `createF37Fixture` and a container that can run the
workload. v2 named none of them.

1. **The workbook lives in memory.** `f37-support.ts:629` constructs an
   `InMemoryWorkbookFileStore`, and the container builds its own filesystem or
   MinIO store (`app.module.ts:74`). Sharing only `DATABASE_URL` leaves the
   container **unable to read the published workbook at all**. Copy the required
   workbook JSON into a filesystem store the container mounts, and point the
   container at it.
2. **The fixture starts its own submit worker** (`f37-support.ts:668`, `:676`).
   That host worker will claim jobs the container created and run their
   recalculation **outside the measured cgroup** — the round would report a low
   container peak while the work happened elsewhere. **Stop the fixture's queue
   before the container boots, and assert no host-side queue session remains**
   (`pg_stat_activity` for `pgboss%` on that database, from the owner
   connection). Record it as `F52_NO_HOST_WORKER=YES`; without it every memory
   number is worthless.
3. **The cells are not editable until prepared.** `runPoint()` calls
   `prepareCashSubmission()` (`f49-support.ts:802`); an HTTP drive that skips it
   submits nothing meaningful. Prepare the five submissions per point.

Use a **fresh fixture per admission point**, alongside the fresh container.

### Reproducing F50's overlap, not merely five parallel requests

F50 does not fire five calls and hope: every submit waits on a `StartBarrier`
before entering the coordinator (`f49-support.ts:529`, inside `runWave`). **`Promise.all` over five
HTTP requests is not that**, and v2 asked only for one queued observation per
wave — a wave with two genuinely overlapping recalculations satisfies that while
materially understating admission-4 memory.

So:

- Use a **client-side barrier**: all five requests prepared, then released on one
  signal.
- Require the **exact per-wave split**: `inline = admission`, `queued = 5 − admission`.
  Anything else is `INVALID`, not `FAILED_GATE`.
- **Watched red:** drive one wave **sequentially** and require the split witness
  to fail. A witness a sequential drive can satisfy is not a witness.

**Observe terminal state through the host fixture's repository and pg-boss job
tables — never through `GET /submissions/:id`.** That detail route runs
`BindingService.materialise()` (`application.service.ts:96`) inside the measured
container, adding observer recalculations to the number being measured. That is
the observer-amplification class F35/F36 spent two rounds removing; do not
reintroduce it inside the instrument.

The container runs with the development-context headers
(`x-tide-dev-tenant`, `-user`, `-entity`;
`development-context.middleware.ts:30-32`), so `NODE_ENV` must **not** be
`production`. Say in the report that it was not.

Read the peak from the **kernel's own high-water mark**, not from polling:
`memory.peak` under cgroup v2, falling back to
`memory.max_usage_in_bytes` under v1. **Report which one you read.** A 50 ms
poll — which v1 asked for — is a lower bound that can miss the peak that
OOMKills a pod.

**A fresh container per point is mandatory.** v1 allowed one process for the
whole sweep, which lets retained V8 heap and native allocations from admission 1
bias admission 4.

**Watched red on the instrument itself**, because v1 had none and a blind
sampler passes every field:

| Control | Must | Band |
|---|---|---|
| In a **fresh calibration container**, allocate **and touch** exactly **128 MiB** | `memory.peak` rises by that amount | delta in **112–160 MiB** |
| Disable or zero the reader | the point fails rather than reporting a plausible number | — |
| Restore the reader | the calibration passes again | `F52_MEMORY_OBSERVER_RESTORED_GREEN` |

**v2 said "roughly that amount" with no size and no band**, which a reader
reporting half the real increase satisfies. The buffer must be *touched*, not
merely allocated, or the pages are never faulted in and the cgroup never sees
them.

Record all three. **An instrument with no negative is not an instrument, and one
whose negative was never restored is not a working instrument.**

### If the container is OOM-killed, that is the answer, not a failed point

`CEILING_REFUSED` requires `P4 > L` — but a container at its limit is
**OOM-killed**, so admission 4 would not produce all its terminal submissions,
and `F52_VALIDITY=VALID` requires every point valid. **v2 routed the strongest
possible refusal evidence into "invalid".**

So: record `docker inspect --format '{{.State.OOMKilled}}'` and the cgroup's
`memory.events` for every point. **A confirmed OOM kill at admission 4 is a valid
`CEILING_REFUSED`**, and the incomplete submissions at that point do not make the
sweep invalid — say so explicitly in the report. If the recommendation needs a
named limit, rerun admission 4 once at a **pre-committed diagnostic limit of
1024Mi** and report the peak there as the basis for the number.

**The pre-committed fallback.** If the container path cannot be made to work in
this round — the image will not build, the cgroup file is unreadable on this
host, the HTTP drive cannot reproduce a five-wide wave — **stop and report
attribution only**: per-point process RSS, clearly labelled as process memory,
`F52_MEMORY_DECISION_SOURCE=NONE`, verdict `MEMORY_NOT_MEASURED`, and **no
`CEILING_*` recommendation**. That is an honest outcome and it is better than a
number the decision cannot rest on. **Do not reconstruct v1's sum.**

### The sweep

Admission **1, 2, 3, 4**, five waves of five at each point, pool max 10, drain
configuration at the shipped defaults, statistics state
`five-tables-plus-edge-analysed`. Every point must have a real queued
observation in every wave; do not weaken that check.

Report per point: `memory.peak`, the container limit, whether it was OOM-killed,
p95 and max from the HTTP observations, the exact inline/queued split, and
stranded submissions. **There is no pool-`waitingCount` field** — v2 kept one
from v1, but the application pool now lives in another process with no seam
exposing it, so it was not producible by the work specified. Admission 1 and 2
matter as much as 4 — **if today's shipped ceiling of 2 is already close to the
limit, that is a finding about the current deployment**, independent of whether
the ceiling rises.

### The decision rule — fixed here, before any number exists

Let `L` = **512Mi** (`deploy/helm/tide/values.yaml:51`) and `P4` = the **directly
measured** `memory.peak` at admission 4.

| Condition | Recommendation |
|---|---|
| `P4 ≤ 0.70 × L` (**≤ 358Mi**) | Raise the ceiling to 4 at the current limit |
| `0.70 × L < P4 ≤ L` | Raise the ceiling to 4 **and** the limit to the smallest multiple of 64Mi putting `P4` at or under 70%. Name it |
| `P4 > L` | Admission 4 is refused at 512Mi. Report the limit it would need at 70% |

**70% is a headroom allowance, not a measurement**, fixed now so it cannot be
chosen afterwards. It exists because a container at its limit is OOMKilled
rather than slowed, and an OOMKill during a submit lands in **B2.8**'s still-open
stranded-`PROCESSING` hole. If you believe 70% is wrong, **stop and say so
before you measure.**

Apply the same rule to `P2` and report which row it falls in.

**This round recommends; it does not ship the value.** Changing a deployed
default is **Ask first**, and the chart still leaves
`submitMaxConcurrentRecalculations` at 2 when this round ends.

## The quantity this round exists to learn, and the quantity it measures

- **To learn:** whether the admission ceiling can rise to 4 without risking an
  OOMKill, and how many connections PTSC must provision per pod.
- **To measure:** the container's kernel high-water memory at each admission
  ceiling under the C3 workload driven over HTTP; and the configured connection
  worst case, with the cap proved by exceeding it and demand observed separately.

**What makes them the same:** the decision is stated on container memory and
container memory is what is read; the ceiling is the only thing varying across
the sweep; and the provisioning number comes from configuration rather than from
one workload's demand.

**Where they could come apart, and say so if it happens:** this is an ARM64
laptop and a Docker Desktop Linux VM, not a production node. If the HTTP drive
changes the workload's shape relative to F50's in-process run — different
concurrency, different serialisation — that is a limit on comparability with
F50's latency numbers and it belongs in the report's headline.

## Verdict — two axes, both reported

```
F52_VALIDITY=VALID | INSTRUMENT_FAILED | INCOMPLETE
F52_MEMORY=CEILING_FITS | CEILING_NEEDS_MORE_MEMORY | CEILING_REFUSED | MEMORY_NOT_MEASURED
```

Evaluate in this order — v2's two invalid outcomes overlapped:

1. **`INSTRUMENT_FAILED`** — a control was attempted and failed, or a negative
   was watched red and its restored path did not come back green.
2. **`INCOMPLETE`** — a prerequisite prevented a mandatory step from being
   attempted at all (no cgroup file, no image, Part A unfinished).
3. **`VALID`** — every field below is green.

`F52_VALIDITY=VALID` requires **all** of: `F52_NO_HOST_WORKER=YES`;
`F52_BOTH_QUEUE_CLIENTS_STARTED=YES`; `F52_APPLICATION_NAMES_DISTINCT=YES`;
`F52_OBSERVED_C3_CONNECTION_DEMAND` complete for both clients; all four A2 wiring
negatives watched red; `F52_CAP_PROOF_RED=YES` **and**
`F52_CAP_PROOF_RESTORED_GREEN=YES`; every B instrument control watched red **and**
`F52_MEMORY_OBSERVER_RESTORED_GREEN=YES`; the sequential-drive negative failing
the split witness; every sweep point valid with the exact per-wave split;
`F52_SURFACE_GUARD=PASS`; `F52_RENAME_CONSUMERS_UPDATED=5`;
`F52_AGENTS_MD_HYGIENE_QUERY_UPDATED=YES`; `F52_DBA_DOC_UPDATED=YES`;
`F52_CAP_AND_ADMISSION_DEFAULTS_UNCHANGED=YES`; and `F52_SUITE=PASS`.

**A confirmed OOM kill at admission 4 does not make the sweep invalid** — see
Part B. It is a valid `CEILING_REFUSED`.

**A `CEILING_*` value is a recommendation only when `F52_VALIDITY=VALID`.**
v1 let `CEILING_FITS` stand as a headline while the runtime knobs were unwired
and the suite was red. If validity is not `VALID`, the memory axis is reported as
an observation and the report says explicitly that no recommendation is made.

## Report

`founder docs/REPORT-F52.md`, machine-readable block first, raw artifact at
`founder docs/F52-results/f52-measurement.json`. Any field whose step was not
reached is `NOT_RUN`.

```
F52_VALIDITY=VALID|INSTRUMENT_FAILED|INCOMPLETE
F52_MEMORY=CEILING_FITS|CEILING_NEEDS_MORE_MEMORY|CEILING_REFUSED|MEMORY_NOT_MEASURED
F52_MEMORY_DECISION_SOURCE=DIRECT|NONE
F52_CGROUP_FILE=memory.peak|memory.max_usage_in_bytes|UNREADABLE
F52_CONTAINER_NODE_ENV=<value the container ran with>
F52_POINTS=<admission:VALID|INVALID_reason:p95:max:inline/queued, one per point>
F52_PEAK_MB=<admission:peak, one per point>
F52_LIMIT_MB=512
F52_FRESH_CONTAINER_PER_POINT=YES|NO
F52_HEADROOM_RULE=0.70
F52_P4_ROW=FITS|NEEDS_MORE|REFUSED|NOT_MEASURED
F52_P2_ROW=FITS|NEEDS_MORE|REFUSED|NOT_MEASURED
F52_RECOMMENDED_LIMIT_MB=<n>|UNCHANGED|NO_RECOMMENDATION
F52_MEMORY_CONTROL_ALLOCATION_DELTA_MB=<n, band 112-160>
F52_MEMORY_CONTROL_DISABLED_RED=YES|NO
F52_MEMORY_OBSERVER_RESTORED_GREEN=YES|NO
F52_OOM_KILLED=<admission:true|false, one per point>
F52_MEMORY_EVENTS=<admission:oom_kill count, one per point>
F52_DIAGNOSTIC_RERUN_LIMIT_MB=1024|NOT_RUN
F52_NO_HOST_WORKER=YES|NO
F52_WAVE_SPLIT_EXACT=YES|NO
F52_SEQUENTIAL_DRIVE_NEGATIVE_RED=YES|NO
F52_TERMINAL_OBSERVED_VIA=repository|job-table|API_DETAIL_GET
F52_CONFIGURED_MAX_CONNECTION_BUDGET=<formula; worked at R=1,2,3, shipped and notify-enabled>
F52_OBSERVED_C3_CONNECTION_DEMAND=<application_name:peak, one per client>
F52_BOTH_QUEUE_CLIENTS_STARTED=YES|NO
F52_CAP_PROOF_RED=YES|NO
F52_CAP_PROOF_RESTORED_GREEN=YES|NO
F52_CAP_SATURATION_ALL_SIX_COMPLETED=YES|NO
F52_APPLICATION_NAMES_DISTINCT=YES|NO
F52_CONNECTION_SAMPLE_CADENCE_MS=25
F52_WIRING_CONTROLS_RED=<n watched red, and what each was>
F52_SURFACE_GUARD=PASS|FAIL
F52_SURFACE_GUARD_RED_FIRST=YES|NO
F52_RENAME_CONSUMERS_UPDATED=<n of 5>
F52_AGENTS_MD_HYGIENE_QUERY_UPDATED=YES|NO
F52_DBA_DOC_UPDATED=YES|NO
F52_CAP_AND_ADMISSION_DEFAULTS_UNCHANGED=YES|NO
F52_SESSION_LABELS_CHANGED=YES
F52_STRANDED_SUBMISSIONS=<n>
F52_IMAGE_REMOVED_AFTER_DISPOSE=YES|NO
F52_B12_STILL_OPEN=YES
F52_STATS_STATE=five-tables-plus-edge-analysed
F52_ARCH=arm64|x86_64
F52_SUITE=PASS|FAIL
```

`F52_CAP_AND_ADMISSION_DEFAULTS_UNCHANGED` covers the three caps and the
admission ceiling only. **`F52_SESSION_LABELS_CHANGED` is always `YES`** —
giving each client a distinct `application_name` deliberately changes observable
no-environment behaviour, and v1's blanket "defaults unchanged" field could not
have been true. Two facts, two fields.

`F52_SUITE` is exactly `pnpm lint && pnpm typecheck && pnpm -F api test`.

Then, in prose: the per-point table with the cgroup file named; both memory
instrument controls; the decision row, or the explicit statement that no
recommendation is made; the configured budget beside the observed demand, with
the difference between them stated; the cap proof and its watched red; all four
wiring negatives; the `database-roles.md` section; and **what you could not do**.

Every megabyte and millisecond is a number **on an ARM64 laptop in a Docker
Desktop Linux VM**. Say so in those words.

## Scope

**In:** `packages/shared/src/index.ts`; `apps/api/src/submission/` tokens,
module and queue service; `apps/api/src/export/queue.service.ts` **and**
`apps/api/src/export/export.module.ts` and its tokens (the pool cap and
application name only); `apps/api/src/app.module.ts`;
`deploy/helm/tide/values.yaml`; `deploy/helm/tide/templates/configmap.yaml`;
`docker-compose.yml`; `tools/deployment-surface-check.mjs` (two rows);
`deploy/database-roles.md`; **the five exact-`pgboss` consumers listed in A1** —
`AGENTS.md:288` (the hygiene query only), `deploy/delivery-test.sh:3375-3376`,
`apps/api/test/measurements/f37.ts:736,741`,
`apps/api/test/measurements/f50.ts:583`,
`apps/api/test/measurements/f50-pool-instrumentation.ts:55` — each changed to a
`LIKE 'pgboss%'` predicate and nothing else; new `f52*` measurement and test
files;
`REPORT-F52.md` and its artifact. Test call sites constructing either queue
service directly must be updated — `grep` for them rather than trusting this
list.

**Out, and a defect found in any of these is reported, not fixed:**
`packages/db/`, `apps/api/src/data/`, `packages/calc-engine/`, the submission
state machine, `audit_log`, `.github/`, and everything in
`deploy/delivery-test.sh` **except the two predicate lines named above**.

**Explicitly not done here:**

- **Raising the admission ceiling or the memory limit.** This round recommends
  both; the chart ships neither.
- **The export queue's drain knobs.** Its bare `boss.work()` still takes
  pg-boss's 2,000 ms default. That is **F53**. Touch that file only for the pool
  cap and application name, and **say in the report that the poll is still
  there** so the next round does not assume this one fixed it.
- **The replica throughput comparison**, which needs the same HTTP drive this
  round builds and is its own round afterwards.
- **Anything about `ownership_pct`** — F54.

**Do not loosen the gate.** `p95 < 2,000 ms` and `max < 3,000 ms` predate this
round.

## Machine

Free, and I checked rather than assumed: nothing listening on 5432, 8080, 8081,
9000 or 15432, `docker ps` empty, one worktree.

- `eval "$(fnm env)" && fnm use 22.18.0`, then `node -v` must print `v22.18.0`,
  in **every** shell including a background job's.
- `tools/agent/worktree.sh new f52-resource-envelope`.
- Bring up your own Compose PostgreSQL from that worktree; `127.0.0.1:15432` is
  free and is what F50–F51 used.
- **Build the image with `docker compose build api` from your worktree**, so it
  belongs to your Compose project and `dispose.sh` removes it. Do not
  `docker build` a separately tagged image — `dispose.sh` is not guaranteed to
  clear one. **After disposal, confirm the image is gone** and report
  `F52_IMAGE_REMOVED_AFTER_DISPOSE`.
- Publish the container's API port on a host port you choose; **8080 and 5432
  are the founder's** and `demo-up.sh` binds 8080.
- You need a Docker socket. You do **not** need k3d, a cluster, the delivery
  test, or git history. If the image build is blocked, say so — a blocked step
  is my debt, not yours.
- Before handing back: `tools/agent/dispose.sh` from your worktree, plus the
  stray-process and `pgboss` client-address checks in `AGENTS.md`. **Note that
  this round gives the clients distinct application names**, so expect those
  names rather than `pgboss` and say what you saw.
- Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Rulings, not stalls

For ordinary ambiguity, decide and record it in the session report:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

Stop, and do not rule, for anything on **Ask first**, for a danger zone, for a
brief that contradicts itself or `AGENTS.md`, and **if you think the 70%
headroom rule is wrong — before you measure, not after.**

## Ask first

- Changing any shipped default, the admission ceiling and the memory limit
  included. This round recommends both; it ships neither.
- Any change to the submission state machine, or to `audit_log`.
- Any new queue job type, or any new dependency.

## What this round cannot answer

- **B1.2.** One template, not three to five. It stays open.
- **x86 production-like infrastructure.** An ARM64 laptop and a Docker Desktop
  Linux VM. B1.4 stays blocked on **B3.5**.
- **Whether two replicas at admission 2 beat one at admission 4.** Its own round,
  and possibly unnecessary if admission 4 fits with headroom.
- **Whether PostgreSQL's `max_connections` is adequate.** This round produces the
  number TIDE needs; what the server allows is PTSC's, and writing it into
  `database-roles.md` is what lets them be asked.
- **What the export queue's own drain costs.** F53.

## Changed from v1

All six blockers and four advisories were checked on the source and all hold.

1. **The memory sum double-counted and is deleted.** An idle container reading
   already contains an idle Node RSS, and a macOS process plus a Linux container
   is not a load-independent constant. v2 measures the container directly —
   fresh container per point, real image, HTTP-driven C3 — or reports
   `MEMORY_NOT_MEASURED` and makes no recommendation. There is no derived `P4`.
2. **The memory instrument now has controls**, because v1 had none and a blind
   sampler produced every field and a verdict: a known-allocation control and a
   disabled-reader control, both watched red. Peak comes from the kernel
   high-water mark, not a 50 ms poll, and each point gets a fresh container.
3. **Connections: configured budget and observed demand are separated.** The
   provisioning number comes from configuration; the cap is proved by exceeding
   a distinctive small cap, not by staying under 10; the observation boots both
   real queue clients, because the C3 fixture starts none for export; and the
   SQL gained `datname`/`usename` predicates and a pre-committed 25 ms cadence.
4. **The middle link is guarded.** A sentinel test now runs schema to
   `AppModule.forEnvironment` to both module providers to both `new PgBoss`,
   with four watched-red negatives — `AppModule` could previously hardcode `10`
   with both existing guards green. `export/export.module.ts` is in scope, which
   v1 omitted while requiring the export cap.
5. **The verdict is two axes.** A `CEILING_*` value is a recommendation only when
   `F52_VALIDITY=VALID`, which requires every control, the surface guard, the
   DBA doc, unchanged defaults and a green suite.
6. **The B1.2 claim is withdrawn.** C3 measures one template; B1.2 needs three to
   five. F52 advances B1.3 and B1.5 only, and `F52_B12_STILL_OPEN=YES` is in the
   header.
7. **The connection arithmetic is two formulae** — shipped `R × 30`,
   notify-enabled `R × 31` — with Keycloak, admin and reserve demand stated
   separately. v1's "~93 for three replicas" was the notify-enabled number
   presented as the current one.
8. **`F52_DEFAULTS_UNCHANGED` was impossible** and is split into
   `F52_CAP_AND_ADMISSION_DEFAULTS_UNCHANGED` and a mandatory
   `F52_SESSION_LABELS_CHANGED=YES`.
9. **One citation corrected:** the queue is constructed at `f37-support.ts:668`;
   `:666` is the processor.
10. **Image cleanup is fail-closed:** build through the worktree Compose project
    and confirm removal after `dispose.sh`.

## Changed from v2

All six of v2's blockers and its advisory were checked on the source and all
hold. Four changed the round.

1. **The container could not have consumed the fixture.** `f37-support.ts:629`
   publishes into an `InMemoryWorkbookFileStore` the container cannot read, and
   `runPoint()` prepares the editable cells only at `f49-support.ts:802`. v3
   prescribes a mounted filesystem store, a fresh fixture per point, and the
   preparation step.
2. **The fixture's own worker would have executed the measured jobs.**
   `f37-support.ts:668`/`:676` start a submit queue on the host, which would
   claim the container's jobs and recalculate **outside the measured cgroup** —
   a low peak with the work done elsewhere, which is the misleading-headline
   failure in its purest form. The fixture's queue is now stopped before the
   container boots and `F52_NO_HOST_WORKER` proves no host session remains.
3. **Five parallel HTTP calls are not F50's barrier.** F50 gates every submit on
   a `StartBarrier` (`f49-support.ts:529`, inside `runWave`), and v2 required only one queued
   observation per wave — which a wave with two real overlaps satisfies while
   understating admission-4 memory. v3 requires a client barrier, the exact
   `inline = admission` / `queued = 5 − admission` split, and a sequential-drive
   negative that must fail the witness. Terminal state is read from the host's
   tables, never from `GET /submissions/:id`, which would run `materialise()`
   inside the measured container.
4. **The rename would have broken five active consumers of the exact string
   `pgboss`**, all of which v2 placed out of scope — including the **mandatory**
   stray-worker check at `AGENTS.md:288`, which would have returned zero rows and
   certified a dirty machine. The names keep a `pgboss-` prefix, all five
   consumers are in scope, and each predicate becomes `LIKE 'pgboss%'`. This is
   the third time this session that a fix had a second copy; the difference is
   that this one was caught before the round ran.
5. **The cap proof had no saturation mechanism**, so its cap-6 negative could
   stay green because only three sessions were ever needed. v3 specifies a
   lock-backed saturation, requires all six operations to complete after release,
   and adds a restored-green field. The observer SQL's `usename = current_user`
   was also wrong in the opposite direction from v1's missing predicate — F37
   observes as the owner while the clients authenticate as `tide_runtime`, so it
   would have excluded every connection under test.
6. **The memory control had no size and no band** — "roughly that amount" is
   satisfied by a reader reporting half. Now a touched 128 MiB with a
   112–160 MiB band, plus a restored-green field. And **an OOM kill at admission
   4 is now a valid `CEILING_REFUSED`** rather than an invalid point; v2 routed
   the strongest refusal evidence into "invalid".
7. **The verdict is fail-closed and ordered.** `INSTRUMENT_FAILED` before
   `INCOMPLETE` before `VALID`; live-client, name-distinctness, demand
   completeness and both restored-green paths are now required for `VALID`; and
   `F52_POOL_WAITING_PEAK` is removed because the application pool moved to
   another process with no seam exposing it.
8. **Part A is ordered first and is the round's guaranteed deliverable.**
   Finishing with Part A green and `MEMORY_NOT_MEASURED` is a good outcome.
9. **The revision arithmetic is corrected**, and the brief now tells the round to
   run the command rather than trust a number — I have got it wrong twice.
