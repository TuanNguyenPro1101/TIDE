Implement `founder docs/BRIEF-M1c.md`, **version 1**. Read the brief in full
before writing anything; it is the specification and this prompt only tells you
how to run the round.

Work in your own worktree — `tools/agent/worktree.sh new m1c-member-dropdown` —
on your own branch. **Never commit to `main`, never merge, never push.**

Before you start, read `AGENTS.md`, `packages/grid/AGENTS.md`,
`apps/web/AGENTS.md`, **D70** in `founder docs/ENGINEERING-DECISIONS.md`, and §7
of `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`.

## What this round is

The server already refuses a status code the tenant's catalogue does not declare
— at submit, in Vietnamese, and only after the unit has typed a hundred rows.
This round gives them the list up front: three new Univer packages, a
`vocabulary` on the cell, one read on the server, and one line in the SPA that
carries it across.

Five tasks, five commits. **One of them is in a danger zone** —
`apps/api/src/data/binding.repository.ts`, Task 3, one `SELECT`. The brief says
so, and says why the spec was wrong to claim this round had none.

## Task 1 is a gate, not a warm-up

D70 approved three packages from a registry lookup and left two questions open
on purpose: **can the plugin attach to the instance `native-instance.ts` builds,
and does any of it run headless in vitest.** Nobody has run it. Task 1 answers
both by running.

If the plugin cannot be registered, or a rule cannot be applied to a range:
**stop and report.** Do not hand-write a dropdown to keep the round moving —
D70 says in writing to come back to the decision instead. A round that stops
there has done its job.

I have already unpacked the three `0.25.1` tarballs and read their type
declarations, so the class names, the builder call, the facade subpath and the
status enum in the brief are verified rather than remembered. Use them. What is
**not** verified is the two things above.

## The four things most likely to go wrong

**One — proving the model instead of the screen.** `getValidatorStatus()`
returning `INVALID` says the rule validates. It does not say a dropdown arrow
rendered, and a round that ships a correct validator with no visible list has
delivered the opposite of the point. Assertion 5 of Task 1 exists for that, and
`BLOCKED` there is an honest answer where four green assertions standing in for
it is not.

**Two — the join nobody's guard can see.** The browser fixture builds its own
workbook. The API fixture asserts the API's own output. Between them,
`serverWorkbook` in `GridWorkspace.tsx` copies cells **field by field**, so a
`vocabulary` the API sends is dropped in silence with both guards green. Task 5
is that line, and its watched-red is the most important one in the round —
write the failing test **before** you touch `GridWorkspace.tsx`. The previous
round in this workstream shipped exactly this shape and it cost a real hole.

**Three — a lookup per cell.** A hundred-row register holds a hundred MEMBER
cells of the same indicator. Task 4 asserts the repository is called **once**,
not because it is tidy but because the alternative is a hundred round trips on
every open.

**Four — refusing a blank.** M1b skips a blank member cell on purpose: a unit
with 20 objectives leaves 80 rows empty. `allowBlank: true` is not a default you
may reconsider, and there is a fixture for it.

## Rulings, not stalls

Decide ordinary ambiguity and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`, in the
session report. Task 1 Step 7 names one explicitly: if nothing about data
validation is reachable from jsdom, **write the ruling and add no test** — a
jsdom case that asserts nothing is a change detector, and this repository has a
written rule against those.

Stop for the brief's **Ask first** list, for the danger zone if Task 3 needs
more than the one method, or for a contradiction between the brief and
`AGENTS.md`. A correct stop is the protocol working — say so plainly.

## Before you hand back

```bash
pnpm lint && pnpm typecheck
pnpm licence-check && pnpm dep-check
pnpm -F @tide/calc-engine test
pnpm -F @tide/grid test
pnpm -F @tide/grid test:browser
pnpm -F api test && pnpm -F web test
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Run those last two **without a pipe** — `stray-processes.sh` enumerates by
working directory and counts the pipeline it is invoked through, so
`dispose.sh | tail` reports a false stray.

Playwright chromium is already in the shared cache, so `test:browser` needs no
install. Task 3 needs PostgreSQL: `docker compose up -d postgres` from your own
worktree. 5432 and 8080 are free.

Report the acceptance block filled in verbatim including `M1C_OUTCOME`, every
watched-red paste, every `Ruling:` line, and **what you could not do**. Never
report success for work that is partly done, and set `M1C_OUTCOME=BLOCKED`
rather than `PASS` if you stopped.
