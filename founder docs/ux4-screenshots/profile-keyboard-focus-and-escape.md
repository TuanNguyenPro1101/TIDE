# The card opens on focus and closes on Escape, with a real keyboard

Verified by the orchestrator in the running demo stack, 1440x900, signed in as
`unit-a-demo`, 2026-08-18.

On focus:

```
aria-expanded = "true"
[role=dialog] aria-label = "Thông tin tài khoản"
text = "Thông tin tài khoản
        Tên hiển thị  Trần Thị Bình
        Đơn vị        Đơn vị A
        Mã đơn vị     UNIT_A
        Vai trò       Người duyệt đơn vị
        Đăng xuất"
buttons inside the card = ["Đăng xuất"]
```

The role reads `Người duyệt đơn vị`, not `UNIT_APPROVER` (D29), and **the logout
control is inside the card** — the avatar is no longer a one-click logout with a
panel hovering over it.

After a real `Escape` key press:

```
aria-expanded              = "false"
[role=dialog]              = absent
focus returned to avatar   = true
still signed in            = true
```

Escape closes the card and does not end the session.
