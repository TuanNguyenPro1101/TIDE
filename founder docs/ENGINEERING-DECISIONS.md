# ENGINEERING DECISIONS

**Sản phẩm:** **TIDE** — Nền tảng thu thập dữ liệu, tính toán nghiệp vụ, lập báo cáo quản trị và phê duyệt (PTSC)
**Tài liệu nội bộ.** Không gửi khách hàng.
**Phiên bản:** 0.14 · Trạng thái: **Gate 1 và Gate 2 đều đã qua.** Engine đã chốt và đã qua spike (Univer OSS; 110/114 fixture, bit-parity Node ≡ Chromium và amd64 ≡ arm64 xác nhận trên CI 05/08/2026); hạ tầng đích đã rõ qua tài liệu HDP26, chờ xác minh trực tiếp; cụm dòng tiền đã khảo sát trực tiếp (Mục 3.9); **ERD 5 lớp đã duyệt (D43–D46, `packages/db/ERD.md`)**; **tầng binding đã duyệt (D50–D51, `apps/api/BINDING.md`)**; **D54 làm rõ phạm vi R3 cho cấu hình SPA**

---

## 0. Cách dùng tài liệu này

Đây là tài liệu **quyết định**, không phải tài liệu thiết kế. Mỗi mục ghi: quyết định là gì, vì sao, và điều kiện nào khiến phải xem lại.

Tài liệu này phải nằm trong ngữ cảnh của **mọi phiên làm việc với AI coding tool** (Codex, Claude Code, Kiro, Grok). Mục đích chính là chống **trôi dạt kiến trúc** — hiện tượng mỗi phiên AI chọn một pattern khác nhau, sau vài tháng codebase có nhiều cách làm cùng một việc.

Ký hiệu mức độ khó đảo ngược:
🔴 viết lại · 🟠 1–2 tuần · 🟡 vài ngày · 🟢 không đáng bàn

---

## 1. Ràng buộc nền tảng (không thương lượng)

| # | Ràng buộc | Nguồn |
|---|---|---|
| R1 | **Production chạy on-premise** trong hạ tầng PTSC | Yêu cầu khách hàng |
| R2 | **Server đích là x86_64**, máy dev là ARM64 (M4) | Thực tế hạ tầng |
| R3 | Giao ảnh container qua **Harbor registry nội bộ**; ảnh phải tự chứa. *(Trước đây giả định air-gapped hoàn toàn — tài liệu HDP26 cho thấy môi trường có egress ít nhất lúc cài đặt; cần xác nhận chính sách thực tế → O9)* | Tài liệu HDP26 |
| R7 | **Nền tảng đích là Kubernetes ≥ v1.31.14**, không phải VM trần | Tài liệu HDP26 |
| R8 | Hạ tầng dùng chung của PTSC: nginx ingress · StorageClass `nfs-client` · Harbor · GitLab · Keycloak+OpenLDAP · PostgreSQL 17.10 HA · MinIO · WSO2 ESB · Grafana/Prometheus · SIEM | Tài liệu HDP26 |
| R4 | Chỉ dùng license **MIT / Apache-2.0 / BSD / ISC / MPL-2.0** hoặc thương mại trả phí | Bảo vệ đường product |
| R5 | Số liệu đưa vào phê duyệt **phải do server tính**, không tin client | Yêu cầu kiểm toán |
| R6 | Dữ liệu đã duyệt **bất biến**; sửa = tạo phiên bản mới | Yêu cầu kiểm toán |

> **R4 — lưu ý:** quyết định "có thể bàn giao source code cho PTSC" **không** mở khoá cho GPL. GPLv3 cấp cho PTSC quyền phân phối lại; bàn giao source theo hợp đồng thì không. Hai việc khác nhau.

---

## 2. 🔴 Runtime: TypeScript toàn bộ

**Quyết định:** Một runtime Node.js/TypeScript cho toàn bộ backend và frontend.

**Lý do:** formula engine (Univer / HyperFormula) là JavaScript, mà R5 bắt buộc phải tính lại phía server → server buộc phải có Node. Thêm Python thành hai runtime, đặt **ranh giới ngôn ngữ đi xuyên qua lõi sản phẩm**, và buộc PTSC vận hành hai stack trong DC của họ.

**Đánh đổi đã chấp nhận:** Brian quen FastAPI hơn. Với công cụ AI hiện tại, đây là rào cản nhỏ hơn nhiều so với chi phí vận hành hai runtime.

**Stack cụ thể:**

| Lớp | Lựa chọn | Ghi chú |
|---|---|---|
| Backend | NestJS | Cấu trúc rõ ràng → AI sinh code nhất quán hơn |
| Frontend | Vite + React (SPA) | **Không dùng Next.js** — SSR vô ích cho ứng dụng bảng tính nặng client, thêm phức tạp khi triển khai on-prem |
| DB | PostgreSQL thuần | Không dùng tính năng độc quyền của nhà cung cấp managed |
| Queue | `pg-boss` | Dựa trên Postgres → không cần Redis, bớt một service phải giải trình với PTSC |
| Auth | Keycloak | **PTSC đã có Keycloak 26.5.2 + OpenLDAP** — chỉ đăng ký client trong realm sẵn có, không tự triển khai ở prod. Dev vẫn chạy Keycloak container để giữ parity |
| Migration | SQL tường minh | Phải đọc được, review được, rollback được — có dữ liệu khách hàng thật |
| Log | JSON ra stdout/file | Không có Datadog trong DC PTSC |

**Xem lại khi:** spike cho thấy engine bắt buộc phải chạy trong runtime khác.

---

## 3. 🔴 Formula engine: **Univer OSS** (đã chốt)

**Quyết định:** dùng **Univer bản open-source (Apache-2.0)**, không dùng Univer Pro, không dùng thư viện thương mại. Các khoảng trống bù bằng OSS khác.

**Phiên bản tham chiếu:** v0.25.0 (30/05/2026) · Apache-2.0 · TypeScript 99.9% · Node.js ≥18.17 cho headless

**Lý do:** ràng buộc "chỉ dùng open source" của Brian, cộng với phát hiện then chốt: **runtime headless trên Node.js thuộc bản OSS** → R5 (tính lại phía server) đáp ứng được mà không cần Pro. "Pro server components" là máy chủ cộng tác, không phải runtime headless.

### 3.1 Ranh giới OSS / Pro (theo repo chính thức)

| Open source | Univer Pro |
|---|---|
| Core SDK, plugin system, rendering engine, **formula engine**, Facade API, các gói Sheets/Docs/Slides, themes, i18n, nhiều plugin first-party | Cộng tác thời gian thực, **import/export**, **in ấn**, charts, pivot tables, sparklines, **năng lực công thức nâng cao**, lịch sử chỉnh sửa, thành phần máy chủ Pro, quản lý license |

Sheets OSS: workbook, worksheet, range, selection, công thức, định dạng số, filter, sort, data validation, conditional formatting, hyperlink, comment, find & replace, notes, tables, tích hợp drawing, plugin UI mở rộng.

Runtime OSS: ứng dụng trình duyệt, **headless Node.js**, Web Worker/RPC, đa instance, tự động hoá hướng máy chủ.

### 3.2 Đối chiếu với yêu cầu dự án

| Yêu cầu | OSS | Ghi chú |
|---|---|---|
| Lưới kiểu Excel, canvas, workbook lớn | ✅ | |
| Multi-sheet, freeze, sort, filter, copy/paste, fill down | ✅ | |
| Formula engine trong trình duyệt | ✅ | Số hàm cụ thể phải kiểm chứng |
| **Recalc phía server (Node headless)** | ✅ | Đáp ứng R5 |
| Data validation, conditional formatting | ✅ | |
| Định dạng số, locale VN | ✅ | Cần polyfill `Intl.Segmenter` tuỳ môi trường |
| Comment trên ô | ✅ | Dùng cho ý kiến khi trả hồ sơ |
| Import/export .xlsx | ❌ Pro | → D19 |
| In / xuất PDF | ❌ Pro | → D20 |
| Pivot table | ❌ Pro | → D21 |
| Charts | ❌ Pro | Không cần Phase 1 (thuộc Power BI) |
| Cộng tác thời gian thực | ❌ Pro | Đã loại theo D14 |
| Lịch sử chỉnh sửa | ❌ Pro | Đã có audit trail + phiên bản hồ sơ riêng |
| "Advanced formula capabilities" | ❌ Pro | **Ẩn số lớn nhất còn lại** — spike phải đo |

### 3.3 Cách bù các khoảng trống

| # | Khoảng trống | Giải pháp OSS | License | Công sức |
|---|---|---|---|---|
| **D19** | Import/export .xlsx | **SheetJS** — sinh file từ `fact_store + template + cell_binding`, không đi qua workbook JSON | Apache-2.0 | ~2–2,5 tuần |
| **D20** | In / PDF | **LibreOffice headless** — `fact_store → SheetJS → .xlsx → soffice --headless --convert-to pdf → ký số`. Chạy như binary riêng, không link vào code | MPL-2.0 | ~3–4 ngày |
| **D21** | Pivot table | **Tổng hợp từ fact store** — dữ liệu đã ở dạng chiều nên "pivot" chỉ là `GROUP BY` rồi render lưới thường | — | ~1 tuần, **Phase 2** |
| — | Charts | ECharts (Apache-2.0) hoặc Chart.js (MIT), vẽ cạnh lưới không nhúng trong ô | | Phase 2+ |

**Về D19 — kiến trúc tự trả công.** Vì workbook JSON không phải nguồn sự thật (nguyên tắc Mục 4), không cần Univer để xuất file. Cách này còn *đúng hơn* export của Univer: file xuất ra là bản trình bày của dữ liệu chuẩn, không phải bản chụp trạng thái trình duyệt. Round-trip cũng chính xác hơn vì ánh xạ đi qua `cell_binding` chứ không qua toạ độ ô.

**Về D20 — đánh đổi phải chấp nhận.** Ảnh container phồng lên đáng kể (LibreOffice ~700MB–1GB). Chấp nhận được với on-prem, nhưng ảnh hưởng thời gian copy ảnh sang DC PTSC.

> ⚠️ **Phải hỏi PTSC (O12, đã thu hẹp 07/08/2026).** Câu hỏi cũ — *"chuẩn PDF nào"* — sinh ra từ một giả định của chính chúng ta, rằng ký số nghĩa là ký vào file PDF. Phạm vi GĐ1 mục 276 viết *"Lãnh đạo đơn vị phê duyệt và **ký số**"*: nó nói ký **hành vi phê duyệt**. Khi mục đích được xác nhận là **bằng chứng phê duyệt nội bộ**, đường đúng là ký lên `derivation_snapshot` cộng tập fact đã chốt — thứ đó chứng minh chính xác cái đã được duyệt, còn ký lên PDF chỉ chứng minh họ duyệt một bức ảnh, mà bức ảnh ấy là bản render của một bản render. **Chuỗi băm `audit_log` không thay được chữ ký:** nó cho bằng chứng chống sửa đổi, không cho danh tính pháp lý và tính chống chối bỏ — đó mới là thứ chữ ký mua, và ta không tự tạo ra được. Vì vậy D20 tách hẳn khỏi M3: PDF là tính năng báo cáo, ký số là tích hợp riêng trên `approval`.

### 3.4 Chi phí của ràng buộc "chỉ OSS"

**~3–4 tuần công việc bổ sung** so với dùng Pro, tập trung ở xlsx và PDF.

Đổi lại: không phụ thuộc vendor, **không có vách Pro ở Phase 3**, không rủi ro giá license ở quy mô 5.000 user, và phần xlsx tự làm cho kết quả tốt hơn.

### 3.5 Ba rủi ro còn lại

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| **"Advanced formula capabilities" của Pro có thể chính là hiệu năng và số lượng hàm** — engine OSS có thể chậm hoặc thiếu hàm ở workbook lớn | 🔴 Cao | Spike phải đo. Ngân sách 20.000 ô / 300ms là ngưỡng quyết định |
| **v0.25.0 là bản trước 1.0** — API còn breaking change | 🟠 TB | **Pin version chặt**, vendor dependency, ngân sách nâng cấp mỗi quý. Không bật tự động cập nhật |
| **Ranh giới OSS/Pro có thể dịch chuyển** ở phiên bản tương lai | 🟠 TB | Apache-2.0 bảo vệ vĩnh viễn các phiên bản đã phát hành. Xấu nhất là fork và tự bảo trì — repo TypeScript 99.9% nên khả thi |

> **Apache-2.0 nghĩa là không bao giờ bị khoá.** Nếu DreamNum đổi hướng, quyền với code đã phát hành vẫn còn vĩnh viễn. Đây là khác biệt căn bản so với HyperFormula GPLv3 hoặc SpreadJS thương mại — và là lý do chính khiến lựa chọn này an toàn dù engine chưa được kiểm chứng.

### 3.6 Spike kiểm chứng

Không còn là bake-off nhiều ứng viên, mà là **kiểm chứng một lựa chọn**. Tiêu chí không đổi.

**Bước 0 (2 ngày):** xây bộ test golden-file — 30–40 công thức từ file Excel thật của PTSC, tính sẵn kết quả đúng trong Excel, viết chạy được qua interface `ICalcEngine`.

**Bước 1 (5 ngày):**

> **Sửa 08/2026 sau khảo sát Mục 3.9.** Thứ tự ưu tiên dưới đây viết theo tần suất **toàn kho**, mà toàn kho bị chi phối bởi hai cụm ngoài phạm vi. Thứ tự thi hành thật nằm ở `ROADMAP.md` v0.3 (tầng A/B/B2/C). Nhóm ƯU TIÊN 1–3 cũ vẫn **đo và báo cáo** — chúng quyết định khả thi chuyển đổi Giai đoạn 2–3 — nhưng **không còn nằm trên đường bỏ cuộc của Giai đoạn 1**.

- [ ] **Tầng B — cụm dòng tiền thật (100% mới đạt):** `SUM` · `SUBTOTAL(9,…)` lồng nhau · `SUMIF` · `ROUND` · `MAX` · tham chiếu cross-sheet một ô · 4 cột tiền tệ song song
- [ ] **Tầng B2 — `GETPIVOTDATA` → `AGG()` (100% mới đạt).** 23 lời gọi thật, tái lập qua `AGG()` trên dữ liệu dạng chiều. **Rủi ro Gate 1 lớn nhất** (Mục 3.9.2)
- [ ] **Đăng ký hàm tuỳ biến (D36)** — engine OSS có cho đăng ký hàm không? Hàm đăng ký có tham gia đúng **đồ thị phụ thuộc** không (ô `SUM()` trên ô chứa `=PRIOR(...)` có recalc khi giá trị kỳ trước đổi)? Kết quả **trình duyệt và Node có giống nhau** không?
- [ ] **Chi phí nạp nguội kèm N lần giải quyết hàm nền tảng** — mỗi lần là một truy vấn; đây là phần chưa ai đo của ngân sách p95 < 2s
- [ ] Khoá ô theo cấu hình (`input_mode`, D8) · data validation · comment trên ô (Bước 8 trả hồ sơ)
- [ ] Đối chiếu **toàn bộ Phụ lục A** (~45 hàm Excel + 9 hàm nền tảng) với hàm engine OSS thực sự hỗ trợ → lập danh sách thiếu. **Đây là cam kết đã bán, không phải tần suất quan sát**
- [ ] *(Tầng C — đo và báo cáo, không chặn Giai đoạn 1)* `OFFSET` + `ROW` idiom `OFFSET($X$n,ROW()-n,0)` và bộ chuyển đổi D26 · `IFNA` · `MAXIFS` · `AGGREGATE` · `NUMBERVALUE` · `HYPERLINK`
- [ ] `XNPV` · `IRR` — chỉ cần cho cụm đầu tư tài chính, **không cần Giai đoạn 1**
- [ ] ~~Công thức mảng, defined name~~ → **đã loại**: cụm dòng tiền có **0 công thức mảng** và **0 defined name dùng trong công thức** (Mục 3.9)
- [ ] Tham chiếu cross-sheet hoạt động
- [ ] Recalc trình duyệt 20.000 ô < 300ms
- [ ] **Nạp nguội + recalc phía server (Node)**: kết quả **trùng khớp** trình duyệt; đo thời gian với 5.000 và 20.000 ô ← quyết định luồng nộp đồng bộ hay bất đồng bộ (O10)
- [ ] Bắt được sự kiện thay đổi ô để ghi vào lớp binding
- [ ] SheetJS xuất .xlsx từ dữ liệu mẫu, mở được bằng Excel thật, giữ định dạng số VN
- [ ] LibreOffice headless trong container, chạy air-gapped, ra PDF đúng bố cục
- [ ] Toàn bộ chạy được trên **amd64**
- [ ] Polyfill `Intl.Segmenter` nếu môi trường đích cần

**Ngưỡng bỏ cuộc định trước** *(sửa 08/2026 — neo lại vào đúng tập hợp, không hạ ngưỡng)*: tầng **A hoặc B hoặc B2 không đạt 100%** mà không có đường chuyển đổi đã dựng thử → dừng lại, xem lại lựa chọn engine. Tầng C không chặn Giai đoạn 1. **Không vá bằng cách tự viết thêm hàm Excel** — đó là đường trượt về phía tự viết engine; phân biệt với hàm nền tảng ở **D36**.

**Dung sai so sánh:** kết quả engine đối chiếu **giá trị đã cache trong file** (đó là đáp án). Sai số tương đối cho phép `1e-9`; ô tiền tệ so sánh sau khi làm tròn theo `indicator`. Ô cache `#REF!`/`#DIV/0!` **loại khỏi bộ test** — chúng hỏng sẵn ở nguồn, không chứng minh gì về engine. Node ↔ trình duyệt: **trùng khít từng bit**.

### 3.7 Hai ràng buộc kiến trúc bắt buộc, giữ nguyên dù đã chốt engine

**(a) Bọc sau interface.** Không `import { Univer }` rải rác trong codebase.

```ts
interface ICalcEngine {
  loadWorkbook(def: WorkbookDef, values: CellValueMap): Session;
  setCellValue(s: Session, addr: CellAddr, v: CellValue): CellDelta[];
  recalcAll(s: Session): CellValueMap;
  getFormula(s: Session, addr: CellAddr): string | null;
}
```

Vẫn cần dù đã chốt Univer: engine có thể không đạt ngưỡng ở Phase 2–3, ranh giới OSS/Pro có thể dịch chuyển, hoặc PTSC có thể nêu vấn đề về xuất xứ (DreamNum là công ty Trung Quốc). Đổi engine tốn ~2 tuần thay vì viết lại sản phẩm.

**(b) Workbook JSON KHÔNG BAO GIỜ là nguồn sự thật của dữ liệu.** Nó chỉ là layout. Dữ liệu sống ở fact store. Vi phạm nguyên tắc này = khoá chặt vào thư viện vĩnh viễn, không consolidate được, và mất luôn cách bù D19.

### 3.8 Khảo sát toàn bộ kho báo cáo Ban TCKT (08/2026)

Phân tích **95 file** do TCKT cung cấp (50 xlsx + 19 xls + 4 zip lồng + docx/pdf/msg).

| | |
|---|---|
| Sheet | **753** |
| Công thức | **171.795** |
| Tham chiếu cross-sheet | **77.734** (45% số công thức) |
| **Link tới workbook bên ngoài** | **20.426** |
| Lỗi `#REF!` | 411 (0,24%) |
| **Số hàm phân biệt** | **~38** |

#### 3.8.1 Tần suất hàm và đối chiếu Phụ lục A

| Hàm | Lần dùng | Trong Phụ lục A? |
|---|---|---|
| IF | 52.307 | ✅ |
| VLOOKUP | 52.075 | ✅ |
| SUM | 39.470 | ✅ |
| **OFFSET** | **22.375** | ❌ |
| **ROW** | **20.458** | ❌ |
| AND | 17.794 | ✅ |
| IFERROR | 13.567 | ✅ |
| SUBTOTAL | 13.349 | ✅ *(bổ sung 08/2026)* |
| **IFNA** | **11.136** | ❌ |
| COUNTA · SUMIF · LEFT · MATCH · INDEX · ROUND · SUMIFS · COUNTIF | 1.100–3.600 | phần lớn ✅ |
| **HYPERLINK** | 707 | ❌ |
| **NUMBERVALUE** | 458 | ❌ |
| **MAXIFS** | 190 | ❌ |
| **XNPV** | 120 | ❌ |
| **AGGREGATE** (`_xlfn.AGGREGATE`) | 33 | ❌ |
| **IRR** | 7 | ❌ |

> *Đính chính: `MVOT`, `BS`, `AR` trong lần quét đầu **không phải hàm** — đó là tên sheet kết thúc bằng `(2)` (ví dụ `'BS MVOT (2)'!`) bị biểu thức nhận dạng bắt nhầm. Đã loại.*

#### 3.8.2 D26 — Xử lý `OFFSET` + `ROW`

**42.833 lần dùng**, nằm trong biểu mẫu ERP bắt buộc của PVN, theo một idiom cố định:

```
=IFERROR(IF(AND(D8="",OFFSET($G$7,ROW()-7,0)=""),"",
   VLOOKUP(D8,'Danh sách các ngân hàng'!$B$4:$C$298,2,0)),"9000000000")
```

`OFFSET($G$7,ROW()-7,0)` chỉ có nghĩa là *"ô cột G, cùng dòng"* — cách viết vòng của `$G8`.

| | |
|---|---|
| **Vấn đề** | OFFSET là hàm volatile, tạo tham chiếu động lúc chạy. Nhiều engine ngoài Excel hỗ trợ kém. **Xung đột với D10** (ô neo vào chỉ tiêu) vì ô được đọc không cố định |
| **Giảm nhẹ** | Đây là **idiom lặp lại**, không phải tham chiếu động tuỳ ý → dịch máy móc sang tham chiếu tương đối được |
| **D26 — Quyết định** | **Không hỗ trợ `OFFSET` đầy đủ. Viết bộ chuyển đổi idiom khi import.** Hỗ trợ OFFSET đầy đủ sẽ kéo theo cả lớp tham chiếu động mà kiến trúc không muốn có |
| **Điều kiện xem lại** | Nếu spike phát hiện idiom khác ngoài dạng `OFFSET($X$n,ROW()-n,0)` với tần suất đáng kể |

#### 3.8.3 D27 — Rủi ro cây phụ thuộc file ngoài

**20.426 link tới workbook bên ngoài, riêng một file có 10.004.** Mạng lưới báo cáo vươn xa ra ngoài phạm vi file đã nhận.

→ **Quả mìn về phạm vi:** chuyển đổi một báo cáo có thể kéo theo 3–5 file thượng nguồn chưa nhìn thấy. Câu "chuyển đổi cụm dòng tiền" có thể âm thầm bao hàm cả các file nguồn ngoài cụm.

**D27 — Quyết định:** trước khi báo giá bất kỳ gói chuyển đổi nào, phải khảo sát **cây phụ thuộc file**, không chỉ đếm số biểu mẫu. Kết quả khảo sát là đầu vào bắt buộc của báo giá.

#### 3.8.4 Phân bố độ phức tạp — phần khó nhất đã nằm ngoài phạm vi

| Số công thức/file | Số file |
|---|---|
| 0 (biểu mẫu nhập thuần) | 20 |
| 1–99 | 28 |
| 100–999 | 17 |
| 1.000–9.999 | 25 |
| **≥10.000** | **5** |

**48/95 file dưới 100 công thức** — chủ yếu biểu mẫu nhập liệu, ứng viên chuyển đổi tốt.

5 file khổng lồ (10.000–23.358 công thức) đều là **pack hợp nhất BCTC gửi PVN và báo cáo định giá LDLK** — đã nằm trong bảng phân định "không thuộc phạm vi" (tài liệu phạm vi, Mục 2.3). Ranh giới đã vẽ loại đúng phần khó nhất.

#### 3.8.5 Phân bố theo phòng — bằng chứng cho ranh giới

| Phòng | File | Sheet | Công thức | Cross-sheet | `#REF!` | Link ngoài |
|---|---|---|---|---|---|---|
| **DTTC** (đầu tư tài chính) | 41 | 253 | 94.208 | 40.005 | 247 | **20.410** |
| **KTTH** (kế toán tổng hợp) | 34 | 435 | 71.759 | 37.653 | 149 | 16 |
| **KTTT** (kế toán thanh toán) | 15 | 40 | 5.570 | **0** | **0** | **0** |
| **TXV** (thu xếp vốn) | 5 | 25 | **258** | 76 | 15 | 0 |

- **KTTT: 0 cross-sheet, 0 `#REF!`, 0 link ngoài** → 15 báo cáo hồ sơ thanh toán là **kết xuất phẳng từ một hệ thống**, không phải mô hình tính toán. Bằng chứng cứng cho dòng phân định ở Mục 2.3 của tài liệu phạm vi.
- **TXV chỉ 258 công thức / 5 file** → cụm thu xếp vốn, liền kề wedge dòng tiền, là **cụm đơn giản nhất toàn kho**. Wedge đã chọn nằm ở vùng rủi ro thấp nhất.

#### 3.8.6 Bốn phát hiện dùng cho thuyết phục nghiệp vụ

- Hệ số `*0.6` cắm cứng trong 3 công thức hợp nhất dòng tiền, không ghi chú, không người duyệt → xác nhận **D5**
- **Không tồn tại biểu mẫu chung**: dòng "Số dư tiền đầu kỳ" ở B5/B6/B9 tuỳ đơn vị, 8/14 sheet không có dòng này; số dòng 34–224, số cột 8–44 → **luận cứ trung tâm cho D10**
- 411 công thức `#REF!`, phần lớn được `IFERROR`/`IFNA` bọc → **hiển thị ô trống thay vì báo lỗi**, không ai biết chúng tồn tại
- 4 cột tiền tệ song song trong kế hoạch dòng tiền + sheet "Tỷ lệ trượt giá VND" riêng → xác nhận **D24/D25**

> ⚠️ **Cảnh báo khi trình bày:** 411 lỗi trên 171.795 công thức = **0,24%**; các file lớn ở mức 0,2–0,6%. File "78% hỏng" (đăng ký tiết kiệm) là **ngoại lệ**. Nếu trình bày theo hướng "file của TCKT hỏng tràn lan", TCKT phản bác được bằng chính tỷ lệ. Cách nói an toàn: *"có 411 công thức đang ở trạng thái lỗi tham chiếu, phần lớn bị bọc nên hiển thị ô trống thay vì báo lỗi — nghĩa là không ai biết chúng tồn tại."*

> ⚠️ **Giới hạn phân tích:** 19 file `.xls` được LibreOffice chuyển sang `.xlsx` trước khi quét, quá trình này có thể biến đổi một số công thức. Số liệu hàm lấy từ nhận dạng chuỗi nên còn sai số nhỏ.

---

### 3.9 Khảo sát trực tiếp cụm dòng tiền (08/2026)

Kho 95 file ở Mục 3.8 **không chứa nghiệp vụ thí điểm**. Ban TCKT bổ sung 4 file, trong đó 3 file là cụm dòng tiền thật. Công cụ quét: `tools/corpus-scan/scan.py` (tái lập được, không phụ thuộc thư viện ngoài).

| | Ke hoach dong tien thang | KH cân đối dòng tiền USD | Mẫu Cân đối dòng tiền |
|---|---|---|---|
| Sheet | 36 | 17 | 1 |
| Ô công thức | **1.474** | 208 | 28 |
| Ô có giá trị | 3.850 | 1.624 | 188 |
| Tham chiếu cross-sheet | 446 | 35 | 0 |
| Tham chiếu workbook ngoài | 4 | 0 | 0 |
| Lỗi đã cache | 122 (**8,3%**) | 67 (**32,2%**) | 1 |
| Hình thái công thức phân biệt | 76 | 45 | 14 |
| **Công thức mảng** | **0** | **0** | **0** |
| **Defined name dùng trong công thức** | **0** | **0** | **0** |

> File thứ 4 (`Dang ky ke hoach tiet kiem.xlsx`) trùng với file đã có ở `03a/7. BC tiet kiem` — thuộc cụm tiết kiệm, không phải cụm dòng tiền. 14/18 công thức hỏng: đây chính là file ngoại lệ "78% hỏng" nêu ở Mục 3.8.

#### 3.9.1 Toàn bộ cụm dòng tiền dùng **6 hàm**

`SUM` 269 · `SUBTOTAL` 218 · `SUMIF` 71 · **`GETPIVOTDATA` 23** · `ROUND` 7 · `MAX` 7

Khớp với dự đoán của tài liệu phạm vi (*"khoảng 8 hàm ở cụm dòng tiền"*). Hình thái áp đảo là **tham chiếu cross-sheet một ô trần** (`'Sheet'!A1`, 368 lần), rồi tới `SUM(@:@)`, `SUBTOTAL(#,@:@)`, `SUMIF(@:@,"- Kỳ hạn # tháng",@:@)`.

**Hệ quả cho spike:** bảng ưu tiên hàm ở `ROADMAP.md` v0.2 lấy tần suất **toàn kho**, mà toàn kho bị chi phối bởi DTTC và KTTH — hai cụm Mục 2.3 tài liệu phạm vi loại vĩnh viễn. Trong cụm dòng tiền: `OFFSET` **0 lần**, `ROW` **0 lần**, `IFNA` **0 lần**, `VLOOKUP` **0 lần**, `IF` **0 lần**. Ngưỡng bỏ cuộc của Giai đoạn 1 vì vậy phải neo vào Phụ lục A + cụm dòng tiền, không neo vào tần suất toàn kho (xem ROADMAP v0.3, Gate 1).

Rủi ro engine cho Giai đoạn 1 **thấp hơn nhiều so với giả định ban đầu**. Nhưng rủi ro đã **dịch chỗ**, không biến mất — sang `GETPIVOTDATA` và nhóm hàm nền tảng (D36).

#### 3.9.2 `GETPIVOTDATA` → `AGG()` — rủi ro Gate 1 lớn nhất

23 lần dùng, **tất cả đang trả `#REF!`**. Đây là cơ chế biểu mẫu đọc **số thực hiện tổng hợp theo dự án và theo khách hàng**:

```
GETPIVOTDATA("Số tiền", '[2]Dự kiến Chi tại từng Bank'!$A$3,
             "Ngân hàng", <bank>, "Dự án ", <project>,
             "Thời gian dự kiến thực hiện", <timing>)
```

Phụ lục A đã tuyên bố **không hỗ trợ `GETPIVOTDATA`** — quyết định đúng, nhưng nó được viết trước khi nhìn thấy biểu mẫu thí điểm. Hệ quả: cơ chế lấy dữ liệu quan trọng nhất của biểu mẫu phải thay bằng `AGG(danh_mục, trường, điều_kiện)` — một trong 9 hàm nền tảng mà spike hiện **chưa kiểm chứng**. Đây là câu hỏi engine duy nhất còn thực sự quan trọng cho Giai đoạn 1.

#### 3.9.3 Hợp đồng giao diện với file thượng nguồn

`extlinks` cho thấy chỉ **1 trong 3** liên kết ngoài là có tải:

| File | Trạng thái |
|---|---|
| `…\Tong hop so du tien theo ngày\2025\20251024.xls` | **LIVE** — 4 công thức phụ thuộc |
| `…\Ke hoach\Du an SWEPC…T01-2025.xlsx` (liệt kê 2 lần, 2 thư mục) | **MỒ CÔI** — không công thức nào tham chiếu |

Hợp đồng của file LIVE đọc được từ chính công thức, **không cần có file**: pivot `Dự kiến Chi tại từng Bank`, đo lường `Số tiền`, chiều `Ngân hàng` × `Dự án ` (có dấu cách thừa cuối tên) × `Thời gian dự kiến thực hiện`.

> **Đường dẫn `…theo ngày\2025\20251024.xls` = mỗi ngày một file.** → **D15 (grain DAY) là yêu cầu Giai đoạn 1**, không phải hedge "để sau cho FSO/FPSO". Số dư tiền đầu kỳ lấy từ file theo ngày.

Giai đoạn 1 mô hình hoá file này thành **đầu vào tham chiếu có tên**, nạp bằng file theo lịch (phương án 2, Mục 2.4 tài liệu phạm vi; D33/D35). Nếu cột thật khác bản dựng lại thì chỉ đổi ánh xạ nạp — biểu mẫu, `cell_binding` và fact store không đổi.

#### 3.9.4 Bằng chứng nghiệp vụ mới (mạnh hơn Mục 3.8.6)

- **`*0.6` — xác nhận đúng 3 công thức**, đều ở sheet hợp nhất: `=('1.CQ TCT'!F56)*0.6`, `F63`, `F81`. Không ghi chú, không người duyệt. → **D38**
- **Số liệu sai đang nằm trong biểu mẫu.** Dòng 61 nhãn `Dự án CHW2204` và dòng 62 nhãn `Dự án O&MM LĐV` có công thức **giống hệt nhau từng ký tự**, cùng lọc `"Dự án ","CHW2204"`, cùng hằng số `35.801.564.564`. Dòng 62 là bản copy chưa trỏ lại. Đang bị che vì link hỏng (`#REF!`); khi link thông, O&MM LĐV sẽ âm thầm báo cáo số của CHW2204. *(Cần TCKT xác nhận — về lý thuyết hai dự án có thể dùng chung lịch chi.)*
- **~234 tỷ đồng hằng số cắm cứng trong công thức**: `35.801.564.564` (2 lần), `65.027.139.095`, `37.480.180.246`, và `59.790.847.896` (ô số trần, không công thức). Không lý do, không người chịu trách nhiệm, không ngày. → luận cứ **D5** có kèm giá trị
- **Vị trí dòng "Số dư tiền đầu kỳ": B5, B6, B7, B9, B10, B11, B12, B13, B14, B15** trên 8 sheet có dòng này. Gần như mỗi đơn vị một địa chỉ → **luận cứ trung tâm cho D10, đã kiểm chứng trên chính biểu mẫu thí điểm**
- **Đa tiền tệ: 29/36 sheet có 4 cột tiền tệ song song** (D/E/G/H), cộng sheet riêng `Ty le truot gia VND` ở workbook USD → **D24/D25 xác nhận. Lưu trữ đa tiền tệ thuộc Giai đoạn 1**, không hoãn được; chỉ `FX()`/`RATE()` và kịch bản tỷ giá mới hoãn được
- **Trục hợp nhất**: 36 sheet gồm đơn vị địa lý (Hà Nội, TDV, CDV, Long Phú, Miền Trung, GS, TNS), **dự án** (SWEPC, CHW2204, LSPET, EPCI#1…) và **phòng ban** (QTNL, KHĐT, ATCL, VP…). Sheet `Cong ty me` kéo 355 tham chiếu cross-sheet để hợp nhất cả ba trục. → **D37**

> ⚠️ **Đính chính cách trình bày Mục 3.8:** cảnh báo "tỷ lệ lỗi chỉ 0,24% nên đừng nói file hỏng tràn lan" đúng cho **toàn kho**, nhưng **sai cho cụm dòng tiền**: 8,3% và 32,2%. Với cụm thí điểm, lập luận về công thức hỏng là vững và bảo vệ được bằng số.

---

## 4. 🔴 Mô hình dữ liệu — nguyên tắc đã chốt

*(ERD chi tiết viết sau spike — xem Mục 9.)*

### 5 lớp

```
L1. MASTER DATA / DIMENSIONS   — đơn vị, kỳ, chỉ tiêu, kịch bản, chiều nghiệp vụ
L2. FACT STORE                 — sự thật đã duyệt, dạng chiều, append-only
L2b. RECORD STORE              — bản ghi nghiệp vụ + thuộc tính dự báo
L3. TEMPLATE + BINDING         — biểu mẫu, ô, công thức, ánh xạ ô → toạ độ chiều
L4. SUBMISSION / WORKFLOW      — dữ liệu đang nhập, luồng duyệt, SLA
L5. AUDIT                      — log bất biến, hash-chained
```

### Luồng dữ liệu

```
Người dùng nhập  →  submission_cell_value (nháp, dạng lưới)
                      ↓ (khi PHÊ DUYỆT)
                    fact_value (dạng chiều, bất biến)
                      ↓
                    roll-up / variance / write-back sang Data Platform
```

**Nháp và sự thật là hai không gian khác nhau.** Dữ liệu đang nhập dở không được làm bẩn fact store.

### Các quyết định đã chốt

| # | Quyết định | Lý do |
|---|---|---|
| D1 | **Dimension registry** (`dimension` + `dimension_member`) cho chiều nghiệp vụ; `entity`/`period`/`indicator`/`scenario` giữ bảng riêng vì có logic đặc thù | Scope trải ra procurement/vận hành/EPCI, số chiều không đoán trước được |
| D2 | **Hierarchy có version** — `hierarchy_version` + `entity_edge`, kèm `ownership_pct` để sẵn | Cơ cấu tổ chức đổi theo thời gian; báo cáo kỳ cũ phải dùng cây của kỳ đó |
| D3 | `indicator.agg_method` (SUM / AVG / LAST / WEIGHTED / NONE) | Doanh thu cộng dồn, nhân sự lấy cuối kỳ, tỷ suất phải tính lại — thiếu trường này mọi rollup theo thời gian sai âm thầm |
| D4 | **Fact append-only**, `valid_from` / `valid_to`, partition theo năm tài chính | Yêu cầu kiểm toán R6. ~26 triệu dòng/năm — Postgres thuần đủ, **không cần OLAP engine** |
| D5 | **Giá trị ô là TỔNG của nhiều thành phần**, không phải một số đơn lẻ: `DERIVED` + `INPUT` + `ADJUSTMENT` + `ROLLUP` | Không bao giờ ghi đè; điều chỉnh phải kèm lý do và người chịu trách nhiệm |
| D6 | **Đóng băng số hợp nhất khi duyệt** — snapshot thành fact `source_type=ROLLUP` | Báo cáo đã ký không được tự đổi số khi đơn vị con nộp lại |
| D7 | **Ghim phiên bản dữ liệu nguồn** (`derivation_snapshot`) tại thời điểm nộp | Bản ghi sửa sau đó không làm đổi báo cáo đã duyệt. **Sửa 2026-09-05 (D7-GAP):** câu đó **chỉ đúng một nửa** và một audit đối kháng đã chứng minh. D7 ghim **định danh** — `tv_id` và `fact_watermark` — chứ không ghim **nội dung**; mọi bảng resolver phải đi qua để biến định danh thành một con số đều ghi được bằng credential ứng dụng. Bốn đường đã **chặn** ở database (`0026`, `0027`): `cell_binding` và `platform_call` dưới template không còn `DRAFT`, `consolidation_input` của hợp nhất đã `APPROVED`, `submission_cell_value` ngoài `DRAFT`/`RETURNED`. Một đường **cố ý chỉ phát hiện**: một INSERT `fact_value` với `valid_from` lùi trước watermark — động từ rule #1 *cho phép*, và một trigger phủ nó làm hơn hai mươi fixture đỏ kể cả seed, vì vị ngữ đủ hẹp phải giải `period_offset`, `entity_scope` và cây tổ chức trên **mỗi** lần ghi fact. Cơ chế phát hiện: `approval.rendered_hash` (`0025`) lưu vân tay toàn bộ ô đã render lúc duyệt, một job 03:30 mỗi đêm dựng lại tại đúng watermark đã ghim và so. Luật đầy đủ ở `packages/db/AGENTS.md`; **đổi bất kỳ điều gì trong đó là Ask first** |
| D8 | `input_mode` cho từng ô/chỉ tiêu: `INPUT_ONLY` / `DERIVED_ONLY` / `DERIVED_PLUS_ADJUSTMENT` / `CALCULATED` | Cơ chế cấu hình được, không hard-code |
| D9 | Chỉ tiêu thuộc cây (`parent_id`) → hệ thống tính, template chỉ được `READ` | Giải quyết mâu thuẫn "cây chỉ tiêu vs công thức template": một nguồn sự thật cho mỗi con số |
| D10 | `cell_binding` có `period_offset` và `entity_scope` | Một template dùng cho mọi kỳ và mọi đơn vị; số kỳ trước tự điền |
| D11 | Multi-tenant: `tenant_id` mọi bảng, enforce ở **một lớp truy cập dữ liệu duy nhất**; **chưa dùng RLS** | Phase 1 một tenant; thêm RLS sau mà không sửa schema |
| D12 | **Record store giữ, dataset builder UI cắt.** Cấu trúc loại bản ghi lưu dưới dạng **cấu hình**, do quản trị viên tạo — chưa có UI | Giữ được chỉ số "0 biểu mẫu viết code". Cấu hình ≠ hardcode |
| D13 | `audit_log` hash-chained + `REVOKE UPDATE, DELETE` khỏi app role | Chứng minh bằng kỹ thuật, không bằng lời hứa. **Sửa 2026-09-06:** hai lỗ làm câu đó chưa đúng đã đóng. (1) Trigger băm `NEW.at::text`, mà `timestamptz::text` render theo `DateStyle`/`TimeZone` của **phiên đang ghi**, và **không chỗ nào trong repo ghim hai thứ đó** — nên chuỗi **không kiểm chứng lại được**: dữ liệu không hỏng, *khả năng chứng minh* mới hỏng. `0028` đổi sang `to_char(at AT TIME ZONE 'UTC', ...)`. (2) `seq` là `BIGSERIAL` chứ không phải `GENERATED ALWAYS`, nên người ghi chọn được thứ tự mà verifier đi — và `GENERATED ALWAYS` **không** đóng được vì PostgreSQL cho `OVERRIDING SYSTEM VALUE` với bất kỳ ai có quyền INSERT. Cách đóng không đụng schema: verifier đi theo **liên kết** (`prev_hash` → `entry_hash`), bắt thêm rẽ nhánh, mồ côi, nhiều đầu chuỗi. `pnpm -F @tide/db verify-audit-chain`, cộng một chân SQL độc lập trong delivery test. (3) `pg_advisory_xact_lock` trong `0007` — thứ duy nhất serialise việc ghi — nay có fixture (F66). **Còn lại: `audit_anchor` chưa từng có dòng nào**, hoãn có điều kiện, xem `TODO-DEPENDENCIES-2026-09-06.md` §4 |
| D14 | **Khoá bi quan** theo submission; không làm collaborative editing | Collaborative editing là tính năng Pro của Univer và là hố scope |
| D15 | `period` hỗ trợ grain **DAY**, cây `DAY→MONTH→QUARTER→YEAR` | ~~Cho vận hành FSO/FPSO sau này~~ → **Yêu cầu Giai đoạn 1** (sửa 08/2026): số dư tiền đầu kỳ của biểu mẫu thí điểm lấy từ file tổng hợp số dư **theo ngày** (Mục 3.9.3) |
| D16 | **Tính toán phía server hoàn toàn stateless**: `load(template_version, values) → calc → trả kết quả → huỷ`. Không cache session workbook sống qua request | Điều kiện để chạy nhiều instance ở Phase 2–3. Giữ session trong RAM = phải sticky session, 500 người nộp cùng lúc = 500 workbook trong RAM, restart mất hết |
| D17 | **Autosave gom lô**: giữ dirty cells ở client, debounce 3–5s, ghi một lần theo `submission_id`. Có nút lưu tường minh. Không ghi theo từng ô | Phase 3: 300 người × vài thay đổi/giây = hàng nghìn write/giây cho việc không cần realtime. Quyết định 2 giờ bây giờ, refactor toàn bộ luồng nhập liệu nếu để sau |
| D32 | **Data Platform là nguồn dữ liệu nghiệp vụ DUY NHẤT của TIDE.** Ngoại lệ đã biết và có giới hạn: định danh (Keycloak/OpenLDAP), ký số, thông báo (SMTP). Mọi nguồn dữ liệu nghiệp vụ mới **phải đi qua DP** — kể cả khi WSO2 API Manager có phơi API của hệ thống khác | Trục tích hợp của PTSC là WSO2, nên về kỹ thuật sẽ rất dễ gọi thẳng ERP "vẫn qua WSO2" mà phá nguyên tắc một nguồn lúc nào không biết |
| D33 | **TIDE đọc từ bảng tham chiếu chỉ đọc của chính nó**, nạp bằng job đồng bộ theo lịch (hoặc từ file ở Giai đoạn 1). **Không truy vấn table/view của DP lúc chạy** | Cao điểm dùng TIDE là 2–3 ngày cuối kỳ — trùng đúng lúc DP chạy nặng nhất (ETL, báo cáo). Và theo D23, kỳ đóng sổ của 18 đơn vị không được dừng vì DP bảo trì hay đổi schema |
| D34 | **TIDE sở hữu `dimension_member` của chính mình**; mã của DP là **thuộc tính ánh xạ**, không phải khoá ngoại | Nếu dùng thẳng mã DP làm khoá, hôm nào DP đổi mã hoặc gộp đơn vị là toàn bộ fact lịch sử của TIDE mất tham chiếu — đúng loại lỗi D2 đang phòng |
| D35 | **Không có liên kết sống tới tệp bên ngoài.** File chỉ vào hệ thống qua **sự kiện nhập liệu có kiểm soát**: tải lên, kiểm tra, ánh xạ qua `cell_binding`, có nguồn gốc và người chịu trách nhiệm. Dữ liệu TIDE ghi ra DP **không được đọc ngược trở lại** (job đồng bộ phải lọc bỏ dữ liệu có nguồn gốc TIDE) | Khảo sát 95 file tìm thấy 20.426 liên kết tới workbook bên ngoài — chính cơ chế này tạo ra mạng lưới file mà PTSC muốn thoát khỏi. Cho phép nó tồn tại dưới dạng khác là chuyển vấn đề sang vỏ mới. Vòng lặp TIDE→DP→TIDE làm mất dấu con số gốc |
| D29 | **i18n từ commit đầu** — không hardcode chuỗi hiển thị trong code; mọi nhãn qua khoá dịch. Giai đoạn 1 chỉ có tiếng Việt | Chi phí gần bằng 0 nếu làm ngay, rất đắt nếu gắn sau. Là "hedge rẻ" giữ đường product mở |
| D30 | **`working_calendar` là bảng dữ liệu, không phải hằng số trong code**: ngày làm việc, ngày lễ, Tết, giờ hành chính. SLA và deadline tính theo lịch này | Deadline rơi vào 29 Tết mà SLA không giãn thì bị phàn nàn ngay kỳ đầu. Lịch nghỉ Tết đổi hàng năm nên phải cấu hình được, không sửa code |
| D31 | **Seed/demo data tái tạo được bằng một lệnh**, dựng từ chính cấu trúc biểu mẫu dòng tiền: cây đơn vị, danh mục chỉ tiêu, 2 kỳ dữ liệu mẫu, người dùng các vai trò | Sẽ demo nhiều lần cho Giám đốc CĐS và Ban TCKT trước khi có dữ liệu thật. Không có seed thì mỗi lần demo là một lần chuẩn bị tay và một lần rủi ro |
| D28 | **Luồng nộp là ĐỒNG BỘ**: người dùng bấm Nộp, chờ máy chủ tính lại và nhận kết quả ngay trong cùng request. Kèm 5 lớp phòng hờ bắt buộc (xem 5c) | Lỗi ràng buộc phải hiện ngay tại màn hình đang nhập — với luồng nhập liệu nặng, bắt người dùng rời màn hình rồi quay lại xem lỗi là trải nghiệm kém hơn hẳn. Quyết định trước khi có số đo spike, nên phòng hờ là bắt buộc |
| D24 | **`currency` là chiều hệ thống**, không nhét vào `dim_extra`. Fact lưu `currency_code` + `value_num` theo **nguyên tệ**; quy đổi tính khi đọc, không bao giờ lưu số đã quy đổi | Bằng chứng từ file thật của TCKT: kế hoạch dòng tiền tháng có 4 cột song song VNĐ / USD / GBP-RUB / ngoại tệ khác, nhân đôi cho Thực tế và Kế hoạch; và có workbook USD riêng. Lưu số đã quy đổi thì tỷ giá đổi là không tính lại được lịch sử |
| D25 | **Tỷ giá là dữ liệu có chiều**: `(from_ccy, to_ccy, period, rate_scenario)`. `rate_scenario` cho phép chạy kế hoạch theo nhiều giả định tỷ giá | File USD của TCKT có hẳn sheet "Tỷ lệ trượt giá VND" — đang làm tay. Kèm hai hàm mới `FX()` và `RATE()` trong Phụ lục A |
| D18 | **`IFileStore` + export bất đồng bộ qua queue** ngay từ Phase 1 | Volume cục bộ vỡ khi có instance thứ hai (đến ở Phase 2). Export đồng bộ chạy được ở Phase 1 nên dễ bị để nguyên, rồi timeout ở Phase 3 |
| **D36** | **Phân biệt hai loại hàm tự viết.** ① **Hàm ngữ nghĩa nền tảng** (`PRIOR`, `SAMEPERIOD`, `YTD`, `PLAN`/`ACTUAL`, `VAR`/`VARPCT`, `ROLLUP`, `FX`, `RATE`, `AGG`) — **bắt buộc**, là cam kết Phụ lục A, khai báo trong **một module registry duy nhất**, giá trị **giải quyết tại thời điểm load** từ fact/record store rồi tiêm vào workbook. ② **Hàm vá lỗ hổng engine** (viết lại một hàm Excel mà engine thiếu) — **cấm tuyệt đối**. Thiếu quá ngưỡng thì đổi engine, không vá | Quy tắc cũ ở CONVENTIONS §7 chỉ cấm "tự viết thêm hàm", mâu thuẫn với Phụ lục A. Phiên AI đọc quy tắc đó sẽ hoặc từ chối làm `AGG()`, hoặc lấy tiền lệ "dự án này vẫn viết hàm" để vá một `SUMIFS` thiếu. Cả hai đều sai. **Không bao giờ truy vấn DB bên trong vòng lặp đánh giá công thức** — vi phạm D16 và khiến engine không chạy được ở trình duyệt |
| **D37** | **Giai đoạn 1 hợp nhất theo trục `entity` duy nhất.** Phần phân rã theo **dự án và phòng ban của bản thân Tổng công ty** (sheet `1.CQ TCT`) **ngoài phạm vi Giai đoạn 1**. Dự án / phòng ban khi cần sẽ là **chiều trong dimension registry (D1)**, **không bao giờ là dòng trong bảng `entity`** | Sheet đơn vị thành viên thuần trục entity, 3 đơn vị thí điểm lấy từ đó → entity-only là đúng thực tế, không phải cắt bớt. Nhưng nhét dự án vào `entity` để nó roll-up được là lối tắt hấp dẫn và nó phá D2: `ownership_pct` và `hierarchy_version` vô nghĩa với một dự án. Điều kiện để không tự khoá đường: fact mang **toạ độ chiều mở** ngay từ commit đầu, để thêm `project` ở Giai đoạn 2 là **thêm dòng `dimension_member`, không phải migrate `fact_value`** |
| **D42** | **`AGG` là một HỌ hàm, phương thức tổng hợp nằm ở TÊN hàm** — `AGG` (tổng) · `AGGCOUNT` · `AGGAVG` · `AGGMIN` · `AGGMAX`, cùng một hình dạng tham số. **Giai đoạn 1 chỉ *build* `AGG`**, bốn cái kia đặc tả trước, implement khi có nhu cầu. Ngữ nghĩa: ① **rỗng ≠ không biết** — filter hợp lệ mà không bản ghi nào khớp → `0`; **mã chiều/thành viên không tồn tại → `#N/A`**; lời gọi thiếu trong dataset → `#N/A`. ② **Filter trỏ vào `dimension_member.code` của TIDE, không phải nhãn hiển thị.** ③ Scope ngầm theo entity + period của hồ sơ, override bằng `cell_binding` (D10), và **validator phải hiện scope hiệu lực lúc thiết kế**. ④ `AGG` chỉ tổng hợp, **không bao giờ tính toán** — biểu thức như `Giá trị × Xác suất` là **trường dẫn xuất cấu hình trên collection** (D12). Đặc tả đầy đủ: `packages/calc-engine/AGG-SPEC.md` | Thay `GETPIVOTDATA` mà Phụ lục A cam kết không hỗ trợ. **Vì sao phương thức ở tên hàm chứ không ở tham số:** cú pháp varargs cặp field/value không cho thêm tham số tuỳ chọn ở cuối, nên nhét phương thức vào tham số là khoá cứng vĩnh viễn ở một phương thức, buộc Giai đoạn 2 đẻ ra hàm thứ hai hình dạng khác cho cùng một việc — đúng thứ trôi dạt kiến trúc dự án này tồn tại để chặn. Đặt ở tên thì mở rộng thuần cộng thêm. Và đó cũng là mô hình tư duy sẵn có: Excel tách theo tên (`SUMIFS`/`COUNTIFS`/`AVERAGEIFS`), Phụ lục A đã cam kết cả họ đó. **Vì sao `#N/A` chứ không `0`:** file gốc có 411 công thức `#REF!` bị `IFERROR` bọc nên hiện ô trắng, không ai biết chúng tồn tại — filter gõ sai mà trả 0 âm thầm chính là thất bại đó khoác áo khác, và **số 0 nguy hiểm hơn báo lỗi vì nó trông như câu trả lời**. **Vì sao mã chứ không nhãn:** 23 lời gọi thật lọc bằng nhãn tự do, một tên trường là `"Dự án "` có khoảng trắng thừa — trong Excel đó là filter khác và cho ra 0 âm thầm. *Lưu ý: kết quả trên tập rỗng thuộc từng thành viên, không thuộc cả họ — trung bình của tập rỗng là `#N/A`, không phải `0`* |
| **D41** | **`TODAY` đọc từ evaluation context tiêm lúc load, KHÔNG đọc đồng hồ hệ thống.** Context ghim tại thời điểm nộp và lưu trong `derivation_snapshot` (D7). **`QUARTER` là hàm nền tảng**, không phải hàm Excel — Excel không có hàm này; nó là ngữ nghĩa kỳ, giải quyết trên cây `period` (D15) | `TODAY` là hàm volatile: giá trị phụ thuộc **lúc nào** và **ở đâu** evaluate. Người dùng nhập lúc 23:50 ngày 30, bấm Nộp lúc 00:05 ngày 1 → server tính ra số khác số họ vừa nhìn, và **số đi vào phê duyệt là số chưa ai từng thấy**. Vi phạm R5 và phá yêu cầu Node ≡ browser trùng khít từng bit. Ghim context còn cho phép tính lại hồ sơ đã ký hai năm sau vẫn ra đúng số đã ký. `QUARTER`: Phụ lục A xếp nhầm vào nhóm ngày tháng; coi nó là "hàm Excel còn thiếu" rồi tự viết chính là nửa bị cấm của D36 |
| **D40** | *(sửa 08/2026 cùng D42)* **Đối số của hàm nền tảng phải có giá trị BIẾT ĐƯỢC LÚC LOAD** — literal, hoặc **tham chiếu tới ô tĩnh** (ô nhập literal, hoặc ô do binding điền). **Không được trỏ tới ô chứa công thức.** Kèm điều kiện bắt buộc: **template validator báo lỗi ngay lúc thiết kế**, bằng tiếng Việt, chỉ đúng ô và gợi ý cách viết lại — không để lỗi hiện lúc nộp. Ví dụ: `PRIOR("CASH_OPENING",1)` hợp lệ · `AGG(...,"project",$A5)` với `A5` là ô nhãn tĩnh **hợp lệ** · `PRIOR(A1,1)` với `A1` có công thức **bị từ chối** | Hệ quả trực tiếp của D36. Resolver phải biết cần lấy gì **trước khi** evaluate; nếu đối số phụ thuộc một ô do công thức khác tính ra thì không thể biết cho tới lúc evaluation đã chạy — đúng cái truy vấn giữa vòng lặp mà D36 cấm, và workbook sẽ **không chạy được ở trình duyệt**. *Vì sao nới ra ô tĩnh (08/2026):* bảo đảm gốc vẫn nguyên vì resolver đọc được input tĩnh lúc load, nhưng cho phép filter neo vào ô của chính dòng đó — nhờ vậy **lỗi dòng 61/62 không viết ra được nữa** (hai công thức giống hệt nhau, cùng lọc `CHW2204`, trên hai dòng nhãn hai dự án khác nhau). Đánh đổi vẫn còn: ràng buộc này chạm tiêu chí M5 *"Ban chủ quản tự thiết kế biểu mẫu không cần hỗ trợ"*, nên chất lượng thông báo lỗi là một phần của quyết định |
| **D39** | **Truy cập DB bằng Kysely (MIT) — typed SQL builder, KHÔNG ORM.** Cấm Prisma / TypeORM / Sequelize. Migration là **file `.sql` viết tay**, đánh số, mỗi file có phần `-- up` và `-- down`; **không sinh từ schema** | ED đã chốt "migration SQL tường minh, đọc được, review được, rollback được" — workflow của Prisma đi ngược: schema là nguồn, SQL là sản phẩm phái sinh. Với dữ liệu tài chính thật và lớp dữ liệu phải review từng dòng, ta cần điều ngược lại. Kysely cho type-safety mà không giấu SQL đi. **Rủi ro thực tế: agent viết NestJS sẽ tự động với lấy Prisma** — vì vậy lệnh cấm phải nằm trong AGENTS.md chứ không chỉ ở đây |
| **D38** | **Hệ số kế thừa chưa xác định vào hệ thống dưới dạng thành phần điều chỉnh HIỂN THỊ ĐƯỢC (D5), không bao giờ là hằng số trong công thức hay trong code.** Kèm `source` = kế thừa từ file cũ, lý do = "chưa xác định", chưa có người duyệt | Áp dụng ngay cho `*0.6` (Mục 3.9.4). Về số học chỉ là 3 ô / 1.474 — nhưng nếu đó là tỷ lệ sở hữu thì nó **phụ thuộc kỳ**, và hằng số làm mọi lần trình bày lại số liệu lịch sử sai âm thầm. Chi phí bằng 0 vì cơ chế thành phần D5 dù sao cũng phải có. Đổi lại: ẩn số **hiện lên màn hình ở demo M1**, và Ban TCKT trả lời trong mười giây — thay vì ta phải đoán ngữ nghĩa tài chính |

| **D43** | *(duyệt 08/2026, Gate 2)* **Toạ độ chiều mở trên fact là một BỘ ĐÃ NỘI SUY HOÁ**: `fact_value.dim_tuple_id` → `dim_tuple` (+ `dim_tuple_member` có **khoá ngoại thật** tới `dimension_member`). **Không dùng `JSONB`, không dùng cột FK cố định cho từng chiều.** Giai đoạn 1 mọi fact trỏ vào **bộ rỗng** (`arity = 0`) | Hiện thực hoá D37. **Lập luận quyết định là DANH TÍNH, không phải tính toàn vẹn:** append-only nghĩa là dòng mới thay dòng cũ *tại cùng toạ độ*, nên toạ độ phải so sánh và đánh chỉ mục được — một số nguyên làm được, một `JSONB` làm rất tệ. Tính toàn vẹn là lợi ích thứ hai nhưng không nhỏ: mã chiều gõ sai vào thẳng fact store mà không ai thấy chính là lớp lỗi "số 0 âm thầm" mà D42 vừa được thiết kế để chặn — chặn ở tầng truy cập dữ liệu là *lời hứa*, khoá ngoại là *biện pháp*. Lợi ích thứ ba: Giai đoạn 1 dùng bộ rỗng nên **cơ chế chạy thật từ commit đầu tiên**, không nằm chờ tới Giai đoạn 2 — một đường đi chưa ai đi qua là một đường đi chưa tồn tại. Cái giá: mỗi truy vấn lọc theo chiều thêm một join, và `dim_tuple.signature` cần hàm sinh tất định (cặp `dimension_id:member_id` đã sắp xếp) kèm unique index, nếu không sẽ có hai bộ trùng nội dung khác id |
| **D44** | *(duyệt 08/2026, Gate 2)* **Số dư tiền đầu kỳ là FACT ở grain `DAY`** — chỉ tiêu `CASH_OPENING`, `agg_method = LAST`, nạp qua `ingest_batch` (D35), biểu mẫu tháng đọc qua `cell_binding.period_offset`. **Không phải collection.** Kèm bất đối xứng bắt buộc ghi lại: `period` **có** `parent_period_id`, `entity` **không** có `parent_id` | Record store dành cho bản ghi nghiệp vụ nhiều thuộc tính mà `AGG` tổng hợp; số dư đầu kỳ là *một con số của một chỉ tiêu tại một thời điểm* — đúng định nghĩa fact, và phải được kiểm toán, ghim phiên bản, tính lại được y hệt mọi con số khác. Khối lượng 365+12+4+1 ≈ 382 dòng/năm/tenant, không đáng bàn. Đây cũng là chỗ D3 trả tiền: cộng dồn số dư qua các ngày là **sai**, `LAST` mới đúng, và thiếu trường đó thì cái sai không kêu. **Vì sao phải viết bất đối xứng ra:** hai bảng cây trông giống hệt nhau nhưng khác bản chất — cây tổ chức đổi theo thời gian nên phải có version (D2), một ngày thì vĩnh viễn thuộc về tháng đó. Không ghi lại thì sớm muộn có phiên AI "làm cho nhất quán" và phá D2 |
| **D45** | *(duyệt 08/2026, Gate 2 — sửa D4)* **`fact_value` CHỈ INSERT.** Bỏ cột `valid_to`; dòng còn hiệu lực là dòng mới nhất của mỗi `(toạ độ, source_type, component_key)`, suy ra trong view `fact_current` bằng `DISTINCT ON`. Kèm **`REVOKE UPDATE, DELETE ON fact_value`** khỏi app role ngay trong migration | D4 và luật số 1 của `AGENTS.md` nói *append-only với `valid_from`/`valid_to`* đồng thời nói *không bao giờ UPDATE* — nhưng **đóng `valid_to` của dòng cũ chính là một UPDATE**. Hai câu không thể cùng đúng theo nghĩa đen, và luật số 1 vì vậy đang là câu chữ chứ chưa phải biện pháp. Bỏ `valid_to` giải quyết mâu thuẫn theo hướng *chặt hơn*, và đưa luật số 1 vào bảng **Machine-enforced** đúng cách D13 đã làm với `audit_log`: không agent nào vi phạm được nữa, kể cả agent không đọc file luật. Cái giá: đọc giá trị hiện hành tốn một `DISTINCT ON` + một chỉ mục phủ thay vì `WHERE valid_to IS NULL` — chấp nhận được vì đường đọc nóng lúc duyệt là snapshot `ROLLUP` đã đóng băng (D6), nên chi phí không rơi vào chỗ đông người. **Hệ quả kèm theo:** danh tính một thành phần là `(toạ độ, source_type, component_key)`; sửa một thành phần = chèn dòng mới cùng `component_key`; nhiều điều chỉnh cùng tồn tại vì mỗi cái mang `component_key` riêng. Không có quy tắc này thì D4 và D5 đánh nhau ngay dòng dữ liệu đầu tiên |

| **D46** | *(duyệt 08/2026, Gate 2)* **Máy trạng thái `submission`.** ① **Hai loại, một máy**: `kind = UNIT` (biểu mẫu người nhập) và `kind = CONSOLIDATED` (số hợp nhất). **Hợp nhất là một đối tượng ĐƯỢC DUYỆT RIÊNG, không phải khung nhìn.** Công ty mẹ nộp hồ sơ `UNIT` như mọi đơn vị, đồng thời sở hữu hồ sơ `CONSOLIDATED`. ② **Giám đốc đơn vị nào duyệt hồ sơ đơn vị đó**, uỷ quyền ghi ở `approval.on_behalf_of`. **TCT không bao giờ sửa số của đơn vị** — số sai thì trả về, đơn vị nộp phiên bản sau. ③ `RETURNED` **quay lại chính dòng cũ**, giữ nguyên bản nháp, **không tăng `version_no`**. ④ Sửa hồ sơ **đã duyệt** thì tạo dòng mới `version_no + 1`, nối bằng `supersedes_id`, và **người dùng nhìn thấy như một phiên bản**. ⑤ `consolidation_input` ghi đúng phiên bản nào của từng đơn vị đã đi vào báo cáo hợp nhất đã ký. ⑥ `CONSOLIDATED` bắt buộc mang `hv_id`. ⑦ Bảng chuyển trạng thái nằm ở `packages/shared`, không phải bảng dữ liệu | ③ và ④ cùng nhau định nghĩa **khi nào `version_no` chạy**: một phiên bản là **hiện vật đã ký**, nên trả lại một bản nháp chưa duyệt thì không sinh phiên bản. Không viết rõ điều này thì mỗi phiên AI chọn một cách và lịch sử phiên bản thành vô nghĩa. ⑤ là câu trả lời kỹ thuật cho D6: đơn vị con nộp lại sau khi báo cáo nhóm đã ký thì báo cáo vẫn trỏ vào phiên bản cũ, và chênh lệch **hiện ra** thay vì bị hấp thụ âm thầm. ⑥ vì chạy lại hợp nhất đã ký sau khi tái cơ cấu mà không ghim cây tổ chức sẽ ra số khác (D2). ⑦ vì đây là **hợp đồng**, không phải cấu hình — D12 nói về cấu trúc bản ghi, không nói về việc có những nút bấm nào. **Một khiếm khuyết thiết kế bị test bắt:** ban đầu em dùng `superseded_by_id` làm con trỏ ngược, và chỉ mục "một phiên bản sống" khoá chết — v2 bị từ chối cho tới khi v1 được đánh dấu, mà v1 không đánh dấu được cho tới khi v2 tồn tại. Chuyển sang cờ `is_current`: xoá cờ dòng cũ rồi chèn dòng mới, hai câu lệnh trong một giao dịch, không vòng tròn. ② là **uỷ quyền, không phải ràng buộc** — tầng API phải đối chiếu đơn vị của người thao tác với `submission.entity_id`, và đây là ứng viên số một cho chính sách RLS đầu tiên khi D11 thôi hoãn |

| **D47** | *(duyệt 08/2026)* **Univer được phép xuất hiện ở ĐÚNG HAI package có tên**: `packages/calc-engine` (engine headless, qua `ICalcEngine`) và `packages/grid` (bề mặt UI, qua `@tide/grid`). `apps/web` **không bao giờ** import `@univerjs/*`. Nới luật số 7 từ một package thành hai, và eslint biết cả hai | Màn lưới cần `@univerjs/sheets-ui` — đó là React, không phải engine headless, nên nhét vào `calc-engine` là đặt React vào chính cái package tồn tại để không phụ thuộc trình duyệt. Còn cho `apps/web` import thẳng thì rẻ hôm nay và **làm luật số 7 thành vô nghĩa**: import lan khắp cây component, và đổi engine biến từ "sửa một tập file biết trước" thành "viết lại SPA". Hai package có tên giữ nguyên tinh thần: **ranh giới vẫn đếm được**. Cái giá: thêm một package top-level, và `packages/grid` phải phơi ra prop API hình dạng TIDE chứ không phải hình dạng Univer — nếu nó chỉ bọc mỏng thì luật này không mua được gì |
| **D48** | *(duyệt 08/2026)* **Playwright (Apache-2.0) làm devDependency** cho Vitest browser mode, phục vụ hạng mục bit-parity Node ≡ browser của Gate 1. Chỉ dev, không bao giờ vào image sản phẩm; CI phải cài trình duyệt | Không có bản chạy trong trình duyệt thật thì câu *"cùng một workbook cho ra cùng con số ở máy chủ và trên màn hình"* là **chưa kiểm chứng** — mà đó chính là điều làm R5 đáng tin. Ba hạng mục còn lại của Gate 1 là **đo đạc của calc-engine, không phải việc UI** (đính chính một ghi chú trước đó của Claude); chúng thành một round ngắn riêng |
| **D49** 🟡 | *(duyệt 08/2026, Gate 1)* **Văn bản được chuẩn hoá NFC tại biên engine**, trong `normalizeCellValue`. Áp cho giá trị ô, chuỗi công thức, và kết quả hàm nền tảng — một chỗ duy nhất, không rải rác | Tiếng Việt vào hệ thống ở dạng tổ hợp hay phân rã tuỳ bàn phím, nguồn dán và hệ điều hành: `ệ` có thể là **một** code point hoặc **ba**. Không chuẩn hoá thì `LEN/LEFT/RIGHT/MID` trả lời khác nhau cho hai chuỗi **trông y hệt trên màn hình**, và server có thể bất đồng với trình duyệt về một con số người dùng đã duyệt — phá đúng thứ R5 bảo vệ. **Cái giá là cố ý lệch Excel**: Excel đếm `ệ` dạng NFD là 3 ký tự, TIDE đếm 1. Chấp nhận, vì tính tất định giữa hai runtime **của chính ta** đáng giá hơn việc khớp Excel trên một dạng nhập mà bản thân Excel hiếm khi nhận. Fixture Gate 1 không đổi giá trị nào |
| **D50** 🟠 | *(duyệt 08/2026)* **`cell_binding` mang `component_key`** — một ô ràng buộc **đúng một thành phần** của một chỉ tiêu. Chỉ tiêu `DERIVED_PLUS_ADJUSTMENT` vì vậy chiếm **hai ô có ràng buộc** trong biểu mẫu (thành phần nhập, thành phần điều chỉnh), cộng một ô tổng do công thức tính | Danh tính một thành phần đã là `(toạ độ, source_type, component_key)` từ D45, nhưng tầng ràng buộc **không có cách nào nói ô này ghi vào thành phần nào** — nên D5 và D38 không thực thi được. Không có cột này chỉ còn hai lối, cả hai đều quay về Excel: **cho sửa cả ô** (người dùng gõ đè lên số hệ thống mang sang, phần máy tính và phần người sửa lẫn vào nhau) hoặc **khoá cả ô** (không nhập được điều chỉnh, đơn vị phải đi đường vòng). **Giá trị nghiệp vụ thật:** người duyệt thấy khoản điều chỉnh **và lý do của nó ngay trên màn hình**, thay vì phải mở công thức — đó là lỗ hổng lớn nhất của bản Excel hiện tại trong một hệ thống có chữ ký. Cái giá: biểu mẫu dài thêm vài dòng, và người soạn template phải bố trí hai ô — validator báo tại lúc soạn, không đợi tới lúc nộp. **Làm bây giờ là một cột; làm sau là migrate `cell_binding`, phát hành lại toàn bộ template, và diễn giải lại những fact đã ghi không biết thuộc thành phần nào** |
| **D51** 🟠 | *(duyệt 08/2026)* **Số liệu tính (`DERIVED`) được GHI vào `fact_value` lúc duyệt**, không phải tính lại mỗi lần hỏi. Kèm **nghĩa vụ giao diện**: khi số đã duyệt khác số tính lại hôm nay, màn hình phải **hiện cả hai kèm giải thích**, không được giấu cái nào | R6 nói dữ liệu đã duyệt là bất biến — mà một con số tính lại theo yêu cầu chỉ bất biến bằng đúng phiên bản engine, template và dữ liệu tham chiếu quanh nó. Ghi lại thì con số đã duyệt là **fact**, không phải bản tái dựng, và báo cáo/hợp nhất/xuất file chạy bằng SQL thuần trên `fact_cell` thay vì kéo calc engine vào đường đi — đúng thứ `ICalcEngine` tồn tại để giữ ngoài sản phẩm. **Bậc độ lớn, suy từ số đo thật (221 ms/workbook cỡ thí điểm):** một báo cáo hợp nhất 18 đơn vị × 12 tháng ≈ **216 lần tính ≈ 48 giây** chỉ để mở một báo cáo, trong khi phương án ghi lại là một phép cộng SQL. Kỳ quyết toán là lúc đông người nhất. **Cái giá, và nó có thật:** hệ thống sẽ có lúc giữ hai câu trả lời cho một con số; điều đó **không phải lỗi, đó là dấu vết kiểm toán**, nhưng nó tạo ra một màn hình phải thiết kế. Chúng không thể bị *sửa* thành lệch nhau — luật số 1 khiến `fact_value` chỉ INSERT, nên một lần tính lại bất đồng là một dòng mới có lý do, không phải một lần ghi đè âm thầm. **Bất đối xứng khi đảo ngược, và đây là lý do chính:** ghi rồi bỏ thì dễ, dữ liệu cũ vẫn trả lời được; không ghi rồi muốn ghi thì **không hồi tố được** — mọi hồ sơ đã duyệt trước đó vĩnh viễn không có số đã ký, và ta mất đúng giai đoạn thí điểm |

| **D52** 🟡 | *(duyệt 08/2026)* **Lý do của khoản điều chỉnh có hai nguồn, và chỉ một là của người dùng.** ① `cell_binding.adjustment_reason` — câu giải thích **mặc định của template**, TEXT chứ không phải i18n key (xem cột lý do). ② `submission_cell_value.reason` — **lời của chính đơn vị**, cho hồ sơ và kỳ đó. ③ Luật ràng buộc: **lý do phải thuộc về con số nó giải thích** — đơn vị **đổi giá trị điều chỉnh thì bắt buộc tự viết lý do**, vì mặc định của template được viết cho một con số khác. ④ **Chặn tại lúc gõ**, không phải lúc duyệt: đổi số mà chưa viết lý do thì **không nộp được**. ⑤ Ô ghi chú nằm **ngay trong lưới, cạnh ô số** | Trước D52, bảng nháp chỉ chứa một con số, nên lúc duyệt hệ thống buộc phải dùng lại lý do của fact điều chỉnh trước đó — đổi số thì lời giải thích ở nguyên, tạo ra **một khoản điều chỉnh đã ký mang lời biện minh về một con số khác**. Commit đã từ chối ca đó (`ADJUSTMENT_REASON_STALE`), biến khoảng trống thành **giới hạn vận hành thật: đơn vị không sửa được điều chỉnh rồi được duyệt** — và họ sẽ không gọi điện hỏi, họ sẽ **nhét phần chênh sang dòng khác cho khớp tổng**, tức đúng hành vi Excel ta đang thay, nhưng *trông như đã tuân thủ*. **Vì sao không chọn phương án chỉ có mặc định template:** nó thoả mãn ràng buộc database và **phá đúng thứ ràng buộc đó bảo vệ** — công ty mẹ hợp nhất 18 đơn vị mà thấy 18 câu y hệt nhau thì không biết khoản nào đáng chất vấn, và sang tuần thứ hai họ ngừng đọc cột đó; một lời giải thích trang trí **tệ hơn không có**, vì nó trông giống câu trả lời. **Vì sao TEXT chứ không phải i18n key** (khác `template_issue.message_key`): message key dành cho **lời của chúng ta** (D29); đây là câu do **người soạn template viết**, cùng loại nội dung với `indicator.name` — đặt sau một key nghĩa là phòng tài chính không viết được nó. **Giới hạn đã biết:** database **không** kiểm được rằng `submission_cell_value.reason` chỉ đặt trên ô có ràng buộc điều chỉnh — bảng đó định địa chỉ theo sheet/ô và không biết gì về binding. Luật nằm ở tầng API, và migration nói rõ điều đó thay vì ngụ ý một guard không tồn tại. Ma sát tạo ra là **cố ý**: Excel cho đổi số trong im lặng, đó là khiếm khuyết chứ không phải tính năng |

| **D53** 🟡 | *(duyệt 08/2026 — sửa D44)* **Số dư đầu kỳ roll-up theo `FIRST`, không phải `LAST`.** Thêm `FIRST` vào enum `indicator.agg_method` (migration `0013`) và đổi `CASH_OPENING` sang `FIRST`. Kèm bắt buộc: **seed phải có hai số dư ngày, khác ngày và khác giá trị**, và test khẳng định điều đó | D44 lập luận từ *"không được cộng dồn số dư"* thẳng sang `LAST` — **bước đó không suy ra được**. Số dư **đầu kỳ** tháng 1 là số dư ngày **01/01**, tức ngày con **đầu tiên**. `LAST` trên cả tháng trả về số dư đầu ngày 31/01, xấp xỉ số dư **cuối kỳ** tháng 1: **sai nguyên một kỳ, theo hướng không ai kiểm**. Đây đúng là thất bại mà D3 sinh ra để chặn, đi thẳng vào cửa trước: cột thì bắt buộc, nhưng **giá trị trong cột lại sai**. **Vì sao seed phải đổi:** với một dòng số dư ngày duy nhất, `FIRST` và `LAST` cho cùng kết quả — không test nào phân biệt được, và bản demo **không thể** phơi ra cái sai. Một fixture không phân biệt nổi đáp án đúng với đáp án sai thì không phải fixture. **Phát hiện ở round 12**, khi biểu mẫu tháng đầu tiên cố đọc một fact grain `DAY` và **không có roll-up thời gian nào để đọc nó** — roll-up đó vẫn chưa tồn tại, là round riêng, và là danger zone `/AGENTS.md` gọi tên. **Rollback có chủ ý gây hại:** `-- down` của `0013` đưa về `LAST`, tức **tái lập một khiếm khuyết đã biết** chứ không phải khôi phục trạng thái trung tính; migration nói thẳng điều đó |
| **D54** 🟡 | *(duyệt 08/2026 — làm rõ R3, sửa luật trong `apps/web/AGENTS.md`)* **Cấu hình của SPA đến lúc chạy, từ chính origin của nó — không nướng vào lúc build.** Container web ghi ra một JSON nhỏ từ biến môi trường; SPA đọc nó trước khi khởi động. `VITE_API_BASE_URL` chuyển sang cùng cơ chế. R3 vẫn nguyên vẹn và **không** được nới | `apps/web/AGENTS.md` viết *"No runtime config fetch on boot — the image must be self-contained (R3)"*, nhưng R3 nguyên văn cấm **package install lúc chạy, font/CDN fetch, và call ra ngoài lúc boot**. Một file do **chính container ghi** và đọc từ **origin của chính nó** thì không có gì rời khỏi pod — nó vẫn tự chứa. Luật package đã khái quát R3 **xa hơn phạm vi R3**, và đó là drift dạng khó thấy nhất: một luật đúng bị chép lại rộng hơn bản gốc. **Cái giá của phương án cũ:** issuer Keycloak khác nhau theo môi trường, nên nướng lúc build nghĩa là **mỗi môi trường một image** — không promote được artifact từ staging lên production, tức **thứ đã test không phải thứ đem ship**, đánh thẳng vào R1 (một chart, một artifact, on-premise Kubernetes). **Vì sao không proxy Keycloak qua origin của web** (phương án bỏ hẳn config): nó xoá được nhu cầu cấu hình, nhưng `iss` trong token phải khớp thứ trình duyệt đã dùng trong khi API kiểm `iss` — đây là cái bẫy reverse-proxy kinh điển của Keycloak, và không nên đi tìm nó bên trong một round về đăng nhập. **Giới hạn đã biết:** một fetch cùng origin trước lần vẽ đầu tiên; đổi lại là một image chạy được ở mọi môi trường. **Phát hiện ở round 20**, khi dev dừng lại vì brief mâu thuẫn với luật package thay vì lặng lẽ chọn một bên — `AGENTS.md` của package thắng brief, và dừng lại là hành vi đúng |
| **D55** 🟢 | *(duyệt 06/08/2026 — chính sách licence)* **`BlueOak-1.0.0` vào allowlist**, và checker đọc **biểu thức SPDX** chứ không so khớp chuỗi nguyên văn: phép tuyển cần **một** hạng tử hợp lệ, phép hội cần **mọi** hạng tử, thứ không parse chắc chắn được thì từ chối. Kèm hệ quả chọn thư viện: **SDK `minio`** cho object storage, không phải `@aws-sdk/client-s3` | Blue Oak 1.0.0 được OSI công nhận, permissive, và **có điều khoản cấp phép sáng chế tường minh** — thứ MIT không có. Xét trên văn bản giấy phép thì nó thân thiện với ta hơn MIT, nên nó thuộc về allowlist bất kể gói nào mang nó tới. **Vì sao phải nói rõ trình tự:** nó xuất hiện qua `sax` ← `xml2js` ← SDK `minio`, tức là đúng hình dạng của việc *nới luật để gỡ build đỏ* mà `AGENTS.md` cấm. Nên quyết định này được tách ra và duyệt **riêng**, trước round dùng tới nó — số đo là **lý do đi tìm**, văn bản giấy phép là **lý do chấp nhận**. Số đo: `@aws-sdk/client-s3` 26 gói / **194 MB**, `minio` 34 gói / **43 MB**; ảnh phải copy sang DC on-premise nên 150 MB là chi phí thật, lặp lại mỗi bản phát hành. Thêm một điểm nghiêng về `minio`: aws-sdk khi thiếu credential sẽ **tự dò chuỗi provider mặc định tới `169.254.169.254`** — on-prem là treo, và là một cuộc gọi rời khỏi pod, đúng thứ R3 cấm. **Vì sao sửa checker cùng lúc:** nó so khớp chuỗi, nên `(MIT OR CC0-1.0)` bị báo vi phạm dù ta được chọn MIT — và cái đỏ giả đó **đã gây ra một quyết định kỹ thuật sai**: round 21 pin `pg-boss` lùi 5 major để né. Guard sai làm hỏng quyết định chứ không chỉ làm phiền. Fixture 13 ca, đã xem đỏ cả hai chiều: bắt nó nhận `(MIT AND GPL-3.0-only)`, rồi bắt nó lại từ chối `(MIT OR CC0-1.0)` |
| **D56** 🟢 | *(duyệt 07/08/2026)* **Hàng đợi không giữ hệ thống ghi nhận; schema `pgboss` là thứ vứt đi được.** Sự thật về một lần xuất file nằm ở `export_request`; một dòng pg-boss chỉ là **phiếu việc**. Nâng cấp pg-boss vì thế được phép **xoá và tạo lại schema**, không bao giờ tự viết migration cho nó. Kèm nghĩa vụ bắt buộc: lúc khởi động phải **đối soát** — không `export_request` nào được nằm `QUEUED`/`RUNNING` mà không có job nào đứng sau | pg-boss 7 tạo schema **20**; pg-boss 12 chỉ migrate từ **25** trở lên. Và chuỗi nâng cấp **đứt thật**, không phải bất tiện: bản 9 dừng đúng ở 20, bản 10.0.0 **không có migration nào**, 10.1+ bắt đầu từ 21, 11 và 12 bắt đầu từ 25. Không bản phát hành nào đưa 20 lên 21, nên chính lời khuyên trong thông báo lỗi (*"dùng bản cũ hơn trước"*) không thực hiện được. **Vì sao không tự viết cầu 20→25:** đó là giả mạo chuỗi schema của dự án khác và đóng dấu một số hiệu ta không tạo ra — chính comment trong mã nguồn pg-boss cảnh báo đúng thất bại đó, *"một lần 'thành công' đóng dấu phiên bản mới nhất lên một schema chưa hoàn chỉnh"*. Cùng tinh thần với luật đã có: không tự viết parser công thức, không tự vá lỗ engine (D36). **Vì sao xoá là rẻ với TIDE mà không rẻ với người khác:** ta chỉ có một job type, và nó **sinh lại được** — mất phiếu việc thì người dùng bấm xuất lại. Hệ nào đặt trạng thái nghiệp vụ vào job payload sẽ không có lựa chọn này; ta không đặt, và đây là chỗ trả tiền. Cộng thêm: đang **trước pilot**, chưa có schema `pgboss` nào ở production, nên việc này sẽ không bao giờ rẻ hơn. **Phần đối soát mới là giá trị lâu dài:** lỗ hổng nó vá **không phải do nâng cấp** — pod chết giữa chừng hôm nay để lại đúng trạng thái đó và không có gì dọn. Một dòng `QUEUED` không ai làm là một lời nói dối trong bảng của chính ta, và nó chỉ lộ ra vì việc nâng cấp buộc phải hỏi *chuyện gì xảy ra với các job đang chạy* |
| **D57** 🟢 | *(duyệt 07/08/2026 — chính sách licence)* **`OFL-1.1` vào allowlist.** Nó điều chỉnh **tệp font ta phát hành lại**, không điều chỉnh tài liệu render bằng font đó: một PDF in bằng font OFL **không** mang nghĩa vụ OFL nào. Kèm ghi nhận một khoảng trống: `licence-check` chỉ đọc `pnpm licenses list`, tức **chỉ thấy npm** — font thật đi kèm LibreOffice đến từ gói hệ điều hành và **hoàn toàn vô hình** với nó | Gần như mọi font mở đều là OFL (Inter, Noto, Liberation), nên cấm OFL là cấm chữ. Nghĩa vụ thực tế rất nhẹ và phải làm đúng: **giữ nguyên văn bản giấy phép cạnh font**, và **không đổi tên một Reserved Font Name**. Đây là quyết định riêng, xét trên văn bản giấy phép, không phải để gỡ một build đỏ — cùng khuôn với D55. **Phần đáng giá hơn là khoảng trống:** đây là lần thứ sáu *guard gọi tên một hình dạng, nội dung mang hình dạng khác*. Thêm OFL vào allowlist npm gần như **chỉ có tính trang trí** cho D20, vì thứ ta thực sự phát hành lại là gói `.deb` bên trong ảnh container, và không có guard nào nhìn vào đó. D20 là thứ đầu tiên đặt licence surface thật vào tầng hệ điều hành, nên **ảnh chuyển đổi phải mang bản kiểm kê giấy phép của chính nó**, sinh ra lúc build và kiểm được, chứ không phải một lời hứa trong tài liệu |
| **D58** 🟡 | *(duyệt 07/08/2026 — sửa D20)* **PDF được vẽ trực tiếp bằng `pdf-lib`, không đi qua LibreOffice.** Và bố cục là **dữ liệu, không phải code**: các dòng đến từ `cell_binding` y như biểu mẫu, không có nhãn nào hardcode. Font tiếng Việt được **nhúng và subset** | D20 chọn LibreOffice để **thừa hưởng layout miễn phí** — spike round 25 cho thấy **không có layout nào để thừa hưởng**: workbook ta sinh ra không có độ rộng cột, không print area, không page setup. Muốn PDF đẹp qua converter thì phải xây phần trình bày vào một định dạng ta không kiểm soát *trước*, rồi ship ảnh **207,2 MB với 450 phát hiện Trivy** để render nó; bản vẽ trực tiếp là **96,5 MB**. **Một đính chính phải ghi lại, vì nó suýt thành lý do sai trong hồ sơ:** bản demo LibreOffice hiện `###` và cắt nhãn, và điều đó **không phải lỗi LibreOffice** — `libreoffice-probe.pdf` render đầy đủ mọi dấu tiếng Việt khi có đủ chỗ. `###` là lỗi workbook của ta, và nó **đang sống trong bản xlsx đã giao ở round 21**. **Vì sao bố cục phải là dữ liệu:** Phạm vi GĐ1 dòng 213 hứa *"Thêm biểu mẫu … PTSC tự cấu hình. Không phát sinh chi phí"*. Hardcode bố cục PDF bằng TypeScript sẽ biến mỗi lần Ban TCKT sửa mẫu thành một round dev — tức phá một cam kết đã ký, và **dựng lại đúng vấn đề Excel mà TIDE sinh ra để thay thế**, chỉ ở một chỗ mới. **Ranh giới cần giữ:** PDF bằng chứng phê duyệt (*hồ sơ này đã duyệt cái gì* — một hồ sơ, một kỳ) **không phải** báo cáo theo mẫu Ban TCKT (*tình hình dòng tiền ra sao* — nhiều đơn vị, nhiều kỳ, hợp cộng). Cái sau thuộc workstream Báo cáo và **chưa có đặc tả**; không xây theo phỏng đoán |
| **D59** 🟢 | *(duyệt 07/08/2026 — chính sách licence)* **`Zlib` vào allowlist.** Kèm hệ quả: `@pdf-lib/fontkit` được duyệt — nó không phải lựa chọn mới mà là **nửa còn lại của `pdf-lib`** (D58), vì pdf-lib chỉ có 14 font chuẩn dựng sẵn, không font nào có tiếng Việt, và nhúng TTF riêng bắt buộc `registerFontkit` | Giấy phép zlib được OSI công nhận, permissive, ngắn, đúng ba nghĩa vụ: không xuyên tạc nguồn gốc, đánh dấu bản đã sửa, không gỡ thông báo. Tương thích hoàn toàn. **Nó tới qua `pako`, khai `(MIT AND Zlib)` — một phép hội** — và bộ parser SPDX của D55 **từ chối đúng**: hội thì mọi hạng tử phải hợp lệ, không được lấy MIT rồi lờ phần còn lại. Ca này chính là fixture `(MIT AND GPL-3.0-only)` viết ở D55, lần đầu xuất hiện trên một gói thật; guard làm đúng việc của nó và đó là lý do luật tồn tại. **Không có đường vòng:** `pako` đến từ fontkit để nén khi subset font, fontkit thì bắt buộc, nên bỏ Zlib đồng nghĩa bỏ tiếng Việt trong PDF. Vẫn duyệt **trên văn bản giấy phép**, tách riêng, trước round dùng tới — cùng khuôn D55 và D57, và vẫn không phải cách gỡ một build đỏ |
| **D60** 🟢 | *(duyệt 08/08/2026 — hợp đồng API)* **Tiền đi qua mọi biên hợp đồng bằng chuỗi thập phân nguyên tệ**, khớp đúng `fact_value.value_num NUMERIC(38,9)`. Luật cũ ở `packages/shared/AGENTS.md` — *"tiền là số nguyên đơn vị nhỏ nhất"* — **bị thay bởi quyết định này**. `moneySchema`/`amountMinor` bị xoá. `currency.minor_unit` **được giữ** nhưng đổi vai: nó là thuộc tính **hiển thị và làm tròn**, không bao giờ là đơn vị lưu trữ. Kèm một ranh giới phải nói thẳng: **engine tính bằng IEEE-754 double**, nên mọi con số đi qua nó chỉ chính xác tới độ chính xác double; fact `INPUT` nạp thẳng không đi qua engine nên giữ nguyên độ chính xác của cột | **Vì sao phải quyết ngay bây giờ:** hai nơi có thẩm quyền đang nói ngược nhau và **không có gì bắc cầu**. Cột là `NUMERIC(38,9)`, resolver trả về `'475000000.000000000'`; luật package thì bảo số nguyên đơn vị nhỏ nhất. Chưa ai phát hiện vì **mọi số trong seed đều là VND, mà VND có `minor_unit = 0`** — hai cách đọc cho ra cùng một con số, nên sự mơ hồ là tuyệt đối và vô hình. **Đơn vị nhỏ nhất thua ở đâu:** `minor_unit` có `CHECK BETWEEN 0 AND 6`, còn cột cho **9 chữ số thập phân** — một hợp đồng không diễn đạt nổi thứ kho lưu đang giữ là hợp đồng sai. Thêm nữa, viết bằng đơn vị nhỏ nhất buộc **mọi người ghi phải biết số mũ của đồng tiền tại thời điểm ghi**; đó chính là một phép quy đổi, và **D24 cấm lưu số đã quy đổi**. Một số nguyên đơn vị nhỏ nhất *là* một dạng đã quy đổi. **Vì sao chuỗi chứ không phải `number`:** `NUMERIC(38,9)` vượt khả năng biểu diễn của double, và mọi đường đọc hiện có **đã** trả về chuỗi — hệ thống đang chạy đã bỏ phiếu. **Cái giá, ghi ra thay vì giả vờ không có:** biên engine vẫn phải đổi sang double, nên fact `DERIVED` bị giới hạn bởi double **theo cấu tạo**; đó là hệ quả của việc chọn một engine bảng tính, không phải khuyết điểm mới. **Suýt mất gì:** round 0.2 đẻ ra hình dạng thứ ba — `value: z.number().int()` — rồi `String(value)` ghi thẳng vào `value_num`. Đọc theo luật package thì đó là đơn vị nhỏ nhất, tức một số dư USD bị lưu **sai gấp 100 lần**, im lặng, và **VND không bao giờ lộ ra**. Một hợp đồng có hai hình dạng thì không được tuân theo — nó đẻ ra hình thứ ba. **Vì sao rẻ đúng hôm nay:** `moneySchema`, `moneyValueSchema`, `indicatorValueSchema` **không có người dùng nào** trong repo, và `minor_unit` chỉ được seed ghi vào chứ không mã nào đọc. Hôm nay đây là một lần xoá; sau biểu mẫu đầu tiên có số thật thì nó là một migration cộng một cuộc đối soát |
| **D61** 🟢 | *(duyệt 08/08/2026 — lưu trữ)* **Workbook đã publish sống trong object store qua `IFileStore`, không nằm trên filesystem của pod.** Cùng MinIO/S3 mà export đã dùng, **không thêm dịch vụ nào**. ConfigMap chỉ-đọc bị bỏ khỏi chart; `WORKBOOK_DIRECTORY` chỉ còn là đường dẫn dev. Hệ quả bắt buộc: **delivery test phải chứng minh một publish *không kèm* `workbookFileId`** — tức đúng thao tác của một tác giả thật — chứ không phải một publish có file nạp sẵn | **Vì sao phải quyết trước trình thiết kế:** R1 phát hiện `binding.service.ts:533` chỉ ghi file khi request **không** kèm `workbookFileId`; fixture thì kèm, và delivery test nạp sẵn file vào ConfigMap trước khi cài chart. Nên nhánh ghi **chưa từng chạy trong cluster**, và **không thể chạy**: chart mount `/app/var/workbooks` `readOnly: true`, còn `WORKBOOK_DIRECTORY` không bao giờ được set nên mặc định `./var/workbooks` dưới `WORKDIR /app` trỏ đúng vào chỗ chỉ-đọc đó. Probe trên thư mục chỉ-đọc trả `EACCES`. Một chuyên viên Ban TCKT bấm lưu biểu mẫu mới sẽ nhận 5xx. Không có chỗ ghi thì trình thiết kế **không có gì để lưu**, nên đây là điều kiện mở của R7–R10 chứ không phải việc dọn dẹp sau. **Vì sao MinIO chứ không phải PVC:** đường `IFileStore` → MinIO đã tồn tại, đã chạy, và delivery test đã chứng minh nó tải file qua ingress cho export — chọn nó là **không thêm bề mặt vận hành nào**, còn PVC là một lớp storage class phải thương lượng với hạ tầng PTSC (O13) và một thứ nữa phải backup. **Vì sao không phải database:** workbook là **bố cục**, không phải dữ liệu (luật 'never treat workbook JSON as the source of truth'); nhét nó vào Postgres là mời người ta truy vấn nó. **Ranh giới giữ nguyên:** file đã publish vẫn **bất biến** — sửa biểu mẫu là phiên bản mới với id mới, đúng như `ensureWorkbookFile` đã ghi. **Bài học đi kèm, và nó là bài học về guard chứ không về storage:** delivery test là kiểm tra duy nhất từng bắt được lỗi thật, nên nó **không được phép nói to hơn thứ nó chứng minh**. Dòng log cũ đọc như 'soạn biểu mẫu qua HTTP chạy được trong cluster'; nó chỉ chứng minh phần database. Đây là lần thứ bảy *guard gọi tên một hình dạng, nội dung mang hình dạng khác* |
| **D62** 🟢 | *(duyệt 09/08/2026 — trả lời O29)* **Quyền thao tác trên một hồ sơ đến từ đơn vị, không từ `workflow_route.role_code`.** Một người được nộp/duyệt khi `app_user.entity_id` trùng `entity_id` của hồ sơ; `PARENT_APPROVER` **đọc** được cả tenant nhưng **không** thao tác được trên hồ sơ đơn vị khác. `workflow_route` chỉ còn cấp **`sla_hours`** (ra `due_at`, tính qua `working_calendar`) và **`is_final`**. Cột `role_code` **giữ nguyên trong schema nhưng không mã nào đọc**, cho tới khi có một chuỗi duyệt nhiều bước thật. Khi ngày đó tới, `workflow_route` cần phân biệt được `kind` — và đó là **migration + Ask first**, không phải một dòng code lén thêm vào | **Vì sao câu hỏi tồn tại:** round B1–B3 muốn khớp `role_code` của người thao tác với `role_code` của bước, và không làm được — `workflow_route` khoá theo `(tv_id, step_no)`, nên một route `UNIT_APPROVER` **không phân biệt nổi** hồ sơ đơn vị với hồ sơ hợp nhất của cùng một phiên bản biểu mẫu; thêm `step_no = 2` cho công ty mẹ thì bước đó áp luôn lên hồ sơ đơn vị. Agent dừng lại và viết ra mâu thuẫn — đúng quy trình. **Vì sao đơn vị là câu trả lời đúng, không phải giải pháp tạm:** D46 đã chốt từ Gate 2 rằng *mỗi đơn vị tự duyệt hồ sơ của mình, công ty mẹ là một đơn vị như mọi đơn vị khác, và số hợp nhất được duyệt **riêng***. Dưới mô hình đó **mỗi hồ sơ chỉ có đúng một bước duyệt** — của chính đơn vị nó. Chuỗi nhiều bước là thứ chưa ai yêu cầu; `step_no` tồn tại cho tương lai một đơn vị có chuỗi nội bộ. Vậy nên khớp `role_code` hôm nay không phải là tính năng còn thiếu, mà là **một ngữ nghĩa chưa có ai định nghĩa**. **Cái giá, nói thẳng:** một cột nằm không trong bảng là thứ dễ mục — nên nó được ghi ở đây, và bất kỳ vòng nào định đọc `role_code` phải quay lại quyết định này trước. **Cái này không quyết:** chuỗi duyệt thật của PTSC. Khi khách trả lời rằng đơn vị có người duyệt nội bộ trước khi lên công ty mẹ, quyết định này được mở lại kèm `kind` trên route |
| **D63** 🟢 | *(duyệt 11/08/2026 — phê chuẩn sau khi đã vào `main`)* **`@univerjs/engine-formula` và `@univerjs/sheets-formula`, ghim `0.25.1`, là phụ thuộc trực tiếp hợp lệ của `packages/grid`.** Chúng vào `main` qua `b6793ee` để hiển thị công thức gốc trong lưới — **không qua Ask first**, và brief của vòng đó cấm thẳng thêm phụ thuộc. Phê chuẩn vì ba lý do đo được: cùng Univer OSS Apache-2.0 đã ghim **đúng `0.25.1`** như chín gói còn lại, không phải Pro; nằm trong `packages/grid`, một trong **hai** gói luật #7 cho phép import Univer, nên ranh giới kiến trúc không bị đụng; và `licence-check` cùng `dep-check` đều xanh trên `3d922b2`. **Gỡ ra tốn hơn giữ:** bản demo đang dùng hiển thị công thức đó. **Cái này không phải tiền lệ:** phê chuẩn một phụ thuộc *sau khi* nó đã merge là ngoại lệ một lần cho một gói cùng họ, cùng phiên bản, cùng giấy phép với thứ đã có; với bất kỳ tên mới nào khác, trả lại vòng đó và hỏi trước | **Vì sao ghi thành quyết định chứ không bỏ qua:** một luật Ask-first bị phá mà không để lại dấu vết sẽ dạy năm con model rằng luật ấy không có răng. Agent đã **tự khai** trong handback — đó là hành vi đúng và không bị phạt. **Cái này không quyết:** việc `licence-check` vẫn không nhìn thấy bất cứ thứ gì cài bằng `apt` hay font copy vào image — khoảng trống đó vẫn mở |
| **D64** 🟢 | *(duyệt 18/08/2026 — chốt mâu thuẫn giữa sản phẩm và kịch bản bán)* **Hồ sơ bị trả lại sửa tại chỗ và giữ nguyên số phiên bản; phiên bản mới chỉ sinh khi mở lại một hồ sơ đã phê duyệt.** `RETURNED → SUBMITTED` là `SAME_VERSION` và `APPROVED → DRAFT` là `NEW_VERSION` duy nhất (`packages/shared/src/submission.ts:65,67`) — **mã giữ nguyên, câu bán được sửa lại cho khớp** (`PTSC-Kich-ban-minh-hoa-Uoc-tinh-dong-tien.md` Bước 8, trước đó bán "lưu thành phiên bản 2"). Vòng rà soát vẫn tra cứu được đầy đủ qua `submission_event`: ai trả lại, vì sao, ai nộp lại | **Vì sao chọn hướng này chứ không sửa mã:** số phiên bản phải trả lời đúng **một** câu hỏi — *bản nào đã được duyệt và ký*. Nếu mỗi lần trả lại cũng tăng số, con số ấy đo số lần sửa bản nháp, và đến lúc cần chỉ ra bản đã ký thì không còn phân biệt được. `ERD.md` đã lập luận sẵn cùng một logic cho `RETURNED`: nó là trạng thái để **nằm lại**, không phải một hành động đáp xuống `DRAFT`, vì "bị trả về" phải phân biệt được với "chưa từng bắt đầu". Phiên bản dành cho việc mở lại thứ **đã đóng băng** (D6, D7, R6) — đó mới là thứ không được sửa đè. **Cái này không quyết:** ký số (O12/O34 vẫn mở, và capability 8 vẫn PARTIAL vì lý do đó, không phải vì thiếu v2); và **lỗ replay token cũ qua vòng trả-lại thứ hai** — chính vì `SAME_VERSION` mà bộ khoá idempotency khớp lại, xem Mục 5c phòng hờ 5, vẫn là một quyết định riêng chưa làm |
| **D65** 🟢 | *(duyệt nguyên tắc 24/08/2026; founder chốt cách làm 25/08/2026)* **Ở pilot, hồ sơ công việc `CONSOLIDATED/DRAFT` vẫn được phát hành cùng kỳ để Ban TCKT theo dõi và xem số liệu tạm tính; nhưng chỉ được `Gửi duyệt` và `Phê duyệt` khi tập pin khớp chính xác toàn bộ hồ sơ `UNIT` hiện hành đã `APPROVED` của các đơn vị con trực tiếp trong chính `hv_id` đã gắn với hồ sơ.** `Gửi duyệt` kiểm tra tại server; `Phê duyệt` kiểm tra lại nguyên tử để không lọt một phiên bản đơn vị chạy đua. Refresh là hành động thủ công, không tự chạy khi đơn vị cuối duyệt. Hồ sơ hợp nhất đã duyệt vẫn đóng băng nếu sau đó đơn vị mở phiên bản mới. Ràng buộc này áp cho pilot trên `main`, không làm dịch chuyển hay sửa tag PoC `poc-demo-1` | **Vì sao tạo `DRAFT` sớm nhưng chặn workflow:** không tạo row đến lúc đơn vị cuối duyệt sẽ làm biến mất công việc đang chờ khỏi bảng tiến độ và sinh thêm một handoff hai bước “duyệt cuối → tạo hồ sơ” có thể đứt trong im lặng. Ban TCKT cần xem tạm tính 7/18 trước hạn, nhưng một preview phải nói rõ là tạm tính và không được mang trạng thái chính thức. Chỉ chặn lúc phê duyệt là quá muộn: hồ sơ thiếu vẫn đi vào rà soát, tạo snapshot và tiêu tốn công việc trên một tập dữ liệu chưa chốt. Vì thế chặn cả submit và approve, nhưng approve vẫn phải kiểm tra lại vì đơn vị có thể mở phiên bản mới sau lúc submit. **Vì sao không auto-refresh:** đó là side effect ngầm từ approval của đơn vị sang hồ sơ công ty mẹ, tạo đúng lớp handoff mà dự án đã nhiều lần trả giá; người dùng phải chủ động chọn thời điểm pin và nhìn thấy tập phiên bản. Quy tắc không đổi `submissionTransitionMap`, không đổi công thức roll-up, watermark, audit trail hay quyền ai được duyệt; các nội dung đó vẫn là Ask first riêng |

### Ranh giới phải giữ

Dữ liệu telemetry/SCADA tần suất cao **không** vào hệ thống này. Nền tảng xử lý **dữ liệu do con người nhập và phê duyệt**. Không kẻ ranh giới này sẽ có người đề nghị đưa dữ liệu vận hành realtime vào.

---

## 4b. 🔴 Hạ tầng đích tại PTSC (theo tài liệu HDP26, 07/2026)

### 4b.1 Hiện trạng

| Hạng mục | Thực tế |
|---|---|
| Nền tảng | **Kubernetes ≥ v1.31.14** cho service chính; VM chỉ dùng cho MinIO Cluster và PostgreSQL HA |
| Cụm | 3 k-master (4 vCPU/24GB) · **10 k-worker (8 vCPU/96GB/500GB)** · 2 haproxy |
| Tổng tài nguyên | 38 VM · 174 cores · 1,6 TB RAM · ~48 TB storage (trên nền 192 cores / 2 TB) |
| Ingress | **nginx ingress controller**, `ssl-redirect: true` |
| StorageClass | **`nfs-client`** (có VM NFSServer riêng) |
| Registry | **Harbor v2.10.0** |
| CI/CD | **GitLab 18.19.1** + VM Server Build Agent |
| IAM | **Keycloak 26.5.2 + OpenLDAP**; OPA/OPAL cho policy-based authz |
| Database | **PostgreSQL 17.10**, HA primary/replica, NVMe ~500GB/node |
| Object storage | **MinIO** (S3-compatible) |
| Tích hợp | **WSO2 API Manager 4.7** làm trục ESB |
| Giám sát | Grafana/Prometheus (kube-prometheus-stack) + SIEM |
| Hybrid | Kết nối Microsoft Fabric (on-cloud) |

**Sizing:** app Phase 1 chiếm phần rất nhỏ so với cụm này. Hạ tầng **không phải điểm nghẽn** ở bất kỳ giai đoạn nào — có thể cam kết tự tin với PTSC.

### 4b.2 Bốn quyết định đã đảo

| # | Trước | Sau | Vì sao |
|---|---|---|---|
| **A1** | Không Kubernetes ở Phase 1; giao `docker compose` | **Deliverable là Helm chart.** Dev thêm k8s cục bộ (k3d/kind trên M4). Docker Compose vẫn giữ cho vòng lặp dev nhanh, nhưng Helm chart phải test từ **M1**, không để tới M3 | K8s là chuẩn hạ tầng PTSC. Giao compose = bơi ngược dòng, mất luôn ingress/monitoring/registry sẵn có |
| **A2** | Bài kiểm tra air-gapped, copy ảnh tar sang VPS | **Push ảnh lên Harbor từ CI, cluster pull về.** Vẫn giữ nguyên tắc "ảnh tự chứa" | Có Harbor; và tài liệu cài đặt HDP26 tải trực tiếp từ GitHub → môi trường có egress ít nhất lúc cài |
| **A3** | Tự triển khai Keycloak ở prod | **Đăng ký client trong realm Keycloak sẵn có của PTSC** | Tiết kiệm vài ngày; SSO dùng chung thật với Data Platform. Đổi lại: phụ thuộc đội vận hành HDP26 để được cấp client + mapping role → điều kiện tiên quyết |
| **A4** | `IFileStore` → volume cục bộ, sau chuyển shared storage chưa rõ hình thái | **MinIO / S3** làm đích chính (PVC `nfs-client` là phương án phụ) | MinIO đã có; tránh vấn đề nhiều instance ghi chung NFS; có replication |

### 4b.3 Ba thứ được cho không

- **Harbor** → giải quyết trọn bài toán giao ảnh container on-prem
- **Grafana/Prometheus** → endpoint metrics của app cắm vào ngay, không dựng gì
- **WSO2 API Manager** → nhiều khả năng là cửa cho write-back sang Data Platform (→ O4, cần xác nhận)

### 4b.4 Ba rủi ro mới

| # | Rủi ro | Mức | Xử lý |
|---|---|---|---|
| **D22** | **Chính sách sao lưu Postgres của HDP26 không đủ cho dữ liệu tài chính đã ký số** — `pg_dump` hàng ngày 01:00, giữ 7 ngày. Không có PITR → sự cố lúc 16:00 mất 15 giờ dữ liệu; retention 7 ngày không đáp ứng yêu cầu lưu trữ chứng từ; `pg_dump` trên DB tải nặng cuối kỳ ảnh hưởng hiệu năng | 🔴 | Yêu cầu **WAL archiving + PITR** (pgBackRest, BSD) và chính sách retention riêng cho database của mình. Nêu chủ động — thể hiện hiểu khác biệt giữa dữ liệu phân tích và dữ liệu chứng từ |
| **D23** | **Dùng chung cụm Postgres với Data Platform** → failure domain chung (HDP26 sự cố thì báo cáo tài chính 18 đơn vị cũng dừng), noisy neighbor lúc đóng kỳ, ranh giới trách nhiệm mờ | 🟠 | Tối thiểu: database riêng + tài nguyên tách bạch. Lý tưởng: **cụm Postgres riêng**. Đàm phán sớm — xin hạ tầng sau khi đã chạy production rất khó |
| — | **Chưa rõ app nằm ở đâu**: namespace trong cụm HDP26, hay hạ tầng riêng? | 🟠 | → O13. Quyết định toàn bộ mô hình triển khai và vận hành |

### 4b.5 Lưu ý về độ tin cậy của tài liệu HDP26

Toàn bộ domain trong tài liệu là `*.imipgroup.vn`, không phải domain PTSC; và có credential ở dạng plaintext trong hướng dẫn cài đặt.

→ Tài liệu nhiều khả năng bê từ môi trường của đơn vị triển khai, **chưa localize cho PTSC**. Mọi con số và cấu hình trong Mục 4b.1 cần **xác minh trực tiếp với đội CNTT PTSC** trước khi đưa vào thiết kế cuối, không tin tuyệt đối.

---

## 4c. 🔴 Bề mặt tích hợp của TIDE

### 4c.1 Danh sách đầy đủ

| Loại | Hệ thống | Ghi chú |
|---|---|---|
| **Dữ liệu nghiệp vụ** | **Data Platform — điểm duy nhất** | D32 |
| Định danh | Keycloak + OpenLDAP | Không đi qua DP |
| **Ký số** | Hệ thống ký số của PTSC | **Ngoại lệ thật** — DP không ký PDF được |
| Thông báo | SMTP nội bộ | |
| Hạ tầng | Harbor · Prometheus/Grafana · SIEM | Vận hành, không phải nghiệp vụ |
| Nhập liệu bằng file | Người dùng tải xlsx lên | Sự kiện nhập liệu có kiểm soát, không phải tích hợp (D35) |

> **Cách phát biểu chính xác:** *"Data Platform là **nguồn dữ liệu nghiệp vụ** duy nhất của TIDE"* — không phải *"tích hợp duy nhất"*. Ký số là ngoại lệ mà PTSC chắc chắn sẽ hỏi.

### 4c.2 Ba phương án đọc dữ liệu từ DP — và vì sao chọn phương án 3

| | Truy vấn trực tiếp table/view DP | Gọi API qua WSO2 lúc chạy | **Đồng bộ theo lịch vào bảng TIDE** |
|---|---|---|---|
| Tốc độ đọc | Nhanh | Chậm nhất | Nhanh nhất |
| DP ngừng hoạt động | **TIDE dừng** | **TIDE dừng** | TIDE vẫn chạy, dữ liệu hơi cũ |
| DP đổi schema | **TIDE gãy** | Hợp đồng API bảo vệ | Chỉ job đồng bộ gãy |
| Ranh giới trách nhiệm | Mờ | Rõ | Rõ nhất |
| Độ trễ dữ liệu | 0 | 0 | Theo lịch |

→ **D33: phương án 3.** Lý do chính là **thời điểm**, không phải hiệu năng.

### 4c.3 Ba cái bẫy mà nguyên tắc "một nguồn" không tự giải quyết

| Bẫy | Biểu hiện | Quy tắc |
|---|---|---|
| **Mã danh mục thuộc về ai** | Dùng mã đơn vị/chỉ tiêu của DP làm khoá ngoại → DP đổi mã hoặc gộp đơn vị là fact lịch sử mất tham chiếu | **D34** |
| **Vòng lặp dữ liệu** | TIDE ghi kế hoạch sang DP; DP phục vụ lại chính dữ liệu đó qua một view tổng hợp → không ai biết con số gốc ở đâu | **D35** — TIDE là hệ thống ghi nhận gốc của dữ liệu kế hoạch/dự báo; DP là bản sao xuôi chiều |
| **"Không tham chiếu file ngoài"** | TIDE *có* nhận xlsx (D19 round-trip, nạp file dự phòng GĐ1) — phải phân biệt rõ | **D35** |

**Phân biệt về file:**

| ✅ Được | ❌ Không bao giờ |
|---|---|
| Người dùng tải file lên → kiểm tra → ánh xạ qua `cell_binding` → ghi nhận là sự kiện nhập liệu có nguồn gốc, có người chịu trách nhiệm | Công thức trỏ tới tệp trên ổ mạng hoặc OneDrive |
| Job đồng bộ đọc file trích xuất định kỳ từ hệ thống nguồn | Liên kết sống tới workbook bên ngoài |

### 4c.4 Câu phải hỏi đội CNTT PTSC

Trục tích hợp là WSO2 API Manager. Câu hỏi thực tế **không phải** "TIDE nói chuyện với DP hay ERP", mà: **WSO2 có phơi ra API của các hệ thống khác ngoài DP không?**

Nếu có, sẽ có người đề nghị TIDE gọi thẳng ERP qua WSO2 — và nguyên tắc một nguồn bị phá mà không ai nhận ra, vì về kỹ thuật vẫn "chỉ gọi qua WSO2". → O21

---

## 5. 🟠 Môi trường

| Môi trường | Ở đâu | Vai trò | Khi nào |
|---|---|---|---|
| **Dev** | MacBook Air M4 + Docker Desktop, ARM64 native | Vòng lặp code hàng ngày (`docker compose`) | Ngay |
| **Dev-k8s** | **k3d / kind trên M4** | Test Helm chart, ingress, ConfigMap/Secret — parity với prod | Trước M1 |
| **CI** | GitHub Actions (x86) | Build **amd64**, chạy test, đóng gói ảnh | Ngay — không phải sau |
| **Demo** | Railway trước | Trình bày từ xa với PTSC | Trước M1 |
| **Kiểm chứng x86** | VPS x86 nhỏ, chạy **song song** với Railway | Xác nhận ảnh amd64 chạy được trong môi trường giống prod | Song song, không chặn tiến độ |
| **Staging / Prod** | **Kubernetes của PTSC**, ảnh từ Harbor | Chạy thật | Trước M3 |

### Nguyên tắc dev/prod parity

`docker compose` **giống hệt prod ngay từ commit đầu**: Postgres container, Keycloak container, app container, volume cho file.

**Không dùng** Supabase Auth / Storage / Realtime / Edge Functions — mọi thứ độc quyền nhà cung cấp đều tạo lớp bug chỉ xuất hiện ở môi trường khách, vào tuần T+13, khi hệ thống đang chạy thật với số liệu tài chính.

### Bốn chỗ M4 nói dối về môi trường thật

| Chỗ lệch | Hệ quả | Biện pháp |
|---|---|---|
| **ARM64 vs x86_64** | Ảnh build trên M4 không chạy trên server PTSC; native module có thể sinh binary sai kiến trúc mà không báo lỗi | Ảnh giao hàng **build từ CI (x86 native)**, không dùng QEMU. Kiểm chứng trên VPS x86 |
| **RAM 16GB, không quạt** | Chạy đồng thời Postgres + Keycloak + app + browser sẽ chật; Air throttle khi build lâu | Biết trước để không kết luận sai về hiệu năng sản phẩm |
| **M4 nhanh hơn VM server** | Recalc 20.000 ô mượt trên M4, chậm ở PTSC | **Không lấy số đo trên M4 làm chuẩn.** Đo hiệu năng trên môi trường giống prod |
| **macOS không phân biệt hoa/thường** | `import './Utils'` chạy local, gãy trên Linux | ESLint rule + CI build trên Linux bắt sớm |

### Bài kiểm tra giao hàng — chạy ngay tuần 1, đưa vào CI

```
1. CI (x86 native) build ảnh linux/amd64
2. Push ảnh lên registry nội bộ (Harbor ở PTSC; registry riêng khi thử nghiệm)
3. helm install lên cụm k8s (k3d cục bộ, sau đó cụm thật)
4. App khởi động · qua ingress đăng nhập được · tạo được biểu mẫu
5. Không có bước nào tải phụ thuộc từ internet lúc chạy
```

Ràng buộc kéo theo: ảnh phải **tự chứa** — không `npm install` lúc chạy, không tải font/CDN từ Google, không gọi API bên ngoài khi khởi động. Ngay cả khi môi trường có egress, phụ thuộc lúc chạy vẫn là điểm hỏng không cần thiết.

> Nếu bài kiểm tra này chạy được ở tuần 1 với app rỗng, nó sẽ chạy được ở tuần 12 với app đầy đủ. Để đến tuần 12 mới thử thì mất một tuần gỡ những thứ lẽ ra mất một giờ.

---

## 5b. Khả năng mở rộng theo giai đoạn

### Con số phải thiết kế theo

5.000 người dùng **không phải** 5.000 phiên đồng thời. Nhưng báo cáo có đặc thù **tải dồn cục**: cả hệ thống nộp trong 2–3 ngày trước hạn.

Ước tính đỉnh Phase 3: **300–600 phiên đồng thời**, tập trung vào vài ngày cuối kỳ. Đây mới là con số thiết kế.

### Stack chịu được đến đâu

| Thành phần | Phase 1 (~80) | Phase 2 (~800) | Phase 3 (~5.000) |
|---|---|---|---|
| PostgreSQL 1 instance | ✅ | ✅ + **PgBouncer** | ✅ + PgBouncer + read replica |
| NestJS | ✅ 1 instance | nhiều instance + LB | nhiều instance + LB |
| Keycloak | ✅ | ✅ | ✅ |
| pg-boss | ✅ | ✅ | cân nhắc DB riêng cho queue |
| Formula engine | ✅ | phụ thuộc D16 | phụ thuộc D16 |
| File đính kèm | volume cục bộ | **phải chuyển shared storage** | shared storage |
| Docker Compose | ✅ | ⚠️ | PTSC có thể yêu cầu Kubernetes |

**Không ô nào là "viết lại".** Thứ thay đổi qua các giai đoạn là **topology**, không phải stack.

### Topology theo giai đoạn

```
Phase 1   nginx ingress → app pod ×1–2 (Helm release trong namespace riêng)
                          ↓
          PostgreSQL của PTSC (database riêng) · MinIO · Keycloak dùng chung

Phase 2   nginx ingress → app pod ×2–3  (chỉ tăng replicas)
                          ↓
          [ PgBouncer ] → Postgres primary + replica

Phase 3   nginx ingress → app pod ×4–6  (HPA)
                          ↓
          [ PgBouncer ] → Postgres primary + read replica
          queue DB riêng (nếu cần)
```

**Điểm quan trọng:** trên K8s, chuyển từ Phase 1 sang Phase 3 chủ yếu là **tăng `replicas` và thêm HPA** — không đổi topology. Điều kiện vẫn là app 12-factor và stateless (D16, D18).

### Điều kiện để đường đi này không tốn gì

App phải là **12-factor ngay từ commit đầu**:
- Cấu hình qua biến môi trường, không file config cục bộ
- **Không state cục bộ** (xem D16, D18)
- Health endpoint · graceful shutdown
- Không phụ thuộc đĩa cục bộ cho dữ liệu dùng chung

Làm bây giờ: gần như miễn phí. Làm sau: gỡ state ra khỏi hệ thống đang chạy production của khách hàng.

**Về Kubernetes:** đã là nền tảng đích ngay từ Phase 1 (xem 4b.2/A1). Việc mở rộng quy mô vì thế rẻ hơn nhiều so với thiết kế ban đầu — chỉ là tăng replicas, không phải đổi hình thái triển khai.

### Ngân sách hiệu năng

Đặt số ngay để có cái mà đo, thay vì tranh luận cảm tính về sau. **Đo trên môi trường giống prod, không đo trên M4.**

| Thao tác | Ngưỡng chấp nhận |
|---|---|
| Recalc trong trình duyệt (20.000 ô) | < 300ms |
| Lưu nháp (gom lô) | < 500ms |
| Nộp hồ sơ (gồm recalc phía server) | < 3s; **p95 < 2s** — vượt ngưỡng này thì xem lại D28 |
| Hợp nhất 18 đơn vị | < 30s (bất đồng bộ) |
| Export xlsx | < 2 phút (bất đồng bộ) |
| Đăng nhập → mở biểu mẫu | < 5s |

### D66 — Cổng "không nhạy với thống kê" bỏ dạng đối xứng, giữ dạng có hướng

**Quyết định ngày 2026-08-30, do người sáng lập chốt sau khi F43 bác B2.**

Cổng cũ (`BRIEF-F30.md:203`) là **đối xứng**:

```
max(analysed, unanalysed) ÷ min(analysed, unanalysed) ≤ 1,25
```

F43 đo ứng viên B2 trên workbook `CASHFLOW_DEMO` đã seed và nó **trượt ở 2,44**
— nhưng trượt vì nhánh *analysed* giờ **nhanh hơn** nhánh unanalysed:

| | main | B2 |
|---|---|---|
| unanalysed median | 714,689 ms | 709,138 ms |
| analysed median | 5.102,838 ms | **290,108 ms** |

B2 nhanh hơn main ở **cả hai** trạng thái. Dạng đối xứng không phân biệt được
"một trạng thái tệ thảm hoạ" với "một trạng thái tốt vượt trội", nên nó phạt
một cải tiến.

**Thay bằng dạng có hướng**, giữ nguyên con số 1,25:

```
analysedMedianMs ÷ unanalysedMedianMs ≤ 1,25
```

Cộng với chân **chặn hồi quy tuyệt đối**. **Đính chính xuất xứ, 2026-08-30:**
bản đầu tiên của mục này dẫn `BRIEF-F30.md:201` — dòng đó là chân
`getCellHistory`. Chân chặn hồi quy của F30 nằm ở `:202` và so **từng ô ứng viên
với ô tương ứng của main**, không phải công thức dưới đây. Công thức
"trạng thái xấu nhất của ứng viên ÷ trạng thái tốt của main" đến từ lịch sử F29:
chính nó đã giết `binding_period AS NOT MATERIALIZED` ở `REPORT-F29-R3.md:10-12`
khi ứng viên đó làm **cả hai** trạng thái chậm đi khoảng 25 lần trong khi tỉ lệ
trông đẹp. Công thức giữ nguyên; chỉ trích dẫn là sai:

```
max(analysed, unanalysed) ÷ main unanalysed cùng phiên ≤ 1,25
```

**Vì sao dạng có hướng là đủ.** Điều cần chặn là *plan lật khi thống kê đổi* —
tức nhánh analysed xấu đi. Chiều còn lại, nhánh analysed tốt lên, không phải
khiếm khuyết. Chân tuyệt đối đã chặn ứng viên chậm đều. Hai chân đó phủ hết cái
mà dạng đối xứng phủ, trừ đúng chiều không phải lỗi.

**Cái giá, nói thẳng.** Con số 1,25 được giữ, nhưng *dạng* của cổng đổi **sau
khi** đã biết B2 chấm bao nhiêu. Nên nó không còn là phép thử mù cho chính B2;
việc chấp nhận B2 là quyết định của người sáng lập, ghi ở đây, không phải kết
luận của một phép đo. Vai trò còn lại của ngưỡng là **canh hồi quy về sau**, và
cho vai trò đó nó vẫn dùng được.

**Trần trong `RATIO_CEILING` siết từ 10 xuống 1,25** — chặt hơn 8 lần, ở đúng
chiều báo hiệu plan lật.

**`STRUCTURAL_CEILING` không siết được bằng thay đổi này.** Ứng viên B2 giữ
nguyên 381.570 probe. **Đính chính 2026-08-30, sau review F44 v1:** mô tả đầu
tiên của tôi về `factPartitionProbes` là sai. Nó **không** cộng `Actual Loops`
của mọi phân vùng fact. Nó lọc các node có vị từ chứa `fiscal_year`
(`resolve-bindings.measurement-support.ts:425-443`), lấy **max** số loop cho mỗi
phân vùng, rồi cộng các max đó (`:472`). Đó là một bộ đếm kế thừa từ F29, không
phải thước đo chi phí của nhánh coarse — nên nó đứng yên trong khi nhánh coarse
sụp. Giữ 460.000 và ghi lý do lại đây, thay vì siết một con số không đo đúng thứ
mình quan tâm.

**Ba bộ đếm khác nhau, đừng lẫn** — F44 v1 lẫn hai cái đầu và sai hệ số 5:

| bộ đếm | trên fixture F37 của F38 |
|---|---|
| `factPartitionProbes` (kế thừa, lọc `fiscal_year`, max-mỗi-phân-vùng rồi cộng) | — |
| số lần chạy node **Append** của nhánh coarse | **846.279** ← số F38 công bố |
| tổng số lần chạy **năm partition scan** dưới Append đó | **4.231.395** |

### Hai rủi ro thực sự có thể buộc viết lại

| Rủi ro | Xử lý |
|---|---|
| **Ranh giới OSS/Pro của Univer ở quy mô lớn** — nếu "tính toán phía server" hoặc "workbook lớn" thuộc bản Pro, Phase 2 buộc phải mua license, và giá theo 5.000 user có thể rất khác giá demo | Spike phải xác định bằng **đọc source + hỏi giá vendor**, không đọc trang marketing. Đây là rủi ro thương mại nghiêm trọng nhất còn lại |
| **Khách hàng thứ hai (đường product)** — cần multi-tenant thật, RLS, quản trị theo tenant | D11 đã phòng hờ đúng chỗ; đây là mở rộng, không phải viết lại |

---

## 5c. D28 — Luồng nộp đồng bộ và các lớp phòng hờ

**Quyết định:** nộp hồ sơ xử lý **đồng bộ**. Người dùng bấm Nộp → máy chủ nạp nguội workbook, tính lại toàn bộ (D16), kiểm tra ràng buộc → trả kết quả trong cùng request.

Quyết định này được đưa ra **trước khi có số đo spike**, nên năm lớp phòng hờ dưới đây là **bắt buộc**, không tuỳ chọn. Chi phí của chúng gần bằng không nếu làm ngay; rất đắt nếu gắn thêm sau.

| # | Phòng hờ | Nội dung |
|---|---|---|
| 1 | **Giữ trạng thái `PROCESSING`** trong mô hình trạng thái hồ sơ | Thực tế trôi qua tức thì và người dùng không thấy. Nhưng nếu phải chuyển sang bất đồng bộ, chỉ đổi cách hiển thị — không đổi mô hình dữ liệu. **Và nó phải có đường ra khi hỏng** (D2, 17/08/2026): `claimProcessing` không kiểm tra nghiệp vụ gì cả — mọi ràng buộc nằm trong `recalculateSubmission`, tức là **sau** khi đã trả lời người dùng. Cùng một lần nộp thiếu giải trình vì thế trả `422` khi máy rảnh nhưng `201 PROCESSING` khi máy bận, rồi job hỏng đúng ràng buộc chưa ai chạy, pg-boss thử lại hai lần và hồ sơ nằm `PROCESSING` vĩnh viễn — không ai được báo. Lỗi **xác định** giờ trả hồ sơ về `DRAFT` kèm `submission_event.failure_code`; lỗi **tạm thời** vẫn giữ retry của queue. **D3 (18/08/2026) khép nốt phần còn lại:** D2 chỉ bắt `SubmissionCommitError`, nên một lỗi hạ tầng — `57014` *canceling statement due to statement timeout* từ `resolveBindings`, chạm trần `statement_timeout` 30 s của pool — không phải `55P03` và không phải lỗi nghiệp vụ, worker ném lại, pg-boss hết `retryLimit: 2`, và hồ sơ vẫn nằm `PROCESSING` vĩnh viễn theo đúng con đường cũ. Nay một **reconciler** chạy khi hàng đợi khởi động và mỗi 60 giây — theo đúng hình dạng `reconcilePendingExports` đã có sẵn cho đường xuất khẩu — trả về `DRAFT` mọi hồ sơ `PROCESSING` không còn tác vụ nào ở `created`/`retry`/`active`, với mã `WORKER_LOST`. Hồ sơ còn tác vụ sống thì **không đụng tới**, nếu không sẽ cướp việc của một worker sắp xong. Người thực hiện lấy từ chính sự kiện đã ghi `PROCESSING`, **không bịa ra actor hệ thống**: người được báo là nộp hỏng phải đúng là người đã nộp. **Còn hở, và founder đã chốt cách xử lý ngày 18/08/2026 nhưng hoãn thi hành:** màn hình không tự báo. Không có polling, nên hồ sơ có thể đã về `DRAFT` từ lâu mà người dùng vẫn nhìn `Đang tính toán`. D3 vì thế đổi một lỗi *treo vĩnh viễn* thành một lỗi *tự khỏi trong im lặng* — dữ liệu an toàn hơn hẳn, người ngồi trước màn hình thì chưa. Cách xử lý đã chốt là polling trong lúc `PROCESSING` **kèm** một dải thông báo mang lý do khi hồ sơ quay về `DRAFT`; xem `UX-FINDINGS.md`. Chọn `DRAFT` thay vì thêm trạng thái `FAILED`: xem `packages/db/ERD.md` — trạng thái nói công việc đang ở đâu, sự kiện nói chuyện gì đã xảy ra với nó |
| 2 | **Recalc chạy qua đúng code path của job nền** | Request đồng bộ gọi vào cùng hàm mà queue sẽ gọi. Chuyển sang bất đồng bộ khi đó là **đổi routing, không phải viết lại** |
| 3 | **Load-shed thay vì fail** | Nếu số recalc đang chạy đồng thời vượt ngưỡng cấu hình, đẩy vào queue và trả về "hồ sơ đang được xử lý". Suy giảm có kiểm soát dưới tải, không sập. `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` là process-local, nên trần thực tế là **2 × số replica**; Helm mặc định một API replica, vì vậy ý nghĩa hiện tại là 2 và phải được xem lại ngay khi scale out |
| 4 | **Timeout cứng + thông báo tử tế** | Request không được treo trình duyệt vô hạn. Quá ngưỡng thì chuyển sang trạng thái `PROCESSING` và báo người dùng. **Ngưỡng này KHÔNG phải ngân sách hiệu năng** (sửa 17/08/2026): `SUBMIT_TIMEOUT_MS` mặc định **15.000 ms**, còn `< 3s / p95 < 2s` ở Mục 5b vẫn là số để đo và không được nới. D1 đặt hai thứ bằng nhau, và biểu mẫu demo 101 binding — 761 ms trên M4 — đã chạm ngưỡng 3.000 ms ngay lần chạy đầu trong cluster delivery, tức sự chậm bình thường trên phần cứng khiêm tốn bị xử lý như bệnh lý |
| 5 | **Nộp idempotent** | Mỗi lần nộp mang một token; nộp lại do mạng chập không tạo thêm phiên bản hồ sơ trùng. Hai request **cùng token chạy song song**: kẻ thua đọc lại sự kiện kẻ thắng vừa ghi và replay nó, thay vì trả `409` cho đúng cái retry mà lớp phòng hờ này sinh ra để phục vụ (D2). Còn hở: một token cũ có thể replay qua **vòng trả-lại thứ hai**, vì `RETURNED → SUBMITTED` là `SAME_VERSION` nên bộ khoá `(tenant, hồ sơ, from, to, actor, nhận xét)` khớp lại — bịt được thì phải buộc replay vào một *lần* quy trình cụ thể, và đó là quyết định riêng |

**Điều kiện xem lại quyết định:**

| Tín hiệu | Hành động |
|---|---|
| Spike đo nạp nguội + recalc workbook cỡ thật **> 2–3s** | Chuyển sang bất đồng bộ ngay ở Phase 1 (phòng hờ 1–2 khiến việc này rẻ) |
| p95 thời gian nộp trên môi trường thật **> 2s** | Xem lại trước khi mở rộng quy mô |
| Tỷ lệ load-shed kích hoạt trong kỳ cao điểm **> 5%** | Chuyển mặc định sang bất đồng bộ |

→ Bắt buộc **đo p95 thời gian nộp trên production ngay từ Phase 1**, đưa vào ngân sách hiệu năng (Mục 5b).

---

## 6. Chống trôi dạt kiến trúc khi vibe code

Rủi ro không nằm ở chất lượng từng đoạn code AI sinh ra, mà ở việc **mỗi phiên chọn một pattern khác nhau** — sau 3 tháng codebase có nhiều cách làm cùng một việc, và Brian là người duy nhất phải gỡ.

| Biện pháp | Nội dung |
|---|---|
| **`/AGENTS.md`** | **Nguồn quy tắc duy nhất.** `CLAUDE.md` và `.kiro/steering/` chỉ là wrapper một dòng import vào đó. Không bao giờ viết trùng nội dung ra file khác |
| **Contract-first** | Schema DB và kiểu dữ liệu API định nghĩa trước, sinh code từ đó. AI không được tự chế cấu trúc dữ liệu |
| **Test là hàng rào duy nhất** | Không thể review tay mọi dòng AI sinh ra |
| **License gate trong CI** | `npx license-checker --production --failOn "GPL-2.0;GPL-3.0;AGPL-3.0;LGPL-3.0;SSPL-1.0;BUSL-1.1"` |

### Bộ test quan trọng nhất của dự án: golden-file cho formula engine

Lấy file Excel thật của PTSC → tính sẵn kết quả đúng **trong Excel** → assert engine cho ra đúng con số.

**Viết bộ test này TRƯỚC khi viết engine wrapper.** Nó vừa là tiêu chí chọn engine, vừa là lưới an toàn khi đổi engine, vừa là bằng chứng đưa cho PTSC khi họ hỏi "công thức có đúng như Excel không".

---

## 7. Các mục còn treo

| # | Mục | Chặn bởi | Ưu tiên |
|---|---|---|---|
| O1 | ~~Chốt formula engine~~ → **đã chốt Univer OSS**. Còn lại: kiểm chứng qua spike | File Excel thật từ Ban TCKT | Cao nhất |
| O2 | ERD chi tiết 5 lớp | O1 | Cao |
| O3a | ~~Hạ tầng PTSC~~ → **đã có phần lớn** qua tài liệu HDP26 (Mục 4b). Còn: xác minh trực tiếp vì tài liệu chưa localize | Đội CNTT PTSC | Trung bình |
| O3b | **Cấp độ an toàn HTTT (1–5)** — tài liệu HDP26 214 trang không nhắc tới cấp độ, hồ sơ đề xuất cấp độ, hay yêu cầu kiểm thử xâm nhập | Câu trả lời từ PTSC | **Cao nhất trong nhóm hạ tầng** |
| O4 | Interface Data Platform (đọc + write-back) — **nhiều khả năng đi qua WSO2 API Manager 4.7**, cần xác nhận | Câu trả lời từ PTSC | Cao |
| O5 | Trạng thái thực tế của ERP: có quản lý hợp đồng chi tiết tới "giá trị còn lại" không | Câu trả lời từ PTSC | Cao |
| O6 | Cơ chế tích hợp hệ thống ký số | Đầu mối kỹ thuật PTSC | Trung bình |
| O7 | ~~Báo giá license thương mại~~ → **không còn cần** (đã chốt OSS thuần) | — | Đóng |
| O8 | ~~Chiến lược sao lưu~~ → chuyển thành **O16** (PITR riêng cho database của mình) | — | Đóng |
| O9 | Ngưỡng điều chỉnh tự nâng cấp phê duyệt (D5) | Ban TCKT quy định | Thấp |
| O13 | **App nằm ở đâu**: namespace trong cụm HDP26, hay hạ tầng riêng? | Đội CNTT PTSC | **Cao** — quyết định mô hình triển khai và vận hành |
| O14 | Cấp client Keycloak trong realm sẵn có + mapping role từ OpenLDAP | Đội vận hành HDP26 | Cao — chặn A3 |
| O15 | Quyền push lên Harbor, và quy trình duyệt image (Harbor có quét bảo mật) | Đội CNTT PTSC | Cao — chặn A2 |
| O16 | Chính sách backup riêng cho database của mình: PITR hay chỉ pg_dump theo chuẩn HDP26? | Đàm phán với PTSC | **Cao** — D22 |
| O17 | Có môi trường dev/test riêng trên cụm k8s không, hay chỉ có production? | Đội CNTT PTSC | Cao |
| O10 | ~~Luồng nộp đồng bộ hay bất đồng bộ~~ → **đã chốt ĐỒNG BỘ (D28, Mục 5c)**. Còn lại: xác nhận số đo spike không vượt ngưỡng xem lại | Spike | Trung bình |
| O11 | ~~Hình thái shared storage~~ → **đã rõ: MinIO (S3) là đích chính**, PVC `nfs-client` là phương án phụ | — | Đóng |
| O12 | *(thu hẹp 07/08/2026)* **API ký số VNPT/MobiFone nhận đầu vào thế nào để ký một chuỗi bytes** — token USB hay ký từ xa · chứng thư tổ chức hay cá nhân · một hay nhiều người ký | Đầu mối kỹ thuật PTSC | Trung bình — **không còn ảnh hưởng D20**. Chữ ký chuyển sang bản ghi phê duyệt, không phải bản in |
| O18 | ~~Xin thêm file để hoàn thiện danh sách hàm~~ → **đã có 95 file, khảo sát xong** (Mục 3.8) | — | Đóng |
| O20 | Khảo sát **cây phụ thuộc file ngoài** cho cụm dòng tiền (20.426 link toàn kho) | Ban TCKT | **Cao — chặn báo giá chuyển đổi (D27)**. *Giảm nhẹ 08/2026: cụm dòng tiền chỉ có **1 phụ thuộc sống**, hợp đồng đã dựng lại từ công thức (Mục 3.9.3) → không chặn spike nữa; vẫn chặn báo giá* |
| O23 | **`*0.6` trong 3 công thức hợp nhất là gì?** Tỷ lệ sở hữu → `entity_edge.ownership_pct`; tỷ lệ phân bổ → quy tắc chỉ tiêu; hay thứ khác. **Thu hẹp 01/09/2026:** founder chốt (từ PTSC) rằng **hợp nhất dòng tiền là `FULL` bất kể tỷ lệ sở hữu** — một đơn vị sở hữu 51% đóng góp 100% dòng tiền. Nên `*0.6` **không thể là tỷ lệ sở hữu áp vào hợp nhất**; nếu file cũ đang làm vậy thì file cũ mâu thuẫn với quy tắc vừa chốt. Câu hỏi còn lại hẹp hơn và đáng giá hơn: nó là **tỷ lệ phân bổ**, hay là một chỗ file cũ làm khác quy tắc? | Ban TCKT | Trung bình — **không chặn**: D38 cho phép chạy tiếp bằng cách hiển thị ẩn số |
| O24 | **Dòng 61/62 sheet `1.CQ TCT`**: `Dự án O&MM LĐV` có đang lấy nhầm số của `CHW2204` không? | Ban TCKT | Cao — nếu đúng là lỗi, đây là bằng chứng nghiệp vụ mạnh nhất toàn bộ khảo sát |
| O25 | Xin **file `20251024.xls`** (tổng hợp số dư tiền theo ngày) để đối chiếu hợp đồng giao diện đã dựng lại | Ban TCKT | Trung bình — đã có phương án chạy tiếp mà không cần file |
| O21 | WSO2 API Manager có phơi API của hệ thống nào ngoài Data Platform? Nếu có, cần thoả thuận rõ TIDE không gọi | Đội CNTT PTSC | **Cao — bảo vệ D32** |
| O22 | DP có phơi lại dữ liệu do TIDE ghi ngược không (qua view tổng hợp)? Nếu có, job đồng bộ phải lọc | Đội CNTT PTSC | Cao — D35 |
| O19 | Danh mục tiền tệ và nguồn tỷ giá chuẩn của PTSC (tỷ giá nào, lấy từ đâu, ai duyệt) | Ban TCKT | Trung bình — D24/D25 |

---

## 8. Những gì KHÔNG làm

| Không làm | Vì sao |
|---|---|
| Tự viết formula parser | Hố thời gian lớn nhất một solo founder có thể tự đào |
| Next.js / SSR | Vô ích cho app bảng tính nặng client, thêm phức tạp on-prem |
| Redis, Kafka, ClickHouse, K8s ở Phase 1 | Mỗi service thêm vào là một thứ PTSC phải vận hành và anh phải giải trình |
| Collaborative editing | Tính năng Pro của Univer, hố scope |
| Dataset builder UI | Chỉ đáng xây khi số loại bản ghi đủ nhiều để cấu hình tay thành nút thắt |
| Lưu dữ liệu theo ô (`sheet, row, col, value`) | Không consolidate được, không so kỳ được, đổi biểu mẫu là vỡ dữ liệu lịch sử |
| Tin số liệu do browser gửi lên | Vi phạm R5, làm audit trail vô nghĩa |
| Cache session workbook trong RAM server | Vi phạm D16, chặn đường chạy nhiều instance |
| Ghi DB theo từng ô khi người dùng gõ | Vi phạm D17 |
| Export đồng bộ trong request | Chạy được ở Phase 1, timeout ở Phase 3 |
| ~~Kubernetes ở Phase 1~~ | **Đã đảo** — K8s là nền tảng đích ngay từ Phase 1 (4b.2/A1) |
| Tự triển khai Keycloak ở production | PTSC đã có; chỉ đăng ký client (4b.2/A3) |
| Dựa vào chính sách backup mặc định của HDP26 cho database của mình | `pg_dump` 7 ngày không đủ cho chứng từ tài chính đã ký số (D22) |
| Copy ảnh container bằng file tar | Đã có Harbor — push từ CI, cluster pull (4b.2/A2) |
| Tự viết thêm **hàm Excel** để vá chỗ engine thiếu | Đường trượt về phía tự viết engine. Nếu thiếu quá ngưỡng thì đổi engine, không vá. **Khác với hàm ngữ nghĩa nền tảng — xem D36** |
| Truy vấn DB bên trong vòng lặp đánh giá công thức | Vi phạm D16 và làm engine không chạy được ở trình duyệt. Hàm nền tảng giải quyết **lúc load** (D36) |
| Nhét **dự án / phòng ban** vào bảng `entity` để nó roll-up được | Vi phạm D37 — phá `ownership_pct` và `hierarchy_version` của D2 |
| Đưa hệ số kế thừa chưa xác định vào code hoặc công thức dưới dạng hằng số | Vi phạm D38 — số liệu lịch sử sai âm thầm, không có lưu vết |
| Neo ngưỡng bỏ cuộc của Giai đoạn 1 vào tần suất hàm **toàn kho** | Toàn kho bị chi phối bởi hai cụm ngoài phạm vi (Mục 3.9.1) |
| Dùng export/import .xlsx của Univer | Thuộc Pro; và sinh từ fact store còn đúng hơn (D19) |
| Truy vấn trực tiếp table/view của Data Platform lúc chạy | Vi phạm D33 — DP ngừng hoạt động sẽ làm TIDE dừng đúng kỳ đóng sổ |
| Gọi thẳng ERP/hệ thống khác, kể cả khi WSO2 có phơi API | Vi phạm D32 |
| Dùng mã danh mục của DP làm khoá ngoại | Vi phạm D34 |
| Đọc lại dữ liệu do chính TIDE ghi sang DP | Vòng lặp, mất dấu con số gốc (D35) |
| Liên kết sống tới tệp Excel bên ngoài | Vi phạm D35 — tái tạo đúng mạng lưới file PTSC muốn thoát khỏi |
| Hỗ trợ `OFFSET` đầy đủ (tham chiếu động tuỳ ý) | Xung đột D10; chuyển đổi idiom khi import thay thế (D26) |
| Báo giá gói chuyển đổi khi chưa khảo sát cây phụ thuộc file | 20.426 link ngoài — một báo cáo có thể kéo theo nhiều file thượng nguồn (D27) |
| Bật tự động cập nhật `@univerjs/*` | Bản trước 1.0, còn breaking change. Pin chặt, nâng cấp theo quý |

---

## 9. Thứ tự thực hiện

> **`ROADMAP.md` là bản có hiệu lực về trình tự, mốc và cổng.** Mục 9 giữ lại phần *lý do* của trình tự. Khi hai bên lệch nhau, ROADMAP thắng — và đó là dấu hiệu Mục 9 cần cập nhật.

### Hai tuần đầu — trước khi viết code sản phẩm

| Tuần | Việc | Ghi chú |
|---|---|---|
| 1 | **Spike Univer OSS** (Mục 3.6) | Điều kiện tiên quyết. Toàn bộ Mục 3 đang đứng trên giả định chưa kiểm chứng |
| 1 | **Bộ test golden-file** — trích 30–40 công thức từ 95 file thật của TCKT | Không cần chờ PTSC: dùng giá trị đã cached trong file làm đáp án, xác nhận với TCKT song song |
| 1 | Song song: **khung repo + Helm chart + CI + bài kiểm tra giao hàng** với app rỗng | Nếu chạy được ở tuần 1 với app rỗng thì sẽ chạy được ở tuần 12 |
| 1 | **License gate trong CI** | `license-checker --failOn "GPL-2.0;GPL-3.0;AGPL-3.0;LGPL-3.0;SSPL-1.0;BUSL-1.1"` |
| 2 | **Chốt engine** → **vẽ ERD 5 lớp** → review kỹ trước khi implement | Mô hình dữ liệu đã đổi nhiều lần; chỉ ổn định sau spike |
| 2 | Cập nhật **`/AGENTS.md`** từ kết quả tuần 1 | File duy nhất mọi coding agent nạp vào |

> **Cảnh báo về thứ tự.** Cám dỗ lớn nhất lúc này là mở AI coding tool lên và dựng khung dự án — sẽ ra một codebase trông rất ổn trong hai ngày. Nhưng bước 5 dưới đây phải review tay từng dòng, và nó phụ thuộc vào spike. **Code trước, spike sau** nghĩa là khi spike ra kết quả xấu, anh có một codebase phải sửa thay vì một quyết định để đổi.

### Sau đó

1. Implement **lớp dữ liệu lõi** — ⚠️ **review tay từng dòng, không vibe code phần này**
2. Template + binding + engine wrapper (`ICalcEngine`)
3. Luồng nhập liệu + autosave gom lô (D17) + nộp đồng bộ (D28)
4. Workflow + SLA + `working_calendar` (D30)
5. Audit trail + ký số
6. Export/import xlsx (D19) + PDF (D20) + write-back

### Vibe code ở đâu, giữ tay ở đâu

| Thoải mái vibe code | Giữ tay, review kỹ |
|---|---|
| Khung repo, CI, Helm chart | **Lớp dữ liệu lõi** (Mục 4) |
| Seed/demo data (D31) | **Lớp template + binding** |
| Giao diện, styling, i18n scaffolding | **Quy tắc tổng hợp và roll-up** |
| Màn hình quản trị, danh mục | **Logic đóng băng số hợp nhất (D6) và ghim snapshot (D7)** |
| Báo cáo, export | **Audit trail hash-chain (D13)** |

---

*Cập nhật tài liệu này mỗi khi một quyết định 🔴 hoặc 🟠 thay đổi. Ghi lại cả lý do thay đổi, không chỉ kết quả.*

### D67 — Liveness giữ nguyên, readiness là endpoint riêng, và hàng đợi chỉ chặn ở một chân

**Quyết định ngày 2026-08-31, thực hiện ở F47.**

`/healthz` là **cùng một path** cho cả `livenessProbe` lẫn `readinessProbe`
(`api-deployment.yaml:44-58`) và nó không chạm gì. Mục B2.3 ghi *"`/healthz`
thật: database, pg-boss, worker"*, nhưng **làm đúng chữ đó là sai**: liveness đi
kiểm database nghĩa là một lần database chớp sẽ **restart pod**, và một vòng lặp
restart tệ hơn sự cố gốc. `main.ts:20-21` đã ghi sẵn ý ngược lại trong mã nguồn.

**Quyết định:**

| Chân | Tín hiệu | Có chặn readiness không |
|---|---|---|
| PostgreSQL | một `select 1` **sống**, trong `apps/api/src/data/` | **Có** |
| submit queue | `getStatus().state`, một dữ kiện **lúc khởi động** | **Có**, và chỉ khi `unavailable` |
| export queue | `getStatus().state`, cũng là dữ kiện khởi động | Không — chỉ báo |

`/healthz` **không đổi một chữ** và giữ vai liveness. `/readyz` trả `200` khi
sẵn sàng và `503` khi không, luôn mang đủ ba chân ở cả hai trạng thái, và
**không bao giờ serialise `lastError`** — đó là chuỗi lỗi thô của pg-boss, có thể
mang connection string, trên một endpoint không xác thực.

**Vì sao submit queue chặn còn export queue thì không.** Bản nháp đầu tiên chốt
"hàng đợi không bao giờ chặn", lập luận rằng chart chạy một replica nên chặn sẽ
biến sự cố một phần thành toàn phần. Review bác, và đúng: khi pg-boss chết,
`submit-coordinator.service.ts:188` đã commit `PROCESSING` **trước** khi `:197`
enqueue, và reconciler duy nhất chỉ chạy sau khi boss start — nên một submit bị
load-shed có thể **kẹt**. Đó là hỏng bàn giao quy trình, không phải một nút bị
tắt. Export hỏng thì không kẹt gì: nó là artefact chạy lại được.

**Giới hạn phải nói rõ, và B2.3 vì thế chưa đóng.** `queueStatus` chỉ được ghi
trong nhánh start (`submit-queue.service.ts:85-109`); handler lỗi runtime ở
`:230` chỉ log. Một kết nối pg-boss chết **sau** khi boot vẫn đọc `connected`
vĩnh viễn. Vì vậy field trên dây tên là `startup`, không phải `state` hay
`health` — người đọc endpoint này lúc sự cố **không được** tin nó nói hàng đợi
đang chạy. Sức khoẻ hàng đợi lúc chạy cần một vòng heartbeat riêng.

**Bằng chứng phải có cả hai phía.** Một guard chỉ thấy hệ thống lành lặn không
phân biệt được readiness thật với `return 200`. CI khởi động ảnh API **không có
database** (`ci.yml:189`, `Dockerfile:25` trỏ vào cổng đóng): ở đó `/healthz`
phải `200` còn `/readyz` phải `503`. Trong cụm thật, delivery test đọc probe
path **từ Deployment đã deploy**, không phải từ một request qua ingress — một
request chứng minh endpoint tồn tại, không chứng minh kubelet dùng nó.

### D68 — Quyền thao tác là đơn vị **và** vai, và mở bản sửa là hành động của công ty mẹ

**Founder chốt ngày 2026-09-03. Cập nhật D62, thực hiện ở F58.**

D62 nói *"quyền thao tác trên một hồ sơ đến từ đơn vị"*: một người được nộp và
duyệt khi `app_user.entity_id` trùng `entity_id` của hồ sơ, và không đọc
`workflow_route.role_code`. Câu cuối của D62 tự hẹn ngày mở lại: *"khi khách trả
lời rằng đơn vị có người duyệt nội bộ trước khi lên công ty mẹ"*. PTSC đã trả lời
đúng như vậy ở B3.1 — trong một đơn vị có **người lập** và **người duyệt** tách
nhau, chỉ người duyệt được trả lại, không uỷ quyền, một chữ ký là đủ.

**Quyết định, ba phần.**

**1 — Quyền thao tác là giao của hai điều kiện: đúng đơn vị *và* đúng vai.**
Sở hữu thực thể không còn tự nó cấp toàn bộ bản đồ trạng thái.

| Vai | Được làm |
|---|---|
| `UNIT_PREPARER` | sửa ô · gửi duyệt · huỷ bản nháp |
| `UNIT_APPROVER` | mọi thứ chủ sở hữu đơn vị làm được hôm nay, **trừ mở bản sửa** |
| `PARENT_APPROVER` | mọi thứ hôm nay, **cộng mở bản sửa** trên mọi hồ sơ hiện hành đã duyệt |

Vai đọc từ **`app_user.role_code`** — vai của chính người đang thao tác.

**2 — `workflow_route.role_code` vẫn không mã nào đọc.** Lý do của D62 còn
nguyên và đã kiểm lại trên nguồn: bảng khoá theo `(tv_id, step_no)` nên một route
`UNIT_APPROVER` **không phân biệt nổi** hồ sơ `UNIT` với hồ sơ `CONSOLIDATED` của
cùng phiên bản biểu mẫu. Muốn đọc nó thì `workflow_route` phải học `kind` trước,
và đó vẫn là **migration + Ask first**. Comment ở `commit.service.ts:1020-1024`
giữ nguyên: nó là con trỏ đúng tới ràng buộc này, không phải việc còn nợ.

**3 — Mở bản sửa một hồ sơ đã duyệt là hành động của `PARENT_APPROVER`, không
phải của đơn vị.** Luồng nghiệp vụ: đơn vị phát hiện sai số → xin công ty mẹ →
công ty mẹ đồng ý và **mở** phiên bản mới → đơn vị làm phiên bản đó qua đúng
đường người lập/người duyệt như phiên bản 1 → nộp lại → công ty mẹ rà soát, và
lập lại báo cáo hợp nhất nếu cần.

Một câu, không rẽ nhánh: **chỉ `PARENT_APPROVER` mở được bản sửa.** Với hồ sơ của
chính công ty mẹ — hồ sơ đơn vị của nó và hồ sơ hợp nhất — nó vừa là chủ sở hữu
vừa là người cho phép, nên cùng luật phủ hết mà không cần ngoại lệ.

**Đây là thay đổi hành vi F57 vừa ship.** Ở `b60671b`, chủ sở hữu đơn vị tự mở
bản sửa được, không hỏi ai. Sản phẩm đang cho phép một việc quy trình nghiệp vụ
cấm; F58 gỡ nó.

**Sáu câu đi kèm, chốt luôn để không ai mở lại.** Công ty mẹ **không** từ chối
trong hệ thống — không bấm là từ chối, không có đối tượng "đơn xin" và không có
bản ghi từ chối. Công ty mẹ **tự mở được** mà không cần đơn vị xin. **Bất kỳ ai**
giữ `PARENT_APPROVER`, khớp với mọi cổng công ty mẹ khác. **Mỗi lần sửa là một
lần bấm** — một lần cho phép dùng một lần. Đơn vị **không thấy gì** trong lúc
chờ: hồ sơ đã duyệt đứng yên, cuộc trao đổi diễn ra ngoài TIDE. Và câu *"người
lập hay người duyệt xin"* **biến mất**, vì không người dùng đơn vị nào mở bản sửa.

**Vì sao không làm đối tượng "đơn xin điều chỉnh" trong hệ thống.** Ba phương án
đã cân: ghi lại ngoài hệ thống · công ty mẹ là người bấm · một đối tượng đơn có
máy trạng thái riêng. Cuộc trao đổi *"đơn vị xin, công ty mẹ đồng ý"* **vẫn xảy
ra ngoài hệ thống trong cả ba** — kể cả phương án ba, người ta vẫn gọi điện trước
rồi mới lập đơn. Việc phần mềm phải làm không phải là chứa cuộc trao đổi, mà là
**không cho việc xảy ra khi chưa có sự đồng ý** và **ghi lại ai đã đồng ý**.
Phương án hai làm đúng hai việc đó mà không thêm bảng, không thêm máy trạng thái,
không cần thông báo. Đối tượng đơn đáng làm khi 18 đơn vị và ~5.000 người dùng
khiến *"gọi cho ai"* không còn là câu trả lời được — và lúc đó sẽ biết rõ hình
dạng thật của cái đơn, thay vì đoán với ba đơn vị pilot.

**Không mâu thuẫn với B3.1.** B3.1 nói *chỉ đơn vị sở hữu được sửa số của mình,
công ty mẹ không bao giờ sửa*. Ở đây công ty mẹ **mở khoá**, đơn vị **sửa**.
Không ai sửa số hộ ai.

**Cái giá, ghi ra vì founder đã chọn nó:** đơn vị không tự phục vụ được. Cuối
tháng mà không ai bên công ty mẹ trực thì việc sửa phải chờ. Đó là giá của cổng,
và nó là lý do đối tượng đơn sẽ quay lại khi quy mô lớn hơn.

**Cái này không quyết:** ký số (O12/O34 vẫn mở) · công ty mẹ vẫn **không** phê
duyệt hồ sơ đơn vị, chỉ nhận xử lý và trả lại · ràng buộc CHECK cho
`app_user.role_code` — cột vẫn là `TEXT` tự do, và siết nó là một migration
riêng, được báo cáo chứ không sửa lén trong F58.

---

### D69 — `BRANCH` là một đơn vị báo cáo bên trong công ty mẹ, và nó **không** mở lại D37

**Founder chốt ngày 2026-09-09. Bổ sung D37. Thực hiện ở round 1 của
`SPEC-MUC-TIEU-ATCL-2026-09-09.md`.**

Biểu mẫu Báo cáo Mục tiêu của Ban ATCL phát tới **27 đầu mối**, trong đó **10 là
Ban chức năng của chính công ty mẹ** — ATCL, CN, KHDT, KTSX, NCPT, PC, QTNL, TM,
TCKT, VP. Mỗi Ban nộp hồ sơ riêng, có người duyệt riêng, và không được đọc mục
tiêu của Ban khác. Đó là hành vi của một **đơn vị báo cáo**, không phải của một
nhãn phân loại.

D37 nói: *"Dự án / phòng ban khi cần sẽ là **chiều trong dimension registry
(D1)**, **không bao giờ là dòng trong bảng `entity`**."* Đọc thẳng thì quyết định
hôm nay đi ngược nó.

**Quyết định.** `entity_type = 'BRANCH'` nghĩa là: **một đơn vị báo cáo nằm trong
pháp nhân công ty mẹ, nộp hồ sơ và được duyệt như một đơn vị thành viên, nhưng
không phải một pháp nhân riêng.** Giá trị này đã nằm trong CHECK của `entity` từ
`0002` mà **chưa có quyết định nào định nghĩa** — đây là định nghĩa đó.

Ràng buộc đi kèm, không thương lượng:

1. `entity_edge` của một `BRANCH` **luôn** là `ownership_pct = 100`,
   `method = 'FULL'`, cha là `PARENT`. Ép bằng CHECK ở migration của round 1.
2. `BRANCH` **không tham gia hợp nhất tài chính**. Không có `consolidation_input`
   nào trỏ vào một `BRANCH`. Cụm dòng tiền không đổi một dòng nào.
3. Phân rã **dự án** vẫn ngoài phạm vi, vẫn là chiều, và D37 vẫn nguyên vẹn về
   điểm đó.

**Vì sao đây là bổ sung chứ không phải phá luật.** Lý do D37 nêu ra không phải
"phòng ban không được nộp báo cáo" mà là: *"nhét dự án vào `entity` để nó
roll-up được là lối tắt hấp dẫn và nó phá D2: `ownership_pct` và
`hierarchy_version` **vô nghĩa** với một dự án."* Với một Ban của công ty mẹ,
`ownership_pct = 100 / FULL` **có nghĩa** và đúng theo nghĩa đen. Và ràng buộc 2
xoá hẳn cái động cơ mà D37 sợ: `BRANCH` vào `entity` **không phải** để nó
roll-up.

**Cái giá, ghi ra vì nó có thật.** `entity` giờ mang hai loại vật khác nhau —
pháp nhân và bộ phận — và một truy vấn viết cẩu thả sẽ trộn chúng. Đó là lý do
ràng buộc 2 là CHECK và fixture, không phải một dòng văn xuôi. Fixture bắt buộc:
tạo `consolidation_input` trỏ vào một `BRANCH` phải **đỏ**.

**Cái này không quyết:**
- Ban có cây nội bộ (phòng trong Ban) — vẫn ngoài phạm vi, và khi cần vẫn là chiều.
- `BRANCH` có xuất hiện trong biểu mẫu dòng tiền không — **không**, và không có
  round nào được thêm mà không quay lại quyết định này.
- Số 10 Ban là số của PTSC hôm nay; nó là dữ liệu, không phải hằng số trong mã.

---

### D70 — ba gói `@univerjs/*` cho data validation, và vì sao không tự viết dropdown

**Founder chốt ngày 2026-09-10. Mở khoá round M1b của
`SPEC-MUC-TIEU-ATCL-2026-09-09.md`.**

Biểu mẫu Báo cáo Mục tiêu có bốn cột chọn từ danh mục: mục tiêu cấp 1/2/3 ở biểu
mẫu đăng ký, và tình trạng ở biểu mẫu kết quả. `packages/grid` hôm nay có mười
gói Univer và **không gói nào là data-validation**; dropdown của Univer nằm ở
`@univerjs/sheets-data-validation` và `-ui`. Thêm gói là **Ask first**.

**Quyết định.** Thêm `@univerjs/sheets-data-validation` và
`@univerjs/sheets-data-validation-ui`, **ghim đúng `0.25.1`** như mười gói còn
lại, vào `packages/grid`.

**Số liệu spike ngày 2026-09-10 — tra registry, không cài, không đụng lockfile:**

| | |
|---|---|
| Hai gói đích ở `0.25.1` | có, cả hai **Apache-2.0** |
| Phụ thuộc kéo theo | `protocol`, `data-validation`, `sheets-numfmt`, `sheets-formula-ui` — đều `0.25.1`, đều Apache-2.0; `icons@1.4.0` là **MIT** |
| Đã nằm sẵn trong lockfile | `protocol` và `icons` — đã là phụ thuộc gián tiếp |
| **Thực sự mới với cây** | **ba** gói |
| `licence-check` | mọi giấy phép trong allowlist (Apache-2.0, MIT) |
| `dep-check` | cấm `@univerjs-pro/*`; đây là `@univerjs/*` |
| Rule #7 | dropdown sống trong `packages/grid`, một trong hai gói được phép import Univer |

**Vì sao không tự viết.** Một widget tự nuôi bên trong lưới Univer phải tự lo
định vị theo ô, cuộn, bàn phím, và trạng thái sửa ô — bốn thứ mà chính plugin đã
làm và đã đi cùng phiên bản engine. Cái giá của (a) là ba tên gói; cái giá của
(b) là một mặt UI mình sở hữu vĩnh viễn, trong package khó test nhất dự án.

**Cái này khác D63 ở một điểm quan trọng.** D63 phê chuẩn hai gói Univer **sau
khi chúng đã merge**, và nói rõ đó là ngoại lệ một lần. Đây là duyệt **trước**,
với số đo trước, và đó là hình dạng đúng — D63 tồn tại để nói rằng hình dạng kia
thì không.

**Cái này không quyết:** plugin có gắn được vào instance `native-instance.ts`
đang dựng không, và có chạy headless trong vitest không. **Chưa ai đo** — cần cài
thật, và round M1c phải trả lời bằng một fixture chứ không bằng lập luận. Nếu nó
không gắn được, quay lại quyết định này chứ không tự chuyển sang (b) giữa round.

**Cái này cũng không quyết:** `CellDef` (`packages/calc-engine/src/types.ts:108`)
chưa có trường từ vựng, và `catalogueIndicatorSchema`
(`packages/shared/src/catalogue.ts:8-19`) chưa lộ `dimensionId` hay member nào.
Hai chỗ đó là phần việc của M1c, không phải hệ quả tự động của quyết định này.

### D71 — sổ đăng ký thứ hai của cùng đơn vị/năm **nối thêm theo khoá**, và "Ban đầu mối" là một cột

**Founder chốt ngày 2026-09-11, trước khi giao round M4b
(`BRIEF-M4b.md` v2). Hai quyết định, cùng một round.**

**A — hình chiếu của sổ đăng ký nối thêm theo khoá.** Khi sổ của một đơn vị cho
một năm được duyệt cuối mà đơn vị đó đã có dòng chiếu cho năm ấy, mỗi cặp
`(mã, chỉ số)` mới được **thêm vào**, còn **một cặp đã tồn tại thì cả lần duyệt bị
từ chối** — `OBJECTIVE_REGISTER_KEY_CONFLICT` (409), nêu tên các cặp, không ghi dở
dòng nào. Phạm vi chiếu `(tenant, collection, entity, period)` được khoá bằng
advisory lock theo transaction trước khi đọc, vì `withTransaction` là READ
COMMITTED không khoá gì và "kiểm trước rồi ghi" không có khoá là race.

**Cái giá, nói thẳng: năm pilot không sửa được sổ đã duyệt.** `revise()`
(`commit.service.ts:1370`) **từ chối mở** phiên bản sửa đổi của một sổ đăng ký —
`OBJECTIVE_REGISTER_REVISION_UNSUPPORTED` (409) — trước khi tạo bản kế tiếp, nên sổ
đã duyệt vẫn là bản hiện hành. Sửa một lỗi gõ trong sổ đã duyệt không có đường đi
năm nay.

*Sửa ngày 2026-09-11, sau review vòng hai của `BRIEF-M4b`:* bản đầu của đoạn này
viết rằng revision tự bị chặn vì lần duyệt của nó lặp lại khoá. Sai: bản kế tiếp là
`DRAFT` và các ô chép sang **sửa được** (`submission.repository.ts:1451`,
`patchDraftCells` ở `:1796`), nên đơn vị xoá hoặc đổi hết dòng cũ, nộp toàn khoá mới,
và lần duyệt **nối thêm** cạnh hình chiếu cũ. Chặn ở cửa chứ không chặn lúc duyệt,
vì chặn lúc duyệt để lại cho đơn vị một bản sửa đổi mở mãi không duyệt được, và sổ
đã duyệt thì không còn là bản hiện hành. Quyết định A không đổi — đây là cơ chế làm
cho câu "không hỗ trợ revision" thành sự thật.

**Phương án đã cân nhắc và loại — thay thế.** Xoá hình chiếu của đơn vị rồi ghi lại
thì làm được revision, nhưng (1) phá đăng ký bổ sung giữa năm mà spec §2.2 yêu cầu —
một sổ bổ sung sẽ xoá sạch mục tiêu gốc; (2) xoá những `record` mà biểu mẫu kết quả
đã phát hành vẫn trỏ tới qua tuple. Muốn phân biệt revision với bổ sung thì phải biết
submission nào đã ghi từng record, và `record` không có cột đó — thêm là một
migration. Nếu năm sau cần sửa sổ đã duyệt, quyết định này mở lại **cùng với** cột
nguồn đó, không thay nó bằng một luật ở tầng ứng dụng.

**Chưa có cơ chế *được thiết kế* cho sổ bổ sung, nhưng đã có một đường dẫn tới
sổ thứ hai.** `submission` là duy nhất theo từng phiên bản template
(`0009_submission_versions_and_consolidation.sql:41`) và issuance nhận phiên bản cần
phát hành (`issuance.repository.ts:161`), chỉ bỏ qua ô đã có của chính phiên bản đó
(`:307`), nên phát hành phiên bản thứ hai của template
sổ đăng ký cho một năm đã có sổ sẽ cho mỗi đơn vị một sổ thứ hai. "Nối thêm theo
khoá" là thứ đường đó nhận được. (Bản đầu viết "chưa có cơ chế nào" — không chính
xác.)

**B — "Ban đầu mối" là cột thứ chín của sổ, chữ tự do, bắt buộc**, chiếu vào field
`owner_department`. `BRIEF-M4` và `BRIEF-M4b` v1 đều đã bỏ nó với lý lẽ "chủ sở hữu
chính là đơn vị nộp hồ sơ", và lý lẽ đó sai: sổ đăng ký thật của khách có cột **"Ban
Đầu mối"** cạnh **"Ban/Đơn vị phối hợp"**, và hướng dẫn của ATCL định nghĩa đoạn giữa
của mã là *"Mã Ban/Đơn Vị đảm nhận (phối hợp)"* — Ban đầu mối có thể khác đơn vị báo
cáo dòng đó. Chữ tự do như §1.1 viết; workbook cũng có bảng danh mục Ban/Đơn vị, và
một dropdown trên đó sẽ tốt hơn, nhưng đó là một dimension chưa ai thiết kế. **Bắt
buộc** vì mục tiêu nào cũng có Ban đầu mối — nếu ATCL nói được để trống, đó là một
dòng trong danh sách cột bắt buộc.

### D72 — grain của binding có thể nằm **bên trong** kỳ của hồ sơ

**Founder chốt ngày 2026-09-13, trước round M5a.** Biểu mẫu kết quả là hồ sơ
`QUARTER`, nhưng hai dải "kết quả" và "tình trạng" có ba cột theo từng tháng.
`period_offset` hiện tại chỉ bước trên các kỳ cùng grain với hồ sơ
(`period-coordinate.ts:5-20,60-96`), nên `[0,1,2]` trên Q1 có nghĩa Q1/Q2/Q3,
không phải tháng 1/2/3. Bộ sinh không được vá nghĩa này bằng mã kỳ hay ngày tháng
đặc thù.

**Quyết định:** thêm `cell_binding.period_grain`, nullable, với cùng miền
`DAY | MONTH | QUARTER | YEAR` của `period.grain`.

- `NULL` giữ nguyên toàn bộ nghĩa D10: `period_offset` bước trong dãy kỳ cùng
  grain với kỳ hồ sơ, kể cả đi sang năm khác.
- Khác `NULL` nghĩa là lấy các kỳ có đúng grain đó **nằm trong cây con của kỳ hồ
  sơ**, sắp theo `start_date, period_id`, rồi chọn phần tử zero-based bằng
  `period_offset`. Chính kỳ hồ sơ được tính là độ sâu 0, nên grain bằng grain hồ
  sơ chỉ có offset 0; grain lớn hơn hoặc không nằm dưới nó không tìm thấy.
- Cây con được đi bằng `parent_period_id`, với `tenant_id` ở mọi nhánh. Schema
  hiện chỉ FK `parent_period_id` theo một cột, nên dữ liệu xấu có thể trỏ qua
  tenant; resolver không được tin FK thay cho ranh giới tenant.
- Offset không tìm thấy vẫn dùng lỗi đang có `PERIOD_OFFSET_OUT_OF_RANGE`. Ví dụ
  Q1 + `MONTH` + 3 phải lỗi, không được trượt sang tháng 4.

`period_grain` là **hằng số của declaration/band**, không phải một trục band.
Nó đi qua wire contract, band expansion, persistence, materialisation metadata,
resolver fact và cell history. Hai người dùng SQL tiếp tục dùng chung
`periodCoordinateCtes`; tách một bản đọc và một bản ghi sẽ mở lại lỗi hai nghĩa
mà helper hiện tại đóng.

**Cái giá:** một cột nullable và một nhánh recursive CTE trong resolver. Đổi lại,
biểu mẫu quý có địa chỉ tháng thật sự, còn mọi template dòng tiền hiện hữu có
`NULL` nên giữ nguyên byte-for-byte về nghĩa. Round M5 tách thành M5a (cơ chế này,
vùng nguy hiểm) rồi M5b (bộ sinh); không giao bộ sinh trên một toạ độ kỳ sai.

### D73 — bộ sinh kết quả dùng draft có sẵn và phát hành đúng một đầu mối

**CTO ruling ngày 2026-09-14, theo chỉ đạo của founder hoàn tất M5 và mở round
tiếp theo.** Bản thiết kế nói
M5b không có vùng nguy hiểm, nhưng câu đó không thể thực hiện: danh sách dòng chỉ
có trong `record`/`record_value`/`dim_tuple`, năm indicator kết quả chưa tồn tại,
và `POST /issuances` hiện luôn phát cho toàn bộ cây cùng một hồ sơ
`CONSOLIDATED`. Một bộ sinh không đọc sổ hoặc phát template riêng của đơn vị A
cho mọi đơn vị là dữ liệu sai, không phải một phiên bản nhỏ hơn của tính năng.

**Quyết định:**

- Người Ban TCKT tạo template và draft bằng màn hình tác giả đang có. M5b thêm
  hành động trên chính draft đó: chọn đầu mối và quý, đọc hình chiếu sổ của năm
  cha, dựng document, rồi publish qua đúng `BindingService`. Bộ sinh không tạo
  một đường publish thứ hai và không tự phát minh code/template id.
- Nguồn chỉ hợp lệ khi có hồ sơ `OBJECTIVE_REGISTER`, `UNIT`, `APPROVED` của đúng
  tenant, đầu mối và kỳ năm. Dòng sinh lấy từ collection `objective`; một mã với
  hai chỉ số là hai record và hai dòng. Không đọc lại workbook đăng ký.
- Seed thêm đúng năm indicator phi số: `OBJ_RESULT`, `OBJ_STATUS`,
  `OBJ_MILESTONE`, `OBJ_EXPLANATION`, `OBJ_EVIDENCE`. Chỉ `OBJ_STATUS` là
  `MEMBER` và trỏ `objective_status`; bốn cái còn lại là `TEXT`. Cả năm dùng
  `NONE` + `INPUT_ONLY`.
- `POST /issuances` nhận thêm `entityId` tuỳ chọn. Có trường này thì repository
  chỉ phát đúng một `UNIT` nằm trong hierarchy version đã chọn và không tạo
  `CONSOLIDATED`; thiếu trường thì hành vi hiện hành giữ nguyên. Sinh/publish và
  issuance là hai hành động có thể retry riêng, không giả vờ là một transaction
  xuyên qua file store và PostgreSQL.
- M5b vì vậy có hai vùng phải review từng dòng: `packages/db/src/seed.ts` và
  `apps/api/src/data/`. Không đổi state machine duyệt, không đụng consolidation
  hay report. Ruling ban đầu "không migration" chỉ giữ nguyên cho pass đầu của
  M5b; nó không thể đóng lỗ hổng issuance được phát hiện sau UAT.

**Bổ sung CTO/founder ngày 2026-09-15 — scope phát hành phải được lưu, không
được suy ra từ bộ nhớ tiến trình.** M5b được phép thêm đúng một quan hệ
`template_version_issuance_scope(tv_id, tenant_id, entity_id, period_id)` trong
migration mới. Publisher ghi đúng một dòng scope trong cùng transaction với
route, binding và trạng thái `PUBLISHED`; row là append-only đối với
`tide_app` (chỉ `SELECT` và `INSERT`). Issuance của template có scope bắt buộc
`entityId` và `periodId` trùng tuyệt đối; thiếu scope thì hành vi generic cũ
giữ nguyên. Foreign key ghép tenant là control, không dùng template code,
workbook JSON, `audit_log`, hay `template_issue` để mang scope. Đây là ngoại lệ
hẹp duy nhất đối với ràng buộc không migration của pass đầu; migration `0033`
và `ERD.md` là nguồn chuẩn của shape này. Quyền `INSERT` không được phép trở
thành đường gắn scope muộn cho một version đã publish: migration `0034` dùng
trigger D7 hiện có để chỉ nhận scope khi version còn `DRAFT`; sau đó cả row lẫn
việc row có tồn tại hay không đều bất biến với runtime.

**Giá phải trả:** M5b lớn hơn một pure generator, nhưng kết quả có người dùng,
nguồn được chứng minh đã duyệt, và template riêng không thể bị phát nhầm cho 26
đầu mối khác. Tách phần phát hành sang M6 chỉ chuyển lỗi dữ liệu sang đúng vòng
delivery, nơi sửa nó sẽ quá muộn.

### D74 — báo cáo mục tiêu quý đọc ô đã duyệt, không dựng một fact store thứ hai

**CTO ruling ngày 2026-09-15 để mở M6.** Thiết kế §5 ghi URL minh hoạ bằng
`period=2026-Q1`, nhưng mọi report và issuance hiện hành đi bằng identity
`periodId + scenarioId`; bỏ scenario sẽ trộn hai kịch bản khi kịch bản thứ hai
xuất hiện. M5b cũng cố ý không ghi năm indicator phi số vào `fact_value`: chính
`submission_cell_value` đã được trigger `0027` đóng băng sau khi nộp, còn
`approval.rendered_hash` bao phủ nội dung được duyệt.

**Quyết định:** `GET /reports/objectives` nhận `periodId`, `scenarioId` và
`entityId` tuỳ chọn, trả lại `periodCode` cho màn hình. Nó nhận diện đúng result
template bằng `template_version_issuance_scope`, chỉ đọc `UNIT + APPROVED +
is_current`, và tìm cột quý bằng metadata binding `period_grain='MONTH' /
period_offset=2`, không bằng địa chỉ `O` hay parse workbook JSON. Mỗi
`(objective code, measure)` là một dòng và một đơn vị đếm. Kết quả, tình trạng
và giải trình đến từ `submission_cell_value`; mã, chỉ số và liên kết TCT đến từ
hình chiếu `record` cùng tuple của dòng. Tình trạng rỗng được phân loại là
`Chưa đánh giá` chỉ trong báo cáo, không ghi ngược dữ liệu.

Tỷ lệ liên kết là `số dòng có tct_objective_link / số dòng kết quả đã duyệt`
trong đúng phạm vi đang xem. Đơn vị chỉ thấy chính nó; parent được xem toàn bộ
hoặc lọc một đơn vị. Bộ đếm sáu tình trạng, tỷ lệ, danh sách cần chú ý và mọi
con số tổng đều được tính **sau** bộ lọc này. Đơn vị chưa có hồ sơ, còn DRAFT,
RETURNED hoặc CANCELLED là `NOT_SUBMITTED`; SUBMITTED, PROCESSING hoặc
UNDER_REVIEW là `NOT_APPROVED`.

M6 không ghi bảng nào, không tạo consolidation, không sửa approval state
machine và không thêm migration. Bốn chân delivery đi qua ingress: publish sổ
đăng ký; sinh/publish result; đọc report; và chuỗi định tính đi từ nhập đến
duyệt rồi xuất XLSX còn nguyên văn.

**Giá phải trả:** contract dùng UUID thay vì URL minh hoạ dễ đọc bằng mắt, và
`Chưa đánh giá` gộp cả lựa chọn rõ ràng lẫn ô chưa nhập. Đổi hai nghĩa đó sau
này là thay đổi report contract nhìn thấy được, nhưng không cần di trú dữ liệu.

### D75 — hạn nộp báo cáo kết quả quý là cuối tháng kế tiếp, gắn vào phạm vi phát hành

**Founder chốt ngày 2026-09-25:** báo cáo kết quả mục tiêu quý có hạn là **ngày
cuối của tháng liền sau quý** — quý 3 hạn 31/10. Trước đó mọi lần phát hành tính
`due_at` = ngày đầu kỳ + `sla_hours` của bước 1 trong `workflow_route`; đúng cho
biểu mẫu dự báo (nộp trước kỳ), sai cho báo cáo về một kỳ đã qua. Đo trên bản
sao DB di trú: kết quả Q3 phát hành ngày 25/09 có hạn 08/07/2026, tức quá hạn
ngay khi sinh ra.

**Quyết định (DL1):** một phiên bản biểu mẫu có dòng trong
`template_version_issuance_scope` (0033, chỉ bộ sinh kết quả D73 ghi) được tính
hạn theo quy tắc mới; mọi phiên bản không có phạm vi giữ nguyên đầu kỳ + SLA.
Thời điểm là **23:59:59 giờ Việt Nam** của ngày đó, vì SPA định dạng ngày theo
múi giờ trình duyệt. Không lùi/tiến khi rơi vào cuối tuần hay ngày lễ — 31/10/2026
là thứ Bảy và founder đã gọi đúng ngày đó. Lịch làm việc vẫn phải phủ từ đầu kỳ
đến ngày hạn, nếu không phát hành bị từ chối `CALENDAR_UNAVAILABLE`, vì bảng tiến
độ ném lỗi khi khoảng tới hạn chưa có lịch. Hệ quả: kết quả Q4/2026 (hạn
31/01/2027) chưa phát hành được cho tới khi có lịch 2027 thật.

**Vì sao không thêm cột:** cột `due_rule` trên `workflow_route` là dạng tổng quát,
nhưng cần migration, backfill route dưới các phiên bản đã `PUBLISHED`, và sửa bộ
sinh — cho một quy tắc mà hôm nay chỉ có một loại biểu mẫu dùng.

**Giá phải trả:** "có phạm vi phát hành" đang được dùng làm nghĩa "báo cáo kết
quả quý". Khi xuất hiện loại biểu mẫu có phạm vi mà cần hạn khác, nhánh này
chuyển thành cột. Hai quy ước múi giờ cùng tồn tại trong `due_at`: đường SLA cũ
coi giờ hành chính là UTC (`working-calendar.ts`), là lỗi riêng chưa sửa. Và hạn
31/01 của quý 4 sẽ rơi vào Tết năm 2028 — founder mới xem ví dụ thứ Bảy, chưa xem
trường hợp Tết.

### D76 — object store đích là Ceph RGW của khách; fixture dev/CI là chính Ceph RGW

**Founder xác nhận ngày 2026-09-25:** PTSC đã chuyển object storage từ MinIO sang
**Ceph RGW**. Cùng tuần, MinIO rút image công khai (Docker Hub khoảng 11/09,
quay.io khoảng 25/09), làm job delivery của CI đỏ ở preflight F74. Sản phẩm
chưa bao giờ đóng gói MinIO — chart không triển khai nó — nên đây là chuyện
**đích triển khai** và **fixture kiểm thử**, không phải chuyện code.

**Quyết định (OS1, merge `ab61af8`):** API giữ nguyên, nói S3 qua SDK `minio`
(D55); giá trị driver `minio` và các biến `EXPORT_S3_*` là tên SDK, là hợp đồng
của chart, không đổi. Fixture ở cả ba bề mặt (Compose, Kubernetes, `ci.yml`) là
**Ceph RGW v19.2.3**, ghim theo digest index đa kiến trúc. Compose chạy BlueStore
trên một file trong volume nên stack của founder sống qua restart/stop/down;
Kubernetes và CI chạy memstore, dùng xong bỏ. Một job CI riêng chạy bài kiểm
tương thích sáu ca **qua chính lớp lưu trữ của sản phẩm** — cũng là bài sẽ chỉ
vào Ceph thật của khách khi triển khai.

**Vì sao chính Ceph chứ không phải SeaweedFS/Versity:** tiêu chí chọn được chốt
trước khi đo, Ceph là ứng viên đầu và đạt cả năm; kiểm với đúng loại server khách
chạy đáng giá hơn một server "tương thích S3" khác. **Giá phải trả:** image Ceph
nặng (khoảng 2 GB giải nén trên laptop, đo 26/09) và khởi động 8–25 s; một script bootstrap tự viết (`deploy/
object-store/bootstrap.sh`) dựng mon+mgr+osd+rgw trong một container — thứ Ceph
không hỗ trợ chính thức, nên nâng phiên bản Ceph phải chạy lại C6 và bài tương
thích. **Còn mở cho phần triển khai:** chart chưa có tham số CA nội bộ cho endpoint
HTTPS; câu hỏi gửi PTSC (endpoint, CA, path-style, zonegroup, ai tạo bucket và
cấp key).

### D77 — lịch làm việc là giờ Hà Nội; chỉ nạp ngày nghỉ đã có văn bản

**Bối cảnh (CAL1, 26/09/2026):** giờ hành chính trong `working_calendar` được seed
theo giờ Việt Nam nhưng đường tính hạn SLA đọc như UTC — mọi hạn trễ 7 giờ; bảng
tiến độ lấy "hôm nay" theo múi giờ phiên DB. Lịch seed thiếu ba ngày nghỉ 2026 và
dừng ở 31/12/2026, nên kỳ Q4/2026 (hạn 31/01/2027, D75) không phát hành được.

**Quyết định:** giờ trong `working_calendar` là giờ treo tường **Asia/Ho_Chi_Minh**;
mọi phép chuyển giữa ngày/giờ lịch và thời điểm đi qua đúng múi giờ đó
(`working-calendar.ts`, một hằng số dùng chung với D75), không bao giờ qua
`TimeZone` của phiên. Lịch chỉ nạp ngày nghỉ **đã có văn bản**: luật (1/1, 30/4,
1/5, 2/9 + một ngày liền kề, Giỗ Tổ, 24/11 từ 2026, nghỉ bù khi trùng cuối tuần)
và thông báo lịch nghỉ của Nhà nước. **Không** nạp ngày hoán đổi làm bù của công
chức (22/08 ↔ 31/08/2026): doanh nghiệp tự quyết, đang hỏi PTSC
(`CAU-HOI-PTSC-LUU-TRU-VA-LICH.md` phần B). Lịch dừng ở ngày cuối cùng mà mọi
ngày nghỉ đều đã biết — hiện là **31/01/2027**, vì Tết Đinh Mùi mới là tờ trình
(Bộ Nội vụ, 11/09/2026: 04–10/02/2027).

**Còn mở:** ngày ghi `CURRENT_DATE` vào `eval_context.today` của snapshot D7
(`submission.repository.ts:1688`) và `valid_from` ở `:2070` vẫn theo múi giờ
phiên — cùng loại lỗi, nằm trong vùng nguy hiểm D7, chưa sửa. Khi PTSC trả lời
phần B, lịch 2026–2027 có thể phải chỉnh theo thông báo nội bộ của họ.

### D78 — hạn nộp đăng ký mục tiêu: cuối quý đang chạy, không sớm hơn 31/3, không muộn hơn 31/12

**Bối cảnh (UAT 29/09/2026, G1):** mọi phiếu đăng ký mục tiêu 2026 trong demo có
hạn **09/01/2026 11:00** — đường "ngày đầu kỳ + SLA 48 giờ làm việc" áp cho kỳ
YEAR. Ban ATCL cần: bản đăng ký đầu năm hạn **31/3**; bản đăng ký bổ sung hạn
**cuối quý đang chạy** (founder, 29/09/2026).

**Quyết định:** với phiên bản thuộc template mã `OBJECTIVE_REGISTER` (cùng cách
nhận diện đã dùng ở `objective-result.repository.ts` và `binding.repository.ts`),
hạn là **23:59:59 Asia/Ho_Chi_Minh** của

`LEAST(GREATEST(ngày cuối quý chứa hôm nay, 31/3/Y), 31/12/Y)`

trong đó *hôm nay* là ngày Hà Nội của thời điểm phát hành và *Y* là năm của
`start_date` kỳ đăng ký. Hai quy tắc của founder là **một** công thức: mọi ngày
trong quý 1 có cuối quý là 31/3, nên "đầu năm hạn 31/3" và "bổ sung hạn cuối
quý" trùng nhau từ 1/1 đến 31/3. Không lùi theo cuối tuần hay ngày nghỉ, giống
D75. Lịch làm việc phải phủ từ `start_date` đến ngày hạn, nếu không
`CALENDAR_UNAVAILABLE`. Nhánh D75 (phiên bản có phạm vi phát hành) đứng trước;
mọi phiên bản khác giữ "đầu kỳ + SLA". Phiếu đã phát hành và phiếu nạp từ dữ liệu
cũ giữ nguyên `due_at`.

**Vì sao chặn 31/12/Y:** không có trần, đăng ký 2026 phát hành trong 2027 sẽ
đòi hạn 31/3/2027, vượt lịch (D77) và làm demo, CI cùng mọi fixture phát hành
đăng ký 2026 đỏ từ ngày 01/01/2027 — một quả mìn hẹn giờ theo đồng hồ. Có trần,
phiếu đó phát hành với hạn 31/12/Y, tức **đã quá hạn** ngay khi phát hành — nói
đúng sự thật là nộp trễ.

**Vì sao nhận diện bằng mã template:** cột `due_rule` là dạng tổng quát (xem
phần "vì sao không thêm cột" của D75), nhưng cần migration cho một biểu mẫu. Mã
`OBJECTIVE_REGISTER` đã là khoá nghiệp vụ ở hai repository.

**Giá phải trả:** phát hành cuối quý cho hạn rất ngắn — phát hành 30/9 lúc 23:00
thì còn 59 phút; người phát hành phải biết. Đăng ký 2027 không phát hành được
cho tới khi lịch phủ 31/3/2027 (chờ Tết Đinh Mùi chính thức, D77). Nhánh thứ ba
cùng dạng "nhận diện theo loại biểu mẫu" — khi có loại thứ ba cần hạn riêng, cả
hai nhánh chuyển thành cột.

### D79 — phiên bản không có quy trình duyệt nhận quy trình mặc định khi phát hành

**Bối cảnh (SR1, 29/09/2026):** mẫu biểu tạo mới trên màn hình không có dòng
`workflow_route`, nên "Phát hành kỳ" trả `ISSUANCE_NOT_FOUND`. SR1 đã cho phiên
bản sau kế thừa route của phiên bản trước; phiên bản đầu tiên thì không có gì để
kế thừa.

**Quyết định (founder chọn phương án A, 29/09/2026):** khi phát hành một phiên
bản **không** kèm nguồn route (`workflowRouteSourceTvId`), không có route riêng
và không có phiên bản trước nào có route, hệ thống ghi **một** dòng
`(1, UNIT_APPROVER, 48, TRUE)` — đúng dòng mà mọi mẫu biểu seed đang dùng.

**Vì sao ở lúc phát hành chứ không lúc tạo mẫu biểu:** mẫu biểu kết quả quý cũng
được tạo bằng `createTemplate`, rồi lúc phát hành chép route từ phiếu đăng ký
(`copyWorkflowRoute`), và hàm đó báo `TARGET_ROUTE_CONFLICT` nếu đích đã có route
khác nguồn. Gán mặc định lúc tạo sẽ làm hỏng việc sinh báo cáo kết quả mỗi khi
SLA của phiếu đăng ký khác 48. Lúc phát hành, nhánh có nguồn route đi trước nên
không bao giờ chạm tới mặc định.

**Route hôm nay mang gì:** chỉ bước 1 được đọc; `role_code` không được kiểm
(quyền duyệt theo đơn vị sở hữu, F58); `is_final` phải `TRUE`, nếu không hồ sơ
không bao giờ sang *Đã phê duyệt*; `sla_hours` là hạn nộp cho biểu mẫu không
thuộc D75/D78. Nên mặc định thực chất là **hạn 48 giờ làm việc từ đầu kỳ**.

**Giá phải trả:** đổi hạn của một biểu mẫu cụ thể phải sửa SQL, cho tới khi có ô
nhập SLA trên màn hình (phương án B, chưa làm). Route không biểu diễn duyệt nhiều
cấp — đừng hứa cấu hình nhiều cấp trên màn hình; đó là việc của máy trạng thái
`submission` (Ask first).
