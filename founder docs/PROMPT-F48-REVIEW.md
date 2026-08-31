Review `founder docs/BRIEF-F48.md` on `main`, version 1, against
`founder docs/CODEX-REVIEW-PROMPT.md`.

This is the first review round for this brief; there are at most two.

The brief closes B2.7. `apps/api/test/measurements/resolve-bindings.equality.ts`
holds nine scalar and three batch resolver cases against two committed
baselines, and `AGENTS.md:416-422` uses it as its own example of a guard that
has never run. The round turns it into a `.test.ts` that vitest collects, run
through both repository entry points rather than one.

Weigh four things above the checklist.

First, the second file. `resolve-bindings.f33-equality.ts` is the same matrix
against the same two baselines, differing in three lines: it resolves through
`PostgresBindingRepository.fromTransaction` inside a `repeatable read`
transaction instead of `fromDatabase`. I claim that wiring only `fromDatabase`
would rebuild the exact gap `AGENTS.md` records from P1 — cases that all
asserted one path, so a divergence between the two would have stayed green.
Check that claim, and check whether the two entry points can in fact diverge in
a way these twelve cases would see. If they cannot, the brief is asking for
work that proves nothing.

Second, the acceptance is four watched-red controls: the test is collected in a
full run, red on a perturbed scalar baseline, red on a perturbed batch baseline
alone, and red for the transaction path alone. Check that each one can actually
fail for the reason it names. The batch control matters most: in the current
script the scalar comparison throws at `:421` before the batch comparison at
`:431` is reached, so a batch-only regression is invisible unless the new test
separates them.

Third, I ran both scripts on `4460c20` before writing this and both were green —
9 scalar and 3 batch cases equal, exit 0, 1.25 s to 2.28 s on an Apple-silicon
laptop with Node v22.18.0 against compose PostgreSQL 17.10. I also perturbed one
baseline value and confirmed exit 1. Those numbers are in the brief and the
round is told not to re-derive them. Check that nothing in the brief's acceptance
silently depends on my machine, and that the conditions I state are enough for
the round to know when its own numbers are not comparable to mine.

Fourth, the failure branch. The baselines were last written at `384c087` and B2
replaced the resolver's `coarse_candidates` CTE at `55cd27c`, after them, so
this round is the first thing to check those twelve answers since. The brief
says a red result is a resolver finding to be reported, never a baseline to be
regenerated, because `apps/api/src/data/` is a danger zone. Check that the
instruction is unambiguous and that the round has somewhere to put such a
finding — and check that the regeneration path the brief asks to preserve
cannot be reached by accident while a control is running.

Background it rests on:
`apps/api/test/measurements/resolve-bindings.equality.ts`,
`apps/api/test/measurements/resolve-bindings.f33-equality.ts`,
`apps/api/test/measurements/resolve-bindings.equality.baseline.json`,
`apps/api/test/measurements/resolve-bindings.batch-equality.baseline.json`,
`apps/api/test/support/test-database.ts`, `apps/api/vitest.config.ts`,
`apps/api/src/data/binding.repository.ts` (the two static factories only),
`.github/workflows/ci.yml`, `AGENTS.md`.
