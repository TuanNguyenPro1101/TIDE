# UAT — demo hồ sơ dòng tiền

Tài liệu này dành cho Brian chạy một mình trên máy local. Mỗi bước đều có
nhãn hoặc con số nhìn thấy để phân biệt đúng và sai. Các bước dưới đây vẫn là
kịch bản có thể chạy lại; mục 5–6 ghi acceptance thực tế ngày **2026-08-11**,
không thay thế cho việc ghi lại witness mới nếu chạy một lượt khác.

## 1. Khởi động sạch

Mở terminal tại thư mục gốc của checkout TIDE. Chỉ dùng cơ sở dữ liệu local
`tide` — `pnpm demo:reset` sẽ xoá và dựng lại schema public.

Trước khi khởi động service, xác nhận runtime theo `.nvmrc` và cài đúng
lockfile. UAT này không giả định `nvm` hay một Node manager cụ thể:

```bash
node --version
```

Kết quả đúng: đúng chính xác `v22.18.0`. Nếu kết quả khác, dừng UAT và kích
hoạt một môi trường Node đã được repo/máy hỗ trợ theo `.nvmrc` trước khi chạy
lại lệnh này. Node 24 hoặc một phiên bản khác không được coi là bằng chứng hợp
lệ; tài liệu này không chỉ dẫn cài đặt runtime bằng một manager không có sẵn.

```bash
pnpm install --frozen-lockfile
```

Kết quả đúng: exit code `0`; pnpm không báo lockfile đã bị thay đổi.

### Terminal 1 — PostgreSQL và Keycloak

```bash
docker compose up -d postgres keycloak
```

Kết quả đúng: lệnh kết thúc với exit code `0`, sau đó hai service được tạo hoặc
khởi động lại.

```bash
docker compose ps postgres keycloak
```

Kết quả đúng: cả `postgres` và `keycloak` có trạng thái đang chạy/healthy; không
được có container ở trạng thái `Exited`.

Kiểm tra Keycloak thật sự phục vụ OIDC, không chỉ kiểm tra container:

```bash
curl --fail --silent --show-error --retry 30 --retry-delay 1 --retry-connrefused --retry-all-errors http://keycloak.localhost:8081/realms/tide/.well-known/openid-configuration | node -e 'let body=""; process.stdin.on("data", (chunk) => { body += chunk; }).on("end", () => { const document = JSON.parse(body); const expected = "http://keycloak.localhost:8081/realms/tide"; if (document.issuer !== expected) { console.error(`unexpected issuer: ${document.issuer}`); process.exit(1); } console.log(`keycloak_oidc: HTTP 200; issuer=${document.issuer}`); });'
```

Kết quả đúng trong tối đa khoảng 30 giây: dòng
`keycloak_oidc: HTTP 200; issuer=http://keycloak.localhost:8081/realms/tide`.
Nếu hết số lần retry hoặc issuer khác, dừng tại đây.

### Terminal 1 — dựng lại dữ liệu demo

```bash
pnpm demo:reset
```

Kết quả đúng: lệnh kết thúc với exit code `0` và in một JSON có dạng sau:

```json
{"event":"demo_reset_complete","period":"2026-03","units":["UNIT_A","UNIT_B","UNIT_C","PARENT"],"states":{"UNIT":"DRAFT","CONSOLIDATED":"DRAFT"},"issued":5}
```

Các seed ID của tenant, template, kỳ và đơn vị là cố định. Chỉ UUID của các hồ
sơ tháng 03 được tạo bởi lần issue là runtime-generated; không dùng hoặc ghi
nhớ phần đuôi các UUID hồ sơ trong khi kiểm thử.

### Terminal 2 — API với xác thực Keycloak thật

Từ thư mục gốc repo, tạo hai thư mục lưu file local:

```bash
mkdir -p var/workbooks var/exports
```

Kết quả đúng: exit code `0`; hai thư mục `var/workbooks` và `var/exports` tồn
tại. API dùng filesystem local để không phụ thuộc MinIO trong bài UAT này.

Chạy API bằng đúng issuer có hostname `.localhost`:

```bash
DATABASE_URL=postgresql://tide:tide_dev_password@127.0.0.1:5432/tide NODE_ENV=production PORT=3000 KEYCLOAK_ISSUER_URL=http://keycloak.localhost:8081/realms/tide KEYCLOAK_AUDIENCE=tide-api WORKBOOK_STORAGE_DRIVER=filesystem WORKBOOK_DIRECTORY="$PWD/var/workbooks" EXPORT_STORAGE_DRIVER=filesystem EXPORT_DIRECTORY="$PWD/var/exports" pnpm -F api start:dev
```

Kết quả đúng: process vẫn chạy foreground, không thoát với lỗi cấu hình, và
log bootstrap chọn adapter **`keycloak-jwks`**. Mọi request API trong lượt này
phải mang bearer token lấy từ phiên Keycloak; các header `x-tide-dev-*` không
được thay thế bearer token và phải bị từ chối. Mở terminal khác để kiểm tra
health:

```bash
curl -fsS -o /dev/null -w 'HTTP %{http_code}\n' http://127.0.0.1:3000/healthz
```

Kết quả đúng: `HTTP 200`.

### Terminal 3 — SPA môi trường phát triển

```bash
pnpm -F web dev
```

Kết quả đúng: Vite giữ process foreground và công bố `Local: http://localhost:8080/`.

```bash
curl -fsS http://localhost:8080/config.json
```

Kết quả đúng: JSON trả về có `apiBaseUrl` là `/api`, `clientId` là `tide-web`,
và `issuerUrl` chính xác là
`http://keycloak.localhost:8081/realms/tide`.

Đây là default của lệnh trên. Nếu cần đổi môi trường, có thể đặt
`VITE_KEYCLOAK_ISSUER_URL`, `VITE_KEYCLOAK_CLIENT_ID` hoặc
`VITE_API_PROXY_TARGET`; cấu hình runtime `/config.json` của container
production vẫn là nguồn lúc chạy. Không dùng issuer bare `localhost`.

> **Không thay issuer bằng `http://localhost:8081`.** Cấu hình đó có thể mở tới
> màn Keycloak nhưng form đăng nhập đổi host và kết thúc bằng
> `Restart login cookie not found`. Cũng không dùng port `5173`: realm demo chỉ
> cho phép redirect origin `http://localhost:8080`.

### Preflight trước buổi demo

Sau khi PostgreSQL, Keycloak, API và SPA đã chạy, chạy đúng một lệnh kiểm tra:

```bash
pnpm demo:preflight
```

Kết quả đúng: exit code `0`, các dòng `PASS` cho Node đúng `.nvmrc`, command và
Docker, database local, clock PostgreSQL, port/origin, OIDC issuer và hai thư
mục lưu file. Lệnh còn chạy `demo:reset` và kiểm tra **payload issue thật**:
đúng 5 hồ sơ, bốn `UNIT` của `UNIT_A`/`UNIT_B`/`UNIT_C`/`PARENT`, một
`CONSOLIDATED` của `PARENT`, tất cả `DRAFT`. Nó không tự khởi động hoặc để lại
service/container; API tạm của reset được dọn trước khi lệnh kết thúc. Không
in credential hay token.

Preflight coi chênh lệch clock host–PostgreSQL lớn hơn **60 giây** là lỗi, thấp
hơn mức lệch khoảng 433 giây từng làm pg-boss cảnh báo nhưng vẫn cho phép jitter
bình thường. Nếu thấy `demo-preflight: FAIL — clock PostgreSQL lệch ...`, dừng
UAT và đo hai nguồn bằng các lệnh chỉ đọc:

```bash
docker compose exec -T postgres psql -U tide -d tide -Atqc "SELECT extract(epoch FROM clock_timestamp())::double precision"
date +%s.%N
```

Nếu vẫn lệch quá 60 giây, đồng bộ lại đồng hồ host hoặc Docker Desktop/VM, chờ
`docker compose ps postgres` báo healthy rồi chạy lại hai phép đo và
`pnpm demo:preflight`. Việc restart một container riêng lẻ không chứng minh
được drift đã hết vĩnh viễn; nếu không đưa được hai số về cùng khoảng, không
tiếp tục demo. Lỗi này là môi trường Docker/host, không phải phép tính ứng dụng
và không thay đổi scheduler.

Mở trình duyệt tại **http://localhost:8080/**. Nếu cần dừng lần chạy, quay lại
Terminal 2 và 3, nhấn `Ctrl-C` ở từng process; không dùng `docker compose down`
trong lúc chỉ muốn chạy lại dữ liệu.

## 2. Đường click nhìn thấy được

### 2.1 Đăng nhập và mở hồ sơ Unit A

1. Ở `http://localhost:8080/`, xác nhận màn hình có tiêu đề **`Đăng nhập TIDE`**
    và nút **`Đăng nhập`**. Bấm nút này.
2. Trên Keycloak, nhập username **`unit-a-demo`** và password
   **`tide-demo-password`**, rồi gửi form đăng nhập. Quay lại SPA là đúng khi
   nhìn thấy thanh điều hướng có **`Hồ sơ`** và tiêu đề **`Danh sách hồ sơ`**;
   nếu còn màn hình đăng nhập thì phiên chưa thành công.
3. Trong bảng **`Danh sách hồ sơ cần xử lý`**, tìm đúng hàng có đủ các witness:
    **`Đơn vị A · UNIT_A`**, **`Kỳ · Tháng 03/2026`**, loại **`Hồ sơ đơn vị`**,
    trạng thái **`Bản nháp`**, hạn
   **`09/03/2026`**. Không dùng submission UUID làm tiêu chí vì UUID có thể khác
   sau mỗi lần reset.
4. Bấm **`Xem chi tiết`** trên hàng đó. Trang đúng có phần **`Chi tiết hồ sơ`**,
    kỳ **`Kỳ · Tháng 03/2026`**, loại **`Hồ sơ đơn vị`**, và trạng thái trên badge
    là **`Bản nháp`**. Nếu mã đơn vị,
   kỳ hoặc trạng thái khác, quay lại danh sách và không nhập số liệu vào hồ sơ
   đó.

### 2.2 Kiểm tra số dư trước khi nhập

5. Mở tab **`Nội dung hồ sơ`** và sheet **`Dòng tiền`**. Nhận diện các hàng
   bằng cả địa chỉ ô và nhãn, không dựa vào vị trí màn hình:

   - **B9 — `Số dư đầu kỳ · đối chiếu số liệu nguồn`**: `4.222.000.000`.
   - **B10 — `Số dư đầu kỳ · kỳ trước`**: `4.222.000.000`.
   - **B19 — `Chênh lệch số dư đầu kỳ`**: `0`.

   B9 và B10 phải bằng nhau theo giá trị, không chỉ cùng tồn tại. B9/B10 là
   số liệu đọc từ fact store, không phải ô để thay bằng số nhập tay trong lượt
   này.

### 2.3 Nhập thu, chi, điều chỉnh và quan sát phép tính

   **Bấm đúp vào ô mới vào được chế độ nhập.** Chọn một lần chỉ là chọn ô; đây
   là hành vi của lưới, không phải ô bị khoá.

   ⚠️ **Chỉ gõ chữ số thô, và chỉ gõ đè lên ô trống.** Cho tới khi round G sửa
   xong, việc **sửa** một ô đã có số là không an toàn: ô soạn thảo nhận chuỗi đã
   định dạng, nên xoá bớt một chữ số sẽ tạo ra `1.000.000.00` và ô biến thành
   **chữ**, kéo theo `#VALUE!` ở B14. Tệ hơn: gõ `1.000` được hiểu là **1**.
   Muốn sửa thì xoá sạch ô rồi gõ lại toàn bộ chữ số.

6. Tại **B12 — `Tiền thu trong kỳ`**, nhập chuỗi chữ số thô chính xác
   **`1000000000`**. Tại **B17 — `Tiền chi trong kỳ`**, nhập chuỗi chữ số thô
   chính xác **`250000000`**. Đây là hai ô đơn vị được phép nhập.
7. Tại **B11 — `Số dư đầu kỳ · điều chỉnh`**, nhập chuỗi chữ số thô chính xác
   **`100000000`**. B11 là adjustment bắt buộc; mở nút **`Mở cột lý do`**,
   tìm dòng **`Ô Dòng tiền!B11`** trong cột **`Lý do điều chỉnh`**, rồi điền câu:
   **`Điều chỉnh theo số liệu rà soát tháng 03/2026.`** Không để trống lý do.

   Sau khi nhập, grid phải format theo locale `vi` thành lần lượt
   **`1.000.000.000`**, **`250.000.000`** và **`100.000.000`**. Dấu chấm này là
   định dạng hiển thị; không nhập các dấu phân cách vào ô.
8. Sau khi cả ba ô đã có giá trị, quan sát hàng **B18 — `Số dư cuối kỳ`**.
   Witness đúng trên grid là **`5.072.000.000`** (không có hậu tố tiền tệ) và
   phép tính:

   ```text
   4.222.000.000 + 100.000.000 + 1.000.000.000 - 250.000.000
   = 5.072.000.000
   ```

   Thu làm tăng số dư đúng `1.000.000.000`; chi làm giảm đúng `250.000.000`.
   Nếu B18 không ra số finite, hoặc B19 không còn `0`, dừng UAT và ghi lại
   địa chỉ ô cùng giá trị đang hiển thị — không thay expected value để làm xanh
   kết quả.
9. Sau khi sửa ô, có thể chờ chỉ báo batch **`Đã xếp ... ô vào một lần lưu.`**
   nếu nó xuất hiện. Không cần coi chỉ báo này là kết quả của nút lưu explicit;
   đây chỉ là tín hiệu autosave/batch.
10. Bấm **`Lưu bản nháp`**. Kết quả đúng của thao tác explicit save là toast
    **`Đã cập nhật trạng thái hồ sơ.`**. Đây là kết quả của nút lưu tường minh;
    chỉ báo batch ở bước trước là tín hiệu autosave, không phải toast của nút
    này. Sau toast, tải lại trang. SSO phải đưa Brian trở lại danh sách mà không
    nhập lại mật khẩu; mở lại đúng hàng có **`Đơn vị A · UNIT_A`**, **`Kỳ · Tháng
    03/2026`**, **`Hồ sơ đơn vị`**, **`Bản nháp`**, rồi xác nhận B11, B12, B17 vẫn
    giữ đúng các giá trị đã nhập và B18 vẫn là **`5.072.000.000`**. Nếu reload
    làm mất phiên hoặc dữ liệu, dừng UAT.

### 2.4 Gửi, tiếp nhận, phê duyệt

11. Ở bảng **`Thao tác`**, bấm **`Gửi duyệt`**. Witness đúng: badge chuyển từ
    **`Bản nháp`** sang **`Đã nộp`**; phần **`Tiến trình xử lý`** cũng đánh dấu
    bước đã qua.
12. Khi nút **`Nhận xử lý`** xuất hiện, bấm nút đó. Witness đúng: badge là
    **`Đang xử lý`**, không phải `Đã nộp`.
13. Bấm **`Phê duyệt`**. Witness đúng: badge là **`Đã phê duyệt`**, B18 vẫn là
    **`5.072.000.000`**, và biểu mẫu hiển thị trạng thái chỉ xem/không còn
    ô nhập. Đây là lúc server tính lại số liệu; không coi giá trị do trình
    duyệt gửi lên là nguồn sự thật.

Trong đường demo Unit A, `unit-a-demo` thực hiện các bước trên cho hồ sơ của
chính Unit A. Không đổi sang `parent-demo` để phê duyệt hồ sơ Unit A: quyền
đọc của parent rộng hơn, nhưng quy tắc entity không cho parent hành động trên
hồ sơ của đơn vị khác; đổi người ở đây đúng ra phải bị từ chối.

### 2.5 Xuất Excel và PDF

14. Trong khu vực **`Xuất hồ sơ`**, chọn **`Excel (.xlsx)`**, rồi bấm
    **`Xuất hồ sơ ra Excel`**. Chờ đến khi thấy toast **`Đã tạo tệp.`**. Kiểm
    tra thư mục Downloads có một file tên dạng **`tide-<export-id>.xlsx`**;
    `<export-id>` là runtime-generated, nhưng phần mở rộng phải là `.xlsx`.
15. Vẫn ở khu vực **`Xuất hồ sơ`**, chọn **`PDF (.pdf)`**, rồi bấm
    **`Xuất hồ sơ ra PDF`**. Chờ đúng toast **`Đã tạo tệp.`**. Kiểm tra có file
    tên dạng **`tide-<export-id>.pdf`**, không phải file `.xlsx` đổi tên. Nếu
    nút xuất bị disabled ở `Bản nháp`, đó là đúng: chỉ hồ sơ đã có snapshot
    mới được xuất.

### 2.6 Mở provenance của một con số

16. Trong **`Nội dung hồ sơ`**, chọn ô **B18 — `Số dư cuối kỳ`**. Đợi panel
    **`Nguồn hình thành số liệu`** xuất hiện. Cell-history không locale-format
    decimal string. Các witness đúng là:

    - **`Ô Dòng tiền!B18`**.
    - **`Tổng ô: 5072000000.000000000 VND`**.
    - Thành phần **`Hệ thống tính`**, **`Mã thành phần: closing-balance`**.
    - **`Đang dùng: 5072000000.000000000 VND`** và dòng **`Đang dùng`** của
      lịch sử fact.
17. Chọn lại B11 nếu cần kiểm tra reason của adjustment: panel phải có thành
    phần **`Điều chỉnh`**, mã **`legacy-coefficient`**, actor/thời điểm và câu
    **`Điều chỉnh theo số liệu rà soát tháng 03/2026.`**. Đây là bằng chứng
    provenance; không chấp nhận một panel chỉ hiển thị số cuối cùng mà không
    có thành phần, người tạo, thời gian và lý do.

### 2.7 Kiểm tra phạm vi đọc và quyền thao tác

Đây là pass tối thiểu riêng cho bốn tài khoản, không dùng đuôi UUID làm witness:

- Đăng nhập **`unit-a-demo`**: danh sách có **`Đơn vị A · UNIT_A`**, không có
  hàng **`Đơn vị B · UNIT_B`** hoặc **`Đơn vị C · UNIT_C`**.
- Đăng nhập **`unit-b-demo`**: danh sách có **`Đơn vị B · UNIT_B`**, không có
  hàng của A hoặc C.
- Đăng nhập **`unit-c-demo`**: danh sách có **`Đơn vị C · UNIT_C`**, không có
  hàng của A hoặc B.
- Đăng nhập **`parent-demo`**: danh sách đọc được hồ sơ của A, B, C và
  **`Tổng công ty · PARENT`**. Với kỳ tháng 03, hai hàng của parent phải tách
  biệt bằng loại **`Hồ sơ đơn vị`** và **`Hồ sơ hợp nhất`**.

Parent được đọc mọi hồ sơ trong tenant để bảng tiến độ có ý nghĩa, nhưng chỉ
được thao tác trên hồ sơ có entity **`PARENT`**. Mở hồ sơ đơn vị khác rồi thử
thao tác phải nhận từ chối quyền (HTTP `403`, mã `UNAUTHORISED`), không phải
đổi trạng thái. Không coi việc nhìn thấy hàng là được phép phê duyệt hàng đó.

### 2.8. Rehearsal vòng trả hồ sơ của Unit B

Đây là bằng chứng riêng do CTO đã chạy, không phải yêu cầu dùng lại hồ sơ Unit A.
Với tài khoản và hồ sơ Unit B, chuỗi nhìn thấy là:

**`Bản nháp → Đã nộp → Đang xử lý → Đã trả lại → Đã nộp → Đang xử lý → Đã phê duyệt`**.

Khi trả hồ sơ, comment của reviewer xuất hiện cả trong banner của biểu mẫu và
tab **`Lịch sử xử lý`**. Sau khi sửa **`Tiền thu trong kỳ`** từ
**`900.000.000`** thành **`910.000.000`**, closing đổi từ
**`5.283.000.000`** thành **`5.293.000.000`**; `version_no` vẫn là **`1`**.
Đây là resubmit cùng version, không phải v2. Hồ sơ sau approval là chỉ xem.

## 3. Reset giữa các lượt và trạng thái DB phải đạt

Sau mỗi pass, dừng API và SPA bằng `Ctrl-C`, rồi chạy lại từ thư mục gốc:

```bash
pnpm demo:reset
```

Kết quả đúng: exit code `0`, JSON có `event` là `demo_reset_complete`,
`period` là **`2026-03`**, `issued` là **`5`**, và `states` cho cả `UNIT` lẫn
`CONSOLIDATED` là **`DRAFT`**. Khởi động lại Terminal 2 và Terminal 3 theo mục
1 trước khi mở trình duyệt.

Sau reset, trạng thái dữ liệu chính xác phải là:

- Có đúng **4 hồ sơ `UNIT`** cho **`UNIT_A`, `UNIT_B`, `UNIT_C`, `PARENT`** và
  đúng **1 hồ sơ `CONSOLIDATED`** cho cùng kỳ **`2026-03`**.
- Cả năm hồ sơ đều là **`DRAFT`**. Không dùng lại hồ sơ đã phê duyệt từ pass
  trước.
- Với mỗi đơn vị, opening balance của tháng 03 ở B9 bằng đúng closing balance
  của tháng 02 ở B10; trong demo Unit A, cả hai hiển thị là
  **`4.222.000.000`** và provenance/fact store mang currency code **`VND`**.
- Vì B9 bằng B10, B19 **`Chênh lệch số dư đầu kỳ`** là **`0`** cho từng đơn vị.
- B11 không được mô tả là “blank = zero”. O30 còn mở: adjustment rỗng vẫn có
  thể làm approval bị `VALUE_INVALID`, và fact store INSERT-only chưa có thiết
  kế để rút lại adjustment cũ bằng cách xoá trắng ô.

Lặp lại `pnpm demo:reset` lần thứ hai là một kiểm tra idempotence: marker vẫn
phải cho `2026-03`, `issued: 5`, và database không có thêm hồ sơ/fact do lần
chạy trước.

### 3.1. Kiểm chứng phiên sau reload và đổi tài khoản

Sau khi Unit A đã đăng nhập, tải lại trang một lần. Kết quả đúng là trang quay
trở lại danh sách hồ sơ với hàng **`Đơn vị A · UNIT_A`**, không yêu cầu nhập lại
mật khẩu. Đây là SSO của Keycloak; access/refresh token của TIDE vẫn chỉ ở bộ
nhớ.

Để đổi tài khoản, bấm nút avatar **`T`** ở góc phải (nhãn trợ năng
**`Đăng xuất`**), rồi trên Keycloak xác nhận nút **`Logout`**. Sau khi quay về
trang **`Đăng nhập TIDE`**, đăng nhập tài khoản khác. Kết quả đúng trong lượt đã
kiểm chứng: `unit-b-demo` hiển thị hàng **`Đơn vị B · UNIT_B`** và không còn
hàng của Unit A. Nếu reload hiện lại màn đăng nhập hoặc đổi tài khoản vẫn giữ
đơn vị trước, ghi FAIL thay vì tiếp tục demo.

## 4. Các điểm còn gồ ghề đã biết

Đây là các debt/open question đã ghi trong `MEMORY.md`, không phải lý do để tự
ý đổi phạm vi UAT:

- **Nhập số (P0, round G):** ô soạn thảo nhận chuỗi đã định dạng, và bộ chuyển
  đổi dùng `Number()`. `1.000` ra **1**, `1.000.000` thành **chữ** rồi B14 ra
  `#VALUE!`. Chỉ gõ chữ số thô, và xoá sạch ô trước khi gõ lại.
- **Bảng xuất xứ (round G):** in `4222000000.000000000 VND` thay vì tiền đã
  định dạng; ô chưa duyệt báo "Chưa có số liệu nguồn tại ô này" trong khi lý do
  thật là hồ sơ chưa được duyệt; người ghi hiển thị mã kỹ thuật (**O31**).
- **Giao diện (round G):** thanh điều hướng trái không cố định; lăn chuột trong
  lưới lại cuộn khung Chi tiết hồ sơ; nút **Lưu bản nháp** dính **Huỷ hồ sơ** và
  thiếu màu để nhận ra là nút.

- **Issuer/redirect:** dùng `keycloak.localhost:8081` và SPA port `8080`. Đây
  là rough edge vận hành local rõ nhất; `localhost:8081` gây
  `Restart login cookie not found`, còn port `5173` bị realm từ chối
  `redirect_uri`.
- **O30 — adjustment rỗng:** chưa có quyết định nghiệp vụ cho trường hợp kỳ
  không có điều chỉnh. Không thử “để trống = 0”, không ghi đè hay xoá fact để
  làm approval chạy.
- **Bảng theo dõi kỳ — BLOCKED:** trên lượt browser mới, danh sách parent vẫn
  hiện hồ sơ seed của `2026-01` và `2026-02`, nhưng combobox **`Kỳ`** chỉ có
  đúng một option **`Tháng 03/2026`**. Đây không phải lỗi thao tác native
  `<select>`: hai option kia không có để chọn. Query
  `GET /issuances/periods` trong `apps/api/src/data/issuance.repository.ts`
  đang yêu cầu event issue `NULL → DRAFT`, trong khi các hồ sơ lịch sử seed
  không có event đó. Đây là defect ở data danger zone, chưa sửa trong UAT này;
  không tuyên bố rằng picker đã chọn được tháng 01/02.
- **Hợp nhất parent:** trust-closure đã sửa đường pin child snapshot. Refresh
  của `parent-demo` pin `UNIT_A`, `UNIT_B`, `UNIT_C`, mỗi bản **version 1**, và
  danh sách thiếu là **rỗng**. B15 hiển thị
  **`2.710.000.000`**, khớp ba fact `1.000.000.000 + 910.000.000 +
  800.000.000`. B16 hiển thị **`Tổng ô: —`** vì demo seed không có fact thu kỳ
  trước của child; đây là thiếu dữ liệu demo, không phải lỗi tính toán và không
  được tự ý seed thêm. Không submit hoặc approve hồ sơ hợp nhất khi adjustment
  owning còn rỗng (O30).
- **Univer width:** browser smoke vẫn tái hiện chính xác 3 lỗi vendor
  `The column width is less than 0, need to adjust page width to make it great than 0`
  dù canvas đo được rộng **900px**. Mitigation thử nghiệm trì hoãn native mount
  cho zero-width đã được revert vì không loại bỏ warning thật; candidate không
  ship fix hoặc fixture zero-width nào. Đây vẫn là rough edge/report-only; không
  coi console sạch cho tới khi có một fix an toàn được chứng minh ở 1200x800 và
  1440x900. Không phát hiện `favicon.ico` 404 trong lượt acceptance.
- **Provenance B11 — PASS ở lượt browser mới:** sau khi Unit A nhập và approve,
  grid hiển thị B11 là `100.000.000`; panel **`Nguồn hình thành số liệu`** cho
  đúng ô B11 hiển thị **`Tổng ô: 100000000.000000000 VND`**, thành phần
  `legacy-coefficient`, và reason **`Điều chỉnh theo số liệu rà soát tháng
  03/2026.`**. Mismatch cũ `4.322.000.000` không còn là witness hiện tại.
- **Hiệu năng SPA:** bundle chính khoảng `1,537 kB gzip` theo ghi nhận hiện
  tại; số cold-load/calc cần đo đúng trước khi tối ưu, không suy ra từ riêng
  `dist`.
- **pg-boss clock skew:** log từng cảnh báo lệch đồng hồ khoảng 433 giây trong
  môi trường chạy, dù export vẫn hoàn tất. `pnpm demo:preflight` hiện đo
  `clock_timestamp()` của PostgreSQL so với `date` của host và fail ở ngưỡng
  60 giây; phép đo developer hiện tại lệch khoảng **0,03 giây**. Đây là finding
  môi trường Docker/host, chưa đổi scheduler, queue hay state machine; xem
  quy trình đồng bộ ở mục **Preflight**.
- **PDF provenance:** approver và snapshot hiện vẫn là UUID thô. Không đổi
  contract metadata/API trong UAT này.
- **O26:** chưa quyết định parent có được ép một hồ sơ đã phê duyệt sang phiên
  bản mẫu mới hay không. Không dùng thao tác đó trong UAT này.
- Các open question nghiệp vụ khác chưa được đường demo này kiểm chứng gồm
  hệ số hợp nhất O23, dòng hợp nhất trùng O24, nguồn số dư ngày O25, cách chia
  `AVG` O28, và ký số/O12. Chúng không được giả định là đã giải quyết chỉ vì
  export hoặc approval chạy được.

## 5. Acceptance ngày 2026-08-11 và ma trận phạm vi authoritative

Kết luận có phạm vi: **GO cho demo hẹp một hồ sơ dòng tiền của đơn vị**;
**NO-GO cho full 12-capability story**. Trust-closure đã gỡ blocker watermark
của refresh hợp nhất; parent chưa submit/approve. Provenance B11 hiện đã khớp
với component được chọn, còn generic formula-precedent provenance vẫn thiếu
dependency metadata. Không dùng kết quả GO của Unit A để tuyên bố hệ thống đã
hoàn tất tất cả workflow doanh nghiệp.

Ma trận dưới đây là taxonomy authoritative của phạm vi nghiệp vụ, không phải danh
sách thao tác trên trình duyệt.

| # | Capability authoritative | Trạng thái | Evidence / khoảng trống |
|---:|---|---|---|
| 1 | Thiết kế biểu mẫu / validation | PARTIAL | Designer, bands và publish validation đã có; parity đầy đủ cho authoring chưa được chứng minh |
| 2 | Issue 3 pilot / SLA | PARTIAL | Issue, due date, board và overdue có; email notification chưa có |
| 3 | Auto-fill mọi nguồn | PARTIAL | Mới có opening balance và carry-forward; chưa phủ mọi nguồn theo contract |
| 4 | Live calculation + min-cash alert | PARTIAL | Thu/chi, adjustment và closing tính live; chưa có cảnh báo min-cash |
| 5 | Contract forecast attributes | MISSING | Chưa có các thuộc tính forecast theo contract |
| 6 | Narratives / warnings | PARTIAL | Adjustment bắt buộc reason; narrative đầy đủ và cảnh báo nghiệp vụ chưa có |
| 7 | Submit validation / server recalc / snapshot | PASS | Submit, server recalculation và approval của Unit A/B/C thành công; dữ liệu được đọc theo snapshot |
| 8 | Review / return / resubmit version 2 | PARTIAL | Return loop có, nhưng resubmit vẫn cùng version; thay đổi state/version là Ask First |
| 9 | Unit approval + digital signature | PARTIAL | Approval có; chưa có ký số thật |
| 10 | Parent SLA board + overdue / reminder | PARTIAL | Board, due date và overdue có; reminder notification chưa có |
| 11 | Consolidate 3 units + parent approve / freeze | PARTIAL | Refresh pin A/B/C v1, missing none; B15 `2.710.000.000` khớp `1.000b + 910m + 800m`; B16 là em dash vì seed không có fact kỳ trước; parent chưa submit/approve do O30 |
| 12 | Excel/PDF + writeback + cell history | PARTIAL | XLSX/PDF, history và structured provenance UI có; B11 provenance hiện đúng component/value/reason; chưa writeback Data Platform, generic formula-precedent thiếu dependency metadata, approver/snapshot PDF còn UUID thô |

### 5.1. Execution evidence: browser click path đã chạy

Bảng này ghi lại đường click đã kiểm chứng riêng; không dùng nó để định nghĩa
12 capability authoritative ở trên.

| # | Bước nhìn thấy | Trạng thái | Witness acceptance |
|---:|---|---|---|
| 1 | Khởi động sạch, reset và issue kỳ `2026-03` | PASS | DB có 5 hồ sơ được issue |
| 2 | Đăng nhập Keycloak và xác lập quyền | PASS | Bearer thật; A/B/C/parent có phạm vi đúng |
| 3 | Mở đúng kỳ và đúng hồ sơ đơn vị | PASS | Hàng Unit A: `Đơn vị A · UNIT_A`, `Tháng 03/2026`, `Hồ sơ đơn vị` |
| 4 | Đọc opening/carry và nhận biết ô khóa | PASS | B9/B10 Unit A đều `4.222.000.000`; reconciliation bằng `0` |
| 5 | Nhập thu, chi và adjustment có reason | PASS | A: `100m / 1.000m / 250m`; B: `200m / 900m / 150m`; C: `50m / 800m / 120m` |
| 6 | Quan sát server-relevant cash-flow arithmetic | PASS | B18: A `5.072b`, B `5.283b`, C `5.174b` |
| 7 | Lưu explicit và kiểm tra dữ liệu còn sau reload | PASS | Unit A giữ input/reason; sau reload vẫn ở danh sách với `Đơn vị A · UNIT_A`, không nhập lại mật khẩu |
| 8 | Gửi hồ sơ | PASS | `Bản nháp → Đã nộp` |
| 9 | Nhận xử lý và review | PASS | `Đã nộp → Đang xử lý` |
| 10 | Phê duyệt và chuyển chỉ xem | PASS | Unit A: `Đang xử lý → Đã phê duyệt` |
| 11 | Xuất bằng chứng và mở provenance | PASS | XLSX/PDF tạo thành công; PDF một trang A4 ngang, nhãn tiếng Việt và em dash cho figure rỗng; provenance B18 PASS |
| 12 | Parent refresh và đọc số liệu hợp nhất | PARTIAL | Pin A/B/C v1, missing none; B15 `2.710b` đúng ba fact; B16 em dash vì seed thiếu fact kỳ trước; parent chưa submit/approve |

### Bằng chứng từng đơn vị và phạm vi quyền

| Tài khoản | B11 adjustment | B12 receipts | B17 payments | B18 closing |
|---|---:|---:|---:|---:|
| `unit-a-demo` | `100.000.000` | `1.000.000.000` | `250.000.000` | `5.072.000.000` |
| `unit-b-demo` | `200.000.000` | `900.000.000` | `150.000.000` | `5.283.000.000` |
| `unit-c-demo` | `50.000.000` | `800.000.000` | `120.000.000` | `5.174.000.000` |

Các lượt Unit A/B/C đều đi tới **`APPROVED`**. Số hồ sơ nhìn thấy theo quyền là
**A: 2, B: 2, C: 3, parent: 10**. `parent-demo` phân biệt được hai hồ sơ
tháng 03 của PARENT bằng **`Hồ sơ đơn vị`** và **`Hồ sơ hợp nhất`**; parent có
quyền đọc rộng nhưng không được thao tác trên hồ sơ đơn vị khác.

Vì vậy quyết định hiện tại là **GO có điều kiện cho narrow cash-flow unit
demo**, **NO-GO cho full 12-capability enterprise story**; consolidation đã
qua blocker refresh/pin nhưng vẫn **PARTIAL**, chưa có parent submit/approve.

## 6. Biên bản thực thi

Đây là execution record của lượt acceptance CTO cung cấp ngày **2026-08-11**;
bảng bổ sung bên dưới ghi riêng developer smoke mới chạy trên candidate này.
Nếu chạy lại với commit hoặc môi trường khác, tạo một dòng mới và ghi nguyên
văn witness nhìn thấy được.

| Phần | Ngày | Commit | Browser/OS | PASS/FAIL | Witness thực tế |
|---|---|---|---|---|---|
| Khởi động sạch | 2026-08-11 | `d593c84` | Browser UAT CTO | PASS | Node `v22.18.0`; OIDC Keycloak hoạt động; kỳ `2026-03` có 5 hồ sơ |
| Phạm vi đọc và quyền | 2026-08-11 | `d593c84` | Browser UAT CTO | PASS | A/B/C/parent lần lượt thấy `2/2/3/10`; parent tách UNIT/CONSOLIDATED |
| Click path và approval | 2026-08-11 | `d593c84` | Browser UAT CTO | PASS | Unit A B18 `5.072.000.000`; chuỗi `DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED` |
| Unit B return/resubmit | 2026-08-11 | `d593c84` | Browser UAT CTO | PASS | Comment hiện banner/history; `900m → 910m`, B18 `5.283b → 5.293b`, version `1` |
| Unit C approval | 2026-08-11 | `d593c84` | Browser UAT CTO | PASS | B18 `5.174.000.000` |
| Parent board | 2026-08-11 | `d593c84` | Browser UAT CTO | PASS | `3 APPROVED`, `2 DRAFT`, overdue `2`; terminal không tô overdue, bước tiếp theo trung tính |
| Export XLSX/PDF | 2026-08-11 | `d593c84` | Browser UAT CTO | PASS | XLSX tạo; PDF bearer thật, `DONE`, error null, một trang A4 ngang, nhãn Việt và em dash |
| Provenance và consolidation | 2026-08-11 | `d593c84` | Browser UAT CTO | PARTIAL | B18 provenance PASS; B11 hiện đúng `100m` theo developer smoke; pin A/B/C v1, B15 `2.710b`, B16 em dash do seed thiếu fact; chưa submit/approve parent |
| SSO sau reload và đổi tài khoản | 2026-08-11 | `feature/provenance-and-session` | Chrome, Node `v22.18.0` containers | PASS | Unit A reload quay lại danh sách không nhập mật khẩu; RP logout hiện trang Keycloak `Logging out`/`Logout`; sau xác nhận, `unit-b-demo` hiển thị `Đơn vị B · UNIT_B` |

### 6.1. Nghiệm thu cuối trên candidate

Lượt này dùng đúng `pnpm -F web dev` không có issuer override, API chạy
`NODE_ENV=production`, bearer Keycloak thật, và browser tích hợp ở cả
**1200×800** và **1440×900**.

| Hạng mục | PASS/FAIL/BLOCKED | Witness thực tế |
|---|---|---|
| Default startup + login | PASS | `http://localhost:8080/config.json` trả issuer canonical; `unit-a-demo` login thành công; API log chọn `keycloak-jwks` |
| Unit A nhập và approve | PASS | B11 `100.000.000`, B12 `1.000.000.000`, B17 `250.000.000`, B18 grid `5.072.000.000`; chuỗi tới `Đã phê duyệt` |
| Unit B/C nhập và approve | PASS | Unit B B12 `910.000.000`, B18 `5.293.000.000`; Unit C B12 `800.000.000`, B18 `5.174.000.000`; cả hai tới `Đã phê duyệt` |
| B11 provenance | PASS | Chọn B11 thấy `Tổng ô: 100000000.000000000 VND`, `legacy-coefficient`, reason đúng; không còn 4.322b |
| Parent period picker | BLOCKED | Parent list có hồ sơ `2026-01`/`2026-02`, nhưng combobox `Kỳ` có đúng option `Tháng 03/2026`; option thiếu nên chưa có click/select witness cho 01/02 |
| Univer 1200×800 | BLOCKED | Mỗi mount ghi 3 lần exact warning; save/rerender tiếp tục ghi nhóm warning; không claim console sạch |
| Univer 1440×900 | BLOCKED | Mỗi mount ghi 3 lần exact warning; nguồn là `chunk-Q4ANTG56.js` của vendor, không có fix an toàn trong scope |
| Consolidated B15/B16 | PARTIAL | Rerun sạch đã pin A/B/C v1, missing none; B15 `2.710.000.000` và panel tách đúng ba hàng `800m`, `910m`, `1.000m` ở cả hai viewport; B16 `Tổng ô: —` vì không có fact kỳ trước; chưa parent submit/approve do O30 |

Lượt nghiệm thu cuối không ghi nhận **favicon 404**. Browser smoke ở cả
**1200×800** và **1440×900** vẫn ghi chính xác 3 warning Univer nói trên ở mỗi
lần mount; save/rerender tạo thêm đúng các nhóm warning tương tự. Canvas form có
width dương, nhưng `#univer-doc-main-canvas` của editor tài liệu vendor có
`clientWidth=0`; source trỏ vào `@univerjs/docs-ui` layout `_lineOperator`, không
phải sizing API của TIDE. Mitigation zero-width đã thử nhưng được revert vì
không loại bỏ warning thực tế. P1-2 vì vậy vẫn **BLOCKED/report-only** và
candidate không có fix/fixture grid nào cho mục này.

Nếu witness trên màn hình khác tài liệu ở một lượt sau, ghi nguyên văn label, số,
HTTP status hoặc filename vào execution record trước khi quyết định sửa tài liệu.
