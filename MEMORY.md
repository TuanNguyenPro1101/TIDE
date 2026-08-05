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
2. **Nothing here that is visible in the code.** If `git log` or a test says it,
   this file does not.
3. **Keep it under ~150 lines.** When it grows past that, promote or delete —
   never split into more memory files.
4. **Delete what is no longer true.** A stale entry is worse than a missing one.

---

## Where we are — 2026-08-04

**Pre-week 1 done. Gate 2 closed 2026-08-04.** The ERD is
approved and implemented — `packages/db/ERD.md` plus migrations `0002`–`0009`,
37 tables, verified against a real PostgreSQL. Decisions it produced: **D43**
(interned `dim_tuple` coordinate), **D44** (DAY-grain facts for the opening
balance), **D45** (`fact_value` is INSERT-only, no `valid_to`), **D46** (the
submission state machine, with consolidation as its own approvable object).

The API contract lives in `packages/shared` and `pnpm -F @tide/db seed` rebuilds
a demo from a clean database with fixed ids, so two runs are diffable.

| Workstream | State |
|---|---|
| C — delivery | **Done.** k3d → registry → Helm → ingress proven end to end; CI reruns it every push |
| A — corpus + runner | **Done.** 114 cases across 4 strata; runner emits console/JSON/HTML |
| B — Univer spike | **Engine half passes.** 110 pass, 0 mismatch, 4 expected-unsupported, exit 0 |

**Gate 1 still needs** three measurements: Node ≡ browser bit-parity ·
Vietnamese locale and `Intl.Segmenter` · a linux/amd64 run. **All three are
calc-engine work, not UI work** — an earlier note said they would fold into the
first UI round, which was wrong. Bit-parity needs a browser test runner, which
is a new dependency and therefore Ask first.

**OSS/Pro boundary: settled 2026-08.** Every `@univerjs-pro/*` package declares
**no licence at all** — that is the line, and `dep-check` now bans the scope by
prefix with a fixture. Everything TIDE needs is Apache-2.0. Detail and the
Pro-package-to-our-answer mapping is in `packages/calc-engine/AGENTS.md`.

**Measured, on a dev M4 — not a gate number** (`CONVENTIONS`/§6 forbids M4 as
the reference): cold load + calc at pilot size (36 sheets, 1,513 formula cells)
= **221 ms**, against D28's 2–3 s revisit trigger. D28 is not under threat, but
the number that counts must come from production-like infrastructure.

## How we work — the round protocol

Claude orchestrates and reviews; implementation goes to a cheaper agent to
control token cost. One round = one brief + prompt → agent works in its own
worktree → session report → Claude verifies → merge.

- **Max 2 round-trips per round.** If the second handback still misses, Claude
  fixes inline rather than spending a third.
- **Claude verifies by running, never by reading the report.** The report says
  what the agent believes; the divergence between report and reality is the
  most valuable signal about whether that agent can be trusted with the work.
- **Agents never commit to `main` and never merge.** Claude merges after
  verification.
- When a round fails, record *why*: a weak brief or a task mis-scoped for that
  agent. After a few rounds that tells you who to give what.

## Lessons — each of these cost real time

**A worktree only contains committed files.** An agent spawned into one before
`AGENTS.md` was committed would have had no rules at all. `tools/agent/worktree.sh`
now refuses to create one until the context files exist at HEAD.

**"Looks Vietnamese" is not a leak check — it failed twice.** First a
`description` field built from the un-anonymised formula, then a real client
sheet name carrying no diacritics at all, which sailed through a `[À-ỹ]`
scan. The check is now a structural invariant: every sheet reference in every
fixture must match `^S\d+$`. Prefer invariants over pattern-spotting.

**Acceptance criteria must run the thing, not validate its config.**
Round 1 accepted `docker compose config` as proof. It only parses YAML. The
image built fine and the container died instantly on startup. Any container
criterion now has to start it and call an endpoint.

**A guard names one shape; the content moves to another.** Three times now:
the leak check scanned for diacritics and a client sheet name had none; the
licence gate was a blocklist and a package declared no licence; the
hardcoded-string lint reads JSX text and the English labels sat in an object
literal. When adding a guard, ask what shape the same mistake takes next.

**A check nobody has watched fail is not a check.** Every guard in this repo has
a negative fixture proving it fires: the Univer import boundary, the
cross-package import boundary, the dependency allowlist, the container smoke
test, the CI delivery test, and the `fact_value`/`audit_log` revocations. When
adding a guard, break something on purpose and watch it go red.

**A role is cluster-wide; a migration is per-database.** `DROP ROLE` in a
`-- down` fails the moment the role holds a privilege in another database on
the same server — and one does, since docker-compose runs Keycloak against this
PostgreSQL. Drop the grants, leave the role.

**Beware identical formulas across fixture suites.** Arithmetic companions
deliberately reuse stratum B formula shapes, so any test harness that looks a
case up *by formula string* silently matches the wrong one. Key on case order
or id. This produced 12 phantom failures and nearly caused a good round to be
rejected.

**Univer integration gotchas** (all in `packages/calc-engine/src/univer-engine.ts`):
`moduleResolution: Node` cannot read its `exports` map — the package is on
`Node16`. Cell values must be read with their declared type or `TRUE` comes
back as `1`. A registered function returns the error *string* (`'#N/A'`), not an
error object. Leaving a platform function unregistered yields `#NAME?`, which
the adapter turns into `UnsupportedFunctionError` — that is deliberate, it is
how the unbuilt `AGG` family reports as a named gap.

**`pnpm licenses list`, never `license-checker`.** license-checker walks
`node_modules`; under pnpm's symlinked store it saw 42 of 253 production
packages. `@univerjs/telemetry` ships in the bundle, declares no licence, and
was invisible to two successive versions of the gate.

**`protobufjs` arrives via `@univerjs/protocol`** (collaboration RPC). Its
postinstall is denied in `pnpm-workspace.yaml` and everything still works. We do
not do collaborative editing (D14) and we ship this image into the client's
cluster.

## Open questions with the client

None of these block pre-week 1. Ask when there is a channel:
**O23** what the `*0.6` consolidation coefficient is · **O24** whether row 62 of
`1.CQ TCT` really takes CHW2204's figure (almost certainly a copy-paste defect,
and the strongest business evidence we have) · **O25** the daily cash-balance
file `20251024.xls` · **O26** may TCT force a v2 on an already-approved unit
submission · **O27** confirm the noun for a submission — we chose **"hồ sơ"**,
recorded with the rest of the domain vocabulary in `apps/web/AGENTS.md` · plus
the escalated infrastructure set O3b/O13/O15/O16/O17.

## Note for Claude specifically

Claude Code also keeps a private memory at
`~/.claude/projects/-Users-zik-TIDE/memory/`. That is for facts about the user
and the working relationship. **Project state and lessons belong here**, in the
repository, because Codex, Grok, Kiro and DeepSeek cannot read that directory.
