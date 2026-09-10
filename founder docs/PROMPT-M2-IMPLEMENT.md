Implement `founder docs/BRIEF-M2.md` on `main`, **version 1**. Read the brief in
full before writing anything; it is the specification and this prompt only tells
you how to run the round.

Model: **luna**. The brief contains the migration verbatim, so this round is
transcription plus evidence — the work is in the fixture, not in the SQL. Work in
your own worktree — `tools/agent/worktree.sh new m2-business-key` — on your own
branch. Never commit to `main`, never merge, never push.

Before you start, read `AGENTS.md`, `packages/db/AGENTS.md`, and §1.2 of
`founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`.

**M2 does not depend on M1** and must not be merged into it. Two danger-zone
migrations in one review is what the danger-zone rule exists to prevent.

## What this round is

`record` has no unique constraint on its coordinate, so an objective register
would readmit a defect measured in the client's own workbook — 47 of 493 codes
duplicated in one quarter, 60 of 442 in the next. This round adds
`record.business_key` and a **partial** unique index, so a collection opts into
being a register while `AGG`'s collections stay lists.

## The one thing this round is really about

**The obvious index is wrong, and your fixture has to be able to say so.**

```sql
-- the wrong one
CREATE UNIQUE INDEX ON record (tenant_id, collection_id, entity_id, period_id, dim_tuple_id);
```

`AGG` sums many records at one coordinate — that is what the record store is
for; `0004`'s opening comment and `binding.repository.ts:909-918` both say it.
The global index would forbid that shape while passing any fixture that only
checks a duplicate is refused.

So **case 2 in Task 1 Step 1 is the deliverable**, not case 1. Step 6 makes you
install the wrong index on purpose and watch case 2 go red while case 1 stays
green. Without that observation you have a migration nobody has evidence for.

## Two smaller traps

**One — check what `seed()` returns before adding to it.** The fixture needs the
`YEAR '2026'` period id and the empty tuple id. If the helper at the top of
`schema.test.ts` does not expose them, extend its return object; do not insert a
second period, which would change what every other test in that file runs
against.

**Two — the brief claims nothing writes records today.** Verify it with the grep
in the brief and report the result. If there are hits, the brief is wrong about
the tree — stop and say so.

## Rulings, not stalls

Decide ordinary ambiguity and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

Stop for the brief's **Ask first** list, a danger-zone defect outside the brief,
or a contradiction with `AGENTS.md`. A correct stop is the protocol working.

## Before you hand back

```bash
pnpm lint && pnpm typecheck
pnpm -F @tide/db test
pnpm migration-check
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Report the acceptance block filled in, both Step 6 pastes, every ruling, and
**what you could not do**.
