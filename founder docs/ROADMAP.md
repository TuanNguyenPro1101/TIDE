# ROADMAP — TIDE, Phase 1

**Version 0.4** · Companion to `/AGENTS.md` (the normative rules) and `ENGINEERING-DECISIONS.md` (v0.10)

Timeline is expressed in **weeks relative to project start (T+0)**, matching the milestones agreed with the client. Two pre-development weeks come first and are not part of the client timeline.

> **What changed in v0.4 (2026-09-09).** The founder moved the **pilot business process**. The
> first process to go live is now the **quarterly objective report owned by Ban ATCL**, ahead of the
> monthly cash-flow forecast, across **all 27 reporting units** rather than a parent plus three
> pilots. Design: `SPEC-MUC-TIEU-ATCL-2026-09-09.md`; measurement behind it:
> `BIEU-MAU-MUC-TIEU-ATCL-2026-09-09.md`. Three consequences, stated rather than smoothed over:
> **(a)** Principle 5 below no longer holds as written — the 12-step cash-flow scenario is not the
> definition of done for the first live process; it stays the definition of done for the cash-flow
> cluster, which is now second. **(b)** §4 of `PTSC-Dinh-vi-Pham-vi-GD1.md` describes an acceptance
> scenario the pilot will not run first, and that document is client-facing, so the founder owns its
> rewording. **(c)** Dates are **not** adjusted here. M4's content changes, its schedule cannot be
> set while `F-DATE` and `B3.5` are open, and inventing a date to make the plan look complete is the
> failure this roadmap's own principle 3 exists to prevent.
>
> **What changed in v0.3.** Ban TCKT supplied the cash-flow workbooks that were missing from the original 95-file corpus. Direct survey of them (`ENGINEERING-DECISIONS.md` §3.9) moved the engine risk: the pilot cluster uses **six functions**, none of which are `OFFSET`/`ROW`/`IFNA`, and its most important data-pulling mechanism is `GETPIVOTDATA` — a function we have committed **not** to support. Gate 1 is re-stratified accordingly, a gate is added at the end of M1, and M1/M2 are rebalanced.

---

## 0. Principles that govern this roadmap

1. **De-risk before you build.** Nothing that depends on the formula engine gets written until the engine is verified.
2. **Prove the delivery path with an empty app.** If `build → registry → helm install → reachable` works in week 1 with nothing in it, it will work in week 12 with everything in it.
3. **Gates are binary.** Each gate has a pre-committed pass condition. Do not renegotiate a threshold after seeing the result.
4. **A threshold binds to a defined population.** Re-aiming a gate at the right population is legitimate; lowering the bar is not. Every gate below names what it measures over.
5. **Each cluster has one scenario that is its definition of done.** For the **cash-flow cluster** that is the 12-step scenario in `PTSC-Kich-ban-minh-hoa-Uoc-tinh-dong-tien.md`. For the **objective-report cluster**, now first, it is §2 of `SPEC-MUC-TIEU-ATCL-2026-09-09.md`. Anything in neither is out of Phase 1. *(Amended 2026-09-09; before that this principle named only the 12-step scenario.)*
6. **Core data layer is reviewed line by line.** Everything else is reviewed at the interface level.

---

## Pre-week 1 — Engine spike and delivery skeleton

**Goal:** answer two unverified questions before any product code exists.

### Workstream A — Golden-file test corpus

Build the corpus in four strata. They are not equally important and they do not gate equally. Tooling: `tools/corpus-scan/` (reproducible, no dependencies).

| Stratum | Contents | Source |
|---|---|---|
| **A — commitment** | One case per function in scope-document Appendix A: ~45 Excel functions **and all 9 platform functions** (`PRIOR`, `SAMEPERIOD`, `YTD`, `PLAN`/`ACTUAL`, `VAR`/`VARPCT`, `ROLLUP`, `FX`, `RATE`, `AGG`) | Hand-written. Mechanical and cheap. This is what we sold |
| **B — pilot** | The real cash-flow cluster: `SUM` (269), `SUBTOTAL` (218, incl. nested `SUBTOTAL(9,…)`), `SUMIF` (71), `ROUND` (7), `MAX` (7); bare cross-sheet single-cell refs (368); 4 parallel currency columns | `Ke hoach dong tien thang.xlsx`, `1. Ke hoach can doi dong tien USD 2025.xlsx`, `Mẫu Cân đối dòng tiền.xlsx` |
| **B2 — `AGG`** | The 23 real `GETPIVOTDATA` calls, reproduced through `AGG()` against dimensional data | Same files. **The highest Gate 1 risk** |
| **C — repo-wide** | `OFFSET`+`ROW` idiom and the D26 translator, `IFNA`, `MAXIFS`, `AGGREGATE`, `NUMBERVALUE`, `HYPERLINK`, at real frequency | The 95-file corpus |

**Stratum C is measured and reported, not gated.** Its volume comes from DTTC and KTTH, which §2.3 of the scope document places out of scope at every phase. It decides Phase 2–3 conversion viability and it feeds D27 quoting — it does not decide whether Phase 1 starts.

Two categories are **already eliminated** by the survey and need no spike time: the pilot cluster has **0 array formulas** and **0 defined names referenced in formulas**.

For each case capture the formula string, input cells and values, the **cached result stored in the file** (that's the expected answer), and provenance. Emit as a JSON fixture plus a suite that runs against `ICalcEngine` — engine-agnostic from day one.

**Comparison tolerance, fixed now so nobody invents it later:** relative `1e-9` against the cached value; currency cells compared after rounding per `indicator`; Node ↔ browser **bit-identical**. Cells cached as `#REF!` or `#DIV/0!` are **excluded** — they are broken at source and prove nothing about the engine. (The pilot file is 8.3% broken, the USD file 32.2%.)

Fixtures contain formulas, coordinates and numbers only. No client business content, no identifiable entity, project or customer names, no real figures. Anonymise on extraction — the `CHW2204` case ships as `PROJ_A` with scaled numbers.

### Workstream B — Univer OSS spike

Reference: **Univer v0.25.0**, Apache-2.0, Node ≥ 18.17 headless. **OSS packages only** — do not use or design around any Pro feature.

Implement `UniverCalcEngine implements ICalcEngine`, run the suite, answer with evidence:

**The questions that decide Phase 1:**

- **Custom function registration (D36).** Does the OSS build allow registering functions at all? Do registered functions participate correctly in the **dependency graph** — does a `SUM()` over a cell containing `=PRIOR(…)` recalculate when the prior value changes? Are browser and Node results identical?
- **`AGG` semantics.** Can the 23 `GETPIVOTDATA` calls be reproduced through `AGG()` over dimensional data, including the `Ngân hàng × Dự án × Thời gian` filter shape?
- **Resolution model.** Platform functions must resolve from the fact/record store **at load**, never inside the evaluation loop — that would violate D16 and make browser evaluation impossible. Prove the injection path.
- **Cold load with N platform-function resolutions.** Each is a query. This is the unmeasured part of the p95 < 2s submit budget.
- Stratum B pass rate; per-cell locking driven by config (`input_mode`, D8); data validation; cell comments (step 8 return-with-comment)
- Cross-sheet references; Vietnamese locale separators and number formats; `Intl.Segmenter` polyfill needed?
- **Cold-load + full recalc on Node (no cached session)** at **~1,500 formula cells / 3,850 valued cells — the real pilot workbook size** — and at 20,000 as a Phase 3 headroom reading
- Browser recalc, 20,000 formula cells — target < 300ms (unchanged Phase 3 budget)
- Runs on linux/amd64
- **Exact OSS/Pro boundary, determined by reading source** — not marketing pages

Gap-fill spikes:
- **SheetJS**: generate `.xlsx` from sample dimensional data, open in real Excel, Vietnamese number formats survive (D19)
- ~~LibreOffice headless~~ — **replaced by `pdf-lib`, drawn directly (D58)**. Round 25 measured the converter at 207.2 MB with 450 Trivy findings against 96.5 MB direct, and found the reason it was chosen had gone: there is no workbook layout to inherit. The PDF is generated and proven through the ingress on every push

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

### GATE 1 — end of pre-week 1 *(đã qua — kết quả ngay dưới bảng)*

| Condition | Pass |
|---|---|
| **Stratum A** — Appendix A commitment | **100%** supported, or a written and prototyped translation path |
| **Stratum B** — pilot cash-flow cluster | **100%** |
| **Stratum B2** — `GETPIVOTDATA` → `AGG()` | **100%** |
| **Custom function registration (D36)** | Works, participates in the dependency graph, browser ≡ Node |
| Stratum C — repo-wide heavy hitters | **Measured and reported.** Does not gate Phase 1 |
| Node/browser result parity | bit-identical |
| Delivery test end to end | passes with empty app **on a representative cluster**. The PTSC path — GitLab → Harbor → their cluster → their Keycloak realm — is **not** proven by this gate and stays open until the T+4 target below |

**Abort thresholds** (pre-committed, not renegotiable):
- Stratum A, B or B2 short of 100% with no prototyped translation path → stop, report, reconsider the engine
- Custom function registration unavailable or not dependency-graph-aware → stop, report. Appendix A is undeliverable without it
- **Never** patch a gap by writing custom Excel functions. Platform semantic functions are required and are a different thing — D36

If cold-load + recalc **at pilot workbook size** exceeds 2–3s, D28 (synchronous submit) must be revisited **before** any UI work begins. The 20,000-cell reading is a Phase 2–3 planning input and does not trigger the revisit on its own.

### ✅ GATE 1 — ĐÃ QUA, 05/08/2026

Bằng chứng: CI run `30973519451`, job *Gate 1 fixture and browser parity*, chạy
**native trên `ubuntu-24.04` x86_64**. Không có run nào trên máy lập trình được
tính là bằng chứng đóng cổng.

| Điều kiện | Kết quả |
|---|---|
| Stratum A — cam kết Phụ lục A | **54/54.** mismatch=0 |
| Stratum B — cụm dòng tiền thí điểm | **46/46.** mismatch=0 |
| Stratum B2 — `GETPIVOTDATA` → `AGG()` | **10/14 — đạt có điều kiện.** 4 ca còn lại là `AGGAVG/AGGCOUNT/AGGMAX/AGGMIN`, tức **hàm nền tảng của chính TIDE chưa viết**, không phải khoảng trống của engine. Đường dịch đã prototype và chạy được cho ngữ nghĩa tổng. Đây là việc phải làm, không phải rủi ro engine |
| Đăng ký hàm tuỳ biến (D36) | **Đạt.** Tham gia đồ thị phụ thuộc, và browser ≡ Node được chứng minh dưới đây |
| Stratum C — heavy hitter toàn repo | **CHƯA ĐO.** Không có fixture nào. Điều kiện cổng ghi *"Measured and reported"*, nên đây là **nợ có tên**, không phải dòng xanh. Runner giờ in `NO FIXTURES — not measured` thay vì `pass=0 mismatch=0`, vì con số 0 trông giống sạch |
| Node ≡ browser, bit-identical | **Đạt.** 114 ca so sánh **chuỗi hoá chính xác, không dung sai**, Node vs Chromium thật. Dung sai `1e-9` chỉ dùng để so với Excel, không dùng để so ta với chính ta |
| linux/amd64 ≡ ARM64 (R2) | **Đạt.** Cùng fingerprint `156a64e1…` |
| Locale không ảnh hưởng kết quả | **Đạt.** Output giống byte-for-byte dưới `C`/`UTC` và `vi_VN.UTF-8`/`Asia/Ho_Chi_Minh`; khi review thêm `Pacific/Kiritimati` vs `Pacific/Midway` — vẫn giống |
| Delivery test end to end | **Đạt** từ trước, job *Kubernetes delivery path* vẫn xanh. Đường PTSC (GitLab → Harbor → cluster của họ → realm Keycloak của họ) **vẫn mở**, theo đúng điều kiện đã ghi |

**Không ngưỡng nào bị hạ.** Điều kiện B2 và C được ghi đúng như thực tế thay vì
làm tròn thành 100%.

Quyết định mới: **D49** — chuẩn hoá **NFC ở biên engine**. Tiếng Việt vào hệ
thống ở dạng tổ hợp hoặc phân rã tuỳ bàn phím và nguồn dán; không có D49 thì
`LEN/LEFT/RIGHT/MID` trả lời khác nhau cho hai chuỗi trông y hệt, và server có
thể bất đồng với browser về một con số người dùng đã duyệt. Giá phải trả là cố
ý lệch Excel (Excel đếm `ệ` dạng NFD là 3 ký tự) — đổi lại hai runtime của ta
luôn nói cùng một câu.

Về hiệu năng: 221 ms cold-load + recalc ở cỡ workbook thí điểm, đo trên máy
dev M4. Xa ngưỡng 2–3 s của D28, nên D28 **không phải xem lại**. Con số dùng
để quyết định thật vẫn phải đến từ hạ tầng giống production.

> **Đính chính 23/08/2026 — câu "D28 không phải xem lại" ở trên đã hết đúng.**
> 221 ms là thời gian của **engine tính toán**, đo cô lập. Nó không bao gồm
> `resolveBindings`, tức bước đọc fact từ kho ra trước khi engine có gì để
> tính — và đó mới là chỗ chi phí nằm. Đo lại ngày 22/08 (F25) ở shape 19 đơn
> vị: `GET /submissions/:id` **6.309 ms**, submit **7.089 ms**, so với §5b
> p95 < 2 s và trần cứng < 3 s.
>
> **Ngưỡng ở dòng 100 đã chạm, nên D28 phải được xem lại.** Đoạn trên giữ
> nguyên vì nó ghi đúng những gì đo được ngày 05/08; cái sai không phải con số
> mà là kết luận rút ra từ một phép đo hẹp hơn điều nó được dùng để khẳng định.
> Xem F25 và F27 trong `UX-FINDINGS.md`.

---

## Pre-week 2 — Data model and conventions lock

**Gate 1 must have passed.**

1. **Draw the full 5-layer ERD** — the model has changed several times during design and only stabilises once engine constraints are known
2. **Design review with me before implementation.** This is the single most expensive thing to get wrong: a mistake here doesn't surface until there's real data from 18 units, and then it's a migration. Two specific items to settle at this review:
   - **Open dimensional coordinate on `fact_value`** (D37). Phase 1 consolidates on `entity` only, but adding `project` in Phase 2 must be inserting `dimension_member` rows, not migrating the fact table. Decide the shape deliberately — open coordinate vs. fixed FK columns with `dim_extra` bolted on — rather than by accident
   - **`period` grain DAY is Phase 1** (D15, revised). The opening cash balance comes from a per-day upstream file
3. Update `ENGINEERING-DECISIONS.md` and `/AGENTS.md` with everything learned in pre-week 1
4. Define the API contract (schema + types generated from a single source)
5. **Seed/demo data script** — one command, reproducible (D31). Includes the D38 unverified-coefficient row so the `*0.6` shows up on screen at the first demo

### ✅ GATE 2 — ĐÃ QUA, 04/08/2026

| Điều kiện | Kết quả |
|---|---|
| ERD được duyệt | **Đạt.** `packages/db/ERD.md`, 37 bảng, duyệt kèm ba quyết định mới **D43** (toạ độ chiều nội suy hoá), **D44** (fact grain `DAY`), **D45** (`fact_value` chỉ INSERT). Máy trạng thái duyệt sau đó thành **D46** |
| `/AGENTS.md` khớp thực tế | **Đạt.** Sửa luật số 1 theo D45; bảng *Machine-enforced* bỏ 3 dòng *(pending)* và thêm 4 mục có thật; sửa hai luật đã lệch thực tế ở `packages/calc-engine/AGENTS.md` (D40 đã nới, fixture cố ý giữ số) |
| Seed dựng lại từ database trắng | **Đạt.** `pnpm -F @tide/db seed`, id cố định nên hai lần chạy diff được. Đã chạy thật end-to-end, không chỉ đọc báo cáo |

**Vượt mức đặt ra:** schema được kiểm chứng bằng **29 test trên PostgreSQL thật**, không phải bằng đọc SQL. Hai luật rời khỏi văn xuôi và vào cơ chế: `REVOKE UPDATE, DELETE` trên `fact_value` và `audit_log`, kiểm bằng `SET ROLE` — và **đã xem chúng đỏ** khi gỡ lệnh `REVOKE` ra. Chuỗi băm `audit_log` do trigger tính, có test cố tình gửi hash giả.

**Phát sinh, đã xử lý:** `-- down` của mọi migration trước đó **chưa từng được chạy** — đã thêm `rollbackMigrations`, giờ CI rollback cả 9 rồi apply lại. `@univerjs-pro/*` khai báo **không có giấy phép**, mà `licence-check` chỉ bắt copyleft có tên — `dep-check` nay chặn theo tiền tố scope.

**Nợ mang sang:** seed chưa ghi dòng `audit_log` nào (demo có dấu vết kiểm toán trống) — **đã trả**: seed ghi dòng `audit_log` từ `seed.ts:767`, và từ 2026-09-06 chuỗi có công cụ kiểm (`pnpm -F @tide/db verify-audit-chain`) · **O26** — TCT có được ép hồ sơ đã duyệt làm lại v2 không.

---

## T+0 → T+4 — M1: Foundation

**Client-visible milestone: internal demo of forms, formulas and permissions.**

| Workstream | Content |
|---|---|
| Data layer | Dimensions, hierarchy versioning, fact store, record store **schema**, audit log. ⚠️ **Line-by-line review** |
| Template + binding | Form definition, `cell_binding` with `period_offset` and `entity_scope` (D10), `input_mode` per cell (D8) |
| Engine integration | `ICalcEngine` wired to the grid; platform function registry (D36); server-side recalc through the job code path (D28 hedge #2) |
| Data entry | Grid UI, batched autosave (D17), validation rules |
| Currency | **Storage model only**: native currency on the fact, never a converted value (D24). 29 of 36 pilot sheets are multi-currency, so this cannot wait |
| Opening balances | Controlled load of the first period's opening figures — facts that did not come from a submission, with provenance, an approver and an audit entry |
| Auth | Keycloak client, roles, entity-scoped permissions. **Assume local Keycloak**; the shared PTSC realm is an M2/M3 integration task (O14 cannot resolve before T+3) |
| i18n | All strings externalised |

**Done when:** the vertical slice below passes.

### 🚧 GATE 2.5 — end of M1

One template, one unit, one period, binary:

> Data entered → submitted → **server recalc matches the browser** → approved → `fact_value` rows written at the right dimensional coordinates → and a **second period reads the first period's approved closing balance as its opening balance** through `cell_binding` with `period_offset`.

That loop exercises L1/L2/L3/L4, D5, D10, R5 and R6, and it is step 3 of the acceptance scenario. Without it, M1 can be declared done with the fact store present but unused, and the binding model's first contact with roll-up happens at T+8 with no time to react.

---

## T+4 → T+8 — M2: Workflow and consolidation

**Client-visible milestone: demo with the owning department (Ban TCKT).**

| Workstream | Content |
|---|---|
| Issuance | Publish a template for a period to target units, with deadline and SLA |
| Workflow | Multi-level approval, return-with-comment, submission versioning |
| SLA | `working_calendar` (D30), reminders, overdue alerts, progress dashboard |
| Submit | Synchronous flow with all 5 hedges (D28) |
| Consolidation | Roll-up over the org tree **on the entity axis only** (D37), freeze consolidated figures on approval (D6), source snapshot pinning (D7) |
| Record store | Contract/receivable list read-only from source + forecast attributes; `AGG()` derivation rules into indicators |
| Reference ingest | The one live upstream dependency as a named reference input — pivot `Dự kiến Chi tại từng Bank`, measure `Số tiền`, dimensions `Ngân hàng × Dự án × Thời gian dự kiến thực hiện`. File-based load (scope §2.4 option 2) |

**Cut from M2, deliberately:**
- **Delegation (uỷ quyền)** — appears nowhere in the 12 steps. §4.4 of the scope document puts it in a later phase
- **FX scenarios, `FX()` and `RATE()`** — deferred to M3 or Phase 2, blocked on O19. The *storage* model ships in M1; what defers is the modelling layer the client currently does by hand on a separate sheet. **This touches an Appendix A commitment — confirm with the client, do not absorb silently**

**Done when:** steps 1–11 of the 12-step scenario run end to end on staging with sample data.

### 🚧 Acceptance rehearsal — end of M2

Ban TCKT's designated core user builds form B1 **in the product, with us watching**, and we log every occasion we had to touch code to make it work.

That log is the leading indicator for two of the four M5 pass conditions ("zero forms required custom code", "the owning department designed a form unaided") and for the failure condition "a form takes longer on the platform than in Excel". Rehearsing at T+8 gives six weeks to react; discovering it at T+22 gives none.

---

## T+8 → T+12 — M3: Compliance and exchange

**Client-visible milestone: ready for live pilot.**

| Workstream | Content |
|---|---|
| Digital signature | Integration with PTSC's signing system (VNPT or MobiFone) — **blocked on O12**, now narrowed: how their API takes bytes to sign. The signature goes on `derivation_snapshot` + the approved facts, not on a rendered PDF, so **export no longer waits on it** |
| Audit trail | Hash-chained log, `REVOKE UPDATE/DELETE`, cell-level history UI (D13) |
| Export | **done.** xlsx via SheetJS and PDF via `pdf-lib`, both from the fact store at the submission's own snapshot watermark, both async through pg-boss into MinIO, both proven through the ingress by the delivery test (D18, D19, D58) |
| Import | Round-trip: edited xlsx mapped back through `cell_binding` |
| Write-back | Push approved figures to the Data Platform — **blocked on O4** (likely via WSO2 API Manager). One-way only: never read back what TIDE wrote (D35) |
| Reference sync | Scheduled job loading DP data into TIDE's own read-only reference tables (D33). Never query DP inside a request |
| Backup | **Implement WAL archiving + PITR** (pgBackRest) for our database, per the policy negotiated in week 1 (D22, O16) |
| Production deploy | Onto PTSC's cluster |
| Performance | Measure against the budget on **a named production-like environment** — the PTSC dev/test cluster if O17 grants one, otherwise the x86 VPS. Not Railway, and **not on the dev machine** |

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

### Escalated to week 1 — long lead times through processes we don't control

These were previously logged as M3 blockers. At a state-owned enterprise the lead time is measured in weeks, and two of them can impose requirements retroactively on architecture.

| ID | Question | Why now |
|---|---|---|
| **O3b** | Information-security classification level (1–5) | A legal classification regime. At level 3+ there is a mandatory dossier, possibly penetration testing, and requirements that land on architecture (SIEM logging, crypto, account policy) |
| **O13** | Namespace in the existing cluster, or separate infrastructure? | Decides the whole deployment and operating model |
| **O15** | Harbor push rights and image approval process | Still open, but **less urgent since D58**: the converter image that was the plausible rejection is gone. What ships now is the API and web images |
| **O16** | PITR backup policy for our database | A negotiation, not a task. Start it now, implement in M3 |
| **O17** | Separate dev/test environments on the cluster? | Decides where the Gate 3 performance numbers get measured |

**Target: empty app running on PTSC infrastructure by ~T+4**, decoupled from product readiness. It proves nothing except that the pipe works, which is the point.

### People-side prerequisites — these are what actually kill pilots

From scope document §5. Tracked here because the original dependency table was purely technical.

| # | Condition | Due | Consequence if late |
|---|---|---|---|
| 1 | **Ban chủ quản nghiệp vụ** — single business owner | T+0 | Scope becomes uncontrollable |
| 11 | **Data steward** — sole approver of new indicators | T+2 | Indicator catalogue sprawls, consolidation degrades — the exact failure we are replacing |
| 12 | **3–5 core business users** with allocated time | T+2 | No one to run the M2 acceptance rehearsal |
| 2 | 3 pilot units and a contact at each | T+1 | |
| 3 | **Cash-flow Excel files** | T+1 | ✅ received 08/2026 — this unblocked corpus stratum B |

### Remaining technical dependencies

| ID | Question | Blocks |
|---|---|---|
| O4 | Data Platform interface — read and write-back, likely via WSO2 | M3 write-back |
| O12 | PDF standard required by PTSC's signing system (PAdES?) | M3 signature |
| O14 | Keycloak client and role mapping in the existing realm | M2/M3 auth integration (M1 runs on local Keycloak) |
| O19 | Standard currency list and FX rate source | FX scenarios, deferred out of M2 |
| O21 | Does WSO2 expose APIs of systems other than the Data Platform? If so, agree explicitly that TIDE won't call them | Protects D32 |
| O22 | Does DP re-expose data that TIDE wrote back (via aggregate views)? If so, the sync job must filter it | D35 |
| O20 | File dependency tree for the cash-flow cluster | Conversion quoting. **No longer blocks the spike** — the cluster has one live dependency and its contract was reconstructed from the formulas |
| O23 | What is the `*0.6` in the three consolidation formulas? | Nothing — D38 lets us proceed by making it visible |
| O24 | Is `Dự án O&MM LĐV` (row 62) taking `CHW2204`'s figure? | Nothing technical. Potentially the strongest business evidence in the survey |
| O25 | The `20251024.xls` daily cash-balance file, to check the reconstructed contract | Nothing — we can proceed without it |

**Fallbacks if a dependency is late:** file-based ingest instead of live integration; local Keycloak instead of the shared realm; deferred write-back demonstrated as an export. None of these should stop the pilot — but each one weakens the demonstration, so flag the trade-off rather than absorbing it silently.

---

## What is explicitly not in Phase 1

Charts · pivot UI · dataset builder UI · collaborative editing · native mobile app · direct ERP integration · statutory financial statements · elimination entries · BI dashboards · a fourth pilot unit · a second business process · workflow delegation · FX scenarios and the `FX()`/`RATE()` functions · **the parent company's internal project and department decomposition (`1.CQ TCT`)** · `GETPIVOTDATA` in any form.

If any of these appear in a request, they go to the change register — see `PTSC-Dinh-vi-Pham-vi-GD1.md` §6.
