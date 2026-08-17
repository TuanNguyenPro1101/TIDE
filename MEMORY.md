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

## Where we are — 2026-08-15

**Pre-week 1 and 2 done. Gate 1 and Gate 2 both closed.** Seven workspace
packages. What exists:

| Layer | State |
|---|---|
| `packages/db` | 46 tables, migrations `0001`–`0022`, 76 tests against real PostgreSQL. Seed rebuilds a demo from a clean database with fixed ids, and every submission it writes carries its own issuance event — without that, a period exists but was never issued, and the pickers correctly refuse to list it |
| `packages/shared` | The API contract, Zod-first: state machine, request/response schemas, money and error shapes, the D52 reason predicate both sides call |
| `packages/calc-engine` | `ICalcEngine` over Univer OSS. Reads formulas with the engine's own lexer. 114 fixtures, 110 pass / 0 mismatch |
| `packages/grid` | Univer UI behind a TIDE-shaped prop API (D47). No Univer type in any exported signature. A **pull reader** and an **`onRecalculated` signal** driven by Univer's own completion event, so the SPA never inspects values the engine has not finished producing. Its Playwright browser suite runs in CI as *Gate 1 fixture and browser parity* — the only place a guard touches the real engine |
| `apps/api` | 233 tests. The whole submission lifecycle, consolidation, time roll-up, event history, **xlsx and PDF export** through pg-boss 12 into MinIO. Templates publish over HTTP, version, and expand **bands**. A period is **issued** to a hierarchy version with `due_at` counted over `working_calendar`; a **progress** query answers per period; **cell history** returns every component and every superseded row. Reads and writes are scoped by entity, `PARENT_APPROVER` reads the tenant (D62), and the detail response now scopes **`canEditCells` and `legalNextStates` to the caller** so the screen stops offering work the server will refuse. **A liquidity report** answers per unit over six periods from approved facts only — not a template, because `entity_scope` has no per-child value. **`GET /administration`** returns entities, the versioned hierarchy with ownership and consolidation method, users and roles, periods and the working calendar — read-only, `PARENT_APPROVER` only |
| `apps/web` | 96 tests, green on Node 22.18.0 and 26. Vietnamese only. PKCE login — one exchange under StrictMode, storage cleared only after it settles, SSO reused on reload with a real RP logout — token in memory, runtime `/config.json` from its own origin (D54), served by the dev server too, on port 8080 because that is the only redirect origin the seeded realm accepts. **Numbers are typed in Vietnamese**: parsed on the grid's own locale and refused by name when unreadable, never coerced. **A source bar** over the grid shows the formula, or what the cell is bound to when it has none, with the whole sentence on hover. **The designer** lists templates, opens a draft in the grid, binds from the catalogue, builds bands, publishes with validator errors tinted on the cells. **The board** picks an issued period and shows state, deadline, working days remaining and the consolidated row separately. **The provenance panel** opens from the grid's selection and shows what a figure is made of |
| delivery | k3d → registry → Helm → ingress, rerun by CI every push, and the only check that has ever caught anything. Beyond the API, export and SPA proofs: a template publishes and an invalid one writes nothing · an author's publish with no supplied file id round-trips through the object store · a v2 publishes while a RETIRED v1 still reads · a draft document saves and reloads · a period issues and its board answers · the wrong entity gets 403 and the right one 201 · **a non-computing approval answers 422 naming a cell** · cell history returns two components · dev headers are refused |
| demo | **`./tools/demo-up.sh`** — one command from a clean machine to a working demonstration, on compose, needing no host Node; it waits on real readiness, resets inside the API image, proves the URL it prints is served by the stack it started, and ends by printing that URL, four logins and the period. `./tools/demo-down.sh` reverses it. Idempotent: a second run leaves the same `2026-03` contract — **ten** submissions over **two** templates, each four `UNIT` plus one `CONSOLIDATED`, all `DRAFT`. `pnpm demo:reset` stays as the developer path. `CASHFLOW_DEMO` is six months wide over the three IAS 7 activities and ends in a funding need against a cash buffer; `DEBT_PLAN` reads the closing balance, buffer and funding need it writes at approval, and is **empty until that approval** — which is the demonstration |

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

**The intermittent PDF failure was never in the product.** A `pnpm dev` API from
the `numeric-entry` round had been running on this Mac since 12 August, holding
a connection to the demo database on 5432 as a **second pg-boss worker**. It
raced the container for export jobs, failed them because its worktree had been
deleted underneath it, wrote `GENERATION_FAILED` on the row, and logged to a
terminal nobody was reading — which is why three sessions found a failed export
with no log line. `pg_stat_activity` showed two `pgboss` client addresses, one
of them the Docker host gateway; `lsof` named the process. Killed it and six
exports in a row succeeded, with six `export_completed` lines in the container
log. **The rule is now in `AGENTS.md`; what stays here is the shape of the
mistake — I read the product's code three times before I looked at my own
machine's process list.**

**A green suite is not evidence that a human can use the thing.** Four CI jobs
green and both export formats proven through the ingress — and the founder could
not type a number: `Number("1.000")` is `1`, `Number("1.000.000")` is `NaN`.
Nothing in CI presses a key; browser parity only compares formula results.
**A guard that never presses a key cannot see the product's core interaction**,
and the Playwright toolchain is already here for calc-engine.

**The aggregate is the leak.** J6's report scoped its rows to the actor and left
the totals row summing the whole tenant, so a unit read the group's funding need
and could subtract its own to get its neighbour's — 889,002,023 out of
1,477,006,068. Both authorisation proofs missed it because each picked a unit
with **no** approved data: the total was null for the wrong reason. The rule is
now in `AGENTS.md`; what stays here is how it was found — by approving a *second*
unit on the running demo and asking again. **Two subjects with different figures
is the smallest fixture that can see a leak; one subject can only see a crash.**

**A UI fixture must assert what the user sees, not a proxy for it.** Round G's
wheel fixture asserted a parent `onWheel` was never called — which stopping
propagation satisfies while the browser scrolls the ancestor anyway. The
replacement asserts the panel's `scrollTop` is unchanged **and** the canvas
pixels changed. **A spy that was not called is not a panel that did not move.**

**A start-up script does not exist until its success path has been walked.**
`demo-up.sh` shipped with a tested failure path and a success path nobody had
run — a held port meant the smoke test never went. **Seven** defects sat on it,
including a URL identity gap: every probe hit `127.0.0.1:8080` while the script
printed `localhost:8080`, a different address on macOS, so a stale server
answered the printed URL while every check passed. **A status code cannot tell
two servers apart; the body can.**

**The UAT execution record in `founder docs/UAT.md` is filled.** The PDF has now
been opened by eye several times and reads correctly — real month headers, the
activity headings, the approver name, the currency in all six columns and the
negative sign after the currency code. What is still not walked is the
four-account browser scope. Do not let it inherit a PASS from a delivery proof.

**`UAT.md` went stale behind five rounds** — relative month labels, no period
filter, no approval dialog, no administration screen — while the founder was
still testing from it. The rule is now in `CLAUDE.md`.

**Live debts.** The six-month form needs **horizontal scrolling** — the grid host is 737px at 1440×900 while column A plus six months want ~1307px; the founder accepted scrolling rather than a layout round. `DEBT_CLOSING`'s own six-period write is guarded, but `debt-drawdown` is not. The Node 26 storage shim in `auth.test.tsx` is proven live by cases that round-trip the PKCE verifier; its `Object.entries` enumerability was checked by reading, never by a probe — two attempts to inject a token-leak control were refused as credential changes. Univer emits its canvas with `tabindex="1"`, and a positive tabindex is traversed before every `0`, so the grid takes focus ahead of reading order; fixing it changes behaviour inside the grid boundary and was deferred to its own round. **O26** may the parent force an approved submission onto v2 — note the state machine already carries `APPROVED → DRAFT` as `NEW_VERSION`, so the mechanism exists and only the policy is open · **O33** are Univer's negative-width console warnings acceptable in a demonstration · **O34** does approval happen in TIDE or in an external e-office system — if the latter, what does `APPROVED` mean here and where does R6 immutability live?

**D28's five fallbacks were built in D1 and the slope was measured — O35 is answered in the only direction a laptop can answer it.** `PROCESSING` exists (migration `0022`, widening the state CHECK the way `0015` did), recalc runs through the pg-boss boundary, load-shed defaults to 2 concurrent, the hard timeout defaults to the pre-committed 3,000 ms, and submit is idempotent by using the client token as `submission_event.event_id` — no extra column. Submit latency by form size, measured in the API image on Node 22.18.0, arm64: **101 bindings 761 ms · 300 → 1,575 ms · 600 → 4,373 ms · 1,000 → 11,589 ms.** The 3 s budget breaks between 300 and 600. Cost per binding rises across the range (7.6 → 11.6 ms), so **do not extrapolate linearly** — four points cannot fix the exponent, and the earlier "R² 0.941, approximately linear" claim was refuted. M4 is faster than the target VM, so these are optimistic.

**What the benchmark still cannot say, and it is the next measurement's job.** `tools/submit-benchmark.mjs` assigns `cells: bindings, cellsPerBinding: 1` over a single column of bound cells with **no formulas and no labels**. So it measures binding resolution and fact writes, not workbook recalculation — and the pre-committed threshold in §5b is written in **cells** (5,000 and 20,000), which this cannot be compared against. The axis correction was met nominally. That is the brief's weakness, not the round's.

**`GET /administration` is fixed on the wire, not in the query.** 57,606 bytes and 365 calendar rows before UX2, **20,666 and 31** after, defaulting to the issued period's month with a `?month=` filter that answers 400 on junk. The filter runs in the service over the full result because `apps/api/src/data/` was out of scope; the query still reads the year.

**A guard in the right place beats the guard that was ordered.** J1's brief asked
for a fixture counting six distinct `period_id`s. What J2 built instead — the
debt form reading all six closing balances the cash form wrote — catches the same
collapse *and* proves why the chain exists. It also closed J1's gap without
anyone noticing, which is the tell: **when a round's fixture is stronger than the
brief's, the brief was aiming at the mechanism instead of the promise.** Ask what
a user would lose, not which column would move.

**CI can go red on wall-clock while every committed threshold holds** — and
recognising that shape is not the same as proving it. Twice now: twelve commit
cases outgrew vitest's 5s default (13.9s locally, 71.5s on the runner), and the
Gate 2.5 carry test sat at 59,597 ms against a 60,000 ms limit until any change
tipped it. The second time I blamed my own commit from one timing run per side
on a busy laptop, published that in a commit message, and had to correct it.
**Separate the clock from the thresholds, then measure before and after on the
same machine** — raising a default sized for a smaller product is allowed;
loosening a number someone committed to is not; and asserting which one you are
doing without a measurement is how a wrong diagnosis gets written down.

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
command in the pipe · a shell chain ending in `tail` reported exit 0 while the
script inside it had failed · the DOM read straight after `.click()` predates
React's re-render · an undisposed engine session returned the first workbook's
values for the second · a `pkill` whose pattern never matched, so the old process
still held the port · a suite reported as failing when the database was simply
not running. **A control costs one tool call and is the difference between a
finding and a libel**: reproduce clean, run one, and confirm the thing you are
measuring is the thing you just started.

**Test data that cannot be told apart proves nothing.** A tenant-isolation
fixture seeded the foreign tenant `USD / "United States dollar"`, byte-identical
to the demo tenant's row, so dropping the tenant predicate from the currency
query left it **green**. A fixture keyed by formula string matched the wrong
case — key on id or order. **Ask of every decoy: is it distinguishable from what
the system legitimately holds?**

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

**O23, O24 and O25 were downgraded by the founder on 2026-08-16, and the reason
matters more than the answers.** If PTSC choose us, the templates get configured
**with him, together**, rather than reverse-engineered from the workbooks he
supplied. That removes the premise under all three: the `*0.6` coefficient, the
suspected copy-paste on the duplicated consolidation row, and the daily
cash-balance file were all questions about *reconstructing someone else's
spreadsheet correctly*. They stay recorded — O24 is still the strongest business
evidence in the survey if anyone ever wants it — but none of them is a question
to spend a client channel on. **Do not treat corpus fidelity as a requirement
again without checking this decision first.**

The rest still block nothing this phase. Ask when there is a channel:
**O26** may the parent force a v2 on an already-approved unit submission — A1
left it open deliberately, and note the state machine *already* carries
`APPROVED → DRAFT` as `NEW_VERSION`, so the mechanism exists and what is open is
the **policy** · plus the escalated infrastructure set O3b/O13/O15/O16/O17.
(**O27**, the noun for a submission, is settled: **"hồ sơ"**, with the
vocabulary in `apps/web/AGENTS.md`.)

**O28** what `AVG` divides by when child facts are missing: the facts present
(10 and 20 → 15), suiting sparse flow indicators, or the calendar range, suiting
average-balance ones — which then needs a further answer on zero versus
carry-forward versus invalid. Nothing seeded uses `AVG`, so nothing changes yet.

**O30 is answered — the founder decided it on 2026-08-14.** An empty owning cell
means *no component this period*: approval proceeds and writes no fact. J4 did
this for `INPUT`, J6 extends it to `ADJUSTMENT`. Three limits hold in both
cases and each has a fixture: only `null` qualifies, `DERIVED` still refuses,
and — because `fact_value` is INSERT-only — **a blank does not retract**, so an
earlier live value at that coordinate survives and retraction needs an explicit
zero with a reason (D52). **It was never blocking capability 11** — I claimed in
the J6 brief that a consolidated approval waited on it, and
`factsFromCalculation` returns `[]` for `CONSOLIDATED` before that loop, on
`main` as well. The agent hit the contradiction, reported it and did not
manufacture a red. What O30 does unblock is a *unit* approving a form whose
adjustment cell is untouched, which is the wall the founder hit in UAT.

**O29 is answered in D62** and the reasoning lives there. What remains open is
the client's: whether a unit approves internally before the parent. That answer
is the only thing that would reopen it, and reopening needs `kind` on the route
— a migration, and Ask first.
