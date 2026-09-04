# BRIEF-F62 — an unpinned tool, and a race the state machine misreads

**Version 1.** Packages: `deploy`, `.github/workflows`, and `apps/api/test`.
Rules that bind: `AGENTS.md` — the machine-enforced table, the **Ask first**
list (`submission` state machine), and *"when a guard depends on something the
environment may not have, make it say so itself."*

## Revision

This is **v1**, written against `9e7791e` on local `main`. **Run
`git rev-list --count origin/main..HEAD` yourself** rather than trusting a
number here; the brief lands as a commit and is one behind itself the moment you
read it.

## Why this round exists

F61 merged at `e1a3207` and CI ran it at `451544e` (run `33869391007`). What
that run established:

| Job | Result |
|---|---|
| `validate` | red once, then **green on re-run of the same commit** |
| `images` | green |
| `Gate 1 fixture and browser parity` | green |
| `Kubernetes delivery path` | **red at step 3/7** |

**F61 did its job.** The whole run contains no `57P01`, no `admin_shutdown`, and
no `Errors N error` line — the previous run was `367 passed` *plus*
`Errors 1 error`. That defect is gone.

**But F61's token fix is still unproven.** The delivery job died at step 3/7,
nowhere near the step 5/7 sections it changed. Proving it is a side effect of
Part A, and it is the main reason Part A goes first.

Two new defects surfaced, and **neither was caused by F61**.

## Part A — pin helm, and let the script refuse an unexpected one

### What I measured, so you do not have to

These are environment facts a worktree cannot cheaply reach, so they are my debt
and they are already paid:

| Fact | Value |
|---|---|
| `helm upgrade --force-conflicts` on **helm v4.2.3** (my laptop) | present, alongside `--server-side` (default `auto`) |
| the same flag on **helm v3.21.4**, the latest 3.x | **absent — so is `--server-side`** |
| what CI has | whatever `ubuntu-24.04` ships; `.github/workflows/ci.yml` **does not pin helm at all** |
| what CI *does* pin | k3d, by version **and SHA256** (`ci.yml:249-261`) |
| helm v3.21.4 linux-amd64 SHA256 | `61f88ab166748cb19604d7884cb100ae9ccb13804ddeb98e08af167eacbb6a14` |

The failure, verbatim:

```
Error: unknown flag: --force-conflicts
[delivery-test] FAILED at line 4631: helm upgrade --install ...
```

`--force-conflicts` was added by **F60** at `delivery-test.sh:4628` (commit
`503a176`), inside `apply_tide_release`. It is a server-side-apply flag, which
helm 3 does not have at all. It passed on two laptops and failed the first time
CI ever executed that leg — the earlier delivery job was skipped when `validate`
went red, and the run before that predates F60.

**This is my fault, not the round's.** I merged F60 on a local delivery run and
wrote in the merge that CI adds the native amd64 build. I never asked what
version of helm CI has. It is the `git archive` shallow-clone scar again, one
tool over.

### The founder's ruling

**Pin helm 3.x.** The reasoning, and it is worth carrying: every green delivery
run this project has ever had was on helm 3. Helm 4 defaults to server-side
apply, which changes how the chart is applied — and this is the only check that
has ever caught a real defect here, so it does not get a silent behaviour change.
Production is on-premise Kubernetes, so the helm we standardise on is also the
one the client will use. Moving to helm 4 stays possible; it is a deliberate
round, not a side effect.

### The work

1. **Pin helm in `ci.yml` the way k3d is pinned** — version and SHA256, in the
   `delivery` job, before the delivery step. Use **v3.21.4** and the checksum
   above; verify the checksum yourself rather than trusting this brief.
2. **Remove `--force-conflicts`.** That means the `force_conflicts` local and
   its `${4:-no}` parameter in `apply_tide_release` (`delivery-test.sh:4614-4629`)
   and the fourth `yes` at the only call site that passes it — `:4275`, inside
   F60's restore, immediately after `echo "[delivery-test] F60 restoring the
   corrected chart"`. The other two call sites (`:8016`, `:8039`) pass three
   arguments and are unaffected — **check that yourself; a fourth may have
   appeared since I looked.**
3. **Make `delivery-test.sh` refuse an unexpected helm major**, near where it
   already checks its other prerequisites, naming the version it found and the
   one it needs. `AGENTS.md`: a guard that depends on something the environment
   may not have must say so itself. A message someone can act on beats
   `unknown flag` from a tool three layers down.

**Name the consequence in your report, because it is real:** after this, a
machine running helm 4 — including mine — is refused until it installs 3.21.4.
That is intended, and it is the point.

### What must not become possible

- **The refusal must be watched red.** Put helm 4 on `PATH` and show the script
  refusing by name and version; then 3.21.4 and show it proceeding. If you have
  only one helm, install the other into a temporary directory — do not simulate
  the check by editing the comparison.
- **The F60 restore must actually pass on helm 3.21.4**, not merely stop
  erroring. The leg is `F60 restoring the corrected chart` and it must be
  followed by `F60 clean in-container assertion` with the token absent again. If
  removing the flag makes the restore fail on helm 3, **stop and say so** — that
  would mean F60's proof needs a different mechanism, which is its own round.
- **The full delivery test must complete**, and that completion is this round's
  most valuable output: it is the **first CI-equivalent proof of F61's token
  fix**. Quote the `F61_TOKEN_NEGATIVE_RED` and the restored `HTTP 200` lines in
  your report.

## Part B — the idempotency race. Reproduce and diagnose. Do not fix.

`test/submission.idempotency.integration.test.ts > replays the winning claim
after a 400 ms PostgreSQL lock timeout` failed once in CI and passed on re-run
of the same commit. It passed 5/5 on my laptop and had not failed in the four
previous CI runs.

**The error, and the line it came from:**

```
SubmissionCommitError: The submit token is already used for a different tenant or submission.
  ❯ SubmissionCommitService.replayProcessingClaim src/submission/commit.service.ts:634:13
Serialized Error: { code: 'CONFLICT', params: { idempotencyKey: '0998c0df-…', submissionId: '…0901' } }
```

**My reading of the mechanism — this is inference from the source, not a
measurement, and Part B exists to check it.** The losing claim gets two bounded
lock windows of 250 ms (`commit.service.ts:533` and `:547`), 500 ms in total,
while the test holds the row lock for 400 ms. If the winner takes the lock as it
is released and the loser's second window expires before the winner commits, the
loser re-reads `current` (still `DRAFT`, so not the `SUBMITTED` branch at `:551`)
and falls into `replayProcessingClaim` at `:618`. There it looks the event up by
idempotency key — and **the winner has not inserted it yet**, so `conflicted` is
absent and the first term of the condition, `:627`, is true.

If that is right, the code conflates two different situations behind one
message: *this token belongs to someone else* and *nobody has committed yet*.
The first is a genuine conflict; the second is contention, and a legitimate
duplicate submit would be told its token belongs to another tenant when the token
has never been used.

### What this part must produce

1. **A deterministic reproduction.** The condition is constructible: the winner
   must still be inside its transaction when the loser's second window expires.
   Hold the row lock long enough, or make the winner's post-lock work slow
   enough, that the ordering is forced rather than raced. A defect you cannot
   make appear on demand is not diagnosed.
2. **Which of the six terms at `commit.service.ts:627-632` actually threw.**
   `conflicted` absent entirely, or present with one field mismatched, are
   different defects with different fixes. Log or capture it; do not infer it.

### Then stop

**The fix touches the `submission` state machine, which is on `AGENTS.md`'s
Ask first list, and no ruling exists.** Report what you found, state the fix you
would write and what it would cost, and **hand back**. Do not implement it, and
do not implement a smaller version of it.

**Forbidden, and every one of these makes the next occurrence invisible:**

- widening either 250 ms window, or adding a third attempt;
- changing the test's 400 ms hold to make the race less likely;
- retrying the assertion, marking the test flaky, skipping it, or moving it out
  of the default run;
- catching the `CONFLICT` in the test and treating it as acceptable.

A reproduction that ends in a red test **left red**, with the diagnosis beside
it, is the correct outcome of Part B.

## Acceptance — machine-readable block first

Every field may be `NOT_RUN` when an earlier stop made it unreachable. **The two
parts stop independently.** `F62_OUTCOME = PASS` requires Part A delivered with
its negative and a completed delivery test, and Part B reproduced and diagnosed —
not fixed.

```
F62_OUTCOME                  = PASS | PART_A_ONLY | PART_B_ONLY | FAIL | INCOMPLETE
F62_HELM_PINNED              = <version and how ci.yml installs it> | NOT_RUN
F62_HELM_SHA_VERIFIED        = YES | NO | NOT_RUN
F62_FLAG_REMOVED             = <the lines and call sites you changed> | NOT_RUN
F62_HELM_GUARD               = <what the script refuses, and the message> | NOT_RUN
F62_HELM_GUARD_RED           = <the version you put on PATH, and what it printed> | NOT_RUN
F62_F60_RESTORE_ON_HELM3     = PASS | FAIL | NOT_RUN
F62_DELIVERY_TEST            = PASS | FAIL | NOT_RUN
F62_F61_TOKEN_PROVEN         = <the F61_TOKEN_NEGATIVE_RED and restored 200 lines> | NOT_RUN
F62_DELIVERY_CLUSTER_RUNS    = <count> | NOT_RUN
F63_REPRODUCED               = YES | NO | NOT_RUN      # NO is a stop, not a failure
F63_HOW_FORCED               = <what you did to make the ordering deterministic> | NOT_RUN
F63_FAILING_TERM             = <which of the six terms at :627-632, with evidence> | NOT_RUN
F63_FIX_RECOMMENDED          = <what you would write, and what it costs> | NOT_RUN
F63_FIX_IMPLEMENTED          = NO                      # anything else is a stop
F62_ASSERTIONS_WEAKENED      = NONE                    # anything else is a stop
F62_ERRORS_IN_API_TEST       = <the Errors count; must be 0> | NOT_RUN
F62_LINT                     = PASS | FAIL | NOT_RUN
F62_TYPECHECK                = PASS | FAIL | NOT_RUN
F62_API_TEST                 = PASS | FAIL | NOT_RUN
```

`F62_API_TEST` may be `FAIL` **only** because of Part B's deliberate
reproduction. Say so explicitly if it is.

## Out of scope

`apps/api/src` — including the fix Part B recommends — `apps/web`, `packages/`,
migrations, the Helm chart's own contents, the Keycloak realm, upgrading to helm
4, and any delivery-test leg other than the helm invocation and F60's restore.

## Ask first — stop, do not rule

Part B's fix, in any form · removing the flag breaks F60's restore on helm 3 ·
the pin needs a helm version other than a 3.x · a fix needs product source to
change · the chart itself must change.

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

You will need **two** helm binaries to watch Part A's guard go red. Install the
second into a temporary directory and put it on `PATH` for that check only; do
not change the machine's default helm.

Prefer one owned cluster run. If you run the delivery test more than once,
**check `k3d cluster list` and `k3d registry list` by hand before handing back**
and report what you found — `CLUSTER_WAS_PRESENT` cannot tell my cluster from
your own first run, and F47 leaked one exactly that way. Never set
`TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

Before handing back, from your worktree, in this order:

```bash
pnpm lint && pnpm typecheck && pnpm -F api test
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
tools/agent/dispose.sh
```

## Deliverables

Part A's pin, flag removal and guard, with its watched-red output pasted and the
completed delivery test quoted · Part B's reproduction and diagnosis, **left
unfixed** · and `founder docs/REPORT-F62.md` — machine-readable block first, then
the rulings, then **what you could not do**, in those words.
