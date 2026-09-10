Implement `founder docs/BRIEF-M1b.md`, **version 1**. Read the brief in full
before writing anything; it is the specification and this prompt only tells you
how to run the round.

Work in your own worktree — `tools/agent/worktree.sh new m1b-member-vocabulary` —
on your own branch. **Never commit to `main`, never merge, never push.**

Before you start, read `AGENTS.md`, `packages/db/AGENTS.md`, `packages/db/ERD.md`
(its 2026-09-10 amendment authorises this migration), `apps/api/AGENTS.md`, and
§1.3 of `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`.

## What this round is

The previous round made a cell hold words. This one makes a cell hold **one of a
declared set of words**, refused at the server when it is not — the control the
workbook this replaces does not have, where a dropdown exists and paste walks
straight past it.

It does **not** build the dropdown. That is round M1c.

## Danger zone, twice

`packages/db/` and `apps/api/src/data/` are both reviewed line by line by the
founder. Three consequences:

- **A defect you find in either that is not in the brief is reported, not fixed.**
- Keep the five commits separate as the brief lists them; each is a gate for a
  human reader.
- If the brief and `AGENTS.md` disagree, **stop**. The brief is wrong more often
  than the rules are.

**Another round (M3) is in flight** on `packages/shared/src/api-contract.ts` and
`apps/api/src/binding/bands.ts`. Do not touch either file. And do not run a db
suite while that round is running — the suite uses the fixed database `tide_test`
and the cluster-global role `tide_app`.

## The five things most likely to go wrong

**One — adding `'MEMBER'` and leaving `0029`'s constraints naming `'TEXT'`.**
They would let a MEMBER indicator claim `SUM` and claim `DERIVED_PLUS_ADJUSTMENT`
— and the approval path's early skip is documented as safe *because* a qualitative
indicator cannot be an adjustment. Task 1 rewrites both as a positive numeric
list. That rewrite is the point of the task, not tidying.

**Two — a validator that refuses a blank cell.** The registration form is 100 rows
and a unit with 20 objectives leaves 80 empty; `commit.service.ts:370` already
skips an empty INPUT cell for exactly that reason. Task 4 case 3 is what stands
between the design and a register nobody can submit. Break it on purpose and watch
it fail, as the brief says.

**Three — decoys that hide nothing.** Task 3's lookup must be proved against a
code that exists **under another dimension** and a code that exists **under
another tenant**. A lookup ignoring either predicate answers the first two cases
correctly. Seed the neighbours so they genuinely hold the code.

**Four — the i18n key typecheck cannot find.** `api-errors.ts` is an exhaustive
`Record`, so the compiler catches that half. `apps/web/test/vocabulary.test.ts:57`
enumerates the failure codes at runtime and needs a real Vietnamese sentence.
Add both strings, or the web suite goes red at the end of the round.

**Five — one query per cell.** Up to 73 objectives × 3 months of status cells is
219 round trips per submit if the lookup is per cell. Batch it; the brief says so
and it is on the Ask-first list.

## Rulings, not stalls

Decide ordinary ambiguity and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

Stop for the brief's **Ask first** list, a danger-zone defect outside the brief,
or a contradiction with `AGENTS.md`. A correct stop is the protocol working — say
so plainly and I will answer fast.

## Before you hand back

```bash
pnpm lint && pnpm typecheck
pnpm -F @tide/db test && pnpm -F api test && pnpm -F web test
pnpm migration-check
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Run the last two **without a pipe** — `stray-processes.sh` counts the pipeline it
is invoked through and reports a false stray otherwise.

Report the acceptance block filled in verbatim including `M1B_OUTCOME`, all six
watched-red pastes, every `Ruling:` line, and **what you could not do**. Never
report success for work that is partly done, and set `OUTCOME=BLOCKED` rather than
`PASS` if you stopped.
