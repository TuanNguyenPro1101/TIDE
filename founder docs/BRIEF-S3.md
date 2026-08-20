# BRIEF-S3 — the reconciler tells a unit the wrong reason

**Revision.** `main` is `d5bd690`. `origin/main` is `e637895` and **CI is red
there** — on the ordering deadlock that `d5bd690` fixes, not on this. Five
commits are local. The commit adding this brief sits on top of `d5bd690`.

**This is an Ask-first area — the submission state machine — and the founder
approved this round on 2026-08-20.** It stays a danger zone: `apps/api/src/data/`
and the state machine are reviewed line by line, and anything you find outside
the scope below is **reported, not fixed**.

---

## What happened, with the evidence

Running `deploy/delivery-test.sh` on `d5bd690`, the forced-queue leg failed. The
diagnostics G2 added are what made it legible, and they say this:

```
02:36:25  DRAFT      -> PROCESSING   actor …953
02:37:12  PROCESSING -> DRAFT        actor …953   failure_code = WORKER_LOST

pg-boss submit rows for that submission:   (empty)
```

The submission was a cash-flow form below its minimum cash buffer with no
justification. **The correct outcome is `DRAFT` with
`MIN_CASH_COMMENT_REQUIRED`.** What the unit got was `WORKER_LOST`, forty-seven
seconds after the claim, and no pg-boss row existed at all by the time the dump
ran.

This is finding **F4** in `founder docs/UX-FINDINGS.md`, reproduced in the wild:
*the reconciler can declare a legitimate handoff lost.* It was recorded as
"khó chịu, còn mở" and it has now turned a gate red, which is what promotes it.

## Why this matters more than a wrong string

The reconciler did return the submission to `DRAFT`, so no data was lost and the
unit can resubmit. The damage is that **the one sentence the unit is given is
false, and it points them away from the fix.**

- They are told the system lost their work. It did not — their submission was
  **refused by a business rule**, and the rule exists to make them explain months
  below the buffer.
- `WORKER_LOST` reads *"nộp lại"* — resubmit. That is the wrong instruction: the
  form is unchanged and still fails the same rule. (On the next attempt the
  inline path usually answers the truthful 422, so they escape — but only after
  being misinformed once, and on deadline day the queued path is exactly the one
  that will be taken again.)
- **The control stops teaching.** The minimum-cash justification is not a
  validation nicety; it is the mechanism that makes a unit state why it is
  forecasting below its buffer. It still blocks. It stops explaining.
- **`submission_event` now records the wrong reason.** For a product whose case
  is audit value, a history that says *infrastructure lost this* where the truth
  was *policy refused this* is worse than a history that says nothing. That row
  is permanent.

---

## Part 1 — establish the mechanism before you fix anything

**Do not patch the symptom.** The empty `pgboss.job` is the part nobody has
explained, and a fix aimed at the wrong mechanism will look right and hold
nothing. Distinguish at least these, and say in the report which one it was:

1. **The job never became visible in `pgboss.job`.** `claimProcessing` commits
   `PROCESSING` and `queue.enqueue(job)` commits the job afterwards
   (`apps/api/src/submission/submit-coordinator.service.ts`); a scan landing
   between them sees a `PROCESSING` row with no job.
2. **The job was there and had left `created`/`retry`/`active`** before the scan
   — completed, failed, or moved by pg-boss's maintenance. The reconciler only
   looks at those three states
   (`apps/api/src/submission/submit-queue.service.ts:153-160`).
3. **The worker never ran.** This leg follows a Helm upgrade and a pod restart;
   if the queue had not started, nothing consumed the job.

**Instruments you are missing, and one of them is nearly free.** `enqueue`
already receives a job id from `boss.send` and throws it away
(`submit-queue.service.ts:83-84`). Carry it: log it at enqueue, log it at
recovery, and dump `pgboss.archive` as well as `pgboss.job` in
`dump_submit_diagnostics`. That alone separates hypothesis 1 from 2.

---

## Part 2 — the fix, once you know which it is

Shape constraints, not an implementation. Choose within them and say why.

- **A handoff that is still in flight must be invisible to the reconciler.** A
  submission that was claimed moments ago is not abandoned. Whether that is a
  durable handoff marker with a justified grace period, the job id recorded so
  the reconciler can look it up instead of scanning, or a transactional outbox —
  argue it in the report.
- **A recovery must never overwrite a more specific truth.** If the queued run
  produced a business failure, that code wins. `WORKER_LOST` is the code for *we
  genuinely do not know what happened to this*, and it must stay rare enough to
  mean that.
- **No new state and no new transition.** `PROCESSING -> DRAFT` already exists
  and `recoverProcessingFailure` already does the work
  (`apps/api/src/submission/commit.service.ts:617`). If you conclude the machine
  needs another state, **stop and say so** — that is a separate approval.
- **The actor stays the original submitter.** Never a system actor. That rule
  came from D3 and it does not bend.

### Do not

- **Do not lengthen the reconciler's 60 s interval as the fix.** That makes the
  window rarer, not absent, and rare-and-silent is the worst of both.
- **Do not loosen the delivery assertion to accept `WORKER_LOST`.** The
  measurement is right: the unit is being told the wrong thing.
- Do not change `SUBMIT_TIMEOUT_MS`, the §5b budgets, `statement_timeout`, or
  `retryLimit`.

---

## Part 3 — the fixture

D3's `apps/api/test/submit.reconciler.test.ts` already proves both directions —
a stranded submission recovers, an in-flight one with a live job is left alone.
**It passes today and it did not catch this**, because its in-flight case has a
job in `active`. The case that bit us has **no job row at all**.

So extend it with the window that actually happened: a submission claimed and
not yet visible in the queue. Assert the reconciler leaves it alone, and assert
that a genuinely abandoned one still comes home — a fix that stops recovering
anything would pass a one-sided fixture and re-open the hole D3 closed.

Then prove it end to end where it failed: the forced-queue leg of
`deploy/delivery-test.sh` must return `DRAFT` with `MIN_CASH_COMMENT_REQUIRED`.
Run it more than once and say how many times — this is an intermittent defect,
and one green run is not evidence it is gone.

---

## Out of scope

The rest of the register: the queue start-up latch (F5), the reconciler's
`findJobs` cost (F6), the serial submit worker (F7), the progress board's N+1
(F8), D29 over server-generated strings (F9), container licence inventory (F10),
the failed-submit polling and banner, the liquidity report default period.

**F6 is adjacent and tempting** — the same `findJobs` call. If your fix happens
to remove the full scan, say so; do not take on its performance question here.

## Machine state

Docker is **up** and this checkout's demo stack is running: it holds 8080, 8081,
5432 and 9000, and 8080 cannot move. Run the delivery test on the alternate
ingress port:

```bash
TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh
```

Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1` in a run you hand back.
Do not stop containers you did not start — say so and the orchestrator will free
what you need. You may open the browser and sign in with the demo accounts.

## Acceptance

1. `pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test`
2. A named mechanism for the empty `pgboss.job`, with the evidence that
   distinguishes it from the alternatives.
3. The extended reconciler fixture, both directions, watched red.
4. `TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh` green, **run at least
   twice**, with the count in the report.

## Rules that apply

Root `AGENTS.md` #1, #2 · D28's five hedges and D2's recovery rule
(`apps/api/AGENTS.md`: *a submit that leaves `PROCESSING` behind must be able to
come back*) · D62 · `packages/db/AGENTS.md` — **any new table or column is Ask
first, and this round should need neither.**

**Leave the machine as you found it** — `tools/agent/dispose.sh` from your own
worktree, plus the two `pgboss` connection checks in root `AGENTS.md`.

## Report

Fixed format. What changed, which rule IDs it relies on, and **what you could
not do**. Include the mechanism with its evidence, every watched-red diff, and
how many delivery runs you made.
