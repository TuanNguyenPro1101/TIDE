# packages/shared

Adds to `/AGENTS.md`. Never overrides it.

Types and zod schemas used by more than one package. This is the contract
between the API and the SPA, and it is contract-first: **the schema is defined
here and the code follows from it**, never the reverse.

## Rules

- **Zod schema first, type inferred from it** — `z.infer`, never a
  hand-written interface next to a schema that can drift from it.
- Every API request and response body has a schema here. The API validates
  incoming data against it; the SPA parses responses through it. A field that
  exists in only one of the two is a bug on its way.
- **No runtime dependencies beyond zod.** This package is imported by the
  browser bundle; anything Node-only added here breaks the web build.
- No business logic, no I/O, no database access, no engine access. Types and
  validation only.
- **Anything that lands in `fact_value.value_num` crosses this boundary as a
  decimal string, in its native currency, with its currency code** (D24, D60).
  Never a float, never a bare number whose currency is implied by context, and
  never an integer of minor units — the column carries 9 decimal places and
  `currency.minor_unit` stops at 6, so a minor-unit integer cannot say what the
  store can hold. `minor_unit` is for display and rounding, never for storage.
  The rule attaches to the **column**, not to the value type: MONEY, RATIO and
  QUANTITY all live there and all cross as strings.
- The one place a figure becomes a JS number is the **calc engine boundary**,
  and it is one-way. The engine is IEEE-754, so a `DERIVED` fact is
  double-precision by construction. An `INPUT` fact loaded directly never
  passes through it and keeps the column's precision. Do not add a second
  conversion anywhere else.

## Ask first

Adding a schema that describes a persisted structure. If it is going into the
database it belongs to the approved ERD, and the shape is agreed before it is
written.
