Review `founder docs/BRIEF-SR1.md` (version 1) and
`founder docs/PROMPT-SR1-IMPLEMENT.md` before they go to the implementer.

Model: **sol** (`gpt-6-sol`), effort medium. You are read-only and
non-interactive; do not edit anything.

Read `AGENTS.md` and the `CLAUDE.md` section "Run my own review checklist
against my own brief". Then check the brief against the source it cites, in
this checkout. For each claim, open the file and the lines.

Look specifically for:

1. A citation (file, line, function, marker) that does not say what the brief
   says it says.
2. A fixture that would still pass against a wrong implementation — ask of
   each: what wrong answer does this still accept? In particular: can R1–R4
   tell the nearest predecessor from the lowest, the same template from another,
   and a target's own route from a copied one? Can every D71 step actually be
   reached through the services the brief names (states, transitions, the
   generator's inputs)?
3. An acceptance step the implementer's machine cannot run (the machine state
   section says what it has), or one that needs something only the
   orchestrator's machine holds (ports 5432/8080/8081/9000 are taken).
4. A contradiction between the brief and the prompt, or between either and
   `AGENTS.md`.
5. An out-of-scope list that forbids a file the rule requires changing.
6. Every caller of the publish path (`binding.service.ts` publish) whose
   behaviour the route copy would change — seed, demo publish, migration
   tenant clone, result generator, tests — and whether any of them publishes a
   version that should **not** inherit a route.
7. A collision with BRIEF-RD1, which is in flight in parallel.

Report only faults you verified by opening the source — for each, the exact
file and line, what the brief says, what the source says, and the fix. Rank
them most severe first. If you find none, say so plainly; do not pad with style
preferences. End with one line: `FAULTS: <n>`.
