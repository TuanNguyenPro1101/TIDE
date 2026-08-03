# ROADMAP — TIDE, Phase 1

**Version 0.2** · Companion to `CONVENTIONS.md` and `ENGINEERING-DECISIONS.md` (v0.9)

Timeline is expressed in **weeks relative to project start (T+0)**, matching the milestones agreed with the client. Two pre-development weeks come first and are not part of the client timeline.

---

## 0. Principles that govern this roadmap

1. **De-risk before you build.** Nothing that depends on the formula engine gets written until the engine is verified.
2. **Prove the delivery path with an empty app.** If `build → registry → helm install → reachable` works in week 1 with nothing in it, it will work in week 12 with everything in it.
3. **Gates are binary.** Each gate has a pre-committed pass condition. Do not renegotiate a threshold after seeing the result.
4. **The 12-step scenario is the definition of done.** Anything not in it is out of Phase 1. See `PTSC-Kich-ban-minh-hoa-Uoc-tinh-dong-tien.md`.
5. **Core data layer is reviewed line by line.** Everything else is reviewed at the interface level.

---

## Pre-week 1 — Engine spike and delivery skeleton

**Goal:** answer two unverified questions before any product code exists.

### Workstream A — Golden-file test corpus

Extract from the 95 real TCKT files a reusable suite of **30–40 formula cases**, weighted by actual usage. Prior analysis: ~171,795 formulas, ~38 distinct functions, 77,734 cross-sheet references, 20,426 external-workbook links.

Coverage priority:

| Priority | Functions | Real usage |
|---|---|---|
| 1 | `OFFSET` + `ROW` — recurring idiom `OFFSET($X$n,ROW()-n,0)` meaning "column X, same row" | ~42,833 |
| 2 | `SUBTOTAL`, incl. `SUBTOTAL(9,…)` | ~13,349 |
| 3 | `IFNA` | ~11,136 |
| 4 | `IF`, `VLOOKUP`, `SUM`, `AND`, `IFERROR` | high-frequency core |
| 5 | `SUMIF`/`SUMIFS`, `INDEX`/`MATCH`, `COUNTA`, `ROUND`, `LEFT` | 1,100–3,600 each |
| 6 | `MAXIFS`, `AGGREGATE` (`_xlfn.AGGREGATE`), `NUMBERVALUE`, `HYPERLINK` | low but present |

Plus: ≥5 cases with cross-sheet references, ≥3 cases from the cash-flow cluster.

For each case capture the formula string, input cells and values, the **cached result stored in the file** (that's the expected answer), and provenance. Emit as a JSON fixture plus a suite that runs against `ICalcEngine` — engine-agnostic from day one.

Fixtures contain formulas, coordinates and numbers only. No client business content, no identifiable entity names or figures.

### Workstream B — Univer OSS spike

Reference: **Univer v0.25.0**, Apache-2.0, Node ≥ 18.17 headless. **OSS packages only** — do not use or design around any Pro feature.

Implement `UniverCalcEngine implements ICalcEngine`, run the suite, answer with evidence:

- Golden-file pass rate
- `OFFSET`+`ROW`: supported? If not, is the fixed idiom mechanically translatable? Prototype the translator (D26)
- `SUBTOTAL(9,…)` semantics with nested subtotals
- `IFNA`, `MAXIFS`, `AGGREGATE`, `NUMBERVALUE`, `HYPERLINK`
- Cross-sheet references
- Full list of functions from the corpus that are missing
- Browser recalc, 20,000 formula cells — target < 300ms
- **Cold-load + full recalc on Node (no cached session), 5,000 and 20,000 cells** — this decides whether D28 synchronous submit holds
- Node vs browser results: bit-identical?
- Cell-change event interception for the binding layer
- Vietnamese locale: separators, number formats; `Intl.Segmenter` polyfill needed?
- Runs on linux/amd64
- **Exact OSS/Pro boundary, determined by reading source** — not marketing pages

Gap-fill spikes:
- **SheetJS**: generate `.xlsx` from sample dimensional data, open in real Excel, Vietnamese number formats survive (D19)
- **LibreOffice headless**: `xlsx → pdf` in a container with **no network**, layout correct, report final image size (D20)

### Workstream C — Delivery skeleton

An empty app that proves delivery works end to end.

- Monorepo: NestJS + Vite/React, TypeScript throughout
- `docker compose` dev loop (Postgres + Keycloak + app), matching production shape
- **Helm chart** — the actual delivery artifact for PTSC's Kubernetes
- Local k8s via k3d or kind
- GitHub Actions: build **linux/amd64 natively on x86 runners** (not QEMU), test, push to registry
- License gate failing on copyleft
- Health endpoint, graceful shutdown, env-var config only
- i18n scaffolding from the first commit, Vietnamese only (D29)

### 🚧 GATE 1 — end of pre-week 1

| Condition | Pass |
|---|---|
| Golden-file pass rate | ≥ 28/30 |
| Priority 1–3 functions | supported, or a viable translation path prototyped |
| Node/browser result parity | bit-identical |
| Delivery test end to end | passes with empty app |

**Abort thresholds** (pre-committed, not renegotiable):
- Pass rate < 25/30 → stop, report, reconsider the engine
- Any priority 1–3 function missing with no translation path → stop, report
- **Never** patch a gap by writing custom formula functions

If cold-load + recalc exceeds 2–3s, D28 (synchronous submit) must be revisited **before** any UI work begins.

---

## Pre-week 2 — Data model and conventions lock

**Gate 1 must have passed.**

1. **Draw the full 5-layer ERD** — the model has changed several times during design and only stabilises once engine constraints are known
2. **Design review with me before implementation.** This is the single most expensive thing to get wrong: a mistake here doesn't surface until there's real data from 18 units, and then it's a migration
3. Update `ENGINEERING-DECISIONS.md` and `CONVENTIONS.md` with everything learned in pre-week 1
4. Define the API contract (schema + types generated from a single source)
5. **Seed/demo data script** — one command, reproducible (D31)

### 🚧 GATE 2

- ERD reviewed and approved by me
- `CONVENTIONS.md` updated and consistent with reality
- Seed data reproducible from a clean database

---

## T+0 → T+4 — M1: Foundation

**Client-visible milestone: internal demo of forms, formulas and permissions.**

| Workstream | Content |
|---|---|
| Data layer | Dimensions, hierarchy versioning, fact store, record store, audit log. ⚠️ **Line-by-line review** |
| Template + binding | Form definition, `cell_binding` with `period_offset` and `entity_scope` (D10), `input_mode` per cell (D8) |
| Engine integration | `ICalcEngine` wired to the grid; server-side recalc through the job code path (D28 hedge #2) |
| Data entry | Grid UI, batched autosave (D17), validation rules |
| Auth | Keycloak client, roles, entity-scoped permissions |
| i18n | All strings externalised |

**Done when:** a form designed in the UI can be filled in, formulas recalculate instantly in the browser, and the server recalculates to the same numbers on save.

---

## T+4 → T+8 — M2: Workflow and consolidation

**Client-visible milestone: demo with the owning department (Ban TCKT).**

| Workstream | Content |
|---|---|
| Issuance | Publish a template for a period to target units, with deadline and SLA |
| Workflow | Multi-level approval, return-with-comment, submission versioning, delegation |
| SLA | `working_calendar` (D30), reminders, overdue alerts, progress dashboard |
| Submit | Synchronous flow with all 5 hedges (D28) |
| Consolidation | Roll-up over the org tree, freeze consolidated figures on approval (D6), source snapshot pinning (D7) |
| Record store | Contract/receivable list read-only from source + forecast attributes; derivation rules into indicators |
| Currency | Multi-currency facts, FX scenarios (D24, D25) |

**Done when:** steps 1–11 of the 12-step scenario run end to end on staging with sample data.

---

## T+8 → T+12 — M3: Compliance and exchange

**Client-visible milestone: ready for live pilot.**

| Workstream | Content |
|---|---|
| Digital signature | Integration with PTSC's signing system — **blocked on O12** (which PDF standard) |
| Audit trail | Hash-chained log, `REVOKE UPDATE/DELETE`, cell-level history UI (D13) |
| Export | xlsx via SheetJS from the fact store, PDF via LibreOffice, both async via queue (D18, D19, D20) |
| Import | Round-trip: edited xlsx mapped back through `cell_binding` |
| Write-back | Push approved figures to the Data Platform — **blocked on O4** (likely via WSO2 API Manager). One-way only: never read back what TIDE wrote (D35) |
| Reference sync | Scheduled job loading DP data into TIDE's own read-only reference tables (D33). Never query DP inside a request |
| Production deploy | Onto PTSC's cluster; PITR backup for our database negotiated (D22, O16) |
| Performance | Measure against the budget on production-like infrastructure, **not on the dev machine** |

### 🚧 GATE 3 — before live pilot

- All 12 steps pass on the production environment
- Performance budget met, including p95 submit < 2s (D28 revisit trigger)
- Audit trail demonstrably immutable
- Backup and restore rehearsed at least once

---

## T+13 → T+20 — M4: Live pilot

Two consecutive real reporting periods, 3 units. **Development slows deliberately** — support and stability take priority.

- Support rota; production support obligations start here, not after Phase 1
- Log defects; only fix what blocks the period close
- Change requests go to the register, not straight into the code
- Collect the Phase 1 evaluation outputs: forecast-vs-actual comparison, cycle time from issuance to consolidation, return rate, on-time submission rate, number of forms the client configured unaided

---

## T+22 — M5: Phase 1 evaluation

**Pass** — all four required:
1. All 12 steps completed on production
2. Two real periods with 3 units
3. **Zero forms required custom code**
4. The owning department designed at least one new form without our help

**Fail** — any of:
1. Pilot units still run Excel in parallel for the same process after two periods
2. Two or more forms required custom development
3. A form takes longer to complete on the platform than in Excel

---

## Blocking dependencies on the client

These don't block pre-weeks 1–2, but they block specific milestones. Track them; escalate early.

| ID | Question | Blocks |
|---|---|---|
| O3b | Information-security classification level (1–5) | Production deploy, M3 |
| O4 | Data Platform interface — read and write-back, likely via WSO2 | M3 write-back |
| O12 | PDF standard required by PTSC's signing system (PAdES?) | M3 signature |
| O13 | Namespace in the existing cluster, or separate infrastructure? | M3 deploy |
| O14 | Keycloak client and role mapping in the existing realm | M1 auth |
| O15 | Harbor push rights and image approval process | Delivery path |
| O16 | PITR backup policy for our database | Gate 3 |
| O17 | Separate dev/test environments on the cluster? | M1 |
| O19 | Standard currency list and FX rate source | M2 currency |
| O21 | Does WSO2 expose APIs of systems other than the Data Platform? If so, agree explicitly that TIDE won't call them | Protects D32 |
| O22 | Does DP re-expose data that TIDE wrote back (via aggregate views)? If so, the sync job must filter it | D35 |
| O20 | File dependency tree for the cash-flow cluster | Conversion quoting |

**Fallbacks if a dependency is late:** file-based ingest instead of live integration; local Keycloak instead of the shared realm; deferred write-back demonstrated as an export. None of these should stop the pilot — but each one weakens the demonstration, so flag the trade-off rather than absorbing it silently.

---

## What is explicitly not in Phase 1

Charts · pivot UI · dataset builder UI · collaborative editing · native mobile app · direct ERP integration · statutory financial statements · elimination entries · BI dashboards · a fourth pilot unit · a second business process.

If any of these appear in a request, they go to the change register — see `PTSC-Dinh-vi-Pham-vi-GD1.md` §6.
