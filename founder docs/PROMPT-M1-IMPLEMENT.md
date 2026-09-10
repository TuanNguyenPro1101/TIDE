Implement `founder docs/BRIEF-M1.md` on `main`, **version 1**. Read the brief in
full before writing anything; it is the specification and this prompt only tells
you how to run the round.

Model: **terra**. Work in your own worktree —
`tools/agent/worktree.sh new m1-qualitative` — on your own branch. Never commit
to `main`, never merge, never push.

Before you start, read `AGENTS.md`, `packages/db/AGENTS.md`, `apps/api/AGENTS.md`,
and §0–§1 of `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`. This is the first
round of a six-round workstream for a new pilot business process, so nothing
above it is settled by precedent.

## What this round is

TIDE has no cell a unit can type words into. Two rules in two files combine to
forbid it — an unbound cell is locked, and a bound cell must approve to a finite
number. This round adds three qualitative `indicator.value_type` values and
makes the approval path skip them, so one form can carry a figure and the
sentence that explains it.

It adds a **capability**. It builds no template and no screen.

## This is a danger-zone round, and that changes how you behave

`packages/db/` and the freeze-on-approve path are reviewed line by line by the
founder. Two consequences:

- **A defect you find in `packages/db/` that is not in the brief is reported,
  not fixed.** Write it in the session report and keep going.
- Task 1 and Task 3 are the two commits that will be read hardest. Keep them
  separate; do not fold Task 2 into Task 3 to save a commit.

## The five things most likely to go wrong

**One — the negative cases failing for the wrong reason.** In Task 1 Step 2,
three of the four new tests fail because the constraints do not exist, which
means the inserts *succeed* and `rejects.toThrow` fails. That is a different
failure shape from the first case, which fails on the existing CHECK. Both are
required evidence. A negative that fails for the wrong reason has not been
watched red.

**Two — trusting the brief's list of consumers instead of the compiler.** Task 2
Step 2 exists because `NUMBER_FORMATS` is typed as
`Record<IndicatorRecord['valueType'], string>`, so widening the union makes
`pnpm typecheck` enumerate every site that must change. **Paste the full error
list.** If it names a file the brief does not mention, stop and say so — do not
edit it.

**Three — half a fixture.** Task 3 asserts no fact was written *and* that the
words are still in `submission_cell_value`. The first half alone passes for an
implementation that threw the text away. Task 3 Step 6 makes you break it in
both directions and watch each half go red on its own. Do both, paste both.

**Four — a validator that refuses everything.** Task 4 and Task 5 each have a
positive control: `'Đạt'` must still approve, and a `SELF`-scoped qualitative
binding must still publish. A guard that rejects every member value and every
qualitative binding passes the negatives and is useless.

**Five — the `-- down` narrows a CHECK.** It fails if a qualitative indicator
exists, which is correct. `pnpm -F @tide/db test` rolls every migration back, so
run the **full** db suite, not just `schema.test.ts`, and report what the
rollback did.

## Rulings, not stalls

For ordinary ambiguity, decide and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`, in the
session report. Task 4 names one explicitly (batched member lookup or per-cell).

Stop only for the brief's **Ask first** list, a danger-zone defect, or a
contradiction between the brief and `AGENTS.md`. A correct stop is the protocol
working — say so plainly and I will answer fast.

## Before you hand back

```bash
pnpm lint && pnpm typecheck
pnpm -F @tide/db test && pnpm -F api test
pnpm migration-check
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Report the acceptance block from the brief verbatim, filled in, then the prose:
what `typecheck` named, both watched-red pastes, every ruling, and **what you
could not do**. Never report success for work that is partly done.
