# BRIEF F54 — raise the ceiling, and make the queue tell the truth while it runs

**Version 1.** Three things, ordered, and the first one closes a line that has
run for six rounds.

F50 found the admission ceiling that meets the gate. F52 Part B measured what it
costs: **148.07 Mi against a 358.4 Mi headroom gate**, on a 512Mi container, with
the whole sweep from admission 1 to 4 spanning **3.97 Mi**. Memory was never
close to being the constraint. The founder approved the raise on 2026-09-01.

The other two close the halves of **B2.3** and **B2.4** that F47 and F53 left
open, and they turn out to be one mechanism rather than two.

Delivery round, `apps/api` + `packages/shared` + `deploy/`. **No measurement.**
Target model: **terra**. Advances **B1.2** (the C3 cell), **B1.3**, **B1.5**,
**B2.3** and **B2.4**.

## Revision

This is **v1**, written against `2eaaf4c` on local `main` — the F52 Part B merge,
which is also the last green CI: run `33503853772`, all four jobs `success`, and
the first to carry F52 and F53 through the delivery path on x86_64.

Run `git rev-list --count origin/main..HEAD` yourself rather than trusting a
number here. I have got that arithmetic wrong twice.

## Part A — raise the admission ceiling from 2 to 4

**This is a founder decision, taken on the evidence, and it is not the round's to
revisit.** `submitMaxConcurrentRecalculations` goes from `2` to `4` in
`deploy/helm/tide/values.yaml` and `docker-compose.yml`. The memory limit stays
at **512Mi**.

What the evidence says, from `founder docs/REPORT-F52-PARTB.md`:

| Admission | `memory.peak` | Gate `0.70 × 512Mi` |
|---:|---:|---:|
| 2 | 144.28 Mi | 358.4 Mi |
| 4 | **148.07 Mi** | 358.4 Mi |

Idle baseline is `131.16 Mi`, so C3's marginal cost is 13–17 Mi and concurrency
moves only that. **The connection budget does not change**: the admission ceiling
bounds concurrent recalculations, not pool size, and `deploy/database-roles.md`'s
`R × 30` arithmetic is untouched. Do not edit that document.

Two things to check rather than assume, and to report either way:

- **The F45 Q2 guard sets its own ceiling per case** (`ceiling-two`,
  `ceiling-one`), so the chart default should not disturb it. Confirm that on the
  source before you change the value, and say so.
- **`packages/shared`'s schema default stays at 2.** The deployment overrides it;
  the schema is what the application does when nobody has said anything. Those
  are two facts and the report keeps them apart, exactly as F51 and F53 did.

Add a comment beside the value in `values.yaml` giving the reason and the number:
that 4 is the lowest admission F50 measured meeting the gate with queuing
exercised, and that F52 Part B measured its peak at 148.07 Mi against a 358.4 Mi
allowance. **A number in a chart with no reason beside it is the next round's
mystery.**

## Part B — B2.3's remaining half: a heartbeat, so the status is not only about boot

`founder docs/PLAN-PoC-Pilot.md:170` records what is still open: `queueStatus` is
written **only in the start path**, and the runtime error handler only logs. So a
pg-boss client that dies an hour after boot still reports `connected`, and
`/readyz` — which F53 just tightened to require exactly that word — believes it.

`QueueStartStatus` (`apps/api/src/queue/start-retry.ts:6-11`) carries
`state`, `attempt`, `maxAttempts`, `lastError`, and the readiness body reports it
under the key `startup` (`packages/shared/src/index.ts:25`). **F47 named that key
`startup` deliberately, because that is all it ever meant.** Keep that honesty:
do **not** overload `startup` with runtime information.

Add a **second, separate dimension**. The readiness body's per-queue object
becomes:

```
{ startup: 'starting'|'connected'|'unavailable',
  heartbeat: 'ok'|'failed'|'unknown',
  ... Part C's counts }
```

`unknown` is the honest value before the first sample lands, and it is not the
same as `failed`.

**The heartbeat is a real round trip through the boss client**, not a flag: call
`boss.getQueue(name)` (`pg-boss/dist/index.d.ts:65`) on an interval. If it
resolves, `ok`. If it throws, `failed` with the message recorded the way
`lastError` already is — and **never serialised into the response body**, which
is the rule `readiness.controller.ts` already follows.

Interval **60,000 ms**, `unref`'d, cleared on shutdown, matching the reconcilers
already in both files. A queue-health signal that lags a minute is fine here
because **nothing gates on it** — see below.

### The heartbeat does not gate readiness in this round, and that is deliberate

F53 made `/readyz` require `submitStartup === 'connected'` **one CI run ago**,
and with one API replica that already means the pod is 503 continuously rather
than intermittently when the queue is down. Adding a second gating condition —
one driven by a periodic probe that a transient database blip can fail —
compounds that blast radius before anyone has operated the first change.

So: **report the heartbeat, do not gate on it.** `ready` stays exactly
`databaseReady && submitStartup === 'connected'`. Put that reasoning in a comment
beside the expression, next to the asymmetry reason F53 already wrote there.
Gating is a later decision to be taken on operational evidence, and this brief
says so rather than leaving a silence someone reads as an oversight.

**Watched red:** a fixture where `getQueue` rejects and the body reports
`heartbeat: 'failed'` while `status` stays `ready` — that single fixture proves
both the heartbeat works and that it deliberately does not gate. Break it both
ways: make the heartbeat always report `ok`, watch it fail; then make it gate,
and watch the `status` assertion fail.

## Part C — B2.4's remaining half: the backlog, from the same probe

`founder docs/PLAN-PoC-Pilot.md:171` records "metrics backlog hàng đợi vẫn chưa
có". The heartbeat call already returns them: `QueueResult` carries
`queuedCount`, `activeCount`, `readyCount` and `deferredCount`
(`pg-boss/dist/types.d.ts:117-120`). **One call, both answers** — do not add a
second query.

Two outputs, and no new surface:

1. **The cached sample in `/readyz`'s body**, beside `heartbeat`. Cached, not
   queried per request: `/readyz` is hit by the kubelet on a schedule and a
   count query per probe is a database query per probe.
2. **A JSON line to stdout on every sample**, with the queue name and the four
   counts. `AGENTS.md` fixes the shape — logs are JSON to stdout, no SaaS agent —
   so this is the metric, and it is greppable in `kubectl logs`.

**`readyCount` is the one that matters**, and say why in the report: it is the
runnable backlog, `queuedCount` minus deferred, and it is the number that tells
an operator whether the drain is keeping up. F50's whole line was about drain
latency and nothing has ever exposed the backlog it produces.

**No `/metrics` endpoint, no Prometheus format, no scraper.** That is a new
deployed surface and a new operational dependency; it is **Ask first** and it is
not this round.

**Watched red:** a fixture asserting the counts reach the body from a stubbed
`getQueue`, broken by zeroing the sampler, and one asserting the stdout line is
emitted with all four counts.

Do all of this for **both** queues — submit and export. The export queue is where
the second copy has been hiding all week, and its reconciler now runs on a timer
of its own.

## Verdict — exhaustive, first matching row

```
F54_VERDICT=WIRED | GUARD_FAILED | INCONCLUSIVE
```

| Verdict | When |
|---|---|
| `GUARD_FAILED` | Any watched-red control could not be produced, or the surface guard is red on the real tree |
| `WIRED` | All of: the ceiling at 4 in both chart and Compose with its comment and the schema default still 2; the heartbeat on both queues with its fixture watched red both ways; the backlog counts in the body and in a stdout line for both queues, watched red; `ready` unchanged; and the suite green |
| `INCONCLUSIVE` | Anything else — name the step you could not produce |

## Report

`founder docs/REPORT-F54.md`, machine-readable block first. `NOT_RUN` on
anything not reached.

```
F54_VERDICT=WIRED|GUARD_FAILED|INCONCLUSIVE
F54_DEPLOYED_ADMISSION=4
F54_SCHEMA_ADMISSION_DEFAULT=2
F54_VALUES_COMMENT_PRESENT=YES|NO
F54_F45_Q2_SETS_OWN_CEILING=YES|NO
F54_CONNECTION_BUDGET_UNCHANGED=YES|NO
F54_HEARTBEAT_BOTH_QUEUES=YES|NO
F54_HEARTBEAT_INTERVAL_MS=60000
F54_HEARTBEAT_UNKNOWN_BEFORE_FIRST_SAMPLE=YES|NO
F54_HEARTBEAT_FIXTURE_RED=YES|NO
F54_HEARTBEAT_DOES_NOT_GATE_FIXTURE_RED=YES|NO
F54_READY_EXPRESSION_UNCHANGED=YES|NO
F54_BACKLOG_IN_READYZ_BODY=YES|NO
F54_BACKLOG_STDOUT_LINE=YES|NO
F54_BACKLOG_FIXTURE_RED=YES|NO
F54_ONE_CALL_SERVES_BOTH=YES|NO
F54_NO_NEW_ENDPOINT=YES
F54_LAST_ERROR_NOT_SERIALISED=YES|NO
F54_SURFACE_GUARD=PASS|FAIL
F54_SUITE=PASS|FAIL
```

`F54_SUITE` is exactly `pnpm lint && pnpm typecheck && pnpm -F api test`.

Then, in prose: the ceiling change with its evidence and the F45 Q2 check; the
heartbeat shape and why it does not gate; the backlog counts with `readyCount`
explained; every watched-red control; and **what you could not do**.

## Scope

**In:** `deploy/helm/tide/values.yaml`; `docker-compose.yml`;
`packages/shared/src/index.ts` (the readiness response shape only);
`apps/api/src/queue/start-retry.ts` if the status type needs widening;
`apps/api/src/submission/submit-queue.service.ts`;
`apps/api/src/export/queue.service.ts`;
`apps/api/src/readiness.controller.ts`; tests; `founder docs/REPORT-F54.md`.

**Out, and a defect found in any of these is reported, not fixed:**
`packages/db/`, `apps/api/src/data/`, `packages/calc-engine/`, the submission
state machine, `audit_log`, `deploy/delivery-test.sh`, `.github/`,
`deploy/database-roles.md`, and `deploy/helm/tide/values.yaml`'s memory limit.

**Explicitly not done here:** gating readiness on the heartbeat; a `/metrics`
endpoint or any Prometheus surface; anything about `ownership_pct` or the
`approval` grants, which are **F55**; and the `assertDevelopmentContextAllowed`
deletion F53 descoped, which stays a recorded finding.

**Do not loosen the gate.** `p95 < 2,000 ms` and `max < 3,000 ms` predate this
round and Part A does not touch them.

## Machine

Free, and I checked: nothing on 5432, 8080, 8081, 9000, 15432; `docker ps`
empty; only the primary worktree.

- `eval "$(fnm env)" && fnm use 22.18.0`, then `node -v` must print `v22.18.0`,
  in **every** shell including a background job's.
- `tools/agent/worktree.sh new f54-ceiling-and-heartbeat`.
- Bring up your own Compose PostgreSQL from your worktree.
- You need **no cluster, no delivery-test run and no image build**.
  `pnpm deployment-surface-check` needs `helm` and `docker compose config`, both
  local.
- Before handing back: `tools/agent/dispose.sh` from your worktree, plus the
  stray-process and queue client-address checks in `AGENTS.md` — the clients are
  now `pgboss-submit` and `pgboss-export` and the query uses `LIKE 'pgboss%'`.
  Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Rulings, not stalls

For ordinary ambiguity, decide and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

Stop, and do not rule, for anything on **Ask first**, for a danger zone, for a
brief that contradicts itself or `AGENTS.md`, and **if you believe the heartbeat
should gate readiness** — say so, do not do it.

## Ask first

- Any shipped default beyond the admission ceiling decided in Part A.
- A `/metrics` endpoint or any new deployed surface.
- Any change to the submission state machine, or to `audit_log`.
- Any new dependency.

## What this round cannot answer

- **B1.2 in full.** Part A closes the C3 cell's performance question on one
  template; B1.2 needs three to five and B4.10 has not delivered a third.
- **Whether the heartbeat should gate readiness.** Deliberately deferred to
  operational evidence.
- **x86 production-like infrastructure.** Still blocked on **B3.5**.
- **What the backlog looks like under real load.** This round exposes the number;
  nobody has watched it yet.
