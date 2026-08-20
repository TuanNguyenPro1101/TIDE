# Brief P1 — an older autosave must never overwrite a newer one

One round, one worktree, one branch. **Web only.** No API change, no schema
change, no danger zone.

This is the first of the pilot-hardening rounds and it is first on purpose: it
is the only known defect that can put a **wrong number into an approved
report**, with nothing on screen to suggest anything went wrong.

---

## Revision and machine state

Branch from `2d4b000`. The commit that adds this brief will be the next one on
`main`, so by the time you read it `main` is one ahead of the revision quoted
here; nothing else is expected to land before your branch.

`origin/main` is `e14ad22` and seven commits are local and unpushed. **CI is red
on `e14ad22` and has never seen S4 (`7f3687a`), which is the fix for it.** That
is unrelated to this round — do not try to fix it, and do not push.

Measured here today, 2026-08-20: `pnpm lint`, `pnpm typecheck` clean,
`pnpm -F api test` 248, `pnpm -F web test` 107.

**Ports 8080, 8081, 5432 and 9000 are held by the founder's demo stack.** Do not
stop it. **You do not need them**: this round's proof is a unit fixture, and
`pnpm -F web test` needs no Docker and no dev server. See "Why there is no
browser leg" below.

---

## The defect

Three links, all confirmed by reading. Any one of them alone is harmless.

**1 — the batcher does not serialise.** `flush()` calls `onFlush` and returns;
nothing tracks whether the previous flush is still in flight
(`packages/grid/src/batch.ts:44-53`).

**2 — the call site replaces the in-flight promise instead of chaining it.**

```ts
// apps/web/src/features/submissions/GridWorkspace.tsx:379
pendingSaveRef.current = request;
```

so `pendingSaveRef` holds only the **newest** request, and the flush the submit
awaits returns exactly that (`:413-415`).

**3 — the server upsert is last-arrival-wins**, with no comparison against
`updated_at` (`apps/api/src/data/submission.repository.ts:1532`). Whichever
request commits last wins the cell. **This is a danger zone and is out of scope
for this round** — see "Out of scope".

Put together: autosave A goes out with the value at debounce time. The user
corrects the same cell and submits. The explicit flush issues B; the submit
awaits B only; A commits after B; the server recalculates — correctly, per R5 —
from a draft holding **A's stale value**. The screen shows the corrected number.
Nothing errors.

There are **two** callers of the flush, `transition('SUBMITTED')` at
`SubmissionDetail.tsx:220` and `saveDraft` at `:226`; both inherit this, and
both are fixed by one change at the call site. There is a **third** flush with
no owner at all: the cleanup effect in `useSubmissionCellBatch` calls
`batcher.flush()` on unmount and on a `submissionId` change
(`packages/grid/src/batch.ts:97`), and nothing awaits the request it starts.

---

## What the fix must do — and the half-fix to avoid

**Read this twice.** There are two separate problems here and fixing only the
first leaves the defect alive:

- **(a) the submit does not await every in-flight save.** Chaining
  `pendingSaveRef` fixes this.
- **(b) two saves are in flight at once and can land out of order.** Chaining
  what you *await* does **not** fix this. If A and B were both already sent, A
  can still commit after B no matter who awaits what.

So the requirement is: **a flush must not issue its request until the previous
one has settled.** Serialise the *sending*, and let `pendingSaveRef` be the tail
of that chain so awaiting it awaits everything.

Three properties the implementation must keep, because the current code has them
and they are easy to lose while chaining:

1. **A failed save must not poison the chain.** The next flush must still be
   sent. Today a failure sets `saveError` and rethrows; keep the user-visible
   error behaviour as it is.
2. **No unhandled rejection.** That is what `void request.catch(...)` at
   `:381-382` exists for. Whatever shape you end up with must keep that
   guarantee — a test that logs an unhandled rejection is a failing test.
3. **`flushBatch()` followed by reading the ref must still capture the batch
   just flushed** (`:413-415`). `flush()` is synchronous today and the call site
   depends on that ordering.

Serialising means a slow save delays the next one. That is intended and it is
invisible: the debounce is 4 s.

---

## Scope

**Touch:** `apps/web/src/features/submissions/GridWorkspace.tsx`, and the
fixtures.

**Do not touch:**

- `packages/grid/src/batch.ts`. The batcher's contract is "call `onFlush` with a
  batch"; the ordering of the resulting network calls belongs to the consumer,
  and there is exactly one consumer (`GridWorkspace.tsx:361`). Changing the
  package's prop API for a single call site is the wrong shape (D47).
- `apps/api/`, `packages/db/`, `packages/shared/`. **The server-side guard on
  the upsert is a separate, already-taken decision**: the founder chose the
  web-only scope on 2026-08-20, because it closes the real user — one person,
  one tab, typing and then submitting. Two tabs editing one submission remains
  open and recorded. If you believe the web fix is insufficient *for the
  single-tab case*, stop and say so rather than reaching into the API.

---

## Acceptance

**The fixture is the deliverable, and it must reproduce the interleaving, not
the outcome.** Assert, in `apps/web/test/GridWorkspace.test.tsx` beside the
existing autosave cases:

1. Edit a cell, let the 4 s debounce fire → request A is issued.
2. While A is unresolved, edit the same cell again and trigger the explicit
   flush. **Assert `patchDraftCells` has still been called only once** — B must
   not be in flight beside A. This is the assertion that encodes (b), and it is
   the one that matters.
3. Resolve A. Assert B is then issued, carrying the newer value.
4. Assert the promise the submit awaits does not settle until **both** have.

**Two watched-red controls, both required.** A single control cannot tell a real
fix from a half-fix here:

- **Control 1 — the original defect.** Restore `pendingSaveRef.current =
  request` and run. Report the failing assertion verbatim.
- **Control 2 — the half-fix.** Implement it so the *awaits* are chained but the
  *sends* are still concurrent (issue both requests immediately, chain only the
  promise the submit waits on). **This must also go red.** If it stays green,
  your fixture is testing (a) and not (b), and the round has not done its job —
  fix the fixture before continuing.

Restore the source after each control and say so in the report.

Then: `pnpm lint`, `pnpm typecheck`, `pnpm -F web test` — all green, including
the existing `serializes a formatted B11 edit and a reason-only change as one
numeric patch`, which must not be weakened to accommodate the change.

**Why there is no browser leg.** A browser cannot demonstrate a race that needs
a slow response; forcing one would prove less than the fixture and cost a round
trip. Nothing about this change is visible on screen, so `UAT.md` does not move
either. If you find something that *is* visible, say so — that would mean the
change is bigger than this brief thinks it is.

You may open the integrated browser and sign in with the demo accounts
(`parent-demo`, `unit-a-demo`, `unit-b-demo`, `unit-c-demo`, password printed by
`demo-up.sh`) if you want a smoke check — but the founder's stack holds 8080 and
you must not stop it, so treat this as optional and do not spend a round trip on
it.

---

## Ask first

Stop and ask rather than deciding alone if you conclude that any of these is
needed: a change to `packages/grid`'s exported API · a change to the API
contract in `packages/shared` · anything in `apps/api/src/data/` · a new
dependency.

A correct stop costs one message. It is the behaviour we most want and the brief
being wrong is a normal outcome, not a failure on your part.

---

## Reporting

Say what changed, which rule IDs it relies on, both control outputs, and **what
you could not do**. Never report success for work that is partly done.

Before handing back: `tools/agent/dispose.sh` from your own worktree, and check
that no dev server of yours is still running —

```bash
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

Do not commit to `main`, do not merge, do not push.
