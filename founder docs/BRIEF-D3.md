# BRIEF-D3 — a submit that cannot come back, a demo period that expires, and two screens still printing UUIDs

**Revision.** Measured at `a9dc395`, which is local and unpushed together with
eight commits before it; `origin/main` is `0163aae`. The commit adding this
brief sits on top of `a9dc395`, so the tree you read it in is one commit ahead
of the revision named here — that commit is this file and nothing else.

**CI has not run on any of this.** The last CI result is the red delivery job on
`0163aae`. Everything since — G2's diagnostics, UX4's identity endpoint — has
been proven locally only: `deploy/delivery-test.sh` at `TIDE_INGRESS_PORT=18080`
exit 0, `pnpm -F api test` 44 files / 239 tests, web 106, lint and typecheck.

Three parts, one round, in this order. **Part A is the one that matters**; B and
C ride along because they are small and touch files A does not.

---

## Part A — a queued submit that fails on infrastructure never comes back

**This is an Ask-first area (the submission state machine) and the founder has
approved this round.** It stays a danger zone: `apps/api/src/data/` and the
state machine are reviewed line by line, and anything you find beyond the scope
below is **reported, not fixed**.

### What is broken, with the evidence

D2 gave a failed queued submit a way home: a `SubmissionCommitError` is caught,
`recover()` returns the submission to `DRAFT`, and the failure code lands on the
event. That covers **deterministic business** failures.

It does not cover anything else, and the G2 round caught the gap in the act.
Reproduced on 2026-08-18, `pgboss.job` held the submit job `active`,
`retry_count` 1, with:

```
{"code": "57014", "message": "canceling statement due to statement timeout",
 "stack": "... PostgresBindingRepository.resolveBindings
           -> BindingService.materialise
           -> SubmissionCommitService.recalculateSubmission"}
```

`submission_event` for that submission ended at `DRAFT -> PROCESSING` and had
nothing after it.

The chain, each link verified by reading:

1. `57014` is the pool's 30 s `statement_timeout`
   (`packages/db/src/database.ts:38`).
2. It is not `55P03`, so `isPostgresLockTimeout`
   (`apps/api/src/data/submission.repository.ts:97`) does not match it.
3. It is not a `SubmissionCommitError`, so the worker **rethrows**
   (`apps/api/src/submission/submit-queue.service.ts:152-165`).
4. pg-boss retries to `retryLimit: 2` (`submit-queue.service.ts:76`), gives up,
   and **nothing returns the submission from `PROCESSING` to `DRAFT`.**

No event, no failure code, no way for the unit to resubmit. At period close —
when the database is busiest and a 30 s query is least surprising — a unit can
lose its submission and nobody finds out until someone asks why a figure is
missing.

### What to build, and the precedent to copy

**The repo already has the shape of the answer.**
`reconcilePendingExports` (`apps/api/src/export/queue.service.ts:241`) lists
tenants, finds durable rows whose queue ticket is gone, and marks them
`WORKER_LOST` with a log line. Copy that structure; do not invent a second one.

Four things it needs that the submit side does not have yet. **Each is named
because I opened the file and checked — do not assume any of them exists:**

1. **A failure code.** `submissionFailureCodes`
   (`packages/shared/src/submission.ts:16-30`) has thirteen and none of them
   fit. Add one. `submission_event.failure_code` is `TEXT`
   (`packages/db/migrations/0023_submission_event_failure_code.sql`), **so this
   is not a migration.** The web guard in `apps/web/test/vocabulary.test.ts:57`
   enumerates the enum and will fail until the new code has its own Vietnamese
   sentence — that guard is doing its job, give the code a real sentence rather
   than reusing another one.
2. **A way to list tenants from the submission side.**
   `SubmissionRepositoryFactory` (`apps/api/src/submission/types.ts:271-273`)
   has **only** `forTenant`. The export factory's `listTenantIds`
   (`apps/api/src/data/export.repository.ts:161`, `SELECT tenant_id FROM
   tenant`) is the precedent.
3. **A query for stranded submissions.** Per tenant, the submissions sitting in
   `PROCESSING`. The export equivalent is `findPending()`. New query in
   `apps/api/src/data/` — danger zone, tenant filter mandatory (#2, D11).
4. **`findJobs` on the queue client.** The `BossClient` interface in
   `submit-queue.service.ts:24-30` is hand-narrowed and declares only
   `on/start/stop/createQueue/work/send`. The export one declares `findJobs`
   and `schedule` (`export/queue.service.ts:61,63`). Widen the submit one the
   same way; do not import pg-boss types more broadly than the file already
   does.

**The transition already exists — do not add one.** `recoverProcessingFailure`
(`apps/api/src/submission/commit.service.ts:617`) does exactly this job, and
`PROCESSING -> DRAFT` is already in the state machine from D2. Reuse it.

**Where the actor comes from, and this is the part a reconciler cannot borrow
from the export precedent.** `recoverProcessingFailure` calls
`assertActorOwnsSubmission` (`commit.service.ts:88-95`), which compares
`submission.entityId` to `actor.entityId`. A reconciler has **no job payload** —
that is the whole point, the ticket is gone — so the actor must be rebuilt from
the submission's own history: the `userId` on the `submission_event` that wrote
`to_state = 'PROCESSING'` (`getSubmissionEvents`,
`apps/api/src/data/submission.repository.ts:714-723`), and the entity from the
submission itself. **Never invent a system actor**; the person who is told their
submit failed must be the person who made it.

**Run it at start, like the export one, and also on a schedule.** The export
reconcile runs once when the boss starts (`export/queue.service.ts:175`) and the
queue keeps a cron for its own retention (line 180). Start-only is not enough
here: the 57014 case strands a submission while the API is running happily and
no restart is coming. Pick a modest interval, say so in the report, and log
every recovery the way `submit_recovered_to_draft` already does.

### The fixture that decides Part A

Ask of it: *what wrong answer would this still accept?*

- **A stranded submission must be one the queue really has abandoned.** A
  submission that is `PROCESSING` with a live job in `created`/`active`/`retry`
  must be **left alone** — recovering it would race a worker that is about to
  succeed and hand the unit a `DRAFT` that then flips to `SUBMITTED`. Prove
  both directions: one stranded submission recovered, one in-flight submission
  untouched. A fixture that only proves the recovery would accept a reconciler
  that returns everything to `DRAFT`.
- **Prove it with a non-deterministic error, not a business one.** A fixture
  built on `MIN_CASH_COMMENT_REQUIRED` proves D2's path, which already worked.
  Make the recalculation raise something with `code: '57014'` — or kill the job
  row — so the fixture fails if `recover()` is reached through the old branch.
- **The event must carry the new code**, and the submission must be resubmittable
  afterwards. A recovery that returns the state but writes nothing leaves the
  unit staring at a `DRAFT` with no explanation, which is the defect one level
  down.

### Do not, in Part A

- Do not change `statement_timeout`, `retryLimit`, `SUBMIT_TIMEOUT_MS`, or the
  60 s waits in `deploy/delivery-test.sh`. **The measurement found a real
  defect; do not tune the measurement.**
- Do not catch `57014` inside `compareAndSetState` beside `55P03`. It is a
  different failure — the statement was cancelled, not a lock give-up — and
  making it look like a lock timeout would hide it instead of reporting it.
- Do not touch `audit_log`.

---

## Part B — the demo period expires on 08/12/2026, silently

`2026-12` was issued by UX3 precisely because `2026-03` reads as overdue. On
**08/12/2026** the new one starts reading overdue too, and the demo goes back to
where it was with nobody warned.

**Read this before designing the fix, because the obvious fix is impossible.**
`working_calendar` stops at `2026-12-31`, and issuing a 2027 period answers
`CALENDAR_UNAVAILABLE` (`apps/api/src/data/issuance.repository.ts:157`, surfaced
at `apps/api/src/issuance/application.service.ts:50`). Root `AGENTS.md` is
explicit that the 2027 public holidays and Tet dates are **not known and must
not be invented** — "the kind of wrong seed data nobody finds". So "always issue
the current month" cannot be built today, and a round that quietly extends the
calendar to make it work has done the forbidden thing.

**So the deliverable is smaller and honest: make the expiry loud, and derive
while deriving is possible.**

- The demo scripts hardcode the two period codes in four places —
  `tools/demo-up.sh:300`, `:356`, `:486`, and `tools/demo-reset.sh:109` — and
  `apps/api/src/demo/opening-balances.ts:10,15` hardcodes a `validFrom` per
  period. **That is the set; name all of it, not the first one.**
- Derive the demonstration period from today where the calendar allows it.
- When today has moved past what `working_calendar` can serve, the preflight
  must **fail with a sentence that says what to do** — extend the calendar with
  real 2027 dates — rather than bringing up a stack whose board reads overdue.
  A demo that comes up wrong is worse than one that refuses.

The fixture: run the preflight with a clock past the calendar's end and watch it
refuse **with that message**. A preflight that merely exits non-zero is not the
deliverable; the sentence is.

---

## Part C — two screens still print a UUID where a name belongs

Migration `0021` added `app_user.display_name` for exactly this, and its own
comment says why: *"A director reading a signed report sees
00000000-0000-4000-8000-000000000952 where a name belongs."* The approval block
was fixed. **Two screens were not**, and they are a set — name both or the round
repeats J12:

1. **The history table.** `apps/web/src/features/submissions/SubmissionDetail.tsx:474-477`
   renders `t('detail.historyActorTechnical')` beside the raw `event.actor`.
   Its payload `submissionEventSchema`
   (`packages/shared/src/api-contract.ts:310-320`) has `actor` and **no**
   `actorName`. Its query `getSubmissionEvents`
   (`apps/api/src/data/submission.repository.ts:714-723`) selects from
   `submission_event` with no join.
2. **The progress board.** `apps/web/src/features/submissions/SubmissionProgressBoard.tsx:192`
   renders `item.lastEvent.actor` the same way. Its payload is a **different**
   schema, `progressEventSchema` (`packages/shared/src/period-cycle.ts:117-120`),
   filled by a **different** repository — `apps/api/src/data/progress.repository.ts`
   around line 102. Not `issuance.repository.ts`; that file only delegates, and
   a previous round lost a trip to exactly that mistake.

Copy the shape that already works rather than inventing a third: the approval's
`actorName` (`packages/shared/src/api-contract.ts:322-328`, with its comment)
and its query (`apps/api/src/data/submission.repository.ts:1080-1084`,
`.select('display_name')` then `actorName: row?.display_name ?? null`).

**The fallback rule is not negotiable and comes from the migration**: a null
name falls back to the id, **never to an empty string**. "A blank name is worse
than a UUID: the UUID at least says who, illegibly."

The fixture: a null `display_name` on one of the two screens, asserting the id
is still shown. `apps/web/test/administration.test.tsx:40` is the existing
null-name fixture to copy. And assert a **non-null** name on the other screen —
two fixtures that both render null would pass a screen that ignored the name
entirely, which is the mistake this round's predecessor made and had corrected.

---

## Out of scope for all three parts

- The `Quản trị` nav item is visible when signed in as a unit while the API
  restricts `/administration` to `PARENT_APPROVER`. **Unverified** — the screen
  may refuse on its own. Do not investigate it here; if you happen to prove it
  either way, say so in the report and change nothing.
- The hover path of the profile card, which is still only covered by a jsdom
  `mouseEnter` (`founder docs/ux4-screenshots/profile-hover-not-captured.md`).
- Anything in `apps/api/src/data/` beyond the two queries Parts A and C need.
- `audit_log`, snapshot pinning, consolidation.

## Machine state

**8080, 8081, 5432 and 9000 are held right now by the orchestrator's demo
stack.** It comes down on request — **say so and it is done in one message; do
not stop it yourself.** You will need 8080 for Parts B and C, because the seeded
Keycloak realm accepts no other redirect origin.

Run the delivery test on the alternate ingress port, which does not collide:

```bash
TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh
```

Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1` in a run you hand back.

## Acceptance

1. `pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test`
2. Part A's two-direction fixture — stranded recovered, in-flight untouched —
   with the watched-red diff for each.
3. Part B's preflight refusal, with the message quoted.
4. Part C's two fixtures, one null and one not, on the two different screens.
5. `TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh`.
6. **Open the app** for Part C at 1440×900: the history table and the progress
   board both showing a name. One capture per step, named for what is in it; if
   a step cannot be captured, name the file `-not-captured` and say why.

**The browser steps do not require signing in as a new user** — the orchestrator
will bring the stack up already signed in if you ask. Do not attempt to type a
password; stopping on that is correct, and the last round's brief was wrong to
put you in that position.

## Rules that apply

Root `AGENTS.md` #1 (`fact_value` INSERT-only — a recovery writes an event, never
a fact), #2, #10, #12 · D28's five fallbacks and D2's recovery rule
(`apps/api/AGENTS.md`, "A submit that leaves `PROCESSING` behind must be able to
come back") · D29 · `packages/db/AGENTS.md` — **Ask first covers any new table or
column, and Part A needs neither.** If you find yourself writing a migration,
stop and say so.

**Leave the machine as you found it** — `tools/agent/dispose.sh` from your own
worktree, plus the two `pgboss` connection checks in root `AGENTS.md`.

## Report

Fixed format. What changed, which rule IDs it relies on, and **what you could not
do**. Include every watched-red diff, the reconciler's chosen interval and why,
and the revision of `deploy/delivery-test.sh` you built on.
