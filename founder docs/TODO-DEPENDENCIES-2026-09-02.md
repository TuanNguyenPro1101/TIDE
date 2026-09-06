# TODO và phụ thuộc — 2026-09-02

> **Thay bởi `TODO-DEPENDENCIES-2026-09-06.md`.** Giữ lại làm bản ghi lịch sử;
> đừng sửa và đừng đọc bản này để biết trạng thái hiện tại.

Thay cho `TODO-DEPENDENCIES-2026-08-31.md`, giữ bản cũ làm bản ghi lịch sử.
**Bản này thay tại chỗ bản sáng nay cùng ngày**, sau khi B2.8 được đo lại và
F56 bị rút.

**Đường găng đã đảo chiều.** Tuyến hiệu năng F49–F55 đóng. Bốn tháng vừa rồi
đường găng nằm ở mã nguồn; giờ nó nằm ở **bốn câu hỏi gửi PTSC và một biểu mẫu
thứ ba**. Không còn vòng kỹ thuật nào chặn việc mở pilot.

**Trạng thái mã nguồn — cập nhật 2026-09-04 tối, sau khi push và đọc CI.**
`origin/main` ở **`8dbd7df`**, run `33894504133` **xanh cả bốn job**. Không còn
commit nào chưa push.

**Đây là lần đầu tiên delivery job chạm tới bước 5/7 trên runner**, nên cũng là
**bằng chứng CI đầu tiên** cho bản vá token F61 — trước đó nó chỉ được chứng minh
trên laptop ARM64:

```
16:29:37  Helm major 3 accepted: v3.21.4+g813176c
16:37:12  F60 restoring the corrected chart
16:37:29  F60 clean in-container assertion: apiPods=1 webPods=1
16:50:12  F61_TOKEN_NEGATIVE_RED=aged token ... after 310s: HTTP 401
16:50:13  F61 aged-token negative restored: ... HTTP 200 after the boundary re-mint
```

`validate` cũng chạy deployment-surface check dưới helm ghim và xanh — consumer
thứ hai mà brief F62 v1 bỏ sót.

**Biên delivery job, đã đo chứ không còn ước lượng:** `16:29:31 → 16:50:26` =
**20 phút 55 giây** trên trần `timeout-minutes: 30` → **còn 9 phút 5 giây**, và
`sleep 310` của F61 chiếm 5 phút 10 trong đó. Đây là con số phải canh mỗi khi
thêm chân mới vào delivery test.

**F63 đã đóng 2026-09-05** (merge `cab4522`) — chi tiết ở mục 2. Việc kỹ thuật
còn lại là **F64**, một vòng rất nhỏ, và **B4.10**, thứ chờ tên người chứ không
chờ code.

Không có vòng kỹ thuật nào đang chạy, không có worktree nào mở, cluster/registry
sạch, build cache đã prune 13,22 GB.

**Đổi so với bản sáng nay:** B2.8 đo lại và **hoãn** (mục 5) · F56 viết rồi
**rút** · B4.2 sửa lại ghi chú sau câu hỏi của founder — nó **không** bị buổi
diễn PoC chặn (mục 2) · **F60, QA-POC3 và F61 đã đóng**; F59 dừng ở một câu hỏi
thiết kế (`D13-FIX`) chờ founder quyết khi vào pilot.

**Đường găng kỹ thuật giờ trống.** Sau F61 không còn vòng kỹ thuật nào chặn
pilot. Việc còn lại chia làm ba: **bốn câu hỏi gửi PTSC** (mục 1), **hai quyết
định để dành cho pilot** (`STEP5`, `D13-FIX`), và **B4.10 — biểu mẫu thật thứ
ba**, mà B4.10 lại chờ B5.1/B5.3 cho tên người. Nghĩa là: **đường găng hiện nằm
hoàn toàn ở phía founder**, không ở phía code.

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
| **F59** | Công cụ kiểm chuỗi `audit_log` | **Dừng ở Part A — cần anh quyết** | **Chuỗi hash không kiểm chứng được qua các phiên.** Trigger băm `at::text`, mà chuỗi đó render theo `TimeZone`/`DateStyle` của **phiên ghi**, và không gì trong repo ghim hai thứ đó. Em tự dựng lại: cùng cấu hình thì khớp, khác cấu hình thì lệch toàn bộ (`2026-09-23 17:23:45.678901+00` vs `24/09/2026 00:23:45.678901 +07`). Dữ liệu **không hỏng**; cái hỏng là **khả năng chứng minh về sau**. Đây là khuyết tật thiết kế **D13**, không phải lỗ công cụ. Chi tiết và hai phương án ở `REPORT-F59.md` |
| ~~**F60**~~ | Tắt `automountServiceAccountToken` | **Đóng 2026-09-04** | Đặt trên pod template của **cả hai** Deployment. Delivery test chứng minh trong container: token vắng → vá live thành `true` → pod mới **có** token → khôi phục → lại vắng, ba mã pod khác nhau. Em tự chạy lại delivery test, exit 0, cluster và registry sạch |
| ~~**QA-POC3**~~ | Đi bộ kịch bản QA trên `poc-demo-3` | **Đạt sau hai lượt, 2026-09-04** | Lượt hai đóng hai chỗ hụt của lượt một, và **cả ba chỗ hụt qua hai lượt đều là lỗi kịch bản của CTO, không phải lỗi sản phẩm**. C5 lần đầu đạt tới được: hợp nhất đã duyệt vẫn ghim `UNIT_A v1` với ô `CHILDREN` đọc `1.000.000.000` trong khi con đã là `2.000.000.000`. B9 có đọc ngược database. Hai lượt ghi trong `UAT.md` |
| ~~**F61**~~ | Hai guard đỏ theo đồng hồ chứ không theo code | **Đóng 2026-09-04**, merge `e1a3207` | CI đỏ hai lần liên tiếp, **không lần nào do commit nó đậu lên**. (1) Token Keycloak sống **300 s**, `clockTolerance` 5 s → trần 305 s; CI cách **304,803 s** giữa lần dùng token và lỗi D65 — **còn 0,197 s biên**. Đo bằng một lần đọc cấu hình và một phép trừ, **không cần tái hiện lỗi** — brief v2 của CTO buộc nó sau một cổng chỉ mở được bằng lỗi bắt được, nên một vòng đã dừng oan. (2) `57P01` **chưa ai tái hiện được**; guard mới chỉ làm lỗi tự khai tên tại dòng của nó thay vì đến vô danh sau một suite đã xanh — không tuyên bố đã sửa race. Khi review CTO tìm ra **bản sao thứ hai**: `ACCESS_TOKEN` cũng đã ~260 s tuổi trên trần 305 s, và vá mỗi token cha sẽ làm lỗi thứ hai *với tới được* thay vì được sửa. CTO tự chạy delivery test end-to-end (negative đỏ 401 → xanh 200), F52 5/5, 368 test 0 error. **Biên mới phải canh: `sleep 310` cộng 5m10s vào job delivery** (3 lần xanh gần nhất 14m39s / 14m57s / 12m29s, trần 30 phút → còn ~10 phút). Chi tiết ở `REPORT-F61.md` và merge `e1a3207` |
| ~~**F63**~~ | Race trong replay idempotency của `submission` | **Đóng 2026-09-05**, merge `cab4522` | Bên thua giờ trả **`SUBMIT_CONTENDED` / HTTP 503** thay vì nói token thuộc tenant khác, và **chỉ khi cả hai** điều kiện đúng: hàng vẫn `DRAFT` **và** lookup theo tenant trả `undefined`. `replayProcessingClaim` cùng bản copy inline **không đổi một dòng**; hai call site `:879`/`:896` không bị chạm. CTO tự bẻ hai kiểu — bỏ điều kiện lookup thì **3 test đỏ**, bỏ kiểm trạng thái thì **2 test đỏ** — và fixture bắt được cả hai là cái CTO **tự thêm vào brief v4** sau khi soi ra lỗ trong chính vị ngữ của mình: không có nó thì ba test kia đều qua với một bản sửa sai, và người dùng sẽ được bảo thử lại một token đã bị chiếm vĩnh viễn. CTO tự chạy delivery test: `503 SUBMIT_CONTENDED` qua ingress, lock wait **quan sát trong `pg_stat_activity`** chứ không suy từ thời gian, đúng 1 sự kiện claim, settings khôi phục `15000/4`. Brief đi **4 phiên bản**, sol `NO-GO` hai lần (6 + 4 blocker, đúng cả 10). **Chưa chứng minh: CI** — chờ anh push |
| **F64** | Lệnh kiểm tiến trình lạc không đủ tập | Một vòng rất nhỏ | Lệnh dọn dẹp mọi brief đều mang — `ps aux | grep -E "tsx.*src/main.ts|node.*apps/api"` — **không thể thấy** tiến trình không phải node. Vòng F63 chạy đúng lệnh đó, nhận rỗng, báo cáo trung thực, mà vẫn để lại **bảy** tiến trình `bash -c source deploy/delivery-test.sh` chạy **68 phút**, chặn trên fifo; CTO tìm ra khi nghiệm thu. Đúng nguyên tắc `AGENTS.md` *"hỏi guard của mình liệt kê tập nào"* — lần này áp vào chính lệnh CTO phát ra mỗi vòng. Phép kiểm đủ tập là liệt kê theo **thư mục làm việc** (`lsof -a -d cwd` lọc theo worktree): bắt cả bảy trong 0,4 giây. Cần loại trừ shell đang gọi, nên là một vòng riêng và sửa trong `AGENTS.md` |
| ~~**F65**~~ | Delivery test tự khai khi 401 là do token hết hạn | **Đóng 2026-09-05** — token **thứ tư** hết hạn, lần này trên CI | **Token thứ ba hết hạn, vá lẻ lần thứ ba.** F61 vá `PUBLISH_TOKEN` và `ACCESS_TOKEN`; run `33943942999` đỏ vì `unit_b_token` — đúc trước `04:32:33`, bị từ chối `04:37:38`, **đúng 305 giây**. Nguyên nhân trực tiếp: chân F63 chèn hai lần rollout pod vào giữa lúc đúc và lúc dùng, tiêu **56 giây** của ngân sách đó. Đã vá instance (`3d39cbb`), **chưa vá lớp**. Thứ đáng lẽ bắt được cả ba: khi delivery test nhận `401`, nó **giải mã token và in tuổi** thay vì chỉ nói `returned HTTP 401` — biến một thông báo câm thành một thông báo tự khai nguyên nhân, đúng nguyên tắc `AGENTS.md` *"khi một guard phụ thuộc thứ môi trường có thể không có, hãy để chính nó nói ra"*. Vá từng token là chữa triệu chứng; token thứ tư sẽ đến — **và nó đến ngay hôm đó**: run `33966245498` đỏ ở chân D65 vì `parent_token` (đúc ở boundary `period-cycle`) đã **311,87 s** khi `prove_d65_child_approval` gửi transition review bằng nó; trần 305 s. Không phải lỗi commit — chính công việc D7-GAP làm phần chạy phía trước dài thêm. **Đã sửa cả hai tầng:** (a) instance — đúc lại parent token ở boundary `d65-consolidation`, cạnh chỗ đã đúc lại token đơn vị; (b) **lớp** — mọi lần script lỗi, trap in tuổi của **từng** token còn trong scope kèm trần, và đánh dấu cái đã quá hạn là nguyên nhân. Trap đọc được biến local nhờ bash scope động, nên nó thấy `parent_token` vốn không phải biến global. Có fixture riêng trong `tools/delivery-test-tests/`, watched-red bằng cách bỏ dòng đánh dấu |
| **D7-GAP** | **Rule #6 chưa thật sự được thi hành: một hình đã duyệt sửa được mà không cần UPDATE nào** | **Nửa đầu đóng 2026-09-05** — CTO tự làm, hai commit `bab05d3` + `4f4c78e` · **còn mở ba mục dưới** | **Gốc chung:** D7 ghim **định danh** (`tv_id`, `fact_watermark`), không ghim **nội dung**; append-only chỉ phủ hai động từ trên năm bảng. **Đã làm — (1) phát hiện, `0025`:** lúc duyệt, `approval` lưu **hash sha256 của toàn bộ ô đã render** (134 ô với biểu mẫu hợp nhất demo) cộng số ô; một verifier dựng lại đúng workbook đó tại **đúng watermark và eval context đã ghim** rồi so. Nó **không liệt kê bảng, động từ hay grant nào**, nên đường ghi thứ tư không ai nghĩ ra vẫn bị bắt — và nó bắt được thật, xem **F72**. Hồ sơ đã duyệt mà không có hash đọc là **unverifiable**, câu trả lời thứ ba, không phải "sạch". **Đã làm — (2) chặn, `0026`:** trigger từ chối mọi INSERT/UPDATE/DELETE lên `cell_binding` và `platform_call` khi `template_version` không còn `DRAFT`, và lên `consolidation_input` khi hồ sơ hợp nhất đã `APPROVED`. **CTO đã nói sai một điểm với anh và sửa lại ở đây:** S3 **không phải** một dòng `REVOKE` theo tiền lệ `0024` — `refreshConsolidationInputs` xoá rồi chèn lại cả bộ pin, đó là cách duy nhất bộ pin được dựng, nên `REVOKE` sẽ làm hỏng sản phẩm. Luật phải có điều kiện, nên phải là trigger. Mọi fixture ghi bằng **`tide_app`** (credential API thật đang chạy, và `0008` cấp cho nó UPDATE/DELETE trên cả ba bảng), watched-red đủ: gỡ trigger → 5 đỏ; đổi mã hoá giá trị thành hằng → 3 đỏ; thay watermark ghim bằng `now()` → 1 đỏ. `pnpm -F api test` **380/380**, `@tide/db` 76/76. **Đã làm — (3) lịch và báo động (`b6f66c1`):** `RenderDriftVerifier` chạy **03:30 giờ Việt Nam** mỗi đêm trên chính pg-boss của export (không mở client thứ hai — công thức connection `R × 30` là cam kết B1.5, không đáng đổi vì một job dọn dẹp). Nói ra kết quả: `error` kèm danh sách hồ sơ khi có hình đã ký bị dịch, `warn` khi có hồ sơ đã duyệt mà control này không phát biểu được, `log` khi sạch. Drift **không** làm job thất bại — pg-boss sẽ retry một phép tính cho ra đúng kết quả cũ và chôn phát hiện dưới nhiễu retry; nhưng **run** hỏng thì vẫn ném, vì một lần kiểm chưa chạy xong không phải là "sạch". **Đã làm — (4) bản bị thay thế (`b6f66c1`):** verifier lấy overlay **theo submission id** thay vì để materialise tra theo `is_current` — nếu không, mọi hồ sơ đã revise sẽ báo drift giả vào pilot. **Đã làm — (5) S1 qua đường sản phẩm (`05f408f`):** loader opening-balance từ chối một entry đề ngày **tại hoặc sau lưng** watermark của hồ sơ đã duyệt của chính đơn vị đó, ở kỳ đó **hoặc kỳ sau** — đúng hình tấn công của audit. **Còn mở, và là quyết định có bằng chứng chứ không phải bỏ sót: S1 ở tầng database vẫn chỉ phát hiện, không chặn.** CTO đã dựng thử trigger trên `fact_value` (một EXISTS có index, từ chối mọi INSERT đề ngày tại hoặc sau lưng bất kỳ watermark đã duyệt nào trong cùng tenant + scenario) và **đo**: hơn **hai mươi** fixture đỏ, bắt đầu từ chính seed — submission đã duyệt của seed mang watermark `2026-01-31 08:00` còn fact của seed đề đúng khoảnh khắc đó. Nó từ chối cả bản sửa tháng 01 của period chain, baseline F43, các lần đo độ nhạy của demo approval và revision F57. Đó **không phải** fixture cẩu thả — đó là cách sản phẩm nạp lịch sử và nhận bản sửa, và vị ngữ mức tenant không phân biệt được chúng với cuộc tấn công. Vị ngữ phân biệt được thì phải giải `period_offset`, `entity_scope` và cây tổ chức **trên mỗi lần ghi fact** — chậm, ở đường ghi nóng nhất, và đúng loại guard bỏ sót trường hợp không ai liệt kê. Nên phần dư — một người ghi SQL trực tiếp cầm `tide_app` — thuộc về **phát hiện** (`0025` + job đêm), có chủ đích |
| ~~**F72**~~ | `submission_cell_value` sửa được ngoài trạng thái nháp, và nó **đổi số** | **Đóng 2026-09-05** (`111cbdc`) — founder chốt phương án A | **Bề mặt thứ tư, audit không tìm ra — chính detector `0025` tìm ra.** Và khi CTO mô tả kỹ để founder quyết thì **nửa nặng lại là nửa CTO báo sau**: (a) sửa **sau** khi duyệt chỉ làm biểu mẫu đã ký hiển thị và xuất ra khác fact store — detector đêm bắt được; (b) sửa **trước** khi duyệt (`SUBMITTED`/`UNDER_REVIEW`/`PROCESSING`) thì approval tính từ chính con số đó và ghi thành `fact_value` mang `snapshot_id` — chảy xuống hợp nhất và kỳ sau, **vĩnh viễn, và không control nào bắt được** vì lúc đó chưa có hash nền để so. Nên trigger `0027` phủ **mọi** trạng thái ngoài `DRAFT`/`RETURNED`, không chỉ `APPROVED`. Không cấm gì sản phẩm đang làm: `patchDraftCells` đã từ chối, bản copy khi mở revision ghi vào **successor** được tạo là `'DRAFT'`, seed ghi cell cho A và B rồi mới duyệt C. Control kiểm **cả hai** trạng thái cho ghi — `RETURNED` là chỗ đơn vị sửa theo yêu cầu người duyệt, cấm ở đó là hỏng sản phẩm. Watched-red: gỡ trigger thì hai phép ghi thành công. **Bốn fixture** từng ghi cell vào biểu mẫu đã rời tay đơn vị, nay làm theo đúng thứ tự sản phẩm — gõ trước, đổi trạng thái sau. Ghi chú: `period-coordinate` và `submission.commit` hỏng ở mức **suite**, mà vitest báo thành *"skipped"* — lần thứ hai trong ngày; **đọc số file, đừng chỉ đọc số test** |
| ~~**F71**~~ | Delivery test thử ba phép từ chối mới bằng credential đã deploy | **Đóng 2026-09-05** (`3aada2a`) | Không phải chuyện thêm dòng vào danh sách 15 thao tác cũ: (a) các probe đó grep `permission denied`, mà trigger **không** nói câu đó; (b) chúng dùng `WHERE false`, mà **trigger BEFORE ROW không kích hoạt khi câu lệnh không khớp dòng nào** — copy hình đó sang đây thì xanh mà không chứng minh gì. Nên mỗi câu nhắm **dòng có thật**, bọc trong transaction luôn rollback, và leg **đếm mục tiêu trước** rồi từ chối báo thành công trên tập rỗng. Kèm theo: dòng `export_queue_started` của API đã deploy phải có tên `tide-render-drift` — một đường chỉ từng chạy trên laptop thì chưa được giao |
| ~~**F68**~~ | `CONFLICT` nói sai khi hai submit dùng **khác** idempotency key | **Đóng 2026-09-06** (`68a05cd`) | Bên thua đến sau khi bên thắng commit rơi vào `replayProcessingClaim` và nhận *"The submit token is already used for a different tenant or submission"* — trong khi key của nó **chưa từng được dùng**. Điều kiện quan sát được là *"một submit khác đã chiếm hồ sơ này"*, không phải *"token của bạn đã bị dùng"*. **Đúng sẹo F63 lặp lại, trong code CTO vừa merge hôm nay.** Đã làm: `replayProcessingClaim` ném **một** lời từ chối cho **hai** điều kiện quan sát được khác nhau, và khẳng định đúng cái nó không thấy. Tách bằng **người gọi nào thua**: thua vì **token đụng PK** thì token có thật kể cả khi lookup theo tenant không thấy (`event_id` là PK toàn cục) — giữ nguyên thông điệp cũ; thua vì **mất quyền chiếm trạng thái** thì không chứng minh được gì về token, nên trả `SUBMIT_ALREADY_CLAIMED` (vẫn 409) gọi đúng tên trạng thái. Fixture kiểm luôn *lời khẳng định cũ* thay vì tin nó: token của bên thua **không có trong `submission_event` của bất kỳ tenant nào**. Watched-red bằng chính câu chữ cũ |
| ~~**F69**~~ | Trần token 305 s dựa vào một mặc định repo không khai | **Đóng 2026-09-06** (`d167b5d`) | `deploy/keycloak/tide-realm.json` **không có** khoá lifespan nào; 300 s là mặc định của Keycloak 26.3.3, còn `CLOCK_TOLERANCE_SECONDS = 5` thì được ghim trong source. Nâng image Keycloak là con số đổi im lặng và không gì đỏ. Đã làm: realm khai `accessTokenLifespan: 300`, và một chân delivery test bắt **ba thứ phải khớp** — con số đã commit, con số realm **thực sự phát ra** (giải mã token vừa đúc), và `TOKEN_CEILING_SECONDS` đối chiếu `CLOCK_TOLERANCE_SECONDS` đọc thẳng từ source API. Cái ở giữa mới là điểm: khai một giá trị chứng minh **file**, không chứng minh **realm** |
| ~~**F70**~~ | Hai endpoint chưa bao giờ chạy qua delivery test — hoá ra là **bốn** | **Đóng 2026-09-06** (`d167b5d`) | `GET /administration` (toàn bộ tab quản trị) và `GET /submissions/:id/events` (dòng thời gian audit) có **0** tham chiếu trong `delivery-test.sh`. `AGENTS.md` nói thêm một đường là thêm bằng chứng ở đó. **Lưu ý của auditor — đây là đếm grep, chưa phải đối chiếu từng route — chính là nửa có giá trị hơn.** Đã làm cả hai: hai chân mới qua ingress **kiểm body chứ không kiểm status** (một route trả projection rỗng cũng đáp 200 y như route chạy đúng), và guard `route-coverage-check` **liệt kê route từ chính controller** rồi đòi mỗi route xuất hiện trong delivery script, có file miễn trừ đã commit kèm lý do, chạy trong `validate`. Nó tìm ra **ba** route nữa ngay: một là lỗi của chính nó (`prove_export` hardcode UUID seed nên literal đó bị coi là một segment — normaliser giờ làm phẳng cả UUID), **hai cái còn lại là thật và đã được phủ chứ không miễn trừ**: `GET /submissions` là danh sách người dùng mở đầu tiên và `GET /issuances/periods` là bộ chọn kỳ ngay trên nó — cộng lại là **màn hình đầu tiên của sản phẩm**, chưa từng chạy trong cluster. **28 route khai báo, 28 chạy, 0 miễn trừ.** Watched-red: một route không được gọi, và một miễn trừ cũ cho route đã bị xoá |
| ~~**F73**~~ | Biên thời gian của job delivery đang mỏng dần và nó **đã** làm CI đỏ một lần | **Đóng 2026-09-06** (`5dd5740`) — **22m00s → 17m06s**, biên từ ~8 lên **~12,9 phút** | Các lần xanh gần đây: 12m29s · 14m39s · 14m57s · **17m57s** · **21m44s**, trần **30 phút** → còn ~8 phút. Tăng **21% chỉ trong 2026-09-05**. Đây **không** phải chuyện thẩm mỹ: run `33966245498` đỏ vì phần chạy trước chân D65 dài thêm đẩy `parent_token` qua trần 305 s — một commit vô tội lãnh đủ, đúng sẹo `AGENTS.md` *"guard không ai canh biên sẽ đỏ vào một ngày nó tự chọn"*. F65 đã làm lỗi tự khai nguyên nhân, nhưng **không** làm job ngắn lại. Hai hướng thật, CTO **không** đề xuất nới trần: (a) **tách job delivery làm hai** chạy song song — hai đồng hồ 30 phút thay vì một; (b) **xem lại `sleep 310`** của F61 (cộng 5m10s) xem F65 đã đủ thay nó chưa. Cần đọc lại lý do F61 đặt nó trước khi bỏ. **Đo thêm 2026-09-06 (`34022986684`, xanh): 22m00s** — vòng F66–F70 thêm **bốn chân mới** mà chỉ tốn **~16 giây**. Nghĩa là giả thiết *"mỗi vòng thêm bằng chứng nên job dài ra"* **sai**: bước nhảy thật là 17m57s → 21m44s ở vòng trước, và nó đến từ **cấu trúc** (`sleep 310` của F61 cộng 5m10s, cộng các lần rollout pod giữa chừng), không phải từ số lượng chân. Nên hướng (b) — xem lại `sleep 310` — có khả năng trả lại gần hết biên, còn hướng (a) tách job là việc lớn hơn nhiều. **Đo trước khi tách** — và phép đo cho thấy **không cần tách**. Đã làm hướng (b): F69 tuần trước đã tách phép chứng minh *tuổi thọ token* ra khỏi phép *chờ*, nên chân negative không còn cần token sống 300 s, chỉ cần token **đã hết hạn**. Client `tide-api-shortlived` phát token **10 s**, thời gian chờ **tính ra** từ nó cộng clock tolerance chứ không viết lại, và `accessTokenLifespan: 300` mà F69 ghim **không đổi**. Control không yếu đi: vẫn token thật, hết hạn thật, bị từ chối qua ingress, vẫn có control dương sau khi đúc lại. CI `34031106350`: **17m06s**, tiết kiệm **4m54s** so với dự đoán 4m50s. **Sự cố đi kèm, và nó quan trọng hơn phép tiết kiệm:** CTO sửa `delivery-test.sh` **trong lúc một lần chạy đang đọc nó**; bash đọc script theo từng đoạn nên parse vỡ ở dòng 8719, và lần chạy đó **in `completed and cleaned up` rồi exit 0 sau 2/7 bước**. `AGENTS.md` từng viết *"dòng cuối mới là phán quyết"* — **câu đó sai**. Nay có marker chỉ được đặt bởi dòng cuối cùng của script, cleanup từ chối exit 0 nếu thiếu nó, và có fixture cấu trúc giữ marker khỏi bị xoá lặng lẽ |
| ~~**F66**~~ | Test cho advisory lock của chuỗi audit | **Đóng 2026-09-06** (`6b182da`) | Độc lập với mọi hướng thiết kế lại D13, nên làm được ngay: hiện tại **một người gỡ `pg_advisory_xact_lock` khỏi `0007_audit.sql:37` sẽ merge được với 444 test xanh**. CTO grep toàn repo: hai chỗ duy nhất nhắc tới nó là comment và code trong chính migration đó. Fixture cần hai kết nối thật với một insert chưa commit làm rào, rồi kiểm liên kết và hash của các bản ghi đã commit — và phải watched-red trên mutation gỡ khoá. **Lưu ý:** fixture này một mình **không** bắt được lỗi `seq` ở D13-FIX — và đúng như vậy, nó vẫn xanh qua lỗi đó. Đã làm: hai kết nối thật, holder giữ transaction, contender phải chờ, và **cái chờ được quan sát trong `pg_stat_activity`** chứ không suy từ thời gian trôi. Assertion về **rẽ nhánh chuỗi** đặt trước assertion về cái chờ: gỡ khoá thì cả hai đều đỏ, nhưng rẽ nhánh mới là khuyết tật còn cái chờ chỉ là cơ chế. Watched-red: `expected 1 to be 2`, hai dòng chung một `prev_hash`. Bản nháp đầu đỏ **và treo** — assertion hỏng để lại transaction mở nên teardown chặn ở `destroy()`; barrier giờ nhả trong `finally` |
| ~~**F67**~~ | `deployment-surface-check` không đọc khối `env:` của container | **Đóng 2026-09-06** (`31efd78`) | [`deployment-surface-check.mjs:216`](tools/deployment-surface-check.mjs:216) chỉ tìm `envFrom:` và liệt kê ConfigMap/Secret gắn ở đó; nó **chưa bao giờ đọc `env:`**, mà Kubernetes cho `env:` thắng `envFrom`. Thêm một `env: EXPORT_QUEUE_MAX_CONNECTIONS="99"` vào container API thì mọi negative hiện có vẫn xanh trong khi tổng pool thành 119 thay vì 30. **Chưa phải defect sống** — template hiện chỉ có `envFrom:` — mà là lỗ hổng guard. Cùng loại "guard liệt kê sai tập" với **F64**, lần thứ ba trong một ngày. Đã làm: guard đọc thêm **tên container tự đặt literal**, và bất kỳ khoá schema nào xuất hiện ở cả hai chỗ là đỏ, kèm tên ConfigMap bị nó đè. Có in số lượng literal để một container bắt đầu đặt literal là **nhìn thấy được** chứ không phải chỉ được phép. **Chưa phải defect sống**, nên nó cần fixture chứ không cần bản vá: negative tái hiện đúng ví dụ của auditor, và **gỡ đoạn kiểm mới ra thì fixture báo "did not go red"** — điểm mù của guard nói bằng một dòng |
| **B4.10** | Biểu mẫu thật thứ ba | Vài vòng | Một template thứ ba publish được, có binding thật, và C3 nộp được nhiều template trong một wave | **Chặn B1.2, và là blocker kỹ thuật duy nhất còn lại.** Phạm vi nói 3–5 biểu mẫu; hiện có hai (`CASHFLOW_DEMO`, `DEBT_PLAN`, `packages/db/src/seed.ts:914` và `:929`). Không phải việc hiệu năng — phần đó đã trả lời — mà là *hình dạng dữ liệu*: C3 hiện chỉ nộp một template nên không thể đo "18 thực thể × 3–5 biểu mẫu". **Cần B5.1/B5.3 trước** để biết biểu mẫu nào là thật; đừng bịa biểu mẫu thứ ba |
| **STEP5** | Thuộc tính dự báo trên danh mục hợp đồng (bước 5 của 12 bước đã ký) | **Hoãn quyết định — founder chốt 2026-09-04: giữ nguyên, sẽ chốt khi vào pilot** | Kho record có từ `0004` và resolver **đã có SQL đọc nó** (`binding.repository.ts:824-889`), nhưng **không collection/record nào được seed**, không service nào ngoài tầng data chạm, không biểu mẫu nào dùng — một nhánh chưa từng đi. `B4.10` **không thay thế được** nó. Khi vào pilot phải chọn: làm, hay **de-scope bằng văn bản**; để `MISSING` rồi gọi Gate 3 là xong thì không được |
| **D13-FIX** | Thiết kế lại cách chuỗi audit được **sắp thứ tự và ký** | **NÂNG MỨC 2026-09-05 — không còn là lựa chọn hai phương án, và không nên để tới pilot** | **Audit đối kháng tìm thêm hai đường, độc lập với đường F59 đã biết. Ba đường cộng lại thì đây là lỗi thiết kế, không phải lỗ công cụ.** (1) `at::text` phụ thuộc `TimeZone`/`DateStyle` của phiên ghi — F59. (2) **`seq` do người ghi kiểm soát:** nó là `BIGSERIAL` chứ không phải `GENERATED ALWAYS AS IDENTITY`, nên chèn `seq` tường minh là hợp lệ; CTO tái hiện — `seq 2` mang `prev_hash` của `seq 4`, nên verifier duyệt theo `seq` tăng dần thấy chuỗi đứt. **Làm được bằng `tide_app`, chính credential API đang chạy**, không cần quyền owner — đúng mô hình đe doạ D13 sinh ra để chống. (3) `pg_advisory_xact_lock` trong `0007_audit.sql:37` là thứ duy nhất serialise việc ghi, và **không một test nào trong repo nhắc tới nó**: gỡ khoá đó ra thì 444 test vẫn xanh. `packages/db` + **Ask first** — CTO trình phương án kèm giá, founder quyết hướng. Hai phương án cũ của F59 (containment / repair preimage) **không cái nào đóng được (2) và (3)** | Hai phương án F59 trình bày, không chọn: **containment** — ghim `TimeZone`/`DateStyle` cho mọi tiến trình ghi, rẻ nhưng **không đủ** vì seed, migration, `psql` gõ tay và can thiệp tay của CTO đều ghi, và default cấp database/role vẫn bị ghi đè theo phiên; **repair** — chuẩn hoá preimage của trigger, migration trong `packages/db/`, danger zone, D13 **Ask first**, cần kế hoạch cho phần chuỗi đã ghi theo luật cũ. CTO nghiêng về **repair**: containment để tính kiểm chứng được phụ thuộc kỷ luật của mọi người ghi. **Không gấp** — chưa có can thiệp tay nào, pilot chưa mở |
| ~~**SEED-JAN**~~ | Hồ sơ tháng 01 trong seed không duyệt lại được | **Bỏ qua — founder chốt 2026-09-03** | Seed thiếu fact `CASH_LOAN_PRINCIPAL` cho tháng 01 nên approval dừng ở `VALUE_INVALID`; nghĩa là seed trình bày một hồ sơ *"đã phê duyệt"* mà sản phẩm không tạo ra được. **Founder chốt: demo như hiện tại là đủ**, không sửa. Ghi lại ở đây để nếu có người mở bản sửa cho tháng 01 trong một buổi diễn thì biết ngay đó là giới hạn seed, không phải lỗi sản phẩm |
| ~~**PLANS-DIR**~~ | `docs/superpowers/plans/` | **Chấp nhận — founder chốt 2026-09-03** | Founder đã bảo dev adopt skill superpowers, nên một loại file kế hoạch mỗi vòng là chấp nhận được. Không xoá, không mở rộng sang loại file khác |
| **B2.6** | Thủ tục can thiệp tay + kiểm chứng vết | **Phần 1 xong · Phần 2 = F59** | Runbook đã **viết lại chỉ còn route A** (`deploy/manual-intervention-runbook.md`, 2026-09-04) — F57/F58 lấy mất phần lớn lý do nó tồn tại, phần còn lại chỉ là dữ liệu tham chiếu, ghi sai người duyệt, hồ sơ kẹt trạng thái, và hai cái sau được ghi rõ là **cần thủ tục riêng trước khi dùng**. Phần 2 (công cụ kiểm chuỗi `audit_log`) là **BRIEF-F59** |
| ~~**B4.2**~~ | Tách người lập / người duyệt | **Đóng (F58, 2026-09-03)** | Xem mục 3 |
| ~~**F57**~~ | Đường phiên bản mới cho hồ sơ đã duyệt | **Đóng (2026-09-03)** | Xem mục 3 |
| ~~**C2-FIX**~~ | Xoá `assertDevelopmentContextAllowed` | **Đóng (F58, 2026-09-03)** | Guard đã xoá; `prove_dev_headers_rejected` vẫn xanh qua ingress |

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

## 6. Điều kiện của câu "không còn vòng kỹ thuật nào chặn"

Câu đó đúng **với phạm vi đã ký**, không đúng với toàn bộ 12 bước. Bước 5
(**STEP5** ở mục 2) hiện `MISSING` và nằm trong hợp đồng. Trước khi tuyên bố
Gate 3, bước 5 phải hoặc có lịch, hoặc được **de-scope bằng văn bản**.

Và phạm vi đã ký là **Tổng công ty + 03 đơn vị** (`PTSC-Dinh-vi-Pham-vi-GD1.md`
§4.3), không phải 18. Mọi con số năng lực, rota trực và câu chuyện hợp nhất phải
nhắm đúng hình dạng đó cho đến khi có văn bản đổi phạm vi.

**Điều đáng nói nhất:** không còn vòng kỹ thuật nào chặn. Việc còn lại là bốn câu
hỏi, một buổi diễn, hai cái tên, và một biểu mẫu.
