Implement `founder docs/BRIEF-F48.md`, version 2, on `main`.

Read `AGENTS.md` and `apps/api/AGENTS.md` first, then the brief in full. If it
contradicts either, stop and say so — a correct stop is the outcome we most
want, and the cost of it is mine.

Work in your own worktree:

    tools/agent/worktree.sh new f48-equality-guard

The round turns the resolver equality matrix into a `.test.ts` vitest actually
collects, run through both executors — the pooled database handle and a
production-shaped transaction — against the two committed baselines.

**Run step 0 first.** Before you change a line, run both existing scripts
unmodified on your own database and record the result. It is the only thing that
later separates a resolver divergence from a mistake in your own refactor, and
the verdict table depends on it. If either is red before you touch anything,
stop and report — you have found something.

Three things the brief is strict about:

- the new test's assertions are **unconditional**. `F26_SKIP_EXPECTED=1` skips
  both comparisons today, so a test inheriting that variable would pass having
  checked nothing. Regeneration moves to a separate CLI, and one of the six
  acceptance items proves the test is still red with that variable set;
- asserting two labelled expectations proves labels, not paths. Assert which
  factory each variant actually used, and watch a deliberate swap fail;
- the transaction variant uses **production's** transaction construction —
  default isolation, as `withTransaction` does — not F33's `repeatable read`.

You are explicitly authorised to perturb the two baseline JSON files temporarily
for the watched-red controls, restoring them byte-identical; v1 of this brief
forbade the very edits its controls needed. A **committed** baseline change stays
Ask first, and `git status` must show both files clean at hand-back.

If the guard goes red and the unmodified scripts reproduce it, that is a resolver
finding: `apps/api/src/data/` is a danger zone, so report it and stop. Never
regenerate a baseline to clear a failure.

The verdict is exhaustive and first-match: `GUARD_LANDED`,
`RESOLVER_DIVERGENCE`, `HARNESS_REGRESSION` or `INCONCLUSIVE`. Pick the row the
evidence supports, not the one that reads best.

Before handing back: `pnpm lint && pnpm typecheck && pnpm -F api test`, then
`tools/agent/dispose.sh` from your worktree and the two stray-worker checks in
`AGENTS.md`. Do not commit to `main` and do not merge; leave your work committed
on your branch.

Report to `founder docs/REPORT-F48.md` in the format the brief specifies, machine
-readable block first, ending with what you could not do.
