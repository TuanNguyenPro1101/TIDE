Implement `founder docs/BRIEF-M3.md`, **version 1**. Read the brief in full before
writing anything; it is the specification and this prompt only tells you how to
run the round.

Work in your own worktree — `tools/agent/worktree.sh new m3-tuple-axis` — on your
own branch. **Never commit to `main`, never merge, never push.**

Before you start, read `AGENTS.md`, `apps/api/AGENTS.md`, and §1.1 and §1.4 of
`founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`.

## What this round is

A binding band can vary the indicator, the period offset and the currency down
its rows. It cannot vary the dimension tuple — and the form this workstream is
building has one row per (objective × measure), every row on the **same**
indicator, distinguished only by the tuple. This round adds that axis.

Three files, three commits, **no danger zone**: no migration, no `packages/db/`,
no approval path. This is the first round of the workstream a human does not have
to review line by line.

## The three things most likely to go wrong

**One — asserting the count instead of the mapping.** An implementation that
ignores the axis and copies the band's own tuple into every row produces exactly
the right *number* of bindings. Only three distinct tuple ids asserted in row
order tell the two apart, which is why the brief insists `tupleA`, `tupleB` and
`tupleC` differ from each other and from the existing `tuple`.

**Two — no control for the shape everything else uses.** Every band in the
repository today declares no tuple axis. Case 3 in Task 2 is what stops an
implementation that requires the axis, or that overwrites the tuple with the
first axis value regardless. It must stay green throughout.

**Three — proving the expander and calling it done.** Task 3 exists because the
previous round in this workstream shipped exactly that gap: it proved the grid
reverts a formatted cell and proved numeric bindings keep their format, and
nothing proved the API withheld the format from a qualitative one — deleting the
guard clause left all 392 API tests green. Tasks 1 and 2 here prove the contract
and the expander. Task 3 proves `publish` persists what the expander produced. If
it passes first time, **say so and then break Task 2 to watch it fail** — a seam
test that cannot fail is not a seam test.

## Rulings, not stalls

Decide ordinary ambiguity and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`, in the session
report. Task 3 names one explicitly.

Stop for the brief's **Ask first** list or a contradiction between the brief and
`AGENTS.md`. A correct stop is the protocol working — say so plainly.

## Before you hand back

```bash
pnpm lint && pnpm typecheck
pnpm -F api test && pnpm -F web test
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Run those last two **without a pipe** — `stray-processes.sh` enumerates by working
directory and counts the pipeline it is invoked through, so `dispose.sh | tail`
reports a false stray.

Report the acceptance block filled in verbatim including `M3_OUTCOME`, all three
watched-red pastes, every `Ruling:` line, and **what you could not do**. Never
report success for work that is partly done, and set `OUTCOME=BLOCKED` rather than
`PASS` if you stopped.
