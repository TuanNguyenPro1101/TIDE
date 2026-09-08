# Kịch bản QA end-to-end — PoC, phiên bản 4

**2026-09-08.** Thay cho `QA-E2E-POC3.md`. Bản đó đã được đi bộ **hai lượt**
(ghi trong `UAT.md`) và **không lượt nào tìm ra lỗi sản phẩm** — mọi thứ hỏng
đều là lỗi của kịch bản. Bản này giữ nguyên phần đã chứng minh được, sửa bốn
chỗ hai lượt đó vấp phải, và thêm những gì đổi từ `poc-demo-3`.

**Kịch bản này chưa được đi bộ lần nào.** Đó là việc của vòng QA này.

---

## 0. Chạy trên bản nào

Kịch bản được soạn và đối chiếu với **`main` nội bộ tại `af1e63a`** ngày
2026-09-08, trên stack demo dựng thật từ commit đó.

> **Cần founder xác nhận trước khi giao QA.** `af1e63a` **chưa push**. QA không
> checkout được một commit chưa có trên remote. Hai đường:
>
> - **Founder push rồi tag `poc-demo-4`** — QA chạy đúng bản mới nhất.
> - **Hoặc QA chạy `poc-demo-3` (`ae52a83`)** — vẫn hợp lệ: giữa hai bản, phần
>   nhìn thấy trên màn hình chỉ khác **đúng hai chuỗi thông báo lỗi** (mục 7.5).
>   Mọi thay đổi còn lại nằm dưới tầng giao diện.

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
2. **Mở cửa sổ trình duyệt rộng — tối thiểu 1440 × 900.** Lượt hai chạy ở
   viewport hẹp (`690 × 835` CSS px) và lần gõ số đầu tiên **nối thêm vào giá
   trị cũ thay vì thay thế nó**, sinh ra một con số dị dạng. Xem 7.1.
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
ghi ảnh inline như thể là file. Cả hai lượt trước đều làm đúng điều này.

Ghi cả **những gì bạn thử mà bị từ chối** — phần lớn giá trị nằm ở các bước từ
chối, mục 6.

---

## 3. Luồng A — hai vai trong một đơn vị

Đăng nhập **`unit-a-preparer-demo`**, kỳ **`2026-03`**, biểu mẫu **`Dòng tiền
Demo`**.

> **Danh sách hồ sơ của Đơn vị A có 5 dòng, trong đó có một dòng kỳ `2026-01`.**
> Dòng đó là seed của kỳ trước, tồn tại để kỳ `2026-03` có số dư đầu kỳ mang
> sang. **Đừng mở, đừng nộp nó.** Sự có mặt của nó không phải lỗi.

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

**Lặp toàn bộ luồng A cho Đơn vị B và Đơn vị C** bằng
`unit-b-preparer-demo`/`unit-b-demo` và `unit-c-preparer-demo`/`unit-c-demo`.
Cả ba đơn vị phải ở **`Đã phê duyệt`, phiên bản 1** trước khi sang luồng C.

---

## 4. Luồng C — hợp nhất *(chạy TRƯỚC luồng B)*

Đăng nhập **`parent-demo`**, kỳ `2026-03`, hồ sơ **hợp nhất**.

| Bước | Việc | Kết quả phải thấy |
|---|---|---|
| C1 | Mở hồ sơ hợp nhất **khi chưa đủ ba đơn vị con được duyệt** | Nêu rõ thiếu bao nhiêu trên tổng (ví dụ `1/3`), liệt kê đơn vị nào còn thiếu, và **không mở đường gửi duyệt** |
| C2 | Sau khi cả ba đơn vị đã duyệt, bấm **refresh** để ghim | Hiện `Đã pin 3/3 đơn vị · Sẵn sàng gửi duyệt`, kèm `UNIT_A · phiên bản 1`, `UNIT_B · phiên bản 1`, `UNIT_C · phiên bản 1`. **Ghi lại cả ba — phải là `v1`** |
| C3 | Gửi duyệt → nhận xử lý → phê duyệt | Đi được, báo cáo đạt đủ số đơn vị |
| C4 | Mở **`Kế hoạch vay – trả nợ`** (`DEBT_PLAN`) cùng kỳ | Các dòng đọc từ dòng tiền **đã có số** (lượt trước: `B4 = 5.110.998.990`, `B5 = 5.000.001.013`, `B6 = 0`), do được duyệt ở trên. Con số cụ thể phụ thuộc số bạn nhập ở A2 |
| C5 | **Làm sau khi xong luồng B.** Quay lại hồ sơ hợp nhất **đã duyệt** ở C3 | Xem bảng dưới |

### C5 — đọc đúng ô, đây là chỗ lượt trước suýt đọc nhầm

**Nhân chứng của C5 là ô `B35`, dòng `Thu từ khách hàng · đơn vị con`** — binding
`CHILDREN`, tức số cộng lên từ các đơn vị con. **Không phải `B7`**, vốn là ô đầu
vào của chính đơn vị.

| Phải thấy |
|---|
| `B35` vẫn giữ **`1.000.000.000 VND`** — con số của Đơn vị A **phiên bản 1** |
| Danh sách ghim vẫn là `UNIT_A · phiên bản 1`, kèm ghi chú **`đã có phiên bản mới hơn`** |
| Trong khi đó Đơn vị A phiên bản 2 đang mang `2.000.000.000` |

C5 chứng minh **báo cáo đã ký không tự đổi sau lưng người ký**.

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
| D1 | Trên một hồ sơ đã duyệt, xuất **Excel** | Tải được, mở được bằng Excel/WPS, số khớp màn hình |
| D2 | Xuất **PDF** | Tải được, mở được, số khớp |
| D3 | Bấm một ô tính toán, mở **`Nguồn hình thành số liệu`** | Liệt kê các thành phần tạo nên số đó. Lưu ý 7.3 |
| D4 | Mở **`Báo cáo`** bằng `parent-demo` | Bảng **Thanh khoản toàn Tổng công ty**, **phân biệt "chưa báo cáo" với số 0** |
| D5 | Đổi bộ lọc sang kỳ còn lại | Bảng đổi theo |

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
5. **Ba con số để đối chiếu chéo**, ghi riêng: `B7` phiên bản 1 sau khi phiên
   bản 2 đã duyệt (B9), `B35` của hồ sơ hợp nhất sau luồng B (C5), và ba phiên
   bản con được ghim (C2).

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

| Thừa kế từ lượt đi bộ 2026-09-04 | Ghi ở |
|---|---|
| Toàn bộ luồng A/B/C/D/E đi được, và B9 + C5 giữ đúng số | `UAT.md`, mục *poc-demo-3 second walk* |
| Bốn mục "đã biết và đúng" ở phần 8 | Cùng mục trên |
| Các con số `DEBT_PLAN` ở C4 | Cùng mục trên |

**Chưa ai đi bộ bản 4 này.** Phần thừa kế là bằng chứng của một bản khác chỉ hơn
kém hai chuỗi thông báo — hợp lý để dựa vào, **không phải** thay thế cho việc đi
bộ lượt này.
