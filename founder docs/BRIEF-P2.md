# Brief P2 — a replay must never report a handoff that did not happen

One round, one worktree, one branch. **Two parts, and they must ship together**
— Part A's correctness depends on Part B's guard, and the reason is spelled out
below.

---

## Revision and machine state

Branch from `6f43d35`. The commit adding this brief will be the next one on
`main`, so `main` is one ahead of the revision quoted here by the time you read
it. P1 (`7f963df`) landed just before and is web-only; it does not touch
anything in this round.

`origin/main` is `e14ad22`; thirteen commits are local and unpushed. **CI is red
on `e14ad22` and has still never seen S4 (`7f3687a`), the fix for it.** Not your
round — do not try to fix it, and do not push.

Measured here today, 2026-08-20: `pnpm lint`, `pnpm typecheck` clean,
`pnpm -F api test` 248, `pnpm -F web test` 109.

**Machine state you can rely on**, and I made it true before writing this:

- **PostgreSQL is up on 5432** and the API integration tests need it. Each
  integration file creates its **own** private database via
  `apps/api/test/support/test-database.ts` and drops it afterwards, so it does
  not touch the demo data. `pnpm -F api test` works as-is.
- Ports **8080, 8081, 5432, 9000** belong to the founder's demo stack. **Do not
  stop it.** You do not need 8080 for this round.
- The delivery test can be moved with `TIDE_INGRESS_PORT=18080` if you want it,
  but it is **not** required here — see Acceptance.
- Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

---

## The decision is already taken — do not redesign it

The founder chose on 2026-08-20: **extend S4's rule to every replay site.** Not
a transactional outbox. An outbox would close the crash-between-two-commits case
completely, and it remains the eventual shape, but it is a new table in
`packages/db` — a migration, a danger zone, and a new moving part during a
period we need stable. The reconciler bounds the damage meanwhile.

So: **do not propose an outbox, do not add a table, do not change the
reconciler, and do not touch `SUBMIT_PROCESSING_HANDOFF_GRACE_MS`.** S3's grace
and S4's timeout branch are correct and stay.

---

## Part A — F12: three replay sites, one of them reachable from the real UI

`claimProcessing` returning `REPLAYED` proves only that a `PROCESSING` claim was
committed at some point. It says nothing about whether a worker owns the work.
S4 fixed exactly one of the three places that act on it.

The three consumer sites, all of them:

| Site | State today |
|---|---|
| `submit-coordinator.service.ts:108` | **Fixed by S4** — reads durable state, enqueues when `PROCESSING` |
| `submit-coordinator.service.ts:189` | Load-shed path. Returns without ensuring a job |
| `commit.service.ts:948` | Inside `SubmissionCommitService.submit()`. Returns without ensuring a job |

**The third is the reachable one, and it is reachable from the product, not
just from a probe.** The SPA keeps one idempotency token until the submission
actually reaches `SUBMITTED`:

```ts
// apps/web/src/App.tsx:317,323
submitIdempotencyKey.current ??= globalThis.crypto.randomUUID();
…
if (action.submission.state === 'SUBMITTED') submitIdempotencyKey.current = null;
```

That is D28 hedge 5 working as designed. It also means the real sequence is:

1. Unit submits. The claim commits `PROCESSING`. `enqueue` throws — a database
   blip, a queue restart — and the user gets **503**.
2. The unit clicks Nộp again. **Same token.** The submission is `PROCESSING`, so
   `SubmissionSubmitCoordinatorService.submit()` takes the non-`DRAFT` branch at
   `:165-172` and delegates to `commit.submit`, which replays at `:948` and
   returns.
3. The unit gets **HTTP 201** and a `PROCESSING` event. **No job exists.** The
   screen sits on "Đang tính toán" until the reconciler recovers it 120–180
   seconds later — and the screen does not even show that, which is P3's round.

**What the fix must do.** Put the durable-state check in **one** place in the
coordinator and call it from every site, replacing S4's inline copy at `:108`:

> read the submission's durable state; if it is `PROCESSING`, hand the job to
> the queue; otherwise do nothing.

**It belongs in the coordinator, not in `commit.service.ts`.**
`SubmissionCommitService` has no queue dependency and must not acquire one —
that boundary is why site 3 is fixed by wrapping the delegation at `:165-172`,
running the check after a successful `commit.submit` whose pre-call state was
`PROCESSING`. Keep S4's existing behaviour of returning `{ ...result, event:
null }` when the state is `SUBMITTED`; there is a precedent for that shape at
`commit.service.ts:517-523`.

**No new state transition.** Adding one is Ask-first and this round has not
asked. If you conclude the fix needs one, stop.

---

## Part B — F13: `send()` returning `null` is not proof of ownership

`SubmissionSubmitQueueService.enqueue` treats every `null` from `boss.send` as a
successful replay (`submit-queue.service.ts:91-108`). That is wrong, and I
confirmed it against real pg-boss `12.27.0`: for a job that reached **`failed`**,
`send` with the same id still returns `null`, the row stays `failed`, and
`fetch` returns nothing. Nobody owns anything.

**Why this must land in the same round as Part A.** Part A adds calls to
`enqueue` for submissions that may already have a job. When that job is
genuinely live, `send` returns `null` and the correct answer is "already owned,
do nothing" — so Part A *depends* on `null` being interpreted correctly. Ship
Part A alone and you have built a path whose success case is a silent no-op.

**What the guard must do.** On `null`, inspect the existing job and distinguish:

```ts
// pg-boss 12.27.0
getJobById<T>(name: string, id: string): Promise<JobWithMetadata<T> | null>
// JobWithMetadata.state: 'created' | 'retry' | 'active' | 'completed' | 'cancelled' | 'failed'
```

- **live** (`created`, `retry`, `active`) → a worker owns it. Log the replay.
  This is the normal, expected case.
- **anything else** → no worker owns this. **Do not log it as a handoff.** Emit a
  distinct event at error level and let the existing reconciler recover the
  submission. Do not invent a second job id, do not retry with a derived key,
  and do not weaken idempotency (D28 hedge 5) — one token still means at most
  one job.

**There is already a second copy of the liveness rule**, and this round is where
it forks if you are not careful: `reconcilePendingSubmissions` filters
`created | retry | active` at `submit-queue.service.ts:188`. **Extract that
predicate into one place and use it in both**, rather than writing the list
twice. This repository has been bitten three times by a rule living in two
places and only one being repaired.

`BossClient` in that file is a hand-written structural interface; add
`getJobById` to it with the signature above.

---

## Acceptance

**Fixtures, each with a watched-red control. Report the failing output
verbatim for every one.**

Part A:

1. A claim commits, `enqueue` throws, then a **same-token** retry arrives while
   the submission is `PROCESSING`. Assert the retry results in exactly **one**
   job handed to the queue, and that the response still carries the original
   claim event. Control: revert the site-3 fix — must go red.
2. The load-shed replay at `:189`, same shape. Control: revert that site alone —
   must go red. *(If one control reddens both fixtures, your fixtures are not
   site-specific; make them so.)*
3. **The other direction**, and it is not optional: a replay whose submission is
   already `SUBMITTED` must **not** enqueue. S4's existing test
   `returns success when the timed-out inline transaction has already submitted`
   covers this for site 1 — make sure it still passes and add the equivalent for
   the new sites. A fix that enqueues unconditionally would otherwise pass
   everything above.

Part B:

4. `send` returns `null` and the existing job is `active` → treated as owned,
   logged as a replay, no error.
5. `send` returns `null` and the existing job is `failed` → **not** logged as a
   handoff, distinct error-level event. Control: make the liveness predicate
   accept `failed` — fixture 5 must go red.
6. **One test against real pg-boss, not a mock.** The mocked-`send` fixture from
   S4 (`submit.fallbacks.test.ts:266`) cannot see job state, so nothing in CI
   would notice if a pg-boss upgrade changed these semantics — and this round is
   making that behaviour load-bearing. Use the private-database helper at
   `apps/api/test/support/test-database.ts`; assert `send` returns `null` for a
   `failed` job and that a **different** id still enqueues, which is the control
   that proves `send` is not simply broken. **If pg-boss cannot create its schema
   in a test database without extra privileges, stop and report it** — do not
   grant anything to make it work. A grant added to make a test pass is a
   finding, not a fix.

Then: `pnpm lint`, `pnpm typecheck`, `pnpm -F api test` all green.

**No delivery-test run is required.** Its queued-submit legs already cover the
happy paths and they do not reproduce these interleavings; the fixtures are the
instrument here. If you run it anyway, use `TIDE_INGRESS_PORT=18080`.

Nothing in this round changes what is on screen, so `UAT.md` does not move. If
you find something that does, say so.

---

## Ask first — stop rather than decide

A new state transition · a new table, column or migration · a change to the
`submission` state machine · a change to `audit_log` · a new dependency · a
second job per idempotency token · anything that requires a database grant.

A correct stop costs one message and is the behaviour we most want. The brief
being wrong is a normal outcome — three of the last six rounds found something
wrong in mine.

---

## Reporting

What changed, which rule IDs it relies on, every control's output, and **what
you could not do**. Never report success for work that is partly done.

Before handing back, from your own worktree:

```bash
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

A stray dev server becomes a second `pg-boss` worker against the demo database
and has cost this project three rounds. Do not commit to `main`, do not merge,
do not push.
