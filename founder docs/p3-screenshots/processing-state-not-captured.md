# PROCESSING state — not captured

The forced browser path was run with `SUBMIT_TIMEOUT_MS=1` against the disposable
demo stack as `unit-b-demo`. The submit was accepted through the queue and the
detail recovered to `DRAFT` with `MIN_CASH_COMMENT_REQUIRED`; the recovered
banner is captured in `recovered-draft-min-cash-banner.jpg`.

The worker completed the deterministic failure before the in-app browser could
render a stable `PROCESSING` detail. The first transient capture showed only
the lazy grid loader, and a second-tab observation plus concurrent queued
submissions saw no `PROCESSING` frame. No screenshot is being labelled as that
state.
