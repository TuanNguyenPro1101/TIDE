# TIDE — Agent Context

**This file is the single normative source of coding rules.** Every agent file
(`CLAUDE.md`, `.kiro/steering/project.md`) is a thin import of this one. Never
duplicate a rule into those files; change it here.

Precedence when sources conflict:
`AGENTS.md` > `founder docs/ENGINEERING-DECISIONS.md` > `founder docs/ROADMAP.md` > chat.

If a request contradicts this file — **stop and ask.** Do not decide alone.
Rule IDs (`D5`, `R6`, …) point to the rationale in `ENGINEERING-DECISIONS.md`.
Do not load `founder docs/` into context unless you need the *why*; it is long
and it is not instructions.

Written in English because five different models read it. The rationale
documents stay in Vietnamese.

## What this is

TIDE — a data-collection, business-calculation, reporting and approval platform
for an oil & gas corporation: a parent company, 18 member units, target ~5,000
users. It replaces a network of interlinked Excel reports with formula-bearing
spreadsheet forms, multi-level consolidation, approval workflow and an audit
trail. Phase 1 is monthly cash-flow forecasting with 3 pilot units.

TIDE is the system of record for **planning and forecast data** — human
judgement about the future. Actuals belong to the source systems.

## Stack — fixed, do not substitute

| Layer | Choice |
|---|---|
| Runtime | **TypeScript everywhere.** No Python, Go or Java |
| Backend | NestJS |
| Frontend | Vite + React (SPA). **No Next.js, no SSR** |
| DB | PostgreSQL, vanilla. No managed-vendor-only features |
| DB access | **Kysely** (MIT) — typed SQL builder, no ORM. Never Prisma, never TypeORM, never Sequelize (D39) |
| Migrations | **Hand-written `.sql` files** in `packages/db/migrations/`, numbered, each with an `-- up` and `-- down` section. Never generated from a schema |
| Queue | `pg-boss` (Postgres-backed). **No Redis** |
| Auth | Keycloak |
| Files | `IFileStore` → MinIO/S3 |
| Spreadsheet + formulas | **Univer OSS v0.25.0 (Apache-2.0), pinned.** Never Univer Pro |
| xlsx | **SheetJS**, generated from the fact store. Never Univer's import/export |
| PDF | LibreOffice headless (`xlsx → pdf`), invoked as a binary |
| Monorepo | pnpm workspaces. No Turborepo, no Nx |
| Logs | JSON to stdout. No SaaS agents |

Licence allowlist: **MIT / Apache-2.0 / BSD / ISC / MPL-2.0.** No GPL, AGPL,
LGPL, SSPL, BUSL. Enforced in CI.

## Layout

```
AGENTS.md                  this file — the only place rules are written
CLAUDE.md                  one-line import
.kiro/steering/            one-line import
apps/api/                  NestJS backend        → own AGENTS.md
apps/web/                  Vite + React SPA      → own AGENTS.md
packages/calc-engine/      ICalcEngine + Univer  → own AGENTS.md
packages/db/               schema + SQL migrations → own AGENTS.md
packages/shared/           types, zod schemas
tools/corpus-scan/         Excel corpus analysis (read-only, no product code)
founder docs/              rationale. Not agent context
```

A package's own `AGENTS.md` adds detail; it never overrides this file.

## Commands

```bash
pnpm install                # never `npm install` — workspace uses pnpm
docker compose up           # dev: postgres + keycloak + app
pnpm -F api test            # backend tests
pnpm -F web test            # frontend tests
pnpm lint                   # eslint + boundary rules
pnpm typecheck
pnpm licence-check          # fails on copyleft
```

Never run `npm install` at runtime, never fetch fonts or CDN assets at
runtime, never call an external API on boot. Container images are fully
self-contained (R3).

## Non-negotiable

| # | Rule |
|---|---|
| R1 | Production is on-premise Kubernetes ≥ v1.31.14 |
| R2 | Target is **x86_64**; dev machines are ARM64. Shipping images build in CI, never on a dev machine |
| R3 | Images are fully self-contained |
| R5 | **Figures entering approval must be recalculated by the server.** Never trust numbers the browser sends |
| R6 | **Approved data is immutable.** A correction is a new version, never an UPDATE |

## Data layer

Reviewed line by line. Get these wrong and the damage surfaces months later as
a migration.

- **`fact_value` is append-only** with `valid_from`/`valid_to`, partitioned by
  fiscal year. **Never UPDATE** (D4)
- **A cell value is the SUM of components** — `DERIVED` + `INPUT` +
  `ADJUSTMENT` + `ROLLUP` — not a single number. Never overwrite; an
  adjustment carries a reason and an accountable person (D5)
- **Freeze consolidated figures on approval** — snapshot as
  `source_type=ROLLUP`. A signed report never silently changes (D6)
- **Pin the source data version** (`derivation_snapshot`) at submission (D7)
- Business dimensions go through the **dimension registry** (`dimension` +
  `dimension_member`). `entity`/`period`/`indicator`/`scenario`/`currency`
  are their own tables (D1)
- The org tree is **versioned** (`hierarchy_version` + `entity_edge`). Never a
  `parent_id` column on `entity` (D2)
- `indicator.agg_method` (SUM/AVG/LAST/WEIGHTED/NONE) is **mandatory** —
  missing it makes every time roll-up silently wrong (D3)
- An indicator with a `parent_id` is **computed by the system**; templates may
  only READ it. One source of truth per number (D9)
- `cell_binding` carries `period_offset` and `entity_scope`. **Data anchors to
  an indicator, never to a cell coordinate** (D10)
- `tenant_id` on every table, enforced in **one data-access layer**. No RLS yet (D11)
- `audit_log` is hash-chained; `UPDATE`/`DELETE` are revoked from the app role (D13)
- `period` supports **DAY** grain — required in Phase 1 (D15)
- Facts store **native currency**. Conversion happens on read. **Never store a
  converted value** (D24, D25)
- **Phase 1 consolidates on the `entity` axis only.** Projects and departments
  are dimensions when needed — **never rows in `entity`** (D37)
- An unexplained legacy coefficient enters as a **visible adjustment component
  with its provenance marked unknown**, never as a constant (D38)
- `working_calendar` is a **table**, not constants in code (D30)

## Formula engine

- **Never `import ... from '@univerjs/*'` outside `packages/calc-engine/`.**
  Everything goes through the `ICalcEngine` interface. Enforced by lint
- **Workbook JSON is never the source of truth.** It is layout. Data lives in
  the fact store
- **Two kinds of custom function, do not confuse them (D36):**
  - **Platform semantic functions** — `PRIOR`, `SAMEPERIOD`, `YTD`, `PLAN`,
    `ACTUAL`, `VAR`, `VARPCT`, `ROLLUP`, `FX`, `RATE`, `AGG`. **Required.**
    They live in one registry module. Values resolve **at workbook load** from
    the fact/record store and are injected. **Never query the database inside
    the formula evaluation loop** — that breaks stateless server calc and makes
    browser evaluation impossible
  - **Engine gap-patching functions** — reimplementing an Excel function the
    engine lacks. **Forbidden.** If the gap is big enough to matter we change
    engine, we do not patch
- Server-side calc is **stateless**: `load → calc → return → discard`. Never
  cache a workbook session in RAM across requests (D16)
- `GETPIVOTDATA` is not supported and nothing may depend on it. Its replacement
  is `AGG()`

## Never do

- Store data as `(sheet, row, col, value)` — kills consolidation and breaks
  history the moment a form changes
- Trust figures posted by the browser (R5)
- Write to the DB on every keystroke — autosave batches dirty cells client-side
  with a 3–5s debounce, one write per `submission_id` (D17)
- Export synchronously inside a request handler — always via the queue (D18)
- Write a formula parser, or add formula functions to patch engine gaps
- Enable auto-update on `@univerjs/*` — pre-1.0, pinned hard
- Add Redis, Kafka, ClickHouse or Elasticsearch
- Use Supabase Auth / Storage / Realtime / Edge Functions
- Hardcode a display string — everything goes through i18n keys, from the first
  commit (D29). Phase 1 ships Vietnamese only
- Hardcode holidays or working hours (D30)
- Query Data Platform tables or views at request time — read from TIDE's own
  read-only reference tables, loaded by a scheduled job (D33)
- Call ERP or any other system directly, even if the API gateway exposes it (D32)
- Use a Data Platform code as a foreign key — it is a mapping attribute (D34)
- Create a live link to an external file, or read back data TIDE wrote out (D35)
- Hardcode the client's name anywhere
- Commit anything from `Báo cáo mẫu Ban TCKT/` or any `.xls*` file

## Ask first — do not decide alone

- The core data model, template/binding layer, consolidation, or audit trail
- Anything contradicting this file, even if the rule looks wrong to you
- A new dependency, a new top-level package, or any new service to deploy
- The `submission` state machine, or `audit_log` and its hash chain
- Anything that changes what was promised in `PTSC-Dinh-vi-Pham-vi-GD1.md`
- Anything that makes swapping the formula engine harder

## Danger zones — human review, line by line

`packages/db/` · `apps/api/src/data/` · `packages/calc-engine/` ·
consolidation and roll-up rules · freeze-on-approve (D6) · snapshot pinning
(D7) · audit hash chain (D13).

Free to move fast: repo scaffolding, CI, Helm charts, seed data, UI, styling,
i18n scaffolding, admin screens, reports and export.

## Task contract

Before you start:
1. Read this file and the `AGENTS.md` of the package you are touching.
2. Stay inside the scope you were given. Work in your own git worktree —
   one agent, one branch, one task. See `tools/agent/worktree.sh`.
3. If the task requires anything from **Ask first**, stop and say so.

Before you report done:
1. `pnpm lint && pnpm typecheck && pnpm -F <pkg> test` all pass.
2. No new dependency that was not approved.
3. No file touched outside your scope.
4. Report: what changed, which rule IDs the change relies on, and anything you
   could not do. Do not report success for work that is partly done.

## Machine-enforced

Prose does not survive five agents. These are checks, not intentions:

| Check | Enforces |
|---|---|
| eslint `no-restricted-imports` on `@univerjs/*` outside `packages/calc-engine` | ICalcEngine boundary |
| dependency allowlist in CI | no Redis/Kafka/ORM/banned licences |
| `licence-check` | R4 |
| i18n lint rule — no literal display strings in JSX | D29 |
| `REVOKE UPDATE, DELETE` on `audit_log` for the app role | D13 |
| CI builds on Linux/amd64 | R2, and case-sensitive imports |

If you find a rule here that cannot be checked mechanically but could be, say
so — that is a better contribution than the feature you were asked for.
