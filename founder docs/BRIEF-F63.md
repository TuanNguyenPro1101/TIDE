# BRIEF-F63 — say the submission is busy, because that is all we can see

**Version 4.** Packages: `apps/api`, `packages/shared`, `apps/web` (i18n only),
`deploy`.
Rules that bind: `AGENTS.md` — the **Ask first** list (`submission` state
machine, authorised by the founder), rule **#10**, the delivery-test rule at
`AGENTS.md:442`, and *"a fixture that cannot tell the right answer from the
wrong one is not a fixture."*

## Revision

This is **v4**, written against `9cee08a` on local `main`. **Run
`git rev-list --count origin/main..HEAD` yourself.**

The reproduction this round must turn green is **not on `main`**: `c91418f` on
`feature/f62-helm-pin`, left deliberately red and unmerged by F62 Part B.
Cherry-pick it onto your branch as your first step.

Two review rounds returned `NO-GO` — six blockers on v1, four on v2. **All ten
held against the source.** Between them they refuted this brief's headline
twice: v1 claimed an absent event proves the token is unused, and v2 claimed a
failed claim proves a competing submit. Neither is true. **v4 is my own
checklist finding**, not a third review's.

## Changed from v1

- **v1 said an absent event "cannot mean the token belongs to someone else".**
  `submission_event.event_id` is a global `UUID PRIMARY KEY`
  (`0006_submission_workflow.sql:60`) and `getSubmissionEventById` filters by
  tenant (`submission.repository.ts:1413`), so a committed foreign-tenant event
  returns `undefined` — as the comment at `commit.service.ts:588-590` says.
- **The fix moved out of the shared helper**, which three call sites reach, two
  of them on v1's own out-of-scope list.
- **v1's control never reached the code it guarded** (early lookup at `:495`).
- **v1 said `submissionFailureCodes` has no other consumer.** It does, and v1
  would have reddened `pnpm -F web test`.
- **v1 was wrong about the fixture file**, and dropped the delivery leg without
  trying.

## Changed from v2

- **The code no longer claims a submit is in progress, because the call site
  cannot see one.** `compareAndSetState` returns the same `false` for *zero rows
  matched* (`submission.repository.ts:1587`) and *lock timeout* (`:1594`), so
  two false results do not prove two lock timeouts. And a non-submit holder can
  own the row: `refreshConsolidationInputs` takes `FOR UPDATE` on an editable
  consolidated submission and leaves it `DRAFT` (`:1492`). The code is now
  **`SUBMIT_CONTENDED`** and says only what is observable.
- **v2's "one extra round trip" was false**, and the correction is a founder
  decision recorded below rather than a fix.
- **The delivery recipe is specified exactly.** v2 said "set the limiter to 1
  through the existing upgrade helper"; that helper takes **two** arguments
  (`delivery-test.sh:3300-3302`) and the only precedent passes
  `upgrade_submit_timeout 1 1` (`:991`) — a 1 ms submit timeout, which routes
  the winner into its own `claimAfterTimeout` and destroys the ordering.
- **v2's delivery watched-red proved nothing.** "Break the assertion and show it
  red" only shows that a false assertion fails. It is now a fixture negative.
- **The acceptance block gates every required proof**, not only the ones already
  shaped `PASS | FAIL | NOT_RUN`.
- **The new code goes in its own transient union**, not the persisted D2
  vocabulary.

## Changed from v3

- **v3's predicate was still too wide, and it would have swallowed a real
  conflict inside our own tenant.** v3 said: answer the new code when both CAS
  attempts failed and the row still reads `DRAFT`. But that state is also
  reached when the idempotency key belongs to **a different submission in our
  own tenant** — a case the lookup *can* see and that answers `CONFLICT` today,
  correctly and usefully. Under v3 the user would have been told to retry a
  token that is genuinely taken, forever. The predicate now also requires the
  lookup to return **nothing**.
- **A fourth test exists because of that.** Tests 1–3 of v3 would all have
  passed a fix built on v3's wider predicate, so v3 had no fixture that could
  tell the two apart.
- **The founder confirmed the residual foreign-token tradeoff** on 2026-09-05.
  It is recorded as a decision, not as a question.

## Why this round exists

F62 Part B reproduced a real defect deterministically, three runs of three:

```
F63_BARRIER=winner CAS returned true before event insert; winner held=true
F63_LOSER_EXHAUSTED_BOTH=YES attempts=2 durationsMs=275.4,266.9 winnerHeld=true
F63_LOOKUP_VALUE=undefined
F63_WINNER_COMMITTED_MATCHING=YES
```

Two submits of one submission arrive together. The winner claims `PROCESSING`
and is still inside its transaction. The loser's two CAS attempts fail, it
re-reads the row — still `DRAFT`, so not the `SUBMITTED` branch at
`commit.service.ts:551` — and calls `replayProcessingClaim` at `:563`. The
lookup at `:625` finds nothing, and the loser is told:

> `CONFLICT` — *"The submit token is already used for a different tenant or
> submission."*

That points at a tenancy defect that does not exist, and tells the user a submit
failed that actually succeeded. No data is corrupted.

## What the call site can and cannot see

This is the centre of the round, and both earlier versions got it wrong.

**Wanted:** *another submit currently owns this submission.*
**Observable at `:541-563`:** *two `compareAndSetState` calls returned `false`,
and the latest read of the row says `DRAFT`.*

They are not the same quantity:

- a `false` CAS is returned both when **no row matched** (`:1587`) and when the
  **lock timed out** (`:1594`), and the caller cannot tell them apart;
- the row lock can be held by something that is **not a submit** —
  `refreshConsolidationInputs` takes `FOR UPDATE` and leaves the row `DRAFT`
  (`:1492`);
- the holder may have **rolled back** between the second attempt and the final
  read, so by the time we answer, nothing is in progress at all.

**So the code must be named and worded for the observable condition, not the
inferred one.** `SUBMIT_CONTENDED`: this submission was concurrently busy;
retrying with the same key is the right move. It must not say a submit is
running, because we do not know that.

The correctness argument for the *placement* is unaffected: `:563` is the only
site that arrives after bounded lock attempts with the row still `DRAFT`.
`:879` and `:896` pass no `lockTimeoutMs` (`:874-878`), and
`submission.repository.ts:1569` only arms the timeout when that parameter is
present; `ON CONFLICT (event_id) DO NOTHING` (`:1671`) blocks on an uncommitted
row rather than returning empty. When those two see `undefined`, the winner has
committed, so absence there really does mean a foreign tenant — which is why
their behaviour must not change.

**This depends on Read Committed.** The repository neither sets nor asserts an
isolation level. Record what you observed.

## The founder decision this round is built on — 2026-09-05

A foreign tenant can own the token *while* the local row is contended. v2 said
that costs one extra round trip. **It does not.** Two orderings, both traced on
the source:

1. **Same key.** The local holder's own event insert loses to the committed
   foreign event, the inline condition at `:591-604` throws `CONFLICT`, and its
   transaction rolls the row back to `DRAFT`. A retry arriving before that
   rollback gets another `SUBMIT_CONTENDED`; one arriving after gets the
   intended `CONFLICT`. **The number of contention answers depends on retry
   timing and is not bounded to one.**
2. **Different local token.** The holder commits `PROCESSING`. A retry with the
   foreign token then fails `assertTransition` (`:527`, throwing at `:131-137`)
   with **`ILLEGAL_TRANSITION`** — not the token conflict at all.

So the honest statement is: **a generic contention answer can delay the
foreign-token diagnosis, and in ordering 2 replaces it with a different error.**

**The founder confirmed this on 2026-09-05 and the round proceeds on that
basis** — do not stop to re-ask it. The alternative — a tenant-agnostic existence probe so the code can tell the two
apart — lives in `apps/api/src/data/`, is a danger zone, and means one tenant's
request reading another tenant's row. **It is not in this round.** The practical
trigger for the defect is a user double-clicking their own submit, where the
token is the same and local; the foreign-token case needs a UUID collision
across tenants, which is closer to a deliberate act than an accident.

## The work

**1 — Answer at the call site, not in the helper, and only on this predicate.**

In `claimProcessing`, after both CAS attempts have failed and `current` has been
re-read (`commit.service.ts:541-549`), answer the new code **only when both of
these hold**:

- `current?.state === 'DRAFT'` — the row has not moved, so this is not the
  `SUBMITTED` replay at `:551`; **and**
- `getSubmissionEventById(idempotencyKey)` returns **`undefined`** — as far as
  this tenant can see, the token has not been used.

Otherwise fall through to `replayProcessingClaim` exactly as today.

**The second condition is not optional and it is the reason this is v4.** The
first alone is also true when the token belongs to **a different submission in
our own tenant** — an event the lookup *can* see, which answers `CONFLICT` today
and should keep doing so. Without the lookup, this round would tell a user to
retry a token that is genuinely taken, and the retry could never succeed.

Doing the lookup at the call site costs one extra `SELECT` on a path that has
already spent 500 ms, and it keeps `replayProcessingClaim` byte-identical.

**`replayProcessingClaim` (`:618-637`) and its inline twin (`:591-604`) must not
change at all.** Both keep meaning *absent-or-mismatched ⇒ `CONFLICT`*, which is
correct at every ordering that reaches them. If your change alters what `:879`
or `:896` return, it is the wrong change.

**2 — Put the code in its own transient union, not the persisted vocabulary.**
`submissionFailureCodes` (`packages/shared/src/submission.ts:16`) is the **D2
persisted** submit-failure vocabulary written onto events; this code is a
transient HTTP result and is never persisted. Widen
`SubmissionCommitError['code']` to admit a small transient union alongside
`SubmissionFailureCode`. `COMMIT_ERROR_DEFINITIONS` (`api-errors.ts:18`) is a
`Record` over that type, so the compiler will demand the mapping — do not work
around it.

This choice also removes an i18n string nobody would ever see: **only**
`submission.error.submitContended` is then required, and **not**
`detail.submitFailure.*`, because `apps/web/test/vocabulary.test.ts:59-60`
enumerates the persisted enum only. **Verify that yourself** — if the transient
union turns out to cost more than the unused string, rule the other way and
record it, adding *both* keys.

**3 — Map it** to `SERVICE_UNAVAILABLE`, following `QUEUE_UNAVAILABLE`
(`api-errors.ts:31`), messageKey `submission.error.submitContended`.

**4 — Add the Vietnamese string** in the `submission.error` block beside
`queueUnavailable` (`apps/web/src/i18n.ts:682`), whose tone is the precedent. It
must say the submission is busy and retrying is right — **not** that a submit is
running. Rule #10.

## The tests: four, and two of them are controls

**1 — The contended ordering.** Cherry-picked from `c91418f`. Its current red is
an **uncaught rejection that accepts any exception**, so replacing it is not
optional: assert **exactly** `SUBMIT_CONTENDED`. Keep the barrier, the winner
assertions, the event-identity check and the timing diagnostics untouched.

**2 — The uncontended ordering, reaching the helper.** The obvious version is
useless: if the winner commits first, the second call returns `REPLAYED` from
the early lookup at `:495` and never reaches the helper, so an implementation
that always threw the new code would pass. The test must get past `:495` with
the event still absent, pause **before** the loser's CAS, let the winner commit,
then resume — so the loser reaches the helper and sees the now-visible matching
event and returns `REPLAYED`. A review judged this constructible by adding a
`beforeCompareAndSet` hook to `c91418f`'s existing proxy. **If you cannot build
it, stop and say so** — without it this round has no control.

**3 — The foreign-tenant token still answers `CONFLICT`, on its own path.** Use
the cross-tenant collision this file was built for (`:12-16`). That fixture does
**not** contend the row: its CAS succeeds, its event insert loses to tenant B's
committed row, and the inline copy at `:591-604` answers `CONFLICT`. It must
stay green **untouched**, which is what proves the inline copy is unaffected.
Record which caller it reached; do not claim it covers `:879` and `:896`
behaviourally when it does not.

**4 — An in-tenant token owned by a different submission, while our row is
contended, still answers `CONFLICT`.** This is the fixture that makes the
predicate discriminating, and without it tests 1–3 all pass a fix that answers
the new code on `DRAFT` plus a failed CAS alone. Build the contended ordering of
test 1, but let the idempotency key already belong to **another submission in
the same tenant**. The lookup finds it, the fields mismatch, and the answer must
be `CONFLICT` — never `SUBMIT_CONTENDED`, because retrying that token can never
succeed.

All four in the default `pnpm -F api test` run and green at handback.

## The delivery leg

This is the only thing that proves the HTTP status, the response body, the
controller assembly and the ingress path; the unit tests prove only which
exception the service throws.

- `upgrade_submit_timeout 15000 1` — **both** arguments
  (`delivery-test.sh:3300-3302`). **Not `1 1`**, the shape at `:991`: a 1 ms
  submit timeout routes the winner into its own `claimAfterTimeout` before the
  loser arrives and destroys the ordering. Restore `15000 4` afterwards and
  prove it restored.
- Hold an uncommitted insert of the chosen `submission_event.event_id`, and
  **prove that insert completed before starting the winner**.
- Start the winner through the ingress: it takes the limiter slot, claims
  `PROCESSING`, then blocks on its idempotent event insert. **Observe that wait
  in `pg_stat_activity`** — do not infer it from timing.
- Send the loser with the same key; assert **HTTP 503** and body code
  `SUBMIT_CONTENDED`, exactly.
- Roll back the holder, prove the winner succeeds, and prove exactly one
  matching event remains.

**The negative is a fixture, not a broken assertion.** Feed the response
validator a recorded **old** `409` / `CONFLICT` body and require it to reject
that fixture. "Break the assertion and watch it fail" shows only that a false
assertion fails; it does not show the leg reached the intended branch.

**If you cannot make this deterministic, stop and report what you tried.** A
flaky leg in the delivery test is worse than none, and that stop is a legitimate
outcome I will act on rather than push back.

## What must not become possible

- **Three watched-reds, all pasted**: revert the change and show test 1 failing
  with the old behaviour; make the new branch fire on `DRAFT` plus a failed CAS
  alone, without the lookup, and show test 4 red — then drop the state check and
  show test 2 red; run the delivery validator against the old-`409` fixture and show it
  rejected.
- **`:879` and `:896` unchanged** — proved by unchanged source plus both helper
  arms exercised, not asserted.
- **No assertion weakened, no timeout widened, no test skipped.** The two 250 ms
  windows and the fixture timings stay exactly as they are; this round changes
  what the code *concludes*, never how long it waits.
- **The early check at `:495` does not change.**

## Acceptance — machine-readable block first

**`F63_OUTCOME = PASS` only when every field below whose values are
`PASS | FAIL | NOT_RUN` or `YES | NO | NOT_RUN` reads `PASS` or `YES`,
`F63_ISOLATION_OBSERVED = READ COMMITTED`, `F63_ASSERTIONS_WEAKENED = NONE`,
`F63_ERRORS_IN_API_TEST = 0`, and `F63_DELIVERY_CLUSTER_RUNS >= 1`.** Any
required `NOT_RUN` makes it `INCOMPLETE`. Anything else is `FAIL`. Evidence goes
in the `_EVIDENCE` fields and never in a terminal one.

```
F63_OUTCOME                     = PASS | INCOMPLETE | FAIL
F63_AFFECTED_CALLER_CONFIRMED   = YES | NO | NOT_RUN
F63_HELPER_UNCHANGED            = YES | NO | NOT_RUN
F63_HELPER_UNCHANGED_EVIDENCE   = <how you proved it>
F63_ISOLATION_OBSERVED          = <the level read from the session>
F63_CODE_NAME                   = SUBMIT_CONTENDED | <other, with the ruling>
F63_CODE_HOME                   = transient union | persisted union, with the ruling
F63_HTTP_STATUS                 = <status, and the precedent followed>
F63_TEST_CONTENDED              = PASS | FAIL | NOT_RUN
F63_TEST_UNCONTENDED_VIA_HELPER = PASS | FAIL | NOT_RUN
F63_TEST_FOREIGN_TENANT         = PASS | FAIL | NOT_RUN
F63_TEST_INTENANT_MISMATCH      = PASS | FAIL | NOT_RUN
F63_RED_1_REVERTED_SOURCE       = PASS | FAIL | NOT_RUN
F63_RED_2_UNCONDITIONAL_BRANCH  = PASS | FAIL | NOT_RUN
F63_RED_3_OLD_409_FIXTURE       = PASS | FAIL | NOT_RUN
F63_WATCHED_RED_EVIDENCE        = <output for all three>
F63_DELIVERY_LEG                = PASS | FAIL | NOT_RUN
F63_DELIVERY_SETTINGS           = <the exact upgrade_submit_timeout arguments, both ways>
F63_DELIVERY_SETTINGS_RESTORED  = YES | NO | NOT_RUN
F63_DELIVERY_WAIT_OBSERVED      = YES | NO | NOT_RUN
F63_DELIVERY_CLEANUP            = YES | NO | NOT_RUN
F63_DELIVERY_CLUSTER_RUNS       = <count; must be at least 1>
F63_I18N_KEYS                   = <every key you added, and its string>
F63_WEB_VOCABULARY_TEST         = PASS | FAIL | NOT_RUN
F63_ASSERTIONS_WEAKENED         = NONE
F63_ERRORS_IN_API_TEST          = <the Errors count; must be 0>
F63_LINT                        = PASS | FAIL | NOT_RUN
F63_TYPECHECK                   = PASS | FAIL | NOT_RUN
F63_API_TEST                    = PASS | FAIL | NOT_RUN
F63_WEB_TEST                    = PASS | FAIL | NOT_RUN
```

## Out of scope

`packages/db/` and any migration · `apps/api/src/data/` · `packages/calc-engine/`
· consolidation · **the bodies of `replayProcessingClaim` (`:618-637`) and its
inline twin (`:591-604`)** · the early check at `:495` · **the tenant-agnostic
existence probe** · **the SPA retrying automatically**, a product decision the
founder has not made. `apps/web` is in scope for **i18n only**; `deploy` for
**the delivery leg only**.

## Ask first — stop, do not rule

The founder decision above turns out to cost more than it says · the
uncontended-via-helper ordering cannot be constructed · the fix cannot be made
without touching `replayProcessingClaim`, `apps/api/src/data/`, or a migration ·
the delivery leg cannot be made deterministic.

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
`POSTGRES_HOST_PORT`.

The delivery leg needs a cluster. **Helm is pinned to 3.21.4 and
`delivery-test.sh` refuses any other major** (F62) — install it into a temporary
directory if your machine runs helm 4. Prefer one owned cluster run; if you run
the delivery test more than once, check `k3d cluster list` and
`k3d registry list` **by hand** before handing back and report what you found.
Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

Before handing back, from your worktree, in this order:

```bash
pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
tools/agent/dispose.sh
```

## Deliverables

The call-site branch with the helper untouched, the new code in its own union
with its mapping and i18n string, four tests green in the default run, the
delivery leg with its settings restored, all three watched-reds pasted, and
`founder docs/REPORT-F63.md` — machine-readable block first, then the rulings,
then **what you could not do**, in those words.
