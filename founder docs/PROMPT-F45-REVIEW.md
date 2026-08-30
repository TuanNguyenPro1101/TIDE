Review `founder docs/BRIEF-F45.md` at commit ee4fd78 on `main`, version 1,
against `founder docs/CODEX-REVIEW-PROMPT.md`.
Changed since the last review: first review of F45. It follows the F44 merge,
which put B2 into the resolver and left `deploy/delivery-test.sh` failing on
`main`. Weigh two things above the checklist. First, the brief names a leading
explanation (a 2,000 ms sampler outrun by a 17x faster resolve) and then tells
the round not to assume it — check that the round can actually distinguish
"observation broke" from "the submit path no longer runs two recalculations
concurrently", because if it cannot, the brief is asking for a conclusion it
has not made reachable. Second, the brief forbids changing the assertion and
allows only the observation to change; check that each of its three offered
methods can really satisfy P2's watched-red with the assertion untouched.
Background it rests on: `founder docs/REPORT-F44.md`, `deploy/delivery-test.sh`
(especially lines 612, 692, 757-760, 803-808, 1017, 1574, 1696-1697, 1930),
`founder docs/ENGINEERING-DECISIONS.md` (D28, D66), `AGENTS.md`.
