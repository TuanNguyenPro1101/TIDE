# BRIEF-M1c — a MEMBER cell offers the catalogue it is judged against

**Version 1.** Packages: `packages/calc-engine` (the `CellDef` type only),
`packages/shared` (the response contract), `packages/grid` (three new Univer
packages), `apps/api`, `apps/web`.

Rules that bind: `AGENTS.md` — **"two guards can each prove half a chain and
leave the join unguarded — when two guards meet, name the seam and test across
it with one distinctive sentinel"**, *"a fixture that cannot tell the right
answer from the wrong one is not a fixture"*, *"a green suite is not evidence a
human can use the thing"*, rule **#7** (no `@univerjs/*` import outside
`packages/calc-engine/` and `packages/grid/`), rule **#10** (no hardcoded
display strings). Decision that unlocks this round: **D70**.

**This round touches a danger zone, and the spec says it does not.**
`SPEC-MUC-TIEU-ATCL-2026-09-09.md` §7 describes M1c as *"dropdown (ba gói
Univer, `CellDef`, catalogue — không vùng nguy hiểm nào)"*. That is wrong, and
the brief is the thing that is wrong, not the round: the grid can only offer a
vocabulary the server sent it, and every repository in this application lives in
`apps/api/src/data/`, which `AGENTS.md` names a danger zone. **Task 3 is one new
`SELECT`** — tenant-filtered, no writes, mirroring the `findKnownMemberValues`
method M1b added to the same file and the founder has already reviewed. It gets
a line-by-line founder review like any other change there. Nothing else in this
round is in a danger zone.

## Revision

This is **v1**, written against `e9fc66f` on local `main`, which carries M1b
(merge `2f98d90`) and M3 (merge `b2e8fe5`). **Run
`git rev-list --count origin/main..HEAD` yourself** and report it — at the time
of writing it was **15**. Two things move it: the founder pushing, and the
commit that adds this brief. `e9fc66f` is the tree the brief was *measured*
against; local `main` is one docs commit past it by the time you read this, and
that commit touches no file named here.

Design this round implements: `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`
§7, row M1c. Read **D70** in `founder docs/ENGINEERING-DECISIONS.md` in full
before Task 1 — it approves exactly three new packages and it names two things
it deliberately did **not** decide, both of which are yours to answer.

## Why this round exists

M1b made the server refuse a status code the tenant's catalogue does not
declare. It refuses at **submit**, with a Vietnamese message, and the unit finds
out after typing a hundred rows and pressing *Gửi duyệt*. Nothing yet tells them
what the acceptable codes are.

The workbook this replaces has a dropdown. It is a bad dropdown — paste walks
straight past it, which is how `Chưa đạt` reached Ban ATCL's own Q1 sheet while
being absent from their own catalogue — but it is a dropdown, and a form that
offers less than the spreadsheet it replaces will be judged on that.

**The division of labour is settled and this round does not change it.** The
server is the control; the dropdown is convenience. M1b's refusal stays exactly
as it is, and this round adds nothing to the submit path.

## What is already measured, so you do not have to

D70 approved the packages from a registry lookup with no install. I have since
unpacked the three `0.25.1` tarballs and read their type declarations. **Use
these names; they are verified, not remembered:**

| | |
|---|---|
| `@univerjs/sheets-data-validation` | exports `UniverSheetsDataValidationPlugin`, and a **`./facade`** subpath |
| `@univerjs/sheets-data-validation-ui` | exports `UniverSheetsDataValidationUIPlugin`; its `index` does `import './global.css'` itself, so it does **not** need the explicit `import('…/lib/index.css')` the other UI plugins get |
| `@univerjs/data-validation` | the shared model; a transitive dependency of both, and one of the three genuinely new packages |
| Builder | `univerAPI.newDataValidation()` → `FDataValidationBuilder` |
| List rule | `.requireValueInList(codes)` — confirmed in the builder's own doc comments |
| Options | `.setOptions({ allowBlank, showErrorMessage, error })` |
| Apply | `FRange.setDataValidation(rule)`, read back with `FRange.getDataValidation()` |
| Assert | `FRange.getValidatorStatus(): Promise<DataValidationStatus[][]>` |
| `DataValidationStatus` | `@univerjs/core` (already a dependency): `VALID = 'valid'`, `INVALID = 'invalid'`, `VALIDATING = 'validating'` |
| Licences | all three Apache-2.0 at `0.25.1`; `@univerjs/icons@1.4.0` is MIT and already in the lockfile |

**What I have not verified, and you must find out by running:** whether these two
plugins register cleanly alongside the ten already in the mount path and in that
order, and whether `getValidatorStatus` resolves inside the browser fixture.
That is D70's open question verbatim, and it is Task 1's whole job.

## The seam this round exists to not leave open

Two guards will meet here, and the join between them is a hand-written field
list that drops anything nobody remembered to name:

- The **browser** fixture (Task 1) proves the grid renders a dropdown for a cell
  whose `CellDef` carries a vocabulary. It builds its own workbook.
- The **API** fixture (Task 4) proves materialisation puts the codes on the
  cell. It asserts the API's own output.

Between them sits `serverWorkbook` at
`apps/web/src/features/submissions/GridWorkspace.tsx:178-186`, which builds each
grid cell by **naming fields one at a time**:

```ts
      const cells = sheet.cells.map((cell) => ({
        addr: cell.addr,
        ...(cell.formula === undefined ? {} : { formula: cell.formula }),
        value: …,
        locked: cell.locked,
        ...(cell.numberFormat === undefined ? {} : { numberFormat: cell.numberFormat }),
      }));
```

A `vocabulary` the API sends is dropped there in silence, both guards stay
green, and the product has no dropdown. **Task 5 is that line and a test across
it.** This is the same shape that cost M1 a real hole: the API suite proved
numeric bindings keep their format, the grid test proved a formatted cell
reverts text, and nothing proved the API withholds the format from a qualitative
binding.

The cell map inside `authoredWorkbook`
(`apps/web/src/features/templates/TemplateEditor.tsx:79-85`; the function is
declared at `:75`) maps the same way and is **deliberately not changed**: the vocabulary is derived
at materialisation from the binding, never authored, so `publishCellSchema`
never carries one and the authoring preview has nothing to pass through. The
consequence — a template author previewing the form does not see the dropdown
the unit will see — is accepted for this round. Do not "fix" it.

## Decisions already taken — implement these, do not re-open them

**The vocabulary rides on the cell, as a plain array of codes.** It mirrors
`numberFormat` exactly: derived by the binding layer at materialisation, on
`CellDef` and on `materialisedCellSchema`, absent from `publishCellSchema`
because nobody authors it.

**Pre-committed, before any measurement:** the status vocabulary is four codes
over a form of a hundred rows, which is a few thousand short strings and not
worth normalising. **If a single materialise response would carry more than
5,000 vocabulary strings, this shape is replaced by a per-workbook vocabulary
table keyed by dimension, and the cell names its dimension instead.** That
number is fixed here so M4 cannot choose it after seeing its own register.

**The plugin shows no error message of its own.** Start from
`{ allowBlank: true, showErrorMessage: false }`. Two reasons, and the first is
the one that matters: `packages/grid` has no i18n, its display strings arrive as
props, and `GridInstance.mount` already takes **nine** positional arguments —
threading a tenth for a message that duplicates the localised one M1b already
throws is the wrong trade under rule #10. `allowBlank: true` is not optional:
M1b skips a blank member cell precisely so a unit with 20 objectives can leave
80 rows empty, and a dropdown that refuses blanks would take that back.

**If `showErrorMessage: false` also suppresses the validator status** — i.e.
`getValidatorStatus` never reports `INVALID` — say so in the report, use
`{ showErrorMessage: true }` with the *code list itself* as the message (no new
display string), and record it as a `Ruling`. Do not add a locale key to
`packages/grid`.

## The work

### Task 1 — the gate: the plugin attaches, and a cell with a vocabulary offers it

**This task decides whether the round continues.** If the plugin cannot be
registered, or a rule cannot be applied to a range, **stop and report** — D70
says to come back to the decision rather than switch to a hand-written widget
mid-round.

**Files:**
- Modify: `packages/calc-engine/src/types.ts:108-121` (the `CellDef` interface)
- Modify: `packages/grid/package.json` (three dependencies, pinned `0.25.1`)
- Modify: `packages/grid/src/native-instance.ts` (imports; the mount path near
  `:452-470`; a rule-application step after `univer.createUnit(…)` at `:471`)
- Test: `packages/grid/test/native-entry.browser.test.ts` (extend)

**Produces:** `CellDef.vocabulary?: readonly string[]`, and a mounted grid in
which every cell declaring one carries a Univer list rule over exactly those
codes.

- [ ] **Step 1 — add the field.** Beside `numberFormat`, with a comment saying
  it is derived from the binding by the API and never authored:

```ts
  /** Excel number-format code, e.g. '#,##0'. Engine-neutral on purpose. */
  readonly numberFormat?: string;
  /**
   * Codes this cell accepts, in catalogue order. Derived from a MEMBER
   * binding's dimension by the API at materialisation; never authored. The
   * server is the control (it refuses an unknown code at submit) — this is
   * what the grid offers.
   */
  readonly vocabulary?: readonly string[];
```

- [ ] **Step 2 — add the three dependencies**, pinned exactly, in
  `packages/grid/package.json`, and install:

```
"@univerjs/data-validation": "0.25.1",
"@univerjs/sheets-data-validation": "0.25.1",
"@univerjs/sheets-data-validation-ui": "0.25.1",
```

Then run both guards and paste their output:

```bash
pnpm licence-check
pnpm dep-check
```

- [ ] **Step 3 — write the failing browser fixture** in
  `native-entry.browser.test.ts`. Follow the existing five cases: viewport,
  a host element, `createNativeGridInstance()`, `mount`, the explicit resize,
  and `expect.poll` on `canvas[id^="univer-sheet-main-canvas"]`.

Four assertions, and each exists because a wrong implementation would survive
without it:

```ts
const STATUSES = ['Đạt', 'Đang thực hiện', 'Không đạt'] as const;
// A code that is NOT in the list and is not a plausible typo of one — it must
// be distinguishable from a member the catalogue could legitimately hold.
const OFF_LIST = 'Chưa đạt';
```

1. **A rule is present on the cell that declared a vocabulary**, and its
   criteria values are exactly `STATUSES` in that order. *Without the ordered
   value check, an implementation that applies an empty list, or the wrong
   cell's list, passes.*
2. **No rule on a neighbouring cell that declared none.** *Without this, an
   implementation that applies one rule to the whole sheet passes.*
3. **Typing `OFF_LIST` into the cell leaves `getValidatorStatus` reporting
   `DataValidationStatus.INVALID`.** *Without this, a rule that exists but
   validates nothing passes — a dropdown that is decoration.*
4. **A blank cell reports `VALID`.** *This is `allowBlank: true`, and it is the
   case standing between the design and a register nobody can partly fill.*
5. **The dropdown is visible to a user.** Select the cell and assert the
   plugin's own list widget appears in the DOM — find its class the way the
   protected-cell case at `:181-233` finds `.sheet-permission-user-dialog`, by
   looking at what the plugin actually renders. *`getValidatorStatus` returning
   `INVALID` is a statement about the model, not about the screen: a rule can
   validate correctly while the arrow never renders, and then the round has
   delivered a validator nobody asked for instead of the dropdown that is the
   entire point.* If the widget cannot be located from a browser fixture, say so
   plainly and record it as `BLOCKED` rather than letting assertions 1-4 stand
   in for it.

- [ ] **Step 4 — run it and watch it fail**, before registering the plugins.
  Paste the failure. Record it as `M1C_RED_PLUGIN`.

- [ ] **Step 5 — register the plugins and apply the rules.** In the mount path,
  after `univer.registerPlugin(UniverSheetsUIPlugin, {…})` at `:464-469`; apply
  the rules through the facade after `univer.createUnit(…)` at `:471`, near
  where `protectLockedCells(api, workbook)` already runs. Import
  `'@univerjs/sheets-data-validation/facade'` beside the existing
  `'@univerjs/sheets/facade'` import.

- [ ] **Step 6 — run it and watch it pass.** Then run the whole browser suite —
  the five existing cases share a mount path you have just changed:

```bash
pnpm -F @tide/grid test:browser
pnpm -F @tide/grid test
```

- [ ] **Step 7 — the headless question, answered with a fixture, not an
  argument.** D70 asks whether this runs headless in vitest. Add **one** case to
  `packages/grid/test/native-instance.test.ts` (jsdom) that exercises whatever
  part of this is reachable there. If none is — if the rule can only be applied
  to a mounted instance — **write that as a one-line `Ruling` and add no test**.
  A jsdom test that asserts nothing about data validation is worse than none:
  it is a change detector that will fire on every redesign and sleep through
  every bug.

- [ ] **Step 8 — commit.**

### Task 2 — the wire carries it

**Files:**
- Modify: `packages/shared/src/api-contract.ts:55-62` (`materialisedCellSchema`)
- Test: none of its own; Task 4 proves it end to end.

**Consumes:** `CellDef.vocabulary` from Task 1.
**Produces:** `materialisedCellSchema` accepts an optional
`vocabulary: z.array(z.string()).optional()`.

- [ ] **Step 1 — add the field** beside `numberFormat`, and **only there**.
  `publishCellSchema` at `:93-99` does **not** get it; if you find yourself
  adding it there, re-read the Decisions section.
- [ ] **Step 2 — `pnpm typecheck`, then commit.**

### Task 3 — the members, read once — DANGER ZONE

**Files:**
- Modify: `apps/api/src/binding/types.ts` (the `BindingRepository` interface)
- Modify: `apps/api/src/data/binding.repository.ts` — **danger zone**
- Test: `apps/api/test/binding.repository.integration.test.ts` (extend)

**Consumes:** `IndicatorRecord.dimensionId`, added by M1b.
**Produces:**

```ts
  /**
   * Every code the tenant's vocabulary declares for these dimensions, in
   * catalogue order. One batched query — a form may hold several MEMBER
   * indicators and a query per dimension is a round trip per column.
   */
  listDimensionMembers(
    tenantId: string,
    dimensionIds: readonly string[],
  ): Promise<readonly MemberValueRef[]>;
```

**Copy `findKnownMemberValues` (same file, added by M1b) predicate for
predicate:** `dimension_id`, `tenant_id`, and **no validity filter**. That last
one is not an oversight and not yours to change: `dimension_member` carries
`valid_from`/`valid_to`, nothing in this repository ever sets `valid_to`, and
the AGG member resolution in this same file filters the same three ways. If you
believe a validity predicate belongs here, **stop and ask** — it is a data-model
question, not an implementation detail.

- [ ] **Step 1 — write the failing case** in the integration test, beside M1b's
  `finds a member value only under its own dimension and its own tenant`. Reuse
  its fixture shape: two dimensions under the seeded tenant, a second tenant
  with its own dimension holding the **same code**, so the tenant boundary has
  something to hide. Assert:
  - the codes of dimension A, for the seeded tenant, in catalogue order;
  - that asking as the second tenant for dimension A returns `[]`;
  - that a request naming two dimensions returns both, not one.
- [ ] **Step 2 — run it and watch it fail.** Paste it.
- [ ] **Step 3 — implement.** One query, one round trip, regardless of how many
  dimension ids are asked for.
- [ ] **Step 4 — run it and watch it pass.**
- [ ] **Step 5 — break each predicate in turn** and record what goes red:
  remove `dimension_id`, then `tenant_id`. Record as `M1C_RED_DIMENSION` and
  `M1C_RED_TENANT`. Restore after each. *A break that produces no red means the
  fixture is blind — say so rather than moving on.*
- [ ] **Step 6 — commit.** Say in the message that this file is a danger zone
  and the change is a read.

### Task 4 — materialisation attaches it

**Files:**
- Modify: `apps/api/src/binding/binding.service.ts:887-893` (the returned cell)
- Test: `apps/api/test/binding.service.test.ts` (extend)

**Consumes:** Task 3's `listDimensionMembers`, Task 2's schema field.
**Produces:** a materialised cell whose binding is `MEMBER` carries
`vocabulary`; every other cell carries none.

The spread you are extending is the one M1 fixed:

```ts
        return {
          ...cell,
          locked: !editableNow,
          ...(binding && cell.numberFormat === undefined && isNumericValueType(binding.valueType)
            ? { numberFormat: NUMBER_FORMATS[binding.valueType] }
            : {}),
        };
```

- [ ] **Step 1 — write the failing case.** `CountingRepository` in that file
  already implements `BindingRepository`; give it a `listDimensionMembers` that
  returns a fixed catalogue, and count the calls the way the class already
  counts `bindings` and `indicators`. Assert **three** things:
  - a MEMBER cell's `vocabulary` equals the catalogue codes, in order;
  - a numeric neighbour has **no** `vocabulary` property at all — use
    `Object.hasOwn`, exactly as M1's seam test asserts the absent
    `numberFormat`, because `undefined` and absent are different over the wire;
  - `listDimensionMembers` is called **once** for a workbook holding many MEMBER
    cells of the same indicator. *Without the count, a per-cell lookup passes —
    and a per-cell lookup on a hundred-row register is a hundred round trips.*
- [ ] **Step 2 — run it and watch it fail.** Paste it.
- [ ] **Step 3 — implement.** Resolve the dimensions of the MEMBER bindings
  once, before the sheet map; do not call the repository inside it.
- [ ] **Step 4 — run it and watch it pass**, then `pnpm -F api test` whole.
- [ ] **Step 5 — commit.**

### Task 5 — the join

**Files:**
- Modify: `apps/web/src/features/submissions/GridWorkspace.tsx:178-186`
- Test: `apps/web/test/GridWorkspace.test.tsx` (extend)

**Consumes:** everything above.
**Produces:** a vocabulary that survives from the API response to
`GridInstance.mount`.

- [ ] **Step 1 — write the failing case first, before touching
  `GridWorkspace.tsx`.** The file's existing mock captures the mounted workbook
  as `harness.mountedWorkbook` (see `apps/web/test/GridWorkspace.test.tsx:88-112`).
  Build a `GetSubmissionResponse` whose cell carries a **distinctive sentinel**
  vocabulary — not `['Đạt', …]`, which appears elsewhere in these fixtures, but
  something no other fixture in the repository could produce, so a stale or
  copied object cannot satisfy the assertion. Then assert the mounted cell
  carries exactly that array.
- [ ] **Step 2 — run it and watch it fail**, with the API-shaped response
  already carrying the field. **This is the round's most important red**, because
  it is the one both other guards are blind to. Record it as `M1C_RED_JOIN`.
- [ ] **Step 3 — add the one line** to `serverWorkbook`, in the same
  conditional-spread style as its neighbours.
- [ ] **Step 4 — run it and watch it pass**, then `pnpm -F web test` whole.
- [ ] **Step 5 — commit.**

## Out of scope — do not touch

- `apps/api/src/submission/commit.service.ts`. M1b's `assertMemberValues` is the
  control and it is finished. This round adds nothing to submit and removes
  nothing from it.
- `packages/db/` — no migration. `indicator.dimension_id` and `'MEMBER'` landed
  in `0031`.
- `apps/web/src/features/templates/TemplateEditor.tsx` — see the seam section.
- `packages/shared/src/catalogue.ts`. The authoring catalogue is a different
  consumer with a different question; widening it is M4's if M4 needs it.
- The register template, the objective dimensions, the generator, the report.
- `apps/api/src/data/` beyond the single method Task 3 names. **A defect found
  in a danger zone is reported, not fixed.**

## Ask first — stop and say so

- Anything that would make the **client** the control — a change that lets the
  browser decide whether a value is acceptable, rather than offer a list.
- A validity (`valid_to`) predicate on the member lookup.
- A fourth Univer package, or any version other than `0.25.1`.
- Adding a locale key to `packages/grid`.
- Changing `GridInstance.mount`'s signature.

For everything else: **rule, do not stall.** Write
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>` in the report.
A wrong ruling costs one visible, reversible thing; a round parked on a question
I could have answered costs the whole round.

## Machine state you can rely on

Verified free on 2026-09-10, after I disposed of the M1b and M3 review stacks:

- **5432 and 8080 are free.** Nothing of mine is holding them.
- **Playwright chromium is installed** in the shared `~/Library/Caches/ms-playwright`
  cache, so `pnpm -F @tide/grid test:browser` runs without an install step.
- Task 3's integration test needs PostgreSQL: `docker compose up -d postgres`
  from **your worktree**, which is its own Compose project.
- You do **not** need `demo-up.sh` or `deploy/delivery-test.sh` this round.
  Both bind 8080, and neither exercises anything you are changing.
- Node: `eval "$(fnm env)" && fnm use 22.18.0` in **every** shell, including a
  background one. `node -v` must print `v22.18.0`.

**A papercut, reported not fixed:** `tools/agent/stray-processes.sh` counts
sibling processes of the pipeline it is invoked through, so
`tools/agent/dispose.sh 2>&1 | tail -5` reports a false stray — it is seeing your
own `tail`. Run it with no pipe to get a clean answer.

## Before you hand back

```bash
pnpm lint && pnpm typecheck
pnpm licence-check && pnpm dep-check
pnpm -F @tide/calc-engine test
pnpm -F @tide/grid test
pnpm -F @tide/grid test:browser
pnpm -F api test
pnpm -F web test
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Baselines on `e9fc66f`, measured on this machine: **grid 6 files / 25 tests**
(jsdom) and **5 browser cases**; **api 81 files / 405 tests**; **web 21 files /
128 tests**. A number below a baseline is a deleted test, not a passing round.

`pnpm -F @tide/grid test:browser` is **not** part of `validate`. CI runs it in
the *Gate 1 fixture and browser parity* job (`.github/workflows/ci.yml:188`), so
a browser fixture that only passes on your laptop is not yet proven — say so if
you could not run it.

**This round changes nothing on screen for any existing form.** No seeded
template has a MEMBER binding, so `UAT.md` needs no edit and you should not make
one. Say this in the report so the next round does not re-derive it.

Do not commit to `main`, do not merge, do not push. Do not set
`TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Acceptance — fail closed

Paste this block filled in. `PASS` only where you ran the thing and read the
output; **`BLOCKED` with a reason is a good outcome and `PASS` on an unrun step
is not.**

```
M1C_OUTCOME=<PASS|BLOCKED|FAIL>
M1C_PLUGIN_ATTACHES=<PASS|BLOCKED>     # Task 1 — the D70 question, answered by running
M1C_HEADLESS_VITEST=<PASS|N/A>         # Task 1 Step 7; N/A with a Ruling is a valid answer
M1C_DROPDOWN_VISIBLE=<PASS|BLOCKED>    # Task 1 Step 3, assertion 5 — the screen, not the model
M1C_LICENCE_CHECK=<PASS|FAIL>
M1C_DEP_CHECK=<PASS|FAIL>
M1C_TYPECHECK=<PASS|FAIL>
M1C_LINT=<PASS|FAIL>
M1C_GRID_SUITE=<n files / n tests>     # baseline 6 / 25
M1C_GRID_BROWSER=<n cases>             # baseline 5
M1C_API_SUITE=<n files / n tests>      # baseline 81 / 405
M1C_WEB_SUITE=<n files / n tests>      # baseline 21 / 128
M1C_RED_PLUGIN=<paste the failure>     # Task 1 Step 4
M1C_RED_DIMENSION=<paste>              # Task 3 Step 5
M1C_RED_TENANT=<paste>                 # Task 3 Step 5
M1C_RED_JOIN=<paste>                   # Task 5 Step 2 — the one both other guards are blind to
M1C_UNPUSHED=<git rev-list --count origin/main..HEAD>
```

Report what changed, which rule IDs it relies on, every `Ruling`, and **what you
could not do**. Never report success for work that is partly done.
