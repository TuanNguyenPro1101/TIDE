# BRIEF-S4 — a submit that answers 201 and never reaches the queue

**Revision.** `main` is `2e7038d`. `origin/main` is `e14ad22` and **CI is red
there**, on the `Kubernetes delivery path` job. Two commits are local. The
commit adding this brief sits on top of `2e7038d`.

**This is an Ask-first area — D28's submit fallback — and the founder approved
this round on 2026-08-20.** `apps/api/src/data/` and the state machine stay
danger zones: report what you find there, do not change it.

---

## S3 did its job. Something older was underneath

Do not undo S3 and do not touch the reconciler. Its own logs, captured in the
failing CI run, show the grace period behaving exactly as designed:

```
submit_reconcile_handoff_pending   x2      skipped two scans
submit_reconciled_worker_lost      x1      recovered only after the grace expired
```

The submission was claimed at `04:23:59` and recovered at `04:26:41` — **162
seconds**, well past the 120-second guard. S3 removed the premature recovery. It
revealed the real defect rather than causing it.

## The real defect, and the evidence chain

S3 added a job id log at enqueue. In the whole captured API log for that run
there is **no enqueue line at all**:

```
submit_timeout             x1
submit_processing_failed   x1
submit_queue_started       x2
```

`pgboss.job` is empty, and pg-boss 12.27.0 creates no archive relation — verified
by generating `getConstructionPlans()` from the installed package — so "it was
there and got cleaned up" is not available as an explanation. **The job was never
enqueued.**

`apps/api/src/submission/submit-coordinator.service.ts:102-115` shows how:

```js
const claim = await withTimeout(commit.claimProcessing(...), waitMs);
if (claim.kind === 'REPLAYED') return claim.result;   // returns without enqueuing
await this.queue.enqueue(job);
```

`withTimeout` stops *waiting*; it does not cancel. So the first
`claimProcessing` can still commit in the background after its deadline passes.
The loop then calls `claimProcessing` again with **the same idempotency key**,
gets `REPLAYED` — because the matching event now exists, written by its own
earlier attempt — and returns. Nothing is handed to pg-boss.

The client receives `201 PROCESSING`. The submission sits in `PROCESSING` with no
job. Three minutes later the reconciler correctly reports that it has no idea
what happened to it.

`REPLAYED` means *an event with this token already exists*. It cannot tell **a
client's honest retry** from **this request replaying itself**, and the code
assumes the first. The comment three lines below states the intent it does not
achieve: *"The next bounded claim hands the same idempotent job to pg-boss."*

**This is not an artefact of the forced 1 ms test configuration.**
`claimWaitMs()` is `min(max(SUBMIT_TIMEOUT_MS, 100), 1000)`, so in production it
is **1000 ms**. Any claim slower than a second — a busy database at period close
— takes the same path.

---

## Part A — the hand-off must happen, or the request must fail

Constraints, not an implementation. Pick inside them and argue it in the report.

- **A submit that answers `201 PROCESSING` has an owner.** Either a job exists,
  or the request fails loudly. A `201` that hands work to nobody is the worst of
  the three outcomes: the unit is told it is being processed, and it is not.
- **Enqueueing twice must be harmless, or must not happen.** pg-boss 12.27.0's
  `JobOptions` carries `singletonKey` (`dist/types.d.ts:286`), so an idempotent
  send keyed on the submit token is available — **prove the semantics you rely
  on** rather than assuming them, especially what a *completed* job with the
  same key does to a later send. If you choose instead to distinguish a
  self-replay from a client retry, say how, and be honest about what happens
  when a genuine client retry arrives while the first attempt is still in
  flight.
- **Do not weaken idempotency to fix this.** Hedge 5 of D28 exists so a retry
  does not submit twice. A fix that lets two jobs run for one submit has traded
  one defect for a worse one.
- **No new state, no new transition, no migration.** If you conclude otherwise,
  stop and say so.
- Do not change `SUBMIT_TIMEOUT_MS`, `claimWaitMs`, the §5b budgets,
  `retryLimit`, `statement_timeout`, or the reconciler's interval and grace.

### The fixture

The unit fixtures pass today and did not catch this, so the new one has to
reproduce the interleaving rather than the outcome:

1. a claim that **exceeds** `claimWaitMs` and commits afterwards,
2. the retry that returns `REPLAYED`,
3. and the assertion that **a job was handed to the queue exactly once**.

Then prove the other direction, or the fix is one-sided: a genuine duplicate
submit with the same token must still produce **one** job and **one** event, not
two. Watch both red before the fix.

---

## Part B — the delivery test cannot tell a refusal from patience

The first line of the diagnostics dump in the failing run is the last body the
poller received:

```json
{"error":{"code":"REQUEST_CONTEXT_INVALID"}}
```

`wait_until_failed_submit` and `wait_until_submitted`
(`deploy/delivery-test.sh`) read `response.submission?.state`, get nothing from
an error body, and **keep polling**. An expired token, a 401, a 500 — all look
identical to "still processing". The gate was blind at the moment it most needed
to see, and it then reported the wrong thing.

- Capture the HTTP status in both helpers and **fail loudly** on anything that is
  not a 200, naming the status and the code.
- The message says the submission "stayed in PROCESSING for 60s". It is 30 polls
  of up to 20 s plus a 2 s sleep — in that run it printed **four and a half
  minutes** after the submit. Make the sentence true, or make the budget true.
- If the bearer token can expire mid-leg, refresh it. `fetch_token_for_user`
  already exists.

**Do not lengthen the poll budget to make the leg pass.** The product defect is
in Part A; Part B is about the instrument telling the truth.

---

## Out of scope

The register's remaining items (F5–F10), the failed-submit polling and banner,
the liquidity report default period. The reconciler, its interval, and its grace
period — S3 settled those and this round must leave them alone.

## Machine state

Docker is up; this checkout's demo stack holds 8080, 8081, 5432 and 9000, and
8080 cannot move. Use the alternate ingress port:

```bash
TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh
```

Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1` in a run you hand back.
Do not stop containers you did not start. You may open the browser and sign in
with the demo accounts.

**This defect is timing-dependent and did not reproduce on the orchestrator's
machine in two full runs — it has only ever been seen on CI.** Reproduce it in a
fixture rather than hoping a delivery run shows it, and say plainly if you could
not.

## Acceptance

1. `pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test`
2. Part A's interleaving fixture and its duplicate-submit counterpart, both
   watched red, with the diffs.
3. Part B's helpers failing loudly on a non-200 — watched red by pointing a
   poll at an unauthenticated request.
4. `TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh`, **at least twice**, with
   the count in the report.

## Rules that apply

Root `AGENTS.md` #1, #2 · D28 and its five hedges, hedge 5 especially
(`founder docs/ENGINEERING-DECISIONS.md` §5c) · `apps/api/AGENTS.md`: *the
synchronous request must call the same function the queue job calls*, and *a
submit that leaves `PROCESSING` behind must be able to come back*.

**Leave the machine as you found it** — `tools/agent/dispose.sh` from your own
worktree, plus the two `pgboss` connection checks in root `AGENTS.md`.

## Report

Fixed format. What changed, which rule IDs it relies on, and **what you could
not do**. Include both watched-red diffs, the pg-boss semantics you verified
rather than assumed, and how many delivery runs you made.
