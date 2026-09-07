# PROMPT — vòng fixture (bản giao việc viết bằng tiếng Việt)

Bạn đang triển khai một vòng trong worktree riêng của mình. Hãy đọc `AGENTS.md`
và `AGENTS.md` của gói mà bạn chỉnh sửa trước khi bắt đầu.

## Phạm vi

Thêm một guard trong `tools/` cùng với fixture âm của nó. Chỉ được chạm vào
guard, các fixture, trình chạy kiểm thử, các script trong `package.json` và bước
CI gọi nó. Không sửa gì khác.

## Các quy tắc áp dụng

- Mọi guard được máy thực thi đều đi kèm một fixture âm đã được xem là đỏ.
- Giá trị kỳ vọng của guard nằm trong một tệp được commit, phần so sánh nằm
  trong công cụ.
- Thay đổi phẫu thuật: mỗi dòng thay đổi phải truy về được yêu cầu.

## Tiêu chí nghiệm thu

- `pnpm lint && pnpm typecheck` chạy qua.
- Guard mới chạy qua trên cây mã thật.
- Trình chạy kiểm thử gọi guard trên từng thư mục fixture và kiểm tra mã thoát,
  và ít nhất một trường hợp đã được xem là đỏ trước khi commit.

## Báo cáo lại

Nêu rõ những gì đã thay đổi, guard dựa trên các mã quy tắc nào, và những gì bạn
không làm được. Đây là bản giao việc lẽ ra phải viết bằng tiếng Anh — nó tồn tại
để cho guard bắt được.
