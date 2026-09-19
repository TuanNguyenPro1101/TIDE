Implement `founder docs/BRIEF-M7b.md`, **version 1**, from its planning commit.

Use model **Sonnet 5**, effort high. Work only in the worktree
`/Users/zik/TIDE-m7b-objective-load` on branch
`feature/m7b-objective-load`, which the orchestrator created with
`tools/agent/worktree.sh`. Record the planning SHA before the first edit. Use
Node `v22.18.0` (`eval "$(fnm env)" && fnm use 22.18.0`) and pnpm `11.18.0` in
every shell.

Read the brief in full, and every document it names. Verify each source
citation against your worktree. If one is stale in a way that changes the work,
stop and report it; do not translate it silently.

The client workbook is read in place and never copied. No real name, code or
sheet name may appear under `apps/`, `packages/` or `tools/`. Every output
file goes outside the repository.

Part A writes reference tables with SQL. Part B writes nothing with SQL: every
submission, cell, record and approval goes through the product's services. If
a service refuses something the founder's rulings require, stop and report the
exact error. Do not work around it.

Follow test-first. For every fixture, write down the wrong implementation it
rejects, break the source on purpose, watch the fixture go red, restore it, and
rerun green. Expected values are hand-derived literals. The real-run numbers
were fixed before you started: never change a definition to make one match. A
difference you can explain row by row is a good result.

Ordinary ambiguity gets a documented ruling:
`Ruling: <decision> — <reason> — <cost if wrong>`. Stop only for an Ask-first
item in the brief, a danger-zone change, a contradiction between the brief and
`AGENTS.md` or the spec, or an environment the worktree cannot reach.

Before handback: `pnpm lint && pnpm typecheck && pnpm -F api test` green;
`tools/migration-down.sh`; `tools/agent/dispose.sh` from the worktree. Commit
the implementation and `founder docs/REPORT-M7b.md` on your branch. The report
states what changed, both filled acceptance tables, every ruling, the
watched-red breaks, and what you could not do. Never merge, never push, never
commit to `main`.
