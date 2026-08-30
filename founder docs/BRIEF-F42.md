# BRIEF F42 — prove B2 on the two paths where being wrong is unrecoverable

**Version 1.** Equality round. No timing gate, no product source change.

## Revision

Written against `2d7f550` on `main`; the commit adding this v1 sits on top.
Identity is internal — header, this section and any changelog must agree, and
`pnpm brief-check` enforces it. Confirm
`git diff 2d7f550..HEAD -- apps packages deploy` is empty before starting; stop
only if product source moved or this document disagrees with itself.

## The two quantities

- **What we want to learn:** can candidate B2 be wrong in a way that writes a
  wrong figure into an approved record?
- **What we will measure:** whether B2 and the product resolver return
  **identical** results on the two inputs no measurement has yet used — a
  consolidated submission resolving pinned children, and a snapshot-pinned read.
- **What makes them the same:** `commit.service.ts:440` and `:1050` materialise
  through the same `BindingService` the detail path uses, so a divergence there
  is not a display defect. R5 makes the server recalculate into approval and R6
  makes the result immutable, so a wrong value is written and cannot be edited.
  This round has no timing gate: correctness is the whole question.

## Why this round exists

Every equality proof B2 has passed — F40's three fixtures, F41's two statistics
states — ran with **`entity_scope.snapshot_id` NULL and
`consolidatedSubmissionId` NULL**. Verified from the artifacts: no measured input
manifest carries a consolidated submission id, and F41's manifest records
`watermarkPolicy: "fixed-clock"` with no snapshot.

Both of those select branches B2 rewrites:

- `binding.repository.ts:667` — inside `coarse_candidates`, the visibility test is
  `fv.valid_from <= es.fact_watermark OR (es.snapshot_id IS NOT NULL AND
  fv.snapshot_id = es.snapshot_id)`. **The right-hand side has never been
  taken.** A candidate that dropped it entirely would have passed every fixture
  so far.
- `binding.repository.ts:479` — `pinned_children` feeds `entity_scope` only when
  `consolidatedSubmissionId` is not null, so the pinned `fact_watermark` and
  `snapshot_id` a consolidation reads by have never reached the coarse branch.

A fixture that cannot tell the right answer from the wrong one is not a fixture,
and for these two branches we do not currently have one.

## What to build

Conditions as in F37 R2 through F41: Node `22.18.0`, ARM64, PostgreSQL `17.10`
in a worktree Compose service on `127.0.0.1:15432`, 18 entities, period
`2026-03`. B2's recipe is in `founder docs/F40-results/summary.json` under
`variantManifest.B2`; take it from there. Reuse F41's measurement-local
repository decorator (`resolve-bindings.f41.ts`) rather than rewriting it.

Two fixtures, and **each must be shown to exercise the branch it is named for**
before any equality claim is made.

### Fixture P — snapshot-pinned read

An `APPROVED` submission whose read carries a non-null `snapshot_id`, holding a
binding with **no fact at its own period and a fact at an ancestor period**, so
the coarse branch emits.

**The decoy has to have something to hide.** Seed one ancestor-period fact whose
`valid_from` is **after** the pinned `fact_watermark` but whose `snapshot_id`
**matches** the pinned snapshot. The watermark half of the predicate hides it;
only the snapshot half returns it. Assert the product resolver returns it, and
that B2 returns the same. A B2 that lost the snapshot half now differs, and
without this row it would not.

### Fixture C — consolidated resolution over pinned children

A `CONSOLIDATED` submission with its children `APPROVED` and pinned through
`consolidation_input`, per D65. At least one child binding must reach the coarse
branch, and at least one pinned child fact must be visible **only** through its
child's `snapshot_id` — the same trick as Fixture P, one level down.

**D65 is a boundary, not a nuisance:** the consolidated submission may only exist
once every child is approved. Build it through the product path
(`refreshConsolidationInputs`), not by writing `consolidation_input` rows by
hand, or the fixture proves something the product cannot produce.

### Both fixtures also carry the void semantics

Reuse F40's `voidNewest` and `voidTie` bindings inside each fixture. B2 preserves
"newest by `(valid_from DESC, fact_id DESC)`, then not void", and that rule has
to hold under pinning too — a snapshot-pinned read that picks the wrong newest
row writes a wrong approved figure, which is the exact failure this round exists
to rule out.

## Pre-committed criteria — fixed before any measurement

**Equality is the only gate.** Compare the resolver's FACT and PERIOD rows after
one shared mapper, as sorted canonical JSON with a SHA-256 witness per side, for
main and B2, on each fixture.

```
F42_P_BRANCH_EXERCISED=YES | NO
F42_P_EQUALITY=PASS | FAIL | NA
F42_C_BRANCH_EXERCISED=YES | NO
F42_C_EQUALITY=PASS | FAIL | NA
F42_VOID_SEMANTICS=PASS | FAIL | NA
F42_VERDICT=B2_SAFE_ON_THESE_PATHS | B2_DIVERGES | INCONCLUSIVE
```

- `BRANCH_EXERCISED=NO` forces `EQUALITY=NA` and `F42_VERDICT=INCONCLUSIVE`.
  **A green equality over a branch that never ran is the failure mode of this
  round**, and it must be impossible to report one.
- `B2_SAFE_ON_THESE_PATHS` requires both branches exercised, both equalities
  passing, and the void semantics passing.
- Any divergence is `B2_DIVERGES`, and that is a **good** outcome delivered
  early: it stops a wrong figure reaching an immutable record.

The verdict authorises nothing. Putting B2 into `binding.repository.ts` remains
**Ask first** whatever this round finds.

## Controls

1. **The pinned branch actually ran.** Assert at least one resolved coordinate in
   Fixture P was returned via the snapshot half — the row seeded after the
   watermark. Red case: remove that row and watch `BRANCH_EXERCISED` report `NO`
   rather than the equality report `PASS`.
2. **The consolidated branch actually ran.** Assert at least one value came from
   a pinned child through `pinned_children`. Red case: resolve the same fixture
   without `consolidatedSubmissionId` and watch the assertion refuse.
3. **The coarse branch emits in both fixtures.** Assert a non-zero `#N/A` count
   before comparing anything. Red case: remove the ancestor-period fact and watch
   it refuse.
4. **Equality can see a wrong answer, under pinning.** Red-case the
   `EXISTS(non-void)` decorator and the tie ordering **reversed to `fact_id ASC`**
   — reversed, not dropped, because a dropped tie-break leaves the row
   unspecified and PostgreSQL may still answer correctly, which is an inert
   break. Assert the target cell moves, not merely that equality failed.
5. **Same input, both sides.** Every observation records the resolver input
   witness and the executed SQL hash; main must be
   `659369e6…88ade712dd029540e755d12c` and B2
   `e8a90c51771974cd7d46e5377e1de4cdf08888c8a79e14e4bf1cf79c44eca501`.

Watch each red, restore, paste both.

**Do not reuse F41's C2 identity control.** It fails in its restored case as
well as its red one: it hand-builds the decoy's expected resolver input from
`f37Input(fixture, SEED_IDS.unitA)`, which is not what the detail path builds for
a `UNIT` submission. It was reported `BLOCKED` and never ran. Either fix it or
leave it out and say which.

## Scope

Add one measurement file under `apps/api/test/measurements/` and
`founder docs/REPORT-F42.md` with its results directory. Change no product
source, no shared measurement helper, no threshold, no existing measurement
script, no `AGENTS.md`, no `CLAUDE.md`. **No patch to
`binding.repository.ts`, temporary or otherwise** — B2 stays a measurement-local
decorator as in F41. Consolidation and snapshot pinning are danger zones (D6,
D7): a defect found there is **reported, not fixed**. Tags `poc-demo-1`
(`e375657`) and `poc-demo-2` (`84caf1c`) are frozen; prove they did not move.

## Machine

Docker socket and a PostgreSQL your fixture can create databases in. The
founder's primary stack is up on 5432, 8080, 8081 and 9000 — **do not stop it**;
use `127.0.0.1:15432`. Node `22.18.0`. No cluster, registry, image, egress or git
history.

`tools/provision-pgboss.mjs` blocked F41 outright; it was fixed at `f25230b` and
resolves `pg-boss` from `apps/api`'s package boundary. If it fails again, that is
mine — report it and stop on that step rather than working around it.

`tools/agent/worktree.sh new f42-pinned-equality`, then `tools/agent/dispose.sh`
and the two stray-worker checks in `AGENTS.md` before handing back.

## Report

`founder docs/REPORT-F42.md`, the machine-readable block first, then the
conditions, both fixtures' construction and the evidence that each exercised its
branch, the equality witnesses with their hashes, the five controls red and
restored, and **what you could not do.**

## Ask first

Stop and ask before changing anything under `apps/api/src/` or `packages/`,
writing `consolidation_input` or `derivation_snapshot` rows by hand instead of
through the product path, adding a dependency, or if this brief contradicts
`AGENTS.md` or a package `AGENTS.md`.

## What this round may not conclude

It does not authorise implementing B2. It says nothing about a third template,
x86_64, the plan flip, or the submit path's concurrency — F37's C3 measured p95
`6,021.727 ms` on the *fast* plan under five concurrent submits and no round in
this line has touched it.
