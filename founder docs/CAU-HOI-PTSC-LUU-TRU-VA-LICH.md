# Câu hỏi gửi PTSC — kho lưu trữ tệp (Ceph) và lịch làm việc

Soạn 2026-09-26. Phần A gửi bộ phận hạ tầng CNTT, phần B gửi bộ phận nhân sự
hoặc văn phòng. Mỗi câu ghi **vì sao TIDE cần** và **nếu chưa có câu trả lời
thì TIDE làm gì**, để PTSC biết câu nào gấp.

## A. Kho lưu trữ tệp — Ceph Object Gateway (giao diện S3)

TIDE lưu hai loại tệp trên kho S3 của PTSC:

- **Biểu mẫu đã phát hành**: bố cục của từng phiên bản biểu mẫu. Mỗi tệp vài
  chục KB, ghi một lần, không bao giờ sửa hoặc xoá.
- **Tệp xuất** (PDF, Excel) người dùng tải về. Mỗi tệp khoảng 20–40 KB. Tệp
  cũ được TIDE tự xoá sau một số ngày cấu hình được.

TIDE chỉ dùng bốn thao tác S3: ghi đối tượng, đọc đối tượng, kiểm tra đối
tượng có tồn tại, và xoá đối tượng (chỉ ở kho tệp xuất). TIDE **không** tự tạo
bucket, không liệt kê bucket, không dùng versioning, lifecycle hay mã hoá phía
máy chủ. Bản thử nghiệm của TIDE đã chạy trên Ceph RGW 19.2.3 (Squid).

| # | Câu hỏi | Vì sao cần | Nếu chưa có |
|---|---|---|---|
| A1 | **Địa chỉ endpoint S3** mà cụm Kubernetes chạy TIDE gọi tới được (tên miền, cổng, HTTP hay HTTPS)? | Là tham số bắt buộc khi cài | Không cài được lên môi trường PTSC |
| A2 | Nếu là HTTPS: chứng chỉ do **CA nội bộ** của PTSC ký hay CA công cộng? Nếu nội bộ, xin tệp chứng chỉ CA gốc (và CA trung gian nếu có), định dạng PEM. | Máy chủ TIDE chỉ tin CA công cộng; CA nội bộ phải được nạp vào khi cài | TIDE bổ sung tham số nạp CA vào chart Helm; không có tệp CA thì kết nối HTTPS bị từ chối |
| A3 | Kho có hỗ trợ **địa chỉ kiểu đường dẫn** (`https://s3.ptsc.local/ten-bucket/...`) không, hay chỉ kiểu tên miền con (`https://ten-bucket.s3.ptsc.local/...`)? | TIDE gọi theo kiểu đường dẫn | Nếu chỉ có kiểu tên miền con, TIDE cần thêm một tham số cấu hình |
| A4 | **Tên region / zonegroup** dùng khi ký yêu cầu S3 (ví dụ `default`, `us-east-1`)? | Chữ ký S3 (SigV4) có ghi region; ghi sai thì máy chủ từ chối | TIDE thử với giá trị mặc định khi kiểm thử cài đặt |
| A5 | PTSC **tạo sẵn hai bucket** cho TIDE (đề xuất tên `tide-workbooks` và `tide-exports`), hay cho TIDE một tài khoản được phép tự tạo? | TIDE không tự tạo bucket khi chạy | Đề xuất: PTSC tạo sẵn, TIDE chỉ cần quyền trên hai bucket đó |
| A6 | **Cặp khoá truy cập** (access key / secret key) cho TIDE, với quyền tối thiểu: đọc, ghi, kiểm tra đối tượng trên cả hai bucket, và xoá đối tượng trên bucket tệp xuất. Khoá được giao qua kênh nào, và ai là người xoay vòng khoá? | Khoá được lưu trong Kubernetes Secret, không nằm trong mã nguồn | Không chạy được |
| A7 | Có **hạn mức dung lượng** (quota) hoặc giới hạn số đối tượng cho mỗi bucket không? | Để ước tính và cảnh báo trước khi đầy | Ước tính của TIDE cho giai đoạn 1: dưới 1 GB/năm |
| A8 | Kho có **sao lưu** hoặc nhân bản sang site khác không? Cần thời gian khôi phục bao lâu? | Biểu mẫu đã phát hành là một phần hồ sơ đã duyệt, mất là không dựng lại được | TIDE ghi vào kế hoạch vận hành là PTSC chịu trách nhiệm sao lưu kho |
| A9 | Có **proxy** hoặc tường lửa giữa cụm Kubernetes và endpoint S3 cần mở cổng không? Ai là đầu mối mở? | Để kiểm thử kết nối sau khi cài | Kiểm thử sau cài đặt sẽ báo lỗi kết nối |
| A10 | Có sẵn **môi trường thử nghiệm** (bucket riêng) để TIDE chạy bài kiểm tra tương thích trước khi lên môi trường chính không? | TIDE có sẵn một bộ kiểm tra tương thích S3; chạy trên kho thật của PTSC là cách nhanh nhất phát hiện khác biệt cấu hình | Chạy trực tiếp trên bucket chính, với tài khoản của TIDE |

## B. Lịch làm việc

TIDE tính hạn xử lý hồ sơ theo **ngày làm việc và giờ hành chính** của PTSC,
không theo lịch dương thuần. Lịch hiện nạp theo lịch nghỉ của cán bộ, công
chức do Nhà nước công bố, và đang dừng ở **31/01/2027**, vì lịch nghỉ Tết Đinh
Mùi 2027 mới ở dạng tờ trình (Bộ Nội vụ trình Chính phủ ngày 11/09/2026:
nghỉ 04–10/02/2027).

| # | Câu hỏi | Vì sao cần |
|---|---|---|
| B1 | **Giờ hành chính** của PTSC: TIDE đang dùng 08:00–17:00, thứ Hai đến thứ Sáu. Đúng không? Có làm **sáng thứ Bảy** không? Các đơn vị thành viên có giờ khác nhau không? | Hạn tính theo giờ làm việc; sai giờ là sai hạn |
| B2 | Với các ngày **hoán đổi** mà Nhà nước áp dụng cho công chức — ví dụ năm 2026 **làm bù thứ Bảy 22/08, nghỉ thứ Hai 31/08** — PTSC có áp dụng theo không? | Doanh nghiệp được tự quyết. TIDE hiện **không** áp dụng ngày hoán đổi 22/08 ↔ 31/08 |
| B3 | Dịp Quốc khánh, PTSC nghỉ thêm ngày **01/09 hay 03/09**? | Luật cho doanh nghiệp chọn một ngày liền kề. TIDE hiện dùng 01/09, theo lịch của công chức |
| B4 | PTSC có **thông báo lịch nghỉ nội bộ hằng năm** không? Ai ban hành, thường vào tháng nào? Có thể gửi TIDE bản năm 2027 khi có không? | Lịch năm 2027 từ tháng 2 trở đi chỉ nạp khi có quyết định chính thức. Không có lịch thì TIDE **từ chối** phát hành kỳ có hạn rơi vào khoảng đó, thay vì đoán |
| B5 | PTSC có ngày nghỉ riêng không có trong lịch Nhà nước (ví dụ ngày truyền thống ngành Dầu khí, ngày thành lập công ty) không? | Nếu nghỉ thì hạn phải lùi qua ngày đó |
