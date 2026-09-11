Implement `founder docs/BRIEF-M4b.md`, **version 1**. Read the brief in full
before writing anything; it is the specification and this prompt only tells you
how to run the round.

Work in your own worktree — `tools/agent/worktree.sh new m4b-objective-projection`
— on your own branch. **Never commit to `main`, never merge, never push.**

Before you start, read `AGENTS.md`, `packages/db/AGENTS.md`, `apps/api/AGENTS.md`,
**D43** in `founder docs/ENGINEERING-DECISIONS.md`, `packages/db/ERD.md` §L2b, and
§1.1, §1.2 and §4.1 of `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`.

## What this round is

When a unit's registration is finally approved, its rows become records in the
`objective` collection — the list every later round reads. This is the **first
product code path that writes a record, a record value, a non-empty tuple, a tuple
member or a dimension member**. Until now only migrations, the seed and test
fixtures have written any of them.

Five tasks. **Four touch a danger zone** — `packages/db`, `apps/api/src/data/`,
and the approve path — and every one gets a line-by-line founder review.

## Set the database before anything else

5432 is held by a container that is not this project's; **do not stop it**. Bring
PostgreSQL up on 15432 and export the URL in **every** shell that runs a suite:

```bash
POSTGRES_HOST_PORT=15432 docker compose up -d postgres
export DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:15432/tide
```

Without the export the tests default to `127.0.0.1:5432` — another project's
server.

## The six things most likely to go wrong

**One — the signature format.** It is fixed in the brief, byte for byte, and pinned
by a literal test you write **before** the function. That literal is the one test in
this repository that is supposed to break only on an intentional decision: the
format is the identity, and changing it re-ids every tuple interned afterwards. Do
not "improve" it, do not add escaping, and do not write a second copy anywhere.

**Two — the right code in the wrong dimension.** The seed prefixes every member by
dimension, so a lookup that ignores the dimension finds the right member by code
alone and passes. The brief makes you add a code that exists in two level
dimensions. Without it your fixture cannot see the defect that shipped in M1c and
nearly shipped in M4.

**Three — a second tuple for one coordinate.** Two units registering the same
`(code, measure)` must share **one** `dim_tuple` row. Count them. That is D43's
identity property and the reason the objective and the measure sit in the tuple.

**Four — a half-written approval.** The projection runs inside the approve
transaction. The rollback case deletes a measure member between submit and
approve, then counts state, facts, records, tuples and members before and after.
Assert the counts, not only the error.

**Five — a second reader of "a register row".** Extract M4's row grouping so the
validator and the projection read the same rows. Two implementations of what a row
is will disagree on the first edge case nobody tested.

**Six — the duplicate rule M4 got wrong.** One objective code may carry several
measures — the founder decided that. M4 refuses it. Task 3 moves the uniqueness to
the `(code, measure)` pair. The spec has already been corrected.

## Rulings, not stalls

Decide ordinary ambiguity and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`, in the session
report.

Stop for the brief's **Ask first** list, for any column or table you find you need,
for any update or delete of an existing record, tuple or member, and for a
contradiction between the brief and `AGENTS.md`. A correct stop is the protocol
working; say so plainly.

## Before you hand back

```bash
pnpm lint && pnpm typecheck
pnpm -F @tide/db test
pnpm -F api test && pnpm -F web test
pnpm migration-check
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Run those last two **without a pipe** — `stray-processes.sh` enumerates by working
directory and counts the pipeline it is invoked through.

Report the acceptance block filled in verbatim including `M4B_OUTCOME`, every
watched-red paste, the statement count for a 100-row projection, the rendered
Vietnamese messages, every `Ruling:` line, and **what you could not do**. Never
report success for work that is partly done, and set `M4B_OUTCOME=BLOCKED` rather
than `PASS` if you stopped.
