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

Update `/MEMORY.md` at the end of a working session — before a compaction, not
after one. Promote anything that has become a rule, and delete what stopped
being true.

## Before writing code

Check `founder docs/ROADMAP.md` for the current gate. Pre-week 1 is an engine
spike and a delivery skeleton; product code that depends on the formula engine
does not get written until Gate 1 passes. If you are about to write such code
and Gate 1 has not passed, stop and say so.
