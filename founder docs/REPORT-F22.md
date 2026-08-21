# F22 report — Part A refuted; Part B not started

Date: 2026-08-21

Branch: `feature/f22-currency-guard`

Result: **Part A does not confirm the brief's mechanism. Part B was not
started, as the brief explicitly says to stop when the mechanism is refuted.**
No application source, schema, migration, data row, UAT text, or dependency
was changed in this round. The committed artifacts are this report and the
named Part A screenshots.

## Part A answers

### 1. Did approval succeed?

The unit submit did succeed. The disposable demo submission was:

| Field | Value |
|---|---|
| submission | `54b330e6-e7c3-4a43-a277-c287987e3af2` |
| entity | `UNIT_A` |
| period | `2026-09` |
| template | `CASHFLOW_DEMO` |

The durable row immediately after submit was `SUBMITTED`. Its events were:

```text
               event_id               | from_state |  to_state  |                actor                 | comment | failure_code |              at
--------------------------------------+------------+------------+--------------------------------------+---------+--------------+-------------------------------
 74546a61-8bcd-42b0-951b-9a71274edab2 |            | DRAFT      | 00000000-0000-4000-8000-000000000951 |         |              | 2026-08-21 11:59:30.339438+00
 a4523235-0961-4640-9208-f4793451f036 | PROCESSING | SUBMITTED  | 00000000-0000-4000-8000-000000000952 |         |              | 2026-08-21 12:01:46.31155+00
 e86ab910-1f16-401c-bfa7-cf144f57373b | DRAFT      | PROCESSING | 00000000-0000-4000-8000-000000000952 |         |              | 2026-08-21 12:01:46.31155+00
 (3 rows)
```

The unit then claimed it and clicked approval. The exact API response was:

```text
{"error":{"code":"CURRENCY_UNRESOLVED","messageKey":"submission.error.currencyUnresolved","params":{}}}
HTTP 422
```

Approval did **not** succeed. The durable state was `UNDER_REVIEW`, not
`APPROVED`, and the approval table contained zero rows:

```text
            submission_id             | entity_code | period_code | template_code |    state     |             snapshot_id              |         submitted_at
--------------------------------------+-------------+-------------+---------------+--------------+--------------------------------------+------------------------------
 54b330e6-e7c3-4a43-a277-c287987e3af2 | UNIT_A      | 2026-09     | CASHFLOW_DEMO | UNDER_REVIEW | ebe3cc8d-9203-4c19-9710-9f5da131ec95 | 2026-08-21 12:01:46.31155+00
 (1 row)

               event_id               | from_state |   to_state   |                actor                 | comment | failure_code |              at
--------------------------------------+------------+--------------+--------------------------------------+---------+--------------+-------------------------------
 74546a61-8bcd-42b0-951b-9a71274edab2 |            | DRAFT        | 00000000-0000-4000-8000-000000000951 |         |              | 2026-08-21 11:59:30.339438+00
 a4523235-0961-4640-9208-f4793451f036 | PROCESSING | SUBMITTED    | 00000000-0000-4000-8000-000000000952 |         |              | 2026-08-21 12:01:46.31155+00
 e86ab910-1f16-401c-bfa7-cf144f57373b | DRAFT      | PROCESSING   | 00000000-0000-4000-8000-000000000952 |         |              | 2026-08-21 12:01:46.31155+00
 ada8f1e1-5862-4b3c-8a9b-bb5ab84ac2fb | SUBMITTED  | UNDER_REVIEW | 00000000-0000-4000-8000-000000000952 |         |              | 2026-08-21 12:04:55.92036+00
 (4 rows)

 approval_rows
---------------
             0
 (1 row)
```

There is a separate existing workflow limitation: `parent-demo` can read the
unit submission, but the live detail exposes zero actions and says
`Không có bước xử lý khả dụng với vai trò hiện tại.` The current controller
only supplies legal actions when the caller owns the submission entity, and
the commit service asserts the same ownership. I did not change that
state-machine/authorization behavior in F22.

### 2. What is at the coordinate?

The failing materialisation coordinate is the `CASH_OPENING` input bound to
`Dòng tiền!B32` for `UNIT_A` / `2026-09`. The exact `fact_value` and
`fact_current` evidence was:

```text
    source    | entity_code | period_code | indicator_code | source_type |  component_key  | currency_code | fact_count |        created_by        | submission_id
--------------+-------------+-------------+----------------+-------------+-----------------+---------------+------------+--------------------------+----------------
 fact_current | UNIT_A      | 2026-09     | CASH_OPENING   | INPUT       | opening-balance | VND           |          1 | seed-demo-opening-loader |
 fact_value   | UNIT_A      | 2026-09     | CASH_OPENING   | INPUT       | opening-balance | VND           |          1 | seed-demo-opening-loader |
 (2 rows)

               fact_id                |       valid_from       | currency_code |        created_by        | submission_id | snapshot_id
--------------------------------------+------------------------+---------------+--------------------------+---------------+-------------
 bd48b575-3e8b-48fc-a383-efad613c0e15 | 2026-09-01 08:00:00+00 | VND           | seed-demo-opening-loader |               |
 (1 row)
```

There were zero facts written by the failed approval:

```text
 submission_facts
------------------
                0
 (1 row)

 current_facts
---------------
             0
 (1 row)
```

The binding declarations were indeed currency-null, but that is not the same
as a null fact row. The published demo counts were:

```text
 template_code | value_type | direction | owns_fact | bindings | null_currency | declared_currency
---------------+------------+-----------+-----------+----------+---------------+-------------------
 CASHFLOW_DEMO | MONEY      | READ      | f         |        3 |             3 |                 0
 CASHFLOW_DEMO | MONEY      | READ      | t         |       49 |            49 |                 0
 CASHFLOW_DEMO | MONEY      | WRITE     | t         |       49 |            49 |                 0
 DEBT_PLAN     | MONEY      | READ      | f         |       25 |            25 |                 0
 DEBT_PLAN     | MONEY      | READ      | t         |        6 |             6 |                 0
 DEBT_PLAN     | MONEY      | WRITE     | t         |        6 |             6 |                 0
 (6 rows)
```

### 3. Which side is null?

The brief's answer is refuted on both sides:

- the seeded fact is `VND`, not `NULL`;
- no approval-written fact exists, so no approval-written null currency can be
  observed;
- the database has `currency_code NOT NULL` on `fact_value`, and the complete
  disposable database had no null or empty fact currency:

```text
 null_currency_rows | empty_currency_rows | total_fact_rows
--------------------+---------------------+-----------------
                  0 |                   0 |              87
 (1 row)

 null_currency_rows | empty_currency_rows | total_current_rows
--------------------+---------------------+--------------------
                  0 |                   0 |                 86
 (1 row)
```

The actual missing value is the currency available to the approval's pinned
materialisation. The snapshot and the only fact at the coordinate were:

```text
             snapshot_id              |        fact_watermark        |               fact_id                |       valid_from       | currency_code |        created_by        | period_code | indicator_code
--------------------------------------+------------------------------+--------------------------------------+------------------------+---------------+--------------------------+-------------+----------------
 ebe3cc8d-9203-4c19-9710-9f5da131ec95 | 2026-08-21 12:01:46+00       | bd48b575-3e8b-48fc-a383-efad613c0e15 | 2026-09-01 08:00:00+00 | VND           | seed-demo-opening-loader | 2026-09     | CASH_OPENING
 (1 row)
```

The opening fact is after the snapshot watermark, so the pinned materialiser
does not see it. With no `currencyByCell` value and no declared binding
currency, `SubmissionCommitService.currencyFor` raises
`CURRENCY_UNRESOLVED` with empty params. This is not the liquidity-report
mixed-currency guard.

### 4. What does the user see?

- The unit sees the cash-flow form remain `Đang thẩm định` /
  `UNDER_REVIEW` and the toast `Không xác định được tiền tệ gốc.` after
  approval. See
  [part-a-approval-failed-currency-unresolved.png](../f22-screenshots/part-a-approval-failed-currency-unresolved.png).
- The unit's liquidity report is usable and shows the existing empty state
  `Chưa có số liệu đã phê duyệt` / `Chưa có kỳ nào có số liệu được phê duyệt
  để hiển thị.` because this unit has no approved data. See
  [part-a-unit-report-no-approved-data.png](../f22-screenshots/part-a-unit-report-no-approved-data.png).
- The parent's default report is usable and renders the seeded approved
  `UNIT_C` period (`1 / 4`). See
  [part-a-parent-liquidity-report-seeded-period.png](../f22-screenshots/part-a-parent-liquidity-report-seeded-period.png).
- The parent can select `2026-09`; the report renders `0 / 4` and all units
  as `Chưa báo cáo`, without a currency error. See
  [part-a-parent-liquidity-report-affected-period.png](../f22-screenshots/part-a-parent-liquidity-report-affected-period.png).
- `DEBT_PLAN` for `UNIT_A` / `2026-09` loads as a normal `Bản nháp` form;
  it does not show the currency error. See
  [part-a-unit-debt-plan-loads.png](../f22-screenshots/part-a-unit-debt-plan-loads.png).
- The requested parent-approval screen could not be reached because the
  existing UI exposes no action for `parent-demo`; the limitation is captured
  at [part-a-parent-approval-action-unavailable.png](../f22-screenshots/part-a-parent-approval-action-unavailable.png),
  with the missing-step note at
  [part-a-parent-approval-not-captured.md](../f22-screenshots/part-a-parent-approval-not-captured.md).

## Rules relied on

- D24: facts retain native currency; no conversion or tolerance for ambiguity
  was introduced.
- R5: approval continues to use the server-side recalculation/materialisation
  path; no browser figure was treated as authoritative.
- D7: the approval uses its pinned derivation snapshot watermark, which is the
  boundary that exposed this finding.
- Rule #1: no existing fact was updated or deleted.
- D11: the evidence queries were tenant-scoped through the demo database's
  entity/period/template joins; no data-layer code was changed.

## What was not done

Part B was deliberately not started. The proposed publish-time guard and the
`VND` declarations in both demo templates would address a different condition
than the one measured here. The actual fix appears to involve the interaction
between demo opening-balance `valid_from` and the submission snapshot
watermark, but deciding whether to change that data/timestamp contract is not
authorized by this refutation round. No tests or delivery test were run after
Part A because there was no source change to validate and the brief says to
stop here.

No UAT update was made: this round made no product change. The disposable demo
stack was taken down before handoff; no API dev server was left running.
