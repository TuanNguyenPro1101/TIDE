# BRIEF-F63 — tell the truth when a claim is contended

**Version 1.** Packages: `apps/api`, `packages/shared`, `apps/web` (i18n only).
Rules that bind: `AGENTS.md` — the **Ask first** list (`submission` state
machine, authorised below by the founder), rule **#10** (no hardcoded display
strings), and *"a fixture that cannot tell the right answer from the wrong one
is not a fixture."*

## Revision

This is **v1**, written against `21ffcc1` on local `main`. **Run
`git rev-list --count origin/main..HEAD` yourself** rather than trusting a
number here; this brief lands as a commit and is one behind itself the moment
you read it.

The reproduction this round must turn green is **not on `main`**. It is
`c91418f` on the branch `feature/f62-helm-pin`, left deliberately red and
unmerged by F62 Part B. Cherry-pick it onto your branch as your first step.

## Why this round exists

F62 Part B reproduced a real defect deterministically, three runs out of three:

```
F63_BARRIER=winner CAS returned true before event insert; winner held=true
F63_LOSER_EXHAUSTED_BOTH=YES attempts=2 durationsMs=275.4,266.9 winnerHeld=true
F63_LOOKUP_VALUE=undefined
F63_WINNER_COMMITTED_MATCHING=YES
```

Two submits of the same submission arrive together. The winner claims
`PROCESSING` and is still inside its transaction. The loser exhausts both 250 ms
lock windows (`commit.service.ts:533`, `:547`), re-reads the row — still `DRAFT`,
so not the `SUBMITTED` branch at `:551` — and falls into `replayProcessingClaim`
at `:563`. There it looks the event up (`:625`) and finds **nothing**, because
the winner has not committed. The first term of the condition at `:627` is
`conflicted?.tenantId !== submission.tenantId`, and `undefined !== tenantId` is
true, so it throws:

> `CONFLICT` — *"The submit token is already used for a different tenant or
> submission."*

**The assumption is wrong.** An absent event cannot mean the token belongs to
someone else; it means the token has not been used yet. This is contention, and
the code reports it as a tenancy conflict.

What it costs, in order of importance:

1. **The message points the wrong way.** Whoever investigates goes looking for a
   tenant-isolation defect that does not exist.
2. **The user is told a submit failed that actually succeeded.** They see
   *"Hồ sơ đã thay đổi. Hãy tải lại trước khi tiếp tục."* (`i18n.ts:672`),
   reload, and find the submission went through.

No data is corrupted, no state is wrong, and the winner's claim is correct.

## What I verified, so this round does not have to re-derive it

Four facts, each checked against the source. **Check them anyway** — the second
one contradicts what F62's own report said, which is exactly why you should not
take my word for it either.

1. **The fix belongs at one caller, not three.** F62's report named
   `commit.service.ts:563`, `:879` and `:896` as affected. **Only `:563` is.**
   The other two call `compareAndSetState` **without** `lockTimeoutMs`
   (`:874-878`), and `submission.repository.ts:1569` only sets a savepoint and
   `lock_timeout` when that parameter is present — so their `UPDATE` **blocks**
   until the lock is released, which means the winner has committed and the
   event is visible. `:896` is the same: `ON CONFLICT (event_id) DO NOTHING`
   (`submission.repository.ts:1671`) blocks on an uncommitted conflicting row
   rather than returning empty. **Those two are already correct, by the very
   mechanism `:563` gave up in exchange for a time bound.**
2. **Transient conditions in this codebase answer 503, not 409.**
   `QUEUE_UNAVAILABLE` is `SERVICE_UNAVAILABLE` at `api-errors.ts:31`. Follow
   that precedent rather than inventing a status.
3. **The HTTP mapping is exhaustive and will catch you.**
   `COMMIT_ERROR_DEFINITIONS` is typed `Record<SubmissionCommitError['code'],
   ErrorDefinition>` (`api-errors.ts:18`), so adding a code to the union fails
   `pnpm typecheck` until its mapping exists. That is a free guard; do not work
   around it.
4. **`submissionFailureCodes` has no other consumer** than its own zod schema
   (`packages/shared/src/submission.ts:16`, `:34`), so adding a member is
   additive.

## The founder's ruling — 2026-09-05

**Option A, this round.** Distinguish an absent event from a mismatched one, and
answer the absent case with a distinct, retryable code. Three alternatives were
put to the founder and refused, and the reasons matter because they bound this
round:

- **Not a bounded re-read/retry inside the request.** That is a timing patch on
  a timing defect — it narrows the window instead of closing it, and a rarer
  failure is a harder one to diagnose.
- **Not removing the lock timeout so `:563` blocks like the other two.** The
  winner's transaction performs a full server recalculation, so a blocked
  request could hold a connection for seconds against a pool capped at 10 per
  client (F52).
- **Not leaving it.** The demo is unaffected and no data is at risk, but the
  misdirecting message is a debugging cost that lands on whoever is on call.

## The work

**1 — Split the condition in `replayProcessingClaim` (`commit.service.ts:618-637`).**

- `conflicted === undefined` → the token has not been used. Throw the new code.
- `conflicted` present, any field mismatched → keep the existing `CONFLICT` and
  its message unchanged.

**2 — Add the code to the contract.** `SUBMIT_IN_PROGRESS` in
`submissionFailureCodes` (`packages/shared/src/submission.ts:16`). If you have a
better name, rule and record it — but it must name the *condition*, not the
remedy, and it must not read as a failure of the queue, which is a different
thing that already has a code.

**3 — Map it**, in `COMMIT_ERROR_DEFINITIONS`, to `SERVICE_UNAVAILABLE` with
messageKey `submission.error.submitInProgress`.

**4 — Add the Vietnamese string** in `apps/web/src/i18n.ts`, in the
`submission.error` block beside its siblings. It must tell the user two true
things: the submission is being processed, and trying again is the right move.
`queueUnavailable` at `:682` is the tone precedent. Rule #10 — no string outside
i18n.

## The tests, and the trap in them

**The cherry-picked reproduction currently asserts `['CLAIMED', 'REPLAYED']`.
Do not make the fix satisfy that assertion.** Under this ordering a replay is
*impossible* — there is nothing committed to replay — and the only way to
satisfy it would be to make the loser block, which the founder refused.

You need **two** tests, and the second is the one that keeps the first honest:

- **The contended ordering** (the cherry-picked barrier fixture): winner held
  after its CAS and before its event insert; the loser must fail with
  `SUBMIT_IN_PROGRESS`, **not** `CONFLICT` and **not** a replay. Keep the
  barrier and the captured diagnostics; change only the expectation.
- **The uncontended ordering**: the winner commits, *then* the second call
  arrives with the same idempotency key. It must still return `REPLAYED` with
  the winner's event. **This is the control**: a fix that answered
  `SUBMIT_IN_PROGRESS` whenever an event was missing at any point, or that
  broke idempotency generally, passes the first test and fails this one.

Both must be in the default `pnpm -F api test` run and green when you hand back.

## What must not become possible

- **Watched red, both ways.** Revert your change to `commit.service.ts` and show
  the contended test failing with the old `CONFLICT`. Then, with the fix in
  place, show the uncontended test failing if you make the new branch
  unconditional. Paste both.
- **The mismatched-token path must not move.** A token genuinely belonging to
  another submission, actor or comment still answers `CONFLICT` with the
  existing message. Prove it with a fixture that has something to hide: an event
  that exists and mismatches, not an absent one.
- **The early check at `:495` is not in scope and must not change.** It reads
  the event at the top of `claimProcessing` and only throws when one exists and
  mismatches; it is not part of this defect. If you believe it is, stop and say
  so.
- **No assertion weakened, no timeout widened, no test skipped.** In particular
  the 250 ms windows and the fixture's timings stay exactly as they are — this
  round changes what the code *concludes*, never how long it waits.

**A gap I am naming rather than papering over:** this code is reachable only
under a forced interleaving, so it gets no `delivery-test.sh` leg. `AGENTS.md`
says adding a path means adding its proof there, and I am consciously not doing
it — driving this race through a real cluster is not practical, and a leg that
cannot reliably reach the condition would be a guard nobody has watched go red.
The two unit fixtures above are the whole proof. Say in your report that you
agree or disagree.

## Acceptance — machine-readable block first

```
F63_OUTCOME                  = PASS | FAIL | INCOMPLETE
F63_AFFECTED_CALLERS         = <which of :563, :879, :896 you found affected, and how you checked>
F63_CODE_NAME                = SUBMIT_IN_PROGRESS | <other, with the ruling>
F63_HTTP_STATUS              = <status, and the precedent you followed>
F63_CONTENDED_TEST           = PASS | FAIL | NOT_RUN
F63_UNCONTENDED_REPLAY_TEST  = PASS | FAIL | NOT_RUN
F63_MISMATCH_STILL_CONFLICT  = <the fixture, and what it holds that a wrong answer would leak>
F63_WATCHED_RED_OLD_BRANCH   = <output with the fix reverted>
F63_WATCHED_RED_UNCONDITIONAL= <output with the new branch made unconditional>
F63_I18N_KEY                 = <the key and the string>
F63_DELIVERY_LEG             = NOT_ADDED   # with your agreement or disagreement in the report
F63_ASSERTIONS_WEAKENED      = NONE        # anything else is a stop
F63_ERRORS_IN_API_TEST       = <the Errors count; must be 0>
F63_LINT                     = PASS | FAIL | NOT_RUN
F63_TYPECHECK                = PASS | FAIL | NOT_RUN
F63_API_TEST                 = PASS | FAIL | NOT_RUN
F63_WEB_TEST                 = PASS | FAIL | NOT_RUN
```

## Out of scope

`packages/db/` and any migration · `apps/api/src/data/` · `packages/calc-engine/`
· consolidation · the two callers at `:879` and `:896` · the early check at
`:495` · **the SPA retrying automatically.** That last one is a deliberate
exclusion, not an oversight: whether the client re-sends on this code is a
product decision the founder has not made, and this round's job is to make the
server tell the truth. `apps/web` is in scope for **the i18n string only** —
nothing else in that package changes.

## Ask first — stop, do not rule

Only `:563` turns out not to be the affected caller · the fix cannot be made
without touching `apps/api/src/data/` · the uncontended replay test cannot be
made to pass without changing the contended one's meaning · a migration turns
out to be needed.

For ordinary ambiguity, rule and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

## Machine

Free at the time of writing: no containers, no k3d cluster or registry, one
worktree, and 5432, 8080, 8081, 9000 all unbound.

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v
```

Must print `v22.18.0`, in every shell including a background job's. Bring
PostgreSQL up from **your own worktree**; `docker-compose.yml:9` honours
`POSTGRES_HOST_PORT`. This round needs no cluster and should not run the
delivery test.

Before handing back, from your worktree, in this order:

```bash
pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
tools/agent/dispose.sh
```

## Deliverables

The split condition, the new code with its mapping and its i18n string, both
tests green in the default run, both watched-reds pasted, and
`founder docs/REPORT-F63.md` — machine-readable block first, then the rulings,
then **what you could not do**, in those words.
