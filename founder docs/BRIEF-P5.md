# Brief P5 — measure the thing that is failing, do not tune it

One round, one worktree, one branch. **This round produces numbers and an
instrument. It does not produce a fix.**

Three register items are open with the label *chưa đo* — F21, F7, F8 — and every
argument about them so far has been an extrapolation. The delivery gate has not
been green since S3, and the last failure was blamed on "runner pressure" by me
without a single measurement. That is the thing to correct.

---

## Revision and machine state

Branch from `22054ef`. The commit adding this brief will be the next one on
`main`.

`origin/main` is `fad5677`. **CI is red**: `validate`, `Gate 1 fixture and
browser parity` and `images` are green; `Kubernetes delivery path` fails on the
forced-queue leg. That failure is this round's subject — **but you are not here
to make it pass.**

Measured here today: `pnpm lint`, `pnpm typecheck` clean, `pnpm -F api test`
255, `pnpm -F web test` 116, and a local `deploy/delivery-test.sh` on
`TIDE_INGRESS_PORT=18080` exits 0. The failure reproduces on CI and **not** on
this machine, which is itself a fact worth reporting rather than working around.

Ports 8080, 8081, 5432, 9000 are free; nothing of ours is running. Docker is up.
Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

---

## What happened, exactly

From CI run 32439855738, and every layer behaved as designed:

```
02:50:01  submit_enqueued  jobId=e03d3877
02:50:31  submit_failed  57014 canceling statement due to statement timeout
02:51:03  submit_failed  57014        (retry 1)
02:51:33  submit_failed  57014        (retry 2, exhausted → job failed)
02:51:51  submit_reconcile_handoff_pending  handoffAgeMs=109659 < 120000
02:52:51  submit_reconciled_worker_lost → DRAFT / WORKER_LOST
```

The stack traces put the timeout in `PostgresBindingRepository.resolveBindings`
→ `BindingService.materialise` → `SubmissionCommitService.recalculateSubmission`.
`57014` is the pool's server-side `statement_timeout`, **30,000 ms**, set at
`packages/db/src/database.ts` in `createDatabase` (`max: 10` connections).

The detail worth your attention: **read-only `GET /submissions/:id` requests
were timing out at the same 30 seconds**, through the same `resolveBindings`.
A read on a small seeded database does not take 30 seconds unless something is
starved or blocked. The same form submits in under a second on a laptop.

I have two data points — the previous run passed this leg, this one did not — so
I have a hunch and no rate. **Do not inherit my hunch.**

---

## Part A — make the next failure diagnosable

Today when a leg fails we get application logs and nothing about the machine.
Extend the failure path of `deploy/delivery-test.sh` — the diagnostics G2 added,
which already run before the restore — to also capture, from inside the cluster:

- `kubectl top pod` / `kubectl top node` if metrics-server answers, and node
  allocatable vs requests either way;
- `pg_stat_activity` — state, `wait_event_type`, `wait_event`, `query_start`,
  and the query text of anything running longer than a few seconds;
- `pg_locks` joined to `pg_stat_activity` for anything blocked, because a
  30-second SELECT is either starved or waiting on a lock and those need
  different answers;
- the count of connections against the pool's `max: 10`;
- container restart counts and any OOMKilled status on the API and postgres
  pods.

**This is the deliverable that outlives the round.** Write it so it runs on any
failing leg, not only this one, and give every command a timeout — a diagnostic
that hangs turns a red into a mystery.

## Part B — measure the recalculation

On this machine, and honestly:

1. Time `recalculateSubmission` for the demo `CASHFLOW_DEMO` submission — the
   same one the forced-queue leg uses — and report p50 and the slowest of at
   least ten runs.
2. Do it again with the API constrained to something like the CI runner (two
   cores, and the same cluster with postgres, keycloak and minio alongside).
   `docker` CPU limits or a k3d cluster with limits are both acceptable; **say
   which you used**, because a measurement without its conditions is an opinion.
3. Report where the time goes inside `resolveBindings` — the query, the number
   of rows, and whether it is one statement or many.

## Part C — measure the two extrapolations

- **F7**: the submit worker's throughput. Note before you start that we pass
  **no options at all** to `boss.work` — all three call sites are
  `boss.work(name, handler)` (`submit-queue.service.ts:203`,
  `export/queue.service.ts:184,185`) — so any `batchSize`/concurrency figure is
  a **pg-boss default**, not something we configured. Report the defaults this
  version actually applies, then measure what happens when eighteen submits
  arrive together against one replica with the recalc ceiling of 2.
- **F8**: the progress query. `progress.repository.ts:88-92` runs
  `calculateWorkingDaysRemaining` **once per row inside a `for` loop**, awaited
  sequentially, so 38 rows is 39 sequential round trips. Measure it at the demo
  size and at eighteen units × two templates. **Measure only — the fix lives in
  `apps/api/src/data/`, a danger zone, and is not in scope.**

---

## What you must not do

- **Do not change `statement_timeout`, the pool `max`, `retryLimit`, the
  reconciler interval or grace, or any poll budget.** These are pre-committed
  thresholds. If a number is wrong, the report says so with the measurement
  beside it; changing one to turn a gate green is the one thing this project
  never does.
- **Do not "fix" the forced-queue leg.** If your measurements show the leg is
  simply too tight for the runner, say that and propose the change — do not make
  it.
- Do not touch `apps/api/src/data/`, `packages/db/`, or the calc engine.

---

## Acceptance

- The diagnostics addition runs on a deliberately failed leg. **Break one on
  purpose, watch the capture, and paste what it produced** — a diagnostic nobody
  has watched fire is not a diagnostic.
- Every number in the report carries its conditions: machine, cores, what else
  was running, how many runs, and the spread — not just an average.
- `pnpm lint`, `pnpm typecheck`, `pnpm -F api test` stay green, and the delivery
  test still passes locally on `TIDE_INGRESS_PORT=18080`.

The report ends with one paragraph: **what the numbers say, and what you would
change** — as a recommendation, not a patch.

---

## Ask first

Any threshold change · anything in `apps/api/src/data/` or `packages/db/` · a
new dependency · a change to the Helm chart's resource requests.

## Reporting

Numbers with conditions, the diagnostics output, and **what you could not
measure**. Commit on your own branch; do not commit to `main`, do not merge, do
not push. Before handing back: `tools/agent/dispose.sh`, and check for a stray
dev server with
`ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep`.
