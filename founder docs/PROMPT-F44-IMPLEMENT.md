**terra** — implement `founder docs/BRIEF-F44.md` at commit c6df006 on `main`,
version 3. It has been through two review rounds; v3 is the specification and
ships as is.

Read `AGENTS.md`, then `apps/api/AGENTS.md`, then D66 in
`founder docs/ENGINEERING-DECISIONS.md`, then the brief.
`apps/api/src/data/binding.repository.ts` is a danger zone: you change the
`coarse_candidates` CTE and nothing else in that file, and a defect you find
elsewhere in it is **reported, not fixed**.

Work in your own worktree: `tools/agent/worktree.sh new f44-resolver-b2`.
Never commit to `main`, never merge, never push.

Order matters:

1. **G0 first** — re-check `F43-baseline/` against unmodified `main`.
2. Fix the two committed defects the review found before measuring anything with
   them: the comparator's answer/source split, and `debt-plan.json`'s
   mislabelled statistics state. Both are authorised in Scope.
3. Then Control 1's void and tie fixtures, then the CTE, then P5's F34 work,
   then P6.

You are continuing F43, which **you** ran and which stopped correctly at a gate.
That round was a success. F44 exists because the gate was wrong, not because the
work was.

Thresholds: D66 already spent the one loosening this line of work gets, and it
was the founder's to spend. **Do not loosen anything, including the values D66
just set.** If B2 misses P2b on valid timing, report `B2_REJECTED` and stop — no
second candidate, no near-pass.

Two things the verdict table cares about that are easy to get backwards:

- A **valid** semantic `DIVERGES` rejects on its own, even if timing is
  `INVALID` or the coarse locator is `AMBIGUOUS`.
- An `INVALID` timing set blocks only the *performance* verdict. Report
  `NOT_RUN` for what you did not reach; never a pass, never a failure.

Watch every control red, restore, paste both sides. A control you could not
watch red routes the round to `INCONCLUSIVE` — say so rather than omitting it.

The founder's stack holds 5432, 8080, 8081 and 9000; do not stop it. Use
`127.0.0.1:15432` and delivery ingress `18080`. Node `22.18.0`.

Before handing back: `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, then
`tools/agent/dispose.sh` and the two stray-worker checks in `AGENTS.md`. Never
set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

Report in `founder docs/REPORT-F44.md`, machine-readable block first, and say
plainly **what you could not do**. Stopping on a contradiction between the brief
and `AGENTS.md` is the behaviour we most want — this brief has now been wrong
fifteen times across three versions, and the implementer was right both times it
stopped.
