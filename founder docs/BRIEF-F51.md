# BRIEF F51 — give the drain knobs a deployment surface that actually reaches the pod

**Version 2.** v1 (`6037a0e`) returned `NO-GO` with seven blockers and one
advisory. **I checked every one on the source and every one holds.** Two review
rounds is this project's limit, so v2's corrections are inline and this version
ships.

The first blocker is the one that matters, and it is the exact failure this
round exists to prevent. `api-deployment.yaml` carries `checksum/api-secret` and
**no ConfigMap checksum** (`:17`), so a Helm upgrade can change all four values
while the running pod keeps its old environment indefinitely. The review's
read-only control renders two charts differing in `api.submitTimeoutMs` and gets
**identical Deployment hashes**. v1 would have reported `WIRED` on a fresh
install and shipped a knob that nobody can turn on an existing cluster — a
second instance of precisely the defect it was written to close.

The repository already knew. `delivery-test.sh:3283-3284` says in a comment,
*ConfigMap changes do not restart envFrom consumers by themselves*, and works
around it with a manual restart in the test harness rather than fixing the
chart. **A workaround in the harness is not a fix in the product**, and it hid
this for as long as it existed.

Delivery round: `deploy/` + `docker-compose.yml` + a guard. **No application
source changes.** Target model: **terra**. Advances **B1.5** and **B2.4**.

## Revision

This is **v2**, written against `6037a0e` on local `main`, which is v1's own
commit. `git rev-list --count origin/main..6037a0e` returns **6**; the commit
adding v2 makes it 7. Nothing else is in flight.

The last green CI is `cff0ffe` (run `33402382513`, all four jobs `success`).
**F50 has not been through CI**, so this round is the first to push the F50 merge
through the delivery path as well as its own change. Treat a red result as
possibly F50's and say which commit you believe it belongs to.

## The decisions, made, with the reasoning that produced them

The founder asked the CTO to decide these by best practice and project context.
They are decisions, not options for the round to revisit — but a round that
finds evidence against one should **stop and say so**, because that is cheaper
than a wrong number in a chart.

### Deployed value: `SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS = 0.5`

F50 measured this arm on the product path: inter-job gap `1,198 ms` → `7.7 ms`,
and it is the only tested arm that meets the gate. It costs `+89` idle fetches
per 60 seconds per pod — roughly 1.5 extra cheap queries a second against the
job table on an idle system — and no new connection, no new dependency and no
new failure mode.

**This deliberately overrides the schema fallback of `2`**, in the chart and in
Compose. That is the point of the round: the schema default is what the
application does when nobody has told it anything, and the deployment says what
we have decided. Both surfaces carry `0.5`. Do not "fix" them back to the
schema's number.

**The fragility must go in the `values.yaml` comment, and v1 stated it too
loosely.** The worker sleeps only when `(interval − duration) > 100`
(`worker.js:78`), and `duration` is `Date.now() - started` measured across the
**whole loop iteration** — the fetch, the callback and everything in it
(`worker.js:71`). So at a 500 ms interval the sleep returns when a **complete
iteration** drops below roughly 400 ms, not when "recalculation gets faster".
Write that condition, in those terms, where someone edits the value.

### Deployed values: `SUBMIT_QUEUE_NOTIFY = false`, `SUBMIT_QUEUE_BATCH_SIZE = 1`

Both get a surface so they are settable; neither is turned on.

Notify's *good* configuration was never tested on the product path — F50's
correction records why: the product carries no `notifyPollingIntervalSeconds`,
so the row labelled A4 ran with a thirty-second backstop and produced
completions of `30919, 32470, 32518, 32524, 32526, 60919 ms`. Notify also holds
a dedicated database connection and has documented fallback-to-polling paths
(PgBouncer transaction pooling, a dropped listener) that nothing here has
exercised. Buying a 440 ms improvement in the *first* job's wait — already
inside the gate — with an untested listener is a bad trade.

Batch 4 measured `4,464.553 ms` p95 against A2's `3,312.357 ms` at the same
admission. It loses on the number that matters.

### `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` stays at 2. It is **not** raised to 4.

F50 measured admission 4 passing the gate at `p95 1,660.581 ms` and admission 2
failing at `3,273.85 ms`. Raising the ceiling is therefore the remaining step
between here and B1.2's C3 cell. **This round does not take it**, for two
reasons — v1 gave three and the review was right that one of them overreached:

- **Nothing has measured memory.** F49 and F50 recorded CPU, database elapsed,
  pool waiters and latency, and **no RSS, heap, cgroup or peak-memory
  observation at all**. The ceiling governs how many `ICalcEngine` instances
  exist at once over a 101-binding six-month workbook, and
  `deploy/helm/tide/values.yaml:43` caps the API container at **512Mi**.
- **The failure modes are not symmetric.** Getting the poll wrong means "slower
  than we hoped". Getting the ceiling wrong means an **OOMKilled pod partway
  through a submit** — and the submission it was holding lands in exactly the
  hole **B2.8** describes and which is still open: `PROCESSING` committed before
  the enqueue, with the only reconciler running after boss start. A latency
  regression is visible and reversible; a stranded approval-path submission is
  neither.

**Two corrections to v1's rationale, because a decision propped up by a wrong
claim is fragile even when the decision is right.**

*Ceiling 2 is not "proven to fit".* The delivery test does not run F50's
five-wide C3 workload, so today's green delivery run is evidence about a smaller
workload and nothing more. Ceiling 2 is the **status quo**, which is a different
and weaker thing than proven, and that is the honest word for it.

*`database.ts:21-25` is about the database pool, not calculation concurrency.*
Its "Kubernetes schedules more replicas rather than bigger ones" explains why the
pool default is small. Citing it as a general architectural position on
calculation concurrency stretched it past what it says. Dropped.

**Say plainly in the report that this round therefore does not close B1.2's C3
cell.** With poll `0.5` and ceiling `2`, F50's own number is `3,273.85 ms`,
above the gate.

**F52's remit, fixed here so its thresholds are pre-committed rather than chosen
after a sample:** measure peak container memory under F50's C3 workload, and
compare **1 pod × admission 4** against **2 pods × admission 2** as well as
against a raised memory limit. B1.5 explicitly includes replica count, and a
round that only tests per-pod concurrency answers half the question. **Do not
take a convenience memory sample in F51**: without a pre-committed headroom gate,
choosing the threshold after seeing the number is the post-hoc threshold mistake
this project has already made once.

### `DATABASE_MAX_CONNECTIONS` gets a surface at its current default, 10

No value change. It is here because it is the omission that proved the guard is
needed.

## The chart must roll the pods — this is in scope now

`api-deployment.yaml` is **in scope**, for one change and its proof:

1. Add `checksum/api-config` to the pod template annotations beside the existing
   `checksum/api-secret` (`:17`), computed the same way.
2. Prove it: render the chart twice with different values for one of the four
   variables and show the **pod-template hash differs**. v1's failure is exactly
   that this hash did not move.
3. Prove it on a live cluster in the delivery test: capture every API pod's UID,
   `helm upgrade` with a changed value, and require **every old pod UID to be
   gone**. A pod name can be reused; a UID cannot.
4. **Adjust `upgrade_submit_timeout()` (`delivery-test.sh:3263`).** Its manual
   restart at `:3283-3290` exists only because the chart did not roll. With the
   checksum in place Helm rolls on its own and the manual restart becomes a
   second, unnecessary rollout. Remove it, keep the wait, and **say in the report
   that the comment explaining the workaround is now obsolete** — it is called
   from ten sites and every one must still pass.

Watched red: remove the checksum annotation, watch the render-comparison fixture
fail, restore.

## The guard — it must read wiring, not key names

v1 asked for a check that each schema key *appears* in a template. That passes
while the deployment is broken in at least five ways, all of which the review
enumerated and all of which are reachable:

- a key bound to the wrong `.Values` path;
- a key present only in a comment, or in the wrong YAML object;
- a ConfigMap or Secret the API container no longer mounts through `envFrom`;
- a Compose key under `web` instead of `api`;
- a `${VAR:-default}` carrying the wrong default.

**So render, then inspect.** Build the guard as:

- **Outer set from the schema.** Enumerate `apiEnvironmentSchema`'s keys
  (`packages/shared/src/index.ts`) — 22 today. This is the only list that
  defines what the application actually loads, and enumerating anything else
  tests that other thing.
- **An explicit key → Helm values-path mapping**, plus reasoned exclusions.
  Coverage and exclusions must be **exhaustive and disjoint** over the schema
  keys: every key in exactly one set, no key in both, no entry for a key that no
  longer exists.
- **Render Helm with a unique sentinel per mapping**, then assert each sentinel
  appears in the rendered ConfigMap or Secret **and** that
  `api-deployment.yaml`'s `envFrom` (`:39-42`) mounts the object it landed in. A
  sentinel per key is what turns "some key with this name is somewhere" into
  "this values path reaches this container".
- **Resolve Compose with `docker compose config --format json`** and inspect
  `services.api.environment` — the resolved object, not the file text, so
  `${VAR:-default}` is evaluated and a key under the wrong service cannot pass.
  Compose and the chart legitimately differ (Compose has no Secret; some values
  are demo-local), so its exclusion list differs; each entry still carries a
  reason.

**Fixtures, and they must not touch out-of-scope source.** v1 said "add a schema
key, watch it go red, remove it", which reads as temporarily editing
`packages/shared/src/index.ts` — package source this round may not change. Give
the guard **overridable fixture paths** for the schema, chart directory and
Compose file, and put five negatives behind them, each **watched red and
restored**:

| Fixture | Must fail because |
|---|---|
| missing key | a schema key is in neither surface nor the exclusions |
| stale exclusion | a key is excluded *and* wired |
| wrong values path | the sentinel never appears in the rendered output |
| missing `envFrom` | the rendered Deployment does not mount the object holding the sentinel |
| wrong Compose service | the key resolves under `web`, not `api` |

**Wire it the way every other guard here is wired**: a root `package.json`
script beside `brief-check`, its fixtures behind a `:test` script the way
`brief-check:test` runs them, and one step in the **`validate` job** of
`.github/workflows/ci.yml` (neighbouring steps at `:88-103`). **There is no
`pnpm validate` script** — `validate` is a CI job name — so do not invent one and
do not write "wire it into `pnpm validate`" anywhere. v1 said both things in two
different sections; that contradiction is fixed here.

## The delivery leg must prove the process read the value

v1 rejected "a ConfigMap key proves nothing" and then substituted another
environment-level proxy: S5's selector walk runs a child process and prints
`process.env`, which proves the **container received** the variables and nothing
about whether the application parsed them or handed them to pg-boss.

Two legs, both required:

1. **Parse, in the image.** Execute the shipped `loadEnvironment()`
   (`apps/api/src/config.ts:3`, the same function `main.ts:11` calls) inside a
   running API container and print the four parsed values. This proves the zod
   schema accepted what the ConfigMap supplied — including that `'false'` parses
   as `false`, which is the trap F50 already had to defend against.
2. **A queued-path timing witness.** Drive one queued submit through the ingress
   and show the configured poll changed worker behaviour — a dispatch interval
   consistent with `0.5 s` rather than the `~1,164 ms` a 2-second poll produces.
   This is the only leg that proves the value reached the worker rather than the
   process.

Watched red for leg 1: change a chart value, leave the assertion, watch it fail,
restore. State plainly in the report if leg 2 cannot be made reliable through the
ingress — **an honestly missing leg is a better outcome than a proxy dressed as
proof**, and say which of the two claims the round is actually making.

## If the F45 Q2 guard turns red

**v1's premise here was simply wrong and the narrative built on it is deleted.**
I wrote that the guard samples every two seconds and that a red would therefore
be calibration. It samples every **50 ms**: `F45_Q1_POLL_DELAY_MS=50`
(`delivery-test.sh:69`), consumed by `f45_q1_sleep` (`:316-317`), which the Q2
sample loop calls at `:568` and `:660`. The two-second cadence belongs to older
F35/F36 follow-up polling. The guard also applies its ceilings explicitly per
case, so this round's values do not disturb that part.

So there is no basis for pre-classifying a red as harmless. If F45 Q2 fails:

- **Diagnose from the failed assertion and the receipts before classifying it.**
  It may be a real limiter, rollout or observation regression — the rollout path
  is one this round is deliberately changing.
- **Do not weaken the guard, widen a window, or slow the poll to make it pass.**
- Report `F51_VERDICT=DELIVERY_FAILED` with `F51_F45_Q2_DETAIL` filled in. A
  measured failure reported precisely is a good round.

## Verdict — exhaustive, first matching row

```
F51_VERDICT=GUARD_FAILED | ROLLOUT_UNPROVEN | DELIVERY_FAILED | WIRED | INCONCLUSIVE
```

| Verdict | When |
|---|---|
| `GUARD_FAILED` | The completeness guard is red on the real tree, or any of its five negatives could not be watched red |
| `ROLLOUT_UNPROVEN` | The guard passed but the pod-template hash did not move on a value change, or a live upgrade left any old API pod UID present |
| `DELIVERY_FAILED` | Guard and rollout proven, but `deploy/delivery-test.sh` is red — including a red F45 Q2, with `F51_F45_Q2_DETAIL` filled in |
| `WIRED` | All of: guard green with **five** negatives watched red; pod-template hash moves; every old pod UID replaced on a live upgrade; delivery-test green; parse leg green **and** its control watched red; and the four values read back from a running container |
| `INCONCLUSIVE` | Anything else — name the step you could not produce |

`WIRED` requires every negative control, not merely the positive results. A
green positive with an unwatched control is the shape this project has been
burned by most often.

## Report

`founder docs/REPORT-F51.md`, machine-readable block first. Any field whose step
was not reached is `NOT_RUN`; never leave one implying a result that was never
produced.

```
F51_VERDICT=GUARD_FAILED|ROLLOUT_UNPROVEN|DELIVERY_FAILED|WIRED|INCONCLUSIVE
F51_SCHEMA_KEYS=<n enumerated>
F51_MAPPED=<n>
F51_EXCLUDED_CHART=<key:reason, one per exclusion>
F51_EXCLUDED_COMPOSE=<key:reason, one per exclusion>
F51_SETS_EXHAUSTIVE_DISJOINT=YES|NO
F51_GUARD_MISSING_KEY_RED=YES|NO
F51_GUARD_STALE_EXCLUSION_RED=YES|NO
F51_GUARD_WRONG_PATH_RED=YES|NO
F51_GUARD_MISSING_ENVFROM_RED=YES|NO
F51_GUARD_WRONG_COMPOSE_SERVICE_RED=YES|NO
F51_GUARD_IN_CI=YES|NO
F51_POD_TEMPLATE_HASH_MOVES=YES|NO|NOT_RUN
F51_OLD_POD_UIDS_REPLACED=YES|NO|NOT_RUN
F51_UPGRADE_HELPER_ADJUSTED=YES|NO
F51_PARSED_IN_CONTAINER=<the four keys and their parsed values>|NOT_RUN
F51_PARSE_CONTROL_RED=YES|NO|NOT_RUN
F51_WORKER_TIMING_WITNESS=<observed dispatch interval>|NOT_ATTEMPTED|UNRELIABLE
F51_DELIVERY_TEST=PASS|FAIL|NOT_RUN
F51_F45_Q2_GUARD=PASS|FAIL|NOT_RUN
F51_F45_Q2_DETAIL=<failing assertion, observed timings, and your diagnosis>|NONE
F51_DEPLOYED_POLL_SECONDS=0.5
F51_DEPLOYED_NOTIFY=false
F51_DEPLOYED_BATCH_SIZE=1
F51_DEPLOYED_ADMISSION=2
F51_APP_SOURCE_UNCHANGED=YES|NO
F51_DEPLOYED_BEHAVIOUR_CHANGED=YES
F51_SUITE=PASS|FAIL
```

**`F51_APP_SOURCE_UNCHANGED` and `F51_DEPLOYED_BEHAVIOUR_CHANGED` are two
different facts and v1 conflated them.** The first is `YES` only when
`git diff main...HEAD -- apps packages` is empty; if not, name every file and
why. The second is **always `YES`** — deploying `0.5` instead of the schema's
`2` changes queue timing and idle database traffic on every pod. Saying "no
behaviour changes" while shipping a new poll interval is the kind of headline
that makes a reviewer stop trusting the rest.

`F51_SUITE` is exactly `pnpm lint && pnpm typecheck && pnpm -F api test`.

Then, in prose: both exclusion lists with their reasons; all five guard
negatives and the rollout and parse controls; the values read out of a running
container; the delivery-test outcome with the F45 Q2 diagnosis if it went red;
and **what you could not do**.

## Scope

**In:** `deploy/helm/tide/values.yaml`, `deploy/helm/tide/templates/configmap.yaml`,
`deploy/helm/tide/templates/api-deployment.yaml` (the ConfigMap checksum only),
`docker-compose.yml`, `deploy/delivery-test.sh`, the new guard with its fixtures
and its root scripts, `package.json`, `.github/workflows/ci.yml`, and
`founder docs/REPORT-F51.md`.

**Out, and a defect found in any of these is reported, not fixed:** everything
under `apps/` and `packages/` — **this round changes no application source**,
including for a fixture; `packages/db/`, `apps/api/src/data/`,
`packages/calc-engine/`, the submission state machine, `audit_log`.

**Explicitly not done here:** raising `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` or
the memory limit; adding `notifyPollingIntervalSeconds`; any memory measurement;
anything that changes what a submit does.

**Do not loosen the gate.** `p95 < 2,000 ms` and `max < 3,000 ms` predate this
round.

## Machine

Free, and I checked rather than assumed: nothing listening on 5432, 8080, 8081,
9000 or 15432, `docker ps` empty, one worktree.

- `eval "$(fnm env)" && fnm use 22.18.0`, then `node -v` must print `v22.18.0`,
  in **every** shell including a background job's.
- `tools/agent/worktree.sh new f51-deployment-surface`.
- **This round runs `deploy/delivery-test.sh`**, which needs a Docker socket and
  builds images; it brings up its own k3d cluster and registry and disposes of
  them. It also needs `helm` for the render fixtures and `docker compose config`
  for the Compose leg. `demo-up.sh` and the delivery test both bind 8080 and
  cannot both run; the delivery test can be moved to another ingress port
  (18080 has been used).
- **If you run the delivery test more than once, check `k3d cluster list` and
  `k3d registry list` by hand before handing back.** `CLUSTER_WAS_PRESENT`
  cannot tell the founder's cluster from your own first run, so a second run
  marks the first one's cluster pre-existing and skips it. F47 leaked
  `tide-local` and `k3d-tide-registry` exactly that way. Say in the report what
  you found and whether it was yours.
- Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.
- Before handing back: `tools/agent/dispose.sh` from your worktree, plus the
  stray-process and `pgboss` client-address checks in `AGENTS.md`.

## Rulings, not stalls

For ordinary ambiguity, decide and record it in the session report:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

Stop, and do not rule, for anything on **Ask first**, for a danger zone, for a
brief that contradicts itself or `AGENTS.md`, and for **any evidence that one of
the four decided values is wrong** — a wrong number in a chart outlives the round
that wrote it.

## Ask first

- Changing any deployed value other than the four decided above.
- Raising `SUBMIT_MAX_CONCURRENT_RECALCULATIONS`, or the pod's memory limit.
- Any change to `apps/` or `packages/` source, fixtures included.
- Any new dependency.

## What this round cannot answer

- **Whether the pilot gate is met.** With ceiling 2 it is not: F50 measured
  `3,273.85 ms`. That needs F52's memory and replica evidence, then a ceiling
  raise.
- **Memory at any ceiling**, and whether 512Mi is the right limit.
- **x86 production-like infrastructure.** CI builds and runs the delivery test
  natively on linux/amd64, which is the x86 coverage this project has; B1.4
  wants a production-like environment and stays blocked on **B3.5**.
- **More than one replica** — F52's comparison, not this round's.
- Notify's behaviour across a rolling upgrade, or the export queue's drain.

## Changed from v1

All seven blockers and the advisory were checked on the source and all hold.

1. **The chart never rolled the pods.** `api-deployment.yaml` had
   `checksum/api-secret` and no ConfigMap checksum, so an upgrade could change
   all four values while the running pod kept its old environment — and
   `delivery-test.sh:3283-3284` already said so in a comment and worked around
   it. The template is now in scope for that one annotation, with a render
   fixture, a live pod-UID replacement proof, and the now-redundant manual
   restart removed from `upgrade_submit_timeout()`.
2. **The guard measured names, not wiring.** It now renders Helm with a unique
   sentinel per key→values-path mapping, checks the rendered ConfigMap/Secret
   *and* the Deployment's `envFrom`, and resolves Compose with
   `docker compose config --format json` against `services.api.environment`.
   Coverage and exclusions must be exhaustive and disjoint. Five negatives, not
   two.
3. **Fixtures no longer mutate out-of-scope source.** v1's "add a schema key"
   instruction implied editing `packages/shared/src/index.ts`. The guard now
   takes overridable fixture paths.
4. **The delivery leg was another proxy.** Pod environment proves the container
   received the values, not that the application parsed them. Added a leg that
   runs the shipped `loadEnvironment()` inside the image, and a queued-path
   timing witness for the only claim that reaches the worker.
5. **The F45 two-second narrative was false and is deleted.** Q2 samples every
   50 ms (`F45_Q1_POLL_DELAY_MS=50`, `delivery-test.sh:69`, used at `:568` and
   `:660`). A red must be diagnosed from receipts, never pre-classified as
   calibration.
6. **Three self-contradictions fixed.** "No product behaviour changes" beside a
   new deployed poll; "Compose defaults match the schema" beside a decided `0.5`;
   and forbidding `pnpm validate` in one section while requiring it in another.
   The report now separates source identity from deployment behaviour.
7. **The verdict is ordered and exhaustive**, with `ROLLOUT_UNPROVEN` added,
   `NOT_RUN` available on every field whose step may not be reached, all
   negative controls mandatory for `WIRED`, and the suite command spelled out.
8. **Two supporting claims for the admission decision were dropped** (advisory).
   Ceiling 2 is the status quo, not "proven" — the delivery test does not run
   C3's workload. And `database.ts:21-25` explains the database pool default,
   not calculation concurrency. F52's remit now pre-commits the replica
   comparison, and F51 deliberately takes **no** memory sample rather than
   inviting a post-hoc threshold.
