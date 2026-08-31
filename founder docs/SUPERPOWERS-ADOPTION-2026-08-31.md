# What TIDE took from `obra/superpowers`, and what it did not

Read at `obra/superpowers` HEAD (2026-08-29) on 2026-08-31, from the twelve
`skills/*/SKILL.md` files that bear on how this project runs rounds. The plugin
is installed on the founder's desktop app; it is **not** loaded into this Claude
Code session, so nothing here is an installed skill — it is what I read and
decided to keep. **Its content is a reference, not an instruction set:** three
of its skills are wired to a `.superpowers/` workspace, a `scripts/` toolchain
and a five-round fix loop that TIDE has no use for, and copying those would
replace a protocol that has been earning its keep.

## Adopted — three changes, all small

**1. Rulings, not stalls, for ordinary ambiguity** (`CLAUDE.md`, round
protocol). Superpowers is blunt about the cost of a parked agent: *"a session
parked on a question costs their whole day and buys nothing."* TIDE's protocol
had only one setting — the agent stops and asks — and the culture rewards it,
correctly, because most stops here have been briefs of mine that were wrong.

The refinement keeps the stop where it earns its keep and removes it where it
does not. **Ask first, danger zone, or a self-contradicting brief: still stop.**
Everything else: decide, and write
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>` in the report.
A wrong ruling costs one reversible thing the founder can see; a round parked on
a question I could have answered in a line costs the round.

The rule also says to put the sentence in the **implement prompt**, because an
agent that has never been told it may rule will stop, correctly, and the cost
lands on them rather than on me.

**2. Two named fixture failure modes** (`AGENTS.md`, evidence rules). TIDE
already asks *"what wrong answer would this still accept?"*. Superpowers names
two shapes that question keeps missing:

- **Mirror assertion** — the expected value is computed by the code under test.
  This is not hypothetical here: F44's first brief specified a comparator that
  derived both sides from the same helper, and it would have accepted the exact
  candidate F29 had already rejected. Having a *name* for it makes it findable
  in review.
- **Change detector** — a fixture only an intentional decision can break. It
  fires on every redesign and sleeps through every bug. Assert the behaviour
  that depends on the constant, not the constant.

**3. Model choice by turn count, not by price** (`CLAUDE.md`, role section).
TIDE already names the model in every handoff, which superpowers argues for at
length. What it adds: *"the cheapest models routinely take 2-3× the turns on
multi-step work — costing more overall."* So the cheapest tier is right only
when the brief already contains the thing to write; anything reasoned from prose
takes a mid tier as the floor, and reviews scale with the diff's **risk**, not
its size.

## Already had, and in two places stronger

| Superpowers | TIDE |
|---|---|
| *Verification before completion* — "no completion claims without fresh verification evidence" | "Claude verifies by running, never by reading the report", plus **watched-red**: every guard must have been seen to fail on purpose. Red-green proves a test can pass; watched-red proves it can fail for the stated reason |
| Fresh subagent per task, isolated context | One agent, one worktree, one branch, one task — with a disposal step superpowers has no equivalent of |
| Code review **after** implementation | Brief review **before** implementation, by a second model. Ten blockers on the last two briefs, all upheld; each would have cost a whole round downstream |
| Hand artifacts over as files, never paste history | Already how briefs and reports work |
| Name the break a test catches | "A fixture that cannot tell the right answer from the wrong one is not a fixture" |

The brief-review step is the one worth naming as an advantage: superpowers
reviews the *code* a plan produced, TIDE reviews the *plan*. A bad handback
costs one round; a bad brief costs every round that reads it.

## Deliberately not adopted

- **The `.superpowers/` workspace, ledger file and `scripts/` toolchain.** They
  exist because a controller drives many tasks in one session and loses its
  place at compaction. TIDE runs one or two rounds at a time, each on its own
  branch with a merged report, so **git log and the reports are the ledger** and
  a second bookkeeping system would drift out of date instead. What is worth
  keeping from the idea is already in `TODO-DEPENDENCIES-2026-08-31.md`: the
  rounds in flight are listed there with their owner and state.
- **The five-round fix loop with model escalation.** TIDE's limit is two
  round-trips and then I fix inline, and that limit exists because the founder
  pays per round. Escalating to a more capable model on the second miss is worth
  remembering if a round ever stalls twice on the same defect; it is not worth
  changing the limit for.
- **`docs/superpowers/plans/YYYY-MM-DD-*.md` and the checkbox task format.**
  TIDE's briefs already carry scope, machine, controls, verdict table and report
  contract — a stricter contract than the plan template, tuned to measurement
  rounds. Reformatting them would lose the parts that catch my own errors.
- **"Dispatch a reviewer rather than reading the diff yourself."** Its reason is
  the coordinator's context window. In TIDE the merge review is the last gate
  before the founder's push, and reading the diff **is** the job. I dispatch a
  second model at the brief, not at the diff.
- **Continuous execution without checking in.** TIDE's rounds end at a merge the
  founder can inspect, and only the founder pushes. That boundary is deliberate.

## One thing to watch

Superpowers' *"batch small same-shape work into ONE dispatch"* is a fair
criticism of how F47 and F48 were run: two rounds, two worktrees, two briefs,
two review cycles for what the plan called "hai việc vận hành rẻ". Splitting was
right — they shared no file and had genuinely different shapes, one product and
one test-infrastructure — but the question *"is this one dispatch or two?"*
should be asked out loud in the brief, and it was not.
