# BRIEF-PoC2 — rehearse the second approval level before it goes on stage

**Revision.** `main` is `c9d6f3e`; `origin/main` is `031ec4e` with sixteen commits
local and unpushed. The demo tag **`poc-demo-1`** is commit `e375657`, and
**everything under `apps/`, `packages/` and `tools/` is byte-identical between the
tag and `main`** — I checked with `git diff poc-demo-1^{commit}..main -- apps
packages tools`, which is empty. Only documents have moved. So run at `main`; what
you observe is what the tag will do.

**Round type.** Demo rehearsal. **No product code changes.** `apps/api/src/data/`,
`packages/db/` and `packages/calc-engine/` are danger zones and out of scope; a
defect found anywhere is **reported, not fixed**.

---

## Why this round exists

PoC1 found that my demo scenario asked the parent to approve a *unit's*
submission. The product refuses that deliberately — `commit.service.ts:93`
requires the actor's entity to own the submission, and `deploy/delivery-test.sh`
proves both halves through the ingress with a watched-red condition. The scenario
was wrong, not the product.

The corrected scenario has **two approval levels**: the unit approves its own
form (A2.6, walked and passing), then the **parent approves the CONSOLIDATED
submission it owns** (A2.7). `tools/demo-up.sh:430` issues the consolidated
submission as `CONSOLIDATED:${parentEntityId}`, so ownership permits it.

**But nobody has seen A2.7 on a screen.** Putting an unrehearsed step on stage is
exactly the mistake that produced this round, and I am not repeating it one step
to the right.

## The question this round must answer

**What does the presenter actually have to do before the parent can approve the
consolidated submission, and how long does it take?**

This decides whether the demo fits its 25–35 minute budget, so it is the
deliverable — not a detail.

Specifically:

1. Can the parent submit and approve the consolidated form when **only `UNIT_A`**
   is approved, as the demo currently stands after the A2.2–A2.6 walk?
2. If not, **what exactly is required** — all three units approved? a
   consolidation refresh or pin action? something else? Name the screen action
   and the API response you saw, not your inference.
3. If all units must be approved first, **how long does walking `UNIT_B` and
   `UNIT_C` take**, measured, so I can decide whether to (a) lengthen the demo,
   (b) pre-approve `UNIT_B` and `UNIT_C` before the audience arrives, or (c) drop
   A2.7. That decision is mine; your job is to give me the number.
4. What does the consolidated form **show** at each stage — the report is said to
   print `Chờ đủ đơn vị` in place of a total while units are missing. Confirm or
   correct that on screen.

## Scope

```bash
git checkout main            # product identical to poc-demo-1, verified above
./tools/demo-up.sh
```

Walk A2.2 → A2.6 to get `UNIT_A` approved (PoC1's report records the exact inputs
that worked: `B7 = 1.000.000.000`, `B8 = 200.000.000`, `B32 = 100.000.000`, then
`120.000.000` on resubmit). Then attempt A2.7 as `parent-demo` and answer the four
questions above.

You may sign in with the demo accounts `demo-up.sh` prints — `parent-demo`,
`unit-a-demo`, `unit-b-demo`, `unit-c-demo`. That covers these accounts on this
local demo and nothing else.

**One capture per step, named for what is in it.** If a step cannot be captured,
name the file `-not-captured` and say why — that is a good outcome, and PoC1 did
it correctly four times. Put them in `founder docs/poc-demo-1-screenshots/`
alongside PoC1's, prefixed `poc2-`.

**State the conditions beside every claim about the screen:** viewport in pixels,
account, period, unit. A measurement without its conditions is an opinion.

## Then update the documents

- `founder docs/PLAN-PoC-Pilot.md` §A2 — replace the ⚠️ on **A2.7** with what you
  actually saw, including any preparatory steps the presenter must do first, and
  the measured timing from question 3.
- `founder docs/UAT.md` — add an execution-record row for this walk, and correct
  any step that describes the consolidated path wrongly. **Preserve the 1..63
  numbering.**

## The period filter — read this before you touch it

The founder asked for the progress board's period filter to be "fixed" because it
opened on an empty period during PoC1. **I looked, and it is not broken.**

`SubmissionProgressBoard.tsx:55` defaults to `options[0]`, and
`issuance.repository.ts:132` orders periods by `MIN(event.at) DESC` — most
recently *issued* first. `demo-up.sh` issues `2026-03` first and the derived
period second, so the board correctly opens on the derived period, which is
genuinely empty because the demo's work happens in `2026-03`. The board is
telling the truth.

A better default — "the most recent period that has activity" — needs the period
list to carry activity data it does not have today, which means changing
`apps/api/src/data/issuance.repository.ts`. **That is a danger zone and it is not
this round.**

So in this round: **change nothing.** The scenario already handles it — A2.10 says
the presenter switches the filter to `2026-03`. Confirm on screen that switching
the filter shows the approved work, capture it, and say how many clicks it takes.
If you believe the default is genuinely wrong for real users rather than for this
demo, **say so in your report with the reason** and I will open a proper round for
it.

## Hard bans

- No product code, config, seed, migration, dependency or threshold change.
- **No `.xls*` file and no export artefact may be committed.** Check
  `git status --short` before committing and again after.
- Do not `git push`, do not merge, do not commit to `main`, do not move or
  re-point the `poc-demo-1` tag.
- Do not run `deploy/delivery-test.sh` — it binds 8080 and `demo-up.sh` is there.

## Machine state, measured just now

- **Free:** no containers; 5432, 8080, 8081, 9000 all unbound; one worktree, the
  primary checkout, on `main` at `c9d6f3e`; no k3d cluster; no stray API process.
- **`demo-up.sh` binds 8080, 5432, 8081 and 9000 and cannot be moved** — the
  seeded Keycloak realm accepts only 8080 as a redirect target.
- Run from the **primary checkout**, as PoC1 did, because the demo is what the
  founder will show. `dispose.sh` refuses to run there; clean up with
  `./tools/demo-down.sh`.
- Node **`22.18.0`** (`.nvmrc`).

## Before you hand back

```bash
./tools/demo-down.sh
git status --short          # only UAT.md, PLAN-PoC-Pilot.md, the report, captures
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

Commit on your own branch. Report: the four answers, the measured timing, one
capture per step, every document change, every defect found and **not** fixed,
and **what you could not do**.
