Implement two rounds, **in this order and never at the same time**:

1. `founder docs/BRIEF-M1.md`, **version 2**
2. `founder docs/BRIEF-M2.md`, **version 2**, starting from a local `main` that
   already carries M1

Read each brief in full before writing anything for it. They are the
specification; this prompt only tells you how to run the two rounds.

Work in your own worktree — `tools/agent/worktree.sh new m1-qualitative`, then a
second one for M2 — on your own branches. **Never commit to `main`, never merge,
never push.**

Before you start, read `AGENTS.md`, `packages/db/AGENTS.md`, `packages/db/ERD.md`
(its amendment of 2026-09-10 is what authorises both migrations),
`apps/api/AGENTS.md`, and `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md` — the
design both rounds implement, in Vietnamese.

## Why they are sequential, and it is not a preference

The db suite uses the fixed database `tide_test` and the cluster-global role
`tide_app` (`packages/db/test/support/database.ts:11,39`), both briefs edit
`packages/db/test/schema.test.ts`, and both bind host port 5432
(`docker-compose.yml:9`). Running them together means the second round drops the
first round's database and role underneath it. **Finish M1, hand it back, let it
merge, then start M2 from the updated `main`.**

## What these rounds are

M1 makes it possible for a unit to type words into a form and have those words
survive approval without ever becoming a `fact_value` row. M2 lets a collection
declare that its records are a register rather than a list, so the same objective
cannot be registered twice.

Together they are the foundation of a new pilot business process. Neither builds
a template, a screen or a seed — those are later rounds.

## Both briefs are v2 after a NO-GO review, and that changes how to read them

A review returned **NO-GO on both v1 briefs with eleven blockers, and every one
held against the source.** The v2 briefs are not patched v1s: M1's scope is
smaller, its vocabulary half moved to a separate round, and several fixtures were
replaced because the review proved they could not fail.

Each brief has a `## Changed from v1` section. **Read it.** It tells you which
plausible-looking approach was already tried and rejected with evidence — most
usefully:

- **Do not give a qualitative cell a number format, not even `'@'`.** The grid
  treats any cell carrying a `numberFormat` as numeric and reverts a text edit
  (`packages/grid/src/native-instance.ts:151, 376, 483`). v1 did exactly that and
  would have shipped a green API suite over a form nobody could type into.
- **Do not test M2's index by dropping only its `WHERE` clause.** PostgreSQL
  permits many NULLs in a unique index, so that mutation changes nothing. The
  brief tells you which two candidates to build instead.

## These are danger-zone rounds

`packages/db/` and the freeze-on-approve path in
`apps/api/src/submission/commit.service.ts` are reviewed line by line by the
founder. Three consequences:

- **A defect you find in `packages/db/` that is not in the brief is reported, not
  fixed.** Write it in the session report and keep going.
- Keep the commits separate as the briefs list them. Do not fold two tasks into
  one commit to tidy the history; each is a separate gate for a human reader.
- If a brief and `AGENTS.md` disagree, **stop**. The brief is wrong more often
  than the rules are.

## The five things most likely to go wrong

**One — watched-red evidence that cannot exist.** M1 Task 1 Step 2's failures are
*not* proof of the new constraints: `value_type = 'TEXT'` already violates the old
CHECK at `0002_master_data.sql:103`. The real evidence is Step 5, where you drop
each new constraint, watch the bad row be **accepted**, then restore it and watch
it refused. v1 asked for the wrong thing here and the review caught it.

**Two — a control that stays green under the wrong implementation.** M1 Task 4
asserts three things, and assertion 2 is the one that matters: an unconditional
`continue` produces zero text facts *and* leaves the autosaved row in place, so
without an exact numeric fact count both other assertions pass over an
implementation that threw everything away. Derive that count by hand and write it
as a literal — never from the code under test.

**Three — a test in the wrong package.** M1 Task 3 writes no source. It exists
because an API suite cannot see what a browser does with a cell. If you find
yourself skipping it because the API tests are green, that is the exact failure it
was added to prevent.

**Four — the i18n key that typecheck cannot find.** M1 Task 5's `messageKey` is an
untyped string, and `apps/web/test/template-i18n.test.ts:93-97` enumerates every
publish key and requires a real Vietnamese string. Add the key **and** the
translation **and** register it in `publishMessageKeys`, or the web suite goes red
at the end of the round.

**Five — running the gates once per task instead of once at the end.** Both
acceptance blocks say to re-run lint, typecheck and every package suite **after
the last edit**. A green result from before Task 5 is not evidence about the tree
you are handing back.

## Rulings, not stalls

For ordinary ambiguity, decide and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`, in the session
report. Each brief names the rulings it expects.

Stop only for a brief's **Ask first** list, a danger-zone defect outside the
brief, or a contradiction between the brief and `AGENTS.md`. A correct stop is the
protocol working — say so plainly and I will answer fast.

## Before you hand back each round

```bash
pnpm lint && pnpm typecheck
pnpm -F @tide/db test && pnpm -F api test && pnpm -F web test
pnpm migration-check
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Report each round separately: its acceptance block filled in verbatim including
`M1_OUTCOME` / `M2_OUTCOME`, every watched-red paste the block asks for, every
`Ruling:` line, and **what you could not do**. Never report success for work that
is partly done, and set `OUTCOME=BLOCKED` rather than `PASS` if you stopped.
