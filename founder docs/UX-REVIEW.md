# UX1 — rà soát bố cục, mật độ và giọng điệu

Ngày đo: 2026-08-15. Môi trường: demo Compose thật từ `./tools/demo-up.sh`,
tài khoản `parent-demo`, viewport 1440×900; kiểm tra bổ sung hành động hàng tại
1280×900.

Tài liệu này được viết trước mọi thay đổi mã nguồn. Nó là quyết định thiết kế
của vòng UX1; phần triển khai phải giải thích nếu đi khác tài liệu này.

## Kết luận từ sáu quan sát trong brief

1. **Đồng ý:** kicker + tiêu đề + mô tả đang lặp thành một công thức trên gần
   mọi màn. Thanh trên cùng còn nhắc lại tên màn lần nữa. Màn được gọi tên quá
   nhiều lần trước khi người dùng thấy số liệu.
2. **Đồng ý:** nhiều câu mô tả chỉ diễn giải lại danh từ trong tiêu đề. Ví dụ
   “Theo dõi các hồ sơ cần xử lý trong kỳ” không làm thay đổi cách đọc
   “Danh sách hồ sơ”.
3. **Đồng ý, có giới hạn:** không phải mọi card đều sai. Card phù hợp với một
   mô-đun phụ độc lập như thao tác, tiến trình hoặc cảnh báo. Sai ở chỗ toàn bộ
   trang, bảng dữ liệu và từng mô-đun phụ đều nhận cùng viền, nền và bán kính,
   nên page chrome và dữ liệu có cùng trọng lượng.
4. **Bác bỏ số đo cũ, giữ vấn đề:** trên `main` hiện tại hàng đợi hiển thị **9
   hàng**, không phải 3, ở 1440×900. Hàng cao 52,5 px và bốn cột được nêu trong
   definition of done không wrap. Tuy nhiên 9 vẫn thấp hơn chuẩn 12; phần đầu
   trang và toolbar vẫn lấy quá nhiều chiều cao.
5. **Bác bỏ trên `main` hiện tại:** ở 1280×900, bảng rộng 902 px trong vùng nội
   dung 902 px, không có horizontal scroller; nút “Xem chi tiết” kết thúc tại
   x=1195 trong viewport 1280 px. Vấn đề này đã được sửa trước UX1. UX1 phải giữ
   kết quả đó, không “sửa” lại bằng một cơ chế mới.
6. **Đồng ý về hierarchy, không đồng ý với chữ “chỉ”:** trạng thái không chỉ
   mang bằng màu; pill đã có nhãn chữ. Nhưng “Bản nháp” và trạng thái cần chú ý
   vẫn có kích thước/hình khối gần như nhau. Trạng thái bình thường cần lùi
   xuống; trạng thái cần hành động cần thêm dấu hiệu cấu trúc như accent của
   hàng hoặc trọng lượng chữ, không dựa riêng vào màu.

## Kiểm kê từng màn

### Khung ứng dụng dùng chung

- **Mục đích:** giữ điều hướng chính, ngữ cảnh môi trường và phiên đăng nhập.
- **Người dùng:** mọi vai trò đã đăng nhập.
- **Việc đầu tiên:** nhận biết đang ở đâu rồi đi thẳng vào tác vụ của màn.
- **Cản trở hiện tại:** thanh trên cùng hiển thị `TIDE` và tên màn trong khi
  sidebar và `h1` đã cung cấp cùng thông tin. Topbar cao 76 px nhưng không mang
  dữ liệu hay hành động nghiệp vụ.

### Đăng nhập

- **Mục đích:** bắt đầu phiên SSO.
- **Người dùng:** người chưa xác thực.
- **Việc đầu tiên:** bấm “Đăng nhập”.
- **Cản trở hiện tại:** bố cục một card trung tâm là phù hợp; kicker “Điều phối
  hồ sơ” không giúp quyết định nhưng mức độ lặp thấp hơn trong app. Không có lỗi
  composition cần ưu tiên hơn các màn nghiệp vụ.

### Danh sách hồ sơ

- **Mục đích:** tìm, sắp xếp và mở hồ sơ cần xử lý.
- **Người dùng:** kế toán đơn vị, chuyên viên/kiểm soát viên công ty mẹ.
- **Việc đầu tiên:** lọc đúng kỳ/trạng thái hoặc mở một hàng.
- **Cản trở hiện tại:** topbar, kicker, `h1`, mô tả và padding của outer card
  đẩy bảng xuống. Toolbar cao và tách như một card con. Baseline chỉ có 9/15
  hàng trên fold; mỗi hàng 52,5 px. Bảng hiện không wrap các cột đơn vị, kỳ,
  trạng thái, phiên bản và không overflow ở 1280 px — đó là invariant phải giữ.
- **Không làm trong UX1:** đề xuất tóm tắt filter và nút xoá filter trong
  UX-FINDINGS thêm hành vi mới, nên chỉ ghi nhận.

### Tổng quan kỳ

- **Mục đích:** nhìn nhanh trạng thái toàn kỳ và mở hồ sơ cần xử lý.
- **Người dùng:** chuyên viên/kiểm soát viên công ty mẹ.
- **Việc đầu tiên:** chọn kỳ, nhìn số quá hạn, rồi mở hàng cần hành động.
- **Cản trở hiện tại:** ba mô tả liên tiếp đều nói lại tên section. Bảng có 9
  cột trong 1062 px; hàng baseline cao khoảng 107 px vì mã đơn vị, tên mẫu,
  UUID sự kiện và bước tiếp theo wrap. Toàn trang cao 1820 px dù chỉ có 10 hồ
  sơ. Hàng quá hạn đã có nền riêng — điểm này đúng và phải giữ.

### Chi tiết hồ sơ

- **Mục đích:** hiểu hồ sơ, xem/nhập số liệu và thực hiện bước workflow hợp lệ.
- **Người dùng:** người lập hồ sơ hoặc người duyệt tuỳ phạm vi truy cập.
- **Việc đầu tiên:** đọc trạng thái và kỳ, sau đó vào nội dung hoặc thao tác kế
  tiếp.
- **Cản trở hiện tại:** “Chi tiết hồ sơ” xuất hiện ở topbar, kicker và mô tả;
  `h1` chỉ là tên đơn vị nên mẫu biểu chưa nằm trong điểm nhìn chính. Ở hồ sơ
  chỉ đọc, card “Thao tác” vẫn dành diện tích cho nhóm có 0 action. Metadata,
  tab, nội dung và action rail đều có nhịp dọc rộng như nhau.
- **Giới hạn:** không đổi legal next states, transition, validation, export hay
  việc có/không có action. Chỉ thay cách nhóm và trình bày dữ liệu sẵn có.

### Vùng bảng tính của hồ sơ

- **Mục đích:** nhập hoặc đối chiếu sáu tháng số liệu trong ngữ cảnh hồ sơ.
- **Người dùng:** kế toán nhập liệu; người duyệt ở chế độ chỉ đọc.
- **Việc đầu tiên:** chọn ô cần nhập/kiểm tra; khi có cảnh báo thì nhận ra tháng
  cần xem.
- **Cản trở hiện tại:** grid chỉ bắt đầu quanh y=686 ở viewport đầu. Cảnh báo
  sáu tháng, tiêu đề, mô tả trạng thái và source bar chiếm nhiều hàng trước dữ
  liệu. Không thay Univer hay chiều rộng sáu tháng; horizontal scroll của sheet
  là quyết định đã chấp nhận.

### Lịch sử xử lý

- **Mục đích:** truy vết transition, actor, thời gian và nhận xét.
- **Người dùng:** người lập, người duyệt và kiểm soát viên.
- **Việc đầu tiên:** quét theo cột để tìm sự kiện và nhận xét liên quan.
- **Cản trở hiện tại:** table structure đúng và actor kỹ thuật được ghi trung
  thực. Nhưng outer card, heading, mô tả và padding làm một sự kiện cao 75,5 px;
  UUID và timestamp vẫn dễ chiếm nhiều dòng ở chiều rộng hẹp.
- **Giới hạn:** không phát minh display name và không rút gọn UUID thành chuỗi
  mất nghĩa.

### Báo cáo thanh khoản

- **Mục đích:** so sánh số dư cuối kỳ, định mức và nhu cầu vốn giữa đơn vị theo
  sáu tháng.
- **Người dùng:** Ban TCKT/công ty mẹ.
- **Việc đầu tiên:** chọn kỳ rồi quét một chỉ tiêu theo hàng/cột.
- **Cản trở hiện tại:** điều khiển kỳ đứng tách khỏi title; page panel lại là
  card. Với dữ liệu chưa duyệt, “Chưa báo cáo” xuất hiện ở nhãn hàng và lặp lại
  trong cả sáu ô tháng, che mất cấu trúc so sánh. Mô tả ba chỉ tiêu có ích và
  được giữ.
- **Không làm trong UX1:** chọn một chỉ tiêu để highlight là hành vi mới.

### Danh mục mẫu biểu

- **Mục đích:** xem phiên bản, mở bản hiện có hoặc bắt đầu tác vụ tạo mới.
- **Người dùng:** người thiết kế/quản trị mẫu.
- **Việc đầu tiên:** mở phiên bản hoặc tạo mẫu/phiên bản.
- **Cản trở hiện tại:** kicker và `h1` cùng là “Mẫu biểu”; toàn bộ bảng hai hàng
  nằm trong một card lớn. Hai action trong mỗi hàng có trọng lượng gần nhau dù
  một action chỉ xem và một action tạo dữ liệu mới.

### Trình thiết kế mẫu biểu

- **Mục đích:** xem/chỉnh workbook, binding và band; phát hành draft.
- **Người dùng:** người thiết kế mẫu.
- **Việc đầu tiên:** chọn ô, đọc binding hoặc lưu/phát hành khi là draft.
- **Cản trở hiện tại:** kicker “Chỉnh sửa mẫu biểu” lặp `h1`; ở bản published,
  description read-only là thông tin thật nên phải giữ. Inspector có các band
  row bị chia thành nhiều mẩu chữ vì bốn phần tử chen trong chiều rộng hẹp.
- **Không làm trong UX1:** liên kết từ publish issue tới ô và formula inspector
  là hành vi/tính năng mới.

### Quản trị chưa khả dụng

- **Mục đích:** nói rõ module chưa mở và phạm vi dự kiến.
- **Người dùng:** quản trị viên.
- **Việc đầu tiên:** hiểu đây chưa phải chức năng có thể thao tác.
- **Cản trở hiện tại:** một trang placeholder được dựng như hai card lồng nhau;
  kicker workspace và h1 không thêm thông tin. Câu “chưa mở” là nội dung quan
  trọng nên phải giữ, nhưng nên đọc như empty state duy nhất.

## Patterns UX1 chuẩn hoá

### 1. Một page heading, một lần gọi tên

- Nội dung trang có đúng một `h1` và là tên mà người dùng dùng để nhận diện màn.
- Topbar không nhắc lại tên màn; nó chỉ giữ product/environment/session chrome.
- Bỏ kicker khỏi page heading. Kicker chỉ còn khi nó phân biệt một ngữ cảnh mà
  title không thể hiện.
- Description chỉ giữ nếu nó thêm điều kiện nghiệp vụ, phạm vi dữ liệu hoặc
  trạng thái read-only. Câu diễn giải lại title bị bỏ khỏi markup, không chỉ ẩn
  bằng CSS.

### 2. Canvas cho trang, card cho mô-đun phụ

- Root page không có viền, bán kính hoặc nền panel chỉ để “đóng khung”.
- Card chỉ dùng khi nội dung có ranh giới tác vụ độc lập: action rail, workflow,
  inspector, confirmation/error/empty state.
- Section trong cùng một luồng được phân bằng heading, spacing và rule mảnh,
  không bằng nhiều hộp trắng đồng cấp.

### 3. Bảng nghiệp vụ compact và quét theo cột

- Header và cell dùng một nhịp padding compact; dữ liệu chính một dòng khi còn
  đủ nghĩa.
- Queue giữ entity, period, state, version không wrap và giữ action trong
  viewport 1280 px.
- Secondary technical identifiers không được tranh vai trò với tên nghiệp vụ;
  vẫn hiện đầy đủ ở nơi truy vết cần nó.
- Bảng Tổng quan gom các mẩu cùng một khái niệm vào một cột thay vì dành mỗi
  mẩu một cột hẹp. Không bỏ dữ liệu và không đổi action.

### 4. Trạng thái có thứ bậc, không chỉ palette

- Draft/cancelled dùng trọng lượng thấp.
- Returned/overdue giữ nhãn chữ và nhận thêm accent cấu trúc ở hàng/khối.
- Approved giữ tín hiệu thành công nhưng không lấn át action đang chờ.
- Không đổi state name, sort order hoặc state machine.

### 5. Một empty state và một error placement

- Empty state dùng component chung, compact, nằm đúng nơi dữ liệu đáng lẽ xuất
  hiện; không tạo một “landing card” lớn cho trạng thái rỗng.
- Error thuộc control/form nào nằm sát control/form đó. Error cấp màn nằm ngay
  dưới page heading và trước dữ liệu. Không đổi validation hoặc focus policy
  trong UX1.

### 6. Form-control rhythm và focus

- Label → control → hint/error dùng cùng gap; toolbar giữ một hàng ở desktop.
- Mọi button, link-like action, input, select, checkbox và tab dùng cùng
  `:focus-visible` outline token; không dựa vào hover.
- DOM order giữ đúng reading order: navigation → page heading/actions → filters
  → data; detail heading/meta → tabs/content → action rail; grid phải Tab vào
  được và Shift+Tab ra được.

### 7. Giọng điệu ngắn, nghiệp vụ

- Tên đúng vocabulary đã chốt: kỳ, hồ sơ, đơn vị.
- Bỏ câu “màn này dùng để…” khi title và control đã nói đủ.
- Giữ câu giải thích hậu quả hoặc điều kiện: read-only, chưa thể export, dữ liệu
  chỉ lấy từ hồ sơ đã duyệt, validation và immutability.

## Baseline và bằng chứng sẽ so lại

| Bằng chứng before | Điều phải đo lại sau triển khai |
|---|---|
| `ux1-evidence/before-submission-queue.png` | ≥12 hàng trên fold; key cells không wrap |
| `ux1-evidence/before-overview.png` | hàng không còn 107 px do cột quá hẹp |
| `ux1-evidence/before-submission-detail.png` | title/metadata/action rõ trong viewport đầu |
| `ux1-evidence/before-grid-workspace.png` | grid xuất hiện sớm hơn, vẫn scroll/focus được |
| `ux1-evidence/before-processing-history.png` | cột và UUID vẫn đọc/truy vết được |
| `ux1-evidence/before-liquidity-report.png` | cấu trúc sáu tháng rõ, empty không lặp thành nhiễu |
| `ux1-evidence/before-template-catalogue.png` | table/action hierarchy gọn, không outer-card dư |
| `ux1-evidence/before-template-editor.png` | inspector và band row có nhịp đọc ổn định |
| `ux1-evidence/before-administration.png` | một empty state duy nhất, không card lồng card |

Các ảnh after sẽ dùng đúng viewport, đúng màn và tên tương ứng. Không ảnh nào
được dùng làm bằng chứng cho một bước nó không hiển thị.
