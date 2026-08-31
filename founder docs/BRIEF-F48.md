# BRIEF F48 — make the resolver equality matrix a guard that actually runs, on both entry points

**Version 1.**

Test-infrastructure round, `apps/api/test`. Target model: **luna**.
Closes **B2.7**. No product-source change, no threshold, no danger-zone edit.

## Revision

This is **v1**, written against `4460c20` on local `main`. The commit adding
this brief sits on top and adds only this document.

`59c9951` and `4460c20` are on local `main` and **not yet pushed**, so CI has
not run on them. The last green CI is `9599da2`, all four jobs. Neither commit
touches anything this round reads.

Runs independently of **F47**, which is being handed to another agent in another
worktree at the same time. The two rounds share no file.

## Why this round exists

`AGENTS.md:416-422` names this file as its own worked example of a guard that
is not a guard:

> `apps/api/test/measurements/resolve-bindings.equality.ts` carries the nine
> scalar resolver cases, the batch baseline and — since F30 — a duplicate-binding
> control. It is a standalone script with a `main()`, matched by no vitest
> include, named by no package script and called by no workflow. **It has never
> run in CI.**

Re-checked today: no `.github/workflows/*`, no `package.json` script and no tool
references it. It compares against two committed baselines —
`resolve-bindings.equality.baseline.json` and
`resolve-bindings.batch-equality.baseline.json` — and throws on a difference
(`resolve-bindings.equality.ts:413`, `:421`, `:423`, `:431`).

**Those baselines were last written at `384c087`. B2 replaced the resolver's
`coarse_candidates` CTE at `55cd27c`, after them.** So the twelve committed
answers have sat unverified across the largest change the resolver has had.

## Two facts I measured before writing this, so the round does not have to

Both on this laptop (Apple silicon), Node `v22.18.0` via `fnm`, against the
compose PostgreSQL 17.10 on `127.0.0.1:5432`, on `4460c20`:

| Script | Result | Wall clock |
|---|---|---|
| `resolve-bindings.equality.ts` | `equality equal:true` (9 cases), `batch-equality equal:true` (3 cases), exit `0` | 1.25 s, 1.74 s |
| `resolve-bindings.f33-equality.ts` | same twelve, `equal:true`, exit `0` | 2.28 s |

And the red path, so nobody has to wonder whether `process.exitCode = 1` at
`resolve-bindings.equality.ts:441` actually works: perturbing one `valueNum` in
`resolve-bindings.equality.baseline.json` produced `equal:false`,
`Error: Equality matrix differs from …`, and **exit `1`**.

**So the guard is green today and it is cheap.** That is the fact this round
starts from — and it means a red result during this round is *news about the
resolver*, not a wiring problem. See "If it goes red" below.

## There are two of these files, not one, and that is the point

`apps/api/test/measurements/resolve-bindings.f33-equality.ts` is the same
matrix. `diff` gives **three lines**:

```
250c250,251
<     const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
---
>     await database.transaction().setIsolationLevel('repeatable read').execute(async (transaction) => {
>       const repository = PostgresBindingRepository.fromTransaction(transaction, SEED_IDS.tenant);
```

Both static factories exist — `apps/api/src/data/binding.repository.ts:74` and
`:78` — and both files read the **same two baseline files**. The repository
therefore already asserts that the two entry points produce byte-identical
answers; nobody has ever run the assertion.

This matters more than the duplication does. `AGENTS.md` records the failure it
prevents: *"P1's cases all asserted the write path, so a read/write divergence
would have left them green."* Wiring only `fromDatabase` would rebuild exactly
that gap, in the round that exists to close it. **Wire both.**

## What to build

**One** set of cases, run through **both** entry points, collected by vitest.

1. Extract the case-building — everything the two files share, which is
   `resolve-bindings.equality.ts:1` through the end of the `batchCases` object —
   into a module parameterised by how the repository is obtained: from the
   database handle, or from a `repeatable read` transaction. It stays under
   `apps/api/test/measurements/`.
2. Add a **`.test.ts`** that runs both parameterisations and asserts each
   against the two committed baselines. It must be named so vitest collects it:
   `apps/api/vitest.config.ts` sets no `include`, so the default
   `**/*.{test,spec}.…` applies, and a file that is not `*.test.ts` is invisible.
   That naming *is* the defect this round fixes; do not reintroduce it.
3. Keep a way to regenerate the baselines. The current mechanism is
   `F26_SKIP_EXPECTED=1` plus captured stdout
   (`resolve-bindings.equality.ts:412`). Preserve an equivalent — a thin CLI over
   the extracted module is fine — and say in the report how a future round
   regenerates them.
4. Retire the duplication: after the test covers both paths, the two 442/444-line
   near-copies must not both survive as separate matrices. Removing
   `resolve-bindings.f33-equality.ts` is expected if nothing else reads it;
   **check that first and say what you found.**

**Do not add a CI workflow step.** `pnpm test` already runs in the `validate`
job (`.github/workflows/ci.yml`, step `Test`) against a real PostgreSQL service,
and a `.test.ts` is picked up there with no workflow edit — and, unlike a CI
step, it also runs on a laptop. `AGENTS.md` is explicit that a guard whose
comparison lives only in CI is the weaker of the two shapes.

## The acceptance that decides this round

**A guard nobody has watched fail is not a guard.** Four things, all in the
report:

1. **It is collected.** Paste the vitest output line naming the new file, from a
   full `pnpm -F api test` run — not a filtered one. This is the whole point of
   the round: the previous artefact failed precisely by being uncollected.
2. **It is red when the scalar baseline is wrong.** Perturb one value in
   `resolve-bindings.equality.baseline.json`, run, paste the failure, restore,
   and show `git diff` clean on the baselines afterwards.
3. **It is red when the batch baseline is wrong** — perturbed on its own, with
   the scalar baseline untouched. The scalar comparison throws first in the
   current script (`:421` before `:431`), so a batch-only regression must be
   shown to fail on its own or the second half is decorative.
4. **Each entry point is red on its own.** Break the expectation for the
   `fromTransaction` path only, and show that the run fails and names the
   transaction case. A test that runs both paths but folds them into one
   assertion cannot tell you which one moved, and the read/write divergence
   above is exactly the thing it would hide.

Also record the added wall-clock on `pnpm -F api test` — before and after, same
machine, same session. My measurement says this is one to three seconds; if it
is more than ten, say so rather than absorbing it.

## If it goes red

**Stop and report. Do not regenerate a baseline.**

The baselines predate B2 and this round is the first thing to check them since.
A difference is a resolver finding, and `apps/api/src/data/` is a danger zone —
a defect found there is reported, not fixed, and certainly not erased by
rewriting the expectation it broke. Put the differing cases, both entry points'
answers, and the two baseline values in the report, and hand back. That is a
successful round.

(For what it is worth: I ran both scripts on `4460c20` and both were green, so a
red here would surprise me. That is the reason it would matter.)

## Scope

**May change:** `apps/api/test/measurements/resolve-bindings.equality.ts`,
`apps/api/test/measurements/resolve-bindings.f33-equality.ts`, new files under
`apps/api/test/measurements/`, `founder docs/REPORT-F48.md`.

**May not change:** the two baseline JSON files — their content is the guard;
anything under `apps/api/src/`, `packages/`, `deploy/`, `.github/`;
`apps/api/vitest.config.ts`; `AGENTS.md`; `CLAUDE.md`; any other measurement
script for a closed round (F29–F46). Several of those also carry `EXPECTED_`
constants and none of them is in scope — if you think one of them is a guard
that should run, **name it in the report and leave it alone.**

## Machine

Node `22.18.0` through `fnm`, in every shell including a background one:

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v   # must print v22.18.0
```

A PostgreSQL you can create databases in. `apps/api/test/support/test-database.ts:7`
defaults to `postgres://tide:tide_dev_password@127.0.0.1:5432/tide` and
`createTestDatabase()` creates a private database per file, so it will not touch
a developer database — but start your **own** PostgreSQL from your worktree's
compose project rather than the primary checkout, where `dispose.sh` refuses to
run. Override `DATABASE_URL` if you use another port.

**The founder's primary Compose stack is down** — I stopped it and removed its
volumes, so 5432 is free. No k3d, no delivery run and no Docker image build is
needed in this round.

```bash
tools/agent/worktree.sh new f48-equality-guard
# ... and before handing back:
tools/agent/dispose.sh
```

Then the two stray-worker checks in `AGENTS.md`: a `pnpm -F api dev` left
running from a retired worktree becomes a second pg-boss worker and has cost
this project three rounds.

## Report

`founder docs/REPORT-F48.md`, machine-readable block first:

```
F48_TEST_COLLECTED=YES|NO
F48_BOTH_ENTRY_POINTS=YES|NO
F48_SCALAR_GREEN=YES|NO
F48_BATCH_GREEN=YES|NO
F48_CONTROL_SCALAR_RED=YES|NO
F48_CONTROL_BATCH_RED=YES|NO
F48_CONTROL_TRANSACTION_RED=YES|NO
F48_F33_DUPLICATE=REMOVED|KEPT|<reason>
F48_REGENERATION_PATH=<how a future round rewrites the baselines>
F48_SUITE_SECONDS_BEFORE=<n>
F48_SUITE_SECONDS_AFTER=<n>
F48_BASELINES_UNCHANGED=YES|NO
F48_SUITE=PASS|FAIL
```

`F48_SUITE` is `pnpm lint && pnpm typecheck && pnpm -F api test` — the suite,
not a control's outcome. `F48_BASELINES_UNCHANGED` must be `YES`; prove it with
`git status` on the two files. Then the four acceptance items with their pasted
output, and **what you could not do.**

## Ask first

Any change under `apps/api/src/`. Any change to a baseline file. Any new
dependency. Any change to `apps/api/vitest.config.ts` — including `include`,
`testTimeout` or `fileParallelism`; that file carries measured reasons in its
comments and raising a timeout to make something fit is not this round's call.

And if this brief contradicts `AGENTS.md`, stop and say so. A round that stops
on a contradiction is the protocol working, and the cost of that stop is mine.

## What this round may not conclude

It proves twelve committed answers and two entry points, on the seeded workload
only. It says nothing about performance, about the pilot gate, about a third
template, or about any coordinate the matrix does not name. A guard over twelve
cases is a regression net, not a proof of correctness.
