# BRIEF F42 — prove B2 on the two paths where being wrong is unrecoverable

**Version 3.** v1 (`0d1d429`) and v2 (`2255eb3`) were each reviewed and each
returned `NO-GO` — five blockers, then three, all eight upheld. Two review rounds
is this project's limit, so v3's corrections are inline and this version ships. Equality round. No timing gate, no product source change.

## Revision

Written against `2255eb3` on `main`; the commit adding this v3 sits on top.
Identity is internal — header, this section and any changelog must agree, and
`pnpm brief-check` enforces it. Confirm
`git diff 2d7f550..HEAD -- apps packages deploy` is empty before starting; stop
only if product source moved or this document disagrees with itself.

## The two quantities

- **What we want to learn:** does candidate B2 return the same result as the
  product resolver on inputs that reach the pinned-snapshot branch it rewrites?
- **What we will measure:** exact equality of resolver FACT and PERIOD rows
  between main and B2, on a consolidated submission resolving pinned children,
  and on an approved unit read.
- **What makes them the same:** nothing beyond that — and v1 claimed much more.

### What v1 got wrong about the stakes, and what the risk actually is

v1 said a B2 divergence could write a wrong figure into an immutable approved
record. **That is not true, and it is the claim I gave the founder.** Three facts
from the source, each verified:

- The coarse `UNION ALL` branch B2 rewrites emits
  `NULL::text AS value_num` with `'#N/A'::text AS error_code`
  (`binding.repository.ts:702-706`). **It never produces a value.**
- `commit.service.ts` never references `errorCode` or `'#N/A'`, so the diagnostic
  does not gate submit.
- `factsFromCalculation` returns `[]` for a `CONSOLIDATED` submission
  (`commit.service.ts:322`), so a consolidation writes no facts of its own.

So **the coarse branch writes no numeric value directly.** That is the accurate
statement, and it is narrower than either of my earlier ones. v1 said a
divergence could write a wrong immutable figure; v2 then said the blast radius is
what a cell displays "and nothing else". **Both were wrong, in opposite
directions.**

The diagnostic rows do not stop at the screen. `binding.service.ts:788-793`
collects the currency of **every** fact row — coarse diagnostics included — into
`factCurrencies` **before** any `errorCode` is handled. A binding with
`currency_code = NULL`, no finer-grain fact and eligible ancestor facts in two
currencies emits two diagnostic rows, which raises `FACT_MULTIPLE_CURRENCIES` at
default severity `ERROR` (`binding.service.ts:207`), and
`assertMaterialisationSucceeded` (`commit.service.ts:237`) rejects on any `ERROR`
at submit **and** at approval.

A candidate that dropped one diagnostic currency turns that blocking error into
no error. **That is a workflow consequence — a unit that could not submit now
can — even though neither row carries a number.** Source-traced, not a claim
about the current B2.

It still matters for display too: `binding/types.ts:182` says *"A coarser fact is
explicit `#N/A`, never a silently repeated value"*, and losing it shows a finance
reader a blank where data exists at a coarser grain.

**Downstream materialisation and calculation consequences are outside this
round's proof.** This round compares resolver rows: if they are equal, nothing
above them can diverge from this cause; if they are not, this round says so and
the consequences are the next question. This brief is not approval-path proof.

**This round also cannot prove the write path even if it wanted to.** F41's
decorator replaces the read repository's `bindingRepository`, while
`withTransaction` constructs a fresh `PostgresSubmissionTransactionRepository`
(`submission.repository.ts:1241`) — the object approval actually uses. B2 never
runs there in this setup.

## Why this round exists

Every equality proof B2 has passed — F40's three fixtures, F41's two statistics
states — ran with **`entity_scope.snapshot_id` NULL**. Verified from the
artifacts: no measured input manifest carries a consolidated submission id, and
F41's manifest records `watermarkPolicy: "fixed-clock"` with no snapshot.

Inside `coarse_candidates` the visibility test is
`fv.valid_from <= es.fact_watermark OR (es.snapshot_id IS NOT NULL AND
fv.snapshot_id = es.snapshot_id)` (`binding.repository.ts:667`). **The right-hand
side has never been taken**, and a candidate that dropped it would have passed
every fixture so far.

**And there is exactly one way to reach it.** v1 assumed any approved submission
supplies a snapshot id; it does not. `entity_scope` writes
`NULL::uuid AS snapshot_id` for `SELF`, `PARENT`, ordinary `CHILDREN` and
`SUBTREE` (`binding.repository.ts:506-545`), and only the pinned-`CHILDREN`
branch fed by `pinned_children` (`:479`) carries a real one. Meanwhile
`application.service.ts:113` passes an approved submission's snapshot
**watermark**, not its id. So the snapshot half is reachable **only** through a
consolidated read over pinned children.

## What to build

Conditions as in F37 R2 through F41: Node `22.18.0`, ARM64, PostgreSQL `17.10`
in a worktree Compose service on `127.0.0.1:15432`, 18 entities, period
`2026-03`. B2's recipe is in `founder docs/F40-results/summary.json` under
`variantManifest.B2`; take it from there. Reuse F41's measurement-local
repository decorator (`resolve-bindings.f41.ts`) rather than rewriting it.

Two fixtures, and **each must be shown to exercise the branch it is named for**
before any equality claim is made.

### Fixture C — consolidated resolution over pinned children

The only fixture that reaches the snapshot half.

**Build it the way the product does.** Issuance creates the consolidated target
as `DRAFT` alongside the units (`issuance.repository.ts:239`), and
`refreshConsolidationInputs` requires that submission to already exist
(`submission.repository.ts:1392`). D65 permits the draft and a partial refresh —
completeness gates submit and approval, not existence (`BRIEF-D65.md:69`). v1
said the consolidated submission may only exist once every child is approved,
which is wrong. So: issue parent and units together, approve the children,
refresh the existing parent, and verify its exact pins.

At least one child binding must reach the coarse branch — no fact at its own
period, a fact at an ancestor period.

**The decoy must change the answer, not merely the input.** It is not enough that
`consolidatedSubmissionId` is set: a pinned read and an unpinned read can admit
the same row by different routes and return an identical `#N/A`. Seed the
ancestor-period facts so the two disagree:

| row | `valid_from` | `snapshot_id` | pinned child sees | unpinned parent sees |
|---|---|---|---|---|
| base | before the child's pinned watermark | any | yes | yes |
| correction | after the child's pinned watermark | **not** the pinned snapshot | **no** | **yes** (its `valid_from` precedes the parent's watermark) |

Make that correction a **void** of the base row, so pinned resolution still emits
`#N/A` for the target binding while unpinned resolution does not. Then removing
the pin changes the target cell, and Control 1 has something to detect.

**That witness is not enough on its own, and v2 stopped there.** With child
watermark 100, base at 90, unmatched void at 110 and parent watermark 120, the
pinned answer comes entirely from `fv.valid_from <= es.fact_watermark`. Delete
the snapshot arm at `binding.repository.ts:667` and every answer is unchanged.
It proves **child-watermark selection under pinning**, not snapshot-id
visibility, which is this round's whole objective.

**Add a second target binding whose only eligible non-void ancestor fact is after
the child's pinned watermark and carries that child's `snapshot_id`.** Nothing
but the snapshot arm can return it:

| row | `valid_from` | `snapshot_id` | pinned child sees |
|---|---|---|---|
| only eligible fact | **after** the child watermark | **the pinned snapshot** | **yes, via the snapshot arm alone** |

Its negative is specific: a candidate that removes **only** the coarse snapshot
arm must change that exact binding and currency result. If it does not, the
witness is not doing its job and `F42_C_SNAPSHOT_ARM_COVERED` is `NO`.

### Fixture U — approved unit read, watermark only

An `APPROVED` `UNIT` submission whose read carries the snapshot's **watermark**
and a NULL `snapshot_id`, with a binding reaching the coarse branch. Seed one
ancestor-period fact before the watermark and one after, so the watermark itself
is load-bearing.

This is **not** a second snapshot test and the report must not present it as one.
It covers the approved read path B2 will actually meet most often, and it is
labelled watermark-only.

### Both fixtures also carry the void semantics

Reuse F40's `voidNewest` and `voidTie` bindings inside each fixture. B2 preserves
"newest by `(valid_from DESC, fact_id DESC)`, then not void", and that rule has to
hold under pinning too.

## Pre-committed criteria — fixed before any measurement

**Equality is the only gate.** Compare the resolver's FACT and PERIOD rows after
one shared mapper, as sorted canonical JSON with a SHA-256 witness per side, for
main and B2, on each fixture.

```
F42_C_PIN_DETERMINED_ANSWER=YES | NO
F42_C_SNAPSHOT_ARM_COVERED=YES | NO
F42_C_EQUALITY=PASS | FAIL | NA
F42_U_WATERMARK_DETERMINED_ANSWER=YES | NO
F42_U_EQUALITY=PASS | FAIL | NA
F42_VOID_SEMANTICS=PASS | FAIL | NA
F42_VERDICT=B2_EQUIVALENT_ON_TESTED_PINNED_INPUTS | B2_DIVERGES | INCONCLUSIVE
```

Decision rule. **Divergence outranks incompleteness, and every other imperfect
state is `INCONCLUSIVE`:**

1. If any **valid** fixture — one whose branch demonstrably determined the
   answer — shows `EQUALITY=FAIL`, the verdict is **`B2_DIVERGES`**, whatever
   else happened. v1 let an unrelated incomplete fixture bury a real
   counterexample.
2. `B2_EQUIVALENT_ON_TESTED_PINNED_INPUTS` requires **all** of:
   `F42_C_PIN_DETERMINED_ANSWER=YES`, `F42_C_SNAPSHOT_ARM_COVERED=YES`,
   `F42_U_WATERMARK_DETERMINED_ANSWER=YES`, both equalities `PASS`, and
   `F42_VOID_SEMANTICS=PASS`.
3. **Every other state is `INCONCLUSIVE`** — including equalities that pass while
   the void validation fails or is `NA`, which v2's rules left undefined and
   which is reachable whenever the ordinary witnesses work and the void fixture
   is misbuilt. Say in one line which condition put it there.

A green equality over a branch that never determined anything is this round's
failure mode, and rule 3 makes it unreportable.

The verdict name is deliberately narrow. It is **resolver equivalence on the
inputs tested**, not approval-path safety and not a general guarantee.
`B2_DIVERGES` is a **good** outcome delivered early.

The verdict authorises nothing. Putting B2 into `binding.repository.ts` remains
**Ask first** whatever this round finds.

## Controls

1. **The pin determined the answer.** Assert the **exact target binding and
   currency** result under Fixture C, not an aggregate `#N/A` count — another
   coarse binding can keep a global count non-zero while the witness is gone. Red
   case: resolve the same fixture **without** `consolidatedSubmissionId` and watch
   the target cell change. If it does not change, the fixture is not
   distinguishing pinned from unpinned and `F42_C_PIN_DETERMINED_ANSWER` is `NO`.

2. **The snapshot arm determined an answer.** On the snapshot-only witness,
   red-case a candidate that removes **only** the coarse snapshot arm — leaving
   the watermark comparison intact — and require that exact binding and currency
   to change. Anything less proves watermark selection, which Control 1 already
   covers. If it does not change, `F42_C_SNAPSHOT_ARM_COVERED` is `NO`.
3. **The watermark determined the answer.** Same shape for Fixture U: assert the
   exact target result, red-case by moving the read watermark past the later
   fact, and watch the target cell change.
4. **Equality can see a wrong answer, under pinning.** Red-case the
   `EXISTS(non-void)` decorator and the tie ordering **reversed to `fact_id ASC`**
   — reversed, not dropped: a dropped tie-break leaves the selected row
   unspecified and PostgreSQL may still answer correctly, which is an inert break
   that reads exactly like a blind fixture. Assert the target cell moves, not
   merely that equality failed.
5. **Same input, both sides.** Every observation records the resolver input
   witness and the executed SQL hash; main must be
   `659369e6…88ade712dd029540e755d12c` and B2
   `e8a90c51771974cd7d46e5377e1de4cdf08888c8a79e14e4bf1cf79c44eca501`. Hash
   identity alone is not the control — **red-case a deliberate input mismatch**
   and watch the witness assertion refuse.

Watch each red, restore, paste both.

**Negative controls omit rows during fixture construction; they never delete
facts.** `fact_value` is INSERT-only (rule #1) and a control that deleted a row
to make a witness disappear would break the rule this product is built on.

**Do not reuse F41's C2 identity control.** It fails in its restored case as well
as its red one: it hand-builds the decoy's expected resolver input from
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


## Changed from v1

Five blockers, all upheld. Two corrected the premise, not the method.

1. **Fixture P was impossible.** An approved submission does not supply
   `entity_scope.snapshot_id`: `SELF`, `PARENT`, ordinary `CHILDREN` and
   `SUBTREE` all get `NULL::uuid` (`binding.repository.ts:506-545`), and
   `application.service.ts:113` passes the snapshot's **watermark**, not its id.
   The snapshot half is reachable only through pinned `CHILDREN`. P is now a
   watermark-only approved-unit fixture, labelled as such.
2. **v1 misstated D65.** Issuance creates the consolidated submission as `DRAFT`
   alongside the units (`issuance.repository.ts:239`) and
   `refreshConsolidationInputs` requires it to exist already
   (`submission.repository.ts:1392`); completeness gates submit and approval, not
   existence (`BRIEF-D65.md:69`).
3. **The unpinned decoy need not have changed the answer.** A pinned and an
   unpinned read can admit the same row by different routes and return an
   identical `#N/A`. The fixture now seeds a post-watermark, unmatched-snapshot
   void so the two disagree, and the control asserts the exact target binding
   rather than a global `#N/A` count.
4. **v1 sold resolver equality as approval-path proof.** The coarse branch emits
   `NULL::text AS value_num` with an `#N/A` error code
   (`binding.repository.ts:702-706`), `commit.service.ts` never reads that code,
   and `factsFromCalculation` returns `[]` for a consolidation (`:322`). The
   decorator also cannot reach the write path, because `withTransaction`
   constructs a fresh transaction repository (`submission.repository.ts:1241`).
   The verdict is renamed `B2_EQUIVALENT_ON_TESTED_PINNED_INPUTS`.
5. **The verdict rules conflicted.** An unexercised branch forced `INCONCLUSIVE`
   while any divergence forced `B2_DIVERGES`, so a real counterexample could hide
   behind an unrelated incomplete fixture. Divergence on a valid fixture now
   takes precedence.


## Changed from v2

Three blockers, all upheld and fixed inline — two review rounds is the limit.

1. **The fixture still did not exercise the snapshot arm.** With child watermark
   100, base at 90, unmatched void at 110 and parent watermark 120, the pinned
   answer comes entirely from the watermark comparison; deleting the snapshot arm
   at `binding.repository.ts:667` changes nothing. v2 proved child-watermark
   selection and called it snapshot coverage. Fixture C now carries a second
   target whose only eligible non-void ancestor fact is after the child watermark
   and matches its snapshot, with a control that removes **only** the snapshot arm
   and requires that exact cell to change, reported as
   `F42_C_SNAPSHOT_ARM_COVERED`.
2. **"Presentation defect and nothing else" was wrong**, as v1's "wrong immutable
   figure" was wrong in the other direction. `binding.service.ts:788-793` counts
   the currency of every fact row — coarse diagnostics included — before any
   `errorCode` is handled, so two diagnostic currencies raise
   `FACT_MULTIPLE_CURRENCIES` at severity `ERROR` (`:207`) and
   `assertMaterialisationSucceeded` (`commit.service.ts:237`) blocks submit and
   approval. The accurate statement is that the coarse branch writes no numeric
   value directly; downstream consequences are named and put out of scope.
3. **The verdict was undefined** when both equalities pass and the void
   validation fails or is `NA`. Every state other than a demonstrated divergence
   or a fully clean pass now routes to `INCONCLUSIVE`, with the deciding
   condition named.
