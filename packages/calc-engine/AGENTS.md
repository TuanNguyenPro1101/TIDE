# packages/calc-engine

Adds to `/AGENTS.md`. Never overrides it.

**This is the only package allowed to import `@univerjs/*`.** ESLint enforces
it and `tools/eslint-tests/check-univer-boundary.mjs` proves the rule fires.
If you find yourself wanting the engine somewhere else, the answer is to widen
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
- **Platform-function arguments are literals, never cell references** (D40).
  `PRIOR("CASH_OPENING",1)` is valid; `PRIOR(A1,1)` is not — the resolver has
  to know what to fetch before evaluation starts. The template validator
  rejects it at design time with a message naming the cell, in Vietnamese. The
  quality of that message is part of the decision, not a detail.
- **`TODAY` reads the injected evaluation context, never the system clock**
  (D41), and **`QUARTER` is a platform function, not an Excel one** — Excel has
  no `QUARTER`. Both are in the registry for the same reason: a clock read or a
  hand-written date helper would make the server's figure differ from the one
  the user approved.
- **Never implement a missing Excel function.** Throw `UnsupportedFunctionError`
  and let it reach the Gate 1 report. Patching one function is how a project
  ends up maintaining a formula engine.
- **A missing platform value is `#N/A`, never `0`.** A silent zero in a
  forecast is the exact failure this architecture exists to prevent.
- `@univerjs/*` versions are pinned exactly, no caret. Upgrades are a
  deliberate quarterly exercise, never automatic — the library is pre-1.0.

## Fixtures

Expected values are Excel's own cached results, never numbers we computed.
Cells cached as errors are excluded from the corpus. Fixtures carry formulas,
coordinates and numbers only — entity, project and customer names are
tokenised and figures scaled before anything is committed.

`COMPARISON` in `src/fixture.ts` is pre-committed. Changing a tolerance after
seeing a failure is not a fix, and it is not a decision anyone takes alone.

## Danger zone

This package is reviewed line by line.
