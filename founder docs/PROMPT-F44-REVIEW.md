Review `founder docs/BRIEF-F44.md` at commit d161156 on `main`, version 1,
against `founder docs/CODEX-REVIEW-PROMPT.md`.
Changed since the last review: first review of F44. It follows F43, which
correctly stopped at a pre-committed gate; the founder then authorised D66,
which replaces the symmetric statistics gate with a directional one at the same
1.25 and keeps the absolute-wall leg. Weigh one thing above the checklist: the
gate's form was chosen after the candidate's numbers were known, and the brief
claims to contain that damage by gating on correctness and demoting P2 to
INCONCLUSIVE. Attack that claim.
Background it rests on: `founder docs/REPORT-F43.md`,
`founder docs/ENGINEERING-DECISIONS.md` (D66), `founder docs/BRIEF-F30.md`,
`founder docs/REPORT-F29-R3.md`, `founder docs/F43-baseline/`,
`apps/api/src/data/binding.repository.ts`,
`apps/api/test/resolve-bindings.characterization.integration.test.ts`,
`apps/api/test/resolve-bindings.f43.product.integration.test.ts`,
`apps/api/test/measurements/resolve-bindings.f34.ts`,
`apps/api/test/measurements/resolve-bindings.measurement-support.ts`,
`.github/workflows/ci.yml`, `AGENTS.md`.
