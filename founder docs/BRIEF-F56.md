# BRIEF-F56 — the submit that was claimed but never queued

> **WITHDRAWN, 2026-09-02, before implementation. Do not run this brief.**
>
> A review returned `NO-GO` with seven blockers and two advisories, and every one
> held on the source. Four of them invalidate the design rather than the wording,
> so the brief is kept as a record of what was tried and why it does not work —
> not as a specification.
>
> **1. An enqueue exception does not prove no job exists.** `boss.send()` runs an
> autocommitted `INSERT` on pg-boss's own pool
> (`pg-boss/dist/manager.js:780-781`), and `submit-queue.service.ts:225` collapses
> every send failure into `QUEUE_UNAVAILABLE`. A connection lost after PostgreSQL
> commits looks identical to one lost before it, so compensating on any rejection
> can roll back a submission a worker really owns. Compensation is defensible only
> for failures known to occur *before* the send, and it cannot close the
> process-death gap between coordinator `:188` and `:197` at all. The brief's
> claim that the round "removes that window" is unsupported.
>
> **2. The spent-token inventory missed the inline path.** With limiter capacity
> available a retry enters `processDraft()`, not `claimProcessing()`, and its own
> existing-event branch (`commit.service.ts:830-856`) returns success with no
> state check. The three replay sites the brief enumerated leave the silent-success
> defect fully intact on the normal path.
>
> **3. The state check the brief called free is unsound.** At `commit.service.ts:604`
> and at the helper calls `:876`/`:893` the loaded `submission` object is a
> pre-CAS snapshot that still reads `DRAFT` while the durable row is `PROCESSING`,
> or belongs to a transaction that lost the claim. Refusing from it would break
> legitimate replay. The "no repository query needed" claim was wrong.
>
> **4. The UI premise was backwards.** `SubmissionDetail.tsx:165-170` sets
> `nextStates = []` while `PROCESSING` — the comment directly above says it is
> never a button the user can invoke. There is **no** `Gửi duyệt` button in that
> state. The immediate retry the brief relied on happens only while the SPA is
> still showing its stale pre-503 `DRAFT` view; after a refresh the user waits for
> the reconciler, watched by a 3-second poll
> (`useSubmissionProcessingPoll.ts`).
>
> The rest held and is worth keeping: site `:104` is correctly excluded from any
> rollback, the three enqueue sites are correctly enumerated, and the
> "`DRAFT` means rolled back" reading of the transition map is sound for the
> current API-managed version.
>
> **Where B2.8 goes instead:** genuine closure is atomic claim-and-enqueue — an
> outbox row written in the same transaction as the `PROCESSING` claim, with a
> dispatcher moving it to pg-boss. That is **Ask first** and crosses into
> `packages/db/`, so it needs founder authorization and a danger-zone review, and
> it is not worth buying while the defect stays bounded and self-healing.

**Version 1.** Measured on `main` at `029698d`. Four commits are unpushed at that
revision and this brief will be the fifth, so it is one commit behind itself the
moment it lands. **Run `git rev-list --count origin/main..HEAD` yourself** rather
than trusting a number written here; two earlier briefs carried a stale count
forward and two reviews caught it.

Package: `apps/api` and `apps/web`. Rules that bind: `AGENTS.md` #1, #5, #6, #10,
D28, R5, R6.

## Revision

This is **v1**, written against `029698d` on local `main`. The last green CI is
`8074eeb` (the F55 merge); since then `main` has gained four documentation
commits — the plan refresh, the `MEMORY.md` curation, the todo file and the
lessons promotion — none of which has been through CI and none of which touches
product source. This brief is the fifth, so it is one commit behind itself.

Run `git rev-list --count origin/main..HEAD` yourself rather than trusting a
number here.

## What this round is

B2.8. `claimProcessing` commits `PROCESSING` in one transaction
(`apps/api/src/submission/submit-coordinator.service.ts:188`) and the pg-boss row
is inserted in the next statement (`:197`). When the second one fails the caller
gets HTTP 503 and the submission reads `PROCESSING` while no job exists.

**Most of what the plan used to say about this is no longer true, and you should
know what is actually broken before you change anything.** Verified on the source
on 2026-09-02:

- F53 added a **periodic reconciler**, every 60 s
  (`submit-queue.service.ts:359`), not only one that runs after boss start. It
  enumerates tenants and queries `findPendingProcessing()`, so **any pod with a
  healthy boss recovers a row stranded by a different pod**.
- Recovery is `PROCESSING → DRAFT` (`commit.service.ts:648`) with the event
  carrying `WORKER_LOST`. It does **not** resubmit. The SPA shows a Vietnamese
  banner for it (`apps/web/src/i18n.ts:417`).
- **Pressing `Gửi duyệt` again recovers immediately.** With the state at
  `PROCESSING`, `submit()` takes the `wasProcessing` branch and
  `ensureProcessingHandoff` (`:104`) enqueues. Two fixtures already lock this in:
  `apps/api/test/submit.fallbacks.test.ts:270` and `:295`.
- The button is still offered at `PROCESSING`
  (`apps/web/src/features/submissions/SubmissionDetail.tsx:168-170`) and the 503
  string already invites a retry (`i18n.ts:673`).

So the defect that remains is **narrow**: between the failure and the user's next
press, the submission reads `PROCESSING` while nothing owns it. No data is lost,
no figure is wrong, the audit chain is intact. This round removes that window; it
is a correctness-of-display fix, not a data-integrity fix, and the report must
not describe it as one.

## The trap, and it is the whole round

The obvious implementation — roll the state back to `DRAFT` when the enqueue
fails — **introduces a worse defect than it removes** unless the claim token is
also spent.

The SPA mints one idempotency key per submission and keeps it until the state
reaches `SUBMITTED` (`apps/web/src/App.tsx:349`, cleared at `:355`; also cleared
when the selected submission changes, `:213`). After a failed handoff the user
presses the same button with the **same key**. With a naive rollback:

1. State is `DRAFT`, so `submit()` takes the DRAFT branch and calls
   `claimProcessing` with the old key.
2. The key's `DRAFT → PROCESSING` event still exists — `submission_event` is
   append-only — so `claimProcessing` returns `kind: 'REPLAYED'`.
3. `ensureProcessingHandoff` reads the state, sees `DRAFT` rather than
   `PROCESSING`, and **does not enqueue**.
4. The call returns success carrying the old claim event.

The submission then sits in `DRAFT` forever while the user has been told the
submit worked. **That is a silent loss of a submission at a month-end deadline**,
and it is strictly worse than the `PROCESSING` window this round exists to close.

Your first deliverable is the fixture that catches it, and you write it **before**
the fix. See "Order of work".

## Scope

### In scope

**1 — Roll back at the two sites where this request made the claim.**

`submit-coordinator.service.ts:126` (`claimAfterTimeout`, after a
non-`REPLAYED` claim) and `:197` (the load-shed path, after a non-`REPLAYED`
claim). At both, when `this.queue.enqueue(job)` throws, call
`commit.recoverProcessingFailure(submissionId, actor, 'QUEUE_UNAVAILABLE')`
before the error propagates.

`PROCESSING → DRAFT` is already a declared transition
(`packages/shared/src/submission.ts:70`) and `recoverProcessingFailure` already
exists, so this adds **no** state-machine transition. If you conclude otherwise,
**stop** — the state machine is `AGENTS.md` **Ask first**.

**The rollback must never replace the error the caller sees.** If
`recoverProcessingFailure` itself throws — it will, legitimately, if a competing
transaction moved the row on — log it and re-throw the original
`QUEUE_UNAVAILABLE`. A rollback failure that surfaces as `CONFLICT` would tell
the user something false about why their submit failed.

**2 — Do not roll back at site 1, and say why in the report.**

`ensureProcessingHandoff` (`:104`) enqueues a submission that was **already**
`PROCESSING` when the request arrived. This request did not create that state and
may not own it. Rolling back there would let one caller undo a claim another
request or pod is still working. Leave it, and write the argument in the report
in your own words — if you disagree with the argument, **stop and say so** rather
than changing it.

**3 — Refuse a spent claim token at the server.**

The SPA fix alone is not enough: any other client reusing the key would hit the
same silent no-op. `claimProcessing` and `replayProcessingClaim` return
`kind: 'REPLAYED'` at **three** token-replay sites — `commit.service.ts:509`,
`:604` and `:638`. At each, when the submission's current state is `DRAFT`, the
claim that token names is no longer in effect and must not be replayed. Refuse
with a distinct error code instead.

The reasoning you are relying on, stated so you can check it rather than take
it: a live claim implies state `PROCESSING`, because `claimProcessing` sets it
atomically. `PROCESSING → DRAFT` is the only transition out of `PROCESSING` that
lands on `DRAFT`, `APPROVED → DRAFT` is refused at `commit.service.ts:145` and
has no `supersedes_id` writer anywhere in `apps/api/src`, and `RETURNED` does not
lead to `DRAFT`. So within one version, `DRAFT` plus an existing claim event for
that token means the claim was rolled back. **Verify this on the transition map
before you rely on it.** If it does not hold, stop.

This needs **no repository query and no new column** — the state is already
loaded inside each of those branches. If you find yourself adding a method to
`apps/api/src/data/`, **stop**: that is a danger zone and a different round.

**One implementation, three call sites.** Put the check in one place all three
reach, and prove each site separately. This project's recurring failure is fixing
one copy of a rule and leaving the second; here there are three.

**Line `:550` is not one of them.** That `REPLAYED` return fires when
`current?.state === 'SUBMITTED'` — the competing inline transaction won and the
submit genuinely succeeded. It must keep working unchanged, and a fixture must
prove you did not blanket-apply the check to it.

**4 — The new error code, end to end.**

A new submission failure code, through the contract and to the screen:
`packages/shared/src/index.ts` (or the submission module beside
`submission.ts:30`, whichever the existing codes use — match the neighbour, do
not invent a second home), `apps/api/src/http/api-errors.ts` with a considered
HTTP status, and a Vietnamese string in `apps/web/src/i18n.ts`. Rule #10: no
hardcoded display string, and the string must tell the user to press `Gửi duyệt`
again — that is the action that fixes it.

**5 — The SPA spends its own token.**

`apps/web/src/App.tsx` must clear `submitIdempotencyKey.current` when a submit
fails in a way that rolled the submission back — at minimum on
`QUEUE_UNAVAILABLE` and on the new code — so the next press mints a fresh token
and never carries a spent one.

### Explicitly out of scope — do not touch

`packages/db/`, `apps/api/src/data/`, `packages/calc-engine/`, the reconciler and
its 60 s cadence and 120 s grace, the `submissionTransitionMap`, `/readyz` and
the heartbeat, the submit and export drain knobs, the admission ceiling, demo
seed data, `demo-up.sh`, and `founder docs/UAT.md`.

A defect found in a danger zone is **reported, not fixed**.

## Order of work — the regression fixture comes first

This is not a suggestion about style; it is the round's main control.

1. Write the fixture that fails on the naive rollback: enqueue fails at the
   load-shed site, then a **second `submit()` with the same idempotency key**
   must end with the job enqueued (or with an error the SPA can act on) and must
   **never** return success while the submission is `DRAFT` and nothing is
   queued.
2. Implement the rollback **without** the spent-token refusal.
3. **Watch that fixture go red.** Paste the failure. A green fixture here means
   it cannot tell the two implementations apart and must be rewritten before you
   go on.
4. Then implement the spent-token refusal and the SPA change, and watch it go
   green.

Report all four steps. Step 3 is the deliverable that proves the round
understood the trap; the fix without it is unreviewable.

## The two existing fixtures you will have to change

`submit.fallbacks.test.ts:270` ("replays a failed timed-out handoff through site
3") asserts `fixture.state()` is `'PROCESSING'` after the failed handoff and that
a same-token retry replays the original claim event. `:295` does the same for
site 2, and reaches its retry by forcing `fixture.setSummaryStates(['DRAFT'])`.

Both describe the behaviour this round deliberately changes, so both will need
editing — and **editing a test so a change passes is the single easiest way to
ship a defect**. For each one, the report must give: the old assertion quoted,
the new assertion, and one sentence on why the old one no longer describes
correct behaviour. If you find a third test that has to change, apply the same
rule to it. If you find yourself deleting a test rather than restating it, stop
and say why.

While you are in `:295`: `setSummaryStates(['DRAFT'])` models a state the product
does not reach today after a failed load-shed handoff, where the row is left at
`PROCESSING`. Say in the report whether that fixture was proving what its name
claims. That is an observation to record, not a defect to chase.

## Acceptance — report these as a machine-readable block, first thing

Use `NOT_RUN` for anything you did not reach. Never report success for partial
work.

```
F56_ROLLBACK_SITES            = <the two line references you changed>
F56_SITE1_UNCHANGED           = YES | NO
F56_ORIGINAL_ERROR_PRESERVED  = YES | NO
F56_SPENT_TOKEN_SITES         = <three line references>
F56_SUBMITTED_SHORTCIRCUIT_INTACT = YES | NO
F56_NAIVE_FIX_RED             = YES | NO   # step 3, with the pasted failure
F56_NEW_CODE                  = <code name> / <HTTP status> / <i18n key>
F56_SPA_TOKEN_CLEARED_ON      = <the failure codes that clear the key>
F56_TESTS_CHANGED             = <file:line list, each with its justification below>
F56_RECONCILER_UNCHANGED      = YES | NO   # F53 fixtures still green, untouched
F56_DATA_LAYER_UNTOUCHED      = YES | NO
F56_LINT_TYPECHECK_TEST       = PASS | FAIL
```

Then, in prose: the site-1 argument in your own words, each changed test with its
justification, the `:295` observation, and **what you could not do**, in those
words.

## Ask first, and stop rather than rule

Ordinary ambiguity you decide and record as
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

**Stop** if: the fix needs a new state-machine transition; it needs a change under
`apps/api/src/data/` or `packages/db/`; the `DRAFT`-means-rolled-back argument in
scope item 3 does not hold on the transition map; or this brief contradicts
itself or `AGENTS.md`. A correct stop is the protocol working and the cost is
mine, not yours.

## Machine

Free, and I checked rather than assumed at `029698d`: nothing listening on 5432,
8080, 8081, 9000 or 15432, `docker ps` empty, one worktree.

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v
```

Must print `v22.18.0`, in **every** shell including a background job's.

This round needs no k3d cluster and no delivery test. The integration tests in
`apps/api/test` need PostgreSQL; bring it up from **your own worktree**, never
the primary checkout, so `tools/agent/dispose.sh` can take it down again.

Before you hand back, from your worktree:

```bash
pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

and the `pgboss` client-address query from `AGENTS.md`. One address is correct;
two means a stray process is eating your jobs.

## Deliverables

- The coordinator rollback at the two claim sites, with the original error
  preserved.
- The spent-token refusal, one implementation, three proven call sites, with
  `:550` proven intact.
- The new code through contract, HTTP mapping and i18n.
- The SPA token clearing.
- The regression fixture, watched red against the naive implementation.
- The two rewritten fixtures, each justified.
- `founder docs/REPORT-F56.md` — the machine-readable block first, then the prose
  above.
