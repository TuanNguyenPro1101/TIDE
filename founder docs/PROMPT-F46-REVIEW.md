Review `founder docs/BRIEF-F46.md` at commit 64fb745 on `main`, version 2,
against `founder docs/CODEX-REVIEW-PROMPT.md`.
Changed since the last review: all six v1 blockers and both advisories were
upheld and fixed inline. The biggest was operational — v1's instructions would
have overwritten `founder docs/F37-R2-results`, the baseline it cites, because
RESULTS_DIRECTORY is hardcoded for writing and F37_R2_RESULTS_DIRECTORY only
redirects verification; output plumbing is now scoped and three evidence sets
are kept apart, with the matrix fixed at seven captures. The verdict now reads
the verifier's overall result rather than C3 alone; "gap closed" and "B2 better
than the reverted source" are separate fields, the latter per state with a MIXED
value; the 1.25 is declared as F46's own new boundary rather than inherited from
D66; Control 1's threshold mutation is explicitly authorised; and the mislabelled
stdev column is removed.
This is the second and final review round for this brief.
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
