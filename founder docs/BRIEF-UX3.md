# BRIEF-UX3 — a period that is not late, and a word that means one thing

**Revision.** Measured at `fc9d082`. The commit adding this brief sits on top of
it. `origin/main` is at `d1edfc6`; three commits are local and unpushed at the
time of writing — `c9b4899`, `65037c5`, `fc9d082`, all docs plus one web guard
and two compose lines. CI is green on `d1edfc6`.

Everything here was seen on screen at **1440×900**, on the demo stack after
`./tools/demo-up.sh`, period `2026-03`, on 2026-08-18.

## Part A — one more issued period, and it must not be overdue

**What the founder asked for:** keep `2026-03` exactly as it is, and add one
period whose deadline has not passed, "annual-report style, due 31/12".

**Why the annual shape cannot deliver that, and this is the whole reason this
section is long.** Two independent mechanisms defeat it:

1. **`due_at` is computed from the period's `start_date`, not its end.**
   `apps/api/src/data/issuance.repository.ts:148-153` calls
   `calculateWorkingDeadline(start_date, sla_hours)`. The seeded annual period
   `2026` starts `2026-01-01`, so issuing it would produce a deadline around
   `2026-01-09` — **seven months more overdue than the one we are trying to get
   away from**, not less.
2. **Period offsets step inside their own grain.**
   `apps/api/src/data/period-coordinate.ts:5-20` partitions the period ordering
   `BY p.tenant_id, p.grain`. `CASHFLOW_DEMO` is six columns at `periodOffset`
   0..5, so on an annual submission those columns resolve to 2026, 2027 and then
   nothing at all. The form would open with four empty months and no error.

**So: add a monthly period, and make it `2026-12`.** Start `2026-12-01` gives a
deadline near `2026-12-09` — in the future, and still inside `working_calendar`,
which stops at `2026-12-31` (verified against the demo database). `2027-01`
would answer `CALENDAR_UNAVAILABLE`, and that refusal is correct behaviour we
must not work around. The monthly period rows already exist through `2027-12`,
so the six-month window starting at `2026-12` resolves in full.

**Say the expiry date out loud in the demo notes**: this period stops being
"not overdue" in December 2026. A fixed seed cannot be permanently current, and
pretending otherwise is how `UAT.md` went five rounds stale.

**Shape it exactly like `2026-03`** — both templates, four `UNIT` plus one
`CONSOLIDATED` each, all `DRAFT`. One shape, not two, so nothing else in the
demo has to learn a second rule.

**Issue it the way March is issued — through the API in the scripts, not in the
seed.** `tools/demo-up.sh` and `tools/demo-reset.sh` both hardcode `'2026-03'`
(`demo-up.sh:297`, `demo-reset.sh:107`) and both assert five issued rows per
template. Both must learn the second period, and their asserted end state
becomes twenty submissions over two periods. Leaving the seed alone also keeps
`deploy/delivery-test.sh` untouched, which issues its own period and counts its
own rows.

**The new period needs its own opening balance, through the controlled loader.**
`apps/api/src/demo/opening-balances.ts:7` pins `SEED_IDS.months[2]` and a single
`validFrom`. A period with no opening-balance fact opens with a blank opening
row — that exact defect was found by opening the app in round 0.1 and it is not
allowed back. Parameterise the loader or give it a second entry set; either is
fine, but the reconciliation row must read zero for the new period the way it
does for March.

**Acceptance.** `./tools/demo-up.sh` from a clean machine ends green with the
new contract; open the board as `parent-demo`, select the new period, and it
reports **`Hồ sơ quá hạn: 0`** with no negative working-day counts. `2026-03`
still reports what it reports today — do not "fix" it.

## Part B — "Đang xử lý" currently means two different states

`states.UNDER_REVIEW` is `Đang xử lý` and `stages.processing` is also
`Đang xử lý` (`apps/web/src/i18n.ts:578`). On one screen: a submission being
recalculated shows the badge `Đang tính toán` over the stage `Đang xử lý`, while
a submission under human review shows the badge `Đang xử lý` over the stage
`Đang thẩm định`. The same phrase, a line apart, for two different things.

**Decision, so nobody has to ask:** `stages.processing` becomes
**`Đang tính toán`** — the same words as its own badge. A badge and a stage
agreeing about one state is clarity; two states sharing one phrase is not. That
leaves `Đang xử lý` meaning `UNDER_REVIEW` and nothing else.

**Then guard it.** `apps/web/test/vocabulary.test.ts` already proves no two
states share a badge. Extend it: **no stage label may equal the badge of a
different state.** Enumerate both sides from `@tide/shared`, never from a list
written in the test. Watch it red by putting `Đang xử lý` back.

## Part C — a raw UUID where a name belongs

Administration prints `00000000-0000-4000-8000-000000000954` in the **Tên hiển
thị** column for the UNIT_C user while the other three show real names.
`app_user.display_name` has existed since migration `0021`; the seed simply
misses a row. Give that user a Vietnamese name in the same style as the others.

Seed data only. **No migration.** If this looks like it needs a schema change,
stop and say so — a new table or column is Ask first
(`packages/db/AGENTS.md:127`).

## Part D — `Đang tính toán` as a permanent zero on the board

`SubmissionProgressBoard` lists every state, so the parent's board carries an
`Đang tính toán` tile that reads 0 essentially always, beside real business
states. The queue's filter omits `PROCESSING` entirely
(`apps/web/src/features/submissions/SubmissionQueue.tsx:86`), so the two screens
disagree about whether it is a business state.

**Decision:** the board **hides that tile when the count is zero** and shows it
when something is in it. The queue filter stays as it is. Write the rule where
the next person will find it: *`PROCESSING` is never offered as a routine
choice, and a submission sitting in it is never hidden.* The queue's `Tất cả`
and the board's detail table both keep showing such a row, which is what makes
hiding the tile safe.

**A fixture that only ever renders a zero board proves nothing.** Give it a
board with one `PROCESSING` row and assert the tile appears.

## Part E — one wrong sentence

While a submission is `PROCESSING`, the export panel says it is
*"ở trạng thái **bản nháp** chưa có số liệu được chốt"*. The consequence is
right and the fact is wrong. Make the sentence true for the state it is shown
in, through i18n like everything else (#10).

## Out of scope

- `2026-03` and everything currently issued against it.
- The submission state machine, the queue, `fact_value`, consolidation,
  `audit_log`, the calc engine. A defect found there is **reported, not fixed**.
- Any new table or column, any migration at all.
- Polling the detail screen so a failed submit announces itself. It is recorded
  in `founder docs/UX-FINDINGS.md` and it is a bigger decision than this round.
- The `tabindex="1"` accessibility limitation, still deferred.

## Machine

Nothing of mine is running when you get this; 8080, 5432, 9000 and 8081 are
free. `./tools/demo-up.sh` binds 8080 and cannot run beside
`deploy/delivery-test.sh`, which binds the same port — the delivery test accepts
another ingress port if you need both.

Work in your own worktree (`tools/agent/worktree.sh new ux3-demo-period`) and
run `tools/agent/dispose.sh` before handing back. Do not commit to `main`, do
not merge, do not push.

## Report

Per part: what changed, which rule IDs it relies on, and **what you could not
do**. For every guard: the break you performed and the red you watched. For
Part A: the deadline the new period actually received, and the month in which
it stops being current.

If anything here names a file, a field or a shape that does not exist, stop and
say so. The brief is wrong more often than the round is.
