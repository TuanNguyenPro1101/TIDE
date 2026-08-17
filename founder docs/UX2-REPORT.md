# UX2 evidence

Date: 2026-08-17  
Branch: `feature/ux2`  
Worktree: `/Users/zik/TIDE-ux2`

## Result

UX2 is implemented without a migration, dependency, or change to the events
endpoint, `submission_event`, `audit_log`, `packages/db/`,
`apps/api/src/data/`, or the calculation engine.

### Part A — history

`collapseProcessingHistory` is a pure function exported from
`apps/web/src/features/submissions/SubmissionDetail.tsx`. It collapses any
adjacent `X → PROCESSING → Y` pair into `X → Y`, including an array whose two
same-timestamp events arrive in reverse order. It keeps the non-null comment
once and leaves histories without `PROCESSING` unchanged. The component maps
the display table over the collapsed result; the API still returns both audit
events.

### Part B — layout

- The administration split is now `1.05fr` for `Các kỳ` and `0.95fr` for `Lịch làm việc`.
- The tables have separate minimum widths: 640px and 520px.
- Template creation fields reserve the same error row, so an inline duplicate-code error does not move the input baseline.

### Part C — calendar

`GET /administration?month=YYYY-MM` is validated by the shared contract. The
default is the month of the newest issued period; an explicit selector reloads
the same endpoint. The existing administration repository is unchanged; the
service applies the selected month to its calendar result, because the brief
explicitly kept `apps/api/src/data/` out of scope.

Live payload measurement through `http://localhost:8080`:

| Condition | Bytes | Calendar rows | First / last date |
|---|---:|---:|---|
| Before UX2, brief measurement, `parent-demo`, old tree `079fc15` | 57,606 | 365 | 2026-01-01 / 2026-12-31 |
| UX2 default, `parent-demo`, issued period 2026-03 | 20,666 | 31 | 2026-03-01 / 2026-03-31 |
| UX2 explicit `?month=2026-03`, same account and stack | 20,666 | 31 | 2026-03-01 / 2026-03-31 |

The live UX2 measurement used the worktree Compose stack (`tide-ux2`),
`parent-demo`, the issued 2026-03 period, localhost ingress, macOS `arm64`,
and was taken on 2026-08-17. Fiscal year display remains `2026`.

## Watched-red evidence

Each new test was run before its implementation and failed for the intended
missing behavior.

### History collapse

Command: `pnpm -F web exec vitest run test/historyDisplayRows.test.ts`

```text
❯ test/historyDisplayRows.test.ts (3 tests | 3 failed)
× ... collapses ... → (0 , collapseProcessingHistory) is not a function
× ... backwards → (0 , collapseProcessingHistory) is not a function
× ... no processing ... → (0 , collapseProcessingHistory) is not a function
```

### Administration selector

Command: `pnpm -F web exec vitest run test/administration.test.tsx`

```text
× ... offers a month selector ...
  → Unable to find an accessible element with the role "combobox" and name "Tháng của lịch"
```

### Calendar API integration

With the service filter deliberately removed, the integration guard failed:

```text
× ... scopes the default calendar ... → expected [ …(365) ] to have a length of 28 but got 365
Expected 28, Received 365
```

### Calendar API client

With the query deliberately ignored, the client guard failed:

```text
× ... passes the selected calendar month ...
  → expected '/api/administration' to be '/api/administration?month=2026-03'
Expected: "/api/administration?month=2026-03"
Received: "/api/administration"
```

## Browser evidence

All three captures are 1440×900:

- [collapsed submit history](ux2-evidence/history-submit-collapsed.png)
- [administration calendar month](ux2-evidence/administration-calendar-month.png)
- [template create-field baseline](ux2-evidence/template-create-field-baseline.png)

UAT step 18 was run manually as `unit-a-demo`: submit with the minimum-cash
justification, receive, approve, open `Lịch sử xử lý`, and verify one
`Bản nháp → Đã nộp` row carries the justification once. `Đang tính toán` was
absent from the submission detail screen.

`founder docs/UAT.md` §2.13 now documents the one-month calendar, its default,
the `Tháng của lịch` selector, and the fact that 2027 dates must not be
invented.

## Gates

All passed on this worktree:

```text
pnpm lint
pnpm typecheck
pnpm test
pnpm migration-check
pnpm licence-check
pnpm dep-check
pnpm container-licences
```

The root test gate completed with 76 database tests, 233 API tests, 96 web
tests, 57 calc-engine tests, 23 grid tests, and 14 shared tests passing. The
first unsandboxed attempt was blocked by the tool sandbox with
`connect EPERM 127.0.0.1:5432`; the same gate was rerun with local PostgreSQL
access and passed.

`migration-check` reports 22 migrations and the existing single
`0001_init/A3` exemption. No new exemption was added.

## Could not do

I did not push or read founder-owned remote CI, so this report is local
evidence only. I did not invent or validate 2027 holiday data; selecting an
unknown calendar year was intentionally not part of the UAT run. The worktree
demo stack is disposed separately before hand-off.
