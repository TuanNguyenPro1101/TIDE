# Brief P3 — the screen must stop lying while the server fixes itself

One round, one worktree, one branch. **Web only.** No API change — the data this
round needs is already on the wire, and that is checked below, not assumed.

This is the round that makes P2 visible. Everything since D3 has been about the
server recovering correctly; the unit still cannot see any of it happen.

---

## Revision and machine state

Branch from `f26ec61` plus the register commit that follows it — take `main` as
you find it. The commit adding this brief will be the next one, so `main` is one
ahead of the revision quoted here by the time you read it.

`origin/main` is `e14ad22`; **eighteen commits are local and unpushed, and CI has
never seen S4, P1 or P2.** CI is red on `e14ad22` for a defect S4 already fixed.
Not your round. Do not push.

Measured here today, 2026-08-20: `pnpm lint`, `pnpm typecheck` clean,
`pnpm -F api test` 254, `pnpm -F web test` 109.

**Machine state you can rely on — I took the founder's demo stack down before
writing this, so it is true rather than hopeful:**

- **8080, 8081, 5432 and 9000 are free.** Nothing of ours is running.
- `./tools/demo-up.sh` is yours to run, and you will need it for the browser
  leg. `./tools/demo-down.sh` reverses it.
- `pnpm -F web dev` serves on **8080** and only 8080 — it is the sole redirect
  origin the seeded Keycloak realm accepts. On 5173 login ends at
  `Invalid parameter: redirect_uri`.
- **You may open the integrated browser and sign in** with `parent-demo`,
  `unit-a-demo`, `unit-b-demo`, `unit-c-demo`; the password is printed by
  `demo-up.sh`. Throwaway local credentials on a disposable stack.

---

## What is true on screen today

Measured at `f26ec61`, not carried over from an earlier note:

- **There is no polling anywhere.** No `setInterval`, no poll loop, in
  `apps/web/src/features/submissions/` or `App.tsx`. `refreshAfterAction()`
  (`App.tsx:270`) runs exactly once after a submit.
- While `PROCESSING` the detail screen offers **no action at all** — the state
  spine shows the stage, the owner reads "Bộ phận xử lý", and export is blocked.
- The notice says *"Hồ sơ đang được máy chủ tính toán. Bạn có thể tải lại để xem
  trạng thái mới nhất."* (`i18n.ts:299`) — it tells the user to reload, and
  **`Làm mới` does not exist on the detail screen.** It exists on
  `SubmissionQueue`, `SubmissionProgressBoard` and `LiquidityReport`. Instruction
  on one screen, button on another.
- The reason a submit failed is already written, and worded well, but it lives
  in the `Lịch sử xử lý` tab and nothing brings it forward.

So after P2 the system recovers a lost submit within 120–180 seconds and **the
screen does not move**. The sentence above becomes false at exactly the moment
the system finishes fixing itself. That is what this round closes.

---

## The data is already on the wire — do not add an endpoint

`getSubmissionResponseSchema` carries `latestEvent`
(`packages/shared/src/api-contract.ts:378`), and `submissionEventSchema` carries
`failureCode: submissionFailureCodeSchema.nullable()` (`:319`). All **fourteen**
failure codes already have Vietnamese strings under `detail.submitFailure.*`
(`i18n.ts:407` for `WORKER_LOST`, and the other thirteen beside it).

**There is already one mapping from code to sentence** and this round must reuse
it rather than write a second:

```ts
// apps/web/src/features/submissions/SubmissionDetail.tsx:201-205
const eventComment = (event: SubmissionEvent): string => event.failureCode === null
  ? event.comment ?? t('common.notAvailable')
  : t(`detail.submitFailure.${event.failureCode}`, { defaultValue: t('detail.submitFailure.UNKNOWN') });
```

New i18n keys are for the banner's own chrome only — its title, its dismiss
control. **No hardcoded display strings** (D29, root rule 10); the lint rule
enforces it.

---

## Part A — poll while `PROCESSING`, and stop

**Poll the detail only.** Do **not** call `refreshAfterAction()` on the
interval: it also reloads the whole queue and clears the history panel, so a
three-second interval would turn one waiting user into a queue reload every
three seconds and blank their history tab while they read it. Reload the queue
**once**, when the state actually leaves `PROCESSING`.

Numbers, fixed here before anyone measures anything, so they cannot be tuned to
fit a result:

- **Interval 3 seconds.**
- **Stop after 4 minutes** (80 attempts) and fall back to an explicit refresh
  affordance. The reconciler's worst case is the 120-second handoff grace plus
  one 60-second scan, so 240 seconds clears it with margin. A poll with no
  ceiling is a leak with a schedule.

**Stop conditions, all of them:** the state is no longer `PROCESSING` · the
component unmounts · the selected submission changes · the ceiling is reached.
Never start a poll for a submission that is not `PROCESSING`.

Both exits matter. `PROCESSING → SUBMITTED` is the happy path and the screen
must follow it too — not only the failure.

---

## Part B — a banner when the submission comes back to `DRAFT`

When the submission returns to `DRAFT` carrying a `failureCode`, say so **on the
screen the user is already looking at**, without them opening a tab.

- Render the reason through the existing mapping above.
- It must be **dismissible**, and must not come back for the same event after
  dismissal.
- It must be announced to assistive technology. `role="alert"` is already the
  pattern in this file for the numeric-input error; follow it.
- It must appear whether the user watched the transition happen **or** arrived
  at the screen afterwards — a banner that only fires on a live transition is
  invisible to the person who switched tabs, which is most people.

**And fix the notice.** Once the screen updates itself, *"Bạn có thể tải lại để
xem trạng thái mới nhất"* is no longer true. Rewrite `detail.processingNotice`
to say what is actually happening.

---

## Scope

**Touch:** `apps/web/src/features/submissions/`, `apps/web/src/App.tsx`,
`apps/web/src/i18n.ts`, and the fixtures.

**Do not touch:** `apps/api/`, `packages/shared/`, `packages/db/`,
`packages/grid/`. If you conclude the banner needs a field the response does not
carry, **stop and say so** — that is a brief defect and naming it costs one
message. Three of the last seven rounds found something wrong in mine.

No websocket. No global polling. No new dependency.

---

## Acceptance

**Fixtures, each with a watched-red control; report each failing output
verbatim.**

1. A `PROCESSING` submission polls, and when the server answers `DRAFT` with a
   `failureCode` the banner shows that code's sentence. Control: remove the
   banner render.
2. **Polling stops.** Assert no further calls after the state leaves
   `PROCESSING`, after unmount, and after the selected submission changes. This
   is the leak test and it is the one most likely to be written weakly — assert
   the call count **stops rising**, not merely that it rose.
3. **A non-`PROCESSING` submission never starts a poll.** Without this, an
   implementation that polls everything passes every test above.
4. The happy path: `PROCESSING → SUBMITTED` updates the screen and shows **no**
   failure banner.
5. Dismissal sticks for that event.

Then `pnpm lint`, `pnpm typecheck`, `pnpm -F web test`.

**Browser leg — required this time, and reproducible.** Unlike P1 this round
changes what a person sees, and the path can be forced deterministically:

```bash
SUBMIT_TIMEOUT_MS=1 ./tools/demo-up.sh
```

`docker-compose.yml:144` reads that variable, so every submit goes through the
queue. Then, as `unit-b-demo`, submit a form whose minimum-cash comment is
missing: the server accepts it, the queue refuses it, and the submission returns
to `DRAFT` with `MIN_CASH_COMMENT_REQUIRED`. That is the same path
`deploy/delivery-test.sh` already proves server-side.

Capture **one screenshot per step, named for what is in it** — the `PROCESSING`
state, and the banner after recovery. If a step cannot be captured, name the
file `-not-captured` and say why. A screenshot filed under a step it does not
show is worse than a missing one.

**This round changes what is on screen, so it is not finished until `UAT.md`
says so.** Update the relevant section, including the corrected notice wording.
That file went five rounds out of date once and sent the founder hunting for
defects that were really my documentation.

Run `./tools/demo-down.sh` when you are done.

---

## Ask first

A change to the API contract or any server file · a new dependency · a
websocket or any transport other than the existing REST call · changing the
3-second interval or the 4-minute ceiling **to make something pass** — if either
number is wrong, say so and say why, but never quietly retune a pre-committed
threshold.

---

## Reporting

What changed, which rule IDs it relies on, every control's output, the
screenshots, and **what you could not do**. Never report success for work that
is partly done.

Before handing back, from your own worktree:

```bash
tools/agent/dispose.sh
./tools/demo-down.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

A stray dev server becomes a second `pg-boss` worker against the demo database
and has cost this project three rounds. Do not commit to `main`, do not merge,
do not push.
