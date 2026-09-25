# REPORT-DL1 — a quarterly result report is due at the end of the month after the quarter

**Written by the orchestrator from the implementing agent's handback** (Sonnet
5, branch `feature/dl1-result-deadline`, planning SHA `f94b9e0`, commit
`e876488`, merged `d33f02b`). Brief: `BRIEF-DL1.md` v2. Decision: **D75**.
Named DL1 because `BRIEF-D1.md` is a historical round — my first draft
overwrote it, and it was restored from git before anything was committed.

## Outcome

A version with an issuance scope is due at **23:59:59 Asia/Ho_Chi_Minh on the
last day of the month after its period** — Q1 → 30/04, Q3 → 31/10, Q4 →
31/01. The arithmetic and the zone are in one SQL statement
(`calculateResultReportDeadline`, `working-calendar.ts`), so the instant does
not depend on the process or session zone. The calendar must cover
start..due, or the issue answers `CALENDAR_UNAVAILABLE`. Unscoped versions keep
period start + SLA. No migration; no existing `due_at` rewritten.

## Acceptance

Five fixtures in `issuance.result-deadline.integration.test.ts`, every
expected instant a hand-derived literal: Q1 and Q3 due instants; an unscoped
**quarter** keeping `2026-07-01T16:00:00.000Z`; Q4 refused; a missing
2026-07-15 refused (restored in `finally`); and `getProgress` giving **25**
working days at 2026-09-25. The delivery test's M6 leg asserts
`2026-04-30T16:59:59.000Z` and prints `DL1_DELIVERY_RESULT_DUE_AT=PASS`, a
marker `check-delivery-test.mjs` now requires. No existing test asserted a
scoped deadline.

**Orchestrator verification:** line-by-line review of both danger-zone files;
lint, typecheck, `check-delivery-test.mjs`, `bash -n`, and the whole API suite
(103 files, 569 tests) under `TZ=UTC`; the new file also green under
`TZ=Asia/Ho_Chi_Minh`. Three breaks of mine, each red on the fixture that names
it: the zone set to UTC, the coverage window starting at `end_date`, and every
issuance taking the result rule.

## Known, not fixed

- **The SLA path's zone convention.** `calculateWorkingDeadline` treats office
  hours seeded in Vietnam time as UTC (`working-calendar.ts`, `AT TIME ZONE
  'UTC'`), so an SLA deadline at office close prints as the next day in a
  Vietnamese browser. Separate defect, danger zone, reported.
- **Tết.** The Q4 deadline, 31/01, falls in Tết in 2028. The founder saw only
  the Saturday case.
