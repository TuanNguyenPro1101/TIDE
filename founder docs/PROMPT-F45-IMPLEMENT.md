**luna** — implement `founder docs/BRIEF-F45.md` at commit 9b2bd60 on `main`,
version 3. It has been through two review rounds; v3 is the specification and
ships as is.

## Founder authorisation

> <<PASTE THE FOUNDER'S APPROVAL SENTENCE AND ITS DATE HERE>>

**If the block above is still a placeholder, set `F45_AUTHORISED=NO`, write the
report, run nothing, and hand back.** You may not set `F45_AUTHORISED=YES` from
your own judgement — the brief says so, and the reason is that changing what CI
goes red on is the founder's call, not an implementer's and not mine.

## Before anything else

Read `AGENTS.md`, then the brief, then `BRIEF-F35.md:209-213` and
`ENGINEERING-DECISIONS.md` D28 item 3. The number this round is about —
`maxActiveResolverSessions === 2` — is an **experimental validity witness**, not
a product invariant. One is not a regression.

Work in your own worktree: `tools/agent/worktree.sh new f45-concurrency-guard`.
Never commit to `main`, never merge, never push.

## The one thing most likely to waste your round

There are **two** observers with near-identical code. The red one is
`f35_observe_forced_failure` (`deploy/delivery-test.sh:5519`), whose sleep is
`:2217` and whose assertion is `:2246`. The other is
`f36_observe_valid_submit`, whose sleep is `:1215` and whose assertion is
`:808`.

**Two versions of this brief pointed you at the wrong one.** If you find
yourself editing `:808`, stop and re-read the table in the brief.

## Order

1. Q1 — lower F35's cadence to the pre-committed 50 ms and report what you see.
   `OVERLAP_NOT_OBSERVED` is a legitimate answer that fails nothing, and it does
   **not** license a claim about why.
2. Q2 — the barrier, three attempts, both ceilings.
3. P2's watched red, P3's three runs, P4's F36 check, P5's gates.

## Things the brief fixes that you should not re-derive

The barrier is specified — relation, lock statement, choreography, deadline,
trap. If it does not work as described, that is a finding: **report it and stop
on that step**, do not go hunting for another relation.

`admitted` is not the number of POSTs you made. Attempt-arrived comes from
pg-boss; barrier-reached comes from `pg_stat_activity`. A non-admitted attempt
never enters the recalculation at all — `submit-queue.service.ts:339` acquires
the limiter first — so it has no session to find.

## Machine

The founder's stack holds 5432, 8080, 8081 and 9000; do not stop it. Ingress
`18080`. Node `22.18.0`.

**Record `CLUSTER_WAS_PRESENT` and `REGISTRY_WAS_PRESENT` before your run and
each delete's result after it. Never delete a k3d resource you did not create** —
I did that on this machine and it is written into the brief as my error, not a
precedent.

Before handing back: `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, then
`tools/agent/dispose.sh` and the two stray-worker checks in `AGENTS.md`. Never
set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Report

`founder docs/REPORT-F45.md`, machine-readable block first, and say plainly
**what you could not do**. Stopping on a contradiction between the brief and
`AGENTS.md` is the behaviour we most want — this brief has been wrong fourteen
times across three versions, and every one was found by reading the source
rather than trusting it.
