# TODO và phụ thuộc — 2026-09-02

Thay cho `TODO-DEPENDENCIES-2026-08-31.md`, giữ bản cũ làm bản ghi lịch sử.
**Bản này thay tại chỗ bản sáng nay cùng ngày**, sau khi B2.8 được đo lại và
F56 bị rút.

**Đường găng đã đảo chiều.** Tuyến hiệu năng F49–F55 đóng. Bốn tháng vừa rồi
đường găng nằm ở mã nguồn; giờ nó nằm ở **bốn câu hỏi gửi PTSC và một biểu mẫu
thứ ba**. Không còn vòng kỹ thuật nào chặn việc mở pilot.

**Trạng thái mã nguồn.** `origin/main` ở `8074eeb`, CI xanh cả bốn job
(run `33574187185`). Local `main` ở `01c5825`, **7 commit chưa push**, toàn bộ là
tài liệu — không có commit nào chạm mã sản phẩm, nên CI sẽ không đổi kết quả.
Không có vòng kỹ thuật nào đang chạy, không có worktree nào mở.

**Đổi so với bản sáng nay:** B2.8 đo lại và **hoãn** (mục 5) · F56 viết rồi
**rút** · B4.2 sửa lại ghi chú sau câu hỏi của founder — nó **không** bị buổi
diễn PoC chặn (mục 2).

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

| ID | Việc | Kích thước | Xong nghĩa là gì | Chi tiết |
|---|---|---|---|---|
| **B4.10** | Biểu mẫu thật thứ ba | Vài vòng | Một template thứ ba publish được, có binding thật, và C3 nộp được nhiều template trong một wave | **Chặn B1.2, và là blocker kỹ thuật duy nhất còn lại.** Phạm vi nói 3–5 biểu mẫu; hiện có hai (`CASHFLOW_DEMO`, `DEBT_PLAN`, `packages/db/src/seed.ts:914` và `:929`). Không phải việc hiệu năng — phần đó đã trả lời — mà là *hình dạng dữ liệu*: C3 hiện chỉ nộp một template nên không thể đo "18 thực thể × 3–5 biểu mẫu". **Cần B5.1/B5.3 trước** để biết biểu mẫu nào là thật; đừng bịa biểu mẫu thứ ba |
| **B2.6** | Thủ tục can thiệp tay + kiểm chứng vết | **Đang mở lại phạm vi** | Runbook đã viết và bị đánh dấu **NOT APPROVED** 2026-09-02: review trả 9 blocker, ba cái nặng nhất đúng — route backdate là đúng thứ luật #6 và D7 cấm, **và nó cũng không chạy được** (fact đã duyệt được ghim `snapshot_id` nên xếp trên mọi dòng lùi ngày, `binding.repository.ts:574-577`), còn before/after của template đo `fact_current` là proxy chứ không phải cái resolver đọc. **Còn sống: route A** và kỷ luật SQL. Đường đúng cho số đã ký sai là **phiên bản mới → F57**. B2.6 đóng khi có: runbook đã sửa (chỉ route A + class 5/6/7 tách riêng), công cụ kiểm chuỗi, và một lần diễn tập phục hồi thật |
| **B4.2** | Tách người lập / người duyệt, enforce `role_code` | **Một vòng lớn** | **Định cỡ lại 2026-09-02.** Không phải "bật một khớp có sẵn": `roleCode` là chuỗi tự do (`me.ts:7`, `administration.ts:48`, và `app_user.role_code` không có CHECK), và mô hình phân quyền hành động là **nhị phân** — mười chỗ hỏi `PARENT_APPROVER`, không chỗ nào hỏi `UNIT_APPROVER`. `action-authorization.ts:25-27` cấp **toàn bộ** bản đồ trạng thái cho bất kỳ ai sở hữu thực thể, không hỏi vai; thêm `UNIT_PREPARER` hôm nay sẽ tạo một tài khoản duyệt được y hệt người duyệt. Chỗ phải sửa thì **tập trung** (nhánh chủ sở hữu + cặp song sinh của nó), mười chỗ kia nói về phạm vi nhìn thấy chứ không phải hành động. **Founder chốt 2026-09-02: ngày diễn PoC còn xa, nên B4.2 chạy trước.** Hai điều kiện ở mục 6 vẫn áp: `UAT.md` ghi rõ phần nào áp cho tag nào, và không gắn tag mới cho buổi diễn sau khi vòng này merge. Kế hoạch ở `PLAN-THREE-TASKS-2026-09-02.md` |
| **F57** | Đường phiên bản mới cho hồ sơ đã duyệt | **Một vòng lớn, Ask first — founder đã duyệt 2026-09-02** | `supersedes_id` được đọc ở chín chỗ trong `apps/api/src` và **ghi ở không chỗ nào**; `commit.service.ts:145` từ chối `APPROVED → DRAFT` với comment nói rõ nó chờ *"the version model and snapshot pinning decision"*. Founder vừa quyết. **Không cần migration** — `0009` đã có đủ ràng buộc (slot+version unique, `supersedes_id` unique, chain check, partial unique index một bản hiện hành), và phía tiêu thụ đã dựng sẵn (`has_successor`, `stale`, chuỗi i18n). Việc còn thiếu là **một writer**. Brief: `BRIEF-F57.md` |
| **C2-FIX** | Xoá `assertDevelopmentContextAllowed` | Nửa vòng, **gộp vào vòng B4.2** | Guard không thể đỏ: ternary ở `app.module.ts:94` chọn theo `NODE_ENV === 'production'`, lời gọi ở `:103` nằm trong nhánh `else` nơi điều kiện đã sai sẵn. Giá trị là gọn gàng, **không phải an toàn**; check thật là `prove_dev_headers_rejected` trong delivery test và nó phải còn xanh sau khi xoá. Gộp vào B4.2 vì cùng vùng file, và vì giao cho model khác là cách xử lý đúng cho việc F53 descope do classifier |

---

## 3. Việc đã đóng trong tuyến vừa rồi — để không ai mở lại

| ID | Đóng bởi | Kết quả |
|---|---|---|
| **B1.3** | F50, F52 Part B | 5 hồ sơ đồng thời × 5 wave ở admission 4: p95 **1.660,581 ms**, trần **1.671,233 ms**, mọi wave có job xếp hàng thật. Cổng `p95 < 2.000` / `max < 3.000` đạt. 17 hồ sơ (stress) vẫn ngoài cổng |
| **B1.5** | F52, F54 | Envelope: **1 replica · admission 4 · 512Mi giữ nguyên** (đỉnh đo 148,07 Mi trên toàn dải admission 1–4, cả dải trải đúng 3,97 Mi — bộ nhớ **chưa bao giờ** là ràng buộc) · connection **`R × 30`** (`R × 31` nếu bật notify). Công thức ở `deploy/database-roles.md` |
| **B2.3** | F47, F53, F54 | `/readyz` kiểm database sống, đòi `connected`, và có **heartbeat runtime** mỗi 60 s trên cả hai hàng đợi. Heartbeat **báo cáo chứ không gate**, có chủ đích |
| **B2.4** | F47, F54 | Probe tách liveness/readiness; **backlog** (`queuedCount`/`activeCount`/`readyCount`/`deferredCount`) trong body `/readyz` và một dòng JSON ra stdout mỗi mẫu |
| **B2.7** | F48 | Ma trận resolver vào CI qua **cả hai** executor (pool và transaction). Bốn control tự chạy lại đều đỏ đúng chỗ |
| **O23 (một nửa)** | PTSC, 2026-09-01 | Hợp nhất dòng tiền là `FULL` bất kể tỷ lệ sở hữu. Phép `SUM` không trọng số trong resolver là **đúng**, không phải tạm thời. F55 chặn ở khâu phát hành mọi `method <> 'FULL'` |
| **Append-only bản ghi phê duyệt** | F55 | Migration `0024` thu hồi `UPDATE`/`DELETE`/`TRUNCATE` trên `approval`, `submission_event`, `derivation_snapshot`; delivery test kiểm 15 thao tác bị cấm thay vì 6 |

---

## 4. Đã cân nhắc và **không** làm — để không ai dựng lại

| ID | Quyết | Vì sao |
|---|---|---|
| **F56** | **Rút trước khi chạy**, 2026-09-02 | Review trả `NO-GO` với 7 blocker, tất cả đúng trên source. Bốn cái phá thiết kế chứ không phải câu chữ. Brief giữ lại, đánh dấu `WITHDRAWN`, đủ bốn lý do |
| **Roll back khi enqueue hỏng** | Không an toàn | `boss.send()` là `INSERT` autocommit trên pool riêng của pg-boss (`manager.js:780-781`), và `submit-queue.service.ts:225` gộp mọi lỗi send thành `QUEUE_UNAVAILABLE`. Exception **không chứng minh** chưa insert → có thể huỷ hồ sơ mà worker đang giữ thật |
| **Chèn thẳng vào `pgboss.job` trong giao dịch của mình** | Không | Đó là schema nội bộ của thư viện; nâng phiên bản là gãy im lặng |
| **Nâng replica cho hiệu năng** | Chưa cần | F52 chuyển vế replica sang vòng riêng và F50/F54 đã đạt cổng với **một** replica ở admission 4. Nó là tối ưu, không phải blocker |

---

## 5. B2.8 — đo lại và **hoãn**

Đây là mục duy nhất đổi trạng thái hôm nay, và nó đáng đọc hết vì mô tả cũ sai.

**Cơ chế.** `claimProcessing` commit `PROCESSING`
(`submit-coordinator.service.ts:188`) rồi `:197` mới enqueue. Hỏng ở giữa thì hồ
sơ đọc `PROCESSING` trong khi không có job. Có **ba** điểm enqueue: `:104`
(`ensureProcessingHandoff`, không tự claim), `:126` (`claimAfterTimeout`), `:197`
(load-shed).

**Người dùng thật sự trải qua gì.** Nhận **HTTP 503**. Hồ sơ hiển thị `PROCESSING`
và **không có nút bấm lại** — `SubmissionDetail.tsx:165-170` đặt `nextStates = []`
ở trạng thái đó, có chủ đích. SPA poll mỗi **3 giây**
(`useSubmissionProcessingPoll.ts`). Reconciler định kỳ 60 s
(`submit-queue.service.ts:359`) quét toàn tenant qua DB nên **pod nào khoẻ cũng
nhặt được hồ sơ của pod khác**; sau grace 120 s là **tối đa ~3 phút** hồ sơ về
`DRAFT` với event `WORKER_LOST` (`commit.service.ts:648`) và banner tiếng Việt
(`i18n.ts:417`). Không mất dữ liệu, không sai số, audit nguyên vẹn.

**Vì sao không sửa bằng compensation.** Bốn lý do, đều kiểm trên source:

1. Exception của `boss.send()` không phân biệt được "chưa insert" với "đã insert
   nhưng mất ack" — xem mục 4.
2. Khoảng chết khi **tiến trình chết** giữa `:188` và `:197` thì compensation
   không chạm tới được.
3. Defect "thành công im lặng" còn nằm ở nhánh inline `processDraft`
   (`commit.service.ts:830-856`) — nhánh đi khi limiter còn chỗ, tức đường
   thường gặp nhất.
4. Kiểm tra theo state đọc từ object đã nạp là **sai** ở `:604`, `:876`, `:893`
   vì đó là ảnh chụp **trước CAS**; từ chối dựa trên nó là phá replay hợp lệ.

**Đóng thật = claim-and-enqueue nguyên tử**: một bảng outbox ghi trong cùng giao
dịch với claim, một dispatcher đẩy sang pg-boss. Điều đó nằm trong `packages/db/`
(**danger zone**, review từng dòng) và `submission` state machine là
**Ask first** — cần founder duyệt.

**Khuyến nghị: hoãn.** Lỗi có giới hạn, tự lành trong ~3 phút, và người dùng nhìn
thấy nó đổi. Pilot chưa từng gặp. Nếu pilot gặp thật thì lúc đó có số liệu để
quyết, và quyết đúng hơn bây giờ.

---

## 6. B4.2 và buổi diễn PoC — câu hỏi của founder, trả lời đầy đủ

**Buổi diễn không bị B4.2 ảnh hưởng.** Nó chạy ở `poc-demo-2` (`84caf1c`), **191
commit sau lưng `main`**. Tag không dịch. B4.2 land trên `main` thì không có cách
nào lên màn hình buổi diễn.

Hai điều kiện thật, và ghi chú cũ của em đã không nói ra:

1. **`UAT.md` không đóng băng cùng tag.** Nó sống trên `main` và vẫn được sửa —
   hiện hơn tag **47 dòng**. B4.2 viết lại bảng tài khoản đăng nhập trong đó.
   Diễn ở tag mà đọc kịch bản ở `main` thì kịch bản mô tả một mô hình phân quyền
   sản phẩm trên tag không có. Cách xử lý đã có tiền lệ: mục D65 trong `UAT.md`
   ghi rõ *"không thay đổi lịch sử của `poc-demo-1`"* — làm y như vậy.
2. **Đừng gắn tag mới cho buổi diễn sau khi B4.2 merge**, hoặc nếu gắn thì diễn
   tập lại toàn bộ: nó đổi hành vi đăng nhập của cả bốn tài khoản.

Vậy thứ tự em xếp B4.2 sau B4.10 là **ưu tiên**, không phải rủi ro. Anh muốn đảo
thì đảo được.

---

## 7. Đường găng

```
B3.5 ─────────────────► B1.4 (số trên x86)
B3.4 ─────────────────► B2.5 (diễn tập phục hồi) ─┐
B5.2 ──────────────────────────────────────────────┼──► MỞ PILOT
B5.1 + B5.3 ──► B4.10 ──► B1.2 (18 × 3–5 biểu mẫu) ┘
B2.6 ──────────────────────────────────────────────┘
B3.2 ─────────────────► ký hợp đồng pilot
F-DATE ───────────────► buổi diễn PoC (độc lập với mọi nhánh trên)
```

**Không mở pilot khi B1.2, B2.5, B5.2 chưa xong.**
Đã đóng: B3.1 · B1.1 · B1.3 · B1.5 · B2.3 · B2.4 · B2.7 · B4.0/D65 · O23 (một nửa).

**Đáng chú ý:** B4.10 giờ phụ thuộc người (B5.1/B5.3), không phụ thuộc mã. Không
ai trong nhóm kỹ thuật biết biểu mẫu thứ ba nên là biểu mẫu nào.

---

## 8. Thứ tự CTO đề nghị

1. **Gửi PTSC bốn câu hỏi** — Q-METHOD, B3.5, B3.4, B3.6 — và **hỏi lại B3.2**.
   Không tốn giờ dev, lead time dài nhất, chặn nhiều nhất. Làm hôm nay.
2. **Chốt ngày diễn PoC**, rồi đi thử A1.3 trên máy/máy chiếu/mạng thật.
3. **Xin tên người cho B5.1 và B5.3.** Đây là thứ mở khoá B4.10, và nó là việc
   người chứ không phải việc mã — nên nó phải đi trước, không đi sau.
4. **B2.6 runbook** — không cần dev, và đã thành blocker pilot.
5. **B4.10** biểu mẫu thứ ba, ngay khi có người nghiệp vụ ở bước 3.
6. Sau buổi diễn PoC: **B4.2** (hoặc trước, theo mục 6), rồi **C2-FIX** khi tiện.
7. **B2.8**: hoãn. Mở lại nếu pilot gặp thật.

**Điều đáng nói nhất:** không còn vòng kỹ thuật nào chặn. Việc còn lại là bốn câu
hỏi, một buổi diễn, hai cái tên, và một biểu mẫu.
