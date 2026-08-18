# Identity is on screen before anyone interacts

Verified by the orchestrator in the running demo stack, 1440x900, signed in as
`unit-a-demo`, 2026-08-18. Read from the live DOM, no interaction of any kind:

```
.avatar-button
  aria-label   = "Mở thông tin tài khoản của Trần Thị Bình"
  text         = "T"
  aria-haspopup= "dialog"
  aria-expanded= "false"
[role=dialog]  = absent
```

**The accessible name is the assertion, not the letter.** Unit A's user is
Trần Thị Bình, whose initial is `T` — and `T` is also the constant the avatar
falls back to when there is no name. The letter alone cannot tell a derived
initial from the fallback for this account; the name in the label can, and it
comes from `app_user.display_name` through `GET /api/me`.

The round as handed back fetched the profile on first hover, so this label
would have read the fallback until someone pointed at it. Fetching at mount is
the orchestrator's change, and this is its proof.
