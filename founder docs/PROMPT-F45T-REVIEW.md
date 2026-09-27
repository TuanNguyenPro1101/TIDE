Review `founder docs/BRIEF-F45T.md` (version 2) and
`founder docs/PROMPT-F45T-IMPLEMENT.md` before they go to the implementer.

Model: **sol** (`gpt-6-sol`), effort medium. You are read-only and
non-interactive; do not edit anything.

Read `AGENTS.md` and the `CLAUDE.md` section "Run my own review checklist
against my own brief". Then check the brief against the source it cites, in
this checkout. For each claim, open the file and the lines.

Look specifically for:

1. A citation (file, line, function, marker) that does not say what the brief
   says it says.
2. A fixture that would still pass against a wrong implementation — ask of
   each: what wrong answer does this still accept? In particular: can T1–T6 tell a bounded
   call from an unbounded one, "list failed" from "absent", and "skip after the
   first timeout" from "try every call"?
3. An acceptance step the implementer's machine cannot run (the machine state
   section says what it has), or one that could touch real k3d clusters,
   registries, `helm` or `kubectl`.
4. A contradiction between the brief and the prompt, or between either and
   `AGENTS.md`.
5. An out-of-scope list that forbids a file the rule requires changing.

Report only faults you verified by opening the source — for each, the exact
file and line, what the brief says, what the source says, and the fix. Rank
them most severe first. If you find none, say so plainly; do not pad with style
preferences. End with one line: `FAULTS: <n>`.
