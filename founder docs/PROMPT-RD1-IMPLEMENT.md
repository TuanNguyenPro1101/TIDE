Implement `founder docs/BRIEF-RD1.md`, **version 3**, from its planning commit.

Model: **luna** (`gpt-6-luna`), effort max. You are running non-interactively
through `tools/agent/codex-run.sh`; nobody can answer a question mid-run, so
never wait for one.

Work only in this worktree, `../TIDE-rd1` on `feature/rd1`. Record the
planning SHA (`git rev-parse HEAD`) before the first edit. Use Node `v22.18.0`
in every shell: `eval "$(fnm env --shell bash)" && fnm use 22.18.0`. Run
`pnpm install --frozen-lockfile` once if `node_modules` is missing.

Read `AGENTS.md`, `apps/api/AGENTS.md`, D78 in
`founder docs/ENGINEERING-DECISIONS.md`, then the brief in full, then every
line of source it cites. Verify each citation against your worktree; if one is
stale in a way that changes the work, stop and say so rather than translating
it silently. `apps/api/src/data/` is a danger zone: change only what the brief
names there.

Follow test-first: write R1–R11, run them against the unchanged source and
record which go red and why (R1–R7 and R11 red on the SLA instant or on the missing
`now` parameter; R8, R9 and R10 should already be green — say so if not). Then
implement. Afterwards, for each break the brief lists, break the source on
purpose, watch the named fixture go red, restore, rerun green. Keep a list.

Ordinary ambiguity gets a ruling, recorded in your final message:
`Ruling: <decision> — <reason> — <cost if wrong>`. Stop only for an item under
the brief's **Ask first**, or a contradiction with `AGENTS.md`.

Never push, never merge, never commit to `main`, never touch another branch.
Do not run `deploy/delivery-test.sh`. Start PostgreSQL only through your own
worktree's compose project; never stop, remove or connect to a container you
did not start. Do not edit files outside the brief's scope.

Before you finish: the brief's Acceptance commands all green; commit your work
on `feature/rd1` (one or more commits; message ends with
`Co-Authored-By: luna (gpt-6-luna) <noreply@openai.com>`); `git status` clean;
then `tools/agent/dispose.sh` from the worktree, and report what it printed.

Your final message is the handback — the orchestrator reads nothing else. Put
in it, in this order:

1. Base SHA and the commit SHAs you made.
2. What changed, file by file, one or two lines each.
3. Each fixture R1–R11 with the wrong implementation it rejects, and its red
   state before implementation.
4. Each deliberate break, the fixture that went red, and that it went green
   again after restoring.
5. Every ruling.
6. The Acceptance commands and their final result lines (test counts).
7. What you could not do.
