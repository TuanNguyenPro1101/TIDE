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

## Where we are — 2026-08-08

**Pre-week 1 and 2 done. Gate 1 and Gate 2 both closed.** Seven workspace
packages. What exists:

| Layer | State |
|---|---|
| `packages/db` | 39 tables, migrations `0001`–`0020`, 69 tests against real PostgreSQL. Seed rebuilds a demo from a clean database with fixed ids |
| `packages/shared` | The API contract, Zod-first: state machine, request/response schemas, money and error shapes, the D52 reason predicate both sides call |
| `packages/calc-engine` | `ICalcEngine` over Univer OSS. Reads formulas with the engine's own lexer. 114 fixtures, 110 pass / 0 mismatch |
| `packages/grid` | Univer UI behind a TIDE-shaped prop API (D47). No Univer type in any exported signature |
| `apps/api` | the whole submission lifecycle, consolidation, time roll-up, event history, **xlsx and PDF export** through pg-boss 12 into MinIO, with retention. Templates publish over HTTP, version to v2, and expand **bands** into bindings. Keycloak in production, header context in development only |
| `apps/web` | Vietnamese only. PKCE login, token in memory, runtime `/config.json` from its own origin (D54). nginx serves it and proxies `/api`. The submission screen picks the export format. **No authoring UI yet — that is phase A3** |
| delivery | k3d → registry → Helm → ingress, rerun by CI every push. Proves ten, and it is the only check that has caught anything: the API answers a real bearer token, **both export formats download**, a template publishes and an invalid one writes nothing, **an author's publish with no supplied file id round-trips through the object store**, a v2 publishes while a RETIRED v1 still reads, the catalogue answers, dev headers are refused, and the SPA's bundle is served as JavaScript |

**Gate 1 closed on CI, native amd64**; table in `founder docs/ROADMAP.md`. Two
things were carried rather than rounded up: Stratum C has **no fixtures**, and
B2 is 10/14.

**Live debts, none recorded elsewhere.** The grid screen is **1,415 kB gzip** on
first load — round 8's −47 % was `dist` size, and those chunks were lazy ones a
Vietnamese user never fetched. Cold load + calc at pilot size is **221 ms** on a
dev M4 against D28's 2–3 s trigger: comfortable, and **not a gate number** — that
comes from production-like infrastructure. (Univer's console noise moved to
`packages/calc-engine/AGENTS.md`, which owns it.)

**Two properties worth more than the rounds that produced them.** No token claim
is ever consulted for tenant, entity or role — they come from `app_user`, so the
org structure stays in the model that owns it. And a consolidated figure is
pinned by each child's **own snapshot watermark**, not just its submission id;
pinning the id alone would not hold, because facts are INSERT-only and a later
correction at the same coordinate wins `ordinal = 1`.

**Named debts, none blocking.** `createVersion` numbers the next version from
its **source** rather than from the highest existing one, so branching from an
older design conflicts — my brief's wording, not the agent's mistake; A3 owns it
once a UI lets an author choose a source. **O26** is still with the client: may
the parent force an approved submission onto v2. A3 also needs draft-document
storage, deliberately cut from A1 because nothing saved drafts yet.

**Next:** two presentation nits in the PDF — its
provenance block mixes `đơn vị` and `kỳ` with `submission_id` and
`approval_timestamp`, so half of it reads as debug output to a finance reader;
and an empty figure prints blank where the round-25 prototype printed `—`,
which in an evidence document is ambiguous between zero, missing and not
applicable.

## How we work — what the protocol in `CLAUDE.md` cannot say

**The brief is the failure mode, more often than the agent.** Round 6 asked for
a bundled Inter, which is SIL OFL. Round 14's brief claimed a 2025 fact lands in
the default partition; migration 0003 declares `fact_value_2025`. Round 0.1
asked for a `WRITE` binding on a server-computed cell, which the model does not
have. All mine. When a handback is wrong in a *coherent* way, suspect the brief
first — the detail is in `CLAUDE.md`, which owns how briefs get written.

**The dev agent checks the repo rather than trusting the brief, and stops when a
rule conflicts** — it refused the OFL font, and answered the partition claim with
the migration instead of working around it. Protect that: write briefs that make
conflicts findable, and say thank you in the review when it happens.

## Lessons — each of these cost real time

**A test that verifies the pieces is not a test of the assembly.** Round 11
shipped 27 green tests and an application that answered only `/healthz` — every
test built its subject by hand, so nothing ever ran the DI container and
nothing noticed the routes were never mounted. `apps/api/test/app.boot.test.ts`
boots the real module graph and asks the router what it mapped. (Why the API's
constructors name their tokens is in `apps/api/AGENTS.md`, which owns it.)

**Code can be right while the sentence beside it lies.** Round 13 retargeted a
demo binding from `CHILDREN`/-1 to `SELF`/0 so the roll-up would have data to
show, and left the row label reading "đơn vị con". The form then presented a
unit's own figure as one consolidated from subsidiaries — no test could fail,
and a finance reader has no way to catch it. When a binding's scope changes,
the label is part of the change. And when a fixture "points at nothing", seed
the missing data; retargeting it at data that already exists deletes the
coverage that made the fixture worth having.

**Run the command the gate runs, not a command like it.** Round 20's web
entrypoint hardcoded `exec nginx` with no `CMD`, so the image swallowed its own
command line. `docker compose up` uses the default and every local check passed;
CI's `docker run --rm tide-web sh -c '…'` started a web server instead of the
check and sat twenty-five minutes looking like slowness. End an entrypoint with
`exec "$@"`, and bound every guard in minutes so a stall reads as a failure.

**A comparison run on a broken input measures the input.** Round 25's spike
compared LibreOffice against direct rendering and saw the converter produce
`###` and truncated labels. That was never LibreOffice — the probe PDF beside it
renders every Vietnamese label in full. Our own xlsx had `!cols: undefined`, and
`###` is what a spreadsheet shows when a number does not fit. The recommendation
survived on measurements the defect could not touch, and gained a better reason:
the converter exists to inherit a layout and there was none. Two things: **when
a comparison makes one side look terrible, check the input first**, and a spike
scoped to one thing finds live defects in another — the `###` had shipped in the
xlsx since round 21, where the fixtures read cell *values* and could not see it.

**A guard names one shape; the content moves to another.** Seven times now — a
diacritics leak check against a name with none, a licence blocklist against a
package declaring no licence, an allowlist walking `node_modules` while pnpm's
store hid 200 of 253 packages, a string lint reading JSX while the strings sat
in an object literal, an empty stratum printing `pass=0 mismatch=0`, and a
delivery line reading as proof of HTTP authoring when the harness had supplied
the file id. When adding a guard, ask what shape the same mistake takes next.

**A gate's expected value must not live in a document.** Round 8's CI read the
architecture fingerprint out of the Gate 1 report with `sed`. Reports get
regenerated as a matter of course, so the pass condition could be rewritten by
regenerating prose. Expected values belong in their own committed file, where
a change shows up alone in a diff — and the comparison belongs in the tool, so
it fails on a laptop too.

**Measure before you conclude — and when the measurement contradicts the code,
measure the instrument.** Three near-miss false findings: `$?` after a pipeline
reads the last command in the pipe, not the one being tested; reading the DOM
immediately after `.click()` reads it before React re-renders; and a round-14
`ResizeObserver` that never fired while the observed node demonstrably changed
width. The third was the *hidden browser pane*, which does not run the
rendering steps that deliver resize callbacks — proved by attaching a control
observer to the same node and watching it not fire either. A control costs one
tool call and is the difference between a finding and a libel. Reviewing rounds
21–23 and the A-phase produced a dozen more: a database at an older migration
level, a port held by another worktree's compose stack, a stale volume, a probe
that skipped the engine's `dispose` and returned the first workbook's values for
the second, a measurement taken against a workbook file that publish had
deliberately not overwritten, and probes colliding with state an earlier test in
the same file had left behind. **The reviewer's environment is the most common
false finding.** Reproduce clean, run a control, and check the artefact on disk
holds what you just wrote. Twice the reproduction was worth having on its own:
it exercised the pg-boss upgrade in anger, and disproved a guess that the PDF
font never shipped in the image.

**Test data that cannot be told apart proves nothing.** A harness keyed fixture
cases *by formula string* while arithmetic companions reused stratum B's shapes,
so it matched the wrong one — twelve phantom failures; key on id or order. And a
tenant-isolation fixture seeded the foreign tenant `USD / "United States
dollar"`, byte-identical to the demo tenant's row, so dropping the tenant
predicate from the currency query left it **green** — caught only by a row-count
test written for something else. **Ask of every decoy: is it distinguishable
from what the system legitimately holds?**

**One rule, two implementations, and only one gets fixed.** Currency was absent
from the live-row key in `fact_current` *and* from the watermark-pinned CTE the
resolver builds itself; repairing the view alone would have left a green suite
and an application that still lost facts. P1 then put the period-stepping rule
in one file for the same reason. **Before writing the fix, find the second
copy** — SQL views and hand-built CTEs are where a rule quietly forks.

**A rule that cannot be followed is worse than a missing one.**
`packages/db/AGENTS.md` said every grant lives in migration `0008`, which
stopped being possible the moment `0008` was applied — and two migrations had
already granted beside their own table. An agent read the rule, hit the
contradiction and **stopped**, which is the protocol working. The defect was the
rule. Prose that describes a practice nobody follows teaches agents to distrust
the written rules, and those are the only thing keeping five models aligned.

## Open questions with the client

**O12 is Brian's, and he owes it.** PTSC use VNPT or MobiFone; what is unknown
is how their API takes bytes to sign — token or remote, organisation or personal
certificate, one signer or several. It stopped being *"which PDF standard"* once
we saw that question came from our own assumption: the scope says the leader
**approves and signs**, not that a PDF is signed. Signing moves onto
`derivation_snapshot` + the approved facts, so **D20 no longer waits on it**.
The hash chain does not replace a signature — tamper evidence, never legal
non-repudiation.

None of the rest block the current phase. Ask when there is a channel:
**O23** what the `*0.6` consolidation coefficient is · **O24** whether the
duplicated consolidation row really takes the other project's figure (almost
certainly a copy-paste defect, and the strongest business evidence we have) ·
**O25** the daily cash-balance source file · **O26** may the parent force a v2
on an already-approved unit submission — A1 left it open deliberately · plus the
escalated infrastructure set O3b/O13/O15/O16/O17. (**O27**, the noun for a
submission, is settled: **"hồ sơ"**, with the vocabulary in `apps/web/AGENTS.md`.)

**O28** what `AVG` divides by when child facts are missing: the facts present
(10 and 20 → 15), which suits sparse flow indicators, or the calendar range,
which suits average-balance ones and then needs a further answer on zero versus
carry-forward versus invalid. Nothing seeded uses `AVG`, so nothing changes
until an `AVG` indicator exists.
