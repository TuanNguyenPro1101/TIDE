# BRIEF-F63 — tell the truth when a claim is contended

**Version 2.** Packages: `apps/api`, `packages/shared`, `apps/web` (i18n only),
`deploy`.
Rules that bind: `AGENTS.md` — the **Ask first** list (`submission` state
machine, authorised below by the founder), rule **#10**, the delivery-test rule
at `AGENTS.md:442`, and *"a fixture that cannot tell the right answer from the
wrong one is not a fixture."*

## Revision

This is **v2**, written against `1b21433` on local `main`. **Run
`git rev-list --count origin/main..HEAD` yourself** rather than trusting a
number here.

The reproduction this round must turn green is **not on `main`**. It is
`c91418f` on the branch `feature/f62-helm-pin`, left deliberately red and
unmerged by F62 Part B. Cherry-pick it onto your branch as your first step.

A review returned `NO-GO` on v1 with six blockers. **All six held**, and the
first one refuted v1's central sentence.

## Changed from v1

- **v1's premise was false, and the refutation was written three lines above the
  code v1 cited.** v1 said an absent event "cannot mean the token belongs to
  someone else". `submission_event.event_id` is a **global** `UUID PRIMARY KEY`
  (`0006_submission_workflow.sql:60`) and `getSubmissionEventById` filters by
  tenant (`submission.repository.ts:1413`), so a **committed foreign-tenant
  event returns `undefined`** — and the comment at `commit.service.ts:588-590`
  says exactly that. v1 would have downgraded a genuine cross-tenant token
  collision to a retryable 503.
- **The fix moved out of the shared helper.** v1 told the round to split the
  condition inside `replayProcessingClaim`, which is reached from three call
  sites — so it would have changed `:879` and `:896`, which v1's own out-of-scope
  list forbade. v2 puts the new answer at `:563` alone and leaves the helper's
  meaning untouched.
- **The control did not reach the code it guarded.** v1's uncontended test
  returns `REPLAYED` from the early lookup at `:495` and never calls the helper,
  so a fix that always threw the new code would have passed both v1 tests.
- **v1's claim that `submissionFailureCodes` has no other consumer was wrong**,
  and it would have turned `pnpm -F web test` red — the command v1 itself put in
  the handback sequence. `apps/web/test/vocabulary.test.ts:59-60` enumerates
  `submissionFailureCodeSchema.options` and requires `detail.submitFailure.<CODE>`
  for every one. I grepped the array name and missed the schema name.
- **"Change only the expectation" was wrong about the file.** `c91418f` deletes
  the `['CLAIMED', 'REPLAYED']` assertion; its red is an **uncaught rejection**
  that accepts any exception from the loser.
- **The delivery leg is back in.** v1 declared it impractical without trying;
  the review supplied a deterministic recipe built on an existing knob.
- **The acceptance block is fail-closed**, with terminal fields separated from
  evidence text.

## Why this round exists

F62 Part B reproduced a real defect deterministically, three runs of three:

```
F63_BARRIER=winner CAS returned true before event insert; winner held=true
F63_LOSER_EXHAUSTED_BOTH=YES attempts=2 durationsMs=275.4,266.9 winnerHeld=true
F63_LOOKUP_VALUE=undefined
F63_WINNER_COMMITTED_MATCHING=YES
```

Two submits of one submission arrive together. The winner claims `PROCESSING`
and is still inside its transaction. The loser exhausts both 250 ms lock windows
(`commit.service.ts:533`, `:547`), re-reads the row — still `DRAFT`, so not the
`SUBMITTED` branch at `:551` — and calls `replayProcessingClaim` at `:563`. The
lookup at `:625` finds nothing, because the winner has not committed, and the
loser is told:

> `CONFLICT` — *"The submit token is already used for a different tenant or
> submission."*

That message points at a tenancy defect that does not exist, and it tells the
user a submit failed that actually succeeded. No data is corrupted and the
winner's claim is correct.

## The ambiguity this round must respect

**An absent event has two meanings, and they need different answers.**

| Why the lookup returned nothing | Correct answer |
|---|---|
| the winner is mid-transaction and has not committed | contention — retry with the same key |
| **a different tenant owns the token** (global PK, tenant-scoped read) | `CONFLICT`, unchanged |

So the discriminator is **not** the absent event. It is *how the caller got
there*: only `:563` arrives after **two lock timeouts on this tenant's own row,
with the row still `DRAFT`** — positive evidence that a competing transaction
holds that row now. `:879` and `:896` arrive with no lock timeout at all,
because their `compareAndSetState` (`:874-878`) passes no `lockTimeoutMs` and
`submission.repository.ts:1569` only arms the timeout when that parameter is
present, and because `ON CONFLICT (event_id) DO NOTHING`
(`submission.repository.ts:1671`) blocks on an uncommitted row rather than
returning empty. When those two see `undefined`, the winner **has** committed —
so an absent event there really does mean a foreign tenant.

**A residual ambiguity remains and the brief is not going to pretend otherwise:**
a foreign tenant could own the token *while* a local claim is in flight on the
same row. Then `:563` answers `SUBMIT_IN_PROGRESS` for something that is
actually a conflict, and the client retries once and is refused properly on the
next pass, because by then the row is no longer `DRAFT`. That costs one extra
round trip in a case requiring a UUID collision across tenants. **If you think
that reasoning is wrong, stop and say so** — the alternative is a tenant-agnostic
existence probe in `apps/api/src/data/`, which is a danger zone and a decision
the founder has not been asked for.

**This depends on Read Committed.** The repository neither sets nor asserts an
isolation level; under Repeatable Read the later-statement visibility the
`:879`/`:896` argument relies on would not hold. Record the isolation you
observed.

## The founder's ruling — 2026-09-05

**Option A, this round.** Answer the contended case with a distinct, retryable
code. Three alternatives were refused: a bounded re-read inside the request (a
timing patch on a timing defect, making a rare failure rarer and harder to
diagnose); removing the lock timeout so `:563` blocks like the other two (the
winner's transaction runs a full server recalculation, and the pool is capped at
10 per client — F52); and leaving it (the misdirecting message is a debugging
cost that lands on whoever is on call).

## The work

**1 — Answer at the call site, not in the helper.** In `claimProcessing`, at the
point where both CAS attempts have failed and `current?.state` is still `DRAFT`
(`commit.service.ts:541-563`), throw the new code **before** calling
`replayProcessingClaim`.

**`replayProcessingClaim` (`:618-637`) and its inline twin (`:591-604`) must not
change at all.** Both keep meaning *absent-or-mismatched ⇒ `CONFLICT`*, which is
correct at every ordering that reaches them. If your change alters what `:879`
or `:896` return, it is the wrong change.

**2 — Add the code to the contract.** `SUBMIT_IN_PROGRESS` in
`submissionFailureCodes` (`packages/shared/src/submission.ts:16`).

That enum is the **persisted** submit-failure vocabulary (D2) and this code is
never written onto an event, so it is a slightly awkward home. It is the cheap
one: `SubmissionCommitError['code']` is `SubmissionFailureCode`, so a code
outside that union needs the error type widened and its `Record` in
`api-errors.ts:18` re-formed. **If you prefer the separate transient union,
rule and record it with what it costs** — either is acceptable, but say which
and why.

**3 — Map it** in `COMMIT_ERROR_DEFINITIONS` to `SERVICE_UNAVAILABLE`, following
`QUEUE_UNAVAILABLE` at `api-errors.ts:31`, with messageKey
`submission.error.submitInProgress`.

**4 — Add both i18n strings**, and there are two, not one:

- `submission.error.submitInProgress` in the `submission.error` block, beside
  `queueUnavailable` (`apps/web/src/i18n.ts:682`), whose tone is the precedent.
- `detail.submitFailure.SUBMIT_IN_PROGRESS`, because
  `apps/web/test/vocabulary.test.ts:59-60` enumerates every code in the schema
  and fails on a missing label. **Adding the code without this makes
  `pnpm -F web test` red.**

Both must tell the user two true things: the submission is being processed, and
trying again is the right move. Rule #10 — no string outside i18n.

## The tests: three, and the second is the one that keeps the others honest

**1 — The contended ordering.** Cherry-picked from `c91418f`. Its current red is
an **uncaught rejection** that accepts any exception, so replacing it is not
optional: assert **exactly** `SUBMIT_IN_PROGRESS`. Keep the barrier, the winner
assertions, the event-identity check and the timing diagnostics untouched.

**2 — The uncontended ordering, reaching the helper.** The obvious version of
this test is useless: if the winner commits before the second call starts, the
second call returns `REPLAYED` from the **early lookup at `:495`** and never
reaches `replayProcessingClaim` at all — so an implementation that always threw
the new code would pass it. The test must get past that early lookup with the
event still absent, pause immediately **before** the loser's CAS, let the winner
commit, then resume: the loser reaches the helper, sees the now-visible matching
event, and returns `REPLAYED`. **If you cannot construct that ordering, stop and
say so** — without it this round has no control.

**3 — The foreign-tenant token still answers `CONFLICT`.** Use the existing
cross-tenant collision this file was built for (`:12-16`), and make it reach the
**helper**, not the inline copy at `:591-604`. This is the fixture with something
to hide: tenant B owns the token and holds different figures, and a wrong answer
would tell tenant A to retry against it.

All three in the default `pnpm -F api test` run and green at handback.

## The delivery leg — add it

v1 said this path could not be proved through a real cluster. That was asserted,
not tried, and the review supplied a recipe built on an existing knob
(`SUBMIT_MAX_CONCURRENT_RECALCULATIONS`, `packages/shared/src/index.ts:107`,
wired at `app.module.ts:119`). Take it as a starting point, not as gospel:

- set the limiter to `1` through the existing upgrade helper;
- hold an uncommitted insert of the chosen `submission_event.event_id`;
- start the winner through the ingress — it takes the limiter slot, claims
  `PROCESSING`, then blocks on its idempotent event insert;
- confirm that wait in `pg_stat_activity`, then send the loser with the same key;
- assert **HTTP 503** and body code `SUBMIT_IN_PROGRESS` exactly;
- roll back the holder, prove the winner succeeds, and prove exactly one
  matching event remains.

**This leg is what proves the HTTP status, the response body, the controller
assembly and the ingress path** — the unit tests prove only which exception the
service throws. **If you cannot make it deterministic, stop and report what you
tried**; a flaky leg in the delivery test is worse than none, and that stop is a
legitimate outcome that I will act on rather than push back.

## What must not become possible

- **Watched red, three ways, all pasted.** Revert the change and show test 1
  failing with the old behaviour. Make the new branch unconditional and show
  test 2 or test 3 going red. Break the delivery leg's assertion and show it red.
- **`:879` and `:896` unchanged.** Prove it, do not assert it: they are covered
  by test 3 and by whatever exercises `processDraft`.
- **No assertion weakened, no timeout widened, no test skipped.** The two 250 ms
  windows and the fixture timings stay exactly as they are — this round changes
  what the code *concludes*, never how long it waits.
- **The early check at `:495` does not change.**

## Acceptance — machine-readable block first

Terminal fields are terminal; evidence goes in the fields named `_EVIDENCE`.
**`F63_OUTCOME = PASS` only when** every `PASS | FAIL | NOT_RUN` field below
reads `PASS`, `F63_ASSERTIONS_WEAKENED = NONE`, and
`F63_ERRORS_IN_API_TEST = 0`. Any required `NOT_RUN` makes it `INCOMPLETE`.
Anything else is `FAIL`.

```
F63_OUTCOME                     = PASS | INCOMPLETE | FAIL
F63_AFFECTED_CALLER_CONFIRMED   = YES | NO | NOT_RUN     # NO is a stop
F63_HELPER_UNCHANGED            = YES | NO               # NO is a stop
F63_ISOLATION_OBSERVED          = <the level you read from the session>
F63_CODE_NAME                   = SUBMIT_IN_PROGRESS | <other, with the ruling>
F63_CODE_HOME                   = shared failure union | separate transient union, with the ruling
F63_HTTP_STATUS                 = <status, and the precedent followed>
F63_TEST_CONTENDED              = PASS | FAIL | NOT_RUN
F63_TEST_UNCONTENDED_VIA_HELPER = PASS | FAIL | NOT_RUN  # NOT_RUN is a stop
F63_TEST_FOREIGN_TENANT         = PASS | FAIL | NOT_RUN
F63_DELIVERY_LEG                = PASS | FAIL | NOT_RUN
F63_WATCHED_RED_EVIDENCE        = <output for all three reds>
F63_I18N_KEYS                   = <both keys and both strings>
F63_WEB_VOCABULARY_TEST         = PASS | FAIL | NOT_RUN
F63_ASSERTIONS_WEAKENED         = NONE                   # anything else is a stop
F63_ERRORS_IN_API_TEST          = <the Errors count; must be 0>
F63_DELIVERY_CLUSTER_RUNS       = <count>
F63_LINT                        = PASS | FAIL | NOT_RUN
F63_TYPECHECK                   = PASS | FAIL | NOT_RUN
F63_API_TEST                    = PASS | FAIL | NOT_RUN
F63_WEB_TEST                    = PASS | FAIL | NOT_RUN
```

## Out of scope

`packages/db/` and any migration · `apps/api/src/data/` · `packages/calc-engine/`
· consolidation · **the bodies of `replayProcessingClaim` (`:618-637`) and its
inline twin (`:591-604`)** · the early check at `:495` · **the SPA retrying
automatically**, which is a product decision the founder has not made and not an
oversight. `apps/web` is in scope for **the two i18n strings only**; `deploy` for
**the delivery leg only**.

## Ask first — stop, do not rule

The residual foreign-token ambiguity is unacceptable and needs a
tenant-agnostic probe · the uncontended-via-helper ordering cannot be
constructed · the fix cannot be made without touching
`replayProcessingClaim`, `apps/api/src/data/`, or a migration · the delivery leg
cannot be made deterministic.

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

The delivery leg needs a cluster. **Helm is now pinned to 3.21.4 and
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

The call-site branch with the helper untouched, the new code with its mapping
and **both** i18n strings, three tests green in the default run, the delivery
leg, all three watched-reds pasted, and `founder docs/REPORT-F63.md` —
machine-readable block first, then the rulings, then **what you could not do**,
in those words.
