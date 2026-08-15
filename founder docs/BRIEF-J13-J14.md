# J13 + J14 — brief hai vòng, chạy tuần tự

Nguồn: năm nhận xét UAT của founder, 2026-08-15. Mỗi khẳng định dưới đây đã được
đo trên stack đang chạy hoặc đọc từ mã nguồn — agent không cần kiểm lại, nhưng
**được quyền phản đối nếu thấy sai**; một brief sai tốn hơn một lần dừng.

Ngôn ngữ báo cáo: tiếng Việt hoặc tiếng Anh, tuỳ agent.

---

## Sự thật đã đo — dùng chung cho cả hai vòng

| # | Điều đã xác minh | Cách xác minh |
|---|---|---|
| 1 | `.grid-workspace__warning` **không có bất kỳ luật CSS nào** trong `apps/web/src/styles.css` | grep toàn repo, chỉ ra một kết quả duy nhất là chỗ dùng ở `GridWorkspace.tsx:427` |
| 2 | Bộ icon **không có** icon cảnh báo. Có đúng 17 tên: `activity, arrow-left, arrow-right, check, chevron-down, chevron-right, clock, close, document, grid, menu, react, refresh, search, settings, sliders, users` | `apps/web/src/components/icons.tsx` |
| 3 | PDF **bỏ mọi dòng không có binding** — nên không có tiêu đề bảng, không có tên cột, không có tên nhóm hoạt động (`I. HOẠT ĐỘNG KINH DOANH` biến mất) | `rowsForSheet` lọc theo `bindingRows`, `pdf.generator.ts:97–110` |
| 4 | XLSX **in mọi ô**, nên nó vẫn hiện `Tháng 1`…`Tháng 6` | `makeWorksheet`, `generator.ts:38–51` |
| 5 | Nhãn tháng trong cả **hai** workbook seed là nhãn **tương đối**, không phải tháng thật | `publish.ts:133` và `publish-debt-plan.ts:86` — cùng biểu thức `Tháng ${offset + 1}` |
| 6 | `XLSX.SSF.format('[$VND] #,##0', -111001010)` → `"-VND 111,001,010"`; đổi sang `'[$VND] #,##0;[$VND] -#,##0'` → `"VND -111,001,010"` | chạy thật bằng `xlsx` trong `apps/api` |
| 7 | Định dạng tiền được ghép ở **hai** chỗ trong cùng một tệp: `render.ts:66` (ô không binding) và `render.ts:82` (ô có binding) | đọc `numberFormatForCell` |
| 8 | Server **không hở**: parent PATCH ô của UNIT_A → `403 UNAUTHORISED`; parent submit → `403 UNAUTHORISED` | gọi thật vào API đang chạy, hồ sơ `…901` trạng thái `DRAFT` |
| 9 | Nhưng API trả cho parent `canEditCells: true` và `legalNextStates: ["SUBMITTED","CANCELLED"]` trên chính hồ sơ đó | cùng lần gọi trên |
| 10 | `canEditCells` được tính **chỉ theo mẫu biểu**, không theo người dùng | `submission.controller.ts:260` — `result.materialised.editable.length > 0` |
| 11 | `APPROVED → DRAFT` là đường **tạo phiên bản mới** (`versionEffect: 'NEW_VERSION'`), đúng R6 — **không phải lỗi**, đừng "sửa" | `packages/shared/src/submission.ts:44` |
| 12 | `SubmissionQueue` chỉ có lọc trạng thái + tìm kiếm tự do, không sort, lọc chạy phía client trên danh sách đã tải | `SubmissionQueue.tsx:35–55` |

**Tình trạng máy — đọc kỹ.** Stack demo của CTO đang chạy và **giữ 8080, 8081,
5432, 9000** trong suốt cửa sổ UAT. Nghĩa là:

- `tools/demo-up.sh` và `pnpm -F web dev` **sẽ không chạy được**. Đừng cố; đừng
  tắt container của người khác.
- `deploy/delivery-test.sh` chuyển được sang cổng ingress khác (`18080` đã dùng
  trước đây) — đó là lối thoát, dùng nó.
- **Nghiệm thu trên màn hình là việc của CTO, không phải của agent.** Agent chịu
  trách nhiệm test tự động và các khẳng định ở mức byte/DOM. Đây là nợ của CTO,
  đã ghi rõ ở đây để nó không bị đọc thành "agent làm chưa xong".

**Ask first — không tự quyết:** đổi máy trạng thái hồ sơ · đụng
`packages/db/`, `apps/api/src/data/`, `packages/calc-engine/` · thêm phụ thuộc
mới · bất cứ điều gì mâu thuẫn `AGENTS.md`. Thấy lỗi trong danger zone thì
**báo, không sửa**.

---

# J13 — Chứng từ xuất: tiêu đề cột và số âm

**Gói:** `apps/api`, `packages/shared`, `apps/web` (phần lưới)
**Không phải danger zone.** `apps/api/src/export/` và `apps/api/src/demo/` đều ở
vùng "đi nhanh".

## J13.1 — Số âm phải đọc được

`-VND 111,001,010` sai; phải là `VND -111,001,010`.

Sửa cách ghép định dạng ở **cả hai** chỗ trong `render.ts` (sự thật #7) thành
dạng hai nhánh `[$X] #,##0;[$X] -#,##0`. Một chỗ thôi là để lại đúng cái lỗi mà
vòng này sinh ra để xoá.

Fixture: khẳng định `formattedCellText` trên một giá trị âm cho ra chuỗi có dấu
trừ **sau** mã tiền tệ. Phải **xem nó đỏ trước khi sửa**, rồi mới commit.

## J13.2 — Tên cột là tháng thật

Hôm nay mẫu biểu tự viết `Tháng 1`…`Tháng 6` vào ô tĩnh. Đó là **cùng một sai
lầm J12 đã xoá với đơn vị tiền tệ**: nhét thứ phụ thuộc kỳ vào một mẫu biểu vốn
độc lập với kỳ. Kết luận J12 giữ nguyên hiệu lực ở đây — *nhãn kỳ thuộc về bộ
kết xuất, không thuộc về mẫu biểu.*

Việc phải làm:

1. **Bỏ nhãn tháng khỏi cả hai workbook seed** — `publish.ts` và
   `publish-debt-plan.ts` (sự thật #5). Hai, không phải một.
2. Thêm một hàm thuần vào `packages/shared`, ví dụ
   `periodOffsetToYearMonth(periodCode, offset) → { year, month }`. Đây là **một
   nơi duy nhất** giữ luật bước kỳ — cùng lý do P1 đã gộp luật bước kỳ về một
   tệp. Không trả chuỗi hiển thị: chuỗi vi phạm #10.
3. Mỗi bộ kết xuất tự vẽ dòng tiêu đề từ bản đồ `cột → periodOffset`, lấy từ
   `BindingRecord.periodOffset` (trường này **có thật**, `binding/types.ts:155`):
   - **Web**: qua khoá i18n. Đã có sẵn `common.monthLabel = 'Tháng {{month}}/{{year}}'`
     (`i18n.ts:65`) — dùng lại, đừng tạo khoá thứ hai.
   - **PDF**: qua bảng nhãn tiếng Việt của chính bộ kết xuất PDF — tiền lệ là
     `PDF_PROVENANCE_LABELS` (`pdf.generator.ts:44`), tồn tại đúng vì API không
     có runtime i18n.
   - **XLSX**: cùng nguồn nhãn với PDF.
4. **PDF phải in cả những dòng không có binding** (sự thật #3), bỏ qua dòng
   rỗng hoàn toàn. Đây không phải việc phát sinh: nó chính là cơ chế làm mất tên
   cột, và sửa nó cũng trả lại tiêu đề bảng và tên nhóm hoạt động. Nếu chỉ đặc
   cách một dòng tiêu đề thì `I. HOẠT ĐỘNG KINH DOANH` vẫn mất.

Guard: mở rộng `apps/api/test/demo-workbook.test.ts` — tệp này **đã** duyệt qua
cả hai workbook cho luật tiền tệ của J12. Thêm khẳng định: không ô tĩnh nào của
bất kỳ workbook seed nào chứa nhãn kỳ. Duyệt theo tập, đừng viết tên workbook
bằng tay.

## Nghiệm thu J13

- `pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test` xanh.
- Fixture số âm đã **được xem đỏ** trước khi sửa — dán kết quả lần đỏ vào báo cáo.
- Một test khẳng định model PDF có dòng tiêu đề mang tháng **thật** của kỳ hồ sơ,
  không phải nhãn tương đối.
- Nói rõ điều **không làm được** vì máy bị chiếm cổng.

---

# J14 — Hàng đợi hồ sơ, quyền xem, và cảnh báo

**Gói:** `apps/web`, cộng một thay đổi phạm vi nhỏ trong `apps/api/src/submission/`.
Chạy **sau khi J13 đã merge** — hai vòng cùng đụng `apps/web`.

## J14.1 — Cảnh báo dưới định mức phải nhìn thấy được

Nó không nổi vì **chưa từng được tạo kiểu** (sự thật #1), không phải vì màu nhạt.

- Tạo kiểu `.grid-workspace__warning` trong `styles.css`. Tiền lệ có sẵn:
  `.preview-alert` (khoảng dòng 934–962) đã dùng `--color-status-danger-bg/fg`.
  Dùng lại token, đừng đặt màu cứng.
- Thêm **một** icon cảnh báo vào `IconName` và `paths` của `icons.tsx` — bộ icon
  hiện **không có** cái nào (sự thật #2), nên đây là thêm mới có chủ ý.
- **Giữ nguyên** `role="alert"` và `data-testid="minimum-cash-alert"`: fixture
  của J7 bám vào testid đó.
- Sau J13, dải cảnh báo phải gọi **cùng tên tháng** với tiêu đề cột. Khoá
  `detail.minimumCashPeriod = 'Tháng {{month}}'` đang là nhãn tương đối; đổi nó
  sang `common.monthLabel` để màn hình không tự mâu thuẫn.

## J14.2 — Lọc và sắp xếp hàng đợi

Trong `SubmissionQueue.tsx`, giữ nguyên kiểu lọc phía client hiện có:

- Thêm **lọc theo kỳ**, dựng từ các `periodCode` khác nhau có trong danh sách.
- Thêm **lọc theo đơn vị**, và cho nó hiện **khi danh sách đang thấy có nhiều
  hơn một đơn vị** — suy từ dữ liệu, không suy từ vai trò. Danh sách đã được
  D62 giới hạn ở tầng API rồi, nên cách này tự đúng cho mọi vai trò và không
  nhân đôi luật phân quyền lên client.
- Bấm tiêu đề cột để sắp xếp **ba trạng thái**: tăng → giảm → bỏ sắp xếp, trả
  về đúng thứ tự mặc định ban đầu. Đặt `aria-sort` cho đúng.

Fixture bắt buộc: **lần bấm thứ ba khôi phục đúng thứ tự ban đầu.** Một test chỉ
kiểm tăng/giảm sẽ vẫn xanh khi lần bấm thứ ba làm sai — mà đó chính là phần
founder yêu cầu.

## J14.3 — Parent chỉ được xem hồ sơ đơn vị

Server đã chặn đúng (sự thật #8). Vấn đề là màn hình **mời** parent làm việc mà
server sẽ từ chối (sự thật #9, #10).

Sửa: `canEditCells` và `legalNextStates` phải tính theo **người đang gọi** —
`false` và `[]` khi `summary.entityId !== context.actor.entityId`.

Tiền lệ trong chính repo, không phải thiết kế mới: `patchDraftCells` đã so đúng
điều kiện đó (`data/submission.repository.ts:1358`), và `assertCanRead` đã rẽ
nhánh theo vai trò (`application.service.ts:230`). Vòng này chỉ nói với giao
diện cái mà server vốn đã áp dụng.

**Không** đụng `apps/api/src/data/` — đó là danger zone; thay đổi nằm ở
`apps/api/src/submission/`.

Hai fixture, hai chiều — thiếu chiều nào thì test vẫn xanh khi sai:

1. Parent mở bản nháp của một đơn vị → `canEditCells === false`, `legalNextStates === []`.
2. Chính đơn vị đó mở bản nháp của mình → `canEditCells === true`,
   `legalNextStates === ['SUBMITTED','CANCELLED']`.

Phía web: khi `canEditCells` là `false`, lưới không được ở chế độ nhập, và các
nút hành động trạng thái không được hiện.

## J14.4 — Rà soát UX/UI: **chỉ liệt kê, không sửa**

Founder yêu cầu rà soát toàn bộ. Vòng này **không** được tự ý sửa những gì tìm
thấy — sửa lan man ngay trước buổi demo là rủi ro lớn hơn cái nó vá.

Nộp `founder docs/UX-FINDINGS.md`: mỗi phát hiện một dòng, kèm màn hình, mức độ
(chặn demo / khó chịu / vụn vặt), và **một câu** đề xuất. Bắt buộc phủ ít nhất:
hàng đợi hồ sơ, chi tiết hồ sơ, báo cáo thanh khoản, màn hình thiết kế mẫu biểu.
Ưu tiên: trạng thái rỗng, thông báo lỗi, thứ tự tab bàn phím, tương phản màu,
và chuỗi hiển thị nào còn cứng (#10). CTO chọn cái nào sửa.

## Nghiệm thu J14

- `pnpm lint && pnpm typecheck && pnpm -F web test && pnpm -F api test` xanh.
- Fixture "bấm lần ba" đã được **xem đỏ** trước khi sửa.
- Hai fixture phân quyền có mặt cả hai chiều.
- `UX-FINDINGS.md` đã nộp.
- Nói rõ điều không làm được vì máy bị chiếm cổng.

---

## Trước khi hand back — cả hai vòng

```bash
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

Tiến trình `dev` bỏ quên sẽ thành `pg-boss` worker thứ hai và ăn job export của
người khác. Chuyện đó đã xảy ra và tốn ba vòng để tìm ra.
