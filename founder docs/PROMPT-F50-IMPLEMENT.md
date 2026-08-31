Implement `founder docs/BRIEF-F50.md` on `main`, **version 2**. Read the brief
in full before writing anything; it is the specification and this prompt only
tells you how to run the round.

Model: **terra**. Work in your own worktree —
`tools/agent/worktree.sh new f50-drain-knob` — on your own branch. Never commit
to `main`, never merge, never push.

Before you start, read `AGENTS.md` and `apps/api/AGENTS.md`. The brief is v2
because a review returned nine blockers against v1 and every one held on the
source; if you find a tenth, that is the protocol working — say so.

## What this round is

F49 found that the largest interval in a queued submit is not the recalculation
but a two-second poll. F50 decides which configuration removes that wait, what
it costs at idle, and what admission ceiling the gate then needs **with the
queued path proven to have been exercised**.

Three parts and a product change, all specified in the brief:

- **Part A** — six library arms (A0–A5) over two scenarios, plus a live
  `updateQueue` upgrade control against a real database.
- **Part B** — the structural baseline, one screening point per viable arm on
  the real product path, then the admission {2, 3, 4} sweep.
- **Part C** — a counted 60-second idle window for the swept arm and for the
  defaults, with a negative control on the counter.

## The five things most likely to go wrong

**One — the notify arm silently does nothing if you only call `createQueue`.**
Its SQL is `ON CONFLICT DO NOTHING` (`plans.js:523`). Call `createQueue` **and**
`updateQueue`. The live upgrade control in Part A is what proves this works; an
assertion that the argument reached pg-boss is exactly the test that would pass
while the behaviour is absent.

**Two — Part A's handler must be asynchronous.** Await a timer for the 800 ms.
A busy loop blocks the same event loop that has to send jobs and receive NOTIFY
callbacks, and S2 becomes unimplementable. Witness an empty fetch entering its
sleep before enqueueing in S1, insert S1's four jobs atomically, and in S2
enqueue job *n+1* 200 ms into handler *n* — separately, one per iteration.

**Three — `f49.ts` exports nothing and runs `main()` on import** (`:898`). The
brief authorises extracting its reusable helpers into a shared module with
`f49.ts` left as a thin entry point running the same measurement. Do not import
`f49.ts` directly and do not change what F49 measures.

**Four — `verifyF49Wave` does not require a queued observation.** That check is
in `verifyFiveWayResults` (`f37-verifier.ts:263-277`). Write the F50 wave
validator the brief specifies, or the sweep can silently reproduce F49's
admission-5 mistake, which is the whole reason the sweep exists.

**Five — the constructor change breaks eight call sites in five files.** They
are listed in the brief. Pass an explicit object holding today's values at each
one; **do not give the constructor parameter a default value**, because a
default there plus a default in the zod schema is one rule with two copies.

## Pre-committed, and not negotiable

Every band, every prediction and the arm-selection rule are fixed in the brief
before any number exists. **Do not adjust one after a measurement.** A refuted
prediction reported as refuted is a good outcome and the round says so.

The gate — `p95 < 2,000 ms`, `max < 3,000 ms` — predates this round and is not
yours or mine to move.

Three specific traps the brief already names, repeated because they are silent:
`z.coerce.boolean()` parses `'false'` as `true` (use the enum-and-transform
shape given); `installF49ClientQueryClock` has no counter and cannot measure
Part C (build a filtered one with its negative control); and A5's four jobs go
`active` together, so its expiry margin needs receipts rather than an assumption.

## Rulings, not stalls

For ordinary ambiguity, decide and record it in the session report:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`. A wrong
ruling costs one visible, reversible thing. A round parked on a question I could
have answered costs the whole round.

**Stop and ask** only for the brief's **Ask first** list, for a danger zone
(`packages/db/`, `apps/api/src/data/`, `packages/calc-engine/`, consolidation,
the submission state machine, `audit_log`), or where the brief contradicts
itself or `AGENTS.md`. A correct stop is the protocol working and the cost is
mine, not yours.

A defect found in a danger zone is **reported, not fixed**.

## Watched red

Every wiring control ships having been seen to fail: break it deliberately,
watch the red, restore it, and record each negative in the report. They must be
`.test.ts` files vitest collects — not scripts with a `main()`. A guard that is
never run is not a guard, and that lesson cost this project four months.

## Machine

Free right now, and I checked rather than assumed: nothing listening on 5432,
8080, 8081, 9000 or 15432, `docker ps` empty, one worktree.

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v
```

It must print `v22.18.0`, in **every** shell including any background job's.
Bring up your own Compose PostgreSQL from your worktree; F49 used
`127.0.0.1:15432` and it is free. You need no cluster, no Docker socket beyond
Compose, no git history and no credential. If something is nonetheless blocked,
say so plainly rather than working around it — a blocked step is my debt.

## Before you hand back

```bash
pnpm lint && pnpm typecheck && pnpm -F api test
```

Then, from your worktree:

```bash
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

and the `pgboss` client-address query from `AGENTS.md`. One address is correct;
two means a stray process is eating your jobs. Never set `TIDE_KEEP_CLUSTER=1`
or `TIDE_KEEP_IMAGES=1`.

## Deliverables

- The eleven-file product change, defaults identical to today's.
- The F49 helper extraction, with F49's behaviour unchanged.
- New `f50*` measurement and control files.
- `founder docs/REPORT-F50.md` — the machine-readable block first, exactly the
  field list in the brief, then the prose sections it names.
- `founder docs/F50-results/f50-measurement.json` — the raw artifact.
- **What you could not do**, in those words, at the end of the report.

Report what changed, which rule IDs it relies on, and never report success for
work that is partly done.
