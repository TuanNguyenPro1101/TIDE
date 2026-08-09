# UAT — demo hồ sơ dòng tiền

Tài liệu này dành cho Brian chạy một mình trên máy local. Mỗi bước đều có
nhãn hoặc con số nhìn thấy để phân biệt đúng và sai. Đây là kịch bản UAT, không
phải báo cáo rằng UAT đã được chạy; người thực hiện phải ghi lại kết quả thật.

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
VITE_KEYCLOAK_ISSUER_URL=http://keycloak.localhost:8081/realms/tide VITE_KEYCLOAK_CLIENT_ID=tide-web VITE_API_PROXY_TARGET=http://127.0.0.1:3000 pnpm -F web dev
```

Kết quả đúng: Vite giữ process foreground và công bố `Local: http://localhost:8080/`.

```bash
curl -fsS http://localhost:8080/config.json
```

Kết quả đúng: JSON trả về có `apiBaseUrl` là `/api`, `clientId` là `tide-web`,
và `issuerUrl` chính xác là
`http://keycloak.localhost:8081/realms/tide`.

> **Không thay issuer bằng `http://localhost:8081`.** Cấu hình đó có thể mở tới
> màn Keycloak nhưng form đăng nhập đổi host và kết thúc bằng
> `Restart login cookie not found`. Cũng không dùng port `5173`: realm demo chỉ
> cho phép redirect origin `http://localhost:8080`.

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
    **`Đã lưu nội dung hồ sơ.`**. Đây là kết quả của nút lưu tường minh; chỉ
    báo batch ở bước trước là tín hiệu autosave, không phải toast của nút này.
    Sau toast, tải lại trang. Phiên hiện tại có thể đưa trình duyệt về màn
    **`Đăng nhập TIDE`**; đó là hành vi đã biết, không phải mất dữ liệu. Đăng
    nhập lại bằng **`unit-a-demo` / `tide-demo-password`**, mở lại đúng hàng có
    **`Đơn vị A · UNIT_A`**, **`Kỳ · Tháng 03/2026`**, **`Hồ sơ đơn vị`**, **`Bản nháp`**,
    rồi xác nhận B11, B12,
    B17 vẫn giữ đúng các giá trị đã nhập và B18 vẫn là
    **`5.072.000.000`**. Nếu refresh làm mất số liệu, dừng UAT.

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

## 4. Các điểm còn gồ ghề đã biết

Đây là các debt/open question đã ghi trong `MEMORY.md`, không phải lý do để tự
ý đổi phạm vi UAT:

- **Issuer/redirect:** dùng `keycloak.localhost:8081` và SPA port `8080`. Đây
  là rough edge vận hành local rõ nhất; `localhost:8081` gây
  `Restart login cookie not found`, còn port `5173` bị realm từ chối
  `redirect_uri`.
- **O30 — adjustment rỗng:** chưa có quyết định nghiệp vụ cho trường hợp kỳ
  không có điều chỉnh. Không thử “để trống = 0”, không ghi đè hay xoá fact để
  làm approval chạy.
- **Đăng nhập sau reload:** tải lại trang sau khi login có thể đưa về màn
  **`Đăng nhập TIDE`** và yêu cầu nhập lại mật khẩu. UAT phải đăng nhập lại,
  không coi đây là mất hồ sơ; issuer vẫn phải là
  `http://keycloak.localhost:8081/realms/tide`.
- **Bảng theo dõi kỳ (E(b)):** period picker hiện chỉ liệt kê các kỳ đã được
  tạo qua `POST /issuances`; các hồ sơ seed của tháng 01 và 02 không tự xuất
  hiện ở đó. `demo:reset` chủ động issue `2026-03`, nên kỳ này phải xuất hiện.
- **Hiệu năng SPA:** bundle chính khoảng `1,537 kB gzip` theo ghi nhận hiện
  tại; số cold-load/calc cần đo đúng trước khi tối ưu, không suy ra từ riêng
  `dist`.
- **O26:** chưa quyết định parent có được ép một hồ sơ đã phê duyệt sang phiên
  bản mẫu mới hay không. Không dùng thao tác đó trong UAT này.
- Các open question nghiệp vụ khác chưa được đường demo này kiểm chứng gồm
  hệ số hợp nhất O23, dòng hợp nhất trùng O24, nguồn số dư ngày O25, cách chia
  `AVG` O28, và ký số/O12. Chúng không được giả định là đã giải quyết chỉ vì
  export hoặc approval chạy được.

## 5. Biên bản thực thi

Phần này để Brian/CTO ghi kết quả của lượt chạy sau batch polish. Không điền
PASS nếu chỉ đọc code hoặc chạy unit test; mỗi witness phải nhìn thấy trong
trình duyệt hoặc terminal của đúng lượt chạy.

| Phần | Ngày giờ | Commit | Browser/OS | PASS/FAIL | Witness thực tế |
|---|---|---|---|---|---|
| Khởi động sạch | ____ | `________` | __________________ | CHƯA CHẠY | Node `v22.18.0`; install exit ____; OIDC HTTP ____; issuer đúng/sai: ____ |
| Phạm vi đọc và quyền | ____ | `________` | __________________ | CHƯA CHẠY | A/B/C thấy đúng hàng riêng; parent thấy UNIT và CONSOLIDATED của PARENT: ____ |
| Click path và approval | ____ | `________` | __________________ | CHƯA CHẠY | `Đơn vị A · UNIT_A`, `Kỳ · Tháng 03/2026`, B18 `5.072.000.000`, B19 `0`: ____ |
| Export XLSX/PDF | ____ | `________` | __________________ | CHƯA CHẠY | Toast `Đã tạo tệp.`; filename `.xlsx` / `.pdf`; mở được: ____ |
| Provenance và reset | ____ | `________` | __________________ | CHƯA CHẠY | B18 `Tổng ô: 5072000000.000000000 VND`; reset lần hai giữ `issued: 5`: ____ |

Nếu witness trên màn hình khác tài liệu, ghi nguyên văn label, số, HTTP status
hoặc filename vào cột cuối trước khi quyết định sửa tài liệu.
