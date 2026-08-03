# CONVENTIONS — đã chuyển thành `/AGENTS.md`

> **File này không còn là nơi viết quy tắc.** Toàn bộ nội dung đã chuyển ra
> **`/AGENTS.md`** ở thư mục gốc, viết bằng tiếng Anh.
> Phiên bản 0.4 · 08/2026

## Vì sao chuyển

Dự án chạy với **nhiều coding agent** (Claude, Codex, Grok, Kiro, DeepSeek).
Mỗi công cụ đọc một file khác nhau. `AGENTS.md` ở thư mục gốc là chuẩn được
Codex, Grok, Aider, Cursor, Copilot đọc **native**; Claude đọc qua `CLAUDE.md`
với một dòng `@AGENTS.md`; Kiro đọc qua `.kiro/steering/project.md`.

Giữ hai file quy tắc song song — một tiếng Việt cho người, một tiếng Anh cho
máy — chính là **trôi dạt kiến trúc** dưới dạng tài liệu: sửa một bên, quên bên
kia, và sau vài tuần không ai biết bên nào đúng. Vì vậy chỉ còn **một** file
quy tắc.

**Viết bằng tiếng Anh** vì nó là giao diện cho năm mô hình khác nhau, trong đó
vài mô hình bám sát chỉ dẫn tiếng Anh tốt hơn hẳn. Văn phong tiếng Việt của bản
cũ ("giữ tay", "vá", "hố scope") dịch sang chỉ dẫn cho máy rất kém.

## Thứ tự ưu tiên mới

```
/AGENTS.md  >  ENGINEERING-DECISIONS.md  >  ROADMAP.md  >  trao đổi trong chat
```

`ENGINEERING-DECISIONS.md` **vẫn giữ nguyên tiếng Việt** — đó là tài liệu *lý
do*, viết cho người đọc, và là nơi tra cứu ý nghĩa của mọi mã quy tắc (`D5`,
`R6`, `D36`…) mà `AGENTS.md` tham chiếu tới.

## Đọc gì khi nào

| Cần gì | Đọc file nào |
|---|---|
| Quy tắc bắt buộc khi viết code | `/AGENTS.md` |
| Quy tắc riêng của một package | `AGENTS.md` trong chính package đó |
| **Vì sao** một quyết định lại như vậy | `ENGINEERING-DECISIONS.md` |
| Trình tự, mốc, cổng | `ROADMAP.md` |
| Ranh giới đã cam kết với khách hàng | `PTSC-Dinh-vi-Pham-vi-GD1.md` |

> Không nạp `founder docs/` vào ngữ cảnh của coding agent. Tài liệu ở đây dài,
> là *lý do* chứ không phải *chỉ dẫn*, và tốn token vô ích ở mọi phiên.
