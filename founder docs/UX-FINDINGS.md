# Rà soát UX/UI

Danh sách này chỉ ghi nhận để CTO chọn vòng xử lý tiếp theo. Mức độ là theo tác
động dự kiến trong luồng demo, chưa phải kết luận WCAG đầy đủ.

**Đây cũng là sổ nợ kỹ thuật duy nhất của dự án.** Không mở tệp thứ hai: một
quy tắc sống ở hai nơi thì chỉ một nơi được sửa, và đó là cách repo này đã mất
thời gian ba lần. Mục nào đóng thì ghi *bằng chứng đóng* ngay tại chỗ, đừng xoá
— một danh sách liệt kê thứ đã sửa như thể còn mở cũng nguy hiểm y như một
`UAT.md` cũ hai vòng. Trạng thái mới nhất nằm ở mục cuối tệp.

## ~~Từ UAT của founder — 2026-08-16~~ · **đã sửa trong UX2 (`81d92ef`)**

Hai điểm founder tìm thấy khi chạy §2.13 và §2.10 của `UAT.md`, **đã sửa trong
UX2**: tỷ lệ lưới đảo lại `1.05fr 0.95fr`, `min-width` tách theo từng bảng, và
ô nhập được chừa sẵn chỗ cho dòng lỗi. Giữ lại vì cách chẩn đoán còn dùng được —
mỗi dòng có địa chỉ mã nguồn — vì cả hai đều là một dòng CSS, và một nợ có địa chỉ thì vòng sau
không phải đi tìm lại.

| Màn hình | Mức độ | Phát hiện | Địa chỉ | Đề xuất một câu |
|---|---|---|---|---|
| Quản trị · Kỳ và lịch làm việc | khó chịu | Bảng **Các kỳ** có sáu cột và phải cuộn ngang, trong khi bảng **Lịch làm việc** bên cạnh chỉ có bốn cột và còn dư chỗ. Tỷ lệ lưới đang **ngược với nhu cầu**: bảng sáu cột nhận phần hẹp hơn. | `apps/web/src/styles.css:2760` — `grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr)`, cộng `min-width: 640px` áp cho **cả hai** bảng ở dòng 2780 | Đảo tỷ lệ để bảng kỳ rộng hơn, và đặt `min-width` theo từng bảng thay vì một số chung. |
| Mẫu biểu · Tạo mẫu biểu mới | vụn vặt | Khi mã trùng, thông báo lỗi đẩy cột trái dài ra và **hai ô nhập lệch hàng nhau**; ô `Tên mẫu biểu mới` tụt xuống thấp hơn ô `Mã mẫu biểu mới`. | `apps/web/src/styles.css:2458` — `.template-catalogue__create-fields` là lưới 2 cột, mỗi `TextInput` tự xếp nhãn → ô → lỗi nên chiều cao hai bên khác nhau khi có lỗi | Cho mỗi ô một hàng lưới chung (subgrid hoặc chừa sẵn chỗ cho dòng lỗi) để ô nhập luôn cùng một đường. |

Thông báo lỗi **hiện đúng chỗ** — ngay tại ô mã, không phải toast — nên bước 33
của `UAT.md` vẫn PASS. Cái hỏng chỉ là hàng lối.

## ~~Từ UAT bước 14–18 sau vòng D1 — 2026-08-17~~ · **đã sửa trong UX2 (`81d92ef`)**

Bước 14–17 **đạt**: từ chối khi thiếu giải trình, hộp thoại phê duyệt tuỳ chọn
duyệt được khi để trống, chuỗi badge đúng `Bản nháp → Đã nộp → Đang xử lý → Đã
phê duyệt`, và `Đang tính toán` **không xuất hiện trên badge** — đo bằng
`MutationObserver` trong suốt hai request, 0 lần.

Nhưng tab **`Lịch sử xử lý`** thì có, và nó phá bước 18.

| Mức độ | Phát hiện | Bằng chứng |
|---|---|---|
| **nghiêm trọng** | `Đang tính toán` **hiện ra với người dùng** như một bước quy trình. D28 phòng hờ 1 nói trạng thái này *"trôi qua tức thì và người dùng không thấy"* — bảng lịch sử làm nó thành một dòng ngang hàng với các bước thật | hai dòng `Bản nháp → Đang tính toán` và `Đang tính toán → Đã nộp` |
| **nghiêm trọng** | **Câu giải trình bị nhân đôi** — hiện trên cả hai dòng. `UAT.md` bước 18 nói nó phải hiện ở **đúng dòng `Đã nộp`** | cùng một câu, hai dòng, cùng 13:25 |
| khó chịu | **Thứ tự đảo**: `Đang tính toán → Đã nộp` in **trước** `Bản nháp → Đang tính toán`. Hai sự kiện được ghi trong cùng một transaction nên `at` **trùng nhau tới micro-giây**, sắp theo `at` là không xác định | đo trực tiếp trên database: cả hai `06:15:36.089332+00` |

Đây là hệ quả của D1 và không phải lỗi dữ liệu — `submission_event` ghi đúng.
Cái sai nằm ở chỗ trình bày: máy móc nội bộ được bày ra như quy trình nghiệp vụ,
trong màn hình vốn là câu chuyện kiểm toán của một lần phê duyệt tài chính.

**Đã sửa trong UX2, và bằng cách gộp chứ không lọc**: lọc một dòng sẽ để lại
`Đang tính toán → Đã nộp`, vẫn còn trạng thái ma. `collapseProcessingHistory`
gộp cặp kề nhau thành đúng hành động người dùng đã làm, khớp theo trạng thái chứ
không theo nhãn, và xử lý được cả hai chiều thứ tự — nên lỗi `at` trùng
micro-giây không còn nhìn thấy được.

*(Không phải lỗi của D1, ghi để khỏi nhầm lần sau: cột `Người thực hiện` in
`Danh tính kỹ thuật <UUID>` trong khi khối `Bản ghi phê duyệt` in `Trần Thị
Bình`. Dòng `Đã nộp → Đang xử lý` — có từ trước D1 — cũng in mã kỹ thuật, nên
đây là chuyện sẵn có.)*

## Bảng tiến độ có ô đếm `Đang tính toán` — 2026-08-17 · **báo, chưa sửa**

D1 thêm `PROCESSING` vào danh sách trạng thái mà `SubmissionProgressBoard` liệt
kê, nên màn hình theo dõi kỳ của công ty mẹ có thêm một ô **`Đang tính toán`**,
gần như luôn bằng 0 (`apps/web/src/features/submissions/SubmissionProgressBoard.tsx:10`
và `:123`).

Đây **không hiển nhiên là lỗi**, và đó là lý do ghi lại thay vì sửa luôn:

- Đọc theo D28 phòng hờ 1, trạng thái này *"trôi qua tức thì và người dùng
  không thấy"* — cùng loại rò rỉ mà UX2 đã gộp mất ở tab lịch sử.
- Đọc theo D28 phòng hờ 2, một hồ sơ **có thể** nằm lại `PROCESSING` khi bị đẩy
  sang hàng đợi; lúc đó ô đếm này chính là chỗ duy nhất người điều phối nhìn
  thấy nó đang kẹt, và bỏ ô đi là bịt mắt.

Cái thật sự đáng ghi là **hai màn hình đang trả lời khác nhau**: bộ lọc ở hàng
đợi hồ sơ **không** liệt kê `PROCESSING`
(`apps/web/src/features/submissions/SubmissionQueue.tsx:86`) trong khi bảng tiến
độ thì có. Một trong hai là cố ý và cái còn lại là sót, và không đọc được từ mã
nguồn cái nào là cái nào.

Chọn hướng nào là quyết định thiết kế, không phải sửa một dòng. Đề xuất: giữ ô
nhưng **ẩn khi bằng 0**, để nó chỉ xuất hiện đúng lúc có cái để xem — rồi cho
hai màn hình theo cùng một quy tắc.

## Rà soát J14

| Màn hình | Mức độ | Phát hiện | Đề xuất một câu |
|---|---|---|---|
| Hàng đợi hồ sơ | khó chịu | Khi bộ lọc trả về rỗng, người dùng chỉ thấy trạng thái không có kết quả; không có tóm tắt rõ các điều kiện lọc đang giữ. | Hiển thị một dòng tóm tắt các bộ lọc đang áp dụng và nút xoá lọc cạnh trạng thái rỗng. |
| Hàng đợi hồ sơ | vụn vặt | Bảng có nhiều cột nghiệp vụ và vẫn cần cuộn ngang ở màn hình hẹp, nên nút mở chi tiết có thể nằm ngoài vùng nhìn đầu tiên. | Giữ cột thao tác cố định hoặc đưa hành động mở vào nhãn hàng trong một vòng responsive riêng. |
| Chi tiết hồ sơ | khó chịu | Lỗi thao tác chuyển trạng thái và lỗi kiểm tra số liệu xuất hiện ở các khu vực khác nhau của màn hình, người dùng phải tìm lại hành động gây lỗi. | Neo thông báo lỗi ngay cạnh nhóm hành động liên quan và giữ focus tại nút cần sửa. |
| Chi tiết hồ sơ | vụn vặt | Thanh nguồn/công thức và phần lịch sử đều dùng mã kỹ thuật cho các trường định danh; đúng về dữ liệu nhưng khó đọc trong buổi trình diễn. | Giữ mã kỹ thuật để truy vết nhưng thêm nhãn ngắn giải thích mục đích của từng mã ở cùng hàng. |
| Báo cáo thanh khoản | khó chịu | Mỗi ô đã báo cáo chứa ba chỉ tiêu dọc trong một cột tháng; ở viewport hẹp việc so sánh cùng một chỉ tiêu giữa các đơn vị khá chậm. | Cho phép chọn một chỉ tiêu để làm nổi bật theo hàng hoặc bổ sung tiêu đề nhóm cố định khi cuộn. |
| Báo cáo thanh khoản | vụn vặt | Trạng thái “chưa báo cáo” lặp lại trong từng tháng dù trạng thái đã được nêu ở ô tên đơn vị. | Giữ giá trị rỗng phân biệt với số 0 nhưng dùng một nhãn gọn hơn trong các ô lặp lại. |
| Thiết kế mẫu biểu | khó chịu | Trình thiết kế có thể hiển thị vấn đề phát hành ở ô không còn tồn tại trong sheet, nhưng người dùng chưa có cách đi thẳng từ cảnh báo đó tới thao tác sửa. | Thêm liên kết hoặc nút lọc danh sách vấn đề theo “ô không tồn tại” mà không sửa nội dung workbook. |
| Thiết kế mẫu biểu | vụn vặt | Công thức hiển thị trong workbook được dùng để phát hành nhưng chưa có phần đọc lại công thức rõ ràng trong inspector. | Hiển thị công thức đã lưu ở chế độ chỉ đọc trong inspector và giữ nguyên giới hạn chỉnh sửa hiện tại. |
| Toàn bộ SPA | vụn vặt | Các chuỗi giao diện chính đã đi qua i18n; vẫn cần một kiểm tra định kỳ cho chuỗi mới trong các trạng thái lỗi và rỗng. | Giữ lint hardcoded-display-strings trong CI và bổ sung rà soát chuỗi khi thêm màn hình. |

## Từ lượt kiểm trên trình duyệt sau D2 — 2026-08-18 · **báo, chưa sửa**

Đo ở viewport **1440×900**, tài khoản `unit-a-demo`, dữ liệu demo `2026-03` vừa
reset, `SUBMIT_TIMEOUT_MS=1` để ép đường hàng đợi.

| Mức độ | Phát hiện | Bằng chứng |
|---|---|---|
| khó chịu | **Cùng một cụm từ "Đang xử lý" làm hai việc khác nhau, cách nhau vài dòng.** Nó vừa là *nhãn trạng thái* của `UNDER_REVIEW` (`states.UNDER_REVIEW`), vừa là *giai đoạn* của `PROCESSING` (`stages.processing`, `apps/web/src/i18n.ts:578`). Hồ sơ đang tính toán hiện badge `Đang tính toán` nhưng ô `Giai đoạn hiện tại` lại ghi `Đang xử lý`; hồ sơ đang thẩm định thì ngược lại — badge `Đang xử lý`, giai đoạn `Đang thẩm định`. Người đọc thấy chữ "Đang xử lý" không biết nó nói về cái nào nếu không để ý mình đang nhìn badge hay giai đoạn | chụp từ màn hình chi tiết hồ sơ `Dòng tiền Demo · Tháng 03/2026` khi ở `PROCESSING` |
| vụn vặt | Khối **Xuất hồ sơ** in "Hồ sơ ở trạng thái **bản nháp** chưa có số liệu được chốt" trong khi badge đang là `Đang tính toán`. Câu đúng về hệ quả, sai về sự thật đang hiển thị | cùng màn hình |
| khó chịu | **Người dùng phải tự tải lại trang mới biết lần nộp đã hỏng.** Màn hình không hỏi lại máy chủ; dòng thông báo có nói "Bạn có thể tải lại", nhưng với đường thành công thì việc đó vô hại còn với đường hỏng thì người dùng ngồi nhìn `Đang tính toán` cho tới khi tự nghĩ ra. Không vòng nào làm hỏng chuyện này — D2 chỉ tạo ra tình huống đầu tiên khiến nó thành vấn đề thật | không có polling trong `apps/web/src/features/submissions/` |

Cột `Người thực hiện` vẫn in `Danh tính kỹ thuật <UUID>` trên hai dòng mới, đúng
như đã ghi ở mục D1 phía trên — chuyện sẵn có, không phải của D2.

## Từ lượt kiểm tài khoản `parent-demo` — 2026-08-18

Viewport **1440×900**, dữ liệu demo `2026-03` vừa reset.

**B3 đã được chứng minh trên trình duyệt, không phải bằng may rủi.** Em chặn
`fetch` để giữ phản hồi tháng 01 lại **2.500 ms**, chọn tháng 01 rồi chọn ngay
tháng 02. Tháng 02 về trước và hiển thị; 4 giây sau — tức là sau khi phản hồi
tháng 01 đã về tay ứng dụng — bộ chọn vẫn là `2026-02` và bảng lịch vẫn là
`01/02`, `02/02`, `03/02`. Phản hồi cũ đã bị bỏ qua đúng như thiết kế. Không có
`AbortController` nào ở đây, nên phản hồi muộn **thật sự** đã tới nơi và bị
chốt thế hệ chặn lại.

**Ô đếm `Đang tính toán` trên bảng tiến độ: xác nhận có thật**, đứng ngang hàng
với các trạng thái nghiệp vụ và bằng 0 — đúng như đã ghi ở mục 2026-08-17.

Hai thứ mới, đều thuộc **dữ liệu demo** chứ không phải mã:

| Mức độ | Phát hiện | Bằng chứng |
|---|---|---|
| **khó chịu trong buổi demo** | Kỳ demo là `2026-03`, hạn xử lý `09/03/2026`, trong khi hôm nay là 18/08/2026. Nên bảng `Theo dõi kỳ` báo **`Hồ sơ quá hạn: 10`** — toàn bộ — và mỗi dòng in **`-114 ngày làm việc`**. Sản phẩm tính đúng; nhưng người xem thấy một màn hình đỏ nói mọi hồ sơ đều trễ bốn tháng | ảnh chụp bảng tiến độ, tài khoản parent |
| vụn vặt | Màn hình `Quản trị` in `00000000-0000-4000-8000-000000000954` ở cột **Tên hiển thị** của người dùng UNIT_C, trong khi ba người còn lại có tên thật. `app_user.display_name` đã có từ `0021`; đây là chỗ seed bỏ sót một dòng | bảng `Người dùng và vai trò` |

Cái thứ nhất đáng bàn trước buổi trình bày PTSC: hoặc phát hành một kỳ gần ngày
demo, hoặc chấp nhận và giải thích. Không có lựa chọn thứ ba là "để nguyên và
mong không ai nhìn cột hạn xử lý".

## Từ lượt e2e hợp nhất bốn vai — 2026-08-18

Chạy trên stack demo, kỳ `2026-03`: Đơn vị A và B nộp rồi duyệt, Đơn vị C im
lặng, Tổng công ty hợp nhất. Kết quả nghiệp vụ **đạt toàn bộ** (xem phần dưới).
Ba điều dưới đây là chuyện *dựng buổi demo*, không phải khuyết tật mã.

| Mức độ | Phát hiện | Bằng chứng |
|---|---|---|
| **nghiêm trọng với buổi demo** | **Bốn tab trong cùng một profile trình duyệt không giữ được bốn tài khoản.** Token nằm trong bộ nhớ từng tab, nhưng phiên SSO của Keycloak là **một cookie dùng chung**. Khi token của một tab hết hạn, SPA văng về màn hình đăng nhập và lần đăng nhập lại **im lặng lấy danh tính của tài khoản đăng nhập sau cùng** | tab đang là Đơn vị A (5 hồ sơ) trở thành Đơn vị C (6 hồ sơ) sau một lần bấm `Đăng nhập` không có form mật khẩu |
| khó chịu | **Không màn hình nào cho biết đang đăng nhập bằng tài khoản nào.** Quét toàn bộ DOM: không có `parent-demo`, `unit-a-demo`, cũng không có `Nguyễn Văn An`. Phải suy ra danh tính từ việc hàng đợi trả về hồ sơ của đơn vị nào | thanh trên chỉ có "TIDE · Không gian làm việc" |
| vụn vặt | Báo cáo thanh khoản mặc định mở ở **kỳ mới nhất** (`2026-12`), nơi chưa ai báo cáo, nên màn hình đầu tiên người xem thấy là một bảng toàn `Chưa báo cáo` | phải tự đổi sang `2026-03` mới thấy câu chuyện có số liệu |

Hai cái đầu cộng lại thành một cái bẫy tệ hơn cả sập: trong buổi trình bày, tab
"Tổng công ty" có thể lặng lẽ biến thành một đơn vị con **và màn hình vẫn trông
như đang chạy đúng**. Cách tránh: mỗi vai một cửa sổ ẩn danh hoặc một profile
riêng. Cách sửa đúng: hiện tên tài khoản đang đăng nhập ở thanh trên.

**Những gì đã chứng minh được trong lượt này**, ghi lại vì đây là lần đầu cả
chuỗi chạy qua giao diện thật:

- ranh giới đọc: A/B/C mỗi bên chỉ thấy hồ sơ của mình, parent thấy cả 25 —
  trên ba đơn vị có số liệu khác nhau;
- `DEBT_PLAN` của Đơn vị A: `B4` và `B6` **trống** trước phê duyệt, thành
  `4.110.998.990` và `889.002.023` sau, trong khi `B5` đứng yên ở
  `5.000.001.013`;
- hợp nhất ghim `UNIT_A · phiên bản 1` và `UNIT_B · phiên bản 1`, và ghi
  `UNIT_C · Bản nháp` vào danh sách **còn thiếu** — "chưa báo cáo" là một bản
  ghi có cấu trúc, không phải số 0;
- báo cáo thanh khoản in `Chờ đủ đơn vị` thay cho tổng, thay vì cộng hai đơn vị
  rồi gọi đó là tổng của ba;
- hộp thoại phê duyệt: duyệt được khi để trống (A), và câu nhận xét khi có gõ
  nằm đúng dòng phê duyệt chứ không lẫn sang dòng nộp (B);
- không có dòng `Đang tính toán` nào trong lịch sử của cả hai đơn vị.

## Trạng thái sau G2, UX4 và D3 — 2026-08-18, `cba7d5f`, CI xanh

Rà soát từng dòng đã ghi ở trên trước buổi demo. Một tệp findings liệt kê những
thứ đã sửa như thể còn mở thì cũng nguy hiểm y như một `UAT.md` cũ hai vòng: nó
làm người đọc đi săn lỗi không tồn tại, và làm những lỗi thật trông như nhiễu.

**Đã đóng:**

| Đã ghi | Đóng bởi | Kiểm bằng gì |
|---|---|---|
| Cùng cụm từ `Đang xử lý` cho hai thứ khác nhau | UX3 | `apps/web/test/vocabulary.test.ts` — không trạng thái nào dùng chung nhãn, và không giai đoạn nào trùng nhãn của trạng thái khác |
| Khối `Xuất hồ sơ` nói "ở trạng thái bản nháp" | UX3 | chuỗi hiện tại là `Hồ sơ chưa có số liệu được chốt nên chưa xuất được tệp.` (`i18n.ts:669`), không còn nhắc trạng thái |
| Ô đếm `Đang tính toán` bằng 0 trên bảng tiến độ | UX3 | `visibleProgressStates`, và ảnh chụp bảng D3 không có ô đó |
| Cột `Người thực hiện` in `Danh tính kỹ thuật <UUID>` | D3 | hai màn hình, hai schema, hai repository; ảnh chụp đọc `Nguyễn Văn An` |
| `Quản trị` in UUID ở cột Tên hiển thị của UNIT_C | seed | `insertAppUsers` (`packages/db/src/seed.ts`) cấp tên cho cả bốn; màn hình vẫn giữ fallback `displayName ?? userId` |
| Kỳ demo `2026-03` báo `Hồ sơ quá hạn: 10`, `-114 ngày làm việc` | D3 | kỳ suy ra theo ngày chạy; lần đo 18/08 cho `2026-09`, quá hạn `0`, còn 15 ngày làm việc |
| Không màn hình nào cho biết đang đăng nhập bằng tài khoản nào | UX4 | thẻ thông tin tài khoản; nhãn trợ năng mang tên thật ngay khi mở, chưa cần rê chuột |
| Hồ sơ kẹt `PROCESSING` khi lỗi hạ tầng | D3 | reconciler; chứng kiến trong container thật: 11 giây, `WORKER_LOST`, giữ đúng actor |

**Còn mở, và đây là toàn bộ danh sách:**

| Mức độ | Còn lại | Vì sao chưa đóng |
|---|---|---|
| ~~khó chịu~~ **đã đóng — P3 (`e73eace`)** | ~~Không có polling: một lần nộp hỏng không tự báo~~ | Chi tiết tự đọc lại 3 giây/lần khi `PROCESSING`, dừng ở mọi lối ra, trần 80 lượt; dải thông báo dẫn xuất từ `latestEvent` nên hiện cả với người mở màn hình **sau** khi đã vớt xong. **Khoảng trống đã biết:** mọi fixture dựng qua harness, chưa có gì chứng minh vòng poll được nối vào `App` thật — founder tự kiểm bằng tay, xem merge message của `e73eace` |
| **khó chịu trong buổi demo** | **Báo cáo thanh khoản mở ở kỳ mới nhất**, nơi chưa ai báo cáo. Sau D3 kỳ mới nhất là kỳ suy ra, nên màn hình đầu tiên vẫn là một bảng toàn `Chưa báo cáo` | `LiquidityReport.tsx:120-124` lấy `options[0]`, và `issuance.repository.ts:76` sắp xếp theo kỳ được phát hành gần nhất trước |
| không sửa được | **Bốn tab một profile không giữ được bốn tài khoản** | Đây là chuyện của trình duyệt và cookie SSO, không phải khuyết tật mã. UX4 làm nó *nhìn thấy được*; cách tránh vẫn là mỗi vai một cửa sổ ẩn danh |
| vụn vặt | `INSERT ... RETURNING NULL::text AS actor_name`: event trả thẳng từ một mutation luôn báo tên rỗng | Chưa màn hình nào render nó, nên là bẫy chứ chưa phải khuyết tật |
| vụn vặt | Khoá i18n `historyActorTechnical` mồ côi sau D3 | Không ai dùng nữa |
| đã biết | Thứ tự Tab sai do Univer sinh `tabindex="1"` | Cần một vòng riêng bên trong ranh giới grid |
| đã biết | Token nộp cũ có thể replay qua **vòng trả-lại thứ hai**: `RETURNED → SUBMITTED` là `SAME_VERSION` nên bộ khoá `(tenant, hồ sơ, from, to, actor, nhận xét)` khớp lại | Ghi trong `ENGINEERING-DECISIONS.md` §5c phòng hờ 5. Bịt được thì phải buộc replay vào một *lần* quy trình cụ thể — là một quyết định riêng, không phải một bản vá |

### Nợ đã chốt cách xử lý, chưa xếp vòng

**Nộp hỏng không tự báo — founder chốt 2026-08-18, chưa làm ngay.**

Cách xử lý đã chốt gồm **hai phần, không phải một**:

1. **Hỏi lại máy chủ trong lúc `PROCESSING`** — vài giây một lần, tự dừng ngay
   khi hồ sơ rời trạng thái đó. Không polling toàn cục, không websocket.
2. **Một dải thông báo hiện ngay khi hồ sơ quay về `Bản nháp`, mang theo lý do** —
   để người dùng không phải mở tab `Lịch sử xử lý` mới biết vì sao lần nộp của
   mình không thành.

Phần 2 mới là phần đắt giá, và lý do nằm ở chỗ D3 đã đổi bản chất của lỗi này.
Trước D3 hồ sơ kẹt `PROCESSING` vĩnh viễn: màn hình sai, nhưng hệ thống cũng
sai, hai bên nhất quán. Sau D3 reconciler trả hồ sơ về `Bản nháp` trong vòng 60
giây và **màn hình vẫn đứng yên**, nên câu đang hiển thị —
*"Hồ sơ đang được máy chủ tính toán"* ([i18n.ts:299](../apps/web/src/i18n.ts))
— trở thành một câu sai đúng vào lúc hệ thống tự chữa xong. Một lỗi treo vĩnh
viễn đã thành một lỗi tự khỏi trong im lặng.

Điều kiện hiện tại, đo trên mã ngày 2026-08-18:

- `refreshAfterAction()` chạy **đúng một lần** sau khi nộp
  ([App.tsx:328](../apps/web/src/App.tsx)); trong
  `apps/web/src/features/submissions/` không có `setInterval`, không có polling.
- Ở `PROCESSING`, `nextStates = []`
  ([SubmissionDetail.tsx:163](../apps/web/src/features/submissions/SubmissionDetail.tsx))
  — **không một nút thao tác nào**, `Người khóa: Máy chủ`, xuất tệp bị chặn.
- Câu hướng dẫn có bảo người dùng tải lại, nhưng nút **`Làm mới`** chỉ tồn tại ở
  màn hình danh sách
  ([SubmissionQueue.tsx:146](../apps/web/src/features/submissions/SubmissionQueue.tsx)),
  không có trên màn hình chi tiết nơi câu đó xuất hiện. **Chỉ dẫn ở một màn
  hình, nút ở màn hình khác.**
- Sau khi tải lại, lý do có nằm trong `Lịch sử xử lý` và câu chữ đã tốt:
  *"Tác vụ xử lý đã biến mất khỏi hàng đợi; hồ sơ đã được trả về bản nháp để bạn
  nộp lại."* Nhưng không có gì đẩy câu đó đến trước mắt người dùng.

**Vì sao hoãn được:** dữ liệu an toàn — D3 bảo đảm hồ sơ luôn về `Bản nháp` và
nộp lại được, không mất số liệu, không mất kỳ. Và trong cấu hình demo đường này
**không chạm tới được**: biểu mẫu xong dưới một giây trên ngưỡng 15 giây.

**Vì sao không hoãn mãi được:** đường hàng đợi chỉ chạy khi vượt ngưỡng 15 giây
hoặc khi chạm trần đồng thời và bị dồn hàng — tức là **đúng vào ngày chốt kỳ**,
khi 18 đơn vị cùng nộp. Đây là lỗi chỉ xuất hiện vào ngày duy nhất nó không được
phép xuất hiện, với người dùng đang chịu áp lực deadline. Cái mất không phải dữ
liệu mà là niềm tin: kết luận tự nhiên của một người vừa nhập xong số liệu là
*"hệ thống nuốt mất bài của tôi"*, và với một sản phẩm đang thay thế Excel — nơi
"bảng tính của tôi vẫn nằm đó" là mặc định — đó là ấn tượng khó gỡ nhất.

## Từ rà soát đối kháng của Codex — 2026-08-19, `45d6668`

Mười phát hiện. **Bốn cái đã đóng trong S1/S2/S3/S4**; sáu cái còn lại nằm dưới đây và
**chưa từng được ghi vào sổ này** cho tới hôm nay — brief S1 và S2 có nói "đã ghi
trong `UX-FINDINGS.md`" khi thực ra chưa. Sửa lại ở đây, vì một mục nợ chỉ sống
trong bản chép hội thoại là một mục nợ sẽ mất.

**Đã đóng:**

| # | Phát hiện | Đóng bởi | Bằng chứng |
|---|---|---|---|
| F3 | Một đơn vị xuất khẩu được hồ sơ của đơn vị khác — `create`/`status`/`file` chỉ lọc tenant | S1 phần A (`9bdd079`) | `assertCanReadSubmission` trích ra một chỗ dùng chung; fixture hai đơn vị **cùng tenant**, số liệu khác nhau, khẳng định cả ba tuyến và cả ca xuất khẩu của chính mình |
| F2 | Không có cổng vai trò trên tạo/sửa/publish biểu mẫu và `POST /issuances` | S1 phần B (`9bdd079`) | `assertParentApprover` ở năm điểm; bỏ nó ra thì ca âm đỏ và trả về `{ issued: [], skipped: [5] }` — một đơn vị đi thẳng vào logic phát hành toàn Tổng công ty |
| F1 | Ứng dụng chạy bằng credential chủ schema, nên mọi `REVOKE` là hình thức | S2 (`4168909`) | `current_user = tide_runtime`; `UPDATE fact_value` và `DELETE audit_log` bị PostgreSQL từ chối; `INSERT` vẫn cho phép. Control: cấp `UPDATE` cố ý → câu lệnh chạy được, thu hồi → từ chối lại |
| F4 | Reconciler có thể tuyên bố một bàn giao hợp lệ là đã mất | S3 (`e14ad22`) + S4 (`7f3687a`) | Hai nửa, sửa ở hai vòng. S3 ghi `processing_at` và cho một hồ sơ vừa claim **hai lượt quét ân hạn** trước khi bị coi là mất worker — log CI in đúng `submit_reconcile_handoff_pending ×2`. S4 đóng nửa còn lại: một claim `REPLAYED` giờ đọc trạng thái bền vững, `PROCESSING` thì giao job, `SUBMITTED` thì thôi. Không đụng máy trạng thái, nên không chạm **Ask first**. Còn lại một dư lượng **lành tính đã truy vết**: nếu worker mất thật và reconciler đã kéo về `DRAFT`, job tới muộn replay sự kiện cũ và không đổi trạng thái — đơn vị đã có `DRAFT` kèm `WORKER_LOST` từ trước, nên không có mất mát im lặng |

**Còn mở:**

| Mức độ | Phát hiện | Ghi chú |
|---|---|---|
| **đã đóng — P6 (`ff92d0b`)** | **F5 — một lỗi thoáng qua lúc boot làm hàng đợi chết tới khi restart pod.** Cả hai queue cache một promise bị reject rồi nuốt; không xoá, không thử lại. `/healthz` vẫn xanh | P6: retry có trần dùng chung cho cả hai queue (6 lần, backoff 1/2/4/8/16 s), xoá promise đã cache khi hết lượt nên `enqueue` sau đó khởi động lại được. **`/healthz` giữ nguyên nghĩa** — đề xuất gốc của Codex đòi readiness phản ánh queue, nhưng `main.ts` ghi sẵn quyết định ngược lại. Orchestrator đột biến trần lên 100.000: ba fixture đỏ |
| **chặn ở thư viện** | **F6 — reconciler đọc toàn bộ lịch sử job mỗi phút.** `findJobs(name)` không lọc trạng thái, không giới hạn; lọc ba trạng thái bằng JavaScript sau khi đã tải hết | P6 dừng đúng, kèm bằng chứng: `FindJobsOptions` của pg-boss 12.27.0 là `{id, key, data, queued}` — không có danh sách trạng thái, không có limit. `queued: true` biên dịch thành `AND state < 'active'`, tức **loại mất `active`** mà `isLivePgBossJob` cần; dùng nó là dựng lại lỗi S3. Cần một quyết định riêng: hoặc đổi thư viện, hoặc cho phép một cơ chế khác |
| đã đo cục bộ; CI còn mở | **F7 — worker submit chạy tuần tự** (`batchSize=1`, `localConcurrency=1`) trong khi trần recalc là 2 và Helm chạy một replica | P5 đo 18 job đồng loạt trên một replica, API bị giới hạn 2 CPU: cả 18 `SUBMITTED`, makespan 36,975 ms, throughput 0,487 job/s. pg-boss vẫn dùng mặc định `batchSize=1`, `localConcurrency=1`; chưa có số đo runner CI. Xem `founder docs/BRIEF-P5-REPORT.md` |
| đã đo cục bộ; CI còn mở | **F8 — bảng theo dõi kỳ gọi một truy vấn lịch cho mỗi dòng.** 38 dòng là 39 lượt đi-về tuần tự | P5 xác nhận trực tiếp: demo 10 dòng = 11 statements; 18 đơn vị × 2 biểu mẫu + 2 consolidated = 38 dòng = 39 statements. Nằm trọn trong `apps/api/src/data/` — vùng nguy hiểm; chưa sửa. Xem `founder docs/BRIEF-P5-REPORT.md` |
| vụn vặt | **F9 — luật D29 không phủ chuỗi do máy chủ sinh.** Lint chỉ duyệt JSX; `pdf.generator.ts` có `'đơn vị'` và `'kỳ'` viết thẳng trong khi các nhãn khác đi qua bảng locale | Cần một catalogue locale cho đầu ra máy chủ, và mở rộng guard thay vì coi JSX là toàn bộ bề mặt hiển thị |
| vụn vặt | **F10 — kiểm kê giấy phép container có thể bỏ sót gói npm cài toàn cục** trong base image (npm, corepack) | `UNVERIFIED` — Docker tắt lúc audit. Không hàm ý đổi allowlist |

---

## Từ rà soát đối kháng lần hai của Codex — 2026-08-20, `398c454`

Mười phát hiện mới (F11–F20), cộng một xác nhận cho F10. Orchestrator đã kiểm
lại **từng cái bằng cách chạy hoặc đọc mã**, không nhận nguyên báo cáo; cột cuối
ghi những chỗ báo cáo lệch.

| # | Mức độ | Phát hiện | Đã kiểm thế nào |
|---|---|---|---|
| F11 | **nửa web đã đóng — P1 (`7f963df`)** | **Một lượt autosave cũ có thể ghi đè giá trị mới ngay trước khi nộp.** `flush()` không nối tiếp (`packages/grid/src/batch.ts:44`), `pendingSaveRef.current` bị **thay** chứ không **nối** (`GridWorkspace.tsx:379`), nên `await` lúc nộp chỉ chờ request mới nhất (`:414`); upsert ở máy chủ là last-arrival-wins, không so `updated_at` (`submission.repository.ts:1532`) | Xác nhận bằng đọc cả ba mắt xích. Chưa dựng lại qua đường trình duyệt thật. P1 nối chuỗi **việc tạo request**, không chỉ lời hứa mà lệnh nộp chờ — một flush không phát request cho tới khi cái trước đã xong. Hai control watched-red do orchestrator tự chạy: lỗi gốc đỏ, **và bản vá nửa vời cũng đỏ**. Thêm một fixture inline cho chỗ phục hồi ở đầu chuỗi, vốn không có gì canh. **Còn mở:** ca nhiều tab / nhiều thiết bị, tức nửa upsert `ON CONFLICT` không so `updated_at` — founder chốt 20/08 để ngoài phạm vi, nằm trong `apps/api/src/data/` |
| F12 | **đã đóng — P2 (`f26ec61`)** | **Một replay khi hồ sơ đang `PROCESSING` trả về 201 mà không bảo đảm có job.** Nếu request đầu chết hoặc `enqueue` ném lỗi sau khi claim đã commit, lần nộp lại không giao việc cho ai | Xác nhận. **Báo cáo chỉ sai chỗ**: đường thật không phải dòng 189 (load-shed) mà là replay trong `commit.submit`, vì lần nộp lại gặp trạng thái `PROCESSING` nên không bao giờ vào nhánh đó. Reconciler vớt sau ~120–180 s. **P2:** một helper chung, gọi từ cả ba điểm replay. Control do orchestrator tự chạy, đặc thù đúng từng điểm — lùi site 3 thì fixture site 2 vẫn xanh và ngược lại, thứ mà hai thông báo lỗi giống hệt nhau trong report không chứng minh được |
| F13 | **đã đóng — P2 (`f26ec61`)** | **`send() === null` không chứng minh còn ai đang giữ việc.** Với job đã `failed`, `send` vẫn trả `null`, hàng vẫn `failed`, `fetch` không ra gì | Cơ chế **xác nhận bằng probe riêng của orchestrator**. Nhưng kịch bản trong báo cáo **chưa với tới được**: không đường nào gọi `enqueue` bằng một token đã có job kết thúc. Đây là **bẫy cho thay đổi kế tiếp** — nhất là cho người sửa F12 — và một **luật viết sai** trong `apps/api/AGENTS.md`, đã sửa cùng ngày. **P2:** `enqueue` soi trạng thái job thay vì giả định quyền sở hữu; job kết thúc ghi `submit_enqueue_replay_unowned` mức error và để reconciler vớt. Ngữ nghĩa pg-boss giờ có test chạy database thật, không phải mock — nên một lần nâng cấp pg-boss làm đổi hành vi sẽ bị CI bắt |
| F14 | **đã đóng — P4 (`9a79459`)** | **Worker xuất tệp báo hoàn thành khi việc ghi `FAILED` hỏng.** `catch` lồng chỉ log, hàm không ném lại, pg-boss đánh dấu xong trong khi hàng vẫn `RUNNING` mãi | Xác nhận bằng đọc: không có `throw` sau khối log (`export/queue.service.ts:290-309`) |
| F15 | **đã đóng — P4 (`9a79459`)** | **Stack demo đang chạy cũ hơn S3 và S4**, và không có cách nào nhìn ra vì `nginx.conf` chỉ báo `0.1.0` | Xác nhận bằng control: `submit_queue_started` **có** trong `/app/dist`, `submit_reconcile_handoff_pending` và `submit_enqueue_replayed` **không**. Ảnh dựng 07:33; S3 merge 10:53, S4 13:16 |
| F16 | **đã đóng — P4 (`9a79459`)** | **Vòng chờ xuất tệp trong delivery test vẫn biến lỗi HTTP thành "chậm".** Bắt được `%{http_code}` rồi không dùng; 401/500 rơi thẳng vào `sleep 2`, 60 lượt, rồi báo "timed out … to become DONE" | Xác nhận bằng đọc (`delivery-test.sh:963-992`). **S4 sửa hai helper và có ba** — brief của orchestrator gọi sai tập hợp |
| F17 | vụn vặt | Ghi tệp trước, ghi hàng sau: nếu `markDone` hỏng thì đối tượng còn trong MinIO mà không hàng nào trỏ tới, retention chỉ quét hàng `DONE` có `file_id` | Chưa tự dựng lại; đọc mã thấy hợp lý |
| F18 | vụn vặt | Cùng lớp đó ở publish và save biểu mẫu; `WorkbookFileStore` không có xoá lẫn liệt kê | Codex tự ghi `UNVERIFIED`. Chạm tầng template/binding nên là **Ask first** |
| F19 | **đã đóng — P4 (`9a79459`)** | **Fixture của S3 không chứng minh khoảng ân hạn hai lượt quét.** Hàng được bảo vệ chỉ già 1 giây trong khi hằng số là 120 giây | **Xác nhận bằng đột biến mà Codex không chạy được**: hạ ân hạn xuống `1_500` ms — sai 80 lần, phá đúng thứ S3 tồn tại để làm — cả ba fixture vẫn xanh |
| F20 | **đã đóng — P4 (`9a79459`)** | Nhánh làm mới token khi gặp 401 trong delivery test không có control nào | Orchestrator đã tự nêu trong handback S4 trước khi Codex báo. Đồng ý |
| F10 | — | **Xác nhận, không phải phát hiện mới.** Ảnh runtime có npm `10.9.3` khai `Artistic-2.0`, ngoài allowlist; `pnpm licenses list` không thấy vì nó nằm ở `/usr/local/lib/node_modules` | Xác nhận trực tiếp trong container đang chạy. **Đã đóng — P4 (`9a79459`)**: npm, corepack **và yarn** rời ảnh runtime; `/usr/local/bin` chỉ còn `node`. Guard kiểm kê mở sang **nhiều gốc** (`/usr/local/lib/node_modules` và `/opt`) sau khi review phát hiện brief chỉ đặt tên một thư mục — control trên ảnh thật: một thư mục cắm vào `/opt` bị báo, bản một-gốc không thấy gì |

### Bốn chỗ lập luận của orchestrator sai, ghi lại vì lý do quan trọng hơn bản thân lỗi

1. *"Load-shed replay nghĩa là request đầu đang giữ bàn giao"* — sai khi request
   đó chết hoặc `enqueue` của nó ném lỗi (F12).
2. *"`null` nghĩa là hàng đang có giữ việc"* — sai với job `failed` (F13). Probe
   phía sau câu đó đã kiểm `created`, `active`, `completed` rồi **dừng sớm một
   trạng thái**, và kết luận được viết thành luật trong `AGENTS.md`.
3. *"cả hai helper chờ"* — có **ba** (F16).
4. Fixture ân hạn của S3 do chính orchestrator mở rộng, và không kiểm biên
   (F19).

Ba trong bốn là **cùng một kiểu hỏng**: kiểm những ca nghĩ ra được, rồi viết kết
luận như thể đã kiểm hết tập hợp. Luật đã có sẵn trong `/AGENTS.md` — *hỏi xem
có cái thứ hai không* — và nó không tự áp dụng khi đang vội.

---

## Từ lượt CI `fad5677` — 2026-08-21

| # | Mức độ | Phát hiện | Bằng chứng |
|---|---|---|---|
| F21 | đã đo cục bộ; CI còn mở | **Recalc lúc nộp có thể vượt `statement_timeout` 30 giây trên runner CI, và chân forced-queue đỏ theo.** Chuỗi phía dưới chạy **đúng thiết kế**: `submit_enqueued` (S4) → job hỏng ba lần với `57014` trong `resolveBindings` → reconciler nhịn hết ân hạn (S3, `handoffAgeMs=109659`) → vớt về `DRAFT`/`WORKER_LOST`. Test đòi `SUBMITTED` nên đỏ | P5 đo cùng hình dạng `CASHFLOW_DEMO` trong Compose: recalc p50 2,353 ms, slowest 3,150 ms; API giới hạn 2 CPU p50 2,360 ms, slowest 4,328 ms; `resolveBindings` là một statement trả 115 dòng. Chạy delivery cục bộ exit 0/359s, còn CI runner và đúng `DELIVERY_CYCLE_0` chưa đo. **22/08, ba lượt delivery đầy đủ trên máy orchestrator — `main`, `feature/p9` và commit merge — F21 không tái hiện lần nào**, cả ba chân forced-queue đều qua; nên đây là chuyện của runner CI, không phải của mã. **Không được nới `statement_timeout` hay ngân sách poll để chữa.** Xem `founder docs/BRIEF-P5-REPORT.md` và `founder docs/REPORT-F21.md`. **Giả thuyết thiếu statistics đã bị bác bỏ** — trên database mới, chưa `ANALYZE` lại *nhanh hơn* ~3x; orchestrator dựng lại độc lập, tỷ lệ 0,418 so với 0,332 của vòng đo. **Và tiền đề của brief F21 cũng sai**: nó tính khoảng cách 18x từ con số 1.672 ms của P5, nhưng số thật hiện nay là 2,2–8,0 giây, nên khoảng cách tới 30 giây chỉ còn ~4–11x — thừa sức với một runner 2 CPU đang tranh chấp. F21 không cần lời giải thích khác thường nào; xem F21b. **Orchestrator kiểm lại và bổ sung:** dựng lại được p50 2.335 ms và `resolveBindings` 1.679 ms; rồi lấy 86 mẫu liên tiếp từ `pg_stat_activity` trong lúc câu truy vấn chạy — **86/86 ở trạng thái CPU, không một lần chờ, không khoá**. Nên 1,7 giây đó là **tính toán thuần trong PostgreSQL**, tức chuyện kế hoạch thực thi, không phải đĩa hay tranh chấp. Nó chiếm **71%** toàn bộ recalc và là thành phần lớn nhất của một lần nộp mà §5b đặt ngân sách `p95 < 2s`. **Phép đo tiếp theo là `EXPLAIN (ANALYZE, BUFFERS)`** cho câu đó. Ghi chú thêm: §5b chép cùng biểu mẫu 101 binding ở **761 ms trên M4**, P5 đo **2.353 ms** — điều kiện khác nhau nên chưa gọi là hồi quy, nhưng hai con số cần được đối chiếu |

| F22 | **đã đóng — P9** | **Phê duyệt hỏng với `CURRENCY_UNRESOLVED` khi kỳ chưa bắt đầu.** Không phải guard nhiều-tiền-tệ của báo cáo như brief đoán: phê duyệt trả **422**, hồ sơ đứng ở `UNDER_REVIEW`, không ghi dòng phê duyệt lẫn fact nào | **Nguyên nhân thật là một ranh giới, không phải tiền tệ.** `opening-balances.ts:66` đặt `valid_from` = ngày đầu kỳ (`2026-09-01`), còn watermark của snapshot là `new Date()` (`commit.service.ts:418`) — fact duy nhất ở toạ độ đó **có hiệu lực sau watermark 11 ngày**, lượt đọc ghim không thấy, `currencyFor` không có gì để suy ra và ném lỗi. Tiền đề của brief bác được ngay ở schema: `fact_value.currency_code` là **NOT NULL**. **Và bản sửa đã duyệt sẽ làm hỏng nặng hơn**: khai `'VND'` cho binding demo thoả mãn bước 2 của `currencyFor`, cho phê duyệt đi qua với số dư đầu kỳ mà lượt đọc ghim vẫn không thấy — đổi một lời từ chối nhìn thấy được lấy một con số đã ghim sai. Phần B **mở lại**; câu hỏi giờ thuộc về D7 (ghim snapshot), vùng nguy hiểm và Ask-first |

| F23 | **không phải khuyết tật — nhưng che một cái lớn hơn** | ~~`parent-demo` không có nút phê duyệt~~ → **đúng thiết kế**: kịch bản bán Bước 9 nói *Kế toán trưởng và Giám đốc **đơn vị** phê duyệt*, và tuyến seed khớp — một bước, `UNIT_APPROVER`, `is_final = TRUE`, cho cả hai template (`seed.ts:917`, `:932`) | **Chỗ hở thật là Bước 8**: *Ban TCKT Tổng công ty rà soát, **trả hồ sơ lại** kèm ý kiến*. `assertActorOwnsSubmission` (`commit.service.ts:88`) đòi trùng `entity_id` và **không có ngoại lệ nào cho `PARENT_APPROVER`** — ngoại lệ chỉ có ở đường đọc. Nên công ty mẹ **đọc được mọi hồ sơ, tác động được lên con số không**. Founder chốt 21/08: **sửa mã**, cấp đúng `SUBMITTED→UNDER_REVIEW` và `UNDER_REVIEW→RETURNED`, **không** cấp phê duyệt và **không** cấp sửa ô. **Đã đóng — P9.** `legalNextStates` và `canEditCells` tách hẳn, chứng minh qua ingress lẫn integration với decoy có dữ liệu riêng. **Orchestrator sửa thêm một chỗ vòng này bỏ sót**: cổng actor mới nuốt luôn câu trả lời của state machine — chủ hồ sơ xin một nước đi không có trong bản đồ nhận `UNAUTHORISED` thay vì `ILLEGAL_TRANSITION`. Quyền và tính hợp lệ giờ tách riêng, kèm fixture đã xem đỏ |


| F21b | **phát hiện mới, lớn hơn F21** | **`resolveBindings` thực thi ~630.000 lượt probe trên mỗi phân mảnh `fact_value` — 4,19 triệu lượt thực thi node — để trả về 115 dòng, từ một bảng có 159 dòng.** Đây không phải chuyện runner, không phải chuyện statistics, và không phải chuyện khối lượng dữ liệu. Fan-out là **cấu trúc**: binding × kỳ × entity × đệ quy | Lấy trực tiếp từ hai plan JSON vòng F21 commit. Số loop **giống hệt nhau ở cả hai plan** (629.937), nên `ANALYZE` không đổi fan-out mà chỉ đổi giá mỗi lượt probe — vì thế nó chậm đi 3x chứ không nhanh lên. Root estimate 5 dòng, thực tế 115, ở **cả hai**. Hệ quả cho pilot nặng hơn cho CI: 1,7 giây trên **87 dòng fact** không phải chậm vì dữ liệu lớn, mà vì câu truy vấn tốn công gấp ~5.500 lần đầu ra của nó; với 18 đơn vị và nhiều kỳ hơn, số loop nhân lên. §5b đặt ngân sách submit `p95 < 2s` và một mình câu này đã vượt |
| F21c | **hồi quy do chính orchestrator merge** | **Mở rộng seed của P9 làm `resolveBindings` chậm thêm 32–75%.** Cùng máy, cùng tiến trình, cùng 101 binding, cùng 66 kỳ, chỉ khác đúng `packages/db/src/seed.ts` | Đo trước-sau: seed trước P9 (`4e428c8`) 87 dòng `fact_value` → **1.695 ms** chưa analyse / 3.065 ms sau analyse; seed sau P9 → 159 dòng → **2.238 ms** / 5.360 ms. Con số trước-P9 **khớp gần đúng 1.672 ms của P5**, nên phép đo trên database mới là so sánh được với P5 — điều báo cáo F21 đã thận trọng quá mức khi từ chối. Việc mở rộng seed là **cần thiết** để duyệt được kỳ dẫn xuất, nên không lùi; nhưng nó ăn thẳng vào biên của CI, và bất kỳ bản sửa F21 nào cũng không được dựa vào một seed nhỏ |
| F24 | **đã đóng — P9, sau khi founder duyệt chạm vùng nguy hiểm** | **Hồ sơ bị trả lại rồi nộp lại thì panel "Nguồn hình thành số liệu" trống sạch — mọi ô, sau khi đã phê duyệt.** Không phải P9 gây ra: nó nằm sẵn trên `main` và bất kỳ lần nộp lại nào cũng chạm. P9 là thứ đưa nó lên đường đi bình thường, vì Bước 8 chính là trả-lại-rồi-nộp-lại | `getCellHistory` (`submission.repository.ts`) chọn `derivation_snapshot` **không `ORDER BY`, không lọc phiên bản**, nên với hai snapshot nó lấy cái của lần nộp đầu: watermark có trước lúc duyệt, `snapshot_id` khác cái mà lần duyệt ghim fact vào — mọi component rơi ra ngoài **cả hai** nhánh. Đo cục bộ, có control tách đúng một biến: luồng thẳng `snapshots=1, components=1, total=0.000000000`; luồng trả-lại `snapshots=2, components=0, total=null`. Và đo trước-sau trên **cùng một máy**: delivery test trên `main` xanh hết cả B31 lẫn B32, trên `feature/p9` đỏ ở B32 với payload `components: []`. Bản sửa nêu rõ ý định: hồ sơ đã duyệt dùng snapshot **đã ghim** (D7), còn lại dùng cái mới nhất. Fixture đòi `snapshots.length > 1` trước khi khẳng định, nếu không nó sẽ xanh trên chính câu truy vấn nó tồn tại để bắt |
| F25 | **đã đo — F21b có định luật quy mô, và nó không nằm ở số đơn vị** | **Fan-out phân rã chính xác: `probes = bindings × period_ancestors × entity_scope`.** Ở hình dạng F21: `101 × 63 × 99 = 629.937`, khớp đúng con số quan sát được. Trong đó **101 × 59 ≈ 5.959 là thuộc tính của *biểu mẫu*** — số binding và số kỳ nó yêu cầu — còn entity chỉ đóng góp qua `entity_scope`, và mỗi đơn vị thêm vào chỉ cộng **2 dòng** | Vòng đo quét từng trục, cả hai trạng thái thống kê, fixture commit kèm và **chạy lại được** — orchestrator chạy lại và ra trong vòng 1–2% mọi con số. **Trục đơn vị 4 → 19: probe 1,286×, thời gian thật +13%** (5.585 → 6.309 ms). **Trục kỳ 66 → 132: +1%, probe không đổi.** Nên câu hỏi "có sống nổi 18 đơn vị không" có đáp án là **có**; câu đúng phải hỏi là "có đủ nhanh ở 4 đơn vị không", và đáp án là **không**. Suy diễn từ định luật: form rộng gấp đôi ≈ 2×, form 3× số dòng ≈ 3×, cả hai ≈ 6× — mà báo cáo mẫu thật của khách lớn hơn form demo 17 khai báo rất nhiều |
| F25b | **sai số trong chính báo cáo của vòng đo** | **Cột "Statement ms" là thời gian của `EXPLAIN ANALYZE`, không phải thời gian chạy thật** — thổi phồng 14–55% vì phí đo từng node trên một kế hoạch có 6–7,8 triệu lượt thực thi | Fixture **có** đo `resolveMs` thật và log ra stdout (`resolve-bindings.fanout.ts:159-168`), nhưng con số đó không vào bảng. Đó là lý do báo cáo tự mâu thuẫn: handler `GET` 6.258 ms lại *nhỏ hơn* "statement" 9.192 ms mà nó chứa. Lấy số thật thì hết mâu thuẫn: **statement 6.356 ms, handler 6.309 ms — mở một biểu mẫu gần như 100% là đúng câu truy vấn này**. Số analysed thật: 5.585 / 6.309 / 5.651 / 6.356 ms cho bốn kịch bản |
| F25c | **ngân sách §5b đã vỡ, đo được** | **Submit handler 7.089 ms so với trần cứng 3.000 ms của §5b — vượt 2,4 lần.** Mở biểu mẫu 6,3 giây | Một mẫu, không phải p95 — nhưng trần cứng thì một quan sát là đủ để nói đã vượt. Ba phiên bản Node khác nhau qua ba vòng đo (22.18.0 ghim, 24.15.0 của vòng, 26.5.0 của orchestrator) mà **số phía PostgreSQL vẫn khớp trong 1–2%**, nên độ lệch Node không làm hỏng phép đo statement — chỉ ảnh hưởng phần Node của hai số handler. **Orchestrator đính chính chính mình**: đã nói với founder "mở biểu mẫu ~2,2 giây", đó là số *chưa analyse*; cơ sở dữ liệu thật thì đã analyse, nên con số trung thực là **~6,3 giây** |
| F26 | **ĐÃ REVERT 23/08 (`eaca183`) — là regression, không phải cải tiến** | `coarse_candidates` giờ dựng một CTE `MATERIALIZED` lọc theo tenant+scenario rồi join vào đó, thay vì probe bảng phân mảnh cho từng dòng của tích Descartes. **Probe của nhánh này: 625.695 → 1.** Không bỏ một vị từ nào; `tenant_id`/`scenario_id` chỉ được dời lên CTE | **Orchestrator dựng lại từng control, không đọc báo cáo.** Watched-red: thay `ordinal = 1 AND is_void = FALSE` bằng `is_void = FALSE` thì toạ độ đã void sống lại, trả `currencyCode: "VND", errorCode: "#N/A"` ở chỗ đáng lẽ rỗng — fixture đỏ đúng. **Ma trận đối chiếu không vòng tròn**: baseline commit vẫn khớp khi chạy trên SQL của `main`, tức nó thật sự là kết quả *trước* khi sửa; và nó **đỏ** khi ngữ nghĩa bị phá. 48 file / 270 test xanh. **Ngưỡng tổng không đạt và vòng dừng đúng chỗ**: `candidates` chưa được phép chạm vẫn probe 381.570 lần, trên mức 62.570. Submit 3.142,8 ms so với trần 3.000 ms — vòng báo lượt đo *trượt* dù có một lượt khác 2.994,2 ms, tức không chọn con số đẹp  **REVERT 23/08, founder duyệt.** Đo trên một máy, một tiến trình, chỉ file đó khác: `submission.commit.integration` **219.470 ms có F26 / 25.441 ms không F26**, `demo-opening` 58.604/26.700, tổng **283,4 s / 55,1 s — chậm 5,1×**. Đây là thứ làm CI `validate` đỏ giữa `59d4e44` và `5847662`, kéo Gate 1 + images + delivery path thành skip. **Lỗi ở brief của CTO, không phải ở vòng**: ngưỡng nghiệm thu là `factPartitionLoops`, mà đếm số lần dò thì **thưởng** cho việc thay index probe bằng materialisation — đúng điều `MATERIALIZED` làm. CTO đã ghi chính cái bẫy này vào `MEMORY.md` hôm trước rồi kết luận "lần này thì không sao", và không chạy suite tích hợp hai đầu. **Revert chỉ gỡ SQL, giữ toàn bộ fixture F26 viết** (ca `voidedNewest`, bộ equality chín ca + baseline, báo cáo per-partition của fanout) — đó mới là giá trị thật của vòng, và chúng đã dùng để nghiệm thu F27 một giờ trước khi revert. Equality sau revert vẫn `equal:true` → xác nhận F26 đúng là no-op ngữ nghĩa, chỉ là chuyện hiệu năng. Với F27 chồng lên: hai file đó còn 21.329 ms và 17.578 ms |
| F26b | **hồi quy trong đúng trạng thái của CI** | **Bản sửa nhanh hơn ~3x khi đã `ANALYZE`, nhưng chậm hơn ~2x khi chưa.** Đo của vòng: 3.107 → 5.810 ms (chưa analyse) và 5.755 → 2.227 ms (đã analyse). Orchestrator dựng lại: 2.236 → 4.967 và 5.138 → 1.653 | Cơ sở dữ liệu sản xuất luôn ở trạng thái đã analyse, nên đây là lợi ròng cho người dùng. Nhưng **CI dựng database mới**, và F21 đỏ đúng ở đó. Chưa xác định được database của CI đã kịp tự analyse chưa tại thời điểm chân forced-queue chạy — autovacuum naptime 60 giây và chân đó chạy ~7 phút sau bootstrap, nên nhiều khả năng là **đã** analyse; nhưng đó là suy luận, chưa đo |
| F27 | **nghiêm trọng nhất đang mở — thay thế F21** | **`resolveBindings` chết ở khoảng một nghìn dòng fact trong một tenant.** 159 dòng ≈ 2,4 giây; 359 dòng ≈ 3,8 giây; **1.159 dòng vượt `statement_timeout` 30 giây và bị huỷ**. Có **trước** F26 và F26 **không dời** bức tường đó — cả hai phiên bản đều chết ở cùng khối lượng | Đo bằng probe rải nhiễu theo phân bố thực tế: 4 đơn vị × 12 tháng × 50 chỉ tiêu **không binding nào đọc**. **Biến gây nhiễu đã bị loại**: 50 chỉ tiêu thêm vào mà giữ nguyên 159 fact chỉ đổi 2.370 → 2.460 ms, tức số chỉ tiêu không phải nguyên nhân. Nghĩa là chi phí tăng theo **tổng số dòng fact của tenant**, không theo số fact mà câu truy vấn cần — kế hoạch không loại được các chỉ tiêu vô can. **Hệ quả cho pilot:** một kỳ 20 hồ sơ ghi ~14 fact mỗi hồ sơ là ~280 fact/kỳ, nên vài kỳ dữ liệu thật là chạm tường. **Đính chính của orchestrator:** trước đó đã nói với founder "quy mô demo 3 đơn vị chạy được" — điều đó chỉ đúng với 159 dòng fact của seed, không đúng sau vài kỳ vận hành thật. **Đo thêm 23/08 (CTO, fixture F25 đã commit, shape baseline, đã `ANALYZE`, Node v26.5.0):** nhánh `candidates` dò **cả năm partition của `fact_value`, mỗi partition 381.570 lần** — tổng 1.907.850 lần dò để trả về 112 dòng — và **bốn trong năm partition trả về 0 dòng mọi lần**. `fact_value` partition theo `fiscal_year` (`0003_fact_store.sql:63`) nhưng `candidates` join sáu cột **không có `fiscal_year`**, nên không prune được partition nào. Schema vốn dựng cho việc này: `period.fiscal_year` (`0002_master_data.sql:78`) + khoá ngoại composite `(period_id, fiscal_year)` (`0003:57`) + comment giải thích ở `0002:82`; chỗ đứt là `period_scope` (`period-rollup.ts:24`) khai sáu cột và bỏ `fiscal_year`, dù cả hai nhánh đệ quy đã join `period`. Vì `period_id` là PRIMARY KEY nên `fiscal_year` bị quyết định bởi nó → thêm predicate là **no-op ngữ nghĩa**. Đã giao trong `BRIEF-F27.md`, founder uỷ quyền vùng nguy hiểm 23/08. **Prune chỉ cắt 5× số lần dò, không sửa fan-out 381.570** — nghiệm thu là bức tường 1.159 dòng, không phải số lần dò. **KẾT QUẢ 23/08 (đã merge `c666114`):** prune đạt ngưỡng (1.907.850 → 381.570, ba partition về 0 loop — không phải bốn như brief em viết, agent sửa đúng), equality chín ca `equal:true`, `resolveMs` 2.193 → 1.779 ms. **Nhưng bức tường KHÔNG được gỡ**: 1.159 dòng vẫn timeout, và vòng dừng đúng chỗ thay vì với tay sang thay đổi thứ hai. **Nguyên nhân thật, phát hiện ở dòng phụ của report và CTO tái lập độc lập: 1.159 dòng có `ANALYZE` chạy xong trong 42,982 ms, không `ANALYZE` thì timeout 30.000 ms — hơn 700×. Bức tường là planner thiếu thống kê, không phải fan-out.** Chỗ đau là DB vừa tạo đã dùng ngay (CI, delivery test, `demo-up.sh`, cửa sổ sau một đợt phát hành lớn); production nghỉ thì autovacuum đã `ANALYZE`. F21 khai tử giả thuyết thống kê dựa trên phép đo ở 159 dòng; brief F25 tự nói điều này có thể đảo chiều ở quy mô lớn **và chính brief đó cấm vòng sau kiểm nó**. Đề xuất tiếp: F28 — `ANALYZE` sau seed/bootstrap (Ask first, `packages/db`). **F28 ĐÃ CHẠY VÀ KHÔNG MERGE (23/08).** Vòng làm đúng brief, trượt ngưỡng của chính nó (suite 327 s → 704 s) và mở đầu report bằng thất bại. **Nguyên nhân, CTO bisect trên một nền một phiên: chỉ mỗi `entity_edge` lật kế hoạch.** Ở 1.159 fact, analyse toàn catalogue = 2.438 ms / 381.570 probe; analyse 5 bảng = 74 ms / 725 probe; thêm riêng `entity_edge` vào 5 bảng đó = 2.441/2.437/2.443 ms qua ba lần chạy, còn `cell_binding`, `template_version`, `hierarchy_version`, `dim_tuple`, `scenario`, `submission`, `derivation_snapshot`, `currency`, `indicator_component` đều 72–75 ms. `entity_edge` là bảng phân cấp, **ba dòng**, join ba lần trong vòng đệ quy ở `binding.repository.ts:501/:518/:529`. Thống kê chính xác về nó làm planner ước lượng sai CTE đệ quy và nổ probe **526×**. **Hệ quả:** con số 43 ms mà brief F28 dựng lên là **may mắn** — nó phụ thuộc `entity_edge` chưa analyse. Và sản phẩm đang mang **một quả mìn**: DBA chạy `ANALYZE` bảo trì thường lệ làm mọi biểu mẫu chậm ~33×, không gì nối được hai việc. Autovacuum **không** kích hoạt (bảng 3–18 dòng không chạm ngưỡng mặc định 50), nên nó nằm im tới khi có người bảo trì tay. **"Bức tường là planner chứ không phải fan-out" chỉ đúng một nửa** — planner giải thích cú swing, fan-out 381.570 là thứ khiến swing lớn đến thế có thể xảy ra. Founder chốt 23/08: **F29 vòng 1** guard khoá quả mìn (bắt bằng probe ở 359 fact: 69.195 chưa analyse so với 381.570 đã analyse — độc lập máy), **F29 vòng 2** đo prototype tách truy vấn. Hoãn cache, không làm hướng F26 |


## Vòng thiết kế lại giao diện — 2026-08-27

Phạm vi: **chỉ trình bày**. Không chạm API, không chạm `packages/db`, không chạm
`packages/calc-engine`, không chạm seed, không chạm script demo, không đổi máy
trạng thái. Diff nằm trong `apps/web/src`, hai tệp guard, và hai tệp test đi theo
markup đã đổi. Đo ở **1440×900, 1366×768, 1180×820, 1024×800 và 375×812**, tài
khoản `parent-demo`, dữ liệu `demo-up.sh` (kỳ `2026-03` + `2026-09`).

### Đã đóng

| Phát hiện | Đóng bằng | Bằng chứng |
|---|---|---|
| **Nút hamburger không làm gì.** `mobile-menu` không có `onClick`; dưới 840px thanh điều hướng là một dải 76px chỉ có icon, không nhãn, chiếm 1/5 chiều ngang màn hình điện thoại | Drawer thật: `aria-expanded`/`aria-controls`, scrim, đóng bằng Escape và bằng chọn mục. Dưới 840px thanh rail rời khỏi layout và quay lại dạng drawer có nhãn | Ảnh chụp 375×812, drawer mở, nhãn đầy đủ, mục đang chọn có thanh accent |
| **Thanh trên cùng không mang thông tin gì** — 56px cố định cho một chữ "TIDE" trùng với logo ở rail và một chip ghi "Không gian làm việc", trùng luôn với nhãn nhóm của rail. Lại còn cuộn mất, nên danh tính tài khoản biến mất trên mọi trang dài | Thay bằng breadcrumb dính (sticky): trên màn hình chi tiết nó giữ tên hồ sơ hiện tại khi tiêu đề đã cuộn khỏi màn hình, và phân đoạn đầu là nút quay lại danh sách | `position: sticky` trên `.topbar`; ảnh chụp màn hình chi tiết ở `scrollY > 0` |
| **Hover và "đang ở đây" cùng một màu nền** trong thanh điều hướng — không thể biết mình đang ở đâu khi con trỏ nằm trong rail | `nav-surface-active` cho hover, `nav-surface-selected` + thanh accent bên trái cho mục đang chọn. Ba mặt nền, mỗi mặt một trạng thái | Ba cặp tương phản mới trong `DEFAULT_CONTRAST_PAIRS`: 10.13:1, 7.35:1, 6.23:1 |
| **Cột checkbox chọn một hàng mà không có gì hiển thị** — không có thao tác hàng loạt, không còn preview panel; và bấm vào hàng cũng chỉ chọn chứ không mở | Hàng là control: tên đơn vị là nút mở, cả hàng theo nó. Bỏ cột checkbox và cột "Xem chi tiết" | 25 nút cùng đọc "Xem chi tiết" với trình đọc màn hình → nay mỗi nút mang nhãn `queue.openDetail` riêng |
| **Bảng tiến độ: bảy ô đếm ngang hàng, năm ô bằng 0**, và ô quá hạn tô đỏ báo động khi đang là 0 | Một dải chỉ số thay vì bảy thẻ; số 0 chuyển sang xám; ô quá hạn chỉ tô đỏ khi khác 0 | Ảnh chụp 1440×900 |
| **Một cột lặp lại đúng một câu trên mọi hàng** — "Bước tiếp theo" chiếm 13% chiều ngang, xuống dòng hai lần | Gộp vào ô trạng thái mà nó suy ra, dạng dòng phụ | Bảng còn 5 cột thay vì 7 |
| **Báo cáo thanh khoản không ghim cột đơn vị** trong khi cuộn ngang qua 6+ cột tháng, nên bảng tồn tại để so sánh giữa các đơn vị lại không so sánh được từ cột thứ ba trở đi | `position: sticky; left: 0` cho cột đơn vị ở cả `thead`, `tbody` và hàng tổng, kèm gợi ý bóng ở mép | Đo `scrollLeft = 124` và `400`: tên đơn vị đứng yên |
| **Hành động phá hủy là điểm nhấn thị giác** trong inspector mẫu biểu — `Xóa liên kết` viền đỏ lặp trên mọi hàng liên kết, trái với chính quy tắc trong `apps/web/AGENTS.md` | Biến thể `danger-quiet`: xám, chỉ đỏ khi hover. `danger` ồn giữ lại cho hành động phá hủy một lần (`Hủy hồ sơ`) | Ảnh chụp trình thiết kế mẫu biểu |
| **Ô đánh dấu tiến trình đọc như một nhóm radio** — vòng tròn ~18px xếp dọc cạnh nhãn, ngay dưới một cột nút | Chấm đặc nhỏ trên một sợi spine, dấu tích cho bước đã qua, không vòng viền | Ảnh chụp ở `DRAFT`, `SUBMITTED`, `RETURNED` |
| **Lỗi chặn thao tác và ô nhập giải trình nằm xa nút gây ra chúng** (ghi ở mục J14: *"người dùng phải tìm lại hành động gây lỗi"*) | Cả hai chuyển vào trong nhóm hành động, ngay dưới nút. Giữ dạng inline chứ không thành hộp thoại: câu giải trình nói về các con số trên bảng tính phía sau, hộp thoại sẽ che mất bằng chứng | Ảnh chụp luồng `Gửi duyệt` với cảnh báo định mức tồn quỹ |
| **Bộ lọc rỗng không nói vì sao rỗng** (ghi ở mục J14) | Đếm "N trong M hồ sơ" ở tiêu đề, nút `Xóa bộ lọc` ở thanh công cụ và trong chính trạng thái rỗng | Ảnh chụp: `0 trong 25 hồ sơ` |
| **`--color-surface-muted` chưa từng được khai báo** — ô nhập lý do khi bị vô hiệu hóa không có nền nào cả | Đổi sang `--color-surface-subtle`, **và** thêm guard: `check-design-tokens.mjs` nay từ chối mọi `var(--x)` trỏ tới token không tồn tại | Đã xem guard đỏ trên chính lỗi này rồi mới xanh lại |

### Cố ý không làm

- **Không đổi một chữ tiếng Việt nào của sản phẩm.** Từ vựng trên màn hình là
  quyết định sản phẩm (`apps/web/AGENTS.md`), không phải việc của một vòng giao
  diện. Khóa i18n mới chỉ cho phần tử mới (breadcrumb, drawer, bộ lọc).
- **Không đụng vào `packages/grid`.** Vùng canvas trống bên phải cột D là do
  Univer tự định cỡ, không sửa được bằng CSS ngoài ranh giới D47.
- **Không làm skeleton loading.** Trạng thái "đang tải" mới chỉ khác biểu tượng
  và `role="status"` — đủ để không còn kể câu chuyện "không có gì ở đây".

### Nợ mới / còn mở

| Mức độ | Nội dung |
|---|---|
| ~~vụn vặt~~ **đã đóng — 2026-08-28** | ~~`.preview-panel`, `.summary-list`, `.meta-list`, `.note-box`, `.mini-table`, `.amount-emphasis`, `.cash-flow-card`, `.cash-flow-table` không còn markup nào dùng~~ Đã xóa trong vòng dọn dẹp, xem mục cuối tệp |
| vụn vặt | Khóa i18n `progress.open`, `progress.openShort`, `progress.nextStep` mồ côi sau vòng này. Chưa xóa vì `test/template-i18n.test.ts` giữ một danh sách khóa viết tay có tên chúng — xóa thì phải sửa cả guard, và giữ guard đáng giá hơn ba chuỗi |
| vụn vặt | `.stacked-rows` phải nhân đôi class để thắng độ ưu tiên, vì các quy tắc chiều rộng cột desktop nằm **sau** khối media trong tệp. Thứ tự nguồn đang gánh một phần trách nhiệm mà độ ưu tiên nên gánh. **Còn mở sau vòng dọn dẹp 2026-08-28** — sửa đúng là sắp xếp lại tệp theo tầng, không phải nhân đôi thêm class |
| đã biết | Cơ sở dữ liệu demo cục bộ sau vòng này có một hồ sơ `Tổng công ty · Dòng tiền Demo · 2026-09` ở trạng thái `RETURNED` do thao tác kiểm tra bằng tay. Seed trong repo không đổi; `demo-up.sh` dựng lại là sạch |


## Vòng dọn dẹp sau thiết kế lại — 2026-08-28

Không đổi giao diện, không thêm hành vi sản phẩm. Chỉ xóa mã chết, gộp quy tắc
trùng và cắt gọn `MEMORY.md`.

### CSS đã xóa

Kiểm chứng bằng script quét **toàn bộ** nơi một class có thể được tham chiếu —
`apps/web/src`, `apps/web/test`, `packages/grid`, `apps/api`, `packages/shared`,
`tools`, `index.html` — chứ không chỉ thư mục nguồn của SPA, và đối chiếu riêng
mọi class được ghép động (`button--${variant}`, `badgeClassByState`,
`statusClass()`). 274 → 251 class; **3.722 → 3.379 dòng (−343)**.

Tám họ đã ghi nhận, cộng chín selector khác cùng lúc lộ ra:

| Họ | Vì sao chết |
|---|---|
| `.preview-panel`, `.preview-panel__header` | bảng xem nhanh của hàng đợi, đã bỏ trước vòng thiết kế lại |
| `.summary-list`, `.meta-list` | hai danh sách bên trong bảng xem nhanh đó |
| `.note-box` | khối ghi chú cũ |
| `.mini-table` | bảng thu gọn cũ |
| `.amount-emphasis` | kiểu nhấn số tiền cũ |
| `.cash-flow-card`, `.cash-flow-table`, `.cash-flow-components`, `.cash-flow-component`, `.cash-flow-component__type`, `.cash-flow-currency` | bảng dòng tiền dựng tay, đã được lưới Univer thay thế |
| `.server-calculation-notice`, `.muted-value` | hai phần tử con của bảng đó |
| `.detail-content-grid` | lưới hai cột của thân màn hình chi tiết cũ |
| `.detail-topbar__actions`, `.topbar__context`, `.topbar__eyebrow`, `.row-action`, `.table__action` | bị vòng thiết kế lại 2026-08-27 bỏ markup |
| `.returned-panel__meta`, `.history-table__actor-id` | chưa từng có markup |

Đồng thời: khối `@media (max-width: 1220px)` chỉ còn một quy tắc lặp lại đúng
giá trị mặc định của `.queue-layout` nên đã bỏ cả khối; `.action-rail` khai báo
hai lần liền nhau trong khối 1023px đã gộp; `.topbar__actions` và
`.panel-heading` mỗi cái bị tách làm hai khối đã gộp lại.

### Giữ lại có chủ đích

- **Thang màu `--color-neutral-*`.** Chín token không được `var()` tham chiếu,
  nhưng đó là **bảng màu gốc** phía sau lớp ngữ nghĩa (`--color-surface-canvas`
  chính là `neutral-50`, `--color-border-subtle` là `neutral-200`…). Xóa các
  bậc chưa dùng sẽ để lại một cái thang thủng bậc, khó thêm bậc mới cho đúng.
  Đây là token dùng chung, không phải mã chết.
- **`Checkbox` trong `components/ui.tsx` và CSS `.checkbox*`.** Hiện không có
  nơi dùng sau khi cột chọn của hàng đợi bị bỏ, nhưng đây là **primitive của bộ
  giao diện** — đã đúng về trợ năng và đã qua kiểm tương phản — chứ không phải
  phần sót lại của một màn hình bị thiết kế lại. Xóa là quyết định khác loại.
- **`.button--danger`, `.button--danger-quiet`, `.button--secondary`.** Không
  xuất hiện dạng chuỗi nguyên vẹn ở đâu vì `Button` ghép `button--${variant}`.
  Đây chính là loại selector mà một lần quét ngây thơ sẽ xóa nhầm.
- **Khóa i18n `progress.open`, `progress.openShort`, `progress.nextStep`.** Vẫn
  mồ côi. `test/template-i18n.test.ts` giữ danh sách khóa viết tay có tên chúng;
  xóa thì phải sửa cả guard, và giữ guard đáng giá hơn ba chuỗi.

### Nợ mới ghi nhận

| Mức độ | Nội dung |
|---|---|
| vụn vặt | `--font-mono` được khai báo ở vòng trước rồi để một stack mono cứng trong `.administration-code`. Đã trỏ về token; không còn font-family cứng nào ngoài `tokens.css` |
| **đã sửa 2026-08-30** | `tools/provision-pgboss.mjs` không resolve được `pg-boss` khi chạy từ gốc repo bằng Node của host, nên `pnpm demo:preflight` **thất bại ở bước `demo:reset`** dù stack đang chạy tốt. `demo-up.sh` không dính vì nó chạy bước này bên trong image API. **Đã sửa**: resolve từ ranh giới gói `apps/api`. Trước khi sửa nó chặn nguyên vòng F41 — không còn là vụn vặt |


## Nghiệm thu browser sau thiết kế lại — 2026-08-28

**Kết luận: nhận cho PoC trên desktop; chưa nhận là enterprise-ready trên
mobile.** Không phát hiện chặn đường PoC khi trình diễn bằng laptop và các
browser profile đã đăng nhập sẵn. Không mở thêm vòng đổi phong cách trước buổi
diễn; các mục dưới đây thuộc một vòng mobile/accessibility riêng sau PoC.

Điều kiện đo: `main` tại `90482ce`, production container đang chạy, tài khoản
`parent-demo`, viewport `1440×900` và `375×812`, thao tác bằng Codex in-app
Browser. Hàng đợi, mở chi tiết bằng cả hàng, thứ bậc hành động, bảng tiến độ,
trạng thái rỗng và cột đơn vị ghim khi cuộn ngang đều PASS. `pnpm lint`,
`pnpm typecheck` và web suite 122 test cũng PASS; CI/linux-amd64 chưa có bằng
chứng cho commit này cho tới khi founder push.

### Còn mở

| Mức độ | Phát hiện đã nhìn thấy | Điều kiện đóng |
|---|---|---|
| pilot hardening | Trên `375×812`, dòng metadata ngay dưới sticky header của chi tiết hồ sơ bị che/cắt một phần | Mở một hồ sơ mobile ở đầu trang; toàn bộ tên mẫu biểu, kỳ và loại hồ sơ phải đọc được, không dựa vào DOM hay ảnh ở trạng thái đã cuộn |
| pilot accessibility | Mở drawer rồi nhấn Tab bốn lần nhưng focus vẫn ở `Đóng thanh điều hướng`; không thấy nó đi qua `Tổng quan`, `Hồ sơ`, `Mẫu biểu`, `Báo cáo`. Escape có đóng drawer và trả focus về hamburger | Browser fixture hoặc walkthrough nhìn thấy thứ tự focus đi qua toàn bộ control trong drawer, giữ focus trong drawer khi mở, và trả về trigger khi đóng |
| pilot hardening | Khi drawer mở, cuộn trên vùng scrim vẫn làm nội dung và scrollbar của trang phía sau di chuyển | Ghi `scrollY` trước/sau thao tác cuộn trên scrim và chứng minh không đổi trong khi drawer mở |
| cần quyết định sản phẩm | `Tổng quan` mở kỳ `09/2026`, còn báo cáo thanh khoản mở `01/2026`. Chưa đủ bằng chứng để gọi một trong hai là sai; hai màn hình có thể đang theo hai quy tắc mặc định khác nhau | Founder/chủ nghiệp vụ chọn một quy tắc mặc định hoặc ghi rõ vì sao hai màn hình cố ý khác nhau, rồi mới brief code |
| vụn vặt | Keycloak hiển thị tiếng Anh trong khi SPA là tiếng Việt | Không chặn PoC vì A4.3 dùng profile đăng nhập sẵn; xử lý trong cấu hình realm/theme của pilot, không hardcode trong SPA |

Phần submit/return đầy đủ trong handback của vòng thiết kế lại vẫn là **claim của
implementer**, không phải ca mutation được vòng nghiệm thu read-only này lặp
lại. Bằng chứng browser của lượt này chỉ gồm đăng nhập/đăng xuất, điều hướng,
lọc, cuộn và mở màn hình; không thay đổi dữ liệu workflow.
