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
- Configuration reaches the SPA **at runtime, from its own origin** — the web
  container writes a small JSON from its environment and the SPA reads it before
  it boots (D54). One image runs in every environment, so the artifact we test is
  the artifact we ship (R1).
- R3 still holds and is **not** relaxed by that: no package install at runtime,
  no font or CDN fetch, **no call that leaves the pod on boot**. Same-origin
  configuration written by the container is self-contained. This rule used to say
  "no runtime config fetch", which read R3 wider than R3 is written.

## Vietnamese domain vocabulary

The words on screen are product decisions, not translation choices. Round 6
shipped a shell dressed in document-approval language and it read as a
different product — so the nouns are fixed here.

| Concept | Use | Never |
|---|---|---|
| `submission` | **hồ sơ** | *tờ trình* — a formal proposal letter in Vietnamese administrative practice. A TIDE submission is a periodic data form for a unit and a period, not a letter asking for a decision |
| the figures in it | **chỉ tiêu · số liệu** | *giá trị đề nghị*, *thành tiền* — procurement language. A cash-flow forecast proposes nothing and buys nothing |
| `entity` | **đơn vị** | |
| `period` | **kỳ** | |
| a returned submission | **hồ sơ bị trả lại** | |

Nothing outside the ERD may appear as a screen surface. Round 6 invented an
attachments tab; there is no attachment anywhere in the data model, and a demo
that shows one promises a feature Phase 1 does not have.

**Confirm with the client (O27).** "Hồ sơ" is our decision and a good default;
the department's own word wins if it differs. Because every string is an i18n
key (D29), changing it is a locale-file edit, not a refactor — which is the
whole reason D29 exists.

## Structure

- Components are presentational; data fetching and mutation live in hooks.
- Shared request and response types come from `@tide/shared`. Parse responses
  through the zod schema rather than casting — a shape change should fail loudly
  at the boundary, not silently three components later.

## Action hierarchy

- A card has at most one visual primary, and it is the expected next workflow
  step.
- A destructive action is never the visual primary. Keep it quiet, separate it
  from the forward path, and confirm before acting.
- An action must look like a control. Export actions live in their own separated
  group rather than reading like captions beside workflow controls.

## Ask first

Any new top-level dependency, especially anything that ships a font, an icon
set, or a stylesheet from a CDN. The bundle must build and run with no network
access at all.
