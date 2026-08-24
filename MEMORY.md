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

## Where we are — 2026-08-20

**Pre-week 1 and 2 done. Gate 1 and Gate 2 both closed.** Seven workspace
packages.

**CI last ran red, on `e14ad22`, and has not run since.** The `Kubernetes
delivery path` job failed all three queued-submit legs; **S4 (`7f3687a`) is the
fix and no CI run has seen it** — the push is Brian's, and reading CI after it
is what closes this round. Locally S4 has three full delivery passes (the
agent's two and mine). The last green CI was `cba7d5f`, with the slowest
period-chain case at 46,553 ms against its 180,000 ms limit.

Rounds since: **G2**, **UX4**, **D3** (2026-08-18); then the security and
stability chain from Codex's adversarial audit — **S1** (`9bdd079`: a unit could
export a neighbour's workbook; template authoring and period issuance had no
role gate), **S2** (`4168909`: the API ran as the schema owner, so every
`REVOKE` was decorative), **S3** (`e14ad22`: the reconciler told a unit its
valid handoff was lost), **S4** (`7f3687a`: a claim that finished after its
caller stopped waiting never reached the queue).

What exists:

| Layer | State |
|---|---|
| `packages/db` | 46 tables, migrations `0001`–`0023`, 76 tests against real PostgreSQL. Seed rebuilds a demo from a clean database with fixed ids, and every submission it writes carries its own issuance event — without that, a period exists but was never issued, and the pickers correctly refuse to list it |
| `packages/shared` | The API contract, Zod-first: state machine, request/response schemas, money and error shapes, the D52 reason predicate both sides call |
| `packages/calc-engine` | `ICalcEngine` over Univer OSS. Reads formulas with the engine's own lexer. 114 fixtures, 110 pass / 0 mismatch |
| `packages/grid` | Univer UI behind a TIDE-shaped prop API (D47). No Univer type in any exported signature. A **pull reader** and an **`onRecalculated` signal** driven by Univer's own completion event, so the SPA never inspects values the engine has not finished producing. Its Playwright browser suite runs in CI as *Gate 1 fixture and browser parity* — the only place a guard touches the real engine |
| `apps/api` | 248 tests. The whole submission lifecycle, consolidation, time roll-up, event history, **xlsx and PDF export** through pg-boss 12 into MinIO. Templates publish over HTTP, version, and expand **bands**. A period is **issued** to a hierarchy version with `due_at` counted over `working_calendar`; a **progress** query answers per period; **cell history** returns every component and every superseded row. Reads and writes are scoped by entity, `PARENT_APPROVER` reads the tenant (D62), and the detail response now scopes **`canEditCells` and `legalNextStates` to the caller** so the screen stops offering work the server will refuse. **A liquidity report** answers per unit over six periods from approved facts only — not a template, because `entity_scope` has no per-child value. **`GET /administration`** returns entities, the versioned hierarchy with ownership and consolidation method, users and roles, periods and the working calendar — read-only, `PARENT_APPROVER` only. **`GET /api/me`** answers the caller's own identity from `app_user` joined to `entity` — never from a token claim (D62). **A submit reconciler** runs at queue start and every 60 s, returning any `PROCESSING` submission with no live pg-boss job to `DRAFT` with `WORKER_LOST` and the original submitter as actor |
| `apps/web` | 107 tests, green on Node 22.18.0 and 26. Vietnamese only. PKCE login — one exchange under StrictMode, storage cleared only after it settles, SSO reused on reload with a real RP logout — token in memory, runtime `/config.json` from its own origin (D54), served by the dev server too, on port 8080 because that is the only redirect origin the seeded realm accepts. **Numbers are typed in Vietnamese**: parsed on the grid's own locale and refused by name when unreadable, never coerced. **A source bar** over the grid shows the formula, or what the cell is bound to when it has none, with the whole sentence on hover. **The designer** lists templates, opens a draft in the grid, binds from the catalogue, builds bands, publishes with validator errors tinted on the cells. **The board** picks an issued period and shows state, deadline, working days remaining and the consolidated row separately. **The provenance panel** opens from the grid's selection and shows what a figure is made of. **The profile card** in the top-right names the signed-in user, their đơn vị and role, opens on hover *and* focus, closes on Escape, and holds the logout button — the avatar letter is derived from the name, which is what tells several signed-in windows apart |
| delivery | k3d → registry → Helm → ingress, rerun by CI every push, and the only check that has ever caught anything. Beyond the API, export and SPA proofs: a template publishes and an invalid one writes nothing · an author's publish with no supplied file id round-trips through the object store · a v2 publishes while a RETIRED v1 still reads · a draft document saves and reloads · a period issues and its board answers · the wrong entity gets 403 and the right one 201 · **a non-computing approval answers 422 naming a cell** · cell history returns two components · dev headers are refused |
| demo | **`./tools/demo-up.sh`** — one command from a clean machine to a working demonstration, on compose, needing no host Node; it waits on real readiness, resets inside the API image, proves the URL it prints is served by the stack it started, and ends by printing that URL, four logins and the period. `./tools/demo-down.sh` reverses it. Idempotent: a second run leaves the same contract — **twenty** submissions, all `DRAFT`, over **two** periods (`2026-03` plus a period derived from today by `tools/demo-period.sh`) and **two** templates, each four `UNIT` plus one `CONSOLIDATED`. When the derived period falls outside `working_calendar`, which ends `2026-12-31`, the preflight refuses and says to extend it with real 2027 dates. `pnpm demo:reset` stays as the developer path. `CASHFLOW_DEMO` is six months wide over the three IAS 7 activities and ends in a funding need against a cash buffer; `DEBT_PLAN` reads the closing balance, buffer and funding need it writes at approval, and is **empty until that approval** — which is the demonstration |

**D28's five fallbacks are real and, for the first time, proven outside a mock
(D1 + D2, 2026-08-17).** Submit claims a `PROCESSING` state, sheds above a
process-local ceiling of 2, stops waiting at 15,000 ms — which is **not** the
§5b budget and must never be confused with it again — and replays an
idempotency key instead of submitting twice. A deterministic failure inside the
queue returns the submission to `DRAFT` with its code on the event; a transient
one keeps pg-boss's retries. The delivery test forces the queue path with a
1 ms timeout and proves the one thing that matters: *the same minimum-cash
submit that answers 422 inline ends in `DRAFT` with `MIN_CASH_COMMENT_REQUIRED`
when it goes through the queue.* Before D2 it ended in `PROCESSING` for ever
and the unit was never told.

**And the same hole was open one level down — found 2026-08-18, fixed the same
day by D3.** The G2 diagnostics round reproduced the CI red locally and the capture
named it: the queued recalculation died on Postgres `57014`, *canceling
statement due to statement timeout*, through
`PostgresBindingRepository.resolveBindings` -> `BindingService.materialise` ->
`SubmissionCommitService.recalculateSubmission`. That is the pool's 30 s
`statement_timeout` (`packages/db/src/database.ts:38`). `57014` is not `55P03`,
so `isPostgresLockTimeout` does not match it
(`apps/api/src/data/submission.repository.ts:97`), and it is not a
`SubmissionCommitError`, so the worker rethrows rather than calling `recover()`
(`apps/api/src/submission/submit-queue.service.ts:152-165`). pg-boss retries
twice, gives up, and **nothing ever returns the submission from `PROCESSING` to
`DRAFT`** — no event, no failure code, and the unit cannot resubmit. D2 closed
this for *deterministic business* failures; it is wide open for *infrastructure*
ones, which is the class that actually happens at period close.

D3 closed it on 2026-08-18, following the shape that already existed in this
repo: `reconcilePendingExports`. `SubmissionSubmitQueueService` now reconciles
at start and every 60 s, recovering any `PROCESSING` submission with no live
pg-boss job to `DRAFT` with the new `WORKER_LOST` code, using the actor from the
event that wrote `PROCESSING` — never a system actor. A submission whose job is
still `created`/`retry`/`active` is left alone.

**Two things that round taught, and they generalise.**

`findPendingProcessing` is the reconciler's only sense organ, and it shipped
with both of its call sites stubbed — no line of that SQL had met a database.
**A query that silently returns nothing is indistinguishable from a system where
nothing is ever stranded**, so an inert reconciler passes every test. It now has
an integration test whose foreign tenant holds a stranded row of its own, so a
missing tenant predicate is visible.

**A background worker that only logs when it finds something cannot be proven by
its logs.** A clean start prints `submit_queue_started` and nothing else,
whether the timer is running or was never wired. The only proof is to strand one
on purpose: set a submission to `PROCESSING` with its event and no queue job,
then watch. Done against the running demo container — recovered in 11 seconds,
`PROCESSING -> DRAFT` with `failure_code = WORKER_LOST`, the original actor
preserved, and one `submit_reconciled_worker_lost` in the pod log.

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

**The UAT execution record in `founder docs/UAT.md` is filled.** The PDF has now
been opened by eye several times and reads correctly — real month headers, the
activity headings, the approver name, the currency in all six columns and the
negative sign after the currency code. **The four-account scope was walked on
2026-08-18** (`0f68da2`), in one tab signing in as each role in turn, because
four tabs in one browser profile cannot hold four Keycloak sessions. Both rows
are now in the execution record with their evidence.

**`UAT.md` went stale behind five rounds** while the founder tested from it. The rule is in `CLAUDE.md`.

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

**Capability 8's contradiction is settled (D64, 18/08/2026).** The 12-step
scenario sold "saved as version 2" on every return while the state machine
declares `RETURNED → SUBMITTED` as `SAME_VERSION`. The founder chose to correct
the sentence, not the code: a version number answers *which one was approved and
signed*, and a return has never left the preparer's hands. `APPROVED → DRAFT`
stays the only `NEW_VERSION`. Capability 8 remains PARTIAL — for the missing
digital signature, not for a missing v2.

## Technical debt

**One register, and it is `founder docs/UX-FINDINGS.md`** — the last section of
that file carries the current state: what G2, UX4 and D3 closed, with the
evidence for each closure, and what is still open. Do not start a second list
here; a rule that lives in two places gets fixed in one.

One item there is decided but deliberately not scheduled, and it is the only one
aimed at the day that matters. **A failed submit does not announce itself.** The
founder chose the shape on 2026-08-18: poll while `PROCESSING`, *and* show a
banner carrying the reason the moment the submission comes back to `DRAFT`, so
nobody has to open the history tab to learn why. Deferred because the data is
safe — D3 always returns the submission to `DRAFT` and it can be resubmitted —
and because the queued path is unreachable in the demo configuration. Not
deferrable forever, because that path runs when the inline 15 s budget is
exceeded or the concurrency ceiling sheds, which is period-close day.

## Lessons — each of these cost real time

**A fixture may model a database behaviour the database does not have.** D2's
unit test modelled a PostgreSQL `lock_timeout` as a conditional update matching
zero rows and asserted a clean 409. PostgreSQL raises **`55P03` and aborts the
transaction** — so the real answer was an unmapped 500, and the follow-up read
inside that transaction could not even run. Found by taking the round's own
real-PostgreSQL fixture and holding the row lock 400 ms instead of 50; the fix
needed a `SAVEPOINT`, not a `catch`. **When a guard asserts what the database
does under contention, make it hold a real lock past the real threshold** — the
mock will happily agree with whatever you imagined.

**A fixture that "points at nothing" wants the missing data seeded.** Retargeting it at data that already exists deletes the coverage that made it worth having.

**When a comparison makes one side look terrible, check the input first.** A spike blamed a converter for `###` and truncated labels; the cause was our own xlsx carrying `!cols: undefined`.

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

---

## From P9 — 2026-08-22

**The question left open above is answered by the sales scenario itself.** Bước 9
gives approval to the *unit* — *"Kế toán trưởng và Giám đốc **đơn vị** phê duyệt"* —
and the seeded route already matched. What was missing was Bước 8, the parent's
review-and-return, and P9 added exactly those two transitions and nothing else.

**A "FAILED at line N" line in the delivery test does not mean the run failed.**
The ERR trap fires on probes the script itself catches and retries, so a healthy
run prints it and carries on. The only reliable terminal signal is the last line:
`cleanup completed after failure (exit 1)` versus `completed and cleaned up`. A
round handed back NO-GO partly on this, and I read a passing run as a failure for
several minutes before checking whether the process was still alive.

**F21 did not reproduce in three full delivery runs on this laptop** — `main`,
`feature/p9` and the merge — with all three forced-queue legs passing every time.
It is a property of the CI runner, not of the code, and the register says so now.
Do not brief a round to "fix F21" from a local reproduction that will not happen.

**The delivery test only proves the legs it reaches.** F24 — a returned-and-
resubmitted submission showing no provenance at all — sat on `main` for weeks
because F21 killed the run two legs earlier on CI and nobody ran the whole thing
locally. When a gate has been red for one known reason, everything behind that
reason is unproven, not passing.

---

## From F21 → F27 — 2026-08-22

**F27 is the largest open item and it subsumes F21.** `resolveBindings` is
cancelled by the 30-second `statement_timeout` at roughly a thousand `fact_value`
rows in one tenant: 159 rows is ~2.4 s, 359 rows ~3.8 s, 1,159 rows times out.
Measured with noise spread across 4 entities × 12 months × 50 indicators that no
binding reads, and indicator count was ruled out as a confound (50 extra
indicators against the same 159 facts changed nothing). So the cost grows with
the tenant's **total** facts, not with the facts the query needs. It predates
F26 and F26 does not move it.

**Why it grows with total facts — measured 2026-08-23.** `fact_value` is
`PARTITION BY LIST (fiscal_year)`, and `candidates` joins it on six columns
without `fiscal_year`, so nothing prunes: the baseline plan probes **all five
partitions 381,570 times each** — 1,907,850 probes to return 112 rows — and
**four of the five return zero rows every time**. The schema was built for the
predicate that is missing: `period.fiscal_year` (`0002_master_data.sql:78`), a
composite FK `(period_id, fiscal_year)` (`0003_fact_store.sql:57`), and a
comment at `0002:82` saying why the column is duplicated. The break is
`period_scope` (`period-rollup.ts:24`), which declares six columns and drops
`fiscal_year` although both recursive branches already join `period`.
`period_id` is the PRIMARY KEY, so the added predicate is a semantic no-op.
Briefed as F27; founder authorised the danger zone on 2026-08-23.
**Pruning is a 5× cut on probe count and does not touch the 381,570 fan-out** —
the acceptance is the 1,159-row wall, not the probe count.

**The wall is the planner, not the fan-out — and I forbade the round that
would have found it.** At 1,159 tenant fact rows `resolveBindings` completes in
**42.982 ms** once the database has statistics, and **times out at 30,000 ms**
without them. Same query, same data, reproduced independently on 2026-08-23.
More than 700×. F21 declared the statistics hypothesis dead on a measurement at
**159** rows, where un-analysed happened to be faster; F25's brief said out loud
that this might invert at volume and would be a finding if it did — and then I
wrote into that same brief *"no `ANALYZE` goes into the seed or the bootstrap,
and this round must not propose one."* I wrote the warning and the prohibition
in one document. **A conclusion drawn at one volume is not a law; when a brief
names the condition under which it would flip, that condition is the next
measurement, not a footnote.** Where this bites is databases created and used
immediately — CI, the delivery test, `demo-up.sh`, and the window after a bulk
issuance before autovacuum catches up. Production at rest is analysed.

**F26 was reverted eight hours after I merged it, and my own acceptance metric
is why it passed.** It did exactly what its brief asked — coarse-branch probes
625,695 → 1 — by replacing index probes with `coarse_fact_rows AS MATERIALIZED`,
and cost **5.1× wall-clock** on the real paths: `submission.commit.integration`
219,470 ms against 25,441 ms, measured on one machine with that file the only
difference. It is what turned CI's `validate` red. I had written this exact trap
into this file the day before — *"a probe count rewards replacing index probes
with a full materialisation, which is exactly what F26 did"* — and concluded
*"that was fine here."* **Pair every count-based threshold with a wall-clock one
on a real test file, and run both sides yourself.** The revert kept every
fixture F26 wrote (voided-newest cases, the nine-case equality instrument and
its baseline); those were the round's real value and they verified F27 an hour
before the revert.

**CI went fully green on `031ec4e`, 2026-08-24 — the first green in the visible
history**, and the reason is not the one the prediction below expected. All four
jobs passed: `validate` 11m21s, `Kubernetes delivery path` 11m18s, `Gate 1`
6m27s, `images` 1m58s.

**F28 was never merged, so its prediction was not confirmed — it was overtaken.**
The entry below records F28 predicting "delivery goes green" via the bootstrap
analyse path. That round was rejected for making the suite 2.15x slower and
never shipped, and delivery went green anyway. **A prediction that comes true
without its mechanism is not a confirmation of the mechanism**, and treating it
as one would have credited a change that is not in the tree.

**Correction, same day: the red run died of `statement_timeout`, not of disk.**
I read the node warnings, saw 4x `ImageGCFailed`, 5x `FreeDiskSpaceFailed` and 8x
`Readiness probe failed`, and wrote that runner disk was what separated red from
green. I had not read the API pod's own log in the same file. It says:
`DRAFT → PROCESSING` at 11:02:08, the pg-boss job `tide-submit-recalc` **failed**
with `{"code": "57014"}` at retry 2, four `canceling statement due to statement
timeout` errors, then `PROCESSING → DRAFT` carrying `failure_code=WORKER_LOST`.
The test was waiting for `MIN_CASH_COMMENT_REQUIRED` and got `WORKER_LOST`, so it
polled out at 385s. **The proximate cause was `resolveBindings` exceeding
`statement_timeout` in the submit worker** — F29's pathology, not the runner's
disk. The disk pressure was real and concurrent, and I let a grep count stand in
for a diagnosis. A second model's audit caught it within the hour.

**That reframes F29 from a latency concern to a correctness one.** When the
recalculation exceeds `statement_timeout` the submission does not merely arrive
late — it lands in `DRAFT` with `WORKER_LOST`, which is a *different outcome* from
the business refusal the user should have seen. Slowness at this boundary changes
the answer, so the p95 budget is not the only thing F29 threatens.

**The green does not mean the slow endpoint is fixed — it is still in the log.**
Four `curl: (28) Operation timed out after 20002 milliseconds` remain, on
`GET /api/submissions/:id`: two before the failed-submit poll succeeded on
attempt 3, two before the valid submit poll succeeded on attempt 3. Both bursts
land straight after a `kubectl rollout restart`, **after** `/healthz` had already
answered 200 five consecutive times. The job passes because the loop allows 30
attempts and used 3. So the margin is in attempts, not in latency: the endpoint
that calls `resolveBindings` still exceeds 20 s on a cold pod at demo scale,
which is exactly F29's pathology arriving on the delivery path. **A gate that
retries past a twenty-second hang is green without being evidence** — the hang
should be made visible rather than absorbed, and that needs its own round.

**Margins, checked because colour is not enough.** The `AGENTS.md` scar about
Gate 2.5 sitting 0.7% from its limit is resolved: per test, 15,340/60,000 ·
30,788/120,000 · 31,790/120,000 · 10,081/60,000 · 48,339/180,000 — worst headroom
**73%**. `submission.commit.integration.test.ts` ran **44,749 ms** in CI, against
219,470 ms under F26 and 25,441 ms clean on the laptop, so the revert holds where
it matters. The API suite is 49 files / 570.98 s in CI against 339 s locally.

**CI confirmed the F26 revert, 2026-08-23.** On `284f2cc`: `validate`, `Gate 1`
and `images` all green, restored from the red at `5847662`. Only
`Kubernetes delivery path` stays red, and it is the old F21 leg — unchanged, not
a new break. Its log says `failed-submit poll request failed (curl=28)`, which is
a **timeout on the poll request itself**: `GET /submissions/:id` is exceeding the
20 s ceiling on the runner, on a bootstrap database that has never been analysed.
That is F28's case and F28's path 3 is that very bootstrap job, so F28 carries a
prediction — delivery goes green — which is written into the round and will be
read against CI. **A prediction recorded before the measurement is worth more
than the same claim made afterwards**, and this one is cheap to be wrong about.

**F28 failed, and one three-row table explains it.** Analysing the whole
catalogue after populate made `resolveBindings` **33× slower** at 1,159 facts —
2,438 ms and 381,570 probes, against 74 ms and 725 probes with a five-table
analyse. Bisected on one base in one session: of the eleven tables the query
touches, **only `entity_edge` flips it** (2,441 / 2,437 / 2,443 ms across three
runs; every other table stays at 72–75 ms). It is the hierarchy table, three
rows in the seed, joined three times by the recursive walk at
`binding.repository.ts:501,:518,:529`. Accurate statistics on it make the
planner mis-estimate the recursive CTE and explode the fact probes 526×.

Two things follow, and the second is the one that matters. **My 43 ms figure
from this morning was luck** — it depended on `entity_edge` being unanalysed,
and I built a whole brief on it. And **the product now carries a landmine**: a
DBA running a routine `ANALYZE` makes every form 33× slower, and nothing would
connect the two. PostgreSQL's own autovacuum will not trip it — an 18-row table
never reaches the default threshold of 50 changes — which is precisely why it
would sit unnoticed until a human ran maintenance.

So **"the wall is the planner, not the fan-out" was half right.** The planner
explains the 700× swing; the reason any plan choice *can* swing 700× is the
381,570 fan-out. Remove the fan-out and the sensitivity stops mattering. The
Ask-first architecture question F27 diagnosed is the real work, and no amount
of populate-time analysis substitutes for it.

**And the round did nothing wrong.** It followed the brief exactly, including my
instruction that a catalogue-wide analyse is acceptable and a hand-written table
list is not. That instruction is what produced the regression. It opened its
report with the failure and refused to call the round a pass.

**F29 Round 2 settled the attribution, and reframed the demo.** `ANALYZE
entity_edge` moves the `candidates` branch from *join all four scopes, then
probe facts* to *join `period_scope` × `request_methods`, then repeatedly join
`entity_scope` × `binding_period` × `fact_value`*: candidate `entity_scope`
loops **1 → 3,634**, fact probes **725 → 381,570**. Twelve committed plans,
three replicates × four states, fingerprints identical within a state and
different between states — I recomputed them with my own normalisation.

**The non-monotonic run is three different plans, not one plan behaving oddly**:
159 facts sits on the 381,570-probe side, 359 on a 69,195-probe middle plan,
1,159 on the 725-probe side. So **demo scale has always run the bad plan**; the
725-probe plan is an island at 1,159, not the general case, and 159 rows only
look tolerable because they are few. Any future claim that "the demo is fine"
has to survive that sentence.

**I broke a written rule four turns after reading the file it is written in.**
`CLAUDE.md:113` requires handoff documents in English, and the scar attached to
it is J13/J14 — a brief that went out in Vietnamese and contradicted the
convention it was quoting. On 2026-08-24 I wrote `UAT-E2E-CONSOLIDATED.md` in
Vietnamese and handed it to an agent. The founder caught it and said plainly that
I do not re-read `CLAUDE.md` often enough. He is right, and the evidence is that
I *cite* its rules constantly while not checking my own output against them.

**The fix is not another rule.** The rule existed and was specific. `AGENTS.md`
already says why prose fails: it does not survive five agents, and a check costs
no tokens and cannot be ignored. So the rule is now
`tools/brief-language-check.mjs`, wired into `validate`, keyed on a **ratio**
because English briefs legitimately quote Vietnamese UI strings. Measured across
41 handoff documents: the two Vietnamese ones scored **91.2%** and **84.0%**, the
highest English one **13.7%**. The threshold sits at 40%, in a 70-point gap.
Watched red on purpose, then restored.

**What I took from `mattpocock/skills`, which the founder asked me to read.** Its
README argues that heavyweight process frameworks "take away your control and
make bugs in the process hard to resolve", and names feedback loops as the answer
to quality. That is the same argument as the paragraph above, arrived at from the
other side: **my failure mode is not missing process, it is unenforced process.**
Every rule of mine that has held — the licence allowlist, the credential guard,
the migration symmetry check — held because it became a command. Every one that
has failed twice was prose. When a rule of mine breaks a second time, the fix is
to ask what command would have caught it, not to write the rule more firmly.

**D65 — the consolidation gate, decided by the founder 2026-08-24.** At pilot, a
consolidated submission may only be created and approved once **every** child
unit has submitted and approved. Today it cannot: PoC2 drove one to `APPROVED`
with nothing pinned. The reporting layer is already honest — it held at `1/4` and
`Chờ đủ đơn vị` — so no wrong figure ships; the defect is a **state that lies**.
At 3 units that is odd, at **18** it is an approved consolidation built on 3/18.
Where to block, and whether `refreshConsolidationInputs` should run automatically
when the last unit approves, are still **Ask first**.

**The refresh step is what pins, and it is easy to miss.**
`Làm mới dữ liệu hợp nhất` posts to `/submissions/:id/consolidation/refresh`
(`application.service.ts:123`). Approval alone pins nothing — the full e2e run
confirmed it on screen: before the refresh all three units read `Đã phê duyệt`
and none was pinned; after it, all three pinned at version 1. Any script that
demonstrates consolidation must include that click.

**A fixture that proves one property can quietly stop proving another.** I chose
1, 2 and 4 billion for the three units so every subset sums differently — and it
worked, `B35` read exactly `7.000.000.000`, which no dropped or doubled unit
could produce. But 2 and 4 billion also lifted `UNIT_B` and `UNIT_C` above the
minimum-cash buffer, so neither exercised the mandatory-explanation control and
both contributed 0 to the funding total. The round reported it and refused to
change inputs mid-run to force the control, which is right. **Ask of a fixture
not only what wrong answer it accepts, but what it used to prove and no longer
does.**

**S5 closed the credential hole, 2026-08-24.** Merged `5877504`. The chart no
longer carries the schema-owner URL at all, a Pod-template checksum makes an
upgrade actually roll the pods, and the delivery test now walks every API pod and
requires all **six** revoked operations to be refused. I verified it by running
the full delivery test myself: exit 0, `pods=1 variables=72 roles=tide_runtime;
all six forbidden operations refused`, `every old API pod UID has disappeared`,
and both watched-reds firing — the unexpected-name break going red with
`credential role tide can UPDATE fact_value`, which is the generic enumeration
and not a key-name check.

**Two boundaries that are stated, not closed.** Helm keeps every prior revision,
so `helm rollback` restores the vulnerable manifest and release history still
holds the credential — purging it is credential rotation, a separate round.
And `automountServiceAccountToken` is set nowhere, so the pod still receives a
ServiceAccount token; reported, not fixed. Also worth knowing: the guard ran with
**one** replica, so its multi-pod path has never been exercised with N>1.

**F30 failed its gate and the shape is still right.** Merged `76a9d41`; product
source restored byte-identical, only evidence and instruments kept. Two
materialised coordinate relations. Statistics leg **1.372 / 1.332 / 1.324**
against a 1.25 bar, and 1,159 unanalysed regressed **71.482 → 121.028 ms**. Not a
structural survivor, not a ship candidate, threshold not loosened.

**What the verdict hides.** Five of six cells improve enormously. `main`'s worst
cell — 359 facts, analysed — is **13,295 ms and 49,961,775 shared blocks**; the
candidate is **88 ms and 3,893 blocks**, twelve thousand times less buffer work.
That 13,295 ms sits **1.7 s from `SUBMIT_TIMEOUT_MS`** on this laptop, which is
the CI red, measured rather than argued. The candidate is flat everywhere —
88–122 ms and 2,996–3,897 blocks in all six cells — and statistics sensitivity
falls from 7.4 / 48.5 / 34.7 to 1.32–1.37.

**And the residual is a fixed cost, not a wall.** At 1,159 unanalysed the
candidate reads **fewer** blocks than `main` (3,897 against 7,047) while taking
longer: it is paying overhead, not doing more work. Planning is 2.3–2.4 ms, so
the ~88 ms floor is execution. The unanalysed-to-analysed gap is a constant
~30 ms at all three volumes **with identical buffer counts** — same work,
different time, which points at join method or sort, not volume. That is the next
round's question, and it is narrow.

**The duplicate-binding control answered a question nobody had asked.** Passing
the same binding twice returns **one** fact — the outer `UNION` has been
collapsing duplicates silently, and `resolveBindings` takes
`readonly BindingRecord[]` with no uniqueness contract. Now pinned by a committed
baseline. Whether collapsing is *correct* is a contract question and **Ask
first**.

**Two more briefs of mine were wrong, and a second model caught both.** F30 v2's
statistics leg was one-directional — `analysed ÷ unanalysed ≤ 1.25` — so a
candidate at 800 ms unanalysed and 100 ms analysed scores 0.125 and **passes
every hard leg while being 8× divergent**. I reproduced it before believing it.
And S5's probe named `audit_log.audit_id`, a column that does not exist;
`0007_audit.sql:10` is `seq BIGSERIAL PRIMARY KEY`. I had opened `0008` to count
the six REVOKEs and never opened `0007` to check the column name.

**F29 Round 3 screened two planner nudges, and both are dead.**
`entity_scope AS NOT MATERIALIZED` failed at 159 on every leg. `binding_period
AS NOT MATERIALIZED` passed the statistics ratio at 1,159 at **1.011** while
taking the good state from **70.964 ms to 1,765.792 ms** — the absolute
wall-clock leg is the only thing that caught it, and that leg exists solely
because Codex showed the probe ceiling was gameable the way F26 gamed it. **The
gate a review forced in is the gate that fired.**

**The right reading is that candidate 2 relocated the pathology, not that it
failed to help.** At 159 it went 707.5 ms → 106.6 ms unanalysed and 5,308 ms →
180 ms analysed, reaching **525 probes — better than the best plan measured
anywhere in F29** (the good baseline is 725). It loses at 1,159. Since **fact
counts only ever grow**, a change that wins at 159 and loses at 1,159 wins today
and loses permanently. Judge every future candidate on that asymmetry, not on
the volume we happen to sit at.

**A structural counter a candidate can delete is not a gate**, and two failed
that way in one round. `NOT MATERIALIZED` inlines the CTE, so the `CTE Scan`
node disappears and candidate 1's `entity_scope` counter reads `nodeCount: 0` in
both states; candidate 2 moved `fiscal_year` above the fact scans and the legacy
probe locator read **0**. A zero meaning *unmeasurable* looks exactly like a
zero meaning *fixed*. Round 3 caught the second and reported it; I found the
first at merge.

**And the two counters decouple, so Round 2's attribution does not generalise.**
Candidate 2 at 1,159 holds `entity_scope` loops at **1** in both states while
still doing **381,570** fact probes. A guard watching loops alone would call
that cell healthy.

**Next is not another one-word planner nudge.** Explicit materialised coordinate
relations joining request, binding-period, period-scope and entity-scope before
entering the fact partitions — that is invasive, it is in a danger zone, and it
needs its own founder-approved round.

**Read a hash for what it proves.** The artefacts carry one `compiledSqlSha256`
across all twelve captures and **nine** `canonicalParametersSha256` — one per
database, shared by the two captures on the 1,159 one. So the hash proves
repository execution equals `EXPLAIN` execution *on one database*, not
parameter equality across twelve. It also hands over a control nobody designed:
parameters vary between replicates while the plan fingerprint does not, which
rules out parameter ordering as a confound by measurement instead of argument.

**A "measured" number can be narrower than the claim it is used for.**
`ROADMAP.md:130` said D28 need not be revisited, on 221 ms of cold-load +
recalc. That 221 ms is the **engine**, isolated — it never included
`resolveBindings`, which is where the cost actually is. The number was right and
the conclusion drawn from it was wrong for three weeks. Before quoting a
measurement as clearing a threshold, ask **what the measurement excluded.**

**The roadmap already pre-committed what to do about this.** Gate 1's section
says: *"If cold-load + recalc at pilot workbook size exceeds 2–3 s, D28
(synchronous submit) must be revisited before any UI work begins."* F25 measured
submit at 7,089 ms and `GET /submissions/:id` at 6,309 ms at the 19-entity
shape. **That trigger is met.** It is not a new threshold and must not be
renegotiated after the fact.

**A probe count is a better acceptance threshold than milliseconds — and it has
its own blind spot.** Pre-committing `factPartitionLoops` in the F26 brief ended
three rounds of arguing past each other over timings from different machines,
Node versions and database states. But a probe count is not data-volume
independent: it rewards replacing index probes with a full materialisation,
which is exactly what F26 did. That was fine here, but the next such threshold
needs a volume axis beside it.

**Never quote `EXPLAIN ANALYZE` execution time as the statement's cost.** On a
plan with millions of node executions the per-node instrumentation inflates it
14–55%. F25's report tabulated the inflated number while its own fixture
measured and logged the honest one, which is why that report contains a handler
that appears faster than the statement inside it.

**The demo has a shelf life: it stops starting after 30 November 2026.**
`demo-up.sh` derives the second period as the month after today, and
`working_calendar` ends 2026-12-31, so from December the derived period is
2027-01 and the preflight refuses. Extending it means real 2027 holiday and Tet
dates, not invented ones.

