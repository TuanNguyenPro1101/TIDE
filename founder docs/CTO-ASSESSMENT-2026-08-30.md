# Rà soát toàn dự án — 2026-08-30

**Lập trên `ba4d71e`.** Mọi số dưới đây đọc từ mã nguồn, từ CI, hoặc từ báo cáo
đã merge trong ngày rà soát. Chỗ nào là suy đoán, tôi ghi rõ là suy đoán.

> **Đây là ảnh chụp ngày 2026-08-30 và được giữ nguyên như lịch sử.** Ba câu hỏi
> ở mục 7 đã có trả lời ngày 2026-08-31 và bốn đề xuất ở mục 6 đã đổi thứ tự.
> **Danh sách việc và phụ thuộc hiện hành nằm ở
> `TODO-DEPENDENCIES-2026-08-31.md`**; trạng thái từng hạng mục ở
> `PLAN-PoC-Pilot.md`. Đừng đọc mục 6 và 7 của tài liệu này như kế hoạch đang chạy.

---

## 1. Con số của repo hôm nay

| | |
|---|---|
| Mã sản phẩm | 31.193 dòng TS/TSX |
| Test thật (`*.test.ts`) | 24.666 dòng, **54 file**, 299 test |
| Harness đo đạc | 15.736 dòng — *không phải test, không chạy trong CI* |
| `deploy/delivery-test.sh` | **7.023 dòng** |
| Migration | 23 file |
| `founder docs/` | **152 file, 31.873 dòng** — 59 brief, 33 report, 10 prompt |
| CI | 4 job, xanh trên `e9d764c` (x86_64) |

Hai con số đáng dừng lại:

**Tài liệu đang lớn hơn mã sản phẩm.** 31.873 dòng docs so với 31.193 dòng
sản phẩm. Phần lớn là brief và report — đúng theo thiết kế, vì chúng là bản ghi
của từng vòng. Nhưng nó có nghĩa là **chi phí điều phối đang ngang chi phí xây
dựng**, và đó là điều cần biết khi quyết nhịp tiếp theo.

**`delivery-test.sh` 7.023 dòng là hệ thống lớn thứ hai trong repo.** Nó là
guard duy nhất từng bắt được lỗi thật (`AGENTS.md` nói vậy), nên nó xứng đáng
tồn tại. Nhưng một script bash 7.000 dòng không có test của riêng nó là một
điểm mù: F45 vừa cho thấy một guard bên trong nó đo sai suốt một thời gian mà
không ai biết.

---

## 2. Trạng thái thật, theo hai đường

### PoC — kỹ thuật đã xong, đang chờ founder

`poc-demo-2 = 84caf1c`, đã rehearsal bằng browser trên đúng SHA, CI xanh. Mười
bước kịch bản A2 đều `PASS`.

**Việc còn lại đều là của anh, không phải của agent:**

| | |
|---|---|
| A4.1 | Video 2–3 phút quay sẵn |
| A4.2 | Hai file export để sẵn trên máy |
| A4.3 | Browser profile từng vai, đăng nhập sẵn |
| A1.3 | Đi hết kịch bản trên **đúng máy, màn chiếu và mạng** sẽ dùng |

A1.3 là cái duy nhất trong bốn cái đó từng làm hỏng một lượt: `demo-up.sh` ship
với đường thành công chưa ai đi, mang bảy lỗi.

### Pilot — còn xa, và không phải vì hiệu năng

Từ `UAT.md`: **2 PASS, 9 PARTIAL, 1 MISSING** trên 12 bước nghiệp vụ.

Danh sách sản phẩm còn thiếu cho pilot (B4) vẫn gần như nguyên vẹn: ký số, nhiều
cấp duyệt có enforce `role_code`, nhắc việc qua email, thuộc tính dự báo trên
hợp đồng, ghi ngược Data Platform, ô tường thuật tự do, provision người dùng.

---

## 3. Điều tôi phải nói thẳng về tám vòng vừa rồi

`PLAN-PoC-Pilot.md` viết, từ 2026-08-24 và do chính tôi soạn:

> **PoC** = trình diễn cho lãnh đạo PTSC. **Không có người dùng thật**, nên
> không có hạng mục hiệu năng.

Từ 2026-08-29 tới nay tôi chạy **tám vòng** — F38 đến F46 — và toàn bộ chúng
phục vụ **B1.2**, một cổng của *pilot*.

Việc đó **không sai**: B1.2 là chặn đường thật, F37-R2 kết luận `FAIL`, và tuyến
này đã đưa B2 vào product với CI xanh trên x86_64 lần đầu. Nhưng nó **không nằm
trên đường găng của thứ anh gần ship nhất**, và đường găng đó đang chờ bốn việc
của anh.

Đây đúng vết sẹo đã ghi trong `CLAUDE.md`: *"tôi giả định dự án đang ở pha nào"*.
Tôi không hỏi lại lần này.

**Không có nghĩa là nên dừng F46.** F46 trả lời B1.2 và nó đang chạy. Có nghĩa là
sau F46, mặc định phải là **quay về sản phẩm**, không phải mở vòng hiệu năng kế
tiếp.

---

## 4. Rủi ro lớn nhất không nằm trong repo

`PLAN-PoC-Pilot.md` B3 liệt kê **tám quyết định của PTSC**, lead time tính bằng
tuần, và ghi rõ hai trong số đó phải **"khởi động ngay hôm nay"** — ngày
2026-08-24.

Hôm nay là 2026-08-30. **Sáu ngày.** Tôi không có bằng chứng nào trong repo cho
thấy chúng đã được gửi đi.

| ID | Câu hỏi | Chặn |
|---|---|---|
| **B3.2** | Mức phân loại an toàn thông tin (1–5) | Từ mức 3 phát sinh hồ sơ bắt buộc, có thể pentest, **đổ ngược vào kiến trúc** |
| **B3.3** | Namespace trong cluster sẵn có, hay hạ tầng riêng | **Toàn bộ mô hình triển khai** |
| B3.1 | Ma trận phê duyệt | B4.2, và `role_code` hiện cố ý không enforce |
| B3.6 | Keycloak client / role mapping trong realm sẵn có | SSO thật |
| B3.4 / B3.5 / B3.7 / B3.8 | PITR, môi trường dev/test, chuẩn PDF ký số, giao diện DP | B2.5, chỗ đo Gate 3, ký số, bước 12 |

**Không dòng code nào rút ngắn được lead time này.** Nếu B3.2 trả lời "mức 3
trở lên", nó có thể đổi kiến trúc *sau khi* mình đã tối ưu resolver tám vòng.

Đây là đề xuất số một của tôi, và nó không tốn giờ kỹ thuật nào.

---

## 5. Chất lượng: chỗ mạnh và chỗ yếu

### Mạnh

- **Guard có ca đỏ đã chứng kiến.** Mọi hàng trong bảng "Machine-enforced" của
  `AGENTS.md` đều có negative fixture. F45 vừa chứng minh giá trị của luật đó:
  ca `ceiling-one` chạy hết 107 mẫu rồi fail đúng thiết kế.
- **Vòng review brief đang trả công.** Năm brief gần nhất (F42–F46) nhận **hơn
  bốn mươi** finding từ sol, **không cái nào đổ** khi tôi kiểm lại trên nguồn.
- **Bản ghi trung thực.** Report ghi cả cái không làm được. F43 báo `B2_REJECTED`
  và dừng đúng lúc, dù cổng sai là của tôi.

### Yếu — và đây là đánh giá về chính tôi

**Brief của tôi là mắt xích yếu, không phải phần implement.** Bốn mươi finding
qua năm brief, trong đó nhiều cái sửa **tiền đề** chứ không phải phương pháp:
brief đọc rất chặt trong khi đang chứng minh sai thứ. Ba lỗi lặp lại nhiều nhất:

1. **Proxy** — một đại lượng đứng thay cho đại lượng mình quan tâm. Đếm loop
   thay cho chi phí; "các lần thử đã tới" thay cho "đã đạt trạng thái nhận".
2. **Gọi tên một khi file có hai** — sửa `:808` của F36 khi leg đỏ là F35.
3. **Ngưỡng hậu nghiệm** — chọn số sau khi thấy kết quả, rồi dán nhãn
   pre-committed.

**Cách chữa đang hoạt động:** gửi mọi brief qua model thứ hai trước khi giao dev.
Rẻ hơn nhiều so với vòng nó cứu. Đừng bỏ bước này.

### Điểm mù còn lại

- **B5.4 — không có người review kỹ thuật độc lập.** Anh vừa viết, vừa review,
  vừa deploy, vừa trực. Vòng review brief chỉ che được một phần.
- **`resolve-bindings.equality.ts` chưa bao giờ chạy trong CI** (B2.7). Chín ca
  equality của resolver nằm trong một script không workflow nào gọi.
- **`/healthz` là JSON tĩnh** (B2.3). Không chạm database, pg-boss hay worker.
- **`delivery-test.sh` không có test cho chính nó.**
- **Đường delivery cluster-sạch không chạy được trên laptop này** — ba lượt chết
  ở Keycloak rollout 240 s. CI là nơi duy nhất nhìn thấy leg đó.

---

## 6. Đề xuất, xếp theo thứ tự tôi sẽ làm

| # | Việc | Ai | Vì sao đứng ở đây |
|---|---|---|---|
| **1** | **Gửi B3.2 và B3.3 cho PTSC hôm nay** | Anh | Lead time hàng tuần, không code nào rút ngắn được, và cả hai đổ ngược vào kiến trúc |
| **2** | **Chốt ngày diễn PoC, hoàn tất A4.1–A4.3 + A1.3** | Anh | Kỹ thuật đã xong từ 2026-08-28. Mỗi ngày trôi là một ngày `poc-demo-2` xa `main` thêm |
| **3** | Đọc kết quả F46 | Tôi | Trả lời B1.2 |
| **4** | **Dừng tuyến hiệu năng** trừ khi F46 nói pilot gate vẫn trượt | Tôi | Tám vòng là đủ cho một cổng của pilot khi PoC còn chưa diễn |
| **5** | B3.1 — ma trận phê duyệt | Anh + PTSC | Quyết định B4.2, việc sản phẩm lớn nhất còn lại |
| **6** | Hai việc vận hành rẻ: `/healthz` thật và đưa `equality.ts` vào CI | Dev | Mỗi cái một vòng nhỏ, cả hai giảm rủi ro pilot |
| **7** | B4.2 — nhiều cấp duyệt, enforce `role_code` | Dev | Chỉ bắt đầu sau khi B3.1 có câu trả lời |

**Cái tôi cố tình không đề xuất:** thêm capability mới (import Excel, LLM
summarize, cảnh báo nâng cao). Chúng thú vị, nhưng 9/12 bước nghiệp vụ đang
`PARTIAL` — làm sâu thứ đã hứa đáng giá hơn làm rộng thứ chưa hứa.

---

## 7. Ba câu hỏi tôi cần anh trả lời

1. **Ngày diễn PoC là khi nào?** Nó quyết định thứ tự mọi việc còn lại. Nếu
   trong hai tuần, mục 2 lên đầu và mọi thứ khác nhường đường.
2. **B3.2 và B3.3 đã gửi chưa?** Nếu chưa, đó là rủi ro lịch trình lớn nhất
   trong dự án và nó đang tăng mỗi ngày.
3. **Pilot 18 đơn vị có còn là định hướng không?** Văn bản đã ký ghi TCT + 3 đơn
   vị. Chênh lệch này là **Ask first** và chưa được đóng. Nó đổi B1.2, B1.3, C1
   và C4 — tức là đổi luôn ý nghĩa của F46 đang chạy.
