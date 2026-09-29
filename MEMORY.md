# MEMORY — working state and lessons

**Not a rulebook.** Rules live in `/AGENTS.md`, reasons in
`founder docs/ENGINEERING-DECISIONS.md`, sequence in `founder docs/ROADMAP.md`,
PoC/pilot work in `founder docs/PLAN-PoC-Pilot.md`, and product/UX debt in
`founder docs/UX-FINDINGS.md`. This file holds only state that Git cannot show
and lessons that have not yet become a rule or a guard.

Read it at the start of a session. Update it before handing the project back.

## Curation

1. Promote a hardened lesson to the owning `AGENTS.md`, then delete it here.
2. Do not restate what a source file, test, commit message or decision record
   already says. Link to it. **But check the link resolves**: O26, O28, O30,
   O33 and P9 are *not* in `ENGINEERING-DECISIONS.md`, so this file is their
   only record and their substance must survive curation.
3. **Hard ceiling: 300 lines**, authorised by the founder 2026-08-24. Aim below
   250. Never split this file or raise the ceiling instead of curating.
4. Date state that can expire. Delete it when it stops being true.
5. Run history, CI run IDs, SHAs and millisecond tables belong in commit
   messages and reports, not here. Keep the *conclusion* and the *constraint*.

---

## Current state — 2026-09-06

**Two PoC tags are frozen and neither may move:** `poc-demo-1` (`e375657`) and
`poc-demo-2` (`84caf1c`, the founder-selected D65 + redesigned-UX demonstration,
rehearsed by browser on its exact SHA). Any intentional change to demo seed,
scripts, accounts, periods, template values or frozen UAT expectations is **Ask
first**, and pilot code must not quietly turn either PoC into an acceptance
fixture.

Gate 1 and Gate 2 are closed; D65 is merged. **Sequence, owners and blockers live
in `founder docs/TODO-DEPENDENCIES-2026-09-06.md`** — maintain them there.

**Rule #6 became a control on 2026-09-05, and the rules are in
`packages/db/AGENTS.md`, not here.** What that file does not carry: an
adversarial audit, not our own guards, is what found that D7 pins identifiers
and never content. Four write paths are now refused at the database and one is
left detect-only on purpose, with the measurement behind that choice written
into the package file. Read it before proposing a fifth trigger.

**Two of those four refuse in one direction only, and that is open, not fixed.**
`0026`'s triggers read `NEW` on an UPDATE and never `OLD`, so a row can be moved
*out* from under a PUBLISHED template version or an APPROVED consolidation
without being refused — `0027`, one migration later, does check both sides and
says why. Found by the 2026-09-07 audit round, filed as `D7-GAP-2`, left to the
founder because it is `packages/db/`. The nightly `rendered_hash` catches it a
day later, so this is late detection, not blindness.

**D13 is repaired except its last piece.** The chain preimage no longer depends
on the writing session (`0028`), and `pnpm -F @tide/db verify-audit-chain`
walks it by links rather than by `seq`, which the writer controls. What is left
is `audit_anchor` — never written, deferred with its conditions in the todo,
and worth nothing until it leaves the database.

**The delivery job's margin is the thing to watch, not its colour**, and the
obvious reading of it was wrong. Green runs: 12m29s, 14m39s, 14m57s, 17m57s,
21m44s, 22m00s, **17m06s** against a 30-minute ceiling. The 22m00s run added
*four* new legs for sixteen seconds, so "every round that adds a proof spends
the budget" is false — the growth was structural, and F73 gave back 4m54s by
uncoupling one assertion. What did cost a red CI on an innocent commit was the
margin itself: the run ahead of D65 growing longer pushed `parent_token` past
the 305 s token ceiling. Watch the number; do not infer its cause.

**Phạm vi đã ký là Tổng công ty + 03 đơn vị** (`PTSC-Dinh-vi-Pham-vi-GD1.md`
§4.3), 3–5 biểu mẫu, ≥2 kỳ thật. 18 đơn vị là ý định của founder, **chưa phải
phạm vi đã ký** — mọi con số năng lực và rota phải nhắm 3 đơn vị cho tới khi có
văn bản đổi.

**Bước 5 của 12 bước đã ký (`MISSING`) là nợ hợp đồng, không phải nợ kỹ thuật.**
Kho record có từ `0004`. **Từ M4b (2026-09-13) nó có người ghi thật**: collection
`objective` được seed, và duyệt cuối sổ đăng ký mục tiêu chiếu từng dòng thành
`record`/`record_value`/`dim_tuple`. Đó có đủ để gọi bước 5 là xong hay không là
câu hỏi hợp đồng, chưa ai trả lời.

**Chuỗi Báo cáo Mục tiêu (spec `SPEC-MUC-TIEU-ATCL-2026-09-09.md` §7), tới 26/09:** M4→M6,
di trú Q1/Q2, U2, U3, DL1/D75, OS1/D76 (fixture S3 = Ceph RGW; image ~2 GB nên job delivery
dọn đĩa runner trước), CAL1/D77 (hạn theo giờ Hà Nội; lịch tới 31/01/2027 vì Tết 2027 chưa
có văn bản). §4 tài liệu phạm vi: pilot GĐ1 = Báo cáo Mục tiêu. Di trú nạp lại 26/09 với
`Chưa đạt`→`Không đạt`; source map + overrides ở `~/.tide-migration/` (ngoài repo). Helm 3
ở `~/.local/helm-3.21.4/`. DM1 (demo ghi số dư cuối P−1 lúc load) và chẩn đoán ingress-nginx
đã merge, **CI xanh trên `608d6bf` (27/09)**. Còn mở: `CURRENT_DATE` theo múi giờ phiên ở
`submission.repository.ts:1688`/`:2070` (D7); mục dòng tiền sót trong tài liệu phạm vi (§2.2,
§3.4, §5, phụ lục A/B); ATCL có cần bước duyệt. **Codex CLI (27/09):** luna/sol chạy
qua `codex-run.sh`, luật ở `CLAUDE.md` › Who does what; thí điểm F45R đạt T1–T4.
Docker VM 8 GB treo hẳn khi delivery test chạy cùng stack `tide-migration` (27/09). sol (CTO thay 10–17/09) để lọt hai lỗi ở **mối nối
giữa hai round** — chuỗi round nối nhau thì **chạy trọn chuỗi một lần trước khi gọi xong.**

### The resolver line F38–F48 — only what the reports do not carry

Write-ups: `REPORT-PERFORMANCE-LINE-F38-F46.md`, `REPORT-F47.md`,
`REPORT-F48.md`. Only what is not in them:

Four assertions of mine that were wrong, kept because the correction is the
useful part: **B2 is product source** on both entry points (F48 proves
`fromDatabase` and `fromTransaction` run the same SQL); **`STRUCTURAL_CEILING =
460_000` is not a B2 number**, it sums the *maximum* loops per partition;
**auto-analyse still flips the plan** around the fourth org-structure version,
so the slow plan is not production's default and the table is not permanently
unanalysed; and **exact-two concurrency in F35 is a validity witness, not a D28
invariant**, because D28 defines a load-shed *ceiling*.

**The queued path's cost was a two-second poll, and the line is closed — F49
through F55, 2026-08-31 to 09-01.** Full write-ups in `REPORT-F49.md` through
`REPORT-F55.md`; only what those do not carry:

- **The poll is a `work()` option, not a constructor option.** `checkWorkArgs`
  re-applies pg-boss's 2,000 ms default to the options passed to `work()`, and
  nothing reads the constructor's value. Setting it on `new PgBoss({...})` does
  nothing, silently.
- **`notify` alone is 25× worse, not equivalent.** `beenNotified` resets before
  each fetch, a backlog produces no new NOTIFY, and `notifyPollingInterval`
  defaults to `max(30000, base)`. Measured: 29,203 ms between jobs.
- **Memory was never the constraint.** Admission 1→4 spans **3.97 Mi**; idle
  baseline is 131 Mi and C3's marginal cost is 13–17 Mi. Four rounds treated it
  as the deciding variable.
- **A pod holds 30 connections** — Kysely 10 plus two pg-boss pools that build
  their own and were invisible from the chart. The formula PTSC provisions
  against lives in `deploy/database-roles.md`.

Hardware can be requested to fit the need (founder, 2026-08-31), so we choose
the envelope, measure it and hand PTSC the requirement — B1.5, done 2026-09-01.

### Since the line closed

**B2.3 and B2.4 are closed** (F47, F53, F54) — details in
`PLAN-PoC-Pilot.md` §B2. The one thing not written there: the heartbeat
**reports and does not gate**, deliberately, because with one replica a second
gate driven by a periodic probe turns a blip into a continuous 503.

**B2.8 is measured, bounded and deliberately deferred** — full reasoning in
`PLAN-PoC-Pilot.md` §B2. Closing it properly means an atomic claim-and-enqueue,
which is `packages/db` and the `submission` state machine: **Ask first**.

**Cash-flow consolidation is `FULL` regardless of `ownership_pct`** (PTSC via
founder, 2026-09-01), so the resolver's unweighted `SUM` is correct, not
provisional. F55 refuses `method <> 'FULL'` at issuance because nothing
implements the other two. F57 (2026-09-03) gave `supersedes_id` its writer, so an approved
submission is corrected by opening a new version rather than by hand.

**Objective register, 2026-09-29 (RD1, SR1):** due at the end of the running
Hanoi quarter, floored 31/3 and capped 31/12 (D78). Publishing a version with
no route now copies its predecessor's — before SR1 **no** second version of any
template could be issued. **Open, founder ruling pending:** a brand-new
catalogue template still has no route and answers `ISSUANCE_NOT_FOUND`.
`codex-run.sh`'s `main moved` also fires on my own commits to `main` during a
run — read the range before blaming the agent.

### PoC readiness

PoC 2's story was walked on its exact frozen SHA
(`REPORT-POC-DEMO-2-2026-08-28.md`); the earlier full E2E record is in
`REPORT-UAT-E2E-2026-08-24.md`.

PoC performance is visible but not blocking under the measured demo shape, and
the demo database leaves `entity_edge` **unanalysed** — the fast side of the plan
flip. This does **not** clear pilot performance.

**The demo has a shelf life.** `demo-up.sh` derives next month and
`working_calendar` ends 2027-01-31 (D77), so it refuses around the turn of the
year. Extend it only once Tết 2027 has a legal text.

The SPA was redesigned 2026-08-27 and accepted for the **desktop** PoC only. It
is **not** enterprise-ready on mobile; that debt is in `UX-FINDINGS.md`.

### Pilot scope, still open

The founder's intended pilot is parent plus 17 units; the **signed scope says
parent plus three**. Changing that promise is **Ask first** — raise it with the
client before treating 18 entities as committed scope.

B3.2 (security classification) and B3.3 (namespace versus separate
infrastructure) are running on the **founder's assumptions, not PTSC's answers**
— level ≤ 2 and a namespace in the existing cluster. Re-ask both before signing
the pilot contract. Build nothing that makes an upgrade to level 3 harder.

### Local runtime

The founder's Mac uses `fnm`: TIDE and its subdirectories select Node `22.18.0`
from `.nvmrc`; elsewhere the default is Node `26.5.0`; pnpm is `11.18.0`. A fresh
non-interactive shell does **not** pick this up — run `eval "$(fnm env)"` before
`pnpm test`, or the preflight fails on the Node version rather than on anything
real.

**The resolver's compiled SQL is pinned by hash in two places**: the F43
baselines (`founder docs/F43-baseline/*.json`) and
`apps/api/test/measurements/resolve-bindings.f44.current-source.json`, which
CI's `measure:f34` refuses to run without. No local suite runs `measure:f34`,
so M5a repinned the first and CI found the second (2026-09-19). Any change to
resolver SQL repins both; run `pnpm -F api measure:f34` before handing back.

Homebrew's Helm here is **v4** and `delivery-test.sh` refuses any major but 3:
put a checksum-verified `helm-v3.21.4-darwin-arm64` first on `PATH` from a
scratch dir, and use `TIDE_INGRESS_PORT=18080` if 8080 is taken.

---


## Performance evidence that still governs F31

`resolveBindings` runs on every form open, submit, approval and export.
**Conditions matter: never combine numbers from different volumes, statistics
states, Node versions or sessions.**

- The pathology is the planner's treatment of a **three-row `entity_edge`
  table**, not a large hierarchy table. `ANALYZE entity_edge` alone flips the
  plan; catalogue-wide `ANALYZE` is **not** a repair — it made one volume ~33×
  slower, so routine DBA maintenance could expose the bad plan.
- Non-monotonic results are three distinct plan shapes, not noise.
- The residual looks like **fixed execution cost** (~30 ms). Attribute that
  constant before changing SQL.

### Candidates that failed and must not be relabelled

- **F30** collapsed the worst cell from 13,295 ms to ~88 ms and still **failed
  the pre-committed 1.25 gate** (ratios 1.372/1.332/1.324; one unanalysed volume
  regressed beyond 1.25×). Product source was restored byte-identical; only
  evidence and instruments merged. **Do not loosen 1.25 and do not call this a
  near-pass.** It is both a useful shape and a failed candidate.
- **F32** and **F33** both failed the unchanged gates and were restored.

### Measurement cautions specific to this work

`EXPLAIN ANALYZE` adds 14–55% overhead on plans with millions of node
executions — time the statement separately. And the submit-size probe is
narrower than its name: one bound cell per binding, no formulas or labels, so
it measures resolution and fact writes rather than a 5,000-cell workbook. Do
not extrapolate it linearly.
---

## Consolidation and submission policy

**D65 policy is fully ratified (2026-08-25)** — issuance, refresh, the exact-set
gate at submit and approval, and a frozen historical consolidation after a child
revision. The walked sequence is in `UAT.md` and
`REPORT-POC-DEMO-2-2026-08-28.md`. The one sentence worth repeating: **refresh
is what pins child versions, and approval alone pins nothing.**

Settled — do not reopen without a new client fact:

- **D64** — return/resubmit stays the same version; only approved → draft creates
  a new version.
- **D62 / P9** — the parent reviews and returns unit submissions; each unit
  approves its own. The parent approves the consolidated submission, never a
  unit's. *(P9 is recorded nowhere else.)*
- **D52 / O30** — a blank owning input writes no new fact and does not retract an
  old INSERT-only fact; explicit zero plus reason is the available correction.
  *(O30 is recorded nowhere else.)*
- **O23/O24/O25** — templates will be configured with the client. Do not resume
  reverse-engineering historical workbook quirks as product requirements.

---

## Security and operations boundaries

S5 removed the schema-owner URL from the API pod environment and added a runtime
privilege proof for UPDATE/DELETE/TRUNCATE on both append-only tables. S5
deliberately did **not** close:

- Helm release history retains the old Secret; rollback to a pre-S5 revision
  restores the vulnerable manifest. Purging needs rotation and an operator
  decision.
- The credential enumerator ran with one API replica; its all-pod path is
  unexercised at N > 1.

Every other operational blocker — health/readiness, queue metrics, WAL/PITR
restore rehearsal, incident runbook, on-call ownership — lives only in
`PLAN-PoC-Pilot.md` §B2.

---

## Open client questions that can change architecture

- **O12** — signing provider/API, certificate ownership, number of signers, and
  what object is legally signed. The audit hash chain is **not** legal
  non-repudiation.
- **O26** — may the parent force a new version of an already-approved unit
  submission?
- **O28** — for `AVG`, do missing child facts reduce the denominator, represent
  zero, carry forward, or invalidate the aggregate?
- **O33** — are Univer's negative-width console warnings acceptable during the
  demonstration?
- **O3b/O13/O14/O15/O16/O17** — classification, namespace/infrastructure,
  Keycloak mapping, network policy, PITR, environment topology. Client-facing
  wording is in `PLAN-PoC-Pilot.md` §B3.

*(O26, O28, O30, O33 and P9 appear in no decision record. Do not drop them from
this file without writing them into one first.)*

---

## Lessons retained because they are not yet rules

**A red gate hides everything after it.** F24 sat on `main` because F21 stopped
the delivery script two legs earlier. "Known red for one reason" does not mean
the later proofs pass.

**The delivery script's ERR trap is diagnostic, not its verdict.** A printed
`FAILED at line N` may be a probe it catches and retries; only the final line
distinguishes `completed and cleaned up` from `cleanup completed after failure`.

