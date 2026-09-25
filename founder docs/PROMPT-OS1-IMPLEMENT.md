Implement `founder docs/BRIEF-OS1.md`, **version 3**, from its planning commit.

Use model **Sonnet 5**, effort high. Work only in the worktree the orchestrator
created for you with `tools/agent/worktree.sh new os1-object-store` (`../TIDE-os1-object-store`; its Compose project is `tide-os1-object-store`). Record the planning SHA before
the first edit. Use Node `v22.18.0` (`eval "$(fnm env)" && fnm use 22.18.0`)
and pnpm `11.18.0` in every shell.

Read the brief in full, and every document and source file it names. Verify
each source citation against your worktree. If one is stale in a way that
changes the work, stop and report it rather than translating it silently.

This round changes test and development fixtures only. Nothing under
`apps/api/src/`, `apps/web/`, `packages/` or `deploy/helm/` changes. If the
work needs one of those, stop.

Run Part A in the brief's order and stop at the first candidate that meets all
five criteria. The Ceph timebox is 60 minutes of your wall-clock time. Never
loosen a criterion after you have measured it; a failed measurement, reported
clearly, is a good outcome.

Follow test-first for the conformance test. For every case, write down the
wrong server behaviour it rejects, then break it on purpose, watch it go red,
restore it and rerun green. Keep a list of those breaks for the handback.

Read the brief's Machine state section before you start any container. Never
run `docker compose` against project `tide-migration`, and never touch a
container you did not start. Never type a password and never sign in to the
app.

Ordinary ambiguity gets a documented ruling:
`Ruling: <decision> — <reason> — <cost if wrong>`. Stop only for an Ask-first
item in the brief or a contradiction with `AGENTS.md`.

**Never end your turn while a command you started is still running**, and never
end it to "wait for a notification". Run long commands in the foreground with a
timeout, or poll their output inside your own tool calls until they finish.

Before handback:
- `pnpm lint && pnpm typecheck && pnpm -F api test` green.
- Every container you started removed.
- `tools/agent/dispose.sh` run from your worktree, and it reports no stray
  process.
- `k3d cluster list` and `k3d registry list` checked by hand: `os1-probe` is
  gone, and so is any cluster a delivery-test run left behind.

Commit the implementation on your branch. Never merge, never push, never commit
to `main`. Do not write a report file: put the handback in your final message.
It must cover:
- the Part A attempt log with numbers;
- what changed, file by file;
- each fixture, with the break that turned it red;
- every ruling;
- every existing test whose expectation you changed, and why;
- the rule IDs you relied on;
- what you could not do.
