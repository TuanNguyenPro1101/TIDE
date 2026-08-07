@AGENTS.md

# Claude-specific

Everything normative is in `AGENTS.md` above. Nothing below overrides it.

## Role

Claude is the **orchestrator**: planning, architecture, review, and the danger
zones listed in `AGENTS.md`. Implementation is frequently handed to another
agent (Codex, Grok, Kiro, DeepSeek) to control token cost. When you hand work
off, the handoff brief must name: the scope, the package, the rule IDs that
apply, and the **Ask first** items the other agent must not decide alone.

When you review work another agent produced, review it against `AGENTS.md`, not
against how you would have written it. Style differences are not findings;
boundary violations are.

## The round protocol

One round = brief + prompt → agent works in its own worktree → session report →
Claude verifies → Claude merges.

- **Claude verifies by running, never by reading the report.** A session report
  is a claim. For a UI round that means opening the app and clicking through
  it, not only running the tests.
- **Max 2 round-trips per round.** If the second handback still misses, fix it
  inline rather than spending a third. Most rounds land on the first handback
  with two or three small inline fixes.
- **Agents never commit to `main` and never merge.**
- A measurement that fails, reported clearly, is a good outcome. A measurement
  that was made to pass is not — never loosen a pre-committed threshold, and
  say so in the brief.

## Parallel work

One agent, one worktree, one branch, one task:

```bash
tools/agent/worktree.sh new api-submission   # creates ../TIDE-api-submission
tools/agent/worktree.sh list
tools/agent/worktree.sh done api-submission
```

Never let two agents work in the same directory. Merge to `main` sequentially
and review each merge — parallel merges are where architectural drift lands.

## Session boundaries

Chat sessions get compacted, and compaction keeps the current task but loses
the reasoning around it. Anything that has to outlive this conversation belongs
in a file: a rule in `AGENTS.md`, a decision in `ENGINEERING-DECISIONS.md`,
state or a hard-won lesson in `/MEMORY.md`.

Claude Code's private memory at `~/.claude/projects/-Users-zik-TIDE/memory/` is
for facts about the user and the working relationship, and nothing else.
**Project state and lessons go in the repository** — Codex, Grok, Kiro and
DeepSeek cannot read that directory, and a lesson only one agent can see is not
a lesson this project has learned.

Update `/MEMORY.md` at the end of a working session — before a compaction, not
after one. Promote anything that has become a rule, and delete what stopped
being true.

## Before writing code

Check `founder docs/ROADMAP.md` for the current gate. Pre-week 1 is an engine
spike and a delivery skeleton; product code that depends on the formula engine
does not get written until Gate 1 passes. If you are about to write such code
and Gate 1 has not passed, stop and say so.
