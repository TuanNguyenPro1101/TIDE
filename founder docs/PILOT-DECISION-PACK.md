# TIDE — bộ quyết định để mở Pilot với PTSC

**Tài liệu chuẩn bị nội bộ cho founder · 2026-08-28.** Không phải phụ lục hợp
đồng và không tự tạo thêm cam kết. Mục tiêu của buổi làm việc là lấy được quyết
định, người chịu trách nhiệm và hạn trả lời — không phải tiếp tục demo tính năng.

Nguồn phạm vi: `PTSC-Dinh-vi-Pham-vi-GD1.md` Mục 4–5. Trạng thái kỹ thuật:
`PLAN-PoC-Pilot.md`; số đo capacity: `REPORT-F37-R2.md`. Những gì chưa có bằng
chứng vẫn được ghi là chưa có.

## Khuyến nghị của CTO trước cuộc họp

**Đề xuất pilot hai sóng, chưa phải quyết định đã duyệt:**

1. **Sóng 1 — đúng phạm vi đã viết:** Tổng công ty + 03 đơn vị, 03–05 biểu mẫu,
   tối thiểu 02 kỳ thật. Đây là hình dạng dùng để nghiệm thu Giai đoạn 1.
2. **Sóng 2 — mở rộng:** Tổng công ty + 17 đơn vị chỉ sau khi có thay đổi phạm
   vi bằng văn bản, đóng cổng hiệu năng/vận hành và Sóng 1 không buộc người dùng
   quay lại Excel.

Lý do: số người dùng dự kiến khoảng 50 vẫn nằm trong phạm vi 50–80, nhưng 17
đơn vị không nằm trong cam kết Tổng công ty + 03 đơn vị. F37-R2 đã đo hình dạng
18 thực thể (Tổng công ty + 17 đơn vị) cục bộ và trả `FAIL`, pilot gate `NO`;
performance đang tạm dừng chứ không phải đã đạt. Nhảy thẳng lên 17 đơn vị vừa
đổi phạm vi thương mại vừa dùng một năng lực chưa được chứng minh.

## Kết quả buổi họp phải mang về

Cuộc họp chỉ thành công nếu mỗi dòng dưới đây có **quyết định hoặc người chịu
trách nhiệm + ngày trả lời**:

| # | Quyết định | Chủ trì đề nghị | Trạng thái đầu vào |
|---|---|---|---|
| P0 | Sóng 1 là 03 hay 17 đơn vị | Giám đốc CĐS + Trưởng Ban TCKT | Chưa chốt; văn bản hiện ghi 03 |
| P1 | Ma trận phê duyệt và nơi phê duyệt có giá trị pháp lý | Ban TCKT | Chưa có quy trình đủ chi tiết để code |
| P2 | Cấp độ an toàn HTTT và dữ liệu thuộc lớp nào | Ban CNTT/ATTT | Chưa có trong tài liệu hạ tầng |
| P3 | Namespace trong cụm hiện hữu hay hạ tầng riêng; môi trường nào được cấp | Ban CNTT/vận hành | Hạ tầng nền đã biết, topology của TIDE chưa biết |
| P4 | Keycloak/OpenLDAP cung cấp danh tính, đơn vị và vai trò thế nào | Đội IAM | Chưa có client/claim mapping thật |
| P5 | RPO, RTO, retention và PITR cho dữ liệu tài chính | Ban CNTT + Ban TCKT | `pg_dump` hàng ngày/7 ngày không đủ để mặc định chấp nhận |
| P6 | Data Platform, ERP và ký số tích hợp qua interface nào | Chủ hệ thống tương ứng | Chưa có API contract |
| P7 | Chủ quản nghiệp vụ, data steward, core users và người trực sự cố | PTSC | Phải gọi tên người, không chỉ gọi tên phòng ban |

## Agenda 45 phút

| Phút | Nội dung | Đầu ra |
|---:|---|---|
| 0–5 | Nhắc lại PoC chứng minh gì và không chứng minh gì | Cùng một kỳ vọng |
| 5–10 | P0 — phạm vi Sóng 1 | 03/17 đơn vị, 03–05 biểu mẫu, 02 kỳ |
| 10–20 | P1 — ma trận phê duyệt/ký số | Một sơ đồ vai trò và đối tượng được duyệt |
| 20–30 | P2–P5 — ATTT, topology, IAM, khôi phục | Owner + hạn trả lời từng mục |
| 30–38 | P6 — tích hợp hệ thống | API owner, tài liệu và môi trường thử |
| 38–43 | P7 — người chịu trách nhiệm | Tên người cụ thể |
| 43–45 | Đọc lại sổ quyết định | Không để “sẽ trao đổi sau” mà không có ngày |

## P0 — phạm vi Pilot

**Hỏi nguyên văn:** “PTSC muốn Giai đoạn 1 được nghiệm thu với Tổng công ty + 03
đơn vị như tài liệu hiện tại, hay muốn thay đổi ngay thành Tổng công ty + 17 đơn
vị? Nếu mở rộng, ai phê duyệt thay đổi phạm vi, tiêu chí nghiệm thu và hạ tầng?”

Khuyến nghị: chọn 03 đơn vị có hình dạng khác nhau — một đơn vị đơn giản, một
đơn vị nhiều khoản thu/chi, một đơn vị có nhu cầu vay–trả nợ phức tạp. Chỉ mở
rộng sau hai kỳ thật và một quyết định Go.

Không chấp nhận câu trả lời “làm 17 nhưng nghiệm thu như 3”: vận hành, support,
hợp nhất và failure domain vẫn là 17.

## P1 — ma trận phê duyệt và ký số

TIDE hiện chứng minh: đơn vị nộp; Ban TCKT Tổng công ty nhận và trả lại; đơn vị
phê duyệt hồ sơ của mình; Tổng công ty phê duyệt hồ sơ hợp nhất sau khi đủ pin.
Nó **chưa** chứng minh chuỗi duyệt thật của PTSC.

Phải hỏi:

- Trong một đơn vị, người lập, kiểm soát, kế toán trưởng và giám đốc là mấy bước?
- Có bắt buộc tách người lập và người duyệt không? Một người được giữ hai vai?
- Ai được trả lại, trả về bước nào, và có được sửa sau khi đã duyệt không?
- Uỷ quyền khi vắng mặt có thời hạn, phạm vi đơn vị và lưu dấu thế nào?
- Hồ sơ hợp nhất có chuỗi duyệt khác hồ sơ đơn vị không?
- Phê duyệt pháp lý xảy ra trong TIDE hay trong e-office/hệ thống ký số?
- Chữ ký gắn vào **hành vi phê duyệt + snapshot/facts đã chốt**, hay vào PDF?
- Chứng thư cá nhân hay tổ chức; một hay nhiều người ký; ký từ xa hay token?

**Đầu ra bắt buộc:** một bảng `Loại hồ sơ × Trạng thái × Vai trò × Hành động ×
Có cần chữ ký × Có được uỷ quyền`. Không brief state machine trước khi bảng này
được Ban TCKT xác nhận.

## P2 — phân loại an toàn thông tin

Hỏi Ban CNTT/ATTT:

- TIDE thuộc cấp độ ATTT nào và hồ sơ cấp độ do ai lập/phê duyệt?
- Dữ liệu dự báo dòng tiền, giải trình và audit trail được phân loại thế nào?
- Có yêu cầu pentest, rà soát mã nguồn, quét image hoặc kiểm định trước pilot?
- Quy định mã hoá at-rest/in-transit, quản lý secret, log sang SIEM và thời hạn
  lưu log là gì?
- Pod có được egress hay phải allowlist từng đích? Ai duyệt network policy?
- Những bằng chứng nào phải bàn giao trước khi người dùng thật đăng nhập?

**Đầu ra bắt buộc:** cấp độ, checklist hồ sơ, đầu mối ATTT và mốc phê duyệt.
Không tự thiết kế kiến trúc để “đoán trước” một cấp độ chưa được PTSC trả lời.

## P3 — topology và môi trường

Hỏi đội vận hành:

- TIDE dùng namespace riêng trong cụm hiện hữu hay hạ tầng riêng?
- Có đủ dev/test/prod hay chỉ một môi trường? Môi trường nào dùng để nghiệm thu?
- PostgreSQL dùng database riêng trên cụm HA hiện hữu hay instance/cụm riêng?
- MinIO bucket, ingress, DNS/TLS, StorageClass, resource quota do ai cấp?
- Quy trình đưa image linux/amd64 qua Harbor, scan và promote giữa môi trường?
- Ai có quyền xem log, restart workload, chạy migration và rollback?
- Có maintenance window và giới hạn tải ở giờ chốt kỳ không?

Khuyến nghị tối thiểu: namespace riêng theo môi trường, database/credential riêng,
quota rõ và không dùng schema owner trong API. Hạ tầng riêng chỉ quyết sau khi
P2 hoặc failure-domain policy yêu cầu; không chọn vì cảm giác “an toàn hơn”.

## P4 — Keycloak, OpenLDAP và vòng đời tài khoản

Hỏi đội IAM:

- Realm nào cấp client cho TIDE? Flow đăng nhập/MFA và session policy nào áp dụng?
- Claim nào là user id ổn định, họ tên hiển thị, email, đơn vị và vai trò?
- Một người thuộc nhiều đơn vị được biểu diễn thế nào?
- Ai provision/deprovision; SLA khoá tài khoản khi điều chuyển/nghỉ việc?
- Uỷ quyền phê duyệt nằm trong IAM, e-office hay trong TIDE?
- Service account cho job đồng bộ dùng cơ chế nào và ai xoay secret/certificate?

**Đầu ra bắt buộc:** sample token đã ẩn dữ liệu nhạy cảm, bảng claim mapping,
owner của client và quy trình cấp/thu hồi. Không hardcode vai trò PTSC vào SPA.

## P5 — backup, PITR và phục hồi

Hỏi chung Ban CNTT và Ban TCKT:

- Mất tối đa bao nhiêu dữ liệu là chấp nhận được (**RPO**) tại ngày thường và
  giờ chốt kỳ?
- Dịch vụ phải phục hồi trong bao lâu (**RTO**)?
- Retention cho fact đã duyệt, snapshot, audit log, workbook và export là bao lâu?
- Có WAL archiving/PITR không, kho backup nằm ở đâu và tách failure domain chưa?
- Ai được quyền restore; ai xác nhận dữ liệu tài chính sau restore?
- Bao lâu diễn tập restore một lần và artefact nào chứng minh lần diễn tập?

Khuyến nghị: không mở pilot thật trước một lần restore trên môi trường giống
production. Không triển khai pgBackRest/PITR trước khi PTSC chốt RPO/RTO và
quyền vận hành; công cụ không tự quyết chính sách.

## P6 — Data Platform, ERP và ký số

Cho từng hệ thống, cần một owner kỹ thuật và API contract:

| Hệ thống | Câu hỏi tối thiểu | Fallback để rehearsal nếu chưa sẵn sàng — không phải bằng chứng nghiệm thu |
|---|---|---|
| Data Platform | Đọc actual/reference qua WSO2 nào; write-back endpoint, idempotency, schema, SLA và error contract | Nạp/đối soát file có kiểm soát; không nói đã tích hợp |
| ERP | Có bản ghi hợp đồng/khoản thu dự kiến và “giá trị còn lại” thật không; khoá định danh nào ổn định | Danh mục mẫu được PTSC phê duyệt |
| Ký số | Provider/API, bytes cần ký, certificate owner, callback/retry và timestamp | Pilot nội bộ ghi approval/audit; không gọi đó là ký số |

Ranh giới không đổi: TIDE không gọi hệ thống nguồn trong request; job đồng bộ
điền bảng tham chiếu của TIDE. Không đọc lại dữ liệu mà TIDE vừa write-back rồi
coi đó là nguồn mới.

## P7 — người chịu trách nhiệm

Không mở pilot chỉ với tên phòng ban. Cần tên người cho từng vai:

| Vai | Trách nhiệm |
|---|---|
| Chủ quản nghiệp vụ | Ưu tiên yêu cầu, giữ phạm vi và quyết Go/No-Go nghiệp vụ |
| Data steward | Duyệt chỉ tiêu mới, định nghĩa, đơn vị đo và `agg_method`; chống trùng |
| 03–05 core users | Dựng biểu mẫu cùng đội dự án, rehearsal, đào tạo lại đơn vị |
| Đầu mối mỗi đơn vị | Nhập liệu và phản hồi trong hai kỳ |
| Technical owner | IAM, network, image, database, backup và incident coordination |
| Người trực sự cố | Nhận cảnh báo và điều phối trong giờ chốt kỳ; phải có người thay |

Data steward là điều kiện mở, không phải vai trò hành chính để bổ sung sau. Một
danh mục chỉ tiêu không có người duyệt sẽ tái tạo đúng lỗi Excel mà TIDE thay thế.

## Những gì có thể nói sau PoC

- TIDE đã chạy end-to-end trên dữ liệu demo: nhập số, tính tức thì, server
  recalculation, trả lại/nộp lại, duyệt đơn vị, hợp nhất đủ đơn vị, liên kết hai
  biểu mẫu, cell history và xuất Excel/PDF.
- Mô hình dữ liệu giữ fact append-only, dữ liệu đã duyệt bất biến và mọi số đi
  vào approval được server tính lại.
- Helm/Kubernetes, runtime DB role và các đường export đã có delivery proof ở
  revision trước; commit UX hiện tại vẫn cần founder push và CI.

## Những gì chưa được tuyên bố

- Chưa sẵn sàng vận hành production hoặc pilot 18 thực thể.
- Chưa tích hợp ký số, write-back Data Platform, email nhắc việc hoặc quy trình
  phê duyệt nhiều cấp thật của PTSC.
- Chưa đóng performance gate ở hình dạng pilot; F37-R2 là `FAIL`/`NO`.
- Chưa diễn tập restore, chưa có readiness/queue observability đầy đủ và chưa có
  support rota.
- Mobile chưa enterprise-ready; PoC đã được nhận trên desktop.

## Tiêu chí Go cho implementation và vận hành Pilot

Chỉ viết brief sản phẩm/tích hợp phụ thuộc một mục P0–P7 sau khi mục đó có
quyết định hoặc interface rõ. Hardening độc lập vẫn có thể làm nếu không giả
định câu trả lời và không ảnh hưởng demo. Chỉ mở pilot với người dùng thật khi:

1. Kịch bản 12 bước chạy trên môi trường vận hành;
2. performance gate đúng hình dạng pilot được đóng;
3. audit trail bất biến được chứng minh bằng runtime credential;
4. backup/restore đã diễn tập;
5. ma trận phê duyệt, data steward và support rota có chủ sở hữu;
6. PTSC chấp nhận rõ những integration nào dùng fallback trong Sóng 1.

Nếu một mục chưa chốt, ghi `OPEN + owner + deadline`; không đổi nó thành một
giả định kỹ thuật để đội phát triển chạy tiếp.

## Sổ quyết định dùng ngay trong cuộc họp

| ID | Quyết định / câu trả lời | Người phê duyệt | Owner thực hiện | Hạn | Bằng chứng / tài liệu | Trạng thái |
|---|---|---|---|---|---|---|
| P0 |  |  |  |  |  | OPEN |
| P1 |  |  |  |  |  | OPEN |
| P2 |  |  |  |  |  | OPEN |
| P3 |  |  |  |  |  | OPEN |
| P4 |  |  |  |  |  | OPEN |
| P5 |  |  |  |  |  | OPEN |
| P6 |  |  |  |  |  | OPEN |
| P7 |  |  |  |  |  | OPEN |

**Câu kết cuộc họp:** “Hôm nay chúng ta chưa duyệt thêm tính năng. Chúng ta chốt
đúng phạm vi Pilot, ai có quyền quyết định và điều kiện nào phải có trước khi
đưa dữ liệu và người dùng thật vào hệ thống.”
