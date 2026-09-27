Implement `founder docs/BRIEF-F45T.md`, **version 3**, from its planning commit.

Model: **luna** (`gpt-6-luna`), effort max. You are running non-interactively
through `tools/agent/codex-run.sh`; nobody can answer a question mid-run, so
never wait for one.

Work only in this worktree, `../TIDE-f45t` on `feature/f45t`. Record the
planning SHA (`git rev-parse HEAD`) before the first edit. Use Node `v22.18.0`
in every shell: `eval "$(fnm env --shell bash)" && fnm use 22.18.0`. Run
`pnpm install --frozen-lockfile` once if `node_modules` is missing.

Read `AGENTS.md`, then the brief in full, then every line of source it cites.
Verify each citation against your worktree; if one is stale in a way that
changes the work, stop and say so rather than translating it silently.

Follow test-first: write the fixtures T1–T10 (with T5b, T6b, T6c, T7a–T7d, T8b) and run them against the unchanged
script; record which go red and why (a missing function is an expected red that
proves nothing about behaviour). Then change the script. Keep F45R's K1–K7
green throughout. Afterwards, for each break the brief lists, break the source
on purpose, watch the named fixture go red, restore, rerun green. Keep a list.

Ordinary ambiguity gets a ruling, recorded in your final message:
`Ruling: <decision> — <reason> — <cost if wrong>`. Stop only for an item under
the brief's **Ask first**, or a contradiction with `AGENTS.md`.

Never push, never merge, never commit to `main`, never touch another branch.
Do not run `deploy/delivery-test.sh`. Do not start, stop or remove any Docker
container, k3d cluster or registry yourself — the one exception is
`tools/agent/dispose.sh` below, whose Docker effects are limited to your own
worktree's compose project and untagged images, and which `AGENTS.md` requires.
Do not edit files outside the brief's scope.

Before you finish: the brief's Acceptance commands all green; commit your work
on `feature/f45t` (one or more commits; message ends with
`Co-Authored-By: luna (gpt-6-luna) <noreply@openai.com>`); `git status` clean;
then `tools/agent/dispose.sh` from the worktree, and report what it printed.

Your final message is the handback — the orchestrator reads nothing else. Put
in it, in this order:

1. Base SHA and the commit SHAs you made.
2. What changed, file by file, one or two lines each.
3. Each fixture (T1–T10 and their lettered siblings) with the wrong implementation it rejects.
4. Each deliberate break, the fixture that went red, and that it went green
   again after restoring.
5. Every ruling.
6. The Acceptance commands and their final result lines.
7. What you could not do.
