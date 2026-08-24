# UAT e2e — bốn hồ sơ đơn vị và một hồ sơ hợp nhất, chạy hết một lượt

**Lập 2026-08-24 trên `ae80e29`.** Kịch bản này gộp những gì PoC1 và PoC2 đã đi
thật, cộng phần chưa ai đi: **hợp nhất đủ ba đơn vị con rồi Tổng công ty phê
duyệt**.

**Chạy ở `main`.** Tag demo `poc-demo-1` là `e375657`, và mọi thứ dưới `apps/`,
`packages/`, `tools/` **giống hệt nhau** giữa tag và `main` — chỉ tài liệu di
chuyển.

## Trạng thái từng phần trước khi chạy

| Phần | Ai đã đi | Ghi chú |
|---|---|---|
| A — một đơn vị đi hết luồng | PoC1 và PoC2, **PASS** | Lặp lại cho ba đơn vị, số liệu khác nhau |
| B — hồ sơ đơn vị của chính TCT | **chưa ai đi** | |
| C — làm mới hợp nhất rồi duyệt | **chưa ai đi bước làm mới** | PoC2 duyệt được hợp nhất **mà không ghim đơn vị nào**; xem mục dưới |
| D — báo cáo đủ 4/4 | **chưa ai đi** | PoC2 chỉ thấy `1/4` |
| E — DEBT_PLAN, provenance, export, dashboard | PoC1 **PASS** | Lặp lại sau khi đã hợp nhất đủ |

## Điều PoC2 tìm ra, và vì sao kịch bản này có bước làm mới

PoC2 cho Tổng công ty phê duyệt hồ sơ hợp nhất trong khi màn hình ghi **`Chưa có
hồ sơ đơn vị được pin.`** và liệt `UNIT_A · Đã phê duyệt` vào danh sách **còn
thiếu**. Hồ sơ hợp nhất đạt `Đã phê duyệt` mà **không hợp nhất gì cả**. Báo cáo
vẫn ghi `1/4` và `Chờ đủ đơn vị`, nên không có con số sai nào được công bố.

Đọc mã sau khi nhận bàn giao thì rõ: nút **`Làm mới dữ liệu hợp nhất`** gọi
`POST /submissions/:id/consolidation/refresh` →
`application.service.ts:123 refreshConsolidationInputs`, và **đó mới là bước ghim
hồ sơ đơn vị đã duyệt vào hồ sơ hợp nhất**. PoC2 thấy nút, ghi đúng rằng nó không
bắt buộc để chuyển trạng thái, và không bấm.

**Giả thuyết của tôi, chưa ai kiểm:** bấm nút đó sau khi ba đơn vị đã duyệt sẽ
làm `Đơn vị đã đưa vào` liệt đủ ba dòng và `Đơn vị còn thiếu` trống. **Nhiệm vụ
của lượt chạy này là xác nhận hoặc bác bỏ nó** — đừng coi nó là đã đúng.

## Số liệu: mỗi đơn vị một con số khác nhau, có lý do

| Đơn vị | `B7` — Thu từ khách hàng | `B8` — chi hoạt động |
|---|---:|---:|
| UNIT_A | `1000000000` | `200000000` |
| UNIT_B | `2000000000` | `300000000` |
| UNIT_C | `4000000000` | `500000000` |

**Không dùng cùng một con số cho ba đơn vị.** Với 1 / 2 / 4 tỷ, mọi tập con cho
một tổng khác nhau — 1, 2, 3, 4, 5, 6, 7 tỷ — và nhân đôi bất kỳ đơn vị nào cho
8, 9 hoặc 11 tỷ. Nghĩa là **tổng hợp nhất chỉ đúng được đúng một cách**: nếu hệ
thống đánh rơi một đơn vị hay cộng đôi một đơn vị, con số sẽ tự tố cáo. Nếu ba
đơn vị nhập giống nhau, cả hai lỗi đó đều vô hình.

Gõ số **không có dấu chấm phân cách**.

---

## Chuẩn bị

```bash
git checkout main
./tools/demo-up.sh
```

Ghi lại **URL được in ra và URL thực sự dùng**. Kiểm **body** của
`/healthz`, không chỉ mã trạng thái — `demo-up.sh` từng in `localhost:8080` trong
khi mọi probe gọi `127.0.0.1:8080`, hai địa chỉ khác nhau trên macOS, nên một
server cũ trả lời URL được in mà mọi kiểm tra vẫn xanh.

Tài khoản: `parent-demo`, `unit-a-demo`, `unit-b-demo`, `unit-c-demo`, mật khẩu
`tide-demo-password`.

**Biểu mẫu `CASHFLOW_DEMO`, kỳ `2026-03`.** Toàn bộ kịch bản chạy trên kỳ này.

---

## Phần A — ba đơn vị con, lặp ba lần

Làm trọn vẹn cho `UNIT_A`, rồi `UNIT_B`, rồi `UNIT_C`. Mỗi đơn vị dùng số của
riêng nó ở bảng trên.

**A1.** Đăng nhập `unit-x-demo`, mở `CASHFLOW_DEMO` kỳ `2026-03`.

**A2.** Nhập `B7` và `B8` theo bảng. Quan sát `B12` (`= B7 − SUM(B8:B11)`) và
`B26` (`SỐ DƯ TIỀN CUỐI KỲ`) đổi **ngay**, không cần bấm lưu.
→ *ghi lại giá trị `B12` và `B26` thấy trên màn hình cho từng đơn vị.*

**A3.** Dải cảnh báo dưới định mức phải hiện. Nhập `B32` (`Số dư đầu kỳ · điều
chỉnh`) `= 100000000`; ô lý do bắt buộc phải bật lên — nhập lý do tiếng Việt.

**A4.** Bấm `Gửi duyệt` **để trống** ô nhận xét giải trình → phải bị từ chối ngay
trên màn hình. **Không nói tên mã `MIN_CASH_COMMENT_REQUIRED`** — chốt chặn phía
client chặn trước, nên mã server không hiện ra trình duyệt trong đường này.
Nhập giải trình → hồ sơ chuyển `Đã nộp`.

**A5.** Đăng nhập `parent-demo`, mở hồ sơ vừa nộp, `Nhận xử lý`, rồi **`Trả lại`**
kèm ý kiến.

**A6.** Quay lại `unit-x-demo`: hồ sơ ở `Bị trả lại`, sửa `B32` thành
`120000000`, cập nhật lý do, nộp lại.

**A7.** Vẫn là `unit-x-demo`: bấm **`Phê duyệt`** — đơn vị tự duyệt hồ sơ của
mình. Đây là **cấp duyệt thứ nhất**, và là mô hình đúng của sản phẩm: parent
**không** có nút `Phê duyệt` trên hồ sơ đơn vị, và `deploy/delivery-test.sh` có
guard watched-red chứng minh cả hai chiều.
→ *ghi lại tên người duyệt và số phiên bản hiện trên màn hình.*

**Lặp lại A1–A7 cho `UNIT_B` và `UNIT_C`.**

---

## Phần B — hồ sơ đơn vị của chính Tổng công ty

Báo cáo thanh khoản đếm **4 đơn vị**: ba đơn vị con **và hồ sơ đơn vị của chính
TCT**. Hợp nhất thì chỉ có **ba con** (`entity_edge` có đúng ba dòng).

**B1.** Đăng nhập `parent-demo`, mở hồ sơ **`UNIT`** của TCT — *không phải* hồ sơ
`Hồ sơ hợp nhất*. Đi hết A2 → A4 → A7 (không cần vòng trả lại). Dùng
`B7 = 8000000`, cố tình nhỏ và khác hẳn ba đơn vị kia để dễ nhận ra.

→ *nếu không tìm thấy hồ sơ `UNIT` của TCT, dừng lại và báo* — đừng đoán.

---

## Phần C — hợp nhất, phần chưa ai đi

**C1.** `parent-demo` mở hồ sơ **`Hồ sơ hợp nhất`** kỳ `2026-03`.
→ *chụp panel `Dữ liệu hợp nhất` **trước** khi làm gì: `Đơn vị đã đưa vào` và
`Đơn vị còn thiếu` đang ghi gì.*

**C2.** Bấm **`Làm mới dữ liệu hợp nhất`**.
→ *chụp lại panel sau khi làm mới.* Câu hỏi cần trả lời rõ:
- `Đơn vị đã đưa vào` có liệt đủ **ba** đơn vị con kèm số phiên bản không?
- `Đơn vị còn thiếu` có trống (`Không còn đơn vị thiếu hồ sơ.`) không?
- Nếu **không**, ghi chính xác màn hình nói gì và **dừng phần C**, báo lại.

**C3.** Kiểm số hợp nhất trên biểu mẫu. Các dòng `B35:B36` là dòng `CHILDREN`,
chỉ đọc, lấy từ đơn vị con.
→ **con số phải phản ánh tổng 1 + 2 + 4 = 7 tỷ ở dòng thu.** Ghi lại con số thật
thấy được. Nếu nó là 3, 5, 6, 8, 9 hay 11 tỷ thì một đơn vị bị rơi hoặc bị cộng
đôi — **đó là phát hiện, báo lại, đừng sửa.**

**C4.** `Gửi duyệt` hồ sơ hợp nhất. Nếu có cảnh báo dưới định mức thì nhập giải
trình. → `Đã nộp`.

**C5.** `Nhận xử lý` → `Phê duyệt`. Đây là **cấp duyệt thứ hai**.
→ *ghi lại tên người duyệt và trạng thái cuối.*

---

## Phần D — báo cáo thanh khoản

**D1.** `parent-demo` mở `Báo cáo`, kỳ `2026-03`.
→ phải ghi **`Đơn vị đã báo cáo 4 / 4`**, và dòng `Tổng nhu cầu vốn bổ sung`
phải in **một con số thật**, không còn `Chờ đủ đơn vị`.
→ *nếu vẫn `Chờ đủ đơn vị` dù đã đủ bốn, đó là phát hiện — ghi lại đủ bốn trạng
thái đơn vị đang hiện.*

---

## Phần E — hạ nguồn

**E1.** Mở `DEBT_PLAN` của `UNIT_A`, kỳ `2026-03`. Các dòng đầu đọc lại số dư
cuối kỳ, định mức và nhu cầu vốn từ `CASHFLOW_DEMO` **đã duyệt**.
→ *ghi lại `B4` và `B6`. Số này không được seed sẵn — đó chính là điều cần chứng
minh.*

**E2.** Chọn `B26` trên `CASHFLOW_DEMO` → mở provenance, phải thấy giá trị và
`component = closing-balance`.

**E3.** Xuất **Excel** và **PDF**, mở cả hai bằng ứng dụng thật.
→ **không commit bất kỳ file `.xls*` hay artefact export nào.** Chụp màn hình,
mô tả, rồi để ngoài commit. Kiểm `git status --short` trước và sau khi commit.

**E4.** `Theo dõi kỳ`: mặc định mở kỳ dẫn xuất `2026-09` và **kỳ đó trống** —
đây không phải lỗi, bảng đang nói đúng (`SubmissionProgressBoard.tsx:55` lấy
`options[0]`, `issuance.repository.ts:132` sắp theo `MIN(event.at) DESC`). Đổi bộ
lọc sang `2026-03`.
→ *ghi lại số nháp / đã duyệt / quá hạn sau khi đổi, và số thao tác phải làm.*

---

## Chụp ảnh

**Một ảnh cho một bước, đặt tên theo thứ có trong ảnh.** Đặt vào
`founder docs/poc-demo-1-screenshots/`, tiền tố `e2e-`. Nếu một bước không chụp
được, đặt tên file `-not-captured` và **nói vì sao** — đó là kết quả tốt, PoC1 đã
làm đúng bốn lần như vậy.

Một ảnh nộp dưới tên một bước mà nó không thể hiện **còn tệ hơn ảnh thiếu**: nó
biến một khoảng trống ai đó có thể lấp thành một lời khẳng định ai đó phải đi
phản bác.

**Ghi điều kiện cạnh mọi con số và mọi khẳng định về màn hình:** viewport tính
bằng pixel, tài khoản, kỳ, đơn vị.

## Không được làm

- **Không sửa mã sản phẩm, config, seed, migration, dependency hay ngưỡng nào.**
  Tìm ra lỗi thì **báo, không sửa** — kể cả lỗi nhỏ, kể cả "tiện tay".
- Không commit file `.xls*` hay artefact export.
- Không `git push`, không merge, không commit vào `main`, không di chuyển tag
  `poc-demo-1`.
- Không chạy `deploy/delivery-test.sh` — nó chiếm 8080, mà `demo-up.sh` đang ở đó.

## Điều kiện dừng

Dừng và bàn giao, đừng lách, nếu:

- không tìm thấy hồ sơ `UNIT` của Tổng công ty ở phần B;
- `Làm mới dữ liệu hợp nhất` không ghim đủ ba đơn vị ở C2;
- con số hợp nhất ở C3 không khớp 7 tỷ;
- báo cáo vẫn `Chờ đủ đơn vị` ở D1 dù đã đủ bốn đơn vị.

**Mỗi cái trong số đó là một phát hiện thật, và báo lại là kết quả tốt.** Kịch
bản này chứa một giả thuyết chưa ai kiểm (bước C2); nếu nó sai thì việc của lượt
chạy là chứng minh nó sai.

## Máy

- `demo-up.sh` chiếm **8080, 5432, 8081, 9000** và **không dời được** — realm
  Keycloak đã seed chỉ chấp nhận 8080 làm redirect.
- Chạy ở **primary checkout**, như PoC1 và PoC2. `dispose.sh` từ chối chạy ở đó;
  dọn bằng `./tools/demo-down.sh`.
- Node **`22.18.0`** (`.nvmrc`).

## Trước khi bàn giao

```bash
./tools/demo-down.sh
git status --short
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

Commit trên nhánh của mình. Báo cáo: từng phần A–E với ảnh, **con số hợp nhất
thật thấy ở C3**, tỷ lệ ở D1, mọi lỗi tìm ra và **không sửa**, và **những gì
không làm được**.
