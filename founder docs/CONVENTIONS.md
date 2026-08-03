# CONVENTIONS — nạp vào MỌI phiên AI coding

> Bản rút gọn của `ENGINEERING-DECISIONS.md`. Đọc file này trước khi sinh bất kỳ dòng code nào.
> Nếu một yêu cầu mâu thuẫn với tài liệu này → **dừng lại và hỏi**, không tự quyết.
> Phiên bản 0.3 · đồng bộ với ENGINEERING-DECISIONS v0.10

---

## 0. Bối cảnh trong một đoạn

**TIDE** — nền tảng thu thập dữ liệu, tính toán nghiệp vụ và phê duyệt cho PTSC (18 đơn vị thành viên, mục tiêu ~5.000 người dùng). Thay thế mạng lưới báo cáo Excel bằng biểu mẫu dạng bảng tính có công thức, hợp nhất đa cấp, luồng duyệt và lưu vết kiểm toán. Giai đoạn 1: nghiệp vụ ước tính dòng tiền, 3 đơn vị thí điểm.

---

## 1. Ràng buộc không thương lượng

| # | Ràng buộc |
|---|---|
| R1 | Production chạy **on-premise** trên **Kubernetes ≥ v1.31.14** của PTSC |
| R2 | Server đích **x86_64**; máy dev ARM64 → ảnh giao hàng **build từ CI**, không build trên máy dev |
| R3 | Ảnh container **tự chứa hoàn toàn**: không `npm install` lúc chạy, không tải font/CDN, không gọi API ngoài khi khởi động |
| R4 | **Chỉ MIT / Apache-2.0 / BSD / ISC / MPL-2.0.** Không GPL, không AGPL, không LGPL, không SSPL, không BUSL |
| R5 | Số liệu đưa vào phê duyệt **phải do server tính lại**. Không bao giờ tin số trình duyệt gửi lên |
| R6 | Dữ liệu đã duyệt **bất biến**. Sửa = tạo phiên bản mới, không UPDATE |

---

## 2. Stack

| Lớp | Dùng gì |
|---|---|
| Runtime | **TypeScript toàn bộ**. Không thêm Python/Go/Java |
| Backend | NestJS |
| Frontend | Vite + React (SPA). **Không Next.js, không SSR** |
| DB | PostgreSQL thuần. Không dùng tính năng độc quyền của nhà cung cấp managed |
| Queue | `pg-boss` (nền Postgres). **Không thêm Redis** |
| Auth | Keycloak — prod dùng instance sẵn có của PTSC; dev chạy container để parity |
| File | `IFileStore` → MinIO/S3 là đích chính |
| Spreadsheet + công thức | **Univer OSS (Apache-2.0)**. Không dùng Univer Pro |
| xlsx | **SheetJS**, sinh từ fact store — không dùng import/export của Univer |
| PDF | LibreOffice headless (`xlsx → pdf`) |
| Migration | **SQL tường minh**, đọc được, review được, rollback được |
| Log | JSON ra stdout. Không Datadog/SaaS |

---

## 3. Kiến trúc dữ liệu — 5 lớp

```
L1.  DIMENSIONS      entity · period · indicator · scenario · currency · dimension registry
L2.  FACT STORE      sự thật đã duyệt, dạng chiều, append-only
L2b. RECORD STORE    bản ghi nghiệp vụ (đọc từ hệ thống nguồn) + thuộc tính dự báo
L3.  TEMPLATE+BINDING biểu mẫu, ô, công thức, ánh xạ ô → toạ độ chiều
L4.  SUBMISSION      dữ liệu đang nhập, luồng duyệt, SLA
L5.  AUDIT           log bất biến, hash-chained
```

```
Người dùng nhập → submission_cell_value (nháp, dạng lưới)
                    ↓ khi PHÊ DUYỆT
                  fact_value (dạng chiều, bất biến)
                    ↓
                  roll-up · variance · write-back sang Data Platform
```

**Nháp và sự thật là hai không gian khác nhau.** Dữ liệu nhập dở không được vào fact store.

---

## 4. Quy tắc bắt buộc khi viết code

### Dữ liệu

| # | Quy tắc |
|---|---|
| D1 | Chiều nghiệp vụ qua **dimension registry** (`dimension` + `dimension_member`). `entity`/`period`/`indicator`/`scenario`/`currency` là bảng riêng vì có logic đặc thù |
| D2 | Cây tổ chức **có version** (`hierarchy_version` + `entity_edge`). Không đặt `parent_id` trực tiếp trên `entity` |
| D3 | `indicator.agg_method` (SUM/AVG/LAST/WEIGHTED/NONE) — **bắt buộc**, thiếu là mọi rollup theo thời gian sai âm thầm |
| D4 | `fact_value` **append-only**, `valid_from`/`valid_to`, partition theo năm tài chính. **Không UPDATE** |
| D5 | **Giá trị ô = TỔNG nhiều thành phần** (`DERIVED` + `INPUT` + `ADJUSTMENT` + `ROLLUP`), không phải một số đơn lẻ. Không bao giờ ghi đè; điều chỉnh phải kèm lý do và người chịu trách nhiệm |
| D6 | **Đóng băng số hợp nhất khi duyệt** — snapshot thành fact `source_type=ROLLUP`. Báo cáo đã ký không được tự đổi số |
| D7 | **Ghim phiên bản dữ liệu nguồn** (`derivation_snapshot`) tại thời điểm nộp |
| D9 | Chỉ tiêu thuộc cây (`parent_id`) → hệ thống tính, template chỉ được `READ`. **Một nguồn sự thật cho mỗi con số** |
| D10 | `cell_binding` có `period_offset` và `entity_scope`. **Dữ liệu neo vào chỉ tiêu, không neo vào toạ độ ô** |
| D11 | `tenant_id` mọi bảng, enforce ở **một lớp truy cập dữ liệu duy nhất**. Chưa dùng RLS |
| D13 | `audit_log` hash-chained + `REVOKE UPDATE, DELETE` khỏi app role |
| D15 | `period` hỗ trợ grain **DAY**, cây `DAY→MONTH→QUARTER→YEAR`. **Grain DAY là yêu cầu Giai đoạn 1** — số dư đầu kỳ lấy từ file số dư theo ngày |
| D37 | **Giai đoạn 1 hợp nhất theo trục `entity` DUY NHẤT.** Dự án / phòng ban là **chiều trong dimension registry**, **không bao giờ là dòng `entity`**. Phân rã dự án/phòng ban của Tổng công ty (`1.CQ TCT`) ngoài phạm vi GĐ1. Fact phải mang **toạ độ chiều mở** từ commit đầu để thêm chiều = thêm `dimension_member`, không migrate `fact_value` |
| D38 | **Hệ số kế thừa chưa xác định = thành phần điều chỉnh hiển thị được (D5)**, kèm nguồn và lý do "chưa xác định". **Không bao giờ là hằng số** trong code hay công thức |
| D24 | `currency` là **chiều hệ thống**. Fact lưu **nguyên tệ**; quy đổi tính khi đọc. **Không bao giờ lưu số đã quy đổi** |
| D25 | Tỷ giá có chiều: `(from_ccy, to_ccy, period, rate_scenario)` |
| D32 | **Data Platform là nguồn dữ liệu nghiệp vụ DUY NHẤT.** Ngoại lệ: Keycloak (định danh), ký số, SMTP. Không gọi thẳng ERP hay hệ thống khác — kể cả khi WSO2 có phơi API |
| D33 | **Đọc từ bảng tham chiếu chỉ đọc của chính TIDE**, nạp bằng job đồng bộ. **Không truy vấn table/view của DP lúc chạy.** DP ngừng hoạt động không được làm TIDE dừng |
| D34 | **TIDE sở hữu `dimension_member` của mình.** Mã của DP là **thuộc tính ánh xạ**, không phải khoá ngoại |
| D35 | **Không có liên kết sống tới tệp bên ngoài.** File vào hệ thống chỉ qua sự kiện nhập liệu có kiểm soát (tải lên → kiểm tra → ánh xạ `cell_binding` → có nguồn gốc và người chịu trách nhiệm). **Không đọc lại dữ liệu TIDE đã ghi sang DP** |
| D30 | `working_calendar` là **bảng dữ liệu**, không phải hằng số trong code. SLA tính theo lịch này (lễ, Tết, giờ hành chính) |

### Ứng dụng

| # | Quy tắc |
|---|---|
| D12 | Cấu trúc loại bản ghi lưu dưới dạng **cấu hình**, không hardcode. Chưa có UI cho người dùng tự tạo |
| D14 | **Khoá bi quan** theo submission. Không collaborative editing |
| D16 | Tính toán phía server **hoàn toàn stateless**: `load → calc → trả kết quả → huỷ`. **Không cache session workbook trong RAM** |
| D17 | **Autosave gom lô**: dirty cells ở client, debounce 3–5s, ghi một lần theo `submission_id`. **Không ghi DB theo từng ô** |
| D18 | `IFileStore` + **export bất đồng bộ qua queue**. Không export đồng bộ trong request |
| D26 | **Không hỗ trợ `OFFSET` đầy đủ.** Viết bộ chuyển đổi idiom `OFFSET($X$n,ROW()-n,0)` khi import. *(Cụm dòng tiền GĐ1 không dùng `OFFSET` — đây là việc của GĐ2–3)* |
| D36 | **Hai loại hàm, đừng lẫn.** ① **Hàm ngữ nghĩa nền tảng** (`PRIOR` `SAMEPERIOD` `YTD` `PLAN` `ACTUAL` `VAR` `VARPCT` `ROLLUP` `FX` `RATE` `AGG`) — **bắt buộc**, cam kết Phụ lục A, khai báo trong **một module registry duy nhất**, giá trị giải quyết **lúc load** rồi tiêm vào workbook. ② **Hàm vá lỗ hổng engine** (viết lại hàm Excel engine thiếu) — **cấm**. Thiếu quá ngưỡng thì đổi engine |
| D28 | **Nộp hồ sơ ĐỒNG BỘ** — kèm 5 lớp phòng hờ, xem Mục 5 |
| D29 | **i18n từ commit đầu.** Không hardcode chuỗi hiển thị |
| D31 | Seed/demo data **tái tạo được bằng một lệnh** |

### App 12-factor (điều kiện để mở rộng Phase 2–3 không tốn gì)

- Cấu hình qua biến môi trường, không file config cục bộ
- **Không state cục bộ** (D16, D18)
- Health endpoint · graceful shutdown
- Không phụ thuộc đĩa cục bộ cho dữ liệu dùng chung

---

## 4b. Bề mặt tích hợp

| Loại | Hệ thống |
|---|---|
| **Dữ liệu nghiệp vụ** | **Data Platform — điểm duy nhất** (D32) |
| Định danh | Keycloak + OpenLDAP |
| **Ký số** | Hệ thống ký số PTSC — *ngoại lệ thật, DP không ký PDF được* |
| Thông báo | SMTP nội bộ |
| Hạ tầng | Harbor · Prometheus/Grafana · SIEM |

**Cách đọc dữ liệu DP:** job đồng bộ theo lịch → bảng tham chiếu chỉ đọc của TIDE → ứng dụng đọc bảng của chính mình. Không bao giờ query sang DP trong request (D33).

**Chiều dữ liệu:** TIDE là hệ thống ghi nhận gốc của dữ liệu kế hoạch/dự báo. DP là bản sao xuôi chiều. Một chiều, không vòng lặp (D35).

---

## 5. D28 — Nộp đồng bộ: 5 lớp phòng hờ BẮT BUỘC

Quyết định "đồng bộ" nghe đơn giản nhưng cách implement đúng **không phải mặc định**:

1. **Giữ trạng thái `PROCESSING`** trong mô hình trạng thái hồ sơ, dù thực tế trôi qua tức thì
2. **Recalc chạy qua đúng code path của job nền** — request đồng bộ gọi vào cùng hàm mà queue sẽ gọi. ⚠️ *Viết thẳng logic trong controller là cách ngắn nhất và là cách SAI — nó làm lớp phòng hờ 1 trở nên vô dụng*
3. **Load-shed thay vì fail**: vượt ngưỡng đồng thời → đẩy vào queue, trả "đang xử lý"
4. **Timeout cứng + thông báo tử tế**, không treo trình duyệt
5. **Nộp idempotent** — mỗi lần nộp mang token, retry không tạo phiên bản trùng

---

## 6. Ngân sách hiệu năng

**Kích thước workbook thật của Giai đoạn 1** (đo trên biểu mẫu thí điểm): **1.474 ô công thức / 3.850 ô có giá trị / 36 sheet**. Ngưỡng nộp hồ sơ đo ở cỡ này. Ngưỡng 20.000 ô là **headroom Giai đoạn 3**, giữ nguyên nhưng không dùng để quyết định D28.

| Thao tác | Ngưỡng |
|---|---|
| Recalc trong trình duyệt (20.000 ô) | < 300ms |
| Lưu nháp (gom lô) | < 500ms |
| Nộp hồ sơ (gồm recalc server) | < 3s; **p95 < 2s** |
| Hợp nhất 18 đơn vị | < 30s (bất đồng bộ) |
| Export xlsx | < 2 phút (bất đồng bộ) |
| Đăng nhập → mở biểu mẫu | < 5s |

Đo trên môi trường giống prod. **Không đo trên máy dev M4** — nó nhanh hơn VM server và sẽ cho kết luận sai.

---

## 7. TUYỆT ĐỐI KHÔNG

| Không | Vì sao |
|---|---|
| Lưu dữ liệu theo ô (`sheet, row, col, value`) | Không consolidate được, đổi biểu mẫu là vỡ dữ liệu lịch sử |
| Để **workbook JSON làm nguồn sự thật** | Khoá chặt vào thư viện vĩnh viễn; mất luôn cách bù xlsx |
| `import { Univer }` rải rác trong codebase | Phải đi qua interface `ICalcEngine` |
| Tin số liệu browser gửi lên | Vi phạm R5, audit trail vô nghĩa |
| Cache session workbook trong RAM server | Vi phạm D16, chặn chạy nhiều instance |
| Ghi DB theo từng ô khi người dùng gõ | Vi phạm D17 |
| Export đồng bộ trong request | Chạy được ở Phase 1, timeout ở Phase 3 |
| Tự viết formula parser / tự viết thêm **hàm Excel** để vá | Đường trượt về phía tự viết engine. **Hàm nền tảng thì bắt buộc phải viết — xem D36** |
| Truy vấn DB bên trong vòng lặp đánh giá công thức | Vi phạm D16; engine không chạy được ở trình duyệt. Giải quyết lúc load (D36) |
| Nhét dự án / phòng ban vào bảng `entity` để roll-up | Vi phạm D37 — phá `ownership_pct` và `hierarchy_version` |
| Hằng số nghiệp vụ không rõ nguồn gốc trong code hoặc công thức | Vi phạm D38 — số lịch sử sai âm thầm, không lưu vết |
| Dùng `GETPIVOTDATA` hoặc thiết kế dựa vào nó | Không hỗ trợ (Phụ lục A). Biểu mẫu thí điểm dùng 23 lần → thay bằng `AGG()` |
| Dùng import/export xlsx của Univer | Thuộc Pro; sinh từ fact store còn đúng hơn |
| Bật tự động cập nhật `@univerjs/*` | Bản trước 1.0, còn breaking change. Pin chặt |
| Thêm Redis / Kafka / ClickHouse / Elasticsearch | Mỗi service thêm vào là một thứ PTSC phải vận hành |
| Dùng Supabase Auth / Storage / Realtime / Edge Functions | Tạo lớp bug chỉ xuất hiện ở môi trường khách |
| Hardcode "PTSC" ở bất kỳ đâu | Giữ đường product mở |
| Hardcode ngày lễ / lịch làm việc | Vi phạm D30 |
| Truy vấn trực tiếp table/view của Data Platform lúc chạy | Vi phạm D33 |
| Gọi thẳng ERP hay hệ thống khác qua WSO2 | Vi phạm D32 |
| Dùng mã danh mục của DP làm khoá ngoại | Vi phạm D34 |
| Liên kết sống tới tệp Excel bên ngoài | Vi phạm D35 — tái tạo đúng mạng lưới file PTSC muốn thoát khỏi |
| Đọc lại dữ liệu do chính TIDE ghi sang DP | Vòng lặp, mất dấu con số gốc (D35) |

---

## 8. Vibe code ở đâu, giữ tay ở đâu

| Thoải mái | Giữ tay, review từng dòng |
|---|---|
| Khung repo, CI, Helm chart | **Lớp dữ liệu lõi** |
| Seed/demo data | **Lớp template + binding** |
| Giao diện, styling, i18n scaffolding | **Quy tắc tổng hợp và roll-up** |
| Màn hình quản trị, danh mục | **Đóng băng hợp nhất (D6), ghim snapshot (D7)** |
| Báo cáo, export | **Audit trail hash-chain (D13)** |

---

## 9. Contract-first

Schema DB và kiểu dữ liệu API **định nghĩa trước**, sinh code từ đó.
**AI không được tự chế cấu trúc dữ liệu.** Nếu cần một bảng/trường chưa có trong thiết kế → dừng lại và hỏi.

## 10. License gate

```bash
npx license-checker --production \
  --failOn "GPL-2.0;GPL-3.0;AGPL-3.0;LGPL-3.0;SSPL-1.0;BUSL-1.1"
```

Chạy trong CI. Fail build nếu vi phạm.
