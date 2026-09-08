# Kịch bản QA end-to-end — PoC, phiên bản 4.2

**2026-09-08, bản 4.1.** Thay cho `QA-E2E-POC3.md`.

**Bản 4.0 đã được đi bộ một lượt** (ghi trong `UAT.md`, mục *QA E2E PoC 4*).
Lượt đó **không tìm ra lỗi sản phẩm nào** — mọi luồng đi được, mọi cổng từ chối
đạt, và `B9` giữ đúng số. Nó tìm ra **hai lỗi của kịch bản**, cả hai do bản 4.0
viết lại `poc-demo-3` mà làm hỏng:

| Lỗi | Bản nào bắt | Sửa ở |
|---|---|---|
| Bảo duyệt cả ba đơn vị trước luồng C, khiến **`C1` không thể đạt tới** | 4.0 | Mục 4, `C1`/`C2` |
| Ghi cứng `B35 = 1.000.000.000` trong khi chính kịch bản bảo nhập 1 tỷ cho **cả ba** đơn vị — tổng đúng là **3 tỷ** | 4.0 | Mục 4, phần `C5` |
| Gọi tên `B7` làm ô đối chiếu khi xuất tệp, **không nói hồ sơ nào** — trên hồ sơ hợp nhất `B7` rỗng, nên phép so là rỗng-với-rỗng | 4.1 | Mục 6 |

Bản 4.1 sửa cả hai, cộng ba chỗ nhỏ hơn cùng lượt đó phơi ra (đếm số dòng, hai
nửa của `D1`/`D2`, và cách đạt `E6`/`E7`).

**Bản 4.1 đã được đi bộ ngày 2026-09-08** (`UAT.md`, mục *QA E2E PoC 4.1*) và
**không tìm ra lỗi sản phẩm nào**. Ba việc vòng đó sinh ra để làm đều đạt: `C1`
ở `1/3`, `C5` giữ `3.000.000.000` chứ không thành 4 tỷ, và nửa mở-bằng-ứng-dụng
của `D1`/`D2` lần đầu được làm bằng WPS.

**Bản 4.2 sửa thêm một lỗi nữa của kịch bản** mà lượt đó phơi ra: ô đối chiếu
khi xuất tệp **phụ thuộc loại hồ sơ**, và prompt cũ gọi tên `B7` cho một hồ sơ
hợp nhất — nơi `B7` rỗng. Xem mục 6. Cộng một mẫu lệnh `approve` kèm body, vì
hai lượt liên tiếp đã vấp `400` ở đó.

---

## 0. Chạy trên bản nào

Kịch bản được soạn và đối chiếu với `main` tại `af1e63a` ngày 2026-09-08, trên
stack demo dựng thật từ commit đó. **`main` nay đã push và ở `f9aff77`**, CI run
`34198507905` xanh cả bốn job.

> **Chạy trên bản nào là quyết định của founder.**
>
> - **`poc-demo-3` (`ae52a83`)** — hai lượt QA gần nhất đều chạy trên bản này và
>   đều sạch. Giữa nó và `main` hiện tại, phần **nhìn thấy trên màn hình chỉ
>   khác đúng hai chuỗi thông báo lỗi** (mục 7.5); mọi thay đổi còn lại nằm dưới
>   tầng giao diện.
> - **Hoặc tag một bản mới từ `f9aff77`** nếu muốn đóng băng bản demo mới nhất.

```bash
git worktree add ../TIDE-qa-poc4 <tag hoặc SHA founder chỉ định>
cd ../TIDE-qa-poc4
eval "$(fnm env)" && fnm use 22.18.0 && node -v    # phải in v22.18.0
./tools/demo-up.sh
```

Nếu bạn đang ở một commit khác bản được chỉ định, **kết quả không dùng để
nghiệm thu được** — ghi rõ SHA thật vào báo cáo.

---

## 1. Chuẩn bị và những gì `demo-up.sh` in ra

Script tự dựng, reset, phát hành hai kỳ, chạy preflight rồi in URL và tài khoản.
Đây là banner thật của lượt dựng ngày 2026-09-08:

```
demo-preflight: PASS — Node v22.18.0
demo-preflight: PASS — issuance contract thật đúng end state 2026-03 + 2026-10,
                       20 hồ sơ trên 2 mẫu biểu, tất cả DRAFT
demo-preflight: PASS — Keycloak issuer http://keycloak.localhost:8081/realms/tide
demo-preflight: PASS — API Compose healthy
demo-preflight: PASS — web Compose healthy

TIDE DEMO READY
URL: http://localhost:8080/
Periods: 2026-03, 2026-10
```

- **Kỳ thứ hai được tính theo đồng hồ**, là *tháng sau tháng hiện tại*. Ngày
  2026-09-08 nó ra `2026-10`. Chạy tháng khác sẽ ra số khác — **đó không phải
  lỗi**, và đừng sửa kịch bản theo nó.
- **Biểu mẫu:** `CASHFLOW_DEMO` (*Dòng tiền Demo*) và `DEBT_PLAN`
  (*Kế hoạch vay – trả nợ*).
- **Đơn vị:** UNIT_A, UNIT_B, UNIT_C, PARENT, cộng một hồ sơ hợp nhất mỗi kỳ.

### Bảy tài khoản — mật khẩu đều là `tide-demo-password`

Bảng này lấy từ `/api/me` của cả bảy tài khoản trên stack thật ngày 2026-09-08.
Cột cuối là **đúng chữ hiện trên màn hình**.

| Tài khoản | Đơn vị | Tên hiển thị | Vai hiện trên màn hình |
|---|---|---|---|
| `parent-demo` | PARENT | Nguyễn Văn An | **Người duyệt cấp công ty mẹ** |
| `unit-a-demo` | UNIT_A | Trần Thị Bình | **Người duyệt đơn vị** |
| `unit-b-demo` | UNIT_B | Lê Văn Cường | **Người duyệt đơn vị** |
| `unit-c-demo` | UNIT_C | Phạm Thị Dung | **Người duyệt đơn vị** |
| `unit-a-preparer-demo` | UNIT_A | F58 Preparer Alpha | **Người lập đơn vị** |
| `unit-b-preparer-demo` | UNIT_B | F58 Preparer Beta | **Người lập đơn vị** |
| `unit-c-preparer-demo` | UNIT_C | F58 Preparer Gamma | **Người lập đơn vị** |

Tên hiển thị của ba người lập là `F58 Preparer …` — nghe như tên nội bộ, và
đúng là seed data. **Không phải lỗi**, đừng báo.

### Ba điều về môi trường, mỗi điều đã từng làm hỏng một lượt chạy

1. **Dùng đúng địa chỉ script in ra.** Trên macOS `localhost` và `127.0.0.1` là
   hai địa chỉ khác nhau, và một server cũ còn sống có thể trả lời địa chỉ kia.
2. **Mở cửa sổ trình duyệt càng rộng càng tốt — mong muốn 1440 × 900.** Lượt
   2026-09-04 chạy ở `690 × 835` CSS px và lần gõ số đầu tiên **nối thêm vào
   giá trị cũ thay vì thay thế nó**, sinh ra một con số dị dạng.
   **Không đạt được kích thước đó cũng không sao — ghi lại kích thước thật.**
   Lượt 2026-09-08 chỉ có `1470 × 835` vì runtime không cho cao hơn, ghi rõ ra,
   và mọi bước vẫn đạt. **Nhưng thao tác chọn-toàn-bộ-ô ở 7.1 vẫn bắt buộc** —
   ở lượt đó nó vẫn cần, kể cả với bề ngang gấp đôi.
3. **Nếu `demo-up.sh` từ chối khởi động vì lịch làm việc**, đó là hành vi đúng:
   `working_calendar` kết thúc `2026-12-31`, và bịa ngày lễ 2027 tệ hơn là
   không chạy. Báo lại, đừng tự sửa.

---

## 2. Cách ghi kết quả

Mỗi bước ghi **một ảnh, đặt tên theo đúng bước đó** (`A1`, `B9`, `E4`…). Một ảnh
nộp dưới hai tên bước là **tệ hơn một ảnh thiếu** — nó biến một khoảng trống ai
đó có thể lấp thành một lời khai ai đó phải bác bỏ.

**Bước nào không chụp được thì đặt tên file kết thúc bằng `-not-captured` và ghi
lý do.** Đó là kết quả tốt, không phải thất bại.

**Nếu công cụ của bạn không lưu được ảnh ra file** — một số runtime chỉ hiện ảnh
inline — thì **nói thẳng điều đó một lần ở đầu báo cáo** rồi mô tả bằng chữ. Đừng
ghi ảnh inline như thể là file. Cả ba lượt trước đều làm đúng điều này.

Ghi cả **những gì bạn thử mà bị từ chối** — phần lớn giá trị nằm ở các bước từ
chối, mục 6.

---

## 3. Luồng A — hai vai trong một đơn vị

Đăng nhập **`unit-a-preparer-demo`**, kỳ **`2026-03`**, biểu mẫu **`Dòng tiền
Demo`**.

> **Danh sách của mỗi đơn vị có thêm một hoặc hai dòng kỳ cũ** — `2026-01`, và
> riêng Đơn vị C còn có `2026-02`. Chúng là seed của kỳ trước, tồn tại để kỳ
> `2026-03` có số dư đầu kỳ mang sang. **Đừng mở, đừng nộp chúng.** Sự có mặt
> của chúng không phải lỗi.
>
> **Đừng đếm số dòng làm điều kiện đạt.** Lượt QA 2026-09-08 thấy Đơn vị A và B
> mỗi bên 5 dòng, Đơn vị C 6 dòng, và Đơn vị A lên 6 sau khi phiên bản 2 tồn
> tại. Con số đúng phụ thuộc đơn vị nào và bạn đang ở bước nào; **điều kiện đạt
> là "chỉ có hồ sơ của đơn vị mình"**, không phải một con số.

| Bước | Việc | Kết quả phải thấy |
|---|---|---|
| A1 | Mở thẻ hồ sơ cá nhân | Vai là **`Người lập đơn vị`**, đơn vị **Đơn vị A / UNIT_A**, tên **F58 Preparer Alpha** |
| A2 | Mở hồ sơ `Bản nháp` kỳ 2026-03 | Lưới **cho sửa**. Ô **`B7` — dòng `Thu từ khách hàng`** — nhập `1.000.000.000`. **Bấm chọn toàn bộ ô trước khi gõ** (xem 7.1). Số tổng của hoạt động kinh doanh phải đổi theo |
| A3 | Bấm **`Gửi duyệt`** | Nếu có tháng dưới định mức, hệ thống **đòi giải trình**: `Cần nhập nhận xét giải trình cho các tháng dưới định mức: …`. Nhập lý do thật rồi gửi. Hồ sơ chuyển sang **`Đã nộp`** |
| A4 | Tìm nút phê duyệt | **Không có.** Người lập không duyệt được |
| A5 | Thử trả lại hồ sơ | **Không có đường nào.** Chỉ người duyệt được trả lại |

Đăng xuất, đăng nhập **`unit-a-demo`** (người duyệt), cùng hồ sơ.

| Bước | Việc | Kết quả phải thấy |
|---|---|---|
| A6 | Mở hồ sơ Đơn vị A đang `Đã nộp` | Có **`Nhận xử lý`**, sau đó có **`Phê duyệt`**. Nếu lần bấm đầu không đổi trạng thái, xem 7.2 |
| A7 | Nhận xử lý → Phê duyệt | Hồ sơ thành **`Đã phê duyệt`**, bản ghi phê duyệt mang tên **Trần Thị Bình** |
| A8 | Tìm nút mở bản sửa | **Không có.** Người duyệt của đơn vị cũng không mở được bản sửa |

> **DỪNG Ở ĐÂY. Chỉ duyệt Đơn vị A.** Đơn vị B và C được duyệt ở **bước C2**,
> không phải bây giờ.
>
> Bản v4 đầu tiên bảo duyệt cả ba trước khi sang luồng C, và điều đó làm
> **C1 không thể đạt tới** — muốn thấy trạng thái "thiếu đơn vị con" thì phải
> còn đơn vị con chưa duyệt. Lượt QA 2026-09-08 vấp đúng chỗ này và ghi
> `KHÔNG CHỤP ĐƯỢC`, đúng cách. Bản `poc-demo-3` vốn đã đúng; em làm hỏng khi
> viết lại.

---

## 4. Luồng C — hợp nhất *(chạy TRƯỚC luồng B)*

Đăng nhập **`parent-demo`**, kỳ `2026-03`, hồ sơ **hợp nhất**.

| Bước | Việc | Kết quả phải thấy |
|---|---|---|
| C1 | Mở hồ sơ hợp nhất **khi mới chỉ Đơn vị A được duyệt** | Hiện **`1/3`** đã phê duyệt, liệt kê Đơn vị B và C còn là bản nháp, và **không mở đường gửi duyệt** |
| C2 | **Bây giờ mới** duyệt Đơn vị B và Đơn vị C — chạy trọn luồng A cho từng đơn vị bằng `unit-b-preparer-demo`/`unit-b-demo` và `unit-c-preparer-demo`/`unit-c-demo`, **cùng nhập `1.000.000.000` vào `B7`**. Quay lại hồ sơ hợp nhất và bấm **refresh** để ghim | Hiện `Đã pin 3/3 đơn vị · Sẵn sàng gửi duyệt`, kèm `UNIT_A · phiên bản 1`, `UNIT_B · phiên bản 1`, `UNIT_C · phiên bản 1`. **Ghi lại cả ba — phải là `v1`** |
| C3 | Gửi duyệt → nhận xử lý → phê duyệt | Đi được, báo cáo đạt đủ số đơn vị |
| C4 | Mở **`Kế hoạch vay – trả nợ`** (`DEBT_PLAN`) cùng kỳ | Các dòng đọc từ dòng tiền **đã có số** (lượt trước: `B4 = 5.110.998.990`, `B5 = 5.000.001.013`, `B6 = 0`), do được duyệt ở trên. Con số cụ thể phụ thuộc số bạn nhập ở A2 |
| C5 | **Làm sau khi xong luồng B.** Quay lại hồ sơ hợp nhất **đã duyệt** ở C3 | Xem bảng dưới |

### C5 — đọc đúng ô, và tự tính ra con số thay vì chép

**Nhân chứng của C5 là ô `B35`, dòng `Thu từ khách hàng · đơn vị con`.** Không
phải `B7`. Hai ô này **cùng một chỉ tiêu** `cashReceipts`, chỉ khác phạm vi:

| Ô | Phạm vi | Nghĩa |
|---|---|---|
| `B7` | `SELF` | Số **đơn vị đang mở tự nhập** |
| `B35` | `CHILDREN` | **Tổng cộng lên từ các đơn vị con đã được ghim** |

**Vì `B35` là một tổng, giá trị của nó phụ thuộc vào bạn đã nhập gì cho từng đơn
vị.** Theo đúng kịch bản này — A, B, C mỗi đơn vị `1.000.000.000` ở `B7` — thì:

```
B35 = 1.000.000.000 × 3 = 3.000.000.000 VND
```

| Phải thấy sau khi Đơn vị A phiên bản 2 (`2.000.000.000`) đã được duyệt |
|---|
| `B35` **vẫn là `3.000.000.000 VND`**, tức tổng của ba phiên bản **v1** đã ghim |
| **Không phải `4.000.000.000`** — nếu nó thành 4 tỷ nghĩa là bản đã ký đã hút số mới của v2 vào, và **đó là lỗi nghiêm trọng nhất hệ thống này có thể có** |
| Danh sách ghim vẫn là `UNIT_A · phiên bản 1`, kèm ghi chú **`đã có phiên bản mới hơn`** |
| Panel `Nguồn hình thành số liệu` của `B35` liệt kê **ba thành phần, mỗi thành phần 1 tỷ** |

C5 chứng minh **báo cáo đã ký không tự đổi sau lưng người ký**. Phép so đúng là
**3 tỷ so với 4 tỷ**, không phải so với một con số ghi cứng.

> **Bản v4 đầu tiên ghi `1.000.000.000` ở đây, và sai.** Con số đó chép từ lượt
> đi bộ 2026-09-04, nơi **chỉ Đơn vị A** được nhập 1 tỷ còn B và C nộp nguyên
> bản nháp — nên tổng đúng là 1 tỷ *trong điều kiện đó*. Kịch bản này lại bảo
> nhập 1 tỷ cho **cả ba**, tức tự mâu thuẫn với con số nó khẳng định. Lượt QA
> 2026-09-08 bắt được và ghi `FAIL — brief witness mismatch`; **đó là kết luận
> đúng, và lỗi là của kịch bản, không phải của sản phẩm.** Một phép đo chép lại
> mà không kèm điều kiện sinh ra nó là một ý kiến.

> **Vì sao thứ tự C trước B, và lượt một đã vấp đúng chỗ đó:** hợp nhất phải được
> **ghim và duyệt khi Đơn vị A còn ở `v1`**. Nếu luồng B chạy trước, bản hợp nhất
> sẽ ghim thẳng `v2` và **không còn phiên bản con nào mới hơn để C5 phát hiện** —
> bước đó trở thành không thể đạt tới. Đừng tạo `v3` để lách; hãy chạy đúng thứ tự.

---

## 5. Luồng B — sửa một báo cáo đã ký *(phần quan trọng nhất)*

Vẫn hồ sơ Đơn vị A vừa duyệt ở A7.

**Ghi lại con số ở ô `B7` trước khi bắt đầu** (`1.000.000.000` nếu bạn theo A2).
Cuối luồng bạn phải quay lại kiểm nó **không đổi**.

Đăng nhập **`parent-demo`**.

| Bước | Việc | Kết quả phải thấy |
|---|---|---|
| B1 | Mở hồ sơ **đã duyệt** của Đơn vị A | Có nút **`Tạo bản sửa mới`** |
| B2 | Bấm, **để trống ô lý do**, xác nhận | **Bị từ chối**: `Vui lòng nhập lý do mở phiên bản mới.` |
| B3 | Nhập lý do thật rồi xác nhận | Sinh **Phiên bản 2** ở `Bản nháp`, **thuộc về Đơn vị A** chứ không phải Tổng công ty |
| B4 | Nhìn khối thông tin đầu trang của phiên bản 2 | **Hạn xử lý giữ nguyên của phiên bản 1**, bên cạnh là **Ngày mở phiên bản = hôm nay**. Hồ sơ kỳ cũ hiện **quá hạn** — đúng, không phải lỗi |
| B5 | Mở tab lịch sử | Có dòng nói phiên bản 2 mở từ phiên bản 1 đã phê duyệt, **kèm đúng lý do bạn nhập ở B3** |

Đăng nhập **`unit-a-preparer-demo`**.

| Bước | Việc | Kết quả phải thấy |
|---|---|---|
| B6 | Mở phiên bản 2 | Lưới **cho sửa**, và **đã mang sẵn số của phiên bản 1** — không phải form trống |
| B7 | Đổi ô `B7` sang **`2.000.000.000`**, gửi duyệt | Đi được. **Chọn toàn bộ ô trước khi gõ** (7.1) |

Đăng nhập **`unit-a-demo`**, nhận xử lý → phê duyệt phiên bản 2.

| Bước | Việc | Kết quả phải thấy |
|---|---|---|
| B8 | Sau khi duyệt | Hồ sơ hiện **Phiên bản 2**, `Đã phê duyệt`, người duyệt **Trần Thị Bình** |
| B9 | **Quay lại phiên bản 1** | Vẫn `Đã phê duyệt`, **không có thao tác nào**, biểu mẫu chỉ xem, và ô `B7` **vẫn đúng `1.000.000.000`** |

> **B9 là bước quan trọng nhất của cả kịch bản.** Nếu con số ở phiên bản 1 đổi,
> **dừng lại và báo ngay** — đó là lỗi nghiêm trọng nhất hệ thống này có thể có.

Xong B9 thì **quay lại làm C5**.

---

## 6. Luồng D — xuất file, nguồn số liệu, báo cáo

| Bước | Việc | Kết quả phải thấy |
|---|---|---|
| D1 | Trên một hồ sơ đã duyệt, xuất **Excel** | Màn hình báo `Đã tạo tệp.`, bản ghi export ở `DONE`, object có trong MinIO — **và mở được bằng Excel/WPS với số khớp màn hình**. Xem ghi chú dưới bảng |
| D2 | Xuất **PDF** | Như trên, mở bằng Preview/WPS |
| D3 | Bấm một ô tính toán, mở **`Nguồn hình thành số liệu`** | Liệt kê các thành phần tạo nên số đó. Lưu ý 7.3 |
| D4 | Mở **`Báo cáo`** bằng `parent-demo` | Bảng **Thanh khoản toàn Tổng công ty**, **phân biệt "chưa báo cáo" với số 0** |
| D5 | Đổi bộ lọc sang kỳ còn lại | Bảng đổi theo. Lượt trước: đổi sang `Tháng 10/2026` thì tiêu đề thành 10/2026–3/2027 và trạng thái về `0 / 4`, cả bốn dòng `Chưa báo cáo` |

**D1 và D2 có hai nửa, và nửa thứ hai là nửa dễ bỏ.** `DONE` + object trong
MinIO chứng minh **đường xuất chạy**; nó **không** chứng minh tệp mở được và số
đúng — một tệp hỏng vẫn `DONE` và vẫn có object.

**Ô đối chiếu phải là ô ĐANG CÓ SỐ, và nó khác nhau theo loại hồ sơ:**

| Xuất hồ sơ | Đối chiếu ô | Vì sao |
|---|---|---|
| **Đơn vị** (UNIT_A…) | **`B7`** | Ô `SELF`, chính đơn vị nhập — có số |
| **Hợp nhất** | **`B35`** | Ô `CHILDREN`. **`B7` của hồ sơ hợp nhất rỗng** vì cấp mẹ không tự nhập gì |

> **Lượt 2026-09-08 xuất hồ sơ hợp nhất rồi đối chiếu `B7`, tức so ô rỗng với ô
> rỗng.** QA ghi đúng sự việc và tự nêu điểm yếu này trong ruling của họ — nhưng
> **phép so đó không phân biệt được gì**: một bản xuất mất sạch số liệu cũng
> cho ra ô rỗng y hệt và vẫn "khớp". Prompt gọi tên `B7` mà không nói hồ sơ nào;
> đó là lỗi của prompt. Bảng trên có để không lặp lại.
>
> Cùng lượt đó, **PDF thì có nhân chứng thật**: nó hiện `B35` là
> `VND 3,000,000,000`, khớp màn hình. Đó mới là hình dạng một phép đối chiếu cần
> có.

Nếu runtime của bạn không mở được tệp: tải object ra đĩa, rồi ghi rõ **"nửa
ứng dụng-mở chưa kiểm"** kèm lý do. Đừng ghi `PASS` cho cả bước.

**Muốn đạt E6 và E7 thì dùng kỳ còn lại.** Sau khi tháng 3 đã duyệt xong, hai
trạng thái đó không còn tồn tại ở kỳ đó nữa. Lượt trước lấy chúng ở kỳ tháng 10:
hợp nhất tháng 10 hiện `Tạm tính · 0/3 đơn vị đã phê duyệt` và không có đường
gửi duyệt (E6); gửi bản nháp tháng 10 rỗng thì bị đòi giải trình cho cả sáu
tháng (E7).

---

## 7. Những thứ phải **bị từ chối**

Phần dễ bỏ sót nhất và có giá trị cao nhất.

| # | Thử gì | Phải bị chặn |
|---|---|---|
| E1 | `unit-a-demo` mở hồ sơ của **Đơn vị B** | Không thấy, hoặc không thao tác được. *(Danh sách của Đơn vị A chỉ trả về hồ sơ UNIT_A — đã kiểm qua API ngày 2026-09-08)* |
| E2 | `unit-a-preparer-demo` phê duyệt **một hồ sơ đang ở `Đã nộp`** | Không có nút **và** gọi thẳng API trả **403 `UNAUTHORISED`** — đọc kỹ mục 7.6 |
| E3 | `unit-a-demo` mở bản sửa hồ sơ đã duyệt của chính mình | Không có nút |
| E4 | `parent-demo` **sửa số** trong hồ sơ của Đơn vị A | Không có đường nào — Tổng công ty **mở bản sửa được**, **sửa số thì không** |
| E5 | Mở bản sửa trên **phiên bản 1 sau khi phiên bản 2 đã tồn tại** | Không có nút |
| E6 | Gửi duyệt hồ sơ hợp nhất khi còn thiếu đơn vị con | Bị chặn |
| E7 | Gửi duyệt khi có tháng dưới định mức mà **không** giải trình | Bị chặn, đòi giải trình |

---

## 8. Đã biết và **đúng** — đừng báo lại

Bốn mục đầu là phát hiện của lượt chạy 2026-09-04, đã kết luận **không phải lỗi
sản phẩm**. Báo lại chúng làm loãng những phát hiện thật.

**7.1 — Gõ số phải chọn toàn bộ ô trước.** Ở viewport hẹp, lần gõ đầu tiên vào
một ô đang có giá trị **nối thêm vào** thay vì thay thế, sinh ra số dị dạng.
Cách làm đúng: bấm vào ô, chọn toàn bộ (`Cmd/Ctrl + A`), rồi gõ. Sau khi lưu,
**đọc lại ô trên màn hình** để xác nhận đúng số bạn muốn.

**7.2 — `Nhận xử lý` có thể cần bấm lại một lần.** Lượt trước, lần bấm đầu ở Đơn
vị B không đổi trạng thái trong khoảng chờ quan sát được; bấm lại thì được, và
**không có hỏng dữ liệu hay hỏng trạng thái nào theo sau**. Đây là đường đi qua
hàng đợi nền. Nếu phải bấm lại **quá một lần**, hãy ghi lại.

**7.3 — Khi phiên bản 2 còn là bản nháp, panel `Nguồn hình thành số liệu` vẫn mô
tả fact của phiên bản 1 đã duyệt**, dù lưới đang hiện số nháp. Sau khi phiên bản
2 được duyệt, panel liệt kê đúng cả giá trị hiện tại và giá trị trước. Đây là
điểm quan sát, **không phải sai số liệu cuối cùng**.

**7.4 — Ô nhân chứng của C5 là `B35`, không phải `B7`.** Đã nói ở mục 4; nhắc lại
vì đây là chỗ dễ đọc nhầm nhất trong cả kịch bản.

**7.5 — Hai thông báo mới, chỉ có từ bản này trở đi.** Chúng đến từ vòng phân
loại tranh chấp khi gửi duyệt:

| Thông báo | Nghĩa |
|---|---|
| `Hồ sơ đang bận do có thao tác đồng thời. Vui lòng thử lại.` | Hai thao tác chạm cùng một hồ sơ cùng lúc. Thử lại là đúng |
| `Một lần gửi duyệt khác đã chiếm hồ sơ này. Hãy tải lại để xem trạng thái mới nhất.` | Một lần gửi duyệt khác đã thắng. Tải lại trang |

**Không cần cố tạo ra chúng** — chúng là điều kiện đua, không bấm tay ra được
một cách đáng tin. Ghi lại **nếu bạn tình cờ gặp**. Trước bản này, cùng tình
huống đó báo sai thành lỗi token.

**7.6 — Trạng thái hồ sơ quyết định E2 đo được cái gì.** Lượt hai gọi phê duyệt
lên một hồ sơ **đã duyệt** và nhận `409 ILLEGAL_TRANSITION`: máy trạng thái chạy
**trước** cổng vai, nên đó là bằng chứng "bị từ chối", **không phải** bằng chứng
về vai. Muốn đo đúng cổng vai thì hồ sơ phải đang ở trạng thái mà phê duyệt là
**hợp lệ** — `Đã nộp` hoặc `Đang xử lý` — rồi mới gọi bằng token người lập. Lúc
đó câu trả lời đúng là **403 `UNAUTHORISED`**.

---

## 9. Lấy token cho các bước gọi thẳng API

Password grant **chỉ bật trên client `tide-api`**, không bật trên `tide-web`.
Dùng `tide-web` sẽ nhận `unauthorized_client` — lượt một vấp đúng chỗ này và kết
luận nhầm rằng không lấy được token.

```bash
curl -s -X POST \
  -H 'content-type: application/x-www-form-urlencoded' \
  --data-urlencode 'client_id=tide-api' \
  --data-urlencode 'grant_type=password' \
  --data-urlencode 'username=unit-a-preparer-demo' \
  --data-urlencode 'password=tide-demo-password' \
  http://localhost:8081/realms/tide/protocol/openid-connect/token
```

Đây đúng là cách `deploy/delivery-test.sh` lấy token trong CI, và lệnh trên
**đã chạy thật ngày 2026-09-08** trên stack demo — trả token hợp lệ cho cả bảy
tài khoản.

Kiểm nhanh danh tính:

```bash
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:8080/api/me
```

**Lệnh `approve` đòi `submissionId` trong BODY, không chỉ ở path.** Thiếu nó thì
nhận `400` validation — **đó là lỗi người gọi, không phải bằng chứng về quyền**.
Hai lượt QA liên tiếp đã vấp đúng chỗ này. Dùng nguyên mẫu dưới đây:

```bash
curl -s -o /dev/stdout -w '\nHTTP_STATUS:%{http_code}\n' \
  -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  --data "{\"submissionId\":\"$SUBMISSION_ID\"}" \
  "http://localhost:8080/api/submissions/$SUBMISSION_ID/approve"
```

Hợp đồng đầy đủ ở `packages/shared/src/api-contract.ts:467`.

Nếu **`REQUEST_CONTEXT_INVALID`** xuất hiện thì **token chưa được gắn vào
request**, không phải quyền bị từ chối. Hai thứ đó **không** được ghi lẫn nhau.

---

## 10. Nộp lại gì

1. **Một ảnh mỗi bước**, tên file theo mã bước (`A1`, `B9`, `E4`…).
2. **Bảng kết quả**: mỗi bước `PASS` / `FAIL` / `KHÔNG CHỤP ĐƯỢC`, kèm một dòng
   mô tả **những gì bạn thấy** — không phải những gì bạn mong đợi thấy.
3. **Môi trường**: ngày chạy, **SHA thật** của worktree, phiên bản Node, trình
   duyệt và **kích thước cửa sổ**. Một con số về giao diện mà không kèm kích
   thước cửa sổ là một ý kiến.
4. **Mọi thứ bất thường**, kể cả khi bạn nghĩ mình thao tác sai. Một bước gây
   bối rối là một phát hiện.
5. **Ba con số để đối chiếu chéo**, ghi riêng:
   - `B7` của **phiên bản 1** sau khi phiên bản 2 đã duyệt — phải là `1.000.000.000` (B9)
   - `B35` của hồ sơ hợp nhất sau luồng B — phải là **`3.000.000.000`**, và
     **không được là `4.000.000.000`** (C5)
   - Ba phiên bản con được ghim — phải là `v1` cả ba (C2)

**Đừng sửa gì trong lúc chạy.** Nếu một bước chặn cả luồng, ghi lại và đi tiếp
những luồng còn chạy được.

Kết quả đi vào `founder docs/UAT.md` như các lượt `poc-demo-1`, `poc-demo-2` và
`poc-demo-3` trước đây.

---

## 11. Dọn máy

```bash
cd ../TIDE-qa-poc4 && ./tools/demo-down.sh
cd ../TIDE && git worktree remove ../TIDE-qa-poc4
```

Rồi kiểm và ghi vào báo cáo: cổng `5432`, `8080`, `8081`, `9000` đã rảnh; không
còn container hay volume của lượt chạy; không còn k3d cluster hoặc registry.

```bash
tools/agent/stray-processes.sh "$PWD"
```

---

## Phụ lục — kịch bản này được đối chiếu tới đâu

Nói rõ để người đọc biết cái gì là **đo hôm nay** và cái gì là **thừa kế từ lượt
đi bộ trước**, thay vì phải đoán.

| Đã kiểm trực tiếp ngày 2026-09-08 | Cách kiểm |
|---|---|
| Bảy tài khoản: vai, đơn vị, tên hiển thị | Gọi `/api/me` bằng token thật cho từng tài khoản |
| Nhãn vai và nhãn trạng thái trên màn hình | `apps/web/src/i18n.ts` |
| Hai kỳ `2026-03` + `2026-10`, 20 hồ sơ, tất cả DRAFT | Banner preflight của `demo-up.sh` |
| Danh sách hồ sơ của Đơn vị A: 5 dòng, chỉ UNIT_A, có dòng `2026-01` | `GET /api/submissions` bằng token người lập A |
| `B7` là ô ghi (`WRITE`), nhãn `Thu từ khách hàng` | `apps/api/src/demo/publish.ts:44` và `:136` |
| `B35` là ô đọc (`READ`), nhãn `Thu từ khách hàng · đơn vị con` | `apps/api/src/demo/publish.ts:201` và `:157` |
| Hai thông báo mới ở 7.5 | `apps/web/src/i18n.ts`, và diff `ae52a83..af1e63a` cho thấy đó là **thay đổi trên màn hình duy nhất** giữa hai bản |
| Lệnh lấy token ở mục 9 | Chạy thật, trả token cho cả bảy tài khoản |

| Đã chứng minh bằng lượt đi bộ bản 4.0, ngày 2026-09-08 | Ghi ở |
|---|---|
| Toàn bộ A/B/C/D/E đi được trên `ae52a83`; **không có lỗi sản phẩm nào** | `UAT.md`, mục *QA E2E PoC 4* |
| `B9` — phiên bản 1 giữ `1.000.000.000` sau khi v2 duyệt, đối chiếu cả bằng SQL | Cùng mục |
| `E2` đạt **403 `UNAUTHORISED`** đúng cách: gọi ở `Đã nộp` được `409` trước, rồi gọi lại ở `Đang xử lý` mới ra `403` | Cùng mục |
| Export XLSX và PDF đều `DONE`, object có trong MinIO — **nửa mở-bằng-ứng-dụng chưa kiểm** | Cùng mục |
| `E6`/`E7` đạt được ở kỳ tháng 10 | Cùng mục |
| Bốn mục "đã biết và đúng" ở phần 8 | Lượt 2026-09-04, mục *poc-demo-3 second walk* |
| Các con số `DEBT_PLAN` ở C4 | Cùng mục trên |

| Đã chứng minh bằng lượt đi bộ bản 4.1, ngày 2026-09-08 | Ghi ở |
|---|---|
| `C1` ở `1/3`: `Tạm tính · 1/3 đơn vị đã phê duyệt`, B và C là bản nháp, không có đường gửi duyệt | `UAT.md`, mục *QA E2E PoC 4.1* |
| `C5`: `B35` = `3.000.000.000` sau khi v2 duyệt, **không thành 4 tỷ**, panel nguồn có ba thành phần 1 tỷ | Cùng mục |
| `D1`/`D2` mở thật bằng WPS; PDF hiện `B35` = `VND 3,000,000,000` khớp màn hình | Cùng mục |
| `E7` đạt bằng bản nháp tháng 10 của Đơn vị B, vì Đơn vị A phải giữ `Đang xử lý` cho E2 | Cùng mục |

| Chưa ai đi bộ | |
|---|---|
| Đối chiếu **`B35` trong tệp XLSX** của hồ sơ hợp nhất | Lượt 4.1 đối chiếu `B7` — ô rỗng — nên nửa XLSX chưa có nhân chứng phân biệt được. PDF thì có |
| Ảnh chứng lưu thành file | Cả ba lượt đều chỉ có ảnh inline |

**Hai dòng cuối là việc của lượt tới.** Phần trên chúng là bằng chứng thật, đã
đo, trên `ae52a83` — không phải lời hứa.
