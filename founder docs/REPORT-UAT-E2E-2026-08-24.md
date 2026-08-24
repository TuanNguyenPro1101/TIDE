# UAT E2E — ba đơn vị con, hồ sơ UNIT của TCT và một hồ sơ hợp nhất

Ngày chạy: 2026-08-24
Product revision: `be94764` (`main` khi bắt đầu lượt)
Branch ghi nhận: `feature/uat-e2e-4-units`
Runtime: Node `v22.18.0` trong image
Browser: Codex in-app Browser, viewport `1280×720`
Kỳ chạy: `2026-03`
URL in bởi `demo-up.sh`: `http://localhost:8080/`
URL thực sự dùng trong browser: `http://localhost:8080/`

## Kết luận

Lượt UAT A–E **PASS có finding**.

- Ba hồ sơ đơn vị A/B/C đi qua gửi → trả lại → sửa → gửi lại → tự phê duyệt.
- Hồ sơ `UNIT` của Tổng công ty tồn tại và parent tự gửi → nhận xử lý → phê duyệt.
- Trước refresh, hồ sơ hợp nhất không pin đơn vị nào dù A/B/C đã duyệt.
- Sau `Làm mới dữ liệu hợp nhất`, hệ thống pin đúng cả ba phiên bản 1, danh sách
  thiếu trống, và B35 hiển thị đúng `7.000.000.000`.
- Parent phê duyệt hồ sơ hợp nhất thành công.
- Báo cáo thanh khoản đạt `4 / 4`; tổng tháng 03 là `1.571.002.024 VND`.
- `DEBT_PLAN`, provenance, Excel/PDF và progress board đều đã được kiểm tra.

Finding của kịch bản: với số liệu B/C đã pre-commit, số dư vẫn cao hơn định mức,
nên `Gửi duyệt` chuyển thẳng sang `Đã nộp` và không hiện hộp thoại giải trình.
Kiểm tra empty-comment chỉ tái hiện được ở `UNIT_A`. Tôi không đổi số liệu để
ép một control không phù hợp với điều kiện đã cho.

## Chuẩn bị và nhận dạng stack

`./tools/demo-up.sh` hoàn tất với preflight:

```text
demo-preflight: PASS — Node v22.18.0
demo-preflight: PASS — issuance contract thật đúng end state 2026-03 + 2026-09, 20 hồ sơ trên 2 mẫu biểu, tất cả DRAFT
demo-preflight: PASS — Keycloak issuer http://keycloak.localhost:8081/realms/tide
demo-preflight: PASS — API Compose healthy
demo-preflight: PASS — web Compose healthy

TIDE DEMO READY
URL: http://localhost:8080/
Login parent-demo: tide-demo-password
Login unit-a-demo: tide-demo-password
Login unit-b-demo: tide-demo-password
Login unit-c-demo: tide-demo-password
Periods: 2026-03, 2026-09
```

Body health, không chỉ status code:

```text
localhost:
{"status":"ok","service":"web","version":"be94764"}
127.0.0.1:
{"status":"ok","service":"web","version":"be94764"}
api:
{"status":"ok","service":"api","version":"be94764"}
```

Vì vậy URL in và URL thực sự dùng trả cùng một body/revision; không có dấu hiệu
server cũ trả lời một địa chỉ khác.

## Phần A — ba đơn vị con

Điều kiện chung cho cả ba: `unit-x-demo`, `CASHFLOW_DEMO`, `2026-03`, browser
1280×720. Các giá trị được gõ không có dấu chấm phân cách.

| Đơn vị | B7 | B8 | B12 thấy trên màn hình | B26 thấy trên màn hình | Người duyệt / phiên bản |
|---|---:|---:|---:|---:|---|
| `UNIT_A` | 1.000.000.000 | 200.000.000 | 800.000.000 | 4.910.998.990 | Trần Thị Bình / 1 |
| `UNIT_B` | 2.000.000.000 | 300.000.000 | 1.700.000.000 | 5.911.997.981 | Lê Văn Cường / 1 |
| `UNIT_C` | 4.000.000.000 | 500.000.000 | 3.500.000.000 | 7.812.996.972 | Phạm Thị Dung / 1 |

Mỗi đơn vị đều nhập B32 `100.000.000` và lý do tiếng Việt; sau parent trả lại,
đổi B32 thành `120.000.000`, cập nhật lý do, gửi lại và tự phê duyệt. Parent là
người nhận xử lý ở giữa vòng; parent không phê duyệt thay cho đơn vị.

### Empty-comment control

Ở `UNIT_A`, bấm `Gửi duyệt` rồi xác nhận khi ô nhận xét trống hiện đúng:

```text
Vui lòng nhập nhận xét giải trình trước khi gửi duyệt.
```

Sau khi điền giải trình, hồ sơ chuyển `Đã nộp`.

Ở `UNIT_B` và `UNIT_C`, với đúng các số liệu trong brief, số dư cuối kỳ lần
lượt `5.911.997.981` và `7.812.996.972`, cao hơn định mức tương ứng
`4.800.002.026` và `4.600.003.039`. Vì không có cảnh báo dưới định mức, gửi
được thực hiện trực tiếp và không có hộp thoại nhận xét bắt buộc. Đây là finding
của fixture/kịch bản, không phải lỗi sản phẩm; không thay đổi input để làm control
đỏ giả tạo.

### Witness A

Tất cả ảnh form/browser trong bảng này là `1280×720`.

| Bước | Witness |
|---|---|
| A2 — UNIT_A B12/B26 | `e2e-a2-unit-a-b26.png` |
| A3 — UNIT_A warning/reason | `e2e-a3-unit-a-adjustment-reason.png` |
| A4 — UNIT_A empty comment | `e2e-a4-unit-a-empty-comment.png` |
| A4 — UNIT_A đã nộp | `e2e-a4-unit-a-submitted.png` |
| A5/A6/A7 — UNIT_A | `e2e-a5-unit-a-returned.png`, `e2e-a6-unit-a-edited-reason.png`, `e2e-a6-unit-a-resubmitted.png`, `e2e-a7-unit-a-approved.png` |
| A2/A3/A4/A5/A6/A7 — UNIT_B | `e2e-a2-unit-b-b26.png`, `e2e-a3-unit-b-adjustment-reason.png`, `e2e-a4-unit-b-submitted-no-comment-required.png`, `e2e-a5-unit-b-returned.png`, `e2e-a6-unit-b-edited-reason.png`, `e2e-a6-unit-b-resubmitted.png`, `e2e-a7-unit-b-approved.png` |
| A2/A3/A4/A5/A6/A7 — UNIT_C | `e2e-a2-unit-c-b26.png`, `e2e-a3-unit-c-adjustment-reason.png`, `e2e-a4-unit-c-submitted-no-comment-required.png`, `e2e-a5-unit-c-returned.png`, `e2e-a6-unit-c-edited-reason.png`, `e2e-a6-unit-c-resubmitted.png`, `e2e-a7-unit-c-approved.png` |

## Phần B — hồ sơ UNIT của Tổng công ty

Đã tìm thấy đúng hồ sơ `Tổng công ty · Dòng tiền Demo · Tháng 03/2026 · Hồ sơ
đơn vị`, phân biệt với `Hồ sơ hợp nhất`. Parent nhập B7 `8.000.000`, gửi với
giải trình vì cảnh báo dưới định mức, bấm `Nhận xử lý`, rồi tự bấm `Phê duyệt`.

Kết quả màn hình: `Đã phê duyệt`, người duyệt `Nguyễn Văn An`, phiên bản `1`.

Witness: `e2e-b-parent-unit-submitted.png` và
`e2e-b-parent-unit-approved.png` (`1280×720`).

## Phần C — refresh, kiểm tra số hợp nhất và phê duyệt

### C1 — trước refresh

Điều kiện: `parent-demo`, `CASHFLOW_DEMO`, `2026-03`, browser `1280×720`.

- `Đơn vị đã đưa vào`: `Chưa có hồ sơ đơn vị được pin.`
- `Đơn vị còn thiếu`: `UNIT_A · Đã phê duyệt`, `UNIT_B · Đã phê duyệt`,
  `UNIT_C · Đã phê duyệt`.

Điều này xác nhận approval state không tự pin dữ liệu vào hồ sơ hợp nhất.

Witness: `e2e-c1-consolidated-before-refresh.png`.

### C2 — sau refresh

Sau khi bấm `Làm mới dữ liệu hợp nhất`:

- `Đơn vị đã đưa vào`: `UNIT_A · phiên bản 1`, `UNIT_B · phiên bản 1`,
  `UNIT_C · phiên bản 1`;
- `Đơn vị còn thiếu`: `Không còn đơn vị thiếu hồ sơ.`.

Giả thuyết trong brief **được xác nhận**.

Witness: `e2e-c2-consolidated-after-refresh.png`.

### C3 — số hợp nhất

Trên dòng `Thu từ khách hàng · đơn vị con` (`B35`), màn hình hiển thị:

```text
7.000.000.000
```

Đây đúng bằng `1 + 2 + 4` tỷ; không có đơn vị bị rơi hoặc bị cộng đôi.
`B36` không có số liệu ở lượt này.

Witness: `e2e-c3-consolidated-7-billion.png`.

### C4/C5 — parent approval cấp hai

Parent gửi hồ sơ hợp nhất với giải trình, hồ sơ chuyển `Đã nộp`, sau đó parent
`Nhận xử lý` → `Phê duyệt` → xác nhận. Trạng thái cuối là `Đã phê duyệt`, người
duyệt `Nguyễn Văn An`, phiên bản `1`.

Witnesses: `e2e-c4-consolidated-submitted.png` và
`e2e-c5-consolidated-approved.png`.

## Phần D — báo cáo thanh khoản

Điều kiện: `parent-demo`, `Báo cáo`, `2026-03`, browser `1280×720`.

Màn hình hiển thị `Đơn vị đã báo cáo 4 / 4` và bốn trạng thái đều là
`Đã phê duyệt`: `PARENT`, `UNIT_A`, `UNIT_B`, `UNIT_C`.

Dòng tổng `Tổng nhu cầu vốn bổ sung`:

| Tháng | Tổng trên màn hình |
|---|---:|
| 03/2026 | 1.571.002.024 VND |
| 04/2026 | 1.789.003.047 VND |
| 05/2026 | 2.009.004.076 VND |
| 06/2026 | 2.231.005.111 VND |
| 07/2026 | 2.455.006.152 VND |
| 08/2026 | 2.681.007.199 VND |

Tháng 03 tự đối chiếu: parent `1.482.000.001` + UNIT_A `89.002.023` + B `0`
+ C `0` = `1.571.002.024`.

Witness: `e2e-d1-liquidity-4-of-4.png`.

## Phần E — hạ nguồn

### E1 — DEBT_PLAN

`UNIT_A · Kế hoạch vay – trả nợ · Tháng 03/2026` hiển thị:

- B4 `Số dư tiền cuối kỳ · từ biểu mẫu dòng tiền` = `4.910.998.990`;
- B5 định mức = `5.000.001.013`;
- B6 nhu cầu vốn = `89.002.023`.

Witness: `e2e-e1-debt-plan-unit-a.png`.

### E2 — provenance

Chọn `CASHFLOW_DEMO!B26` mở `Nguồn hình thành số liệu`:

- tổng ô `4.910.998.990 VND`;
- mã thành phần `closing-balance`;
- đang dùng `4.910.998.990 VND`.

Witness: `e2e-e2-provenance-b26.png`.

### E3 — Excel và PDF

Đã tải hai artefact ra Downloads, tuyệt đối không đưa vào repository:

- Excel: `/Users/zik/Downloads/tide-6402d38f-56e9-43f3-9fc8-72c064e42805.xlsx`;
  đã mở bằng WPS Office. Witness app capture: `e2e-e3-excel-open-wps.png`.
- PDF: `/Users/zik/Downloads/tide-213be321-6b21-44e3-a1e0-0a4700ca76af.pdf`;
  đã mở bằng Preview, tiêu đề tài liệu và các giá trị PDF đọc được qua cây trợ
  năng. Witness app capture: `e2e-e3-pdf-open-preview.png`.

Ảnh WPS là capture ứng dụng `470×295`; ảnh Preview là capture ứng dụng
`1253×768`. Đây không phải viewport browser.

### E4 — progress board

Mặc định board chọn `Tháng 09/2026`, đúng kỳ dẫn xuất và chưa có hoạt động:

- Bản nháp: `10`;
- Đã phê duyệt: `0`;
- Hồ sơ quá hạn: `0`.

Sau khi đổi bộ lọc sang `Tháng 03/2026`:

- Bản nháp: `5`;
- Đã nộp: `0`;
- Đang xử lý: `0`;
- Đã trả lại: `0`;
- Đã phê duyệt: `5`;
- Đã hủy: `0`;
- Hồ sơ quá hạn: `5`.

Thao tác tương đương với người trình diễn là 2 click: mở native select và chọn
`Tháng 03/2026`. Việc board mặc định mở trên kỳ 09 không phải lỗi trong demo.

Witnesses: `e2e-e4-progress-default-2026-09.png` và
`e2e-e4-progress-march-5-approved.png`.

## Findings không sửa

1. Approval của hồ sơ hợp nhất và refresh/pin là hai việc khác nhau. Có thể
   approve một hồ sơ hợp nhất rỗng, nhưng để báo cáo có số liệu phải refresh sau
   khi ba đơn vị đã duyệt. Đây là hành vi quan trọng cần nói đúng trên sân khấu;
   không sửa trong lượt UAT.
2. Control “empty comment phải bị từ chối” không áp dụng với B/C khi dùng đúng
   số liệu brief, vì hai số dư không thấp hơn định mức. Đây là giới hạn của
   fixture/kịch bản, không ép input khác và không sửa sản phẩm.
3. Bộ lọc kỳ trong UI còn liệt kê `2026-01`/`2026-02` bên cạnh `2026-03` và
   `2026-09`; lượt chạy không dùng các kỳ đó. Không tự ý sửa vì không phải điều
   kiện dừng của brief.

Không sửa product code, config, seed, migration, dependency, threshold hay
tag. Các rule liên quan được giữ nguyên: server recalculation trước approval
(R5), approved data immutable (R6), và không hardcode display strings (D29).

## Không làm được / giới hạn

- Không có bước nào trong điều kiện dừng C1–D1 bị fail.
- Không chạy `deploy/delivery-test.sh` theo hard ban.
- Không chạy bộ test code vì lượt này chỉ thay đổi tài liệu và captures; không có
  product code thay đổi.
- Export artefacts chỉ nằm trong Downloads và không được commit.

Stack demo đã được dọn bằng `./tools/demo-down.sh`. Kiểm tra cuối không còn
process `tsx.*src/main.ts` hoặc `node.*apps/api`.
