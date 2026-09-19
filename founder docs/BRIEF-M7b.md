# BRIEF-M7b — load the Q1/Q2 objective migration into its own tenant

**Version 1.** Implementation round. Target model: **Sonnet 5** (Claude
subagent), effort high.

## Revision

**v1.** Reviewed once by a second model (two faults, both fixed before
handout). Measured against local `main` at `6fabd4b` (M7a merged). The planning
commit that adds this brief and its prompt is necessarily one commit later.
Record that SHA as your base. Nothing else landed between them.

Read in full: `AGENTS.md`, `MEMORY.md`, `apps/api/AGENTS.md`,
`packages/db/AGENTS.md`, `packages/shared/AGENTS.md`,
`founder docs/BRIEF-M7a.md` and `founder docs/REPORT-M7a.md`,
D69 in `founder docs/ENGINEERING-DECISIONS.md`, and §§1.1, 2, 8.1 of
`founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`.

## Outcome

One command brings up a **separate** local stack in which the founder signs in
with the existing demo accounts and sees the client's real 2026 objective
register and its Q1/Q2 results. Everything was loaded through the product's own
services and approved by a migration actor, with the note that it is a best
guess under §8.1. The demo stack, its database and its tenant are never
touched.

## Founder rulings (2026-09-19) — implement, do not revisit

1. **The submitting entity of a code is its middle token** (as in M7a).
   Register column E goes into the `owner_department` field.
2. **27 entities** from the catalogue: 10 `BRANCH`, 16 `MEMBER_UNIT`,
   1 `PARENT`. Every entity hangs directly under the parent. The one entity with
   no register row is still created.
3. **Measure members `CHI_SO_1..N` for every code.** A single-measure code gets
   `CHI_SO_1`. A code's register row count is the **larger** of its Q1 and Q2
   measure counts (at least 1). A quarter with fewer measures leaves the extra
   row blank.
4. **A registered code with no result rows in a quarter is a blank row in that
   quarter's approved form.** Do not drop it and do not fill it.
5. **A result code absent from the register is not loaded.** It stays in the
   M7a reconciliation list.
6. **Unmapped statuses load as blank.** This covers `0`, empty, and `Chưa đạt`
   in any case. The founder is asking the client about `Chưa đạt`, so accept an
   optional overrides file `{ "<raw text>": "<one of objectiveStatusCodes>" }`
   **outside the repo**. Reject an override whose target is not a status code.
7. **No backdating.** Approvals carry the real time of the run. The approver is
   a migration actor that cannot sign in, and every approval's `comment` says
   the data is migrated from the workbook, is a best guess under §8.1, and
   awaits the client's review. Put that sentence in one constant.
8. **Viewers reuse the demo Keycloak accounts.** The source map's `viewers`
   names which demo account maps to which entity. No realm change.
9. Milestone is handled by ruling 11 below.

## My rulings, from measuring the M7a output

10. **Level members use the source text as both code and name.** This follows
    the status-member precedent in `packages/db/src/seed.ts:919-936`. There are
    4 / 13 / 72 distinct non-empty values. **Exactly one register row has an
    empty level 3**, and `commit.service.ts:464-479` refuses any register row
    with an empty level (`REGISTRATION_ROW_INCOMPLETE`). Left alone, that one
    row would refuse its entity's **whole** register. Ruling: give that cell a
    placeholder level-3 member whose code and name are
    `(Trống trong file gốc)`, held in one constant. It is added to the level-3
    dimension like the others, and the load report lists the row. This is an
    explicit marker of absence, not an invented category, and the client
    replaces it through a new register version. *Cost if wrong:* one row
    carries a visible placeholder until the client fixes it. Every other
    required register field is non-empty in all 811 rows (measured).
11. **`OBJ_MILESTONE` stays blank.** In all 2,420 result rows the milestone
    equals the row's own report date, so it is a formula echo of column A and
    not a completion milestone. Loading it would present the report date as a
    commitment. State this in the load report.
12. **`OBJ_EXPLANATION` and `OBJ_EVIDENCE` are quarter-level** in the product
    (`apps/api/src/objective-results/generator.ts`, bands `Q3`/`R3`), while
    the source repeats them per month. Across both quarters **no
    (code, measure) carries two different non-empty values**, so take the one
    non-empty value. If a run ever finds two, refuse and list them. Never
    choose one silently.

## Environment — a second Compose project, never the demo's

- `tools/migration-up.sh` and `tools/migration-down.sh`, modelled on
  `tools/demo-up.sh` / `demo-down.sh`. They must use a **different Compose
  project name**, so the named volumes differ. It binds the same ports as the
  demo (8080 and the rest), so `migration-up.sh` **refuses to start while the
  demo project is running** and says so. `migration-down.sh` removes only its
  own project and volumes. Walk the success path of both scripts once; a script
  whose success path nobody ran does not exist (`AGENTS.md`).
- `migration-up.sh <workbook> <source-map.json> [status-overrides.json]` runs,
  in order:
  1. migrate + seed. The seed's demo tenant exists in this database too; it is
     the clone source below, and it is a decoy.
  2. the M7a planner, writing to a temp directory outside the repo.
  3. the loader (below).
  4. a preflight that prints the URL and the two viewer logins **without
     passwords**.
- The source map is
  `/private/tmp/claude-501/-Users-zik-TIDE/f860af32-266c-4124-a45e-bc23edd1b4d3/scratchpad/m7a/source-map.json`.
  It now also carries `entities` (catalogue rows, branch codes, parent code),
  `tenant` (code and name) and `viewers`. **Every real name comes from that
  file or the workbook at runtime.** None may appear under `apps/`,
  `packages/` or `tools/`.
- The loader refuses to run if the tenant code already exists. A rerun is
  `migration-down.sh` then `migration-up.sh`. No update-in-place path.

## Part A — tenant bootstrap

A module under `apps/api/src/objective-migration/` that, in **one
transaction**, creates the migration tenant:

- **Clone by code from the seeded demo tenant** of the same database, with new
  ids and every foreign key remapped. Clone the currency rows the clone needs,
  the scenario, periods, working calendar, the six objective dimensions, the
  status members, the register and result indicators, their
  `indicator_component` rows, and the `objective` collection with its fields.
  The seed stays the single definition of these. **Never** retype a definition
  that the seed already holds (`AGENTS.md`: "find the second copy").
- Create the tenant, 27 entities, one hierarchy version and 26 edges. Branch
  edges are `100`/`FULL` as D69 requires. Member-unit edges are also
  `100`/`FULL`: the true ownership is unknown and nothing in this tenant is
  consolidated. Name the hierarchy version so it says that, and state it in the
  load report.
- Create the level members (ruling 10) and the measure members
  `CHI_SO_1..max N`.
- Create the migration actor's `app_user` on the parent entity with the role an
  approver of both the register and the results needs. Read the workflow routes
  to find it; do not guess. Then **repoint** the two viewer accounts'
  existing `app_user` rows (`external_subject` is unique per database) to their
  mapped entities: update `tenant_id` **and** `entity_id` together, because
  `(entity_id, tenant_id)` is a composite foreign key
  (`packages/db/migrations/0014_app_user.sql:13`), and keep the roles the demo
  gave them.
- Create the register template and version as `DRAFT`, and **publish it
  through the publisher**, as `apps/api/src/demo/publish-objective-register.ts`
  does, with the new tenant's indicator ids. If that file needs a
  parameterised builder, add one and keep its current export byte-identical in
  behaviour. Copy the workflow routes' shape from the demo tenant's register
  template.

Part A touches core reference tables through SQL in a tool, like the seed does.
It is **not** in `apps/api/src/data/` and must not change anything there. I
will review it line by line.

## Part B — load through the product

Call the product's services **in-process**, as
`apps/api/test/objective-result.application.integration.test.ts` does
(`IssuanceApplicationService`, `ObjectiveResultApplicationService`,
`SubmissionCommitService`, the repositories, `RequestContextProvider`). Do not
call the HTTP API, and do not write `submission_cell_value`, `record`,
`fact_value`, `approval` or any submission state with SQL. **The only
database writes outside the services are Part A's.** The file store is the
stack's real object store, not the in-memory one.

1. Issue the register template for period `2026` (YEAR). Patch every
   register row, submit, and approve as the migration actor with the ruling-7
   comment. The register projection creates the objective members and the
   records.
2. For `2026-Q1` and `2026-Q2`: generate the result templates, issue them,
   patch result and status per month and explanation/evidence per quarter,
   submit, and approve as the migration actor.
3. Write `load-report.md` and `load-report.json` next to the M7a output
   (outside the repo). Include, per quarter, dataset rows → cells written →
   rows left blank, per entity; the rulings 4, 6, 11 and 12 counts; and every
   refusal.

**Stop, do not work around:** if a service refuses a blank cell, a blank
status, or anything else the rulings require. Also stop if an authorisation
check would need bypassing, or if anything in a danger zone would have to
change. Report the exact error and the call that raised it.

## Acceptance — fixed before you start

**Tests** (vitest, `*.test.ts`, real database via `createTestDatabase`) over a
**synthetic** workbook with neutral tokens: three entities (one branch, one
unit, parent), one resubmitted code, one multi-measure code, one registered
code with no results, one unmapped status, one override. Assert, by
hand-derived literals:

| Fixture | Rejects |
|---|---|
| entity types and edges | a branch as `MEMBER_UNIT`; an edge not `100`/`FULL` on a branch |
| register records = Σ max(N) with `CHI_SO_k` keys | loading only the Q1 or only the Q2 measure count |
| a result cell per (code, measure, month) equal to the dataset row, read back from the approved submission | writing measure 2 into measure 1's row; a month shifted by one |
| the registered code with no results is a present, blank row in the approved form | dropping it |
| every approval carries the migration actor and the comment constant | approving as a viewer; a missing note |
| **decoy:** the demo tenant's counts of `submission`, `record`, `fact_value`, `approval` and `app_user`, taken before the load, are unchanged after it except for the two repointed viewer rows | a tenant predicate missing anywhere in the load |
| a second run refuses on the existing tenant | a silent double load |
| an override to a non-status value is refused | trusting the overrides file |

Watch each one fail against a deliberate break, restore, and rerun green.

**The real run**, through `tools/migration-up.sh`, must report the following.
These are derived from the M7a dataset, not from your code.

| | value |
|---|---|
| entities | 27 = 10 `BRANCH` + 16 `MEMBER_UNIT` + 1 `PARENT` |
| register submissions approved | 26 |
| records projected | 843 |
| measure members | `CHI_SO_1` … `CHI_SO_11` |
| result rows loaded, Q1 / Q2 | 1,193 / 1,224 (Q1 skips 3 rows of the one unregistered code) |
| status cells written, Q1 / Q2 | 973 / 1,221 |
| non-empty result cells written, Q1 / Q2 | 1,157 / 848 |
| milestone cells written | 0 |

Then read the M6 objective report **through its service** for both quarters as
the parent viewer. My reading of `objective-report.repository.ts` (month
offset 2, parent entity excluded) predicts the numbers below. They are a
prediction about a query I did not write, so a difference is to be explained
row by row, never tuned away:

| | rows | Đạt | Đang thực hiện | Chưa đánh giá | Không đạt | Chưa thực hiện |
|---|---|---|---|---|---|---|
| 2026-Q1 | 770 | 192 | 48 | 75 | 3 | 6 |
| 2026-Q2 | 770 | 127 | 32 | 291 | 3 | 0 |

Result submissions per quarter: every entity with an approved register gets
one. Report the count and say which entity has none, and why.

**Not yours:** the screen walk. Signing in needs a password, and no agent types
one. Leave the stack **down** at handback (`migration-down.sh`, then
`tools/agent/dispose.sh`). The founder will bring it up.

## Out of scope — do not touch

Anything under `apps/api/src/data/`, `packages/db/` (migrations, seed,
schema), `packages/calc-engine/`, `apps/web/`, the Keycloak realm file, the
demo scripts' behaviour, and `deploy/`. No new dependency. A defect you find in
a danger zone is **reported, not fixed**.

## Ask first — stop, do not decide

- Any schema change, migration, or edit to `seed.ts`.
- Any SQL write to a table Part B lists as service-only.
- Any change to a founder ruling above, or a real name under `apps/`,
  `packages/` or `tools/`.
- Using a Keycloak credential for anything.

Everything else is ordinary ambiguity: rule on it, and record it as
`Ruling: <decision> — <reason> — <cost if wrong>`.

## Machine state

Measured 2026-09-19 before handout: ports 5432, 8080, 8081, 9000 and 15432
are all free on the host, and the demo stack is down. Other projects'
`supabase_*` containers are running on 543xx ports; never touch them. Use
15432 for your test PostgreSQL. Node
`v22.18.0` via `fnm` in every shell. `docker builder prune` is mine, not yours.
