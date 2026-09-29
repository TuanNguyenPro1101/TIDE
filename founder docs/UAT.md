# UAT — biểu mẫu dự báo dòng tiền sáu tháng

Tài liệu này dành cho Brian chạy một mình trên máy local. Mỗi bước có nhãn,
địa chỉ ô, trạng thái, số tiền hoặc phần mở rộng tệp để phân biệt đúng và sai.
Phạm vi của lượt này là form demo sáu tháng; các điểm chưa có bằng chứng được
ghi rõ, không suy diễn thành PASS.

**Hai điều một người đọc mới phải biết trước, ghi lại sau lượt walk 2026-08-31:**

- **Tài liệu này là bản ghi đánh số 63 bước; `PLAN-PoC-Pilot.md` §A2 là kịch bản
  10 mục người sáng lập diễn.** Hai thứ có phạm vi khác nhau và **không** mô tả
  cùng một thứ tự. Dùng UAT để ghi nhận từng bước, dùng A2 làm mạch câu chuyện.
- **Mọi con số trong các khối `witness` là bản ghi của một lượt đã chạy, không
  phải giá trị kỳ vọng của lượt anh đang chạy.** Các giá trị liên kết phụ thuộc
  vào con số anh gõ ở bước 8, nên chúng **sẽ khác**. So sánh *quan hệ* — B4 khớp
  closing balance vừa duyệt, B6 khớp funding need — chứ đừng so chuỗi số.

**F58 browser walk — 2026-09-03, worktree riêng.** `unit-a-preparer-demo` đăng
nhập được, thẻ hồ sơ hiện **`Người lập đơn vị`**, thấy đúng năm hồ sơ của
`UNIT_A`, sửa B7, lưu và gửi duyệt; sau khi gửi không còn thao tác xử lý. Đổi
sang `unit-a-demo`, người duyệt nhận xử lý và phê duyệt với nhận xét để trống;
khối **`Bản ghi phê duyệt`** hiện `Trần Thị Bình`, phiên bản `1`, cùng snapshot.
Sau đó `parent-demo` mở **`Tạo bản sửa mới`** với lý do bắt buộc; phiên bản `2`
hiện **`Bản nháp`** và vẫn thuộc `UNIT_A`. Người lập sửa B7 khác, gửi duyệt;
người duyệt nhận xử lý và phê duyệt phiên bản `2`. Các trạng thái và thao tác
được kiểm bằng DOM và ảnh chụp live trên `http://localhost:8080/`.

## 1. Khởi động sạch

Mở terminal tại thư mục gốc checkout TIDE. Đường chạy này dùng Compose và
không cần Node hoặc pnpm trên host; API image mang runtime đã pin.

```bash
./tools/demo-up.sh
```

Kết quả đúng: exit code `0`, các dòng `PASS` của preflight, và block cuối có
đúng các dòng chính sau:

```text
TIDE DEMO READY
URL: http://localhost:8080/
Login parent-demo: tide-demo-password
Login unit-a-demo: tide-demo-password
Login unit-b-demo: tide-demo-password
Login unit-c-demo: tide-demo-password
Login unit-a-preparer-demo: tide-demo-password
Login unit-b-preparer-demo: tide-demo-password
Login unit-c-preparer-demo: tide-demo-password
Periods: 2026-03, 2026-09
```

Script phải tự chờ PostgreSQL, Keycloak, MinIO, API và web readiness; chạy
reset, migrate, seed, publish, opening-balance load và issue theo các public
path hiện có. Nó không được chỉ đợi container ở trạng thái `Up`, không in
access token, và không dùng database ngoài local. Nếu một bước fail, giữ lại
message FAIL và chạy đúng lệnh sửa mà script nêu ra.

Issuer đúng là
`http://keycloak.localhost:8081/realms/tide`. Không thay bằng
`http://localhost:8081` — login có thể mở nhưng kết thúc bằng `Restart login
cookie not found`. Origin web là `http://localhost:8080/`, không dùng port
Vite mặc định `5173`.

Đường developer vẫn có thể chạy riêng:

```bash
pnpm demo:reset
```

Kết quả đúng: exit code `0`, marker `demo_reset_complete`, hai period
`2026-03` và kỳ demo kế tiếp (trong lần đo ngày 18/08/2026 là `2026-09`),
`issued: 20`: mỗi mẫu biểu `CASHFLOW_DEMO` và
`DEBT_PLAN` có bốn `UNIT` và một `CONSOLIDATED` trong mỗi kỳ, mọi state là
`DRAFT`. Contract phải được tạo từ bốn response issuance thật; không thay bằng
một phép đếm thủ công. Kỳ demo kế tiếp nhận hạn xử lý từ 48 giờ làm việc; sau
BRIEF-CAL1 (hạn SLA đọc giờ hành chính theo giờ Việt Nam, không còn nhãn UTC
sai), suy ra cho kỳ tháng 09/2026 là `10/09/2026 11:00` giờ Hà Nội
(`2026-09-10T04:00:00.000Z`) — 01 và 02/09 là ngày lễ, 03/04/07/08/09 cho đủ
45 giờ, 3 giờ còn lại rơi vào 10/09. Đây là suy luận sau vòng này, không phải
số đo ngày 18/08/2026. Nó chỉ là kỳ chưa quá hạn trước thời điểm đó. Khi ngày
hiện tại vượt quá hạn của kỳ kế tiếp, preflight phải từ chối và yêu cầu mở
rộng `working_calendar` bằng ngày 2027 thực tế.
Lệnh này chỉ dùng với database demo local và tự dừng API tạm thời trước khi
thoát.

Sau khi hoàn tất một lượt, dừng stack của chính checkout bằng:

```bash
./tools/demo-down.sh
```

Kết quả đúng: exit code `0` và dòng `TIDE demo-down`; chỉ Compose project cùng
named volumes của checkout này bị dừng/xoá. Không chạy lệnh này trong checkout
chính đang giữ database của người khác.

## 2. Đường click nhìn thấy được

Mọi con số dưới đây được suy ra từ seed thật của Unit A và đã kiểm lại trên
stack sạch ngày 2026-08-15. Nếu màn hình cho số khác, đó là finding — không
làm tròn cho khớp.

Ba số gốc của Unit A, kỳ `2026-03`:

| Nguồn | Giá trị |
|---|---|
| Số dư cuối kỳ `2026-02` → B4 | `4.222.000.000` |
| `Trả nợ gốc vay` offset 0 → B21 | `111.001.010` |
| `Định mức tồn quỹ tối thiểu` offset 0 → B28 | `5.000.001.013` |

### 2.1 Đăng nhập và chọn hồ sơ

1. Mở `http://localhost:8080/`. Nhìn thấy **logo TIDE đầy đủ** (hình khối +
   chữ `TIDE`) ở đầu thẻ đăng nhập — **không phải** biểu tượng ảnh vỡ, và
   **không phải** ô vuông xanh chữ `T` của bản cũ. Bên dưới là tiêu đề
   **`Đăng nhập TIDE`** và nút **`Đăng nhập`**, rồi bấm nút.
   *Vì sao bước này có witness riêng:* nginx trả `index.html` kèm **200** cho
   một tệp tĩnh không tồn tại, nên một logo chưa lọt vào image hiện ra là ảnh
   vỡ chứ không phải lỗi 404 — không mã trạng thái nào tố cáo nó.
2. Trên Keycloak nhập username **`unit-a-preparer-demo`**, password
   **`tide-demo-password`**. Sau khi quay về SPA, witness đúng là có thanh
   **`Hồ sơ`** và tiêu đề **`Danh sách hồ sơ`**; nếu vẫn ở trang login thì dừng.
3. Chọn hàng có đủ các witness **`Đơn vị A · UNIT_A`**, mẫu biểu
   **`Dòng tiền Demo · CASHFLOW_DEMO`**, **`Kỳ · Tháng 03/2026`**, loại
   **`Hồ sơ đơn vị`**, trạng thái **`Bản nháp`**, hạn **`09/03/2026`**.
4. Bấm **`Xem chi tiết`**. Ở `poc-demo-1`, trang đúng dùng tiêu đề chính là
   **`Đơn vị A`** (không có heading riêng tên `Chi tiết hồ sơ`), kèm tên mẫu
   **`Dòng tiền Demo`**, kỳ **`Kỳ · Tháng 03/2026`**, loại **`Hồ sơ đơn vị`** và
   badge **`Bản nháp`**.

Với `unit-a-preparer-demo`, thanh điều hướng có **`Tổng quan`**, **`Hồ sơ`** và
**`Báo cáo`**; **`Mẫu biểu`** và **`Quản trị`** chỉ hiện với
`parent-demo`. Cả hai vai trò đều không có `Đơn vị`. Mục `Đơn vị` đã bị gỡ vì
nó không dẫn đi đâu; nếu thấy nó quay lại thì là regression. `Quản trị` phải là
mục bấm được khi đăng nhập bằng parent, không phải nút xám bị vô hiệu.

Thẻ hồ sơ của `unit-a-preparer-demo` phải hiện **`Người lập đơn vị`**. Người
lập và người duyệt cùng thấy đúng phạm vi của Đơn vị A, nhưng người lập chỉ
được sửa, gửi duyệt và hủy bản nháp; người duyệt mới được nhận xử lý, trả lại
hoặc phê duyệt. Không đổi vai trò của `unit-a-demo`: đó vẫn là tài khoản người
duyệt dùng cho các bước phê duyệt hiện có.

Mỗi màn chỉ có **một** tiêu đề chính, không có dòng chữ hoa nhỏ phía trên và
không có câu mô tả lặp lại chính tiêu đề đó. Nếu một màn nào mở đầu bằng khối
ba dòng kiểu cũ thì đó là regression của vòng UX1.

### 2.2 Nhận diện form sáu tháng

5. Mở tab **`Nội dung hồ sơ`**, sheet **`Dòng tiền`**. Phải có cột A là nhãn
   và sáu cột dữ liệu **B, C, D, E, F, G**. Ở viewport 1280×720, B–E là
   phần nhìn thấy ban đầu; dùng thanh cuộn ngang của lưới để kiểm tra F–G,
   không coi việc hai cột cuối nằm ngoài viewport là mất cột. Hàng 2 ghi
   **`Chỉ tiêu`** và
   **tháng lịch thật của kỳ hồ sơ**: **`Tháng 03/2026`**, `Tháng 04/2026`,
   `Tháng 05/2026`, `Tháng 06/2026`, `Tháng 07/2026`, **`Tháng 08/2026`**.

   Nhãn tương đối kiểu `Tháng 1`…`Tháng 6` là **regression**. Mẫu biểu không
   được giữ nhãn kỳ của riêng nó — nhãn được bộ kết xuất suy ra từ kỳ hồ sơ và
   độ lệch của binding, cùng lý do đơn vị tiền tệ không nằm trong mẫu biểu.
6. Kiểm tra các hàng bằng cả nhãn và địa chỉ:

   | Ô / hàng | Nhãn | Hành vi đúng |
   |---|---|---|
   | B4; C4:G4 | `SỐ DƯ TIỀN ĐẦU KỲ` | B4 đọc closing kỳ trước; C4=`B26`, D4=`C26` … G4=`F26` |
   | B7 | `Thu từ khách hàng` | nhập được, INPUT |
   | B8:B11 | bốn khoản chi hoạt động | nhập được, số dương, trừ khỏi subtotal |
   | B12 | `Dòng tiền hoạt động kinh doanh` | công thức `B7-SUM(B8:B11)` |
   | B15:B16 | đầu tư | nhập được, B17=`B15-B16` |
   | B20 | `Rút vốn vay` | nhập được |
   | B21 | `Trả nợ gốc vay` | có số seed, bị khóa |
   | B23 | `Dòng tiền hoạt động tài chính` | công thức `B20-B21` |
   | B25 | `DÒNG TIỀN THUẦN TRONG KỲ` | công thức `B12+B17+B23` |
   | B26 | `SỐ DƯ TIỀN CUỐI KỲ` | công thức `B4+B25` |
   | B28 | `Định mức tồn quỹ tối thiểu` | có số seed, bị khóa |
   | B29 | `Nhu cầu vốn bổ sung` | `IF(B26<B28,B28-B26,0)` |
   | B31 | `Số dư đầu kỳ · đối chiếu số liệu nguồn` | opening statement, chỉ đọc |
   | B32 | `Số dư đầu kỳ · điều chỉnh` | adjustment, **được phép để trống** |
   | B33 | `Chênh lệch số dư đầu kỳ` | `IF(B31="","",B31-B4)` |
   | B35:B36 | dòng thu của đơn vị con | CHILDREN, chỉ đọc |

   B4 là binding non-owning `CASH_CLOSING`, offset `-1`, không có component.
   Không biến B4 thành owner và không sửa B35/B36: đó là các điểm chứng minh
   carry-forward và consolidation.

   **Định dạng tiền phải đồng nhất trên toàn lưới.** Mọi ô tiền hiện dạng
   `4.222.000.000` — **không ô nào có tiền tố `VND`**. Tiền tệ được gắn khi
   xuất file, không nằm trong biểu mẫu (D24). Một dòng hiện khác các dòng còn
   lại là finding.

### 2.3 Cảnh báo dưới định mức, ngay khi mở

7. **Chưa gõ gì cả**, biểu mẫu đã phải cho:

   ```text
   B23 = -111.001.010     (0 − 111.001.010)
   B25 = -111.001.010
   B26 =  4.110.998.990   (4.222.000.000 − 111.001.010)
   B29 =    889.002.023   (5.000.001.013 − 4.110.998.990)
   ```

   Và trên đầu lưới phải có dải cảnh báo:

   > **`Dự báo thấp hơn định mức tại Tháng 03/2026 · Tháng 04/2026 ·
   > Tháng 05/2026 · Tháng 06/2026 · Tháng 07/2026 · Tháng 08/2026. Hãy kiểm
   > tra số liệu trước khi gửi duyệt.`**

   Sáu tháng, không phải một. Demo được dựng để thiếu hụt — đó là kịch bản.

   Dải này phải **nhìn thấy được ngay**: nền và viền trái màu cảnh báo, kèm một
   icon tam giác bên trái chữ. Một dòng chữ trần không có nền là regression.
   Tên tháng ở đây phải trùng tên cột ở bước 5 — nếu dải ghi `Tháng 1` còn cột
   ghi `Tháng 03/2026` thì màn hình đang tự mâu thuẫn.

### 2.4 Nhập số và quan sát phép tính

8. Bấm đúp ô nhập; chọn một lần không phải là nhập. Gõ **chữ số thô**, không
   gõ dấu chấm phân cách. Nhập **B7 `1000000000`**.

   Lưới phải hiển thị `1.000.000.000` theo locale vi. Một giá trị không hiểu
   được phải bị từ chối kèm tên ô, không biến thành text hay số đoán mò.

9. Ngay sau khi nhấn Enter, **không lưu, không tải lại trang**, quan sát:

   ```text
   B12 =  1.000.000.000
   B25 =    888.998.990
   B26 =  5.110.998.990   → đã vượt định mức 5.000.001.013
   B29 =              0
   C26 =  4.998.997.977   → vẫn thấp hơn định mức tháng 2 là 5.002.001.016
   ```

   **Dải cảnh báo phải đổi từ sáu tháng xuống năm**, bắt đầu từ `Tháng 2`. Đây
   là witness quan trọng nhất của phần này: nó chứng minh cảnh báo tính theo
   từng tháng chứ không phải một cờ bật/tắt, và nó cập nhật sống theo engine
   chứ không đợi lưu.

10. Nhập **B7 `2000000000`**. Dải cảnh báo phải **biến mất hoàn toàn** — chuỗi
    số dư của cả sáu tháng đều vượt định mức. Xoá B7 về rỗng thì dải phải quay
    lại đủ sáu tháng.

11. Đưa B7 về **`1000000000`** để làm tiếp. Bấm **`Lưu bản nháp`**; toast đúng
    là **`Đã lưu nội dung hồ sơ.`** — *không* phải `Đã cập nhật trạng thái hồ
    sơ.`, đó là toast của đổi trạng thái và nó xuất hiện ở bước 15 trở đi.
    Tải lại trang, mở lại đúng hàng: **B7 phải đọc `1.000.000.000` và B26 phải
    đọc `5.110.998.990`**.

    Ảnh chụp cho bước này phải nhìn thấy hai số đó. Một ảnh có B7 trống và dải
    cảnh báo đủ sáu tháng là ảnh của bước 7, không phải của bước này — nó không
    phân biệt được "đã giữ số" với "đã mất số".

12. Sửa B7 rồi quan sát **C4**. C4 phải đổi theo B26, và C26 phải dùng opening
    mới. Đây là chain trong chính workbook — kiểm bằng delta, không phải bằng
    “có thay đổi”.

13. **B32 để trống là hợp lệ** — nghĩa là *kỳ này không có điều chỉnh*, và duyệt
    vẫn chạy. Nếu muốn thử đường có điều chỉnh: nhập B32 một số, mở
    **`Mở cột lý do`**, và ở dòng **`Ô Dòng tiền!B32`** nhập lý do. Đổi số mà
    bỏ trống lý do thì phải bị chặn. Lưu ý: ô trống **không** rút lại điều chỉnh
    đã duyệt kỳ trước — muốn rút phải gõ `0` kèm lý do.

### 2.5 Gửi duyệt — và giải trình bắt buộc

14. Bấm **`Gửi duyệt`** trong khi dải cảnh báo còn hiện. Hệ thống phải **từ
    chối** và mở ô nhận xét, nêu đúng các tháng dưới định mức. Nộp với ô trống
    phải tiếp tục bị từ chối. Ở lượt `poc-demo-1`, nút **`Xác nhận`** chặn
    ngay trên client với câu `Vui lòng nhập nhận xét giải trình trước khi gửi
    duyệt.`; vì vậy lượt browser này không tự nó chứng minh được mã lỗi server
    `MIN_CASH_COMMENT_REQUIRED`. Mã lỗi đó vẫn là bằng chứng API/fixture,
    không ghi nhận như một mã đã nhìn thấy trên màn hình trong bước này.

    Đây là chốt chặn thật, không phải chỉ là một nút bị mờ: luật chạy trên số
    **server tự tính lại**, không phải số trình duyệt gửi lên.

15. Nhập một câu giải trình, ví dụ:
    **`Thiếu hụt do tiến độ thu hồi công nợ chậm; đã trình phương án vay ngắn hạn.`**
    Bấm xác nhận. Badge đúng: **`Bản nháp → Đã nộp`**.
16. Đăng xuất rồi đăng nhập **`unit-a-demo`** — tài khoản người duyệt của cùng
    Đơn vị A — và mở lại hồ sơ vừa gửi. Bấm **`Nhận xử lý`**. Badge đúng:
    **`Đang xử lý`**.
17. Với **`parent-demo`** trên `poc-demo-1`, sau `Nhận xử lý` action rail chỉ
    có **`Trả lại`**; không có **`Phê duyệt`** cho hồ sơ đơn vị của Đơn vị A.
    Đây là blocker của kịch bản parent-approves, không được đánh PASS bằng cách
    suy luận. Với hồ sơ này, `unit-a-demo` có nút **`Phê duyệt`**, và một hộp thoại
    **`Phê duyệt hồ sơ`** mở ra với ô **`Nhận xét phê duyệt`** đánh dấu
    **`Không bắt buộc`**. Đó là owner-approval witness, không phải parent
    approval.

    Trên nhánh **owner-approval**, kiểm **cả hai chiều**, vì chiều thứ hai mới
    là yêu cầu:
    - bấm **`Xác nhận`** khi ô **để trống** → hồ sơ vẫn được duyệt, và bản ghi
      phê duyệt không có dòng nhận xét;
    - làm lại trên một hồ sơ khác có gõ nhận xét → câu đó phải xuất hiện trong
      `Lịch sử xử lý`.

    Nếu ô trống bị chặn thì đó là finding: nhận xét ở đây là tuỳ chọn, khác với
    giải trình dưới định mức ở bước 14 vốn bắt buộc.

    Với owner-approval, badge đúng là **`Đã phê duyệt`**; cả **bốn** bước trong
    thanh trạng thái hiện dấu hoàn thành, và biểu mẫu chuyển chỉ đọc. Nhánh
    parent-approval được đánh `NOT CAPTURED` trong execution record vì không có
    nút tương ứng.
18. Mở tab **`Lịch sử xử lý`**. Câu giải trình ở bước 15 phải hiện ở đúng dòng
    `Đã nộp`.

### 2.6 Bản ghi phê duyệt

19. Trên trang chi tiết của hồ sơ vừa duyệt bằng owner-approval, phải có khối **`Bản ghi phê
    duyệt`** với:

    | Nhãn | Giá trị đúng |
    |---|---|
    | `Người phê duyệt` | **`Trần Thị Bình`** — tên người, không phải UUID |
    | `Quyết định` | `Đã phê duyệt` |
    | `Thời điểm phê duyệt` | thời điểm vừa bấm |
    | `Phiên bản đã phê duyệt` | `1` |
    | `Ảnh chụp đã ghim` | một mã snapshot |

    Kèm câu **`Dữ liệu đã phê duyệt là bất biến; mọi điều chỉnh phải tạo phiên
    bản mới.`**

20. Đăng xuất, đăng nhập **`unit-c-demo`**, duyệt hồ sơ dòng tiền của Unit C
    theo các bước 14–17, rồi mở khối đó. Dòng người phê duyệt phải đọc
    **`Phạm Thị Dung`** — tài khoản này **có** tên hiển thị, seed ở
    `packages/db/src/seed.ts`. Một dòng trống, hoặc một UUID, là finding.

    **Nhánh lùi-về-mã-kỹ-thuật không kiểm được ở đây.** Cả bốn tài khoản demo
    đều có tên hiển thị, nên UAT trình duyệt không tạo ra được trạng thái
    `actor_name` rỗng. Nhánh đó đang không có witness — nó nằm trong sổ
    `UX-FINDINGS.md` cùng hai chỗ `NULL::text AS actor_name`, và sẽ đóng bằng
    một fixture chứ không bằng một bước bấm tay.

### F58 — Tách người lập/người duyệt và mở bản sửa

Sau khi hồ sơ Unit A đã **`Đã phê duyệt`**, dùng đúng hồ sơ đó để walk:

- Đăng nhập **`unit-a-demo`** và **`unit-a-preparer-demo`**: cả hai đều thấy
  cùng phạm vi Unit A; người duyệt không được mở bản sửa.
- Đăng nhập **`parent-demo`**, mở hồ sơ đã duyệt và chọn **`Mở bản sửa`**. Bản
  mới phải là **`Bản nháp`**, phiên bản `2`, vẫn thuộc `UNIT_A`; lịch sử phải
  ghi lý do mở bản sửa.
- Đăng nhập **`unit-a-preparer-demo`**, sửa một ô, **`Gửi duyệt`** và kiểm tra
  rằng người lập không có **`Phê duyệt`** hoặc **`Trả lại`**.
- Đăng nhập **`unit-a-demo`**, **`Nhận xử lý`** rồi **`Phê duyệt`**. Hồ sơ phiên
  bản 2 chuyển **`Đã phê duyệt`**; phiên bản 1 vẫn giữ nguyên số cũ.

Nếu bản sửa không xuất hiện trên màn hình, ghi **`NOT CAPTURED`**; kiểm tra
server vẫn phải đi qua delivery witness của F58.

### 2.7 Duyệt kỳ chưa bắt đầu

21. Quay lại danh sách bằng **`unit-a-preparer-demo`**, mở hồ sơ
    **`Đơn vị A · Dòng tiền Demo · <tháng sau ngày chạy> · Hồ sơ đơn vị`**
    (**`Tháng 09/2026`** nếu chạy trong tháng 08/2026). Đây là kỳ dẫn xuất theo
    đồng hồ, không phải kỳ so sánh tháng 3.
22. Nhập B7 **`1000000000`**, bấm **`Gửi duyệt`**, nhập câu giải trình ở bước
    15, rồi bấm xác nhận. Đăng nhập lại bằng **`unit-a-demo`**, mở cùng hồ sơ,
    bấm **`Nhận xử lý`** và **`Phê duyệt`**. Có thể để trống nhận xét phê duyệt.
23. Kết quả đúng là badge **`Đã phê duyệt`**, giai đoạn **`Đã hoàn tất`**, và
    khối **`Bản ghi phê duyệt`** có người phê duyệt **`Trần Thị Bình`**, quyết
    định **`Đã phê duyệt`**, phiên bản **`1`** và một mã **`Ảnh chụp đã ghim`**.
    HTTP `422 CURRENCY_UNRESOLVED`, trạng thái còn **`Đang xử lý`**, hoặc bản
    ghi phê duyệt không xuất hiện đều là finding.

### 2.8 Xuất và provenance

24. Trong **`Xuất hồ sơ`**, chọn **`Excel (.xlsx)`**, bấm xuất. Toast đúng
    **`Đã tạo tệp.`** và Downloads có file `.xlsx`. **Mở file.**
25. Chọn **`PDF (.pdf)`**, bấm xuất, **mở file**. Kiểm sáu thứ:
    - **tiêu đề `Dòng tiền` chỉ xuất hiện một lần** ở đầu trang; nếu nó hiện
      hai lần thì bộ kết xuất đang in lại chính tiêu đề của nó;
    - **hàng tiêu đề cột có tháng thật** — `Chỉ tiêu`, rồi `Tháng 03/2026` đến
      `Tháng 08/2026`. PDF không có tên cột là finding;
    - **tên các nhóm hoạt động có mặt**: `I. HOẠT ĐỘNG KINH DOANH`,
      `II. HOẠT ĐỘNG ĐẦU TƯ`, `III. HOẠT ĐỘNG TÀI CHÍNH`;
    - dòng đầu **`SỐ DƯ TIỀN ĐẦU KỲ`** có tiền tệ ở **cả sáu cột**, dạng
      `VND 4.222.000.000` — không cột nào là số trần;
    - **số âm đọc là `VND -111.001.010`**, dấu trừ **sau** mã tiền tệ. Dạng
      `-VND 111.001.010` là finding;
    - **`người phê duyệt`** trùng tên ở bước 19, và dấu tiếng Việt hiện đúng ở
      mọi nhãn (`Chi lương và bảo hiểm`, `Nộp thuế`, `Định mức tồn quỹ tối
      thiểu`).

    Mở luôn file `.xlsx` ở bước 24 và đối chiếu: ô `A2` phải vẫn là `Chỉ tiêu`,
    `B2` đến `G2` là cùng sáu tháng đó. Nhãn tháng **không được ghi đè** lên một
    ô đã có nội dung.
26. Chọn B26. Panel **`Nguồn hình thành số liệu`** phải cho thấy số tiền và
    component `closing-balance`. Chọn B4 để thấy nhiều component; tổng phải đúng
    giá trị B4.

    **B32 chỉ kiểm khi bước 13 đã nhập điều chỉnh.** Bước 13 cho phép để trống,
    và khi trống thì sản phẩm **đúng** khi nói không có nguồn — đó không phải
    lỗi. Muốn thấy component `legacy-coefficient`, lý do và actor thì phải quay
    lại bước 13 nhập một điều chỉnh kèm lý do trước. Ghi `NOT CAPTURED` nếu
    không làm, đừng ghi FAIL.

    **PoC1 witness, 2026-08-24:** sau owner-approval của `unit-a-demo`, B26 là
    `4.910.998.990 VND`; panel hiển thị component `closing-balance`, cùng giá
    trị đang dùng và actor kỹ thuật. PDF đã mở bằng mắt trong macOS Preview.
    Excel đã tải thành công và được kiểm là Microsoft Excel 2007+, nhưng lượt
    này không có Microsoft Excel hoặc Numbers để mở nó trong một spreadsheet
    application; ghi `NOT CAPTURED`, không suy diễn thành PASS.

### 2.9 Mẫu biểu thứ hai: đọc lại số liệu, không sao chép

27. Quay về **`Danh sách hồ sơ`**, mở **`Kế hoạch vay – trả nợ · DEBT_PLAN`**
    cùng kỳ **`Tháng 03/2026`**. Sheet là **`Kế hoạch vay – trả nợ`**, sáu cột
    B..G.
28. **Kiểm trạng thái trước-liên-kết trên một đơn vị chưa duyệt dòng tiền.**
    Đến đây Đơn vị A đã được duyệt ở bước 17, nên **không** dùng Đơn vị A cho
    bước này — đăng nhập **`unit-b-demo`** và mở `DEBT_PLAN · Tháng 03/2026`
    của Đơn vị B, hồ sơ dòng tiền của B còn `Bản nháp` cho tới bước 42.

    B4 **`Số dư tiền cuối kỳ · từ biểu mẫu dòng tiền`** và B6 **`Nhu cầu vốn bổ
    sung`** phải **trống**. B5 `Định mức tồn quỹ tối thiểu` có thể đã có số vì
    buffer được seed — không xoá fact này để làm màn hình trống.

    *Đừng reset stack để dựng lại điều kiện này trên Đơn vị A.* Hai đơn vị ở hai
    trạng thái khác nhau, đọc trong cùng một lượt, là bằng chứng mạnh hơn: nếu
    B4 có số ở **cả hai**, liên kết đang đọc sai nguồn.

29. **Sau** khi hồ sơ dòng tiền của cùng một đơn vị đã `Đã phê duyệt` — dùng
    Đơn vị A, đã duyệt ở bước 17 — mở lại `DEBT_PLAN` của **Đơn vị A**: B4 phải
    bằng B26 của biểu mẫu dòng tiền theo từng cột, B6 phải nhận đúng nhu cầu
    vốn server ghi lúc duyệt. Không seed sẵn closing để bước này “đẹp”: nếu
    liên kết hỏng, B4 phải vẫn trống.
30. **Gửi duyệt `DEBT_PLAN` — nó không được đòi giải trình**, dù đang hiển thị
    đúng khoản thiếu hụt vừa duyệt. Biểu mẫu này chỉ *đọc lại* con số nó không
    sở hữu và không sửa được; thu phí giải trình lần thứ hai ở đây là sai.
31. B10 **`Rút vốn vay trong kỳ`** là ô nhập, B11 là source đã khóa, B12 là
    `B9+B10-B11`, B14 là chênh lệch. Không có dòng lãi suất trong lượt này.

    **Làm bước này *trước* bước 30.** Sau khi gửi duyệt, biểu mẫu thành chỉ đọc,
    nên đi đúng thứ tự đánh số sẽ không chứng minh được B10 là ô nhập. Đây là
    lỗi thứ tự của tài liệu, phát hiện trong lượt walk 2026-08-31.

### 2.10 Báo cáo thanh khoản toàn Tổng công ty

Đăng nhập **`parent-demo`**, mở **`Báo cáo`**.

32. **Trước khi duyệt đơn vị nào**: báo cáo phải nói
    **`Chưa có số liệu đã phê duyệt`** và
    **`Chưa có kỳ nào có số liệu được phê duyệt để hiển thị.`** — không mở một
    bảng toàn dòng `Chưa báo cáo` khi chưa có kỳ nào có dữ liệu. Đây là trạng
    thái đúng của demo sạch.

    **Cảnh báo, 2026-08-31: trên seed hiện tại trạng thái này không tới được.**
    Cơ sở dữ liệu sạch đã có sẵn một hồ sơ Unit C tháng 01 ở trạng thái đã
    duyệt, nên báo cáo đầu tiên hiện `1 / 4` chứ không phải màn hình trống. Ghi
    `NOT CAPTURED` kèm lý do; **đừng ghi FAIL**, và đừng xoá dữ liệu để dựng
    trạng thái. Quan sát P8 bên dưới đã ghi đúng xung đột này từ 2026-08-21.

    **P8 observation, 2026-08-21:** `demo-up.sh` reported 20 newly issued
    submissions as `DRAFT`, but the fresh report also exposed the seeded
    approved `UNIT_C` submission for `2026-01` (`1 / 4`). The empty-state witness
    therefore remains **NOT CAPTURED** until the demo seed and this UAT setup
    agree; see `p8-screenshots/p8-liquidity-fresh-demo-existing-approval.png` in
    the P8 worktree.
33. Khi có nhiều kỳ đã phát hành, báo cáo tự mở ở **kỳ gần nhất có số liệu đã
    phê duyệt**, không nhất thiết là kỳ vừa phát hành gần nhất. Có thể chọn các
    kỳ đã phát hành khác trong bộ chọn; nếu không kỳ nào có dữ liệu, giữ đúng
    màn hình trống ở bước 29.
34. Duyệt Unit A rồi làm mới: Unit A hiện số, ba đơn vị còn lại vẫn
    `Chưa báo cáo`, ô đếm hiện `1 / 4`.
35. Duyệt cả bốn (A, B, C và hồ sơ **đơn vị** của PARENT). Ô đếm `4 / 4`, và
    **dòng tổng phải bằng đúng tổng bốn dòng phía trên** — cộng bằng máy tính
    để đối chiếu.
36. Đăng xuất, đăng nhập **`unit-a-demo`**, mở **`Báo cáo`**. Phải thấy **đúng
    một dòng của chính mình**, và dòng tổng **bằng số của chính mình** — không
    phải tổng nhóm. Đây là ranh giới đã từng rò rỉ; xem tận mắt.

### 2.11 Tạo một biểu mẫu mới, hoàn toàn trên màn hình

Đăng nhập **`parent-demo`**, mở **`Mẫu biểu`**.

37. Bấm **`Tạo mẫu biểu`**. Thử trước một mã đã tồn tại, ví dụ
    **`CASHFLOW_DEMO`**: lỗi phải hiện **ngay tại ô mã** —
    **`Mã mẫu biểu này đã tồn tại. Hãy chọn mã khác.`** — không phải một toast
    biến mất.
38. Tạo mã mới, ví dụ **`KE_HOACH_DAU_TU`**. Trình soạn phải mở ngay trên bản
    nháp **rỗng** — không được mang sẵn layout của biểu mẫu dòng tiền.
39. Gõ vài nhãn ở cột A, gán **hai ô** vào chỉ tiêu có sẵn (nhóm đầu tư và tài
    chính đang ít dùng: `Thu thanh lý tài sản`, `Chi mua sắm tài sản cố định`),
    thêm **một dải** theo cột với `Độ lệch kỳ` và một **công thức** ở ô không
    gán.
40. Bấm **`Phát hành`**. Trạng thái phải chuyển **`Đã phát hành · chỉ xem`**.

41. Trên phiên bản vừa phát hành, bấm **`Phát hành kỳ`**, chọn một kỳ tháng
    và **một** đơn vị. Phải ra đúng **một** hồ sơ *Bản nháp* cho đơn vị đó, hạn
    = **đầu kỳ + 48 giờ làm việc** (kỳ 01/2026 → **`09/01/2026 11:00`**). Mẫu
    biểu mới nhận quy trình mặc định *một bước, đơn vị duyệt, 48 giờ* lúc phát
    hành (D79, DR1). Trước DR1 bước này báo `ISSUANCE_NOT_FOUND`.

**Đây là câu trả lời cho “hệ thống này có phải hai biểu mẫu đóng cứng không”.**
Chỉ tiêu thì không tạo được trên màn hình, và đó là chủ ý: chỉ tiêu là hệ thống
tài khoản của tập đoàn, có quản trị — một *biểu mẫu* mới mất vài phút và không
cần lập trình viên.

### 2.12 Phạm vi tài khoản

- `unit-a-demo`: thấy hàng **`Đơn vị A · UNIT_A`**, không thấy hàng của B/C.
- `unit-b-demo`: thấy **`Đơn vị B · UNIT_B`**, không thấy hàng của A/C.
- `unit-c-demo`: thấy **`Đơn vị C · UNIT_C`**, không thấy hàng của A/B.
- `parent-demo`: đọc được A/B/C và **`Tổng công ty · PARENT`**; hai hàng
  `2026-03` của PARENT tách bằng **`Hồ sơ đơn vị`** và **`Hồ sơ hợp nhất`**.

Parent được đọc rộng để dùng progress board và thực hiện bước rà soát của Ban
TCKT. Quyền rà soát không phải quyền sở hữu: parent không được sửa ô và không
được phê duyệt hồ sơ đơn vị.

**Witness PoC2 (2026-08-24):** quy tắc trên chỉ áp cho hồ sơ **đơn vị**. Với hồ
sơ **`Hồ sơ hợp nhất`** thuộc `Tổng công ty`, `parent-demo` có thể gửi, nhận xử
lý và phê duyệt khi chỉ `UNIT_A` đã `Đã phê duyệt`; `UNIT_B` và `UNIT_C` vẫn
`Bản nháp`. Không cần bấm **`Làm mới dữ liệu hợp nhất`** và danh sách vẫn ghi
**chưa có hồ sơ đơn vị được pin**. Đây là approval của hồ sơ hợp nhất, không
phải bằng chứng dữ liệu đã đủ: `Báo cáo` vẫn hiển thị `1/4` và dòng tổng là
**`Chờ đủ đơn vị`**. Điều kiện: Node `v22.18.0` trong image, Codex in-app
Browser 1280×720, kỳ `2026-03`. Xem các witness `poc2-a2-7-*`.

**Witness UAT E2E A–E (2026-08-24):** đã lặp toàn bộ luồng cho `UNIT_A`,
`UNIT_B`, `UNIT_C` với B7/B8 lần lượt `1/0,2/0.3,4/0.5` tỷ; cả ba hồ sơ đạt
`Đã phê duyệt` bởi chính người duyệt đơn vị. Hồ sơ `UNIT` của `Tổng công ty`
cũng đạt `Đã phê duyệt` bởi `Nguyễn Văn An`. Với hồ sơ hợp nhất, trước refresh
chưa pin dòng nào và A/B/C đều nằm trong danh sách thiếu; sau refresh đã pin đủ
`UNIT_A · phiên bản 1`, `UNIT_B · phiên bản 1`, `UNIT_C · phiên bản 1`, không
còn thiếu, B35 hiển thị `7.000.000.000`. Parent phê duyệt hồ sơ hợp nhất thành
công; `Báo cáo` hiện `4 / 4` và tổng tháng 03 là `1.571.002.024 VND`.
`DEBT_PLAN` đọc B4 `4.910.998.990`, B6 `89.002.023`; provenance B26 là
`closing-balance`; Excel mở bằng WPS Office, PDF mở bằng Preview. Điều kiện
browser chính: Codex in-app Browser 1280×720, Node `v22.18.0`, kỳ `2026-03`.
Các ảnh `e2e-*` là witness của lượt này.

41. Đăng nhập **`parent-demo`**, mở một hồ sơ **`Bản nháp`** của Đơn vị A.
    Lưới phải ghi **`Chỉ xem`** và **không có nút chuyển trạng thái nào**. Parent
    chỉ tham gia sau khi đơn vị đã gửi hồ sơ.
42. Đăng xuất, đăng nhập **`unit-b-preparer-demo`**, mở hồ sơ
    **`Đơn vị B · Dòng tiền Demo · Tháng 03/2026 · Hồ sơ đơn vị`**, nhập B7
    **`1000000000`** và gửi duyệt với giải trình ở bước 15. Badge đúng là
    **`Đã nộp`**.
43. Đăng xuất, đăng nhập **`parent-demo`**, mở chính hồ sơ Đơn vị B vừa gửi.
    Lưới vẫn ghi **`Chỉ xem`**; nhóm **`Thao tác khả dụng`** có đúng nút
    **`Nhận xử lý`** và không có **`Phê duyệt`** hay **`Lưu bản nháp`**.
44. Bấm **`Nhận xử lý`**. Badge đúng là **`Đang xử lý`**. Sau khi màn hình cập
    nhật, lưới vẫn **`Chỉ xem`** và thao tác tiến về phía trước chỉ còn
    **`Trả lại`** — **không có `Phê duyệt`**.
45. Bấm **`Trả lại`**. Ô **`Nhận xét cho bước chuyển`** phải ghi **`Bắt buộc`**;
    xác nhận khi trống phải bị chặn. Nhập
    **`Bổ sung căn cứ cho dòng thu tháng đầu kỳ.`** rồi xác nhận. Badge đúng là
    **`Đã trả lại`**, và câu đó nằm ở đúng dòng trả lại trong
    **`Lịch sử xử lý`**.
46. Đăng xuất, đăng nhập **`unit-a-demo`**. Danh sách không được có hồ sơ của
    Đơn vị B; Unit A không thể dùng đường màn hình để sửa hoặc chuyển trạng
    thái hồ sơ hàng xóm. Đăng nhập lại **`unit-b-preparer-demo`**: hồ sơ vừa trả
    phải mở được để sửa và gửi lại; sau đó đăng nhập **`unit-b-demo`** để nhận
    xử lý và đi tiếp tới **`Đã phê duyệt`** như bước 14–17.

### 2.13 Lọc và sắp xếp hàng đợi

Đăng nhập **`unit-a-demo`**, mở **`Hồ sơ`**.

47. Thanh công cụ phải có **`Lọc theo trạng thái`**, **`Lọc theo kỳ`** và
    **`Tìm kiếm`**. Bộ lọc kỳ **không** liệt kê mọi kỳ trong lịch: nó lấy đúng
    các kỳ có trong danh sách hồ sơ tài khoản này nhìn thấy
    (`SubmissionQueue.tsx`, `periodOptions`). Trên `parent-demo` ở demo sạch,
    danh sách đúng là **`Tháng 01/2026`**, **`Tháng 02/2026`**,
    **`Tháng 03/2026`** và **kỳ dẫn xuất** — tháng 1 và 2 đến từ hồ sơ seed,
    tháng 3 và kỳ dẫn xuất đến từ hai kỳ đã phát hành.

    Danh sách trên một tài khoản đơn vị ngắn hơn, vì nó chỉ thấy hồ sơ của
    chính mình. Chỗ đáng gọi là finding là một kỳ **có hồ sơ đang hiện trên
    lưới** mà không có trong bộ lọc, chứ không phải một tháng vắng mặt.
48. **Không có `Lọc theo đơn vị`** khi đăng nhập bằng tài khoản đơn vị: bộ lọc
    đó chỉ hiện khi danh sách đang thấy nhiều hơn một đơn vị. Đăng nhập
    `parent-demo` thì nó phải xuất hiện.
49. Bấm tiêu đề cột **`Kỳ`** ba lần: tăng dần → giảm dần → **về đúng thứ tự ban
    đầu**. Lần thứ ba là phần dễ hỏng nhất; ghi lại thứ tự hàng trước khi bấm để
    có cái đối chiếu.

### 2.14 Màn hình Quản trị

Đăng nhập **`parent-demo`**, mở **`Quản trị`**.

50. Trang phải có ba mục: **`Đơn vị và phân cấp tổ chức`**, **`Người dùng và vai
    trò`**, **`Kỳ và lịch làm việc`**, kèm câu nói rõ đây là màn **chỉ xem**.
51. Kiểm các witness:

    | Chỗ | Giá trị đúng |
    |---|---|
    | Đơn vị | bốn dòng `PARENT`, `UNIT_A`, `UNIT_B`, `UNIT_C` |
    | Phiên bản phân cấp | `DEMO_2026`, trạng thái `Đang áp dụng` |
    | Cạnh phân cấp | ba dòng, mỗi đơn vị về `PARENT`, tỷ lệ `100%`, phương pháp `FULL` |
    | Người dùng | bảy dòng; bốn người duyệt hiện `Nguyễn Văn An`, `Trần Thị Bình`, `Lê Văn Cường`, `Phạm Thị Dung`, cùng ba người lập đơn vị |
    | Năm tài chính | **`2026`**, không phải `2.026`. Năm là định danh, không phải số lượng |

    Lịch làm việc hiển thị **một tháng**, mặc định là tháng của kỳ đã phát hành
    mới nhất. Dùng ô chọn **`Tháng của lịch`** ngay cạnh tiêu đề lịch để đổi
    tháng; bảng phải tải lại và chỉ còn các ngày của tháng được chọn. Không tự
    điền ngày lễ năm 2027 nếu lịch chưa có dữ liệu năm đó.
52. **Không được có ô nhập hoặc nút lưu nào trên toàn trang.** Ô chọn
    **`Tháng của lịch`** là bộ lọc chỉ đọc, không phải control ghi; ngoài bộ lọc
    đó, mọi control ghi xuất hiện đều là finding.
53. Đăng xuất, đăng nhập **`unit-a-demo`**: mục **`Quản trị`** phải từ chối —
    đơn vị không đọc được dữ liệu quản trị của toàn tenant.

### 2.15 Bảng theo dõi kỳ — và cái bẫy ngày tháng

Màn hình này chưa từng có bước UAT nào, trong khi nó là màn hình duy nhất trả
lời câu "kỳ này đang đi tới đâu". Vòng D3 giữ `2026-03` làm kỳ so sánh và
chọn thêm kỳ tháng kế tiếp còn có thể tính hạn từ `working_calendar`.

54. Đăng nhập **`parent-demo`**, bấm **`Tổng quan`**. Tiêu đề đúng là
    **`Theo dõi kỳ`**, và ô chọn kỳ mặc định ở kỳ demo kế tiếp
    (**`Tháng 09/2026`** trong lần đo ngày 18/08/2026).

    Với kỳ demo kế tiếp phải thấy **`Hồ sơ quá hạn: 0`**, mười dòng `Bản nháp`,
    và số ngày làm việc còn lại là **số dương**. Sau BRIEF-CAL1, hạn suy ra cho
    kỳ tháng 09/2026 là `10/09/2026 11:00` giờ Hà Nội
    (`2026-09-10T04:00:00.000Z`) — suy luận sau vòng này, không phải số đo
    ngày 18/08/2026.

55. Đổi sang **`Tháng 03/2026`**. Ở đây **`Hồ sơ quá hạn: 10`** và mỗi dòng ghi
    số ngày làm việc **âm** — đó là số học đúng trên một kỳ đã qua, không phải
    finding. Kỳ tháng 3 được giữ nguyên có chủ đích.

    **Kỳ demo kế tiếp chỉ chưa quá hạn cho tới hạn được in trong output.** Sau
    ngày đó script phải chọn tháng kế tiếp nếu lịch còn dữ liệu; nếu không,
    preflight phải dừng và nói rõ cần thêm các ngày 2027 thực tế. Một seed cố
    định không thể luôn hiện hành; đừng báo đó là lỗi, hãy báo rằng đã tới
    hạn thay kỳ demo.

56. Ở **cả hai** kỳ, hàng ô đếm **không được có ô `Đang tính toán`** khi giá trị
    của nó bằng 0. Nó chỉ xuất hiện khi thật sự có hồ sơ đang được máy chủ tính.
    Quy tắc: `PROCESSING` không bao giờ là một lựa chọn thường quy, và một hồ sơ
    đang nằm trong nó không bao giờ bị giấu — bảng chi tiết bên dưới và bộ lọc
    `Tất cả` ở hàng đợi vẫn phải hiện hàng đó.

### 2.16 Ai đang đăng nhập — thẻ thông tin tài khoản

Trước vòng UX4 không màn hình nào trả lời câu này, và trong lượt e2e ngày
2026-08-18 cách duy nhất để biết mình đang là ai là đọc xem hàng đợi trả về
những dòng nào. Bốn tab trong cùng một hồ sơ trình duyệt **không** giữ được bốn
tài khoản — xem §4 — nên bước này là chốt chặn cuối cùng trước khi một buổi
demo đi sai người.

57. Đăng nhập **`unit-a-demo`**. **Chưa rê chuột, chưa bấm gì**, nhìn nút tròn
    góc trên bên phải. Trợ năng của nó phải đọc là
    **`Mở thông tin tài khoản của Trần Thị Bình`**.

    Tên này lấy từ `app_user.display_name` qua `GET /api/me`, không phải từ
    token. **Chữ cái trên nút không đủ để kiểm**: Đơn vị A là Trần Thị Bình nên
    chữ là `T`, mà `T` cũng đúng là chữ dự phòng khi không có tên. Kiểm bằng cái
    tên, không bằng chữ cái.

58. **Rê chuột** vào nút đó. Thẻ mở ra với đủ bốn dòng: `Tên hiển thị`,
    `Đơn vị`, `Mã đơn vị`, `Vai trò`. Vai trò phải đọc là
    **`Người duyệt đơn vị`**, không phải `UNIT_APPROVER`.

    **`Đăng xuất` nằm bên trong thẻ.** Bấm vào nút tròn không còn là đăng xuất
    một phát ăn ngay — đó là chủ đích, vì một thẻ hiện ra khi rê chuột lên một
    nút đăng xuất là cách kết thúc buổi demo bằng một cú lỡ tay.

59. Bấm **`Tab`** cho tới khi nút tròn nhận focus: thẻ cũng phải mở. Bấm
    **`Esc`**: thẻ đóng, focus quay lại nút, và **phiên đăng nhập còn nguyên**.
    Chỉ rê chuột thì bàn phím và màn cảm ứng không tới được thẻ.

60. Đăng xuất, đăng nhập **`unit-c-demo`**, lặp lại bước 57. Tên và đơn vị phải
    **khác** lượt trước (`Phạm Thị Dung`, `Đơn vị C`). Hai chủ thể khác nhau là
    cả điểm của bước này: một màn hình luôn trả về cùng một người sẽ qua được
    bước 57 nếu chỉ chạy một tài khoản.

### 2.17 Hồ sơ tự cập nhật sau khi máy chủ xử lý

Đăng nhập **`unit-b-demo`**, mở một hồ sơ `CASHFLOW_DEMO` ở trạng thái
**`Bản nháp`**, rồi bấm **`Gửi duyệt`**.

61. Khi hồ sơ ở **`Đang tính toán`**, chi tiết phải tự đọc lại riêng hồ sơ đó
    mỗi **3 giây**. Dòng thông báo phải nói:
    **`Hồ sơ đang được máy chủ tính toán. Màn hình này sẽ tự cập nhật khi máy
    chủ xử lý xong.`** Không được nhắc người dùng tải lại, và bảng hàng đợi
    không được nhấp nháy theo mỗi lần đọc chi tiết.

62. Khi máy chủ trả về **`Đã nộp`**, màn hình phải theo kịp và không được hiện
    dải lỗi. Đây là phần **bấm được** của mục này.

    Khi máy chủ trả về **`Bản nháp`** kèm `MIN_CASH_COMMENT_REQUIRED`, ngay
    trên màn hình chi tiết phải có dải cảnh báo trợ năng với tiêu đề
    **`Hồ sơ đã được trả về bản nháp`** và câu **`Cần nhận xét khi số dư cuối
    kỳ thấp hơn mức tối thiểu.`** — không cần mở **`Lịch sử xử lý`**.

    **Cách tới được nhánh đó, vì gửi kèm giải trình sẽ không bao giờ tới.**
    Chốt chặn ở bước 14 là *chốt chặn của client*: nó bật theo
    `shortfallOffsets`, do chính lưới tính và đẩy lên
    (`SubmissionDetail.tsx:531`), và giá trị khởi tạo là mảng rỗng
    (`:157`). Máy chủ thì luôn tự tính lại (R5). Nhánh này sống đúng ở khe
    giữa hai bên: **client chưa biết có thiếu hụt, máy chủ biết.**

    Trên stack forced (`SUBMIT_TIMEOUT_MS=1`), mở một hồ sơ `Bản nháp` của
    Đơn vị B và bấm **`Gửi duyệt`** **ngay khi trang vừa mở, trước khi dải cảnh
    báo thiếu định mức kịp hiện**. Client không thấy thiếu hụt nên gửi không
    kèm nhận xét; máy chủ tính lại, từ chối, và trả hồ sơ về `Bản nháp` kèm mã
    lỗi — đó là dải cần chụp.

    Đã làm được ngày 20/08/2026 trên Chromium; ảnh
    `founder docs/p3-screenshots/recovered-draft-min-cash-banner.jpg` (Đơn vị B,
    `Tháng 03/2026`, biểu mẫu còn trống). Nếu bấm đủ nhanh mà **vẫn** không tới
    được nhánh này, đừng gọi API để ép — hãy báo lại, vì nó có nghĩa là khe
    giữa client và server đã đóng, và đó là một thay đổi hành vi cần ghi nhận.

    Nhánh này còn được giữ bởi `deploy/delivery-test.sh` →
    `prove_minimum_cash_comment` (`:2614`),
    `apps/api/test/minimum-cash-submit.integration.test.ts`, và
    `apps/web/test/SubmissionDetail.minimum-cash.test.tsx`. Không thấy nó bằng
    mắt trong một lượt UAT **không** phải là finding; nó chỉ là một khe hẹp.

63. Bấm **`Đóng thông báo`**. Dải cảnh báo phải biến mất và không xuất hiện
    lại cho cùng `eventId` khi chi tiết được cập nhật lại. Nếu hồ sơ vẫn còn
    **`Đang tính toán`** sau 80 lần đọc, phải dừng và đưa ra nút **`Làm mới`**.

    Bước này **phụ thuộc bước 62**: không có dải thì không có gì để đóng. Nếu
    bước 62 không bắt được khe, ghi bước này là `NOT CAPTURED` kèm lý do — đừng
    đánh PASS bằng suy luận.

## 3. Reset giữa các lượt và DB end state

Sau mỗi pass, dừng API/web của chính lượt đó rồi chạy:

```bash
pnpm demo:reset
```

End state chính xác:

- có hai kỳ tháng là **`2026-03`** và kỳ demo kế tiếp (ví dụ **`2026-09`**),
  cộng **một kỳ năm `2026`** (từ M4, 2026-09-11);
- có đúng **25 submission**: hai nhóm mẫu biểu tháng `CASHFLOW_DEMO` và
  `DEBT_PLAN`, mỗi nhóm có đúng **4 UNIT** (`UNIT_A`, `UNIT_B`, `UNIT_C`,
  `PARENT`) và đúng **1 CONSOLIDATED** của `PARENT` trong mỗi kỳ tháng
  (20 hồ sơ), cộng mẫu biểu năm `OBJECTIVE_REGISTER` — **Đăng ký mục tiêu** —
  phát hành **một lần** cho kỳ `2026`: **4 UNIT + 1 CONSOLIDATED** (5 hồ sơ).
  Hồ sơ CONSOLIDATED của sổ đăng ký là **đã biết và vô nghĩa** — phát hành
  hôm nay luôn thêm một hồ sơ hợp nhất; bỏ nó là một quyết định founder đang
  mở, không phải lỗi để báo;
- cả hai mươi lăm state là **`DRAFT`**;
- ở `2026-03`, mỗi entity có B4 opening từ closing tháng 02; Unit A B4 là
  **`4.222.000.000 VND`**. Ở kỳ demo kế tiếp, B4 cũng phải khớp
  B31;
- B31 opening source bằng B4 nên B33 reconciliation là **`0`** ở cả hai kỳ khi
  reset;
- B21 và B28 có facts seeded, thay đổi theo entity/tháng, và ít nhất một B29
  khác 0;
- không có fact nào bị update/delete. Re-load là INSERT-only.

Chạy `pnpm demo:reset` lần thứ hai phải exit `0`, vẫn có đúng hai mươi lăm
submission, không tăng số fact hoặc tạo duplicate. `./tools/demo-up.sh` cũng
phải cho cùng contract hai kỳ tháng + một kỳ năm, ba mẫu biểu khi chạy lại mà
không cần sửa tay workbook files.

**Máy có container khác giữ cổng 5432** (hôm nay là `ptsc-postgres`, không
phải của dự án — không tắt nó): chạy
`POSTGRES_HOST_PORT=15432 ./tools/demo-up.sh`.

### Objective register (M4b, 2026-09-12)

**Updated 2026-09-19:** R2 was accepted and merged at `3054736`. The submit,
approval and revision-refusal walk on the R2 commit `37d30a8` is recorded in the
M4b R2 section further down. The paragraph below is the state before R2.

Handback one (`ea8e4fb`) is not merged: CTO review found a cross-tenant field
dimension write and issued `BRIEF-M4b-R2.md`. The CTO did complete a header-only
browser walk on the isolated review stack. Columns B through J rendered in the
order below, including the new *Ban đầu mối* column. Submit, final approval,
projection, and revision refusal still require one uninterrupted browser walk
after R2 is accepted; do not mark them PASS from service tests.

1. Sign in as `unit-a-preparer-demo` and open **Đăng ký mục tiêu** for `2026`.
   **Deadline (D78, RD1, 2026-09-29):** the register's *hạn* is 23:59:59 on the
   last day of the quarter that was running, in Hanoi time, when the demo
   issued it: never before **31/03/2026** and never after **31/12/2026**.
   Issued by `demo-up.sh` on 29/09/2026 it reads **`30/09/2026`**; from 01/10 it
   reads **`31/12/2026`**. The old **`09/01/2026`** is a regression.
   Row 1 has exactly these **nine** read-only headings: B *Mã mục tiêu*; C *Ban
   đầu mối*; D *Mục tiêu cấp 1*; E *Mục tiêu cấp 2*; F *Mục tiêu cấp 3*; G
   *Liên kết mục tiêu cấp trên*; H *Chỉ số đo lường*; I *Chi tiết*; J *Chỉ
   tiêu*. The 100 rows below them are editable. Any old eight-column order, or
   any later field left in its former column, is a regression.
2. *Mục tiêu cấp 1* offers `L1_ALPHA · L1_BETA · L1_GAMMA`; level 2 offers
   `L2_…`; level 3 offers `L3_…`; *Chỉ số đo lường* offers `MEASURE_…`. These
   four catalogues must remain distinct. The neutral codes are deliberate; no
   real client catalogue belongs in the repository.
3. Fill all required cells in one row, including C *Ban đầu mối*, but leave G
   *Liên kết mục tiêu cấp trên* blank; use code `L1-UNIT-01`. Submit succeeds
   and **Lưu ý biểu mẫu** points only to that row's optional link. It is a
   warning, not a blocker.
4. Leave every other row entirely blank. Submit still succeeds: a blank row is
   not a partial row. Repeat once with sheet row 101 populated so the final band
   row is exercised rather than row 100.
5. Fill one row but omit J *Chỉ tiêu*: submit is refused and the Vietnamese
   message names that row's cell. Known limitation: the `missing` portion still
   displays internal code `OBJ_TARGET`; record it without reopening that defect.
6. The same objective code with two different measures is accepted. The same
   `(code, measure)` pair twice is refused and names both cells and the measure.
   A malformed code is refused.
7. Finish the unit workflow with `unit-a-demo`: receive and finally approve the
   submitted register. The approved rows have no dedicated screen yet; verify
   that they reached the `objective` collection from the same checkout:

   ```bash
   docker compose exec -T postgres psql -U tide -d tide -c "
   SELECT e.code AS entity_code, p.code AS period_code, r.business_key,
          max(rv.value_text) FILTER (WHERE cf.code = 'owner_department') AS owner_department,
          max(rv.value_text) FILTER (WHERE cf.code = 'detail') AS detail,
          max(rv.value_text) FILTER (WHERE cf.code = 'target_text') AS target_text
     FROM record r
     JOIN collection c ON c.collection_id = r.collection_id AND c.tenant_id = r.tenant_id
     JOIN entity e ON e.entity_id = r.entity_id AND e.tenant_id = r.tenant_id
     JOIN period p ON p.period_id = r.period_id AND p.tenant_id = r.tenant_id
     LEFT JOIN record_value rv ON rv.record_id = r.record_id AND rv.tenant_id = r.tenant_id
     LEFT JOIN collection_field cf ON cf.field_id = rv.field_id AND cf.tenant_id = rv.tenant_id
    WHERE r.tenant_id = '00000000-0000-4000-8000-000000000001'::uuid
      AND c.code = 'objective' AND e.code = 'UNIT_A' AND p.code = '2026'
    GROUP BY e.code, p.code, r.business_key
    ORDER BY r.business_key;"
   ```

   Expect exactly the filled rows, with their exact `(code, measure)` business
   keys and exact owner/detail/target text. No blank row may appear.
8. As `parent-demo`, ask to create a revision of that approved register. The
   operation is refused and renders exactly **`Hồ sơ đăng ký mục tiêu đã duyệt
   không mở lại được. Để bổ sung mục tiêu, phát hành phiên bản mới của biểu mẫu
   đăng ký cho riêng đơn vị này (Mẫu biểu → Tạo phiên bản mới → Phát hành →
   Phát hành kỳ → chọn đơn vị).`** (SR1, 2026-09-29; the old text was *Chưa hỗ
   trợ mở phiên bản mới…*). The approved submission stays current and no
   successor appears. Cash-flow revision remains supported; this refusal is
   register-specific.
9. **Dòng tiền** and **Kế hoạch nợ** are unchanged and show no objective-register
   **Lưu ý biểu mẫu** item.

#### Supplementary register — the D71 path (SR1, 2026-09-29)

Continue from step 7: `UNIT_A`'s 2026 register is approved with `L1-UNIT-01`.

10. As `parent-demo`, open **Mẫu biểu**, find `OBJECTIVE_REGISTER`, press
    **Tạo phiên bản mới**, then **Phát hành** without changing anything. The
    new version reads **Đã phát hành**, and the old version **Đã ngừng phát hành**.
11. On that new version press **Phát hành kỳ**, choose **Năm 2026** and, under
    **Đơn vị**, **UNIT_A only** — not *Tất cả đơn vị*. Exactly **one** new
    register appears, for `UNIT_A`, in *Bản nháp*; no other unit gets one. Its
    deadline follows step 1's rule. Before SR1 this step failed: a version
    made with *Tạo phiên bản mới* had no approval route and could not be issued.
12. As `unit-a-preparer-demo`, open the new register. It is **empty** — the
    first register's rows are not copied in, by design. Enter one new row with
    code `L1-UNIT-02`, and a second row repeating `L1-UNIT-01` with the **same**
    measure as the approved one. Submit; as `unit-a-demo` receive and approve.
    Approval is refused: **Các cặp mã mục tiêu và chỉ số đã tồn tại:
    L1-UNIT-01:…** — nothing is written and the form stays *Đang xử lý*.
13. As `unit-a-demo`, **Trả lại** with a comment; as the preparer delete the
    repeated row, submit again; as `unit-a-demo` receive and approve. Rerun the
    step 7 query: `UNIT_A` now has **both** `L1-UNIT-01` and `L1-UNIT-02` — the
    supplement **appends**, it does not replace.

A quarterly result report generated **before** step 13 keeps its rows; one
generated **after** carries both objectives.

## 4. Đã biết / không được tự ý sửa

- Tiêu đề cột tháng **đã được sửa** (J13): nhãn tương đối `Tháng 1`…`Tháng 6`
  đã bị gỡ khỏi cả hai workbook seed, và mỗi bộ kết xuất tự suy tên tháng thật
  từ kỳ hồ sơ cộng độ lệch binding. Nhãn tương đối xuất hiện trở lại ở bất kỳ
  đâu — lưới, PDF hay Excel — đều là regression.
- Nhãn tháng **không ghi đè** ô đã có nội dung: nếu một mẫu biểu tự thiết kế đã
  dùng hàng tiêu đề cho dữ liệu, ô đó giữ nguyên và cột đơn giản là không có
  nhãn. Mất một tiêu đề thì cứu được; in đè một con số thật thì không.
- Thứ tự Tab **chưa đúng** và đây là hạn chế đã biết: Univer sinh canvas với
  `tabindex="1"`, mà số dương được duyệt trước toàn bộ nhóm `0`, nên bảng tính
  giành focus trước thanh điều hướng và các nút. Sửa việc này là đổi hành vi
  bên trong ranh giới grid nên nó cần một vòng riêng; đừng sửa trong lượt UAT.
- Một lần nộp **hỏng** sẽ trả hồ sơ về `Bản nháp` kèm lý do trên dòng lịch sử
  `Đang tính toán → Bản nháp` (D2, 2026-08-17). Từ D3 (2026-08-18) điều này
  đúng cả khi lỗi **không** phải lỗi nghiệp vụ: một reconciler chạy khi hàng
  đợi khởi động và mỗi 60 giây, trả về `Bản nháp` mọi hồ sơ còn `Đang tính
  toán` mà không còn tác vụ nào sống, với mã `WORKER_LOST` và **đúng người đã
  nộp** làm người thực hiện. Trong cấu hình demo **không chạm tới được** đường
  này: nó chỉ chạy khi request hết hạn chờ hoặc bị dồn hàng đợi, mà biểu mẫu
  demo xong trong dưới một giây trên ngưỡng 15 s. Nếu vẫn thấy nó, đó là thiết
  kế chứ không phải khuyết tật — nhưng hãy báo, vì nó có nghĩa là máy chủ đang
  chậm hơn mọi số đã đo.
- **Màn hình chi tiết tự theo dõi `PROCESSING`.** Sau khi nộp, màn hình đọc
  lại riêng hồ sơ mỗi **3 giây**, tối đa **80 lần / 4 phút**, rồi dừng. Khi
  trạng thái rời `PROCESSING`, hàng đợi được đọc lại đúng một lần; đổi hồ sơ,
  rời màn hình hoặc unmount cũng dừng vòng đọc. Nếu chạm trần, màn hình đưa
  ra nút **`Làm mới`** thay vì giữ một vòng lặp vô hạn.
- Khi hồ sơ quay về `Bản nháp` kèm mã lỗi, chi tiết hiện dải cảnh báo ngay trên
  màn hình, dùng cùng mapping câu lỗi với **`Lịch sử xử lý`**. Dải có thể đóng
  và không hiện lại cho cùng sự kiện trong phiên chi tiết. Câu thông báo khi
  còn `PROCESSING` bây giờ là **`Hồ sơ đang được máy chủ tính toán. Màn hình
  này sẽ tự cập nhật khi máy chủ xử lý xong.`**; không còn hướng dẫn tải lại.
- Working calendar seed đến hết **31/01/2027** (BRIEF-CAL1). Issue/owner sang
  một kỳ sau ngày đó vẫn bị từ chối `CALENDAR_UNAVAILABLE`; không bịa ngày lễ
  Tết 2027 hay bất kỳ ngày nào sau 31/01/2027, và không fallback sang
  wall-clock.
- `B35/B36` CHILDREN là phần chứng minh consolidation. Nếu parent refresh,
  kiểm tra pin child version/watermark và phân biệt missing với số 0; không seed
  business data mới chỉ để làm UI đẹp.
- B16-style prior-child data có thể là em dash nếu demo không có fact; em dash
  khác số 0.
- `O30` **đã chốt** (founder, 2026-08-14, giao trong J6): ô owning `ADJUSTMENT`
  để trống nghĩa là *kỳ này không có điều chỉnh* — approval chạy tiếp và **không
  ghi fact**. Đây không phải blank-as-zero: ô trống **không rút lại** điều chỉnh
  đã sống ở kỳ trước, vì `fact_value` chỉ INSERT. Muốn rút thì gõ số 0 kèm lý do
  (D52). `DERIVED` vẫn từ chối, và chỉ `null` mới được bỏ qua — chuỗi, lỗi công
  thức, `NaN`, `Infinity` vẫn `VALUE_INVALID`.
- Generic formula-precedent provenance chưa có dependency metadata; không tuyên
  bố cell history đã chứng minh mọi precedent chỉ vì closing fact có giá trị.
- Univer trên form rộng chưa có benchmark chính thức cho range formulas. Nếu
  console có warning vendor hoặc recalc chậm, ghi viewport, thời điểm và log;
  không viết formula parser hay sửa calc-engine trong lượt UAT.
- Token vẫn chỉ ở memory; reload thành công dựa vào Keycloak SSO cookie. Logout
  phải đi qua RP logout để đổi user thật, không chỉ xoá state local.

## 5. Ma trận phạm vi authoritative và execution record

Ma trận này là taxonomy capability, không phải 12 click trên browser.

| # | Capability | Trạng thái | Bằng chứng / khoảng trống |
|---:|---|---|---|
| 1 | Thiết kế biểu mẫu / validation | PARTIAL | J1 dùng bands và validation; UI authoring đầy đủ chưa được chứng minh |
| 2 | Issue pilot / SLA | PARTIAL | Issue, due date, board có; email chưa có |
| 3 | Auto-fill mọi nguồn | PARTIAL | Opening/carry và locked sources B21/B28; chưa phủ mọi source |
| 4 | Live calculation + min-cash alert | **PASS** | Subtotal, net, closing, funding need có. **Min-cash alert có từ J7** và là chốt chặn thật, không phải chỉ hiển thị: dải cảnh báo sống trong lưới, và submit bị từ chối `MIN_CASH_COMMENT_REQUIRED` nếu không có giải trình — luật chạy trên số **server tự tính lại**, không phải số trình duyệt gửi lên. Chỉ áp cho biểu mẫu **sở hữu** số dư cuối kỳ; biểu mẫu chỉ đọc lại (`DEBT_PLAN`) không bị thu phí lần hai |
| 5 | Contract forecast attributes | MISSING | Chưa có contract metadata |
| 6 | Narratives / warnings | PARTIAL | Adjustment reason có; **warning nghiệp vụ đầu tiên có từ J7** (thiếu hụt so với định mức), kèm giải trình lưu trên `submission_event` và hiện trong bảng lịch sử; narratives dạng tự do vẫn chưa có ô để gõ — `patchDraftCells` chỉ nhận ô có binding ghi được, nên một ô tường thuật là thay đổi mô hình dữ liệu |
| 7 | Submit validation / server recalc / snapshot | PASS | Approval path và future-offset facts có test/delivery proof |
| 8 | Review / return / resubmit | PARTIAL | Return loop có. `RETURNED → SUBMITTED` vẫn là `SAME_VERSION`, còn `APPROVED → DRAFT` là `NEW_VERSION` duy nhất. Từ F57 (`b60671b`), owner có nút **`Tạo bản sửa mới`**: nhập lý do bắt buộc sẽ gọi operation nguyên tử, giữ v1 bất biến và mở v2 `DRAFT`; due date giữ nguyên, ngày mở phiên bản hiện cạnh hạn xử lý, và lịch sử đọc thành dòng revision. Generic transition vẫn từ chối `APPROVED → DRAFT`, parent có thể review nhưng bị từ chối khi cố revision. Vẫn PARTIAL vì **ký số chưa có** và parent-approval của hồ sơ đơn vị chưa có trên đường UI này |
| 9 | Unit approval + digital signature | PARTIAL | Owner approval có và đã thấy bằng browser; parent không có action `Phê duyệt` trên hồ sơ đơn vị trong `poc-demo-1`; digital signature chưa có |
| 10 | Parent SLA board + overdue / reminder | PARTIAL | Board và overdue có; **`Báo cáo` — bảng thanh khoản toàn Tổng công ty — có từ J6**, đọc fact đã duyệt, phân biệt *chưa báo cáo* với 0; **UAT E2E 2026-08-24** chứng minh trên browser `4 / 4`, tổng tháng 03 `1.571.002.024 VND`; reminder chưa có |
| 11 | Consolidate 3 units + parent approve/freeze | **PASS** | `poc-demo-2 = 84caf1c` chứng minh cả hai phía của D65. Khi thiếu đầu vào, UI nêu `0/3`, liệt kê A/B/C và không mở đường gửi; delivery path chứng minh trạng thái `2/3` bị server từ chối HTTP 409 `CONSOLIDATION_NOT_READY`. Sau khi A/B/C được duyệt, refresh ghim đúng ba phiên bản 1, parent gửi → nhận xử lý → phê duyệt; DB có đúng ba `consolidation_input`, báo cáo đạt `4 / 4`. F57 đã chuyển cả hai revision fixture sang product path; chúng vẫn chứng minh pin cũ sống qua revision, và fixture riêng chứng minh v2 consolidated bắt đầu không có pin rồi refresh được theo `hv_id` cũ, loại hierarchy decoy mới. Xem `REPORT-POC-DEMO-2-2026-08-28.md` và `REPORT-F57.md` |
| 12 | Excel/PDF + writeback + cell history | PARTIAL | Export/history có; Data Platform writeback và generic dependency provenance chưa có |

Execution record cho **J1 candidate**: CTO ghi bổ sung ngày, commit, browser,
viewport, PASS/FAIL sau khi chạy browser thật. Không điền PASS dựa trên test
local hoặc output cũ.

| Phần | Ngày | Commit | Runtime/browser | PASS/FAIL | Witness |
|---|---|---|---|---|---|
| `demo-up.sh` sạch | 2026-08-14 | `620dd3d` | Node `v22.18.0` trong image | PASS | tail `TIDE DEMO READY` + preflight `10 hồ sơ trên 2 mẫu biểu, tất cả DRAFT`; CTO chạy trên máy đã tắt hết stack |
| Form 6 cột B:G | 2026-08-13 | `b31fc5f` | Chromium 1440×900 | PASS | sáu header `Tháng 1`…`Tháng 6`; vùng lưới đo được 737px, cột A ~389px nên phải cuộn ngang — founder đã chấp nhận |
| Nhập và chain B26:C26 | 2026-08-14 | `9b26b26` | Chromium, dev + founder | PASS | `B7 = 100.000.000` → `B26 = 4.210.998.990`; CTO kiểm số học độc lập: 4.222.000.000 + 100.000.000 − 111.001.010 |
| B21/B28 locked, B29 khác 0 | 2026-08-14 | `4482475` | Chromium, founder | PASS | hộp thoại bảo vệ hiện khi bấm đúp ô khoá; `B29 = 789.002.023` = 5.000.001.013 − 4.210.998.990 |
| Submit → approve | 2026-08-14 | `4482475` | Chromium, founder | PASS | `Bản nháp → Đã nộp → Đang xử lý → Đã phê duyệt`, cả bốn bước tick sau J5 |
| XLSX/PDF/provenance | 2026-08-14 | `4482475` | Chromium, founder | PARTIAL | XLSX mở được và dòng 14 đã đúng định dạng sau J5; PDF khi đó mới chứng minh qua ingress (HTTP 200 + magic bytes). **Đã mở bằng mắt sau đó — xem dòng `PDF mở bằng mắt` phía dưới.** Giữ nguyên dòng này vì nó ghi đúng những gì thấy ngày 14/08 |
| Ô điều chỉnh để trống (O30) | 2026-08-14 | `4ec5221` | Node `v22.18.0` trong image, qua ingress | PASS | bốn hồ sơ dòng tiền `2026-03` duyệt trót lọt với biểu mẫu **rỗng hoàn toàn** (201/201/201 mỗi hồ sơ) — trên `main` cũ chúng dừng ở `VALUE_INVALID` tại `Dòng tiền!B32`. CTO thu hẹp skip về chỉ `INPUT` và **xem hai fixture đỏ**, trong khi hai ca từ chối non-numeric vẫn xanh |
| Hợp nhất: PARENT duyệt | 2026-08-14 | `4ec5221` | qua ingress, token thật | PASS | `submit → UNDER_REVIEW → approve` đều 201, state cuối `APPROVED`. **Chưa ai xem trên browser**, và số roll-up của ba đơn vị chưa được đối chiếu bằng mắt |
| Chặn nộp khi dưới định mức | 2026-08-14 | `4d93118` | qua ingress, token thật | PASS (API) | dòng tiền không giải trình → `422 MIN_CASH_COMMENT_REQUIRED` nêu offset `[0..5]`; có giải trình → 201 rồi duyệt được. `DEBT_PLAN` của cùng đơn vị, đang hiển thị đúng khoản thiếu hụt vừa duyệt, nộp `201` **không cần** giải trình. CTO đột biến `<` thành `<=` (5/6 fixture đỏ) và cho buffer thiếu đọc thành 0 (đúng 1 fixture đỏ). Dải cảnh báo và ô soạn giải trình khi đó chưa ai xem; **đã xem bằng mắt 18/08 — xem dòng riêng phía dưới** |
| Phạm vi bốn tài khoản | 2026-08-18 | `0f68da2` | Chromium 1440×900, CTO, một tab đăng nhập lần lượt | **PASS** | A/B/C mỗi bên chỉ thấy hồ sơ của mình, parent thấy cả 25. Đăng nhập tuần tự vì **bốn tab một profile không giữ được bốn tài khoản** — cookie SSO dùng chung; đây là chuyện trình duyệt, không phải khuyết tật |
| Hợp nhất ba đơn vị trên browser | 2026-08-18 | `0f68da2` | Chromium 1440×900, CTO | **PASS** | A và B nộp rồi duyệt, C im lặng. Hợp nhất ghim `UNIT_A v1` + `UNIT_B v1`, liệt kê `UNIT_C · Bản nháp` là **còn thiếu**; bảng theo dõi về `Bản nháp 8 / Đã phê duyệt 2` |
| `Báo cáo` mở bằng mắt | 2026-08-18 | `0f68da2` | Chromium 1440×900, CTO | **PASS** | in `Chờ đủ đơn vị` thay cho tổng khi mới có 2/3 đơn vị — **không** cộng hai đơn vị rồi gọi đó là tổng của ba |
| Dải cảnh báo dưới định mức, bằng mắt | 2026-08-18 | `0f68da2` | Chromium 1440×900, CTO | **PASS** | hiện ngay khi mở biểu mẫu, chưa gõ gì; nộp không giải trình bị chặn, có giải trình thì nộp và duyệt được |
| `DEBT_PLAN` trống → có số | 2026-08-18 | `0f68da2` | Chromium 1440×900, CTO | **PASS** | `B4`/`B6` trống trước phê duyệt, thành `4.110.998.990` và `889.002.023` sau, `B5` đứng yên |
| PDF mở bằng mắt | trước 2026-08-18 | — | CTO | **PASS** | tiêu đề tháng thật, tiêu đề hoạt động, tên người duyệt, đơn vị tiền ở cả sáu cột, dấu âm sau mã tiền. Ghi trong `/MEMORY.md`; không có commit riêng vì đây là quan sát, không phải thay đổi mã |
| Thẻ thông tin tài khoản | 2026-08-18 | `a9dc395` | Chromium 1440×900, CTO | **PASS** | nhãn trợ năng đọc `Mở thông tin tài khoản của Trần Thị Bình` **chưa cần rê chuột**; focus mở thẻ, `Esc` đóng và giữ nguyên phiên. Hover bằng chuột thật **chưa tự kiểm được** — xem `ux4-screenshots/profile-hover-not-captured.md` |
| Tên người thực hiện thay UUID | 2026-08-18 | `11e602b` | Chromium 1440×900, dev | **PASS** | lịch sử xử lý và bảng theo dõi kỳ đều đọc `Nguyễn Văn An`; ảnh chụp trong `d3-screenshots/` |
| Kỳ demo suy theo ngày | 2026-08-18 | `11e602b` | Compose, CTO | **PASS** | `demo-up.sh` ra `2026-03` + `2026-09`, **20 hồ sơ**, `Hồ sơ quá hạn: 0`, còn 15 ngày làm việc. Dòng `demo-up.sh sạch` phía trên ghi `10 hồ sơ` là **đúng tại thời điểm 14/08** — đừng sửa nó, hợp đồng đã đổi từ UX3 và D3 |
| Reconciler trả hồ sơ kẹt về `Bản nháp` | 2026-08-18 | `11e602b` | container Compose thật, CTO | **PASS** | cấy một hồ sơ `PROCESSING` không còn tác vụ; về `Bản nháp` sau **11 giây**, `failure_code = WORKER_LOST`, giữ đúng actor, một dòng `submit_reconciled_worker_lost` trong log pod |
| `Báo cáo` — thanh khoản toàn TCT | 2026-08-14 | `46e115d` | qua ingress, token thật | PASS (API) | parent thấy bốn dòng; sau khi cả bốn duyệt, tổng `3.254.012.136` khớp đúng tổng bốn dòng. Ranh giới quyền: unit-a nhận tổng `889.002.023` = số của chính nó, unit-b nhận `588.004.045` — **không** phải tổng cặp `1.477.006.068` mà bản `4ec5221` từng trả về. Màn hình khi đó chưa ai mở; **đã mở bằng mắt 18/08 — xem dòng `Báo cáo mở bằng mắt` phía dưới** |
| Chi tiết tự cập nhật khi rời `PROCESSING` | 2026-08-20 | working tree `feature/p3-processing-ui` | test web: 7 fixture tests; in-app Chromium | **PARTIAL** | 3 giây / 80 lần, state-exit, unmount, đổi hồ sơ, non-`PROCESSING`, happy path và ceiling đều xanh. Dải `DRAFT` lỗi đã xem bằng mắt; khung `PROCESSING` không giữ đủ lâu để chụp — xem `p3-screenshots/processing-state-not-captured.md` |
| Dải lỗi sau queued recovery | 2026-08-20 | working tree `feature/p3-processing-ui` | in-app Chromium, `SUBMIT_TIMEOUT_MS=1`, `unit-b-demo` | **PASS** | submit được nhận qua queue; hồ sơ về `Bản nháp` với câu `Cần nhận xét khi số dư cuối kỳ thấp hơn mức tối thiểu.`; ảnh `p3-screenshots/recovered-draft-min-cash-banner.jpg` |
| Lượt UAT đầy đủ 63 bước | 2026-08-22 | `5847662` | Codex in-app Browser, `demo-up.sh` + một stack forced + một stack sạch | **PARTIAL** | `UAT-REPORT-2026-08-22.md` và 41 ảnh trong `uat-artifacts/`. Luồng chính đăng nhập → nhập → gửi → duyệt → báo cáo đạt; `4/4` trên báo cáo thanh khoản; vòng trả lại của parent đạt; `Đang tính toán` tự cập nhật có ảnh (`61-processing-auto-poll.png`). **Bốn khoảng trống**: bước 11 nộp nhầm ảnh (xem dòng dưới); bước 24–25 không tải được file qua Browser tích hợp; bước 28 không chạy được vì thứ tự kịch bản sai (**đã sửa**); bước 62–63 không bắt được khe client/server |
| Bước 11 — lưu và tải lại | 2026-08-22 | `5847662` | Codex in-app Browser | **NOT CAPTURED** | `11b-reloaded-draft-state.png` **giống hệt từng byte** `04-...png` (md5 `3286ed28…`) và hiện B7 **trống** kèm dải cảnh báo đủ sáu tháng — tức trạng thái *trước* khi lưu. Không phân biệt được "giữ số" với "mất số", nên không đánh PASS. Cần chụp lại, thấy rõ `B7 = 1.000.000.000` và `B26 = 5.110.998.990` |
| Publish chặn sai cặp chỉ tiêu–thành phần | 2026-08-22 | `5847662` | Codex in-app Browser | **PASS** | biểu mẫu tự thiết kế `KE_HOACH_DAU_TU` bị chặn phát hành với `Cặp chỉ tiêu và thành phần không hợp lệ.` (2 lỗi) cho tới khi sửa component thành `investing-flow`; đây là guard `cell_binding_component_registry_fk` làm việc. Ảnh `uat-artifacts/40-publish-validation-issues.png` |
| PoC1 A2.1–A2.9 frozen-demo walk | 2026-08-24 | `poc-demo-1` (`e375657`) | Node `v22.18.0` trong image; Codex in-app Browser 1280×720; macOS Preview | **FAIL** | `poc-demo-1-screenshots/`: unit nhập và cảnh báo, empty-comment refusal, parent return, owner approval workaround, DEBT_PLAN linked figures, provenance, PDF Preview và progress board. Parent-approval witness là `poc1-a2-6-parent-approval-not-captured.*`; Excel application witness là `poc1-a2-8-excel-open-not-captured.md` |
| PoC2 A2.2–A2.7 + A2.10 consolidated rehearsal | 2026-08-24 | `a952178` (product files same as `poc-demo-1`) | Node `v22.18.0` trong image; Codex in-app Browser 1280×720; `parent-demo` + `unit-a-demo`; kỳ `2026-03` và `2026-09` | **PASS có điều kiện** | `poc2-a2-2-*` đến `poc2-a2-7-*` và `poc2-a2-10-*`: Unit A đi qua return/resubmit/owner approval; parent gửi → nhận → phê duyệt hồ sơ hợp nhất khi B/C còn nháp; báo cáo vẫn `1/4`/`Chờ đủ đơn vị`; board mặc định `2026-09`, đổi sang `2026-03` cho thấy hoạt động. Thời gian đi bộ B/C **N/A** vì điều kiện phải đi bộ không xảy ra; không có witness cho A2.8/A2.9 trong round này |
| UAT E2E A–E: 3 unit + parent UNIT + consolidated refresh | 2026-08-24 | `be94764` | Node `v22.18.0` trong image; Codex in-app Browser 1280×720; WPS Office + Preview; kỳ `2026-03` | **PASS có finding** | `e2e-*`: A/B/C duyệt đúng số liệu; parent UNIT duyệt; C1 không pin, C2 pin đủ 3, C3 B35 = `7.000.000.000`, C5 parent `Đã phê duyệt`; D1 `4 / 4`, tổng tháng 03 `1.571.002.024 VND`; E1/E2/E3/E4 đạt. Empty-comment refusal chỉ quan sát được ở UNIT_A; B/C có số dư trên định mức nên gửi thẳng `Đã nộp`, không có prompt giải trình — không đổi số liệu để ép control |
| PoC demo 2: D65 + redesigned desktop UX | 2026-08-28 | `poc-demo-2` (`84caf1c`) | Node `v22.18.0` trong image; Codex in-app Browser 1440×900; kỳ `2026-03` | **PASS** | Exact-SHA rehearsal: D65 chặn `0/3`; delivery path chặn partial `2/3` bằng HTTP 409; A/B/C và parent UNIT được duyệt; refresh pin đúng ba child v1; consolidated được duyệt; `DEBT_PLAN` nhận số; provenance có `closing-balance`; Excel/PDF tải được; dashboard `5 DRAFT / 5 APPROVED`; báo cáo `4 / 4`, tổng `1.572.002.024 VND`; sticky `Đơn vị` đọc trọn khi cuộn ngang. Xem `REPORT-POC-DEMO-2-2026-08-28.md` |

**Hai dòng đó đã xanh — cập nhật 18/08/2026.** Bản PDF đã được mở bằng mắt
nhiều lần và đọc đúng (`/MEMORY.md`); ba tài khoản còn lại đã đăng nhập bằng
trình duyệt trong lượt e2e bốn vai. Các dòng bằng chứng nằm ngay dưới. Giữ đoạn
này để lần sau không phải đoán — và để nhớ rằng bảng này **đã lạc hậu hai lần**,
cả hai lần theo hướng *giấu tiến độ*, khiến người chuẩn bị họp nói ít hơn sự
thật hoặc chạy lại một lượt đã chạy.

Các ô "founder" ở trên ghi theo báo cáo UAT của founder; nếu build thực tế
founder đi qua khác commit ghi trong bảng thì sửa cột commit, đừng sửa cột
PASS/FAIL.

Khi một witness fail, giữ đúng label, ô, raw/display value, HTTP status hoặc
filename. Không đổi expected value chỉ để làm bảng PASS.

## D65 — khóa tính đầy đủ của hồ sơ hợp nhất (`poc-demo-2` và pilot)

Phần này áp dụng cho `poc-demo-2` và pilot. Nó không thay đổi lịch sử của
`poc-demo-1`, nhưng là chốt hiện hành cho mọi lượt diễn trên PoC 2: hồ sơ hợp
nhất thiếu pin không được gửi duyệt hoặc phê duyệt.

Điều kiện chạy: `CASHFLOW_DEMO`, kỳ dẫn xuất `2026-09`, Codex in-app Browser
mặc định (ảnh full-page rộng 1280px), parent `parent-demo` (màn hình hiển thị
Nguyễn Văn An), và ba tài khoản chủ sở hữu `unit-a-demo`, `unit-b-demo`,
`unit-c-demo`. Demo được reset sạch bằng `demo-up.sh`; không sửa số liệu để
ép đường đi.

| Bước pilot | Thao tác và kết quả đã thấy | Witness |
|---|---|---|
| D65.1 | Parent mở hồ sơ hợp nhất bản nháp: `Tạm tính · 0/3 đơn vị đã phê duyệt`; danh sách thiếu `UNIT_A`, `UNIT_B`, `UNIT_C`; chưa có hành động gửi duyệt hợp pháp | `d65-screenshots/d65-step1-parent-consolidated-0-of-3.png` |
| D65.2 | Sau khi `unit-a-demo` nộp và tự phê duyệt, parent bấm `Làm mới dữ liệu hợp nhất`: `Tạm tính · 1/3`; `UNIT_A · phiên bản 1` được đưa vào, B/C còn thiếu; gửi duyệt vẫn bị chặn | `d65-screenshots/d65-step2-parent-consolidated-1-of-3-blocked.png` |
| D65.3 | Sau khi B và C cũng được chủ sở hữu tự phê duyệt, parent quay lại: `Đủ 3/3 đơn vị · Cần làm mới dữ liệu hợp nhất`; A đã pin, B/C hiện `Đã phê duyệt` nhưng chưa pin | `d65-screenshots/d65-step3-parent-consolidated-3-of-3-needs-refresh.png` |
| D65.4 | Parent bấm làm mới: `Đã pin 3/3 đơn vị · Sẵn sàng gửi duyệt`; ba dòng đúng `UNIT_A`, `UNIT_B`, `UNIT_C`, mỗi dòng phiên bản `1`; danh sách thiếu ghi `Không còn đơn vị thiếu hồ sơ.` | `d65-screenshots/d65-step4-parent-consolidated-ready-3-of-3.png` |
| D65.5 | Parent `Gửi duyệt` → `Nhận xử lý` → `Phê duyệt`; màn hình cuối là `Đã phê duyệt`, người phê duyệt `Nguyễn Văn An`, và vẫn hiển thị ba pin phiên bản 1 / `3/3` | `d65-screenshots/d65-step5-parent-consolidated-approved-3-of-3.png` |

Kết luận pilot: trạng thái hợp nhất được giữ hiển thị từ `DRAFT`, dữ liệu một
phần được xem nhưng không thể gửi duyệt; đủ phê duyệt vẫn cần thao tác làm mới
tường minh; chỉ tập pin hiện hành, đúng `hv_id`, đủ và chính xác mới mở gửi và
phê duyệt. Chốt approval đã được chạy bằng UI thật ở bước D65.5.

Execution record D65: 2026-08-25, round base `ac68c0c`, runtime Node
`v22.18.0` trong image, Codex in-app Browser mặc định (full-page witnesses
1280px wide), PASS cho năm bước; stack disposable của worktree. Không có
export artefact nào được tạo hoặc commit.

Execution record PoC 2: 2026-08-28, exact SHA `84caf1c`, all four CI jobs
green in run `33136668166`, Codex in-app Browser 1440×900. D65, redesigned
desktop screens, cross-template values, provenance and both downloads passed;
see `REPORT-POC-DEMO-2-2026-08-28.md`. WPS Office and Preview were not reopened
in this rehearsal; the founder had already inspected both downloaded formats.

## F57 — mở phiên bản mới từ hồ sơ đã phê duyệt

Execution record: 2026-09-03, worktree branch `feature/f57-new-version` (F57
round), Node `v22.18.0`, Codex in-app Browser 1280×720, stack riêng của
worktree từ `./tools/demo-up.sh`, tài khoản `unit-c-demo`, `CASHFLOW_DEMO`, kỳ
`2026-03`. Không có thao tác database tay trong luồng revision.

Lần thử đầu mở hồ sơ seed tháng 01 đã phê duyệt. Hồ sơ đó hiển thị đúng trạng
thái read-only, nhưng approval mới bị server từ chối `VALUE_INVALID` tại
`Dòng tiền!B21` vì seed không có fact `CASH_LOAN_PRINCIPAL` cho tháng 01. Đây là
giới hạn của fixture seed tháng 01, không phải lý do để nới verifier. Reset lại
demo và chạy cùng luồng trên tháng 03, nơi các locked source facts đã đủ.

| Bước | Kết quả nhìn thấy | Witness |
|---|---|---|
| F57.1 | Chủ sở hữu đưa predecessor tháng 03 từ `Bản nháp` qua gửi duyệt, nhận xử lý và phê duyệt; v1 hiển thị `Đã phê duyệt`, hạn `09/03/2026`, B7 gốc để trống | [`f57-v1-original.jpg`](f57-screenshots/f57-v1-original.jpg) |
| F57.2 | Bấm `Tạo bản sửa mới`; modal nói v1 được giữ nguyên, lý do là bắt buộc. Xác nhận khi để trống hiện `Vui lòng nhập lý do mở phiên bản mới.`; lý do hợp lệ mở v2 `Bản nháp` | [`f57-revision-modal.jpg`](f57-screenshots/f57-revision-modal.jpg), [`f57-revision-reason-required.jpg`](f57-screenshots/f57-revision-reason-required.jpg) |
| F57.3 | v2 hiển thị `Phiên bản 2 được mở từ phiên bản 1 đã phê duyệt.`, ngày mở `09:14 03/09/2026` cạnh hạn kế thừa; B7 đổi từ trống thành `500.000.000`, B12 đổi thành `500.000.000` | [`f57-v2-approved.jpg`](f57-screenshots/f57-v2-approved.jpg), [`f57-v2-value.jpg`](f57-screenshots/f57-v2-value.jpg) |
| F57.4 | Submit v2 cần và nhận comment giải trình cho các tháng còn thiếu hụt; sau `Nhận xử lý` → `Phê duyệt`, v2 là `Đã phê duyệt`, phiên bản đã phê duyệt là `2` | [`f57-v2-approved.jpg`](f57-screenshots/f57-v2-approved.jpg) |
| F57.5 | Tab lịch sử đọc `Mở phiên bản 2 từ phiên bản 1 đã phê duyệt`, giữ lý do revision và các event submit/approve | [`f57-revision-history.jpg`](f57-screenshots/f57-revision-history.jpg) |
| F57.6 | Quay lại v1: vẫn `Đã phê duyệt`, không có action, biểu mẫu chỉ xem; B7 vẫn trống, chứng minh số gốc không bị sửa | [`f57-v1-original.jpg`](f57-screenshots/f57-v1-original.jpg) |

Kết luận browser: PASS cho luồng được yêu cầu. Dòng F57.2 có hai trạng thái
trong một bước (modal và empty-reason guard); cả hai đã được kiểm bằng DOM thật,
nhưng không lưu ảnh riêng để tránh ghi một capture dưới hai tên bước.

## poc-demo-3 — full CTO-requested E2E walk

Execution record: 2026-09-04, exact tag `poc-demo-3`, SHA
`ae52a83934d347c3fbe65a448250401e35752845`, isolated worktree, and a disposable
Compose stack started by `./tools/demo-up.sh`. The preflight passed with API-image
Node `v22.18.0`, API and web healthy, and the real issuance contract for
`2026-03` plus the derived `2026-10` period (20 seeded submissions before the
revision flow). Browser: Codex in-app Browser, content viewport `690 x 835`
CSS pixels at devicePixelRatio 2; an initial Playwright Chromium smoke check was
also run at `1280 x 720`. URL: `http://localhost:8080/`.

**Machine verdict: `INCOMPLETE — NO-GO for full script sign-off`.** Every
executable A–D and E control below passed, with the findings noted. C5 could not
reach its required state because the script creates and approves Unit A version
2 before approving the consolidation, then asks for a child version newer than
the already-pinned version without instructing a version 3. E2's UI denial passed;
the direct role-specific API call was not independently verified because the
public Keycloak client rejects the password grant (`unauthorized_client`).

The Codex in-app runtime emitted one inline capture under each exact label
`A1`–`A8`, `B1`–`B9`, `C1`–`C5`, `D1`–`D5`, and `E1`–`E7`. It does not expose a
filesystem screenshot-save operation, so those inline captures are not a durable
PNG handoff; this is a delivery limitation, not silently treated as file proof.
The independently checked export artifacts are
[`tide-export.xlsx`](/private/tmp/tide-qa-poc3-evidence/tide-export.xlsx),
[`tide-export.pdf`](/private/tmp/tide-qa-poc3-evidence/tide-export.pdf), and the
rendered [`tide-export-preview.png`](/private/tmp/tide-qa-poc3-evidence/tide-export-preview.png).

| Step | Result | What was observed |
|---|---|---|
| A1 | PASS | Profile card showed `Người lập đơn vị`, Unit A / `UNIT_A`. |
| A2 | PASS | March Unit A draft was editable; customer-receipt input was `1.000.000.000`, the warning changed from six to five months, and the derived total was later checked as `1.000.000.000`. |
| A3 | PASS | `Gửi duyệt` required the below-minimum explanation; a real explanation was accepted and the submission entered `Đã nộp`. |
| A4 | PASS | After submission, the preparer saw no approval action. |
| A5 | PASS | The preparer saw no return path. |
| A6 | PASS | Unit approver saw `Nhận xử lý`, then `Phê duyệt`. |
| A7 | PASS | Unit A became `Đã phê duyệt`; approval record named `Trần Thị Bình`. |
| A8 | PASS | Unit approver had no `Tạo bản sửa mới` action. |
| B1 | PASS | `parent-demo` saw `Tạo bản sửa mới` on approved Unit A v1. |
| B2 | PASS | Blank revision reason was rejected with `Vui lòng nhập lý do mở phiên bản mới.` |
| B3 | PASS | A real reason opened Unit A version 2 as `Bản nháp`, owned by Unit A. |
| B4 | PASS | v2 preserved the v1 due date `09/03/2026` and showed opening time `09:32 04/09/2026`. |
| B5 | PASS | History recorded opening v2 from approved v1 and retained the entered reason. |
| B6 | PASS | Unit A preparer saw an editable v2 prefilled from v1. |
| B7 | PASS | Customer receipt changed to `2.000.000.000`; v2 was submitted. |
| B8 | PASS | v2 was approved by `Trần Thị Bình`. |
| B9 | PASS | v1 stayed approved/read-only; the browser and DB both showed original B7 `1.000.000.000`. |
| C1 | PASS | Consolidation showed `1/3`, listed Unit B/C as drafts, and exposed no submit action. |
| C2 | PASS | After B/C approval, refresh pinned `UNIT_A v2`, `UNIT_B v1`, `UNIT_C v1`; submit became available. |
| C3 | PASS | Consolidation submit → receive → approve completed; the record showed 3/3 pinned units and parent approval. |
| C4 | PASS | Unit A `DEBT_PLAN` showed linked cash-flow values: B4 `6.110.998.990`, B5 `5.000.001.013`, B6 `0`. |
| C5 | KHÔNG CHỤP ĐƯỢC | The approved consolidation already pinned/currently held Unit A v2, so no newer child version existed to trigger the requested notice. Creating v3 would be an extra mutation outside the script. |
| D1 | PASS | UI reported `Đã tạo tệp.`; export row was `DONE`; MinIO held a 10,743-byte Excel 2007+ file, and `unzip -t` passed with expected values. |
| D2 | PASS | UI reported `Đã tạo tệp.`; MinIO held a 17,684-byte PDF; `pdfinfo`, `pdftotext`, and visual rendering passed. |
| D3 | PASS WITH FINDING | A source-bound calculated cell listed `closing-balance` 4,100,000,000 plus `late-closing-adjustment` 11,000,000. Generic formula cells B12/B26 showed no precedent list. |
| D4 | PASS | Parent report distinguished `Chưa báo cáo` from `0 VND`; partial coverage showed `3 / 4` and total `Chờ đủ đơn vị`. |
| D5 | PASS | Switching to October changed the report to `0 / 4` with all rows `Chưa báo cáo` and October–March headers. |
| E1 | PASS | Unit A approver list contained only Unit A dossiers; Unit B was not visible. |
| E2 | PASS (UI) | Unit A preparer saw a read-only approved dossier with no approval action. Direct probe returned HTTP 401 `REQUEST_CONTEXT_INVALID` after Keycloak refused the password-grant token; this is not a role-specific API witness. |
| E3 | PASS | Unit A approver had no revision action on its own approved dossier. |
| E4 | PASS | Parent could open Unit A v1 but saw read-only cells and no direct-edit path. |
| E5 | PASS | Unit A v1 remained approved/read-only after v2 existed and exposed no action. |
| E6 | PASS | An October consolidation at `0/3` showed drafts A/B/C, no `Gửi duyệt`, and only `Lưu bản nháp`. |
| E7 | PASS | Blank below-minimum explanation was rejected with `Vui lòng nhập nhận xét giải trình trước khi gửi duyệt.`; state stayed draft. |

### Findings and anomalies

1. The C5 precondition is unreachable in the prescribed order. To prove the
   stale-approved-consolidation notice, the script must either run C3 before B,
   or explicitly create a new Unit A version after C3. No extra version was
   created during this run.
2. At the narrow Codex Browser viewport, one coordinate used while locating B7
   initially edited B6. B6 was cleared and saved; the final DB check found no B6
   value, v1 B7 remained `1000000000`, and v2 B7 was `2000000000`. This is both a
   recovered operator error and a small-screen usability risk.
3. After saving v2, the source panel briefly displayed the prior B7 value until
   reload, although the grid and persisted DB value were correct.
4. Consolidation wording is confusing: before refresh, an approved but unpinned
   Unit A appeared in the missing list while the header said no unit was pinned.
   The counts and codes were correct, but the labels invite a false reading.
5. D3 proves provenance for a source-bound cell, not generic formula precedents.
   Formula cells B12 and B26 displayed `Liên kết của ô này không có nguồn số
   liệu.`; the existing product path therefore does not provide full precedent
   provenance.
6. The browser's Blob download path produced no new host `Downloads` file in the
   Codex runtime. The server-side artifacts were independently read from MinIO,
   structurally validated, text-checked, and visually rendered; Excel/WPS and
   Preview were not launched in this run.
7. The host `fnm` setup printed permission warnings while selecting Node. The
   acceptance runtime was verified inside the API image, not inferred from that
   host warning.
8. A separate `k3d-tide-f60` cluster appeared during the run at
   `2026-09-04T03:04:43Z`; it was not created by this QA flow and was left
   untouched as shared/out-of-scope infrastructure.

Teardown: `./tools/demo-down.sh` completed successfully; the `tide-qa-poc3`
containers, network, and named volumes were removed, the QA worktree was removed,
no matching `tsx.*src/main.ts` / `node.*apps/api` process remained, and the
primary checkout was not reset. The only intentional post-run change is this
UAT record; no source code was changed.

Post-run repository verification on the primary checkout: `pnpm lint` and
`pnpm typecheck` passed. `pnpm -r --if-present test` was not a clean repository
gate because the database package tried to connect to `127.0.0.1:5432` after the
disposable demo had been torn down (`EPERM`); its 76 database tests were skipped
or failed at setup, while the calc-engine and shared-package tests completed.
No database was restarted merely to turn this UAT cleanup condition green.

## poc-demo-3 — second CTO-requested E2E walk (v2, C before B)

Execution record: 2026-09-04, the second run of `founder docs/QA-E2E-POC3.md`
v2. This supplements the preceding run; it does not replace it. The preceding
run found no product defect. This run covers A for all three units, C1-C4, the
full B1-B9 revision path, C5 after B, and E2 with the corrected token client.

**Capture limitation:** the Codex Browser runtime used for this run can emit
screenshots inline but cannot save them to filesystem files. I therefore emitted
inline captures under the step labels below and do not claim them as PNG files.
The repeated B/C unit-A walks are additionally supported by fresh accessibility
state and the final database readback.

**Environment:** date `2026-09-04`; latest `main` at run start and end was
`c1f6ced4968997e214c93f8d562d3622fad0a9fa`; the disposable QA worktree was
detached at tag `poc-demo-3`, exact SHA
`ae52a83934d347c3fbe65a448250401e35752845`; URL printed by `demo-up.sh` was
`http://localhost:8080/`; the API image preflight reported Node `v22.18.0`.
Browser: Codex in-app Browser, outer window `1466 x 921`, content viewport
`690 x 835` CSS pixels, devicePixelRatio `2`. The host `fnm use` still printed
permission warnings, so host Node was not used as the acceptance runtime.

**Machine verdict: `PASS WITH FINDINGS` for the requested second-run scope.**
All requested functional paths completed. C2 pinned all three child versions at
v1, B9 preserved the original v1 figure after v2 approval, C5 detected the
newer child while retaining the pinned v1 data, and E2 was denied with a token
issued by `tide-api`. D and the remaining E controls were not rerun because the
first run passed them and this run found no abnormality requiring a rerun.

| Step | Result | What was observed |
|---|---|---|
| A1 | PASS | `unit-a-preparer-demo` profile showed `Người lập đơn vị`, Unit A / `UNIT_A`. |
| A2 | PASS | Unit A March draft was editable. B7 `Thu từ khách hàng` was set to `1.000.000.000`; the derived operating total became `1.000.000.000`, and the below-minimum warning reduced from six months to five. |
| A3 | PASS | `Gửi duyệt` required the below-minimum explanation; a real explanation was accepted and the dossier became `Đã nộp`. |
| A4 | PASS | The preparer had no approval action after submission. |
| A5 | PASS | The preparer had no return path. |
| A6 | PASS | `unit-a-demo` received the submission and then saw `Phê duyệt`. |
| A7 | PASS | Unit A v1 became `Đã phê duyệt`; approval record named `Trần Thị Bình`. |
| A8 | PASS | The unit approver had no `Tạo bản sửa mới` action. |
| A — UNIT_B | PASS | Unit B preparer submitted March v1 with the required explanation; `unit-b-demo` approved it as v1. |
| A — UNIT_C | PASS | Unit C preparer submitted March v1 with the required explanation; `unit-c-demo` approved it as v1. |
| C1 | PASS | Parent saw `1/3` approved, Unit B/C drafts listed, and no submit path. |
| C2 | PASS | After B/C approval and refresh, UI showed `Đã pin 3/3 đơn vị · Sẵn sàng gửi duyệt`: `UNIT_A · phiên bản 1`, `UNIT_B · phiên bản 1`, `UNIT_C · phiên bản 1`. No child was v2. |
| C3 | PASS | Parent submit → receive → approve completed; the consolidated v1 record showed 3/3 pinned units and parent approval. |
| C4 | PASS | Unit A `DEBT_PLAN` showed linked values: B4 `5.110.998.990`, B5 `5.000.001.013`, B6 `0`. |
| B1 | PASS | Parent opened approved Unit A v1 and saw `Tạo bản sửa mới`; the pre-revision customer-receipt witness was B7 `1.000.000.000`. |
| B2 | PASS | Blank revision reason was refused with `Vui lòng nhập lý do mở phiên bản mới.` |
| B3 | PASS | The entered reason opened Unit A-owned version 2 as `Bản nháp`; UI said it was opened from approved v1. |
| B4 | PASS | v2 preserved due date `09/03/2026` and showed opening time `12:27 04/09/2026`; the old period was correctly overdue. |
| B5 | PASS | History recorded opening v2 from approved v1 and retained the exact entered reason. |
| B6 | PASS | Unit A preparer saw an editable v2 with v1 values already present. |
| B7 | PASS | B7 changed to `2.000.000.000`; the corrected v2 was submitted. |
| B8 | PASS | v2 became `Đã phê duyệt`, with approval by `Trần Thị Bình`. |
| B9 | PASS | Returning to v1 showed `Đã phê duyệt`, read-only, no workflow action, and B7 remained `1.000.000.000`. DB readback matched v1 `1000000000` and v2 `2000000000`. |
| C5 | PASS | Approved consolidation retained `UNIT_A · phiên bản 1 · đã có phiên bản mới hơn`, while the correct CHILDREN witness B35 showed `1.000.000.000 VND` from `receipts`; Unit A v2 held `2.000.000.000`. |
| E2 | PASS (denied) | Preparer UI showed no approval action. With a password-grant token issued by `client_id=tide-api`, direct approve was refused HTTP `409`, code `ILLEGAL_TRANSITION`; it was not `REQUEST_CONTEXT_INVALID`. Because the target was already approved, the state-machine check ran before the role check, so this is a direct-denial witness, not a role-specific 403. |

### Second-run findings and anomalies

1. At the narrow browser viewport, the first B7 keyboard entry appended to the
   existing draft value instead of replacing it, producing a malformed large
   number. I corrected it with select-all, verified the visible cell as
   `2.000.000.000`, saved, and the final DB value was correct. This was an
   operator/input interaction anomaly, not a persisted product defect.
2. On the first Unit B `Nhận xử lý` click, the state did not change within the
   observed wait; a fresh retry succeeded. No data or state corruption followed.
3. While v2 was still a draft, its source panel continued to describe the
   approved v1 fact even though the editable grid showed the draft 2-billion
   overlay. After v2 approval, the source panel correctly listed current 2
   billion and prior 1 billion values. This is an observability nuance, not a
   final-data failure.
4. The C5 numeric witness is B35, the deliberate `CHILDREN` binding
   (`Thu từ khách hàng · đơn vị con`), not B7, which is the unit-owned input
   cell. The browser and read-only API detail both showed B35 as
   `1.000.000.000 VND` after Unit A v2 existed.

Final DB state: parent consolidation v1 and Unit B/C v1 were `APPROVED`; Unit
A v1 and v2 were both `APPROVED`, with v2 current and v1 superseded. The
consolidation input rows were exactly Unit A v1, Unit B v1, and Unit C v1.
The machine-readable direct E2 refusal is
[`e2-direct-approve.json`](/private/tmp/tide-qa-poc3-v2-evidence/e2-direct-approve.json);
the read-only C5 detail receipt is
[`c5-consolidation-detail.json`](/private/tmp/tide-qa-poc3-v2-evidence/c5-consolidation-detail.json).

Teardown: `./tools/demo-down.sh` completed successfully; QA containers,
network, and named volumes were removed; the QA worktree was removed; ports
5432, 8080, 8081, and 9000 were free; no matching `tsx.*src/main.ts` /
`node.*apps/api` process remained; no k3d cluster or registry remained. No
source code was changed. The only intentional repository change is this
appended UAT section.

## QA E2E PoC 4 — exact `poc-demo-3` walk

**Run date:** 2026-09-08. **Required SHA:** `ae52a83`; actual worktree SHA:
`ae52a83934d347c3fbe65a448250401e35752845`. **Runtime:** Node `v22.18.0`
(the demo preflight and the selected shell both printed this). **Browser:**
Codex Browser on the Chrome extension tab, URL `http://localhost:8080/`.
The measured browser viewport was `1470 × 835` CSS px, device pixel ratio 2;
the height is below the scenario's recommended `1440 × 900` because this
Codex Browser surface could not provide a 900px-high window. The run therefore
records the actual size rather than claiming the recommended viewport.
Derived demo period was `2026-10`.

Codex Browser emitted screenshots inline but could not save them as files in
this run. That limitation is stated once here; every image witness below is
therefore named `<step>-not-captured` and the text is the actual observation.
No source code or workbook file was changed. The only data changes are the
ordinary QA actions described below.

### A — two roles inside each unit

| Step | Result | What was observed |
|---|---|---|
| A1 — UNIT_A | PASS | `unit-a-preparer-demo` showed `F58 Preparer Alpha`, `Đơn vị A / UNIT_A`, `Người lập đơn vị`. The list contained five rows, including the seeded January row, which was not opened. Witness: `A1-not-captured`. |
| A2 — UNIT_A | PASS | March `CASHFLOW_DEMO` was editable. After entering `1.000.000.000` into B7, the visible value was correct and the below-minimum warning reduced to April–August. Select-all before typing was required. Witness: `A2-not-captured`. |
| A3 — UNIT_A | PASS | `Gửi duyệt` required a comment and named April–August. The entered explanation was accepted and the state became `Đã nộp`. Witness: `A3-not-captured`. |
| A4 — UNIT_A | PASS | The preparer had no approval action; the action panel said `Không có bước xử lý khả dụng với vai trò hiện tại.` Witness: `A4-not-captured`. |
| A5 — UNIT_A | PASS | The preparer had no return path. Witness: `A5-not-captured`. |
| A6 — UNIT_A | PASS | `unit-a-demo` saw `Nhận xử lý`, then `Phê duyệt`. Witness: `A6-not-captured`. |
| A7 — UNIT_A | PASS | The dossier became `Đã phê duyệt`; the approval record named `Trần Thị Bình`, version 1. Witness: `A7-not-captured`. |
| A8 — UNIT_A | PASS | The Unit A approver had no revision action. Witness: `A8-not-captured`. |
| A1–A8 — UNIT_B | PASS | The preparer list had five rows; the seeded January returned row was not opened. B7 was set to `1.000.000.000`; the submit explanation named July–August; `unit-b-demo` received and approved version 1 as `Lê Văn Cường`; no revision action was present. Witnesses: `A-UNIT_B-1-not-captured` through `A-UNIT_B-8-not-captured`. |
| A1–A8 — UNIT_C | PASS | The preparer list had six rows; seeded January/February rows were not opened. B7 was set to `1.000.000.000`; no explanation was required for this unit; `unit-c-demo` received and approved version 1 as `Phạm Thị Dung`; no revision action was present. Witnesses: `A-UNIT_C-1-not-captured` through `A-UNIT_C-8-not-captured`. |

### C — consolidation before revision

| Step | Result | What was observed |
|---|---|---|
| C1 | KHÔNG CHỤP ĐƯỢC | The requested `1/3` pre-approval state was no longer reachable: the scenario requires completing the A flow for A, B and C before entering C, so all three were already approved. Before refresh, the actual parent screen showed `3/3` approved, no pins, and `Cần làm mới dữ liệu hợp nhất`. This is a scenario-order contradiction, not a product failure; no rollback or extra version was created. Witness: `C1-not-captured`. |
| C2 | PASS | Refresh showed `Đã pin 3/3 đơn vị · Sẵn sàng gửi duyệt` and exactly `UNIT_A · phiên bản 1`, `UNIT_B · phiên bản 1`, `UNIT_C · phiên bản 1`. Witness: `C2-not-captured`. |
| C3 | PASS | Parent submitted with the required explanation, received and approved the consolidated March dossier. The approval record named `Nguyễn Văn An`; the three v1 pins remained visible. Witness: `C3-not-captured`. |
| C4 | PASS | The Unit A March `DEBT_PLAN` showed linked values B4 `5.110.998.990`, B5 `5.000.001.013`, B6 `0`. An initial navigation to the consolidated DEBT_PLAN was corrected by returning to the list and opening Unit A; no product state was changed. Witness: `C4-not-captured`. |
| C5 | FAIL — brief witness mismatch | After Unit A v2 was approved with B7 `2.000.000.000`, the signed consolidated report still showed the pinned child set A/B/C v1 and the `CHILDREN` cell B35 (`Thu từ khách hàng · đơn vị con`) as `3.000.000.000 VND`, not the brief's stated `1.000.000.000 VND`. The source panel listed three live `1.000.000.000` inputs, one for each pinned child. The immutability property itself held: v2's 2bn was not included, so the pinned result stayed 3bn rather than becoming 4bn. This is a specification/fixture inconsistency to resolve, not evidence that the signed report changed. Witness: `C5-not-captured`. |

The C5 cross-check came from read-only SQL as well as the browser: Unit A v1,
Unit B v1 and Unit C v1 were the three `consolidation_input` rows; their B7
values were 1bn each. Unit A v2 was current with B7 2bn.

### B — revise an approved unit dossier

| Step | Result | What was observed |
|---|---|---|
| B1 | PASS | Parent saw `Tạo bản sửa mới` on approved Unit A v1. Witness: `B1-not-captured`. |
| B2 | PASS | Confirming with an empty reason was refused with `Vui lòng nhập lý do mở phiên bản mới.` Witness: `B2-not-captured`. |
| B3 | PASS | The valid reason opened version 2 as `Bản nháp`, owned by `Đơn vị A`; the screen said it was opened from approved v1. Parent could view but not edit the grid. Witness: `B3-not-captured`. |
| B4 | PASS | v2 retained the v1 due date `09/03/2026`; opening time was `12:06 08/09/2026`. Because the due date is past, the old-period dossier reads overdue as specified. Witness: `B4-not-captured`. |
| B5 | PASS | History showed `Mở phiên bản 2 từ phiên bản 1 đã phê duyệt` and the exact reason `Cập nhật dự báo thu khách hàng theo kế hoạch mới.` Witness: `B5-not-captured`. |
| B6 | PASS | `unit-a-preparer-demo` saw an editable v2 grid with B7 prefilled as `1.000.000.000`. Witness: `B6-not-captured`. |
| B7 | PASS | B7 was replaced with `2.000.000.000`; after the queued cell save completed, the dossier was submitted as v2. Witness: `B7-not-captured`. |
| B8 | PASS | `unit-a-demo` received and approved v2; the approval record named `Trần Thị Bình`, version 2. Witness: `B8-not-captured`. |
| B9 | PASS | Returning to v1 showed `Đã phê duyệt`, read-only, no action, and B7 still `1.000.000.000`. Read-only SQL confirmed v1 B7 `1000000000` and v2 B7 `2000000000`. Witness: `B9-not-captured`. |

### D — exports, sources and report

| Step | Result | What was observed |
|---|---|---|
| D1 | KHÔNG CHỤP ĐƯỢC — application-open witness | The real export path completed XLSX with a `DONE` export row and MinIO object `f691a6e2-0904-4cba-ad71-05958aadf71e.xlsx` (10 KiB). The browser showed `Đã tạo tệp.` This run did not open the object in Excel/WPS, so it does not claim the application-open and visual-number witness. |
| D2 | KHÔNG CHỤP ĐƯỢC — application-open witness | The real export path completed PDF with a `DONE` export row and MinIO object `29beeac0-edc0-4f49-83f4-82b64fa65dd3.pdf` (17 KiB). The browser showed `Đã tạo tệp.` This run did not open the object in Preview/WPS, so it does not claim the application-open and visual-number witness. |
| D3 | PASS | Selecting B35 opened `Nguồn hình thành số liệu`; it showed B35 `3.000.000.000 VND` and three 1bn input components. Witness: `D3-not-captured`. |
| D4 | PASS | Parent `Báo cáo` showed `Thanh khoản toàn Tổng công ty`, `3 / 4` reported, numeric approved unit rows, and `Chưa báo cáo` for the parent row; zero and missing were visibly distinct. Witness: `D4-not-captured`. |
| D5 | PASS | Switching the report filter to `Tháng 10/2026` changed the headers to October 2026–March 2027 and the report status to `0 / 4`, with all four rows `Chưa báo cáo`. Witness: `D5-not-captured`. |

### E — refusal paths

| Step | Result | What was observed |
|---|---|---|
| E1 | PASS | The Unit A approver's list contained six UNIT_A dossiers only; no Unit B dossier was visible. Witness: `E1-not-captured`. |
| E2 | PASS | The first direct call while the dossier was still `Đã nộp` returned the expected state-machine control `409 ILLEGAL_TRANSITION`; after the Unit A approver moved it to `Đang xử lý`, the same direct preparer-token POST to `/api/submissions/c2268289-a7ad-446b-9558-d5512511499a/approve` returned `HTTP 403` with `{"error":{"code":"UNAUTHORISED",...}}`. This is the correct role-gate witness. Witness: `E2-not-captured`; the actual curl output is recorded below. |
| E3 | PASS | Unit A approver opened its own approved v2 and had no revision button or available action. Witness: `E3-not-captured`. |
| E4 | PASS | In the parent revision flow, the parent could open v2 but the grid was `Chỉ xem`; the parent did not receive an edit path. Witness: `E4-not-captured` (the parent v2 view from B3). |
| E5 | PASS | Unit A v1 remained approved and had no revision action after v2 existed. Witness: `E5-not-captured` (the B9 view). |
| E6 | PASS | The October consolidated draft showed `Tạm tính · 0/3 đơn vị đã phê duyệt`, listed A/B/C as drafts, and offered no send-for-approval action. Witness: `E6-not-captured`. |
| E7 | PASS | Sending the empty October Unit A draft without a comment opened the required explanation guard and named all six October 2026–March 2027 months. Witness: `E7-not-captured`. |

### Receipts and cross-check numbers

The direct E2 control output was:

```text
{"error":{"code":"ILLEGAL_TRANSITION","messageKey":"submission.error.illegalTransition","params":{}}}
HTTP_STATUS:409

{"error":{"code":"UNAUTHORISED","messageKey":"submission.error.unauthorised","params":{}}}
HTTP_STATUS:403
```

The export database/MinIO receipts were:

```text
XLSX  DONE  f691a6e2-0904-4cba-ad71-05958aadf71e.xlsx  10 KiB
PDF   DONE  29beeac0-edc0-4f49-83f4-82b64fa65dd3.pdf  17 KiB
```

Cross-check numbers requested by the scenario:

- B9: Unit A v1 B7 remained `1.000.000.000`; Unit A v2 B7 was
  `2.000.000.000`.
- C5: consolidated B35 was `3.000.000.000 VND`, with three pinned v1 inputs;
  the brief's 1bn witness is inconsistent with its own `CHILDREN` aggregation
  and the three 1bn unit inputs.
- C2: pinned child versions were exactly `UNIT_A v1`, `UNIT_B v1`, `UNIT_C v1`.

### Anomalies and cleanup

1. C1's requested `1/3` witness was unreachable after following the scenario's
   required order of approving all three units before C. It is recorded as
   `KHÔNG CHỤP ĐƯỢC`, not as a fabricated PASS.
2. C5's expected 1bn value is not compatible with a three-child `CHILDREN`
   sum. The observed 3bn value is the pinned v1 sum and correctly excludes the
   current 2bn v2 input; the scenario needs a founder ruling on the numeric
   witness.
3. The first E2 call deliberately recorded the `Đã nộp` control (409) before
   the approval-valid `Đang xử lý` call (403). This avoids confusing a state
   machine refusal with a role refusal.
4. The browser viewport height was 835px, below the recommended 900px. The
   actual viewport is recorded above; no result is silently presented as a
   1440×900 run.

Teardown completed after `./tools/demo-down.sh`: the QA worktree was removed;
`git worktree list` showed only the primary checkout and the unrelated
`TIDE-audit-integrity` worktree; `tools/agent/stray-processes.sh
/Users/zik/TIDE-qa-poc4` reported no processes; `docker compose ls --all`
reported no projects; no containers remained; ports 5432, 8080, 8081 and 9000
were free; and `k3d cluster list` / `k3d registry list` showed no clusters or
registries. One anonymous Docker volume named
`e7b66fe6f22c3f9f1d5be78d2b2473a818159012fa2adecc0a646205f05f4482` was
present before this run (created 2026-08-20), had no Compose label, and was
left untouched because it was not owned by this QA run.

**What could not be done:** durable screenshot files for any step, opening the
generated XLSX/PDF in Excel/WPS/Preview, and the scenario's unreachable C1
`1/3` witness. The C5 numeric witness also requires founder resolution because
the observed value contradicts the brief's stated expected number.

## QA E2E PoC 4.1 — exact `poc-demo-3` walk

**Run date:** 2026-09-08. **Required revision:** `poc-demo-3`; actual worktree
SHA: `ae52a83934d347c3fbe65a448250401e35752845`. **Runtime:** Node
`v22.18.0` in the demo preflight and in the selected QA shells. **Browser:**
Codex Browser on the Chrome extension tab, URL `http://localhost:8080/`.
The measured browser viewport was `1470 × 835` CSS px, device pixel ratio 2;
the runtime could not provide the recommended 900px height. WPS Office was
used for the required application-open checks on the downloaded XLSX and PDF.
The derived period was `2026-10`.

Codex Browser and WPS emitted screenshots inline but did not provide durable
image files in this run. That limitation is stated once here; every witness
below is therefore named `<step>-not-captured` and the prose is the actual
observation. No source file was changed. The only product data changes were
the QA workflow actions recorded below, and they were removed with the QA
database volume at teardown.

### A — two roles inside Unit A

| Step | Result | What was observed |
|---|---|---|
| A1 | PASS | `unit-a-preparer-demo` showed `F58 Preparer Alpha`, `Đơn vị A / UNIT_A`, and `Người lập đơn vị`. The list showed five Unit A dossiers; the seeded January dossier was not opened. Witness: `A1-not-captured`. |
| A2 | PASS | March `CASHFLOW_DEMO` was editable. B7 (`Thu từ khách hàng`) was replaced with `1.000.000.000`; the visible warning then covered April–August. The whole-cell replacement action was used before typing. Witness: `A2-not-captured`. |
| A3 | PASS | `Gửi duyệt` required an explanation for April–August. The explanation was accepted and the dossier became `Đã nộp`. Witness: `A3-not-captured`. |
| A4 | PASS | The preparer had no approval button; the action panel said `Không có bước xử lý khả dụng với vai trò hiện tại.` Witness: `A4-not-captured`. |
| A5 | PASS | The preparer had no return path. Witness: `A5-not-captured`. |
| A6 | PASS | `unit-a-demo` opened the submitted dossier and saw `Nhận xử lý`; after receiving it, `Phê duyệt` appeared. The first receive click completed without needing a repeat. Witness: `A6-not-captured`. |
| A7 | PASS | The dossier became `Đã phê duyệt`, version 1, and the approval record named `Trần Thị Bình`. Witness: `A7-not-captured`. |
| A8 | PASS | The Unit A approver had no `Tạo bản sửa mới` action. Witness: `A8-not-captured`. |

The v4.1 stop was obeyed here: only Unit A was approved before C1. Unit B
and Unit C were not touched until C2.

### C — consolidation before revision

| Step | Result | What was observed |
|---|---|---|
| C1 | PASS | Parent opened March consolidation with `Tạm tính · 1/3 đơn vị đã phê duyệt`. `UNIT_A · Đã phê duyệt` was listed; `UNIT_B · Bản nháp` and `UNIT_C · Bản nháp` were listed as missing. There was no send-for-approval path. Witness: `C1-not-captured`. |
| C2 | PASS | After the complete Unit B flow, B7 was `1.000.000.000` and the dossier was approved by `Lê Văn Cường`; after the complete Unit C flow, B7 was `1.000.000.000`, no explanation was required, and the dossier was approved by `Phạm Thị Dung`. Parent refresh then showed `Đã pin 3/3 đơn vị · Sẵn sàng gửi duyệt`, with exactly `UNIT_A · phiên bản 1`, `UNIT_B · phiên bản 1`, `UNIT_C · phiên bản 1`. Witnesses: `C2-not-captured`, `C2-UNIT_B-not-captured`, `C2-UNIT_C-not-captured`. |
| C3 | PASS | Parent submitted the consolidated March dossier with the required explanation, received it, and approved it. The approval record named `Nguyễn Văn An`; all three pinned children remained v1. Witness: `C3-not-captured`. |
| C4 | PASS | Unit A's March `DEBT_PLAN` was opened in read-only mode. B4 showed `5.110.998.990`, B5 `5.000.001.013`, and B6 `0`. Witness: `C4-not-captured`. |
| C5 | PASS | After Unit A v2 was approved, the consolidated dossier still showed the pinned v1 set, including `UNIT_A · phiên bản 1 · đã có phiên bản mới hơn`. Selecting B35 showed `3.000.000.000 VND`; the source panel listed three inputs of `1.000.000.000`. It did not become 4bn. Witness: `C5-not-captured`. |

### B — revise the approved Unit A dossier

| Step | Result | What was observed |
|---|---|---|
| B1 | PASS | Parent saw `Tạo bản sửa mới` on approved Unit A v1. Witness: `B1-not-captured`. |
| B2 | PASS | Confirming an empty reason was refused with `Vui lòng nhập lý do mở phiên bản mới.` Witness: `B2-not-captured`. |
| B3 | PASS | The valid reason `Cập nhật dự báo thu khách hàng theo kế hoạch mới.` created Unit A version 2 in `Bản nháp`; the page said it was opened from approved v1. Parent could not edit the grid. Witness: `B3-not-captured`. |
| B4 | PASS | Version 2 retained due date `09/03/2026` and showed opening time `13:29 08/09/2026`. The old-period dossier read as overdue, as specified. Witness: `B4-not-captured`. |
| B5 | PASS | History showed `Mở phiên bản 2 từ phiên bản 1 đã phê duyệt` and the exact reason entered in B3. Witness: `B5-not-captured`. |
| B6 | PASS | `unit-a-preparer-demo` saw an editable version 2 grid with B7 prefilled as `1.000.000.000`. Witness: `B6-not-captured`. |
| B7 | PASS | B7 was whole-cell replaced with `2.000.000.000`; after the queued save completed, the dossier became `Đã nộp` as version 2. Witness: `B7-not-captured`. |
| B8 | PASS | `unit-a-demo` received and approved version 2. The approval record named `Trần Thị Bình`. Witness: `B8-not-captured`. |
| B9 | PASS | Returning to version 1 showed `Đã phê duyệt`, read-only, no action, and B7 still `1.000.000.000`. Witness: `B9-not-captured`. |

### D — exports, sources and report

| Step | Result | What was observed |
|---|---|---|
| D1 | PASS | On the approved consolidated March dossier, the browser showed `Đã tạo tệp.` The export row was `DONE` and MinIO contained `bc1fd360-a0a3-4978-a4a8-4b841b07ed5d.xlsx` (10 KiB). The object was downloaded and opened in WPS Sheets. The browser's consolidated B7 was empty with source total `—`; the opened XLSX B7 was empty as well. Witness: `D1-not-captured`. |
| D2 | PASS | The browser showed `Đã tạo tệp.` for PDF; the export row was `DONE` and MinIO contained `a2ea5d68-334d-489e-b46d-067557d364b5.pdf` (17 KiB). The object was downloaded and opened in WPS PDF. The PDF rendered the empty B7 as a dash, matching the browser's empty value, and rendered the consolidated B35 as `VND 3,000,000,000`. Witness: `D2-not-captured`. |
| D3 | PASS | Selecting B35 opened `Nguồn hình thành số liệu`; it showed total `3.000.000.000 VND` and three 1bn input components. Witness: `D3-not-captured`. |
| D4 | PASS | Parent `Báo cáo` showed `Thanh khoản toàn Tổng công ty`, `3 / 4` reported, numeric approved-unit values, and `Chưa báo cáo` for the parent row. Zero values and missing values were distinct. Witness: `D4-not-captured`. |
| D5 | PASS | Changing the filter to `Tháng 10/2026` changed the headers to October 2026–March 2027, changed the count to `0 / 4`, and showed `Chưa báo cáo` for all four units. Witness: `D5-not-captured`. |

### E — refusal paths

| Step | Result | What was observed |
|---|---|---|
| E1 | PASS | The Unit A approver's list contained only UNIT_A dossiers (six rows after v2 existed); no Unit B dossier was visible or openable. Witness: `E1-not-captured`. |
| E2 | PASS | A fresh Unit A October dossier was submitted, then received so it was `Đang xử lý`. A direct call using the Unit A preparer token returned the role refusal below. Witness: `E2-not-captured`. |
| E3 | PASS | Unit A approver opened its own approved version 2 and had no revision action. Witness: `E3-not-captured`. |
| E4 | PASS | Parent could open the revision but the grid was `Chỉ xem`; there was no path for the parent to edit the numbers. Witness: `E4-not-captured`. |
| E5 | PASS | Unit A version 1 remained approved and had no revision action after version 2 existed. Witness: `E5-not-captured`. |
| E6 | PASS | Parent opened October consolidation and saw `Tạm tính · 0/3 đơn vị đã phê duyệt`; there was no send-for-approval path. At this point Unit A was `Đang xử lý` because it was the E2 fixture, while B and C remained drafts. Witness: `E6-not-captured`. |
| E7 | PASS | On the untouched Unit B October draft, the blank explanation confirmation was refused with `Vui lòng nhập nhận xét giải trình trước khi gửi duyệt.` The dossier remained `Bản nháp`. Witness: `E7-not-captured`. |

The actual corrected E2 response was:

```text
{"error":{"code":"UNAUTHORISED","messageKey":"submission.error.unauthorised","params":{}}}
HTTP_STATUS:403
```

### Receipts and cross-check numbers

The export receipts were:

```text
XLSX  DONE  bc1fd360-a0a3-4978-a4a8-4b841b07ed5d.xlsx  10 KiB
PDF   DONE  a2ea5d68-334d-489e-b46d-067557d364b5.pdf  17 KiB
```

The three requested cross-checks are:

- **B9:** Unit A v1 B7 stayed `1.000.000.000`; Unit A v2 B7 was
  `2.000.000.000`.
- **C5:** Consolidated B35 after flow B was `3.000.000.000 VND`, not
  `4.000.000.000`; its source panel contained three 1bn inputs.
- **C2:** The pinned child versions were exactly `UNIT_A v1`, `UNIT_B v1`,
  and `UNIT_C v1`.

### Rulings, anomalies and cleanup

1. **Ruling: use `poc-demo-3` as the revision.** — The v4.1 brief explicitly
   permits it and names `ae52a83`; this keeps the walk on the specified remote
   target. — If a reviewer required the unpushed internal main instead, this
   would be a target mismatch, not a product result.
2. **Ruling: export the approved consolidated dossier for D1/D2.** — It is an
   approved dossier and provides one consistent comparison for B7, B35 and the
   pinned report. Its B7 is intentionally empty, so the XLSX blank and PDF dash
   were compared with the browser's empty B7 rather than inventing a numeric
   witness. — If the founder intended a unit dossier specifically, the export
   path is still proven but a numeric B7 comparison would need a second export.
3. **Ruling: use Unit B's untouched October draft for E7.** — Unit A's October
   dossier had to remain under review to make E2 measure the role gate; Unit B
   exercises the same explanation guard without altering approved data. — If
   E7 was intended to use the same Unit A record, only the fixture identity
   differs; the refusal is the same.
4. **Anomaly: one diagnostic shell initially printed Node `v24.15.0`** because
   that shell omitted the required `fnm` selection. It was immediately rerun
   with `fnm use 22.18.0` and printed `v22.18.0`; the demo preflight also
   printed `v22.18.0`. No application build or acceptance observation used
   the wrong-node shell.
5. **Anomaly: the first direct E2 curl omitted the contract-required
   `submissionId` body and returned validation `400`.** The corrected call with
   the same path id in the JSON body returned the recorded `403 UNAUTHORISED`.
   This was a test-driver mistake, not a product result.
6. B7 replacement required whole-cell selection. The first click on the Unit A
   revision occurred while its queued cell save was still pending; after the
   save completed, the normal submit action became available and the flow
   completed. No duplicate state or data defect was observed.
7. No 7.5 race message was encountered naturally. That condition was not
   manufactured because the script says it is not a reliable manual action.

Teardown completed with `./tools/demo-down.sh`; it removed only the QA Compose
project's `tide-qa-poc4_postgres-data` and `tide-qa-poc4_minio-data` volumes.
The QA worktree was removed. `tools/agent/stray-processes.sh
/Users/zik/TIDE-qa-poc4` reported no processes. `docker compose ls --all`
returned `[]`; `docker ps` showed no containers; no `tide-qa-poc4` volume
remained; ports 5432, 8080, 8081 and 9000 were free; and `k3d cluster list`
and `k3d registry list` showed no entries. WPS and the two temporary downloaded
copies used for the application-open check were also closed/removed.

One unrelated anonymous Docker volume remained:
`e7b66fe6f22c3f9f1d5be78d2b2473a818159012fa2adecc0a646205f05f4482`, created
`2026-08-20T06:38:48Z`, with only the anonymous-volume label. It was not made
by this run and was left untouched.

**What could not be done:** durable per-step screenshot files. The browser and
WPS witnesses were displayed inline only; all step rows are explicitly marked
`-not-captured`. All scripted browser flows, the WPS application-open checks,
the corrected C1/C5 witnesses, and the refusal paths were reached. No product
defect was observed.

## M4b R2 — objective-register browser continuation (2026-09-13)

This is the browser continuation of the M4b R2 walk. The preceding part of the
walk had already entered the `UAT-M4B-01` row as `unit-a-preparer-demo`
(`OWNER_A`, `L1_ALPHA`, `L2_ALPHA`, `L3_ALPHA`, blank `G`, `MEASURE_ALPHA`,
detail and target), submitted it, and had `unit-a-demo` receive and approve it.
This continuation checked the approver boundary and the parent revision refusal;
it did not change source files or stop the already-running stack.

The browser produced inline accessibility/browser state but no durable screenshot
files. Each witness below is therefore explicitly `-not-captured`; no inline
image is being presented as a file.

**Environment:** run date `2026-09-13`; URL `http://localhost:8080/`; checkout
`/Users/zik/TIDE-m4b-objective-projection`; `git rev-parse HEAD` returned
`37d30a8d6e95a2961cfab0fc7e01455a2449d787`; Codex In-app Browser; viewport
`682 × 835` CSS px, device-pixel ratio `2`. Node was not started independently
for this browser continuation because the stack was already running.

| Step | Result | What was actually observed |
| --- | --- | --- |
| M4B-R2-01-not-captured | PASS | As `unit-a-demo`, the approved Unit A objective register showed `Đã phê duyệt`, `Phiên bản 1`, and approval by `Trần Thị Bình`. The action panel said `Không có bước xử lý khả dụng với vai trò hiện tại.`; no revision action was available to the unit approver. The non-blocking `OBJECTIVE_TCT_LINK_MISSING` warning for blank `REGISTER!G2` was visible. |
| M4B-R2-02-not-captured | PASS | After signing in as `parent-demo` (`Nguyễn Văn An`), the same approved Unit A register showed `Tạo bản sửa mới`. The parent could see the revision entry point while the register remained read-only. |
| M4B-R2-03-not-captured | PASS | Clicking `Tạo bản sửa mới`, leaving `Lý do mở phiên bản mới` blank, and confirming kept the modal open and rendered exactly `Vui lòng nhập lý do mở phiên bản mới.` |
| M4B-R2-04-not-captured | PASS | Submitting the non-empty reason `M4b browser revision refusal` rendered exactly `Chưa hỗ trợ mở phiên bản mới cho hồ sơ đăng ký mục tiêu.` with `Đóng thông báo`. No new version was opened. |
| M4B-R2-05-not-captured | PASS | After the refusal, the page still showed `Đã phê duyệt`, `Phiên bản 1`, the original due date `09/01/2026`, and no `Ngày mở phiên bản`. The approved grid remained `Chỉ xem`; the original approval snapshot and approver were unchanged. |
| M4B-R2-06-not-captured | PASS | The history still contained only the four original transitions: `Khởi tạo hồ sơ → Bản nháp` (Nguyễn Văn An), `Bản nháp → Đã nộp` (F58 Preparer Alpha), `Đã nộp → Đang xử lý` (Trần Thị Bình), and `Đang xử lý → Đã phê duyệt` (Trần Thị Bình, comment `M4b UAT`). No revision event or successor appeared. |
| M4B-R2-07-not-captured | PASS | Immediately after approval, the reviewer queried PostgreSQL directly. It held one record keyed `UAT-M4B-01:MEASURE_ALPHA`; seven values were exactly `objective_code=UAT-M4B-01`, `owner_department=OWNER_A`, `level_1=L1_ALPHA`, `level_2=L2_ALPHA`, `level_3=L3_ALPHA`, `detail=Browser detail`, and `target_text=Browser target`. There was no `tct_objective_link` row. The tuple had arity 2 with exactly the `objective=UAT-M4B-01` and `objective_measure=MEASURE_ALPHA` members, and the objective member count was one. |

**Cross-checks:** the approved Unit A row remained version 1 in the visible
browser state; the parent revision attempt produced no version 2 and no
successor event. The objective-collection values and tuple were independently
read from PostgreSQL after the browser approval. The browser walk also exercised
the nine-column register row, including the blank optional link control.

**Anomalies and limits:** the `Tạo bản sửa mới` control remains visible to the
parent even though the register-specific operation is rejected by the server;
the exact refusal is nevertheless rendered and the source remains unchanged.
The expected blank-link warning `OBJECTIVE_TCT_LINK_MISSING` was visible and
did not block submission or approval. A later `docker compose ps` inspection
showed this worktree's API and web containers still running and healthy; an
earlier failed sandboxed `curl` was therefore not treated as a runtime finding.

**Rulings:**

- Ruling: treat the server refusal as the acceptance witness even though the parent action remains visible — the M4b contract specifies the exact refusal and preservation of the approved source, and hiding the control was not part of this continuation — if this is wrong, the cost is a follow-up UI-only round.
- Ruling: keep the projection assertion separate from the browser state and use a direct PostgreSQL witness — the projection is intentionally invisible in the UI — if this is wrong, the cost is accepting a screen transition without the data product it exists to create.

**What could not be done:** durable screenshot files. No product defect was
observed in the browser or database steps that were reached.

## M5b — objective-result generator and targeted issuance (2026-09-15)

The integrated Codex browser walk ran from Luna's final handback commit
`90a04ec59b7fa54aa85fd3d4ce6aca653e39179b` on the isolated
`tide-m5b-final` Compose stack, with PostgreSQL exposed on host port 15432. It
used the product UI to create and approve a two-row annual objective register,
generate a result template for Unit A and Q1, inspect the published template,
then open the single issued Unit A submission. Playwright was not used for
these acceptance witnesses.

| Step | Result | What was actually observed |
| --- | --- | --- |
| `M5B_FINAL_CAPTURE_01_BLANK_DRAFT` | PASS | The ordinary authoring screen opened a blank DRAFT; generation was not inferred from a seeded published workbook. |
| `M5B_FINAL_CAPTURE_02_PUBLISHED_TWO_ROWS` | PASS | The generated version was read-only and showed both distinguishable source rows across A:I. |
| `M5B_FINAL_CAPTURE_03_ISSUED_UNIT_J_TO_O` | PASS | The issued Unit A draft showed the three real month result columns and three status columns for 2026-01, 2026-02 and 2026-03. |
| `M5B_FINAL_CAPTURE_04_ISSUED_UNIT_P_TO_R` | PASS | The same issued draft showed writable milestone, explanation and evidence columns. |

The issuance response created submission
`07d58c9b-dfa7-4e6a-a37a-60b5d57f9d03` for Unit A only. Direct database
cross-checks found one target-unit submission, zero neighbour-unit
submissions and zero consolidated submissions, with persisted scope
`e88eb9e8-3047-4f2e-bab0-b48e1c44c065 / Unit A / 2026-Q1`.

CTO inline review found one data-integrity gap outside the visual path: the
runtime `INSERT` grant could attach the first scope after a template version
was already PUBLISHED. The watched-red database probe observed that INSERT
succeeding. Migration `0034` now permits attachment under `tide_app` while the
version is DRAFT and refuses the same operation once it is PUBLISHED. This
correction changes no browser surface; its acceptance witness is the real
PostgreSQL role/trigger test rather than a second screenshot.

**Limits:** the four named captures are integrated-CUA evidence in the Codex
task transcript, not durable screenshot files in the repository. The browser
walk proved the generated and targeted product path; the late-attachment
control was proved separately at the database boundary.

## M6 — objective report (2026-09-16)

M6 implementation commits `1948fd1` and `372cad1`, plus inline review fixes
`9e2cf49`, `6d28dde`, and `cfb5f6f`, were tested in
`/Users/zik/TIDE-m6-objective-report` with Node
`v22.18.0`, pnpm `11.18.0`, and PostgreSQL on host port `15432`. Fresh gates
passed: shared 21, API 482, web 135, lint, typecheck, route coverage 30/30,
delivery fixtures, licence, dependency, and migration checks.

The integrated Codex browser used `parent-demo` and `unit-a-demo` at viewport
`667x817`. Public API setup revised and submitted Unit B's approved result so
the pending list contained both real states without SQL insertion. The named
transcript captures are `M6_REVIEW_CAPTURE_01_PARENT_TWO_ENTITIES`,
`M6_REVIEW_CAPTURE_02_ENTITY_AND_ATTENTION`,
`M6_REVIEW_CAPTURE_03_PENDING_BOTH_REASONS`, and
`M6_REVIEW_CAPTURE_04_UNIT_A_SCOPED`. They prove two parent entity rows, all six
buckets, exact attention values, Unit B `Chưa duyệt`, Unit C `Chưa nộp`, and a
Unit A view with no Unit B data or aggregate. They are inline CUA evidence, not
repository files.

Correction verification found that a blank TCT link was projected as a missing
field instead of a present NULL; `6d28dde` fixed it with a regression test. A
clean delivery run then passed `M6_DELIVERY_REGISTER_PUBLISH=PASS` and the
generation request, but its targeted issuance failed because the fixture did
not send the persisted Unit A scope. `cfb5f6f` added that `entityId` and a
watched-red guard. The final clean-worktree run at `cfb5f6f` stopped before M6
because MinIO and Keycloak image pulls remained `ContainerCreating`; the event
stream recorded a Docker Hub anonymous-token TLS handshake timeout. The
remaining three M6 markers are `NOT_RUN`, not inferred. Every run cleaned its
cluster, registry, namespace, release, and tagged images; final k3d listings
were empty and all verification worktrees had no stray process.

**M6 machine verdict:** `M6_OUTCOME=BLOCKED`. See
`founder docs/REPORT-M6.md` for the full receipt and exact handback block.

**Superseded 2026-09-19 — M6 merged at `2dbc7d9`.** CTO review ran the
delivery test once at `a1620ff` (Helm 3.21.4, ingress 18080): three M6 legs
passed and the text-to-XLSX leg failed with `GENERATION_FAILED`, the first time
that leg had ever run. Cause: the export parsed `2026-Q1` as a month code, so
**no quarterly result could be exported** on `main` since M5b. Fixed in
`08e06ae`; delivery at that commit passed all four M6 markers and cleaned up.

**Still owed, and it is the founder's walk:** nobody outside the Codex
transcript has looked at the report screen. On a fresh `demo-up.sh`:

1. Unit A fills a two-row register and leaves one *Liên kết mục tiêu cấp trên*
   cell (G) **blank**; submit, then approve as `unit-a-demo`. Before 2026-09-19 the
   blank cell made the next step refuse.
2. As `parent-demo`, generate and publish Unit A's Q1 result from a blank
   draft and issue it to Unit A only — the steps are in the M5b section above.
3. As Unit A, type a result, a status and an explanation on each row, submit,
   and approve.
4. As `parent-demo`, open the objective report for 2026-Q1: the counts, the
   link rate (expect **1 / 2**, because of step 1), and Unit B and Unit C in
   the pending list. As `unit-a-demo`: only Unit A, and a pending count of 0.
5. Export Unit A's approved result as XLSX and find the typed text in it.

## M7a/M7b — the client's Q1/Q2 objectives in their own stack (2026-09-19)

Merged after a CTO re-run: every pre-committed count matched in the database
(27 entities, 26 approved registers, 843 records, 26 approved results per
quarter, status cells 973 / 1,221, result cells 1,157 / 848, milestone 0,
78 approvals with one note), and the demo tenant changed only in the two
repointed viewer rows.

**Reloaded 2026-09-26** with the founder's status ruling: the eight raw
`Chưa đạt` / `chưa đạt` rows (5 in Q1, 3 in Q2) now load as **`Không đạt`**
through a status-overrides file, so status cells are **978 / 1,224**. Every other
count above is unchanged. The register's SLA deadline now reads 09/01/2026
**11:00** Hanoi (CAL1). The Q3 drafts and exports made during the 2026-09-25
Codex QA are gone with the reload.

**This is not the demo.** It is a separate Compose project on the same ports,
so bring the demo down first (`./tools/demo-down.sh`). Then:

```bash
./tools/migration-up.sh "$HOME/Downloads/[HDP26] Tài liệu hướng dẫn và Biểu mẫu nhập liệu_Báo cáo Mục tiêu.xlsx" <source-map.json> <status-overrides.json>
```

The source map and the overrides file are outside the repo (the CTO's copies
are in the session scratchpad; ask for them). The overrides file is two lines:
`"Chưa đạt"` and `"chưa đạt"` → `"Không đạt"`. `./tools/migration-down.sh` removes the stack and its
volumes. A rerun is down, then up.

1. Sign in as `parent-demo` (mapped to the parent). The submission list shows
   the **real** units, the 2026 register and 2026-Q1/Q2 results, all
   `APPROVED` by the migration actor, dated today, with the best-guess note.
2. Open the parent's own register: 73 rows. One unit's register has one row
   whose level 3 reads **`(Trống trong file gốc)`**, the placeholder for the
   one blank in the file.
3. Open the objective report for 2026-Q1 and 2026-Q2 as `parent-demo`.
   Expect 770 rows each (the parent's own 73 are excluded by design).
   **Expect Q1: Đạt 192 · Chưa đánh giá 520 · Đang thực hiện 48 · Không đạt 4 ·
   Chưa thực hiện 6. Q2: Đạt 127 · Chưa đánh giá 605 · Đang thực hiện 32 ·
   Không đạt 6.** (Measured 2026-09-26 by running the report repository against
   the reloaded database.) The report counts a blank status as *Chưa đánh giá*
   (`objective-report.repository.ts:48`), and most blanks are codes the unit
   never reported in that quarter. **Founder ruling 2026-09-26: that is the
   intended reading** — a blank is *Chưa đánh giá*, with no separate "not
   reported" group.
4. Sign in as `unit-a-demo` (mapped to a unit that resubmitted its whole Q2
   file). Only that unit is visible, and its multi-measure codes show as
   `CHI_SO_1`, `CHI_SO_2` rows.
5. *Mốc hoàn thành* is blank everywhere, on purpose: in the file it equals the
   report date on all 2,420 rows.

**Phát hành một kỳ: từ 2026-09-20 đã có nút trên màn hình** (U2 bên dưới).
Trước đó `POST /issuances` chỉ chạy được từ terminal. Đường terminal vẫn giữ,
vì nó là cách duy nhất khi không ai đăng nhập:

```bash
./tools/issue-quarter.sh KHDT 2026-Q3
```

It reads the ids from the database, asks for the parent approver's password
(never echoed, never stored), and posts to `/api/issuances`. It refuses when no
published template is scoped to that unit and quarter, which is what happens if
you skip the generate step.

## U1 — nhóm theo cấp ở hai màn danh sách (2026-09-20)

Sau khi tải lại trang trên stack di trú:

1. **Mẫu biểu** gom theo mã biểu mẫu; mỗi nhóm mở ra là các phiên bản, mới
   nhất trước. Nhóm đóng sẵn, trừ khi chỉ có một nhóm.
2. **Hồ sơ** gom ba cấp: biểu mẫu → kỳ → ban/đơn vị. Mỗi tiêu đề nhóm có số
   dòng bên trong.
3. Gõ vào ô tìm kiếm hoặc đặt bộ lọc: các nhóm còn lại **tự mở**. Xóa bộ lọc
   thì chúng đóng lại.
4. Mở một nhóm không làm nhóm bên cạnh mở theo.
5. Bấm Tab tới tiêu đề nhóm rồi Enter hoặc Space: nhóm mở ra.

**Founder chốt ngày 2026-09-20: bỏ cấp đơn vị, còn hai cấp.** Ở dữ liệu thật
một nhóm (biểu mẫu, kỳ, đơn vị) chỉ chứa đúng một hồ sơ, nên cấp thứ ba vẽ một
hàng tiêu đề chín cột cho mỗi dòng và tốn thêm một cú bấm. Giờ mở một kỳ ra là
thấy đủ các đơn vị trong một bảng, và nút sắp xếp cột **Đơn vị** hoạt động trở
lại — nó bị vô hiệu khi đơn vị còn là một cấp nhóm.


## U2 — nút phát hành kỳ ngay trên màn Mẫu biểu (2026-09-20)

Trước round này `POST /issuances` không có màn hình nào gọi: sinh biểu mẫu kết
quả là publish rồi dừng, nên muốn phát hành phải chạy `tools/issue-quarter.sh`.
Giờ nút nằm ngay trên dòng phiên bản của **Mẫu biểu**.

**Sửa 2026-09-25 sau lượt chạy thử của CTO.** Bản ngày 20/09 của mục này có
ba lỗi: tài khoản đơn vị không có tab *Mẫu biểu* để mà "không thấy nút"; tên
`unit-a-approver` không tồn tại (đúng là `unit-a-demo`); và bước "tất cả đơn vị,
một kỳ chưa phát hành" chạy trên stack di trú là **tạo 28 hồ sơ rác không gỡ
được** (xem cảnh báo dưới). Bước 4–6 và 8 chỉ làm trên **stack demo**
(`./tools/demo-up.sh`, biểu mẫu `CASHFLOW_DEMO`); trên stack di trú chỉ phát hành
**biểu mẫu kết quả đã gắn phạm vi** — kịch bản ở mục *Giai đoạn 2 + 3* bên dưới.

> **Cảnh báo — vẫn đừng phát hành `OBJECTIVE_REGISTER` ở stack di trú.** Trước
> U3 (2026-09-25), một cú bấm tạo 27 hồ sơ sổ đăng ký + 1 hồ sơ hợp nhất cho
> tháng 2026-12 (đã đo trên bản sao DB). Sau U3 hộp thoại **không chọn sẵn kỳ**,
> ghi rõ loại kỳ (*Tháng / Quý / Năm*), và hiện bản tóm tắt *"Sẽ tạo 27 hồ sơ đơn
> vị và 1 hồ sơ hợp nhất"* trước khi cho bấm **`Xác nhận phát hành`**. Nhưng API
> vẫn không kiểm tra loại kỳ, nên hai cú bấm có chủ ý vẫn tạo được hồ sơ rác —
> ATCL không hủy được hồ sơ của đơn vị khác, chỉ khôi phục DB mới gỡ được.

Đăng nhập `parent-demo`:

1. Mở tab **Mẫu biểu**, xổ một biểu mẫu ra. Dòng phiên bản **`PUBLISHED`** có
   thêm nút **`Phát hành kỳ`** bên cạnh *Mở phiên bản*. Dòng `DRAFT` **không
   có** nút đó *(stack demo — tenant di trú không có phiên bản `DRAFT` nào,
   cả 55 đều `PUBLISHED`)*.
2. Đăng nhập lại bằng `unit-a-demo` (duyệt cấp đơn vị): **tab *Mẫu biểu* không
   có trên thanh điều hướng**. Phát hành là quyền của `PARENT_APPROVER`, và máy
   chủ cũng từ chối (403, đã đo).
3. Bấm **`Phát hành kỳ`**. Hộp thoại có bốn ô: **Đơn vị** (mặc định
   *Tất cả đơn vị*, chỉ liệt kê đơn vị thuộc sơ đồ đang chọn), **Kỳ** (mở ở
   *Chọn kỳ* — **không chọn sẵn**, nút `Phát hành` mờ cho tới khi chọn; mỗi kỳ
   ghi rõ loại: *Tháng 03/2026*, *Quý 1/2026*, *Năm 2026*; kỳ *Ngày* chỉ có ở
   stack demo — tenant di trú có 12 tháng, 4 quý, 1 năm),
   **Kịch bản** (ẩn khi tenant chỉ có một kịch bản), **Sơ đồ tổ chức** (hiện
   dạng chữ khi chỉ có một sơ đồ `ACTIVE`).
4. *(Stack demo.)* Để nguyên *Tất cả đơn vị*: dòng chú thích nói rõ là sẽ phát
   hành cho toàn bộ đơn vị **và tạo thêm hồ sơ hợp nhất của công ty mẹ**.
5. *(Stack demo.)* Chọn một kỳ chưa phát hành rồi bấm **`Phát hành`**. **Chưa
   có gì được tạo**: hộp thoại chuyển sang bản tóm tắt *"Sẽ tạo N hồ sơ đơn vị
   và M hồ sơ hợp nhất."* kèm kỳ, sơ đồ và dòng *"… sẽ được bỏ qua, không tạo
   trùng."* Bấm **`Quay lại`**: đơn vị và kỳ vẫn giữ nguyên. Bấm **`Phát hành`**
   rồi **`Xác nhận phát hành`**. Kết quả báo **hai** con số: *Đã phát hành: N
   hồ sơ* và *Đã bỏ qua (đã phát hành trước đó): M hồ sơ*.
6. *(Stack demo.)* Làm lại đúng lựa chọn đó tới **`Xác nhận phát hành`**. Lần
   này *Đã phát hành: 0* và *Đã bỏ qua* bằng tổng số đơn vị.
7. Mở hộp thoại trên một biểu mẫu **kết quả mục tiêu** đã sinh: đơn vị và kỳ bị
   khoá sẵn, kèm câu *"Biểu mẫu này đã được sinh riêng cho …, kỳ Quý 3/2026."*
   Bản tóm tắt nói *"Sẽ tạo 1 hồ sơ cho …"*.
8. *(Stack demo — tenant di trú không có kỳ 2027.)* Chọn một kỳ từ **tháng
   02/2027 trở đi** (BRIEF-CAL1: lịch nay phủ tới 31/01/2027, nên một kỳ
   01/2027 sẽ phát hành được) rồi **`Phát hành`** → **`Xác nhận phát hành`**:
   lỗi lịch làm việc hiện **trong hộp thoại**, hộp thoại không đóng. Đó là
   `CALENDAR_UNAVAILABLE` — lịch chỉ có đến hết 31/01/2027.
9. Sang tab **Hồ sơ**: các hồ sơ vừa phát hành nằm trong nhóm biểu mẫu → kỳ
   tương ứng, trạng thái `DRAFT`.

## Giai đoạn 2 + 3 trên stack di trú — phát hành Q3, nhập, nộp, duyệt (2026-09-25)

**Đã chạy thử trọn chuỗi bằng API** trên một bản sao DB di trú (MARINE / Q4 —
cùng đường mã; workbook của hai biểu mẫu Q3 nằm trong MinIO nên không mở ở bản
sao): sinh 38 mục tiêu / 342 ô → phát hành → nhập → nộp → nhận xử lý → phê duyệt
→ báo cáo. Mọi kỳ vọng dưới đây là **số đo**, không phải suy luận. Phần màn hình
đăng nhập là của founder.

Mật khẩu chung `tide-demo-password`. Tài khoản: `parent-demo` (ATCL,
PARENT_APPROVER) · `unit-a-preparer-demo` / `unit-a-demo` (KHDT, lập / duyệt) ·
`unit-b-preparer-demo` / `unit-b-demo` (MARINE, lập / duyệt).

**Trạng thái xuất phát (25/09):** Q1, Q2 đã duyệt; **Q3 chưa có hồ sơ nào**.
Hai biểu mẫu kết quả Q3 đã `PUBLISHED`: `KQ_MUC_TIEU_KHDT_Q3` (26 mục tiêu) và
`KQ_MUC_TIEU_MARINE_Q3` (38 mục tiêu, founder sinh ngày 21/09). Giai đoạn sinh
biểu mẫu vì vậy đã xong; bắt đầu từ bước 1.

**Hạn nộp (DL1, D75, 2026-09-25):** báo cáo kết quả quý hạn **cuối tháng liền
sau quý**, 23:59 giờ Việt Nam — Q3 hạn **31/10/2026** (thứ Bảy, không lùi ngày).
Biểu mẫu không gắn phạm vi (dòng tiền, kế hoạch vay, sổ đăng ký) giữ hạn cũ.
Hồ sơ Q1/Q2 đã di trú giữ hạn tháng 7 cũ — không ghi đè dữ liệu đã duyệt.

**Biết trước khi làm — điều sẽ trông như lỗi:**

- **Báo cáo mục tiêu chỉ đọc tháng thứ ba của quý**: *Kết quả* ở cột **L**,
  *Tình trạng* ở cột **O**, *Giải trình* ở cột **Q**. Nhập ở J/K hoặc M/N thì
  báo cáo vẫn trống. Ô *Tình trạng* bỏ trống được đếm là *Chưa đánh giá* và nằm
  trong danh sách *cần chú ý* — nhập 3 dòng trên 38 thì danh sách đó có ~35 dòng
  *Chưa đánh giá*.

### Giai đoạn 2 — phát hành

1. `parent-demo` → **Mẫu biểu** → nhóm `KQ_MUC_TIEU_MARINE_Q3` → **`Phát hành
   kỳ`**. Đơn vị = *PTSC Marine* và Kỳ = *Quý 3/2026* bị khoá, có câu *"Biểu
   mẫu này đã được sinh riêng cho PTSC Marine, kỳ Quý 3/2026."* Bấm
   **`Phát hành`** → bản tóm tắt *"Sẽ tạo 1 hồ sơ cho PTSC Marine."* → bấm
   **`Xác nhận phát hành`** → *Đã phát hành: 1 hồ sơ*, *Đã bỏ qua: 0*.
2. Mở lại hộp thoại, đi tới **`Xác nhận phát hành`** lần nữa → *Đã phát hành:
   0*, *Đã bỏ qua: 1*.
3. Làm lại bước 1 cho `KQ_MUC_TIEU_KHDT_Q3` → 1 hồ sơ.
4. Tab **Hồ sơ** → nhóm hai biểu mẫu Q3: cột hạn nộp là **31/10/2026**. Tab
   **Theo dõi kỳ** chọn Q3: hai hồ sơ **không** bị tính quá hạn.
5. **Không** phát hành `OBJECTIVE_REGISTER` (cảnh báo ở mục U2).

### Giai đoạn 3 — MARINE nhập, nộp, duyệt

6. `unit-b-preparer-demo` → **Hồ sơ** → nhóm `KQ_MUC_TIEU_MARINE_Q3` → kỳ
   `2026-Q3` → mở. Trạng thái *Bản nháp*. Chỉ thấy hồ sơ của MARINE; không có
   tab *Mẫu biểu*.
7. Cột A–I khoá. Cột nhập: J/K/L = *Kết quả* tháng 07/08/**09**, M/N/O =
   *Tình trạng* tháng 07/08/**09**, P = *Mốc hoàn thành*, Q = *Giải trình*,
   R = *Minh chứng*.
8. Nhập 3 dòng đầu (dòng 3–5): **L** = một kết quả, **O** = một trong sáu giá
   trị `Đạt` · `Không đạt` · `Đang thực hiện` · `Đã hoàn thành` ·
   `Chưa thực hiện` · `Chưa đánh giá`. Cho dòng 4 = `Không đạt` kèm **Q**
   = một câu giải trình. Nhập thêm một giá trị ở **J3/M3** (tháng 07) để thấy
   báo cáo bỏ qua nó.
9. Ở **O5** gõ `Tạm ổn`, bấm **`Gửi duyệt`** → bị chặn: *"Ô OBJECTIVES!O5 chứa
   giá trị "Tạm ổn" không thuộc danh mục đã khai báo."* Sửa thành
   `Đang thực hiện`.
10. **`Gửi duyệt`** → *Đã nộp*; lưới chỉ-đọc, người lập hết nút thao tác.
11. `parent-demo` mở hồ sơ đó: chỉ có **`Nhận xử lý`** — ATCL không phê duyệt
    thay đơn vị. **Đừng bấm** (để người duyệt đơn vị làm bước 12); nếu bấm thì
    ATCL chỉ còn `Trả lại`, còn người duyệt MARINE vẫn phê duyệt được.
12. `unit-b-demo` mở hồ sơ → **`Nhận xử lý`** → *Đang xử lý* → **`Phê duyệt`**
    kèm nhận xét → *Đã phê duyệt*. Tab lịch sử ghi tên người thao tác (người lập
    MARINE hiện là *F58 Preparer Beta* — tên fixture, không phải lỗi).
13. Lặp 6–12 cho KHDT (`unit-a-preparer-demo`, `unit-a-demo`) với **số khác**.

### Báo cáo

14. `parent-demo` → **Báo cáo mục tiêu** → kỳ **2026-Q3**. Bảng đơn vị có hai
    dòng KHDT và MARINE với số mục tiêu 26 và 38; tổng tình trạng đếm đúng các ô
    **O** đã nhập (giá trị ở M3 không được đếm). Danh sách *cần chú ý* **nhóm
    theo đơn vị** (từ 2026-09-25): mỗi đơn vị một dòng tiêu đề, xếp theo tên,
    **đóng sẵn** khi có từ hai đơn vị; tiêu đề ghi *"N không đạt"* bằng chữ đỏ
    (không ghi gì khi đơn vị không có dòng `Không đạt`) và *"M dòng"*. Mở nhóm
    ra thì bảng bên trong không còn cột *Đơn vị*, có dòng `Không đạt` kèm kết
    quả tháng 09 và giải trình. Danh sách *chưa nộp* có
    **24** đơn vị còn lại, **kể cả ATCL** — ATCL vừa là đầu mối vừa là một đơn
    vị báo cáo.
15. Kỳ **2026-Q2** không đổi so với trước UAT.
16. `unit-a-demo` → **Báo cáo mục tiêu** → 2026-Q3: chỉ thấy KHDT (API trả 403
    nếu hỏi đơn vị khác — đã đo); nhóm *cần chú ý* duy nhất của KHDT **mở sẵn**.

**Điểm khôi phục.** Trước UAT, CTO đã dump schema `public` của DB di trú vào
scratchpad của phiên làm việc (dữ liệu khách hàng — ngoài repo, xóa sau UAT).
Nếu một cú bấm tạo hồ sơ rác, hỏi CTO khôi phục thay vì chạy lại
`migration-up.sh` (lệnh đó nạp lại từ file và mất hai biểu mẫu Q3 đã sinh).
