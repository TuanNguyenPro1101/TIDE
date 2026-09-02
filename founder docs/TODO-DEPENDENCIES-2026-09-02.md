# TODO và phụ thuộc — 2026-09-02

Thay cho `TODO-DEPENDENCIES-2026-08-31.md`, giữ lại bản cũ làm bản ghi lịch sử.

**Điều đổi so với bản trước, và nó đổi lớn:** tuyến hiệu năng F49–F55 đã đóng.
Trước đây hiệu năng là bức tường; giờ **đường găng đảo chiều hoàn toàn** —
mọi việc còn lại chờ **PTSC trả lời** hoặc chờ **một biểu mẫu thứ ba**.

Trạng thái mã nguồn: `8074eeb` trên `origin/main`, CI xanh cả bốn job
(run `33574187185`). Không có vòng kỹ thuật nào đang chạy.

---

## 1. Việc của founder — không tốn giờ dev, và đang chặn nhiều nhất

| ID | Việc | Vì sao nó chặn | Chi tiết |
|---|---|---|---|
| **Q-METHOD** | Hỏi Ban TCKT: `*0.6` trong ba công thức hợp nhất cũ là gì | Đóng **O23** | PTSC đã chốt hợp nhất dòng tiền là `FULL` bất kể tỷ lệ sở hữu. Nên `*0.6` **không thể** là tỷ lệ sở hữu áp vào hợp nhất. Còn hai khả năng: nó là **tỷ lệ phân bổ** (một khái niệm khác), hoặc **file cũ đang làm khác quy tắc vừa chốt**. Khả năng thứ hai là bằng chứng nghiệp vụ mạnh, cùng loại với O24 |
| **B3.5** | Có môi trường dev/test riêng không, và ở đâu | Chặn **B1.4** | Đây là blocker đơn lẻ lớn nhất còn lại. Mọi thứ đo được trên laptop đã vắt kiệt — F52 Part B là lần cuối. Không có hạ tầng giống production thì không có số x86, và không có số x86 thì không ai ký được cam kết hiệu năng |
| **B3.4** | Chính sách PITR | Chặn **B2.5** | Diễn tập phục hồi thật cần biết điểm khôi phục là gì trước khi diễn tập |
| **B3.6** | Client Keycloak và role mapping trong realm sẵn có | Chặn SSO thật | Hiện demo dùng realm seed riêng |
| **B3.2** | Cấp phân loại ATTT (1–5) | Chặn **ký hợp đồng pilot** | Đang chạy trên **giả định ≤ 2**, không phải câu trả lời. Phải hỏi lại trước khi ký, vì nó có thể đổi yêu cầu hạ tầng |
| **F-DATE** | Chốt ngày diễn PoC | Thứ tự gần như mọi việc còn lại | Kỹ thuật xong từ 2026-08-28 (`poc-demo-2 = 84caf1c`). Mỗi ngày trôi là một ngày candidate xa `main` thêm |
| **B5.1–B5.4** | Chủ quản nghiệp vụ · data steward · 3–5 người dùng nòng cốt · người review kỹ thuật độc lập | B6 đo được, B4.8 nghiệm thu được | Lead time con người. **B5.2 là điều kiện mở pilot** |

---

## 2. Việc kỹ thuật có thể bắt đầu ngay — không chờ ai

| ID | Việc | Kích thước | Chi tiết |
|---|---|---|---|
| **B4.10** | Biểu mẫu thật thứ ba | Vài vòng | **Chặn B1.2, và đó là blocker kỹ thuật duy nhất còn lại.** Phạm vi nói 3–5 biểu mẫu; hiện có hai (`CASHFLOW_DEMO`, `DEBT_PLAN`). Không phải việc hiệu năng — phần hiệu năng đã trả lời — mà là *hình dạng dữ liệu*: C3 hiện chỉ nộp một template, nên không thể đo "18 thực thể × 3–5 biểu mẫu". Cần B5.1/B5.3 để biết biểu mẫu nào là thật |
| **B2.6** | Runbook sự cố + rota trực | Một vòng, không tốn giờ dev | **Đã lên hạng thành blocker pilot.** Founder chốt 2026-09-01 rằng sửa hồ sơ đã phê duyệt là **thủ tục tay trên database**. Sửa dữ liệu đã ký mà không có thủ tục viết sẵn thì lần đầu xảy ra sẽ là một `UPDATE` gõ vội lúc 11 giờ đêm, không ai ghi lại giá trị trước đó. Runbook cần: ai được yêu cầu, dùng credential nào (**owner**, không phải `tide_app` — F55 đã chặn `tide_app`), ghi trước/sau ở đâu, ai duyệt |
| **B4.2** | Tách người lập / người duyệt, enforce `role_code` | Một vòng | B3.1 đã chốt nên phần còn lại chỉ là phân quyền: `workflow_route.role_code` đã có và seed đã đặt `UNIT_APPROVER`; `commit.service.ts:1023` cố ý chưa khớp. **Đổi cả bốn tài khoản demo và `UAT.md`** — nên làm **sau** buổi diễn PoC |
| **B2.8** | Hồ sơ đọc là `PROCESSING` trong lúc chưa vào hàng đợi | Một vòng, **Ask first** | **Đo lại 2026-09-02, hẹp hơn nhiều so với ghi chép cũ.** Reconciler định kỳ 60s của F53 đưa hồ sơ về `DRAFT` trong ~3 phút, và **bấm `Gửi duyệt` lần nữa phục hồi ngay** — nút vẫn hiện, 503 đã mời thử lại. Còn lại chỉ là khoảng thời gian hồ sơ đọc sai trạng thái. Cách sửa hiển nhiên (roll back về `DRAFT`) **tạo hồi quy nặng hơn** nếu không tiêu `idempotencyKey`: lần bấm sau trả về thành công mà không enqueue. Chi tiết đầy đủ ở dòng B2.8 trong `PLAN-PoC-Pilot.md` |
| **C2-FIX** | Xoá `assertDevelopmentContextAllowed` | Nửa vòng | F53 descope vì tooling của session implement từ chối xoá (classifier đọc thành làm yếu guard production). Guard này **không thể đỏ** — nó chỉ được gọi trên nhánh mà điều kiện của nó đã sai sẵn. Giá trị là gọn gàng, không phải an toàn: tính chất thật là ternary ở `app.module.ts:94`, check thật là `prove_dev_headers_rejected` |

---

## 3. Việc đã đóng trong tuyến vừa rồi — để không ai mở lại

| ID | Đóng bởi | Kết quả |
|---|---|---|
| **B1.3** | F50, F52 Part B | 5 hồ sơ đồng thời × 5 wave ở admission 4: p95 **1.660,581 ms**, trần **1.671,233 ms**, mọi wave có job xếp hàng thật. 17 hồ sơ (stress) vẫn ngoài cổng |
| **B1.5** | F52, F54 | Envelope: **1 replica · admission 4 · 512Mi giữ nguyên** (đỉnh đo 148,07 Mi) · connection **`R × 30`** (`R × 31` nếu bật notify), Keycloak/admin/reserve cộng riêng. Công thức ở `deploy/database-roles.md` |
| **B2.3** | F47, F53, F54 | `/readyz` kiểm database sống, đòi `connected`, và có **heartbeat runtime** mỗi 60 giây trên cả hai hàng đợi. Heartbeat **báo cáo chứ không gate**, có chủ đích |
| **B2.4** | F47, F54 | Probe tách liveness/readiness; **backlog** (`queuedCount`/`activeCount`/`readyCount`/`deferredCount`) trong body `/readyz` và một dòng JSON ra stdout mỗi mẫu |
| **B2.7** | F48 | Ma trận resolver vào CI qua cả hai executor |
| **O23 (một nửa)** | PTSC, 2026-09-01 | Hợp nhất dòng tiền là `FULL` bất kể tỷ lệ sở hữu. Phép `SUM` không trọng số trong resolver là **đúng**, không phải tạm thời |

---

## 4. Đường găng, vẽ ra

```
B3.5 ──────────────► B1.4 (x86)
B3.4 ──────────────► B2.5 (diễn tập phục hồi) ──┐
B5.2 ───────────────────────────────────────────┼──► MỞ PILOT
B4.10 ──► B1.2 (18 thực thể × 3–5 biểu mẫu) ────┘
B2.6 ───────────────────────────────────────────┘
B3.2 ──────────────► ký hợp đồng pilot
```

**Không mở pilot khi B1.2, B2.5, B5.2 chưa xong.**
Đã đóng: B3.1 · B1.1 · B1.3 · B1.5 · B2.3 · B2.4 · B2.7 · B4.0/D65.

---

## 5. Thứ tự CTO đề nghị

1. **Gửi PTSC bốn câu hỏi** (Q-METHOD, B3.5, B3.4, B3.6) và **hỏi lại B3.2**.
   Không tốn giờ dev, lead time dài nhất, chặn nhiều nhất.
2. **Chốt ngày diễn PoC** và đi thử A1.3 trên máy/máy chiếu/mạng thật.
3. **B2.6 runbook** — không cần dev, và nó đã thành blocker pilot.
4. **B4.10** biểu mẫu thứ ba — cần B5.1/B5.3 để biết biểu mẫu nào là thật, nên
   nó bắt đầu ngay sau khi có người nghiệp vụ.
5. Sau buổi diễn PoC: **B4.2**, rồi **B2.8** nếu anh quyết mở.

**Điều đáng nói nhất:** không còn vòng kỹ thuật nào chặn. Bốn tháng vừa rồi
đường găng nằm ở mã nguồn; giờ nó nằm ở **bốn câu hỏi và một biểu mẫu**.
