Review `founder docs/BRIEF-F45.md` at commit aec72fd on `main`, version 2,
against `founder docs/CODEX-REVIEW-PROMPT.md`.
Changed since the last review: all five v1 blockers and both advisories were
upheld and fixed inline. The premise is rewritten — exact-two is F35's
experimental validity witness, not a D28 invariant, so one active session is not
a regression; the round splits into a diagnostic Q1 where one is a legitimate
answer and a gating Q2 under deliberately controlled overlap; separating them
requires the `=== 2` assertion to change, so the brief now carries a founder
authorisation clause. P2 asserts exactly one plus two witnessed attempts, one
admitted and one shed. Faster sampling is demoted to Q1 diagnostic with a
pre-committed cadence. The barrier is fully specified and explicitly cannot
establish `RACE_DISSOLVED`. `F45_CAUSE` values are constrained to the evidence
each needs. The verdict table is exhaustive including `NOT_APPLICABLE`. The
cadence set now names the real literal sleep at `:1215` and the five metadata
sites. The cluster-leak claim is withdrawn and replaced with an ownership record.
This is the second and final review round for this brief.
Weigh two things above the checklist. First, whether Q1 and Q2 together can
actually separate `RACE_DISSOLVED` from `OBSERVER_TOO_SLOW` from
`LIMITER_REGRESSION`, or whether some pair remains indistinguishable. Second,
whether the authorisation clause is doing real work or is a way of shipping an
unresolved scope conflict.
Background it rests on: `founder docs/REPORT-F44.md`, `founder docs/BRIEF-F35.md`,
`founder docs/BRIEF-F36.md`, `founder docs/ENGINEERING-DECISIONS.md` (D28, D66),
`apps/api/src/submission/submit-processing.service.ts`,
`deploy/delivery-test.sh` (especially 49-50, 602, 692, 757-760, 803-808, 1017,
1215, 1574, 1648-1651, 1696-1697, 1867, 2739-2751, 5570, 5596, 6012-6019),
`AGENTS.md`.
