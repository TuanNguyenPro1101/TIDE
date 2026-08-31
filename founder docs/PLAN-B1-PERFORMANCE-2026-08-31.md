# Kế hoạch phần 4 — hiệu năng, từ B1.5 đến B1.4

Lập trên `90f7c55`, 2026-08-31. Mọi con số và tên trường dưới đây đã mở file ra
kiểm. Chỗ nào là giả định thì ghi rõ.

---

## 0. Một sự thật làm đổi hình bài toán, tìm ra khi soạn kế hoạch này

**Một pod API mở tới 30 kết nối database chứ không phải 10, và con số 10 là một
quyết định có chủ ý chứ không phải sơ suất.**

`packages/db/src/database.ts:34` đặt `max: options.maxConnections ?? 10`, và
comment ngay trên nó nói rõ vì sao: *"Kubernetes schedules more replicas rather
than bigger ones, so the default is small on purpose: `max` is per process, and
Postgres counts processes."* `apps/api/src/app.module.ts:66` gọi
`createDatabase({ connectionString })` **không truyền `maxConnections`**, và
`packages/shared/src/index.ts` không khai biến môi trường nào cho nó — nên tham
số **có sẵn trên hàm** nhưng không với tới được từ ngoài.

**Và 10 không phải tổng.** Mỗi pod API còn dựng **hai** thực thể `pg-boss`
riêng, submit và export, mỗi cái `new pg.Pool(config)` **không đặt `max`**
(`pg-boss/dist/db.js:29`), mà mặc định của `pg-pool` là **10**
(`pg-pool/index.js:89`). Cộng lại:

| Nguồn | Trần kết nối mỗi pod |
|---|---|
| Kysely pool của API | 10 |
| `pg-boss` submit | 10 |
| `pg-boss` export | 10 |
| **Tổng** | **30** |

Hệ quả: nếu nâng `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` lên 5 hay 8 rồi đo,
**thứ chặn có thể là pool chứ không phải khả năng của database** — và số đo sẽ
nói "nâng đồng thời không giúp gì" trong khi thật ra mình chưa từng thử. Đó
đúng dạng lỗi *đo một đại lượng rồi gán cho đại lượng khác* mà tuyến F38–F46 đã
mắc ba lần.

**Nên có một việc phải quyết trước khi đo:** `packages/db/` là **danh sách vùng
nguy hiểm** và đổi nó là **Ask first**. Đề xuất của em là thay đổi tối thiểu:
thêm `DATABASE_MAX_CONNECTIONS` vào schema môi trường, mặc định **giữ nguyên 10**
để không đổi hành vi hiện tại, và truyền xuống ở `app.module.ts`. Không đổi
`statement_timeout`. **Anh đồng ý thì em brief; không thì B1.5b phải đọc là
"đo với pool = 10" và kết luận chỉ có giá trị trong giới hạn đó.**

---

## 0b. Harness F37 làm được gì và không làm được gì — kiểm lại 2026-08-31

Trước khi chốt hình dạng brief, em mở harness ra đọc. Ba điều đổi kế hoạch:

**Mức đồng thời bị đóng cứng trong harness, không đọc từ môi trường.**
`apps/api/test/measurements/f37-support.ts:647` viết
`new SubmitRecalculationLimiter(2)`. Vòng quét vì thế **cần sửa harness**, không
phải chỉ đặt một biến môi trường — và `DATABASE_MAX_CONNECTIONS` cũng không tự
tới được harness, vì `createTestDatabase()` gọi `createDatabase()` không truyền
gì.

**Harness chạy in-process, không Nest và không HTTP — nhưng nó *có* pg-boss.**
Đính chính bản nháp đầu của mục này, vốn nói ngược: `createF37Fixture` gọi
`provisionPgBoss` (`f37-support.ts:621`), dựng
`SubmissionSubmitQueueService` và `queue.start()` cho mọi ô trừ `c1-detail`
(`:651-652`). Nó cũng mở **hai** Kysely: `ownerDatabase` của chủ schema và
`runtimeDatabase` của ứng dụng (`:622`). Cộng pool của pg-boss là **tới 30 kết
nối ngay trong harness** — đúng hình dạng của một pod, không phải một pool 10
như em viết lần đầu.

Nghĩa là harness mô phỏng production sát hơn em tưởng: có hàng đợi, có limiter,
có ba pool. **Thứ nó không có là nhiều tiến trình.** Nên:

- **Replica vẫn không đo được ở đây** — một replica là một tiến trình khác.
  Nhánh CPU-bound phải đổi công cụ, không phải đổi tham số. Đây là phần chịu lực
  của kết luận, và nó không đổi.
- Cái núm pool cần chỉnh là **`runtimeDatabase` ở `f37-support.ts:622`**, không
  phải `test-database.ts` — `ownerDatabase` chỉ dựng fixture và chứng cứ.

**Harness chỉ ghi wall-clock.** `runSubmitObservation` (`f37.ts:441`) ghi
`responseElapsedMs`, `durableTerminalElapsedMs` và `path` — **không có CPU,
không có tách theo tầng**. Câu hỏi của B1.5a vì thế cần **dụng cụ mới**, và
dụng cụ đo là chỗ đã ba lần cho ra phát hiện sai trong dự án này. Nên dụng cụ
mới phải có **control của chính nó**: làm database chậm đi một cách có chủ ý và
chứng minh phần "chờ database" tăng lên đúng chiều.

**Kết luận về hình dạng:** một brief cho cả tuyến là sai, vì nhánh replica cần
môi trường khác và có thể không chạy được trên máy agent. Hai brief:

| | Nội dung | Môi trường |
|---|---|---|
| **F49** | Mở `DATABASE_MAX_CONNECTIONS`; đưa hai núm vào harness; thêm dụng cụ đo và control của nó; chạy **cả** chẩn đoán lẫn quét, với bảng phân loại và quy tắc dừng chốt trước | Một máy, harness local |
| **F50** | Replica — **có điều kiện**, chỉ chạy nếu F49 nói CPU-bound hoặc trần một tiến trình nằm dưới cổng | Cụm thật hoặc nhiều tiến trình |

F49 gộp được chẩn đoán và quét **vì cả hai chạy trên cùng một dụng cụ và cùng
một máy**, và vì cái rẽ nhánh là *kết luận*, không phải *thứ được chạy*. Cái
không gộp được là F50.

---

## 0a. KẾT QUẢ — F49 đã trả lời, và câu trả lời không phải tài nguyên

**Chi phí đường hàng đợi là nhịp poll 2 giây của pg-boss, không phải recalc.**
F49 đo queue wait `1.852,7 ms` so với processor service time `835,9 ms`, và mô
hình `pollingInterval − processorMs = 2000 − 835,9 = 1.164,1 ms` **dự đoán 23
khoảng dispatch đo được** — trung bình `1.185,6 ms`, lệch **1,9%**. Thời gian một
đợt là `(số job vào hàng đợi mỗi đợt) × 2.000 ms`:

| Admission | Inline / hàng đợi | p95 đo được | Mô hình |
|---|---|---|---|
| 2 | 10 / 15 → 3 mỗi đợt | `6.060,8 ms` | 3 × 2.000 |
| 3 | 15 / 10 → 2 mỗi đợt | `4.003,9 ms` | 2 × 2.000 |
| 5 | 25 / 0 → 0 | **`882,7 ms`** | trong cổng |

**Admission 5 không phải cách sửa.** Hình dạng pilot là **18 đơn vị**, ở đó
admission 5 vẫn còn 13 hồ sơ vào hàng đợi. Núm cần thử là `pollingIntervalSeconds`
hoặc cờ `notify` của hàng đợi — cả hai là **cấu hình**, không phải tài nguyên.
Đó là **F50**, và nó nhỏ hơn nhiều so với kế hoạch bên dưới giả định.

Mọi mục dưới đây viết trước kết quả này. Giữ lại vì phần đo lường và các ràng
buộc vẫn đúng; phần "chọn envelope tài nguyên" thì **không còn là câu hỏi đầu
tiên**.

---

## 0c. Cái núm em tưởng, và cái núm thật — đính chính 2026-08-31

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

Nghĩa là câu hỏi của B1.5 đổi: nâng semaphore là **đổi chính sách kết nạp**, và
ba đường đi thật sự có thể mở nhịp rút là (i) `localConcurrency`/`batchSize` của
pg-boss, (ii) thêm replica, (iii) làm mỗi lần recalc rẻ hơn. (i) đụng
`submit-queue.service.ts` — chỗ vừa tìm ra B2.8 — nên nó là **Ask first**.

---

## 1. Đại lượng muốn biết, và đại lượng sẽ đo

Viết ra hai dòng này trước, vì ba lần trong tuyến trước em đã thay một đại lượng
bằng một đại lượng cạnh nó:

- **Muốn biết:** bộ tài nguyên **nhỏ nhất** — số replica, CPU, RAM, mức đồng
  thời — làm C3 đạt **p95 < 2.000 ms, trần 3.000 ms** ở hình dạng 18 thực thể.
- **Sẽ đo:** thời gian tới trạng thái cuối bền vững của C3 như **hàm của mức
  đồng thời** trên một máy, cộng với **chi phí đó nằm ở đâu** — CPU của tiến
  trình Node hay chờ PostgreSQL.

**Cái làm hai đại lượng đó khác nhau, và phải nói trước:** máy này là **ARM64**,
production là **x86**. Nên B1.5 cho ra **hình dạng đường cong và một ứng viên
envelope**, không cho ra con số production. Con số tuyệt đối là việc của B1.4.
Bất kỳ báo cáo nào của B1.5 nói "đạt ngưỡng" mà không kèm chữ *trên máy này* là
báo cáo sai.

---

## 2. B1.5a — chi phí của một submit nằm ở đâu

**Đây là vòng quyết định, và nó rẻ.** Kết quả của nó chọn cái núm cho mọi vòng
sau:

- **Nếu bị chặn ở CPU** trong tiến trình Node (calc-engine chạy trên một luồng),
  thì nâng đồng thời trong tiến trình **không mua được gì** — câu trả lời là
  **thêm replica**, và mỗi replica là một pool 10 kết nối nữa về phía database.
- **Nếu bị chặn ở database / IO**, nâng đồng thời trong tiến trình **có** giúp,
  cho tới khi pool hoặc PostgreSQL bão hoà.

**Đo gì:** với **một** submit đi hàng đợi, tách thời gian thành (a) trong
calc-engine và JS, (b) chờ round trip database, (c) chờ limiter; kèm
`process.cpuUsage()` trên toàn lượt chạy để biết tỉ lệ CPU trên wall-clock.

**Không có ngưỡng nào phải chốt trước ở vòng này** — nó là chẩn đoán, không phải
cổng. Nhưng phải chốt trước **cách phân loại**: CPU chiếm trên 60% wall-clock
đọc là CPU-bound; dưới 30% đọc là IO-bound; ở giữa đọc là **hỗn hợp** và cả hai
núm đều phải thử. Ba mốc này ghi vào brief **trước khi đo**.

---

## 3. B1.5b — quét mức đồng thời

Chạy đúng C3 của `f37.ts` (5 đợt × 5 hồ sơ, 25 lượt) ở
`SUBMIT_MAX_CONCURRENT_RECALCULATIONS` ∈ **{2, 3, 5, 8}**, mỗi điểm ghi:

| Ghi gì | Vì sao |
|---|---|
| C3 p95 và max | Cổng đã chốt, không nới |
| Tách theo đường: đồng bộ và hàng đợi | F46 cho thấy toàn bộ p95 đến từ đường hàng đợi; nếu tỉ lệ này không đổi thì cái núm không phải cái mình tưởng |
| Số kết nối đang hoạt động và wait event phía PostgreSQL | Phân biệt "database chịu được" với "pool đã cạn" |
| Thời gian statement dài nhất | `statement_timeout` là 30 s; chạm nó là hỏng, không phải chậm |
| CPU của tiến trình API | Nối lại với phân loại của B1.5a |

**Pool phải rộng hơn semaphore ít nhất gấp đôi ở mỗi điểm**, nếu không thì mục 0
xảy ra và cả vòng vô nghĩa. Ở semaphore 8 với pool 10, một recalc giữ hơn một
kết nối là đã chạm trần — nên điểm 8 gần như chắc chắn đo pool chứ không đo
database. Đây là chỗ câu trả lời Ask first ở mục 0 quyết định
vòng này chạy được hay không.

**Chốt trước khi đo, và ghi vào brief:**

- Cổng vẫn là **p95 < 2.000 ms, trần 3.000 ms**. **Không nới.**
- **Trần đồng thời** là điểm đầu tiên mà p95 **không còn cải thiện quá 10%** so
  với điểm trước, **hoặc** xuất hiện timeout / lỗi database. Lấy điểm **trước**
  điểm đó.
- Một điểm chỉ được tính khi cả 25 hồ sơ đều tới trạng thái cuối. Một lượt chạy
  có hồ sơ kẹt là **hỏng**, không phải là số chậm.

---

## 4. B1.5c — replica, và chỉ chạy nếu B1.5a nói CPU-bound

Có điều kiện. Nếu chi phí nằm ở CPU thì đồng thời trong tiến trình không cứu
được, và núm là `api.replicaCount` trong chart. Vòng này cần một cụm thật; delivery
test đã dựng sẵn một cái, nên nó chạy ở đó chứ không phải trên harness local.

Hai thứ phải ghi ra, vì chúng là **đầu ra giao cho PTSC**, không phải số nội bộ:

- **Tổng kết nối database** = số replica × 30 (xem mục 0), không phải × 10.
  PTSC cần con số này để đặt `max_connections`. **Năm replica là tới 150 kết
  nối**, trong khi mặc định của PostgreSQL là **100** — nghĩa là ở 5 replica,
  server hết chỗ trước khi API kịp bận. Đây là một trong hai con số quan trọng
  nhất mà B1.5 giao ra.
- **CPU và RAM mỗi pod**, đo chứ không đoán, ở mức đồng thời đã chọn.

---

## 5. Kết quả B1.5 trông như thế nào

Một trang, và đây là thứ anh mang đi xin tài nguyên:

```
B1_5_VERDICT=ENVELOPE_FOUND | GATE_UNREACHABLE_ON_THIS_SHAPE | INCONCLUSIVE
B1_5_BOTTLENECK=CPU | DATABASE | MIXED
B1_5_REPLICAS=<n>
B1_5_CONCURRENCY_PER_REPLICA=<n>
B1_5_DB_POOL_PER_REPLICA=<n>
B1_5_TOTAL_DB_CONNECTIONS=<n>
B1_5_CPU_PER_POD=<n>
B1_5_MEMORY_PER_POD=<n>
B1_5_C3_P95_ON_THIS_MACHINE=<ms>
B1_5_ARCH=arm64 — không phải số production
```

`GATE_UNREACHABLE_ON_THIS_SHAPE` là một kết quả **hợp lệ và có ích**: nó nghĩa là
không có mức đồng thời nào trên một máy đạt được cổng, và bài toán chuyển sang
replica hoặc sang việc giảm chi phí mỗi lần recalc. **Một vòng đo ra thất bại,
báo cáo rõ ràng, là kết quả tốt; một vòng được làm cho đạt thì không.**

---

## 6. Sau đó

| ID | Việc | Chặn bởi | Ghi chú |
|---|---|---|---|
| **B1.2** | Đo lại ở 18 thực thể × 3–5 biểu mẫu, ở đúng envelope B1.5 chọn | B1.5 | Phạm vi nói 3–5 biểu mẫu; hiện chỉ có **hai** template thật. Thiếu template thứ ba thì B1.2 vẫn chưa đóng được, và đó là việc sản phẩm chứ không phải việc hiệu năng |
| **B1.3** | Capacity ở 1 và 5 hồ sơ đồng thời; 17 là stress | B1.2 | 5 là tải pilot anh đã chốt |
| **B1.4** | Đo trên hạ tầng giống production, **x86** | B3.5 (chỗ đo) | Đây là chỗ con số trở thành số thật. Chưa hỏi B3.5 thì chưa có chỗ đo tách khỏi production |

**Một việc nữa lộ ra khi soạn mục 6:** B1.2 đòi 3–5 biểu mẫu, mình có hai. Không
phải việc của tuyến hiệu năng, nhưng nó **chặn** B1.2 và hiện không nằm ở đâu
trong bảng todo. Nên thêm vào phần sản phẩm.

---

## 7. Thứ tự và cái em cần anh quyết

| # | Việc | Chủ | Chờ gì |
|---|---|---|---|
| 1 | **Quyết mục 0** — có cho `DATABASE_MAX_CONNECTIONS` vào không | Anh | Ask first, `packages/db/` là vùng nguy hiểm |
| 2 | B1.5a — chi phí nằm ở đâu | Dev, model tầng giữa | Không chờ gì |
| 3 | B1.5b — quét đồng thời | Dev | Mục 1 và 2 |
| 4 | B1.5c — replica, **có điều kiện** | Dev | B1.5a nói CPU-bound |
| 5 | Giao yêu cầu tài nguyên cho PTSC | Anh | B1.5 |
| 6 | Hỏi B3.5 — có môi trường tách production không | Anh | Không chờ gì, và nó chặn B1.4 lẫn B2.5 |

**Mục 2 có thể chạy song song với mục 1** vì nó chỉ chẩn đoán, không nâng đồng
thời. Mục 6 nên gửi cùng đợt với B3.4 và B3.6 như bảng todo đã ghi.

**Một câu hỏi em tự đặt theo phê bình của superpowers:** B1.5a và B1.5b có phải
một dispatch hay hai? Em nói **hai**, vì B1.5a là chẩn đoán không cổng và kết quả
của nó **đổi thiết kế** của B1.5b — gộp lại sẽ thành một vòng tự chọn núm cho
chính nó. Nhưng B1.5b và B1.5c thì **có thể là một** nếu B1.5a trả lời rõ, và em
sẽ quyết điều đó khi đọc B1.5a.
