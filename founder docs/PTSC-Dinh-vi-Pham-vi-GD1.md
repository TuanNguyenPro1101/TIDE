# NỀN TẢNG THU THẬP DỮ LIỆU, TÍNH TOÁN NGHIỆP VỤ, LẬP BÁO CÁO QUẢN TRỊ VÀ PHÊ DUYỆT DOANH NGHIỆP

## Định vị giải pháp và Phạm vi triển khai — Giai đoạn 1
### Nền tảng **TIDE** — *Phân hệ Kế hoạch – Thực hiện*

> **Tính chất tài liệu:** Tài liệu thảo luận, phục vụ thống nhất định hướng và phạm vi triển khai Giai đoạn 1. Chưa phải cam kết hợp đồng.
> **Phiên bản:** Draft 0.5
> **Đề nghị:** Các nội dung được thống nhất tại buổi làm việc đề nghị ghi nhận vào Biên bản làm việc, sử dụng tài liệu này làm phụ lục tham chiếu.

---

## 1. Định vị giải pháp trong bản đồ hệ thống PTSC

### 1.1 Vị trí của nền tảng

```
┌──────────────────────────────────────────────────────────────────┐
│  HỆ THỐNG NGHIỆP VỤ                                              │
│  ERP  ·  HRM  ·  eOffice  ·  Hệ thống chuyên ngành               │
│  Quản lý vòng đời nghiệp vụ gốc: hợp đồng, dự án, kho, nhân sự,  │
│  văn bản, mua sắm                                                │
└───────────────────────────┬──────────────────────────────────────┘
                            │  số liệu thực hiện · bản ghi nghiệp vụ
                            ▼
┌──────────────────────────────────────────────────────────────────┐
│  DATA PLATFORM — KHO DỮ LIỆU DOANH NGHIỆP                        │
│  Kho dữ liệu · Chuẩn hoá · Lịch sử · Danh mục dùng chung         │
└──────────┬─────────────────────────────────┬─────────────────────┘
           │ đọc (chỉ đọc)                   │ ▲ ghi ngược kế hoạch
           ▼                                 │ │    đã phê duyệt
┌──────────────────────────────────────────────┴───────────────────┐
│  ★ NỀN TẢNG THU THẬP DỮ LIỆU & LẬP KẾ HOẠCH  (phạm vi tài liệu)  │
│                                                                  │
│  Nơi dữ liệu ĐƯỢC TẠO RA và ĐƯỢC PHÊ DUYỆT:                     │
│  • Kế hoạch · Forecast · KPI · Chỉ tiêu điều hành                │
│  • Giải trình · Nhận xét · Kiến nghị (dữ liệu định tính)         │
│  • Thuộc tính dự báo gắn lên bản ghi nghiệp vụ đọc từ hệ thống   │
│    nguồn (thời điểm dự kiến, xác suất, đánh giá rủi ro…)         │
│  • Tính toán nghiệp vụ · Hợp nhất theo cây đơn vị                │
│  • Luồng phê duyệt · SLA · Ký số · Lưu vết kiểm toán             │
└───────┬──────────────────────┬───────────────────┬───────────────┘
        │                      │                   │
        ▼                      ▼                   ▼
   Power BI              Hệ thống ký số       Xuất Excel / PDF
   (phân tích)           (đã có)              (khai thác)
```

### 1.2 Khoảng trống mà nền tảng lấp đầy

Data Platform là **hệ thống ghi nhận và phân tích số liệu thực hiện**. Theo phạm vi hiện tại, Data Platform không cung cấp hai năng lực sau:

| Năng lực còn thiếu | Hệ quả hiện nay |
|---|---|
| **Write-back** — người dùng nghiệp vụ nhập và điều chỉnh dữ liệu trực tiếp | Dữ liệu kế hoạch, forecast, giải trình vẫn phải thu thập qua Excel + email |
| **Planning** — mô hình lập kế hoạch, phân bổ chỉ tiêu, so sánh kế hoạch/thực hiện | Việc lập và giao kế hoạch vẫn thực hiện thủ công ngoài hệ thống |

Nền tảng này bổ sung đúng hai năng lực đó. **Ba lớp hệ thống không chồng lấn — chúng nối tiếp nhau:** hệ thống nghiệp vụ quản lý sự kiện đã xảy ra; Data Platform lưu trữ và chuẩn hoá; nền tảng này là nơi con người đưa ra **phán đoán về tương lai** và phê duyệt phán đoán đó.

### 1.3 Câu định vị

> **Nền tảng này là lớp nhập liệu, tính toán và phê duyệt của doanh nghiệp. Data Platform là lớp lưu trữ, chuẩn hoá và phân tích. Hệ thống nghiệp vụ là nơi quản lý vòng đời nghiệp vụ gốc. Mọi ranh giới nêu trong tài liệu này xuất phát từ nguyên tắc kiến trúc đó, không phải từ giới hạn kỹ thuật.**

### 1.4 Nguyên tắc tích hợp

Để bảo đảm tính nhất quán dữ liệu và ranh giới trách nhiệm rõ ràng giữa các hệ thống, nền tảng tuân thủ bốn nguyên tắc sau:

| # | Nguyên tắc | Ý nghĩa với PTSC |
|---|---|---|
| 1 | **Data Platform là nguồn dữ liệu nghiệp vụ duy nhất** | Nền tảng không kết nối trực tiếp tới ERP hay các hệ thống nghiệp vụ khác. Mọi dữ liệu nghiệp vụ đi qua một cửa duy nhất, dễ kiểm soát và dễ truy vết |
| 2 | **Hoạt động độc lập với tình trạng của Data Platform** | Dữ liệu tham chiếu được đồng bộ định kỳ vào nền tảng. Kỳ đóng sổ của các đơn vị không bị dừng khi Data Platform bảo trì hoặc thay đổi cấu trúc |
| 3 | **Dữ liệu chảy một chiều** | Nền tảng là nơi ghi nhận gốc của dữ liệu kế hoạch và dự báo, sau đó đẩy sang Data Platform. Dữ liệu đã đẩy đi không được đọc ngược trở lại — tránh vòng lặp làm mất dấu số liệu gốc |
| 4 | **Không có liên kết sống tới tệp bên ngoài** | Dữ liệu vào hệ thống bằng ba đường: người dùng nhập, nạp tệp có kiểm soát, hoặc tích hợp. Không có công thức nào trỏ tới tệp trên ổ mạng hay dịch vụ lưu trữ — đây chính là cơ chế tạo ra mạng lưới tệp liên kết chéo hiện nay |

**Các kết nối ngoài phạm vi dữ liệu nghiệp vụ:** hệ thống định danh (Active Directory / SSO), hệ thống ký số, và hệ thống thư điện tử. Ba kết nối này phục vụ xác thực, ký duyệt và thông báo, không mang dữ liệu nghiệp vụ.

---

## 2. Phân định phạm vi

### 2.1 Trong phạm vi Giai đoạn 1

| # | Năng lực | Mô tả |
|---|---|---|
| 1 | **Thiết kế biểu mẫu & bảng tính** | Giao diện dạng biểu mẫu và dạng lưới tương tự Excel; người dùng nghiệp vụ tự thiết kế, không cần lập trình |
| 2 | **Tính toán trong biểu mẫu** | Công thức tương thích Excel, tính tức thì khi nhập; liên kết giữa các sheet và giữa các kỳ báo cáo |
| 3 | **Hợp nhất theo cây đơn vị** | Roll-up tự động từ đơn vị lên Tổng công ty theo cơ cấu tổ chức đã định nghĩa (2 cấp trong Giai đoạn 1) |
| 4 | **Kế hoạch – Thực hiện – Chênh lệch** | Quản lý đồng thời nhiều kịch bản (Kế hoạch / Thực hiện / Forecast); tự động tính chênh lệch tuyệt đối và tương đối |
| 5 | **Dữ liệu định tính** | Giải trình, nhận xét, nguyên nhân, kiến nghị — gắn với đúng chỉ tiêu, tự động tập hợp khi hợp nhất |
| 6 | **Lớp thuộc tính dự báo trên bản ghi nghiệp vụ** | Đọc bản ghi gốc (hợp đồng, dự án, khoản vay…) từ hệ thống nghiệp vụ ở **chế độ chỉ đọc**; cho phép nhập và phê duyệt các thuộc tính dự báo gắn lên bản ghi đó; tự động tổng hợp thành chỉ tiêu trên biểu mẫu. **Cấu trúc từng loại bản ghi do quản trị viên hệ thống cấu hình, không lập trình.** Giao diện để người dùng nghiệp vụ tự tạo loại bản ghi mới không thuộc Giai đoạn 1 |
| 7 | **Luồng phê duyệt & SLA** | Thiết kế quy trình trực quan; duyệt nhiều cấp, rẽ nhánh, uỷ quyền; theo dõi tiến độ và cảnh báo quá hạn |
| 8 | **Ký số** | Tích hợp hệ thống ký số hiện có của PTSC qua API |
| 9 | **Lưu vết kiểm toán** | Ghi nhận toàn bộ lịch sử thao tác, thay đổi dữ liệu và phê duyệt theo cơ chế bất biến |
| 10 | **Phân quyền** | Theo vai trò, theo đơn vị, theo phạm vi dữ liệu; tích hợp AD / SSO |
| 11 | **Khai thác dữ liệu** | Xuất Excel/PDF; nạp lại file Excel đã chỉnh sửa (round-trip); ghi ngược dữ liệu đã duyệt sang Data Platform |
| 12 | **Quản trị hệ thống** | Quản lý người dùng, biểu mẫu, quy trình, danh mục; nhật ký; sao lưu phục hồi |

### 2.2 Lộ trình các giai đoạn

Lộ trình được phân theo nguyên tắc: **mỗi giai đoạn trả lời dứt điểm một câu hỏi, trước khi mở rộng theo trục tiếp theo.**

| Giai đoạn | Câu hỏi cần trả lời | Trục mở rộng |
|---|---|---|
| **1 — Chứng minh mô hình** | Nền tảng có thay thế được Excel cho một nghiệp vụ thật không? | Chiều sâu: một nghiệp vụ, làm trọn vòng đời |
| **2 — Mở rộng quy mô** | Nền tảng có vận hành được ở quy mô toàn hệ thống không? | Chiều rộng đơn vị |
| **3 — Nền tảng dùng chung** | Nền tảng có trở thành hạ tầng báo cáo quản trị chung không? | Chiều rộng nghiệp vụ |

**Giai đoạn 2 — Mở rộng quy mô**

| Nội dung | Ghi chú |
|---|---|
| Triển khai nghiệp vụ đã chứng minh cho **toàn bộ 18 đơn vị thành viên** | Trục chính; chủ yếu là triển khai, đào tạo và chuyển đổi |
| Hợp nhất **từ 3 cấp trở lên**, cơ cấu tổ chức có phiên bản theo thời gian | Cần thiết khi có đủ các cấp phòng ban |
| Bổ sung **2–3 nghiệp vụ liền kề của Ban chủ quản** (kế hoạch dòng tiền năm, theo dõi công nợ, kế hoạch chi đầu tư) | Dùng lại bộ chỉ tiêu và bản ghi đã có |
| **Tích hợp trực tiếp với hệ thống nguồn** thay cho nạp file định kỳ | Chuyển từ phương án 2 sang phương án 1 tại Mục 2.4 |
| **Phân tích chất lượng dự báo** giữa các đơn vị và qua các kỳ | Giá trị tích luỹ theo thời gian sử dụng |
| Kiểm chứng **hiệu năng và vận hành ở quy mô lớn** | |
| Đào tạo và chuyển giao cho **02–03 quản trị viên hệ thống của PTSC** | Điều kiện để Giai đoạn 3 khả thi |

**Giai đoạn 3 — Nền tảng dùng chung**

| Nội dung | Ghi chú |
|---|---|
| Mở rộng sang các Ban chức năng khác: kế hoạch năm/quý, KPI, OKR, forecast, báo cáo SXKD | Mỗi Ban là một nhóm người dùng mới |
| Mở rộng sang phần **lập kế hoạch và dự báo** của mua sắm, vận hành, quản lý dự án | Vòng đời nghiệp vụ gốc vẫn thuộc ERP và hệ thống chuyên ngành |
| **Giao diện để quản trị viên nghiệp vụ tự định nghĩa loại bản ghi và biểu mẫu nâng cao** | Chỉ triển khai khi số loại bản ghi đủ lớn để việc cấu hình thủ công trở thành điểm nghẽn — đánh giá dựa trên số liệu thực tế của Giai đoạn 1–2 |
| Chuyển đổi cuốn chiếu 300+ báo cáo Excel hiện hữu | Theo thứ tự ưu tiên do PTSC quyết định |
| Quy mô mục tiêu ~5.000 người dùng | |

> **Nguyên tắc:** Kiến trúc nền tảng được thiết kế ngay từ Giai đoạn 1 để hỗ trợ toàn bộ các nội dung nêu trên. Việc phân kỳ là quyết định về **thứ tự triển khai và kiểm soát rủi ro**, không phải giới hạn kiến trúc.

> **Nguyên tắc mở rộng theo cụm nghiệp vụ:** Việc chuyển đổi báo cáo được thực hiện **theo cụm nghiệp vụ**, không theo từng báo cáo riêng lẻ.
>
> Lý do: chi phí của một báo cáo phụ thuộc chủ yếu vào việc nó có dùng lại được **danh mục chỉ tiêu và danh mục dữ liệu** của các báo cáo trước hay không. Trong cùng một cụm (ví dụ: dòng tiền — kế hoạch dòng tiền, cân đối dòng tiền, khế ước, lãi vay, bảo lãnh, thu xếp vốn), các báo cáo dùng chung tới 80–90% chỉ tiêu, nên báo cáo thứ hai trở đi rất nhanh. Sang cụm khác thì phải xây lại danh mục từ đầu.
>
> Hệ quả khi lựa chọn thứ tự ưu tiên: chọn **một cụm và làm trọn cụm** hiệu quả hơn nhiều so với chọn "10 báo cáo quan trọng nhất" nằm rải rác ở 10 cụm khác nhau.
>
> Khảo sát 95 biểu mẫu hiện hữu của Ban TCKT (08/2026) cho thấy độ phức tạp chênh lệch rất lớn giữa các cụm: khoảng một nửa số biểu mẫu là biểu mẫu nhập liệu đơn giản, trong khi một số ít biểu mẫu hợp nhất có quy mô lớn gấp hàng trăm lần. Việc phân cụm vì vậy quyết định trực tiếp tới khối lượng và tiến độ.

> **Nguyên tắc không đảo trục:** Không mở rộng nghiệp vụ trước khi chứng minh được quy mô. Mở rộng đồng thời cả hai trục làm tăng rủi ro triển khai và làm mờ tiêu chí đánh giá của từng giai đoạn.

### 2.3 Phân định với các hệ thống khác

Các nội dung sau **không thuộc phạm vi nền tảng này ở mọi giai đoạn**, vì đã thuộc trách nhiệm của hệ thống khác trong kiến trúc PTSC:

| Nội dung | Thuộc hệ thống / phạm vi |
|---|---|
| **Quản lý vòng đời nghiệp vụ gốc**: hợp đồng, đấu thầu, mua sắm, kho, bảo trì, nhân sự, tiến độ thi công | ERP · HRM · Hệ thống chuyên ngành (PMS, WMS, CMMS…) |
| Báo cáo tài chính pháp định, hợp nhất kế toán theo chuẩn mực, bút toán loại trừ | CFS / ERP |
| Kho dữ liệu lịch sử, mô hình dữ liệu phân tích | Data Platform |
| Dashboard phân tích, trực quan hoá, khai phá dữ liệu | Power BI trên nền Data Platform |
| Dữ liệu đo lường thời gian thực từ thiết bị (SCADA, cảm biến, historian) | Hệ thống vận hành chuyên ngành · Data Platform |
| **Báo cáo trạng thái xử lý hồ sơ thanh toán, trình ký phiếu chi, lệnh chi tiền** | ERP / Hệ thống quản lý quy trình thanh toán. *Đây là báo cáo vận hành sinh ra từ hệ thống xử lý chứng từ, không phải báo cáo lập kế hoạch. Khảo sát 15 biểu mẫu thuộc nhóm này cho thấy chúng không có tham chiếu chéo giữa các bảng, không có liên kết tới biểu mẫu khác — đặc trưng của dữ liệu kết xuất từ hệ thống, không phải mô hình tính toán do người dùng xây dựng* |
| Ghi trực tiếp vào ERP | ERP |
| Quản lý văn bản đi/đến, tờ trình hành chính | eOffice |
| Cấp phát và quản lý chứng thư số | Hệ thống ký số hiện có |
| **Nền tảng low-code tổng quát** — tự định nghĩa ứng dụng, dữ liệu và quy trình cho các nghiệp vụ ngoài phạm vi lập kế hoạch – thu thập – báo cáo | **Không thuộc định hướng sản phẩm** |
| Ứng dụng di động cài đặt riêng (native app) | Giao diện web tương thích thiết bị di động |

> **Nguyên tắc phân định:** Nền tảng này xử lý **phán đoán và cam kết của con người về tương lai**, cùng quy trình phê duyệt các phán đoán đó. Sự kiện đã xảy ra thuộc hệ thống nghiệp vụ; số liệu lịch sử đã chuẩn hoá thuộc Data Platform.

### 2.4 Nguyên tắc xử lý dữ liệu chi tiết

Khi một chỉ tiêu trên biểu mẫu cần được tổng hợp từ dữ liệu chi tiết (ví dụ: "Thu từ khách hàng" tổng hợp từ các hợp đồng), áp dụng thứ tự ưu tiên sau:

| # | Tình huống | Cách xử lý |
|---|---|---|
| 1 | Có hệ thống nguồn và đã tích hợp | Đọc bản ghi gốc qua Data Platform ở chế độ **chỉ đọc**; nền tảng chỉ nhận thêm thuộc tính dự báo |
| 2 | Có hệ thống nguồn nhưng chưa tích hợp | Nạp file định kỳ làm bản sao chỉ đọc; nhập thêm thuộc tính dự báo. **Đây là phương án áp dụng cho Giai đoạn 1** |
| 3 | Chưa có hệ thống nguồn cho nghiệp vụ đó | Nhập trực tiếp trên nền tảng, cấu trúc do quản trị viên cấu hình; chuyển sang phương án 1 khi hệ thống nguồn sẵn sàng |
| 4 | Nghiệp vụ có vòng đời quản lý riêng (đấu thầu, kho, bảo trì) | **Không đưa vào nền tảng** — thuộc ERP hoặc hệ thống chuyên ngành |

> **Điểm cần lưu ý về thời điểm:** Theo kế hoạch chuyển đổi số của PTSC, ERP/HRM/eOffice sẽ hoàn thành và tích hợp trong thời gian tới. Tuy nhiên Giai đoạn 1 của nền tảng này triển khai trước thời điểm đó, nên **Giai đoạn 1 vận hành theo phương án 2** (nạp file định kỳ). Kiến trúc được thiết kế để chuyển sang phương án 1 mà không thay đổi biểu mẫu, công thức hay quy trình đã cấu hình.

**Thuộc tính dự báo là gì và vì sao phải nằm ở nền tảng này:**

| Thuộc tính của bản ghi | Nguồn |
|---|---|
| Mã hợp đồng, khách hàng, giá trị, điều khoản thanh toán, số đã xuất hoá đơn | ERP — chỉ đọc |
| **Tháng dự kiến thu tiền** | Phán đoán của người phụ trách — nhập và phê duyệt tại nền tảng |
| **Xác suất thu** | Đánh giá rủi ro — nhập và phê duyệt tại nền tảng |
| **Ghi chú tình hình đàm phán, đánh giá rủi ro thu hồi** | Nhận định — nhập và phê duyệt tại nền tảng |

ERP ghi nhận sự việc đã xảy ra và không chứa các thuộc tính dự báo nêu trên. Đây chính là ranh giới chức năng giữa hai hệ thống.

---

## 3. Nguyên tắc phân chia trách nhiệm: Năng lực nền tảng và Nội dung nghiệp vụ

### 3.1 Căn cứ

Yêu cầu đề xuất giải pháp của PTSC nêu rõ định hướng ưu tiên **cấu hình thay vì phát triển mới**, với mục tiêu tối thiểu 80–90% yêu cầu nghiệp vụ được đáp ứng thông qua cấu hình hệ thống, thiết kế biểu mẫu, thiết lập công thức và phân quyền.

Tài liệu này cụ thể hoá định hướng đó thành một nguyên tắc phân chia trách nhiệm rõ ràng và có thể vận hành lâu dài.

### 3.2 Phân chia

| **NĂNG LỰC NỀN TẢNG** — nhà cung cấp xây dựng | **NỘI DUNG NGHIỆP VỤ** — PTSC tự cấu hình |
|---|---|
| Công cụ thiết kế biểu mẫu & bảng tính | Các biểu mẫu cụ thể của từng Ban / đơn vị |
| Bộ máy tính toán công thức | Công thức nghiệp vụ trong từng biểu mẫu |
| Bộ máy quy trình và SLA | Quy trình phê duyệt của từng nghiệp vụ |
| Hệ thống quản lý danh mục và chiều dữ liệu | Danh mục chỉ tiêu, đơn vị, dự án, nhà thầu… |
| Cơ chế đọc bản ghi từ hệ thống nguồn và gắn thuộc tính dự báo | Quy tắc tổng hợp bản ghi thành chỉ tiêu |
| Cơ chế hợp nhất theo cây | Cấu trúc cây đơn vị, cây chỉ tiêu |
| Cơ chế phân quyền | Ma trận vai trò và phạm vi truy cập |

### 3.3 Ví dụ minh hoạ ranh giới

Bảng dưới đây áp dụng nguyên tắc trên vào các tình huống thực tế thường gặp:

| Yêu cầu ví dụ | Phân loại | Cách xử lý |
|---|---|---|
| Thêm biểu mẫu "Báo cáo bảo lãnh" dùng các chỉ tiêu đã có | **Nội dung** | PTSC tự cấu hình. Không phát sinh chi phí |
| Đổi bố cục biểu mẫu: chèn dòng, thêm cột ghi chú, đổi thứ tự chỉ tiêu | **Nội dung** | PTSC tự cấu hình |
| Sửa công thức trong biểu mẫu, đổi ngưỡng cảnh báo | **Nội dung** | PTSC tự cấu hình |
| Đổi người phê duyệt, thêm một cấp duyệt, đổi thời hạn và SLA | **Nội dung** | PTSC tự cấu hình |
| Thêm đơn vị mới vào cây tổ chức, đổi cơ cấu phòng ban | **Nội dung** | PTSC tự cấu hình |
| Thêm chỉ tiêu mới, thêm thành viên danh mục (nhà thầu, dự án, khoản vay) | **Nội dung** | PTSC tự cấu hình. *Giai đoạn 1 do quản trị viên hệ thống thực hiện và chuyển giao dần* |
| Thêm một loại dữ liệu chi tiết mới (ví dụ: danh mục bảo lãnh) | **Nội dung** | Quản trị viên hệ thống cấu hình, không lập trình |
| Bổ sung một hàm công thức chưa có trong danh sách hỗ trợ | **Năng lực** | Ghi nhận, ước tính, đưa vào quản lý thay đổi |
| Thêm một loại chiều dữ liệu chưa có trong kiến trúc | **Năng lực** | Ghi nhận, ước tính |
| Kết nối tới một hệ thống nguồn mới | **Năng lực** | Ghi nhận, ước tính |
| Bổ sung hình thức phê duyệt chưa được hỗ trợ | **Năng lực** | Ghi nhận, ước tính |

### 3.4 Chuyển đổi các báo cáo Excel hiện hữu

Cần phân biệt rõ với hai nhóm trên: **tạo một báo cáo mới** khác với **chuyển đổi một báo cáo Excel đang chạy**.

Báo cáo Excel hiện hữu thường cần khảo sát trước khi chuyển đổi, vì:
- Mỗi đơn vị có thể đang dùng một cấu trúc khác nhau cho cùng một biểu mẫu
- File hiện hữu có thể chứa công thức lỗi, tham chiếu gãy, hoặc hệ số điều chỉnh cắm cứng không có ghi chú
- Cần xác định ô nào là dữ liệu nhập, ô nào là kết quả tính toán, ô nào lấy từ hệ thống khác
- **Một biểu mẫu có thể liên kết tới nhiều tệp khác** — khảo sát cho thấy phần lớn biểu mẫu tổng hợp lấy số liệu từ các tệp nguồn nằm ngoài chính biểu mẫu đó

Vì vậy bước đầu tiên của mỗi cụm là **khảo sát cây phụ thuộc giữa các tệp**, không chỉ đếm số biểu mẫu. Kết quả khảo sát là cơ sở để xác định khối lượng và tiến độ chuyển đổi của cụm.

Việc này được cung cấp dưới dạng **dịch vụ chuyển đổi, tính theo cụm nghiệp vụ** (xem nguyên tắc tại Mục 2.2), tách bạch với chi phí bản quyền và triển khai nền tảng. Cụm dòng tiền là cụm đầu tiên và đã nằm trong Giai đoạn 1.

### 3.5 Vận hành nguyên tắc

Mọi yêu cầu phát sinh trong quá trình triển khai được phân loại theo một câu hỏi duy nhất: **đây là năng lực mới hay nội dung mới?**

- **Nội dung mới** → nền tảng đã đáp ứng. PTSC tự cấu hình, nhà cung cấp hướng dẫn và chuyển giao. Không phát sinh chi phí, không ảnh hưởng tiến độ.
- **Năng lực mới** → cần phát triển. Đưa vào quy trình quản lý thay đổi tại Mục 6, có ước tính khối lượng và được ưu tiên hoá.

**Nhóm trung gian — cấu hình bởi quản trị viên hệ thống.** Một số nội dung nằm giữa hai nhóm trên: định nghĩa cấu trúc một loại bản ghi nghiệp vụ mới, thiết lập quy tắc tổng hợp bản ghi thành chỉ tiêu, khai báo chiều dữ liệu mới. Trong Giai đoạn 1, các nội dung này do **quản trị viên hệ thống thực hiện bằng cấu hình, không viết mã lệnh**. PTSC cử nhân sự tham gia để tiếp nhận chuyển giao và tự thực hiện ở các giai đoạn sau.

Chỉ số theo dõi: **số lượng biểu mẫu phải viết mã lệnh riêng. Mục tiêu = 0.** Chỉ số này lớn hơn 0 là dấu hiệu nền tảng chưa đủ tổng quát, và là trách nhiệm của nhà cung cấp, không phải của PTSC.

---

## 4. Phạm vi Giai đoạn 1 định nghĩa bằng kịch bản nghiệm thu

Thay vì định nghĩa phạm vi bằng danh sách tính năng, Giai đoạn 1 được định nghĩa bằng **một kịch bản nghiệp vụ hoàn chỉnh, chạy thật từ đầu đến cuối**. Đây đồng thời là kịch bản demo nghiệm thu.

### 4.1 Nghiệp vụ thí điểm

**Đăng ký và báo cáo kết quả thực hiện mục tiêu** của Ban An toàn – Chất lượng (ATCL): mỗi đầu mối đăng ký mục tiêu năm, sau đó báo cáo kết quả theo quý, áp dụng cho **27 đầu mối** (10 Ban chức năng, 16 đơn vị thành viên và Tổng công ty).

*Lý do chọn:*
- Nghiệp vụ này đang vận hành trên một tệp Excel dùng chung và được tổng hợp thủ công mỗi quý.
- Dữ liệu chủ yếu là **dữ liệu định tính**: kết quả, tình trạng, giải trình, minh chứng. Chúng gắn với một danh mục mục tiêu thay đổi hằng năm, và không thể sinh ra từ ERP hay Data Platform.
- Nghiệp vụ có đủ một vòng đời: đăng ký, phê duyệt, báo cáo định kỳ, phê duyệt, tổng hợp.
- Với 27 đầu mối, thí điểm kiểm chứng ngay ở quy mô người tham gia của toàn hệ thống.

Dữ liệu Quý 1 và Quý 2/2026 được chuyển từ tệp Excel hiện hữu sang nền tảng, kèm báo cáo đối chiếu để ATCL kiểm tra.

*Nghiệp vụ ước tính dòng tiền theo tháng* đã được trình diễn trên nền tảng như một năng lực: tính toán tức thì, cảnh báo dưới định mức, hợp nhất nhiều cấp, đóng băng số liệu sau duyệt. Nghiệp vụ này **không** là tiêu chí nghiệm thu Giai đoạn 1 và được xếp vào các giai đoạn sau.

### 4.2 Kịch bản 12 bước

| # | Bước | Chứng minh năng lực |
|---|---|---|
| 1 | ATCL phát hành biểu mẫu đăng ký mục tiêu năm tới 27 đầu mối, với hạn chốt sổ đăng ký là **31/3** hằng năm | Phát hành biểu mẫu · Thời hạn |
| 2 | Đầu mối lập sổ đăng ký trên nền tảng: mã mục tiêu, Ban đầu mối, phân cấp và chỉ số **chọn từ danh mục dùng chung**, liên kết lên mục tiêu cấp 4 của Tổng công ty, nội dung và chỉ tiêu. Một mục tiêu có thể mang nhiều chỉ số | Biểu mẫu nhập liệu · Danh mục dùng chung |
| 3 | Nộp sổ; hệ thống **kiểm tra ràng buộc** trước khi ghi nhận: dòng điền dở, mã sai cú pháp, cặp mã – chỉ số trùng. Hệ thống **cảnh báo** các mục tiêu chưa nối lên mục tiêu cấp 4 | Kiểm soát dữ liệu |
| 4 | Người duyệt của đầu mối rà soát, trả lại hồ sơ kèm ý kiến; đầu mối chỉnh sửa, nộp lại và được phê duyệt | Workflow · Phiên bản hồ sơ |
| 5 | Sổ đã duyệt trở thành **danh mục mục tiêu chính thức** của đầu mối trong năm và không sửa được. Mục tiêu bổ sung giữa năm đi qua một hồ sơ đăng ký bổ sung và có hiệu lực từ quý kế tiếp | Bất biến sau duyệt |
| 6 | Mỗi quý, hệ thống **tự sinh biểu mẫu kết quả riêng cho từng đầu mối** từ sổ đã duyệt, rồi ATCL phát hành. Hạn nộp tự tính là **ngày cuối của tháng kế tiếp sau quý**, ví dụ quý 3 hạn 31/10 | Sinh biểu mẫu · Phát hành · Thời hạn |
| 7 | Đầu mối nhập kết quả từng tháng trong quý, tình trạng (chọn từ danh mục 6 giá trị), mốc thời gian, giải trình và minh chứng | Dữ liệu định tính |
| 8 | Nộp và phê duyệt kết quả. Số liệu đã duyệt **không sửa được**; muốn điều chỉnh phải tạo phiên bản mới | Workflow · Bất biến sau duyệt |
| 9 | ATCL theo dõi tiến độ trên bảng theo dõi kỳ: hồ sơ quá hạn, số ngày làm việc còn lại theo lịch làm việc của PTSC | Giám sát thời hạn |
| 10 | ATCL xem **báo cáo tổng hợp quý**: số mục tiêu theo tình trạng của từng đầu mối và toàn Tổng công ty, tỷ lệ mục tiêu nối lên mục tiêu cấp 4, danh sách mục tiêu cần chú ý nhóm theo đầu mối kèm giải trình. Mỗi đầu mối chỉ thấy số liệu của mình | Báo cáo tổng hợp · Phân quyền dữ liệu |
| 11 | Xuất Excel/PDF; tra cứu lịch sử xử lý của một hồ sơ và lịch sử thay đổi của một ô bất kỳ | Khai thác · Lưu vết kiểm toán |
| 12 | Chuyển dữ liệu Quý 1 – Quý 2/2026 từ tệp Excel hiện hữu, kèm **báo cáo đối chiếu** từng dòng (dòng giữ, dòng bỏ, lý do) để ATCL kiểm tra | Chuyển đổi dữ liệu |

### 4.3 Định lượng phạm vi

| Tiêu chí | Giai đoạn 1 |
|---|---|
| Nghiệp vụ | 01 (Đăng ký và báo cáo kết quả thực hiện mục tiêu) |
| Đầu mối tham gia | 27 (10 Ban chức năng, 16 đơn vị thành viên, Tổng công ty) |
| Cấp tổng hợp | 01 — Tổng công ty xem toàn bộ; không hợp nhất số liệu tài chính |
| Số biểu mẫu | 01 biểu mẫu đăng ký dùng chung; biểu mẫu kết quả sinh tự động cho từng đầu mối mỗi quý |
| Danh mục mục tiêu | Khoảng 500 mã mục tiêu mỗi năm, theo sổ đăng ký thực tế |
| Người dùng | Người lập và người duyệt của 27 đầu mối, cùng ATCL |
| Số kỳ chạy thật | Tối thiểu 02 quý liên tiếp |

### 4.4 Nguyên tắc phạm vi

> **Mọi nội dung không xuất hiện trong kịch bản 12 bước tại Mục 4.2 đều thuộc giai đoạn sau.** Điều này không có nghĩa nội dung đó bị loại bỏ — chỉ có nghĩa nó không được sử dụng làm tiêu chí nghiệm thu Giai đoạn 1.

### 4.5 Đầu ra bổ sung phục vụ đánh giá giai đoạn

Ngoài kịch bản nghiệm thu, Giai đoạn 1 cung cấp hai đầu ra phục vụ việc đánh giá và quyết định giai đoạn tiếp theo. Hai nội dung này khai thác dữ liệu đã có sẵn trên hệ thống, không phát sinh cấu phần mới:

| Đầu ra | Nội dung |
|---|---|
| **Báo cáo đối chiếu dữ liệu chuyển đổi** | Đối chiếu từng dòng giữa tệp Excel Quý 1 – Quý 2/2026 và dữ liệu trên nền tảng; các dòng bị bỏ, các mục tiêu được tách thành nhiều chỉ số, tổng số dòng hai bên |
| **Số liệu đo lường hiệu quả vận hành** | Thời gian từ phát hành đến khi mọi đầu mối được duyệt; số lần hồ sơ bị trả lại; tỷ lệ đầu mối nộp đúng hạn; tỷ lệ mục tiêu nối lên mục tiêu cấp 4 qua các quý |

Hai đầu ra này là căn cứ định lượng cho việc đánh giá tại Mục 7.3 và cho quyết định triển khai Giai đoạn 2.

---

## 5. Điều kiện tiên quyết từ phía PTSC

Các nội dung sau thuộc trách nhiệm PTSC và là điều kiện để Giai đoạn 1 khởi động đúng tiến độ. Mốc thời gian ghi theo **tuần tương đối tính từ thời điểm thống nhất triển khai (T+0)**.

| # | Điều kiện | Hạn | Ghi chú |
|---|---|---|---|
| 1 | **Chỉ định Ban chủ quản nghiệp vụ** — đề xuất Ban Tài chính Kế toán. Mọi yêu cầu nghiệp vụ từ các Ban và đơn vị được tập hợp và ưu tiên hoá qua đầu mối này | T+0 | Điều kiện quan trọng nhất. Không có đầu mối duy nhất, phạm vi sẽ không kiểm soát được |
| 2 | **Chọn 03 đơn vị thí điểm** và chỉ định đầu mối tại mỗi đơn vị | T+1 | Nên chọn đơn vị có quy mô và mức độ phức tạp khác nhau |
| 3 | **Cung cấp dữ liệu mẫu**: file Excel thật đang sử dụng, danh mục đơn vị/phòng ban, danh mục chỉ tiêu | T+1 | Quyết định độ chính xác của thiết kế biểu mẫu |
| 4 | **Xác định cấp độ an toàn hệ thống thông tin** và yêu cầu hạ tầng tương ứng | T+2 | Quyết định phương án triển khai |
| 5 | **Cấp hạ tầng 03 môi trường** (phát triển / kiểm thử / vận hành) theo cấu hình thống nhất | T+3 | Triển khai dạng container trên hạ tầng nội bộ PTSC |
| 6 | **Xác nhận interface Data Platform hai chiều**: đọc số thực hiện, tiếp nhận dữ liệu kế hoạch ghi ngược | T+3 | Nếu chưa sẵn sàng, Giai đoạn 1 chạy với dữ liệu nhập/nạp file, tích hợp bổ sung sau |
| 7 | **Xác nhận nguồn và định dạng bản ghi nghiệp vụ** (danh mục hợp đồng / khoản thu dự kiến): lấy từ ERP, từ Data Platform, hay nạp file trong Giai đoạn 1 | T+3 | Quyết định phương án tại Mục 2.4 |
| 8 | **Chỉ định đầu mối kỹ thuật** cho AD/SSO và hệ thống ký số | T+3 | |
| 9 | **Xác nhận bộ phận chịu trách nhiệm cập nhật thuộc tính dự báo** và tần suất cập nhật | T+4 | Nếu không xác định được người chịu trách nhiệm, dữ liệu dự báo sẽ không được duy trì |
| 10 | **Xác nhận danh mục chỉ tiêu chuẩn** dùng cho nghiệp vụ thí điểm | T+4 | |
| 11 | **Chỉ định 01 đầu mối quản lý danh mục chỉ tiêu (data steward)** tại Ban chủ quản — là người duy nhất phê duyệt việc thêm chỉ tiêu mới, giữ định nghĩa và quy tắc tổng hợp của từng chỉ tiêu, chống trùng lặp | T+2 | Không có vai trò này, danh mục chỉ tiêu sẽ phình ra với nhiều bản trùng nghĩa và **khả năng hợp nhất sẽ mất dần** — lặp lại đúng vấn đề của cách làm hiện nay |
| 12 | **Chỉ định 03–05 cán bộ nghiệp vụ nòng cốt** được phân công thời gian tham gia thiết kế biểu mẫu và tiếp nhận chuyển giao | T+2 | Thực tế triển khai cho thấy phần lớn biểu mẫu của một Ban do một nhóm nhỏ dựng cho cả Ban, số còn lại chỉ nhập liệu. Đào tạo cần tập trung, sâu cho nhóm này thay vì đào tạo rộng |

> **Nguyên tắc:** Mỗi điều kiện chưa sẵn sàng đúng hạn sẽ làm dịch mốc hoàn thành tương ứng. Việc dịch mốc được thống nhất tại cuộc họp định kỳ gần nhất, không xử lý hồi tố.

### 5.1 Mốc triển khai dự kiến

| Mốc | Tuần | Nội dung |
|---|---|---|
| M0 | T+0 | Thống nhất phạm vi, khởi động |
| M1 | T+4 | Nền tảng cơ bản: biểu mẫu, công thức, phân quyền — demo nội bộ |
| M2 | T+8 | Luồng phê duyệt, SLA, hợp nhất — demo với Ban chủ quản |
| M3 | T+12 | Ký số, lưu vết, khai thác dữ liệu — sẵn sàng chạy thử |
| M4 | T+13→T+20 | Chạy thật 02 kỳ báo cáo với 03 đơn vị |
| M5 | T+22 | Đánh giá Giai đoạn 1 và quyết định giai đoạn tiếp theo |

*Các mốc trên là dự kiến, sẽ được chốt sau khi thống nhất phạm vi và điều kiện tiên quyết.*

---

## 6. Cơ chế quản lý thay đổi

### 6.1 Phân loại yêu cầu

| Loại | Xử lý | Ảnh hưởng |
|---|---|---|
| **Nội dung nghiệp vụ** | PTSC tự cấu hình, nhà cung cấp hướng dẫn | Không ảnh hưởng tiến độ |
| **Năng lực mới** | Ghi nhận, ước tính, ưu tiên hoá | Cần đánh đổi với hạng mục khác hoặc chuyển giai đoạn sau |
| **Ngoài phạm vi kiến trúc** | Trỏ sang hệ thống phụ trách theo Mục 2.3 | Không triển khai |

### 6.2 Sổ theo dõi yêu cầu

Mọi yêu cầu phát sinh được ghi nhận công khai và rà soát tại cuộc họp định kỳ:

| # | Yêu cầu | Đề xuất bởi | Phân loại | Ước tính | Trạng thái |
|---|---|---|---|---|---|
| 001 | Bổ sung biểu mẫu báo cáo chi phí quý | Ban TCKT | Nội dung | 0 | Hướng dẫn tự cấu hình |
| 002 | Bổ sung hàm SUMPRODUCT | Đơn vị A | Năng lực | 3 ngày | Backlog Giai đoạn 2 |
| 003 | Quản lý hồ sơ mời thầu trên nền tảng | Ban Mua sắm | Ngoài phạm vi | — | Thuộc phạm vi ERP (Mục 2.3) |

### 6.3 Nguyên tắc đánh đổi

Yêu cầu năng lực mới trong Giai đoạn 1 được xử lý theo nguyên tắc **tổng khối lượng không đổi**: một hạng mục được đưa vào thì một hạng mục tương đương được chuyển sang giai đoạn sau, do Ban chủ quản quyết định.

### 6.4 Nhịp làm việc

| Hoạt động | Tần suất | Thành phần |
|---|---|---|
| Demo tiến độ | 2 tuần/lần | Ban chủ quản + đầu mối đơn vị |
| Họp rà soát yêu cầu và mốc | Hàng tháng | Ban chủ quản + Ban CNTT |
| Báo cáo Giám đốc Chuyển đổi số | Theo mốc M1–M5 | |

---

## 7. Giả định, rủi ro và điều kiện kết thúc giai đoạn

### 7.1 Giả định

1. Nghiệp vụ thí điểm được giữ ổn định trong suốt Giai đoạn 1; thay đổi lớn về biểu mẫu hoặc chỉ tiêu sẽ được xử lý qua quản lý thay đổi.
2. Các đơn vị thí điểm bố trí nhân sự tham gia nhập liệu và phản hồi trong thời gian chạy thử.
3. Dữ liệu số thực hiện và danh mục bản ghi nghiệp vụ có thể lấy được từ Data Platform, hoặc từ file do đơn vị cung cấp trong Giai đoạn 1.
4. Hạ tầng và các tích hợp (AD/SSO, ký số) sẵn sàng theo mốc tại Mục 5.

### 7.2 Rủi ro chính

| Rủi ro | Ảnh hưởng | Chủ sở hữu | Biện pháp |
|---|---|---|---|
| Không xác định được một Ban chủ quản duy nhất | Phạm vi mở rộng không kiểm soát; dự án kéo dài | PTSC | Chốt trong buổi làm việc này |
| Interface Data Platform chưa sẵn sàng | Không demo được ghi ngược; giảm giá trị chứng minh | PTSC | Phương án dự phòng: nhập/nạp file trong Giai đoạn 1 |
| Không xác định được bộ phận duy trì thuộc tính dự báo | Dữ liệu tổng hợp không cập nhật, người dùng mất niềm tin | PTSC | Điều kiện tiên quyết số 9 |
| Người dùng nghiệp vụ quay lại Excel | Thí điểm không đạt mục tiêu | Chung | Giữ khả năng xuất/nạp Excel làm phương án chuyển tiếp; đo tỷ lệ sử dụng theo kỳ |
| Yêu cầu mở rộng sang nghiệp vụ khác ngay trong Giai đoạn 1 | Không hoàn thành kịch bản nghiệm thu | Chung | Áp dụng cơ chế Mục 6 |
| Hạ tầng cấp chậm | Dịch toàn bộ mốc | PTSC | Phát triển trên môi trường tạm, chuyển về hạ tầng PTSC trước M3 |

### 7.3 Điều kiện kết thúc Giai đoạn 1

**Đạt** — đủ cả bốn điều kiện:
1. Hoàn thành trọn vẹn kịch bản 12 bước tại Mục 4.2 trên môi trường vận hành;
2. Chạy thật tối thiểu 02 quý báo cáo với 27 đầu mối;
3. Không có biểu mẫu nào phải viết mã lệnh riêng;
4. Ban chủ quản tự thiết kế được ít nhất 01 biểu mẫu mới mà không cần nhà cung cấp hỗ trợ.

**Không đạt** — xảy ra một trong các trường hợp:
1. Đơn vị thí điểm vẫn phải dùng Excel song song cho cùng nghiệp vụ sau 02 kỳ;
2. Có từ 02 biểu mẫu trở lên phải phát triển riêng;
3. Thời gian hoàn thành một biểu mẫu trên hệ thống dài hơn so với làm bằng Excel.

> Trường hợp không đạt, hai bên đánh giá lại định hướng giải pháp trước khi mở rộng. Việc xác định điều kiện không đạt ngay từ đầu nhằm bảo đảm quyết định đầu tư ở các giai đoạn sau dựa trên kết quả kiểm chứng thực tế.

---

## 8. Các nội dung đề nghị thống nhất

| # | Nội dung | Trạng thái |
|---|---|---|
| 1 | Định vị nền tảng là **lớp nhập liệu và lập kế hoạch**, bổ trợ Data Platform và hệ thống nghiệp vụ (Mục 1) | ☐ |
| 2 | Phân định với các hệ thống khác (Mục 2.3) | ☐ |
| 2b | **Nguyên tắc tích hợp** — Data Platform là nguồn dữ liệu nghiệp vụ duy nhất, dữ liệu một chiều, không liên kết tệp ngoài (Mục 1.4) | ☐ |
| 3 | Nguyên tắc xử lý dữ liệu chi tiết và lớp thuộc tính dự báo (Mục 2.4) | ☐ |
| 4 | Nguyên tắc **Năng lực nền tảng / Nội dung nghiệp vụ** (Mục 3) | ☐ |
| 5 | Nghiệp vụ thí điểm: Đăng ký và báo cáo kết quả thực hiện mục tiêu (Mục 4.1) | ☐ |
| 6 | Kịch bản 12 bước là tiêu chí nghiệm thu Giai đoạn 1 (Mục 4.2) | ☐ |
| 7 | Ban chủ quản nghiệp vụ (ATCL), 27 đầu mối tham gia, đầu mối quản lý danh mục mục tiêu và nhóm cán bộ nòng cốt | ☐ |
| 7b | Nguyên tắc chuyển đổi báo cáo **theo cụm nghiệp vụ** và dịch vụ chuyển đổi (Mục 2.2, 3.4) | ☐ |
| 8 | Danh mục điều kiện tiên quyết và mốc thời gian (Mục 5) | ☐ |
| 9 | Cơ chế quản lý thay đổi và nhịp làm việc (Mục 6) | ☐ |
| 10 | Điều kiện đạt / không đạt Giai đoạn 1 (Mục 7.3) | ☐ |

**Ý kiến của PTSC:**

*(để trống)*

---
---

# PHỤ LỤC

## Phụ lục A — Danh sách hàm công thức hỗ trợ cho cụm nghiệp vụ dòng tiền (Giai đoạn 1)

Danh sách này là **cam kết phạm vi tính toán cho cụm nghiệp vụ dòng tiền trong Giai đoạn 1**.

> **Nguyên tắc theo cụm:** Mỗi cụm nghiệp vụ được đưa vào chuyển đổi sẽ có **một bước khảo sát hàm riêng** và một danh sách hỗ trợ tương ứng, được thống nhất trước khi triển khai cụm đó.
>
> Lý do: khảo sát 95 biểu mẫu hiện hữu của Ban TCKT (08/2026) cho thấy các cụm nghiệp vụ khác nhau sử dụng những nhóm hàm rất khác nhau — từ khoảng 8 hàm ở cụm dòng tiền và thu xếp vốn, tới các hàm tài chính chuyên sâu ở cụm đầu tư tài chính. Một danh sách chung cho mọi cụm sẽ hoặc quá hẹp, hoặc cam kết vượt nhu cầu thực tế.

Các hàm ngoài danh sách của cụm được ghi nhận vào backlog và xử lý theo đợt.

**Cơ bản:** SUM, **SUBTOTAL**, AVERAGE, MIN, MAX, COUNT, COUNTA, PRODUCT, ABS, ROUND, ROUNDUP, ROUNDDOWN

**Điều kiện:** IF, IFS, IFERROR, AND, OR, NOT, SWITCH

**Tổng hợp có điều kiện:** SUMIF, SUMIFS, COUNTIF, COUNTIFS, AVERAGEIF, AVERAGEIFS

**Tra cứu:** VLOOKUP, HLOOKUP, XLOOKUP, INDEX, MATCH, CHOOSE

**Ngày tháng:** YEAR, MONTH, DAY, QUARTER, EOMONTH, EDATE, TODAY, DATEDIF

**Văn bản:** CONCAT, LEFT, RIGHT, MID, LEN, TRIM, TEXT

**Hàm nghiệp vụ đặc thù của nền tảng:**

| Hàm | Ý nghĩa |
|---|---|
| `PRIOR(chỉ_tiêu, n)` | Giá trị của chỉ tiêu ở n kỳ trước |
| `SAMEPERIOD(chỉ_tiêu)` | Giá trị cùng kỳ năm trước |
| `YTD(chỉ_tiêu)` | Luỹ kế từ đầu năm |
| `PLAN(chỉ_tiêu)` / `ACTUAL(chỉ_tiêu)` | Giá trị theo kịch bản kế hoạch / thực hiện |
| `VAR(chỉ_tiêu)` / `VARPCT(chỉ_tiêu)` | Chênh lệch tuyệt đối / tương đối |
| `ROLLUP(chỉ_tiêu)` | Giá trị hợp nhất của các đơn vị cấp dưới |
| `FX(chỉ_tiêu, mã_tiền_tệ)` | Quy đổi giá trị sang loại tiền tệ chỉ định theo tỷ giá của kỳ |
| `RATE(từ_tiền_tệ, sang_tiền_tệ)` | Tỷ giá áp dụng cho kỳ và kịch bản hiện hành |
| `AGG(danh_mục, trường, điều_kiện)` | Tổng hợp từ bản ghi nghiệp vụ có gắn thuộc tính dự báo |

**Ghi chú về đa tiền tệ:** hệ thống lưu số liệu theo **nguyên tệ**; việc quy đổi được tính khi đọc theo tỷ giá của kỳ và theo kịch bản tỷ giá đã chọn. Nhờ vậy khi tỷ giá thay đổi, các kỳ lịch sử vẫn tính lại được mà không phải sửa số đã nhập.

**Ghi chú về `GETPIVOTDATA`:** hàm này không được hỗ trợ và không cần thiết. Trong nền tảng, dữ liệu được lưu theo chiều nên các bảng tổng hợp chéo được sinh trực tiếp từ dữ liệu chuẩn thay vì tham chiếu vào một bảng pivot trung gian. Các biểu mẫu Excel hiện đang dùng `GETPIVOTDATA` sẽ cần ánh xạ lại khi chuyển đổi.

*Nhóm hàm nghiệp vụ là năng lực mà bảng tính thông thường không có: chúng tham chiếu theo **ngữ nghĩa nghiệp vụ** (chỉ tiêu, kỳ, đơn vị, kịch bản) thay vì theo địa chỉ ô, nên không bị vỡ khi biểu mẫu thay đổi cấu trúc.*

---

## Phụ lục B — Biểu mẫu và chỉ tiêu dự kiến của kịch bản thí điểm

**Các biểu mẫu:**

| Biểu mẫu | Nội dung chính |
|---|---|
| B1 — Ước tính dòng tiền 6 tháng | Dòng tiền theo ba hoạt động, chi tiết theo tháng; số dư đầu/cuối kỳ; cảnh báo dưới định mức |
| B2 — Giải trình và kiến nghị | Nội dung định tính gắn với các chỉ tiêu cảnh báo tại B1 |
| B3 — Khoản thu dự kiến theo hợp đồng | Bản ghi đọc từ hệ thống nguồn (mã HĐ, khách hàng, giá trị còn lại) + thuộc tính dự báo nhập tại nền tảng (tháng dự kiến thu, xác suất, ghi chú) |
| B4 — Tổng hợp Tổng công ty | Hợp nhất tự động từ B1 của các đơn vị; tổng hợp nhu cầu điều hoà vốn |

**Nhóm chỉ tiêu dự kiến:** số dư tiền đầu/cuối kỳ · thu từ khách hàng · chi trả nhà cung cấp · chi lương và BHXH · nộp thuế · chi mua sắm tài sản · rút vốn vay · trả nợ gốc · trả lãi vay · dòng tiền thuần theo từng hoạt động · định mức tồn quỹ tối thiểu · nhu cầu vốn bổ sung.

*Danh mục chi tiết sẽ được hoàn thiện cùng Ban chủ quản sau khi tiếp nhận dữ liệu mẫu (điều kiện 3, Mục 5).*

---

## Phụ lục C — Luồng dữ liệu Giai đoạn 1

```
⓪ DỮ LIỆU NỀN  (chỉ đọc)
   ERP / Hệ thống nghiệp vụ → Data Platform → nền tảng
   • Danh mục hợp đồng, khách hàng, giá trị còn lại
   • Số thực hiện các kỳ trước · Lịch trả nợ vay
   (Giai đoạn 1: nạp file định kỳ nếu chưa có tích hợp)
                                    │
                                    ▼
① PHÁT HÀNH
   Ban chủ quản → thiết kế biểu mẫu (công thức, chế độ nhập, ràng buộc)
                → phát hành theo kỳ, kèm thời hạn và SLA
                                    │
                                    ▼
② NHẬP LIỆU  (tại từng đơn vị)
   Số dư đầu kỳ, thực hiện, lịch vay ── tự động điền
   Số ước tính, giải trình ─────────── người dùng nhập
   Thuộc tính dự báo trên hợp đồng ─── người dùng nhập, tự tổng hợp thành chỉ tiêu
   Công thức ───────────────────────── tính tức thì tại giao diện
                                    │
                                    ▼
③ NỘP & KIỂM SOÁT
   Kiểm tra ràng buộc → TÍNH TOÁN LẠI TẠI MÁY CHỦ → ghim phiên bản dữ liệu nguồn
   (số liệu đưa vào phê duyệt là số máy chủ tính, không phải số trình duyệt gửi lên)
                                    │
                                    ▼
④ PHÊ DUYỆT
   Rà soát → trả lại / phê duyệt → ký số → ghi lưu vết bất biến
                                    │
                                    ▼
⑤ HỢP NHẤT
   Roll-up theo cây đơn vị → Tổng công ty phê duyệt
   → SỐ LIỆU HỢP NHẤT ĐƯỢC ĐÓNG BĂNG
   (đơn vị nộp lại sau thời điểm này tạo bản điều chỉnh, cần phê duyệt riêng)
                                    │
                                    ▼
⑥ KHAI THÁC
   Xuất Excel / PDF · Nạp lại Excel đã sửa · Ghi ngược sang Data Platform · Tra cứu lưu vết
```

---

*Hết tài liệu — Draft 0.5*
