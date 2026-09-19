Implement `founder docs/BRIEF-M7a.md`, **version 1**, from its planning commit.

Use model **Sonnet 5**, effort high. Work only in the worktree
`/Users/zik/TIDE-m7a-objective-migration` on branch
`feature/m7a-objective-migration`, which the orchestrator created with
`tools/agent/worktree.sh`. Record the planning SHA before the first edit. Use
Node `v22.18.0` (`eval "$(fnm env)" && fnm use 22.18.0`) and pnpm `11.18.0` in
every shell.

Read the brief in full, and every document it names. Verify each source
citation against your worktree. If one is stale in a way that changes the work,
stop and report it; do not translate it silently.

The client workbook is read in place and never copied. Nothing from it
(a unit code, an objective code, a sheet name, header text) may appear under
`apps/` or `packages/`. Output goes outside the repository only.

Follow test-first. For every fixture, write down the wrong implementation it
rejects, break the source on purpose, watch the fixture go red, restore it, and
rerun green. Expected values are hand-derived literals. The acceptance table's
numbers were fixed before you started: never change a definition to make a
number match. A disagreement you can explain row by row is a good result.

Ordinary ambiguity gets a documented ruling:
`Ruling: <decision> — <reason> — <cost if wrong>`. Stop only for an Ask-first
item in the brief, a danger-zone change, a contradiction between the brief and
§8.1 or `AGENTS.md`, or an environment the worktree cannot reach.

Before handback: `pnpm lint && pnpm typecheck && pnpm -F api test` green, then
`tools/agent/dispose.sh` from the worktree. Commit the implementation and
`founder docs/REPORT-M7a.md` on your branch. The report states what changed,
the filled acceptance table, every ruling, the watched-red breaks, and what you
could not do. Never merge, never push, never commit to `main`.
