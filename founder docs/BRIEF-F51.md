# BRIEF F51 — give the drain knobs a deployment surface, and stop losing the next one

**Version 1.** F50 found the configuration that makes the queued submit path
meet the gate. None of it can be switched on: the three new variables reach no
ConfigMap, no `values.yaml` and no Compose file. Neither does F49's
`DATABASE_MAX_CONNECTIONS`, shipped one round earlier and forgotten in exactly
the same way — a two-line omission beside a variable that *was* wired, which
nobody caught until a review read the chart.

So this round does two things, and the second matters more than the first: it
wires the four variables, and it adds a guard that **enumerates from the
environment schema** so the next knob cannot be forgotten silently.

Delivery round, `deploy/` + `docker-compose.yml` + a guard. **No product
behaviour changes and nothing is measured.** Target model: **terra**.
Advances **B1.5** and **B2.4**.

## Revision

This is **v1**, written against `b678dd1` on local `main`, which is F50's merge.
`git rev-list --count origin/main..b678dd1` returns **5**; the commit adding
this brief makes it 6. Nothing else is in flight.

The last green CI is `cff0ffe` (run `33402382513`, all four jobs `success`).
**F50 has not been through CI**, so this round is the first to push the F50
merge through the delivery path as well as its own change. Treat a red result as
possibly F50's and say which commit you believe it belongs to.

## The decisions, made, with the reasoning that produced them

The founder asked the CTO to decide these by best practice and project context.
They are decisions, not options for the round to revisit — but a round that
finds evidence against one should **stop and say so**, because that is cheaper
than a wrong default in a chart.

### Deployed value: `SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS = 0.5`

F50 measured this arm on the product path: inter-job gap `1,198 ms` → `7.7 ms`,
and it is the only tested arm that meets the gate. It costs `+89` idle fetches
per 60 seconds per pod — roughly 1.5 extra cheap queries a second against the
job table on an idle system — and no new connection, no new dependency and no
new failure mode.

**Its limit is worth writing down where someone will find it.** The sleep
disappears because the interval is smaller than the handler duration:
`worker.js:78` skips the delay when `(interval − duration) > 100` is false, and
the handler takes `835.905 ms`. **If recalculation gets faster, the sleep comes
back.** B2 already made one call twenty times faster this quarter, so this is a
live possibility rather than a hypothetical. Put that sentence in the values
comment, not only in the report — a knob whose correctness depends on the
system being slow needs to say so at the place someone edits it.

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

This is the decision most likely to surprise, so here is the whole of it.

F50 measured admission 4 passing the gate at `p95 1,660.581 ms` and admission 2
failing at `3,273.85 ms`. Raising the ceiling is therefore the remaining step
between here and B1.2's C3 cell. **This round does not take it**, for three
reasons that compound:

- **Nothing has measured memory.** F49 and F50 recorded CPU, database elapsed,
  pool waiters and latency, and **no memory at all**. The ceiling governs how
  many `ICalcEngine` instances exist at once over a 101-binding six-month
  workbook, and `deploy/helm/tide/values.yaml:43` sets the API pod's memory
  limit to **512Mi**. Ceiling 2 is proven to fit inside it because the delivery
  test runs there today; ceiling 4 is not proven at all.
- **The failure modes are not symmetric.** Getting the poll wrong means "slower
  than we hoped". Getting the ceiling wrong means an **OOMKilled pod partway
  through a submit** — and the submission it was holding lands in exactly the
  hole **B2.8** describes and which is still open: `PROCESSING` committed before
  the enqueue, with the only reconciler running after boss start. A latency
  regression is visible and reversible; a stranded approval-path submission is
  neither.
- **The repo already records a position on this axis.** `database.ts:22-25`:
  *Kubernetes schedules more replicas rather than bigger ones.* Raising per-pod
  concurrency is the other direction, and it should be taken on evidence rather
  than because it was the fastest row in a table.

**Say plainly in the report that this round therefore does not close B1.2's C3
cell.** With poll `0.5` and ceiling `2`, F50's own number is `3,273.85 ms`,
above the gate. F51 makes the knob real; **F52 measures memory at ceilings 2 and
4 in a real pod and then raises it, or asks for a bigger pod, on evidence.**
Writing "faster" into a chart without that is how a chart acquires a number
nobody can defend.

### `DATABASE_MAX_CONNECTIONS` gets a surface at its current default, 10

No value change. It is here because it is the omission that proved the guard is
needed.

## The guard, which is the actual deliverable

Three lines in a ConfigMap are not worth a round. **A guard that makes the next
omission impossible is.**

Build a check that **enumerates the keys of `apiEnvironmentSchema`**
(`packages/shared/src/index.ts`) — 22 of them today — and requires each one to
be either:

- present in `deploy/helm/tide/templates/configmap.yaml`, or
- present in `deploy/helm/tide/templates/secret.yaml`, or
- **named in an explicit exclusion list with a written reason**.

This is the shape `AGENTS.md` already uses for application-role grant
completeness, and it is the shape that would have caught F49: **a guard that
reads a hand-written list tests the list.** Enumerate from the schema, which is
the thing that actually defines what the application reads.

Do the same for `docker-compose.yml`'s `api` service. Compose and the chart
legitimately differ — Compose has no Secret, and some values are demo-local —
so the exclusion lists differ; each entry still carries a reason.

**Ship it with a negative fixture that has been watched to fail.** Add a
schema key without wiring it, watch the guard go red naming that key, remove it,
and record the watched red in the report. Then do the reverse once: put a key in
the exclusion list that *is* wired, and check the guard tells you the exclusion
is stale — an exclusion list nobody prunes becomes a second place to forget
things.

**Wire it the way every other guard here is wired**, so it runs on a laptop and
in CI: a root `package.json` script beside `brief-check`, its watched-red
fixtures behind a `:test` script the way `brief-check:test` runs them, and one
step in the `validate` job of `.github/workflows/ci.yml` (the neighbouring steps
are at `:88-103`). There is no `pnpm validate` script — `validate` is the CI job
name — so do not invent one. **B2.7's lesson applies:** if the only way to run
it is a script with a `main()`, it is not a guard.

## The delivery test must prove the value reaches the pod

A ConfigMap key is not evidence that a process read it. Add a leg to
`deploy/delivery-test.sh` that **enumerates the API pod's environment from the
running pod** — the selector walk that S5's credential guard already uses is the
precedent — and asserts the four variables are present with the chart's values.

`AGENTS.md` states the rule this closes: *adding a path — a format, an endpoint,
a file read from the image — means adding its proof here*. Four rounds have
shipped green and undeployable by skipping it.

Watched red: change one chart value without changing the assertion, watch the
leg fail, restore.

## What may break, and it is a guard's calibration, not a regression

`deploy/delivery-test.sh` carries the **F45 Q2** concurrency guard, which
observes submissions passing through `PROCESSING` and samples for admissions.
It applies its own ceiling per case (`ceiling-two`, `ceiling-one`), so raising a
chart default would not have disturbed it — and this round raises none.

**But the poll change shortens every `PROCESSING` window by roughly 1.2 seconds
per queued job**, and F45 exists precisely because B2 once made the product
faster than that guard's two-second sampling and the guard went red while
nothing was wrong. If it goes red again:

- **Report it as a guard-calibration finding, with the receipts.**
- **Do not weaken the guard, widen a window, or slow the poll to make it pass.**
- Say which assertion failed and what the observed timings were, and stop there.
  Rebuilding the guard around the new cadence is its own round, exactly as F45
  was.

## Scope

**In:**

- `deploy/helm/tide/values.yaml` — four values under `api`, with the polling
  comment described above.
- `deploy/helm/tide/templates/configmap.yaml` — four keys.
- `docker-compose.yml` — four variables on the `api` service, defaults matching
  the schema, in the style of the existing `SUBMIT_*` block and its comment.
- The completeness guard, its fixtures, and its wiring into `pnpm validate`.
- The delivery-test pod-environment leg.
- `founder docs/REPORT-F51.md`.

**Out, and a defect found in any of these is reported, not fixed:** all product
source under `apps/` and `packages/` — **this round changes no application
behaviour**; `packages/db/`, `apps/api/src/data/`, `packages/calc-engine/`, the
submission state machine, `audit_log`.

**Explicitly not done here:** raising `SUBMIT_MAX_CONCURRENT_RECALCULATIONS`;
adding `notifyPollingIntervalSeconds`; any memory measurement; anything that
would change what a submit does.

**Do not loosen the gate.** `p95 < 2,000 ms` and `max < 3,000 ms` predate this
round.

## Report

`founder docs/REPORT-F51.md`, machine-readable block first.

```
F51_VERDICT=WIRED|GUARD_FAILED|DELIVERY_FAILED|INCONCLUSIVE
F51_SCHEMA_KEYS=<n enumerated>
F51_CONFIGMAP_COVERED=<n>
F51_SECRET_COVERED=<n>
F51_CONFIGMAP_EXCLUDED=<key:reason, one per exclusion>
F51_COMPOSE_COVERED=<n>
F51_COMPOSE_EXCLUDED=<key:reason, one per exclusion>
F51_GUARD_MISSING_KEY_RED=YES|NO
F51_GUARD_STALE_EXCLUSION_RED=YES|NO
F51_GUARD_IN_VALIDATE=YES|NO
F51_POD_ENV_PROVEN=<the four keys and the values read from the pod>
F51_POD_ENV_CONTROL_RED=YES|NO
F51_DELIVERY_TEST=PASS|FAIL
F51_F45_Q2_GUARD=PASS|FAIL
F51_F45_Q2_DETAIL=<failing assertion and observed timings, or NONE>
F51_DEPLOYED_POLL_SECONDS=0.5
F51_DEPLOYED_NOTIFY=false
F51_DEPLOYED_BATCH_SIZE=1
F51_DEPLOYED_ADMISSION=2
F51_PRODUCT_SOURCE_UNCHANGED=YES|NO
F51_SUITE=PASS|FAIL
```

`F51_PRODUCT_SOURCE_UNCHANGED` is `YES` only if
`git diff main...HEAD -- apps packages` is empty. If it is not, name every file
and why.

`F51_VERDICT` is `WIRED` when the guard is green with both negatives watched
red, the pod-environment leg passes, and the delivery test is green. A red F45
Q2 guard makes it `DELIVERY_FAILED` **with the detail field filled in** — that
is a real result, not a failure of the round.

Then, in prose: the exclusion lists with their reasons; both watched negatives;
the values read out of the running pod; the delivery-test outcome; and **what
you could not do**.

## Machine

Free, and I checked rather than assumed: nothing listening on 5432, 8080, 8081,
9000 or 15432, `docker ps` empty, one worktree.

- `eval "$(fnm env)" && fnm use 22.18.0`, then `node -v` must print `v22.18.0`,
  in **every** shell including a background job's.
- `tools/agent/worktree.sh new f51-deployment-surface`.
- **This round runs `deploy/delivery-test.sh`, which needs a Docker socket and
  builds images.** It brings up its own k3d cluster and registry and disposes of
  them. `demo-up.sh` and the delivery test both bind 8080 and cannot both run;
  the delivery test can be moved to another ingress port (18080 has been used).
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
the four decided values is wrong** — a wrong number in a chart outlives the
round that wrote it.

## Ask first

- Changing any deployed value other than the four decided above.
- Raising `SUBMIT_MAX_CONCURRENT_RECALCULATIONS`, or the pod's memory limit.
- Any change to `apps/` or `packages/` source.
- Any new dependency.

## What this round cannot answer

- **Whether the pilot gate is met.** With ceiling 2 it is not: F50 measured
  `3,273.85 ms`. That needs F52's memory evidence and then a ceiling raise.
- **Memory at any ceiling.** Nothing here measures it.
- **x86 production-like infrastructure.** CI builds and runs the delivery test
  natively on linux/amd64, which is the x86 coverage this project has; B1.4
  wants a production-like environment and stays blocked on **B3.5**.
- **More than one replica**, notify's behaviour across a rolling upgrade, or the
  export queue's drain.
