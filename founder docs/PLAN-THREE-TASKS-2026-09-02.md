# Kế hoạch ba việc kế tiếp — B2.6, B4.2, C2-FIX

Viết 2026-09-02 tại `520ee76`. Thay phần định cỡ của ba dòng tương ứng trong
`TODO-DEPENDENCIES-2026-09-02.md`.

**Hai trong ba việc bị định cỡ sai trong bảng todos**, và em tìm ra khi mở source
để lên plan chứ không phải khi làm. Cả hai đều lớn hơn, không nhỏ hơn.

---

## 0. Điều founder vừa nói, và nó đổi hình B2.6

> *Khi có yêu cầu sửa đột xuất, anh sẽ mô tả cho CTO, CTO tự can thiệp vào
> system/database. Cái anh cần là có ghi lại log đầy đủ để trace back nếu cần.*

Vậy B2.6 **không phải** "runbook + rota trực" theo nghĩa vận hành cổ điển. Nó là:

- **một thủ tục** đảm bảo mọi can thiệp tay đều để lại vết, và
- **một cách kiểm chứng cái vết đó** — vì "trace back nếu cần" nghĩa là một ngày
  nào đó sẽ có người phải *chứng minh*, không chỉ *đọc*.

Rota trực với một founder và một CTO là chính hai người đó. Viết ra như vậy,
không bịa ra một ca trực không tồn tại.

---

## 1. B2.6 — phát hiện quan trọng nhất khi lên plan

### Cái đã có, và nó tốt hơn em tưởng

`audit_log` (`packages/db/migrations/0007_audit.sql:9`) có sẵn đúng hình dạng cần
cho việc này: `actor`, `action`, `object_type`, `object_id`, `payload JSONB`, và
ba cột hash. Quan trọng nhất:

**Chuỗi hash được tính bởi một trigger `BEFORE INSERT`** (`:55-57`), không phải
bởi ứng dụng. Nghĩa là **một dòng do owner chèn tay bằng `psql` cũng được móc
xích y hệt** một dòng do API ghi. Không cần migration, không cần bảng mới, không
cần code — cơ chế đã nằm sẵn đó và nó áp cho cả can thiệp tay.

`fact_value` là INSERT-only nên một "sửa số" đúng nghĩa là **một dòng mới**, chứ
không phải `UPDATE`. Lịch sử tự nó giữ được giá trị cũ.

### Cái chưa có, và nó làm hỏng cả lời hứa

**Không có gì trong repo kiểm chuỗi hash đó.** Em grep `entry_hash` và
`audit_anchor` trên toàn bộ `tools/`, `apps/api/src` và `packages/db/src`: chỉ
`schema.ts` nhắc tới, không một công cụ nào đọc. `audit_anchor` được tạo từ
`0007` với comment nói rõ nó tồn tại để "verify không phải replay từ dòng 1" —
và **chưa từng có dòng anchor nào được ghi**.

Nói thẳng ra: hôm nay `audit_log` là một chuỗi **có thể** kiểm chứng, chứ không
phải một chuỗi **được** kiểm chứng. Và thêm một điều phải nói cho đúng —
`REVOKE UPDATE, DELETE` ở `0008:47` **chỉ ràng `tide_app`**. Owner vẫn sửa được.
Nên tính chất thật không phải "không xoá được", mà là **"không xoá được mà không
làm gãy chuỗi"** — và điều đó chỉ có giá trị khi có người kiểm chuỗi.

Đó chính xác là thứ *"trace back nếu cần"* đòi hỏi.

### Kế hoạch B2.6, ba phần

**Phần 1 — thủ tục can thiệp tay.** Không tốn giờ dev. Em viết,
`deploy/manual-intervention-runbook.md`, anh duyệt. Nội dung:

- **Quy tắc một giao dịch.** Mọi can thiệp chạy trong **một** transaction làm ba
  việc: đọc và giữ **ảnh trước**, thực hiện thay đổi, và chèn một dòng
  `audit_log` với `action = 'MANUAL_CORRECTION'`. Cùng commit hoặc cùng rollback
  — **không thể có thay đổi mà thiếu bản ghi của nó**.
- **`payload` phải chứa gì:** yêu cầu của anh **nguyên văn**, ai yêu cầu, lúc
  nào, ai thực hiện, câu SQL đã chạy, ảnh trước và ảnh sau. Ảnh trước phải đọc
  **trong cùng giao dịch** — đọc trước đó là một lời khai, không phải bằng chứng.
- **Chạy bằng credential nào:** owner, vì `tide_app` bị chặn trên `approval`,
  `submission_event`, `derivation_snapshot` (F55/`0024`) và trên `fact_value`,
  `audit_log` (`0008`).
- **Bảng phân loại thay đổi.** Mỗi loại yêu cầu → cơ chế đúng. Sửa một con số đã
  duyệt **không** phải `UPDATE fact_value` mà là một dòng `fact_value` mới; nhưng
  hồ sơ đã duyệt còn bị ghim bởi `derivation_snapshot`, nên phải quyết dòng mới
  có vào snapshot đã ghim hay không. **Đây là câu hỏi thiết kế, không phải câu
  hỏi thủ tục** — nó chạm freeze-on-approve (D6) và snapshot pinning (D7), cả hai
  là danger zone. Em sẽ liệt kê các loại và **đánh dấu loại nào cần anh quyết**,
  không tự quyết.
- **Cổng xác nhận.** Em đưa anh câu SQL chính xác và ảnh trước; anh nói chạy; em
  mới chạy. Một can thiệp vào dữ liệu đã ký là không đảo ngược được, nên nó không
  bao giờ đi thẳng từ mô tả sang thực thi.

**Phần 2 — công cụ kiểm chuỗi.** Một vòng. `tools/audit-verify.mjs`:

- Đi hết `audit_log` theo `seq`, tính lại `payload_hash` và `entry_hash` **đúng
  công thức trigger dùng** (`0007:41-49`), báo dòng đầu tiên lệch.
- Ghi và dùng `audit_anchor` để lần kiểm sau không phải chạy lại từ dòng 1.
- **Fixture watched-red bắt buộc**: sửa một `payload` trong database fixture, xem
  công cụ đỏ đúng dòng đó; và sửa một `entry_hash`, xem nó đỏ. Một công cụ kiểm
  toàn vẹn chưa ai thấy đỏ thì chưa phải công cụ.
- Vào `pnpm test` chứ không phải một script rời — bài học F48: một guard không
  bao giờ chạy thì không phải guard, và khác biệt duy nhất là cái tên file.

**Phần 3 — rota.** Một đoạn ngắn: ai nhận yêu cầu (anh), ai thực hiện (em), giờ
nào có mặt, và điều gì thì **không** làm ngoài giờ. Viết thật, không bịa ca trực.

### Định cỡ lại

| | Bảng todos nói | Thực tế |
|---|---|---|
| B2.6 | "Một vòng, không tốn giờ dev" | **Phần 1 không tốn giờ dev** (em viết, anh duyệt). **Phần 2 là một vòng thật** và nó chạm `packages/db/` ở mức đọc. **Phần 1 có một nhánh cần anh quyết** — snapshot đã ghim — và nhánh đó là **Ask first** |

---

## 2. B4.2 — lớn hơn hẳn cái bảng todos nói

### Cái em tưởng

"`workflow_route.role_code` đã có sẵn, seed đã đặt `UNIT_APPROVER`,
`commit.service.ts:1020-1024` cố ý chưa khớp — nên chỉ là bật khớp vai lên."

### Cái source nói

**`roleCode` là chuỗi tự do.** `packages/shared/src/me.ts:7` và
`administration.ts:48` đều là `z.string().min(1)`; `app_user.role_code` là `TEXT`
không có CHECK. Không đâu kiểm một vai có nằm trong tập hợp lệ hay không.

**Và mô hình phân quyền hiện tại là nhị phân.** Mười chỗ trong `apps/api/src` hỏi
`roleCode === 'PARENT_APPROVER'`; **không chỗ nào hỏi `UNIT_APPROVER`**. Bất kỳ
vai nào không phải parent đều được đối xử như người dùng đơn vị đầy đủ quyền.

Chỗ quyết định là `action-authorization.ts:25-27`:

```
if (submission.entityId === context.actor.entityId) {
  transitions = legalNextStates(submission.state);
}
```

**Sở hữu thực thể là cấp toàn bộ bản đồ trạng thái, không hỏi vai.** Nghĩa là hôm
nay thêm một `UNIT_PREPARER` vào seed sẽ tạo ra một tài khoản **có quyền phê
duyệt y hệt người duyệt**. Việc này không phải "bật một khớp có sẵn"; nó là thêm
một chiều phân quyền chưa từng tồn tại.

Tin tốt: nó **tập trung**, không rải rác. Mười chỗ `PARENT_APPROVER` kia nói về
*phạm vi thực thể được nhìn thấy*, không phải *hành động được làm* — chúng không
cần đổi. Chỗ phải đổi là nhánh chủ sở hữu ở trên, và cặp song sinh
`isActorAuthorisedForTransition` ngay dưới nó.

### Phạm vi vòng B4.2

1. **Từ vựng vai đóng** trong `packages/shared` — một enum thay cho
   `z.string().min(1)`, để một vai gõ sai không lặng lẽ thành người dùng đơn vị.
2. **Nhánh chủ sở hữu tách theo vai** ở `action-authorization.ts`: người lập được
   `DRAFT → SUBMITTED`; **chỉ người duyệt** được duyệt và được trả lại (B3.1 chốt
   "chỉ người duyệt được trả lại").
3. **`commit.service.ts:1020-1024`** khớp `workflow_route.role_code`, gỡ comment
   giải thích vì sao chưa khớp.
4. **Seed + Keycloak**: mỗi đơn vị cần thêm một tài khoản người lập. Bốn tài khoản
   demo hiện tại đều là `UNIT_APPROVER`.
5. **`UAT.md`**: bảng đăng nhập và mọi bước đi qua nộp/duyệt.

**Fixture bắt buộc, và nó là kiểm soát chính của vòng:** một người lập và một
người duyệt **trong cùng một đơn vị, trên cùng một hồ sơ**. Người lập nộp được,
**duyệt bị từ chối**, trả lại bị từ chối. Một fixture chỉ chứng minh người duyệt
duyệt được sẽ xanh cả trước lẫn sau thay đổi — đó là bài học "một fixture uỷ
quyền phải dùng chủ thể có gì đó để giấu" trong `AGENTS.md`.

### Điều kiện lịch

Không bị buổi diễn PoC chặn (tag không dịch). Hai điều kiện thật: **`UAT.md` ghi
rõ phần nào áp cho tag nào**, và **không gắn tag mới cho buổi diễn sau khi vòng
này merge** — hoặc gắn thì diễn tập lại, vì nó đổi đăng nhập của cả bốn tài khoản.

### Định cỡ lại

| | Bảng todos nói | Thực tế |
|---|---|---|
| B4.2 | "Một vòng — chỉ là phân quyền, field đã có" | **Một vòng lớn.** Field có nhưng **chưa ai đọc nó**; mô hình phân quyền hành động hiện là nhị phân parent/không-parent. Thêm một chiều mới, có từ vựng đóng, cộng seed và Keycloak. **Không phải Ask first** — không đổi máy trạng thái, không đổi ai duyệt được cái gì ở cấp thực thể, chỉ siết trong một đơn vị theo đúng B3.1 |

---

## 3. C2-FIX — đúng cỡ, và gộp vào vòng B4.2

Xoá `assertDevelopmentContextAllowed` (`development-context.middleware.ts:58`) và
lời gọi ở `app.module.ts:103`. Guard không thể đỏ: ternary ở `:94` chọn theo
`NODE_ENV === 'production'`, lời gọi nằm trong nhánh `else` nơi điều kiện đã sai
sẵn. Giá trị là gọn gàng, không phải an toàn.

**Gộp vào vòng B4.2**, hai lý do: nó nằm cùng vùng file (`apps/api/src` phần
context/authorization), và F53 descope nó vì classifier của session hôm đó đọc
"xoá guard production" thành làm yếu bảo mật — giao cho model khác, trong một
vòng có việc thật, là cách xử lý đúng thay vì thuyết phục một classifier.

Vòng phải giữ `prove_dev_headers_rejected` trong delivery test **không đổi**: đó
mới là check thật, và nó phải còn xanh sau khi xoá.

---

## 4. Thứ tự đề nghị, và vì sao

**1 — B2.6 Phần 1 (thủ tục), ngay bây giờ.** Yêu cầu sửa đột xuất đầu tiên có thể
đến ngày mai, và thứ đắt nhất là can thiệp lần đầu **trước khi** có thủ tục. Không
tốn giờ dev. Em viết, anh đọc, phần nào cần anh quyết em đánh dấu riêng.

**2 — B2.6 Phần 2 (công cụ kiểm chuỗi), một vòng.** Ngay sau đó, vì Phần 1 hứa
một tính chất mà chỉ Phần 2 chứng minh được. Hứa mà không chứng minh được thì đến
lúc cần trace back mới biết là không trace được.

**3 — B4.2 + C2-FIX, một vòng.** Sau khi anh chốt ngày diễn PoC, để biết chắc
không phải gắn tag mới sau khi nó merge.

**Không xen B2.8 vào đây.** Nó vẫn hoãn.

---

## 5. Ba điều em muốn anh quyết trước khi em bắt đầu

1. **Sửa một con số trong hồ sơ đã phê duyệt thì `derivation_snapshot` đã ghim có
   được đổi theo không?** Không đổi = báo cáo đã ký giữ nguyên số cũ, dòng
   `fact_value` mới chỉ ảnh hưởng kỳ sau. Có đổi = chạm freeze-on-approve (D6) và
   snapshot pinning (D7), cả hai là danger zone. **Em không tự quyết cái này.**
2. **Công cụ kiểm chuỗi có làm không** — nó là ranh giới giữa "có log" và "chứng
   minh được log không bị sửa". Em khuyến nghị làm.
3. **B4.2 chạy trước hay sau ngày diễn PoC** — em nghiêng về sau, nhưng nếu ngày
   diễn còn xa thì chạy trước tốt hơn, vì nó là việc mở khoá cho B4.8 nghiệm thu.
