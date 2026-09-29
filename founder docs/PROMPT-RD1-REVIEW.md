Review `founder docs/BRIEF-RD1.md` (version 2) and
`founder docs/PROMPT-RD1-IMPLEMENT.md` before they go to the implementer.

Model: **sol** (`gpt-6-sol`), effort medium. You are read-only and
non-interactive; do not edit anything.

Read `AGENTS.md` and the `CLAUDE.md` section "Run my own review checklist
against my own brief". Then check the brief against the source it cites, in
this checkout. For each claim, open the file and the lines.

Look specifically for:

1. A citation (file, line, function, marker) that does not say what the brief
   says it says.
2. A fixture that would still pass against a wrong implementation — ask of
   each: what wrong answer does this still accept? In particular: are the
   R1–R10 literals right when you derive them yourself from the formula in the
   brief and D78, and does each break the brief lists really turn its named
   fixture red?
3. An acceptance step the implementer's machine cannot run (the machine state
   section says what it has), or one that needs something only the
   orchestrator's machine holds (ports 5432/8080/8081/9000 are taken).
4. A contradiction between the brief and the prompt, or between either and
   `AGENTS.md`.
5. An out-of-scope list that forbids a file the rule requires changing.
6. A caller of `IssuanceRepository.issue` or `IssuanceApplicationService.issue`
   the brief does not name, whose behaviour the new `now` parameter or the
   register branch would change (demo scripts, delivery test, other tests).

Report only faults you verified by opening the source — for each, the exact
file and line, what the brief says, what the source says, and the fix. Rank
them most severe first. If you find none, say so plainly; do not pad with style
preferences. End with one line: `FAULTS: <n>`.
