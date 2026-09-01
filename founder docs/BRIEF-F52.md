# BRIEF F52 — what one pod actually costs, in memory and in connections

**Version 1.** F50 found the admission ceiling that meets the gate: **4**, at
`p95 1,660.581 ms`. F51 gave the drain configuration a deployment surface but
deliberately left the ceiling at **2**, because nothing in F49 or F50 measured
memory and the API container is capped at 512Mi. This round measures it, and
decides on a threshold fixed before any number exists.

It also closes a hole an adversarial audit found on 2026-09-01: **a pod can hold
30 database connections and nothing anywhere writes that number down.** Two of
the three pools are invisible from the chart. B1.5 lists the envelope as
"replicas, CPU, RAM, admission ceiling" and omits connections entirely, so the
envelope it produces would be measured against a ceiling nobody declared.

Measurement round with a small product change, `apps/api` + `packages/shared` +
`deploy/`. Target model: **terra**. Advances **B1.2** (the C3 cell), **B1.3**
and **B1.5**.

## Revision

This is **v1**, written against `279af3b` on local `main`.
`git rev-list --count origin/main..279af3b` returns **1**; the commit adding
this brief makes it 2. Nothing else is in flight.

The last green CI is `5f994c0`: run `33467930615`, all four jobs `success`. That
run was the first to carry F50 and F51 through the delivery path on x86_64.
Since then `main` has gained only a `UAT.md` correction.

## The remit changed, and I am saying so rather than quietly dropping half of it

`founder docs/BRIEF-F51.md` pre-committed F52's remit as: measure peak container
memory under F50's C3 workload, **and** compare `1 pod × admission 4` against
`2 pods × admission 2`. **This brief keeps the first and moves the second.**

The reason is that the two are not the same question. Two pods at admission 2
are, per pod, exactly what runs today — so the replica configuration raises no
**memory** question at all. What it raises is a **throughput** question: two
pg-boss workers competing for one queue, which F50 explicitly never measured.
Answering that faithfully needs the C3 workload driven **through the ingress**
against a real two-replica deployment, because the in-process harness has one
worker and an in-process start barrier. Building that driver is a round's work
on its own, and bundling it here would mean neither half is done properly.

So: **the replica comparison becomes its own round**, and this brief is written
so that it may not be needed. If admission 4 fits the memory budget with
headroom, the ceiling rises on one replica, B1.2's C3 cell closes, and the
replica question becomes an optimisation rather than a blocker. If it does not
fit, the replica round is the next thing that runs and this round says so.

## What is already known, and under which conditions

From `founder docs/REPORT-F50.md`, all on an **ARM64 Apple-silicon laptop**,
Node `v22.18.0`, Compose PostgreSQL 17.10, pool max 10, statistics state
`five-tables-plus-edge-analysed`, C3 five-wave five-wide workload:

| Admission | Inline / queued per wave | p95 ms | Max ms | Result |
|---:|---|---:|---:|---|
| 2 | 2 / 3 | 3273.850 | 3303.292 | `FAILED_GATE` |
| 3 | 3 / 2 | 2507.851 | 2516.559 | `FAILED_GATE` |
| 4 | 4 / 1 | 1660.581 | 1671.233 | **`VALID`** |

Pool `waitingCount` peak was **0** at every point and stranded submissions were
**0**. Those numbers were taken with the F50 drain configuration
(`pollingIntervalSeconds 0.5`), which is now the deployed default
(`deploy/helm/tide/values.yaml:36`).

**No memory figure exists at any admission ceiling.** That is the gap.

## The connection arithmetic, verified on the source

Three independent pools per API pod:

1. **The application pool.** `packages/db/src/database.ts:34` —
   `max: options.maxConnections ?? 10`, fed by `DATABASE_MAX_CONNECTIONS`
   (`packages/shared/src/index.ts:95`, default 10; chart default 10 at
   `deploy/helm/tide/values.yaml:31`). Declared, deployed, visible.
2. **The submit queue's pool.** `apps/api/src/submission/submit-queue.service.ts:231`
   constructs `new PgBoss({...})` with no `max`.
3. **The export queue's pool.** `apps/api/src/export/queue.service.ts:188`
   constructs a **second** `new PgBoss({...})`, also with no `max`.

pg-boss builds its own pool and passes its whole config object through:
`getConfig` spreads `{ ...value }` and adds keys without stripping any
(`pg-boss/dist/attorney.js:346-356`), and `Db.open()` does
`this.pool = new pg.Pool(this.config)` (`pg-boss/dist/db.js:29`). **So a `max`
placed in the PgBoss constructor options reaches the pool** — that is the whole
fix, and it is one property per client.

Without it, node-postgres applies its own default: `max: 10`
(`pg@8.22.0`, `lib/defaults.js:42`). **10 + 10 + 10 = 30 connections per pod**,
plus one dedicated LISTEN connection per client if `SUBMIT_QUEUE_NOTIFY` is ever
turned on.

`deploy/database-roles.md` — the document a DBA provisions from — says nothing
about connections. A `grep` for `max_connections` across `deploy/` returns
nothing. PostgreSQL's own default is 100 with 3 reserved, and in the Compose
topology Keycloak shares the same server.

**Three replicas would be ~93 connections against a default ceiling of 97.** The
wall arrives as `FATAL: sorry, too many clients already` in whichever component
asks last, which is usually not the one that caused it.

## Part A — the connection budget

**Product change, defaults preserving today's behaviour exactly.**

1. `packages/shared/src/index.ts` — two fields beside `DATABASE_MAX_CONNECTIONS`
   (`:95`): `SUBMIT_QUEUE_MAX_CONNECTIONS` and `EXPORT_QUEUE_MAX_CONNECTIONS`,
   positive integers defaulting to **10** each. Ten is not a new choice; it is
   the value node-postgres already applies, so the default changes nothing.
2. Pass each as `max` in the corresponding `new PgBoss({...})`
   (`submit-queue.service.ts:231`, `export/queue.service.ts:188`), threaded
   through the same token-and-module path `SUBMIT_QUEUE_DRAIN_CONFIGURATION`
   already uses. Every constructor parameter names its token
   (`apps/api/AGENTS.md`); do not rely on inferred metadata.
3. `deploy/helm/tide/values.yaml`, `templates/configmap.yaml`,
   `docker-compose.yml` — the two keys, at 10.

**F51's guard does the rest for free**, and this is the first time it earns its
keep: `tools/deployment-surface-check.mjs` enumerates from
`apiEnvironmentSchema`, so adding a schema key without wiring it to the chart
and Compose **fails the build**. Add the two rows to `HELM_MAPPING` and
`COMPOSE_EXPECTED` and watch the guard go red first if you want to see it work.

**Then prove the caps hold, by measurement rather than assertion.** During the
C3 workload at the highest admission point, sample

```sql
SELECT application_name, count(*) FROM pg_stat_activity GROUP BY application_name;
```

and report the peak per client. The submit and export clients both set
`application_name = 'pgboss'` (`pg-boss/dist/db.js:18`), so **they cannot be
told apart by name** — set a distinct `application_name` per client in the
constructor config, which passes through the same way `max` does, and say in the
report that you did. Without that, the proof cannot attribute a connection to a
pool and is not a proof.

**Watched red:** a collected `.test.ts` asserting both `max` values and both
distinct application names reach their `new PgBoss({...})` call — break each,
watch it fail, restore, and record all of them. `f50-wiring.test.ts` is the
shape to copy.

**Finally, write the arithmetic where a DBA will read it.** Add a section to
`deploy/database-roles.md` giving the per-pod total as a formula in the
configured variables, the worked number at the shipped defaults, and the number
at the replica counts B1.5 might ask for. **This is the deliverable PTSC
receives**, not a comment in a chart.

## Part B — memory against the ceiling

### The instrument, and where it is a sum rather than a measurement

The C3 harness is an in-process Node run against Compose PostgreSQL
(`f37-support.ts:666` constructs the real `SubmissionSubmitQueueService`). **It
is not a container**, so it cannot report container memory directly. Say this
plainly in the report rather than letting a number imply otherwise.

- **Measured, primary:** process memory during the workload — `process.memoryUsage()`
  sampled at a fixed interval, reporting peak `rss` and peak `heapUsed`
  separately, plus the idle baseline before the first wave. Sample at **50 ms**;
  the reuse hook is `runPoint(admission, { onStarted })`
  (`f49-support.ts:780-785`), whose `onStarted` fires once the fixture is up.
- **Measured, calibration:** the constant between "Node RSS" and "container
  memory". Run the built `tide-api` image with `--memory=512m`, idle, and read
  the container's memory from its cgroup — not from `docker stats`, which
  reports a moving average. Record the reading and the exact command.
- **Derived:** estimated peak container memory = measured peak RSS + measured
  constant. **Label it a sum in every place it appears**, and give the
  calibration's conditions beside it.

If you find a way to measure the container under the real C3 workload directly —
cheaper than building an ingress driver — take it, say exactly what you did, and
report both numbers. A direct measurement beats the sum and the round should
prefer it.

### The sweep

Admission **1, 2, 3, 4**, five waves of five at each point, pool max 10, drain
configuration at the shipped defaults, statistics state
`five-tables-plus-edge-analysed`. Every point must have a real queued
observation in every wave — the F50 validator already requires this; do not
weaken it.

Report per point: peak RSS, peak heapUsed, idle baseline, estimated container
memory, p95, max, inline/queued split, pool `waitingCount` peak, peak connection
count per application name, and stranded submissions.

Admission 1 and 2 matter as much as 4: **if today's shipped ceiling of 2 is
already close to the limit, that is a finding about the current deployment**
and it is independent of whether the ceiling rises.

### The decision rule — fixed here, before any number exists

Let `L` be the API container's memory limit, **512Mi**
(`deploy/helm/tide/values.yaml:51`), and `P4` the estimated peak container
memory at admission 4.

| Condition | Recommendation |
|---|---|
| `P4 ≤ 0.70 × L` (**≤ 358Mi**) | Raise the ceiling to 4 at the current limit. B1.2's C3 cell closes on one replica |
| `0.70 × L < P4 ≤ L` | Raise the ceiling to 4 **and** the limit to the smallest multiple of 64Mi that puts `P4` at or under 70%. Name it |
| `P4 > L` | Admission 4 is refused at 512Mi. Report the limit it would need at 70%, and hand the replica round the question |

**70% is a headroom allowance, not a measurement**, and it is fixed now so it
cannot be chosen afterwards. It exists because a peak sampled every 50 ms is a
lower bound on the true peak, because the calibration constant has its own
error, and because a container at its limit is OOMKilled rather than slowed —
and an OOMKill during a submit lands in **B2.8**'s still-open
stranded-`PROCESSING` hole. If you believe 70% is wrong, **stop and say so
before you measure**, not after.

Apply the same rule to admission 2 with `P2`, and report which row it falls in.

**This round recommends; it does not ship the value.** Changing a deployed
default is **Ask first**. The chart still leaves `submitMaxConcurrentRecalculations`
at 2 when this round ends.

## The quantity this round exists to learn, and the quantity it measures

- **To learn:** whether the admission ceiling can rise to 4 without putting the
  API pod at risk of an OOMKill, and how many database connections PTSC must
  provision per pod.
- **To measure:** peak process RSS across an admission sweep on the C3 workload,
  plus a container-idle calibration constant; and peak `pg_stat_activity` counts
  per named client under load, with the caps configured.

**What makes them the same:** the workload is the one B1.2 and F50 already use
at the shape B1.3 fixed; the ceiling is the only thing varying across the sweep;
and the connection count is measured at the database rather than inferred from
configuration.

**Where they could come apart, and say so if it happens:** RSS plus a constant
is not container memory, and an idle calibration may understate the constant
under load. If the two-part construction is the weakest link in the answer, that
belongs in the report's headline, not a footnote.

## Verdict — exhaustive, first matching row

```
F52_VERDICT=INSTRUMENT_FAILED | CEILING_FITS | CEILING_NEEDS_MORE_MEMORY | CEILING_REFUSED | INCONCLUSIVE
```

| Verdict | When |
|---|---|
| `INSTRUMENT_FAILED` | A wiring control could not be watched red, the connection proof could not attribute connections to a named client, or a sweep point produced no queued observation |
| `CEILING_FITS` | `P4 ≤ 0.70 × L` and every point was valid |
| `CEILING_NEEDS_MORE_MEMORY` | `0.70 × L < P4 ≤ L`, with the named limit |
| `CEILING_REFUSED` | `P4 > L` |
| `INCONCLUSIVE` | Anything else — name the point you could not produce |

## Report

`founder docs/REPORT-F52.md`, machine-readable block first, raw artifact at
`founder docs/F52-results/f52-measurement.json`. Any field whose step was not
reached is `NOT_RUN`.

```
F52_VERDICT=INSTRUMENT_FAILED|CEILING_FITS|CEILING_NEEDS_MORE_MEMORY|CEILING_REFUSED|INCONCLUSIVE
F52_POINTS=<admission:VALID|INVALID_reason:p95:max:inline/queued, one per point>
F52_RSS_PEAK_MB=<admission:peak, one per point>
F52_HEAP_PEAK_MB=<admission:peak, one per point>
F52_RSS_IDLE_MB=<admission:baseline, one per point>
F52_CONTAINER_CONSTANT_MB=<measured>
F52_CONTAINER_CONSTANT_METHOD=<exact command and conditions>
F52_ESTIMATED_CONTAINER_MB=<admission:sum, one per point>
F52_DIRECT_CONTAINER_MEASUREMENT=<value and method>|NOT_ATTEMPTED
F52_LIMIT_MB=512
F52_HEADROOM_RULE=0.70
F52_P4_ROW=FITS|NEEDS_MORE|REFUSED
F52_P2_ROW=FITS|NEEDS_MORE|REFUSED
F52_RECOMMENDED_LIMIT_MB=<n>|UNCHANGED
F52_POOL_WAITING_PEAK=<admission:peak, one per point>
F52_CONNECTIONS_PEAK=<application_name:peak, one per client>
F52_CONNECTION_CAPS_HELD=YES|NO
F52_APPLICATION_NAMES_DISTINCT=YES|NO
F52_WIRING_CONTROLS_RED=<n watched red>
F52_SURFACE_GUARD=PASS|FAIL
F52_DBA_DOC_UPDATED=YES|NO
F52_PER_POD_CONNECTIONS=<formula and worked number at shipped defaults>
F52_STRANDED_SUBMISSIONS=<n>
F52_DEFAULTS_UNCHANGED=YES|NO
F52_STATS_STATE=five-tables-plus-edge-analysed
F52_ARCH=arm64|x86_64
F52_SUITE=PASS|FAIL
```

`F52_DEFAULTS_UNCHANGED` is `YES` only if a checkout with no environment
variables set behaves exactly as `279af3b` does, admission ceiling **2**
included. `F52_SUITE` is exactly
`pnpm lint && pnpm typecheck && pnpm -F api test`.

Then, in prose: the per-point table; the calibration with its command and
conditions, and how far the sum can be trusted; the decision row and the
recommendation; the connection table with the caps; every watched-red control;
and **what you could not do**.

Every megabyte and millisecond is a number **on an ARM64 laptop**. Say so in
those words.

## Scope

**In:** `packages/shared/src/index.ts`; `apps/api/src/submission/` tokens,
module and queue service; `apps/api/src/export/queue.service.ts` (the pool cap
and application name **only**); `apps/api/src/app.module.ts`;
`deploy/helm/tide/values.yaml`; `deploy/helm/tide/templates/configmap.yaml`;
`docker-compose.yml`; `tools/deployment-surface-check.mjs` (the two new rows);
`deploy/database-roles.md`; new `f52*` measurement files; `REPORT-F52.md` and
its artifact. Test call sites that construct the queue services directly must be
updated — `grep` for them rather than trusting this list.

**Out, and a defect found in any of these is reported, not fixed:**
`packages/db/`, `apps/api/src/data/`, `packages/calc-engine/`, the submission
state machine, `audit_log`, `deploy/delivery-test.sh`, `.github/`.

**Explicitly not done here**, each because it belongs to a named later round:

- **Raising the admission ceiling.** This round recommends; the chart still ships 2.
- **The export queue's drain knobs** — its bare `boss.work()` still takes
  pg-boss's 2,000 ms default. That is F53. Touch that file only for the pool cap
  and application name, and **say in the report that the poll is still there**
  so the next round does not assume this one fixed it.
- **The replica comparison**, for the reason given above.
- **Anything about `ownership_pct`.**

**Do not loosen the gate.** `p95 < 2,000 ms` and `max < 3,000 ms` predate this
round.

## Machine

Free, and I checked rather than assumed: nothing listening on 5432, 8080, 8081,
9000 or 15432, `docker ps` empty, one worktree.

- `eval "$(fnm env)" && fnm use 22.18.0`, then `node -v` must print `v22.18.0`,
  in **every** shell including a background job's. Several measurement scripts
  refuse other versions outright.
- `tools/agent/worktree.sh new f52-resource-envelope`.
- Bring up your own Compose PostgreSQL from that worktree; F50 and F51 used
  `127.0.0.1:15432` and it is free.
- **The calibration needs a Docker socket and a built `tide-api` image.** It
  does **not** need k3d, a cluster, the delivery test, or git history. If the
  image build is blocked, say so — a blocked step is my debt, not yours.
- Before handing back: `tools/agent/dispose.sh` from your worktree, plus the
  stray-process and `pgboss` client-address checks in `AGENTS.md`. One address
  is correct. Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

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

- **x86 production-like infrastructure.** One ARM64 laptop. CI builds and runs
  the delivery test natively on linux/amd64, which is the x86 coverage this
  project has; B1.4 wants a production-like environment and stays blocked on
  **B3.5**.
- **Whether two replicas at admission 2 beat one at admission 4.** Its own
  round, and possibly unnecessary — see the top of this brief.
- **Whether PostgreSQL's `max_connections` is adequate.** This round produces
  the number TIDE needs; what the server is configured to allow is PTSC's, and
  the point of writing it into `database-roles.md` is that they can be asked.
- **Memory under a third template**, which B4.10 has not delivered, or at the
  18-unit stress shape.
- **Whether the export queue's own drain costs anything.** F53.
