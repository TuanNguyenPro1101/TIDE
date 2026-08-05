# MEMORY — working state and lessons

**Not a rulebook.** Rules live in `/AGENTS.md`, reasons in
`founder docs/ENGINEERING-DECISIONS.md`, sequence in `founder docs/ROADMAP.md`.
This file holds what those cannot: **where we are**, and **what we learned the
hard way**. It is written by agents, for agents, and it is the thing that has to
survive a compacted chat session.

Read it at the start of a session. Update it at the end of one.

## Curation rules — this file must not become a second rulebook

1. **A lesson that hardens into a rule gets promoted and deleted from here.**
   Move it to `/AGENTS.md` (or the owning package's file) and drop the entry.
   Two places to look up one rule is the drift this project exists to prevent.
2. **Nothing here that is visible in the code.** If `git log`, a test or a code
   comment says it, this file does not.
3. **Keep it under ~150 lines.** When it grows past that, promote or delete —
   never split into more memory files.
4. **Delete what is no longer true.** A stale entry is worse than a missing one.

---

## Where we are — 2026-08-05

**Pre-week 1 and 2 done. Gate 2 closed.** Seven workspace packages. What exists:

| Layer | State |
|---|---|
| `packages/db` | 37 tables, migrations `0001`–`0009`, 29 tests against real PostgreSQL. Seed rebuilds a demo from a clean database with fixed ids |
| `packages/shared` | The API contract: submission state machine, request/response schemas, money and error shapes. Zod-first |
| `packages/calc-engine` | `ICalcEngine` over Univer OSS. 114 fixtures, 110 pass / 0 mismatch / 4 expected-unsupported |
| `packages/grid` | Univer UI behind a TIDE-shaped prop API (D47). No Univer type in any exported signature |
| `apps/web` | Design system, submission queue and detail, Vietnamese only. Data layer still a typed fixture — **no API yet** |
| delivery | k3d → registry → Helm → ingress, rerun by CI every push |

**Decisions this phase produced:** D43 interned `dim_tuple` coordinate · D44
DAY-grain facts · D45 `fact_value` is INSERT-only, no `valid_to` · D46 the
submission state machine, consolidation as its own approvable object · D47
Univer lives in exactly two named packages · D48 Playwright accepted.

**Gate 1 is the only thing still open**, and only its three measurements:
Node ≡ browser bit-parity · Vietnamese locale and `Intl.Segmenter` ·
a linux/amd64 fixture run. All three are calc-engine work, not UI work.
**Round 8 is briefed and covers them**, plus two debts from round 7: grid
numbers render unformatted (`1000000000`), and the built bundle is 9.5 MB
across 80 chunks, 70 of them locale files for languages we do not ship.

**Measured, on a dev M4 — not a gate number:** cold load + calc at pilot size
(36 sheets, 1,513 formula cells) = **221 ms**, against D28's 2–3 s revisit
trigger. The number that counts must come from production-like infrastructure.

**Next after Gate 1:** M1 — a real API replacing the web fixture, and the
binding layer joining templates to the fact store.

## How we work — the round protocol

Claude orchestrates and reviews; implementation goes to a cheaper agent to
control token cost. One round = brief + prompt → agent works in its own
worktree → session report → Claude verifies → merge.

- **Max 2 round-trips per round.** If the second handback still misses, Claude
  fixes inline rather than spending a third. In practice most rounds have
  landed on the first handback with two or three small inline fixes.
- **Claude verifies by running, never by reading the report.** For a UI round
  that means opening the app and clicking through it, not just running tests.
- **Agents never commit to `main` and never merge.** Claude merges after
  verification.

**The brief is the failure mode, more often than the agent.** Round 6 shipped a
polished shell in document-approval language because the brief said "submission
list" and never said what TIDE calls the thing. Round 6 also asked for a
bundled Inter, which is SIL OFL and violates the licence allowlist. Both were
mine. When a handback is wrong in a *coherent* way, suspect the brief first.

**The current dev agent stops and asks when a rule conflicts** — it refused to
bundle an OFL font rather than quietly doing it. That is the behaviour worth
protecting; write briefs that make conflicts findable.

## Lessons — each of these cost real time

**A guard names one shape; the content moves to another.** Four times now: the
leak check scanned for diacritics and a client sheet name had none; the licence
gate was a blocklist and a package declared no licence at all; the licence gate
was then an allowlist that walked `node_modules` and pnpm's store hid 200 of
253 packages; the hardcoded-string lint reads JSX text and the English labels
sat in an object literal. When adding a guard, ask what shape the same mistake
takes next.

**A check nobody has watched fail is not a check.** Every guard here has a
negative fixture proving it fires — Univer and cross-package import boundaries,
dependency allowlist, licence allowlist, design tokens, contrast, container
smoke test, CI delivery test, the `fact_value`/`audit_log` revocations. When
adding a guard, break something on purpose and watch it go red.

**Acceptance criteria must run the thing, not validate its config.** Round 1
accepted `docker compose config` as proof; it only parses YAML, and the image
built fine then died on startup.

**Measure before you conclude.** Two near-miss false findings: `$?` after a
pipeline reads the last command in the pipe, not the one being tested; and
reading the DOM immediately after `.click()` reads it before React re-renders.
Both would have produced a confident, wrong bug report.

**`pnpm licenses list`, never `license-checker`.** The latter walks
`node_modules`; under pnpm's symlinked store it saw 42 of 253 production
packages, and never saw `@univerjs/telemetry`, which ships in the browser
bundle and declares no licence.

**Beware identical formulas across fixture suites.** Arithmetic companions
deliberately reuse stratum B formula shapes, so a harness that looks a case up
*by formula string* silently matches the wrong one. Key on case order or id.
This produced 12 phantom failures and nearly caused a good round to be rejected.

**Univer gotchas not visible from the code.** Cell values must be read with
their declared type or `TRUE` returns as `1`. A registered function returns the
error *string* (`'#N/A'`), never an error object. `protobufjs` arrives via
`@univerjs/protocol` for collaboration RPC; its postinstall is denied in
`pnpm-workspace.yaml` and nothing breaks, because D14 rules out collaborative
editing.

## Open questions with the client

None block the current phase. Ask when there is a channel:
**O23** what the `*0.6` consolidation coefficient is · **O24** whether the
duplicated consolidation row really takes the other project's figure (almost
certainly a copy-paste defect, and the strongest business evidence we have) ·
**O25** the daily cash-balance source file · **O26** may the parent force a v2
on an already-approved unit submission · **O27** confirm the noun for a
submission — we chose **"hồ sơ"**, with the rest of the domain vocabulary in
`apps/web/AGENTS.md` · plus the escalated infrastructure set
O3b/O13/O15/O16/O17.

## Note for Claude specifically

Claude Code also keeps a private memory at
`~/.claude/projects/-Users-zik-TIDE/memory/`. That is for facts about the user
and the working relationship. **Project state and lessons belong here**, in the
repository, because Codex, Grok, Kiro and DeepSeek cannot read that directory.
