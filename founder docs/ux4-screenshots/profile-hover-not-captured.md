# Hover with a real mouse: not captured by the orchestrator

Verified by the founder instead — see the session record for 2026-08-18.

The orchestrator's synthetic mouse events do not reach React in the embedded
browser pane: `hover` and `left_click` on the avatar left `aria-expanded` at
`false`, while a real `Escape` key press was received normally. Keyboard events
reach the application in that pane and mouse events do not, so the hover path is
the one step the orchestrator could not exercise itself.

Ruled out before recording this, so nobody re-investigates it as a product
defect: Keycloak reachable (`openid-configuration` -> 200),
`window.isSecureContext` true, `crypto.subtle` present, the avatar focusable and
correctly labelled.

What covers the hover path in the meantime: `apps/web/test/profile-menu.test.tsx`
opens the card with `fireEvent.mouseEnter`. That is a jsdom event, which is a
proxy for a pointer, and this file exists to say so rather than to pretend
otherwise.
