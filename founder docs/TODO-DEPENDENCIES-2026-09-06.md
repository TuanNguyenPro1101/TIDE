# TODO và phụ thuộc — 2026-09-06

Thay cho `TODO-DEPENDENCIES-2026-09-02.md`, giữ bản cũ làm bản ghi lịch sử —
mọi chi tiết của các mục đã đóng trước 2026-09-05 nằm ở đó, bản này không chép
lại.

**Cái gì đổi:** một audit đối kháng chỉ ra **rule #6 chưa từng được thi hành**,
và ba ngày sau đó đóng lại toàn bộ chỗ hở nó tìm ra cộng với chín mục kỹ thuật
khác. Bảng này ngắn hơn hẳn bản trước vì **mục 2 gần như trống**.

**Trạng thái mã nguồn — 2026-09-06, sau khi push và đọc CI.** `origin/main` ở
**`47efe31`**, run `34031106350` **xanh cả bốn job**. Một commit tài liệu chưa
push (`7fabbfb`).

```
validate                  10m28s
images                     1m50s
Gate 1 fixture + browser    6m31s
Kubernetes delivery path   17m06s   ← 22m00s trước F73
```

**Biên delivery job: ~12,9 phút** trên trần `timeout-minutes: 30`. Trước F73 là
~8 phút, và biên đó **đã** làm CI đỏ một lần trên một commit vô tội.

Không có vòng kỹ thuật nào đang chạy, không worktree nào mở ngoài
`TIDE-audit-integrity` (giữ lại có chủ đích, xem mục 4), cluster/registry sạch.

---

## 1. Việc của founder — không tốn giờ dev, và đang chặn nhiều nhất

| ID | Việc | Chặn gì | Xong nghĩa là gì | Chi tiết |
|---|---|---|---|---|
| **Q-METHOD** | Hỏi Ban TCKT: `*0.6` trong ba công thức hợp nhất cũ là gì | Đóng **O23** | Một câu trả lời bằng chữ từ Ban TCKT, ghi vào `ENGINEERING-DECISIONS.md` | PTSC đã chốt hợp nhất dòng tiền là `FULL` bất kể tỷ lệ sở hữu, nên `*0.6` **không thể** là tỷ lệ sở hữu áp vào hợp nhất. Còn hai khả năng: nó là **tỷ lệ phân bổ** (khái niệm khác), hoặc **file cũ đang làm khác quy tắc vừa chốt**. Khả năng thứ hai là bằng chứng nghiệp vụ mạnh, cùng loại với O24 |
| **B3.5** | Có môi trường dev/test riêng không, và ở đâu | **B1.4** | Có tên máy/cluster, cấu hình CPU-RAM, đường vào | **Blocker đơn lẻ lớn nhất còn lại.** Mọi thứ đo được trên laptop đã vắt kiệt — F52 Part B là lần cuối. Không có hạ tầng giống production thì không có số x86, và không có số x86 thì không ai ký được cam kết hiệu năng |
| **B3.4** | Chính sách PITR | **B2.5** | Biết điểm khôi phục (RPO/RTO) và ai giữ bản sao | Diễn tập phục hồi thật phải biết khôi phục về đâu trước khi diễn |
| **B3.6** | Client Keycloak và role mapping trong realm sẵn có | SSO thật | Có client id, secret, và bảng ánh xạ role | Hiện demo dùng realm seed riêng |
| **B3.2** | Cấp phân loại ATTT (1–5) | **Ký hợp đồng pilot** | Một con số từ PTSC | Đang chạy trên **giả định ≤ 2**, không phải câu trả lời. Phải hỏi lại trước khi ký vì nó có thể đổi yêu cầu hạ tầng |
| **F-DATE** | Chốt ngày diễn PoC | Thứ tự gần như mọi việc còn lại | Một ngày trên lịch, và một lần đi thử A1.3 trên máy/máy chiếu/mạng thật | Kỹ thuật xong từ 2026-08-28 (`poc-demo-2 = 84caf1c`) |
| **B5.1–B5.4** | Chủ quản nghiệp vụ · data steward · 3–5 người dùng nòng cốt · người review kỹ thuật độc lập | B6 đo được, B4.8 nghiệm thu được, **B4.10** biết chọn biểu mẫu nào | Có tên người, có lịch làm việc | Lead time con người. **B5.2 là điều kiện mở pilot** |

---

## 2. Việc kỹ thuật có thể bắt đầu ngay — không chờ ai

**Chỉ còn một mục.** Đây là lần đầu bảng này ở trạng thái đó.

| ID | Việc | Kích thước | Chi tiết |
|---|---|---|---|
| **D13-ANCHOR** | `audit_anchor` chưa từng có một dòng nào | Một vòng nhỏ · `packages/db` **danger zone** | Bảng niêm phong định kỳ có từ `0007` và **không ai ghi vào**. Nghĩa là kiểm toàn vẹn phải replay từ hàng 1: ở quy mô pilot, *"kiểm chuỗi"* thành nút bấm không ai dám bấm, tức bằng không có. **Không nên làm trước khi có verifier** — và giờ đã có (`47efe31`), nên làm được. Cần chốt: niêm phong theo lịch nào, `root_hash` là hash của cái gì (hash cuối của khoảng, hay hash của dãy hash), và ai ký nó. Đây là mục **cuối cùng** của D13 |

| **B4.10** | Biểu mẫu thật thứ ba | Vài vòng | Một template thứ ba publish được, có binding thật, và C3 nộp được nhiều template trong một wave | **Chặn B1.2, và là blocker kỹ thuật duy nhất còn lại.** Phạm vi nói 3–5 biểu mẫu; hiện có hai (`CASHFLOW_DEMO`, `DEBT_PLAN`, `packages/db/src/seed.ts:914` và `:929`). Không phải việc hiệu năng — phần đó đã trả lời — mà là *hình dạng dữ liệu*: C3 hiện chỉ nộp một template nên không thể đo "18 thực thể × 3–5 biểu mẫu". **Cần B5.1/B5.3 trước** để biết biểu mẫu nào là thật; đừng bịa biểu mẫu thứ ba |

---

## 3. Đã đóng kể từ vòng của auditor — 20 commit, 2026-09-05 → 09-06

Chi tiết đầy đủ nằm trong commit message; bảng này giữ **kết luận** và **thứ
mỗi vòng học được**, vì đó là phần không đọc lại được từ diff.

### 3a. D7-GAP — rule #6 trở thành một control

| Migration | Việc |
|---|---|
| `0025` | **Phát hiện.** `approval.rendered_hash` lưu vân tay sha256 của **mọi ô** biểu mẫu đã duyệt render ra (134 ô với hợp nhất demo); verifier dựng lại tại **đúng watermark và eval context đã ghim** rồi so. Nó **không liệt kê bảng, động từ hay grant nào** — đó là toàn bộ lý do nó tồn tại |
| `0026` | **Chặn.** `cell_binding` và `platform_call` bất biến khi `template_version` không còn `DRAFT`; `consolidation_input` bất biến khi hồ sơ hợp nhất đã `APPROVED` |
| `0027` | **Chặn.** `submission_cell_value` chỉ ghi được khi hồ sơ ở `DRAFT`/`RETURNED` |
| loader | **Chặn.** Opening-balance từ chối entry đề ngày tại/sau lưng watermark đã duyệt của chính đơn vị đó, ở kỳ đó **hoặc kỳ sau** |
| job đêm | **03:30 giờ VN**, trên chính pg-boss của export — **0 connection mới**. `error` kèm danh sách hồ sơ khi lệch, `warn` khi có hồ sơ không phát biểu được, `log` khi sạch |

**Bốn phép chặn đều được chứng minh trong cluster bằng credential từ Secret đã
deploy** (`tide_runtime`), trên 581 binding đã publish, 7 template version, 3
pin đã duyệt và **1.078 dòng cell** thuộc hồ sơ ngoài trạng thái nháp — tức số
dòng mà trước `0027` một câu `UPDATE` sửa được hết trong một lần.

**Ba điều CTO nói sai với founder và tự sửa lại:**

1. *"S3 là một dòng `REVOKE` đúng tiền lệ `0024`"* — **sai**.
   `refreshConsolidationInputs` xoá rồi chèn lại cả bộ pin, đó là cách duy nhất
   bộ pin được dựng, nên `REVOKE` sẽ làm hỏng sản phẩm. Phát hiện khi **mở
   file** thay vì nhớ.
2. *"F72 là hồ sơ đã duyệt sửa được"* — **đó là nửa nhẹ**. Sửa **trước** khi
   duyệt thì con số bị đổi thành **fact đã ký**: vĩnh viễn, chảy xuống hợp
   nhất và kỳ sau, và **không control nào bắt được** vì lúc đó chưa có hash nền
   để so. Phát hiện khi founder yêu cầu mô tả kỹ để quyết.
3. *"S1 nên chặn ở tầng database"* — dựng thử trigger, chạy, **hơn 20 fixture
   đỏ kể cả seed**. Xem mục 4.

**Và detector tự tìm ra bề mặt thứ tư.** `submission_cell_value` (**F72**) —
audit không thấy, `0025` thấy. Đó là toàn bộ lý lẽ cho hướng "phát hiện" mà
founder chọn: guard chỉ bắt được thứ nằm trong tập nó liệt kê, còn cái này
không liệt kê gì.

### 3b. Chín mục kỹ thuật

| ID | Kết luận, và thứ nó dạy ra |
|---|---|
| ~~**F65**~~ | **Token thứ tư hết hạn** — `parent_token` ở **311,87 s** trên trần 305 s, làm CI đỏ trên một commit vô tội. Sửa **cả hai tầng**: đúc lại parent ở boundary `d65-consolidation`, và trap in **tuổi từng token còn trong scope** kèm trần khi script lỗi. Trap đọc được biến local nhờ bash scope động — nếu chỉ liệt kê biến global thì nó đã bỏ sót đúng token gây lỗi. **Vá instance là bảo đảm sẽ có cái tiếp theo** |
| ~~**F66**~~ | Advisory lock của chuỗi audit có nhân chứng. Hai kết nối thật, cái chờ **quan sát trong `pg_stat_activity`** chứ không suy từ thời gian. Bản nháp đầu đỏ **và treo** — assertion hỏng để lại transaction mở nên teardown chặn ở `destroy()`. **Guard ngừng báo cáo đúng lúc nó phát hiện vấn đề thì tệ hơn không có guard** |
| ~~**F67**~~ | `deployment-surface-check` đọc thêm `env:` của container. **Chưa phải defect sống**, nên nó cần fixture chứ không cần bản vá: gỡ đoạn kiểm mới ra thì fixture báo `did not go red` |
| ~~**F68**~~ | Bên thua vì mất quyền chiếm trạng thái nhận `SUBMIT_ALREADY_CLAIMED` thay vì bị buộc tội token. Tách bằng **người gọi nào thua**, không phải bằng lookup trả gì. Fixture kiểm luôn *lời khẳng định cũ* thay vì tin nó |
| ~~**F69**~~ | Realm khai `accessTokenLifespan: 300`; một chân bắt **ba nguồn độc lập phải khớp** — file đã commit, con số realm **thực sự phát ra**, và `CLOCK_TOLERANCE_SECONDS` đọc từ source. **Khai một giá trị chứng minh file, không chứng minh realm** |
| ~~**F70**~~ | Hai endpoint hoá ra là **bốn**. Guard `route-coverage-check` liệt kê route **từ chính controller**; nó tìm thêm `GET /submissions` và `GET /issuances/periods` — cộng lại là **màn hình đầu tiên của sản phẩm**, chưa từng chạy trong cluster. **28 route khai báo, 28 chạy, 0 miễn trừ** |
| ~~**F71**~~ | Delivery test thử các phép từ chối bằng credential từ Secret đã deploy. Không phải chuyện thêm dòng: probe cũ grep `permission denied` mà trigger không nói câu đó, và dùng `WHERE false` mà **trigger BEFORE ROW không kích hoạt khi không khớp dòng nào** |
| ~~**F72**~~ | Xem 3a |
| ~~**F73**~~ | Delivery job **22m00s → 17m06s**, tiết kiệm 4m54s. Không nới trần, không bỏ leg, không tách job: F69 đã tách phép chứng minh *tuổi thọ* khỏi phép *chờ*, nên chân negative chỉ cần token **đã hết hạn**, không cần token sống 300 s |

### 3c. D13-FIX — hai trong ba đường đã đóng

| | |
|---|---|
| Đường 1 — `at::text` phụ thuộc phiên ghi | **Đóng (`0028`).** Preimage đổi sang `to_char(at AT TIME ZONE 'UTC', ...)`. Fixture **đo** khuyết tật thay vì mô tả: cùng một hàng đọc từ hai phiên (`UTC`/`ISO` và `Asia/Ho_Chi_Minh`/`SQL, DMY`) cho **một** chuỗi dưới luật mới, **hai** dưới luật cũ; rollback `0028` thì hành vi cũ quay lại |
| Đường 2 — `seq` do người ghi kiểm soát | **Đóng, không đụng schema.** Và bản todo cũ ghi sai cách chữa: **`GENERATED ALWAYS AS IDENTITY` không đóng được** — PostgreSQL cho `OVERRIDING SYSTEM VALUE` với bất kỳ ai có quyền INSERT. Cách đúng: verifier đi theo **liên kết**, không theo số thứ tự. Bắt được nhiều hơn hẳn: tiền nhiệm không tồn tại, **rẽ nhánh**, mồ côi, nhiều đầu chuỗi, trùng hash |
| Đường 3 — advisory lock không có test | **Đóng (F66)** |
| Còn lại | `audit_anchor` — mục 2 |

**Hai sự thật CTO tìm ra khi rà lại, nặng hơn cả ba đường:** repo **không có
verifier nào** (chỉ năm file test đọc `at::text` trong chính phiên của chúng,
nên chúng xanh vì trùng cấu hình chứ không vì chuỗi kiểm chứng được), và
`audit_anchor` chưa từng có một dòng. Cái thứ nhất đã sửa: có
`pnpm -F @tide/db verify-audit-chain`, cộng một chân SQL **độc lập** trong
delivery test đi từ đầu chuỗi qua `prev_hash`. Lần chạy CI đầu tiên:
`entries=16 reachable=16 heads=1 forks=0`.

### 3d. Một sự cố về guard, đáng giá hơn mọi phép tiết kiệm

CTO sửa `deploy/delivery-test.sh` **trong lúc một lần chạy đang đọc nó**. Bash
đọc script theo từng đoạn nên parse vỡ, và lần chạy đó **in
`completed and cleaned up` rồi exit 0 sau 2/7 bước** — dọn cluster, không có gì
đỏ.

`AGENTS.md` từng viết *"dòng cuối mới là phán quyết"*. **Câu đó sai.** Nay có
marker chỉ được đặt bởi **dòng cuối cùng** của script, cleanup từ chối exit 0
nếu thiếu nó, và có fixture cấu trúc giữ marker khỏi bị xoá lặng lẽ. Hai luật
mới trong `AGENTS.md`: **không bao giờ sửa file mà một tiến trình đang đọc**, và
**đường thành công của guard cần một nhân chứng khẳng định, không phải sự vắng
mặt của lỗi**.

---

## 4. Đã cân nhắc và **không** làm — để không ai dựng lại

**S1 ở tầng database: chỉ phát hiện, không chặn — có bằng chứng đo được.**
CTO dựng trigger trên `fact_value` (một EXISTS có index, từ chối mọi INSERT đề
ngày tại/sau lưng bất kỳ watermark đã duyệt nào cùng tenant + scenario) và chạy
suite: **hơn hai mươi fixture đỏ**, bắt đầu từ chính seed — submission đã duyệt
của seed mang watermark `2026-01-31 08:00` còn fact của seed đề đúng khoảnh
khắc đó. Nó từ chối cả bản sửa tháng 01 của period chain, baseline F43, các lần
đo độ nhạy của demo approval và revision F57. Đó **không phải** fixture cẩu thả
— đó là cách sản phẩm nạp lịch sử và nhận bản sửa. Vị ngữ phân biệt được thì
phải giải `period_offset`, `entity_scope` và cây tổ chức **trên mỗi lần ghi
fact**. Ghi thành luật kèm lý do trong `packages/db/AGENTS.md`. **Đừng mở lại
nếu không có bằng chứng mới.**

**Tách job delivery làm hai: không cần.** Phép đo cho thấy bốn chân mới của
vòng F66–F70 chỉ tốn ~16 giây; bước nhảy thật là cấu trúc, và F73 đã lấy lại
gần 5 phút bằng một thay đổi nhỏ hơn nhiều.

**Worktree `TIDE-audit-integrity` (`ca8de31`) giữ lại có chủ đích** — nó chứa
hai fixture gốc của auditor. Không xoá cho tới khi founder xác nhận không cần
đối chiếu nữa.

| ID | Việc | Trạng thái | Chi tiết |
|---|---|---|---|
| **STEP5** | Thuộc tính dự báo trên danh mục hợp đồng (bước 5 của 12 bước đã ký) | **Hoãn quyết định — founder chốt 2026-09-04: giữ nguyên, sẽ chốt khi vào pilot** | Kho record có từ `0004` và resolver **đã có SQL đọc nó** (`binding.repository.ts:824-889`), nhưng **không collection/record nào được seed**, không service nào ngoài tầng data chạm, không biểu mẫu nào dùng — một nhánh chưa từng đi. `B4.10` **không thay thế được** nó. Khi vào pilot phải chọn: làm, hay **de-scope bằng văn bản**; để `MISSING` rồi gọi Gate 3 là xong thì không được |

---

## 5. Đường găng

**Đường găng nằm hoàn toàn ở phía founder, và giờ rõ hơn bản trước.** Mục 2 chỉ
còn một việc kỹ thuật (`D13-ANCHOR`) và nó không chặn pilot. Mọi thứ khác chờ:

1. **B3.5** — môi trường dev/test. Blocker đơn lẻ lớn nhất; không có nó thì
   không có số x86, không có số x86 thì không ai ký cam kết hiệu năng.
2. **B5.1/B5.3** — tên người, để **B4.10** biết chọn biểu mẫu nào.
3. **B3.2** — cấp phân loại ATTT, trước khi ký pilot.
4. **F-DATE** — ngày diễn PoC.
5. **Q-METHOD** và ba câu hỏi PTSC còn lại.

---

## 6. Thứ tự CTO đề nghị

1. **Founder trả lời B3.5 và B5.1/B5.3** — hai cái này mở khoá nhiều nhất.
2. **D13-ANCHOR** — mục kỹ thuật cuối cùng còn mở, và nó cần founder chốt ba
   điều (lịch niêm phong, `root_hash` là hash của cái gì, ai ký).
3. **B4.10** ngay khi có tên biểu mẫu thật.

---

## 7. Hai mục mang sang từ bản trước, trạng thái đã đổi

| ID | Việc | Trạng thái | Chi tiết |
|---|---|---|---|
| **B2.6** | Thủ tục can thiệp tay + kiểm chứng vết | **Phần 1 xong · Phần 2 xong 2026-09-06** | Runbook đã viết lại chỉ còn route A (`deploy/manual-intervention-runbook.md`). Phần 2 — công cụ kiểm chuỗi `audit_log` — **đã có**: `pnpm -F @tide/db verify-audit-chain` đi theo liên kết, cộng một chân SQL độc lập trong delivery test. Còn `audit_anchor` (mục 2) trước khi gọi là đủ ở quy mô pilot |
| **B2.8** | Submit bị load-shed đọc là `PROCESSING` trong lúc chưa vào hàng đợi | **Hoãn, đã đo** | Lỗi có giới hạn, tự lành trong ~3 phút, và nhìn thấy được. Đóng thật = claim-and-enqueue nguyên tử — `packages/db` + state machine `submission`, **Ask first**. Lý lẽ đầy đủ ở `PLAN-PoC-Pilot.md` §B2 |
