Implement `founder docs/BRIEF-M4b.md`, **version 2**. Read the brief in full before
writing anything — including **Changed from v1**, which records eleven faults a
review found in v1 — and the two **founder decisions** it assumes. It is the
specification; this prompt only tells you how to run the round.

Work in your own worktree — `tools/agent/worktree.sh new m4b-objective-projection`
— on your own branch. **Never commit to `main`, never merge, never push.**

Before you start, read `AGENTS.md`, `packages/db/AGENTS.md`, `apps/api/AGENTS.md`,
**D43** in `founder docs/ENGINEERING-DECISIONS.md`, `packages/db/ERD.md` §L2b, and
§1.1, §1.2, §2.2 and §4.1 of `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`.

## What this round is

When a unit's registration is finally approved, its rows become records in the
`objective` collection — the list every later round reads. It is the **first
product code path that writes a record, a record value, a non-empty tuple, a tuple
member or a dimension member**. It also gives the register the ninth column it
should always have had, and corrects the duplicate rule M4 shipped.

Six tasks. **Four touch a danger zone** — `packages/db`, `apps/api/src/data/`, and
the approve path — and every one gets a line-by-line founder review.

## Set the database before anything else

5432 is held by a container that is not this project's; **do not stop it**:

```bash
POSTGRES_HOST_PORT=15432 docker compose up -d postgres
export DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:15432/tide
```

Export it in **every** shell that runs a suite — without it the tests default to
5432, another project's server.

## The seven things most likely to go wrong

**One — a signature literal that cannot see a broken generator.** Use the crossed
pairs exactly as the brief gives them. v1's pairs sorted the same way whether the
two id lists were sorted together or apart, so a generator that sorts them apart
and zips them passed. The literal is written before the function, and it is the
one test here that is meant to break only on a deliberate decision.

**Two — racing.** Both concurrent fixtures need two real connections started
together, not two calls in sequence: a select-then-insert interning passes every
sequential test and throws in production. Open the second pool with `@tide/db`'s
`createDatabase()`.

**Three — decoys that can be dodged by luck.** The shared code sits in **both**
level columns of **one** row, and a second tenant holds the same codes. Row 100 is
filled. If you find a way a wrong lookup still passes, add the case that catches it
and say so.

**Four — a rollback that proves nothing.** Throw from `insertApproval`, which runs
**after** the projection in the same transaction, and compare exact rows of all
five tables before and after. Then move the projection outside the transaction on
purpose and watch the rows survive — that is the only way that case can go red.

**Five — the stale workbook file.** The publish script reads an existing file
rather than overwriting it. The ninth column needs the file id bumped to `-v2`, or
one machine publishes against an eight-column file.

**Six — the same-pair refusal that is already red.** The current validator already
refuses two rows with one code, so that case only goes red on its new `measure`
parameter. Assert it.

**Seven — two founder decisions are assumptions until he confirms them.** Append by
key, and a required ninth column. If either is overruled before you start, the
brief will say so in a new version; do not decide them yourself.

## Rulings, not stalls

Decide ordinary ambiguity and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`, in the session
report.

Stop for the brief's **Ask first** list, for any column or table you find you need,
for any update or delete of an existing record, tuple or member, and for a
contradiction between the brief and `AGENTS.md`. If the statement budget cannot be
met — 1-row and 100-row equal, and at most 12 — **stop and report the numbers**
rather than raising it. A correct stop is the protocol working; say so plainly.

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
