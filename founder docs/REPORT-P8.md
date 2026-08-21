# P8 report — period-aware liquidity report and locale guard

Status: code and automated acceptance are complete. The required browser
acceptance is partial because the fresh demo seed already contains an approved
`UNIT_C` submission, and the attempted new approval was rejected by the
existing `CURRENCY_UNRESOLVED` path. No API or database bypass was used.

## What changed

- Added the one approved contract field, `hasApprovedData`, to
  `issuedPeriodOptionSchema`. The issuance query computes it from the liquidity
  report's existing `UNIT` + `APPROVED` + `is_current` + `CASHFLOW_DEMO`
  predicate, with the same active-hierarchy parent scope or unit actor scope.
- The SPA now defaults to the newest flagged period. When issued periods exist
  but none is flagged, it shows the Vietnamese i18n empty state and does not
  request a report for an unreportable period.
- Moved the PDF entity and period labels into `PDF_PROVENANCE_LABELS`, extended
  `tide/no-hardcoded-display-strings` only to export-generator files, and added
  the committed negative fixture and lint runner.
- Removed the unused `historyActorTechnical` key and updated the relevant UAT
  section, including the observed demo-seed mismatch.

Rules relied on: D29 (visible strings use i18n/locale tables), D11/#2 (tenant
scope is retained in the report query), and D62 for the Part D identity answer.
The single contract field and the one `apps/api/src/data/` query addition were
explicitly approved for P8; no schema, migration, state-machine, or dependency
change was made.

## Watched-red controls

The approval-state/scope fixture is
`apps/api/test/issuance.integration.test.ts`.

Green control after restoration:

```text
✓ test/issuance.integration.test.ts (11 tests) 909ms
Test Files  1 passed (1)
Tests  11 passed (11)
```

With `approved.state = 'APPROVED'` deliberately changed to
`approved.state <> 'APPROVED'`, the watched-red output was:

```text
❯ test/issuance.integration.test.ts (11 tests | 1 failed) 657ms
× period issuance against seeded PostgreSQL > flags only report periods with approved cash-flow data in the caller scope 18ms
  → expected true to be false // Object.is equality
AssertionError: expected true to be false // Object.is equality
- Expected
+ Received
- false
+ true
❯ test/issuance.integration.test.ts:426:106
Test Files  1 failed (1)
Tests  1 failed | 10 passed (11)
```

Green web control:

```text
✓ test/App.test.tsx (25 tests) 845ms
Test Files  1 passed (1)
Tests  25 passed (25)
```

With the default changed from `options.find(option => option.hasApprovedData)`
to `options[0]`, the watched-red output was:

```text
× API-backed submission shell > defaults Báo cáo to the newest issued period that has approved data 84ms
  → expected '00000000-0000-4000-8000-000000000321:…' to be '00000000-0000-4000-8000-000000000320:…' // Object.is equality
Expected: "00000000-0000-4000-8000-000000000320:00000000-0000-4000-8000-000000000601"
Received: "00000000-0000-4000-8000-000000000321:00000000-0000-4000-8000-000000000601"
❯ test/App.test.tsx:617:26
Test Files  1 failed (1)
Tests  1 failed | 24 skipped (25)
```

With the empty-state render replaced by `if (false)`, the bounded watched-red
tail was:

```text
❯ test/App.test.tsx:642:25
    640|     fireEvent.click(screen.getByRole('button', { name: 'Báo cáo' }));
    641| 
    642|     expect(await screen.findByRole('heading', { name: 'Chưa có số liệu…
        |                         ^
Test Files  1 failed (1)
Tests  1 failed | 24 skipped (25)
```

The export-generator guard's watched-red control, after disabling its
`Property` visitor, printed verbatim:

```text
Expected the export-generator label fixture to fail linting.
```

After restoration, the guard printed:

```text
Export-generator label fixture correctly fails linting.
```

## Browser evidence

The browser used the disposable Compose stack on port 8080 and the in-app
browser. The parent report's actual fresh-demo screen is captured here:

![Fresh demo report showing the existing seeded approval](/Users/zik/TIDE-p8-report-and-strings/p8-screenshots/p8-liquidity-fresh-demo-existing-approval.png)

- [p8-liquidity-fresh-demo-existing-approval.png](/Users/zik/TIDE-p8-report-and-strings/p8-screenshots/p8-liquidity-fresh-demo-existing-approval.png): actual first screen, `2026-01`, `Đơn vị C · Đã phê duyệt`, `1 / 4`.
- [p8-liquidity-fresh-demo-empty-not-captured.md](/Users/zik/TIDE-p8-report-and-strings/p8-screenshots/p8-liquidity-fresh-demo-empty-not-captured.md): expected empty state could not be captured because the seed already exposed approved data.
- [p8-liquidity-after-approval-not-captured.md](/Users/zik/TIDE-p8-report-and-strings/p8-screenshots/p8-liquidity-after-approval-not-captured.md): Unit A submit succeeded, but the approval attempt ended with the visible status `Không xác định được tiền tệ gốc.` (`CURRENCY_UNRESOLVED`).

The demo was torn down with `./tools/demo-down.sh` afterwards.

## Part D — written answer

Both mutation sites already have the event's `actor` and `tenant_id` in the
row being inserted. Runtime actors are `app_user.user_id` values, so the
correct display value is `app_user.display_name` for that tenant, with the
existing actor ID as fallback when the tenant has no display name or when the
actor is a technical seed value. The returned row does not already contain the
display name: `NULL::text AS actor_name` is a placeholder, not a value that can
be recovered from the returned projection alone. Both sites could derive it
from the actor and tenant using a tenant-scoped lookup, but that would be a
separate danger-zone change and is intentionally not part of P8.

## Required commands

- `pnpm lint`: exit 0; all boundary/design-token checks and the new export-label guard passed.
- `pnpm typecheck`: exit 0.
- `pnpm -F api test`: exit 0; 47 files, 256 tests, 263.41s.
- `pnpm -F web test`: exit 0; 20 files, 118 tests; contrast fixture passed.
- `TIDE_INGRESS_PORT=18080 ./deploy/delivery-test.sh`: exit 0; approximately 7 minutes, cleaned its cluster, namespace, registry and delivery images. The forced-queue section had transient `curl (28)` poll timeouts, then recorded `HTTP 201 then DRAFT failureCode=MIN_CASH_COMMENT_REQUIRED`, `HTTP 201 then SUBMITTED`, and an idempotent replay with the claim event replayed. It did not reproduce CI's F21 failure locally.

What could not be done: the exact fresh-empty browser witness and the post-new-
approval screenshot could not be captured for the reasons above. The brief's
claim that a fresh demo has no approved submissions is inconsistent with the
observed seeded `UNIT_C` approval. I did not change demo seed data, add a
currency field, bypass the server, or alter any committed threshold to force
those screenshots.
