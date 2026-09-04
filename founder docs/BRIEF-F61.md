# BRIEF-F61 — two guards that fail on the clock, not on the code

**Version 2.** Packages: `deploy` and `apps/api/test`.
Rules that bind: `AGENTS.md` — the machine-enforced table, and *"a measurement
that was made to pass is not"* a good outcome.

## Revision

This is **v2**, written against `5173835` on local `main`, two commits ahead of
`origin/main` at `c1f6ced`. **Run `git rev-list --count origin/main..HEAD`
yourself** rather than trusting a number here.

A review returned `NO-GO` on v1 with five blockers. All five held, and I verified
each against the source before rewriting. The most important one **refutes my own
headline**: v1 blamed the `57P01` on the two pg-boss clients, and it is not them.

## Changed from v1

- **Part 1b is retargeted.** The failing connection is the unnamed Kysely
  `observer`, not a pg-boss pool, and the pg-boss lifecycle claim v1 built on was
  simply wrong. Both corrections are argued below with the evidence.
- **The token negative is rebuilt** so it can only be satisfied by the D65 detail
  request. v1's version could have gone red on an earlier call and looked green.
- **The genuine-401 control** is split, because v1's single form was
  unsatisfiable under one of the two fix shapes v1 itself permitted.
- **The header gains `F61_OUTCOME`** and `NOT_RUN` on every downstream field, so
  a diagnostic stop can be reported honestly. v1 let `PASS` coexist with an
  unconfirmed cause.
- **The teardown's existing swallowing catches must go**, not merely no new ones.

## Why this round exists

CI went red twice in a row on `main`, from two different latent defects, and
**neither was caused by the commits it landed on** — one was documentation only,
the other two lines of YAML and some shell.

| Run | Commit | Job | Symptom |
|---|---|---|---|
| `33828787923` | `898084b` | Kubernetes delivery path | `D65 approved consolidated detail returned HTTP 401`, body `REQUEST_CONTEXT_INVALID` |
| `33839018945` | `c1f6ced` | validate | **367/367 tests passed** and `Errors 1 error`: `57P01` from `test/measurements/f52-connection-budget.test.ts` |

Both are guards failing on elapsed time rather than on behaviour. `AGENTS.md`
already names this failure mode: *"A guard nobody watches the margin of fails on
a date of its own choosing."*

A red `main` that is not the product's fault is corrosive — it teaches everyone to
stop reading CI, and the delivery test is the only check that has ever caught a
real defect here.

## Part 1 — establish each cause before fixing it

**Do not start from my diagnosis.** One of the two in v1 was wrong, and the
replacement below is a review's inference plus my verification, not a
measurement. If a measurement contradicts what follows, **stop and say so** —
that is the round working and the cost is mine.

### 1a — the delivery-test 401

Supported, but not yet proven.

`PUBLISH_TOKEN` is minted **once**, at `delivery-test.sh:7926`, and then used by
eight sections in sequence (`:7927-7938`). The last of them runs roughly five
minutes later. The failing call is the D65 approved-consolidated-detail request
at `:6515-6519`, which uses its `parent_token` argument with no refresh path.

The submit-poll helpers already refresh on 401 and retry **once**, guarded by a
`refreshed` flag (`:152-160`, and again at `:230-238`) — somebody already met
this and patched it locally, which is both the evidence and the precedent for
the fix.

`deploy/keycloak/tide-realm.json` sets no `accessTokenLifespan`, so the realm
falls back to a Keycloak default. The API verifies with `clockTolerance: 5`
seconds (`apps/api/src/http/keycloak-context.middleware.ts:21`, applied at
`:164`).

**What to measure, and it is three things, not one:**

1. the realm's **effective** `accessTokenLifespan` read from the running
   Keycloak, not from the committed file;
2. the failing token's own `iat` and `exp`, decoded from the token itself;
3. the elapsed wall-clock time between the mint at `:7926` and the D65 detail
   request at `:6515`.

If `exp` is comfortably beyond the failing call, expiry is **not** the cause and
this brief is wrong. `REQUEST_CONTEXT_INVALID` covers every invalid-token case,
not only an expired one — the token's own claims are what distinguish them.

### 1b — the `57P01`, and why v1 blamed the wrong connection

**The failing client is the observer, not pg-boss.** The CI error's client
carries `application_name: undefined` and `_poolUseCount: 40`. The two pg-boss
pools are both constructed with an explicit `application_name`
(`f52-connection-budget.test.ts:195-196`, via `makeBoss` at `:44`). The Kysely
`observer` at `:197` is constructed with none, and it executes exactly **40**
queries — the sample loop at `:211`. Both properties match it and neither
matches a pg-boss pool.

**And v1's mechanism does not exist.** I claimed `boss.stop()` resolves before
its sockets close. In pg-boss 12.27.0 `stop()` awaits `#doStop`, whose
`shutdown()` awaits `db.close()`, waits a further 10 ms *"to process socket
closes"*, sets `#stopped`, and only then emits `stopped`; the promise resolves
after all of that, and `close` defaults to `true`
(`node_modules/.pnpm/pg-boss@12.27.0/node_modules/pg-boss/dist/index.js:174`,
`:185-205`). **Waiting on the `stopped` event would add nothing.** Do not
implement v1's fix.

The plausible chain is now: `observer.destroy()` at `:237` has its rejection
discarded by `.catch(() => undefined)`, `afterEach` (`:183-186`) calls
`cleanup()`, and `test-database.ts` runs `DROP DATABASE ... WITH (FORCE)`, which
terminates any session the observer still holds. PostgreSQL answers `57P01`, the
pool emits an error nobody is listening for, and vitest counts it after every
test has passed.

**Establish it, do not assume it:**

- give the observer a distinctive `application_name` so the connection is
  identifiable in `pg_stat_activity` and in any error;
- stop discarding `observer.destroy()`'s rejection at `:237` and see whether it
  was rejecting all along;
- prove the observer's session has **disappeared** from `pg_stat_activity`
  before `DROP DATABASE ... WITH (FORCE)` runs — not that `destroy()` returned.

**If that does not reproduce the race, stop.** Do not go looking for a third
candidate on your own authority; report what you found. The same identification
method applies if the evidence points elsewhere: name the client by its
`application_name` and its use count, not by which resource looks suspicious.

## Part 2 — the fixes, and the shapes they must not take

### 2a — the delivery test

There is **no shared authenticated request helper**; nearly every proof issues
raw `curl`. Building one and migrating callers onto it would turn a small round
into a large one, so:

- **Preferred:** re-mint the parent token at the boundary of the sections that
  run late, and **enumerate in the report exactly which call sites you changed**.
- **Permitted:** refresh-on-401 applied narrowly to the D65 detail request,
  following the `refreshed`-flag precedent at `:152-160`.

Record the choice as a ruling. Whichever you choose:

- **Retry at most once.** If a second attempt also answers 401, fail with the
  original response body. A blanket refresh loop would hide a genuine
  authentication regression, which is the one thing this leg exists to catch.
- **A refresh must mint for the same username.** Assert it — a refresh that
  silently changes actor would turn an authorisation proof into nothing.
- **No assertion is weakened, no timeout widened, no leg skipped.**

### 2b — the test

Fix the cause you established in 1b. If it is the observer, that means ensuring
its session is gone before the database is dropped, and it means the teardown
**reporting** a failure to close rather than hiding one.

**Remove the existing swallowing catches for every resource this fixture owns** —
`:114-116` and `:235-237`. A teardown rejection must fail the test normally. It
is not enough to add no new ones: an implementation could add a delay, leave all
three catches in place, report green, and still be hiding the real shutdown
failure. That is the defect, not a lesser version of it.

**Forbidden, and each is an obvious temptation:**

- an empty error handler on the pool, or any catch that discards;
- a vitest ignore entry, or any change to how vitest handles unhandled errors;
- an arbitrary `sleep` after teardown instead of observing the session
  disappear;
- reducing the 40-sample workload, or serialising the suite, to suppress the
  race;
- skipping or weakening the database cleanup;
- refreshing the token on statuses other than 401;
- accepting a second response without re-running the original exact assertion.

If you conclude the error genuinely cannot be prevented and can only be
tolerated, **stop and say so** with the evidence — do not tolerate it on your own
authority.

## What must not become possible

**The token negative must target the D65 request and nothing else.** A short
realm lifespan applied globally kills an earlier parent call first: in the failed
run the parent token proved `/api/me` at `02:32:59`, was still being used at
`02:33:31` — already past 30 seconds — and D65 did not fail until `02:38:04`. A
global 30-second lifespan would therefore go red somewhere else entirely and
prove nothing about this leg. Build it **inside one cluster run**:

1. establish the D65 approved state as the test normally does;
2. mint a **dedicated** token whose decoded `exp - iat` you assert is 30 seconds;
3. wait past expiry **plus the API's 5-second clock tolerance**;
4. invoke **only** the D65 detail request at `:6515` with that token;
5. require `401 REQUEST_CONTEXT_INVALID` before the fix and `200` after it.

**Restore must be proven twice over:** the committed realm file's hash matches
`git`, *and* the live effective lifespan read back from the running Keycloak is
the original value. "Restored" as a claim is not a proof.

**The `57P01` fix must be watched red.** With the fix reverted, the error
returns; with it in place it does not. Run the file enough times to say something
honest about flakiness — one green run does not close a race.

**A genuine 401 still fails**, in the form that matches your fix shape:

- re-minting at section boundaries performs no retry, so record
  `F61_RETRY_CONTROL = NOT_APPLICABLE` and instead prove that an **invalid
  freshly minted credential** — a token with the wrong audience — still fails the
  leg;
- refresh-on-401 must be proved with **both** attempts invalid, again a
  wrong-audience token, asserting **exactly one** refresh and then a second 401.

A random invalid token followed by a valid one is not a control: succeeding there
is the correct behaviour, not a regression.

**The full delivery test still passes**, and `pnpm -F api test` reports **zero
errors** as well as zero failures — the run that started this round had 367
passing tests and a non-zero exit.

## Acceptance — machine-readable block first

Every field may be `NOT_RUN` when an earlier stop made it unreachable.
`F61_OUTCOME = PASS` is legal **only** when both causes are confirmed, both
fixes and both negative controls pass, `F61_ERRORS_IN_API_TEST = 0`, and the
delivery test passes. Anything else is one of the other outcomes.

```
F61_OUTCOME                  = PASS | TOKEN_CAUSE_REFUTED_STOP | P57_CAUSE_REFUTED_STOP | FAIL | INCOMPLETE
F61_TOKEN_LIFESPAN_OBSERVED  = <effective value read from the running Keycloak> | NOT_RUN
F61_TOKEN_IAT_EXP            = <decoded iat and exp of the failing token> | NOT_RUN
F61_ELAPSED_TO_FAILING_CALL  = <mint-to-call seconds> | NOT_RUN
F61_TOKEN_CAUSE_CONFIRMED    = YES | NO | NOT_RUN            # NO is a stop
F61_TOKEN_FIX_SHAPE          = re-mint | narrow refresh | <other, with the ruling> | NOT_RUN
F61_TOKEN_CALL_SITES_CHANGED = <the list> | NOT_RUN
F61_TOKEN_NEGATIVE_RED       = <the 30s dedicated token, and what the D65 call returned before the fix> | NOT_RUN
F61_REFRESH_SAME_ACTOR       = YES | NOT_APPLICABLE | NOT_RUN
F61_RETRY_CONTROL            = <one refresh then a second 401> | NOT_APPLICABLE | NOT_RUN
F61_INVALID_CREDENTIAL_FAILS = YES | NO | NOT_RUN
F61_REALM_RESTORED           = <file hash matches git, and the live lifespan read back> | NOT_RUN
F61_57P01_CLIENT_IDENTIFIED  = <application_name and use count of the client that failed> | NOT_RUN
F61_57P01_REPRODUCED         = YES | NO | NOT_RUN            # NO is a stop
F61_57P01_FIX                = <what you waited on, and how you observed it> | NOT_RUN
F61_TEARDOWN_CATCHES_REMOVED = <the lines> | NOT_RUN
F61_57P01_NEGATIVE_RED       = YES | NO | NOT_RUN
F61_57P01_RUNS               = <how many times you ran the file, and the results> | NOT_RUN
F61_ASSERTIONS_WEAKENED      = NONE                          # anything else is a stop
F61_ERRORS_IN_API_TEST       = <the Errors count; must be 0> | NOT_RUN
F61_DELIVERY_TEST            = PASS | FAIL | NOT_RUN
F61_DELIVERY_CLUSTER_RUNS    = <count> | NOT_RUN
F61_LINT                     = PASS | FAIL | NOT_RUN
F61_TYPECHECK                = PASS | FAIL | NOT_RUN
F61_API_TEST                 = PASS | FAIL | NOT_RUN
```

## Out of scope

`apps/api/src`, `apps/web`, `packages/`, migrations, the Helm chart, the realm's
permanent configuration — the short lifespan is a temporary local change for the
negative and is restored — and any other delivery-test leg.

## Ask first — stop, do not rule

Either cause is not what this brief says · a fix needs product source to change ·
the only available fix is to tolerate the error rather than prevent it · the
realm needs a permanent configuration change.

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
`POSTGRES_HOST_PORT` if you need a different host port.

**Prefer one owned cluster run** with the token negative embedded in it — that is
why the negative is specified as a sequence inside a run rather than as two full
runs. If you do run the delivery test more than once, **check `k3d cluster list`
and `k3d registry list` by hand before handing back**: `CLUSTER_WAS_PRESENT`
cannot tell the founder's cluster from your own first run, and F47 leaked one
exactly that way. Report the count and what you found. Never set
`TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

Before handing back, from your worktree, in this order:

```bash
pnpm lint && pnpm typecheck && pnpm -F api test
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
tools/agent/dispose.sh
```

## Deliverables

The two fixes, both negatives with their output pasted, the realm restored and
proven restored twice over, and `founder docs/REPORT-F61.md` — machine-readable
block first, then the rulings, then **what you could not do**, in those words.
