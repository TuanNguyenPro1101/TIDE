# Kế hoạch PoC và Pilot — bảng công việc

**Lập 2026-08-24, trên `819ec72`.** Trạng thái mọi mục dưới đây đến từ đo đạc
hoặc từ mã nguồn, không từ trí nhớ. Khi một mục dẫn số, số đó có nguồn.

## Một điểm phải chốt trước

Founder xác định **PoC = 3 đơn vị, Pilot = đủ 18 đơn vị**. Văn bản phạm vi
`PTSC-Dinh-vi-Pham-vi-GD1.md:283-291` ghi Giai đoạn 1 là **Tổng công ty + 03 đơn
vị thí điểm, 50–80 người dùng, tối thiểu 02 kỳ chạy thật**. `AGENTS.md` liệt
"thay đổi điều đã hứa trong `PTSC-Dinh-vi-Pham-vi-GD1.md`" vào **Ask first**.

Bảng này được lập theo định hướng của founder (18 đơn vị), và **Phần C** liệt kê
riêng những gì thay đổi *vì* là 18 chứ không phải 3. Việc cập nhật văn bản phạm
vi với PTSC là quyết định của founder, không phải của tài liệu này.

## Trạng thái 12 bước hôm nay

Từ `UAT.md:680-694`: **2 PASS** (bước 4 tính toán sống + cảnh báo định mức;
bước 7 submit/server recalc/snapshot), **9 PARTIAL**, **1 MISSING** (bước 5 —
thuộc tính dự báo trên bản ghi hợp đồng).

---

## Phần A — PoC demo, 3 đơn vị

Mục tiêu: kể trọn câu chuyện tài chính trên một máy, thuyết phục Ban TCKT và
Giám đốc Chuyển đổi số, xin phê duyệt pilot. **Không** tuyên bố sẵn sàng vận
hành.

### A1 — Chặn đường: phải xong trước khi diễn

| ID | Việc | Vì sao | Bằng chứng hôm nay |
|---|---|---|---|
| **A1.1** | Đóng F30 tới mức không còn timeout ở quy mô demo | Ô tệ nhất của `main` — 359 facts, đã analyse — mất **13.295 ms** và đọc **49.961.775** block, cách `SUBMIT_TIMEOUT_MS` (15.000 ms) đúng **1,7 giây** trên laptop. Đây chính là cú CI đỏ | `F30-plans/main-359.json` |
| **A1.2** | Freeze một SHA cho buổi demo, rehearsal trên đúng SHA đó | Demo trên nhánh đang phát triển là cách chắc chắn nhất để gặp lỗi lạ trước mặt khách | — |
| **A1.3** | Chạy `demo:reset` sạch + đi hết kịch bản trên đúng máy/màn chiếu/mạng sẽ dùng | `demo-up.sh` từng ship với đường thành công chưa ai đi, mang theo bảy lỗi | `AGENTS.md` |
| **A1.4** | Cập nhật `UAT.md` cho khớp sản phẩm tại SHA đã freeze | Tài liệu trôi năm vòng một lần rồi; founder đang test *từ* nó | `UAT.md` |

### A2 — Kịch bản demo 25–35 phút

Không diễn hết 63 bước UAT trước mặt khách.

| ID | Bước diễn | Chứng minh điều gì |
|---|---|---|
| **A2.1** | Nêu vấn đề Excel: nhiều file, khó truy nguyên, chậm tổng hợp | Bối cảnh |
| **A2.2** | Đơn vị mở hồ sơ, nhập thu/chi, xem số dư cuối kỳ đổi tức thì | Bước 1, 2 |
| **A2.3** | Vượt định mức tiền mặt → cảnh báo sống, nhập điều chỉnh kèm lý do | Bước 4, 6 — **đã PASS** |
| **A2.4** | Submit → server tự tính lại, từ chối nếu thiếu giải trình | Bước 7 — **đã PASS**, và luật chạy trên số server |
| **A2.5** | Tổng công ty rà soát, **trả lại** kèm ý kiến; đơn vị sửa, nộp lại | Bước 8 |
| **A2.6** | Phê duyệt trên hệ thống | Bước 9 — **gọi đúng là "phê duyệt", không gọi "ký số"** |
| **A2.7** | Mở `DEBT_PLAN` — số liệu chảy sang từ biểu mẫu vừa duyệt | Liên kết giữa biểu mẫu, không phải seed |
| **A2.8** | Mở provenance một ô; xuất Excel và PDF, mở bằng ứng dụng thật | Bước 11, 12 |
| **A2.9** | Dashboard tiến độ; đề nghị phê duyệt pilot | Bước 10 |

### A3 — Tuyệt đối không tuyên bố đã có

| ID | Không nói | Trạng thái thật |
|---|---|---|
| **A3.1** | Ký số | MISSING. `commit.service.ts` có `signatureRef` nhưng không có tích hợp |
| **A3.2** | Ghi ngược Data Platform | MISSING — bước 12 PARTIAL |
| **A3.3** | Thuộc tính dự báo trên hợp đồng | MISSING — bước 5 |
| **A3.4** | Nhắc việc qua email | MISSING — bước 2, 10 |
| **A3.5** | Provenance tổng quát | PARTIAL — mới có cell history |
| **A3.6** | Phân tách người lập / kiểm soát / kế toán trưởng / giám đốc | Chưa có. `commit.service.ts:983` lấy route bước 1 và **cố ý không khớp `role_code`** — comment trong mã nói rõ |

### A4 — Dự phòng

| ID | Việc |
|---|---|
| **A4.1** | Video 2–3 phút quay sẵn toàn kịch bản |
| **A4.2** | Hai file export (Excel + PDF) để sẵn trên máy |
| **A4.3** | Browser profile riêng cho từng vai, đăng nhập sẵn |

---

## Phần B — Pilot, Tổng công ty + 18 đơn vị, 3–5 biểu mẫu

Mục tiêu: chạy thật **tối thiểu 2 kỳ liên tiếp**. Đây là vận hành, không phải
trình diễn.

### B1 — Hiệu năng ở đúng hình dạng 19 thực thể

| ID | Việc | Ngưỡng |
|---|---|---|
| **B1.1** | Đóng F30/F31 — bỏ ~30 ms hằng số và sàn ~88 ms | Cổng F30 giữ nguyên: lệch statistics ≤ 1,25×, không hồi quy ô nào quá 1,25× |
| **B1.2** | Đo lại ở **19 thực thể × 3–5 biểu mẫu**, không ngoại suy từ demo | p95 mở & submit < 2 s, trần cứng 3 s (`ROADMAP.md:248`) |
| **B1.3** | Capacity test đúng burst chốt kỳ: 18 đơn vị nộp cùng lúc | Worker submit hiện tuần tự; phải biết backlog thật |
| **B1.4** | Đo trên hạ tầng **giống production, x86**, không phải laptop ARM | `ROADMAP.md:247` |

### B2 — Bảo mật và vận hành

| ID | Việc | Trạng thái |
|---|---|---|
| **B2.1** | Quyết `automountServiceAccountToken` cho pod API | Chưa set ở đâu — S5 báo, không sửa |
| **B2.2** | Rotation credential owner + chính sách release history Helm | S5 đã thu hẹp claim: `helm rollback` dựng lại credential cũ |
| **B2.3** | `/healthz` thật: database, pg-boss, worker | Hiện trả JSON tĩnh (`app.controller.ts:4`) |
| **B2.4** | Readiness riêng khác liveness, + metrics backlog hàng đợi | Chưa có |
| **B2.5** | WAL/PITR + **diễn tập phục hồi thật ít nhất một lần** | `ROADMAP.md` Gate 3, chưa làm |
| **B2.6** | Runbook sự cố + rota trực | Chưa có |
| **B2.7** | Đưa `resolve-bindings.equality.ts` vào CI | Chưa bao giờ chạy trong CI — script standalone |

### B3 — Quyết định của PTSC (Ask first, lead time tính bằng tuần)

| ID | Câu hỏi | Chặn cái gì |
|---|---|---|
| **B3.1** | **Ma trận phê duyệt**: mấy cấp, ai, uỷ quyền thế nào, ký lên đối tượng nào | Bước 7, 8, 9 — và `role_code` hiện không được enforce |
| **B3.2** | O3b — mức phân loại an toàn thông tin (1–5) | Từ mức 3 trở lên phát sinh hồ sơ bắt buộc, có thể pentest, và yêu cầu đổ vào kiến trúc |
| **B3.3** | O13 — namespace trong cluster sẵn có hay hạ tầng riêng | Toàn bộ mô hình triển khai |
| **B3.4** | O16 — chính sách PITR | B2.5 |
| **B3.5** | O17 — có môi trường dev/test riêng không | Chỗ đo số Gate 3 |
| **B3.6** | O14 — Keycloak client và role mapping trong realm sẵn có | SSO thật |
| **B3.7** | O12 — chuẩn PDF hệ thống ký số yêu cầu (PAdES?) | Ký số |
| **B3.8** | O4 — giao diện Data Platform, đọc và ghi ngược | Bước 12 |

### B4 — Sản phẩm còn thiếu cho pilot

| ID | Việc | Bước |
|---|---|---|
| **B4.1** | Ký số qua API của PTSC | 8 |
| **B4.2** | Nhiều cấp duyệt + rẽ nhánh + uỷ quyền, enforce `role_code` | 7 |
| **B4.3** | Nhắc việc / cảnh báo quá hạn qua email | 2, 10 |
| **B4.4** | Thuộc tính dự báo trên bản ghi hợp đồng | 5 |
| **B4.5** | Ghi ngược Data Platform | 12 |
| **B4.6** | Ô tường thuật tự do (hiện `patchDraftCells` chỉ nhận ô có binding ghi được) | 6 |
| **B4.7** | Provision / deprovision người dùng, mapping đơn vị | 10 |
| **B4.8** | Người của Ban TCKT **tự tạo được ít nhất một biểu mẫu, không cần dev** | 1 — đây là tiêu chí Pass của M5 |

### B5 — Con người

| ID | Vai | Vì sao |
|---|---|---|
| **B5.1** | Chủ quản nghiệp vụ phía PTSC | Không có thì phạm vi trôi |
| **B5.2** | Data steward — người duyệt chỉ tiêu mới duy nhất | Không có thì danh mục chỉ tiêu phình, hợp nhất hỏng — đúng thứ đang đi thay thế |
| **B5.3** | 3–5 người dùng nghiệp vụ nòng cốt có thời gian phân bổ | Không có thì không ai chạy rehearsal |
| **B5.4** | Người review kỹ thuật độc lập với người viết code | Hiện founder vừa viết, vừa review, vừa deploy, vừa trực |
| **B5.5** | Trực sự cố có người thay | 18 đơn vị × burst chốt kỳ |

### B6 — Thước đo pilot

| ID | Chỉ số |
|---|---|
| **B6.1** | Thời gian hoàn thành một hồ sơ, so với Excel |
| **B6.2** | Tỷ lệ nộp đúng hạn |
| **B6.3** | Tỷ lệ bị trả lại |
| **B6.4** | Số lần đơn vị quay lại dùng Excel song song |
| **B6.5** | Số biểu mẫu phải viết code riêng — **tiêu chí Fail nếu ≥ 2** |
| **B6.6** | p95 mở/submit và backlog tại giờ chốt kỳ |

---

## Phần C — Cái gì đổi *vì* là 18 đơn vị chứ không phải 3

| ID | Ở 3 đơn vị | Ở 18 đơn vị |
|---|---|---|
| **C1** | Hiệu năng là khó chịu | Hiệu năng là **chặn đường**. Số fact và số thực thể đều tăng, mà `fact_value` chỉ có thêm chứ không bớt |
| **C2** | 50–80 người dùng | Vài trăm. Provision/deprovision thủ công không còn khả thi — B4.7 chuyển từ *nên có* sang *bắt buộc* |
| **C3** | Burst chốt kỳ 3 hồ sơ | 18 hồ sơ cùng lúc, worker submit tuần tự. B1.3 bắt buộc |
| **C4** | Một người trực được | Không. B5.4 và B5.5 chuyển thành điều kiện mở pilot |
| **C5** | Sai sót chạm 3 đơn vị | Chạm 18. Diễn tập phục hồi (B2.5) không còn là thủ tục |
| **C6** | Đúng phạm vi đã ký | **Lệch phạm vi đã ký** — xem mục đầu |

---

## Đường găng

**PoC:** A1.1 → A1.2 → A1.3 → A1.4 → diễn.

**Pilot:** B3.2 và B3.3 khởi động **ngay hôm nay** (lead time hàng tuần, và
chúng đổ ngược yêu cầu vào kiến trúc) ‖ B1.1 → B1.2 → B1.4 → B1.3 →
B2.5 diễn tập → B3.1 chốt ma trận duyệt → B4.1/B4.2 → hai kỳ chạy thật.

**Không mở pilot khi B1.2, B2.5, B3.1, B5.2 chưa xong.**
