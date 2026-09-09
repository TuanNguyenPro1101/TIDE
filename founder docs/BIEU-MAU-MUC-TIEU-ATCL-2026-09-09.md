# Biểu mẫu Báo cáo Mục tiêu (Ban ATCL, HDP26) — đo đạc và câu hỏi mở

**Ngày:** 2026-09-09 · **Nguồn:** `[HDP26] Tài liệu hướng dẫn và Biểu mẫu nhập liệu_Báo cáo Mục tiêu.xlsx`
(nằm ngoài repo, ở `~/Downloads`; **không commit** — `.gitignore` loại `*.xls*`).
**Bối cảnh founder cung cấp:** chủ quản là Ban An toàn Chất lượng (ATCL) Tổng công ty,
phát tới **toàn bộ Ban chức năng + đơn vị thành viên**, nhập liệu **hằng quý**.
Founder nói đây **sẽ là biểu mẫu đầu tiên để pilot**.

Tài liệu này ghi lại **những gì đo được** và **những gì chưa quyết được**. Không phải brief.

---

## 1. Cấu trúc file — số đo, không phải ấn tượng

| Hạng mục | Số đo |
|---|---|
| Sheet | 7: Tổng quan · Bảng danh mục · Quy tắc đặt mã · Hướng dẫn nhập liệu · 1. Đăng ký mã mục tiêu · 2. Cập nhật kết quả Q1 26 · 2. Cập nhật kết quả Q2 26 |
| Công thức | 13.847 — **chỉ một dạng duy nhất**: `IFNA(XLOOKUP(...))` (13.800 ô). Không có `SUM`, không có tổng hợp nào |
| Danh mục mục tiêu TCT | 73 mục tiêu cấp 4, 4 nhóm cấp 1 (TC / KH / NB / PT) |
| Danh mục Ban/Đơn vị | 27 mã: 10 Ban chức năng + 16 đơn vị + `TCT` |
| Đăng ký mã mục tiêu | **811 mã, không trùng một mã nào** |
| Kết quả Q1/26 | 1.335 dòng · 493 mã · 3 mốc ngày: 31/01, 28/02, 31/03 |
| Kết quả Q2/26 | 1.425 dòng · 442 mã · 3 mốc ngày: 30/04, 31/05, 30/06 |
| Lỗi cache | 47 ô `#NAME?`, toàn bộ ở cột K/L của Q2 |

Bảng `MaATCL` (sheet đăng ký) là master; hai sheet kết quả tra ngược về nó bằng
`XLOOKUP` để **hiển thị lại** thông tin mục tiêu. File **không hợp nhất gì cả** —
nó chỉ chuẩn hoá và phi chuẩn hoá.

---

## 2. Sáu phát hiện quyết định thiết kế

### 2.1 Đây là **sổ đăng ký (register)**, không phải **biểu mẫu lưới (grid)**

Dòng tiền: ô cố định, toạ độ cố định, template quyết định số dòng.
Mục tiêu: **đơn vị tự đăng ký dòng của mình** — 811 dòng, mỗi đơn vị 14–73 dòng,
và con số này thay đổi mỗi năm.

Trong TIDE, hình dạng này ứng với **record store** (`collection` /
`collection_field` / `record` / `record_value`, migration `0004`) chứ không phải
lớp template/binding. Đó là tin tốt về kiến trúc — nó đã có sẵn, và hàm `AGG` đã
chạy thật trong resolver.

**Nhưng:** hôm nay **không có một route HTTP nào** tạo `collection`, `field` hay
`record`; đường vào duy nhất là `AGG` bên trong một binding đã publish. Chính
migration `0004` viết sẵn dòng này: *"Phase 1 has no UI for it; that is a missing
screen, not a missing capability."*
→ Làm biểu mẫu này = **xây một màn hình mới + API mới**, không phải "cấu hình thêm một template".

### 2.2 Mã mục tiêu **không phải khoá** của dòng kết quả

Số cặp `(mã, ngày)` xuất hiện nhiều hơn một dòng:

| | 1 dòng | 2 | 3 | 4 | 10 | 11 |
|---|---|---|---|---|---|---|
| Q1 | 1.026 | 118 | 6 | 6 | 2 | 1 |
| Q2 | 997 | 166 | — | 18 | — | 3 (×8 dòng) |

Và **các dòng trùng toạ độ mang số khác nhau**: 131/133 cặp ở Q1, 181/187 ở Q2.

Ví dụ `TC-GS-01` ngày 31/01/2026 có 4 dòng: `7,42` · `−6,66` · `61,17` · `−2,80`.
Cột "Chỉ tiêu" của cả bốn đều là `Vượt kế hoạch` (tra từ mã, nên giống nhau),
cột giải thích thì khác nhau — nghe như doanh thu / lợi nhuận của hai pháp nhân.

→ **Có một chiều dữ liệu đang thiếu trong biểu mẫu.** Không biết nó là gì thì
không lưu được mà không mất dữ liệu, và tuyệt đối không cộng được.

### 2.3 Cột kết quả **không có kiểu và không có đơn vị**

Cùng một cột `H — Báo cáo kết quả mục tiêu`:

| | Số | Chuỗi | Trống |
|---|---|---|---|
| Q1 | 38 | **1.261** | 36 |
| Q2 | **872** | 159 | 394 |

Hai quý của cùng một file, kiểu ngược nhau. Giá trị thật gồm `0,75` · `100` ·
`176,47` · `−13,62` · và cả chữ: `"Không tuyển"`, `"Chưa đánh giá"`,
`"Đã hoàn thành Giai đoạn 1, tiếp tục thực hiện Giai đoạn 2"`.
Không có cột nào nói `0,75` là 75% hay 0,75 vụ.

### 2.4 Chỉ tiêu là **văn xuôi**, và không ô nào tính "đạt/không đạt"

149 chuỗi chỉ tiêu khác nhau cho 811 mục tiêu, 5 hình dạng:
`≥ 85%` · `100%` · `FAT = 0` · `TRIR ≤ 0,12` · `Vượt kế hoạch` ·
`≥ 361 ngày/năm` · `Tổ chức 01 Hội thảo trước 30/9/2026`.

Cột `J — Tình trạng` là **phán đoán của con người**. Trong toàn bộ 13.847 công
thức không có một công thức nào so kết quả với chỉ tiêu.

### 2.5 Danh mục tình trạng **không được ép**

Bảng danh mục có 6 giá trị. Thực tế Q1 có **10**:

| Giá trị | Q1 | Có trong danh mục? |
|---|---|---|
| Đạt | 659 | ✓ |
| Chưa đánh giá | 250 | ✓ |
| Đang thực hiện | 173 | ✓ |
| *(trống)* | 156 | — |
| `0` | 65 | — |
| Không đạt | 10 | ✓ |
| chưa đánh giá *(thường)* | 10 | biến thể hoa/thường |
| Chưa thực hiện | 7 | ✓ |
| Chưa đạt | 3 | **không có trong danh mục** |
| chưa đạt *(thường)* | 2 | **không có trong danh mục** |

`Đã hoàn thành` có trong danh mục nhưng **không xuất hiện lần nào**.
Data validation có tồn tại trên `J8:J1342` — nó không chặn được paste.

### 2.6 Một nửa mục tiêu **không nối lên mục tiêu Tổng công ty**

`402/811` dòng đăng ký để trống cột `D — Chi tiết mục tiêu cấp 4`.
→ Hợp nhất lên cấp TCT chỉ phủ được **49,6%** số mục tiêu đã đăng ký.

Và `319/811` mã **không được báo cáo lần nào trong Q1**.

---

## 3. Bốn khiếm khuyết nên báo lại ATCL ngay, bất kể trả lời thế nào

1. **47 ô `#NAME?` ở Q2 là dữ liệu đã mất trên màn hình.** Người dùng gõ minh
   chứng bắt đầu bằng dấu `-` (ví dụ `- Quyết định kiện toàn Tổ định mức`);
   Excel đọc dấu `-` đầu ô là công thức. Nội dung vẫn nằm trong trường formula
   của file nhưng Excel hiển thị `#NAME?`, và **mọi bản xuất đều mất nó**.
   Ô: `K37`, `L37`, `L40`, `L52` và 43 ô nữa.
2. **Dropdown mà tài liệu hướng dẫn hứa thì không tồn tại.** Sheet đăng ký chỉ
   có **một** data validation duy nhất (`E7:F817` — danh sách Ban/Đơn vị). Cột
   `A/B/C` (Mục tiêu cấp 1/2/3) không có dropdown nào, trong khi hướng dẫn ghi
   *"chọn từ Dropdown phụ thuộc"*. Năm defined name đang là `#REF!`:
   `List_Level1`, `List_Level2_All`, `List_Level3_All`, `List_TaskGroups`,
   `Ma_Congviec`.
3. **File đòi Excel 2021/365.** Toàn bộ 13.800 ô tra cứu dùng `XLOOKUP`
   (`_xlfn.XLOOKUP`). Trên WPS Office hoặc Excel 2019, **mọi cột xám sẽ là
   `#NAME?`**. Nếu đơn vị nào đang dùng Office cũ thì biểu mẫu trắng thông tin.
4. **Một mã báo cáo mà chưa từng đăng ký:** `NB-NCPT-10`, 3 dòng ở Q1, các cột
   tra cứu trả về rỗng. Và **6 mã có đoạn giữa lệch với cột đơn vị**
   (`NB-KHDT-11` → `MARINE`, `NB-KHDT-12` → `GS`, `NB-KHDT-13` → `MIENTRUNG`,
   `NB-KHDT-18` → `GS`, `NB-KHDT-19` → `MC`, `NB-KHDT-20` → `POS`) — quy tắc
   đặt mã nói đoạn giữa là đơn vị đảm nhận, và 805/811 mã đúng như vậy.

---

## 4. Câu hỏi cần founder / PTSC trả lời

### A — Phạm vi (phải trả lời trước; `AGENTS.md` xếp mục này vào **Ask first**)

- **A1.** `PTSC-Dinh-vi-Pham-vi-GD1.md` §2.2 xếp *"KPI, OKR ... của các Ban chức
  năng khác"* vào **Giai đoạn 3**, và §4 định nghĩa nghiệm thu Giai đoạn 1 bằng
  đúng kịch bản dòng tiền 6 tháng với 3 đơn vị thí điểm. Biểu mẫu ATCL này
  **thay thế**, **đi trước**, hay **chạy song song** với pilot dòng tiền?
- **A2.** Đây là **cụm nghiệp vụ khác**, không phải báo cáo thứ hai cùng cụm.
  Chính tài liệu định vị nói kinh tế của việc chuyển đổi nằm ở chỗ dùng lại
  danh mục chỉ tiêu — sang cụm khác thì **xây lại từ đầu**. PTSC có biết điều
  đó khi chọn biểu mẫu này làm biểu mẫu đầu tiên không?
- **A3.** Quy mô: hợp đồng ký là **TCT + 3 đơn vị**. Biểu mẫu này chạm **27 đầu
  mối** (10 Ban + 16 đơn vị + TCT), 811 mục tiêu, ~1.400 dòng/quý. Pilot với 3
  trong 27, hay cả 27?

### B — Mô hình dữ liệu (quyết định phải xây cái gì)

- **B4.** Kỳ báo cáo là **tháng hay quý**? Anh nói hằng quý; sheet tên "Q1 26"
  nhưng chứa **3 mốc cuối tháng**, và tài liệu hướng dẫn ghi *"nhập ngày báo cáo
  cuối tháng"*. Nếu là tháng thì quý là **tổng của 3 tháng** hay một tuyên bố
  độc lập? Rule #4 bắt `indicator.agg_method` phải có — câu này quyết định nó.
- **B5.** **Chiều dữ liệu đang thiếu ở §2.2 là gì?** Cái gì phân biệt 4 dòng
  `TC-GS-01` cùng ngày 31/01? Công ty con? Loại số liệu (doanh thu / lợi nhuận)?
  Dự án? Không có câu trả lời này thì không lưu được.
- **B6.** **Ban chức năng có phải là "đơn vị" không?** Rule D37 nói phòng ban là
  *chiều*, không bao giờ là dòng trong `entity`. Ở đây 10 Ban nộp báo cáo y như
  đơn vị thành viên. Cho Ban thành `entity` (phá D37), hay thành chiều dưới
  `TCT`? Câu này đổi cây đơn vị, luồng duyệt và phạm vi cách ly dữ liệu.
- **B7.** Với §2.1: anh muốn em xây **record store + màn hình nhập record**
  (đúng kiến trúc, nhưng là bề mặt mới), hay ép biểu mẫu này vào lớp lưới hiện
  có (nhanh hơn, nhưng sai hình dạng và sẽ phải làm lại ở Giai đoạn 2)?

### C — Ngữ nghĩa của số đo (quyết định hệ thống có tính được gì không)

- **C8.** Cột kết quả: **có gán kiểu lúc đăng ký không** (số / % / đếm / văn bản
  + đơn vị), hay giữ tự do? Gán kiểu là **sửa biểu mẫu của ATCL** — cần họ đồng ý.
- **C9.** TIDE có phải **tự đánh giá đạt/không đạt** không? Nếu có, chỉ tiêu
  phải tách thành `toán tử + số + đơn vị`, và 149 chuỗi chỉ tiêu hiện tại phải
  được ATCL chuẩn hoá lại. Nếu không, hệ thống chỉ ghi nhận phán đoán của người
  dùng — và khi đó phần "tính toán" của TIDE gần như không dùng đến ở biểu mẫu này.
- **C10.** Danh mục tình trạng: lấy 6 giá trị hiện có làm chuẩn và **từ chối**
  phần còn lại, hay ATCL muốn sửa danh mục trước? (`Chưa đạt` đang được dùng mà
  không có trong danh mục; `Đã hoàn thành` có trong danh mục mà không ai dùng.)

### D — Vận hành

- **D11.** File này là **bản gộp** hay bản master? Q1 có 20 đơn vị báo cáo, Q2
  có 16, và hai tập lệch nhau: `POS` **0 dòng ở Q1 nhưng 384 dòng ở Q2**; `GS`
  175 rồi 37; `KHDT`, `PC`, `NCPT`, `PHUMY`, `QUANGNGAI`, `MARINE`, `PVSB` có ở
  Q1 mà không có ở Q2. Hiện ATCL thu thập bằng cách nào?
- **D12.** Q2 đã đóng từ 30/06 nhưng **88% dòng vẫn là "Chưa đánh giá"**
  (1.260/1.425). Chu trình chốt thật là gì, và ai chốt?
- **D13.** Có **bước phê duyệt** không? Ai duyệt — ATCL, hay lãnh đạo đơn vị? Số
  liệu sau duyệt có bị đóng băng như dòng tiền không (rule #6)?
- **D14.** Cột `L — Tài liệu đính kèm` đang là văn xuôi kèm số văn bản (305 dòng
  ở Q2, 539 ở Q1). Pilot có cần **đính kèm file thật** theo từng mục tiêu từng
  kỳ không? MinIO đã có, nhưng chưa có gì gắn file vào một toạ độ dữ liệu.
- **D15.** 402/811 mục tiêu không nối lên mục tiêu cấp 4 của TCT (§2.6) — **cố ý**
  (mục tiêu riêng của đơn vị) hay **thiếu dữ liệu**?

---

## 5. Điều em chưa làm

- Chưa viết brief, chưa mở round nào. Câu **A1** chưa trả lời thì mọi thứ dưới
  nó đều là phỏng đoán.
- Chưa đối chiếu 73 mục tiêu cấp 4 với danh mục chỉ tiêu dòng tiền — chỉ khi
  A2 được trả lời "cùng cụm" thì việc đó mới có nghĩa.
- Chưa đo hiệu năng: 811 record × 27 đầu mối × 4 kỳ/năm là bài toán nhỏ so với
  dòng tiền, nhưng em không tuyên bố điều đó cho tới khi có `B3.5`.
