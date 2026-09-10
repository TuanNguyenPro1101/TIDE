# BRIEF-M4 — the registration form a unit can fill and submit

**Version 2.** Packages: `packages/db` (seed only, **danger zone**), `apps/api`,
`apps/web`, and the demo scripts under `tools/`.

Rules that bind: `AGENTS.md` — rule **#10** (no hardcoded display strings),
the ban on **any real entity, project, customer or sheet name under `packages/`
or `apps/`**, *"a fixture that cannot tell the right answer from the wrong one
is not a fixture"*, *"a script does not exist until its success path has been
walked"*, *"enumerate at every level, not just the innermost one"*, and
**"boot the real thing once — a test that verifies the pieces is not a test of
the assembly."**

**Danger zone: `packages/db/src/seed.ts`.** Tasks 1, 2 and 3 add rows there and
get a line-by-line founder review. No migration: everything this round needs
already exists in the schema.

## Revision

**v2**, written against `f08984c` on local `main`. **Run
`git rev-list --count origin/main..HEAD` yourself** and report it — it was **2**
when this was measured, and the commit carrying this brief makes it 3.

Design this round implements: `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`
§1.1, §2.1 and §4.2. Read §2 first.

## Changed from v1

A brief review returned **NO-GO with nine blockers**. Every one was checked
against the source and every one held; two of them were my own claims being
false. v2 is a rewrite, not a patch.

1. **The register is now one band pair, not 800 hand-written declarations.**
   v1 said *"bands cannot express this form"* because every axis varies
   something. That is wrong: no axis schema requires distinct `values`
   (`packages/shared/src/api-contract.ts:138-156`) and `expandOneBand` advances
   the address **by index, not by value** (`apps/api/src/binding/bands.ts:128-152`).
   A ROW `dimTupleId` axis holding the empty tuple a hundred times, crossed
   with a COLUMN `indicatorId` axis of eight, produces exactly the 800 cells.
   I had recorded this same duplicate-values property in M3's merge message and
   then failed to use it.
2. **That also removes a wall v1 would have hit.** The SPA sends a publish
   document as one JSON body (`apps/web/src/features/templates/api.ts:80`);
   Nest installs Express's parser and nothing overrides its limit
   (`apps/api/src/main.ts`, no `limit` anywhere under `apps/api/src`), and
   body-parser 2.3.0 defaults to **102,400 bytes**
   (`node_modules/.pnpm/body-parser@2.3.0…/lib/utils.js:61`). I built a minimal
   800-cell/800-declaration document and measured it: **287,987 bytes**. It
   would have returned **413** on the real HTTP path while a fixture calling
   `BindingService` directly stayed green. With bands the document is a few
   hundred bytes and the limit is irrelevant — **recorded here so the generator
   round does not rediscover it.**
3. **The fourth validator is back.** v1 dropped `OBJECTIVE_TCT_LINK_MISSING`
   claiming the submit path has no channel for a non-blocking warning. False.
   `templateIssueSeveritySchema` carries `WARNING`
   (`packages/shared/src/binding.ts:10`), `assertMaterialisationSucceeded`
   blocks only on `ERROR` (`apps/api/src/submission/commit.service.ts:309-310`),
   and `submissionDetailSchema` ends with `issues: z.array(templateIssueSchema)`
   (`packages/shared/src/api-contract.ts`). The channel is complete from
   materialisation to the SPA's state. What is missing is a **detector and a
   renderer** — `SubmissionDetail` displays nothing from `detail.issues`; the
   only issue list in the SPA is the template editor's
   (`apps/web/src/features/templates/TemplateEditor.tsx:889`). I grepped
   `commit.service.ts` and `packages/shared/src/submission.ts` for the word
   *warning*, found nothing, and concluded the concept did not exist — the
   channel is in `binding.ts` and `api-contract.ts`, which I did not grep.
4. **The record claim is narrowed to what is true.** v1 said *"nothing in this
   repository has ever written a `record` row"*. `packages/db/test/schema.test.ts:967`
   inserts them — that is M2's own fixture. The true statement, and the one the
   scope decision rests on, is that **no product code path writes one**.
5. **Task 3 now seeds the template, the template version and the workflow
   route.** Both publisher precedents require an already-seeded template version
   (`apps/api/src/demo/publish.ts:239`) and issuance additionally requires a
   route (`apps/api/src/data/issuance.repository.ts:180`). The seed has those
   rows only for the two existing forms (`packages/db/src/seed.ts:939`). v1's
   file list had none of it.
6. **The demo change is four files, not one.** v1 said extending
   `expectedTemplates` at `tools/demo-preflight.mjs:75` was the whole change and
   called it a watched-red. It is not: `isExpectedResetResult` at `:53` inspects
   the reset payload, and neither `tools/demo-reset.sh` nor `tools/demo-up.sh:472-474`
   issues anything but the two monthly templates — so publishing a third
   workbook changes nothing they see. Extending the template list alone would
   also demand the register in **both monthly periods** instead of once for
   `YEAR 2026`.
7. **Issuance gives the register a consolidated dossier nobody asked for**, and
   that is now a named founder decision rather than an unexamined `PASS` — see
   *The decision this round surfaces* below.
8. **The template fixture asserts the whole matrix.** v1's exact-total plus
   three sampled rows passes when a required cell is missing and an unrelated
   extra binding replaces it; publish validates only cell existence and address
   uniqueness (`apps/api/src/binding/binding.service.ts:394`).
9. **The validator fixture gets one omission case per required field**, and v1's
   *"run and watch all four fail"* is gone: the blank-row control is expected to
   **pass** before any validator exists, so v1 asked for an impossible red.

## Still out of this round, unchanged from v1

**The projection into the `objective` collection is M4b.** It writes into the
record store from `commit.service.ts`, in the same transaction as the fact
write, and **no product code path has ever written a `record` row** — the only
inserts in the tree are M2's schema fixture. `seed.ts:933` creates exactly one
`dim_tuple`, the empty arity-0 one, and no `dimension`, `dimension_member`,
`collection` or `collection_field` at all. A first-ever product writer into a
danger-zone store deserves its own review, and it is strictly downstream of a
register that can be filled.

## The decision this round surfaces — read before Task 4

`POST /issuances` adds a `CONSOLIDATED` target **unconditionally**: the targets
query unions the unit set with `SELECT DISTINCT parent_entity_id … 'CONSOLIDATED'`
(`apps/api/src/data/issuance.repository.ts:258-278`), and the request carries no
mode (`packages/shared/src/period-cycle.ts:66`). The demo's own fixture records
the shape — four `UNIT` plus one `CONSOLIDATED`
(`apps/api/test/issuance.integration.test.ts:159`).

§2 of the spec wants **one dossier per endpoint and no consolidated register**:
a consolidated registration is meaningless, because a register is a list of one
unit's own objectives and there is nothing to roll up.

**For this round: issue it as it comes, and record the exact count and the exact
kinds.** Do not change `issuance.repository.ts` and do not add a mode to the
request — either is a danger-zone or contract change that belongs to its own
round with the founder's decision in front of it. `M4_ISSUED_KINDS` exists so
the extra dossier is visible in writing rather than absorbed by a `PASS`.

## Why this round exists

Everything downstream stands on the register: the result form is generated from
it (§3), the report counts approved result forms (§5), the migration lands
historical rows against registered objectives (§8.1). M1b made the server refuse
a code the catalogue does not declare; M1c made the grid offer that catalogue as
a dropdown. **Neither has ever run against real vocabulary**, because the
dimension registry is empty in every environment this project has.

## The shape, decided — implement these, do not re-open them

**Eight columns, one hundred rows.** Fixed here before the measurement, as the
spec fixes it: the largest unit today has 73 objectives, 100 is the ceiling, and
a unit needing a 101st files a supplementary registration (§2.2) rather than
getting a silently truncated form.

| Column | `value_type` | Note |
|---|---|---|
| objective code | `TEXT` | shape-checked by `OBJECTIVE_CODE_MALFORMED` |
| level 1 / 2 / 3 | `MEMBER` | three dimensions, three dropdowns |
| TCT link | `TEXT`, may be blank | 402 of 811 cannot be linked today |
| measure | `MEMBER` | the registered measure vocabulary |
| detail | `TEXT` | |
| target | `TEXT` | prose this year; C8/C9 add `target_op`/`target_num` later |

**`owner_department` is not a column.** §1.1 lists it as a `collection_field`;
§2.1's column list does not. The owner is the submitting entity, already on the
submission — do not add a cell for a value the server knows.

**One band pair, not 800 declarations.** A ROW `dimTupleId` axis carrying the
seeded empty tuple **100 times**, crossed with a COLUMN `indicatorId` axis of
the **8** register indicators, expands to 100 rows × 8 columns. Axis values are
not required to be distinct and the expander steps the address by index — this
is measured, not assumed (see changelog 1). The band's `.max(3)` axis ceiling is
untouched: two axes.

**Every register indicator is `INPUT_ONLY` with `agg_method = 'NONE'`**, which
`0031`'s two constraints require of every non-numeric type. The four `MEMBER`
ones name their dimension; the four `TEXT` ones must not
(`indicator_member_needs_dimension` is a biconditional).

**Neutral vocabulary only.** The client's objective codes embed unit
abbreviations, and `AGENTS.md` bans a real entity name anywhere under
`packages/` or `apps/`. Seed obvious placeholders. Real vocabulary is loaded by
an administrator against a running system; it never enters the repository.

## The work

### Task 1 — the vocabulary — DANGER ZONE

**Files:** `packages/db/src/seed.ts` · `packages/db/test/seed.test.ts`

**Produces:** five `dimension` rows under the seeded tenant with their members —
three objective levels, one measure vocabulary, and the result-status vocabulary
M1b's tests keep creating by hand.

- [ ] **Step 1 — read the precedent.** `seedDemo` at `seed.ts:784`, the indicator
  insert at `:833`, the empty tuple at `:933`. Follow its shape: explicit ids
  from `SEED_IDS`, and the determinism the existing seed test asserts.
- [ ] **Step 2 — extend the seed test first, and watch it fail.** Assert the
  exact dimension codes and the **exact** member count per dimension. A
  "greater than zero" assertion is satisfied by one dimension and no members.
- [ ] **Step 3 — add the rows.** At least **three** members per dimension: a
  single-member dimension cannot tell a dropdown that offers the right list from
  one that offers the first row of any list.
- [ ] **Step 4 — `pnpm -F @tide/db test`**, rollback case included.
- [ ] **Step 5 — commit**, saying the file is a danger zone and the change is
  seed data.

### Task 2 — the eight indicators — DANGER ZONE

**Files:** `packages/db/src/seed.ts` · `packages/db/test/seed.test.ts`

- [ ] **Step 1 — write the failing assertion**: each of the eight exists with the
  right `value_type`, and each `MEMBER` one points at **its own** dimension.
  Assert the pairing, not the presence — eight indicators all pointing at
  dimension 1 satisfy a presence check and ship three wrong dropdowns. M1c
  shipped exactly that defect and it was found only by breaking the fixture.
- [ ] **Step 2 — run and watch it fail.**
- [ ] **Step 3 — add the indicators.**
- [ ] **Step 4 — run, watch it pass**, then **break one pairing on purpose**
  (point level 2 at level 1's dimension) and confirm the assertion is what goes
  red. Record as `M4_RED_PAIRING`. Restore.
- [ ] **Step 5 — commit.**

### Task 3 — the template, its version, its route, and the published form — DANGER ZONE (seed)

**Files:**
- Modify: `packages/db/src/seed.ts` — **danger zone**: `template`,
  `template_version` and `workflow_route` rows for the register, beside the two
  at `:939`
- Create: `apps/api/src/demo/publish-objective-register.ts`
- Modify: `apps/api/src/publish-demo.ts`
- Test: a new publish fixture under `apps/api/test/`

**Produces:** a published template version whose form is 100 rows × 8 editable
columns, each `MEMBER` column carrying its own dimension's vocabulary.

- [ ] **Step 1 — read all three precedents in full**: `apps/api/src/demo/publish.ts`
  (267 lines; note `:239` requires the template version to exist already),
  `publish-debt-plan.ts` beside it, and the route requirement at
  `apps/api/src/data/issuance.repository.ts:180`. A publish with no seeded
  version fails, and an issuance with no route fails — both before anything you
  wrote runs.
- [ ] **Step 2 — write the failing fixture.** Assert **through
  `BindingService.materialise`**, never against the document you constructed —
  *"a fixture whose expected value came from the code under test proves
  nothing."* Assert:
  - the **complete 100 × 8 matrix** of `(cellRef, indicatorCode)`, as a literal
    or as a loop-built expectation compared with `toEqual`. Not samples: publish
    validates only cell existence and address uniqueness
    (`binding.service.ts:394`), so a missing required cell replaced by an
    unrelated extra binding passes an exact-total-plus-samples check;
  - every one of the 800 is editable;
  - each `MEMBER` column's materialised `vocabulary` equals **its own**
    dimension's members — four columns, four different lists, asserted
    separately;
  - a `TEXT` column carries **no** `vocabulary` property at all
    (`Object.hasOwn`, not `=== undefined`).
- [ ] **Step 3 — run and watch it fail.**
- [ ] **Step 4 — implement**: the seed rows, then the authoring script with the
  one band pair.
- [ ] **Step 5 — run and watch it pass**, and report the publish call's
  wall-clock time. Pre-committed before the measurement: **above 30 seconds on
  your laptop, stop and report.** M6 generates 27 of these per quarter on the
  same path. A laptop smoke signal, not a performance commitment — `B3.5` owns
  the real numbers.
- [ ] **Step 6 — commit.**

### Task 4 — the demo can open it

**Files:** `tools/demo-preflight.mjs` (`:53` `isExpectedResetResult` **and**
`:75` `expectedTemplates`) · `tools/demo-reset.sh` · `tools/demo-up.sh:472-474`

Both scripts issue exactly `CASHFLOW_DEMO` and `DEBT_PLAN`, once per monthly
period. The register is issued **once, for `YEAR 2026`** — not per monthly
period. Extending the template list without touching the issuance loops would
demand the register in both monthly periods and find it in neither.

**These guards are behaving correctly when they go red. Extend them, keep them
exact.** An exact count turned into `>=` would pass for a register that issued
nothing.

**Two things I have not verified and you must find out by running:** whether
`POST /issuances` accepts a `YEAR`-grain period at all — the seed has `2026` and
`2027` (`seed.ts:271-272,302-303`) and `working_calendar` ends `2026-12-31`, so
2026 should be inside it — and the exact count and kinds it returns. If a `YEAR`
issuance is refused, **stop and report**: the published template still stands as
a deliverable and how the demo opens it becomes a decision, not a workaround.

- [ ] **Step 1 — issue the register by hand first** against a running demo, and
  record the response verbatim: how many rows, and the `kind` of each. Fill
  `M4_ISSUED_KINDS` from that, before changing any script.
- [ ] **Step 2 — update the four call sites** to the shape you measured.
- [ ] **Step 3 — `./tools/demo-up.sh` end to end**, and paste the preflight
  output.
- [ ] **Step 4 — walk the success path by hand.** `demo-up.sh` leaves the SPA on
  **8080** and prints the logins. Open the register, and confirm a level-1 cell
  shows a dropdown with the seeded members. *"A script does not exist until its
  success path has been walked"*, and a green publish fixture is not evidence a
  human can type in the form. Say what you saw. If you cannot reach a browser,
  say so and mark it `-not-walked` — that is a good outcome and a false claim is
  not.
- [ ] **Step 5 — `./tools/demo-down.sh`, then commit.**

### Task 5 — the three blocking validators

**Files:** `apps/api/src/submission/commit.service.ts` ·
`apps/api/src/http/api-errors.ts` · `packages/shared/src/submission.ts` ·
`apps/web/src/i18n.ts` · a new integration test

| Rule | Code | Behaviour |
|---|---|---|
| A row is part-filled | `REGISTRATION_ROW_INCOMPLETE` | 422 |
| Two rows share an objective code | `OBJECTIVE_CODE_DUPLICATE` | 422 |
| A code does not match `[level]-[unit]-[nn]` | `OBJECTIVE_CODE_MALFORMED` | 422 |

**Copy `assertMemberValues`** in the same file (added by M1b): it sits in
`recalculateSubmission`, reads values through `calculatedValue`, batches its
lookups, and throws `SubmissionCommitError`.

**Key on `binding.indicatorCode`**, populated by `getBindings`
(`apps/api/src/data/binding.repository.ts:340,353`). Never on a template code or
sheet name — a hardcoded client artefact name is banned, and a form recognised
by its data is one an administrator can re-publish.

**A blank row is not an incomplete row.** A row is incomplete only when *some*
required columns are filled and some are not. The TCT link may always be blank.

- [ ] **Step 1 — write the cases.** The control first, then one **omission case
  per required field** — code, each of the three levels, measure, detail, target
  — plus a partial row with **no code at all**, which an implementation that
  keys the whole rule off the code column would let through:
  1. a wholly blank row among filled ones — **accepted**. This is the control;
  2. seven refusals, one per required field omitted from an otherwise filled row;
  3. two rows sharing a code — `OBJECTIVE_CODE_DUPLICATE`;
  4. a code that does not match the pattern — `OBJECTIVE_CODE_MALFORMED`.
  Use the real submit path — `patchDraftCells`, then `submit` — as
  `m1b-member-values.integration.test.ts` does, and assert the refusal happens
  at **submit**: the unit must see it when they press the button.
- [ ] **Step 2 — run.** The control passes already and **that is expected**;
  every refusal case fails. Paste it.
- [ ] **Step 3 — implement.**
- [ ] **Step 4 — run and watch them pass.**
- [ ] **Step 5 — break each rule in turn** and record which cases go red:
  `M4_RED_INCOMPLETE`, `M4_RED_DUPLICATE`, `M4_RED_MALFORMED`. If a break
  produces no red, **suspect the break first** — an inert break and a blind
  fixture read identically, and only one is a finding.
- [ ] **Step 6 — the i18n keys.** Three codes, each needing **two** entries:
  `submission.error.<camelCase>` and `detail.submitFailure.<CODE>`.
  `vocabulary.test.ts` enumerates the second from `submissionFailureCodeSchema`
  and fails without it; **nothing checks the first**, and M1b shipped a message
  interpolating `{{cell}}` while the error carried `cellRef`, putting literal
  braces on the unit's screen with 529 tests green. **Render each message with
  the exact params your throw site supplies and paste the rendered Vietnamese.**
- [ ] **Step 7 — commit.**

### Task 6 — the TCT link warning, which is a detector and a renderer

**Files:** `apps/api/src/binding/binding.service.ts` ·
`apps/web/src/features/submissions/SubmissionDetail.tsx` ·
`apps/web/src/i18n.ts` · tests in `apps/api/` and `apps/web/`

**Produces:** a `WARNING`-severity `TemplateIssue`, code
`OBJECTIVE_TCT_LINK_MISSING`, for each filled register row whose TCT link is
blank — and a place on the submission screen where a person sees it.

The founder ruled this must **not** block: 402 of 811 objectives cannot be
linked today, and a hard refusal would keep them out of the register entirely.

The channel already exists end to end and you are not building it: severity
`WARNING` is in the enum (`packages/shared/src/binding.ts:10`),
`assertMaterialisationSucceeded` blocks only on `ERROR`
(`commit.service.ts:309-310`), and `submissionDetailSchema` carries
`issues: z.array(templateIssueSchema)`. **Emit it in `materialise`, beside the
issues that file already produces** — not as a throw in the commit path. A
materialisation issue reappears on every load of the screen; a submit-time
warning would be visible for one response and then gone.

`SubmissionDetail` renders nothing from `detail.issues` today — the only issue
list in the SPA is the template editor's
(`apps/web/src/features/templates/TemplateEditor.tsx:889-900`). Follow its
shape, including how it turns `severity` into a localised label. Rule #10: every
string through an i18n key.

- [ ] **Step 1 — write the failing API case**: a register with two filled rows,
  one linked and one not, materialises exactly **one** issue with that code,
  `severity: 'WARNING'`, naming the unlinked row's cell. **A blank row produces
  none** — that is the control, and without it a detector that flags all 100
  rows passes.
- [ ] **Step 2 — run and watch it fail.** Paste it.
- [ ] **Step 3 — implement the detector**, then confirm the submission still
  **submits and approves** with the warning present. If it blocks, the severity
  is wrong.
- [ ] **Step 4 — write the failing web case**: the detail screen shows the
  warning. Then implement the renderer.
- [ ] **Step 5 — run and watch both pass**, then set the severity to `ERROR` on
  purpose and confirm the submit case goes red. Record as `M4_RED_SEVERITY`.
  Restore. *A warning that would still be a warning if it blocked is not
  proven to be one.*
- [ ] **Step 6 — commit.**

## Out of scope — do not touch

- The projection into `objective`, the `collection` and `collection_field` rows,
  `record.business_key`. That is M4b. If you are writing a `record` row, stop.
- Any migration. `packages/db/migrations/` is untouched.
- `apps/api/src/data/issuance.repository.ts` and the issuance request contract —
  see *The decision this round surfaces*.
- `packages/grid/` and `packages/calc-engine/`. M1c finished the dropdown.
- The result template, the generator, the report.
- New methods in `apps/api/src/data/`. `getBindings` already carries
  `indicatorCode`.
- Consolidation, `entity_scope = 'CHILDREN'`, `consolidation_input`.
- Weakening any demo guard from an exact contract to a lower bound.
- Raising the Express body limit. With one band pair the document is small; if
  you find yourself needing it, the design has drifted — stop and say so.

## Ask first — stop and say so

- A `repeat` axis, a `rowCount`, or any band contract change. You do not need
  one.
- An issuance mode, or any change to how targets are chosen.
- Any real client vocabulary in seed data or a fixture.
- Changing the 100-row ceiling.
- Any write to `record`, `record_value`, `collection` or `collection_field`.
- Making the TCT-link rule blocking.

For everything else: **rule, do not stall.** Write
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

## Machine state — read this, it changed since v1

- **5432 is NOT free.** An unrelated container, `ptsc-postgres`, is publishing
  `0.0.0.0:5432->5432/tcp`, and `docker-compose.yml:9` defaults to that host
  port. **It is not this project's and you must not stop it.** Use the override
  the compose file already provides:

  ```bash
  POSTGRES_HOST_PORT=15432 docker compose up -d postgres
  ```

  and point `DATABASE_URL` at 15432. v1 said 5432 was free; it was when I
  measured and it is not now, which is the whole reason a brief states the
  conditions beside the number.
- **8080** is free. `demo-up.sh` needs it, and `deploy/delivery-test.sh` cannot
  run at the same time.
- **`pnpm demo:reset` does not leave anything on 8080.** It binds a temporary
  API on **3117** and kills it on exit (`tools/demo-reset.sh:21,33`), and starts
  no web server at all. Task 4's hand-walk uses `./tools/demo-up.sh`, which does
  leave the SPA on 8080 and prints the logins. v1 was wrong about this.
- Node: `eval "$(fnm env)" && fnm use 22.18.0` in **every** shell, background
  ones included. `node -v` must print `v22.18.0`.

**A papercut, reported not fixed:** `tools/agent/stray-processes.sh` counts
sibling processes of the pipeline it is invoked through, so
`tools/agent/dispose.sh 2>&1 | tail -5` reports a false stray — it is seeing
your own `tail`. Run it with no pipe.

## Before you hand back

```bash
pnpm lint && pnpm typecheck
pnpm -F @tide/db test
pnpm -F api test
pnpm -F web test
pnpm migration-check
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Baselines on `f08984c`, measured on this machine: **db 5 files / 103 tests**;
**api 81 files / 407 tests**; **web 21 files / 129 tests**; **grid 6 / 26** plus
**6 browser cases** (untouched this round — a change there means you left the
scope). A number below a baseline is a deleted test, not a passing round.

**This round changes what is on screen** — a new form, and a warning panel.
`UAT.md` is **not** yours to edit: say in the report what a tester can now do
that they could not before, and the orchestrator folds it in.

Do not commit to `main`, do not merge, do not push. Do not set
`TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Acceptance — fail closed

```
M4_OUTCOME=<PASS|BLOCKED|FAIL>
M4_TYPECHECK=<PASS|FAIL>
M4_LINT=<PASS|FAIL>
M4_DB_SUITE=<n files / n tests>        # baseline 5 / 103
M4_API_SUITE=<n files / n tests>       # baseline 81 / 407
M4_WEB_SUITE=<n files / n tests>       # baseline 21 / 129
M4_MIGRATION_CHECK=<PASS|FAIL>         # 31 migrations; no new one this round
M4_BINDING_COUNT=<n>                   # must be exactly 800, from materialise
M4_BAND_COUNT=<n>                      # the band pair — 1, not 800 declarations
M4_PUBLISH_SECONDS=<n>                 # stop and report above 30
M4_YEAR_ISSUANCE=<PASS|REFUSED and the error>
M4_ISSUED_KINDS=<n UNIT + n CONSOLIDATED, verbatim from the response>
M4_DEMO_PREFLIGHT=<paste>
M4_DEMO_WALKED=<what you saw|-not-walked and why>
M4_RED_PAIRING=<paste>                 # Task 2 Step 4
M4_RED_INCOMPLETE=<paste>              # Task 5 Step 5
M4_RED_DUPLICATE=<paste>               # Task 5 Step 5
M4_RED_MALFORMED=<paste>               # Task 5 Step 5
M4_RED_SEVERITY=<paste>                # Task 6 Step 5
M4_I18N_RENDERED=<the Vietnamese messages, rendered with real params>
M4_UNPUSHED=<git rev-list --count origin/main..HEAD>
```

Report what changed, which rule IDs it relies on, every `Ruling`, and **what you
could not do**. Never report success for work that is partly done.
