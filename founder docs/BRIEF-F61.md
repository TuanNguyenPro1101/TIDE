# BRIEF-F61 — two guards that fail on the clock, not on the code

**Version 3.** Packages: `deploy` and `apps/api/test`.
Rules that bind: `AGENTS.md` — the machine-enforced table, and *"a measurement
that was made to pass is not"* a good outcome.

## Revision

This is **v3**, written against `0981fe3` on local `main`. **Run
`git rev-list --count origin/main..HEAD` yourself** rather than trusting a
number here.

v2 was handed to a round that stopped, correctly, and reported
`F61_OUTCOME = P57_CAUSE_REFUTED_STOP` with no source changed. The stop was
honest and I verified it: one documentation commit, no source diff, no residue.
Two things about it were my fault, and both are fixed below.

## Changed from v1

A review returned `NO-GO` on v1 with five blockers; all five held on the source.

- **Part 1b was retargeted.** v1 blamed the `57P01` on the two pg-boss clients
  and specified waiting on their `stopped` signal. The failing client is the
  unnamed observer, and pg-boss already waits — the fix would have been a no-op.
- **The token negative was rebuilt.** v1's global 30-second realm lifespan would
  have gone red on an earlier parent call, not on D65.
- **The genuine-401 control was split**, because v1 required a retry while also
  permitting a fix shape that performs none.
- **`F61_OUTCOME` replaced `F61_VERDICT`**, which let `PASS` coexist with an
  unconfirmed cause.
- **The teardown's existing swallowing catches** had to be removed, not merely
  not added to.

## Changed from v2

- **The token cause is now confirmed, by me, and Part A is unblocked.** It never
  needed a reproduction — one configuration read and one subtraction decide it,
  and I had made neither. The measurement is in Part A and it is mine to supply:
  an environment fact a worktree cannot cheaply reach is my debt, not the
  round's.
- **The two parts are independently stoppable.** v2 framed both behind one
  "establish the cause" gate, so a stop on the second part stopped the first.
  Part A and Part B now stop separately and `F61_OUTCOME` can say so.
- **`REFUTED` is the wrong word and I chose it.** Five runs on a laptop that
  produced no `57P01` do not refute anything — CI is slower and contended, and
  a rare race is expected to be rare here. The outcome value is now
  `P57_NOT_REPRODUCED`.
- **The realm is no longer touched at all.** Knowing the lifespan is 300 seconds
  makes the negative a dedicated token and a wait, which deletes v2's
  realm-edit-and-restore apparatus and its two-part restoration proof.
- **Part B changes what it is trying to achieve.** Chasing a race that will not
  appear on demand is a bad use of a round. Making the teardown say the failure
  out loud, so the next occurrence names itself instead of arriving as an
  anonymous `57P01` after the suite, is achievable and is worth more.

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

## Part A — the delivery-test 401. Cause confirmed; fix it.

**I measured this after the v2 round stopped, and it is settled.** From the
running Keycloak, and from a real `tide-api` token for `parent-demo`:

| Quantity | Value | Where it came from |
|---|---|---|
| realm effective `accessTokenLifespan` | **300 s** | admin API on the running Keycloak; `tide-realm.json` declares none |
| a real token's `exp - iat` | **300 s** | minted with the delivery test's own grant |
| API `clockTolerance` | **5 s** | `apps/api/src/http/keycloak-context.middleware.ts:21`, applied at `:164` |
| **effective ceiling from `iat`** | **305 s** | the two above |
| CI: token in use at `/api/me` | `02:32:59.744` | run `33828787923` |
| CI: D65 detail answered 401 | `02:38:04.547` | same run |
| **elapsed** | **304.803 s** | and `iat` is earlier still than the first line |

**0.197 seconds of margin, and CI crossed it.** `PUBLISH_TOKEN` is minted once
at `delivery-test.sh:7926` and used by eight sections in sequence
(`:7927-7938`); the failing call is the D65 approved-consolidated-detail request
at `:6515-6519`, which uses its `parent_token` argument with no refresh path.
The submit-poll helpers already refresh on 401 and retry **once**, guarded by a
`refreshed` flag (`:152-160`, and again at `:230-238`) — the precedent for the
fix already exists in this file.

You do not need to reproduce the 401 to start. If you want the confirmation in
your own hands, decode a minted token's `iat` and `exp` — that is two commands
and it is the whole of it.

## Part B — the `57P01`. Make it name itself.

**The failing client is the observer, not pg-boss.** The CI error's client
carries `application_name: undefined` and `_poolUseCount: 40`. The two pg-boss
pools are both constructed with an explicit `application_name`
(`f52-connection-budget.test.ts:195-196`, via `makeBoss` at `:44`). The Kysely
`observer` at `:197` is constructed with none, and it executes exactly **40**
queries — the sample loop at `:211`. Both properties match it and neither
matches a pg-boss pool.

v1 of this brief claimed `boss.stop()` resolves before its sockets close and
specified waiting on the `stopped` event. That was wrong: pg-boss 12.27.0's
`stop()` awaits `#doStop`, whose `shutdown()` awaits `db.close()`, waits a
further 10 ms *"to process socket closes"*, sets `#stopped`, then emits
`stopped`, and `close` defaults to `true`
(`node_modules/.pnpm/pg-boss@12.27.0/node_modules/pg-boss/dist/index.js:174`,
`:185-205`). **Do not implement it.**

The mechanism is: `observer.destroy()` at `:237` has its rejection discarded by
`.catch(() => undefined)`, `afterEach` (`:183-186`) calls `cleanup()`, and
`test-database.ts` runs `DROP DATABASE ... WITH (FORCE)`, which terminates any
session the observer still holds. PostgreSQL answers `57P01`, the pool emits an
error nobody is listening for, and vitest counts it after every test has passed.

### The previous round could not reproduce it, and that changes the goal

Five focused runs and a full suite on a laptop produced no `57P01`. That does
not refute the mechanism — CI is slower and contended, and the previous round's
own instrumentation was correct. **Do not spend this round trying to make a rare
race appear on demand.**

Build the guard that makes it legible instead. Three things, and none of them
depends on catching the race:

1. **Name the observers.** Distinct `application_name` values on all three
   (`:77` and `:197`), so any future error identifies its own connection instead
   of arriving as `application_name: undefined`.
2. **Remove the swallowing catches for every resource this fixture owns** —
   `:114-116` and `:235-237`. A teardown rejection must fail the test normally.
   It is not enough to add no new ones: an implementation could add a delay,
   leave all three in place, report green, and still be hiding the real shutdown
   failure. That *is* the defect, not a lesser version of it.
3. **Assert the sessions are gone before the database is dropped.** After
   teardown and before `cleanup()`, query `pg_stat_activity` for this fixture's
   own application names and require zero rows. If a session survives, the test
   fails there, by name, with the connection identified — instead of an anonymous
   `57P01` after the suite has passed.

**The watched-red for Part B is constructed, not waited for.** Prove step 3 can
fail: hold an observer session open deliberately — skip its `destroy()`, or open
one and do not close it — and show the new assertion goes red naming that
session. Then restore and show it green. That proves the assertion can tell the
two states apart, which is the only property a guard has to have.

If you find the natural race *does* reproduce, say so and record what you did to
make it appear — that is a better outcome than this one and it is worth the
extra turns.

## Part A's fix, and the shapes it must not take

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

**Forbidden in either part**, and each is an obvious temptation:

- an empty error handler on a pool, or any catch that discards;
- a vitest ignore entry, or any change to how vitest handles unhandled errors;
- an arbitrary `sleep` instead of observing the session disappear;
- reducing the 40-sample workload, or serialising the suite, to suppress the
  race;
- skipping or weakening the database cleanup;
- refreshing the token on statuses other than 401;
- accepting a second response without re-running the original exact assertion;
- **changing the realm.** It is not needed now and it is out of scope.

If you conclude a defect genuinely cannot be prevented and can only be
tolerated, **stop and say so** with the evidence — do not tolerate it on your own
authority.

## What must not become possible

**Part A's negative needs no realm change.** The lifespan is 300 seconds, so an
aged token is something you can simply make. Inside one cluster run:

1. establish the D65 approved state as the test normally does;
2. mint a **dedicated** token and assert its decoded `exp - iat` is 300;
3. wait **310 seconds** — past expiry plus the API's 5-second clock tolerance;
4. drive **only** the D65 detail path at `:6515` with that aged token;
5. require `401 REQUEST_CONTEXT_INVALID` **before** the fix and `200` **after**.

This negative is deliberately shape-agnostic: a re-mint fix replaces the aged
token, a refresh-on-401 fix retries past it, and both turn 401 into 200. A
global short lifespan would not have this property — it kills an earlier parent
call and goes red on the wrong leg, which is why v2's version was rejected.

**Part B's negative is the constructed one** described above: hold a session
open, watch the new zero-rows assertion go red naming it, restore, watch it go
green.

**A genuine 401 still fails**, in the form that matches your fix shape:

- re-minting at section boundaries performs no retry, so record
  `F61_RETRY_CONTROL = NOT_APPLICABLE` and instead prove that an **invalid
  freshly minted credential** — a token with the wrong audience — still fails the
  leg;
- refresh-on-401 must be proved with **both** attempts invalid, again a
  wrong-audience token, asserting **exactly one** refresh and then a second 401.

A random invalid token followed by a valid one is not a control: succeeding
there is the correct behaviour, not a regression.

**The full delivery test still passes**, and `pnpm -F api test` reports **zero
errors** as well as zero failures — the run that started this round had 367
passing tests and a non-zero exit.

## Acceptance — machine-readable block first

Every field may be `NOT_RUN` when an earlier stop made it unreachable. **The two
parts stop independently:** Part B stopping does not stop Part A, and
`F61_OUTCOME` must say which parts landed. `PASS` is legal only when both parts
are delivered with their negatives, `F61_ERRORS_IN_API_TEST = 0`, and the
delivery test passes.

```
F61_OUTCOME                  = PASS | PART_A_ONLY | PART_B_ONLY | P57_NOT_REPRODUCED | FAIL | INCOMPLETE
F61_TOKEN_IAT_EXP            = <decoded iat and exp of a minted token> | NOT_RUN
F61_TOKEN_FIX_SHAPE          = re-mint | narrow refresh | <other, with the ruling> | NOT_RUN
F61_TOKEN_CALL_SITES_CHANGED = <the list> | NOT_RUN
F61_TOKEN_NEGATIVE_RED       = <the aged token, and what D65 returned before the fix> | NOT_RUN
F61_REFRESH_SAME_ACTOR       = YES | NOT_APPLICABLE | NOT_RUN
F61_RETRY_CONTROL            = <one refresh then a second 401> | NOT_APPLICABLE | NOT_RUN
F61_INVALID_CREDENTIAL_FAILS = YES | NO | NOT_RUN
F61_REALM_UNCHANGED          = YES                           # anything else is a stop
F61_OBSERVERS_NAMED          = <the three application names> | NOT_RUN
F61_TEARDOWN_CATCHES_REMOVED = <the lines> | NOT_RUN
F61_SESSION_ASSERTION        = <what you assert, and where it runs> | NOT_RUN
F61_PART_B_NEGATIVE_RED      = <how you held a session open, and what went red> | NOT_RUN
F61_57P01_REPRODUCED         = YES | NO                      # NO is expected, not a failure
F61_57P01_RUNS               = <how many times you ran the file, and the results>
F61_ASSERTIONS_WEAKENED      = NONE                          # anything else is a stop
F61_ERRORS_IN_API_TEST       = <the Errors count; must be 0> | NOT_RUN
F61_DELIVERY_TEST            = PASS | FAIL | NOT_RUN
F61_DELIVERY_CLUSTER_RUNS    = <count> | NOT_RUN
F61_LINT                     = PASS | FAIL | NOT_RUN
F61_TYPECHECK                = PASS | FAIL | NOT_RUN
F61_API_TEST                 = PASS | FAIL | NOT_RUN
```

## Out of scope

`apps/api/src`, `apps/web`, `packages/`, migrations, the Helm chart, **the
Keycloak realm in any form** — v2 needed a temporary edit and v3 does not — and
any other delivery-test leg.

## Ask first — stop, do not rule

Part A's confirmed cause does not survive your own check of it · a fix needs
product source to change · the only available fix is to tolerate the error
rather than prevent it · the realm needs any change at all.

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

Part A's fix and Part B's guard, both negatives with their output pasted, and
`founder docs/REPORT-F61.md` — machine-readable
block first, then the rulings, then **what you could not do**, in those words.
