Implement `founder docs/BRIEF-U1.md`, **version 1**, from its planning commit.

Use model **Sonnet 5**, effort high. Work only in the worktree
`/Users/zik/TIDE-u1-grouped-lists` on branch `feature/u1-grouped-lists`, which
the orchestrator created with `tools/agent/worktree.sh`. Record the planning SHA
before the first edit. Use Node `v22.18.0` (`eval "$(fnm env)" && fnm use
22.18.0`) and pnpm `11.18.0` in every shell.

Read the brief in full, and every document it names. Verify each source
citation against your worktree; if one is stale in a way that changes the work,
stop and report it rather than translating it silently.

This round is frontend only. Add no endpoint, no query parameter, no
dependency. Every visible string goes through an i18n key.

Follow test-first. For every fixture, write down the wrong implementation it
rejects, break the source on purpose, watch it go red, restore it, and rerun
green. A collapsed group must be absent from the DOM, not hidden with CSS —
prove that, because it is the difference the founder asked for.

Never type a password and never sign in. The founder's migration stack may be
running on port 8080; do not stop it and do not start a second stack on those
ports. If you cannot see a signed-in screen, say so in the report instead of
claiming a visual check.

Ordinary ambiguity gets a documented ruling:
`Ruling: <decision> — <reason> — <cost if wrong>`. Stop only for an Ask-first
item in the brief, a danger-zone change, or a contradiction with `AGENTS.md`.

Before handback: `pnpm lint && pnpm typecheck && pnpm -F web test` green, then
`tools/agent/dispose.sh` from your worktree. Commit the implementation and
`founder docs/REPORT-U1.md` on your branch. Never merge, never push, never
commit to `main`.
