# UX2 — three things the founder can see

One round, three items, all user-visible. Nothing here is a danger zone and
nothing here needs a migration. The first item is a real defect; the other two
are debts already recorded with their addresses.

## Read first

`AGENTS.md`, then `apps/web/AGENTS.md` — its Vietnamese vocabulary table is
binding. Then `founder docs/UX-REVIEW.md`, which is the UX1 decision record and
is also binding: one `h1`, canvas for the page, card only for a self-contained
module, the compact table rhythm, one empty state, one error placement.

Precedence is `AGENTS.md` > `founder docs/ENGINEERING-DECISIONS.md` > this brief.
If this brief contradicts them, stop and say so.

## Measured before writing

Run on 2026-08-17 against the running demo stack at `079fc15`, Chromium
1440×900, account `unit-a-demo` unless stated. If any of it is wrong, say so and
stop.

| Fact | Where |
|---|---|
| The history table maps straight over the events array, one row per event | `apps/web/src/features/submissions/SubmissionDetail.tsx:416–433` |
| `workflowTrack` is exported from that same module and tested separately — the precedent for a pure function with its own test | `apps/web/test/workflowTrack.test.ts:3` |
| `submission_event` has no sequence column: `event_id, submission_id, tenant_id, from_state, to_state, actor, comment, at` | `packages/db/migrations/0006_submission_workflow.sql` |
| The two PROCESSING events are written in one transaction and share `at` **to the microsecond** — both `06:15:36.089332+00` | measured directly in PostgreSQL |
| `GET /administration` returns **57,606 bytes**: `workingCalendar` 365 rows, `periods` 66, `entities` 4, `users` 4, `hierarchyVersions` 1 | curl as `parent-demo` through `localhost:8080` |
| The period/calendar split gives the six-column table `0.95fr` and the four-column table `1.05fr`, and forces `min-width: 640px` on both | `apps/web/src/styles.css:2760` and `:2780` |
| `.template-catalogue__create-fields` is a two-column grid whose items size independently | `apps/web/src/styles.css:2458` |

---

# Part A — the history table shows the machinery

D1 added a `PROCESSING` state. The badge never shows it — I measured that with a
`MutationObserver` across both requests and counted zero. **The history table
shows it**, and three things go wrong at once:

```
Đang tính toán → Đã nộp      13:25   Thiếu hụt do tiến độ thu hồi công nợ chậm…
Bản nháp → Đang tính toán    13:25   Thiếu hụt do tiến độ thu hồi công nợ chậm…
```

1. A state D28 says the user never sees is printed as a workflow step.
2. The minimum-cash justification appears **twice**. `UAT.md` step 18 requires it
   on **the `Đã nộp` row**, singular.
3. The pair prints backwards, because both events share a timestamp.

## Decisions I am making, so you do not have to

**Collapse, do not filter.** Removing one row leaves `Đang tính toán → Đã nộp`,
which still shows the phantom state. A submit is **one user action**; render it
as one row, `Bản nháp → Đã nộp`, carrying that action's comment once. This is
also what the screen looked like before D1, so it restores step 18 rather than
inventing a new presentation.

**Do it in the web, not the API.** The endpoint's job is to report what happened;
the screen's job is to present one action as one row. So:

- **do not change `GET /submissions/:id/events`**, and do not filter server-side;
- **do not touch `submission_event` or `audit_log`** — the rows stay exactly as
  they are written, and `audit_log` is a danger zone this round has no business
  in.

**Do not add a sequence column to fix the ordering.** That is a migration and
**Ask first**. Collapsing removes the visible symptom because the pair becomes
one row. If you find a *different* same-timestamp pair, **report it, do not fix
it**.

## Shape

A pure function exported from `SubmissionDetail.tsx`, the way `workflowTrack`
already is, with its own test file under `apps/web/test/`. Given the events
array, return display rows. Keep the component a straight map over its result.

The function must be **general, not special-cased to one pair**: any
`X → PROCESSING` immediately followed by `PROCESSING → Y` collapses to `X → Y`.
Do not match on the literal Vietnamese label — match on the state.

## The fixture that decides this

Ask of it: *what wrong answer would this still accept?* At minimum it must fail
if the collapse drops the comment, keeps two rows, or prints `X → PROCESSING`.
And it must still be correct when a submission has **no** PROCESSING events at
all — every submission approved before migration `0022` is that shape, and a
collapse that mangles them breaks history that is already signed.

---

# Part B — the two findings from the founder's UAT

Both are recorded in `founder docs/UX-FINDINGS.md` with their addresses.

**B1 — the administration period/calendar split is backwards.** The six-column
`Các kỳ` table gets the narrower share and scrolls horizontally; the four-column
`Lịch làm việc` beside it has slack. Give the wider share to the wider table, and
set `min-width` per table instead of one number for both.

**B2 — the create-template fields lose their baseline.** When the code is a
duplicate, the inline error grows the left column and the two inputs stop lining
up. The error itself lands in the right place and `UAT.md` step 33 still passes —
only the alignment is wrong. Give each field a shared grid row, or reserve the
error line's space.

---

# Part C — the administration calendar payload

**57,606 bytes and 440 rows on one screen**, measured today. 365 of those rows
are one year of calendar days.

**Decision: scope the calendar to one month, not generic pagination.** A year of
daily rows is not more useful than a month — it is less, because nobody can read
it. Default to the month of the issued period, with a month selector beside the
table. That fixes the payload and the legibility with one change.

This adds a query parameter to a read endpoint. That is in scope and it is the
only API change this round may make. Everything else in the response stays as it
is — the entities, hierarchy, users and periods are small and already useful.

Keep `Năm tài chính` printing **`2026`, not `2.026`** — there is a guard for it
and it exists because a fiscal year is an identifier, not a quantity.

---

## Out of scope — name it, do not build it

The Univer `tabindex` and anything else in the deferred accessibility round ·
any migration · any change to `submission_event`, `audit_log`, or the events
endpoint's payload · the submit benchmark and its result file · pagination of
entities/users/periods · a new dependency · anything in `packages/db/`,
`apps/api/src/data/` or `packages/calc-engine/`.

## Acceptance

- `pnpm lint && pnpm typecheck && pnpm test` green, plus `pnpm migration-check`,
  `pnpm licence-check`, `pnpm dep-check`, `pnpm container-licences`.
- Every new guard **watched red before its fix**, red output pasted.
- **`UAT.md` step 18 run by hand**: the justification appears **once**, on the
  `Bản nháp → Đã nộp` row, and the string `Đang tính toán` appears **nowhere**
  on the submission detail screen. This is the step that found the defect; a
  green suite did not.
- Re-measure `GET /administration` and paste the new byte count **with its
  conditions** — account, host, period.
- Screenshots at **1440×900**, one per item, named for what is in them. If a
  step cannot be captured, name the file `-not-captured` and say why.
- **Update `UAT.md` §2.13** to say the calendar shows one month and how to change
  it. A round that changes what is on screen is not closed until that file says
  so — that rule exists because the script went five rounds out of date while
  the founder was testing from it.
- Say what you could not do.

## Machine

**`8080`, `8081`, `5432` and `9000` are free.** Verified at hand-off, not
assumed: the founder's demo stack was taken down with `./tools/demo-down.sh`, no
containers are running, all four ports answer nothing, and no stray API process
is holding a `pg-boss` connection. This round's acceptance needs a browser at
`8080`, so the machine was cleared before the brief went out rather than after
you hit the wall.

If a port is busy when you start, **say so in your first message** — something
of the founder's came back up, and moving it is his or mine, not yours. Do not
stop anything you did not start, and do not skip the visual check silently: the
whole point of Part A is a defect only the browser showed.

`deploy/delivery-test.sh` can move to another ingress port (`18080` has been
used); `demo-up.sh` cannot.

Work in your own worktree (`tools/agent/worktree.sh new ux2`), commit on your own
branch, never on `main`, and never merge.

Before handing back:

```bash
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

A forgotten dev server becomes a second `pg-boss` worker and eats jobs. That has
cost this project three rounds.
