# Tổng kết tuyến hiệu năng F38 → F46

**Đóng 2026-08-31 trên `9599da2`, CI xanh cả bốn job.** Chín vòng, từ 2026-08-29
đến 2026-08-31. Mọi số dưới đây đọc từ báo cáo đã merge hoặc từ CI; chỗ nào là
giả thuyết, tôi ghi là giả thuyết.

---

## 1. Kết quả một dòng

**B2 vào product và làm đúng việc của nó. Cổng pilot vẫn đóng, nhưng nó đóng ở
chỗ khác — và tuyến này chứng minh được chỗ đó là đâu.**

---

## 2. Chuỗi chín vòng

| vòng | hỏi gì | trả lời |
|---|---|---|
| **F38** | Chi phí nằm ở đâu | Một nhánh `UNION ALL` (`coarse_values`) ăn **13,4 s trong 13,6 s** và **trả 0 dòng**, dò `fact_value` **846.279** lần |
| **F39** | Đẩy `NOT EXISTS` xuống có cứu được không | **Không.** Số vòng lặp **giống hệt đến từng chữ số**. Đó là hình dạng join, không phải thiếu bộ lọc |
| **F40** | Ứng viên nào | **B2** — `LATERAL DISTINCT ON` theo toạ độ. Nhánh coarse `846.279` → **832** vòng lặp |
| **F41** | Ở tầng service thì sao | `detail()` p95 `10.628,944` → **`198,532 ms`** |
| **F42** | Nhánh chưa ai từng chạm | `fv.snapshot_id = es.snapshot_id` — chỉ tới được qua đọc hợp nhất trên con đã ghim. B2 khớp tuyệt đối |
| **F43** | Đưa vào product | **`B2_REJECTED`** — và **cả hai cổng đều sai của CTO**, không phải ứng viên sai |
| **D66** | Founder chốt | Cổng độ nhạy giữ **1,25** nhưng chuyển sang **có hướng** |
| **F44** | Đưa vào product, lần hai | **`B2_LANDED`.** Analysed median `5.102,838` → **`290,108 ms`** |
| **F45** | Guard đồng thời bị B2 làm hỏng | Không phải sản phẩm hỏng — B2 **nhanh hơn nhịp lấy mẫu 2 giây**. Guard dựng lại quanh trần thật của D28 |
| **F46** | Cổng pilot có mở không | **Chưa.** Nhưng bức tường đã đổi chỗ — xem mục 4 |

---

## 3. Những con số đáng giữ

**Resolver, workload seed 159 facts / 101 binding:**

| | trước | sau |
|---|---|---|
| analysed median | `5.102,838 ms` | **`290,108 ms`** |
| unanalysed median | `714,689 ms` | `709,138 ms` |
| tỉ lệ analysed/unanalysed | `7,14` | **`0,41`** |
| `detail()` p95 (tầng service) | `10.628,944 ms` | **`198,532 ms`** |

**C3 — 25 hồ sơ, 5 đợt × 5, thời gian tới trạng thái cuối bền vững:**

| C3 p95 | reverted (trước B2) | B2 |
|---|---|---|
| unanalysed | `5.999,345 ms` | `5.973,605 ms` |
| **analysed** | **`35.661,940 ms`** | **`6.014,356 ms`** |

**B2 xoá sạch hình phạt của trạng thái analysed dưới tải đồng thời — 5,9 lần.**
Hai tập bằng chứng được xác nhận là hai resolver thật sự khác nhau: B2 mang
`compiledSqlSha256 = 8f12876d…`, reverted mang `659369e6…`.

**Tác dụng phụ đáng kể:** bộ test API tự nó chạy nhanh hơn, `346 s` → `190 s`.

---

## 4. Bức tường còn lại, và nó không phải resolver

Đây là phát hiện đáng giá nhất của cả tuyến, và nó đến từ việc tách C3 theo
**đường đi từng lần nộp** — dữ liệu đã có sẵn trong artefact, không cần đo thêm:

| đường | n | min | median | max |
|---|---|---|---|---|
| **đồng bộ** | 10 | `706,6` | **`723,7`** | `729,1` |
| **hàng đợi** | 15 | `1.966,0` | `3.963,3` | **`6.260,0`** |

**Nộp đồng bộ đã nằm trong ngân sách gấp ba lần** — ~724 ms so với p95 2.000 ms
và trần 3.000 ms. **Toàn bộ p95 và toàn bộ trần đến từ đường hàng đợi**, và các
giá trị của nó là một **cái thang**, không phải một cụm.

**Số học khớp, ghi là khớp chứ không phải chứng minh.** D28 mục 3 ghi
`SUBMIT_MAX_CONCURRENT_RECALCULATIONS` là process-local và Helm mặc định **một
replica**, nên nhịp rút là **2 recalc đồng thời**. Mỗi đợt C3 là 5 hồ sơ: 2 chạy
đồng bộ, **3 rơi xuống hàng đợi**. 15 job × ~700 ms ÷ 2 ≈ **5,3 s** so với quan
sát **6,26 s**. Chứng minh cần mốc bắt đầu/kết thúc từng job, thứ harness này
không ghi.

**Nếu có 5 chỗ thay vì 2, cả năm chạy đồng bộ ở ~724 ms và màn hình qua.** Đó là
số học. Nhưng nâng chỗ thì nâng tải database, và điều đó phải đo.

**Và nó không đo được bây giờ:** nhịp rút mua bằng CPU và replica, mà mình chưa
biết PTSC cấp bao nhiêu. Đó là **B3.3**. Chọn một con số trên laptop rồi PTSC cấp
khác đi là đo lại từ đầu.

---

## 5. Cái tuyến này KHÔNG chứng minh

- **Cổng pilot vẫn đóng.** C3 p95 ~6,0 s so với ngân sách 2,0 s. B1.2 vẫn `FAIL`.
- **Chưa đo trên hạ tầng giống production.** CI xanh trên amd64 chứng minh nó
  *chạy*, không chứng minh nó *đủ nhanh* ở đó. B1.4 còn nguyên.
- **Chỉ hai template thật.** Phạm vi nói 3–5.
- **Không có dữ liệu thật, không có người dùng thật.**
- **Chưa chạm nguyên nhân của plan flip.** Auto-analyse vẫn sẽ chạy quanh phiên
  bản cây đơn vị thứ tư; B2 làm nó không còn quan trọng, không làm nó biến mất.
- **Đường delivery cluster-sạch không chạy được trên laptop này** — ba lượt chết
  ở Keycloak rollout 240 s. CI là nơi duy nhất nhìn thấy leg đó.

---

## 6. Tuyến này tốn gì

Chín vòng trong ba ngày. Ba phiên bản brief là mức trung bình, không phải ngoại
lệ: F43, F44, F45 và F46 đều đi hết hai lượt review rồi mới chốt.

**Số finding từ sol qua sáu brief gần nhất: hơn năm mươi. Không cái nào đổ khi
tôi kiểm lại trên nguồn.**

Ba lỗi lặp lại nhiều nhất trong brief của tôi:

1. **Proxy** — một đại lượng đứng thay đại lượng mình quan tâm. Đếm loop thay cho
   chi phí. "Các lần thử đã tới" thay cho "đã đạt trạng thái nhận". Và lần tệ
   nhất: F44 v2 của tôi sẽ **cho qua đúng ứng viên F29 đã bác**, vì nó chỉ so
   ứng viên với chính nó.
2. **Gọi tên một khi file có hai** — F45 v2 cho phép sửa `:808` của F36 trong khi
   leg đỏ là F35. Một vòng theo brief đó sẽ **báo thành công trong khi `main`
   vẫn đỏ**.
3. **Điều kiện bất khả thi** — Control 1 của F46 đòi verifier trả `PASS` sau khi
   khôi phục ngưỡng, **trên bằng chứng vốn dĩ fail hợp lệ**. Nó chỉ thoả mãn
   được khi màn hình qua, tức đúng trường hợp vòng đó **không** đo.

**Cách chữa đang hoạt động và đừng bỏ:** gửi mọi brief qua model thứ hai trước
khi giao dev. Rẻ hơn nhiều so với vòng nó cứu — và bốn trong sáu lần vừa rồi nó
cứu một vòng sẽ chạy sai hoàn toàn.

---

## 7. Việc dev làm đúng, ghi lại vì nó là hành vi cần giữ

- **F43** đo một lần, đụng cổng đã chốt, **dừng** — không chạy ứng viên thứ hai,
  không sửa ngưỡng, và nói rõ leg nào vì thế không báo được. Cổng sai là của
  tôi, và vòng đó là một vòng thành công.
- **F45** sửa đúng observer F35 dù hai phiên bản brief chỉ tôi sang F36.
- **F46** đi đúng bảng verdict tới `INCONCLUSIVE` thay vì tự diễn giải sang kết
  quả dễ chịu hơn.

---

## 8. Đề nghị: dừng ở đây

**Không phải vì hết việc, mà vì việc kế tiếp là một cái núm phụ thuộc câu trả
lời của PTSC.**

| # | Việc | Ai |
|---|---|---|
| 1 | **Gửi B3.3** — topology, tài nguyên, replica | Founder |
| 2 | **Chốt ngày diễn PoC** — kỹ thuật xong từ 2026-08-28 | Founder |
| 3 | Mở lại hiệu năng **khi có B3.3**, và mở ở **hàng đợi**, không ở resolver | Sau |
| 4 | Hai việc vận hành rẻ: `/healthz` thật (B2.3), đưa `equality.ts` vào CI (B2.7) | Dev |

**Một mục nợ kỹ thuật mới sinh ra từ tuyến này:** `MAX_UNANALYSED_SPREAD` bất
ổn. CI run `33323043172` chấm `0,633` so với ngưỡng `0,2`, trên cây mà thay đổi
resolver duy nhất đã qua CI. Đã giảm nhẹ bằng **một lần thu lại**, ngưỡng giữ
nguyên, và retry được ghi ra chứ không giấu. **Đó là giảm nhẹ, không phải lời
giải** — nếu tái diễn thì nó đáng một vòng riêng.

---

## Đính chính 2026-08-31

Mục 4 viết "nhịp rút là 2 recalc đồng thời". **Sai**, và review brief F49 tìm
ra. câu
"nhịp rút là 2 recalc đồng thời" **sai**. `SUBMIT_MAX_CONCURRENT_RECALCULATIONS`
là **trần kết nạp** dùng chung cho cả đường đồng bộ lẫn đường hàng đợi
(`submit-processing.service.ts:70`). Phía hàng đợi chỉ có **một** worker —
`boss.work(...)` gọi đúng một lần, không truyền option
(`submit-queue.service.ts:255`), pg-boss mặc định `localConcurrency = 1`
(`attorney.js:298`) — và `process(jobs)` là **vòng `for` await tuần tự**
(`:339`). Nên **job trong hàng đợi được rút từng cái một**; slot thứ hai của
semaphore chỉ có thể dùng cho một submit chạy đồng bộ. Nâng semaphore làm **nhiều
hồ sơ chạy inline hơn**, chứ không làm worker rút nhanh hơn.


Các quan sát và con số đo được trong báo cáo này **không đổi**; chỉ cách giải
thích cơ chế đằng sau chúng là sai. Phép tính `15 / 2 × 700 ms ≈ 5,3 s` vốn đã
được ghi là "khớp, không phải chứng minh" — giờ nó cũng không còn là mô hình
đúng.
