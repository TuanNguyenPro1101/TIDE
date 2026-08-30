Review `founder docs/BRIEF-F44.md` at commit dad3bd7 on `main`, version 2,
against `founder docs/CODEX-REVIEW-PROMPT.md`.
Changed since the last review: all six v1 blockers and both advisories were
upheld and fixed inline. P3 splits answer identity from source identity and puts
both comparators in scope; Control 1 gets void and tie fixtures because the
coarse branch emits no value and the old control could only redden on the SQL
hash; the DEBT_PLAN baseline's mislabelled statistics state is corrected at its
capture; P8 adds timing validity with NOT_RUN states and routes INVALID to
INCONCLUSIVE ahead of any rejection row; P1's three counters are separated and
the subtree locator must fail closed; P2b gains its own watched-red control; the
CI guard's blindness to uniform slowdown is stated in its own section; and
P2b's provenance is corrected to F29's history. D66 was corrected too — it had
inherited the wrong description of factPartitionProbes.
This is the second and final review round for this brief.
Background it rests on: `founder docs/REPORT-F43.md`,
`founder docs/ENGINEERING-DECISIONS.md` (D66), `founder docs/BRIEF-F30.md`,
`founder docs/REPORT-F29-R3.md`, `founder docs/F38-results/c1-edge-analysed.json`,
`founder docs/F43-baseline/`, `apps/api/src/data/binding.repository.ts`,
`apps/api/test/resolve-bindings.characterization.integration.test.ts`,
`apps/api/test/resolve-bindings.f43.product.integration.test.ts`,
`apps/api/test/resolve-bindings.f43.baseline.integration.test.ts`,
`apps/api/test/measurements/resolve-bindings.f43.baseline.ts`,
`apps/api/test/measurements/resolve-bindings.f34.ts`,
`apps/api/test/measurements/resolve-bindings.measurement-support.ts`,
`apps/api/test/measurements/resolve-bindings.f40.ts`,
`.github/workflows/ci.yml`, `AGENTS.md`.
