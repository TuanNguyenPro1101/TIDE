# F21 — phép đo kế hoạch thực thi trên cơ sở dữ liệu mới

**Kết luận: giả thuyết thiếu statistics bị bác bỏ; Part B không được bắt đầu.**
Trên cùng một cơ sở dữ liệu mới, `resolveBindings` chưa `ANALYZE` mất
2.649,824 ms theo đồng hồ ứng dụng (statement 2.638,638 ms), còn sau `ANALYZE`
là 7.985,261 ms (statement 7.976,254 ms). Tỷ lệ un-analysed/analysed là
0,332x, thấp hơn rõ ràng ngưỡng bác bỏ 1,5x và đi ngược hướng giả thuyết.

Không tái hiện F21 cục bộ: không statement nào chạm 30.000 ms.

## Điều kiện đo

- Revision: `e8fd1c3` (`feature/f21`), source không bị sửa khi statement chạy.
- Máy: Apple M4, arm64, 10 CPU logic, RAM 16 GiB; macOS 26.6.2 build 25G83.
- Node.js 22.18.0, gói chính thức cho Darwin arm64; SHA-256 khớp
  `SHASUMS256.txt` của nodejs.org.
- PostgreSQL 17.10, `postgres:17-alpine`, aarch64, Docker Compose; container
  không giới hạn CPU hoặc memory.
- PostgreSQL: `shared_buffers=128MB`, `effective_cache_size=4GB`,
  `random_page_cost=4`, `cpu_tuple_cost=0.01`, JIT bật; `statement_timeout`
  giữ nguyên 30.000 ms.
- Database do `apps/api/test/support/test-database.ts` tạo mới: migrate → seed
  → publish `CASHFLOW_DEMO` → load opening balances theo controlled path.
- `resolveBindings`: `UNIT_B`, kỳ 2026-03, scenario PLAN, đủ 101 bindings;
  trả 115 rows, gồm 14 FACT và 101 PERIOD.
- `getCellHistory`: `UNIT_A`, submission kỳ 2026-01, ô B32; fixture có đúng
  một `ADJUSTMENT/legacy-coefficient`, trả một component và một history row.
  Fact này thuộc Unit A nên không thể làm thay đổi phép đo `resolveBindings`
  đang chạy cho Unit B.
- Một connection, thực thi nối tiếp. Trước lượt đầu, cả `period`, `indicator`,
  `cell_binding`, `entity_edge`, `fact_value_2026` đều có `last_analyze=NULL`
  và `last_autoanalyze=NULL`. Sau đúng một `ANALYZE`, cả năm có
  `last_analyze` của lượt đo và vẫn không có `last_autoanalyze`.
- Plan lấy từ chính statement bằng `auto_explain` với `log_analyze=TRUE`,
  `log_buffers=TRUE`, `log_timing=TRUE`, `log_format=json` — các trường thực
  thi và buffer tương đương `EXPLAIN (ANALYZE, BUFFERS)` mà không cần viết lại
  câu Kysely hoặc thay parameters.

## Bốn số wall-clock và thời gian statement

| Query | Điều kiện | Wall-clock | Statement trong plan | Output | Un/analysed |
|---|---:|---:|---:|---:|---:|
| `resolveBindings` | chưa ANALYZE | 2.649,824 ms | 2.638,638 ms | 115 rows | 0,332x |
| `resolveBindings` | sau ANALYZE | 7.985,261 ms | 7.976,254 ms | 115 rows | — |
| `getCellHistory` | chưa ANALYZE | 10,448 ms | 0,326 ms | 1 component / 1 row | 1,396x wall; 1,052x statement |
| `getCellHistory` | sau ANALYZE | 7,485 ms | 0,310 ms | 1 component / 1 row | — |

Wall-clock của history gồm hai query chuẩn bị sẵn có trong method — đọc 101
bindings và chọn snapshot — nên plan của statement chính (0,326/0,310 ms) là
so sánh chính xác hơn cho SQL history. Cả wall-clock lẫn statement vẫn nằm
trong ngưỡng bác bỏ 1,5x.

`resolveBindings` analysed chậm 4,77x so với số 1.672 ms của P5, nhưng đây
không được gọi là hồi quy: P5 chạy trong API image và database demo đã dùng,
còn phép đo này chạy host Node trên database mới. So sánh có giá trị của round
này là hai lượt trên cùng database, cùng process và cùng input, chỉ khác đúng
`ANALYZE`.

## Kế hoạch `resolveBindings`

Cả hai cùng có root `Append`, ước lượng 5 rows nhưng thực tế 115 — sai 23x ở
ngay output. Tuy nhiên cấu trúc bên dưới khác đáng kể:

| Node/scan | Chưa ANALYZE | Sau ANALYZE |
|---|---:|---:|
| Tổng node | 123 | 120 |
| Hash Join | 5 | 10 |
| Nested Loop | 17 | 14 |
| Seq Scan | 3 | 14 |
| Index Scan | 14 | 6 |
| Bitmap Heap / Bitmap Index Scan | 3 / 3 | 0 / 0 |
| Merge Join | 3 | 1 |
| Incremental Sort | 7 | 3 |
| Shared hit blocks tại root | 6.569.297 | 11.069.858 |
| Shared read blocks tại root | 0 | 0 |

Nhánh đắt nhất là anti-join kiểm tra coarse candidates:

- Chưa `ANALYZE`: inner `Nested Loop` ước lượng 1 row, thực tế 992 rows mỗi
  loop × 99, mất 2.283 ms và chạm 5.689.518 shared blocks. Leaf
  `Index Scan fact_value_2026` chạy 629.937 loops, ước lượng 1 và thực tế 3,
  mất 1.260 ms, 1.909.809 shared hits.
- Sau `ANALYZE`: planner chuyển nhiều nhánh sang seq/hash, nhưng inner
  `Nested Loop` vẫn ước lượng 2 rows trong khi thực tế 3.663 × 6.363 loops,
  mất 7.006 ms và chạm 10.708.929 shared blocks. Cùng leaf
  `fact_value_2026` chạy 629.937 loops, ước lượng 11/thực tế 27, mất 2.520 ms
  và chạm 8.189.181 shared blocks.

Một số estimate vẫn sai rất xa ở cả hai plan: hash join của nhánh coarse
ước lượng 1 nhưng thực tế 6.363; request CTE ước lượng 1 nhưng thực tế 101.
`ANALYZE` cải thiện estimate của một số base scan, nhưng không thể mô hình hoá
cardinality từ JSON request + recursive CTE + các nhánh entity/period scope; ở
đầu vào này nó chọn plan tốn CPU hơn. Không plan nào đọc block từ disk, nên
khác biệt 2,6 s/8,0 s nằm ở CPU và fan-out, không phải I/O.

Raw plans:

- [`resolve-unanalysed.json`](F21-plans/resolve-unanalysed.json)
- [`resolve-analysed.json`](F21-plans/resolve-analysed.json)

## Kế hoạch `getCellHistory`

Cả hai có root `Sort`, ước lượng đúng 1 row và trả đúng 1 row. Plan thay đổi
theo cùng hướng nhưng không tạo tác động đáng kể:

| Node/scan | Chưa ANALYZE | Sau ANALYZE |
|---|---:|---:|
| Tổng node | 82 | 81 |
| Hash Join | 2 | 6 |
| Nested Loop | 14 | 11 |
| Seq Scan | 1 | 11 |
| Index Scan | 10 | 3 |
| Bitmap Heap / Bitmap Index Scan | 3 / 3 | 0 / 0 |
| Shared hit blocks tại root | 242 | 143 |
| Shared read blocks tại root | 0 | 0 |

Trước `ANALYZE`, `period_order` ước lượng 1/thực tế 66 và scan `period` ước
lượng 3/thực tế 66. Sau `ANALYZE`, `period_order` đúng 66/66; một hash join
khác vẫn ước lượng 1/thực tế 32. Tổng statement chỉ đổi 0,326 → 0,310 ms nên
các sai số này không phải F21.

Raw plans:

- [`history-unanalysed.json`](F21-plans/history-unanalysed.json)
- [`history-analysed.json`](F21-plans/history-analysed.json)

## Trả lời câu hỏi của brief

**Không — phép đo không ủng hộ kết luận rằng CI đi vào slow plan vì thiếu
statistics.** Nó chứng minh database fresh và database analysed chọn plan khác
nhau trên máy này, nhưng plan fresh là plan nhanh hơn khoảng 3x. Vì vậy thêm
`ANALYZE` vào seed/bootstrap không thể là cách đóng F21; ở đầu vào đo được nó
còn làm `resolveBindings` chậm hơn.

Plan chính xác của CI vẫn **UNVERIFIED** vì run 32547513594 không thu
`EXPLAIN`. Muốn trả lời CI có chọn plan khác laptop hay không theo nghĩa đen,
lần đo tiếp theo phải thu plan hoặc ít nhất plan fingerprint, buffers và wait
state ngay trên runner. Kết quả Part A chuyển hướng điều tra về khác biệt runner
(CPU contention/cgroup/concurrent workloads hoặc một plan khác vì điều kiện
khác), không về missing statistics.

## Quyết định ngưỡng và phạm vi

- `resolveBindings` un/analysed = 0,332x; `getCellHistory` statement = 1,052x.
- Cả hai thỏa điều kiện **Refutation ≤ 1,5x**.
- Part B không bắt đầu. Không thêm `ANALYZE`, không fixture permanent, không
  sửa query, helper CTE, index, migration, seed, setting hoặc threshold.
- Không chạy delivery-test theo brief.
- Không sửa `UAT.md`; không có thay đổi người dùng nhìn thấy.

## Những gì chưa chứng minh được

- F21 chưa đóng: chỉ CI sau push của founder mới chứng minh forced-queue leg.
- Không có plan từ runner CI, nên không thể nói runner đã chọn node nào.
- Không đo contention/cgroup trên runner; đó là vòng đo khác sau khi giả thuyết
  statistics đã bị bác bỏ.
