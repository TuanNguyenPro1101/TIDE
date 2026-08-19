# KỊCH BẢN MINH HOẠ

## Ước tính dòng tiền Quý 3 – Quý 4 năm 2026
### Từ đơn vị thành viên đến Tổng công ty, trên nền tảng **TIDE**

> **Mục đích tài liệu:** Minh hoạ bằng một nghiệp vụ cụ thể của Ban Tài chính Kế toán để thấy rõ cách vận hành và giá trị thực tế của nền tảng. Số liệu trong tài liệu là số giả định.
> **Tài liệu tham chiếu:** *Định vị giải pháp và Phạm vi triển khai — Giai đoạn 1*, Mục 2.4 và Mục 4.2.
> **Phiên bản:** Draft 0.3

---

## 1. Bối cảnh nghiệp vụ

### 1.1 Yêu cầu

Ban Tài chính Kế toán Tổng công ty cần **ước tính dòng tiền 6 tháng cuối năm 2026** của toàn hệ thống, chi tiết theo tháng, để:

- Điều hành thanh khoản: biết trước đơn vị nào thiếu hụt, thiếu vào tháng nào, thiếu bao nhiêu
- Lập kế hoạch vay – trả nợ và điều hoà vốn nội bộ
- Cảnh báo sớm rủi ro thu hồi công nợ
- Cập nhật lại hàng tháng khi tình hình thay đổi (rolling forecast)

### 1.2 Vì sao ERP và Data Platform không giải quyết được bài toán này

ERP ghi nhận **sự việc đã xảy ra**: hợp đồng đã ký, hoá đơn đã xuất, tiền đã thu. Data Platform lưu trữ và chuẩn hoá các số liệu đó để phân tích.

Nhưng ước tính dòng tiền cần những thông tin mà **không hệ thống nào sinh ra được**, vì chúng là phán đoán của con người:

| Thông tin | Có trong ERP? |
|---|---|
| Hợp đồng HĐ-2508, khách hàng C, giá trị còn lại 260 tỷ | ✓ Có |
| **Dự kiến thu tiền vào tháng nào** | ✗ Không — phán đoán của người phụ trách |
| **Khả năng thu được bao nhiêu phần trăm** | ✗ Không — đánh giá rủi ro |
| **Tình hình đàm phán, vướng mắc nghiệm thu** | ✗ Không — nhận định nghiệp vụ |
| **Kế hoạch chi mua sắm 6 tháng tới** | ✗ Không — dự định chưa phát sinh |

Nền tảng này là nơi các phán đoán đó được **nhập, kiểm soát, phê duyệt và lưu vết** — rồi kết hợp với dữ liệu gốc từ ERP để cho ra bức tranh dòng tiền.

### 1.3 Cách làm hiện nay

| Bước | Thực trạng |
|---|---|
| Phát hành | Ban TCKT gửi file mẫu Excel qua email tới các đơn vị |
| Nhập liệu | Mỗi đơn vị mở file riêng, tự tra số dư đầu kỳ, tự tra danh sách hợp đồng, tự gõ lại số từ file khác |
| Nộp | Gửi file đính kèm qua email; đơn vị nộp trễ phải gọi điện nhắc |
| Tổng hợp | Chuyên viên TCKT mở 18 file, copy từng vùng vào file tổng hợp |
| Rà soát | Phát hiện sai lệch phải quay lại hỏi từng đơn vị, không biết ai đã sửa số nào |
| Phê duyệt | Ký trên bản in hoặc xác nhận qua email |
| Cập nhật kỳ sau | Lặp lại toàn bộ quy trình từ đầu |

**Hệ quả thường gặp:** thời gian tổng hợp dài; các đơn vị dùng phiên bản mẫu khác nhau; công thức bị đè hoặc gãy tham chiếu; không so sánh được ước tính lần này với lần trước; không đánh giá được đơn vị nào ước tính sát thực tế.

---

## 2. Kịch bản trên nền tảng — 12 bước

### Bước 1 — Ban TCKT thiết kế biểu mẫu

Chuyên viên Ban TCKT tạo biểu mẫu **"Ước tính dòng tiền 6 tháng"** trên giao diện bảng tính quen thuộc: gõ tiêu đề dòng, tạo cột theo tháng, nhập công thức. Không cần yêu cầu bộ phận CNTT lập trình.

Trong biểu mẫu, chuyên viên thiết lập:
- Các dòng chỉ tiêu dòng tiền (thu, chi, theo ba hoạt động)
- Công thức tổng hợp và công thức nối số dư giữa các tháng
- **Chế độ nhập của từng dòng** (xem bảng tại Mục 2b)
- Quy tắc kiểm tra: *số dư cuối kỳ thấp hơn định mức tồn quỹ tối thiểu → bắt buộc nhập giải trình*
- Quy tắc tổng hợp: *dòng "Thu từ khách hàng" lấy từ danh mục khoản thu dự kiến*

Biểu mẫu được lưu thành **phiên bản 1.0** và dùng lại cho mọi kỳ sau.

### Bước 2 — Phát hành tới các đơn vị

Ban TCKT phát hành biểu mẫu cho các đơn vị, đặt kỳ báo cáo (T7–T12/2026), thời hạn nộp và mức SLA cho từng bước duyệt.

Mỗi đơn vị nhận thông báo trên hệ thống và qua email. Không có file đính kèm — mỗi đơn vị làm việc trên đúng một phiên bản biểu mẫu duy nhất.

### Bước 3 — Đơn vị mở biểu mẫu, dữ liệu nền đã có sẵn

Kế toán trưởng đơn vị mở biểu mẫu và thấy các ô sau **đã được điền sẵn**, không phải đi tra:

| Nội dung tự động điền | Nguồn |
|---|---|
| Số dư tiền đầu kỳ (đầu T7/2026) | Số cuối kỳ đã duyệt của kỳ trước |
| Thực hiện 6 tháng đầu năm 2026 | ERP → Data Platform |
| Lịch trả nợ gốc và lãi vay | Danh mục khoản vay từ ERP |
| Danh sách hợp đồng và giá trị còn lại | ERP → Data Platform |
| Ước tính lần trước (nếu có) | Kỳ ước tính gần nhất đã duyệt |
| Cùng kỳ năm 2025 | Dữ liệu lịch sử |
| Định mức tồn quỹ tối thiểu | Danh mục do Ban TCKT quy định |

*Đây là điểm khác biệt đầu tiên so với Excel: đơn vị không mất thời gian tra cứu và không có rủi ro gõ nhầm số nền.*

### Bước 4 — Nhập số ước tính, hệ thống tính lại tức thì

Kế toán trưởng nhập các khoản thu chi dự kiến. Mỗi lần gõ một số, toàn bộ dòng tổng cộng, dòng tiền thuần, số dư cuối kỳ từng tháng và nhu cầu vay bổ sung **tính lại ngay lập tức** — giống hệt cảm giác làm trên Excel.

Biểu mẫu sau khi nhập (đơn vị: tỷ đồng):

```
                                 T7     T8     T9   Q3     T10    T11    T12   Q4
─────────────────────────────────────────────────────────────────────────────────
SỐ DƯ TIỀN ĐẦU KỲ               120    111     85   120     75     33     -9    75

I. HOẠT ĐỘNG KINH DOANH
   Thu từ khách hàng            210    185    240   635    195    220    310   725   ← từ Bước 5
   Chi trả nhà cung cấp        -140   -125   -160  -425   -130   -150   -200  -480
   Chi lương và BHXH            -38    -38    -40  -116    -38    -38    -52  -128
   Nộp thuế                     -18      0    -22   -40      0    -20    -25   -45
   Chi khác                     -12    -12    -12   -36    -12    -12    -12   -36
   Dòng tiền HĐ kinh doanh        2     10      6    18     15      0     21    36

II. HOẠT ĐỘNG ĐẦU TƯ
   Chi mua sắm tài sản          -25      0    -60   -85    -15      0    -30   -45
   Dòng tiền HĐ đầu tư          -25      0    -60   -85    -15      0    -30   -45

III. HOẠT ĐỘNG TÀI CHÍNH
   Rút vốn vay                   50      0     80   130      0      0      0     0
   Trả nợ gốc                   -30    -30    -30   -90    -35    -35    -35  -105   ← khoá, từ ERP
   Trả lãi vay                   -6     -6     -6   -18     -7     -7     -7   -21   ← khoá, từ ERP
   Dòng tiền HĐ tài chính        14    -36     44    22    -42    -42    -42  -126

DÒNG TIỀN THUẦN TRONG KỲ          -9    -26    -10   -45    -42    -42    -51  -135
SỐ DƯ TIỀN CUỐI KỲ              111     85     75    75     33     -9    -60   -60
─────────────────────────────────────────────────────────────────────────────────
Định mức tồn quỹ tối thiểu       30     30     30           30     30     30
⚠ NHU CẦU VỐN BỔ SUNG             0      0      0            0     39     90
```

Hệ thống lập tức cảnh báo: **tháng 11 và tháng 12 thiếu hụt so với định mức**, tổng nhu cầu vốn bổ sung 90 tỷ đồng vào tháng 12. Ô giải trình tương ứng chuyển sang trạng thái bắt buộc nhập.

### Bước 5 — Bổ sung thuộc tính dự báo lên danh mục hợp đồng

Dòng "Thu từ khách hàng" không phải gõ tay một con số tổng. Đơn vị làm việc trên **danh mục hợp đồng đọc từ ERP**, và chỉ bổ sung phần phán đoán:

```
        ├─────── từ ERP, CHỈ ĐỌC ───────┤├──── nhập tại nền tảng ─────┤
```

| Mã HĐ | Khách hàng | Giá trị còn lại | Tháng dự kiến thu | Xác suất | Ghi chú | → Ghi nhận |
|---|---|---|---|---|---|---|
| HĐ-2401 | Khách hàng A | 180 | T8 | 95% | Đã nghiệm thu T7 | T8: 171 |
| HĐ-2415 | Khách hàng B | 120 | T9 | 90% | Chờ ký biên bản | T9: 108 |
| HĐ-2508 | Khách hàng C | 260 | T12 | 85% | Vướng thủ tục nghiệm thu giai đoạn 2 | T12: 221 |
| … | | | | | | |

Hệ thống tự tính `Giá trị × Xác suất`, gom theo tháng dự kiến thu, và đưa vào đúng ô "Thu từ khách hàng" của tháng đó trên biểu mẫu.

**Ba đặc điểm quan trọng của danh mục này:**

1. **Đơn vị không quản lý hợp đồng tại đây.** Hợp đồng được tạo, sửa, thanh lý trong ERP. Nền tảng chỉ đọc và không cho phép sửa các cột từ ERP.
2. **Danh mục tồn tại liên tục, không thuộc về một kỳ báo cáo.** Kỳ sau, đơn vị không nhập lại danh sách — chỉ cập nhật những phán đoán đã thay đổi.
3. **Thuộc tính dự báo đi qua phê duyệt cùng biểu mẫu.** Xác suất 85% do ai khai, khai lúc nào, ai duyệt — đều được lưu vết.

> **Lưu ý về Giai đoạn 1:** nếu tích hợp ERP chưa sẵn sàng tại thời điểm triển khai, danh mục hợp đồng được nạp bằng file định kỳ (bản sao chỉ đọc). Cách làm việc của người dùng không thay đổi; chỉ khác ở cơ chế lấy dữ liệu nền.

---

### 2b. Khi con số tự động không khớp với đánh giá của đơn vị

Câu hỏi thực tế sẽ phát sinh ngay ở bước này: *hệ thống tổng hợp từ danh mục hợp đồng ra 171 tỷ cho tháng 8, nhưng kế toán trưởng cho rằng con số đúng phải là 186 tỷ — thì làm thế nào?*

**Nguyên tắc: không cho phép ghi đè, chỉ cho phép ghi thêm khoản điều chỉnh kèm lý do.**

Ô số liệu không phải một con số đơn lẻ mà là tổng của các thành phần:

```
Thu từ khách hàng — T8/2026
────────────────────────────────────────────────────────────
  Tổng hợp từ hợp đồng (12 khoản)                      171
  Điều chỉnh — thu hồi tạm ứng nhà thầu phụ ABC        +15
     Người nhập: Nguyễn Văn A · 20/06/2026 · lý do bắt buộc
────────────────────────────────────────────────────────────
  SỐ ĐƯA VÀO BÁO CÁO                                   186
```

Con số 171 không bị mất và không bị sửa. Người phê duyệt nhìn thấy đầy đủ ba dòng, biết ngay chênh lệch 15 tỷ đến từ đâu và ai chịu trách nhiệm — thay vì phải gọi điện hỏi lại đơn vị như hiện nay.

**Mỗi dòng chỉ tiêu được cấu hình một chế độ nhập liệu riêng**, do Ban TCKT quyết định khi thiết kế biểu mẫu:

| Chế độ | Cách hoạt động | Ví dụ trong biểu mẫu này |
|---|---|---|
| Đơn vị tự nhập | Đơn vị gõ trực tiếp | Chi lương và BHXH, Chi khác, Chi mua sắm |
| Tự động, khoá | Lấy từ hệ thống nguồn, đơn vị không sửa được | Trả nợ gốc, Trả lãi vay |
| Tự động + điều chỉnh | Tổng hợp từ dữ liệu chi tiết, cho phép điều chỉnh kèm lý do | **Thu từ khách hàng** |
| Công thức, khoá | Hệ thống tính, không ai nhập tay | Dòng tiền thuần, Số dư cuối kỳ |

Kèm theo quy tắc kiểm soát: **khoản điều chỉnh vượt ngưỡng do Ban TCKT quy định sẽ tự động nâng cấp phê duyệt lên một bậc.** Điều chỉnh nhỏ xử lý bình thường; điều chỉnh lớn bắt buộc có người có thẩm quyền xem xét.

**Hai tình huống về thời điểm, hệ thống xử lý sẵn:**

- *Dữ liệu chi tiết thay đổi sau khi đã nhập biểu mẫu* — ví dụ bộ phận thương mại cập nhật lại xác suất thu của một hợp đồng vào buổi chiều. Hệ thống hiển thị cảnh báo "dữ liệu nguồn đã thay đổi" kèm mức chênh lệch, để người dùng chủ động tính lại. Số liệu không bị đổi âm thầm.
- *Dữ liệu chi tiết thay đổi sau khi báo cáo đã được duyệt* — hệ thống ghim lại phiên bản dữ liệu đã dùng tại thời điểm nộp. Báo cáo đã duyệt giữ nguyên số. Thay đổi phát sinh sau đó chỉ ảnh hưởng kỳ ước tính tiếp theo, hoặc phải lập bản điều chỉnh có phê duyệt riêng.

**Phạm vi của hệ thống trong việc này:** khi hai bộ phận đánh giá khác nhau về cùng một khoản thu — thương mại cho là chắc chắn 95%, kế toán trưởng cho là 70% — hệ thống không tự quyết định bên nào đúng. Vai trò của hệ thống là làm cho khác biệt đó **hiện ra rõ ràng, có lý do và có tên người chịu trách nhiệm**, để người phê duyệt quyết định. Đây là quyết định quản trị, không phải quyết định kỹ thuật.

---

### Bước 6 — Nhập nội dung giải trình

Kế toán trưởng nhập phần thuyết minh, gắn trực tiếp với chỉ tiêu tương ứng:

> *Nguyên nhân thiếu hụt tháng 11–12:* tập trung chi mua sắm thiết bị theo kế hoạch đầu tư đã duyệt, trong khi khoản thu lớn nhất (HĐ-2508) dự kiến về vào cuối tháng 12.
> *Kiến nghị:* đề nghị Tổng công ty xem xét điều hoà vốn nội bộ 90 tỷ đồng trong tháng 12, hoặc cho phép giãn tiến độ mua sắm sang Quý 1/2027.

Nội dung này đi kèm số liệu trong suốt quá trình duyệt và tổng hợp — không bị tách rời như khi để trong email.

### Bước 7 — Nộp hồ sơ

Đơn vị bấm nộp. Trước khi ghi nhận, hệ thống:
- Kiểm tra các ô bắt buộc và các quy tắc ràng buộc
- **Tính toán lại toàn bộ công thức tại máy chủ** và đối chiếu với số hiển thị
- **Ghim lại phiên bản dữ liệu nguồn** đã dùng để tổng hợp

Số liệu đưa vào quy trình phê duyệt là số do hệ thống tính, không phải số do máy người dùng gửi lên. Đây là cơ sở để dữ liệu đã duyệt có giá trị kiểm toán.

### Bước 8 — Rà soát và trả lại

Chuyên viên Ban TCKT Tổng công ty rà soát, thấy đơn vị chưa tính khoản nộp thuế TNDN tạm tính quý 4, **trả hồ sơ lại kèm ý kiến ngay trên ô số liệu tương ứng**.

Đơn vị nhận thông báo, chỉnh sửa **ngay trên hồ sơ đó** và nộp lại — hồ sơ **giữ nguyên số phiên bản**, vì nó chưa từng rời khỏi tay người lập. Lịch sử xử lý ghi lại ai trả lại, vì sao, và ai nộp lại, nên toàn bộ vòng rà soát vẫn tra cứu được.

**Phiên bản mới chỉ sinh ra khi mở lại một hồ sơ đã phê duyệt** — vì đó mới là thứ không được sửa đè. Giữ khái niệm phiên bản cho đúng một việc đó là có chủ đích: khi cần chỉ ra *bản đã được duyệt và ký*, phải có đúng một câu trả lời. Nếu mỗi lần trả lại cũng đẻ ra một phiên bản, con số ấy đo số lần sửa bản nháp chứ không còn đo điều gì đã được phê duyệt.

### Bước 9 — Phê duyệt và ký số

Kế toán trưởng và Giám đốc đơn vị phê duyệt theo đúng thẩm quyền. Bước cuối gọi sang hệ thống ký số hiện có của PTSC; văn bản ước tính dòng tiền được ký số và lưu kèm hồ sơ.

### Bước 10 — Theo dõi tiến độ toàn hệ thống

Trong khi chờ, Ban TCKT xem bảng theo dõi:

```
Kỳ ước tính dòng tiền T7–T12/2026        Hạn nộp: 25/06/2026
────────────────────────────────────────────────────────────
Đơn vị A     ✓ Đã duyệt          nộp 22/06    2 ngày trước hạn
Đơn vị B     ● Đang duyệt cấp 2  nộp 24/06    SLA còn 6 giờ
Đơn vị C     ⚠ QUÁ HẠN           chưa nộp     trễ 1 ngày
────────────────────────────────────────────────────────────
Tiến độ: 2/3 đơn vị    Cảnh báo đã gửi: Đơn vị C
```

Không cần gọi điện hỏi từng đơn vị. Hệ thống tự nhắc trước hạn và cảnh báo khi quá hạn.

### Bước 11 — Hợp nhất và phê duyệt cấp Tổng công ty

Khi các đơn vị đã duyệt xong, số liệu **tự động hợp nhất** theo cây tổ chức. Ban TCKT thấy ngay bức tranh thanh khoản toàn hệ thống:

```
ƯỚC TÍNH DÒNG TIỀN TOÀN TỔNG CÔNG TY — T7–T12/2026        (tỷ đồng)
──────────────────────────────────────────────────────────────────
                        T7     T8     T9    T10    T11    T12
Dòng tiền thuần        +45    -12    +30    -55    -70    -95
Số dư cuối kỳ          520    508    538    483    413    318
──────────────────────────────────────────────────────────────────
Đơn vị thiếu hụt so với định mức:
   Đơn vị A                                         39     90
   Đơn vị C                                                 25
   → Tổng nhu cầu điều hoà vốn nội bộ:              39    115
──────────────────────────────────────────────────────────────────
```

Lãnh đạo Tổng công ty phê duyệt. **Từ thời điểm này, số liệu hợp nhất được đóng băng** — nếu một đơn vị nộp lại số mới, hệ thống tạo bản điều chỉnh và yêu cầu phê duyệt riêng, không tự động làm thay đổi số đã duyệt.

### Bước 12 — Khai thác và lưu vết

- **Xuất Excel/PDF** theo mẫu để trình lãnh đạo hoặc gửi Tập đoàn
- **Đẩy dữ liệu đã duyệt sang Data Platform** để hiển thị trên báo cáo quản trị chung
- **Tra cứu lưu vết**: chọn bất kỳ ô số liệu nào, xem được ai nhập, nhập lúc nào, sửa mấy lần, ai duyệt, ký số lúc nào, và công thức hoặc bản ghi nào đã tạo ra con số đó

---

## 3. Kỳ tiếp theo: giá trị tích luỹ theo thời gian

Đến tháng 7, Ban TCKT phát hành lại kỳ ước tính T8–T12. Toàn bộ công việc thiết lập ở Bước 1 **không phải làm lại** — chỉ chọn kỳ và phát hành. Danh mục hợp đồng cũng không nhập lại: hợp đồng mới tự động xuất hiện từ ERP, đơn vị chỉ cập nhật những phán đoán đã thay đổi.

Đồng thời hệ thống bắt đầu trả lời được những câu hỏi mà Excel không trả lời được:

| Câu hỏi | Cơ sở |
|---|---|
| Đơn vị nào ước tính sát thực tế, đơn vị nào thường xuyên lệch? | So sánh ước tính từng lần với số thực hiện từ ERP |
| Lệch theo hướng nào — luôn lạc quan hay luôn thận trọng? | Chuỗi sai số qua nhiều kỳ |
| Ước tính tháng 12 đã thay đổi thế nào qua 4 lần cập nhật? | Các phiên bản ước tính được lưu đầy đủ |
| Xác suất thu do đơn vị khai có phản ánh đúng thực tế không? | Đối chiếu thuộc tính dự báo với số thực thu |
| Khoản điều chỉnh thủ công nào lặp lại nhiều kỳ? | Sổ điều chỉnh có lý do — dấu hiệu cần sửa quy tắc tổng hợp |

Đây là phần giá trị lớn nhất và cũng là phần **không thể có được nếu tiếp tục làm bằng file Excel rời rạc**, vì mỗi kỳ là một file mới và không có cấu trúc dữ liệu chung để so sánh.

---

## 4. Tóm tắt giá trị đối với Ban Tài chính Kế toán

| Nội dung | Hiện nay | Trên nền tảng |
|---|---|---|
| Phát hành biểu mẫu | Gửi file qua email, mỗi kỳ một lần | Phát hành một lần, dùng lại mọi kỳ |
| Số dư đầu kỳ, lịch vay, thực hiện đầu năm | Đơn vị tự tra và gõ lại | Hệ thống tự điền từ nguồn |
| Danh sách hợp đồng | Mỗi kỳ copy lại từ file khác | Đọc từ ERP, chỉ cập nhật phán đoán thay đổi |
| Chi tiết khoản thu | Nằm ở file riêng của từng đơn vị | Gắn liền với số tổng, tra ngược được tới hợp đồng |
| Sai lệch giữa số tổng và số chi tiết | Tranh luận qua email, khó xác định nguyên nhân | Hiện ngay trong ô, kèm lý do và người chịu trách nhiệm |
| Tổng hợp | Mở và ghép thủ công nhiều file | Tự động ngay khi đơn vị duyệt xong |
| Theo dõi tiến độ | Gọi điện, hỏi qua email | Bảng theo dõi thời gian thực, tự nhắc và cảnh báo |
| Truy vết số liệu | Rất khó xác định ai sửa gì | Đầy đủ tới từng ô |
| Giải trình | Rời rạc trong email | Gắn với đúng chỉ tiêu, đi cùng hồ sơ duyệt |
| So sánh các lần ước tính | Không làm được | Có sẵn |
| Đánh giá chất lượng ước tính của đơn vị | Không làm được | Có sẵn |
| Phê duyệt và ký | Bản in hoặc email | Duyệt nhiều cấp trên hệ thống, ký số |

**Điểm cần nhấn mạnh:** người dùng nghiệp vụ vẫn làm việc trên giao diện bảng tính với công thức quen thuộc. Nền tảng không yêu cầu Ban TCKT thay đổi cách tư duy nghiệp vụ — chỉ thay đổi cách dữ liệu được thu thập, kiểm soát và tái sử dụng.

---

## 5. Ranh giới của kịch bản này

Để tránh hiểu nhầm phạm vi, các nội dung sau **không** thuộc kịch bản minh hoạ và không thuộc phạm vi nền tảng:

| Nội dung | Thuộc về |
|---|---|
| Tạo, sửa, thanh lý hợp đồng; quản lý vòng đời hợp đồng | ERP |
| Quản lý khoản vay, giải ngân, lịch trả nợ | ERP |
| Loại trừ giao dịch nội bộ khi hợp nhất dòng tiền | CFS / ERP. Ở đây hợp nhất theo phương pháp cộng ngang phục vụ điều hành thanh khoản |
| Báo cáo lưu chuyển tiền tệ pháp định | CFS / ERP |
| Dashboard phân tích chuyên sâu | Power BI trên nền Data Platform |
| Giao diện để người dùng nghiệp vụ tự tạo loại bản ghi mới | Không thuộc Giai đoạn 1; cấu trúc do quản trị viên hệ thống cấu hình |
| Tự động sinh đề xuất phương án vay | Ngoài phạm vi |

---

## 6. Đề nghị Ban Tài chính Kế toán hỗ trợ

| # | Nội dung | Vì sao cần |
|---|---|---|
| 1 | Cung cấp **file Excel thật** đang dùng cho ước tính dòng tiền | Để thiết kế biểu mẫu đúng thực tế, không thiết kế theo giả định |
| 2 | Xác nhận **danh mục chỉ tiêu dòng tiền** chuẩn dùng chung | Để hợp nhất được giữa các đơn vị |
| 3 | Xác nhận **nguồn dữ liệu hợp đồng**: lấy từ ERP, từ Data Platform, hay nạp file trong giai đoạn đầu | Quyết định phương án tích hợp |
| 4 | Xác nhận **bộ phận chịu trách nhiệm cập nhật thuộc tính dự báo** (tháng dự kiến thu, xác suất) và tần suất | Nếu không có người chịu trách nhiệm, số liệu tổng hợp sẽ luôn cũ |
| 5 | Cử **01 chuyên viên đầu mối** tham gia thiết kế và nghiệm thu | Bảo đảm biểu mẫu dùng được thật, không phải bản demo |
| 6 | Đề xuất **03 đơn vị thí điểm** | Nên có mức độ phức tạp khác nhau |
| 7 | Xác nhận **quy trình phê duyệt** hiện hành (mấy cấp, ai duyệt, thời hạn) | Để cấu hình đúng luồng và SLA |
| 8 | Cho biết **định mức tồn quỹ tối thiểu** và **ngưỡng điều chỉnh** cần nâng cấp phê duyệt | Để thiết lập quy tắc kiểm tra và kiểm soát |

---

*Hết tài liệu — Draft 0.3*
