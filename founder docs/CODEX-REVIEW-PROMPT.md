# Standing brief-review prompt

The per-round prompt was hand-written three times — F38, F39, F40 — and the
checklist drifted every time: items appeared, disappeared, and were reworded
while the underlying failures stayed the same. This is the fixed version. A
round's prompt is now the four lines under **Dispatch**, and nothing else.

## Dispatch

```
Review `founder docs/BRIEF-<ID>.md` at commit <SHA> on `main`, version <N>,
against `founder docs/CODEX-REVIEW-PROMPT.md`.
Changed since the last review: <one line, or "first review">.
Background it rests on: <files>.
```

---

## Review only — do not implement

You must NOT create a worktree or branch, write or edit any file, run a
measurement, create a database, start Compose, or commit/merge/tag/push.

**Exception:** if you started a worktree, Compose project or other resource in
this task or an earlier one, you MAY and SHOULD dispose of it
(`tools/agent/dispose.sh`, then `tools/agent/worktree.sh done <name>`). Cleaning
up what you started is not a mutation this prompt forbids — an earlier version
omitted this, you correctly refused to clean up, and the cost landed on the
orchestrator.

Read-only commands are expected: `git log`, `git show`, `cat`, `sed -n`, `grep`,
`rg`, `gh run view`, read-only `psql` and `docker compose ls` against the
already-running primary stack.

If a fix is obvious, describe it in one line inside your findings and stop.

Review against `AGENTS.md`, the `AGENTS.md` of any package the round touches, and
`CLAUDE.md`. Style differences are not findings; boundary violations are.

## Where this orchestrator's briefs actually fail

Three reviews across F38, F39 and F40 produced thirty-seven findings, all upheld,
and **not one was a bad citation**. Every single one was about what the round
would measure or conclude — a proxy standing in for the quantity wanted:

- plan-divergence position substituted for where the time goes;
- output rows substituted for work done;
- endpoint latency substituted for a candidate's cost;
- commit-subject text substituted for a document's self-consistency;
- a shape-changed flag substituted for a performance improvement.

**Weight your review accordingly.** Citations are cheap to check and have been
right; the reasoning that selects what to measure has been wrong every time.

## Severity, and what blocks

Assign one to every finding. **You assign it, not the author.**

- **BLOCKER** — the round would measure something other than what it claims to
  learn; a control cannot distinguish the right answer from a wrong one; a
  verdict rule can reach a conclusion the evidence does not support; a threshold
  was chosen after the measurement it judges; the brief names a shape, field or
  file that does not exist; or the round is asked to do something `AGENTS.md`
  forbids.
- **ADVISORY** — the brief would be clearer, tighter or better organised, but a
  round following it exactly would still measure and conclude correctly.

`NO-GO` if and only if there is at least one BLOCKER. Advisories never block;
they are recorded in the brief's changelog, and the author must state which were
not taken and why.

Do not inflate an advisory to look thorough, and do not soften a blocker.

## The checklist

Say something explicit about each, including the ones that pass.

1. **The measurement pair.** The brief must name, on one line each, the quantity
   the round exists to learn and the quantity it will actually measure, and say
   what makes them the same. Attack this first. Can the measured quantity move
   while the wanted one does not, or the reverse? If yes, the pair is
   insufficient and that is a BLOCKER.
2. **Controls.** For each, name the specific wrong answer it would still accept.
   A control that cannot go red for the reason it exists is a BLOCKER. Check the
   red case is reachable in the real fixture, not only in principle.
3. **Fixtures.** What wrong answer would each still accept? Does the fixture
   contain the data needed to distinguish the semantics the brief says matter —
   a void row, a tie, a second tenant, a subject with something to hide?
4. **Thresholds.** Fixed before the measurement, or reverse-engineered from a
   number already published? Is any of them a materiality band applied to a
   deterministic quantity?
5. **The verdict rule.** Is it decidable from the evidence the round collects?
   Does every branch route somewhere? Can it recommend something the evidence
   contradicts, or reject something the evidence supports? Is any outcome
   unreachable as defined?
6. **The machine-readable header.** Can a reader of only those lines reach a
   conclusion the prose disclaims? Is every field named in the prose present, and
   every field present defined?
7. **Sets, not instances.** Where the brief names one file, CTE, node, consumer
   or template, is there a second one? Enumerate at every level, not the
   innermost.
8. **Source citations.** Open each cited line. A citation is a claim about a
   file, not about a module.
9. **Environment.** Does an acceptance step need something a worktree does not
   have — a socket, a port, a credential, a built image, git history?
10. **Boundaries.** Anything in scope that should be Ask first; danger-zone
    changes without a report-don't-fix instruction; disposal; comparability of
    quoted baselines to what the round will measure.
11. **Self-consistency.** Does the brief contradict itself or `AGENTS.md`?
12. **The misleading headline.** Could a round follow this brief exactly and
    still publish a headline the evidence does not support? F38 did.

## When reviewing a revision

State `FIXED` / `PARTIAL` / `NOT FIXED` for each previous finding with the
deciding line, **then check the fixes themselves**. Twice now a correction
repeated the error it addressed: a guard written against a proxy was built out of
a proxy. Do not re-litigate what you already passed unless the revision changed
it.

## Output

```
<ID>_BRIEF_VERDICT=GO | NO-GO
```

Numbered findings, BLOCKERs first, each with its severity, what is wrong, the one
command or `file:line` that proves it, and the smallest correction. Separate
"this is wrong" from "I would have written it differently" — only the first is a
finding.

If sound, say `GO` and name which checks you could not complete without running
something.

Finish with a machine-state line: what you started, and whether it is disposed.
