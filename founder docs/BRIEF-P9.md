# Brief P9 — the parent can review and return, and an approval before the period starts stops failing

One round, one worktree, one branch. **Two parts. Part A first**, because it is
small and it unblocks the demonstration; Part B touches the state machine's
authorisation and is the one to slow down on.

Both come out of F22's Part A, which refuted my previous brief. Read
`founder docs/REPORT-F22.md` before you start — it has the evidence.

---

## Revision and machine state

Branch from `main` as you find it. **Twenty commits are local and unpushed**;
take `main`, not `origin/main`.

**CI is red** on `Kubernetes delivery path` for F21 — a recalculation that
outran the 30-second `statement_timeout` on the runner. Not yours. Do not push.

Measured today: `pnpm lint`, `pnpm typecheck` clean, `pnpm -F api test` 264,
`pnpm -F web test` 118. Ports 8080, 8081, 5432, 9000 are free; Docker is up.
`pnpm -F api test` needs PostgreSQL on 5432 (`docker compose up -d postgres`).
You may open the browser and sign in with `parent-demo`, `unit-a-demo`,
`unit-b-demo`, `unit-c-demo`; the password is printed by `demo-up.sh`.

---

## Part A — F22: an approval before the period begins

**Confirmed by the previous round:** approving `UNIT_A` for the derived period
`2026-09` returns HTTP 422 `CURRENCY_UNRESOLVED`, the submission stays
`UNDER_REVIEW`, and nothing is written. The cause is a boundary, not a currency:

- `apps/api/src/demo/opening-balances.ts:66` sets
  `validFrom: \`${code}-01T08:00:00.000Z\`` — the **first day of the period**, so
  `2026-09-01` for a period that has not started;
- `apps/api/src/submission/commit.service.ts:418` pins the snapshot with
  `watermark: new Date()` — today;
- the pinned materialisation therefore cannot see the only fact at that
  coordinate, `currencyFor` has no cell currency, no declared binding currency
  and no facts to infer from, and throws.

**My reading of the fix, which you must confirm before applying.** In this model
`valid_from` is *when the row was recorded*, not a business effective date:
`0003_fact_store.sql` defaults it to `now()`, and D45 defines the live row as
the newest `valid_from` at a coordinate. The period is already part of the
coordinate through `period_id`, so dating the row at the period's start encodes
the period twice and is what pushes it past the watermark.

So the fix I believe is right is **in the demo loader**: record the opening
balance when it is loaded, not at the period's first day.

**Confirm this first.** Check whether anything else in the repository dates a
fact by its period rather than by recording time — `seed.ts` writes explicit
`valid_from` values too, so look at them and say whether they are past-dated
(harmless) or future-dated (the same defect). **If you conclude `valid_from` is
meant as a business effective date, stop and say so** — that would make this a
D7/D45 question and a different round.

**Do not touch `commit.service.ts:418` or anything about how the watermark is
chosen.** That is D7, a danger zone, and it is not this round.

After the fix, `demo:reset` / `demo-up.sh` must produce a demo where a unit can
submit **and approve** for the derived period. That is the acceptance, and it is
a browser step.

---

## Part B — F23: the parent may review and return, but not approve

**F23 is not the defect I recorded, and the register is now corrected.** The unit
approving its own submission is *correct*: `PTSC-Kich-ban-minh-hoa` Bước 9 says
*"Kế toán trưởng và Giám đốc **đơn vị** phê duyệt theo đúng thẩm quyền"*, and the
seeded route matches — one step, `UNIT_APPROVER`, `is_final = TRUE`, for both
templates (`seed.ts:917` and `:932`).

The real gap is **Bước 8**: *"Chuyên viên Ban TCKT Tổng công ty rà soát, trả hồ
sơ lại kèm ý kiến"*. Today the parent cannot do it.
`assertActorOwnsSubmission` (`commit.service.ts:88`) requires
`submission.entityId === actor.entityId` with **no `PARENT_APPROVER` exemption**;
the only exemptions are on reads (`read-authorization.ts:10`) and a scoped list
(`application.service.ts:90`). So a `PARENT_APPROVER` can read every unit's
submission and act on none of them.

**The founder decided on 2026-08-21 to fix the code, not the sentence.**

What the parent gains, and nothing more:

| Transition | Parent | Why |
|---|---|---|
| `SUBMITTED → UNDER_REVIEW` | **yes** | taking a submission up for review is Bước 8 |
| `UNDER_REVIEW → RETURNED` | **yes** | returning it with a comment is Bước 8; the map already sets `commentRequired: true` |
| `UNDER_REVIEW → APPROVED` | **no** | Bước 9 gives approval to the unit |
| editing cells | **no** | the parent reviews, it does not type the unit's numbers |
| `CANCELLED`, `DRAFT`, anything else | **no** | not in scope, not in the scenario |

### The trap, and it is the reason this brief exists

The UI's buttons come from one flag:

```ts
// apps/api/src/submission/submission.controller.ts:252
const canActOnSubmission = result.detail.summary.entityId === this.requestContext.get().actor.entityId;
…
legalNextStates: canActOnSubmission ? legalNextStates(...) : [],
canEditCells: canActOnSubmission && result.materialised.editable.length > 0,
```

Widening `canActOnSubmission` to include `PARENT_APPROVER` would hand the parent
**`canEditCells`** and **`APPROVED`** as well, because both hang off the same
boolean. That is the S1 mistake — a role gate applied one level too broadly —
and a suite can stay green through it. **The two must diverge**: the parent's
`legalNextStates` is a *subset*, and `canEditCells` stays false for it.

Server and screen must agree. A `legalNextStates` that offers a transition the
server then refuses is worse than offering nothing.

**This touches the `submission` state machine's authorisation, which is a danger
zone and normally Ask first.** It is authorised for exactly the two transitions
in the table above. Anything beyond them — a new state, a new role, a change to
`submissionTransitionMap`, a change to who may approve — **stop and ask**.

---

## Acceptance

Fixtures with watched-red controls; paste each failing output verbatim.

**Part A**: a fixture that fails today and passes after the change — an approval
whose only fact at the coordinate was recorded for a period that has not begun.
Then the browser step: `./tools/demo-up.sh`, sign in as a unit, submit and
approve for the derived period, and capture the approved state. One screenshot
per step, named for what is in it; `-not-captured` with a reason otherwise.

**Part B**, and all of these are required:

1. The parent can take a `SUBMITTED` submission of a unit it does not own to
   `UNDER_REVIEW`, and return it from `UNDER_REVIEW` with a comment.
2. **The parent cannot approve it.** Control: grant approval too and this must
   go red.
3. **The parent cannot edit its cells** — `canEditCells` is false while
   `legalNextStates` is non-empty. This is the assertion that catches the
   one-boolean mistake, and a fixture that only checks `legalNextStates` passes
   without it.
4. A unit still cannot touch a **neighbour's** submission at all. Two units with
   different data, asking as one of them — a foreign tenant proves nothing here.
5. The unit's own rights are unchanged: it still submits, approves and edits.

Then `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, `pnpm -F web test`.

`UAT.md` moves for both parts — Part A changes whether an approval works at all,
and Part B adds actions to the parent's screen.

Run the delivery test once on `TIDE_INGRESS_PORT=18080`; it is expected to fail
on the forced-queue leg for F21, so report **where** it failed and confirm it is
that leg. If Part B changes anything the delivery test asserts about approval,
add its proof there — a path that has never run in a cluster has not been
delivered.

---

## Ask first

Any transition beyond the two named · a change to `submissionTransitionMap`,
`audit_log`, or who may approve · a schema or migration · anything in
`apps/api/src/data/` beyond reading · a change to how the snapshot watermark is
chosen.

## Reporting

What changed, the rule IDs, every control's output, the screenshots, and **what
you could not do**. Commit on your own branch; do not commit to `main`, do not
merge, do not push. Before handing back: `tools/agent/dispose.sh`,
`./tools/demo-down.sh`, and
`ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep`.
