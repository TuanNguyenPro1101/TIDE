Implement `founder docs/BRIEF-F43.md` at commit ff9f95b on `main`, version 3.
It has been through two review rounds; v3 is the specification and ships as is.

Read `AGENTS.md`, then `apps/api/AGENTS.md`, then the brief, before anything
else. `apps/api/src/data/binding.repository.ts` is a danger zone: you change the
`coarse_candidates` CTE and nothing else in that file, and a defect you find
elsewhere in it is **reported, not fixed**.

Work in your own worktree: `tools/agent/worktree.sh new f43-resolver-b2`.
Never commit to `main`, never merge, never push.

Order matters, and the first step is not the source change:

1. Commit the before-states on `main` first — P3's three canonical outputs with
   their input witnesses under `founder docs/F43-baseline/`, and P4's two — with
   the committed comparator that reads them. Nothing after this point is
   comparable if you skip it.
2. Then the CTE, then P5's F34 work, then P6's product test.

Every threshold in P1, P2 and P2b was fixed before any measurement and **must
not be loosened**. B2 may fail P2 or P2b; if it does, report `B2_REJECTED` and
stop. Do not run a second candidate, do not report a near-pass. That outcome is
worth more to us than a pass.

Watch every control red, restore, and paste both sides. A control you could not
watch red routes the round to `INCONCLUSIVE` — say so rather than omitting it.

The founder's stack holds 5432, 8080, 8081 and 9000; do not stop it. Use
`127.0.0.1:15432` and delivery ingress `18080`. Node `22.18.0`.

Before handing back: `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, then
`tools/agent/dispose.sh` and the two stray-worker checks in `AGENTS.md`. Never
set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

Report in `founder docs/REPORT-F43.md`, machine-readable block first, and say
plainly **what you could not do**. Stopping on a contradiction between the brief
and `AGENTS.md` is the behaviour we most want — the brief is wrong more often
than the implementer is.
