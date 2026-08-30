Review `founder docs/BRIEF-F46.md` at commit 843a451 on `main`, version 1,
against `founder docs/CODEX-REVIEW-PROMPT.md`.
Changed since the last review: first review of F46. It follows F44 (B2 in the
resolver) and F45 (the concurrency gate), with CI now green on amd64 at
`e9d764c`.
Weigh three things above the checklist. First, the brief claims it invents no
threshold because `f37.ts:587` predates B2 — check that the criterion is
actually applied to C3 the way the brief assumes, and that the harness really
pins no SQL hash or plan fingerprint that B2 would break. Second, the verdict
table splits three outcomes that each send the project somewhere different;
check that the evidence the round collects can actually separate them, in
particular row 4 versus row 5, where `F46_GAP_CLOSED` is computed from the
round's own two states while the revert leg is conditional and may not run.
Third, the brief tells the round not to compare its milliseconds with R2's
because they are another machine's — check that nothing else in the brief
quietly does that comparison anyway.
Background it rests on: `founder docs/REPORT-F37-R2.md`,
`founder docs/REPORT-F44.md`, `founder docs/REPORT-F45.md`,
`founder docs/ENGINEERING-DECISIONS.md` (§5b, D28, D66),
`apps/api/test/measurements/f37.ts`,
`apps/api/test/measurements/f37-support.ts`,
`apps/api/test/measurements/f37-verifier.ts`,
`apps/api/src/data/binding.repository.ts`, `AGENTS.md`.
