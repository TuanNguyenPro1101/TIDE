# Kế hoạch PoC và Pilot — bảng công việc

**Lập 2026-08-24 trên `819ec72`; rà soát toàn bộ 2026-08-30 trên `25a0dac`.**
Trạng thái mọi mục dưới đây đến từ đo đạc hoặc từ mã nguồn, không từ trí nhớ.
Khi một mục dẫn số, số đó có nguồn.

**Đổi gì ở lượt rà 2026-08-30:** B1.2 không còn "tạm dừng" — founder mở lại
2026-08-29 và tuyến F38–F46 đã chạy, B2 đã vào product, CI xanh trên x86_64 lần
đầu; mục B1b mới ghi lại tuyến đó. B2.3, B2.7 và ghi chú `role_code` ở B3.1 được
kiểm lại trên mã nguồn hôm nay — cả ba vẫn mở, và B3.1 được sửa số dòng.
**Phần A không đổi:** tuyến hiệu năng không chạm màn hình nào.

## Phạm vi, đã chốt với founder 2026-08-24

- **PoC** = trình diễn cho lãnh đạo PTSC. **Không có người dùng thật**, nên không
  có hạng mục hiệu năng. Xem mục ngay dưới về lý do bỏ được.
- **Pilot** = Tổng công ty + **17 đơn vị = 18 thực thể** (chưa tính bản hợp nhất
  của TCT), **~50 người dùng**, mỗi đơn vị 2–3 người.

Văn bản phạm vi `PTSC-Dinh-vi-Pham-vi-GD1.md:283-291` ghi Giai đoạn 1 là *Tổng
công ty + 03 đơn vị thí điểm*. Số người dùng (~50) nằm trong khoảng đã ký
(50–80); **số đơn vị thì không**. `AGENTS.md` xếp việc đổi điều đã hứa trong văn
bản đó vào **Ask first** — cập nhật với PTSC là quyết định của founder.

## Vì sao PoC không cần hạng mục hiệu năng

Kế hoạch bản đầu của tài liệu này đòi đóng F30 trước khi diễn. **Sai, và đây là
lý do:** ô 13.295 ms chỉ tồn tại ở trạng thái *đã* `ANALYZE entity_edge`. Trên
đường demo:

- không có lệnh `ANALYZE` nào trong `tools/demo-up.sh`, `pnpm demo:reset`,
  package `@tide/db` hay bất kỳ migration nào;
- `entity_edge` có đúng **3 dòng** (`packages/db/src/seed.ts:796-799`) và không
  bao giờ thay đổi sau khi seed;
- ngưỡng autoanalyze của PostgreSQL là ~50 thay đổi, nên autovacuum **không bao
  giờ** chạm bảng này ở quy mô demo.

Demo do đó luôn chạy ở nhánh chưa analyse: `resolveBindings` ~**711 ms** ở 159
facts, và mở chi tiết một hồ sơ ~**2,1 giây** đo trên demo sạch. Chậm thấy được,
không hỏng. **Điều tiết nhịp diễn, đừng bấm liên tục.**

Hiệu năng quay lại thành chặn đường ở pilot, nơi có người dùng thật và dữ liệu
tăng — xem B1.

## Trạng thái 12 bước hôm nay

Từ `UAT.md:680-694`: **2 PASS** (bước 4 tính toán sống + cảnh báo định mức;
bước 7 submit/server recalc/snapshot), **9 PARTIAL**, **1 MISSING** (bước 5 —
thuộc tính dự báo trên bản ghi hợp đồng).

---

## Phần A — PoC demo cho lãnh đạo PTSC

Khán giả là **lãnh đạo PTSC**, không phải người dùng nghiệp vụ. Mục tiêu: kể
trọn câu chuyện tài chính trên một máy và xin phê duyệt pilot. **Không** tuyên bố
sẵn sàng vận hành.

### A1 — Chặn đường: phải xong trước khi diễn

| ID | Việc | Vì sao |
|---|---|---|
| **A1.2** | Freeze một SHA cho buổi demo và rehearsal trên đúng SHA đó | **ĐÃ XONG 2026-08-28.** `poc-demo-2 = 84caf1c` chứa D65 và UX mới, đã xanh cả bốn job CI và được rehearsal bằng browser trên đúng SHA. `poc-demo-1 = e375657` giữ nguyên. Xem `REPORT-POC-DEMO-2-2026-08-28.md` |
| **A1.3** | `demo:reset` sạch rồi **đi hết** kịch bản trên đúng máy, màn chiếu và mạng sẽ dùng | `demo-up.sh` từng ship với đường thành công chưa ai đi, mang theo bảy lỗi — trong đó mọi probe gọi `127.0.0.1:8080` còn script in `localhost:8080`, hai địa chỉ khác nhau trên macOS |
| **A1.4** | Cập nhật `UAT.md` cho khớp sản phẩm tại SHA đã freeze | **ĐÃ XONG 2026-08-28.** Capability 11 và phần D65 đã chuyển sang trạng thái hiện hành của `poc-demo-2`; các lượt PoC cũ được giữ nguyên như lịch sử thay vì bị viết lại |

*(A1.1 — đóng F30 trước khi diễn — đã bỏ, xem mục "Vì sao PoC không cần hạng mục
hiệu năng".)*

### A2 — Kịch bản demo 25–35 phút

**Sửa 2026-08-24 sau lượt đi thật (`REPORT-POC1-2026-08-24.md` và
`REPORT-POC2-2026-08-24.md`).** Bản đầu của
kịch bản này bắt **Tổng công ty duyệt hồ sơ của đơn vị**. Sản phẩm **cố ý từ
chối** điều đó: `commit.service.ts:93` đòi thực thể của người thao tác phải *sở
hữu* hồ sơ, và `deploy/delivery-test.sh` chứng minh cả hai chiều qua ingress kèm
watched-red — `parent unit approval refused through ingress: HTTP 403` và
`right-entity approval through ingress: HTTP 201 state=APPROVED`. **Lỗi ở kịch
bản của tôi, không ở sản phẩm** — và mô hình thật kể ra còn hay hơn, vì nó có
**hai cấp duyệt** chứ không phải một.

Không diễn hết 63 bước UAT trước mặt khách.

| ID | Bước diễn | Chứng minh điều gì | Trạng thái |
|---|---|---|---|
| **A2.1** | Nêu vấn đề Excel: nhiều file, khó truy nguyên, chậm tổng hợp | Bối cảnh | không có màn hình |
| **A2.2** | Đơn vị mở hồ sơ, nhập thu/chi, số dư cuối kỳ đổi tức thì | Bước 1, 2 | **PASS** |
| **A2.3** | Vượt định mức → cảnh báo sống; nhập điều chỉnh kèm lý do | Bước 4, 6 | **PASS** |
| **A2.4** | Submit → server tự tính lại; thiếu giải trình thì bị từ chối | Bước 7 | **PASS trên màn hình.** Chốt chặn client chặn trước, nên mã server `MIN_CASH_COMMENT_REQUIRED` không hiện trong browser — người diễn **đừng nói tên mã đó** |
| **A2.5** | Tổng công ty nhận, **trả lại** kèm ý kiến; đơn vị sửa và nộp lại | Bước 8 | **PASS** |
| **A2.6** | **Đơn vị tự phê duyệt hồ sơ của mình** — cấp duyệt thứ nhất | Bước 9 | **PASS** (đường owner-approval, đúng mô hình) |
| **A2.7** | **Tổng công ty mở hồ sơ HỢP NHẤT và phê duyệt** — cấp duyệt thứ hai | Bước 3, 9, 11 | **PASS trên `poc-demo-2`.** Khi thiếu pin, màn hình nêu rõ `0/3` và ba đơn vị thiếu, không đưa ra nút gửi; delivery path chứng minh submit ở `2/3` bị server từ chối HTTP 409 `CONSOLIDATION_NOT_READY`. Sau khi A/B/C được duyệt, parent làm mới, thấy đúng ba pin phiên bản 1 rồi gửi → nhận xử lý → phê duyệt. DB xác nhận đúng ba `consolidation_input`; báo cáo đạt `4 / 4`. Xem `REPORT-POC-DEMO-2-2026-08-28.md`. |
| **A2.8** | Mở `DEBT_PLAN` — số liệu chảy sang từ biểu mẫu vừa duyệt | Liên kết giữa biểu mẫu | **PASS** — `B4 = 4.910.998.990`, `B6 = 89.002.023`, không phải seed; đã lặp lại trong E2E |
| **A2.9** | Mở provenance một ô; xuất Excel và PDF | Bước 11, 12 | **PASS** — provenance hiển thị `closing-balance`; Excel mở bằng WPS Office và PDF mở bằng Preview, artefact để ngoài repository |
| **A2.10** | Dashboard tiến độ | Bước 10 | **PASS**, nhưng **phải đổi bộ lọc kỳ sang `2026-03`** — mặc định là kỳ dẫn xuất (`2026-09`), có 10 hồ sơ nháp, 0 đã phê duyệt và 0 quá hạn. Trong E2E, đổi bộ lọc bằng một lần mở danh sách và một lần chọn kỳ (2 click theo thao tác người dùng); `2026-03` hiện 5 nháp, 5 đã phê duyệt và 5 quá hạn |

**Thời gian mở chi tiết hồ sơ: median 292,2 ms** trên năm lượt, `unit-a-demo`,
`UNIT_A`, `CASHFLOW_DEMO`, kỳ `2026-03`, browser 1280×720. Con số ~2,1 giây tôi
nói trước đó **sai gấp bảy lần** — đó là lý do brief bắt đo lại kèm điều kiện.

### A3 — Tuyệt đối không tuyên bố đã có

| ID | Không nói | Trạng thái thật |
|---|---|---|
| **A3.1** | Ký số | MISSING. `commit.service.ts` có `signatureRef` nhưng không có tích hợp |
| **A3.2** | Ghi ngược Data Platform | MISSING — bước 12 PARTIAL |
| **A3.3** | Thuộc tính dự báo trên hợp đồng | MISSING — bước 5 |
| **A3.4** | Nhắc việc qua email | MISSING — bước 2, 10 |
| **A3.5** | Provenance tổng quát | PARTIAL — mới có cell history |
| **A3.6** | Phân tách người lập / kiểm soát / kế toán trưởng / giám đốc | Chưa có. `commit.service.ts:983` lấy route bước 1 và **cố ý không khớp `role_code`** — comment trong mã nói rõ |

### A4 — Dự phòng và việc còn lại trước khi diễn

| ID | Việc | Vì sao |
|---|---|---|
| **A4.1** | Video 2–3 phút quay sẵn toàn kịch bản | **Founder tự làm; còn chờ trước ngày diễn.** Không giao cho agent thay thế người sẽ đứng demo |
| **A4.2** | Hai file export (Excel + PDF) để sẵn trên máy | **Founder tự làm; còn chờ trước ngày diễn.** E2E đã chứng minh định dạng mở được nhưng không thay thế hai artefact dự phòng trên đúng máy demo |
| **A4.3** | Browser profile riêng cho từng vai, đăng nhập sẵn | **Founder tự làm; còn chờ trước ngày diễn.** Keycloak vẫn dùng tiếng Anh nên profile đăng nhập sẵn cũng tránh một đoạn mở màn kém đồng nhất |
| **A4.4** | **Mở Excel/PDF bằng ứng dụng thật trên máy demo** | A2.9 cần witness thật. **ĐÃ XONG trong E2E (2026-08-24):** `.xlsx` mở bằng WPS Office, `.pdf` mở bằng Preview; artefact nằm ngoài repository |
| **A4.5** | **Diễn thử A2.7** — parent duyệt hồ sơ hợp nhất | **ĐÃ XONG trên `poc-demo-2` (2026-08-28).** D65 chặn trạng thái thiếu pin; sau khi A/B/C duyệt, parent refresh đúng ba pin v1 rồi gửi → nhận xử lý → phê duyệt. Witness: `founder docs/REPORT-POC-DEMO-2-2026-08-28.md` |
| **A4.6** | **Rehearsal candidate `poc-demo-2` có D65 + UX mới** | **ĐÃ XONG 2026-08-28 trên exact SHA `84caf1c`.** Browser click thông thường tại 1440×900 đã đi D65 từ chặn thiếu pin đến duyệt đủ ba pin, rồi kiểm liên kết `DEBT_PLAN`, provenance, hai download, dashboard, báo cáo `4 / 4` và sticky column desktop. Xem `REPORT-POC-DEMO-2-2026-08-28.md` |

---

## Phần B — Pilot: Tổng công ty + 17 đơn vị, 3–5 biểu mẫu

**18 thực thể** (TCT + 17 đơn vị, chưa tính bản hợp nhất của TCT), **~50 người
dùng**, mỗi đơn vị 2–3 người. Chạy thật **tối thiểu 2 kỳ liên tiếp**. Đây là vận
hành, không phải trình diễn.

### B1 — Hiệu năng ở đúng hình dạng 18 thực thể

| ID | Việc | Ngưỡng |
|---|---|---|
| **B1.1** | Đóng F35/F36 — phân biệt worker thật sự hỏng với observer tự khuếch đại tải | **ĐÃ XONG 27/08/2026.** Run `33036028687` trên exact SHA `3ec6629` xanh cả bốn job. Minimum-cash trả đúng `MIN_CASH_COMMENT_REQUIRED`; valid queued submit không còn detail GET trước terminal, hoàn tất `SUBMITTED` sau 33,2 giây; replay và toàn bộ proof phía sau đều chạy. Đây là bằng chứng observer là tác nhân khả dĩ trong điều kiện runner, không phải bằng chứng đã đạt năng lực pilot |
| **B1.2** | Đo lại ở **18 thực thể × 3–5 biểu mẫu**, không ngoại suy từ demo | **Vẫn mở, và giờ chỉ còn một lý do.** Tuyến F38–F55 đã trả lời phần hiệu năng: F50 tìm ra admission 4 là ngưỡng thấp nhất đạt cổng *có xếp hàng thật* (p95 1.660,581 ms), F52 Part B đo bộ nhớ container 148,07 Mi trên hạn mức 358,4 Mi, F54 nâng ceiling lên 4. **Nhưng C3 chỉ nộp MỘT template** (`f37-support.ts:685-686` lọc `cashflowSubmissions`), còn B1.2 đòi **3–5**. Chặn ở **B4.10**. Ngưỡng p95 < 2 s / trần 3 s **không nới** |
| **B1.3** | Capacity test ở 1 và **5 hồ sơ nộp đồng thời**; đo thêm 17 như stress/recovery, không phải cổng mở pilot | **ĐÃ TRẢ LỜI cho hình dạng cổng, 2026-09-01.** F50 đo đúng 5 hồ sơ đồng thời × 5 wave: admission 4 đạt p95 1.660,581 ms / trần 1.671,233 ms, mọi wave đều có job xếp hàng thật. F52 Part B lặp lại trên container thật qua HTTP. **17 hồ sơ (stress/recovery) chưa đo** — vẫn để ngoài cổng như founder đã chốt |
| **B1.4** | Đo trên hạ tầng **giống production, x86**, không phải laptop ARM | `ROADMAP.md:247` |
| **B1.5** | **Mới 2026-08-31.** Tìm envelope tài nguyên nhỏ nhất làm B1.2 đạt — số replica, CPU, RAM, `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` — rồi **giao con số cho PTSC cấp** | **XONG 2026-09-01.** Envelope: **1 replica, admission 4, limit bộ nhớ 512Mi giữ nguyên** (đỉnh đo được 148,07 Mi), và **connection** — thứ B1.5 ban đầu bỏ sót: `R × 30` mặc định, `R × 31` nếu bật notify, Keycloak/admin/reserve cộng thêm riêng. Công thức và số đã tính sẵn ở `deploy/database-roles.md` — **đó là thứ giao cho PTSC cấp**, không phải một comment trong chart |

### B1b — Tuyến hiệu năng F38–F46, cập nhật 2026-08-30

Founder mở lại tuyến này ngày 2026-08-29 để **chẩn đoán**, và nó đã đi xa hơn
chẩn đoán. Tóm tắt để đọc mục B1 ở trên cho đúng:

| vòng | kết quả |
|---|---|
| F38 | Định vị chi phí: một nhánh `UNION ALL` (`coarse_values`) ăn 13,4 s trong 13,6 s và **trả về 0 dòng**, dò `fact_value` **846.279** lần |
| F39 | **Bác** phương án hiển nhiên: đẩy `NOT EXISTS` xuống không đổi số vòng lặp, đúng đến từng chữ số |
| F40 | Tìm ra **B2**: `LATERAL DISTINCT ON` theo toạ độ. Nhánh coarse `846.279` → `832` vòng lặp |
| F41 | Xác nhận ở tầng service: `detail()` p95 `10.628,944 ms` → `198,532 ms` |
| F42 | Chứng minh nhánh **chưa ai từng chạm**: `fv.snapshot_id = es.snapshot_id`, chỉ tới được qua đọc hợp nhất trên con đã ghim |
| F43 | **Bác B2** — và hai cổng đều sai của CTO, không phải ứng viên sai |
| **D66** | Founder chốt 2026-08-30: cổng độ nhạy thống kê giữ 1,25 nhưng chuyển sang **có hướng** |
| **F44** | **B2 vào product.** `coarse_candidates` là dạng `LATERAL`. Analysed median trên workload seed `5.102,838 ms` → `290,108 ms` |
| F45 | B2 làm hỏng guard đồng thời của delivery test — vì nó **nhanh hơn nhịp lấy mẫu 2 giây**, không phải vì sản phẩm hỏng. Guard được dựng lại quanh trần thật của D28 |
| **CI** | **Xanh trên `e9d764c`** — lần đầu tuyến này chạy trên **x86_64**, gồm cả Kubernetes delivery path |
| F46 | Đo lại màn hình F37 với B2. C3 `FAIL` ở p95 ~6.000 ms — chưa biết vì sao |
| **F47** | `/readyz` thật: database round trip sống, probe path đọc từ Deployment đã deploy |
| **F48** | `equality.ts` vào CI — ma trận resolver 4 tháng chưa từng chạy, giờ vitest thu thập |
| **F49** | **Tìm ra nguyên nhân.** Chi phí lớn nhất của đường queued không phải tính toán mà là **cú poll 2 giây mặc định của pg-boss**. Chờ hàng đợi `1.852,734 ms` so với xử lý `835,905 ms` |
| **F50** | Đo bốn núm. Poll đặt ở `work()` **không phải** constructor; bật `notify` một mình làm khoảng nghỉ nhảy lên **29.203 ms** (gấp 25 lần). Admission 4 đạt cổng: p95 `1.660,581 ms` |
| **F51** | Cho các núm một mặt phẳng triển khai — và phát hiện chart **không roll pod** khi ConfigMap đổi. Guard mới liệt kê từ `apiEnvironmentSchema` nên knob tiếp theo không thể bị quên |
| **F52** | **A:** ngân sách connection — ba pool `R × 30`, hai pool vô hình từ chart, viết vào `database-roles.md`. **B:** bộ nhớ container 144→148 Mi qua cả dải, baseline 131 Mi. **Bộ nhớ chưa bao giờ là ràng buộc** |
| **F53** | **Bản sao thứ hai.** Hàng đợi export vẫn trả đúng cú poll đó; reconciler chỉ chạy một lần lúc boot, và bản vá hiển nhiên (thêm interval) sẽ **giết export vừa tạo** nếu thiếu grace |
| **F54** | Ceiling lên **4**; heartbeat runtime + backlog từ cùng một lời gọi. B2.3 và B2.4 đóng |
| **F55** | Chặn `method <> 'FULL'` lúc issuance; `approval`/`submission_event`/`derivation_snapshot` thành **append-only** ở tầng quyền |

**Điều tuyến này đã trả lời, cập nhật 2026-09-01:** B1.3 có số của riêng nó
(F50, F52 Part B); B1.5 xong, envelope đã giao. **Điều nó chưa trả lời:** B1.2
còn mở vì C3 chỉ đo **một** template — chặn ở B4.10; B1.4 vẫn chặn ở B3.5 vì
không có hạ tầng giống production để đo.

**Ba bài học của tuyến này, để không phải học lại:**

1. **Chi phí thật hiếm khi nằm ở chỗ ai cũng nhìn.** Bốn vòng coi tính toán và
   bộ nhớ là ràng buộc; câu trả lời là một hằng số mặc định của thư viện. Dải
   bộ nhớ từ admission 1 tới 4 chỉ **3,97 Mi**.
2. **Bản sao thứ hai luôn tồn tại.** Hàng đợi export giữ nguyên cú poll suốt ba
   vòng sửa hàng đợi submit — và guard dựng ở F51 *về cấu trúc* không thể thấy
   nó, vì nó liệt kê từ schema còn knob export chưa có trong schema để mà thiếu.
3. **Guard cũng phải bị nghi ngờ.** Ba fixture trong tuyến này xanh khi lẽ ra
   phải đỏ: fixture timer của F53 (một `setTimeout` thoả mãn nó), mắt xích
   `AppModule` không ai canh, và một điểm sweep có thể `VALID` khi việc chưa
   xong. Cả ba là lỗ trong **đặc tả**, không phải trong công việc.

### B2 — Bảo mật và vận hành

| ID | Việc | Trạng thái |
|---|---|---|
| **B2.1** | Quyết `automountServiceAccountToken` cho pod API | **ĐÓNG (F60, 2026-09-04).** Đặt `false` trên pod template của **cả hai** Deployment. Delivery test chứng minh trong container: token vắng → vá live thành `true` → pod mới **có** token → khôi phục → lại vắng, ba mã pod khác nhau |
| **B2.2** | Rotation credential owner + chính sách release history Helm | S5 đã thu hẹp claim: `helm rollback` dựng lại credential cũ |
| **B2.3** | `/healthz` thật: database, pg-boss, worker | **ĐÓNG (F54, 2026-09-01).** `/readyz` kiểm database bằng round trip sống (F47), siết thành `submitStartup === 'connected'` (F53), và giờ có **heartbeat runtime**: `boss.getQueue()` chạy mỗi 60 giây trên **cả hai** hàng đợi, báo dưới khoá `heartbeat` **bên cạnh** `startup` chứ không đè lên — `unknown` trước mẫu đầu không phải `failed`. Heartbeat **báo cáo chứ không gate**, có chủ đích, lý do viết ngay cạnh biểu thức |
| **B2.4** | Readiness riêng khác liveness, + metrics backlog hàng đợi | **ĐÓNG (F47 + F54, 2026-09-01).** Nửa đầu: `livenessProbe` giữ `/healthz`, `readinessProbe` sang `/readyz`, delivery test đọc probe path từ Deployment đã deploy. Nửa sau: **backlog** từ chính lời gọi heartbeat — `queuedCount`/`activeCount`/`readyCount`/`deferredCount`, cache trong body `/readyz` và một dòng JSON ra stdout mỗi mẫu. **Không có `/metrics`** — mặt phẳng deploy mới là Ask first |
| **B2.5** | WAL/PITR + **diễn tập phục hồi thật ít nhất một lần** | `ROADMAP.md` Gate 3, chưa làm |
| **B2.6** | Thủ tục can thiệp tay + công cụ kiểm chuỗi audit | **Founder chốt 2026-09-02:** freeze-on-approve đúng với user; **admin đổi được tuỳ ý, điều kiện là có protocol và log để trace back**. Cơ chế: `derivation_snapshot` lưu `fact_watermark` chứ không lưu bản sao số (`0003_fact_store.sql:124`), và resolver lọc `fv.valid_from <= es.fact_watermark` (`binding.repository.ts:576`, `:671`) — nên một fact chèn hôm nay **không** làm nhúc nhích hồ sơ đã duyệt. Ba đường: **A** fact mới `valid_from` thường (mặc định, không đụng chữ ký) · **B** dời watermark (`UPDATE derivation_snapshot`, **không dùng** — xoá vĩnh viễn bản ghi nói hồ sơ được duyệt dựa trên cái gì, đúng thứ `0024` vừa bảo vệ) · **C** fact mới `valid_from` lùi trước watermark (dùng khi thật sự cần hồi tố; hiện trong bảng `Nguồn hình thành số liệu` kèm `reason`). **CẬP NHẬT 2026-09-05 — mô tả cơ chế ở trên đã sai một nửa, và D7-GAP là lý do.** Câu *"một fact chèn hôm nay không làm nhúc nhích hồ sơ đã duyệt"* chỉ đúng cho `valid_from` mặc định. Chính đường **C** — chèn fact với `valid_from` lùi trước watermark — **làm hình đã ký đổi số**, và audit đối kháng đã tái hiện. D7 ghim **định danh** (`tv_id`, `fact_watermark`), không ghim **nội dung**. Hiện trạng sau `0025`–`0027`: đường **C qua sản phẩm đã bị chặn** (loader opening-balance từ chối entry đề ngày tại/sau lưng watermark đã duyệt của chính đơn vị đó ở kỳ đó hoặc kỳ sau); **C qua SQL trực tiếp vẫn làm được và chỉ bị *phát hiện*** — `approval.rendered_hash` lưu vân tay của toàn bộ ô đã render lúc duyệt, và một job chạy **03:30 giờ VN mỗi đêm** dựng lại và so, báo `error` kèm danh sách hồ sơ khi lệch. Ba đường ghi khác đã bị **chặn** ở database: `cell_binding`/`platform_call` dưới template không còn `DRAFT`, `consolidation_input` của hợp nhất đã `APPROVED`, và `submission_cell_value` ngoài `DRAFT`/`RETURNED`. Đường **B** (`UPDATE derivation_snapshot`) vẫn không dùng — `0024` đã thu hồi UPDATE khỏi `tide_app`. **Cả B lẫn C vẫn không tự tố cáo trong chính dữ liệu**, nên `audit_log` vẫn là bằng chứng duy nhất về *ý định*. **Cập nhật 2026-09-06 — chuỗi hash giờ đã kiểm được**: `0028` làm preimage không còn phụ thuộc phiên ghi (trước đó `at::text` render theo `DateStyle`/`TimeZone` của phiên, và không chỗ nào ghim hai thứ đó, nên chuỗi **không chứng minh lại được** — dữ liệu không hỏng, khả năng chứng minh mới hỏng), và `pnpm -F @tide/db verify-audit-chain` đi theo **liên kết** chứ không theo `seq`, vì `seq` là `BIGSERIAL` nên người ghi chọn được thứ tự mà người kiểm duyệt đi. Delivery test có một chân SQL độc lập đi từ đầu chuỗi qua `prev_hash`. **Còn lại: `audit_anchor` chưa từng có dòng nào**, nên kiểm toàn vẹn vẫn phải replay từ hàng 1 — đó là mục cuối của D13. Kế hoạch cũ ở `PLAN-THREE-TASKS-2026-09-02.md`; trạng thái hiện tại ở `TODO-DEPENDENCIES-2026-09-06.md` |
| **B2.7** | Đưa `resolve-bindings.equality.ts` vào CI | **Đóng (F48, 2026-08-31).** Ma trận giờ là `resolve-bindings.f48-equality.test.ts`, vitest thu thập nó trong `pnpm test` — chạy cả trên laptop lẫn CI, không cần sửa workflow — và chạy qua **hai executor**: pool và transaction dựng theo đúng cách production dựng. Bốn control của tôi tự chạy lại đều đỏ đúng chỗ |
| **B2.8** | **Mới, 2026-08-31.** Submit bị load-shed đọc là `PROCESSING` trong lúc chưa vào hàng đợi | `claimProcessing` commit `PROCESSING` (`submit-coordinator.service.ts:188`) rồi `:197` mới enqueue. Có **ba** điểm enqueue: `:104` `ensureProcessingHandoff` (không tự claim), `:126` `claimAfterTimeout`, `:197` load-shed. **Đo lại 2026-09-02, sau khi một review bác brief F56 với 7 blocker — tất cả đều đúng trên source.** *Đã hẹp lại:* reconciler định kỳ 60 s (`submit-queue.service.ts:359`) quét toàn tenant qua DB, nên pod nào có boss khoẻ cũng nhặt được hồ sơ của pod khác; grace 120 s + nhịp 60 s → tối đa ~3 phút, đưa về `DRAFT` với event `WORKER_LOST` (`commit.service.ts:648`) và banner tiếng Việt (`i18n.ts:417`), SPA poll 3 giây (`useSubmissionProcessingPoll.ts`) nên người dùng thấy nó đổi. *Không có nút bấm lại:* `SubmissionDetail.tsx:165-170` đặt `nextStates = []` khi `PROCESSING` — bấm lại chỉ được khi màn hình còn giữ trạng thái `DRAFT` cũ trước 503; sau refresh thì phải chờ reconciler. **Vì sao không sửa bằng compensation:** (a) `boss.send()` là `INSERT` autocommit trên pool riêng của pg-boss (`pg-boss/dist/manager.js:780-781`) và `submit-queue.service.ts:225` gộp mọi lỗi send thành `QUEUE_UNAVAILABLE`, nên exception **không chứng minh** chưa insert — roll back có thể huỷ hồ sơ mà worker đang thật sự giữ; (b) khoảng chết giữa `:188` và `:197` khi tiến trình chết thì compensation không chạm tới được; (c) defect “thành công im lặng” còn nằm ở nhánh inline `processDraft` (`commit.service.ts:830-856`), không chỉ ở `claimProcessing`; (d) kiểm tra theo state đọc từ object đã nạp là **sai** ở `:604`/`:876`/`:893` vì đó là ảnh chụp trước CAS. **Đóng thật = claim-and-enqueue nguyên tử (outbox trong cùng giao dịch)** — `packages/db/`, danger zone, và `submission` state machine là **Ask first**. Hiện **hoãn**: lỗi có giới hạn, tự lành và nhìn thấy được. `founder docs/BRIEF-F56.md` giữ lại làm bản ghi, đã đánh dấu WITHDRAWN |

### B3 — Quyết định của PTSC (Ask first, lead time tính bằng tuần)

Agenda, câu hỏi nguyên văn, đề xuất hai sóng và bảng ghi owner/deadline nằm ở
`founder docs/PILOT-DECISION-PACK.md`. Đây là tài liệu chuẩn bị nội bộ, không tự
thay đổi phạm vi đã ký.

| ID | Câu hỏi | Chặn cái gì |
|---|---|---|
| **B3.1** | **Ma trận phê duyệt**: mấy cấp, ai, uỷ quyền thế nào, ký lên đối tượng nào | **Trả lời một phần, 2026-08-31.** Trong một đơn vị tách **người lập / người duyệt**; chỉ người duyệt được trả lại; **không có uỷ quyền**; nhiều người lập và nhiều người duyệt cùng lúc. Không thêm cấp. → B4.2 co lại thành **thay đổi phân quyền, không phải sửa máy trạng thái**. **Đã trả lời nốt cùng ngày:** nhiều người duyệt thì **một chữ ký là đủ** — đúng hành vi hiện tại, `workflow_route` seed đặt `is_final = TRUE` ở bước 1 nên một lần duyệt là chốt, **không phải làm gì**. Và `APPROVED` của TIDE **đích đến là (b)** — do eOffice bật — nhưng **chưa biết tích hợp thế nào nên đưa vào backlog (B4.9)**; GĐ1 duyệt trong TIDE. **B3.1 coi như đã chốt.** |
| **B3.2** | O3b — mức phân loại an toàn thông tin (1–5) | **Chưa hỏi được. Giả định của mình, không phải câu trả lời của PTSC: cấp ≤ 2, đi tiếp** (2026-08-31). Kèm ràng buộc đã ghi ở ASK: **không xây gì làm việc nâng cấp khó hơn** — image tự chứa, log JSON ra stdout, không thêm dịch vụ ngoài. Phải hỏi lại trước khi ký hợp đồng pilot |
| **B3.3** | O13 — namespace trong cluster sẵn có hay hạ tầng riêng | **Giả định, chưa xác nhận chính thức: namespace riêng trong cụm sẵn có** (2026-08-31). Đúng thứ chart đang giả định, không đổi gì. **Founder xác nhận phần cứng xin theo nhu cầu, nên quota không phải blocker** — hướng phụ thuộc đảo lại: mình chọn envelope, đo, rồi giao con số cho PTSC cấp. Đó là B1.5 |
| **B3.4** | O16 — chính sách PITR | B2.5 |
| **B3.5** | O17 — có môi trường dev/test riêng không | Chỗ đo số Gate 3 |
| **B3.6** | O14 — Keycloak client và role mapping trong realm sẵn có | SSO thật |
| **B3.7** | O12 — chuẩn PDF hệ thống ký số yêu cầu (PAdES?) | Ký số |
| **B3.8** | O4 — giao diện Data Platform, đọc và ghi ngược | Bước 12 |

### B4 — Sản phẩm còn thiếu cho pilot

| ID | Việc | Bước |
|---|---|---|
| **B4.1** | Ký số qua API của PTSC | 8 |
| **B4.2** | ~~Nhiều cấp duyệt + rẽ nhánh + uỷ quyền~~ → **tách người lập/người duyệt và enforce `role_code`** | 7. B3.1 bỏ uỷ quyền và không thêm cấp, nên phần còn lại là phân quyền: `workflow_route.role_code` **đã có sẵn** và seed đã đặt `UNIT_APPROVER`; `commit.service.ts:1023` cố ý chưa khớp nó. Cần thêm vai người lập, khớp vai khi duyệt, và chặn trả lại cho người duyệt. **Đổi cả đăng nhập demo và `UAT.md`** vì cả bốn tài khoản đơn vị hiện là `UNIT_APPROVER`. Quorum một-chữ-ký **không phát sinh việc** |
| **B4.3** | Nhắc việc / cảnh báo quá hạn qua email | 2, 10 |
| **B4.4** | Thuộc tính dự báo trên bản ghi hợp đồng | 5 |
| **B4.5** | Ghi ngược Data Platform | 12 |
| **B4.6** | Ô tường thuật tự do (hiện `patchDraftCells` chỉ nhận ô có binding ghi được) | 6 |
| **B4.0** | **ĐÃ XONG — D65.** Vẫn phát hành `CONSOLIDATED/DRAFT` để theo dõi; chỉ cho gửi duyệt/phê duyệt khi pin khớp toàn bộ hồ sơ hiện hành đã duyệt; kiểm tra lại nguyên tử khi phê duyệt; refresh thủ công. Delivery acceptance `6da981b`, merge `f8c22a0` | 3, 11 |
| **B4.7** | Provision / deprovision người dùng, mapping đơn vị | 10 |
| **B4.8** | Người của Ban TCKT **tự tạo được ít nhất một biểu mẫu, không cần dev** | 1 — đây là tiêu chí Pass của M5 |
| **B4.9** | **Mới, 2026-08-31 — backlog, không phải pilot.** Nhận trạng thái phê duyệt **từ eOffice** thay vì người bấm trong TIDE. Founder chốt đích đến là (b); GĐ1 vẫn duyệt trong TIDE vì `PTSC-Dinh-vi-Pham-vi-GD1.md:172` ghi GĐ1 chạy **trước** khi eOffice tích hợp, và luật #11/D32 cấm gọi thẳng hệ thống khác. **Việc cần làm bây giờ là không làm gì cản đường:** giữ phê duyệt là **một** chuyển trạng thái sau service (`commit.service.ts` `approve`) để một trigger ngoài sau này thay được người bấm; `approval.signature_ref` **đã có** (`0006_submission_workflow.sql:97`) và **đã thông suốt tới API** (`api-contract.ts:471` → `commit.service.ts:1031` → `submission.repository.ts:1700`) — chỉ web UI chưa gửi; `approval.actor` là `TEXT` **không FK sang `app_user`**, nên danh tính người duyệt ngoài TIDE đã lưu được. **Không cần migration nào cho (b)**. **R6 bám vào đâu:** GĐ1 là lúc TIDE chuyển `APPROVED`; khi sang (b) thì nó bám vào sự kiện eOffice, và đó là cùng một chuyển trạng thái nên bất biến không đổi nghĩa. Đây là câu O34 cũ, nay đã trả lời | sau pilot |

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

## Phần C — Cái gì đổi *vì* là 18 thực thể chứ không phải 4

Phạm vi đã ký là TCT + 3 đơn vị = 4 thực thể. Pilot theo định hướng founder là
TCT + 17 = **18 thực thể**, nhưng người dùng vẫn ~50 vì mỗi đơn vị chỉ 2–3
người. Nghĩa là **tải theo cây đơn vị tăng 4,5 lần, tải theo người dùng thì
không**.

| ID | Ở 4 thực thể | Ở 18 thực thể |
|---|---|---|
| **C1** | Hiệu năng khó chịu | **Chặn đường.** Cây đơn vị lớn hơn 4,5 lần, mà `entity_scope` và `subtree` chạy theo cây; `fact_value` chỉ có thêm chứ không bớt |
| **C2** | ~50 người dùng | **Vẫn ~50.** Provision/deprovision thủ công còn khả thi — B4.7 hạ từ *bắt buộc* xuống *nên có trước kỳ hai* |
| **C3** | Burst 3 hồ sơ | **5 hồ sơ cùng lúc** là cổng pilot; 17 hồ sơ là stress/recovery characterization. Worker submit hiện tuần tự, nên vẫn phải đo backlog thật |
| **C4** | Hợp nhất 3 con | **Hợp nhất 17 con.** Đây là chỗ roll-up và `resolveBindings` gặp nhau, và là hình dạng chưa ai đo |
| **C5** | Một người trực được | Không. B5.4 và B5.5 thành điều kiện mở pilot |
| **C6** | Sai sót chạm 3 đơn vị | Chạm 17. Diễn tập phục hồi (B2.5) hết là thủ tục |
| **C7** | Đúng phạm vi đã ký | **Lệch phạm vi đã ký** ở số đơn vị — xem mục đầu |

## Đường găng

**PoC mới:** `poc-demo-2` ✅ → founder hoàn tất A4.1–A4.3 và rehearsal trên
đúng máy/màn chiếu/mạng → diễn. `poc-demo-1` giữ nguyên. Không có hạng mục tối
ưu hiệu năng riêng cho PoC, nhưng một CI đỏ không được miễn.

**Pilot, cập nhật 2026-09-01.** B3.1 đã chốt; B3.2 và B3.3 vẫn chạy trên **giả
định của founder, chưa phải câu trả lời của PTSC** — phải hỏi lại trước khi ký
hợp đồng pilot.

**Đường găng đã đảo chiều.** Trước đây hiệu năng chặn; giờ nó xong (B1.3, B1.5)
và **mọi thứ còn lại đều chờ PTSC hoặc chờ B4.10**:

- **B1.2** chờ **B4.10** — template thứ ba. Phần hiệu năng đã trả lời, cái thiếu
  là *hình dạng dữ liệu*.
- **B1.4** chờ **B3.5** — không có môi trường giống production thì không có số
  x86. Mọi thứ đo được trên laptop đã vắt kiệt.
- **B2.5** chờ **B3.4** — chính sách PITR.
- **B5.2** chờ PTSC cử người.

**Thứ tự còn lại:** B4.10 → B1.2 → B2.5 diễn tập phục hồi → B4.2 → hai kỳ chạy
thật. B1.4 chen vào bất cứ lúc nào B3.5 có câu trả lời.

**Không mở pilot khi B1.2, B2.5, B5.2 chưa xong. B3.1, B1.3, B1.5, B2.3, B2.4,
B2.7, B4.0/D65 đã đóng.**

**Và một việc chưa nằm trong §B4 dù nó chắc chắn xảy ra:** không có đường sửa
một hồ sơ **đã phê duyệt**. `supersedes_id` không có writer nào; founder chốt
2026-09-01 rằng trước mắt **sửa tay trên database** bằng credential owner. Điều
đó biến **B2.6 (runbook)** từ "nên có" thành **bắt buộc trước pilot**: sửa dữ
liệu đã ký mà không có thủ tục viết sẵn thì lần đầu xảy ra sẽ là một câu `UPDATE`
gõ vội, không ai ghi lại giá trị trước đó.
