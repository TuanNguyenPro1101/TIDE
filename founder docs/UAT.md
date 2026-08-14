# UAT — biểu mẫu dự báo dòng tiền sáu tháng

Tài liệu này dành cho Brian chạy một mình trên máy local. Mỗi bước có nhãn,
địa chỉ ô, trạng thái, số tiền hoặc phần mở rộng tệp để phân biệt đúng và sai.
Phạm vi của lượt này là form demo sáu tháng; các điểm chưa có bằng chứng được
ghi rõ, không suy diễn thành PASS.

## 1. Khởi động sạch

Mở terminal tại thư mục gốc checkout TIDE. Đường chạy này dùng Compose và
không cần Node hoặc pnpm trên host; API image mang runtime đã pin.

```bash
./tools/demo-up.sh
```

Kết quả đúng: exit code `0`, các dòng `PASS` của preflight, và block cuối có
đúng các dòng chính sau:

```text
TIDE DEMO READY
URL: http://localhost:8080/
Login parent-demo: tide-demo-password
Login unit-a-demo: tide-demo-password
Login unit-b-demo: tide-demo-password
Login unit-c-demo: tide-demo-password
Period: 2026-03
```

Script phải tự chờ PostgreSQL, Keycloak, MinIO, API và web readiness; chạy
reset, migrate, seed, publish, opening-balance load và issue theo các public
path hiện có. Nó không được chỉ đợi container ở trạng thái `Up`, không in
access token, và không dùng database ngoài local. Nếu một bước fail, giữ lại
message FAIL và chạy đúng lệnh sửa mà script nêu ra.

Issuer đúng là
`http://keycloak.localhost:8081/realms/tide`. Không thay bằng
`http://localhost:8081` — login có thể mở nhưng kết thúc bằng `Restart login
cookie not found`. Origin web là `http://localhost:8080/`, không dùng port
Vite mặc định `5173`.

Đường developer vẫn có thể chạy riêng:

```bash
pnpm demo:reset
```

Kết quả đúng: exit code `0`, marker `demo_reset_complete`, period `2026-03`,
`issued: 10`: mỗi mẫu biểu `CASHFLOW_DEMO` và `DEBT_PLAN` có bốn `UNIT` và một
`CONSOLIDATED`, mọi state là `DRAFT`. Contract phải được tạo từ hai response
issuance thật; không thay bằng một phép đếm thủ công. Lệnh này chỉ dùng với
database demo local và tự dừng API tạm thời trước khi thoát.

Sau khi hoàn tất một lượt, dừng stack của chính checkout bằng:

```bash
./tools/demo-down.sh
```

Kết quả đúng: exit code `0` và dòng `TIDE demo-down`; chỉ Compose project cùng
named volumes của checkout này bị dừng/xoá. Không chạy lệnh này trong checkout
chính đang giữ database của người khác.

## 2. Đường click nhìn thấy được

### 2.1 Đăng nhập và chọn hồ sơ

1. Mở `http://localhost:8080/`. Nhìn thấy tiêu đề **`Đăng nhập TIDE`** và nút
   **`Đăng nhập`**, rồi bấm nút.
2. Trên Keycloak nhập username **`unit-a-demo`**, password
   **`tide-demo-password`**. Sau khi quay về SPA, witness đúng là có thanh
   **`Hồ sơ`** và tiêu đề **`Danh sách hồ sơ`**; nếu vẫn ở trang login thì dừng.
3. Chọn hàng có đủ các witness **`Đơn vị A · UNIT_A`**, mẫu biểu
   **`Dòng tiền Demo · CASHFLOW_DEMO`**, **`Kỳ · Tháng 03/2026`**, loại
   **`Hồ sơ đơn vị`**, trạng thái **`Bản nháp`**, hạn **`09/03/2026`**.
   Submission UUID được sinh runtime; seed IDs là cố định, chỉ ID của các
   submission được issue ở runtime, nên không dùng đuôi UUID làm tiêu chí.
4. Bấm **`Xem chi tiết`**. Trang đúng có **`Chi tiết hồ sơ`**, kỳ **`Kỳ · Tháng
   03/2026`**, loại **`Hồ sơ đơn vị`** và badge **`Bản nháp`**.

### 2.2 Nhận diện form sáu tháng

5. Mở tab **`Nội dung hồ sơ`**, sheet **`Dòng tiền`**. Phải thấy cột A là nhãn
   và sáu cột dữ liệu **B, C, D, E, F, G**. Hàng 2 ghi **`Chỉ tiêu`** và
   **`Tháng 1`** đến **`Tháng 6`**. Đây là sáu offset từ kỳ issue, chưa phải tên
   tháng lịch thật; không đổi thành `2026-03` bằng suy đoán.
6. Kiểm tra các hàng bằng cả nhãn và địa chỉ:

   | Ô / hàng | Nhãn | Hành vi đúng |
   |---|---|---|
   | B4; C4:G4 | `SỐ DƯ TIỀN ĐẦU KỲ` | B4 đọc closing kỳ trước; C4=`B26`, D4=`C26` … G4=`F26` |
   | B7 | `Thu từ khách hàng` | nhập được, INPUT |
   | B8:B11 | bốn khoản chi hoạt động | nhập được, số dương, trừ khỏi subtotal |
   | B12 | `Dòng tiền hoạt động kinh doanh` | công thức `B7-SUM(B8:B11)` |
   | B15:B16 | đầu tư | nhập được, B17=`B15-B16` |
   | B20 | `Rút vốn vay` | nhập được |
   | B21 | `Trả nợ gốc vay` | có số seed, bị khóa |
   | B23 | `Dòng tiền hoạt động tài chính` | công thức `B20-B21` |
   | B25 | `DÒNG TIỀN THUẦN TRONG KỲ` | công thức `B12+B17+B23` |
   | B26 | `SỐ DƯ TIỀN CUỐI KỲ` | công thức `B4+B25` |
   | B28 | `Định mức tồn quỹ tối thiểu` | có số seed, bị khóa |
   | B29 | `Nhu cầu vốn bổ sung` | `IF(B26<B28,B28-B26,0)`; ít nhất một tháng có số khác 0 |
   | B31 | `Số dư đầu kỳ · đối chiếu số liệu nguồn` | opening statement, chỉ đọc |
   | B32 | `Số dư đầu kỳ · điều chỉnh` | adjustment, cần reason |
   | B33 | `Chênh lệch số dư đầu kỳ` | `IF(B31="","",B31-B4)` |
   | B35:B36 | dòng thu của đơn vị con | CHILDREN, chỉ đọc |

   B4 là binding non-owning `CASH_CLOSING`, offset `-1`, không có component.
   Không biến B4 thành owner và không sửa B35/B36: đó là các điểm chứng minh
   carry-forward và consolidation.

### 2.3 Nhập số và quan sát phép tính

7. Bấm đúp ô nhập; chọn một lần không phải là nhập. Gõ **chữ số thô**, không
   gõ dấu chấm phân cách:

   - B7 `1000000000` — thu từ khách hàng;
   - B8 `250000000` — chi trả nhà cung cấp;
   - B15 `0`, B16 `0` — không có dòng đầu tư trong lượt này;
   - B20 `111001010` — trung hòa số `Trả nợ gốc vay` seeded của Unit A tại
     offset 0.

   Để kiểm tra các tháng sau, có thể gõ `0` vào C7:C8, C15:C16 và
   **C20 `112001013`**, là số principal của offset 1 của Unit A. Các ô B21/G21
   và B28/G28 phải vẫn bị khóa, không nhận số nhập.

   Grid phải hiển thị theo locale vi: `1.000.000.000`, `250.000.000` và các
   số tương ứng; đây chỉ là display format. Một giá trị không hiểu được phải
   bị từ chối với tên ô, không biến thành text hoặc số đoán mò.

8. B32 nhập **`0`** và mở **`Mở cột lý do`**. Ở dòng **`Ô Dòng tiền!B32`**,
   cột **`Lý do điều chỉnh`**, nhập:
   **`Điều chỉnh theo số liệu rà soát tháng 03/2026.`**. B32 là owning
   adjustment nên reason không được bỏ trống; O30 vẫn giữ nguyên, không mô tả
   blank là zero.

9. Sau khi các số trên được tính, B12 phải là `750.000.000`, B17 là `0`, B23
   là `0`, B25 là `750.000.000`, và B26 phải là:

   ```text
   4.222.000.000 + (1.000.000.000 - 250.000.000) + 0 + 0
   = 4.972.000.000
   ```

   Với buffer B28 `5.000.000.000`, B29 phải là `28.000.000`. Đây là witness
   phân biệt funding need thật với dòng luôn bằng 0. B33 vẫn là `0` vì B31 và
   B4 cùng là `4.222.000.000` khi adjustment nhập `0`.

10. Sau chỉnh sửa, có thể chờ chỉ báo batch **`Đã xếp ... ô vào một lần lưu.`**
    nếu nó xuất hiện. Bấm **`Lưu bản nháp`** để flush rõ ràng. Toast đúng của
    nút explicit là **`Đã cập nhật trạng thái hồ sơ.`**. Refresh rồi mở lại đúng
    hàng; B7, B8, B20, B32 và B26 phải giữ số, B33 vẫn `0`.

11. Sửa B7 trong cột B rồi quan sát C4. C4 phải thay đổi theo B26; sau đó
    closing C26 phải dùng opening mới. Đây là chain trong chính workbook. Nhập
    một số khác ở B7 và xác minh closing đổi đúng cùng delta, không phải chỉ
    “có thay đổi”.

### 2.4 Submit, receive, approve

12. Bấm **`Gửi duyệt`**. Badge đúng: **`Bản nháp → Đã nộp`**.
13. Bấm **`Nhận xử lý`**. Badge đúng: **`Đang xử lý`**.
14. Bấm **`Phê duyệt`**. Badge đúng: **`Đã phê duyệt`**; form thành chỉ đọc,
    các ô locked không nhập được. Server phải tính lại figures trước approval;
    không coi giá trị browser là nguồn sự thật.
15. Mở lại B26 sau approval. Cell-history phải chỉ ra fact closing tại kỳ
    offset 0 và các owner tương lai phải có fact ở các period tương ứng, không
    dồn tất cả vào `2026-03`. Xuất hiện fact ở C26 là bằng chứng deployed path
    đã chạy owner future offset.

### 2.5 Xuất và provenance

16. Trong **`Xuất hồ sơ`**, chọn **`Excel (.xlsx)`**, bấm **`Xuất hồ sơ ra
    Excel`**. Toast đúng **`Đã tạo tệp.`** và Downloads có file mở rộng
    **`.xlsx`**.
17. Chọn **`PDF (.pdf)`**, bấm **`Xuất hồ sơ ra PDF`**. Toast đúng **`Đã tạo
    tệp.`** và Downloads có file mở rộng **`.pdf`**. Mở file; layout expected
    là PDF một trang A4 ngang khi đường export hiện tại được dùng.
18. Chọn B26. Panel **`Nguồn hình thành số liệu`** phải cho thấy số tiền hiển
    thị và component `closing-balance`; với số ví dụ trên, raw history có dạng
    `4972000000.000000000 VND`. Chọn B4 để thấy nhiều component closing sau khi
    seed split; tổng phải đúng giá trị B4, không được trả về một component ngẫu
    nhiên. Chọn B32 để kiểm tra component `legacy-coefficient`, reason và actor.

### 2.6 Mẫu biểu thứ hai: đọc lại số liệu, không sao chép

19. Quay về **`Danh sách hồ sơ`** và tìm mã **`DEBT_PLAN`**. Hàng đúng hiển thị
    mẫu **`Kế hoạch vay – trả nợ · DEBT_PLAN`**, cùng kỳ **`Tháng 03/2026`**;
    không nhầm với hàng **`Dòng tiền Demo · CASHFLOW_DEMO`**. Mở **`Xem chi
    tiết`**, sheet là **`Kế hoạch vay – trả nợ`**, có sáu cột B..G.
20. Trước khi duyệt hồ sơ dòng tiền, kiểm tra các ô theo nhãn: **B4 `Số dư tiền
    cuối kỳ · từ biểu mẫu dòng tiền`** và **B6 `Nhu cầu vốn bổ sung`** hiển thị
    em dash/trống; đây là bằng chứng chưa có fact forecast từ biểu mẫu thứ nhất.
    **B5 `Định mức tồn quỹ tối thiểu` có thể đã có số** vì J1 seed sẵn source
    buffer — không xoá fact này chỉ để làm màn hình trống.
21. Quay lại hàng **`Dòng tiền Demo · CASHFLOW_DEMO`** của Unit A, nhập và duyệt
    theo các bước 7–14. Sau khi badge là **`Đã phê duyệt`**, mở lại
    **`Kế hoạch vay – trả nợ · DEBT_PLAN`**. B4 phải bằng B26 của biểu mẫu dòng
    tiền theo từng cột; B6 phải nhận đúng funding-need đã được server ghi sau
    approval. Không được seed sẵn closing forecast để làm bước này “đẹp”: nếu
    liên kết hỏng, B4 phải vẫn trống.
22. Ở **`DEBT_PLAN`**, B10 **`Rút vốn vay trong kỳ`** là ô nhập mới, B11
    **`Trả nợ gốc trong kỳ`** là source đã khóa, B12 **`Dư nợ cuối kỳ`** là
    công thức `B9+B10-B11`, và B14 là công thức chênh lệch. Không có dòng lãi
    suất trong lượt này; phần trăm/RATIO là follow-up chưa đo.

### 2.7 Phạm vi tài khoản

- `unit-a-demo`: thấy hàng **`Đơn vị A · UNIT_A`**, không thấy hàng của B/C.
- `unit-b-demo`: thấy **`Đơn vị B · UNIT_B`**, không thấy hàng của A/C.
- `unit-c-demo`: thấy **`Đơn vị C · UNIT_C`**, không thấy hàng của A/B.
- `parent-demo`: đọc được A/B/C và **`Tổng công ty · PARENT`**; hai hàng
  `2026-03` của PARENT tách bằng **`Hồ sơ đơn vị`** và **`Hồ sơ hợp nhất`**.

Parent được đọc rộng để dùng progress board, nhưng chỉ được thao tác trên
entity `PARENT`. Thử approve hồ sơ UNIT bằng parent phải trả `403` với mã
`UNAUTHORISED`; thấy được hàng không có nghĩa là được phép đổi trạng thái.

## 3. Reset giữa các lượt và DB end state

Sau mỗi pass, dừng API/web của chính lượt đó rồi chạy:

```bash
pnpm demo:reset
```

End state chính xác:

- kỳ issue là **`2026-03`**;
- có đúng **10 submission**: hai nhóm mẫu biểu `CASHFLOW_DEMO` và `DEBT_PLAN`,
  mỗi nhóm có đúng **4 UNIT** (`UNIT_A`, `UNIT_B`, `UNIT_C`, `PARENT`) và đúng
  **1 CONSOLIDATED** của `PARENT`;
- cả mười state là **`DRAFT`**;
- mỗi entity có B4 opening từ closing tháng 02; Unit A B4 là
  **`4.222.000.000 VND`**;
- B31 opening source bằng B4 nên B33 reconciliation là **`0`** khi reset;
- B21 và B28 có facts seeded, thay đổi theo entity/tháng, và ít nhất một B29
  khác 0;
- không có fact nào bị update/delete. Re-load là INSERT-only.

Chạy `pnpm demo:reset` lần thứ hai phải exit `0`, vẫn có đúng mười submission,
không tăng số fact hoặc tạo duplicate. `./tools/demo-up.sh` cũng phải cho cùng
contract hai mẫu biểu khi chạy lại mà không cần sửa tay workbook files.

## 4. Đã biết / không được tự ý sửa

- Header **`Tháng 1` … `Tháng 6`** là offset placeholder. Binding hiện không
  mang nhãn period để render tên tháng lịch thật; đây là limitation cần quyết
  định riêng.
- Working calendar chỉ seed đến hết **2026**. Issue/owner sang 2027 có thể
  bị từ chối `CALENDAR_UNAVAILABLE`; không bịa ngày lễ 2027 và không fallback
  sang wall-clock.
- `B35/B36` CHILDREN là phần chứng minh consolidation. Nếu parent refresh,
  kiểm tra pin child version/watermark và phân biệt missing với số 0; không seed
  business data mới chỉ để làm UI đẹp.
- B16-style prior-child data có thể là em dash nếu demo không có fact; em dash
  khác số 0.
- `O30` **đã chốt** (founder, 2026-08-14, giao trong J6): ô owning `ADJUSTMENT`
  để trống nghĩa là *kỳ này không có điều chỉnh* — approval chạy tiếp và **không
  ghi fact**. Đây không phải blank-as-zero: ô trống **không rút lại** điều chỉnh
  đã sống ở kỳ trước, vì `fact_value` chỉ INSERT. Muốn rút thì gõ số 0 kèm lý do
  (D52). `DERIVED` vẫn từ chối, và chỉ `null` mới được bỏ qua — chuỗi, lỗi công
  thức, `NaN`, `Infinity` vẫn `VALUE_INVALID`.
- Generic formula-precedent provenance chưa có dependency metadata; không tuyên
  bố cell history đã chứng minh mọi precedent chỉ vì closing fact có giá trị.
- Univer trên form rộng chưa có benchmark chính thức cho range formulas. Nếu
  console có warning vendor hoặc recalc chậm, ghi viewport, thời điểm và log;
  không viết formula parser hay sửa calc-engine trong lượt UAT.
- Token vẫn chỉ ở memory; reload thành công dựa vào Keycloak SSO cookie. Logout
  phải đi qua RP logout để đổi user thật, không chỉ xoá state local.

## 5. Ma trận phạm vi authoritative và execution record

Ma trận này là taxonomy capability, không phải 12 click trên browser.

| # | Capability | Trạng thái | Bằng chứng / khoảng trống |
|---:|---|---|---|
| 1 | Thiết kế biểu mẫu / validation | PARTIAL | J1 dùng bands và validation; UI authoring đầy đủ chưa được chứng minh |
| 2 | Issue pilot / SLA | PARTIAL | Issue, due date, board có; email chưa có |
| 3 | Auto-fill mọi nguồn | PARTIAL | Opening/carry và locked sources B21/B28; chưa phủ mọi source |
| 4 | Live calculation + min-cash alert | **PASS** | Subtotal, net, closing, funding need có. **Min-cash alert có từ J7** và là chốt chặn thật, không phải chỉ hiển thị: dải cảnh báo sống trong lưới, và submit bị từ chối `MIN_CASH_COMMENT_REQUIRED` nếu không có giải trình — luật chạy trên số **server tự tính lại**, không phải số trình duyệt gửi lên. Chỉ áp cho biểu mẫu **sở hữu** số dư cuối kỳ; biểu mẫu chỉ đọc lại (`DEBT_PLAN`) không bị thu phí lần hai |
| 5 | Contract forecast attributes | MISSING | Chưa có contract metadata |
| 6 | Narratives / warnings | PARTIAL | Adjustment reason có; **warning nghiệp vụ đầu tiên có từ J7** (thiếu hụt so với định mức), kèm giải trình lưu trên `submission_event` và hiện trong bảng lịch sử; narratives dạng tự do vẫn chưa có ô để gõ — `patchDraftCells` chỉ nhận ô có binding ghi được, nên một ô tường thuật là thay đổi mô hình dữ liệu |
| 7 | Submit validation / server recalc / snapshot | PASS | Approval path và future-offset facts có test/delivery proof |
| 8 | Review / return / resubmit version 2 | PARTIAL | Return loop có. **v2 không phải là thiếu — nó là quyết định ngược lại**: `RETURNED → SUBMITTED` khai báo `SAME_VERSION` trong `packages/shared/src/submission.ts`, kèm comment nói rõ là chủ ý. Kịch bản minh hoạ Bước 8 lại bán "lưu thành phiên bản 2". Phải chốt một trong hai trước khi nói câu đó trong phòng họp |
| 9 | Unit approval + digital signature | PARTIAL | Approval có; digital signature chưa có |
| 10 | Parent SLA board + overdue / reminder | PARTIAL | Board và overdue có; **`Báo cáo` — bảng thanh khoản toàn Tổng công ty — có từ J6**, đọc fact đã duyệt, phân biệt *chưa báo cáo* với 0; reminder chưa có |
| 11 | Consolidate 3 units + parent approve/freeze | PARTIAL | Refresh/pin và B35/B36 path có. **Parent approve/freeze đã chứng minh**: CTO duyệt hồ sơ `CONSOLIDATED` của PARENT end-to-end trên `4ec5221` (submit → UNDER_REVIEW → approve, cả ba 201, state cuối `APPROVED`). Khoảng trống còn lại là roll-up ba đơn vị **chưa ai xem trên browser** — mới có test tích hợp |
| 12 | Excel/PDF + writeback + cell history | PARTIAL | Export/history có; Data Platform writeback và generic dependency provenance chưa có |

Execution record cho **J1 candidate**: CTO ghi bổ sung ngày, commit, browser,
viewport, PASS/FAIL sau khi chạy browser thật. Không điền PASS dựa trên test
local hoặc output cũ.

| Phần | Ngày | Commit | Runtime/browser | PASS/FAIL | Witness |
|---|---|---|---|---|---|
| `demo-up.sh` sạch | 2026-08-14 | `620dd3d` | Node `v22.18.0` trong image | PASS | tail `TIDE DEMO READY` + preflight `10 hồ sơ trên 2 mẫu biểu, tất cả DRAFT`; CTO chạy trên máy đã tắt hết stack |
| Form 6 cột B:G | 2026-08-13 | `b31fc5f` | Chromium 1440×900 | PASS | sáu header `Tháng 1`…`Tháng 6`; vùng lưới đo được 737px, cột A ~389px nên phải cuộn ngang — founder đã chấp nhận |
| Nhập và chain B26:C26 | 2026-08-14 | `9b26b26` | Chromium, dev + founder | PASS | `B7 = 100.000.000` → `B26 = 4.210.998.990`; CTO kiểm số học độc lập: 4.222.000.000 + 100.000.000 − 111.001.010 |
| B21/B28 locked, B29 khác 0 | 2026-08-14 | `4482475` | Chromium, founder | PASS | hộp thoại bảo vệ hiện khi bấm đúp ô khoá; `B29 = 789.002.023` = 5.000.001.013 − 4.210.998.990 |
| Submit → approve | 2026-08-14 | `4482475` | Chromium, founder | PASS | `Bản nháp → Đã nộp → Đang xử lý → Đã phê duyệt`, cả bốn bước tick sau J5 |
| XLSX/PDF/provenance | 2026-08-14 | `4482475` | Chromium, founder | PARTIAL | XLSX mở được và dòng 14 đã đúng định dạng sau J5; **PDF chưa ai mở bằng mắt** — mới chỉ chứng minh qua ingress (HTTP 200 + magic bytes) |
| Phạm vi bốn tài khoản | ____ | ____ | ____ | **CHƯA CHẠY** | chưa ai đăng nhập B/C/parent trên trình duyệt; ranh giới quyền mới chỉ có test và delivery proof |
| Ô điều chỉnh để trống (O30) | 2026-08-14 | `4ec5221` | Node `v22.18.0` trong image, qua ingress | PASS | bốn hồ sơ dòng tiền `2026-03` duyệt trót lọt với biểu mẫu **rỗng hoàn toàn** (201/201/201 mỗi hồ sơ) — trên `main` cũ chúng dừng ở `VALUE_INVALID` tại `Dòng tiền!B32`. CTO thu hẹp skip về chỉ `INPUT` và **xem hai fixture đỏ**, trong khi hai ca từ chối non-numeric vẫn xanh |
| Hợp nhất: PARENT duyệt | 2026-08-14 | `4ec5221` | qua ingress, token thật | PASS | `submit → UNDER_REVIEW → approve` đều 201, state cuối `APPROVED`. **Chưa ai xem trên browser**, và số roll-up của ba đơn vị chưa được đối chiếu bằng mắt |
| Chặn nộp khi dưới định mức | 2026-08-14 | `4d93118` | qua ingress, token thật | PASS (API) | dòng tiền không giải trình → `422 MIN_CASH_COMMENT_REQUIRED` nêu offset `[0..5]`; có giải trình → 201 rồi duyệt được. `DEBT_PLAN` của cùng đơn vị, đang hiển thị đúng khoản thiếu hụt vừa duyệt, nộp `201` **không cần** giải trình. CTO đột biến `<` thành `<=` (5/6 fixture đỏ) và cho buffer thiếu đọc thành 0 (đúng 1 fixture đỏ). **Dải cảnh báo và ô soạn giải trình chưa ai xem bằng mắt sau bản thu hẹp** |
| `Báo cáo` — thanh khoản toàn TCT | 2026-08-14 | `46e115d` | qua ingress, token thật | PASS (API) | parent thấy bốn dòng; sau khi cả bốn duyệt, tổng `3.254.012.136` khớp đúng tổng bốn dòng. Ranh giới quyền: unit-a nhận tổng `889.002.023` = số của chính nó, unit-b nhận `588.004.045` — **không** phải tổng cặp `1.477.006.068` mà bản `4ec5221` từng trả về. **Màn hình chưa ai mở bằng mắt sau bản sửa** |

**Hai dòng chưa xanh, và không được đọc thành PASS.** Bản PDF mới được
chứng minh là tải về được qua ingress, chưa ai mở ra nhìn; và ba tài khoản còn
lại chưa ai đăng nhập bằng trình duyệt. Ghi ở đây để lần sau không phải đoán.

Các ô "founder" ở trên ghi theo báo cáo UAT của founder; nếu build thực tế
founder đi qua khác commit ghi trong bảng thì sửa cột commit, đừng sửa cột
PASS/FAIL.

Khi một witness fail, giữ đúng label, ô, raw/display value, HTTP status hoặc
filename. Không đổi expected value chỉ để làm bảng PASS.
