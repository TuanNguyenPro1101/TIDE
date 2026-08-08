# packages/calc-engine

Adds to `/AGENTS.md`. Never overrides it.

**This package and `packages/grid/` are the only two allowed to import
`@univerjs/*`** (D47) — the engine through `ICalcEngine`, the grid UI through
`@tide/grid`, and never a third. ESLint enforces it and
`tools/eslint-tests/check-univer-boundary.mjs` proves the rule fires. If you
find yourself wanting the engine somewhere else, the answer is to widen
`ICalcEngine`, not to widen the import.

## What belongs here

The `ICalcEngine` interface, its Univer implementation, engine-neutral value
and address types, the platform-function contract, and the golden-fixture
format and runner.

## What does not

Business logic of any kind. No indicator rules, no roll-up, no consolidation,
no submission state. This package knows about cells and formulas; it must not
know what a cash-flow forecast is. If a change here needs a business concept
to make sense, it belongs in the API instead.

## Rules

- **No Univer type may appear in an exported signature.** `CalcSession` is
  opaque on purpose. If an engine detail leaks into the public surface, swapping
  the engine stops costing two weeks and starts costing a rewrite.
- **Server sessions never outlive a request** (D16). Load, calculate, return,
  `dispose()` in a `finally`. Do not add a cache, a pool, or a session registry
  — each of those forces sticky sessions and blocks running multiple instances.
- **Platform functions resolve before evaluation, never during** (D36). The
  engine receives a finished `PlatformDataset`. It must never query anything:
  the same workbook evaluates in the browser, which has no database.
- **Platform-function arguments must be knowable at load** (D40, as amended).
  A literal, or a reference to a **static** cell — one holding a typed literal
  or filled by binding. Never a cell containing a formula, because the resolver
  has to know what to fetch before evaluation starts.
  `PRIOR("CASH_OPENING",1)` valid · `AGG(…,"project",$A5)` with `A5` a static
  label cell **valid** · `PRIOR(A1,1)` with a formula in `A1` **rejected**.
  The template validator rejects it at design time with a message naming the
  cell, in Vietnamese. The quality of that message is part of the decision, not
  a detail — allowing static cells is what makes the row 61/62 defect
  unwritable, and that only pays off if the author understands the refusal.
- **`TODAY` reads the injected evaluation context, never the system clock**
  (D41), and **`QUARTER` is a platform function, not an Excel one** — Excel has
  no `QUARTER`. Both are in the registry for the same reason: a clock read or a
  hand-written date helper would make the server's figure differ from the one
  the user approved.
- **Reading a formula goes through the engine's lexer, never a parser of ours.**
  `platform-call-extractor.ts` calls `LexerTreeBuilder` from
  `@univerjs/engine-formula` — the same tokeniser the engine evaluates with — so
  exactly one thing in the system decides where a call starts and ends. That is
  what the ban on writing a formula parser is protecting. Anything that needs to
  *read* formulas belongs here for the same reason evaluation does.
- **Never implement a missing Excel function.** Throw `UnsupportedFunctionError`
  and let it reach the Gate 1 report. Patching one function is how a project
  ends up maintaining a formula engine.
- **A missing platform value is `#N/A`, never `0`.** A silent zero in a
  forecast is the exact failure this architecture exists to prevent.
- **Text is normalised to NFC at the engine boundary** (D49), in
  `normalizeCellValue`. Vietnamese arrives composed or decomposed depending on
  the keyboard, the paste source and the OS; without this, `LEN`, `LEFT`,
  `RIGHT` and `MID` return different answers for text that looks identical, and
  the server and the browser can disagree about a figure a user approved. The
  cost is a deliberate divergence from Excel, which counts NFD `ệ` as three
  characters — determinism between our own two runtimes is worth more than
  matching Excel on an input Excel itself rarely receives.
- `@univerjs/*` versions are pinned exactly, no caret. Upgrades are a
  deliberate quarterly exercise, never automatic — the library is pre-1.0.

## Fixtures

Expected values are Excel's own cached results, never numbers we computed.
Cells cached as errors are excluded from the corpus. Fixtures carry formulas,
coordinates and numbers only — every entity, project, customer and sheet name
is tokenised.

**Figures are kept, deliberately.** Scaling them would invalidate the expected
value, because the expected value *is* Excel's cached answer — we would have to
compute our own, and then the corpus would only prove the engine agrees with
us. A structural invariant in `test/stratum-b.test.ts` asserts every sheet
reference matches `^S\d+$`; that is the leak check, not a scan for Vietnamese
characters, which missed a real client sheet name once already.

`COMPARISON` in `src/fixture.ts` is pre-committed. Changing a tolerance after
seeing a failure is not a fix, and it is not a decision anyone takes alone.

## The OSS / Pro boundary — read from the registry, 2026-08

Settled by inspecting published packages, not documentation.

**Every `@univerjs-pro/*` package ships with no `license` field at all.** That
is the boundary: not a different licence, an absent one. `dep-check` now bans
the whole scope by prefix, with a fixture proving it fires. `licence-check` is
an allowlist and would also reject an absent licence, but only once the package
is installed; `dep-check` refuses it at the `package.json`, before anyone runs
`pnpm install`.

Everything TIDE needs is Apache-2.0 under `@univerjs/*`: `core`,
`engine-formula`, `engine-render`, `sheets`, `sheets-formula`, `sheets-ui`,
`ui`, `design`, `docs-ui`, `sheets-data-validation`,
`sheets-conditional-formatting`, `sheets-numfmt`, `sheets-filter`,
`sheets-sort`, `sheets-note`. No licence-key gate exists in `core`.

Each Pro package maps onto something we had already decided to do differently,
which is why the constraint costs nothing:

| Pro package | What we do instead |
|---|---|
| `exchange-client` (xlsx / csv) | SheetJS, from the fact store |
| `sheets-print` | LibreOffice headless |
| `sheets-pivot` | `AGG` (D42) |
| `collaboration-client`, `live-share` | pessimistic lock, no collaborative editing (D14) |
| `edit-history-viewer`, `thread-comment-datasource` | TIDE owns its audit chain (D13) |
| `sheets-chart` | not in Phase 1 |

That alignment is not luck: SheetJS, LibreOffice, `AGG`, D14 and D13 were each
decided for their own reasons and each independently removes a Pro dependency.
If a future requirement needs one of these, the answer is not to buy the
package — it is to say so out loud, because it changes the licence position of
the delivery.

## Univer behaviour you cannot read off the code

Learned the expensive way; kept here rather than in `/MEMORY.md` because this
package owns it.

- **Formatting a number can unalign a column.** The renderer reads `cell.v`, so
  display formatting means handing it a *string* — and Univer left-aligns
  strings. A money column silently lost its right edge, which is exactly how a
  reader spots an order-of-magnitude error. Only visible by opening the app.

- **Read a cell with its declared type** or `TRUE` comes back as `1`.
- A registered function returns the error **string** (`'#N/A'`), never an error
  object.
- In a browser with no UI plugin the formula controllers are never instantiated
  and calculation simply times out. Pull `TriggerCalculationController` and
  `FormulaCalculationSessionController` out of the injector by hand.
- `protobufjs` arrives through `@univerjs/protocol` for collaboration RPC. Its
  postinstall is denied in `pnpm-workspace.yaml` and nothing breaks, because
  D14 rules out collaborative editing.
- Univer logs **"column width is less than 0" at error level six times per form
  load**. Six console errors a page will drown a real one; it is noise we have
  not silenced, not a signal.

## Danger zone

This package is reviewed line by line.
