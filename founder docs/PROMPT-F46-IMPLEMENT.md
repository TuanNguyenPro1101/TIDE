**terra** — implement `founder docs/BRIEF-F46.md` at commit 25a0dac on `main`,
version 3. It has been through two review rounds; v3 is the specification and
ships as is.

Read `AGENTS.md` first — it now pins Node `22.18.0` through `fnm`, and this
harness refuses any other version.

Work in your own worktree: `tools/agent/worktree.sh new f46-f37-rerun`.
Never commit to `main`, never merge, never push.

## The thing most likely to cost you the round

`RESULTS_DIRECTORY` is hardcoded at `f37.ts:71` and written at `:724`.
**`F37_R2_RESULTS_DIRECTORY` does not redirect it** — that variable is read only
under `F37_R2_VERIFY_RESULTS=1`, for verification input. Plumb the write path
before you capture anything, or your first invocation destroys
`founder docs/F37-R2-results`, which is committed historical evidence and the
baseline this brief quotes.

Three evidence sets, never mixed: historical R2 (read-only), `F46-results/b2/`,
`F46-results/reverted/`.

## Order

1. Plumb the output directory. Confirm `F37-R2-results` is untouched — the
   report has a field for it.
2. Capture the seven B2 cells — C4 is unanalysed only — and run the verifier
   over that set. Its overall result is the screen's verdict, not C3's.
3. Control 1 before you trust any green: mutate **both** budget sites together,
   `f37.ts:587` and `f37-artifact-verifier.ts:510`, and require the **verifier**
   to return `localScreen=FAIL`. Restore both byte-identical.
4. Only if the screen fails: the temporary CTE revert, C3 only, both states,
   into `reverted/`, verified through the added C3-pair entrypoint. Restore B2
   byte-identical and show `git diff` clean.

## Two traps the brief already answers, so you do not rediscover them

The reverted set is two files and the standard verifier demands seven
(`f37-artifact-verifier.ts:572`) — that is why the C3-pair entrypoint is in
scope. Add it; do not relax the seven-file check.

And do not attribute the residual cost. This harness records durable terminal
time with no per-stage breakdown, so "the wall is now in the queue" is not
something it can support. Report the numbers and leave the attribution open.

## Machine

Node `22.18.0` via `fnm`, repeated in every shell — it applies to the current
shell only. PostgreSQL on `127.0.0.1:15432`; **the founder's stack is down and
nothing is serving 5432**. No k3d, no delivery run.

This is long: seven captures, and C3 alone is 25 submissions with a 180,000 ms
per-submit terminal wait. Budget for it rather than truncating a wave.

Before handing back: `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, then
`tools/agent/dispose.sh` and the two stray-worker checks in `AGENTS.md`.

## Report

`founder docs/REPORT-F46.md`, machine-readable block first, and say plainly
**what you could not do**. Stopping on a contradiction between the brief and
`AGENTS.md` is the behaviour we most want — this brief has been wrong eleven
times across three versions, and every one was found by reading the source
rather than trusting it.
