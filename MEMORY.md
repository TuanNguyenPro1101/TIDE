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

## Where we are — 2026-08-09

**Pre-week 1 and 2 done. Gate 1 and Gate 2 both closed.** Seven workspace
packages. What exists:

| Layer | State |
|---|---|
| `packages/db` | 39 tables, migrations `0001`–`0020`, 69 tests against real PostgreSQL. Seed rebuilds a demo from a clean database with fixed ids |
| `packages/shared` | The API contract, Zod-first: state machine, request/response schemas, money and error shapes, the D52 reason predicate both sides call |
| `packages/calc-engine` | `ICalcEngine` over Univer OSS. Reads formulas with the engine's own lexer. 114 fixtures, 110 pass / 0 mismatch |
| `packages/grid` | Univer UI behind a TIDE-shaped prop API (D47). No Univer type in any exported signature |
| `apps/api` | 186 tests. The whole submission lifecycle, consolidation, time roll-up, event history, **xlsx and PDF export** through pg-boss 12 into MinIO. Templates publish over HTTP, version, and expand **bands**. A period is **issued** to a hierarchy version with `due_at` counted over `working_calendar`; a **progress** query answers per period; **cell history** returns every component and every superseded row. Reads and writes are scoped by entity, `PARENT_APPROVER` reads the tenant (D62) |
| `apps/web` | 39 tests. Vietnamese only. PKCE login — one exchange under StrictMode, storage cleared only after it settles — token in memory, runtime `/config.json` from its own origin (D54), served by the dev server too, on port 8080 because that is the only redirect origin the seeded realm accepts. **The designer** lists templates, opens a draft in the grid, binds from the catalogue, builds bands, publishes with validator errors tinted on the cells. **The board** picks an issued period and shows state, deadline, working days remaining and the consolidated row separately. **The provenance panel** opens from the grid's selection and shows what a figure is made of |
| delivery | k3d → registry → Helm → ingress, rerun by CI every push, and the only check that has ever caught anything. Beyond the API, export and SPA proofs: a template publishes and an invalid one writes nothing · an author's publish with no supplied file id round-trips through the object store · a v2 publishes while a RETIRED v1 still reads · a draft document saves and reloads · a period issues and its board answers · the wrong entity gets 403 and the right one 201 · **a non-computing approval answers 422 naming a cell** · cell history returns two components · dev headers are refused |
| demo | `pnpm demo:reset` — idempotent, refuses a non-local database, ends with the `2026-03` period issued to four units plus one consolidation, all `DRAFT`, each with a loaded opening balance matching its seeded February closing. The unit types **Tiền thu** and **Tiền chi**; both move the closing balance |

**Gate 1 closed on CI, native amd64**; table in `founder docs/ROADMAP.md`. Two
things were carried rather than rounded up: Stratum C has **no fixtures**, and
B2 is 10/14.

**Live debts, none recorded elsewhere.** The main bundle is **1,537 kB gzip** on
first load, up from 1,415 when the designer landed — round 8's −47 % was `dist`
size, and those chunks were lazy ones a Vietnamese user never fetched. **Measure
it properly before optimising it**; the laptop number is not a gate number.
Cold load + calc at pilot size is **221 ms** on a dev M4 against D28's 2–3 s
trigger. (Univer's console noise moved to `packages/calc-engine/AGENTS.md`.)

**Three properties worth more than the rounds that produced them.** No token
claim is ever consulted for tenant, entity or role — they come from `app_user`.
A consolidated figure is pinned by each child's **own snapshot watermark**, not
just its submission id: facts are INSERT-only, so a later correction at the same
coordinate would win `ordinal = 1`. And `BindingService` has no way to move
`authored_document_file_id` without publishing, which is why a rejected publish
cannot destroy the author's saved draft — a structural property, not luck.

**Look for absences, not just defects.** Before phase B, four schema features
had no caller at all — nothing issued a submission, only the seed wrote
`due_at`, `working_calendar` had zero readers, and `workflow_route` was never
opened. No test could fail for any of them and nothing in the code pointed at
them; a grep for the table name was the only way to see it. B1–B3 gave three of
them a reader, and D62 says why the fourth still has none. **When a round ends,
ask which tables the schema promises and the code has never touched.**

**Round D merged ahead of CI** (`7bcced1`) — its push was blocked, so the
delivery test is the agent's claim, not a measurement. Read CI, then close it.

**The demo form's payments row is in the wrong place.** `B19` sits below the
closing balance and below the reconciliation row, because the brief forbade
moving the carry-forward and hierarchy probes at B10/B13/B15/B16. A cash-flow
statement that prints an outflow after its closing balance reads as wrong to a
finance eye. Moving it shifts every cell reference below it, so it is a round.

**Named debts, none blocking.** The period picker lists only periods created
through `POST /issuances`, so the seeded January and February submissions are
invisible to the board; in production the readings converge, but a demo wanting
January will not find it. From the designer: a publish issue whose cell is
*absent* from the sheet has nothing to tint · publishing clears the grid
selection, because new `markedCells` remount it · the add-band button gives no
reason for being disabled until a cell is selected. The PDF's provenance block
still mixes `đơn vị` and `kỳ` with `submission_id` and `approval_timestamp`, and
prints an empty figure blank where `—` would say which kind of empty. **O26** is
with the client: may the parent force an approved submission onto v2.

## How we work

**Stopping on a rule conflict is correct, and it is what we want.** An agent
refused a brief that asked for a SIL OFL font, answered a wrong partition claim
with the migration that disproved it, and halted on a grants rule that could not
be followed. Every time, the brief was the defect. So: check the repo rather
than trust the brief, and stop and say so — you will not be marked down for it.
(How briefs get written, and the orchestrator's own scars, live in `CLAUDE.md`.)

## Lessons — each of these cost real time

**A test that verifies the pieces is not a test of the assembly.** Round 11
shipped 27 green tests and an application that answered only `/healthz` — every
test built its subject by hand, so nothing ever ran the DI container and
nothing noticed the routes were never mounted. `apps/api/test/app.boot.test.ts`
boots the real module graph and asks the router what it mapped. (Why the API's
constructors name their tokens is in `apps/api/AGENTS.md`, which owns it.)

**Code can be right while the sentence beside it lies.** Round 13 retargeted a
demo binding from `CHILDREN`/-1 to `SELF`/0 and left the row label reading "đơn
vị con", so the form presented a unit's own figure as one consolidated from
subsidiaries — no test could fail, and a finance reader cannot catch it. **When
a binding's scope changes, the label is part of the change.** And when a fixture
"points at nothing", seed the missing data: retargeting it at data that already
exists deletes the coverage that made it worth having.

**A comparison run on a broken input measures the input.** Round 25's spike saw
LibreOffice produce `###` and truncated labels; the cause was our own xlsx
carrying `!cols: undefined`, and `###` is what a spreadsheet shows when a number
does not fit. **When a comparison makes one side look terrible, check the input
first.** The defect had shipped since round 21, where fixtures read cell
*values* and could not see it — a spike scoped to one thing finds live defects
in another.

**A guard names one shape; the content moves to another.** Eight times now — a
diacritics leak check against a name with none, a licence blocklist against a
package declaring no licence, an allowlist walking `node_modules` while pnpm's
store hid 200 of 253 packages, a string lint reading JSX while the strings sat
in an object literal, an empty stratum printing `pass=0 mismatch=0`, and a
delivery line reading as proof of HTTP authoring when the harness had supplied
the file id. The newest is the sharpest: the designer shipped three i18n keys
used in six places and defined nowhere, rendering as `templates.allComponents`
on screen — the string lint only asks that a visible string go through `t()`,
and the round's i18n test walked a hand-copied list of issue codes. Only
opening the app found it. (The rule that came out of it is now in `/AGENTS.md`.)
When adding a guard, ask what shape the same mistake takes next.

**A break that changes nothing may be an inert break, not a strong fixture.**
Controlling the Tết deadline fixture, dropping `is_working_day = TRUE` left it
green — and the naive reading is "the fixture cannot see this". It was the
*break* that was inert: the seed nulls office hours on non-working days, so the
next predicate still filtered them. Giving every calendar day nine hours reddened
it instantly. **When a deliberate break produces no red, suspect the break
first**, and only then the fixture.

**Measure before you conclude — and when the measurement contradicts the code,
measure the instrument.** Twenty-odd near-miss findings so far, every one the
reviewer's environment rather than the code: `$?` after a pipeline reads the
last command in the pipe · the DOM read straight after `.click()` predates
React's re-render · a `ResizeObserver` that never fired was the hidden browser
pane, which does not run the steps that deliver resize callbacks · a stale
database, port, volume or leftover from an earlier test in the same file · an
engine session never `dispose`d, returning the first workbook's values for the
second · an API measured twice after a `pkill` whose pattern never matched, so
the old process still held the port · a browser reading the development
fallback identity and not the user I had logged in as · `vite dev` login always
failing because StrictMode runs the PKCE exchange twice and the second run finds
the verifier cleared. **A control costs one tool call and is the difference
between a finding and a libel**: reproduce clean, run one, check the artefact on
disk holds what you just wrote, and confirm the process you are measuring is the
one you just started. Twice the reproduction paid on its own — it exercised the
pg-boss upgrade in anger, and disproved a guess about the PDF font.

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

**O12 is Brian's, and he owes it.** PTSC use VNPT or MobiFone; unknown is how
their API takes bytes to sign — token or remote, organisation or personal
certificate, one signer or several. It stopped being *"which PDF standard"* once
we saw that came from our own assumption: the scope says the leader **approves
and signs**, not that a PDF is signed. Signing moves onto `derivation_snapshot`
plus the approved facts, so **D20 no longer waits on it**. The hash chain is
tamper evidence, never legal non-repudiation.

None of the rest block the current phase. Ask when there is a channel:
**O23** what the `*0.6` consolidation coefficient is · **O24** whether the
duplicated consolidation row really takes the other project's figure (almost
certainly a copy-paste defect, and the strongest business evidence we have) ·
**O25** the daily cash-balance source file · **O26** may the parent force a v2
on an already-approved unit submission — A1 left it open deliberately · plus the
escalated infrastructure set O3b/O13/O15/O16/O17. (**O27**, the noun for a
submission, is settled: **"hồ sơ"**, with the vocabulary in `apps/web/AGENTS.md`.)

**O28** what `AVG` divides by when child facts are missing: the facts present
(10 and 20 → 15), suiting sparse flow indicators, or the calendar range, suiting
average-balance ones — which then needs a further answer on zero versus
carry-forward versus invalid. Nothing seeded uses `AVG`, so nothing changes yet.

**O30 — must a unit type into an adjustment cell every period?** An owning
`ADJUSTMENT` binding whose cell is empty makes approval refuse
(`VALUE_INVALID`), so a unit with no adjustment this month cannot be approved
until someone types one. "Empty means no component" reads better — but
`fact_value` is INSERT-only, so blanking a cell would **not** retract a prior
adjustment: the old row stays live. Retraction needs an explicit row with a
reason (D52). Design it; do not patch it under demo pressure.

**O29 is answered — D62.** Authorisation comes from the entity, not from
`workflow_route.role_code`; the route supplies `sla_hours` and `is_final` only,
and `role_code` stays in the schema with no reader until a real multi-step chain
exists. Reopening it needs `kind` on the route, which is a migration and Ask
first. What is still with the client is whether a unit approves internally
before the parent — that answer is what would reopen it.
