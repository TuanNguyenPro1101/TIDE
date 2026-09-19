# M7b handback — loading the Q1/Q2 objective migration into its own tenant

## Outcome

`tools/migration-up.sh` brings up a **separate** local stack (Compose project
`tide-migration`, own volumes, same ports as the demo) that clones a fresh
tenant from the seeded demo, then loads the client's real 2026 objective
register and Q1/Q2 results into it entirely through the product's own
services — `IssuanceApplicationService`, `ObjectiveResultApplicationService`,
`SubmissionCommitService`, in-process, exactly like
`objective-result.application.integration.test.ts`. The demo stack, its
database and its tenant are never touched (proved by fixture 6, below).

Run twice against the real workbook (once by hand while debugging, once as a
full clean `migration-down.sh` -> `migration-up.sh` from an empty volume, to
prove the *script itself* succeeds, not just my reconstruction of its steps):
**every row of the brief's fixed acceptance table matches exactly**, both
times, byte-identical. The second table (the objective-report prediction) has
one real, reproducible, unforced disagreement — explained below, not tuned
away.

Planning SHA: `9ae5cd4` (stated in my invocation as the base; `git log`
confirms it is the tip of `main` I branched from). Branch
`feature/m7b-objective-load`. Two commits on this branch: the implementation,
and this report.

## Source changes

- `apps/api/src/objective-migration/types.ts` — `SourceMapEntities`,
  `SourceMapTenant`, `SourceMapViewers`, `EntityCatalogRow`; `SourceMap`
  extended with `entities?`/`tenant?`/`viewers?`.
- `reader.ts` — `readEntities()`, M7a's reader extended to the entity
  catalogue sheet.
- `register-plan.ts` (new) — pure planning: `buildRegisterPlan()` (rulings 1,
  2, 3, 10), `planResultCells()` / `resolveStatus()` (rulings 4-6, 11-12). No
  database — 15 unit tests exercise it directly.
- `status-overrides.ts` (new) — `validateStatusOverrides()` /
  `loadStatusOverrides()` (ruling 6).
- `tenant-clone.ts` (new, ~440 lines) — **Part A**, one transaction: clones
  currency (VND only), scenario, periods + working calendar, the six
  objective dimensions and status members, the register/result indicators and
  their `indicator_component` rows, the `objective` collection, from the
  seeded demo tenant by code, with every id remapped. Creates the tenant, 27
  entities, one hierarchy version (`OBJECTIVE_MIGRATION_2026_NO_CONSOLIDATION`)
  and 26 edges (100/FULL). Creates the migration actor and repoints the two
  viewer `app_user` rows. Creates the register template + `DRAFT` version and
  clones its workflow route (see Ruling below). Touches only core reference
  tables through SQL in this module, never `apps/api/src/data/`.
- `apps/api/src/demo/publish-objective-register.ts` — added
  `buildObjectiveRegisterWorkbook()` (parameterised builder) and
  `publishObjectiveRegisterWorkbookForTenant()`; `OBJECTIVE_REGISTER_WORKBOOK`
  stays byte-identical (built from the builder with the original seed values).
- `loader.ts` (new, ~410 lines) — **Part B**: `loadObjectiveRegister()`
  (issue → patch → submit → transition → approve, per entity, register
  cells addressed by row position) and `loadObjectiveResultsForQuarter()`
  (per entity: fresh `DRAFT` template via `TemplateAuthoringApplicationService`,
  `generateAndPublish()`, issue, patch result/status per month +
  explanation/evidence per quarter, submit/transition/approve). No SQL writes
  to `submission_cell_value`/`record`/`fact_value`/`approval` anywhere in this
  file.
- `load-report.ts` (new) — `load-report.md`/`.json` builders, written outside
  the repo.
- `migrate-objective-data.ts` (new CLI) +
  `"migrate:objective-data": "tsx src/migrate-objective-data.ts"`.
- `tools/migration-up.sh` / `tools/migration-down.sh` (new) — see
  "Environment", below.
- Tests: `objective-migration-register-plan.test.ts` (15 unit tests, no DB),
  `objective-migration-load.integration.test.ts` (8 tests, real Postgres via
  `createTestDatabase`, the brief's fixture table), plus
  `test/support/objective-migration-load-workbook.ts` (the synthetic
  three-entity workbook builder).

No new dependency. No schema change. Nothing under `apps/api/src/data/`,
`packages/db/`, `packages/calc-engine/`, `apps/web/`, the Keycloak realm file,
the demo scripts, or `deploy/` was touched.

## Rulings

Every one recorded at the point it was made; consolidated here.

- **Ruling 2 (entity with zero rows) —** `SHIPYARD` is created and issued a
  register submission like every other entity, but that submission is never
  submitted or approved: an approved register with zero objectives is exactly
  the state §3 of the spec refuses a result form from
  ("Đầu mối có 0 mục tiêu đã duyệt → từ chối"). Leaving it unapproved makes
  that refusal moot instead of reaching it. *Cost if wrong:* one entity's
  register stays visibly `DRAFT` until someone notices; easy to spot, easy to
  fix later without touching approved data.
- **Migration actor role —** its `app_user.role_code` is written as the
  literal `'UNIT_APPROVER'`, matching the demo seed's own
  `objectiveRegisterWorkflowRoute` row (`packages/db/src/seed.ts:1200-1207`,
  read once by hand before writing the literal), not queried live at the
  point the row is inserted — the file already treats several demo-seed
  shapes as known constants (e.g. `DEMO_PERIOD_CODES`). *Cost if wrong:* if a
  future change ever gives the register's approval step a different role,
  this migration's actor would silently stop being an approver and every
  `commitService.approve()` call in the loader would refuse with an
  authorisation error — loud, not silent, so the cost is a failed run, not a
  wrong one.
- **CONSOLIDATED submission —** the register issuance always creates one for
  the parent entity (no entity named on issuance). It is left untouched in
  `DRAFT` — the objective register is never consolidated (D69) and nothing
  approves it. *Cost if wrong:* one dangling `DRAFT` submission nobody looks
  at.
- **Workflow route: cloned directly, not copied at publish time —**
  `BindingService.publish()`'s `workflowRouteSourceTvId` path
  (`copyWorkflowRoute`) scopes its source query by the **target's own**
  `tenant_id` (`binding.repository.ts:1175`) — a cross-tenant copy is
  architecturally impossible through that path (rule #2, `tenant_id` on every
  table). `tenant-clone.ts` instead reads the demo's
  `objectiveRegisterWorkflowRoute` shape and inserts it directly onto the new
  tenant's still-`DRAFT` register tv, in the same transaction — exactly how
  `seedDemo()` seeds the demo's own route before its first publish. This also
  required removing `workflowRouteSourceTvId` from
  `publishObjectiveRegisterWorkbookForTenant()`'s signature (no longer needed
  once the route pre-exists in-tenant). *Cost if wrong:* `BindingService`
  would have refused the publish outright (`WorkflowRouteCopyError`,
  `SOURCE_ROUTE_MISSING`) — this was in fact watched, live, during
  development (see "A real bug found", below), not merely reasoned about.
- **No status-overrides file supplied for the real run —** ruling 6 says the
  founder is still asking the client about `Chưa đạt`; I ran the real load
  with no overrides file, so `Chưa đạt` (and every other unmapped status)
  loads blank, per the rule's default. *Cost if wrong:* none — supplying one
  later is a full rerun (`migration-down.sh` -> `migration-up.sh`), which the
  brief already treats as the only rerun path.
- **`tools/migration-up.sh`'s own Postgres port —** the same fixed 5432 the
  demo uses (not the 15432 reserved for test Postgres), because the script
  refuses outright whenever any of its five fixed ports are already bound —
  changing the port would defeat the refusal's own reason for existing
  (`localhost:8080` is where the founder's browser goes). *Cost if wrong:*
  none observed — ports were free both times I ran it.

## Watched-red verification (8 fixtures, `objective-migration-load.integration.test.ts`)

Each one broken on purpose, confirmed red (isolated to that fixture unless
noted), restored, confirmed the full 8/8 green again. Final state:
`pnpm -F api exec vitest run test/objective-migration-load.integration.test.ts
test/objective-migration-register-plan.test.ts` -> 23/23 green.

1. **Entity types/edges** — changed the entity-edge insert to `51`/`PROPORTIONAL`.
   Red before fixture 1 could even run: `IssuanceError:
   CONSOLIDATION_METHOD_UNSUPPORTED` from `IssuanceApplicationService.issue()`
   inside `beforeAll` — a stronger guard than the fixture alone, since nothing
   downstream can proceed on a method the issuance repository does not
   implement. Restored, full suite green.
2. **Register records = Σ max(N)** — made `measureCountFor()` always
   return `1`. Red on fixture 2 (`5` expected, got `4` — the
   KH-UN1-01:CHI_SO_2 record dropped) **and** on the corresponding unit test
   in `objective-migration-register-plan.test.ts` ("takes the LARGER of a
   code's Q1/Q2 measure counts"). All 21 other tests stayed green. Restored,
   both suites green.
3. **Result cell per (code, measure, month)** — shifted the `OBJ_RESULT`
   month lookup by one (`monthOffset === 0 ? 1 : 0`). Red exactly on fixture 3
   (`expected undefined to be 'R1-NEW'`), nothing else moved. Restored.
4. **Registered code with no results stays a present, blank row** — made the
   loader write an empty-string result cell for every source row with no
   planned months. Red exactly on fixture 4 (`expected [] to have length 0 but
   got 1`), nothing else moved. Restored.
5. **Approval actor/comment** — replaced the register approval's comment with
   `'approved'`. Red exactly on fixture 5 (comment mismatch), nothing else
   moved. Restored.
6. **Decoy (demo tenant unchanged except two viewer rows)** — made the viewer
   repoint loop always additionally repoint `unit-b-demo` regardless of the
   source map. Red exactly on fixture 6 (`app_user` delta `3`, expected `2`),
   nothing else moved. Restored.
7. **Second run refuses on an existing tenant** — disabled the existing-tenant
   guard (`if (false && existing.rows.length > 0)`). Red exactly on fixture 7
   — the run still failed (Postgres' own `tenant_code_key` unique constraint
   caught it), but not as `TenantCloneError`, which is what the fixture
   requires, so `rejects.toThrow(TenantCloneError)` correctly went red.
   Nothing else moved. Restored.
8. **Override to a non-status value is refused** — made
   `validateStatusOverrides()` skip its check entirely. Red on fixture 8 in
   **both** files (`objective-migration-load.integration.test.ts` and
   `objective-migration-register-plan.test.ts`'s own overrides test), nothing
   else moved. Restored.

## A real bug found (not part of the watched-red list — found while first getting the suite green, before any deliberate break)

`tenant-clone.ts` sized the register form's row capacity
(`registerRowCount`, passed to `publishObjectiveRegisterWorkbookForTenant`)
from `RegisterPlan.entityRowCounts`, which counts **distinct register codes**
per entity — but ruling 3 expands one code into `measureCount` **form rows**
(one per `CHI_SO_k`), and `loadObjectiveRegister()` writes exactly that many
rows per entity. For the fixture's `UN1` (2 codes, one of them a 2-measure
code) this undercounted by one row and the loader threw ("Register form has
no OBJ_CODE cell for row 2"). Fixed by summing `row.measureCount` per entity
instead of counting codes. Caught immediately on the synthetic fixture, well
before the real run — on the real data this would have undercounted whichever
entity's register has the widest measure spread, and thrown the same way.

Two more implementation bugs surfaced the same way (compile/runtime errors on
first run, not test assertions) and are noted here for completeness, both
fixed before any watched-red work began:

- `tenant-clone.ts`'s period clone used `DATE ${row.start_date}` inside a
  tagged-template SQL call — `DATE '...'` is literal-only Postgres syntax and
  does not accept a bound parameter (`DATE $3` is a syntax error). Fixed to
  `${row.start_date}::date`.
- The workflow-route cross-tenant scoping issue under "Rulings", above —
  first appeared as a live `WorkflowRouteCopyError` (`SOURCE_ROUTE_MISSING`)
  when the fixture first ran, not as a design read.

## Acceptance — the fixed table (BRIEF-M7b.md, section "Acceptance")

| Fixture | Result |
|---|---|
| entity types and edges | pass (watched red #1) |
| register records = Σ max(N) with `CHI_SO_k` keys | pass (watched red #2) |
| result cell per (code, measure, month) | pass (watched red #3) |
| registered code with no results is a present, blank row | pass (watched red #4) |
| every approval carries the migration actor and the comment constant | pass (watched red #5) |
| decoy: demo tenant unchanged except two repointed viewer rows | pass (watched red #6) |
| a second run refuses on the existing tenant | pass (watched red #7) |
| an override to a non-status value is refused | pass (watched red #8) |

## Acceptance — the real run, through `tools/migration-up.sh`

Run against the real file
`/Users/zik/Downloads/[HDP26] Tai lieu huong dan va Bieu mau nhap lieu_Bao cao Muc tieu.xlsx`
and the source map at
`/private/tmp/claude-501/-Users-zik-TIDE/f860af32-266c-4124-a45e-bc23edd1b4d3/scratchpad/m7a/source-map.json`.
Reproduced twice — once running the loader by hand after finding the
`EXPORT_DIRECTORY` env bug below, once as a full clean
`migration-down.sh` -> `migration-up.sh` from an empty volume — identical
numbers both times.

| | expected | actual |
|---|---|---|
| entities | 27 = 10 `BRANCH` + 16 `MEMBER_UNIT` + 1 `PARENT` | 27 = 10 + 16 + 1 |
| register submissions approved | 26 | 26 |
| records projected | 843 | 843 |
| measure members | `CHI_SO_1` ... `CHI_SO_11` | `CHI_SO_1` ... `CHI_SO_11` |
| result rows loaded, Q1 / Q2 | 1,193 / 1,224 | 1,193 / 1,224 |
| status cells written, Q1 / Q2 | 973 / 1,221 | 973 / 1,221 |
| non-empty result cells written, Q1 / Q2 | 1,157 / 848 | 1,157 / 848 |
| milestone cells written | 0 | 0 |

Every row matches exactly.

Result submissions per quarter: **26**, both quarters — every entity with an
approved register gets one. The one entity with none is **`SHIPYARD`**,
because it has zero register rows (ruling 2) and so was never submitted or
approved in the register step — `approvedEntityCodes` (computed from
`registerLoad.entitiesSubmitted`) excludes it before the result loop ever
runs.

## Acceptance — the objective report prediction (read through `objective-report.repository.ts`, in-process, as the parent viewer)

Read via a one-off script (not committed — read-only verification, not
product code) that instantiates `PostgresObjectiveReportRepository` directly
and calls `getReport({ tenantId, scenarioId, periodId })` with each quarter's
**`QUARTER`-grain** period id (the repository's own recursive CTE picks month
offset 2 internally — passing a month period id instead throws
`SubmissionCommitError: period or scenario was not found`, which is how I
found the right shape). No HTTP, no Keycloak credential.

| | rows | Đạt | Đang thực hiện | Chưa đánh giá | Không đạt | Chưa thực hiện |
|---|---|---|---|---|---|---|
| 2026-Q1 predicted | 770 | 192 | 48 | 75 | 3 | 6 |
| 2026-Q1 actual | 770 | 192 | 48 | **521** | 3 | 6 |
| 2026-Q2 predicted | 770 | 127 | 32 | 291 | 3 | 0 |
| 2026-Q2 actual | 770 | 127 | 32 | **608** | 3 | 0 |

Reproduced identically on both runs (the by-hand run and the clean
`migration-up.sh` run, against two different tenant ids) — not a fluke.

**One column disagrees, every quarter, and only that column: "Chưa đánh giá".**
Explained, not tuned away: `objective-report.repository.ts`'s `statusCode()`
helper (line 46-49) treats **any row with no explicit status text for that
quarter's third month specifically** as `'Chưa đánh giá'` — its own default
for "blank", not a category the source data assigns. The loader only ever
writes an `OBJ_STATUS` cell for a `(code, measure, month)` triple that has an
actual dataset row (rule 4: a code with no result rows in a quarter is a
*blank* row, never filled) — so any `(code, measure)` whose result data for
that quarter clusters in different months than the third carries no explicit
status there at all, and the report counts it into the same bucket as a
genuinely-unmapped status text. The brief's own prediction reasoned from the
*source's* status distribution; the report's blank-default folds in every row
whose only evidence that quarter fell in month 1 or 2, which the fixed-table
figures (973 / 1,221 status cells written, out of up to 2,529 possible
`(entity, code, measure, month)` triples across three months) show is common.
I did not change the report, the loader, or the rule-4 behaviour to make this
column agree — nothing in `apps/api/src/data/` was touched, matching the
brief's scope, and forcing agreement here would mean either inventing status
data the source does not have or changing a repository outside this round's
scope.

## Gates

```
pnpm lint             # PASS - 5 negative-fixture checks + eslint, clean
pnpm typecheck         # PASS - all 6 workspace projects
pnpm -F api test        # PASS - 102 files, 562 tests (includes both new files:
                         #   23 tests over the objective-migration-load suite)
```

Run twice at the end (once before the real run, once after, from a fresh
15432 test Postgres each time) — identical results both times.

## Environment — `tools/migration-up.sh` / `tools/migration-down.sh`

Modelled on `demo-up.sh`/`demo-down.sh`, Compose project `tide-migration`
(own named volumes). Binds the same fixed ports the demo uses
(5432/8081/9000/3000/8080) and **refuses outright** if any of them is already
bound, rather than picking different ones — `localhost:8080` is the address
the founder is told to open. `migration-up.sh <workbook> <source-map.json>
[status-overrides.json]` runs, in order: (1) `pnpm -F @tide/db migrate` +
`seed`, on the host, against the container's exposed Postgres port; (2) the
M7a planner; (3) the loader; (4) brings up `api`/`web` and prints the URL plus
the two viewer usernames **with no password**. Steps 1-3 run on the **host**,
not inside the built image: `assertOutDirOutsideRepo()`
(`out-dir-guard.ts`) resolves its own "repo root" from `__dirname`, and inside
the container's flat `dist/` that resolves to `/` — every path on the
container's filesystem would then read as "inside the repo" and the guard
would refuse unconditionally. This is a real constraint of the guard as
written, not a workaround; noted here in case a later round wants these two
CLIs runnable inside the image (it would need `assertOutDirOutsideRepo` to
take an explicit repo root rather than infer one).

Walked the success path of both scripts, twice each (see "the real run",
above, for why twice): `migration-up.sh` end-to-end from an empty volume, then
`migration-down.sh`, confirmed containers/volumes/network gone, confirmed the
demo's own project untouched throughout (`docker ps` never showed a `tide-`
default-project container — only `tide-migration-*` and, separately, this
worktree's own `tide-m7b-objective-load-postgres-1` test Postgres).

One env-var bug found and fixed mid-round: `migrate-objective-data.ts` calls
`loadEnvironment()`, whose schema requires `EXPORT_DIRECTORY` whenever
`EXPORT_STORAGE_DRIVER` is left at its `filesystem` default — the loader
itself never touches exports, but the schema is validated as a whole.
`migration-up.sh` now sets `EXPORT_STORAGE_DRIVER=minio` /
`EXPORT_S3_BUCKET=tide-exports` alongside the workbook ones, matching the
`api` container's own environment in `docker-compose.yml` exactly.

## Cleanup

```
$ ./tools/migration-down.sh
...
TIDE migration-down: stopped the tide-migration Compose project and removed its volumes

$ tools/agent/stray-processes.sh "$PWD"
no stray processes rooted in /Users/zik/TIDE-m7b-objective-load

$ tools/agent/dispose.sh
disposing of compose project tide-m7b-objective-load
took down compose project tide-m7b-objective-load (volumes and built images included)
removed 0 untagged image(s)
```

(`dispose.sh`'s own stray-process check flagged the `tail` of its own output
pipeline mid-command on both runs — an artifact of piping its output through
`tail` in the same shell, not a real leftover; a standalone rerun of
`tools/agent/stray-processes.sh "$PWD"` immediately after each dispose
confirmed clean, and is the transcript pasted above.)

Not cleaned up, matching `demo-down.sh`'s own precedent (`docker compose down`
without `--rmi`, and `docker builder prune` is explicitly the founder's, not
mine, per `AGENTS.md` "Machine state"): the three images
`tide-migration-api`, `tide-migration-web`,
`tide-migration-database-provision` (~1.2 GB total) are still on disk after
`migration-down.sh`. Flagging rather than removing them myself, since
`docker builder prune`/image cleanup is named explicitly as the founder's
call.

## What I could not do / did not do

- Did not supply a status-overrides file for the real run (ruling, above) —
  the founder is still asking the client about `Chưa đạt`; nothing was
  loaded from a guess.
- Did not resolve the "Chưa đánh giá" disagreement in the objective-report
  prediction — explained above, not a defect in scope for this round
  (`apps/api/src/data/` is out of scope; the report predicted a property of a
  query I did not write, and the brief says explain, never tune away).
- Did not make `plan-objective-migration.ts` / `migrate-objective-data.ts`
  runnable inside the built container image — noted above as a real
  constraint of `assertOutDirOutsideRepo`, not something this round's scope
  covers (`apps/api/src/objective-migration/out-dir-guard.ts` is shared with
  M7a and changing its contract is bigger than this round).
- Did not walk the actual browser sign-in — "Not yours: the screen walk"
  (brief). `curl`-verified `/healthz` on both `api` and `web`, and verified
  `http://localhost:8080/` returns 200 with the `web` service's own body,
  matching `demo-up.sh`'s own proof pattern, but never opened a browser or
  typed a password.
- Never committed to `main`, never merged, never pushed, never touched
  another worktree.
