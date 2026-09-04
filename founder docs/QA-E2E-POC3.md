# Kịch bản QA end-to-end — `poc-demo-3`

**Bản `poc-demo-3` = `ae52a83`.** Tag không dịch. Mọi bước dưới đây phải chạy trên
đúng SHA đó; nếu bạn đang ở một commit khác thì kết quả không dùng để nghiệm thu
được.

Kịch bản này tồn tại để **đóng băng một bản demo**. Nó chưa được đi bộ lần nào —
đó chính là việc của vòng QA này. Kết quả đi vào `founder docs/UAT.md` như các
lượt `poc-demo-1` và `poc-demo-2` trước đây.

---

## 0. Chuẩn bị

```bash
git worktree add ../TIDE-qa-poc3 poc-demo-3
cd ../TIDE-qa-poc3
eval "$(fnm env)" && fnm use 22.18.0 && node -v    # phải in v22.18.0
./tools/demo-up.sh
```

Script tự dựng, reset, phát hành hai kỳ, chạy preflight rồi in URL và tài khoản.

- **URL:** `http://localhost:8080/`
- **Kỳ:** `2026-03` và **tháng sau tháng hiện tại** (script tự tính)
- **Biểu mẫu:** `CASHFLOW_DEMO` và `DEBT_PLAN`
- **Đơn vị:** UNIT_A, UNIT_B, UNIT_C, PARENT, cộng một hồ sơ hợp nhất mỗi kỳ

Bảy tài khoản, mật khẩu đều là `tide-demo-password`:

| Tài khoản | Vai |
|---|---|
| `parent-demo` | Tổng công ty |
| `unit-a-demo`, `unit-b-demo`, `unit-c-demo` | **Người duyệt** của đơn vị |
| `unit-a-preparer-demo`, `unit-b-preparer-demo`, `unit-c-preparer-demo` | **Người lập** của đơn vị |

**Dùng đúng địa chỉ script in ra.** Trên macOS `localhost` và `127.0.0.1` là hai
địa chỉ khác nhau, và một server cũ còn sống có thể trả lời địa chỉ kia.

**Nếu `demo-up.sh` từ chối khởi động vì lịch làm việc**, đó là hành vi đúng:
`working_calendar` kết thúc `2026-12-31`, và bịa ngày lễ 2027 tệ hơn là không
chạy. Báo lại, đừng tự sửa.

---

## 1. Cách ghi kết quả

Mỗi bước ghi **một ảnh, đặt tên theo đúng bước đó**. Một ảnh nộp dưới hai tên
bước là tệ hơn một ảnh thiếu — nó biến một khoảng trống ai đó có thể lấp thành một
lời khai ai đó phải bác bỏ.

**Bước nào không chụp được thì đặt tên file kết thúc bằng `-not-captured` và ghi
lý do.** Đó là kết quả tốt, không phải thất bại.

Ghi cả **những gì bạn thử mà bị từ chối** — phần lớn giá trị của kịch bản này nằm
ở các bước từ chối.

---

## 2. Luồng A — hai vai trong một đơn vị *(mới, chưa từng diễn)*

Đăng nhập **`unit-a-preparer-demo`**, kỳ `2026-03`, biểu mẫu `Dòng tiền Demo`.

| Bước | Việc | Kết quả phải thấy |
|---|---|---|
| A1 | Mở thẻ hồ sơ cá nhân | Vai hiện là **`Người lập đơn vị`** |
| A2 | Mở hồ sơ `DRAFT` của Đơn vị A | Lưới **cho sửa**; nhập một số vào dòng thu từ khách hàng, số tổng phải đổi theo |
| A3 | Bấm `Gửi duyệt` | Đi được. Nếu có tháng thấp hơn định mức, hệ thống **đòi giải trình** — nhập rồi gửi |
| A4 | Sau khi hồ sơ ở `Đã nộp`, tìm nút phê duyệt | **Không có.** Người lập không duyệt được |
| A5 | Thử trả lại hồ sơ | **Không có đường nào.** Chỉ người duyệt được trả lại |

Đăng xuất, đăng nhập **`unit-a-demo`** (người duyệt), cùng hồ sơ.

| Bước | Việc | Kết quả phải thấy |
|---|---|---|
| A6 | Mở hồ sơ Đơn vị A đang `Đã nộp` | Có `Nhận xử lý`, rồi có `Phê duyệt` |
| A7 | Nhận xử lý → Phê duyệt | Hồ sơ thành **`Đã phê duyệt`**, có bản ghi phê duyệt kèm tên người duyệt |
| A8 | Tìm nút mở bản sửa | **Không có.** Người duyệt của đơn vị cũng không mở được bản sửa |

---

## 3. Luồng B — sửa một báo cáo đã ký *(đây là phần quan trọng nhất)*

Vẫn hồ sơ Đơn vị A vừa duyệt ở A7. **Ghi lại con số ở ô thu từ khách hàng trước
khi bắt đầu** — cuối luồng bạn phải quay lại kiểm nó không đổi.

Đăng nhập **`parent-demo`**.

| Bước | Việc | Kết quả phải thấy |
|---|---|---|
| B1 | Mở hồ sơ **đã duyệt** của Đơn vị A | Có nút **`Tạo bản sửa mới`** |
| B2 | Bấm, để trống ô lý do, xác nhận | **Bị từ chối**, thông báo đòi nhập lý do |
| B3 | Nhập lý do thật rồi xác nhận | Sinh **Phiên bản 2** ở `Bản nháp`, **thuộc về Đơn vị A** chứ không phải Tổng công ty |
| B4 | Nhìn khối thông tin đầu trang của phiên bản 2 | **Hạn xử lý giữ nguyên của phiên bản 1**, và bên cạnh là **Ngày mở phiên bản** = hôm nay. Hồ sơ kỳ cũ hiện **quá hạn** — đúng, không phải lỗi |
| B5 | Mở tab lịch sử | Có dòng nói phiên bản 2 mở từ phiên bản 1 đã phê duyệt, **kèm lý do bạn nhập ở B3** |

Đăng nhập **`unit-a-preparer-demo`**.

| Bước | Việc | Kết quả phải thấy |
|---|---|---|
| B6 | Mở phiên bản 2 | Lưới **cho sửa**, và **đã mang sẵn số của phiên bản 1** — không phải form trống |
| B7 | Đổi ô thu từ khách hàng sang một số **khác hẳn**, gửi duyệt | Đi được |

Đăng nhập **`unit-a-demo`**, nhận xử lý → phê duyệt phiên bản 2.

| Bước | Việc | Kết quả phải thấy |
|---|---|---|
| B8 | Sau khi duyệt | Hồ sơ hiện **Phiên bản 2**, `Đã phê duyệt` |
| B9 | **Quay lại phiên bản 1** | Vẫn `Đã phê duyệt`, **không có thao tác nào**, biểu mẫu chỉ xem, và **con số vẫn đúng như bạn ghi ở đầu luồng B** |

**B9 là bước quan trọng nhất của cả kịch bản.** Nếu con số ở phiên bản 1 đổi, dừng
lại và báo ngay — đó là lỗi nghiêm trọng nhất hệ thống này có thể có.

---

## 4. Luồng C — hợp nhất

Đăng nhập **`parent-demo`**, kỳ `2026-03`, hồ sơ **hợp nhất**.

| Bước | Việc | Kết quả phải thấy |
|---|---|---|
| C1 | Mở hồ sơ hợp nhất khi chưa đủ đơn vị con được duyệt | Nêu rõ thiếu bao nhiêu trên tổng, liệt kê đơn vị nào, và **không mở đường gửi duyệt** |
| C2 | Duyệt nốt Đơn vị B và Đơn vị C (qua luồng A) rồi quay lại | Bấm **refresh** để ghim; sau đó mới gửi duyệt được |
| C3 | Gửi duyệt → nhận xử lý → phê duyệt | Đi được, và báo cáo đạt đủ số đơn vị |
| C4 | Mở `Kế hoạch vay – trả nợ` (`DEBT_PLAN`) cùng kỳ | Các dòng đọc từ dòng tiền **đã có số**, do được duyệt ở trên |
| C5 | Sau khi Đơn vị A mở phiên bản 2 ở luồng B, mở lại hồ sơ hợp nhất **đã duyệt** | **Số cũ giữ nguyên**, kèm thông báo cho biết một đơn vị con đã có phiên bản mới |

C5 chứng minh báo cáo đã ký không tự đổi sau lưng người ký.

---

## 5. Luồng D — xuất file, nguồn số liệu, báo cáo

| Bước | Việc | Kết quả phải thấy |
|---|---|---|
| D1 | Trên một hồ sơ đã duyệt, xuất **Excel** | Tải được, mở được bằng Excel/WPS, số khớp màn hình |
| D2 | Xuất **PDF** | Tải được, mở được, số khớp |
| D3 | Bấm vào một ô tính toán, mở `Nguồn hình thành số liệu` | Liệt kê các thành phần tạo nên số đó |
| D4 | Mở `Báo cáo` bằng `parent-demo` | Bảng thanh khoản toàn công ty, **phân biệt "chưa báo cáo" với số 0** |
| D5 | Đổi bộ lọc sang kỳ còn lại | Bảng đổi theo |

---

## 6. Những thứ phải **bị từ chối**

Đây là phần dễ bỏ sót nhất và có giá trị cao nhất.

| # | Thử gì | Phải bị chặn |
|---|---|---|
| E1 | `unit-a-demo` mở hồ sơ của **Đơn vị B** | Không thấy, hoặc không thao tác được |
| E2 | `unit-a-preparer-demo` phê duyệt | Không có nút, và nếu gọi thẳng thì bị từ chối |
| E3 | `unit-a-demo` mở bản sửa hồ sơ đã duyệt của chính mình | Không có nút |
| E4 | `parent-demo` **sửa số** trong hồ sơ của Đơn vị A | Không có đường nào — Tổng công ty mở bản sửa được, **sửa số thì không** |
| E5 | Mở bản sửa trên **phiên bản 1 sau khi phiên bản 2 đã tồn tại** | Không có nút |
| E6 | Gửi duyệt hồ sơ hợp nhất khi còn thiếu đơn vị con | Bị chặn |
| E7 | Gửi duyệt khi có tháng thấp hơn định mức mà **không** giải trình | Bị chặn, đòi giải trình |

---

## 7. Nộp lại gì

1. **Một ảnh mỗi bước**, tên file theo mã bước (`A1`, `B9`, `E4`…).
2. **Bảng kết quả**: mỗi bước `PASS` / `FAIL` / `KHÔNG CHỤP ĐƯỢC`, kèm một dòng mô
   tả những gì bạn thấy — không phải những gì bạn mong đợi thấy.
3. **Môi trường**: ngày chạy, SHA (`ae52a83`), phiên bản Node, trình duyệt và
   **kích thước cửa sổ** — một con số về giao diện mà không kèm kích thước cửa sổ
   là một ý kiến.
4. **Mọi thứ bất thường**, kể cả khi bạn nghĩ mình thao tác sai. Một bước gây bối
   rối là một phát hiện.

Đừng sửa gì trong lúc chạy. Nếu có bước nào chặn cả luồng, ghi lại và đi tiếp
những luồng còn chạy được.

---

## 8. Dọn máy

```bash
cd ../TIDE-qa-poc3 && ./tools/demo-down.sh
cd ../TIDE && git worktree remove ../TIDE-qa-poc3
```
