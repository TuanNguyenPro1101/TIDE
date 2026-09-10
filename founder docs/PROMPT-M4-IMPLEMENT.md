Implement `founder docs/BRIEF-M4.md`, **version 1**. Read the brief in full
before writing anything; it is the specification and this prompt only tells you
how to run the round.

Work in your own worktree — `tools/agent/worktree.sh new m4-objective-register`
— on your own branch. **Never commit to `main`, never merge, never push.**

Before you start, read `AGENTS.md`, `packages/db/AGENTS.md`, `apps/api/AGENTS.md`,
and §1.1, §2 and §4.2 of `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`.

## What this round is

The registration form. A unit opens it, types up to a hundred objectives with
dropdowns for the level and measure columns, and presses *Gửi duyệt*; the server
refuses a part-filled row, a duplicate code and a malformed code.

Four tasks, four commits. **Tasks 1 and 2 are in a danger zone** —
`packages/db/src/seed.ts` — and get a line-by-line founder review. There is no
migration this round: everything the design needs already exists in the schema.

The brief moves two things out of the spec's M4 row and says why, with evidence:
the projection into the `objective` collection becomes its own round, and the
non-blocking TCT-link warning is not built because the submit path has no
warning channel to carry it. Both are the founder's to overrule. Do not build
either.

## The five things most likely to go wrong

**One — a fixture that cannot see the wrong dropdown.** Four MEMBER columns
point at four different dimensions. A fixture that asserts "each column has a
vocabulary" passes when three of the four carry the first dimension's list, and
that is not hypothetical: the previous round in this workstream shipped exactly
that defect and it was found only by breaking the fixture. Assert each column
against **its own** dimension, separately.

**Two — row 100.** An off-by-one leaves 99 rows and every "at least 90"
assertion stays green. Assert the first row, the last row, and the exact binding
count.

**Three — the blank row.** A unit with 20 objectives leaves 80 rows empty. The
"part-filled row is refused" rule must not refuse a wholly blank one. That case
is the control and it stays green through every deliberate break.

**Four — the demo contract this round breaks on purpose.**
`tools/demo-preflight.mjs:75` names exactly two templates. A third makes the
demo red, and that guard is working. Extend it, keep it exact, and never turn an
exact count into a lower bound.

**Five — a Vietnamese message with an unfilled placeholder.** The round before
last shipped one interpolating `{{cell}}` while the error carried `cellRef`, so
literal braces reached the user's screen with 529 tests green over it. Nothing
in this repository compares a message's placeholders against the params of the
error that carries it. Render each of your three messages with the exact params
your throw site supplies and paste the result.

## Rulings, not stalls

Decide ordinary ambiguity and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`, in the
session report.

Stop for the brief's **Ask first** list, for anything that would write a
`record` row, or for a contradiction between the brief and `AGENTS.md`. Stop
also if `POST /issuances` refuses a `YEAR`-grain period — the brief flags that
as unverified, and publishing the template still stands as a deliverable.
A correct stop is the protocol working; say so plainly.

## Before you hand back

```bash
pnpm lint && pnpm typecheck
pnpm -F @tide/db test
pnpm -F api test && pnpm -F web test
pnpm migration-check
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Run those last two **without a pipe** — `stray-processes.sh` enumerates by
working directory and counts the pipeline it is invoked through, so
`dispose.sh | tail` reports a false stray.

Tasks 1, 2 and 4 need PostgreSQL: `docker compose up -d postgres` from your own
worktree. Task 3's hand-walk needs port 8080. 5432 and 8080 are free.

Report the acceptance block filled in verbatim including `M4_OUTCOME`, every
watched-red paste, the three rendered Vietnamese messages, every `Ruling:` line,
and **what you could not do**. Never report success for work that is partly
done, and set `M4_OUTCOME=BLOCKED` rather than `PASS` if you stopped.
