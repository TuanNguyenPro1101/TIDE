# UAT e2e — four unit submissions and one consolidation, walked in a single pass

**Written 2026-08-24 on `ae80e29`; first executed and confirmed on `9dcaaee`.**
This script combines what PoC1 and PoC2 walked for real with the part nobody had
walked: consolidating all three child units and having the parent approve.

**It was written in Vietnamese and that was a rule violation.** `CLAUDE.md` line
113 has required English for handoff documents since J13/J14 went out in
Vietnamese and contradicted the convention it was quoting. I broke it again four
turns after reading the file. The rule is now machine-enforced by
`tools/brief-language-check.mjs`; chat with the founder stays Vietnamese, a
document an agent executes from does not.

**Run on `main`.** The demo tag `poc-demo-1` is `e375657`, and everything under
`apps/`, `packages/` and `tools/` is byte-identical between the tag and `main`.

## Status of each part

| Part | Confirmed by | Note |
|---|---|---|
| A — one unit through the whole flow | PoC1, PoC2, and this run — **PASS** | Repeated for three units with distinct figures |
| B — the parent's own `UNIT` submission | this run — **PASS** | |
| C — refresh, then approve the consolidation | this run — **PASS** | The refresh step is what pins; see below |
| D — the report reaching 4/4 | this run — **PASS** | March total `1.571.002.024 VND` |
| E — `DEBT_PLAN`, provenance, export, dashboard | PoC1 and this run — **PASS** | |

## Why this script has a refresh step

PoC2 let the parent approve the consolidated submission while the screen read
`Chưa có hồ sơ đơn vị được pin.` and listed `UNIT_A · Đã phê duyệt` among the
**missing** units. The consolidation reached `Đã phê duyệt` having consolidated
nothing. The liquidity report stayed at `1/4` and `Chờ đủ đơn vị`, so no wrong
figure was published — but the state said something untrue.

Reading the source afterwards explained it: the UI action
`Làm mới dữ liệu hợp nhất` posts to `/submissions/:id/consolidation/refresh`,
which runs `refreshConsolidationInputs` (`application.service.ts:123`), and
**that is what pins approved unit submissions into the consolidation.** PoC2 saw
the button, correctly recorded that it was not required to complete the
transition, and did not press it.

This run confirmed the hypothesis on screen: before the refresh nothing was
pinned although all three units read `Đã phê duyệt`; after it, all three pinned
at version 1 and the missing list emptied.

## Figures: a different number per unit, and why

| Unit | `B7` — receipts from customers | `B8` — operating payments |
|---|---:|---:|
| UNIT_A | `1000000000` | `200000000` |
| UNIT_B | `2000000000` | `300000000` |
| UNIT_C | `4000000000` | `500000000` |

**Do not give the three units the same figure.** With 1, 2 and 4 billion every
subset sums to a different total — 1, 2, 3, 4, 5, 6, 7 billion — and doubling any
single unit gives 8, 9 or 11. So the consolidated total can only be right one
way: a dropped or double-counted unit announces itself. If all three typed the
same number, both faults would be invisible. This is the fixture rule in
`AGENTS.md`: ask what wrong answer the fixture would still accept.

**This choice has a cost, found on the first run and left uncorrected on
purpose.** At 2 and 4 billion, `UNIT_B` and `UNIT_C` stay *above* the minimum
cash buffer, so neither triggers the mandatory-explanation control at step A4 and
both contribute `0` to the funding-need total. The fixture proves consolidation
arithmetic and stops proving the min-cash gate for two of three units. Do not
change the figures mid-run to force the control — altering a pre-committed
fixture to make a check fire is how a measurement stops meaning anything. A
future round may add a fourth unit sized below buffer.

Type figures **without thousands separators**.

---

## Setup

```bash
git checkout main
./tools/demo-up.sh
```

Record **the URL printed and the URL actually used**. Check the **body** of
`/healthz`, not only the status code — `demo-up.sh` once printed
`localhost:8080` while every internal probe called `127.0.0.1:8080`, different
addresses on macOS, so a stale server answered the printed URL while every check
passed. A status code cannot tell two servers apart; the body can.

Accounts: `parent-demo`, `unit-a-demo`, `unit-b-demo`, `unit-c-demo`, password
`tide-demo-password`. Template `CASHFLOW_DEMO`, period `2026-03` throughout.

## Part A — the three child units, three times

Complete this for `UNIT_A`, then `UNIT_B`, then `UNIT_C`, each with its own
figures.

**A1.** Sign in as `unit-x-demo`, open `CASHFLOW_DEMO` for `2026-03`.

**A2.** Enter `B7` and `B8`. Watch `B12` (`= B7 − SUM(B8:B11)`) and `B26`
(closing balance) change **immediately**, without saving.
→ *record the `B12` and `B26` shown for each unit.*

**A3.** Enter `B32` (opening-balance adjustment) `= 100000000`; the reason field
becomes mandatory — enter a Vietnamese reason.

**A4.** Press `Gửi duyệt` with the explanation **empty**. For a unit below the
buffer this is refused on screen. **Do not name the server code
`MIN_CASH_COMMENT_REQUIRED`** — the client gate fires first, so the server code
never reaches the browser on this path. Then submit with an explanation.
→ *`UNIT_B` and `UNIT_C` are above buffer and will submit without a prompt.
Record that rather than forcing it.*

**A5.** As `parent-demo`, open the submission, `Nhận xử lý`, then **`Trả lại`**
with a comment.

**A6.** Back as `unit-x-demo`: the submission is `Bị trả lại`. Change `B32` to
`120000000`, update the reason, resubmit.

**A7.** Still as `unit-x-demo`, press **`Phê duyệt`** — the unit approves its own
submission. This is **the first approval level** and it is the product's real
model: the parent has no `Phê duyệt` action on a unit submission, and
`deploy/delivery-test.sh` carries a watched-red guard proving both directions.
→ *record the approver name and version shown.*

## Part B — the parent's own unit submission

The liquidity report counts **four** units: the three children **and the
parent's own `UNIT` submission**. The consolidation covers only the **three
children** — `entity_edge` holds exactly three rows.

**B1.** As `parent-demo`, open the parent's **`UNIT`** submission — *not* the
consolidated one. Walk A2 → A4 → A7; the return loop is not needed. Use
`B7 = 8000000`, deliberately small and unlike the three units.
→ *if you cannot find the parent's `UNIT` submission, stop and report.*

## Part C — the consolidation

**C1.** As `parent-demo`, open the **`Hồ sơ hợp nhất`** submission for `2026-03`.
→ *capture the `Dữ liệu hợp nhất` panel **before** doing anything: what
`Đơn vị đã đưa vào` and `Đơn vị còn thiếu` say.*

**C2.** Press **`Làm mới dữ liệu hợp nhất`**.
→ *capture the panel again and answer:* does `Đơn vị đã đưa vào` list all three
children with version numbers, and is `Đơn vị còn thiếu` empty? If not, record
exactly what the screen says and **stop Part C**.

**C3.** Check the consolidated figure. `B35:B36` are read-only `CHILDREN` rows.
→ **the receipts row must read `7.000.000.000`.** If it reads 3, 5, 6, 8, 9 or 11
billion a unit was dropped or double-counted — **that is the finding; report it,
do not fix it.**

**C4.** `Gửi duyệt` the consolidation, supplying an explanation if the buffer
warning appears.

**C5.** `Nhận xử lý` → `Phê duyệt`. This is **the second approval level**.

## Part D — the liquidity report

**D1.** As `parent-demo`, open `Báo cáo` for `2026-03`.
→ it must read **`Đơn vị đã báo cáo 4 / 4`**, and `Tổng nhu cầu vốn bổ sung` must
print a real figure rather than `Chờ đủ đơn vị`. Reconcile the March total by
hand against the four unit figures and show the arithmetic.
→ *if it still says `Chờ đủ đơn vị` with four units approved, that is a finding —
record all four unit states.*

## Part E — downstream

**E1.** Open `DEBT_PLAN` for `UNIT_A`, `2026-03`. Its first rows read the closing
balance, buffer and funding need from the **approved** `CASHFLOW_DEMO`.
→ *record `B4` and `B6`. These are not seeded — that is the point being proved.*

**E2.** Select `B26` on `CASHFLOW_DEMO` and open provenance; expect the value and
`component = closing-balance`.

**E3.** Export **Excel** and **PDF** and open both in a real application.
→ **commit no `.xls*` file and no export artefact.** Screenshot them, describe
them, leave them out. Check `git status --short` before and after committing.

**E4.** Open `Theo dõi kỳ`. It defaults to the derived period `2026-09`, which is
empty — this is **not** a defect: `SubmissionProgressBoard.tsx:55` takes
`options[0]` and `issuance.repository.ts:132` orders by `MIN(event.at) DESC`, so
the board opens on the most recently issued period. Switch the filter to
`2026-03`.
→ *record the draft / approved / overdue counts and how many interactions the
switch takes.*

## Captures

**One capture per step, named for what is in it**, in
`founder docs/poc-demo-1-screenshots/` prefixed `e2e-`. If a step cannot be
captured, name the file `-not-captured` and say why — that is a good outcome.

A capture filed under a step it does not show is **worse than a missing one**: it
turns a gap someone could have closed into a claim someone has to disprove.

**State the conditions beside every number and every claim about the screen:**
viewport in pixels, account, period, unit.

## Hard bans

- **No product code, config, seed, migration, dependency or threshold change.**
  A defect found anywhere is **reported, not fixed**.
- No `.xls*` file or export artefact committed.
- No `git push`, no merge, no commit to `main`, and do not move the `poc-demo-1`
  tag.
- Do not run `deploy/delivery-test.sh` — it binds 8080 and `demo-up.sh` is there.

## Stop conditions

Stop and hand back rather than working around it if the parent's `UNIT`
submission cannot be found; if the refresh does not pin all three children; if
the consolidated figure is not 7 billion; or if the report still says
`Chờ đủ đơn vị` with four units approved. **Each is a real finding and reporting
it is a good outcome.**

## Machine

`demo-up.sh` binds **8080, 5432, 8081 and 9000 and cannot be moved** — the seeded
Keycloak realm accepts only 8080 as a redirect target. Run from the **primary
checkout**; `dispose.sh` refuses to run there, so clean up with
`./tools/demo-down.sh`. Node **`22.18.0`** (`.nvmrc`).

```bash
./tools/demo-down.sh
git status --short
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```
