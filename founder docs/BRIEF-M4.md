# BRIEF-M4 — the registration form a unit can fill and submit

**Version 1.** Packages: `packages/db` (seed only, **danger zone**), `apps/api`,
and one authoring script.

Rules that bind: `AGENTS.md` — rule **#10** (no hardcoded display strings),
the ban on **any real entity, project, customer or sheet name under `packages/`
or `apps/`**, *"a fixture that cannot tell the right answer from the wrong one
is not a fixture"*, *"an authorisation fixture must use a subject that has
something to hide"*, *"a script does not exist until its success path has been
walked"*, and **"boot the real thing once — a test that verifies the pieces is
not a test of the assembly."**

**Danger zone: `packages/db/src/seed.ts`.** Task 1 and Task 2 add rows there and
get a line-by-line founder review. No migration: everything this round needs
already exists in the schema.

## Revision

This is **v1**, written against `370ce48` on local `main`, which is what the
founder has just pushed and what CI is running. **Run
`git rev-list --count origin/main..HEAD` yourself** and report it — it was **0**
when this was measured, and the commit adding this brief makes it 1.

Design this round implements: `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`
§1.1, §2.1 and §4.2. Read §2 first — the year lifecycle is why this form has to
exist before anything else in the workstream can run.

### Scope: two things the spec's §7 row puts here have been moved

The spec's M4 row reads *"Template đăng ký · 4 validator · hình chiếu lúc duyệt
cuối"*. This brief carries the template and **three** validators. Both changes
are deliberate, both are the founder's to overrule, and here is the evidence for
each.

**The projection into the `objective` collection moves to its own round (M4b).**
It writes into the record store, in `commit.service.ts`, in the same transaction
as the fact write — and **nothing in this repository has ever written a `record`
row.** `grep` for an insert into `record` across `apps/api/src` and
`packages/db/src` returns nothing; `seed.ts` creates exactly one `dim_tuple`,
the empty arity-0 one, at `:933`, and no `dimension`, `dimension_member`,
`collection`, `collection_field` or `record` at all. A first-ever writer into a
danger-zone store deserves its own founder review, not one buried under a
hundred-row template task. It is also strictly downstream: the register has to
exist and be fillable before there is anything to project.

**`OBJECTIVE_TCT_LINK_MISSING` is not built, because the channel it needs does
not exist.** The spec makes it a **warning that does not block**. `CommitResult`
(`apps/api/src/submission/commit.service.ts:42-47`) carries `submissionId`,
`snapshotId`, `factsWritten` and `event` — nothing else. The word *warning* does
not appear anywhere in `commit.service.ts` or `packages/shared/src/submission.ts`.
A submit either throws `SubmissionCommitError` or succeeds silently; there is no
third outcome. Building a warnings array across the commit result, the submit
response schema and the SPA — for exactly one warning — is abstraction for one
call site, and the information is already promised elsewhere: §5's report shows
the TCT link rate (49.6% today) for every unit. **If the founder wants the
warning at submit time, that is a separate round that builds the channel first**
— say so and it will be written.

## Why this round exists

Everything else in this workstream stands on the register. The result form is
generated from the approved register (§3); the report counts approved result
forms (§5); the migration lands historical rows against registered objectives
(§8.1). Until a unit can open a registration form, type a hundred rows and press
*Gửi duyệt*, none of that has an input.

M1b made the server refuse a status the catalogue does not declare. M1c made the
grid offer that catalogue as a dropdown. **Neither has ever run against real
vocabulary**, because there is none: the dimension registry is empty in every
environment this project has. This round fills it and puts a form on top of it.

## The shape, decided — implement these, do not re-open them

**Eight columns, one hundred rows.** The row count is fixed here, before the
measurement, exactly as the spec fixes it: the largest unit today has 73
objectives, 100 is the ceiling, and a unit that needs a 101st gets a
supplementary registration (§2.2) — it does not get a silently truncated form.

| Column | `value_type` | Why |
|---|---|---|
| objective code | `TEXT` | validated for shape by `OBJECTIVE_CODE_MALFORMED` |
| level 1 / 2 / 3 | `MEMBER` | three dimensions, three dropdowns |
| TCT link | `TEXT`, may be blank | 402 of 811 cannot be linked today |
| measure | `MEMBER` | the registered measure vocabulary |
| detail | `TEXT` | |
| target | `TEXT` | prose this year; C8/C9 add `target_op`/`target_num` later |

**`owner_department` is not a column.** §1.1 lists it as a `collection_field`;
§2.1's column list does not have it, and the two are consistent — the owner is
the submitting entity, already on the submission. Do not add a cell for a value
the server already knows.

**Every one of the 800 cells gets its own binding declaration, written by a
loop.** Bands cannot express this form: a band must declare at least one axis
(`packages/shared/src/api-contract.ts:175`, `.min(1)`) and every axis *varies* something, while
these hundred rows are identical in indicator, period, scope and tuple — they
differ only in `cellRef`. `publishTemplateRequestSchema.bindings` has no cap.
A binding is what makes a cell editable at all: `binding.service.ts:916` reads
`editableNow = Boolean(binding && …)`, so a cell with no binding is `locked`.
**Do not invent a "repeat" axis** — that is an Ask-first contract change, and
this round does not need it.

**All eight indicators are `INPUT_ONLY` with `agg_method = 'NONE'`**, which
`0031`'s two constraints require of every non-numeric type. The four `MEMBER`
ones name their dimension; the four `TEXT` ones must not
(`indicator_member_needs_dimension` is a biconditional).

**Neutral vocabulary only.** `AGENTS.md` forbids a real entity, project,
customer or sheet name anywhere under `packages/` or `apps/`, and the client's
objective codes embed unit abbreviations. Seed member codes that are obviously
placeholders. The real vocabulary is loaded by an administrator against a
running system; it never enters the repository.

## The work

### Task 1 — the vocabulary — DANGER ZONE

**Files:**
- Modify: `packages/db/src/seed.ts` — **danger zone**
- Test: `packages/db/test/seed.test.ts` (extend)

**Produces:** five `dimension` rows under the seeded tenant, with members:
three objective levels, one measure vocabulary, and the result-status
vocabulary M1b's tests keep creating by hand.

- [ ] **Step 1 — read the precedent.** `seedDemo` at `seed.ts:784` and the
  indicator insert at `:833`. Follow its shape: explicit ids from `SEED_IDS`,
  `ON CONFLICT DO NOTHING` where the surrounding code uses it, and the
  determinism the existing seed test asserts.
- [ ] **Step 2 — extend the seed test first, and watch it fail.** The suite
  already has *"produces identical identifiers and row counts from a second
  clean run"*; assert the exact dimension codes and the exact member count per
  dimension. **Exact counts, not "greater than zero"** — a seed that creates one
  dimension and no members satisfies a non-empty assertion.
- [ ] **Step 3 — add the rows.** Placeholder codes. At least **three** members
  per dimension: a single-member dimension cannot tell a dropdown that offers
  the right list from one that offers the first row of any list.
- [ ] **Step 4 — run `pnpm -F @tide/db test`**, including the rollback case.
- [ ] **Step 5 — commit**, saying in the message that this is a danger-zone file
  and the change is seed data.

### Task 2 — the eight indicators — DANGER ZONE

**Files:**
- Modify: `packages/db/src/seed.ts` — **danger zone**
- Test: `packages/db/test/seed.test.ts` (extend)

**Consumes:** Task 1's dimension ids.
**Produces:** eight indicators as tabled above.

- [ ] **Step 1 — write the failing assertion**: each of the eight exists, with
  the right `value_type`, and each `MEMBER` one points at the right dimension.
  **Assert the pairing, not the presence** — eight indicators all pointing at
  dimension 1 satisfy a presence check and would ship three wrong dropdowns.
  That exact defect was found in M1c by breaking a fixture that could not see
  it; do not rebuild it here.
- [ ] **Step 2 — run and watch it fail.**
- [ ] **Step 3 — add the indicators.**
- [ ] **Step 4 — run, watch it pass**, then **break one pairing on purpose**
  (point level 2 at level 1's dimension) and confirm the assertion is what goes
  red. Record as `M4_RED_PAIRING`. Restore.
- [ ] **Step 5 — commit.**

### Task 3 — the registration template

**Files:**
- Create: `apps/api/src/demo/publish-objective-register.ts`
- Modify: `apps/api/src/publish-demo.ts` (invoke it)
- Modify: `tools/demo-preflight.mjs:75` (the demo contract — see Step 6)
- Test: `apps/api/test/` — a new publish fixture

**Consumes:** Tasks 1 and 2.
**Produces:** a published template version whose form has 100 rows × 8 editable
columns, each `MEMBER` column carrying its dimension's vocabulary.

- [ ] **Step 1 — read the precedent in full**: `apps/api/src/demo/publish.ts`
  (267 lines) builds `DEMO_WORKBOOK` programmatically and publishes it, and
  `publish-debt-plan.ts` beside it is the second one. Copy that shape.
- [ ] **Step 2 — write the failing fixture.** Publish the register, then assert
  **through `BindingService.materialise`**, not against the document you just
  built — a fixture that asserts the object it constructed proves nothing
  (`AGENTS.md`: *"a fixture whose expected value came from the code under test
  proves nothing"*). Assert:
  - exactly **800** bindings, and exactly 100 editable cells in the objective-code
    column;
  - the first row, the **last** row (row 100 — an off-by-one in the loop leaves
    99 and every "greater than 90" assertion stays green), and one middle row are
    all editable;
  - each `MEMBER` column's materialised `vocabulary` equals **its own**
    dimension's members — four columns, four different lists, asserted
    separately. Three of four sharing one list is the M1c defect;
  - a `TEXT` column carries **no** `vocabulary` property at all
    (`Object.hasOwn`, not `=== undefined`).
- [ ] **Step 3 — run and watch it fail.**
- [ ] **Step 4 — implement the authoring script.**
- [ ] **Step 5 — run and watch it pass**, and **report the wall-clock time of
  the publish call**. Pre-committed here, before the measurement: **if
  publishing this one template takes more than 30 seconds on your laptop, stop
  and report it** rather than continuing. M6 generates 27 of these per quarter
  on the same path, and a number nobody looked at now becomes a number nobody
  can fix later. This is a smoke signal on a laptop, not a performance
  commitment — `B3.5` owns the real numbers.
- [ ] **Step 6 — the demo contract, which this round breaks on purpose.**
  `tools/demo-preflight.mjs:75` reads

  ```js
  const expectedTemplates = ['CASHFLOW_DEMO', 'DEBT_PLAN'];
  ```

  and `demo-up.sh` fails on it, so publishing a third template from
  `publish-demo.ts` turns the demo red until the expectation is updated. **That
  guard is behaving correctly — extend it, do not remove it**, and keep it
  exact: three named templates and an exact submission count, never a lower
  bound. A `>= 20` would pass for a register that issued nothing.

  **Two things here I have not verified and you must find out by running:**
  whether `POST /issuances` accepts a `YEAR`-grain period at all (the seed has
  `2026` and `2027` at `seed.ts:271-272,302-303`, and `working_calendar` ends
  `2026-12-31`, so 2026 should be inside it and 2027 should refuse), and what
  submission count a register issuance actually produces for the demo's four
  entities. If a `YEAR` issuance is refused, **stop and report** — publishing
  the template still stands as a deliverable, and how the demo opens it is then
  a decision, not a workaround.
- [ ] **Step 7 — walk the success path by hand.** `pnpm demo:reset`, open the
  register in a browser, and confirm a level-1 cell shows a dropdown with the
  seeded members. *"A script does not exist until its success path has been
  walked"* — and a green publish fixture is not evidence that a human can type
  in the form. Say what you saw. If you cannot reach a browser, say that instead
  and mark the step `-not-walked`; that is a good outcome and a false claim is
  not.
- [ ] **Step 8 — commit.**

### Task 4 — the three blocking validators

**Files:**
- Modify: `apps/api/src/submission/commit.service.ts`
- Modify: `apps/api/src/http/api-errors.ts`
- Modify: `packages/shared/src/submission.ts`
- Modify: `apps/web/src/i18n.ts`
- Test: a new integration test in `apps/api/test/`

**Consumes:** Task 3's template.
**Produces:** three refusals at submit.

| Rule | Code | Behaviour |
|---|---|---|
| A row is part-filled | `REGISTRATION_ROW_INCOMPLETE` | 422 |
| Two rows share an objective code | `OBJECTIVE_CODE_DUPLICATE` | 422 |
| A code does not match `[level]-[unit]-[nn]` | `OBJECTIVE_CODE_MALFORMED` | 422 |

**The precedent to copy is `assertMemberValues`** in the same file, added by
M1b: it sits in `recalculateSubmission`, reads cell values through
`calculatedValue`, batches its lookups, and throws `SubmissionCommitError`.
Put these three beside it.

**Key the validators on `binding.indicatorCode`**, which `getBindings`
populates (`apps/api/src/data/binding.repository.ts:340,353`). Do **not** key on
a template code or a sheet name — a hardcoded client artefact name is banned,
and a form that is recognised by its data is a form the administrator can
re-publish.

**A blank row is not an incomplete row.** M1b skips a blank member cell on
purpose so a unit with 20 objectives can leave 80 rows empty. A row is
incomplete only when *some* of its required columns are filled and some are
not. The TCT link may always be blank.

- [ ] **Step 1 — write four failing cases**, one per rule plus the one that
  decides whether the form is usable at all:
  1. a wholly blank row among filled ones — **accepted**;
  2. a row with a code and no measure — refused, `REGISTRATION_ROW_INCOMPLETE`;
  3. two rows with the same code — refused, `OBJECTIVE_CODE_DUPLICATE`;
  4. a code that does not match the pattern — refused,
     `OBJECTIVE_CODE_MALFORMED`.
  Case 1 is the control and it must stay green through every break below.
  Use the real submit path — `patchDraftCells`, then `submit` — the way
  `m1b-member-values.integration.test.ts` does. Assert the refusal happens at
  **submit**, not at approve: the unit must see it when they press the button.
- [ ] **Step 2 — run and watch all four fail** (three refusals absent, and case
  1 failing only if you wrote it wrong). Paste it.
- [ ] **Step 3 — implement.**
- [ ] **Step 4 — run and watch them pass.**
- [ ] **Step 5 — break each rule in turn** and record which case goes red:
  `M4_RED_INCOMPLETE`, `M4_RED_DUPLICATE`, `M4_RED_MALFORMED`. If a break
  produces no red, **suspect the break first** and say so — an inert break and a
  blind fixture read identically, and only one is a finding.
- [ ] **Step 6 — the i18n keys.** Three codes, each needing **two** entries:
  `submission.error.<camelCase>` for the message and
  `detail.submitFailure.<CODE>` for the queue label. `vocabulary.test.ts`
  enumerates the second from `submissionFailureCodeSchema` and will fail without
  it; **nothing checks the first**, and M1b shipped a message interpolating
  `{{cell}}` when the error carried `cellRef`, which put literal braces on the
  unit's screen with 529 tests green. **Render each message with the exact
  params your throw site supplies and paste the rendered Vietnamese.**
- [ ] **Step 7 — commit.**

## Out of scope — do not touch

- The projection into `objective`, the `collection` and `collection_field` rows,
  and `record.business_key`. That is M4b. If you find yourself writing a
  `record` row, stop.
- Any migration. `packages/db/migrations/` is untouched this round.
- `packages/grid/` and `packages/calc-engine/`. M1c finished the dropdown.
- The result template, the generator, the report.
- `apps/api/src/data/` — reads only, and no new method. `getBindings` already
  carries `indicatorCode`.
- The consolidation layer, `entity_scope = 'CHILDREN'`, `consolidation_input`.

## Ask first — stop and say so

- A `repeat` axis, a `rowCount`, or any other band change.
- A warnings channel on the commit result (see the Scope section — that is a
  founder decision, not a round's).
- Any real client vocabulary in seed data or a fixture.
- Changing the 100-row ceiling.
- Any write to `record`, `record_value`, `collection` or `collection_field`.
- Weakening `tools/demo-preflight.mjs` from an exact contract to a lower bound.

For everything else: **rule, do not stall.** Write
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

## Machine state you can rely on

Verified free on 2026-09-10:

- **5432 and 8080 are free.** Nothing of mine is holding them.
- Tasks 1, 2 and 4 need PostgreSQL: `docker compose up -d postgres` from **your
  worktree**, which is its own Compose project.
- Task 3 Step 6 needs `pnpm demo:reset` and a browser, which binds **8080**.
  Run it when nothing else of yours is on that port; `demo-up.sh` and
  `deploy/delivery-test.sh` cannot both run.
- Node: `eval "$(fnm env)" && fnm use 22.18.0` in **every** shell. `node -v`
  must print `v22.18.0`.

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

Baselines on `370ce48`, measured on this machine: **db 5 files / 103 tests**;
**api 81 files / 407 tests**; **web 21 files / 129 tests**; **grid 6 / 26** and
**6 browser cases** (untouched this round — a change there means you left the
scope). A number below a baseline is a deleted test, not a passing round.

**This round changes what is on screen**: a new form a unit can open. `UAT.md`
is **not** yours to edit — say in the report what a tester would now be able to
do that they could not before, and the orchestrator will fold it in.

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
M4_BINDING_COUNT=<n>                   # must be exactly 800
M4_PUBLISH_SECONDS=<n>                 # stop and report above 30
M4_YEAR_ISSUANCE=<PASS|REFUSED and the error>   # Task 3 Step 6 — unverified when this was written
M4_DEMO_WALKED=<what you saw|-not-walked and why>
M4_RED_PAIRING=<paste>                 # Task 2 Step 4
M4_RED_INCOMPLETE=<paste>              # Task 4 Step 5
M4_RED_DUPLICATE=<paste>               # Task 4 Step 5
M4_RED_MALFORMED=<paste>               # Task 4 Step 5
M4_I18N_RENDERED=<the three Vietnamese messages, rendered with real params>
M4_UNPUSHED=<git rev-list --count origin/main..HEAD>
```

Report what changed, which rule IDs it relies on, every `Ruling`, and **what you
could not do**. Never report success for work that is partly done.
