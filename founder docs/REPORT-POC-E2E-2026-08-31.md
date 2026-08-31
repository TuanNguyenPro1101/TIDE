POC_E2E_SHA=84caf1c
POC_E2E_DEMO_UP=PASS
POC_E2E_DEMO_DOWN=PASS
POC_E2E_STEPS_WALKED=59/63
POC_E2E_STEPS_FAILED=1,25
POC_E2E_UAT_DISAGREEMENTS=DOC-01,DOC-02,DOC-03,DOC-04,DOC-05
POC_E2E_LOGO=FAIL
POC_E2E_TYPED_NUMBER_SURVIVES=PASS
POC_E2E_D65_BLOCKED_BEFORE_REFRESH=PASS
POC_E2E_DEBT_PLAN_EMPTY_BEFORE_APPROVAL=PASS
POC_E2E_EXPORTS=FAIL
POC_E2E_MACHINE_PROJECTOR_NETWORK=NOT_TESTED
POC_E2E_NOT_CAPTURED=3,6,17,22,27,32,33,39,52,59,61,62,63
POC_E2E_SOURCE_CHANGES=NONE
POC_E2E_URL=http://localhost:8080/
POC_E2E_VIEWPORT=1440x900

# Result

This was a partial walk of the frozen PoC, not an A1.3 sign-off. The main
submission, approval, consolidation, linked-form, reporting, authoring, queue,
administration, dashboard and account-card paths were exercised through the
Codex in-app Browser. Two product witnesses failed and several narrow witnesses
were not capturable at normal speed. I did not change any product source file.

The founder's real demo machine, projector and network leg was **not tested**.
That remains A1.3 and this run does not replace it.

## Setup and baseline

- Worktree: `TIDE-poc-e2e`, checked out at `84caf1c` from `poc-demo-2`.
- Node inside the demo image: `v22.18.0`.
- `./tools/demo-up.sh` exited `0`; every preflight line was `PASS`.
- The wrapper printed and I opened exactly `http://localhost:8080/`.
- The wrapper issued 20 submissions over `2026-03` and `2026-09`; the initial
  submission state was `Bản nháp`.
- Browser viewport was `1440x900`.
- `./tools/demo-down.sh` completed successfully and removed this worktree's
  Compose volumes and network. The founder's primary stack was not stopped.

## Step-by-step record

Status meanings are observed UI outcomes. A PASS does not imply a dedicated
capture: any step without one is listed in `POC_E2E_NOT_CAPTURED` and has an
explicit note in the artifact directory. `NOT CAPTURED` is deliberately not a
pass; its reason is recorded there.

| Step | Result | What I actually saw |
|---:|---|---|
| 1 | FAIL | The sign-in card showed a blue square with a white `T` beside `TIDE`, not the full TIDE logo. See `step-01-sign-in-card.png`. |
| 2 | PASS | `unit-a-demo` returned to the SPA with `Hồ sơ`, `Danh sách hồ sơ`, and the unit-only navigation. |
| 3 | PASS | The queue contained `Đơn vị A · UNIT_A · Dòng tiền Demo · Tháng 03/2026 · Hồ sơ đơn vị · Bản nháp`. |
| 4 | PASS | The detail heading was `Đơn vị A`, with `Dòng tiền Demo`, `Tháng 03/2026`, `Hồ sơ đơn vị`, and `Bản nháp`. |
| 5 | PASS | The grid showed column A plus B–G with real headers `Tháng 03/2026` through `Tháng 08/2026`; no relative `Tháng 1` labels. |
| 6 | PASS | The expected labels, input rows, calculated rows, locked source rows and child rows were visible. |
| 7 | PASS | Before input I saw `B23=-111.001.010`, `B25=-111.001.010`, `B26=4.110.998.990`, `B29=889.002.023`, and a six-month warning. |
| 8 | PASS | After typing raw `1000000000`, the grid displayed `1.000.000.000` in B7. See `step-08-number-locale-after-enter.png`. |
| 9 | PASS | Without saving, B12 became `1.000.000.000`, B25 `888.998.990`, B26 `5.110.998.990`, B29 `0`, and C26 remained `4.998.997.977`; the warning reduced to five months. |
| 10 | PASS | B7=`2000000000` removed the warning; clearing B7 restored the six-month warning. |
| 11 | PASS | The draft-save status read `Đã lưu nội dung hồ sơ.` and reopening the March A form showed B7=`1.000.000.000` and B26=`5.110.998.990`. |
| 12 | PASS | C4 changed to the saved B26 and the next closing chain changed with it. |
| 13 | PASS | B32 was left blank; it was treated as valid and the form later reached approval. |
| 14 | PASS | Submit opened the required explanation with the named months; empty confirmation was refused with `Vui lòng nhập nhận xét giải trình trước khi gửi duyệt.` |
| 15 | PASS | The supplied explanation was accepted and the badge became `Đã nộp`. |
| 16 | PASS | `Nhận xử lý` eventually showed `Đang xử lý` / `Đang thẩm định`. |
| 17 | PASS | The parent view of a unit submission had no approval action; owner approval exposed the optional-note dialog. Empty owner approval was accepted. |
| 18 | PASS | `Lịch sử xử lý` showed the explanation on the `Đã nộp` transition. |
| 19 | PASS | The approval record named `Trần Thị Bình`, showed a real time, version `1`, a snapshot UUID, and the immutability text. |
| 20 | PASS | Unit C approval named `Phạm Thị Dung` and retained the optional approval note. |
| 21 | PASS | Unit A's derived-period form opened with real headers `Tháng 09/2026` through `Tháng 02/2027`. |
| 22 | PASS | I entered B7=`1.000.000.000`, supplied the required explanation for the remaining low months, and completed owner approval. |
| 23 | PASS | The derived form ended `Đã phê duyệt` / `Đã hoàn tất`, with actor `Trần Thị Bình`, version `1`, and a pinned snapshot. |
| 24 | PASS | Excel export showed `Đã tạo tệp.`; `/Users/zik/Downloads/tide-897e3796-e939-47f7-9c47-0e40341dba78.xlsx` was a Microsoft Excel 2007+ file beginning `PK`, and it opened in WPS Office. |
| 25 | FAIL | PDF export showed `Đã tạo tệp.`, began `%PDF-1.7`, opened as a rendered one-page PDF in Preview, and contained the real months, groups, Vietnamese labels and actor. However numeric values used commas (`VND 4,222,000,000`, `VND -111,001,010`) where UAT requires dots. See `step-25-pdf-opened-preview.jpg`. |
| 26 | PARTIAL | B26 provenance showed `closing-balance`, amount, technical actor and time; B4 showed two components. B32 said it had no source data, so the requested `legacy-coefficient` witness was not available. |
| 27 | PASS | `DEBT_PLAN` opened with the correct sheet name and six real period columns. |
| 28 | PASS | Unit B's March `DEBT_PLAN` before cash-flow approval had B4 and B6 blank while the seeded buffer remained. |
| 29 | PASS | Unit A's linked plan showed B4=`5.110.998.990`, B5=`5.000.001.013`, B6=`0`, matching this run's approved cash-flow result. |
| 30 | PASS | `DEBT_PLAN` submitted without asking for a second explanation. |
| 31 | PARTIAL | B10 was the editable drawdown row, B11 was locked source data, B12 showed the formula shape and B14 the difference; because the plan had already been submitted, I did not edit B10. No interest row appeared. |
| 32 | NOT CAPTURED | The fresh database already exposed seeded approved Unit C data for January, so the required “no approved data” empty state could not occur. The first report instead showed `1 / 4`. |
| 33 | PASS | The parent report defaulted to the latest period with approved data, September 2026. |
| 34 | PASS | The partial report showed approved Unit A and `1 / 4`; the other units were `Chưa báo cáo`. |
| 35 | PASS | After A, B, C and the parent unit submission were approved, March showed `4 / 4`; the total need row matched the four visible unit rows. |
| 36 | PASS | Unit A saw exactly one report row and `1 / 1`, with its own figures rather than the group total. |
| 37 | PASS | Creating a duplicate `CASHFLOW_DEMO` showed the inline field error `Mã mẫu biểu này đã tồn tại. Hãy chọn mã khác.` |
| 38 | PASS | `KE_HOACH_DAU_TU` opened as a blank editor, not a copied cash-flow layout. |
| 39 | PARTIAL | Labels, two indicator bindings, a column band with period offsets and an entered formula expression were exercised. Typing `=1+1` visibly produced `2`, but the authoring flow did not expose or preserve a formula witness after saving; it was not claimed as PASS. |
| 40 | PASS | The new template published and showed `Đã phát hành · chỉ xem`. It was local demo data and was removed with the demo volume. |
| 41 | PASS | Parent opened a Unit A draft as `Chỉ xem`; no processing action was available. The page also showed an unexpected March–August warning on a January form; this is reported below. |
| 42 | PASS | Unit B entered B7=`1.000.000.000`, supplied the explanation and reached `Đã nộp`. |
| 43 | PASS | Parent saw the Unit B form as `Chỉ xem` with only `Nhận xử lý`, not `Phê duyệt` or `Lưu bản nháp`. |
| 44 | PASS | After receive, the parent action rail had `Trả lại` and still no `Phê duyệt`. |
| 45 | PASS | Empty return confirmation was refused; the supplied return reason appeared in history. |
| 46 | PASS | Unit B could reopen the returned form, edit/resubmit it and complete owner approval; Unit A's queue never showed Unit B. |
| 47 | PASS | Unit and parent queues exposed status/period/search controls and period options based on visible submissions. |
| 48 | PASS | The unit queue had no unit filter; the parent queue did. |
| 49 | PASS | The period sort sequence was ascending, descending, then exactly the original order. |
| 50 | PASS | Parent administration showed the three read-only sections and the read-only description. |
| 51 | PASS | Units, `DEMO_2026`, three `100%`/`FULL` edges, four named users, fiscal year `2026`, and the September calendar were visible; changing the calendar selector to August loaded August dates. |
| 52 | PASS | No write input or save action appeared on the administration page; the month selector was the only control. |
| 53 | PASS | Unit navigation had no `Quản trị` entry, so the unit could not open administration through the UI. |
| 54 | PASS | September dashboard showed `Hồ sơ quá hạn: 0`, positive `6 ngày làm việc`, 9 drafts and 1 approved after this walk's approvals. |
| 55 | PASS | March dashboard showed 5 overdue records with `-123 ngày làm việc`; no `Đang tính toán` count was shown. |
| 56 | PASS | Processing count was zero on both checked periods; no false `Đang tính toán` label appeared. |
| 57 | PASS | The untouched unit-A account button had the accessible name `Mở thông tin tài khoản của Trần Thị Bình`. |
| 58 | PASS | Hover opened a card with `Trần Thị Bình`, `Đơn vị A`, `UNIT_A`, and `Người duyệt đơn vị`, plus `Đăng xuất` inside the card. |
| 59 | PARTIAL | Escape closed the card and returned focus to the account button without logging out. Repeated Codex Browser Tab attempts did not advance focus or produce a keyboard-opened card, so that half was not claimed. |
| 60 | PASS | Unit C's card showed a different real identity: `Phạm Thị Dung`, `Đơn vị C`, `UNIT_C`, `Người duyệt đơn vị`. |
| 61 | NOT CAPTURED | On normal speed, the attempted Unit B September submit was still `Bản nháp` at 120 ms and had become `Đã nộp` by the next observation; the `Đang tính toán` state and message were never visible. |
| 62 | NOT CAPTURED | The forced client/server timing setup was not run in this walk, so the recovered-draft `MIN_CASH_COMMENT_REQUIRED` banner was not observed. |
| 63 | NOT CAPTURED | This depends on step 62 and was not inferred. |

## D65 consolidated path

The three unit cash-flow submissions used B7 values A=`1,000,000,000`,
B=`1,000,000,000`, and C=`2,000,000,000`; therefore the child-sum witness was
`B35=4,000,000,000`, not the older plan document's `7,000,000,000` example.

- Before refresh, the consolidated screen showed `Đủ 3/3 đơn vị · Cần làm mới
  dữ liệu hợp nhất`, no pinned rows, all three approved units in the missing
  list, a refresh button, and no legal submit action. This is why
  `POC_E2E_D65_BLOCKED_BEFORE_REFRESH=PASS`.
- After refresh it showed `Đã pin 3/3 đơn vị · Sẵn sàng gửi duyệt`, with
  `UNIT_A · phiên bản 1`, `UNIT_B · phiên bản 1`, `UNIT_C · phiên bản 1`, and
  `Không còn đơn vị thiếu hồ sơ.`
- After submit → receive → approve, the consolidated record showed
  `Đã phê duyệt`, `Đã hoàn tất`, actor `Nguyễn Văn An`, version `1`, a snapshot
  UUID, and the three pins. `step-D65-b35-child-sum.png` shows the B35 sum.

The initial D65 `0/3` state and the intermediate `1/3` state were not captured,
because the walkthrough approved the three units before opening the consolidated
record. I did not reset the stack to manufacture those states.

## Final verification

- `pnpm lint`: PASS.
- `pnpm typecheck`: PASS.
- `DATABASE_URL=postgresql://tide:tide_dev_password@127.0.0.1:15432/tide pnpm -F api test`: PASS — 54 test files and 287 tests.
- An earlier API-test invocation after the first teardown tried the default
  `127.0.0.1:5432` and was blocked by `ECONNREFUSED`; it was not used as product
  evidence. The isolated-Compose rerun above passed.

## Findings

1. The sign-in card does not show the required full TIDE logo; it shows the old
   blue-square `T` mark.
2. PDF export is structurally valid and opens in Preview, but its number
   formatter emits comma grouping instead of the UAT-required Vietnamese dot
   grouping. This makes the detailed export witness fail even though the file
   is not an error page.
3. The authoring UI can evaluate a typed formula expression, but this run could
   not establish a persisted formula after save/publish. The new template was
   published with visible labels, bindings, a band and a displayed numeric
   result; no formula PASS is claimed.
4. The January Unit A draft view displayed a March–August low-cash warning,
   which does not match the January form heading.

## Document disagreements and traps

- `DOC-01`: `PLAN-PoC-Pilot.md` §A2 is a 10-item founder demo story while
  `UAT.md` defines 63 numbered browser steps plus D65. The documents do not
  describe the same running order or coverage boundary; this report followed
  UAT for the numbered record and used A2 as the high-level story.
- `DOC-02`: §A2.8 and the historical UAT witness quote fixed linked values
  `B4=4.910.998.990` and `B6=89.002.023`, while the current step-8 input and
  this run produced `B4=5.110.998.990` and `B6=0`. The historical figures are
  not silently substituted into the live observation.
- `DOC-03`: UAT step 13 explicitly allows B32 to remain blank, but step 26
  asks for a `legacy-coefficient` provenance witness on that same cell. With
  B32 blank, the product correctly displayed no source; the two instructions
  do not provide one consistent path to that witness.
- `DOC-04`: UAT step 32 asks for a clean no-approved-data state, while the seed
  includes an approved Unit C January submission and UAT's own P8 observation
  records that conflict. The empty-state witness remains unavailable.
- `DOC-05`: Step 30 submits `DEBT_PLAN`, then step 31 asks to inspect B10 as an
  input. After submission the form is read-only, so the sequence cannot prove
  editability in the same run without moving step 31 earlier.

## Not captured

The artifact directory contains one evidence file per captured witness and
explicit `*-not-captured` notes for the gaps. The normal-speed processing
attempt did not show `PROCESSING`; no API call or forced timing configuration
was used to manufacture it. The keyboard Tab result is also left unclaimed.

## Cleanup and limits

Before teardown, the required checks found no stray `tsx.*src/main.ts` or
`node.*apps/api` process and one pg-boss client address only:

```text
client_addr | count
------------+------
172.19.0.4  | 4
```

The report was produced from the frozen demo worktree and committed on a local
evidence branch only. No commit was made to `main`, no merge or push occurred,
and no source file was edited. The real demo machine/projector/network test is
still outstanding.
