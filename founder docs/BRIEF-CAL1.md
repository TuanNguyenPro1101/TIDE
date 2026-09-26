# BRIEF-CAL1 — working-calendar deadlines are Vietnam time, and the calendar reaches January 2027

**Version 3.** Implementation round. Target model: **Sonnet 5** (Claude
subagent), effort high.

## Revision

**v3.** Part C is withdrawn (below). Parts A and B are unchanged from v2.

**v2.** Nine review faults fixed (below). The rules are unchanged; Part C is
new.

**v1.** Measured against local `main` at `ef4d82b`. The planning commit that
adds this brief and its prompt is necessarily one commit later; record that SHA
as your base. Nothing else is in flight.

## Changed from v2

The second review found that Part C contradicts `AGENTS.md:174-179`.
`DEBT_PLAN` reads the cash closing at offset 0
(`apps/api/src/demo/publish-debt-plan.ts:43-47`), so seeding December 2026
closings fills that form for the 2026-12 demo period before any approval, and
`AGENTS.md` says never to seed a forecast closing for that reason. That is the
founder's decision, not this round's. Part C and its fixtures (C1, C2) are
removed; the December demo is recorded under *Known after this round*.
The out-of-scope and Ask-first lines that carved out Part C are restored.

## Changed from v1

A second-model review found nine faults, each checked against the source:
- B6 was already green on today's seed and let an over-extension to February
  or March pass; B7 now bites on any extension.
- B1–B4 would have turned red on today's `main` for the zone alone, so their
  breaks are now specified with Part A in place.
- The UAT literal moves by a day as well as a zone, because 01/09 becomes a
  holiday.
- Two more UAT passages go stale.
- The December demo would derive a January period the seed has no data for
  (Part C).
- The session-zone fixture had no control proving the `SET LOCAL` took.
- Three citation spans were off.
- Port 3000 was missing from the machine state.
- The new test file was never named.

Read in full: `AGENTS.md`, `apps/api/AGENTS.md`, `packages/db/AGENTS.md`,
`MEMORY.md`, and `founder docs/BRIEF-DL1.md` (the round that added
`calculateResultReportDeadline`, and whose fixtures this round partly rewrites).

## Why

Two defects, in two parts. They are in one round because
they share `apps/api/test/issuance.result-deadline.integration.test.ts` and
the seeded calendar, and splitting them would make two rounds rewrite the same
fixtures.

**Part A — the SLA path reads Vietnam office hours as UTC.**
`calculateWorkingDeadline` (`apps/api/src/data/working-calendar.ts:36`) adds
the SLA to `cal_date + office_open` and ends with `AT TIME ZONE 'UTC'`
(`:97`). The seed writes office hours `08:00`–`17:00` meaning Vietnam time
(`packages/db/src/seed.ts:425-428`). Every SLA deadline is therefore **seven
hours late**. Measured in the founder's migration database (session
`TimeZone` = `UTC`): the `OBJECTIVE_REGISTER` submissions of period `2026`,
start `2026-01-01`, SLA 48 h, carry `due_at = 2026-01-09 11:00:00+00`, which
is **18:00** in Hanoi. By hand: 01/01 is a holiday; 02, 05, 06, 07, 08/01 give
45 h; 3 h more on 09/01 is **11:00 Hanoi** = `2026-01-09T04:00:00.000Z`. When
the SLA lands at office close the displayed **date** is wrong too: 17:00 read
as UTC is 00:00 Hanoi the next day.

**The second copy.** `calculateWorkingDaysRemaining` (`:171-220`) derives
*today* and *the due date* with `${iso}::timestamptz::date` (`:177-178`),
which converts through the **session's** `TimeZone`. On a UTC server, between
00:00 and 07:00 Hanoi, *today* is yesterday. The progress board's
"working days remaining" is off by one for seven hours a day.

**Part B — the seeded calendar is missing four 2026 holidays and stops at
2026-12-31.** `seed.ts:302-303` has Tết 16–20/02 (correct) and
`01/01, 30/04, 01/05, 02/09`. Missing, with the source for each:

| Date | Why it is a day off | Source |
|---|---|---|
| **Mon 2026-04-27** | Giỗ Tổ Hùng Vương (10/3 lunar) is Sun 26/04; a holiday on the weekly rest day moves to the next working day (Labour Code 2019, art. 111(3)) | government holiday notice for 2026, [xaydungchinhsach.chinhphu.vn](https://xaydungchinhsach.chinhphu.vn/lich-nghi-le-gio-to-hung-vuong-30-4-1-5-quoc-khanh-2-9-nam-2026-119260222115822151.htm) |
| **Tue 2026-09-01** | National Day is two days: 02/09 and one adjacent day (art. 112(1)(đ)); the 2026 notice chose 01/09 | Thông báo 9441/TB-BNV |
| **Tue 2026-11-24** | Ngày Văn hóa Việt Nam — a paid day off every year from 2026-07-01 by National Assembly resolution; the final 2026 plan is one day, no swap | [xaydungchinhsach.chinhphu.vn](https://xaydungchinhsach.chinhphu.vn/lich-nghi-le-quoc-khanh-2-9-va-ngay-van-hoa-viet-nam-24-11-2026-119260504103718299.htm) |

**Not seeded, on purpose:** the civil-service swap *work Sat 22/08, rest Mon
31/08*. A swap binds civil servants; an enterprise chooses its own, and the
client is an enterprise. The founder is asking the client; until then 22/08 is
`WEEKEND` and 31/08 is `WORKING`. Do not add it.

And the calendar ends `2026-12-31` (`seed.ts:415-431` loops 365 days of 2026),
so the Q4 2026 result report — due `2027-01-31` under D75 — answers
`CALENDAR_UNAVAILABLE`, and the demo refuses to start from 2026-12-01.
**Extend it through `2027-01-31` and no further.** January 2027 is fully
determined: `2027-01-01` (Friday) is a public holiday by statute, and nothing
else in January is. **Tết 2027 is not decided**: the ministry submitted a
7-day plan (04–10/02/2027) on 2026-09-11 and the government has not approved
it. February onward waits for that decision and for the client's own notice.
Inventing it is the wrong-seed-data failure `AGENTS.md` names.

## The rule, exactly

- Office hours in `working_calendar` are **wall-clock time in
  `Asia/Ho_Chi_Minh`**. An SLA deadline is `(cal_date + office_open + remaining
  hours)` interpreted in that zone: `AT TIME ZONE 'Asia/Ho_Chi_Minh'`, the
  same construction D75 already uses at `:152`. Vietnam has no DST.
- *Today* and *due date* in `calculateWorkingDaysRemaining` are the calendar
  dates **in `Asia/Ho_Chi_Minh`** of `now` and `dueAt`:
  `(${iso}::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`. The result
  must not depend on the session's `TimeZone`.
- Whether the zone is a literal in each statement or one module constant is
  your ruling. Do not add a tenant time-zone column (that is a migration — Ask
  first).

## Danger zone — line by line

`apps/api/src/data/` and `packages/db/` are danger zones. This round may
change exactly:

1. `working-calendar.ts`: the final `AT TIME ZONE` of
   `calculateWorkingDeadline`, the two date derivations in
   `calculateWorkingDaysRemaining`, and — only if you rule for a constant —
   `calculateResultReportDeadline`'s literal at `:152` replaced by that
   constant with no behaviour change. Nothing else in the file.
2. `packages/db/src/seed.ts`: the holiday sets (`:302-303`), `isoDate` and
   `insertCalendar` (`:321-431` range) so the calendar covers
   `2026-01-01..2027-01-31`. Keep the row shape, office hours and `day_type`
   vocabulary exactly. Rename the sets if they now span two years; do not
   restructure beyond that.

**Not** `issuance.repository.ts`, **not** `progress.repository.ts`, **not**
`submission.repository.ts`, **not** a migration, **not** `tenant-clone.ts` (it
copies the demo tenant's calendar wholesale, `:187-193`, so it inherits the
change). Existing `due_at` rows are **not** rewritten — they are stored at
issuance, and the demo and migration stacks get new values when re-issued.

**Known, report only:** `submission.repository.ts:1688` writes
`CURRENT_DATE` into the D7 snapshot's `eval_context.today`, and `:2070` uses
`CURRENT_DATE` as a `valid_from`. Both are session-zone dates of the same kind.
D7 is a danger zone and neither is this round's. Do not change them; confirm
in the handback that you saw them, and name any other session-zone date
derivation you find under `apps/api/src/`.

## Out of scope — do not touch

`apps/web/` (it formats `dueAt` in the browser's zone, which is correct),
`deploy/`, `tools/`, `AGENTS.md`, `MEMORY.md`, and any 2027 date after
`2027-01-31`. No new dependency. `AGENTS.md:143` and `:181-183` describe the
calendar as ending in 2026 — **list** them in the handback; the orchestrator
edits `AGENTS.md`.

`founder docs/UAT.md` **is** in scope for exactly these passages. Keep the
founder's wording everywhere else.

- `:76-79` and `:604-606` quote the September demo period's deadline as
  `09/09/2026 11:00 UTC`. After this round, a 48 h SLA from 01/09 gives:
  01 and 02/09 are holidays, so 03, 04, 07, 08 and 09/09 give 45 h, and 3 h
  more lands on **`10/09/2026 11:00` Hanoi** (`2026-09-10T04:00:00.000Z`).
  That is a derivation after this round, not the 18/08 measurement; say so in
  the text.
- `:850-852` says the calendar is seeded only through 2026. It now ends
  2027-01-31, and a later date is still refused.
- `:1768-1771` (step 8) expects any 2027 period to be refused. A 2027-01 issue
  now succeeds. Make the step pick a period from **February 2027** or later,
  and keep the refusal in the dialog as the expected result.

## Acceptance

**Tests** (`apps/api/test/`, and `packages/db/test/` if you touch the seed
test). Real database — see *Machine state*. Each fixture names the wrong
implementation it rejects. Break the source on purpose, watch it go red,
restore, rerun green. **Derive every expected value by hand and commit it as a
literal.** The derivations below are mine; recheck each one against the seeded
calendar before committing it, and say in the handback if one is wrong.

**Session independence is part of the rule.** Call the calendar functions
directly — they take a `Transaction` — inside a transaction that runs
`SET LOCAL TimeZone = 'UTC'`, and again inside one that runs
`SET LOCAL TimeZone = 'Asia/Ho_Chi_Minh'`. Both must give the same literal.
**Inside each transaction, assert `current_setting('TimeZone')` equals the
zone you set, before calling the function** — a `SET LOCAL` issued on the
database handle instead of the transaction is silently inert, and the Hanoi arm
would then test UTC twice. The idea of one assertion under two session zones
comes from `packages/db/test/audit-chain.integration.test.ts:90-108`; that
test uses a plain `SET` on a pool, so copy the idea, not the mechanism. Also
run the new test file once with the process `TZ=UTC` and once with
`TZ=Asia/Ho_Chi_Minh`.

**Where the fixtures go.** A1–A4, B1–B4 and B7 go in a new file,
`apps/api/test/working-calendar.zone.integration.test.ts`. B5 and B6 go in
`issuance.result-deadline.integration.test.ts`, whose scoped-version helpers
they need.

| Fixture | Expected | Rejects |
|---|---|---|
| A1. `calculateWorkingDeadline`, start `2026-07-01`, SLA **9 h**, both session zones | `2026-07-01T10:00:00.000Z` (17:00 Hanoi) | the current `AT TIME ZONE 'UTC'` (gives `17:00Z`, the next day in Hanoi); a fix that casts through the session zone (`::timestamptz`) — green under a Hanoi session, red under UTC |
| A2. same, start `2026-01-01`, SLA **48 h** | `2026-01-09T04:00:00.000Z` (11:00 Hanoi) | the same two; ties the fix to the founder's measured row |
| A3. `calculateWorkingDaysRemaining`, `dueAt = 2026-10-31T16:59:59Z`, `now = 2026-09-27T18:00:00Z` (Mon 28/09 01:00 Hanoi), both session zones | **24** (29–30/09 + 22 October weekdays) | *today* taken in UTC (Sun 27/09 → 25) |
| A4. same function, `dueAt = 2026-10-29T18:00:00Z` (Fri 30/10 01:00 Hanoi), `now = 2026-09-25T05:00:00Z`, both session zones | **25** (28–30/09 + 22 October weekdays through 30/10) | *due date* taken in UTC (Thu 29/10 → 24) — the arm A3 cannot reach |
| B1. `calculateWorkingDeadline`, start `2026-04-24` (Fri), SLA **18 h** | `2026-04-28T10:00:00.000Z` | a seed without 27/04 (gives 27/04) |
| B2. start `2026-08-31` (Mon), SLA **18 h** | `2026-09-03T10:00:00.000Z` | a seed without 01/09 (gives 01/09), **and** a seed that took the civil-service swap (31/08 off → 04/09) |
| B3. start `2026-11-23` (Mon), SLA **18 h** | `2026-11-25T10:00:00.000Z` | a seed without 24/11 (gives 24/11) |
| B4. start `2026-12-31` (Thu), SLA **18 h** | `2027-01-04T10:00:00.000Z` | a calendar ending 2026-12-31 (`WorkingCalendarUnavailableError`); a seed that treats 01/01/2027 as working (gives 01/01) |
| B5. a scoped **2026-Q4** result issue now succeeds | `dueAt = 2027-01-31T16:59:59.000Z` | a calendar that stops before its due date |
| B6. a scoped **2027-Q1** result issue | `CALENDAR_UNAVAILABLE` | a seed extended through `2027-04-30` — the coverage check must still bite at the calendar's real end |
| B7. `calculateWorkingDeadline`, start `2027-01-29` (Fri), SLA **18 h** | throws `WorkingCalendarUnavailableError` (the second 9 h needs Mon 01/02) | a seed extended by **any** amount into February 2027 (gives `2027-02-01T10:00:00.000Z`) — the fixture that pins the calendar's end, which B6 alone cannot |

**How to watch each one red.** A1–A4: on today's `main`. B1–B4 and B7:
**with Part A already in place**, reverting only the seed change the fixture
guards — the holiday, or the loop bound. On today's `main` they are red for the
zone alone, which proves nothing about the holidays. B5: with the loop bound
reverted to 2026. B6: with the calendar extended through 2027-04-30. Say which
break turned each one red.

**Existing expectations that must change, and only these, unless you find
another and say why:**

- `issuance.result-deadline.integration.test.ts:187` — `2026-07-01T16:00:00.000Z`
  becomes `2026-07-01T09:00:00.000Z` (SLA 8 h, 16:00 Hanoi). Update its comment
  (`:163-169`), which says the SLA path labels hours as UTC.
- `issuance.result-deadline.integration.test.ts:190-214`, the Q4 refusal —
  it becomes B5, and B6 and B7 take over its job.
- `issuance.integration.test.ts:44` — `FIXTURE_UNCOVERED` is `2027-01-01..31`,
  which is now covered. Move it to `2027-02-01..2027-02-28` and check what
  `:370` and `:528` assert still holds for the reason they state.
- `debt-plan.integration.test.ts:108` — the message names `2026-12-31`.

`pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, `pnpm -F @tide/db test`
green.

**No delivery-test change and no delivery-test run.** The delivery path
asserts only D75 due instants (`deploy/delivery-test.sh:7250`), which this
round does not change, and "a `dueAt` is present" (`:8040`). The orchestrator
runs it after merge.

## Known after this round — not this round's to fix

**The December demo.** `tools/demo-period.sh:31` refuses only when the next
month is after the calendar's end month. With the calendar ending 2027-01-31,
every day of December 2026 derives **2027-01**, for which the seed has no
December closings (the opening will not reconcile) and no June 2027 forecast
row. Today the demo refuses from 2026-12-01; after this round it starts in
December with those gaps. The founder decides before 2026-12-01. Do not change
`tools/`, the seed's forecast window or its closings. Name this in the
handback.

## Ask first — stop, do not decide

- A migration, a new column, or any change to `packages/` beyond `seed.ts`
  and its test.
- Any change in `apps/api/src/data/` beyond the items listed above.
- A `working_calendar` row after `2027-01-31`, or the 22/08↔31/08 swap.
- Rewriting any stored `due_at`.
- A new dependency.

Everything else is ordinary ambiguity: rule on it and record
`Ruling: <decision> — <reason> — <cost if wrong>`.

## Machine state

The founder's migration stack (Compose project `tide-migration`) owns ports
3000, 8080, 8081, 9000 and **5432** — do not stop it, do not bind those ports, do
not touch a container you did not start.

**The API test harness defaults to `127.0.0.1:5432`**
(`apps/api/test/support/test-database.ts:7`), which is the founder's database,
and it **creates databases** on whatever server it reaches. Start your own
`postgres:17-alpine` container on **15432** with `POSTGRES_USER=tide` and
`POSTGRES_DB=tide` (as `.github/workflows/ci.yml` does), export
`DATABASE_URL=postgres://tide:<your password>@127.0.0.1:15432/tide` in
**every** shell that runs API or DB tests, and remove that container before
handback (`dispose.sh` sees only Compose projects). Node `v22.18.0` via `fnm`
in every shell. Never type a password into the app and never sign in to it.
