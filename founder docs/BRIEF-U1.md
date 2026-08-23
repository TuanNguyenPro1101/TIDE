> **Superseded by `BRIEF-F27.md` (2026-08-23).** The content below is
> reproduced there as Round 2, with a sequencing rule: it must not run
> while F27's measurements are outstanding, because `demo-up.sh` holds
> 5432 and F27 measures a statement on it. Kept for history.

# Brief U1 — three captures the last UAT could not produce, and one of them may be a defect

One round, one worktree, one branch. **This round changes no product code and
no test code.** Its whole deliverable is screenshots and a short report. If you
find yourself editing anything under `apps/` or `packages/`, stop — that is a
different round.

The 2026-08-22 UAT run (`UAT-REPORT-2026-08-22.md`) was good work and it is not
being redone. Three steps came back without usable evidence. Two of those were
my script's fault and are now fixed; one may be a real defect and nobody knows
yet.

`founder docs/UAT.md` was corrected in `d486140`. **Read the current file, not
the report's quotations of it** — steps 11, 20, 28, 29, 47, 62 and 63 all
changed.

---

## Part A — step 11, and this is the one that matters

The last run filed `uat-artifacts/11b-reloaded-draft-state.png` as evidence for
step 11 and marked it **PASS**. That file is **byte-identical** to
`04-unit-a-cashflow-march-draft-six-month-warning.png` (md5 `3286ed28…`), and it
shows **B7 empty with the warning band listing all six months** — the state
*before* anything was typed.

So one of two things is true, and the difference is the round:

1. the capture was taken at the wrong moment, and save-and-reload works; or
2. **save-and-reload loses the typed value**, and the run called that PASS.

Do step 11 exactly as `UAT.md` now writes it, on `unit-a-demo`, Đơn vị A,
`CASHFLOW_DEMO`, `Tháng 03/2026`:

- type `1000000000` into **B7**, press Enter;
- press **`Lưu bản nháp`** and record the toast text **verbatim** — the expected
  string is `Đã lưu nội dung hồ sơ.`;
- **reload the page** (a real browser reload, not a client-side navigation) and
  reopen the same row;
- capture a screenshot in which **`B7 = 1.000.000.000` and `B26 =
  5.110.998.990` are both legible**.

**If the values do not survive the reload, that is finding U1-A and it is the
most valuable thing this round can produce.** Do not retry until it passes, do
not clear site data and try again "to be sure" — capture the failure, then note
whether it reproduces a second time from a fresh login, and stop. Say plainly
which of the two readings above is true.

State in your report whether B7 stays after a reload **without** pressing
`Lưu bản nháp` first, and whether it stays after pressing it. Those are
different questions and only the second one is step 11.

## Part B — step 28, now reachable

The old step 28 asked for `DEBT_PLAN`'s pre-link state *after* step 17 had
already approved the cashflow that populates it. The last run correctly refused
to fake the precondition. It now uses a different unit instead of a reset:

- sign in as **`unit-b-demo`**, open `DEBT_PLAN · Tháng 03/2026` for Đơn vị B,
  whose cashflow submission is still `Bản nháp`;
- **B4** (`Số dư tiền cuối kỳ · từ biểu mẫu dòng tiền`) and **B6** (`Nhu cầu
  vốn bổ sung`) must be **empty**;
- **B5** may hold a number — the buffer is seeded. Do not clear it.

Then step 29 on **Đơn vị A**, whose cashflow you approved in Part A's stack or
in a fresh pass: B4 must equal that form's B26 column by column.

Two captures, named for what they show. The point is the **pair**: if B4 holds a
number on both units, the link is reading the wrong source, and that is a
finding regardless of which value looks plausible.

## Part C — step 62, optional, and it is a race

**Skipping this part is not a failure and costs you nothing in the report.**
Take it only if you still have appetite after A and B; it needs its own stack.

The last run could not reach `MIN_CASH_COMMENT_REQUIRED` because it always
submitted with a valid explanation, and with one the server accepts. The branch
is real and has been captured before —
`founder docs/p3-screenshots/recovered-draft-min-cash-banner.jpg`, 2026-08-20 —
and `UAT.md` step 62 now says how.

The mechanism, so you are not guessing: the client-side gate is driven by
`shortfallOffsets`, which the grid computes and pushes up
(`apps/web/src/features/submissions/SubmissionDetail.tsx:531`) and which starts
as an empty array (`:157`). The server always recalculates independently (R5).
The branch lives in the gap: **client does not yet know there is a shortfall,
server does.**

So: bring up a forced stack with `SUBMIT_TIMEOUT_MS=1 ./tools/demo-up.sh`, open
a `Bản nháp` cashflow submission for Đơn vị B, and press **`Gửi duyệt`
immediately on load, before the under-buffer warning band renders.** If the
client sends no comment, the server rejects and returns the submission to
`Bản nháp` with the error banner — that banner is the capture.

If you cannot win the race in a handful of attempts, **write `-not-captured` in
the filename and say how many attempts and what you saw instead.** That is a
good outcome. **Do not call the API directly to force it** — that stops being a
browser UAT, and the last run was right to refuse.

---

## What this round may not do

- No change to any file under `apps/`, `packages/`, `deploy/` or `tools/`.
- No change to `founder docs/UAT.md` — if you find another step that is wrong,
  **report it, do not fix it.** I have now had four steps wrong in one file and
  I would rather see them in a list than have them corrected silently.
- No `deploy/delivery-test.sh` run. It cannot report on any of this.
- No reset between Part A and Part B. Part B is written so it does not need one.
- Do not reuse, rename or copy any existing file in `uat-artifacts/`.

## Capture rules, and they are the deliverable

- **One capture per step, named for what is in it.** The failure this round
  exists to repair is a screenshot filed under a step it did not show.
- Before you hand back, run this and paste the output:

  ```bash
  md5 -q uat-artifacts-u1/*.png | sort | uniq -d
  ```

  It must print nothing. Two identical images means two steps share evidence,
  and at least one of them is unproven.
- Put this round's captures in **`uat-artifacts-u1/`**, not in
  `uat-artifacts/` — the previous run's set is committed and stays as it is.
- A step you cannot capture gets a file named `…-not-captured.md` saying why.
  Naming the gap is worth more than filling it with a near-miss.

## Ask first

Anything under `apps/`, `packages/`, `packages/db/src/seed.ts` · any change to
`UAT.md` · calling the API or DevTools to force a state the UI will not produce ·
a new dependency · any threshold, timeout or poll budget.

## Reporting

For each of A, B and C: what you did, what you saw, the filename of the capture,
and PASS / NOT CAPTURED. **`PARTIAL` is not available in this round** — either
the two values are legible in an image or the step is not captured. Then: what
you could not do.

If Part A fails, say so in the **first line** of your report.

Commit on your own branch; do not commit to `main`, do not merge, do not push.
Before handing back: `tools/agent/dispose.sh`, then

```bash
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

and `./tools/demo-down.sh` for every stack you started, including the forced one
in Part C.

## Machine state, measured just now

Branch from `main` as you find it. `main` is **`d486140`** — the UAT correction.
**This brief is one commit after that**, so `main` is one ahead of the revision
this line names by the time you read it. Fifteen commits are local and unpushed.

- Ports **8080, 8081, 5432, 9000, 18080 are all free.** Nothing of mine is
  holding them, so `./tools/demo-up.sh` will come up on `8080` as printed.
- No stray API or dev server. No `pgboss` client. No k3d cluster. No containers
  running; Docker daemon is up (29.6.2).
- Node **`22.18.0`** (`.nvmrc`). `demo-up.sh` uses the image's Node for the reset
  and preflight, so a host mismatch will not stop the script — but the preflight
  still checks the image's Node against `.nvmrc`.
- The derived period is the month after today. `working_calendar` ends
  `2026-12-31`; if the derived period falls past that the preflight **refuses**,
  and that refusal is correct — report it, do not extend the calendar.

**You may sign in to the demo with the seeded accounts.** The founder authorised
this on 2026-08-18 for implementing agents: `parent-demo`, `unit-a-demo`,
`unit-b-demo`, `unit-c-demo`, password as printed by `demo-up.sh`. It extends to
nothing else and to no real credential.
