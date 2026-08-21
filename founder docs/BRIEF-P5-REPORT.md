# P5 measurement report — the failing thing was measured, not tuned

Date: 2026-08-21
Base: `22054ef`
Branch: `feature/p5-measure`
Scope: Part A diagnostics, Part B recalculation, Part C F7/F8 measurement. No
runtime threshold or danger-zone data code was changed.

## Part A — failure diagnostics

`deploy/delivery-test.sh` now captures the following from the disposable
cluster before restore/cleanup. Every Kubernetes request has a 15–20 second
`--request-timeout`; the PostgreSQL diagnostic session has a 15-second
`statement_timeout`.

- `kubectl top pod --all-namespaces --containers` and `kubectl top node` when
  metrics-server answers.
- Per-node allocatable CPU/memory and the effective sum of pod CPU/memory
  requests, including init-container scheduling semantics.
- PostgreSQL sessions older than three seconds with state, wait-event fields,
  query start, elapsed time, and normalized query text.
- Blocked locks joined to blocked and blocker activity, including both query
  texts.
- API database-pool connections against the configured max of 10, separately
  from the pg-boss pool, plus owner and total client counts.
- API and PostgreSQL pod restart counts, current/last termination reasons, and
  an explicit `oomKilled` flag.

### Watched-red capture

Command conditions: `TIDE_INGRESS_PORT=18080`,
`TIDE_WORKBOOK_STORAGE_DRIVER=filesystem`, one disposable k3d cluster. The
filesystem store is deliberately incompatible with the read-only API runtime,
so the delivery leg fails at the demo submit. The exact trigger and exit were:

```text
[delivery-test] demo submit returned HTTP 500
{"error":{"code":"INTERNAL_ERROR","messageKey":"api.error.internal","params":{}}}[delivery-test] FAILED at line 3153: return 1
delivery_exit=1
```

The final diagnostic excerpt was:

```text
--- metrics-server pod usage ---
NAMESPACE       POD                                         NAME                     CPU(cores)   MEMORY(bytes)
ingress-nginx   ingress-nginx-controller-5c7768d769-phvhw   controller               38m          115Mi
kube-system     coredns-5c5cd8fc79-slx29                    coredns                  3m           15Mi
kube-system     local-path-provisioner-646d4d78cb-l96m4     local-path-provisioner   1m           10Mi
kube-system     metrics-server-564cb4ff68-gw4qx             metrics-server           38m          20Mi
tide-delivery   keycloak-969fcf5df-jfncc                    keycloak                 9m           323Mi
tide-delivery   minio-6c5cf654cb-s8jz2                      minio                    4m           87Mi
tide-delivery   postgresql-75fcb54dd-pnqjb                  postgres                 13m          46Mi
NAME                      CPU(cores)   CPU(%)   MEMORY(bytes)   MEMORY(%)
k3d-tide-local-agent-0    337m         3%       590Mi           7%
k3d-tide-local-server-0   147m         1%       1026Mi          12%
--- node allocatable versus pod CPU/memory requests ---
node=k3d-tide-local-agent-0 cpu_allocatable=10000m cpu_requests=450m memory_allocatable=7.8Gi memory_requests=422.0Mi
node=k3d-tide-local-server-0 cpu_allocatable=10000m cpu_requests=200m memory_allocatable=7.8Gi memory_requests=640.0Mi
--- PostgreSQL sessions running longer than 3 seconds ---
 pid | usename | application_name | client_addr | state | wait_event_type | wait_event | query_start | elapsed | query_text
-----+---------+------------------+-------------+-------+-----------------+------------+-------------+---------+------------
(0 rows)

--- PostgreSQL blocked sessions and blockers ---
 blocked_pid | blocked_state | blocked_wait_event_type | blocked_wait_event | blocked_query_start | blocked_query | locktype | blocked_mode | relation | blocker_pid | blocker_state | blocker_query_start | blocker_query
-------------+---------------+-------------------------+--------------------+---------------------+---------------+----------+--------------+----------+-------------+---------------+---------------------+---------------
(0 rows)

--- PostgreSQL connection count against the API pool max of 10 (pg-boss is separate) ---
 configured_pool_max | api_database_pool_connections | pgboss_pool_connections | runtime_user_connections | owner_connections | all_client_connections
---------------------+-------------------------------+-------------------------+--------------------------+-------------------+------------------------
                  10 |                             4 |                       8 |                       12 |                 3 |                     15
(1 row)

--- api pod restart and OOM status (app.kubernetes.io/instance=tide-delivery,app.kubernetes.io/component=api) ---
api pod=tide-delivery-tide-api-5d4ddc6f4d-klgkw container=api restartCount=0 oomKilled=false currentReason=running lastReason=none
--- postgres pod restart and OOM status (app.kubernetes.io/name=tide-delivery-postgresql) ---
postgres pod=postgresql-75fcb54dd-pnqjb container=postgres restartCount=0 oomKilled=false currentReason=running lastReason=none
```

The deliberately failed leg therefore produced a useful negative result too:
no long-running PostgreSQL session and no blocked lock existed at capture time;
the API database pool had 4 active connections out of its max 10, while the
separate pg-boss pool had 8.

## Part B — recalculation and binding resolution

Machine conditions for both runs: arm64 Mac, 10 physical/logical CPUs, Docker
Server 29.6.2/aarch64; a disposable Compose stack with PostgreSQL, Keycloak,
MinIO, and one API container. The target was the seeded March
`CASHFLOW_DEMO` / `UNIT_B` submission. The harness called the existing private
`recalculateSubmission` body inside a transaction with zero writes. The
comment was supplied so the measurement did not stop at the minimum-cash
business guard. The target remained `DRAFT` before every run.

Unconstrained API container, 12 runs:

```text
2365.101, 2354.485, 2349.818, 2347.925, 2352.405, 2343.929,
2380.090, 2356.621, 3150.355, 2482.604, 2341.429, 2337.024 ms
p50 2353.445 ms; slowest 3150.355 ms; warm p50 2352.405 ms
```

Constrained API container (`docker update --cpus 2`), with the same Compose
neighbours and no extra application process, 12 runs:

```text
2411.416, 2386.094, 2366.398, 4328.248, 2596.654, 2343.365,
2361.121, 2349.071, 2343.832, 2359.468, 2332.461, 2336.775 ms
p50 2360.294 ms; slowest 4328.248 ms; warm p50 2359.468 ms
```

`resolveBindings` was observed on all 12 runs as one SQL statement: one
`WITH RECURSIVE` statement, 101 input bindings, 115 returned rows. The first
observed SQL duration was 1672.491 ms unconstrained and 1712.366 ms under the
two-CPU cap. The harness records the real returned row count through a Kysely
executor wrapper; it does not rewrite the repository query.

## Part C — F7 and F8

### F7 — submit worker

The application calls `boss.work(name, handler)` with no options. pg-boss
12.27.0 therefore applied these defaults:

```text
batchSize=1
localConcurrency=1
pollingInterval=2s
notifyPollingInterval=30s (backstop)
includeMetadata=false
priority=true
orderByCreatedOn=true
```

The 18-job measurement used one API replica, the API container capped at two
CPUs, the configured recalculation ceiling of 2, and PostgreSQL/Keycloak/MinIO
running alongside. The send-only harness submitted all 18 jobs to the
already-running API worker; it did not register a second worker. All 18 jobs
settled `completed`, and all 18 submission rows ended `SUBMITTED`.

```text
send client duration:       10.729 ms
handler duration p50:       2033.5 ms
handler duration slowest:   2619 ms
created-to-completed p50:   20484.5 ms
created-to-completed max:   36975 ms
makespan:                   36975 ms
throughput:                 18 / 36.975 = 0.487 jobs/s
```

The default worker fetched one job and the application handler processed its
batch sequentially; the limiter ceiling of 2 did not create a second worker.

### F8 — progress query

Conditions: same two-CPU API container and Compose neighbours, parent-approver
scope, fixed `now=2026-08-20`, eight runs per size. The harness used the real
`PostgresProgressRepository` and disposable rows only for the scale case.

```text
demo: 10 rows, 11 SQL statements (1 progress SELECT + 10 calendar SELECTs)
runs: 8.671, 3.383, 3.544, 3.274, 3.807, 2.901, 2.937, 2.839 ms
p50 3.329 ms; slowest 8.671 ms

18 units x 2 templates + 2 consolidated rows: 38 rows, 39 SQL statements
runs: 13.079, 11.428, 10.152, 10.025, 9.256, 9.092, 9.695, 8.773 ms
p50 9.860 ms; slowest 13.079 ms
```

Every working-day calculation returned one row and was awaited sequentially,
so the 39-statement count is directly visible rather than inferred from a
timing model.

## Verification and boundaries

- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm -F api test`: exit 0, 47 files, 255 tests, 290.05 s. The host emitted
  the expected Node 24.15.0 versus pinned Node 22.18.0 engine warning; the
  measurement and delivery runtime used Node 22.18.0 in containers.
- `TIDE_INGRESS_PORT=18080 bash deploy/delivery-test.sh`: exit 0, 359 s.
  The local run passed the queued failure, queued valid submit, idempotent
  replay, XLSX, and PDF legs. It did not reproduce CI run 32439855738.
- `bash -n deploy/delivery-test.sh` and `node --check tools/p5-measure.mjs`:
  exit 0.
- No CI run was triggered, no remote state was changed, and nothing was pushed.
- The recalc target was the seeded March row with the same `CASHFLOW_DEMO`
  form shape as the delivery forced-queue row; the ephemeral
  `DELIVERY_CYCLE_0` row was not preserved after the delivery teardown, so an
  exact CI-runner measurement remains open.
- No `statement_timeout`, pool max, retry limit, reconciler timing, poll budget,
  Helm resource request, API data-layer file, migration, dependency, or UAT
  file was changed. The export reconciler remains startup-only.

The numbers say the local failure is not explained by CPU alone: recalculation stayed around 2.35 seconds at both uncapped and two-CPU conditions, `resolveBindings` is one expensive statement rather than 39 statements, and the watched failure had neither a long-running nor blocked PostgreSQL session; the next change I recommend is to collect this same instrument on the failing CI leg and correlate the 30-second timeout with pool occupancy, wait events, and node-level contention before changing any threshold, while separately scheduling a later design decision for explicit pg-boss concurrency and a batched progress-calendar query rather than patching either in P5.
