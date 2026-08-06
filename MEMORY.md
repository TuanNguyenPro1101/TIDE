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
3. **Keep it under ~200 lines.** When it grows past that, promote or delete —
   never split into more memory files. The cap was 150 until 2026-08-06; it
   moved once, deliberately, and moving it is not the way to fit new content.
4. **Delete what is no longer true.** A stale entry is worse than a missing one.

---

## Where we are — 2026-08-06

**Pre-week 1 and 2 done. Gate 1 and Gate 2 both closed.** Seven workspace
packages. What exists:

| Layer | State |
|---|---|
| `packages/db` | 38 tables, migrations `0001`–`0014`, 60 tests against real PostgreSQL. Seed rebuilds a demo from a clean database with fixed ids |
| `packages/shared` | The API contract, Zod-first: state machine, request/response schemas, money and error shapes, the D52 reason predicate both sides call |
| `packages/calc-engine` | `ICalcEngine` over Univer OSS. Reads formulas with the engine's own lexer. 114 fixtures, 110 pass / 0 mismatch |
| `packages/grid` | Univer UI behind a TIDE-shaped prop API (D47). No Univer type in any exported signature |
| `apps/api` | the whole submission lifecycle, consolidation, time roll-up, event history. Keycloak in production, header context in development only |
| `apps/web` | Design system, queue and detail, Vietnamese only. Reads the real API; both the unit's and the parent's demo forms show real figures |
| delivery | k3d → registry → Helm → ingress, rerun by CI every push |

This phase produced **D43–D53**; they live in
`founder docs/ENGINEERING-DECISIONS.md` and are not restated here, because a
second copy of a decision is a second copy to keep true.

**The demo needs three commands, not two** — `migrate`, `seed`, then
`pnpm -F api publish:demo`. The seed leaves the template `DRAFT` on purpose
because the publisher owns bindings, so a merely-seeded database answers 409
when you open a submission.

**Gate 1 closed on CI, native amd64.** Full table in `founder docs/ROADMAP.md`,
including the two things carried rather than rounded up: Stratum C has **no
fixtures**, and B2 is 10/14.

**Live debts, none recorded elsewhere.** The grid screen is **1,415 kB gzip** on
first load — round 8's −47 % was `dist` size, and those chunks were lazy ones a
Vietnamese user never fetched. Cold load + calc at pilot size is **221 ms** on a
dev M4 against D28's 2–3 s trigger: comfortable, and **not a gate number** — that
comes from production-like infrastructure. And Univer logs **"column width is
less than 0" at error level six times per form load**; six console errors a page
will drown a real one.

**CI is green on all four jobs** as of round 19 — the first green delivery path
since round 8. Keycloak verifies tokens locally against JWKS; `app_user` maps
subject → tenant, entity, role, and **no token claim is ever consulted**, so the
org structure stays in the model that owns it. Consolidation pins each child by
submission id *and* by that child's own snapshot watermark, so a later
correction cannot move an already-signed group figure.

**The SPA still has no login.** It works in development because the header
context is still allowed there; against a production API every request is 401.
That is the next round, and it is the last thing between here and a demo on real
infrastructure.

**After that:** export. One nit worth its own code: any failure of the
`app_user` lookup is reported as `AUTH_UNAVAILABLE`, so an unmigrated database
points the operator at Keycloak — it cost twenty minutes once already.

## How we work — what the protocol in `CLAUDE.md` cannot say

**The brief is the failure mode, more often than the agent.** Round 6 shipped a
polished shell in document-approval language because the brief never said what
TIDE calls the thing, and asked for a bundled Inter, which is SIL OFL. Round 14's
brief asserted a 2025 fact would land in the default partition; migration 0003
declares `fact_value_2025`. All mine. When a handback is wrong in a *coherent*
way, suspect the brief first.

**The dev agent checks the repo instead of trusting the brief, and stops when a
rule conflicts** — it refused the OFL font, and it contradicted the partition
claim with the migration rather than working around it. That is the behaviour
worth protecting; write briefs that make conflicts findable, and say thank you
in the review when it happens.

## Lessons — each of these cost real time

**A test that verifies the pieces is not a test of the assembly.** Round 11
shipped 27 green tests and an application that answered only `/healthz` — every
test built its subject by hand, so nothing ever ran the DI container and
nothing noticed the routes were never mounted. `apps/api/test/app.boot.test.ts`
boots the real module graph and asks the router what it mapped. Related, and
the reason the API's constructors name their tokens: `emitDecoratorMetadata` is
a `tsc` feature and esbuild does not implement it, so an inferred parameter is
`undefined` under `tsx` while `tsc`-built tests stay green.

**A fixture that cannot tell the right answer from the wrong one is not a
fixture.** The seed held one daily balance, so `FIRST` and `LAST` returned the
same number and nothing could reveal that `CASH_OPENING` was labelled `LAST` —
wrong by an entire period (D53). It now holds two, on different days, with
different values. Ask of any fixture: *what wrong answer would this still
accept?*

**Code can be right while the sentence beside it lies.** Round 13 retargeted a
demo binding from `CHILDREN`/-1 to `SELF`/0 so the roll-up would have data to
show, and left the row label reading "đơn vị con". The form then presented a
unit's own figure as one consolidated from subsidiaries — no test could fail,
and a finance reader has no way to catch it. When a binding's scope changes,
the label is part of the change. And when a fixture "points at nothing", seed
the missing data; retargeting it at data that already exists deletes the
coverage that made the fixture worth having.

**A guard names one shape; the content moves to another.** Five times now — a
leak check scanning for diacritics against a name that had none, a licence
blocklist against a package declaring no licence, an allowlist walking
`node_modules` while pnpm's store hid 200 of 253 packages, a string lint reading
JSX while the strings sat in an object literal, an empty stratum printing
`pass=0 mismatch=0` and reading as clean. When adding a guard, ask what shape
the same mistake takes next.

**A gate's expected value must not live in a document.** Round 8's CI read the
architecture fingerprint out of the Gate 1 report with `sed`. Reports get
regenerated as a matter of course, so the pass condition could be rewritten by
regenerating prose. Expected values belong in their own committed file, where
a change shows up alone in a diff — and the comparison belongs in the tool, so
it fails on a laptop too.

**Formatting a number can unalign a column.** Univer's renderer reads `cell.v`,
so display formatting means handing it a *string* — and Univer left-aligns
strings. A money column silently lost its right edge, which is exactly how a
reader spots an order-of-magnitude error. Only visible by opening the app.

**A check nobody has watched fail is not a check.** Every guard here has a
negative fixture proving it fires — Univer and cross-package import boundaries,
dependency allowlist, licence allowlist, design tokens, contrast, container
smoke test, CI delivery test, the `fact_value`/`audit_log` revocations. When
adding a guard, break something on purpose and watch it go red.

**Run the thing — and a gate nobody runs is not a gate.** Round 1 accepted
`docker compose config` as proof; it only parses YAML, and the image built fine
then died on startup. Worse, rounds 9–16 were merged on local ARM64 evidence
with no push, so the container smoke test never ran — and the API had been
refusing to boot under `NODE_ENV=production` since round 11's own guard landed.
Eight rounds of "verified by opening the app" against a delivery path that was
dead. Opening the app is necessary and is not sufficient; **push, and read CI**.

**Measure before you conclude — and when the measurement contradicts the code,
measure the instrument.** Three near-miss false findings: `$?` after a pipeline
reads the last command in the pipe, not the one being tested; reading the DOM
immediately after `.click()` reads it before React re-renders; and a round-14
`ResizeObserver` that never fired while the observed node demonstrably changed
width. The third was the *hidden browser pane*, which does not run the
rendering steps that deliver resize callbacks — proved by attaching a control
observer to the same node and watching it not fire either. A control costs one
tool call and is the difference between a finding and a libel.

**`pnpm licenses list`, never `license-checker`.** The latter walks
`node_modules`; under pnpm's symlinked store it saw 42 of 253 production
packages, and never `@univerjs/telemetry`, which ships in the browser bundle
and declares no licence.

**Beware identical formulas across fixture suites.** Arithmetic companions
reuse stratum B formula shapes, so a harness looking a case up *by formula
string* silently matches the wrong one — key on case order or id. Twelve
phantom failures, and a good round nearly rejected.

**Univer gotchas not visible from the code.** Cell values must be read with
their declared type or `TRUE` returns as `1`. A registered function returns the
error *string* (`'#N/A'`), never an error object. In a browser with no UI
plugin the formula controllers are never instantiated and calculation just
times out — get `TriggerCalculationController` and
`FormulaCalculationSessionController` from the injector by hand. `protobufjs`
arrives via `@univerjs/protocol` for collaboration RPC; its postinstall is
denied in `pnpm-workspace.yaml` and nothing breaks, because D14 rules out
collaborative editing.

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

**O28** what `AVG` divides by when child facts are missing: the facts present
(10 and 20 → 15), which suits sparse flow indicators, or the calendar range,
which suits average-balance ones and then needs a further answer on zero versus
carry-forward versus invalid. Nothing seeded uses `AVG`, so nothing changes
until an `AVG` indicator exists.

## Note for Claude specifically

Claude Code's private memory at `~/.claude/projects/-Users-zik-TIDE/memory/` is
for facts about the user and the working relationship. **Project state and
lessons belong here**, in the repository — Codex, Grok, Kiro and DeepSeek cannot
read that directory.
