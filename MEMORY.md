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

## Where we are — 2026-08-12

**Pre-week 1 and 2 done. Gate 1 and Gate 2 both closed.** Seven workspace
packages. What exists:

| Layer | State |
|---|---|
| `packages/db` | 39 tables, migrations `0001`–`0020`, 69 tests against real PostgreSQL. Seed rebuilds a demo from a clean database with fixed ids |
| `packages/shared` | The API contract, Zod-first: state machine, request/response schemas, money and error shapes, the D52 reason predicate both sides call |
| `packages/calc-engine` | `ICalcEngine` over Univer OSS. Reads formulas with the engine's own lexer. 114 fixtures, 110 pass / 0 mismatch |
| `packages/grid` | Univer UI behind a TIDE-shaped prop API (D47). No Univer type in any exported signature |
| `apps/api` | 186 tests. The whole submission lifecycle, consolidation, time roll-up, event history, **xlsx and PDF export** through pg-boss 12 into MinIO. Templates publish over HTTP, version, and expand **bands**. A period is **issued** to a hierarchy version with `due_at` counted over `working_calendar`; a **progress** query answers per period; **cell history** returns every component and every superseded row. Reads and writes are scoped by entity, `PARENT_APPROVER` reads the tenant (D62) |
| `apps/web` | 61 tests. Vietnamese only. PKCE login — one exchange under StrictMode, storage cleared only after it settles, SSO reused on reload with a real RP logout — token in memory, runtime `/config.json` from its own origin (D54), served by the dev server too, on port 8080 because that is the only redirect origin the seeded realm accepts. **Numbers are typed in Vietnamese**: parsed on the grid's own locale and refused by name when unreadable, never coerced. **A source bar** over the grid shows the formula, or what the cell is bound to when it has none, with the whole sentence on hover. **The designer** lists templates, opens a draft in the grid, binds from the catalogue, builds bands, publishes with validator errors tinted on the cells. **The board** picks an issued period and shows state, deadline, working days remaining and the consolidated row separately. **The provenance panel** opens from the grid's selection and shows what a figure is made of |
| delivery | k3d → registry → Helm → ingress, rerun by CI every push, and the only check that has ever caught anything. Beyond the API, export and SPA proofs: a template publishes and an invalid one writes nothing · an author's publish with no supplied file id round-trips through the object store · a v2 publishes while a RETIRED v1 still reads · a draft document saves and reloads · a period issues and its board answers · the wrong entity gets 403 and the right one 201 · **a non-computing approval answers 422 naming a cell** · cell history returns two components · dev headers are refused |
| demo | **`./tools/demo-up.sh`** — one command from a clean machine to a working demonstration, on compose, needing no host Node; it waits on real readiness, resets inside the API image, proves the URL it prints is served by the stack it started, and ends by printing that URL, four logins and the period. `./tools/demo-down.sh` reverses it. Idempotent: a second run leaves the same `2026-03` contract — four `UNIT` plus one `CONSOLIDATED`, all `DRAFT`, each with an opening balance matching its seeded February closing. `pnpm demo:reset` stays as the developer path. The unit types **Tiền thu** and **Tiền chi**; both move the closing balance |

**Three structural properties, not luck.** No token claim is consulted for
tenant, entity or role — they come from `app_user`. A consolidated figure is
pinned by each child's **own snapshot watermark**, not just its submission id;
facts are INSERT-only, so a later correction at the same coordinate would
otherwise win `ordinal = 1`. And `BindingService` cannot move
`authored_document_file_id` without publishing, so a rejected publish cannot
destroy the author's saved draft.

**Look for absences, not just defects.** Twice the gap was a thing with no
caller, invisible to every test: four schema features nobody called before phase
B, and a demo form with one writable cell while `cashPayments` was bound to
nothing, so the product's promise had nowhere to be typed. **Ask at the end of a
round what the schema promises that no code has touched, and which cell a user
is supposed to fill.**

**Put the measurement where the phenomenon happens.** Round F's D5 proof ran on
a submission whose previous period holds one injected fact, so it could not have
told a working component sum from a query returning the first row it found. The
API fixture built its own March submission and stayed green; only the cluster
saw it. **A fixture in the wrong place is not a weak fixture, it is no fixture**
— ask which row the assertion will actually read before writing the value.

**A green suite is not evidence that a human can use the thing.** Four CI jobs
green, the delivery test proving approval and both export formats through the
ingress — and the founder could not enter a number correctly. `Number("1.000")`
is `1`, so a Vietnamese-grouped figure is silently stored a thousand times too
small, and `Number("1.000.000")` is `NaN`, so the cell becomes text and the
derived row answers `#VALUE!`. Nothing in CI types a key: browser parity runs
Chromium only to compare formula results. **A guard that never presses a key
cannot see the product's core interaction.** The Playwright and Vitest Browser
Mode toolchain is already in the repo for calc-engine — there is no dependency
excuse for not driving the grid.

**A UI fixture must assert what the user sees, not a proxy for it.** Round G
reported the grid's wheel fixed; its fixture asserted a parent React `onWheel`
was never called, which stopping propagation satisfies while the browser goes on
scrolling the ancestor — the founder hit it immediately. The replacement asserts
both halves: the outer panel's `scrollTop` is unchanged **and** the canvas pixels
changed, so a fix that cancels the event and freezes the sheet fails too.
**A spy that was not called is not a panel that did not move.**

**A start-up script does not exist until its success path has been walked.**
Round I delivered `demo-up.sh` with a tested failure path and a success path
nobody had run — the founder's stack held a port, so the smoke test never went.
There were **seven** defects on that path. Four were structural and each was
invisible to any unit test: a healthcheck on the wrong port, the same check with
shell quoting so broken it could not pass anywhere, a wait on `ps -q` that
cannot see a one-shot job because it has already exited, and a URL identity gap
— every probe ran against `127.0.0.1:8080` while the script printed
`localhost:8080`, which on macOS is a different address, so a stale dev server
on `[::1]:8080` answered the printed URL while every check passed. **A status
code cannot tell two servers apart; the body can.** Type the command on a clean
machine, and prove the URL you hand the operator is served by what you started.

**Live debts.** Period picker lists only `POST /issuances` periods (seeded January/February are invisible; reset deliberately issues March). Seeded indicator and component names are **English**, so the source bar reads "Opening cash balance · opening-balance" to a Vietnamese reader — seed data, and the description builder already prefers a registered name over a key. `apps/web/test/auth.test.tsx` passes on Node 22.18.0 and fails on 26 with `window.sessionStorage` undefined — a suite that is red for anyone on a newer Node teaches people to ignore red. **O26** may the parent force an approved submission onto v2 · **O30** must a unit type into an adjustment cell every period · **O31** which identity replaces the actor UUID (needs a display name on `app_user`, which has none) · **O33** are Univer's negative-width console warnings acceptable in a demonstration · **O34** does approval happen in TIDE or in an external e-office system — if the latter, what does `APPROVED` mean here and where does R6 immutability live?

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

**A comparison run on a broken input measures the input.** A spike saw
LibreOffice produce `###` and truncated labels; the cause was our own xlsx
carrying `!cols: undefined`. **When a comparison makes one side look terrible,
check the input first** — and note that a spike scoped to one thing finds live
defects in another: fixtures reading cell *values* had missed this for rounds.

**A guard names one shape; the content moves to another.** Eight times now — a
diacritics check against a name with none, a licence blocklist against a package
declaring no licence, an allowlist walking `node_modules` while pnpm's store hid
200 of 253 packages, a string lint reading JSX while the strings sat in an object
literal, an empty stratum printing `pass=0 mismatch=0`, a delivery line reading
as proof of HTTP authoring when the harness had supplied the file id. The
sharpest: three i18n keys used in six places and defined nowhere, rendering as
`templates.allComponents` on screen — the lint only asks that a visible string
go through `t()`. Only opening the app found it. **When adding a guard, ask what
shape the same mistake takes next.**

**A break that changes nothing may be an inert break, not a strong fixture.**
Controlling the Tết deadline fixture, dropping `is_working_day = TRUE` left it
green — and the naive reading is "the fixture cannot see this". It was the
*break* that was inert: the seed nulls office hours on non-working days, so the
next predicate still filtered them. Giving every calendar day nine hours reddened
it instantly. **When a deliberate break produces no red, suspect the break
first**, and only then the fixture.

**Measure before you conclude — and when the measurement contradicts the code,
measure the instrument.** Twenty-odd near-miss findings so far, every one the
reviewer's environment rather than the code: `$?` after a pipeline reads the last
command in the pipe · the DOM read straight after `.click()` predates React's
re-render · an engine session never `dispose`d returned the first workbook's
values for the second · an API measured twice after a `pkill` whose pattern never
matched, so the old process still held the port · a browser probe that read a
`state` the app had already regenerated between the read and the navigation.
**A control costs one tool call and is the difference between a finding and a
libel**: reproduce clean, run one, check the artefact on disk holds what you just
wrote, and confirm the process you are measuring is the one you just started.
And check the probe can tell the two answers apart before trusting it — a
synthetic PKCE callback could not distinguish the fixed code from the broken one,
while the round's own fixture could.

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
