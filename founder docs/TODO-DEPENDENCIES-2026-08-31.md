# Bảng việc và phụ thuộc — 2026-08-31

Lập trên `2a70f84`. Nguồn là `PLAN-PoC-Pilot.md`, `UAT.md`, `ROADMAP.md` và mã
nguồn, kiểm lại trong ngày. Chỗ nào là **giả định của mình** chứ không phải câu
trả lời của PTSC thì ghi rõ bằng chữ đó.

**Cách đọc.** `Chặn bởi` là điều kiện phải xong trước. `Mở khoá` là thứ đứng chờ
nó. Một dòng không có `Chặn bởi` là **có thể bắt đầu ngay hôm nay**.

Chủ: **F** = founder · **D** = dev (một vòng brief) · **P** = PTSC · **C** = CTO.

---

## 1. Đang chạy ngay lúc này

| ID | Việc | Chủ | Trạng thái |
|---|---|---|---|
| A4.1 | Video 2–3 phút quay sẵn toàn kịch bản | F | **Đang làm**, chưa có kết quả chính thức |
| A4.2 | Hai file export Excel + PDF để sẵn trên máy demo | F | **Đang làm** |
| A4.3 | Browser profile từng vai, đăng nhập sẵn | F | **Đang làm** |
| A1.3 | `demo:reset` sạch rồi **đi hết** kịch bản trên đúng máy, màn chiếu, mạng | F | **Đang làm** |
| G-1 | Mở rộng `brief-language-check` sang file `PROMPT-*` | D | **Đang làm** (phiên riêng) |

**A1.3 là cái duy nhất trong bốn cái đầu từng làm hỏng một lượt.** `demo-up.sh`
ship với đường thành công chưa ai đi và mang bảy lỗi, trong đó mọi probe gọi
`127.0.0.1:8080` còn script in `localhost:8080` — hai địa chỉ khác nhau trên
macOS. Đi hết kịch bản, không đọc lướt.

---

## 2. Có thể bắt đầu ngay — không chờ ai

| ID | Việc | Chủ | Mở khoá | Ghi chú |
|---|---|---|---|---|
| **F-DATE** | **Chốt ngày diễn PoC** | F | Thứ tự của gần như mọi việc còn lại | Kỹ thuật xong từ 2026-08-28 (`poc-demo-2 = 84caf1c`). Mỗi ngày trôi là một ngày candidate xa `main` thêm |
| **B4.2** | Tách người lập / người duyệt, enforce `role_code` | D | Bước 7 của quy trình pilot | B3.1 đã chốt. **Không chạy nếu PoC trong 2 tuần** — xem mục 5 |
| ~~**B1.5**~~ | **F49 xong 2026-08-31 — và câu trả lời không phải tài nguyên.** Chi phí đường hàng đợi là **nhịp poll 2 giây của pg-boss**, không phải recalc: queue wait `1.852,7 ms` so với processor `835,9 ms`, và mô hình `2000 − 835,9 = 1.164,1` dự đoán 23 khoảng dispatch đo được (trung bình `1.185,6`, lệch **1,9%**). Núm cần thử là `pollingIntervalSeconds` hoặc cờ `notify` — **F50** | D + C | F50 | Kế hoạch chi tiết: `PLAN-B1-PERFORMANCE-2026-08-31.md`. **Một quyết định Ask first phải có trước:** pool database mặc định 10/tiến trình, cố ý theo comment ở `database.ts`, và không có biến môi trường — không mở thì phép đo đo pool chứ không đo database. Một pod thực tế mở tới **30** kết nối (Kysely 10 + hai pg-boss × 10) |
| **B2.6** | Runbook sự cố + rota trực | F | Điều kiện vận hành pilot | Không tốn giờ dev |
| **B5.1–B5.3** | Chủ quản nghiệp vụ · data steward · 3–5 người dùng nòng cốt | F + P | B6 đo được, B4.8 nghiệm thu được | Lead time con người, không phải kỹ thuật |
| **B5.4** | Người review kỹ thuật độc lập | F | Giảm rủi ro của toàn bộ phần còn lại | Hiện founder vừa viết, vừa review, vừa deploy, vừa trực |

---

## 3. Đang chờ một câu trả lời của PTSC

| ID | Câu hỏi | Chặn cái gì | Trạng thái hôm nay |
|---|---|---|---|
| B3.2 | Cấp độ an toàn thông tin 1–5 | Từ cấp 3: hồ sơ bắt buộc, có thể pentest, egress allowlist, log sang SIEM | **Giả định của mình: ≤ 2.** Phải hỏi lại **trước khi ký hợp đồng pilot**, không phải trước PoC |
| B3.3 | Namespace trong cụm sẵn có | Mô hình triển khai | **Giả định của mình: namespace riêng trong cụm sẵn có.** Đúng thứ chart giả định. **Phần cứng xin theo nhu cầu ⇒ không còn là blocker** |
| B3.4 | Chính sách PITR | B2.5 | Chưa hỏi |
| B3.5 | Có môi trường dev/test riêng không | Chỗ đo B1.4 và chỗ diễn tập B2.5 | Chưa hỏi. **Diễn tập phục hồi trên production là không chấp nhận được** |
| B3.6 | Keycloak client và role mapping trong realm sẵn có | SSO thật | Chưa hỏi |
| B3.7 | Chuẩn PDF hệ thống ký số yêu cầu (PAdES?) | B4.1 | Chưa hỏi |
| B3.8 | Giao diện Data Platform, đọc và ghi ngược | B4.5, bước 12 | Chưa hỏi |
| B3.1 | Ma trận phê duyệt | B4.2 | **ĐÃ CHỐT 2026-08-31** |

**Giữ ràng buộc đi kèm giả định B3.2:** không xây gì làm việc nâng lên cấp 3 khó
hơn — image tự chứa, log JSON ra stdout, không thêm dịch vụ ngoài. Hiện đang
đúng. **Không tự thiết kế theo cấp 3 để phòng xa** — tốn thật và có thể thừa.

---

## 4. Hiệu năng — hướng phụ thuộc vừa đảo lại

Trước hôm nay, kế hoạch là *chờ PTSC nói cho biết có bao nhiêu CPU rồi mới đo*.
Founder xác nhận **phần cứng xin theo nhu cầu**, nên việc đúng là ngược lại:
**mình quyết envelope, đo, rồi giao con số cho họ cấp.**

| ID | Việc | Chặn bởi | Ngưỡng |
|---|---|---|---|
| **B1.2** | Đo ở 18 thực thể × 3–5 biểu mẫu | B1.5 chọn envelope | **p95 < 2 s, trần 3 s — không nới** |
| **B1.5** | Tìm envelope nhỏ nhất đạt ngưỡng, giao yêu cầu tài nguyên | — | Xuất ra: số replica, CPU, RAM, `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` |
| **B1.3** | Capacity ở 1 và 5 hồ sơ đồng thời; 17 là stress, không phải cổng | B1.2 | 5 là tải pilot founder đã chốt |
| **B1.4** | Đo trên hạ tầng giống production, x86 | B3.5 (chỗ đo) | `ROADMAP.md:247` |

**Bức tường đã biết nằm ở đâu, F38–F46 đã chỉ ra:** resolver không còn là vấn đề
(analysed median `5.102,838` → `290,108 ms`). Trong C3, **mười hồ sơ nộp đồng bộ
ở ~724 ms — trong ngân sách gấp ba** — còn toàn bộ p95 đến từ mười lăm hồ sơ đi
hàng đợi, `1.966` → `6.260 ms`.

**Đính chính 2026-08-31, do review F49 tìm ra và em đã kiểm trên nguồn:** câu
"nhịp rút là 2 recalc đồng thời" **sai**. `SUBMIT_MAX_CONCURRENT_RECALCULATIONS`
là **trần kết nạp** dùng chung cho cả đường đồng bộ lẫn đường hàng đợi
(`submit-processing.service.ts:70`). Phía hàng đợi chỉ có **một** worker —
`boss.work(...)` gọi đúng một lần, không truyền option
(`submit-queue.service.ts:255`), pg-boss mặc định `localConcurrency = 1`
(`attorney.js:298`) — và `process(jobs)` là **vòng `for` await tuần tự**
(`:339`). Nên **job trong hàng đợi được rút từng cái một**; slot thứ hai của
semaphore chỉ có thể dùng cho một submit chạy đồng bộ. Nâng semaphore làm **nhiều
hồ sơ chạy inline hơn**, chứ không làm worker rút nhanh hơn.

**Nên B1.5 là một bài toán chỉnh núm, không phải bài toán tối ưu code.** Số học
gợi ý 5 chỗ thì cả năm hồ sơ mỗi đợt chạy đồng bộ và màn hình qua — nhưng nâng
chỗ thì nâng tải database, **và điều đó phải đo chứ không phải suy ra**. Đây là
lý do B1.5 là một vòng thật, không phải một dòng trong values.yaml.

---

## 5. Sản phẩm còn thiếu cho pilot

| ID | Việc | Chặn bởi | Ghi chú |
|---|---|---|---|
| **B4.2** | Tách vai + enforce `role_code` | B3.1 ✅ | **Đổi đăng nhập demo và `UAT.md`** — cả bốn tài khoản đơn vị hiện là `UNIT_APPROVER`. Quorum một-chữ-ký **không phát sinh việc**: seed đã đặt `is_final = TRUE` ở bước 1 |
| B4.1 | Ký số qua API của PTSC | B3.7 | |
| B4.3 | Nhắc việc / cảnh báo quá hạn qua email | — | Cần quyết kênh gửi |
| B4.4 | Thuộc tính dự báo trên bản ghi hợp đồng | B3.8 | |
| B4.5 | Ghi ngược Data Platform | B3.8 | |
| B4.6 | Ô tường thuật tự do | — | `patchDraftCells` hiện chỉ nhận ô có binding ghi được |
| **B4.10** | **Mới, 2026-08-31.** Biểu mẫu thật thứ ba (phạm vi nói 3–5, hiện có hai) | B5.1, B5.3 | Không phải việc hiệu năng, nhưng **chặn B1.2**: không thể đo "18 thực thể × 3–5 biểu mẫu" với hai |
| ~~**B4.11**~~ | **ĐÃ SỬA 2026-08-31, inline.** PDF in số theo kiểu en-US (`VND 4,222,000,000`) thay vì kiểu Việt | — | `vietnameseNumericText` trong `layout.ts` đổi quy ước **chỉ cho chữ PDF vẽ ra**; `.xlsx` giữ nguyên đầu ra SheetJS vì Excel render lại theo locale người đọc. Hai guard mới, đã xem đỏ khi hoàn nguyên bản sửa. **Không nằm trong `poc-demo-2`** — thay đổi ở `main` |
| B4.7 | Provision / deprovision người dùng, mapping đơn vị | B3.6 | |
| B4.8 | **Ban TCKT tự tạo được một biểu mẫu, không cần dev** | B5.1, B5.3 | **Tiêu chí Pass của M5** |
| B4.9 | Nhận trạng thái duyệt từ eOffice | Backlog — chưa biết hình dạng tích hợp | **Không cần migration.** Việc bây giờ là **phủ định**: giữ phê duyệt là một chuyển trạng thái sau `commit.service.ts`, đừng tái dùng `approval.signature_ref` vào việc khác |

---

## 6. Bảo mật và vận hành

| ID | Việc | Chặn bởi | Trạng thái |
|---|---|---|---|
| B2.5 | **WAL/PITR + diễn tập phục hồi thật ít nhất một lần** | B3.4, B3.5 | Chưa làm. **Điều kiện mở pilot** |
| B2.1 | Quyết `automountServiceAccountToken` cho pod API | — | Chưa set ở đâu; S5 báo, không sửa |
| B2.2 | Rotation credential owner + chính sách release history Helm | — | `helm rollback` dựng lại credential cũ |
| B2.3 | Heartbeat sức khoẻ hàng đợi lúc chạy | — | **Nửa còn lại của F47.** `queueStatus` chỉ ghi lúc khởi động; pg-boss chết sau boot vẫn đọc `connected` |
| B2.4 | Metrics backlog hàng đợi | B1.5 (biết cần đo gì) | Nửa đầu xong ở F47 |
| B2.8 | Submit load-shed kẹt `PROCESSING` khi pg-boss chết | — | **Ask first** — `submission` state machine. Ý CTO: chưa vội, `/readyz` đã giảm phơi nhiễm |
| B2.6 | Runbook + rota trực | B5.5 | |

---

## 7. Đường găng, vẽ ra

```mermaid
graph LR
  FDATE["F-DATE<br/>chốt ngày diễn PoC"] --> A143["A1.3 + A4.1-3<br/>founder, đang làm"]
  A143 --> POC["Diễn PoC"]

  POC -.->|"nếu PoC gần,<br/>B4.2 chờ"| B42["B4.2<br/>tách vai + role_code"]
  B31["B3.1 ✅ đã chốt"] --> B42

  B15["B1.5<br/>chọn envelope tài nguyên"] --> B12["B1.2<br/>đo 18 thực thể"]
  B12 --> B13["B1.3 capacity"]
  B35["B3.5<br/>môi trường dev/test"] --> B14["B1.4<br/>đo trên x86 giống prod"]
  B12 --> B14

  B34["B3.4 PITR"] --> B25["B2.5<br/>diễn tập phục hồi"]
  B35 --> B25

  B51["B5.1-5.3<br/>người phía PTSC"] --> B48["B4.8<br/>TCKT tự tạo biểu mẫu"]

  B12 --> PILOT["Mở pilot"]
  B25 --> PILOT
  B52["B5.2 data steward"] --> PILOT
  B42 --> PILOT

  classDef done fill:#d7ede0,stroke:#3f7f5f;
  classDef now fill:#fdf0d5,stroke:#b8860b;
  class B31 done;
  class A143,FDATE now;
```

**Điều kiện mở pilot: B1.2, B2.5, B5.2, B4.2.** B3.1 và B4.0/D65 đã đóng.

---

## 8. Thứ tự CTO đề nghị

| # | Việc | Chủ | Vì sao đứng ở đây |
|---|---|---|---|
| 1 | **Chốt ngày diễn PoC** | F | Nó quyết B4.2 chạy trước hay sau, và không tốn giờ kỹ thuật nào |
| 2 | Hoàn tất A4.1–A4.3 + **đi hết** A1.3 | F | Đang làm |
| 3 | Gửi B3.4, B3.5, B3.6 cho PTSC | F | Lead time hàng tuần, ba câu này chặn B2.5, B1.4 và B4.7 |
| 4 | **B1.5** — chọn envelope, đo, giao yêu cầu tài nguyên | D + C | Không còn chờ PTSC. Đây là việc kỹ thuật lớn nhất còn lại |
| 5 | **B4.2** sau buổi diễn | D | Nó đổi kịch bản demo |
| 6 | B2.3 heartbeat, B2.4 metrics | D | Rẻ, và B2.4 cần biết B1.5 đo gì |

**Cái cố tình không đề xuất:** thêm capability mới — import Excel, LLM tóm tắt,
cảnh báo nâng cao. `UAT.md` đang **2 PASS, 9 PARTIAL, 1 MISSING** trên 12 bước
nghiệp vụ. Làm sâu thứ đã hứa đáng giá hơn làm rộng thứ chưa hứa.
