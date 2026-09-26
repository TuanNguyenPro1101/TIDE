Implement `founder docs/BRIEF-CAL1.md`, **version 3**, from its planning commit.

Use model **Sonnet 5**, effort high. Work only in the worktree the orchestrator
created for you with `tools/agent/worktree.sh new cal1-calendar`
(`../TIDE-cal1-calendar`). Record the planning SHA before the first edit. Use
Node `v22.18.0` (`eval "$(fnm env)" && fnm use 22.18.0`) and pnpm `11.18.0` in
every shell.

Read the brief in full, and every document and source file it names. Verify
each source citation against your worktree; if one is stale in a way that
changes the work, stop and report it rather than translating it silently.

`apps/api/src/data/` and `packages/db/` are line-by-line danger zones. This
round may change exactly the items the brief lists there, and nothing else. No
migration. If the work needs more, stop.

**Before the first test run**, start your own PostgreSQL 17 container on port
15432 and export `DATABASE_URL` pointing at it in every shell that runs API or
DB tests. The harness defaults to `127.0.0.1:5432`, which is the founder's
database, and it creates databases on whatever server it reaches. Remove your
container before handback.

Follow test-first. The brief gives an expected literal for every fixture and
shows its derivation; recheck each against the seeded calendar before you
commit it, and say so if one is wrong. For every fixture, write down the wrong
implementation it rejects, break the source on purpose, watch it go red,
restore it, and rerun green. Keep a list of those breaks for the handback.

Never type a password and never sign in to the app. The founder's stack owns
ports 3000, 8080, 8081, 9000 and 5432 — do not stop it, do not bind those ports, and
do not touch a container you did not start. Do not run the delivery test.

Ordinary ambiguity gets a documented ruling:
`Ruling: <decision> — <reason> — <cost if wrong>`. Stop only for an Ask-first
item in the brief, a danger-zone change beyond the listed items, or a
contradiction with `AGENTS.md`.

**Never end your turn while a command you started is still running**, and never
end it to "wait for a notification". Run long commands in the foreground with a
timeout, or poll their output inside your own tool calls until they finish.

Before handback: `pnpm lint && pnpm typecheck && pnpm -F api test &&
pnpm -F @tide/db test` green, your PostgreSQL container removed, then
`tools/agent/dispose.sh` from your worktree and confirm it reports no stray
process. Commit the implementation on your branch. Never merge, never push,
never commit to `main`. Do not write a report file: put the handback in your
final message — what changed, file by file; each fixture with the break that
turned it red; every ruling; every existing test whose expectation you changed
and why; the session-zone date derivations you found; the `AGENTS.md` lines
that are now stale; the rule IDs relied on; and what you could not do.
