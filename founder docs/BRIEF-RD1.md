# BRIEF-RD1 — an objective register is due at the end of the running quarter, never before 31 March nor after 31 December of its year

**Version 1.** Implementation round. Target model: **luna** (`gpt-6-luna`,
effort max), run through `tools/agent/codex-run.sh`. Danger zone:
`apps/api/src/data/` (`AGENTS.md` › Danger zones) — the orchestrator reviews
every line.

## Revision

**v1.** Citations measured at `21c41ae` on `main`. Your base is the later
planning commit that adds this brief and D78; nothing else is in flight.
Record your base SHA.

## Why

Founder UAT, 2026-09-29: every demo `OBJECTIVE_REGISTER` 2026 submission has
`due_at` = `2026-01-09T04:00:00Z` (11:00 Hanoi, 9 January) — period start plus
the route's 48 working hours, the path every unscoped version takes. The
business rule (founder, same day): the year's first register is due **31
March**; a supplementary register is due at the **end of the quarter that is
running** when it is issued. The decision and its costs are
`founder docs/ENGINEERING-DECISIONS.md` › **D78** — read it; it is short.

## The rule, exactly

For a template version whose template's `code` is `'OBJECTIVE_REGISTER'`, and
which has **no** issuance scope, `dueAt` is **23:59:59 Asia/Ho_Chi_Minh** on

```
due_date = LEAST(GREATEST(last day of the quarter containing today, Y-03-31), Y-12-31)
```

- *today* = the **Hanoi calendar date** of the issuing instant `now`
  (`(now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`), never the session's zone and
  never UTC's date.
- *Y* = the year of the issued period's `start_date` — not the year of `now`.
- No weekend or holiday roll (D75's precedent).
- Every date from the period's `start_date` to `due_date`, inclusive, must exist
  in `working_calendar`, else `WorkingCalendarUnavailableError` →
  `IssuanceError('CALENDAR_UNAVAILABLE')` exactly as today, with nothing
  inserted.

Branch order in `issue()`: a version with an issuance scope keeps D75
(`calculateResultReportDeadline`) whatever its template code; then the register
rule; then every other version keeps period start + SLA
(`calculateWorkingDeadline`), unchanged.

**Pre-committed, do not loosen:** the fixture literals below were derived by
hand from the formula; if one disagrees with your implementation, the
implementation is wrong or the brief is — stop and say which, never edit the
literal to match.

## Where — the lines you will change

- `apps/api/src/data/issuance.repository.ts:199-306` — `issue()`. The first
  query (`:202-208`) reads `template_version.status` only; it also needs the
  template's `code` (join `template` on `template_id` and `tenant_id`). The
  deadline branch is `:283-306`; its comment `:277-282` says "the objective
  register — keeps its period-start + SLA deadline unchanged" and must be
  corrected, because this round makes it false.
- `apps/api/src/data/working-calendar.ts` — add one function beside
  `calculateResultReportDeadline` (`:124-172`, doc comment included), which is the precedent to copy:
  one SQL statement computing `due_date` and the coverage count, the zone
  constant `CALENDAR_TIME_ZONE` (`:11`), and the same error. It takes
  `{ tenantId, startDate, now }`. `calculateWorkingDaysRemaining` (`:178`) is
  the precedent for taking `now` and converting it to a Hanoi date in SQL.
- `apps/api/src/issuance/types.ts:10-11` — `issue()` input gains
  `readonly now: Date`.
- `apps/api/src/issuance/application.service.ts:25-38` — `issue(input, now = new Date())`
  passes `now` to the repository, exactly as `getProgress` (`:40`) already does.
  `PostgresIssuanceRepository` is the only implementation of the interface
  (`git grep "implements IssuanceRepository"`); if you find a fake elsewhere,
  update it.
- Precedent for recognising the register by template code:
  `objective-result.repository.ts:179` and `binding.repository.ts:1174`.

## Fixtures — `apps/api/test/issuance.register-deadline.integration.test.ts`

Precedent: `apps/api/test/issuance.result-deadline.integration.test.ts` — the
`service()` / `context()` helpers and `insertDraftTemplateVersion`, which
inserts draft → route → publish. `template.code` is unique per tenant
(`0002_master_data.sql`), and the seed already holds
`OBJECTIVE_REGISTER` (`SEED_IDS.objectiveRegisterTemplate`, `seed.ts:1304-1326`).
So register versions for these fixtures are **new versions under the seeded
template** (`version_no` ≥ 2, their own `workflow_route` with `sla_hours` 48,
published), not new templates. Your ruling on the helper's shape. Issue with
`hvId` `SEED_IDS`' hierarchy and scenario as the precedent file does; pass `now`
as the second argument of `service(...).issue(input, now)`.

Periods: YEAR 2026 is `00000000-0000-4000-8000-000000000301` (2026-01-01 ..
2026-12-31), YEAR 2027 is `…000302` (`seed.ts:341,372`). The seeded calendar
ends 2027-01-31 (D77). 23:59:59 Hanoi is 16:59:59Z on the same date.

| # | Version | Period | `now` (UTC) | Hanoi today | Expected `dueAt` |
|---|---|---|---|---|---|
| R1 | register | 2026 | `2026-03-31T16:59:58Z` | 31 Mar | `2026-03-31T16:59:59.000Z` |
| R2 | register | 2026 | `2026-03-31T17:00:00Z` | 1 Apr | `2026-06-30T16:59:59.000Z` |
| R3 | register | 2026 | `2026-08-15T03:00:00Z` | 15 Aug | `2026-09-30T16:59:59.000Z` |
| R4 | register | 2026 | `2026-11-02T03:00:00Z` | 2 Nov | `2026-12-31T16:59:59.000Z` |
| R5 | register | 2026 | `2025-12-15T03:00:00Z` | 15 Dec 2025 | `2026-03-31T16:59:59.000Z` |
| R6 | register | 2026 | `2027-01-10T03:00:00Z` | 10 Jan 2027 | `2026-12-31T16:59:59.000Z` |
| R7 | register | 2027 | `2026-12-15T03:00:00Z` | 15 Dec | `CALENDAR_UNAVAILABLE`, and zero `submission` rows for that version afterwards |
| R8 | **not** a register (another code), unscoped, SLA 48 | 2026 | `2026-08-15T03:00:00Z` | — | `2026-01-09T04:00:00.000Z` (period start + 48 h; the same literal as `working-calendar.zone.integration.test.ts:69-76`) |
| R9 | scoped result report (precedent file's Q1 shape) | Q1 2026 | `2026-08-15T03:00:00Z` | — | `2026-04-30T16:59:59.000Z` (D75, unchanged by `now`) |

What each rejects — keep this list in your handback, with the break you ran:

- R1/R2 are one pair across the Hanoi midnight of 31 March → 1 April. Taking
  *today* as the UTC date answers `03-31` for R2 → **R2 red**.
- R3/R4: wrong quarter arithmetic (e.g. `+ 2 months`) → red.
- R5/R6: *Y* taken from `now` instead of the period → red; removing the
  `LEAST(…, Y-12-31)` cap → R6 red (and it would need 2027-03-31 coverage).
- R7: dropping the coverage check → red; and it proves nothing half-written
  survives the refusal.
- R8: keying the branch on "unscoped" instead of on the register code → red.
- R9: putting the register branch before the scope branch for every version, or
  letting `now` leak into D75 → red.
- The repository ignoring the passed `now` (reading the clock itself) → R1–R6
  red.

For each break: break the source on purpose, watch the named fixture go red,
restore, rerun green.

Also run every existing test in `issuance.result-deadline.integration.test.ts`,
`issuance.integration.test.ts`, `working-calendar.zone.integration.test.ts` and
every `objective-*.integration.test.ts` unchanged — `pnpm -F api test` runs them all — they must stay
green. Several issue a 2026 register with the real clock; the cap is what keeps
them green on and after 2027-01-01. Say so in your handback if you checked it
by running one of them with a faked `now` in 2027.

## The delivery path

`deploy/delivery-test.sh:7419-7445` issues the 2026 register through the
ingress (M6); the node block at `:7440-7445` parses the response and checks the
row counts but no deadline. Add one assertion in that block: every
`issued[].dueAt` in that response matches `/T16:59:59\.000Z$/`. That proves the
deployed image carries the register branch (the SLA path answers `…T04:00:00Z`)
without depending on the clock. Follow the node-one-liner style of `:7591`.
**Do not run `deploy/delivery-test.sh`** — the orchestrator runs it.

## Out of scope — do not touch

`packages/db/` (no migration, no seed change); `calculateWorkingDeadline` and
`calculateResultReportDeadline` bodies; `calculateWorkingDaysRemaining`;
the web app; `tools/demo-*.sh`; anything that changes an already-issued
submission's `due_at`; every other part of `delivery-test.sh` than the one
assertion above.

## Acceptance

```bash
eval "$(fnm env --shell bash)" && fnm use 22.18.0
pnpm lint
pnpm typecheck
pnpm -F api test
bash -n deploy/delivery-test.sh
```

All green. `pnpm -F api test` needs your worktree's own PostgreSQL
(`docker compose up -d postgres` from the worktree, then
`pnpm -F @tide/db migrate` if the test harness needs it — follow what the
harness says).

## Ask first — stop, do not decide

- Any migration, or any change under `packages/db/`.
- Any change to an already-issued or migrated submission's `due_at`.
- Anything that would change the D75 or SLA deadlines of a non-register
  version.

## Machine state

Your worktree is `../TIDE-rd1` on `feature/rd1`, created by the orchestrator.
Network is on; push is blocked and every remote ref is compared after your run.
The orchestrator's demo stack is up in the primary checkout and holds **5432,
8080, 8081, 9000** — start your PostgreSQL through your worktree's own compose
project on another port — `docker-compose.yml:9` maps `${POSTGRES_HOST_PORT:-5432}`,
and the test harness reads `DATABASE_URL`
(`apps/api/test/support/test-database.ts:7-11`). Never stop, remove or connect to a container
you did not start.
