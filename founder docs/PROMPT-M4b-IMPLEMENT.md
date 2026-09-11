Implement `founder docs/BRIEF-M4b.md`, **version 3** (terra). Read the brief in
full before writing anything — including **Changed from v2** and **Changed from
v1**, which record nineteen faults two reviews found in the earlier versions — and
**D71** in `founder docs/ENGINEERING-DECISIONS.md`, where the founder confirmed the
two decisions the brief implements. The brief is the specification; this prompt
only tells you how to run the round.

Work in your own worktree — `tools/agent/worktree.sh new m4b-objective-projection`
— on your own branch. **Never commit to `main`, never merge, never push.**

Before you start, read `AGENTS.md`, `packages/db/AGENTS.md`, `apps/api/AGENTS.md`,
**D43** and **D71** in `founder docs/ENGINEERING-DECISIONS.md`,
`packages/db/ERD.md` §L2b, and §1.1, §1.2, §2.2 and §4.1 of
`founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`.

## What this round is

When a unit's registration is finally approved, its rows become records in the
`objective` collection — the list every later round reads. It is the **first
product code path that writes a record, a record value, a non-empty tuple, a tuple
member or a dimension member**. It also gives the register the ninth column it
should always have had, corrects the duplicate rule M4 shipped, and refuses to open
a revision of an approved register.

Seven tasks. **Five touch a danger zone or the submission state machine** —
`packages/db`, `apps/api/src/data/`, the approve path and `revise()` — and every one
gets a line-by-line founder review.

## Set the database before anything else

5432 is held by a container that is not this project's; **do not stop it**:

```bash
POSTGRES_HOST_PORT=15432 docker compose up -d postgres
export DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:15432/tide
```

Export it in **every** shell that runs a suite — without it the tests default to
5432, another project's server.

## The things most likely to go wrong

Almost every fault the reviews found was the same one: **a fixture a wrong
implementation could still pass.** For every fixture you write, name the wrong
implementation it exists to catch, break the code that way, and watch it go red.
If you find a way a wrong implementation still passes, add the case that catches it
and say so.

**One — a race that happens to run in order.** Two calls started together may run
one after the other. The barrier is an **observed lock wait** in `pg_stat_activity`,
released in a `finally` — the brief's precedent is
`audit-chain-serialisation.integration.test.ts`. A contender never seen waiting is a
failed test, not a pass.

**Two — a decoy two checks refuse.** A case that two predicates both reject cannot
show either one missing. Build the interner's three membership cases so each has
exactly one predicate standing between it and acceptance; the approval-level tenant
decoys need two removals to go red, by design, and the report says which layer
caught each single removal.

**Three — a tenant decoy this tenant can still see through.** A second tenant with
the same codes under its own dimensions proves nothing. The decoys are rows **this
tenant lacks and another tenant has**.

**Four — a rollback that happens before the thing it rolls back.** The injected
`insertApproval` failure fires only after it has read the projection's keys through
the same transaction; otherwise it throws a different error.

**Five — the stale store.** Pre-seed the in-memory store with M4's two files. An
empty store passes whether or not the ids were bumped.

**Six — the column shift.** `OBJ_OWNER` goes in column C, so everything from level 1
on moves one to the right, in every test that addresses a register cell by letter.

**Seven — a statement counter on the wrong connection.** Zero equals zero. The count
must be non-zero, equal for 1 row and for 100 rows with 100 distinct codes, and at
most 12.

## Rulings, not stalls

Decide ordinary ambiguity and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`, in the session
report.

Stop for the brief's **Ask first** list, for any column or table you find you need,
for any update or delete of an existing record, tuple or member, and for a
contradiction between the brief and `AGENTS.md`. If the statement budget cannot be
met — non-zero, 1-row and 100-row equal, and at most 12 — **stop and report the
numbers** rather than raising it. A correct stop is the protocol working; say so
plainly.

## Before you hand back

```bash
pnpm lint && pnpm typecheck
pnpm -F @tide/db test
pnpm -F api test && pnpm -F web test
pnpm migration-check
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Run those last two **without a pipe** — `stray-processes.sh` counts the pipeline
it is invoked through.

Report the acceptance block filled in verbatim including `M4B_OUTCOME`, every
watched-red paste, both statement counts, the rendered Vietnamese messages, every
`Ruling:` line, and **what you could not do**. Never report success for work that
is partly done, and set `M4B_OUTCOME=BLOCKED` rather than `PASS` if you stopped.
