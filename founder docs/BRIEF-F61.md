# BRIEF-F61 — two guards that fail on the clock, not on the code

**Version 1.** Packages: `deploy` and `apps/api/test`.
Rules that bind: `AGENTS.md` — the machine-enforced table, and *"a measurement
that was made to pass is not"* a good outcome.

## Revision

This is **v1**, written against `69cc456` on local `main`, one commit ahead of
`origin/main` at `c1f6ced`.

**Run `git rev-list --count origin/main..HEAD` yourself** rather than trusting a
number here.

## Why this round exists

CI went red twice in a row on `main`, from two different latent defects, and
**neither was caused by the commits it landed on** — one was documentation only,
the other two lines of YAML and some shell.

| Run | Commit | Job | Symptom |
|---|---|---|---|
| `33828787923` | `898084b` | Kubernetes delivery path | `D65 approved consolidated detail returned HTTP 401`, body `REQUEST_CONTEXT_INVALID` |
| `33839018945` | `c1f6ced` | validate | **367/367 tests passed** and `Errors 1 error`: `57P01` from `test/measurements/f52-connection-budget.test.ts` |

Both are guards failing on elapsed time rather than on behaviour, and both have
been near their margin for a while. `AGENTS.md` already names this failure mode:
*"A guard nobody watches the margin of fails on a date of its own choosing."*

A red `main` that is not the product's fault is corrosive — it teaches everyone to
stop reading CI, and the delivery test is the only check that has ever caught a
real defect here.

## Part 1 — establish each cause before fixing it

**Do not start from my diagnosis.** I inferred both from logs and did not measure
either. If a measurement contradicts what follows, **stop and say so** — that is
the round working and the cost is mine.

**1a — the delivery-test 401.**

`PUBLISH_TOKEN` is minted once at `delivery-test.sh:7926` and threaded as a
parameter through roughly twenty functions; `fetch_token_for_user` is called from
only a handful of places. The submit-poll helper already refreshes on a 401 and
retries once (`:151-158`, and again at `:230`) — **somebody already met this and
patched it locally**. The D65 consolidated-detail call uses its `parent_token`
argument with no such path.

`deploy/keycloak/tide-realm.json` does **not** set `accessTokenLifespan`, so the
realm falls back to a Keycloak default. **Read the effective value from the
running Keycloak** rather than assuming which default applies, and measure the
elapsed time between the mint at `:7926` and the failing call. If the elapsed
time is comfortably inside the lifespan, token expiry is **not** the cause and
this brief is wrong.

**1b — the `57P01`.**

`f52-connection-budget.test.ts:234-237` stops both pg-boss instances in a
`finally`, then `afterEach` (`:183-186`) calls `testDatabase.cleanup()`.
`boss.stop()` resolving does not mean the client's sockets are closed — pg-boss
signals completion separately. If `cleanup()` terminates backends while a pool
connection is still open, PostgreSQL answers `57P01 admin_shutdown`, the pool
emits an error nobody is listening for, and vitest counts it after every test has
passed.

**Reproduce it deliberately.** Show open sessions for the two application names
still present at the moment `stop()` resolves, or make the failure deterministic
by widening the gap. A fix for a race you have not reproduced is a guess.

## Part 2 — the fixes, and the shapes they must not take

**2a — the delivery test.** Two acceptable shapes; choose one and record the
ruling:

- refresh-on-401 in the shared request helper, following the pattern the poll
  helper already uses; or
- re-mint the long-tail tokens before the sections that run late.

Whichever you choose:

- **Retry at most once.** If the second attempt also answers 401, fail with the
  original response body. A blanket refresh loop would hide a genuine
  authentication regression, which is the one thing this leg exists to catch.
- **No assertion is weakened, no timeout widened, no leg skipped.**

**2b — the test.** Wait for the pg-boss clients to be fully stopped before
`cleanup()` runs.

**Forbidden, and it is the obvious temptation:** attaching an empty error handler
to the pool, wrapping the teardown in a catch that discards, or adding the error
to a vitest ignore list. That converts a real signal into silence, and the next
connection-leak defect would ship green. If you conclude the error genuinely
cannot be prevented and can only be tolerated, **stop and say so** with the
evidence — do not tolerate it on your own authority.

## What must not become possible

- **The token fix must be watched red.** Set the realm's access-token lifespan to
  something short — 30 seconds — and run the delivery test: the D65 leg must fail
  in the same way before the fix and pass after it. That is a cheap, real
  negative for a defect that otherwise takes a 24-minute run to reproduce.
  Restore the realm afterwards and prove it is restored.
- **The `57P01` fix must be watched red.** With the fix reverted and the gap
  widened, the error returns; with the fix in place it does not. Run the file
  enough times to say something honest about flakiness — one green run does not
  close a race.
- **A genuine 401 still fails.** Point a call at a deliberately invalid token and
  prove the leg still reports it after one refresh attempt, rather than
  refreshing forever or passing.
- **The full delivery test still passes**, and `pnpm -F api test` reports **zero
  errors** as well as zero failures — the run that started this round had 367
  passing tests and a non-zero exit.

## Acceptance — machine-readable block first

```
F61_VERDICT                  = PASS | FAIL | INCOMPLETE
F61_TOKEN_LIFESPAN_OBSERVED  = <effective value read from the running Keycloak>
F61_ELAPSED_TO_FAILING_CALL  = <mint-to-call seconds>
F61_TOKEN_CAUSE_CONFIRMED    = YES | NO      # NO is a stop
F61_TOKEN_FIX_SHAPE          = helper refresh | re-mint | <other, with the ruling>
F61_TOKEN_NEGATIVE_RED       = <how you forced it, and what failed before the fix>
F61_REALM_RESTORED           = YES | NO
F61_GENUINE_401_STILL_FAILS  = YES | NO
F61_57P01_REPRODUCED         = YES | NO      # NO is a stop
F61_57P01_FIX                = <what you waited on>
F61_57P01_NEGATIVE_RED       = YES | NO
F61_57P01_RUNS               = <how many times you ran the file, and the results>
F61_ASSERTIONS_WEAKENED      = NONE          # anything else is a stop
F61_ERRORS_IN_API_TEST       = <the Errors count; must be 0>
F61_DELIVERY_TEST            = PASS | FAIL | NOT_RUN
F61_DELIVERY_CLUSTER_RUNS    = <count; more than 1 is a finding, not a failure>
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

This round needs the delivery test more than once by design — the negative
requires a before and an after. **Check `k3d cluster list` and `k3d registry
list` by hand before handing back**: `CLUSTER_WAS_PRESENT` cannot tell the
founder's cluster from your own first run, and F47 leaked one exactly that way.
Report the count; more than one run is expected here and is not a finding against
you. Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

Before handing back, from your worktree, in this order:

```bash
pnpm lint && pnpm typecheck && pnpm -F api test
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
tools/agent/dispose.sh
```

## Deliverables

The two fixes, both negatives with their output pasted, the realm restored and
proven restored, and `founder docs/REPORT-F61.md` — machine-readable block first,
then the rulings, then **what you could not do**, in those words.
