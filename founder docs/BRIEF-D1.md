# D1 — the five fallbacks D28 called mandatory, and the number that decides them

D28 chose a **synchronous** submit: the user presses Nộp, the server cold-loads
the workbook, recalculates everything (R5/D16) and answers in the same request.
That decision was taken **before any measurement existed**, so it shipped with
five fallbacks written down as *"bắt buộc, không tuỳ chọn"* and with an explicit
justification: *"chi phí của chúng gần bằng không nếu làm ngay; rất đắt nếu gắn
thêm sau."*

**None of the five was built.** This round builds them, and measures the number
that decides whether we keep the synchronous path at all.

## Read first

`AGENTS.md`, then `apps/api/AGENTS.md`, `packages/db/AGENTS.md` and
`packages/shared/AGENTS.md`. Then §5b (performance budget) and §5c (D28) of
`founder docs/ENGINEERING-DECISIONS.md` — §5c is the specification this round
implements, and it is short.

Precedence is `AGENTS.md` > `ENGINEERING-DECISIONS.md` > this brief. If this
brief contradicts them, stop and say so — that stop is the protocol working.

## Addendum — 2026-08-17, after the round stopped

The round stopped at an Ask-first boundary this brief failed to name:
`apps/api/AGENTS.md:70` puts **any new queue job type** behind approval, and B3
cannot shed load without one. Correct stop, and my omission.

**The queue job type is authorised**, on three grounds that are already written
down rather than newly invented: pg-boss is an existing dependency, not a new
one; `apps/api/AGENTS.md:17` *already* requires the synchronous request to call
the same function a queue job calls, so the job is the other half of a rule that
exists; and D28 fallback 2 specifies exactly this path. The authorisation covers
**one job type, for submit recalculation, and nothing else**.

Two corrections to Part A, both mine:

- **The pre-committed axis is cells, not bindings.** §5b line 150 fixes the
  spike at *"5.000 và 20.000 ô"*, and D28's revisit trigger says *"workbook cỡ
  thật"*. This brief said "bindings per form" without checking. Record **cell
  count beside binding count** for every size, or the numbers cannot be compared
  against the threshold that was pre-committed — and a measurement that cannot
  be compared to its own budget is not evidence.
- **M4 is known to be faster than the target VM**, and §6's risk table already
  says *"Không lấy số đo trên M4 làm chuẩn."* This does not weaken the result;
  it means the real numbers are **worse**. Say that in the report rather than
  filing it as a caveat.

Part A is otherwise accepted. Its linearity claim is not — see the response to
the handback; report the rising cost-per-binding instead of an R² over four
points.

**B5's proposal is accepted with one required change** — see the handback
response. Reusing the client token as `submission_event.event_id` needs no
migration and is a good fit. On primary-key conflict the handler must verify the
existing row's `submission_id` **and** `tenant_id` match this request before
replaying it; otherwise a colliding token returns another submission's event to
the caller. That check needs a fixture where the two rows belong to **different
tenants holding different figures**, per the authorisation-fixture rule in
`AGENTS.md`.

## The founder's approval, in writing

The `submission` state machine is **Ask first** under `AGENTS.md`. Brian asked
for this round on **2026-08-17**, in the knowledge that it adds a state. That is
the approval, and it covers **only** the `PROCESSING` state described below. Any
*other* state, transition or version effect is still Ask first.

## Measured before writing

Checked by reading the tree at `13aa41f` on 2026-08-17. If any of it is wrong,
say so and stop.

| Fact | Where |
|---|---|
| Submit cold-loads the workbook and recalculates server-side | `apps/api/src/submission/commit.service.ts:439–450` |
| `submission.state` is `TEXT` with `CHECK (state IN (...))` listing six states | `packages/db/migrations/0006_submission_workflow.sql:20` — **so adding a state is a migration** |
| The exact precedent for widening such a CHECK already exists, up and down | `packages/db/migrations/0015_export_retention.sql` — it added `EXPIRED` to `export_request` |
| The shared state machine has six states and no `PROCESSING` | `packages/shared/src/submission.ts:4–13` |
| `APPROVED → DRAFT` already declares `NEW_VERSION`; every other transition is `SAME_VERSION` | same file, lines 35–44 |
| The application service is already documented as *"Application boundary shared by HTTP now and a future pg-boss handler"* | `apps/api/src/submission/application.service.ts:46` |
| pg-boss is already wired for exports and is the queue precedent | `apps/api/src/export/queue.service.ts` (304 lines) |
| The publish contract accepts `bindings: z.array(...)` | `packages/shared/src/api-contract.ts:179, 192` — a template of any size can be published by script |
| Budget: submit including server recalc **`< 3s`, p95 `< 2s`**, and exceeding it says revisit D28 | §5b |
| Budget: **consolidating 18 units is already specified asynchronous, `< 30s`** | §5b |
| Breach trigger: *"Spike đo nạp nguội + recalc workbook cỡ thật > 2–3s → chuyển sang bất đồng bộ ngay ở Phase 1"* | §5c |

**On the ~6s figure you may have heard.** It is one submit **and** approve of a
101-binding form on a shared CI runner. Its conditions were never recorded
properly, which is half the reason for Part A. Treat it as a smell, not a
measurement, and do not quote it in your report as a baseline.

## Order matters: measure first

Part A produces the number. Part B is mandatory regardless — D28 says so — but
the number sets the timeout threshold in B4 and tells us whether the flip to
asynchronous is a Phase 1 decision or a Phase 2 one. **Do Part A first and put
its numbers in your report even if Part B runs out of road.**

---

# Part A — the slope, not the number

**The axis is bindings per form, not units.** Eighteen units do not multiply a
single synchronous request: they arrive as independent requests, and
consolidation is already budgeted asynchronous. What multiplies inside one
submit is how much workbook has to be cold-loaded and recalculated.

Build `tools/submit-benchmark.mjs` (name it what you like, put it in `tools/`):

- publishes template versions at **101, 300, 600 and 1000 bindings** through the
  real publish path — not a hand-written seed, and not by calling internals;
- issues a period, fills the inputs, and submits **once per size**, timing the
  submit request alone — **not submit + approve**, because the budget is written
  for submit;
- repeats each size enough times to report a median and a spread, and says how
  many runs that was;
- writes a committed result file with **the conditions beside the numbers**:
  machine, architecture, whether Postgres was in Docker, Node version, commit.

Report the numbers as a table and say plainly where the 3s line is crossed, if
it is. **Do not tune anything to get under it.** A measurement that fails,
reported clearly, is the good outcome here; the whole point of the exercise is
to find out before PTSC does.

If the slope is roughly linear, say so and give the coefficient. If it is worse
than linear, that is the most important sentence in your report.

## What this part must not do

No product code. No change to the calc engine. Do not "optimise" anything you
find — if you spot an obvious inefficiency in the recalc path, **write it down
and leave it**; a performance fix folded into a measurement round destroys the
measurement.

---

# Part B — the five fallbacks

## B1 — the `PROCESSING` state

*D28 fallback 1: hold the state in the model even though it passes through
instantly and the user never sees it, so that switching to asynchronous later is
a display change and not a data-model change.*

Migration **`0022`**. Follow `0015_export_retention.sql` exactly: drop the
constraint, add it back with the wider list, and mirror that in `-- down`. That
shape already passes the new `pnpm migration-check` guard — do not invent a
second way.

Two things to write into the migration's comment:

- adding a state needs **no data migration**; every existing row stays legal;
- the `down` **will refuse** if a row is sitting in `PROCESSING` at the time.
  That is correct and it is the same limitation `0015` has with `EXPIRED`. Say
  so in the comment rather than working around it.

Then add `PROCESSING` to `submissionStateSchema` and the transition table:
`DRAFT → PROCESSING → SUBMITTED`, both `SAME_VERSION`.

**The visible behaviour must not change.** `UAT.md` step 15 expects the badge to
read `Bản nháp → Đã nộp`, and it must still read exactly that. A user who sees
`PROCESSING` in the UI on the synchronous path is a defect, not a feature.

## B2 — recalc runs through the background-job path

*D28 fallback 2: the synchronous request calls the same function the queue would
call, so switching later is routing, not a rewrite.*

`application.service.ts:46` already claims this by construction. **Your job is
to prove it, not to rebuild it.** Write the test that would fail if someone
later put recalculation logic on the HTTP side of that boundary. If the claim
turns out to be false, that is a finding — report it with the line numbers
before changing anything.

## B3 — load-shed instead of failing

*D28 fallback 3: past a configured number of concurrent recalculations, queue
the work and answer "đang được xử lý" instead of failing.*

A counter, a configured ceiling, and the pg-boss path from B2. The response for
a shed request must be a **success shape carrying `PROCESSING`**, not an error —
controlled degradation, not a 5xx.

The ceiling is configuration with a default, not a constant. Pick the default
from Part A's numbers and say in the report why.

## B4 — a hard timeout with a decent message

*D28 fallback 4: the request must not hang the browser indefinitely; past the
threshold, move to `PROCESSING` and tell the user.*

The threshold comes from Part A. State it in the report with its reasoning.

## B5 — idempotent submit

*D28 fallback 5: each submit carries a token, so a retry after a flaky network
does not create a duplicate.*

**This is the one item I am deliberately not specifying a shape for**, because I
have not established which shape the model can carry, and a brief that names a
shape it did not check is the failure this project has made most often.

The requirement, stated as behaviour: **a submit retried with the same token
must not write a second `submission_event` and must not write facts twice.**
Propose the mechanism in your first message before building it. If your proposal
needs a column or a table, that is a second migration — **stop and ask**, do not
fold it into `0022`.

Note while you think: submit is `SAME_VERSION` today and creates no version, so
the duplicate-*version* risk D28 describes is not the live risk; the duplicate
*event* and duplicate *fact* risks are.

---

## Danger zones — where this round stops

`packages/db/` is a danger zone and you are briefed into it for **migration
`0022` only**. Everything else there is off limits.

**Do not touch `approve`.** `SubmissionCommitService.approve` does snapshot
pinning (D7) and the fact writes that freeze on approval (D6) — two danger zones
this round has no business in. The budget in question is submit's. A defect you
find in approve is **reported, not fixed**.

Do not touch `packages/calc-engine/`. Do not touch consolidation or roll-up.

## Out of scope — name it, do not build it

Actually switching to asynchronous submit — that is the decision the numbers
inform, and it is the founder's · a second migration for B5 without asking ·
optimising the recalc path · a new dependency of any kind, including a
benchmarking library · touching approve, export, or the grid · changing any
threshold in §5b, which is a pre-committed number and is never loosened to make
a measurement pass.

## Acceptance

- `pnpm lint && pnpm typecheck && pnpm test && pnpm migration-check &&
  pnpm licence-check && pnpm dep-check && pnpm container-licences` green.
- Part A's table in the report, with conditions beside every number, and the
  committed result file.
- Migration `0022` rolls back and reapplies — `pnpm -F @tide/db test` covers
  this, and `pnpm migration-check` must stay clean with **no new exemption**.
- Every new guard **watched red before its fix**, with the red output pasted.
  That includes B2's boundary test: break it on purpose and show it failing.
- **`UAT.md` steps 14–17 still pass by hand**, badge sequence unchanged. This
  round changes the state model underneath a screen the founder tests from; if
  you cannot run the browser, say so and I will do it.
- Say what you could not do, and say it per part.

## Machine

Part A needs PostgreSQL and, for a realistic cold load, the API. Part B's db
tests need PostgreSQL on `5432`.

**The founder's demo stack was down when this brief was written** — Docker
Desktop was not running — so `5432`, `8080`, `8081` and `9000` were free. That
can change without warning: **check before you start, and if a port is taken,
say so in your first message rather than stopping my containers.**
`deploy/delivery-test.sh` can move to another ingress port (`18080` has been
used before); `demo-up.sh` cannot.

Work in your own worktree (`tools/agent/worktree.sh new d1`), commit on your own
branch, never on `main`, and never merge.

Before handing back:

```bash
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

A forgotten dev server becomes a second `pg-boss` worker and eats jobs. That has
cost this project three rounds — and this round is the one where a stray worker
would corrupt a benchmark rather than merely annoy you.
