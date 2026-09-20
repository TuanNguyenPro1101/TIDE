Implement `founder docs/BRIEF-U2.md`, **version 1**, from its planning commit.

Use model **Sonnet 5**, effort high. Work only in the worktree the orchestrator
created for you with `tools/agent/worktree.sh`; it is branched from `main`
after U1 merged. Record the planning SHA before the first edit. Use Node
`v22.18.0` (`eval "$(fnm env)" && fnm use 22.18.0`) and pnpm `11.18.0` in every
shell.

Read the brief in full, and every document and source file it names. Verify
each source citation against your worktree; if one is stale in a way that
changes the work, stop and report it rather than translating it silently.

`apps/api/src/data/` is a line-by-line danger zone. This round adds two
read-only queries there and nothing else: no write, no change to an existing
query, no migration. If either addition needs more than a read, stop.

Follow test-first. For every fixture, write down the wrong implementation it
rejects, break the source on purpose, watch it go red, restore it, and rerun
green.

Never type a password and never sign in to the app. The founder's stack owns
ports 8080, 8081, 9000 and 5432 — do not stop it, do not bind those ports, and
do not touch a container you did not start. Run the delivery test once, on a
non-8080 ingress, and never set TIDE_KEEP_CLUSTER or TIDE_KEEP_IMAGES.

Ordinary ambiguity gets a documented ruling:
`Ruling: <decision> — <reason> — <cost if wrong>`. Stop only for an Ask-first
item in the brief, a danger-zone change beyond the two reads, or a
contradiction with `AGENTS.md`.

Before handback: `pnpm lint && pnpm typecheck && pnpm -F api test &&
pnpm -F web test` green, the delivery run clean, then `tools/agent/dispose.sh`
from your worktree. Commit the implementation and `founder docs/REPORT-U2.md`
on your branch. Never merge, never push, never commit to `main`.
