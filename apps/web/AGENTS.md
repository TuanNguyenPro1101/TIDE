# apps/web

Adds to `/AGENTS.md`. Never overrides it.

Vite + React SPA. No Next.js, no SSR — server rendering buys nothing for a
client-heavy spreadsheet and costs complexity in an on-premise deployment.

## Rules

- **No hardcoded display strings** (D29). Every visible string goes through an
  i18n key, from the first commit. A lint rule enforces this; do not disable it
  locally. Phase 1 ships Vietnamese only, and the point is that adding a second
  language later is not a rewrite.
- **The browser's numbers are never authoritative** (R5). Instant recalculation
  is a user-experience feature. The figures that count are the ones the server
  returns after its own recalculation — the UI must never present a locally
  computed number as final or approved.
- **Autosave batches dirty cells** (D17): keep them client-side, debounce
  3–5 seconds, send one payload per `submission_id`. Never a request per cell.
  There is also an explicit save button, and it flushes the same buffer.
- Talk to the engine through `@tide/calc-engine`. **Never import `@univerjs/*`
  directly** — lint will stop you.
- Vietnamese number and date formatting comes from the i18n layer, never from
  hand-rolled string manipulation. Thousands separators differ from the
  en-US default and getting this wrong in a financial form is not cosmetic.
- Configuration reaches the SPA at build time through `VITE_*` variables. No
  runtime config fetch on boot — the image must be self-contained (R3).

## Structure

- Components are presentational; data fetching and mutation live in hooks.
- Shared request and response types come from `@tide/shared`. Parse responses
  through the zod schema rather than casting — a shape change should fail loudly
  at the boundary, not silently three components later.

## Ask first

Any new top-level dependency, especially anything that ships a font, an icon
set, or a stylesheet from a CDN. The bundle must build and run with no network
access at all.
