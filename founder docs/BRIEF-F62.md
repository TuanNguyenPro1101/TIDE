# BRIEF-F62 — an unpinned tool, and a race the state machine misreads

**Version 2.** Packages: `deploy`, `.github/workflows`, and `apps/api/test`.
Rules that bind: `AGENTS.md` — the machine-enforced table, the **Ask first**
list (`submission` state machine), and *"when a guard depends on something the
environment may not have, make it say so itself."*

## Revision

This is **v2**, written against `a594271` on local `main`. **Run
`git rev-list --count origin/main..HEAD` yourself** rather than trusting a
number here.

A review returned `NO-GO` on v1 with four blockers. All four held when I checked
them against the source, and the first one is the worst kind: **v1's Part B
defeated v1's Part A.**

## Changed from v1

- **Part B no longer merges, and the round now has a merge boundary.** The
  delivery job is `needs: validate` (`ci.yml:237`). v1 told the round to leave a
  test red and still allowed `F62_OUTCOME = PASS` — so merging the whole round
  would have turned `validate` red and **skipped the delivery job**, which is
  precisely the blindness Part A exists to remove. Part A now ends in a green,
  independently mergeable commit; Part B is a separate commit that **must not be
  merged while red**.
- **Helm is pinned in `validate` too.** v1 pinned it only in `delivery` and
  missed a second consumer: `tools/deployment-surface-check.mjs:194` spawns
  `helm` from `PATH`, and `validate` runs it at `ci.yml:101`. Pinning one of two
  callers is not pinning helm.
- **Part B's reproduction is specified at the right barrier.** v1 permitted
  "hold the row lock long enough", which can time out **both** callers so
  neither ever wins. That produces the same absent event for a different reason
  and would have proved nothing. The barrier now sits after the winner's
  successful CAS and before its event insert.
- **The F61 field no longer overclaims.** v1 called a local ARM64 run the
  "first CI-equivalent proof" of F61's token fix. F61's own report already
  carries that same local proof (`REPORT-F61.md:19`, `:44`); a local run under
  helm 3 proves helm-3 compatibility and nothing about CI. Only the founder's
  push proves CI.
- Folded in from the advisories: the helm guard must **parse the major**, not
  reject one version string; Part B must capture the value at the lookup rather
  than name a term; the recommendation must cover **all three** callers of
  `replayProcessingClaim`; four more forbidden false-greens.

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

**But F61's token fix is still unproven on CI.** The delivery job died at step
3/7, nowhere near the step 5/7 sections it changed. Part A is what lets CI reach
them at all, which is why it goes first — but the proof itself lands only when
the founder pushes Part A's commit. Your own run re-proves those sections under
pinned helm 3, on ARM64, and that is a different and smaller claim.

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
| how many CI jobs use helm | **two** — `delivery` runs the script, and `validate` runs `pnpm deployment-surface-check` (`ci.yml:101`), which spawns `helm` from `PATH` at `tools/deployment-surface-check.mjs:194` |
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

1. **Pin helm in `ci.yml` the way k3d is pinned** — version and SHA256 — in
   **both** jobs that use it: `delivery`, before the delivery step, and
   `validate`, before `pnpm deployment-surface-check`. Use **v3.21.4** and the
   checksum above; verify the checksum yourself rather than trusting this brief.
   Pinning one of two callers is not pinning helm, and v1 of this brief made
   exactly that mistake.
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
- **The guard must parse the major and accept only `3`**, with unparseable
  output failing closed. A real red on `v4.2.3` and a real green on `v3.21.4`
  would equally satisfy a guard that rejects the literal string `v4.2.3` and
  waves through `v4.3.0` or `v2.17.0`. Prove the parse, not one version.
- **The F60 restore must actually pass on helm 3.21.4**, not merely stop
  erroring. The leg is `F60 restoring the corrected chart` and it must be
  followed by `F60 clean in-container assertion` with the token absent again. If
  removing the flag makes the restore fail on helm 3, **stop and say so** — that
  would mean F60's proof needs a different mechanism, which is its own round.
- **The full delivery test must complete**, and you should quote the
  `F61_TOKEN_NEGATIVE_RED` and restored `HTTP 200` lines. **Do not call that a
  CI proof of F61.** F61's own report already carries the same local negative
  (`REPORT-F61.md:19`, `:44`); what your run adds is that F61's sections still
  pass **under pinned helm 3**, on ARM64. The CI proof — native amd64, and the
  delivery job actually reaching step 5/7 — only exists after the founder
  pushes, and it is his leg and mine, not yours. The header has two separate
  fields for exactly this reason.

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

**1. A reproduction at the right barrier, not a symptom that looks like it.**

The condition to establish is: **a winner successfully claimed `PROCESSING` and
is still uncommitted while the loser exhausts both windows.** The product
sequence is CAS at `commit.service.ts:529` and *then*
`insertIdempotentSubmissionEvent` at `:573`, so the barrier belongs **between
those two** — pause the winner after its successful CAS and before its event
insert, and run the loser while it is held there.

**Holding the external row lock for longer is not that, and it is the obvious
wrong turn.** The existing fixture starts both claims behind an external
`FOR UPDATE` (`submission.idempotency.integration.test.ts:165`). Extend that hold
past 500 ms and **both** callers time out, neither ever wins, and both find no
event — the same `conflicted === undefined` for a completely different reason.
It would look like a reproduction and prove nothing. A review caught this in v1
of this brief, where I had permitted it.

The reproduction must show three things, in order:

- the loser exhausted **both** 250 ms windows (`:533`, `:547`) while a winner
  existed;
- at the instant of the replay lookup (`:625`), **no event was visible**;
- once released, the winner committed the **matching** event — so the loser was
  refused a replay that was legitimately available a moment later.

**2. The value at the lookup, captured — not the name of a term.**

Both callers in this fixture use the same fresh token, submission, actor and
comment, so if an event exists its fields should match, and the plausible
failure is the first expression at `:627` because `conflicted` is **absent**.
That is a prediction, and predictions are what this part is for. Capture what
`getSubmissionEventById` actually returned at that moment. "Term 1" is a label;
`undefined` is evidence.

### Then stop, and do not merge it

**The fix touches the `submission` state machine, which is on `AGENTS.md`'s
Ask first list, and no ruling exists.** Report what you found, state the fix you
would write and what it would cost, and **hand back**. Do not implement it, and
do not implement a smaller version of it.

**Your recommendation must name every affected caller, not the one you
reproduced.** `replayProcessingClaim` is reached from three places —
`commit.service.ts:563`, `:879` and `:896`. Reproducing the `claimProcessing`
path at `:563` is enough for this round; saying nothing about the other two
would leave the eventual fix enumerating from one example.

**The merge boundary, and it is the reason this brief has a v2.** The delivery
job is `needs: validate` (`ci.yml:237`). A red test merged into `main` turns
`validate` red and **skips the delivery job entirely** — which is exactly the
blindness Part A exists to remove. So:

- **Part A ends in its own commit, with the suite green**, and that commit is
  what gets merged.
- **Part B is a separate commit on the same branch, and it is not mergeable
  while red.** Say so in your report. I will take the diagnosis and leave the
  commit unmerged.
- **Record the exact name of the test you left red and the total failure count.**
  "One failure" is not enough: one intentional red disappearing while an
  unrelated one appears also reads as one failure.

**Forbidden, and every one of these makes a rare real defect permanently
invisible:**

- widening either 250 ms window, or adding a third attempt;
- changing the test's 400 ms hold to make the race less likely;
- retrying the assertion, marking the test flaky, skipping it, using
  `it.fails`, or moving it out of the default run;
- catching the `CONFLICT` in the test, or absorbing it through
  `Promise.allSettled`, and treating it as acceptable;
- replacing the real PostgreSQL repository with a mock or a fake;
- changing any CI job's `needs:` so `delivery` runs despite a red `validate`.

A reproduction that ends in a red test **left red and unmerged**, with the
diagnosis beside it, is the correct outcome of Part B.

## Acceptance — machine-readable block first

Every field may be `NOT_RUN` when an earlier stop made it unreachable. **The two
parts stop independently**, and they land in **two separate commits**: Part A's
must be green on its own, Part B's must not be merged while red.

`F62_OUTCOME = PASS` requires Part A delivered green with its negatives and a
completed delivery test, **and** Part B reproduced and diagnosed. It does **not**
mean the default suite is green — Part B's commit is deliberately red — which is
why `F62_PART_A_SUITE_GREEN` is a separate field and why the red test must be
named.

```
F62_OUTCOME                     = PASS | PART_A_ONLY | PART_B_ONLY | FAIL | INCOMPLETE
F62_HELM_PINNED                 = <version, and both jobs it is installed in> | NOT_RUN
F62_HELM_SHA_VERIFIED           = YES | NO | NOT_RUN
F62_HELM_CONSUMERS_COVERED      = <every ci.yml job that invokes helm, and how each gets the pin> | NOT_RUN
F62_FLAG_REMOVED                = <the lines and call sites you changed> | NOT_RUN
F62_HELM_GUARD                  = <what it parses, what it accepts, what it does on unparseable output> | NOT_RUN
F62_HELM_GUARD_RED              = <the version you put on PATH, and what it printed> | NOT_RUN
F62_F60_RESTORE_ON_HELM3        = PASS | FAIL | NOT_RUN
F62_DELIVERY_TEST               = PASS | FAIL | NOT_RUN
F62_DELIVERY_CLUSTER_RUNS       = <count> | NOT_RUN
F62_PART_A_COMMIT               = <sha, and it must be green on its own>
F62_PART_A_SUITE_GREEN          = YES | NO | NOT_RUN   # NO on Part A's commit is a stop
F62_F61_LOCAL_DELIVERY_REPROVEN = <the F61 negative and restored 200 lines, under pinned helm 3> | NOT_RUN
F62_F61_CI_PROOF                = NOT_RUN              # the founder's push fills this, never this round
F63_PART_B_COMMIT               = <sha, expected red, NOT for merge> | NOT_RUN
F63_REPRODUCED                  = YES | NO | NOT_RUN   # NO is a stop, not a failure
F63_BARRIER                     = <where you paused the winner, and how you proved it had claimed> | NOT_RUN
F63_LOSER_EXHAUSTED_BOTH        = YES | NO | NOT_RUN
F63_LOOKUP_VALUE                = <what getSubmissionEventById returned at :625> | NOT_RUN
F63_WINNER_COMMITTED_MATCHING   = YES | NO | NOT_RUN
F63_RED_TEST_NAME               = <the exact test title left red> | NOT_RUN
F63_TOTAL_FAILURES              = <the full failure count on Part B's commit> | NOT_RUN
F63_OTHER_CALLERS               = <the three replayProcessingClaim call sites and which are affected> | NOT_RUN
F63_FIX_RECOMMENDED             = <what you would write, and what it costs> | NOT_RUN
F63_FIX_IMPLEMENTED             = NO                   # anything else is a stop
F62_ASSERTIONS_WEAKENED         = NONE                 # anything else is a stop
F62_ERRORS_IN_API_TEST          = <the Errors count on Part A's commit; must be 0> | NOT_RUN
F62_LINT                        = PASS | FAIL | NOT_RUN
F62_TYPECHECK                   = PASS | FAIL | NOT_RUN
F62_API_TEST                    = PASS | FAIL | NOT_RUN   # on Part A's commit; must be PASS
```

`F62_API_TEST` is measured **on Part A's commit** and must be `PASS`. Part B's
deliberate red is reported through `F63_RED_TEST_NAME` and
`F63_TOTAL_FAILURES`, never by relaxing this field.

## Out of scope

`apps/api/src` — including the fix Part B recommends — `apps/web`, `packages/`,
migrations, the Helm chart's own contents, the Keycloak realm, upgrading to helm
4, and any delivery-test leg other than the helm invocation and F60's restore.

## Ask first — stop, do not rule

Part B's fix, in any form · removing the flag breaks F60's restore on helm 3 ·
the pin needs a helm version other than a 3.x · a fix needs product source to
change · the chart itself must change · any change to a CI job's `needs:`.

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

**Two commits, and say which is which.** Part A's pin, flag removal and guard —
green on its own, with its watched-red output pasted and the completed delivery
test quoted — and Part B's reproduction and diagnosis, **left unfixed, left red,
and marked not for merge** · plus `founder docs/REPORT-F62.md` — machine-readable block first, then
the rulings, then **what you could not do**, in those words.
