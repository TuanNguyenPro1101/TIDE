# Ba câu hỏi phải gửi PTSC — bản để đi hỏi

**Lập 2026-08-30 trên `1afb8cd`.** Đây **không thay** `PILOT-DECISION-PACK.md` —
pack đó có agenda và câu hỏi nguyên văn cho một buổi họp 45 phút. Tài liệu này
là thứ cầm đi khi hỏi **rời từng cái**, qua email hoặc gặp riêng: mỗi câu kèm
**hệ quả**, **câu họ sẽ hỏi ngược**, và **mặc định mình tự chọn nếu quá hạn**.

Ba câu này đứng riêng vì lead time của chúng tính bằng tuần và cả ba **đổ ngược
vào kiến trúc**. `PLAN-PoC-Pilot.md` đánh dấu B3.2 và B3.3 là "khởi động ngay
hôm nay" từ **2026-08-24**.

**Nguyên tắc chung khi hỏi:** mỗi câu đi kèm một **hạn trả lời** và một **mặc
định sẽ áp dụng nếu quá hạn**. Không có mặc định thì câu hỏi biến thành chặn
đường vô thời hạn; có mặc định thì nó thành rủi ro có thể quản lý, và phía PTSC
cũng dễ trả lời hơn vì họ thấy hậu quả của việc im lặng.

---

## B3.2 — Cấp độ an toàn thông tin

**Hỏi ai:** Ban CNTT, bộ phận ATTT. **Gửi trước nhất trong ba câu** — nó có thể
phủ quyết cả hai câu kia.

### Nói với họ thế nào

> TIDE là hệ thống thu thập, tính toán và phê duyệt số liệu **kế hoạch và dự
> báo dòng tiền** của Tổng công ty và các đơn vị. Nó không chứa số liệu kế toán
> thực tế — số thực tế vẫn nằm ở hệ thống nguồn. Trước khi có người dùng thật
> đăng nhập, chúng tôi cần biết TIDE được xếp **cấp độ ATTT** nào, để chuẩn bị
> đúng hồ sơ và đúng kiến trúc ngay từ đầu thay vì sửa sau.

### Phải mang về

1. **Cấp độ (1–5)** và ai là người lập, ai phê duyệt hồ sơ cấp độ.
2. **Checklist hồ sơ** phải nộp, và mốc thời gian phê duyệt.
3. Có yêu cầu **pentest / rà soát mã nguồn / quét image** trước pilot không.
4. **Chính sách egress**: pod có được ra Internet không, hay allowlist từng
   đích; ai duyệt network policy.
5. **Log**: có phải đẩy sang SIEM không, giữ bao lâu.
6. **Đầu mối ATTT** — một cái tên, một số điện thoại.

### Họ sẽ hỏi ngược, và mình trả lời sẵn được

| Họ hỏi | Trả lời |
|---|---|
| Dữ liệu gì, có phải dữ liệu cá nhân không | Số liệu tài chính **kế hoạch/dự báo** ở mức đơn vị, cộng tên và email người dùng nội bộ để phân quyền. Không có dữ liệu khách hàng, không có dữ liệu cá nhân nhạy cảm |
| Hệ thống gọi ra ngoài những đâu | **Không gọi ra ngoài khi chạy.** Image tự chứa: không cài gói lúc khởi động, không tải font, không gọi CDN. TIDE **không** gọi trực tiếp ERP hay hệ thống khác; nó chỉ đọc bảng tham chiếu của chính nó |
| Lưu vết ai làm gì | Có `audit_log` **hash-chain** và bảng số liệu **chỉ cho phép thêm, không sửa không xoá** — quyền `UPDATE`/`DELETE` đã bị thu hồi ở cấp database, và CI chứng minh điều đó bằng **đúng credential mà ứng dụng chạy** |
| Mã hoá | At-rest tuỳ StorageClass và PostgreSQL phía PTSC; in-transit qua ingress TLS của cụm. Đây là hai chỗ chúng tôi cần cấu hình theo chuẩn của PTSC chứ không tự quyết |
| Ai truy cập được production | Đúng câu hỏi ở **B3.3** — xin trả lời cùng lúc |

### Hệ quả theo câu trả lời

| Nếu | Thì |
|---|---|
| **Cấp 1–2** | Đi tiếp như hiện tại. Không đổi kiến trúc |
| **Cấp 3 trở lên** | Phát sinh hồ sơ bắt buộc, **có thể pentest**, và các yêu cầu đổ ngược vào kiến trúc: egress allowlist, log sang SIEM, thời hạn lưu, có thể cả tách môi trường. **Đây là kịch bản làm hỏng lịch trình nếu biết muộn** |
| **Không trả lời** | Xem mặc định dưới |

### Mặc định nếu quá hạn

**Giả định cấp ≤ 2 và đi tiếp**, đồng thời **không xây gì làm cho việc nâng cấp
độ khó hơn**: giữ image tự chứa, giữ log ra stdout dạng JSON, không thêm dịch vụ
ngoài. Ghi rõ trong biên bản rằng đây là giả định của mình, không phải câu trả
lời của PTSC.

**Không tự thiết kế theo cấp 3 để "phòng xa"** — nó tốn thật và có thể thừa.

---

## B3.3 — Topology và môi trường

**Hỏi ai:** đội vận hành hạ tầng / DevOps.

### Nói với họ thế nào

> TIDE giao hàng bằng **Helm chart**, chạy trên Kubernetes ≥ 1.31, image
> **linux/amd64** build sẵn trong CI. Chúng tôi cần biết nó sẽ nằm ở đâu để
> chuẩn bị đúng, vì việc này quyết định cách chúng tôi đóng gói và bàn giao.

### Phải mang về

1. **Namespace riêng trong cụm sẵn có**, hay **hạ tầng riêng**.
2. Có **mấy môi trường** — dev / test / prod, hay chỉ một. **Môi trường nào dùng
   để nghiệm thu**.
3. **PostgreSQL**: database riêng trên cụm HA sẵn có, hay instance riêng. Phiên
   bản.
4. Ai cấp **bucket S3/MinIO, ingress, DNS/TLS, StorageClass, resource quota**.
5. **Đường image**: đẩy qua Harbor, quét, promote giữa môi trường như thế nào.
6. **Ai có quyền** xem log, restart workload, **chạy migration**, rollback.
7. Có **maintenance window** không, và có giới hạn tải ở giờ chốt kỳ không.

### Họ sẽ hỏi ngược

| Họ hỏi | Trả lời |
|---|---|
| Cần bao nhiêu tài nguyên | Pilot ~50 người dùng, 18 đơn vị. Hiện chạy được trong một cụm k3d hai node trên laptop. Con số chính xác cho production **chưa đo trên x86** — đó là B1.4 và chúng tôi sẽ đo trên môi trường họ cấp |
| Có cần Redis / Kafka / Elasticsearch không | **Không.** Hàng đợi chạy trên chính PostgreSQL (`pg-boss`). Không có dịch vụ ngoài nào khác ngoài Keycloak và một S3-compatible store |
| Chạy migration thế nào | Migration là file `.sql` đánh số, viết tay, có `-- up`/`-- down`, và CI kiểm tính đối xứng của chúng. Cần một tài khoản có quyền DDL, **tách khỏi tài khoản ứng dụng** |
| Ứng dụng chạy bằng quyền gì | Một credential **runtime riêng**, không phải chủ schema. CI chứng minh pod API không hề mang credential chủ schema, và sáu thao tác ghi bị cấm đều bị từ chối |
| Có cần egress không | Không khi chạy. Chỉ cần kéo image lúc deploy |

### Hệ quả theo câu trả lời

| Nếu | Thì |
|---|---|
| **Namespace riêng trong cụm sẵn có** | Đúng thứ chart đang giả định. Đi tiếp, không đổi gì |
| **Hạ tầng riêng** | Phát sinh **thời gian mua sắm và dựng**, tính bằng tuần đến tháng. Phải biết sớm |
| **Chỉ một môi trường** | Không có chỗ nghiệm thu tách khỏi production. Ảnh hưởng B1.4 (đo ở đâu) và B2.5 (diễn tập phục hồi ở đâu) — **diễn tập phục hồi trên production là không chấp nhận được** |
| **Không trả lời** | Xem mặc định dưới |

### Mặc định nếu quá hạn

**Namespace riêng theo môi trường, database riêng, credential riêng, quota rõ,
API không dùng chủ schema.** Đây là khuyến nghị tối thiểu và chart đã theo đúng
nó. **Không chọn hạ tầng riêng vì cảm giác an toàn hơn** — chỉ chọn khi B3.2
hoặc chính sách failure-domain bắt buộc.

---

## B3.1 — Ma trận phê duyệt

**Hỏi ai:** Ban TCKT Tổng công ty — đây là câu hỏi **nghiệp vụ**, không phải câu
hỏi kỹ thuật. Lead time thường dài hơn hai câu trên vì nó cần đồng thuận nội bộ.

### Nói với họ thế nào

> TIDE hiện làm được: đơn vị nộp → Tổng công ty nhận và trả lại kèm ý kiến →
> đơn vị phê duyệt hồ sơ của mình → Tổng công ty phê duyệt hồ sơ hợp nhất.
> Đó là **hai cấp duyệt**. Chúng tôi cần biết chuỗi duyệt thật của PTSC có mấy
> bước và ai làm bước nào, vì nó quyết định máy trạng thái của hệ thống — thứ
> khó sửa nhất sau khi đã có dữ liệu thật.

### Phải mang về — một bảng, không phải một đoạn văn

**Đầu ra bắt buộc là bảng:**

```
Loại hồ sơ × Trạng thái × Vai trò × Hành động × Có cần chữ ký × Có được uỷ quyền
```

Và các câu để điền được bảng đó:

1. Trong một đơn vị: **người lập, kiểm soát, kế toán trưởng, giám đốc** là **mấy
   bước** duyệt?
2. Có **bắt buộc tách** người lập và người duyệt không? Một người được giữ hai
   vai không?
3. **Ai được trả lại**, trả về **bước nào**, và **có được sửa sau khi đã duyệt**
   không?
4. **Uỷ quyền khi vắng mặt**: có thời hạn không, phạm vi đơn vị nào, lưu dấu thế
   nào?
5. Hồ sơ **hợp nhất** có chuỗi duyệt **khác** hồ sơ đơn vị không?
6. **Phê duyệt pháp lý** xảy ra **trong TIDE** hay trong e-office / hệ thống ký
   số?
7. Chữ ký gắn vào **hành vi phê duyệt + số liệu đã chốt**, hay vào **file PDF**?
8. **Chứng thư cá nhân hay tổ chức**; một hay nhiều người ký; **ký từ xa hay
   token USB**?

### Họ sẽ hỏi ngược

| Họ hỏi | Trả lời |
|---|---|
| Hiện tại hệ thống ai duyệt được | Người thao tác phải **thuộc đúng đơn vị sở hữu hồ sơ**. Tổng công ty **không** duyệt thay hồ sơ của đơn vị — điều này được kiểm chứng hai chiều qua ingress trong CI |
| Có phân biệt kế toán trưởng với giám đốc chưa | **Chưa.** Hệ thống có sẵn chỗ để ghi vai trò nhưng **cố ý chưa ép** — đúng vì chờ câu trả lời này. Ép sai còn tệ hơn chưa ép |
| Đã ký số chưa | **Chưa.** Có chỗ dành sẵn cho tham chiếu chữ ký, chưa có tích hợp. Cần câu 6, 7, 8 mới thiết kế được |
| Sửa được sau khi duyệt không | **Không.** Dữ liệu đã duyệt là bất biến; muốn sửa thì tạo phiên bản mới. Đây là ràng buộc thiết kế, không phải giới hạn tạm thời |
| Có lưu ai duyệt lúc nào không | Có, chuỗi sự kiện có **hash-chain** |

### Hệ quả theo câu trả lời

| Nếu | Thì |
|---|---|
| **Hai cấp, không ép vai trò** | Đúng thứ đang có. **B4.2 gần như không phải làm** |
| **Ba–bốn cấp trong đơn vị, có tách vai** | B4.2 thành việc lớn: đổi máy trạng thái hồ sơ — **Ask first, danger zone, review từng dòng**. Ước lượng nhiều vòng, không phải một |
| **Có uỷ quyền** | Thêm mô hình uỷ quyền có thời hạn và phạm vi, cộng lưu vết. Việc riêng, không gộp |
| **Phê duyệt pháp lý nằm ngoài TIDE** | **Đơn giản hơn hẳn.** TIDE chốt số và bàn giao; ký ở e-office. Nên hỏi rõ, vì đây là câu trả lời tốt nhất cho lịch trình |
| **Không trả lời** | Xem mặc định dưới |

### Mặc định nếu quá hạn

**Giữ nguyên hai cấp hiện có và không ép `role_code`.** Ghi rõ trong biên bản
rằng ma trận duyệt chưa được xác nhận, và **không brief máy trạng thái** cho tới
khi Ban TCKT xác nhận bảng trên — sửa máy trạng thái sau khi có dữ liệu thật là
thứ đắt nhất trong danh sách này.

---

## Thứ tự gửi và hạn đề nghị

| # | Câu | Hỏi ai | Vì sao thứ tự này |
|---|---|---|---|
| 1 | **B3.2** ATTT | Ban CNTT / ATTT | Có thể phủ quyết B3.3, và là cái duy nhất có thể buộc đổi kiến trúc |
| 2 | **B3.3** topology | Vận hành | Câu trả lời phụ thuộc một phần vào B3.2, nhưng gửi song song được |
| 3 | **B3.1** ma trận duyệt | Ban TCKT | Lead time dài nhất vì cần đồng thuận nghiệp vụ, nhưng **không chặn hạ tầng** — nên gửi cùng lúc, đừng chờ |

Gửi **cả ba cùng ngày**. Thứ tự trên là thứ tự ưu tiên khi đòi trả lời, không
phải thứ tự gửi.

**Đề nghị hạn:** 7 ngày làm việc cho B3.2 và B3.3 (câu hỏi có người sở hữu rõ),
14 ngày cho B3.1 (cần họp nội bộ). Sau hạn, áp mặc định và ghi vào biên bản.

## Một điều nên nói với PTSC ngay cả khi họ chưa hỏi

Văn bản đã ký (`PTSC-Dinh-vi-Pham-vi-GD1.md:283-291`) ghi Giai đoạn 1 là **Tổng
công ty + 03 đơn vị thí điểm**. Định hướng hiện tại là **17 đơn vị**. Số người
dùng vẫn nằm trong khoảng đã ký, **số đơn vị thì không**.

`AGENTS.md` xếp việc đổi điều đã hứa trong văn bản đó vào **Ask first**. Đây là
quyết định của anh, nhưng nếu đi hỏi ba câu trên thì **nói luôn thể**: cả B3.2
và B3.3 đều nhạy với quy mô, và trả lời cho 4 thực thể có thể khác trả lời cho
18.
