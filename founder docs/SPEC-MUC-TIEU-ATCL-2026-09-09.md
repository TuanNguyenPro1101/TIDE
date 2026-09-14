# Thiết kế — Báo cáo Mục tiêu (Ban ATCL), biểu mẫu pilot đầu tiên

**Ngày:** 2026-09-09 · **Trạng thái:** đã thống nhất với founder qua 4 vòng trao đổi ngày 2026-09-09
**Đo đạc nguồn:** `founder docs/BIEU-MAU-MUC-TIEU-ATCL-2026-09-09.md`
**Tiền lệ được viện dẫn:** `apps/api/src/demo/publish.ts` · `apps/api/src/reports/liquidity-report.controller.ts` ·
`packages/db/migrations/0004_record_store.sql` · `0019_indicator_component_registry.sql` · `0025_approved_render_hash.sql`

Tài liệu này là **thiết kế**, không phải brief. Mỗi round có brief tiếng Anh riêng theo
`brief-language-check`; tài liệu này tiếng Việt theo `AGENTS.md` (*"Rationale docs stay Vietnamese"*).

---

## 0. Phạm vi và điều kiện đã chốt

| Câu | Quyết định của founder, 2026-09-09 |
|---|---|
| Biểu mẫu ATCL so với pilot dòng tiền | **Đi trước** |
| PTSC có biết đây là cụm nghiệp vụ khác (danh mục dùng lại 0%) | Có, chấp nhận |
| Quy mô pilot | **Cả 27 đầu mối** (10 Ban + 16 đơn vị + TCT) |
| Kỳ báo cáo | Quý, số của quý = **số của tháng cuối quý**. Hôm nay đó là phép chọn cột trong báo cáo §5; khi C8 tới và kết quả thành số thì nó là `indicator.agg_method = 'LAST'`, đã có trong schema từ `0013` |
| Một mã mục tiêu mang nhiều chỉ số | **Có** |
| Sổ đăng ký | **Đăng ký lại mỗi năm** |
| Ban chức năng | `entity_type = 'BRANCH'` |
| Phương án kiến trúc | **C — lai**: sổ đăng ký ở record store, kết quả đi qua lớp lưới |
| Sổ đăng ký có bước duyệt | **Có** |
| Gán kiểu cho kết quả (C8) · tự đánh giá đạt/không đạt (C9) | Chưa cần, tương lai sẽ có |
| Danh mục tình trạng | Giữ nguyên 6 giá trị |
| Đính kèm minh chứng | Văn xuôi, không phải file |
| Mức ép nối lên mục tiêu cấp 4 TCT (D15) | **Cảnh báo** cho năm pilot |
| Hạn ATCL chốt sổ đăng ký hằng năm | **31/3** |
| Di trú Q1/Q2 lịch sử | **Best guess theo quy tắc §8.1, ATCL kiểm lại qua báo cáo đối chiếu** |

**Mâu thuẫn đã nêu và founder đã quyết:** `PTSC-Dinh-vi-Pham-vi-GD1.md` §2.2 xếp *"KPI, OKR của các
Ban chức năng khác"* vào Giai đoạn 3, và §4 định nghĩa nghiệm thu Giai đoạn 1 bằng kịch bản dòng
tiền. Quyết định đi trước với ATCL **làm sai lệch §4**. `ROADMAP.md` đã cập nhật lên **v0.4**
(2026-09-09) và nguyên tắc 5 của nó được sửa: mỗi cụm nghiệp vụ có kịch bản nghiệm thu riêng. Còn
`PTSC-Dinh-vi-Pham-vi-GD1.md` là **tài liệu khách hàng đọc**, nên câu chữ trong đó do founder viết,
không phải việc kỹ thuật của thiết kế này. Xem §8.2 mục 4.

**Mâu thuẫn thứ hai đã nêu và founder đã quyết:** `ENGINEERING-DECISIONS.md` **D37** nói phòng ban là
*chiều*, không bao giờ là dòng trong `entity`. Quyết định `BRANCH` đi ngược D37. Lý do D37 đưa ra là
*"`ownership_pct` và `hierarchy_version` vô nghĩa với một dự án"* — với một Ban của công ty mẹ,
`ownership_pct = 100 / method = FULL` có nghĩa, và biểu mẫu này không hợp nhất tài chính. Giá trị
`BRANCH` đã nằm trong CHECK của `entity` từ `0002` mà chưa có quyết định nào định nghĩa nó — **đã
viết: `ENGINEERING-DECISIONS.md` D69** (2026-09-09), kèm ba ràng buộc bắt buộc:
`ownership_pct = 100 / FULL` ép bằng CHECK · **không `consolidation_input` nào được trỏ vào một
`BRANCH`**, có fixture bắt phải đỏ · phân rã dự án vẫn là chiều, D37 nguyên vẹn về điểm đó.

---

## 1. Mô hình dữ liệu

### 1.1 Sổ đăng ký — `collection` tên `objective`

Mỗi **(mục tiêu × chỉ số)** là một `record`:

| Thành phần | Giá trị |
|---|---|
| `entity_id` | Ban (`BRANCH`) hoặc Đơn vị (`MEMBER_UNIT`) hoặc TCT (`PARENT`) |
| `period_id` | kỳ grain `YEAR`, ví dụ `2026` |
| `dim_tuple_id` | `{objective: <mã>, measure: <mã chỉ số>}` — **`arity = 2`** |
| `business_key` | `'<mã mục tiêu>:<mã chỉ số>'`, ví dụ `TC-GS-01:DOANH_THU` |

`collection_field`:

| `code` | `data_type` | Ghi chú |
|---|---|---|
| `objective_code` | `TEXT` | `TC-GS-01`. Bản sao đọc được của thành phần `objective` trong tuple |
| `owner_department` | `TEXT` | Ban đầu mối |
| `level_1` / `level_2` / `level_3` | `MEMBER` → ba `dimension` tương ứng | Nguồn dropdown |
| `tct_objective_link` | `TEXT`, cho phép rỗng | Mục tiêu cấp 4 TCT |
| `detail` | `TEXT` | Chi tiết cấp BCN/ĐV |
| `target_text` | `TEXT` | Chỉ tiêu, văn xuôi. C8/C9 sẽ bổ sung `target_op`/`target_num`/`target_unit` sau |

**Vì sao mục tiêu và chỉ số nằm trong `dim_tuple`, không phải trong một trường thường.**
Vì đó là **danh tính của dòng**, và danh tính phải giống nhau ở cả hai phía. Biểu mẫu kết quả có N
dòng dùng chung một indicator `OBJ_RESULT`; nếu tuple không phân biệt chúng thì 20 mục tiêu của một
đơn vị cùng ghi vào một toạ độ `(indicator, entity, period)` và chỉ còn lại một. D43 nói đúng việc
này: *"Lập luận quyết định là DANH TÍNH, không phải tính toàn vẹn"* — toạ độ phải so sánh và đánh chỉ
mục được, và `dim_tuple_member` có khoá ngoại thật tới `dimension_member`.

Hệ quả: cần hai `dimension` mới — `objective` (member là mã mục tiêu) và `objective_measure`. Member
của `objective` được tạo khi sổ đăng ký được **duyệt**, không phải khi đơn vị gõ. Mã lặp lại qua các
năm không sao: `record.period_id` (grain `YEAR`) và `fact_value.period_id` (grain `MONTH`) đã phân
biệt chúng.

**Đã cân nhắc và loại — `component_key`.** `0019` nói rõ `fact_cell` **cộng** các component sống của
một indicator. Hai mục tiêu không phải hai thành phần của một con số; cộng chúng là sai.

**Đã cân nhắc và hoãn — `measure` như một trường `MEMBER` song song.** Resolver `AGG` lọc chiều qua
`collection_field` có `data_type = 'MEMBER'` rồi join `record_value.value_member`
(`binding.repository.ts:910-935`); nó **không đọc `record.dim_tuple_id`** bao giờ. Nên một biểu mẫu
tương lai muốn `AGG` theo chỉ số sẽ cần trường `MEMBER` song song với tuple. Pilot không dùng `AGG`,
nên không xây bây giờ — ghi lại để lần sau không ai phải tìm lại.

**Vì sao mã chỉ số là từ vựng đã đăng ký chứ không phải chữ tự do.** `0019` đã học bài này ở phía
fact: một `component_key` phải là từ vựng đã đăng ký, *"vì hai cách viết của một thành phần không làm
mất một con số — chúng nhân đôi nó."* `dimension_member` có `UNIQUE (dimension_id, code)`; ATCL khai
báo danh mục chỉ số, đơn vị chỉ được chọn.

### 1.2 Thay đổi schema thứ nhất — `record.business_key`

`record` hôm nay không có ràng buộc duy nhất nào trên toạ độ. Ràng buộc hiển nhiên —
`UNIQUE (tenant_id, collection_id, entity_id, period_id, dim_tuple_id)` — **sai**: `AGG` tồn tại để
cộng **nhiều** record ở cùng một toạ độ (`0004`, ví dụ `planned_disbursement`), nên một unique index
toàn cục sẽ cấm đúng hình dạng mà record store được dựng lên để phục vụ.

Tính duy nhất là thuộc tính của **từng collection**, không phải của bảng. Ba cách diễn đạt điều đó:

| Cách | Kết luận |
|---|---|
| Partial index theo `collection_id` literal | **Loại** — phải nhét UUID dữ liệu vào migration, và UUID sinh bởi `gen_random_uuid()` khác nhau mỗi lần cài |
| Cờ trong `collection.config`, chặn ở repository | **Loại** — D43: *"chặn ở tầng truy cập dữ liệu là lời hứa, khoá ngoại là biện pháp"*. Seed, script di trú và round sau không đi qua repository |
| **`business_key` + partial unique index** | **Chọn** |

```sql
-- up
ALTER TABLE record ADD COLUMN business_key TEXT;

CREATE UNIQUE INDEX record_business_key_uq
  ON record (tenant_id, collection_id, entity_id, period_id, business_key)
  WHERE business_key IS NOT NULL;

-- down
DROP INDEX record_business_key_uq;
ALTER TABLE record DROP COLUMN business_key;
```

Collection nào cần tính duy nhất thì đặt khoá; collection nào là danh sách (`planned_disbursement`)
để `NULL` và index không đụng tới.

**Giá của việc không làm:** đúng lỗi đang có trong file Excel, có quy trình bọc quanh — 47/493 mã ở
Q1 và 60/442 mã ở Q2 hiện tồn tại ở nhiều khối rời nhau. Một mục tiêu đăng ký hai lần ⇒ biểu mẫu kết
quả sinh hai dòng giống hệt ⇒ báo cáo hai lần cho một mục tiêu, không ai nhìn ra.

### 1.3 Thay đổi schema thứ hai — `indicator.value_type` nhận kiểu phi số

`indicator.value_type` hiện là `CHECK (value_type IN ('MONEY','RATIO','QUANTITY','COUNT'))` — bốn giá
trị đều là số. Biểu mẫu mục tiêu có 9 ô nhập mỗi dòng và **nhiều nhất 3 ô là số**.

Hai luật hiện hành cộng lại cấm ô chữ, và **kho lưu không phải chỗ vướng**:

- `binding.service.ts:862` — `editableNow = Boolean(binding && …)`. Ô không có binding thì
  `locked: true`; người dùng không gõ vào được.
- `commit.service.ts:191` — `numericValue()` ném `VALUE_INVALID` với bất cứ thứ gì không phải số hữu
  hạn, và mọi binding `WRITE`/`INPUT` đi qua nó lúc duyệt.

Nới CHECK thêm `'TEXT'`, và ở đường duyệt: binding có indicator định tính **không ghi vào
`fact_value`** và **không gọi `numericValue`**. (`'MEMBER'` sang M1b, `'DATE'` bỏ — xem ba đính chính
ngay dưới.)

**Ba đính chính, do vòng review brief tìm ra ngày 2026-09-10.** Review trả `NO-GO` cho cả hai brief
với **mười một blocker**, và cả mười một đều đứng khi mở file kiểm lại.

**(a) `numberFormat` là lời khẳng định "ô này là số", và `packages/grid` tin nó.**
`binding.service.ts:867` gắn `numberFormat` cho mọi ô có binding; grid lưu mọi ô có format qua
`numericCellValue` (`native-instance.ts:151`), liệt kê nó vào `numericFormats` (`:483`), và **hoàn tác
một lần gõ không parse được thành số** (`:376`). Nên **ô định tính không được mang `numberFormat`**,
kể cả `'@'` — thay vì thêm định dạng, phải **thôi gắn** định dạng. Đây là đính chính nặng nhất: bản
kế hoạch đầu sẽ ship một bộ test API xanh trên một biểu mẫu không ai gõ chữ vào được, đúng thứ
`AGENTS.md` gọi là *"một bộ test xanh không phải bằng chứng con người dùng được thứ đó"*. Không tìm
ra bằng đọc `apps/api`; phải mở `packages/grid`.

**(b) `'MEMBER'` và `indicator.dimension_id` tách thành round riêng — M1b.** Validator `MEMBER` phải
đối chiếu với danh mục nào? `indicator` không có cột nào nói điều đó, và cả `IndicatorRecord`
(`types.ts:132-139`) lẫn `getIndicators` (`binding.repository.ts:214-234`) đều không mang nó — nên
việc này đòi sửa `apps/api/src/data/`, **một vùng nguy hiểm thứ hai**, trong một round mà danh sách
ngoài phạm vi của chính nó cấm đụng vào. Nặng hơn: hôm nay **không có gì render nổi một dropdown
member** — `CellDef` không có trường từ vựng (`packages/calc-engine/src/types.ts:108`), catalogue
không lộ member nào (`packages/shared/src/catalogue.ts:8`) — **và không round nào trong bảng §7 nhận
phần đó**. M1b nhận trọn: cột, validator, catalogue, dropdown, i18n.

**(c) `'DATE'` bỏ hẳn.** Không có `numberFormat` thì một indicator `DATE` hành xử y hệt `TEXT`; không
gì trong round phân biệt được hai cái. Một năng lực chưa ai xem nó chạy thì không phải năng lực.

**Hai điều phải cấm:**

- `agg_method` của indicator phi số **phải** là `'NONE'`. Rule #4 bắt trường này phải có; `'NONE'` là
  câu trả lời trung thực, khác hẳn "để trống". Ép bằng CHECK trên `indicator`.
- Indicator phi số **không được** bind với `entity_scope` khác `'SELF'` — `CHILDREN` trên ô chữ nghĩa
  là cộng chữ. CHECK không làm được vì chéo bảng ⇒ **validator lúc publish**, ghi `template_issue`
  severity `ERROR`.

**Đã bác bỏ:** mã hoá 6 giá trị tình trạng thành số 1–6 rồi hiển thị bằng định dạng. Bản Excel xuất
ra sẽ ghi `3` chứ không ghi `Đạt`; người đọc tài chính không kiểm được; phạm D29.

### 1.4 Thay đổi thứ ba — trục band `dimTupleId`

`publishBindingBandAxisSchema` (`api-contract.ts:132-148`) là hợp rời rạc của đúng ba trường:
`periodOffset`, `currencyCode`, `indicatorId`. `bands.ts:136-152` lấy `dimTupleId` thẳng từ band,
không bao giờ từ trục.

Theo §1.1, N dòng của biểu mẫu kết quả dùng **cùng một indicator** (`OBJ_RESULT`) và phân biệt nhau
bằng `dim_tuple`. Không có trục `dimTupleId` thì band không diễn đạt được điều đó và bộ sinh phải
phát ra N band một dòng — mất hẳn lý do band tồn tại. Thêm: một nhánh trong hợp rời rạc, một nhánh
trong vòng lặp gán. `packages/shared` là hợp đồng API ⇒ đi kèm fixture.

---

## 2. Vòng đời một năm

```
YEAR 2026 ─ phát hành BIỂU MẪU ĐĂNG KÝ (1 template dùng chung, 27 hồ sơ)
          │ đơn vị điền → người duyệt đơn vị duyệt
          │ chuyên viên ATCL soát → trưởng ban ATCL duyệt
          ▼ khi duyệt cuối: chiếu các dòng vào collection `objective`
    ┌─────┴──────┬────────────┬────────────┐
   Q1           Q2           Q3           Q4
   └─ mỗi quý: SINH template kết quả riêng cho từng đầu mối từ sổ đã duyệt,
      phát hành 27 hồ sơ, đơn vị nhập, duyệt hai cấp như trên
```

Bước duyệt hai cấp là **máy trạng thái đang chạy** (`DRAFT · SUBMITTED · UNDER_REVIEW · RETURNED ·
APPROVED · CANCELLED`), không sửa một dòng. Đây là toàn bộ lý do chọn phương án C.

### 2.1 Hai template, khác nhau ở một điểm

| | Biểu mẫu đăng ký | Biểu mẫu kết quả |
|---|---|---|
| Kỳ | `YEAR 2026` | `QUARTER 2026-Q1` |
| Số template | **một, dùng chung 27 đầu mối** | **sinh riêng từng đầu mối** |
| Dòng | **100 dòng trống** (chốt trước; nhiều nhất hiện nay 73). Chạm trần là `template_issue` `ERROR`, không cắt lặng lẽ | cố định = sổ đã duyệt của đầu mối đó |
| Cột | mã · **Ban đầu mối** · cấp 1/2/3 (`MEMBER`) · link cấp 4 · chỉ số (`MEMBER`) · chi tiết · chỉ tiêu | 3 tháng × (kết quả, tình trạng) + mốc + giải trình + minh chứng |

Biểu mẫu đăng ký **không cần sinh** vì dòng của nó vốn trống. Dòng thừa để rỗng:
`commit.service.ts:375` bỏ qua ô `INPUT` rỗng.

### 2.2 Hai hệ quả vận hành

**Phụ thuộc trình tự.** Không duyệt xong sổ thì không sinh được biểu mẫu kết quả. ATCL duyệt sổ muộn
hơn **31/3** thì Q1 không phát hành được. Founder chốt hạn 31/3 ngày 2026-09-09; ATCL cần được
thông báo con số này.

**Thêm mục tiêu giữa năm** ⇒ hồ sơ đăng ký bổ sung → duyệt → **có hiệu lực từ quý kế tiếp**. Quý đang
mở không đổi dòng giữa chừng vì nó đã phát hành và có thể đã có người nhập.

---

## 3. Bộ sinh template kết quả

Đầu vào: sổ đăng ký **đã duyệt** của một đầu mối cho năm đó. Đầu ra: một `PublishWorkbookDocument`
đúng kiểu `publish.ts` đang dựng, đẩy qua `template-publish` hiện có.

Mỗi cột nhập là **một band**, trục ROW chạy trên danh sách mục tiêu của đầu mối đó:

```
band "kết quả"        periodGrain: MONTH   ROW: dimTupleId × N   COLUMN: periodOffset [0,1,2]
band "tình trạng"     periodGrain: MONTH   ROW: dimTupleId × N   COLUMN: periodOffset [0,1,2]
band "mốc hoàn thành" ROW: dimTupleId × N
band "giải trình"     ROW: dimTupleId × N
band "minh chứng"     ROW: dimTupleId × N
```

`periodGrain` là hằng số của band, không phải trục thứ ba. D72 định nghĩa nó:
trong hồ sơ Q1, ba offset trên là tháng 1/2/3 nằm trong Q1; offset 3 phải lỗi,
không được trượt sang tháng 4. `NULL` vẫn giữ nghĩa offset cùng grain hiện tại.

**Số band cố định là 5**, không phụ thuộc số mục tiêu. Đơn vị 14 mục tiêu và đơn vị 73 mục tiêu dùng
chung một mô tả, chỉ khác độ dài `values`.

Các cột tra cứu (mã, cấp 1, chi tiết cấp 4, chỉ số, chỉ tiêu) là **ô chữ tĩnh không binding** — bộ sinh ghi
thẳng nội dung từ sổ. Không binding ⇒ `locked: true`, đúng ý đồ: đó là những cột mà hướng dẫn của
ATCL viết hoa *"TUYỆT ĐỐI KHÔNG GÕ ĐÈ"* và Excel không ép được. Việc này cũng xoá hẳn 13.800 ô
`XLOOKUP` — cũng chính là 47 ô `#NAME?` và cũng chính là thứ vỡ trên WPS/Excel 2019.

**Bộ sinh phải từ chối:**

- Sổ đăng ký chưa `APPROVED` → từ chối. Không có đường tắt "sinh tạm".
- Số dòng sinh ra ≠ số record đọc vào → dừng.
- Đầu mối có **0 mục tiêu** đã duyệt → từ chối, nêu tên đầu mối. Phát hành một biểu mẫu rỗng thành
  công là đúng lớp lỗi *"một run dừng sớm không được phép báo thành công"*.
- Mã chỉ số không có trong `dimension_member` → từ chối.

**Cái giá chưa đo:** `template_version` sẽ có 27 bản mỗi quý, 108 bản mỗi năm, mỗi bản một bộ binding.
Thời gian publish và ảnh hưởng lên truy vấn qua `cell_binding` **cần `B3.5`** để đo trên hạ tầng
giống production. Số đo trên laptop ARM64 không dùng để cam kết.

---

## 4. Sổ đăng ký — không có màn hình mới

Sổ đăng ký mở bằng đúng màn hình `SubmissionDetail` đang chạy. Không có React nào mới. Nó chạy được
nhờ đúng thay đổi ở §1.3: ô `MEMBER` trỏ vào một `dimension` ⇒ web dựng dropdown từ member của chiều
đó. **Một cơ chế, hai chỗ dùng** — dropdown cấp 1/2/3 và mã chỉ số ở biểu mẫu đăng ký, dropdown tình
trạng ở biểu mẫu kết quả. Đây cũng là thứ tài liệu hướng dẫn của ATCL hứa mà file Excel không có (5
defined name đang `#REF!`).

### 4.1 Sổ là hình chiếu, không phải bản sao thứ hai

> **Hồ sơ đăng ký đã duyệt là nguồn sự thật. `objective` collection là hình chiếu của nó, ghi một lần
> lúc duyệt cuối, không bao giờ sửa.**

Quan hệ một chiều, cùng hình dạng với `submission_cell_value → fact_value`: `fact_value` cũng là bản
sao thứ hai của những gì nằm trong ô, và dự án chấp nhận vì fact truy vấn được còn ô thì không.

Mỗi bên bù đúng chỗ bên kia thiếu: `business_key` cho hình chiếu tính duy nhất mà ô không thể có; hồ
sơ cho sổ tính bất biến mà record không có (`record_value` không bị REVOKE, sửa được).

Phép ghi hình chiếu nằm trong `commit.service.ts`, cùng transaction với phép ghi fact — **vùng nguy
hiểm**.

### 4.2 Validator lúc nộp sổ

| Luật | Mã lỗi | Hành vi |
|---|---|---|
| Dòng điền dở | `REGISTRATION_ROW_INCOMPLETE` | 422, chặn |
| **Cặp (mã, chỉ số)** trùng trong cùng hồ sơ | `OBJECTIVE_CODE_DUPLICATE` | 422, chặn |
| Mã sai cú pháp `[Cấp1]-[Đơn vị]-[STT]` | `OBJECTIVE_CODE_MALFORMED` | 422, chặn |
| Chưa nối lên mục tiêu cấp 4 TCT | `OBJECTIVE_TCT_LINK_MISSING` | **cảnh báo**, không chặn |

**Sửa ngày 2026-09-11 — dòng "mã trùng" ở trên từng nói *mã*, và nó sai.** Nó
mâu thuẫn với §0 (*"Một mã mục tiêu mang nhiều chỉ số — Có"*), với `business_key`
ở §1.1 (`'<mã>:<chỉ số>'`) và với luật di trú §8.1. M4 đã cài đúng câu sai này, nên
`main` từ chối một sổ có một mục tiêu mang hai chỉ số. Tính duy nhất là của **cặp**;
BRIEF-M4b sửa validator.

Mức cuối là quyết định của founder cho năm pilot: hiện 402/811 mục tiêu không nối được, chặn cứng
ngay ngày đầu thì 402 mục tiêu không đăng ký được. Siết thành chặn là đổi severity, không phải viết lại.

---

## 5. Báo cáo tổng hợp

`GET /reports/objectives?period=2026-Q1`, sao chép khuôn `liquidity-report.controller.ts`: một cặp
zod request/response trong `packages/shared`, một service, một repository.

Nội dung, đọc từ **các hồ sơ đã duyệt** của quý: đếm mục tiêu theo 6 tình trạng theo đầu mối và toàn
TCT · **tỷ lệ nối lên mục tiêu cấp 4 TCT** (hôm nay 49,6%) · danh sách `Không đạt`/`Chưa đánh giá`
kèm giải trình · đầu mối chưa nộp hoặc chưa duyệt.

**Cách ly, kể cả con số tổng.** `AGENTS.md`: *"khi một phản hồi mang một số tổng bên cạnh một danh
sách đã giới hạn phạm vi, hãy giới hạn cả số tổng — một tổng trên N chỉ cách các dòng nó tóm tắt đúng
N−1 phép trừ."* Đơn vị thấy tổng của riêng mình; ATCL và TCT thấy toàn bộ.

**Một màn hình mới, và chỉ một.** `apps/web/src/features/reports` đã có; màn hình báo cáo mục tiêu
theo đúng khuôn màn hình báo cáo thanh khoản. Đây là React mới **duy nhất** của cả thiết kế — §4 nói
sổ đăng ký không cần màn hình mới, và điều đó vẫn đúng.

**Không đụng lớp hợp nhất.** Báo cáo này đọc hồ sơ đã duyệt và đếm; không cộng fact cùng toạ độ,
không tạo `consolidation_input`, không chạm `entity_scope='CHILDREN'`.

---

## 6. Kiểm thử

Cột thứ ba là cột quyết định. Fixture không trả lời được nó thì chưa phải fixture.

| # | Chứng minh | Câu trả lời sai vẫn lọt, nếu chỉ có thế | Đối chứng bắt buộc |
|---|---|---|---|
| 1 | Ô định tính duyệt được và không sinh dòng `fact_value` | Bản cài **vứt luôn** ô chữ — `fact_value` cũng bằng 0, xanh y hệt | Đọc lại workbook đã duyệt và tìm thấy đúng chuỗi đó; `rendered_cell_count` bao gồm nó |
| 2 | `business_key` trùng bị database từ chối | Unique index **toàn cục** trên toạ độ cũng đỏ đúng chỗ này — và nó phá `AGG` | Nửa còn lại: hai record y hệt với `business_key = NULL` phải **được nhận** |
| 3 | Bộ sinh sinh đúng dòng cho đơn vị 20 mục tiêu | Bộ sinh lấy 20 mục tiêu đầu của **đơn vị khác** — vẫn 20 dòng | Hai đơn vị có tập mục tiêu **khác nhau**; khẳng định nội dung từng dòng, không phải số lượng |
| 4 | Ô `MEMBER` từ chối giá trị ngoài danh mục | Bản cài từ chối **mọi** giá trị | Ca âm dùng `'Chưa đạt'` — giá trị có thật trong file Excel mà không có trong danh mục. Ca dương dùng `'Đạt'`, phải xanh |
| 5 | Sổ chưa duyệt thì không phát hành kết quả được | Phát hành hỏng vì lý do khác cũng đỏ | Đối chứng: cùng dữ liệu, sổ đã `APPROVED` → phát hành thành công |
| 6 | Báo cáo §5 lấy **cột tháng thứ ba** làm số của quý | Ba tháng cùng giá trị thì mọi cách chọn đều ra một kết quả | Ba giá trị phân biệt và tổng khác cả ba: `10 / 20 / 30` → lấy tháng cuối = 30, tháng đầu = 10, trung bình = 20, tổng = 60. Bốn cách chọn, bốn số |
| 7 | Đơn vị không đọc được mục tiêu đơn vị khác | Đơn vị kia **không có mục tiêu nào** thì xanh vì lý do sai | Hai đơn vị đều có mục tiêu, số liệu khác nhau, hỏi với tư cách một trong hai. **Giới hạn cả số tổng của báo cáo §5** |
| 8 | Indicator phi số không bind được `entity_scope='CHILDREN'` | — | Watched-red trên `template_issue` severity `ERROR` lúc publish |
| 9 | Ô định tính đã duyệt là bất biến | Trigger `0027` đã có; fixture cũ vẫn xanh mà không chứng minh gì mới | `UPDATE` thẳng vào ô `value_type='TEXT'` của hồ sơ `APPROVED`, **bằng credential mà Secret triển khai mang**, đòi đúng lời của trigger |

**Bốn chân mới trong `deploy/delivery-test.sh`** — bắt buộc, vì `route-coverage-check` liệt kê route
từ controller và đòi mỗi route có mặt ở đó:

1. Phát hành biểu mẫu đăng ký
2. Sinh + phát hành biểu mẫu kết quả
3. `GET /reports/objectives` qua ingress
4. Một ô định tính đi trọn vòng nhập → duyệt → **xuất Excel và chuỗi chữ đó có mặt trong file tải về**

Chân 4 là chân duy nhất chứng minh chữ sống sót qua toàn bộ đường ống.

---

## 7. Thứ tự round

| Round | Nội dung | Vùng nguy hiểm |
|---|---|---|
| **1** ✅ | `indicator.value_type` nhận `'TEXT'` · hai CHECK (`agg_method='NONE'`, `input_mode='INPUT_ONLY'`) · **thôi gắn `numberFormat` cho ô định tính** · fixture grid chứng minh người gõ được chữ · commit bỏ qua binding định tính · publish từ chối binding định tính ngoài `SELF` | **có** — migration + đường duyệt |
| **1b** | `'MEMBER'` · `indicator.dimension_id` · nới hai CHECK của `0029` sang mọi kiểu phi số · repository lộ `dimensionId` + tra từ vựng theo lô · validator `MEMBER_VALUE_UNKNOWN` 422 · i18n | **có** — migration + `apps/api/src/data/` |
| **1c** | Ba gói Univer data-validation (D70) · trường từ vựng trên `CellDef` · catalogue lộ member · dropdown trong lưới | không |

**M1b bị chặn bởi một câu Ask first, và spike ngày 2026-09-10 đã trả lời phần đo được của nó.**
`packages/grid` có mười gói Univer và **không gói nào là data-validation** — dropdown của Univer nằm ở
`@univerjs/sheets-data-validation` và `-ui`, chưa cài. Kết quả tra registry, không cài gì, không đụng
lockfile:

| | |
|---|---|
| Hai gói đích ở `0.25.1` | **có**, cả hai **Apache-2.0** |
| Phụ thuộc kéo theo | `protocol` · `data-validation` · `sheets-numfmt` · `sheets-formula-ui` — tất cả `0.25.1`, tất cả Apache-2.0; `icons@1.4.0` là **MIT** |
| Đã có sẵn trong lockfile | `protocol` và `icons` — **đã là phụ thuộc gián tiếp rồi** |
| Thực sự mới với cây | **ba** gói: `data-validation`, `sheets-numfmt`, `sheets-formula-ui` |
| `licence-check` | mọi giấy phép đều nằm trong allowlist |
| `dep-check` | cấm `@univerjs-pro/*`; đây là `@univerjs/*` |
| Rule #7 | dropdown sống trong `packages/grid`, một trong hai gói được phép import Univer |
| Đăng ký plugin | `native-instance.ts:212-214` (headless) và `:452-464` (browser) là một danh sách phẳng `univer.registerPlugin(...)` |

**Chưa đo được, và em không đoán:** plugin có gắn được vào instance mình đang dựng không, và có chạy
headless trong vitest không. Cái đó cần cài thật — tức là cần founder duyệt trước.

**Founder chốt (a) ngày 2026-09-10** — ghi thành `ENGINEERING-DECISIONS.md` **D70**, và `ERD.md` duyệt
`indicator.dimension_id` cùng `'MEMBER'` cùng ngày. M1b tách làm hai: **M1b** là nửa server (schema,
repository, validator — hai vùng nguy hiểm), **M1c** là dropdown (ba gói Univer, `CellDef`, catalogue).
Tách vì một ô `MEMBER` được server ép đã tốt hơn hẳn workbook hiện tại,
nơi dropdown có mà paste đi xuyên qua; dropdown là UX chồng lên, không phải điều kiện để đúng.

**Sửa ngày 2026-09-10 — câu "không vùng nguy hiểm nào" ở trên là sai, và cái sai
nằm ở spec chứ không ở round.** Lưới chỉ chào được danh mục mà server gửi cho
nó, mà mọi repository của ứng dụng đều nằm trong `apps/api/src/data/` — đúng một
vùng nguy hiểm `AGENTS.md` nêu tên. `BRIEF-M1c.md` v1 vì thế có **một** task
trong vùng nguy hiểm: một `SELECT` lọc theo tenant, không ghi, sao chép nguyên
tập vị từ của `findKnownMemberValues` mà M1b vừa thêm vào chính file đó. Founder
đọc từng dòng task đó như mọi thay đổi khác ở đấy; phần còn lại của round thì
không.
| **2** ✅ | `record.business_key` + partial unique index | **có** — migration |
| **3** | Trục band `dimTupleId` (`api-contract.ts` + `bands.ts`) · hai `dimension` `objective` và `objective_measure` | không |
| **4** | Template đăng ký · 4 validator · hình chiếu lúc duyệt cuối | **có** — hình chiếu nằm trong commit |
| **5a** | `cell_binding.period_grain` + nghĩa kỳ con nằm trong kỳ hồ sơ (D72) | **có** — migration + `apps/api/src/data/` |
| **5b** | Bộ sinh template kết quả + phát hành đúng một đầu mối (D73) | **có** — seed + `apps/api/src/data/` |
| **6** | `GET /reports/objectives` + 4 chân delivery test | không |

Round 1 và 2 đi trước vì mọi thứ còn lại đứng trên chúng, và vì chúng là hai round founder phải đọc
từng dòng. Mỗi round một brief tiếng Anh riêng, một worktree riêng, agent không bao giờ merge.

**Đã merge vào `main` (2026-09-10).** M1 = `2d47c5b` (6 commit), M2 = `f9a93a5` (1 commit). Mọi gate
xanh trên máy này sau khi merge: db 97 · api 393 · grid 25 · web 128 · lint · typecheck ·
migration-check 30 migration.

**Một lỗ em tự tìm ra khi verify, và tự vá — `e8b58d6`.** Chính điểm của round M1 không có guard nào:
em xoá hẳn `&& isNumericValueType(binding.valueType)` khỏi `binding.service.ts` và **cả 392 test API
vẫn xanh**. Test grid chứng minh ô có format thì bị hoàn tác; suite API chứng minh ô số vẫn giữ
format; **không gì chứng minh API không gắn format cho ô định tính** — đúng mối nối `AGENTS.md` cảnh
báo: hai guard mỗi cái chứng minh một nửa sợi xích. Đã watched red rồi watched green.

**Đã viết (2026-09-10):** `BRIEF-M1.md` **v2**, `BRIEF-M2.md` **v2**, và **một** prompt chung
`PROMPT-M1-M2-IMPLEMENT.md` — founder giao một model làm tuần tự. Brief mang luôn kế hoạch từng bước;
không có tài liệu kế hoạch thứ hai, vì hai bản mô tả cùng một round là chỗ một luật rẽ đôi.

**M1 rồi mới tới M2, không bao giờ song song.** Bản đầu nói hai round độc lập vì khác bảng — đúng về
SQL và **sai về thực thi**: cả hai sửa `packages/db/test/schema.test.ts`, cả hai chiếm cổng 5432, và
bộ test db dùng database cố định `tide_test` cùng role toàn cụm `tide_app`
(`packages/db/test/support/database.ts:11,39`). Round chạy song song sẽ xoá database và role của
round kia ngay dưới chân nó.

**`packages/db/ERD.md` đã sửa và ghi rõ founder duyệt (2026-09-10)**, trước khi có migration nào.
`packages/db/AGENTS.md` xếp *bất kỳ cột mới nào* vào Ask first và nói ERD phải được duyệt trước —
spec nghiệp vụ không thay được chỗ đó, và một implementer làm đúng luật sẽ phải dừng. Cố ý **chưa**
duyệt `indicator.dimension_id` và `'MEMBER'`: chúng đi cùng M1b, round sở hữu validator và dropdown
của chúng.

---

## 8. Việc còn mở — không phải của kỹ thuật

### 8.1 Di trú Q1/Q2 — founder chốt "best guess, ATCL kiểm lại sau" (2026-09-09)

**Quy mô, đo trước khi đề xuất quy tắc:** không phải vài dòng lẻ.

| | Mã đa khối | Dòng bị ảnh hưởng |
|---|---|---|
| Q1 | 47/493 | **278/1.335 = 20,8%** |
| Q2 | 60/442 | **414/1.425 = 29,1%** |

**Hai nguyên nhân khác nhau, và số liệu tách chúng rất rõ.** Tỷ lệ mã đa khối
trong tổng số mã của từng đầu mối bị ảnh hưởng:

| Đầu mối | Q1 | | Đầu mối | Q2 |
|---|---|---|---|---|
| PVSB | **78,6%** (22/28) | | POS | **100,0%** (55/55) |
| GS | **64,7%** (22/34) | | MC | 5,6% (2/36) |
| SUPPLYBASE | 3,4% (1/29) | | THANHHOA | 5,6% (2/36) |
| TCKT | 3,1% (1/32) | | PETROHOTEL | 3,3% (1/30) |
| QUANGNGAI | 2,9% (1/34) | | | |

Hai quần thể, cách nhau một khoảng ~59 điểm: **65–100%** và **3–6%**. Không có gì
ở giữa. POS ở 100% — **mọi** mã của đầu mối đó đều lặp — chỉ có thể là **một lần
nộp lại nguyên tệp**. Còn một mã lẻ trong 30–36 mã thì không phải nộp lại; đó là
**một mục tiêu thật sự mang nhiều chỉ số**.

**Quy tắc di trú.** Ngưỡng đặt ở **50%**, và nói thẳng là ngưỡng này chọn **sau**
khi nhìn số — nhưng nó nằm giữa một khoảng trống 59 điểm nên mọi ngưỡng từ 10%
đến 60% đều cho cùng một kết quả. Đây đúng hình dạng đã dùng cho ngưỡng 40% của
`brief-language-check`, nằm trong khoảng trống 70 điểm.

- **≥ 50% mã của một (đầu mối, quý) là đa khối → phân loại "nộp lại".** Giữ
  **khối cuối cùng**, bỏ các khối trước. Ở `TC-GS-01`, khối sau (r325–330) mang
  `Đạt` trong khi khối trước mang `Đang thực hiện` — một bản nộp lại nâng trạng
  thái, nên khối sau là bản sửa.
- **< 50% → phân loại "nhiều chỉ số".** Đăng ký N chỉ số cho mã đó, đặt tên tạm
  `CHI_SO_1..N`, **chờ ATCL đặt tên thật**.

**Điều kiện để "ATCL kiểm lại sau" có nghĩa gì đó.** Một best guess âm thầm chọn
một trong hai con số thì ATCL không có gì để kiểm — họ sẽ phải phân tích lại từ
đầu file Excel. Nên bộ di trú **bắt buộc** phát ra một **báo cáo đối chiếu** liệt
kê: mọi dòng bị bỏ kèm số dòng gốc trong file, mọi mã được phân loại "nhiều chỉ
số" kèm N chuỗi số của nó, và tổng số dòng vào ra hai bên phải khớp. Không có báo
cáo đó thì không chạy di trú.

**Di trú là round riêng, chạy sau round 6**, và nó không được chạm dữ liệu đã
duyệt của kỳ đang chạy.

### 8.2 Còn mở

1. **Hạn ATCL chốt sổ đăng ký hằng năm: 31/3** — founder đồng ý ngày 2026-09-09.
   Muộn hơn thì Q1 không phát hành được (§2.2). ATCL cần được thông báo con số này.
2. ~~Quyết định định nghĩa `BRANCH`~~ — **xong**: `ENGINEERING-DECISIONS.md` **D69**
   (2026-09-09), kèm ba ràng buộc và một fixture bắt buộc.
3. ~~Điều chỉnh kế hoạch~~ — **xong**: `ROADMAP.md` **v0.4** (2026-09-09). Nguyên
   tắc 5 được sửa cho đúng: mỗi cụm nghiệp vụ có kịch bản nghiệm thu riêng.
   **Ngày tháng không chỉnh** — nội dung M4 đổi, nhưng lịch không đặt được khi
   `F-DATE` và `B3.5` còn treo.
4. **Viết lại §4 của `PTSC-Dinh-vi-Pham-vi-GD1.md`** — **founder tự viết**. Đây là
   tài liệu khách hàng đọc; câu chữ trong đó là cam kết phạm vi, không phải ghi
   chú kỹ thuật.
5. **`B3.5`** — không có hạ tầng giống production thì không có số hiệu năng cam
   kết được (§3).

## 9. Bốn khiếm khuyết nên báo lại ATCL, độc lập với dự án

1. **47 ô `#NAME?` ở sheet Q2 là minh chứng đã mất trên màn hình.** Người dùng gõ nội dung bắt đầu
   bằng dấu `-`; Excel đọc dấu đó là công thức. Nội dung còn trong trường formula của file nhưng Excel
   hiện `#NAME?` và mọi bản xuất đều mất nó. Ô: `K37`, `L37`, `L40`, `L52` và 43 ô nữa.
2. **Dropdown mà tài liệu hướng dẫn hứa thì không tồn tại.** Sheet đăng ký chỉ có một data validation
   (`E7:F817`). Năm defined name đang `#REF!`: `List_Level1`, `List_Level2_All`, `List_Level3_All`,
   `List_TaskGroups`, `Ma_Congviec`.
3. **File đòi Excel 2021/365.** 13.800 ô dùng `_xlfn.XLOOKUP`; trên WPS hoặc Excel 2019 mọi cột xám
   trả `#NAME?`.
4. **`NB-NCPT-10` được báo cáo mà chưa từng đăng ký** (3 dòng ở Q1, cột tra cứu rỗng), và **6 mã có
   đoạn giữa lệch cột đơn vị**: `NB-KHDT-11`→`MARINE`, `NB-KHDT-12`→`GS`, `NB-KHDT-13`→`MIENTRUNG`,
   `NB-KHDT-18`→`GS`, `NB-KHDT-19`→`MC`, `NB-KHDT-20`→`POS`.
