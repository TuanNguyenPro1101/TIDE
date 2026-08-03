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
- Money is an integer of minor units plus a currency code — never a float,
  never a bare number whose currency is implied by context (D24).

## Ask first

Adding a schema that describes a persisted structure. If it is going into the
database it belongs to the approved ERD, and the shape is agreed before it is
written.
