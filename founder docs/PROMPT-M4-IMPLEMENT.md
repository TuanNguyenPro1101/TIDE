Implement `founder docs/BRIEF-M4.md`, **version 2**. Read the brief in full
before writing anything — including its **Changed from v1** section, which
records nine faults a review found in v1 and the evidence for each. It is the
specification; this prompt only tells you how to run the round.

Work in your own worktree — `tools/agent/worktree.sh new m4-objective-register`
— on your own branch. **Never commit to `main`, never merge, never push.**

Before you start, read `AGENTS.md`, `packages/db/AGENTS.md`,
`apps/api/AGENTS.md`, `apps/web/AGENTS.md`, and §1.1, §2 and §4.2 of
`founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`.

## What this round is

The registration form. A unit opens it, types up to a hundred objectives with
dropdowns on the level and measure columns, and presses *Gửi duyệt*; the server
refuses a part-filled row, a duplicate code and a malformed code, and warns —
without blocking — about an objective not linked to a TCT-level one.

Six tasks, six commits. **Tasks 1, 2 and 3 touch `packages/db/src/seed.ts`**, a
danger zone, and get a line-by-line founder review. There is no migration:
everything the design needs is already in the schema.

The projection into the `objective` collection is **not** this round. If you find
yourself writing a `record` row, stop.

## Read the machine-state section before you start anything

**5432 is taken** by an unrelated container that is not this project's and that
you must not stop. Bring PostgreSQL up on another host port with the override
the compose file already provides:

```bash
POSTGRES_HOST_PORT=15432 docker compose up -d postgres
```

`pnpm demo:reset` does **not** leave a web server anywhere — Task 4's hand-walk
uses `./tools/demo-up.sh`, which serves the SPA on 8080 and prints the logins.
The brief says both of these; v1 was wrong about both.

## The six things most likely to go wrong

**One — reaching for 800 hand-written binding declarations.** One band pair does
it: a ROW `dimTupleId` axis holding the empty tuple a hundred times, crossed
with a COLUMN `indicatorId` axis of eight. Axis values need not be distinct and
the expander steps the address by index. Eight hundred declarations would also
put the publish document over Express's 100 KB body limit — measured at 287,987
bytes — so the real HTTP path would 413 while a fixture calling `BindingService`
directly stayed green.

**Two — a fixture that cannot see the wrong dropdown, or the missing cell.**
Four MEMBER columns point at four different dimensions; assert each against
**its own**. And assert the whole 100×8 `(cellRef, indicatorCode)` matrix, not
samples: publish validates only cell existence and address uniqueness, so a
missing required cell plus an unrelated extra binding passes an
exact-total-plus-samples check.

**Three — the blank row.** A unit with 20 objectives leaves 80 rows empty. The
part-filled rule must not refuse a wholly blank one, and the TCT-link detector
must not flag one. Those are the two controls and they stay green throughout.
Note the brief expects the blank-row control to **pass before you write
anything** — do not treat that as a broken test.

**Four — the demo guards, which are four call sites and not one.**
`tools/demo-preflight.mjs` checks both `isExpectedResetResult` and
`expectedTemplates`, and neither `demo-reset.sh` nor `demo-up.sh` issues
anything but the two monthly forms. The register is issued **once, for
`YEAR 2026`**, not per month. Extend those guards, keep them exact, and never
turn an exact count into a lower bound.

**Five — absorbing the extra dossier.** Issuance adds a `CONSOLIDATED` target
unconditionally, and a consolidated register is meaningless. You are **not**
fixing that this round; you are measuring it. Fill `M4_ISSUED_KINDS` from the
real response so the founder sees it in writing.

**Six — a Vietnamese message with an unfilled placeholder.** M1b shipped one
interpolating `{{cell}}` while the error carried `cellRef`, so literal braces
reached the user's screen with 529 tests green. Nothing compares a message's
placeholders against the params of the error carrying it. Render each message
with the exact params your throw site supplies and paste the result.

## Rulings, not stalls

Decide ordinary ambiguity and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`, in the
session report.

Stop for the brief's **Ask first** list, for anything that would write a
`record` row, for anything that would change `issuance.repository.ts` or the
issuance contract, and for a contradiction between the brief and `AGENTS.md`.
Stop also if `POST /issuances` refuses a `YEAR`-grain period — the brief flags
that as unverified, and the published template still stands as a deliverable.
A correct stop is the protocol working; say so plainly.

## Before you hand back

```bash
pnpm lint && pnpm typecheck
pnpm -F @tide/db test
pnpm -F api test && pnpm -F web test
pnpm migration-check
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Run those last two **without a pipe** — `stray-processes.sh` enumerates by
working directory and counts the pipeline it is invoked through, so
`dispose.sh | tail` reports a false stray.

Report the acceptance block filled in verbatim including `M4_OUTCOME`, every
watched-red paste, `M4_ISSUED_KINDS` verbatim from the response, the rendered
Vietnamese messages, every `Ruling:` line, and **what you could not do**. Never
report success for work that is partly done, and set `M4_OUTCOME=BLOCKED`
rather than `PASS` if you stopped.
