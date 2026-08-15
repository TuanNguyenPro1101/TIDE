# Rà soát UX/UI — J14

Danh sách này chỉ ghi nhận để CTO chọn vòng xử lý tiếp theo; J14 không sửa các
điểm dưới đây. Mức độ là theo tác động dự kiến trong luồng demo, chưa phải kết
luận WCAG đầy đủ.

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
