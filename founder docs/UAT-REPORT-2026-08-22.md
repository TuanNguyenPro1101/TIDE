# Báo cáo UAT TIDE — 2026-08-22

## Kết luận ngắn

Luồng chính đã chạy được từ đăng nhập → nhập liệu → lưu nháp → gửi duyệt →
tiếp nhận → phê duyệt → báo cáo thanh khoản. Polling của P3 cũng đã được nhìn
thấy trên trình duyệt thật: hồ sơ hiện `Đang tính toán`, hiển thị đúng notice,
sau đó tự chuyển về `Đã nộp` mà không cần tải lại trang.

Có bốn giới hạn cần nói rõ:

- Export Excel/PDF tạo toast `Đã tạo tệp.` nhưng Browser tích hợp không phát ra
  download event cho cách tải Blob bằng anchor của SPA; vì vậy chưa kiểm tra
  được nội dung file thực tế.
- Kỳ `DEBT_PLAN` trước khi duyệt dòng tiền không còn được kiểm tra trong chuỗi
  chạy liên tục, vì bước 28 của hướng dẫn nằm sau bước 17 đã duyệt dòng tiền.
- Banner lỗi `MIN_CASH_COMMENT_REQUIRED` không tái hiện được qua UI bình thường:
  UI bắt buộc nhận xét trước khi gửi khi có cảnh báo thiếu định mức. Forced
  queue vẫn cho thấy polling, nhưng với nhận xét hợp lệ thì kết quả là `Đã nộp`,
  không phải `Bản nháp`.
- Hai câu trong hướng dẫn không khớp với sản phẩm hiện tại: tên Unit C có
  `Phạm Thị Dung`, và bộ lọc kỳ của parent có `Tháng 02/2026`.

Đây là report quan sát, không có thay đổi source code sản phẩm.

## Điều kiện chạy

- Checkout: `/Users/zik/TIDE`, branch `main`, `HEAD 5847662`.
- Ngày chạy: 2026-08-22; kỳ dẫn xuất: `2026-09`.
- Browser: Codex in-app Browser, URL `http://localhost:8080/`.
- Issuer quan sát được: `http://keycloak.localhost:8081/realms/tide`.
- Stack thường: `./tools/demo-up.sh` — preflight cuối cùng báo:

  ```text
  TIDE DEMO READY
  URL: http://localhost:8080/
  Login parent-demo: tide-demo-password
  Login unit-a-demo: tide-demo-password
  Login unit-b-demo: tide-demo-password
  Login unit-c-demo: tide-demo-password
  Periods: 2026-03, 2026-09
  ```

- Forced stack: `SUBMIT_TIMEOUT_MS=1 ./tools/demo-up.sh`; `docker compose ps`
  xác nhận API, web, Keycloak, MinIO và PostgreSQL đều healthy. Đã gửi một
  hồ sơ thật qua UI để quan sát trạng thái xử lý.
- Stack thường đầu tiên được dùng cho chuỗi UAT chính. Sau đó đã chạy lại một
  stack forced để kiểm tra P3, rồi chạy một stack sạch thứ ba để lấy baseline
  chính xác cho bước 54–55.

## Kết quả từng bước

Ký hiệu: `PASS` là đã quan sát đúng; `PARTIAL` là có một phần bằng chứng nhưng
chưa đủ điều kiện kết luận toàn bộ; `DOC FINDING` là sản phẩm chạy được nhưng
hướng dẫn đang ghi sai; `NOT CAPTURED` là chưa có bằng chứng hợp lệ.

### 1–4 — khởi động và mở hồ sơ

1. **PASS** — thấy `Đăng nhập TIDE`, bấm `Đăng nhập`, chuyển đến Keycloak.
2. **PASS** — đăng nhập `unit-a-demo`; SPA có `Tổng quan`, `Hồ sơ`, `Báo cáo`,
   danh sách hồ sơ. Profile đọc `Trần Thị Bình`.
3. **PASS** — mở `Đơn vị A · Dòng tiền Demo · Tháng 03/2026 · Hồ sơ đơn vị ·
   Bản nháp`; hạn hiển thị `09/03/2026`.
4. **PASS** — detail có `Chi tiết hồ sơ`, badge `Bản nháp`, heading `Đơn vị A`.

### 5–13 — nhận diện form và tính toán

5. **PASS** — sheet `Dòng tiền` có cột B–G, sáu tháng thật `Tháng 03/2026` đến
   `Tháng 08/2026`; không dùng nhãn `Tháng 1`…`Tháng 6`.
6. **PASS** — đã kiểm các hàng B4, B7, B8:B11, B12, B15:B17, B20:B21,
   B23, B25:B29, B31:B33 và dòng CHILDREN. B21/B28 có số seed và không sửa
   được; B32 để trống hợp lệ. Tiền trên lưới không có tiền tố `VND`.
7. **PASS** — trạng thái mở đầu quan sát được:

   ```text
   B23 = -111.001.010
   B25 = -111.001.010
   B26 =  4.110.998.990
   B29 =    889.002.023
   ```

   Dải cảnh báo đủ sáu tháng, có nền/viền/icon cảnh báo. Ảnh:
   [04](../uat-artifacts/04-unit-a-cashflow-march-draft-six-month-warning.png).
8. **PASS** — nhập thô `1000000000` vào B7, lưới hiển thị
   `1.000.000.000`. Ảnh: [05](../uat-artifacts/05-cashflow-input-rows.png),
   [06](../uat-artifacts/06-cashflow-operating-rows.png),
   [07](../uat-artifacts/07-cashflow-first-inputs.png).
9. **PASS** — sau Enter: B12 `1.000.000.000`, B25 `888.998.990`, B26
   `5.110.998.990`, B29 `0`, C26 `4.998.997.977`; cảnh báo còn năm tháng,
   bắt đầu từ tháng 04/2026 trong chuỗi chạy tháng 03. Ảnh:
   [09](../uat-artifacts/09-after-b7-warning-five-months.png),
   [09b](../uat-artifacts/09b-after-b7-calculations.png).
10. **PASS** — B7 `2.000.000.000` làm cảnh báo biến mất; xóa B7 làm cảnh báo
    quay lại; sau đó khôi phục B7 về `1.000.000.000`. Ảnh:
    [10](../uat-artifacts/10-recalibrated-spreadsheet.png).
11. **PASS, DOC FINDING** — lưu và tải lại giữ B7/B26. Toast thực tế của lưu
    là:

    ```text
    Đã lưu nội dung hồ sơ.
    ```

    Hướng dẫn mong đợi `Đã cập nhật trạng thái hồ sơ.`, nhưng câu sau là toast
    của transition; nó đã xuất hiện khi gửi/đổi trạng thái. Ảnh:
    [11b](../uat-artifacts/11b-reloaded-draft-state.png).
12. **PASS** — kiểm theo delta, không chỉ nhìn có đổi: khi B7 tăng thêm
    `1.000.000.000`, C4 và C26 cùng tăng đúng `1.000.000.000`; sau đó đã khôi
    phục B7. Ảnh:
    [12 trước](../uat-artifacts/12-before-period-linkage.png),
    [12 sau](../uat-artifacts/12-after-b7-period-linkage.png),
    [12c](../uat-artifacts/12c-linked-period-closing-balance.png).
13. **PASS** — B32 trống hợp lệ; khi nhập `100`, hệ thống mở `Mở cột lý do`,
    yêu cầu lý do tại `Dòng tiền!B32`, và chỉ cho gửi sau khi nhập:
    `Đối chiếu số dư đầu kỳ với sổ nguồn.` Ảnh:
    [13](../uat-artifacts/13-adjustment-row.png).

### 14–20 — gửi duyệt và bản ghi phê duyệt

14. **PASS** — gửi khi còn cảnh báo mở hộp nhận xét, liệt kê đúng các tháng
    thiếu hụt; xác nhận ô trống bị giữ lại với nhãn `Bắt buộc`.
15. **PASS** — nhận xét:
    `Thiếu hụt do tiến độ thu hồi công nợ chậm; đã trình phương án vay ngắn hạn.`
    → badge `Đã nộp`. Ảnh: [15](../uat-artifacts/15-unit-a-submitted.png).
16. **PASS** — `Nhận xử lý` → `Đang xử lý`, owner `Bộ phận xử lý`.
17. **PASS** — hộp thoại `Phê duyệt hồ sơ`; `Nhận xét phê duyệt` ghi `Không bắt
    buộc`. Phê duyệt với ô trống thành công. Một hồ sơ Unit C khác được phê
    duyệt với nhận xét `Đã kiểm tra số liệu Unit C.`, và câu này hiện đúng trong
    history. Badge cuối `Đã phê duyệt`, stage `Đã hoàn tất`.
18. **PASS** — tab `Lịch sử xử lý` có đúng câu gửi duyệt tại dòng
    `Bản nháp → Đã nộp`. Ảnh: [18](../uat-artifacts/18-approved-record-history.png).
19. **PASS** — bản ghi có `Trần Thị Bình`, `Đã phê duyệt`, phiên bản `1`,
    snapshot UUID và câu bất biến:

    ```text
    Dữ liệu đã phê duyệt là bất biến; mọi điều chỉnh phải tạo phiên bản mới.
    ```

20. **DOC FINDING** — luồng Unit C chạy được nhưng tiền lệ tài khoản không
    đúng như hướng dẫn: profile, admin và approval record đều có
    `Phạm Thị Dung`, không phải mã kỹ thuật. Đây là mâu thuẫn với bước 20;
    bước 60 lại mong đợi đúng tên này. Ảnh hồ sơ ban đầu:
    [20](../uat-artifacts/20-unit-c-draft.png).

### 21–26 — kỳ dẫn xuất, export và provenance

21. **PASS** — Unit A mở kỳ dẫn xuất `Tháng 09/2026`; form hiển thị các cột
    tháng 09/2026 đến 02/2027. Ảnh:
    [21](../uat-artifacts/21-september-draft.png).
22. **PASS** — nhập B7 `1.000.000.000`, gửi với giải trình, nhận xử lý và phê
    duyệt.
23. **PASS** — kết thúc `Đã phê duyệt`, stage `Đã hoàn tất`, có approval record;
    không gặp `CURRENCY_UNRESOLVED`, không kẹt `Đang xử lý`.
24. **PARTIAL** — bấm Excel, UI báo `Đã tạo tệp.`. Download event của Browser
    tích hợp chờ 30 giây nhưng không xuất hiện; không có file mới trong
    `/Users/zik/Downloads`. Chưa được phép kết luận nội dung XLSX.
25. **PARTIAL** — PDF cũng báo `Đã tạo tệp.` nhưng download event không xuất
    hiện; sáu thuộc tính PDF và dấu tiếng Việt chưa được kiểm tra từ file thật.
    Đây là giới hạn của Browser surface với Blob-anchor download, không phải
    bằng chứng export server sai.
26. **PASS** — provenance đã kiểm:

    - B26: component `closing-balance`, công thức `=B4+B25`, tổng
      `5.110.998.990 VND`.
    - B4: nhiều component, tổng `4.222.000.000 VND`.
    - B32: component `legacy-coefficient`, actor kỹ thuật và lý do
      `Đối chiếu số dư đầu kỳ với sổ nguồn.`

    Ảnh: [B26](../uat-artifacts/26-b26-provenance.png),
    [B32](../uat-artifacts/26b-b32-provenance.png).

### 27–31 — DEBT_PLAN

27. **PASS** — mở `Kế hoạch vay – trả nợ · DEBT_PLAN · Tháng 03/2026`.
28. **NOT CAPTURED** — điều kiện “trước khi duyệt CASHFLOW” không còn đúng nếu
    đi tuần tự theo tài liệu: CASHFLOW đã được duyệt ở bước 17. Không reset
    giữa bước 17 và 28 để giả tạo lại precondition. Vì vậy không tuyên bố B4/B6
    trống trước approval.
29. **PASS, post-approval** — sau approval, B4 liên kết closing balance của
    CASHFLOW và B6 hiển thị funding need server ghi. Ảnh:
    [27](../uat-artifacts/27-debt-plan-after-cashflow-approval.png).
30. **PASS** — gửi DEBT_PLAN không mở hộp giải trình, dù có số thiếu hụt trên
    form; đây là read-only input.
31. **PARTIAL** — B10 nhập được `50.000.000`, B11 giữ số seed và không bị thay
    đổi, B12/B14 tính theo công thức. Chưa có một fixture bàn phím riêng để
    khẳng định toàn bộ lock semantics của B11. Ảnh:
    [31](../uat-artifacts/31-future-debt-plan.png),
    [31b](../uat-artifacts/31-debt-plan-after-b10.png).

### 32–36 — báo cáo thanh khoản

32. **PASS** — parent report tự hiện `1 / 4`, không phải màn trống; baseline là
    hồ sơ đã approved trong seed/chuỗi chạy. Ảnh:
    [32](../uat-artifacts/32-parent-liquidity-report-one-of-four.png).
33. **PASS** — report tự chọn kỳ gần nhất có dữ liệu approved: `Tháng 09/2026`.
34. **PASS** — sau một approval mới, A có số và các đơn vị còn lại là
    `Chưa báo cáo`, đếm `1 / 4`.
35. **PASS, chạy bổ sung cohort** — để có witness đúng `4 / 4`, đã duyệt thêm
    CASHFLOW tháng 09/2026 của Unit B, Unit C và hồ sơ đơn vị PARENT. Parent
    report hiện `4 / 4`; dòng tổng được cộng bằng máy tính và khớp từng tháng,
    gồm cả 02/2027. Ảnh:
    [4/4](../uat-artifacts/35-parent-liquidity-report-four-of-four.png).
36. **PASS** — Unit A report chỉ có một dòng Unit A, đếm `1 / 1`, tổng bằng
    chính dòng đó. Ảnh:
    [36](../uat-artifacts/36-unit-a-scoped-report.png).

### 37–40 — tạo biểu mẫu

37. **PASS** — mã `CASHFLOW_DEMO` báo lỗi tại ô mã:
    `Mã mẫu biểu này đã tồn tại. Hãy chọn mã khác.`
38. **PASS** — tạo `KE_HOACH_DAU_TU`, editor mở trên bản nháp rỗng. Ảnh:
    [38](../uat-artifacts/38-empty-template-editor.png).
39. **PASS** — đã tạo nhãn, gán hai ô, thêm dải theo cột với `Độ lệch kỳ` và
    công thức `=1+2`; kết quả công thức hiển thị `3`. Ảnh:
    [labels](../uat-artifacts/39-template-labels-and-bindings.png),
    [formula](../uat-artifacts/39-template-formula.png).
40. **PASS** — publish lần đầu đúng là bị chặn bởi hai lỗi binding component:

    ```text
    Cần sửa lỗi trước khi phát hành
    2 lỗi được phát hiện.
    Cặp chỉ tiêu và thành phần không hợp lệ.
    ```

    Sau khi sửa component thành `investing-flow · Thu thanh lý tài sản`, lưu và
    publish thành công, trạng thái `Đã phát hành · chỉ xem`. Ảnh:
    [validation](../uat-artifacts/40-publish-validation-issues.png),
    [published](../uat-artifacts/40-template-published-readonly.png).

### 41–46 — phạm vi parent và vòng trả lại

41. **PASS** — parent mở hồ sơ nháp Unit A: `Chỉ xem`, không có action transition.
42. **PASS** — Unit B tháng 03 nhập B7 `1.000.000.000`, gửi kèm
    `Bổ sung căn cứ cho dòng thu tháng đầu kỳ.` → `Đã nộp`.
43. **PASS** — parent mở hồ sơ đó: `Chỉ xem`; action đúng là `Nhận xử lý`, không
    có `Phê duyệt`/`Lưu bản nháp`.
44. **PASS** — sau `Nhận xử lý`, detail `Đang xử lý`, chỉ còn `Trả lại`, không có
    `Phê duyệt`.
45. **PASS** — `Trả lại` yêu cầu `Bắt buộc`; ô trống không qua. Nhập đúng câu
    `Bổ sung căn cứ cho dòng thu tháng đầu kỳ.` → `Đã trả lại`, câu nằm đúng
    trong history.
46. **PASS** — Unit A không thấy hồ sơ Unit B; Unit B mở lại được hồ sơ returned,
    sửa/gửi lại và đi đến `Đã phê duyệt`. Ảnh draft Unit B:
    [42](../uat-artifacts/42-unit-b-draft.png).

### 47–53 — lọc, sắp xếp, quản trị

47. **PASS behavior, DOC FINDING** — parent có `Lọc theo trạng thái`, `Lọc theo
    kỳ`, `Tìm kiếm`, và có cả `Lọc theo đơn vị`. Danh sách kỳ thực tế gồm
    `Tháng 01/2026`, `Tháng 02/2026`, `Tháng 03/2026`, `Tháng 09/2026`; vì vậy
    câu “thiếu tháng 2 là đúng” trong hướng dẫn không còn đúng.
48. **PASS** — parent có unit filter; tài khoản đơn vị không có filter đơn vị.
49. **PASS** — sort `Kỳ` đi qua tăng → giảm → bỏ sort và thứ tự cuối trở lại
    đúng thứ tự ban đầu. Ảnh parent queue:
    [47](../uat-artifacts/47-parent-queue-filters.png).
50. **PASS, wording mismatch** — admin có câu chỉ xem và ba khối đúng chức năng.
    Tiêu đề thực tế là `Đơn vị và phân cấp tổ chức`, dài hơn câu trong hướng
    dẫn `Đơn vị và phân cấp`.
51. **PASS** — thấy PARENT/UNIT_A/UNIT_B/UNIT_C; DEMO_2026 `Đang áp dụng`; ba
    cạnh 100%/FULL về PARENT; bốn tên người dùng; năm tài chính hiển thị `2026`.
52. **PASS** — không có ô nhập/nút lưu; `Tháng của lịch` chỉ đọc.
53. **PASS** — Unit A không có nav `Quản trị` và không mở được admin.
    Ảnh admin sạch:
    [50](../uat-artifacts/50-administration-readonly.png).

### 54–56 — bảng theo dõi kỳ

Các số dưới đây được lấy trong stack sạch thứ ba, trước khi tạo approval mới,
để không lẫn với các bước 14–46.

54. **PASS** — kỳ dẫn xuất `Tháng 09/2026`, `Bản nháp 10`, `Đã nộp 0`, `Đang xử
    lý 0`, `Đã trả lại 0`, `Đã phê duyệt 0`, `Hồ sơ quá hạn 0`; mỗi dòng còn
    `12 ngày làm việc`.
55. **PASS** — chuyển `Tháng 03/2026`: `Bản nháp 10`, `Hồ sơ quá hạn 10`,
    mỗi dòng `-118 ngày làm việc`.
56. **PASS** — cả hai kỳ không render count `Đang tính toán` khi bằng 0.
    Ảnh: [derived](../uat-artifacts/54-clean-derived-progress.png),
    [March](../uat-artifacts/55-clean-march-progress.png).

### 57–60 — thẻ tài khoản

57. **PASS** — trước hover/click, button có accessible name
    `Mở thông tin tài khoản của Trần Thị Bình`.
58. **PASS** — mở thẻ có `Tên hiển thị`, `Đơn vị`, `Mã đơn vị`, `Vai trò`; vai
    trò đọc `Người duyệt đơn vị`; `Đăng xuất` nằm trong thẻ.
59. **PARTIAL** — đã mở thẻ, nhấn `Escape`, thẻ đóng, focus quay về profile
    button và session còn nguyên. Luồng Tab đầy đủ không kết luận độc lập vì
    chính hướng dẫn đã ghi nhận Univer dùng `tabindex="1"`, làm bảng tính giành
    focus trước navigation.
60. **PASS, DOC FINDING với bước 20** — Unit C hiển thị
    `Phạm Thị Dung · Đơn vị C · UNIT_C · Người duyệt đơn vị`.

### 61–63 — tự cập nhật sau xử lý

61. **PASS observed** — với `SUBMIT_TIMEOUT_MS=1`, gửi Unit B tháng 03 trên
    forced stack. Browser đã chụp được detail ở trạng thái:

    ```text
    Đang tính toán
    Giai đoạn hiện tại: Đang tính toán
    Người khóa: Bộ phận xử lý
    Hồ sơ đang được máy chủ tính toán. Màn hình này sẽ tự cập nhật khi máy chủ xử lý xong.
    ```

    Ảnh: [61](../uat-artifacts/61-processing-auto-poll.png). Sau đó màn hình tự
    chuyển về `Đã nộp` / `Chờ tiếp nhận`, không bấm refresh và không thấy queue
    page nhấp nháy. Bằng chứng này xác nhận behavior; chưa dùng nó để đo lại
    chính xác chu kỳ 3 giây từ mắt người.
62. **NOT CAPTURED** — không đi được nhánh `MIN_CASH_COMMENT_REQUIRED` qua UI:
    khi dải thiếu định mức hiện, nút xác nhận yêu cầu nhận xét trước khi gửi.
    Với nhận xét hợp lệ, forced queue xử lý xong và hồ sơ về `Đã nộp`, không
    sinh banner lỗi. Không dùng API/DevTools để bypass vì đó không còn là UAT
    trình duyệt theo hướng dẫn.
63. **NOT CAPTURED** — vì không có event lỗi ở bước 62 nên chưa có banner để
    kiểm `Đóng thông báo`, persistence của dismissal hoặc nút `Làm mới` sau 80
    lần. Không tuyên bố pass.

## Tệp ảnh đã tạo

Tất cả ảnh nằm trong `/Users/zik/TIDE/uat-artifacts/`. Các ảnh chính đã được
liên kết ngay tại từng bước ở trên. Danh mục gồm các witness cho form, cảnh báo,
linked period, adjustment/provenance, approval/history, DEBT_PLAN, liquidity
1/4 và 4/4, template validation/publish, parent filters, admin read-only,
baseline overview sạch, và processing tự cập nhật.

## Điều đã không thể làm

1. Không đọc được file XLSX/PDF tải xuống từ Browser tích hợp vì Blob download
   không tạo event/file trong `/Users/zik/Downloads`; do đó chưa xác nhận các
   tiêu chí PDF/XLSX ở bước 24–25.
2. Không xác nhận pre-approval B4/B6 ở bước 28 trong cùng một chuỗi, vì thứ tự
   hướng dẫn đặt bước đó sau approval ở bước 17.
3. Không tái hiện banner `MIN_CASH_COMMENT_REQUIRED` bằng UI hợp lệ; nhánh này
   cần một setup mà server nhận submit comment rỗng trong khi client vẫn cho
   gửi, hoặc một cách tạo interleaving khác được CTO chỉ định. Em không bypass
   bằng gọi API trực tiếp.
4. Không claim Tab traversal hoàn chỉnh; đây là caveat Univer đã nêu trong
   hướng dẫn.
5. Không chạy delivery test; yêu cầu của lượt này là UAT browser và attachment
   không yêu cầu delivery test.

## Dọn máy

Stack forced và stack thường cuối cùng đã được dừng bằng
`./tools/demo-down.sh`; volumes của project demo cũng đã bị xoá theo wrapper.
Không để lại dev server ngoài Compose.

