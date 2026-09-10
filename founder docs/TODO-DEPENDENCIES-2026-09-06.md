# TODO và phụ thuộc — 2026-09-06

Thay cho `TODO-DEPENDENCIES-2026-09-02.md`, giữ bản cũ làm bản ghi lịch sử —
mọi chi tiết của các mục đã đóng trước 2026-09-05 nằm ở đó, bản này không chép
lại.

**Cái gì đổi:** một audit đối kháng chỉ ra **rule #6 chưa từng được thi hành**,
và ba ngày sau đó đóng lại toàn bộ chỗ hở nó tìm ra cộng với chín mục kỹ thuật
khác. Mục 2 trống được một ngày; vòng rà soát tám agent ngày **2026-09-07** mở
lại nó với đúng một mục — `D7-GAP-2`, danger zone, founder xếp vào backlog 2b —
và đóng sáu mục khác tại chỗ.

**Trạng thái mã nguồn — 2026-09-10, sau vòng M1b, M3 và M1c.** `origin/main` ở
**`370ce48`**, run `34458725446` **xanh cả bốn job**.

```
validate                  11m04s   trần 30   biên 18m56s   (3a60a7a: 10m50s)
images                     1m57s   trần 20   biên 18m03s   (3a60a7a:  1m56s)
Gate 1 fixture + browser   6m32s   trần 30   biên 23m28s   (3a60a7a:  6m25s)
Kubernetes delivery path  17m13s   trần 30   biên 12m47s   (3a60a7a: 15m19s)
```

**Delivery tăng ba lần liên tiếp và đây không còn là nhiễu:**
`14m13s → 15m19s → 17m13s`. Biên đi từ 15m47s xuống **12m47s** — mất ba phút
headroom trong hai lần chạy, và nó là job mỏng nhất.

**Toàn bộ phần tăng nằm trong đúng một step.** Đo theo step của job:
`Run end-to-end delivery test` **910s → 1024s** (+114s); `Set up job`,
`Check out source`, `Install pinned Helm`, `Install pinned k3d` đều không đổi
(0–4s). Nên nguyên nhân nằm **trong script**, không phải ở khâu dựng runner.

**Chưa quy trách nhiệm.** Giả thuyết hợp lý nhất là M1c thêm ba gói Univer vào
`packages/grid`, mà web image gói chúng vào bundle — nhưng chưa đo trước-sau
trên cùng một máy, và đó đúng là vết sẹo đã ghi: *"đừng đổ lỗi cho thay đổi của
chính mình khi một gate đỏ, cho tới khi đã đo trước và sau trên cùng máy."*
Phép đo rẻ tiếp theo: cho `delivery-test.sh` in mốc thời gian giữa các pha
(build image · dựng cluster · push · helm · probe), rồi một lần chạy nữa là biết
ba phút đi đâu. **Nếu delivery chạm 25m thì dừng thêm chân mới cho tới khi đo
xong.**

**Trạng thái trước đó — 2026-09-10, sau vòng M1b và M3.** `origin/main` ở
**`3a60a7a`**, run `34438357667` **xanh cả bốn job** — lần chạy CI đầu tiên
chạm `0029` và `0030` trong cluster thật và trong image amd64 gốc. Local `main`
ở `2f98d90` với **14 commit chưa push**; cây làm việc sạch, không worktree kỹ
thuật nào mở ngoài `TIDE-audit-integrity` (giữ lại có chủ đích, xem mục 4).

```
validate                  10m50s   trần 30   biên 19m10s   (f9aff77: 10m32s)
images                     1m56s   trần 20   biên 18m04s   (f9aff77:  2m02s)
Gate 1 fixture + browser   6m25s   trần 30   biên 23m35s   (f9aff77:  6m33s)
Kubernetes delivery path  15m19s   trần 30   biên 14m41s   (f9aff77: 14m13s)
```

**Delivery có biên mỏng nhất — 14m41s — và là job duy nhất đi lên (+66s).**
Không quy cho M1/M2: hai migration `ALTER TABLE … ADD CONSTRAINT` trên bảng
rỗng không tốn một phút, và chưa đo trước-sau trên cùng máy. Ghi lại để lần
sau có cái so; theo dõi biên chứ không theo dõi màu.

**Trạng thái trước đó — 2026-09-08.** `origin/main` ở **`f9aff77`**, run
`34198507905` **xanh cả bốn job**, **0 commit chưa push**, cây làm việc sạch.

Cả ba guard thêm trong vòng rà soát đều được xác nhận **có chạy** trên runner,
không phải xanh vì bị bỏ qua: `ok vanished-pid` (bốn case stray-process),
`WATCHED_RED verb-never-exercised` (route-coverage giữ HTTP method), và
`ok … unanchored` (brief-language bỏ anchor).

```
validate                  10m32s   trần 30 (mới)   biên 19m28s
images                     2m02s   trần 20 (mới)   biên 17m58s
Gate 1 fixture + browser   6m33s   trần 30         biên 23m27s
Kubernetes delivery path  14m13s   trần 30         biên 15m47s
```

`validate` và `images` **trước đây không có trần nào** — thêm ở `f5a86c9`, và
lần chạy này xác nhận chúng không cắt nhầm. Bước fixture stray-process mới tốn
**~4 giây** (10m28s → 10m32s).

**Delivery xuống 14m13s từ 17m06s, và không ai được ghi công cho việc đó.** Đợt
commit này không đụng chân delivery nào, và một lần đo mỗi bên không tách được
cải thiện thật khỏi dao động runner. Giữ qua vài lần chạy nữa thì mới ghi.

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

**Trống.** Vòng rà soát tám agent ngày **2026-09-07** đóng sáu mục tại chỗ và
mở đúng một mục, `D7-GAP-2` — founder đã xếp nó vào **backlog 2b**, làm sau.

`D13-ANCHOR` vẫn ở mục 4 với điều kiện mở lại. `B4.10` dưới đây chờ tên người,
không chờ code, nên nó không thực sự thuộc mục này.

| ID | Việc | Kích thước | Chi tiết |
|---|---|---|---|
| **B4.10** | Biểu mẫu thật thứ ba | Vài vòng | Một template thứ ba publish được, có binding thật, và C3 nộp được nhiều template trong một wave | **Chặn B1.2, và là blocker kỹ thuật duy nhất còn lại.** Phạm vi nói 3–5 biểu mẫu; hiện có hai (`CASHFLOW_DEMO`, `DEBT_PLAN`, `packages/db/src/seed.ts:914` và `:929`). Không phải việc hiệu năng — phần đó đã trả lời — mà là *hình dạng dữ liệu*: C3 hiện chỉ nộp một template nên không thể đo "18 thực thể × 3–5 biểu mẫu". **Cần B5.1/B5.3 trước** để biết biểu mẫu nào là thật; đừng bịa biểu mẫu thứ ba |

---

## 2b. Backlog kỹ thuật — sẽ làm, chưa xếp lịch

Khác mục 4: mục 4 là *đã cân nhắc và quyết định **không** làm*. Mục này là
**sẽ làm**, chỉ chưa xếp vào lịch nào.

| ID | Việc | Kích thước | Chi tiết |
|---|---|---|---|
| **D7-GAP-2** | `0026` chỉ kiểm nơi hàng **đi tới**, không kiểm nơi nó **rời khỏi** | Một vòng nhỏ | **Danger zone — `packages/db/`, báo chứ không tự sửa.** Nhánh `ELSE` của cả hai trigger gánh chung INSERT và UPDATE, và chỉ đọc `NEW`. `UPDATE cell_binding SET tv_id = '<một tv DRAFT>'` gỡ một binding **ra khỏi** tập của template đã publish — tập mà một submission đã duyệt render từ đó — và không bị từ chối. Cùng lỗi trên `consolidation_input`: đổi `consolidated_submission_id` để gỡ một pin D6 khỏi consolidation đã APPROVED. **Bản vá có tiền lệ ngay trong repo:** `0027`, viết sau đúng một migration, dùng `UNION ALL` của `OLD` và `NEW`, và comment của nó nói thẳng lý do. Không probe nào — delivery test lẫn integration test — thử hướng "chuyển đi"; grep `SET tv_id` trả về rỗng. Hash ban đêm (`approval.rendered_hash`) **bắt được**, nên đây là chậm một ngày chứ không phải vĩnh viễn không thấy |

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

## 3e. Vòng rà soát tám agent — 2026-09-07

Tám agent Sonnet read-only, mỗi con một lớp điểm mù: guard mù, fixture mù,
ranh giới tenant, schema, docs sai, công cụ không chạy, lỗi bị nuốt, giả định
môi trường. Năm mục ngoài danger zone đã đóng ở `f5a86c9`; mục thứ sáu là
`D7-GAP-2` ở mục 2.

**Ba report bị CTO bác sau khi tự mở file kiểm** — cả ba đều thuộc một hình
dạng: agent khẳng định một cơ chế mà nó chưa mở ra đọc.

| Agent nói | Cơ chế thật |
|---|---|
| Submit lọt không cần giải trình thiếu hụt tiền mặt | Server trả **422 `MIN_CASH_COMMENT_REQUIRED`**, chứng minh qua ingress, có watched-red ghi tại chỗ |
| Chuỗi audit nhận hash bịa | Trigger `BEFORE INSERT` **ghi đè** `prev_hash`, `payload_hash`, `entry_hash` bằng `:=`; muốn bịa phải có quyền owner |
| Thiếu helm guard làm hỏng surface check | Đo thật: `F51_SURFACE_GUARD=PASS` dưới helm 4.2.3, và nó **hỏng đóng** |

**Và một khuyết tật không agent nào thấy, vì cả tám đều đọc file chứ không
chạy nó.** `stray-processes.sh` chết vì chính `set -euo pipefail` của nó: `ps`
trả non-zero cho một pid đã biến mất giữa hai lần lấy mẫu, và điều đó làm
**phép gán** thất bại — đúng một dòng trước cái kiểm tra viết ra cho chính
cuộc đua đó. Script thoát 1, im lặng, không danh sách. Cả hai nơi gọi đọc
non-zero thành "có stray", nên `worktree.sh done` **từ chối thu hồi worktree
vì những tiến trình không tồn tại**. Một lần chạy là lộ, một `bash -x` là
định vị được dòng.

### Việc thứ sáu, tìm ra khi kiểm chính bản vá của vòng này

`stray-processes.sh` **không có fixture nào đã commit**, trong khi `AGENTS.md`
mô tả nó *"with a watched-red fixture"* và chốt ở dòng 515 rằng **"Every row
above has one."** Cả hai câu đều sai với hàng này: thứ từng được xem đỏ là một
stray cắm tay trong vòng F64, không phải fixture; và **không có gì chạy script
này** — không package script, không bước CI.

Đó chính là guard vừa hoá ra đang hỏng, và nó hỏng bao lâu thì không ai biết
được, vì không có gì chạy nó. Cả `dispose.sh` lẫn `worktree.sh done` đều dựa
vào nó, tức **mọi vòng đều dựa vào nó**.

Đã đóng: bốn case ở `tools/stray-processes-tests/`, nối vào `validate`. Case
`vanished-pid` dùng `lsof` giả để cuộc đua thành tất định, và **đỏ trên bản
script trước `f5a86c9`**, xanh trên bản sau — biến `TIDE_STRAY_PROCESSES_SCRIPT`
để bất kỳ ai cũng kiểm lại được câu đó thay vì phải tin.

**Bản nháp đầu của fixture này mù, và CTO tự bắt được.** macOS `mkdtemp` trả
`/var/folders/...` còn script resolve thành `/private/var/folders/...`, nên
`awk` không khớp đường dẫn nào, thân vòng lặp không chạy, và `vanished-pid`
xanh trên **cả** bản hỏng lẫn bản đã sửa — một fixture không chạm tới dòng code
nào nó nêu tên. Phát hiện khi chạy control chứ không phải khi đọc lại.

### Mục còn để ngỏ — một dòng mỗi cái, chưa đáng một vòng

| Mục | Vì sao chưa làm |
|---|---|
| FK trần trên `consolidation_input` / `submission_cell_value` | Tham chiếu `submission (submission_id)` không kèm `tenant_id`, trong khi `submission` **có sẵn** `UNIQUE (submission_id, tenant_id)` và `cell_binding` thì dùng composite. Hàng lệch tenant lọt FK, rồi lookup tenant-scoped của trigger trượt và `IF parent_state = 'APPROVED'` gặp NULL → **fail open**. App luôn tra theo cặp nên chưa khai thác được qua sản phẩm. Danger zone |
| `audit_anchor` còn `UPDATE`/`DELETE` cho `tide_app` | `0024` thu hồi cho `approval`/`submission_event`/`derivation_snapshot` mà bỏ sót nó. Bảng đang rỗng nên vô hại **hôm nay** — nhưng nó là bảng niêm phong của D13, và `D13-ANCHOR` mới hoãn chứ chưa huỷ. Buộc hai mục này với nhau |
| `schema.test.ts` chỉ thấy `relkind IN ('r','p')` | Không thấy view, sequence, function; và chỉ kiểm SELECT. `fact_current` / `fact_cell` là **view**, được grant tường minh ở `0008:51` — grant mà chính bài test này không bảo vệ được. **Hai agent độc lập cùng chỉ ra** |
| kubectl không pin, không kiểm ở bất kỳ đâu | Server k3s pin chính xác `v1.31.14-k3s1`; client trên máy là `v1.36.1` — **năm minor**, ngoài chính sách skew ±1. Chạy được hôm nay; không có gì báo động khi thôi đúng |
| Nhánh build ARM64 không có CI nào đi qua | `docker buildx imagetools create` chỉ chạy khi `DOCKER_ARCH=aarch64`, tức chỉ trên máy founder. Không đe doạ production (amd64) — đe doạ vòng "verify tại chỗ trước khi merge". `buildx` cũng không nằm trong `require_command` |
| `deployment-surface-check.mjs` gọi `helm` không có version guard | `delivery-test.sh` ngay cạnh có `require_helm_major`. Đo rồi: hôm nay PASS dưới helm 4, và hỏng theo hướng **đóng** |
| Fixture `0027` chỉ lái `UNDER_REVIEW` và `APPROVED` | Trigger là **một biểu thức boolean**, không phải nhánh theo state, nên `PROCESSING` đi cùng đường code. Delivery test đi trọn chu kỳ có submit và xanh, nên hướng nguy hiểm đã đóng bằng đo đạc |
| Hai route ghi có kiểm quyền chỉ nằm trong repository | `refreshConsolidationInputs` và `patchDraftCells` — kiểm tra có và đúng, nhưng ở call site không có tín hiệu nào cho biết hàm đó đang gánh ranh giới tenant. Hàm đầu DELETE rồi re-INSERT cả tập pin, tức *sẽ* bị sờ vào |
| Submit không có toast riêng khi flush hỏng | Rejection nổi tự do, `apps/web/src` không có handler `unhandledrejection`. `saveError` **có** hiện (`GridWorkspace.tsx:500`, `role="alert"`), nên là UX chứ không phải mất tín hiệu |
| Ba denylist/exception theo tên | `dep-check` chặn theo tên chính xác (`drizzle-orm` lọt), `licence-check` có ngoại lệ không kèm version, `no-hardcoded-display-strings` thua một tầng biến trung gian |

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

**`D13-ANCHOR` — hoãn có điều kiện, 2026-09-06.** `audit_anchor` có từ `0007`
và **chưa từng có một dòng nào**; không chỗ nào trong repo ghi vào nó. CTO rà
lại để mô tả cho founder quyết, và ba thứ tìm được nói rằng **không nên làm lúc
này**:

- **Làm nửa vời tệ hơn không làm.** Anchor chỉ có giá trị khi nó **rời khỏi
  database**. Nằm cùng chỗ với thứ nó niêm phong, do cùng role ghi được, nó chỉ
  là một dòng nữa để sửa — nhưng nó **trông** như một control toàn vẹn. Đúng
  hình của `derivation_snapshot`: trông như đã ghim nội dung trong khi chỉ ghim
  định danh, và cả D7-GAP sinh ra từ đó.
- **Làm cho đúng cần câu trả lời chưa có.** Đích đến, ai giữ, ai ký — đó là
  **O12**, đang mở. Chọn bừa một đích đến là quyết định của PTSC, không phải của
  CTO.
- **Lý do ghi trong `0007` không đúng với quy mô này.** Comment nói *"at tens of
  millions of rows"*. Đo lại: **ba** hành động ghi `audit_log`
  (`SUBMISSION_APPROVED`, `TEMPLATE_PUBLISHED`, `OPENING_BALANCE_LOADED`); kể cả
  tính theo ý định 18 đơn vị × 5 biểu mẫu × 12 tháng thì cỡ **một nghìn dòng mỗi
  năm**, và một lần delivery test đầy đủ tạo ra **16 dòng**. Replay từ hàng 1 là
  mili giây. Anchor **không** giải quyết vấn đề chi phí ở đây — vấn đề đó không
  tồn tại. Nó chỉ chống được kẻ có **quyền owner** viết lại toàn bộ chuỗi.

**Ba chi tiết kỹ thuật phải giữ lại, để người sau không tìm lại từ đầu:**

1. `tide_app` đang có đủ `SELECT, INSERT, UPDATE, DELETE` trên `audit_anchor`
   (`0008:34`); **`0024` bỏ sót bảng này**. Vòng nào viết anchor thật thì phải
   kèm `REVOKE UPDATE, DELETE, TRUNCATE`, đúng tiền lệ `0024`. Làm ngay bây giờ
   mua rất ít — bảng có 0 dòng và không ai ghi vào.
2. `seq_from`/`seq_to` neo khoảng vào đúng cột mà D13-FIX (2) vừa chứng minh là
   **người ghi kiểm soát được**. Một anchor mô tả khoảng bằng `seq` thừa hưởng
   nguyên lỗ vừa vá. Nếu làm thì biên khoảng phải là **hash**
   (`from_entry_hash`/`to_entry_hash`), `seq_*` giữ lại chỉ để người đọc.
3. `root_hash` thực chất chỉ cần là `entry_hash` của hàng cuối khoảng: chuỗi
   hash **đã** là một cam kết cho mọi hàng phía trước, nên hash-của-chuỗi-nối
   không mạnh hơn. Merkle chỉ đáng nếu có ngày phải chứng minh **một** bản ghi
   rời mà không đưa cả chuỗi — và yêu cầu đó nằm trong **O12**.

**Điều kiện mở lại:** O12 có câu trả lời, **hoặc** pilot mở và có dữ liệu đã ký
thật. Cái nào đến trước.

**Phần còn lại của D13 đã đủ dùng và không chờ mục này:** preimage không phụ
thuộc phiên ghi (`0028`), verifier đi theo liên kết chạy bằng một lệnh, một chân
SQL độc lập kiểm chuỗi trong cluster mỗi lần CI, advisory lock có nhân chứng.
Đó là bốn thứ người ta thực sự dùng khi có nghi vấn; anchor là lớp cuối, không
phải lớp đầu.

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

**Đường găng nằm hoàn toàn ở phía founder, và giờ rõ hơn bản trước.** Mục 2
không còn việc kỹ thuật nào. Mọi thứ còn lại chờ:

1. **B3.5** — môi trường dev/test. Blocker đơn lẻ lớn nhất; không có nó thì
   không có số x86, không có số x86 thì không ai ký cam kết hiệu năng.
2. **B5.1/B5.3** — tên người, để **B4.10** biết chọn biểu mẫu nào.
3. **B3.2** — cấp phân loại ATTT, trước khi ký pilot.
4. **F-DATE** — ngày diễn PoC.
5. **Q-METHOD** và ba câu hỏi PTSC còn lại.

---

## 6. Thứ tự CTO đề nghị

1. **Founder trả lời B3.5 và B5.1/B5.3** — hai cái này mở khoá nhiều nhất.
2. **B4.10** ngay khi có tên biểu mẫu thật.
3. **`D7-GAP-2`** khi founder xếp lịch — một vòng nhỏ, bản vá đã có tiền lệ
   trong `0027`, và nó là thứ duy nhất trong backlog kỹ thuật.
4. **Không tự mở thêm vòng nào ngoài ba mục trên.** Vòng rà soát 2026-09-07 đã
   soi tám lớp điểm mù và mười mục nó để ngỏ đều có lý do viết sẵn ở 3e — cố
   nhét thêm một vòng lúc này là làm việc để trông như đang làm việc.

---

## 7. Hai mục mang sang từ bản trước, trạng thái đã đổi

| ID | Việc | Trạng thái | Chi tiết |
|---|---|---|---|
| **B2.6** | Thủ tục can thiệp tay + kiểm chứng vết | **Phần 1 xong · Phần 2 xong 2026-09-06** | Runbook đã viết lại chỉ còn route A (`deploy/manual-intervention-runbook.md`). Phần 2 — công cụ kiểm chuỗi `audit_log` — **đã có**: `pnpm -F @tide/db verify-audit-chain` đi theo liên kết, cộng một chân SQL độc lập trong delivery test. Còn `audit_anchor` — bảng niêm phong vẫn cho `tide_app` `UPDATE`/`DELETE`, xem 3e — trước khi gọi là đủ ở quy mô pilot |
| **B2.8** | Submit bị load-shed đọc là `PROCESSING` trong lúc chưa vào hàng đợi | **Hoãn, đã đo** | Lỗi có giới hạn, tự lành trong ~3 phút, và nhìn thấy được. Đóng thật = claim-and-enqueue nguyên tử — `packages/db` + state machine `submission`, **Ask first**. Lý lẽ đầy đủ ở `PLAN-PoC-Pilot.md` §B2 |
