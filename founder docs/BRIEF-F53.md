# BRIEF F53 — the export queue is the second copy nobody fixed

**Version 1.** F49, F50 and F51 spent three rounds finding, measuring and
deploying a fix for one fact: pg-boss defaults its worker poll to 2,000 ms, and
the submit queue was paying it on every queued job. **The export queue still
pays it.** `apps/api/src/export/queue.service.ts:232-233` calls `boss.work()`
with no options and `:229-230` calls `createQueue()` bare — the same two calls,
unchanged, in the same file shape.

`AGENTS.md` has a rule for this and I broke it on the three most recent rounds:
*"the same applies to the fix: find the second copy before you write it."* An
adversarial audit found it on 2026-09-01, and it also found why the guard F51
built cannot see it: that guard enumerates from `apiEnvironmentSchema`, and the
export knobs are not in the schema to be missed.

This round closes that, gives the export reconciler a periodic run it currently
lacks, and takes two one-line fixes from the same audit.

Delivery round with a small product change, `apps/api` + `packages/shared` +
`deploy/`. **Nothing is measured.** Target model: **terra**. Advances **B2.3**
and **B2.4**.

**Sequencing: this round runs after F52 merges.** F52 touches
`apps/api/src/export/queue.service.ts` for a connection cap and a distinct
`application_name`. If F52 has not merged when you pick this up, **stop and
say so** rather than working around it.

## Revision

This is **v1**, written against `6ad316b` on local `main`, which is F52's brief
commit. `git rev-list --count origin/main..6ad316b` returns **3**; the commit
adding this brief makes it 4. F52 is out for review and is not in the tree.

The last green CI is `5f994c0`: run `33467930615`, all four jobs `success`.
Since then `main` has gained only `founder docs` and a `UAT.md` correction.

## Danger zone, declared up front

This round touches **`apps/api/src/data/export.repository.ts`** for one thing:
adding `requested_at` to the record the reconciler reads. `columns` at `:47` is
`export_id, tenant_id, submission_id, format, state, file_id, error` and does
not carry it. That directory is a danger zone, so that single change gets
line-by-line review at handback. Do not change anything else in it, and if the
change turns out to need more than one identifier in a column list and its type,
**stop and say so** — that would mean the brief is wrong about the shape.

Everything else in this round is outside the danger zones.

## Part A — the export queue's drain knobs

Mirror exactly what F51 shipped for the submit queue; do not invent a second
shape.

1. **`packages/shared/src/index.ts`** — three fields beside the submit ones
   (`:101-105`): `EXPORT_QUEUE_POLLING_INTERVAL_SECONDS` (number, **min 0.5**,
   default 2), `EXPORT_QUEUE_NOTIFY` (boolean, default false) and
   `EXPORT_QUEUE_BATCH_SIZE` (positive integer, default 1).

   The `min(0.5)` is not decoration: pg-boss asserts `pollingIntervalSeconds >= 0.5`
   (`pg-boss/dist/attorney.js:498`), and without the bound a value of `0.25`
   passes zod and kills the pod inside the library naming no variable. The submit
   key already carries it for that reason.

   **`EXPORT_QUEUE_NOTIFY` must use the enum-and-transform shape**, not
   `z.coerce.boolean()`, which parses the string `'false'` as `true`. Copy
   `SUBMIT_QUEUE_NOTIFY`.

2. **`apps/api/src/export/queue.service.ts`** — one injected configuration
   object, one token, one module option, exactly as
   `SUBMIT_QUEUE_DRAIN_CONFIGURATION` is wired. Then:
   - `createQueue(name, { notify })` **and** `updateQueue(name, { notify })` for
     **both** queues (`:229-230`). `createQueue`'s SQL ends
     `ON CONFLICT DO NOTHING` (`pg-boss/dist/plans.js:523`), so on any database
     where the queue already exists the option is silently discarded — F51 found
     this the hard way and a wiring test that asserts the argument reached
     pg-boss passes while the behaviour is absent.
   - `work(name, { pollingIntervalSeconds, batchSize }, handler)` for both
     (`:232-233`). The poll interval is a **`work()` option, not a constructor
     option**: `checkWorkArgs` re-applies the 2,000 ms default to the options
     passed to `work()` (`attorney.js:325`, `:499-501`) and nothing reads the
     constructor's value.
   - `useListenNotify` on the constructor **only when notify is true**.

3. **Deployed values:** poll **0.5**, notify **false**, batch **1** — in
   `values.yaml`, `configmap.yaml` and `docker-compose.yml`.

**Why 0.5 is being deployed on an unmeasured queue, stated plainly.** F50
measured the *magnitude* of the saving for a 836 ms submit handler; nobody has
measured an export handler. What F50 also proved is the *mechanism*, and the
mechanism is a property of pg-boss 12.27.0, not of the workload: the worker
sleeps `interval − duration` whenever that exceeds 100 ms (`worker.js:77-82`).
A shorter interval can only reduce the wait, never increase it, and the cost —
about `+89` idle fetches per 60 seconds per pod — is the one we already accepted
on this same database for the submit queue. **So: certain direction, known cost,
unmeasured magnitude.** Write that sentence in the report rather than implying
the saving was measured.

**F51's surface guard does the wiring enforcement for free**, and this is what it
was built for: add the three keys to `apiEnvironmentSchema` and
`pnpm deployment-surface-check` fails until they are in `HELM_MAPPING` and
`COMPOSE_EXPECTED` and reach the rendered ConfigMap. Watch it go red first.

**Watched red, in a collected `.test.ts`** — `f50-wiring.test.ts` is the shape.
Feed distinctive values (poll `1.5`, notify `true`, batch `3`) and assert each
reaches its pg-boss call, including `notify` on **both** `createQueue` and
`updateQueue` for **both** queue names. Break each, watch it fail, restore,
record every one.

## Part B — the export reconciler runs once, and the obvious fix is a bug

`reconcilePendingExports` is called exactly once, at start (`:231`). There is no
`setInterval`; the submit queue has one at 60 seconds
(`submit-queue.service.ts:28`, `:275`). So an export whose worker dies after
boot stays `QUEUED` or `RUNNING` until the pod restarts.

**The naive fix — copy the 60-second interval — introduces a regression, and
this is the part of the round to get right.**

`ExportApplicationService.create()` writes the row and *then* enqueues, in two
separate commits (`apps/api/src/export/application.service.ts:39` then `:50`).
`findPending()` selects `state IN ('QUEUED', 'RUNNING')`
(`apps/api/src/data/export.repository.ts:82-90`). A reconciler tick landing
between those two commits sees a `QUEUED` row with no live pg-boss job and marks
it `FAILED / WORKER_LOST` (`queue.service.ts:311`) — **failing an export that
was about to be enqueued perfectly normally.**

The submit queue solved exactly this: `SUBMIT_PROCESSING_HANDOFF_GRACE_MS`
(`submit-queue.service.ts:33`) is twice the reconcile interval, and the comment
above it says why. Do the same:

- Add a periodic run at **60,000 ms**, `unref`'d, cleared on shutdown, matching
  the submit queue's shape.
- Add a **handoff grace of twice that**, and skip any pending export whose
  `requested_at` is inside it. Log the skip the way the submit queue logs
  `submit_reconcile_handoff_pending`, so a stuck export is visible rather than
  silent.

**Two fixtures, and the second is the one that matters:**

| Fixture | Must |
|---|---|
| A `QUEUED` export with no live job, `requested_at` **older** than the grace | be marked `FAILED / WORKER_LOST` |
| A `QUEUED` export with no live job, `requested_at` **inside** the grace | be left untouched |

The second is the control on the regression this brief exists to avoid. **Watch
it red**: remove the grace check, confirm the fresh export is failed, restore.
A round that ships the interval without that fixture has made exports flakier,
not sturdier.

## Part C — two one-line fixes from the same audit

**C1 — `/readyz` reports ready throughout a 31-second retry window.**
`apps/api/src/readiness.controller.ts:22` reads:

```ts
    const ready = databaseReady && submitStartup !== 'unavailable';
```

`'starting'` passes. `startWithRetry` gives six attempts with backoff
`1_000 * 2**(attempt-1)` (`queue/start-retry.ts:1-2`, `:40-50`) — 1+2+4+8+16 =
**31 seconds** before the state becomes `'unavailable'`. And
`submit-queue.service.ts:129-133` clears `startPromise` on exhaustion, so the
**next** enqueue starts a fresh `'starting'` window and flips readiness back to
200.

`founder docs/PLAN-PoC-Pilot.md` B2.8 credits this gate with reducing exposure to
the stranded-`PROCESSING` hole. **It is open during exactly the window in which
the stranding happens.** Change it to `submitStartup === 'connected'`.

**Leave `exportStartup` out of the expression, and write the reason down** —
today it is computed at `:20` and reported at `:25` but excluded from `ready`
with nothing saying why, which is how a deliberate choice becomes an accident.
The reason is asymmetry: a dead **submit** queue makes the pod actively create
broken state, because a load-shed submit commits `PROCESSING` before the enqueue
that then fails. A dead **export** queue fails exports cleanly with a recorded
state and a reconciler that will retry the reconciliation. The chart runs one API
replica, so gating on export would turn a degraded export path into a total
outage of submit, draft-saving and reporting.

Watched red: a fixture asserting `'starting'` yields **503** — it currently
yields 200, so write it, watch it fail against the unchanged source, then make
the change and watch it pass.

**C2 — a guard that cannot fail.** `apps/api/src/app.module.ts:94-105` selects
the request-context middleware with a ternary on
`environment.NODE_ENV === 'production'`, and calls
`assertDevelopmentContextAllowed(environment)` on the non-production branch. That
function's whole body is `if (environment.NODE_ENV === 'production') throw`
(`apps/api/src/http/development-context.middleware.ts:58-67`), so it is only ever
called where its condition is already false.

Its own doc comment claims it is the safety property. **The ternary is.** Delete
the function, its export, and the test that exercises it, and put a comment at
the ternary saying which branch is the property and naming the check that
actually bites: `prove_dev_headers_rejected` in `deploy/delivery-test.sh`, which
proves through the ingress that `x-tide-dev-*` headers are refused.

Deleting a test looks like losing coverage and is not: `AGENTS.md` records that
*"a fixture only an intentional decision can break is a change detector"*, and
this one cannot be broken even by an intentional decision.

## Verdict — exhaustive, first matching row

```
F53_VERDICT=WIRED | GUARD_FAILED | REGRESSION_FOUND | INCONCLUSIVE
```

| Verdict | When |
|---|---|
| `GUARD_FAILED` | Any watched-red control could not be produced, or the surface guard is red on the real tree |
| `REGRESSION_FOUND` | The grace fixture shows the periodic reconciler failing a fresh export, and you could not make it pass without weakening the fixture |
| `WIRED` | All of: three export knobs reaching both queues through `work`, `createQueue` **and** `updateQueue`; the periodic reconciler with its grace and **both** fixtures, the second watched red; `/readyz` returning 503 on `'starting'` with its fixture watched red; the dead guard removed; the surface guard green; and the suite green |
| `INCONCLUSIVE` | Anything else — name the step you could not produce |

## Report

`founder docs/REPORT-F53.md`, machine-readable block first. Any field whose step
was not reached is `NOT_RUN`.

```
F53_VERDICT=WIRED|GUARD_FAILED|REGRESSION_FOUND|INCONCLUSIVE
F53_F52_MERGED=YES|NO
F53_EXPORT_POLL_SECONDS=0.5
F53_EXPORT_NOTIFY=false
F53_EXPORT_BATCH_SIZE=1
F53_WORK_OPTIONS_BOTH_QUEUES=YES|NO
F53_UPDATE_QUEUE_BOTH_QUEUES=YES|NO
F53_WIRING_CONTROLS_RED=<n watched red, and what each was>
F53_SURFACE_GUARD=PASS|FAIL
F53_SURFACE_GUARD_RED_FIRST=YES|NO
F53_RECONCILE_INTERVAL_MS=60000
F53_RECONCILE_GRACE_MS=120000
F53_GRACE_FIXTURE_STALE_FAILED=YES|NO
F53_GRACE_FIXTURE_FRESH_UNTOUCHED=YES|NO
F53_GRACE_CONTROL_RED=YES|NO
F53_READYZ_STARTING_IS_503=YES|NO
F53_READYZ_CONTROL_RED=YES|NO
F53_EXPORT_STARTUP_STILL_UNGATED=YES|NO
F53_DEAD_GUARD_REMOVED=YES|NO
F53_DANGER_ZONE_TOUCH=<file and the exact change>
F53_DEFAULTS_UNCHANGED_IN_SCHEMA=YES|NO
F53_SUITE=PASS|FAIL
```

`F53_DEFAULTS_UNCHANGED_IN_SCHEMA` is `YES` when the three new schema fields
default to `2`, `false` and `1` — today's pg-boss behaviour — so a checkout with
no environment variables is unchanged. The **deployment** deliberately overrides
the poll to `0.5`; those are two different facts and the report keeps them apart.

`F53_SUITE` is exactly `pnpm lint && pnpm typecheck && pnpm -F api test`.

Then, in prose: the wiring controls; both reconciler fixtures and the watched-red
grace control; the readiness fixture; the sentence about 0.5 being a certain
direction with an unmeasured magnitude; the exact danger-zone change; and **what
you could not do**.

## Scope

**In:** `packages/shared/src/index.ts`; `apps/api/src/export/` (queue service,
tokens, module, application service if the grace needs it);
`apps/api/src/app.module.ts`; `apps/api/src/readiness.controller.ts`;
`apps/api/src/http/development-context.middleware.ts` (deletion);
`apps/api/src/data/export.repository.ts` (**one column**, declared above);
`tools/deployment-surface-check.mjs` (three rows); `deploy/helm/tide/values.yaml`;
`deploy/helm/tide/templates/configmap.yaml`; `docker-compose.yml`; new and
updated tests; `founder docs/REPORT-F53.md`. Test call sites that construct
`ExportQueueService` directly must be updated — `grep` for them rather than
trusting this list.

**Out, and a defect found in any of these is reported, not fixed:**
`packages/db/`, `packages/calc-engine/`, the submit queue's drain configuration,
the submission state machine, `audit_log`, `deploy/delivery-test.sh`, `.github/`,
and everything in `apps/api/src/data/` except the one column named above.

**Explicitly not done here**, each because it belongs to a named later round:

- **The consolidation-method guard.** The founder confirmed on 2026-09-01 that
  the method is **`FULL` for now** and ownership percentages arrive pre-pilot.
  Refusing `method <> 'FULL'` at issuance needs a read in
  `apps/api/src/data/issuance.repository.ts` and belongs with the `approval`
  grants migration in **F54**, the declared danger-zone round.
- **Revoking `UPDATE`/`DELETE`/`TRUNCATE` on `approval`, `submission_event` and
  `derivation_snapshot`.** F54.
- **Any measurement.** F52 owns the resource envelope.

## Machine

Free, and I checked rather than assumed: nothing listening on 5432, 8080, 8081,
9000 or 15432, `docker ps` empty, one worktree.

- `eval "$(fnm env)" && fnm use 22.18.0`, then `node -v` must print `v22.18.0`,
  in **every** shell including a background job's.
- `tools/agent/worktree.sh new f53-export-drain`.
- Bring up your own Compose PostgreSQL from that worktree; `127.0.0.1:15432` is
  free and is what F50–F52 used.
- You need **no cluster and no delivery-test run**: `pnpm deployment-surface-check`
  needs `helm` and `docker compose config`, both of which are local. If either is
  missing, say so — a blocked step is my debt, not yours.
- Before handing back: `tools/agent/dispose.sh` from your worktree, plus the
  stray-process and `pgboss` client-address checks in `AGENTS.md`. One address is
  correct. Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Rulings, not stalls

For ordinary ambiguity, decide and record it in the session report:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

Stop, and do not rule, for anything on **Ask first**, for a danger zone beyond
the one column declared above, for a brief that contradicts itself or
`AGENTS.md`, and if **F52 has not merged**.

## Ask first

- Changing any shipped default other than the export poll decided above.
- Any change to the submission state machine, or to `audit_log`.
- Any new queue job type, or any new dependency.
- Any change in `apps/api/src/data/` beyond the one declared column.

## What this round cannot answer

- **How much the export poll actually costs.** The direction is certain and the
  magnitude is unmeasured; measuring it would need an export-latency round and
  the knob is cheap enough not to wait for one.
- **Whether the pod's readiness policy is right under more than one replica.**
  The chart runs one, and the asymmetry argument above assumes it.
- **Anything about `ownership_pct`, consolidation methods, or the resource
  envelope.** F54 and F52.
- **x86 production-like infrastructure.** Still blocked on **B3.5**.
