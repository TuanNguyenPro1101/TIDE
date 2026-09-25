# BRIEF-DL1 — a quarterly result report is due at the end of the month after the quarter

**Version 1.** Implementation round. Target model: **Sonnet 5** (Claude
subagent), effort high.

## Revision

**v1.** Measured against local `main` at `90d8a84`. The planning commit that
adds this brief and its prompt is necessarily one commit later; record that SHA
as your base. U3 (`BRIEF-U3.md`) runs in parallel in another worktree and
touches only `apps/web/`; this round touches `apps/api/` and one assertion in
`deploy/delivery-test.sh`.

Read in full: `AGENTS.md`, `apps/api/AGENTS.md`, `packages/db/AGENTS.md`,
`MEMORY.md`, and `ENGINEERING-DECISIONS.md` **D73** (the generator that writes
the issuance scope this round keys on).

## Why

**Founder ruling, 2026-09-25:** a quarterly objective result report is due on
the **last day of the month after the quarter** — the Q3 report is due
**31/10**.

Today every issuance computes `due_at` as *period start + the SLA hours of the
template version's first workflow step*
(`apps/api/src/data/issuance.repository.ts:244-280`, calling
`calculateWorkingDeadline` in `apps/api/src/data/working-calendar.ts:31`).
That is right for a forecast, which is due before its period, and wrong for a
report on a period that has ended. Measured on a copy of the founder's
migration database on 2026-09-25: a scoped Q3 result issued that day came back
with `dueAt = 2026-07-08T11:00:00.000Z` — overdue by eleven weeks the moment it
exists.

## The mechanism — decided, recorded as D75 after merge

**The rule applies to a template version that carries an issuance scope** —
a row in `template_version_issuance_scope` (migration `0033`), which is written
only by the objective-result generator (D73). `issuance.repository.ts:222`
already reads it into `issuanceScope` before computing the deadline. Every
unscoped version — the cash-flow form, the debt plan, the objective register —
keeps period start + SLA, unchanged.

No migration and no new column. A `due_rule` column on `workflow_route` would
be the general form, but it needs a `packages/db` migration, a backfill of
routes under versions that are already `PUBLISHED`, and a generator change, for
a rule whose only subject today is the scoped result form. When a second kind
of scoped form needs a different deadline, the branch moves to a column; it is
one place.

## The rule, exactly

1. **Due date** = the last calendar day of the month **after** the month that
   contains the period's `end_date` (`period.end_date` — select it in the
   context query beside `start_date`). Q1 2026 → **30/04/2026**; Q3 2026 →
   **31/10/2026**; Q4 2026 → 31/01/2027.
2. **Due instant** = **23:59:59 Asia/Ho_Chi_Minh** on that date, stored as a
   `timestamptz`. The SPA formats dates in the browser's zone
   (`apps/web/src/i18n.ts:904-926`), so `23:59:59Z` would print as the **next**
   day in Vietnam. Q3 2026 → `2026-10-31T16:59:59.000Z`.
3. **No weekend or holiday roll.** 31/10/2026 is a Saturday and the deadline
   stays 31/10 — the founder named the date.
4. **Calendar coverage is still required.** Every date from the period's
   `start_date` to the due date, inclusive, must exist in `working_calendar`
   for the tenant; otherwise throw `WorkingCalendarUnavailableError`, which the
   repository already maps to `CALENDAR_UNAVAILABLE`
   (`issuance.repository.ts:281-289`). Reason: `calculateWorkingDaysRemaining`
   (`working-calendar.ts`) throws when the window up to the due date is not
   covered, so an issued deadline beyond the calendar would break the progress
   board for that submission. Consequence, and it is intended: a Q4 2026 result
   is refused until a 2027 calendar exists — the same stance `AGENTS.md` takes
   on inventing 2027 holidays.

Put the date arithmetic and the coverage check in one exported function in
`working-calendar.ts`, beside `calculateWorkingDeadline`, and branch on
`issuanceScope !== undefined` in the repository. The `workflow_route` join in
the context query stays: a scoped version still has a route.

## Danger zone — line by line

`apps/api/src/data/` is a danger zone. This round may change exactly: the
context query (add `end_date`) and its row type, the deadline branch in
`issuance.repository.ts`, and one new function in `working-calendar.ts`.
**Not** `calculateWorkingDeadline`, **not** `calculateWorkingDaysRemaining`,
**not** `progress.repository.ts`, **not** the insert, and **not**
`submission.repository.ts` (a revision inserts its successor with the
source's `due_at` — `submission.repository.ts:1435-1441` — which is correct and
stays). If the work needs anything else
in `apps/api/src/data/`, stop and report.

Existing `due_at` rows are not rewritten. The migrated Q1/Q2 results already
approved in the founder's database keep the deadline they were issued with.

## Out of scope — do not touch

`packages/` (no migration), `apps/web/`, the SLA path, the objective-result
generator, every existing `due_at` row, `tools/`. No new dependency.

## Acceptance

**API tests** (`apps/api/test/`, real database — see *Machine state*). Each
names the wrong implementation it rejects. Break the source on purpose, watch
it go red, restore, rerun green. **Derive every expected instant by hand and
commit it as a literal**; an expectation computed by the function under test
proves nothing.

| Fixture | Rejects |
|---|---|
| a scoped **Q1 2026** issue gives `2026-04-30T16:59:59.000Z` **and** a scoped **Q3 2026** issue gives `2026-10-31T16:59:59.000Z`, in the same test | a fixed day 31 (April has 30), *end_date + 30 days* (Q3 → 30/10), *end_date + 31 days* (Q1 → 01/05), the quarter's own end, and `23:59:59Z` |
| an **unscoped** version issued for a period in the same test keeps its period-start + SLA deadline, asserted against a committed literal | applying the rule to every template |
| a scoped **Q4 2026** issue against the seeded calendar (ends 2026-12-31) answers `CALENDAR_UNAVAILABLE` **and inserts no submission** | a rule that skips the coverage check, or a partial insert before the refusal |
| a scoped Q3 issue after deleting **one working-calendar day inside the window** (in the test database only) answers `CALENDAR_UNAVAILABLE` | a coverage check that only looks for the due date's own row — the Q4 case cannot tell those apart |
| after a scoped Q3 issue, the progress read for that period (`progress.repository.ts`, with `now` fixed at 2026-09-25) returns that submission with a **numeric** `workingDaysRemaining` greater than zero | a deadline the progress board cannot compute — this is the seam between the new rule and a function this round must not change |

Any existing test that asserted the old deadline of a **scoped** issue will go
red; update its expectation to the new literal and say which, and why, in the
handback. Never loosen an assertion to make it pass.

`pnpm lint`, `pnpm typecheck`, `pnpm -F api test` green.

**Delivery test: add the assertion, do not run it.** The M6 leg of
`deploy/delivery-test.sh` issues a generated result version for the demo
quarter `00000000-0000-4000-8000-000000000311` (2026-Q1). Assert its
`issued[0].dueAt` equals `2026-04-30T16:59:59.000Z` and print a
`DL1_DELIVERY_RESULT_DUE_AT=PASS` marker. The orchestrator runs the delivery
test once on `main` after this round and U3 merge. Say in your handback that
you did not run it.

## Ask first — stop, do not decide

- A migration, a new column, or any change to `packages/`.
- Any change in `apps/api/src/data/` beyond the three listed above.
- Rewriting any existing `due_at`.
- A new dependency.

Everything else is ordinary ambiguity: rule on it and record
`Ruling: <decision> — <reason> — <cost if wrong>`.

## Machine state

The founder's migration stack owns ports 8080, 8081, 9000 and **5432** — do
not stop it, do not bind those ports, do not touch a container you did not
start.

**The API test harness defaults to `127.0.0.1:5432`**
(`apps/api/test/support/test-database.ts:7`), which is the founder's migration
database, and it **creates databases** on whatever server it reaches. Start your
own PostgreSQL 17 container on **15432**, export
`DATABASE_URL=postgres://tide:<your password>@127.0.0.1:15432/tide` in **every**
shell that runs `pnpm -F api test`, and remove that container before handback
(`dispose.sh` sees only compose projects). Node `v22.18.0` via `fnm` in every
shell. Never type a password into the app and never sign in to it.
