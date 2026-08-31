# BRIEF F48 — make the resolver equality matrix a guard that actually runs, on both executors

**Version 2.** v1 (`14511ca`) was reviewed and returned `NO-GO`: four blockers
and two advisories, **all six upheld after I checked each against the source**.
One of them — the brief forbidding the very baseline edits its own controls
required — is on my own pre-flight checklist, and I shipped it anyway. One
review round this time, so v2's corrections are inline and this version ships.

Test-infrastructure round, `apps/api/test`. Target model: **luna**.
Closes **B2.7**. No product-source change, no threshold, no danger-zone edit.

## Revision

This is **v2**, written against `14511ca` on local `main` — the commit that
added v1 of this brief together with BRIEF-F47 and both review prompts. No
product source landed between v1 and v2.

`59c9951`, `4460c20` and `14511ca` are on local `main` and **not yet pushed**,
so CI has not run on them. The last green CI is `9599da2`, all four jobs.

Runs independently of **F47**, in another worktree. The two rounds share no file.

## Why this round exists

`AGENTS.md:416-422` names this file as its own worked example of a guard that is
not a guard:

> `apps/api/test/measurements/resolve-bindings.equality.ts` carries the nine
> scalar resolver cases, the batch baseline and — since F30 — a duplicate-binding
> control. It is a standalone script with a `main()`, matched by no vitest
> include, named by no package script and called by no workflow. **It has never
> run in CI.**

Re-checked: no `.github/workflows/*`, no `package.json` script and no tool
references it. It compares against two committed baselines and throws on a
difference (`resolve-bindings.equality.ts:413`, `:421`, `:423`, `:431`).

**Both baselines predate B2.** v1 said both were written at `384c087`; that was
wrong and the review corrected it:

| Baseline | Last written | Date |
|---|---|---|
| `resolve-bindings.equality.baseline.json` | `d4c1893` | 2026-08-22 |
| `resolve-bindings.batch-equality.baseline.json` | `384c087` | 2026-08-24 |

The resolver changed three times after the later of those — `a5ba2d4`,
`eaca183`, and B2 itself at `55cd27c` (2026-08-30). So the twelve committed
answers have sat unverified across the largest change the resolver has had.

## Two facts I measured before writing this, so the round does not have to

On this laptop (Apple silicon), Node `v22.18.0` via `fnm`, against the compose
PostgreSQL 17.10 on `127.0.0.1:5432`, on `4460c20`:

| Script | Result | Wall clock |
|---|---|---|
| `resolve-bindings.equality.ts` | `equality equal:true` (9 cases), `batch-equality equal:true` (3 cases), exit `0` | 1.25 s, 1.74 s |
| `resolve-bindings.f33-equality.ts` | the same twelve, `equal:true`, exit `0` | 2.28 s |

And the red path, so nobody wonders whether `process.exitCode = 1` at
`resolve-bindings.equality.ts:441` works: perturbing one `valueNum` in the scalar
baseline produced `equal:false`, `Error: Equality matrix differs from …`, and
**exit `1`**.

These are context, not acceptance. **Your machine's numbers are your own**, and
nothing in this round compares against mine except the preflight in step 0,
which you run yourself on your own database.

## The second file, and what it does and does not prove

`apps/api/test/measurements/resolve-bindings.f33-equality.ts` is the same matrix
against the same two baselines. `diff` gives three lines:

```
250c250,251
<     const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
---
>     await database.transaction().setIsolationLevel('repeatable read').execute(async (transaction) => {
>       const repository = PostgresBindingRepository.fromTransaction(transaction, SEED_IDS.tenant);
```

**v1 called this a read/write divergence guard. It is not, and the review was
right to narrow it.** Both static factories construct the same class
(`apps/api/src/data/binding.repository.ts:74`, `:78`), and `resolveBindings`
runs the same SQL through whatever `this.db` is (`:749`). What the pair proves
is **executor parity**: the same query, the same answers, whether it runs on a
pooled handle or inside a transaction. That is worth having and it is cheap. It
is not a proof about the concurrent write path, and the report must not say it
is.

**Use production's transaction, not F33's.** `repeatable read` was an F33
measurement artefact. Production creates the transaction with default isolation —
`binding.repository.ts:85-91` (`withTransaction`) and
`apps/api/src/data/submission.repository.ts:1240`. Build the transaction
variant the way production does. If that changes an answer, that is a finding;
see step 0 and the verdict table.

## What to build

**Step 0 — preflight, before touching anything.** On your own database, run both
existing scripts **unmodified** and record the result. This is the control for
the whole round: after the refactor, a red guard is ambiguous between a resolver
divergence and a mistake you made, and the preflight is the only thing that
separates them. If either script is red before you change a line, **stop and
report** — you have found something and the round is over.

Then:

1. **Extract the shared cases** — everything the two files have in common, which
   is `resolve-bindings.equality.ts:1` through the end of the `batchCases`
   object — into a module under `apps/api/test/measurements/`, parameterised by
   how the repository is obtained: from the database handle, or from a
   production-shaped transaction.
2. **Add a `.test.ts`** that runs both parameterisations and asserts each against
   the two committed baselines. It must be named so vitest collects it:
   `apps/api/vitest.config.ts` sets no `include`, so the default
   `**/*.{test,spec}.…` applies and a file not named `*.test.ts` is invisible.
   That naming *is* the defect this round fixes.
3. **The test's assertions are unconditional.** `F26_SKIP_EXPECTED=1` today skips
   **both** comparisons (`resolve-bindings.equality.ts:412`), so a test that
   inherited that variable from the environment would pass having checked
   nothing — a guard with an off switch is not a guard. The `.test.ts` must
   contain no such branch. Regeneration moves to a **separate CLI** over the
   extracted module, and the report says how a future round runs it.
4. **Prove which executor each case used.** Asserting two labelled expectations
   proves labels, not paths: an implementation that called `fromDatabase` twice
   would pass both green cases and still redden when the second label's
   expectation is perturbed. Assert the factory actually used for each variant —
   spying on the two statics is enough — and watch a deliberate swap fail.
5. **Retire the duplication.** Once the test covers both executors, the two
   442/444-line near-copies must not both survive as separate matrices. Removing
   `resolve-bindings.f33-equality.ts` is expected if nothing else reads it;
   **check that first and say what you found.**

**Do not add a CI workflow step.** `pnpm test` already runs in the `validate`
job (`.github/workflows/ci.yml`, step `Test`) against a real PostgreSQL service,
and a `.test.ts` is collected there with no workflow edit — and, unlike a CI
step, it also runs on a laptop. `AGENTS.md` is explicit that a comparison living
only in CI is the weaker shape.

## The acceptance that decides this round

**A guard nobody has watched fail is not a guard.** Six things, all pasted in the
report:

1. **It is collected.** The vitest line naming the new file, from a full
   `pnpm -F api test` run — not a filtered one. This is the point of the round:
   the previous artefact failed precisely by being uncollected.
2. **Red on a wrong scalar baseline.** Perturb one value, run, paste the failure,
   restore, show `git diff` clean.
3. **Red on a wrong batch baseline, alone**, with the scalar baseline untouched.
   In the current script the scalar comparison throws at `:421` before the batch
   comparison at `:431` is reached, so a batch-only regression must be shown to
   fail on its own or the second half is decorative.
4. **Red for each executor on its own.** Break the expectation for the
   transaction variant only; the run must fail and name that variant.
5. **Red on a swapped executor.** Wire the transaction variant to call
   `fromDatabase`, and show the factory assertion from step 4 of "What to build"
   catching it. Without this, item 4 proves a label.
6. **Still red with `F26_SKIP_EXPECTED=1` in the environment.** Perturb a
   baseline, set the variable, run, and show it fails anyway. This is the control
   for the off switch.

Also record the added wall-clock on `pnpm -F api test` — before and after, same
machine, same session. Mine says one to three seconds; if it is more than ten,
say so rather than absorbing it.

## Verdict — exhaustive, first matching row

```
F48_VERDICT=GUARD_LANDED | RESOLVER_DIVERGENCE | HARNESS_REGRESSION | INCONCLUSIVE
```

| Verdict | When |
|---|---|
| `RESOLVER_DIVERGENCE` | Step 0's preflight was red on an **unmodified** script, or the new guard is red **and** re-running the byte-identical pre-change scripts reproduces it |
| `HARNESS_REGRESSION` | The new guard is red and the byte-identical pre-change scripts are **green** on the same database in the same session |
| `GUARD_LANDED` | Preflight green, guard green, and all six acceptance items satisfied |
| `INCONCLUSIVE` | Anything else — say exactly which item you could not produce |

v1 declared any red result to be resolver news. It is not: this round changes
extraction, parameterisation and vitest wiring, and a mistake in any of those
produces the same colour. Re-running the originals is what tells them apart.

## If it is `RESOLVER_DIVERGENCE`

**Stop and report. Do not regenerate a baseline.**

`apps/api/src/data/` is a danger zone: a defect found there is reported, not
fixed, and never erased by rewriting the expectation it broke. Put the differing
cases, both executors' answers and the two baseline values in the report, and
hand back. That is a successful round.

(For what it is worth, both scripts were green on `4460c20` when I ran them, so
a divergence would surprise me. That is why it would matter.)

## Scope

**May change:** `apps/api/test/measurements/resolve-bindings.equality.ts`,
`apps/api/test/measurements/resolve-bindings.f33-equality.ts`, new files under
`apps/api/test/measurements/`, `founder docs/REPORT-F48.md`.

**Temporarily, restored byte-identical, never committed:** the two baseline JSON
files, for acceptance items 2, 3, 4, 5 and 6. This is explicitly authorised —
v1 forbade the edits its own controls required, which is a contradiction the
round would have had to stop on. **A committed change to either baseline remains
Ask first**, and `F48_BASELINES_UNCHANGED` must be `YES` at hand-back.

**May not change:** anything under `apps/api/src/`, `packages/`, `deploy/`,
`.github/`; `apps/api/vitest.config.ts`; `AGENTS.md`; `CLAUDE.md`; any other
measurement script for a closed round (F29–F46). Several of those also carry
`EXPECTED_` constants and none is in scope — if you think one of them is a guard
that should run, **name it in the report and leave it alone.**

## Machine

Node `22.18.0` through `fnm`, in every shell including a background one:

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v   # must print v22.18.0
```

A PostgreSQL you can create databases in.
`apps/api/test/support/test-database.ts:7` defaults to
`postgres://tide:tide_dev_password@127.0.0.1:5432/tide`, and
`createTestDatabase()` creates a private database per file, so it will not touch
a developer database — but start your **own** PostgreSQL from your worktree's
compose project rather than the primary checkout, where `dispose.sh` refuses to
run. Override `DATABASE_URL` if you use another port.

**The founder's primary Compose stack is down** and its volumes removed, so 5432
is free. No k3d, no delivery run, no image build is needed here.

```bash
tools/agent/worktree.sh new f48-equality-guard
# ... and before handing back:
tools/agent/dispose.sh
```

Then the two stray-worker checks in `AGENTS.md`: a `pnpm -F api dev` left running
from a retired worktree becomes a second pg-boss worker and has cost this project
three rounds.

## Report

`founder docs/REPORT-F48.md`, machine-readable block first:

```
F48_VERDICT=GUARD_LANDED|RESOLVER_DIVERGENCE|HARNESS_REGRESSION|INCONCLUSIVE
F48_PREFLIGHT_EQUALITY=GREEN|RED
F48_PREFLIGHT_F33=GREEN|RED
F48_TEST_COLLECTED=YES|NO
F48_BOTH_EXECUTORS=YES|NO
F48_TRANSACTION_ISOLATION=<what you used, and why>
F48_SCALAR_GREEN=YES|NO
F48_BATCH_GREEN=YES|NO
F48_CONTROL_SCALAR_RED=YES|NO
F48_CONTROL_BATCH_RED=YES|NO
F48_CONTROL_EXECUTOR_RED=YES|NO
F48_CONTROL_SWAPPED_FACTORY_RED=YES|NO
F48_CONTROL_SKIP_ENV_STILL_RED=YES|NO
F48_F33_DUPLICATE=REMOVED|KEPT|<reason>
F48_REGENERATION_PATH=<how a future round rewrites the baselines>
F48_SUITE_SECONDS_BEFORE=<n>
F48_SUITE_SECONDS_AFTER=<n>
F48_BASELINES_UNCHANGED=YES|NO
F48_SUITE=PASS|FAIL
```

`F48_SUITE` is `pnpm lint && pnpm typecheck && pnpm -F api test` — the suite, not
a control's outcome. `F48_BASELINES_UNCHANGED` must be `YES`; prove it with
`git status` on the two files. Then the six acceptance items with their pasted
output, the verdict row that decided, and **what you could not do.**

## Ask first

Any change under `apps/api/src/`. Any **committed** change to a baseline file.
Any new dependency. Any change to `apps/api/vitest.config.ts` — including
`include`, `testTimeout` or `fileParallelism`; that file carries measured reasons
in its comments and raising a timeout to make something fit is not this round's
call.

And if this brief contradicts `AGENTS.md` or `apps/api/AGENTS.md`, stop and say
so. A round that stops on a contradiction is the protocol working, and the cost
of that stop is mine.

## What this round may not conclude

It proves twelve committed answers on two executors, on the seeded workload
only. It says **nothing about the concurrent write path** — v1 claimed otherwise
and the review corrected it; both factories build the same class and run the
same SQL, so this is executor parity, not write-path parity. It says nothing
about performance, the pilot gate, a third template, or any coordinate the
matrix does not name. A guard over twelve cases is a regression net, not a proof
of correctness.

## Changed from v1

Every item is an upheld review finding, checked against the source before it was
accepted.

- **The off switch.** v1 allowed preserving `F26_SKIP_EXPECTED` in place; it
  skips both comparisons, so an inherited environment variable would have made
  the collected test pass having asserted nothing. Assertions are now
  unconditional, regeneration is a separate CLI, and acceptance item 6 is the
  control.
- **Labels, not paths.** v1's per-entry-point control perturbed one labelled
  expectation, which an implementation calling `fromDatabase` twice would also
  satisfy. The factory actually used is now asserted, and a deliberate swap is
  watched.
- **Red is now attributable.** v1 declared any red result resolver news, in a
  round that rewrites the harness. A preflight on the unmodified scripts, a
  re-run of them on a red result, and a four-value exhaustive verdict now
  separate a divergence from a harness regression.
- **The controls are authorised.** v1's Scope forbade changing the baselines and
  its Ask first required approval for any baseline change, while its own controls
  required perturbing them. Temporary watched-red mutations are now explicitly
  authorised, with byte-identical restoration; committed changes stay Ask first.
- **Provenance corrected.** v1 said both baselines were last written at
  `384c087`. The scalar one is `d4c1893`; both still predate B2, so the reason
  for the round survives.
- **The claim is narrowed.** v1 said wiring one entry point would rebuild the P1
  read/write gap. Both factories construct the same class and run the same SQL,
  so the pair proves executor parity, not write-path parity — and the transaction
  variant now uses production's default isolation rather than F33's
  `repeatable read`.
