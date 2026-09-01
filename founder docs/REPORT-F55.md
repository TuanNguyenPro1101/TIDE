# REPORT F55 — refuse what the roll-up cannot honour, and stop the app rewriting who approved

Round run against `BRIEF-F55.md` **v1** at `38405cc`. Worktree
`feature/f55-append-only-approval`. `git rev-list --count origin/main..HEAD` = 6
(F54 merge, the consolidation-decision commit `af67ac0`, the brief, and the
worktree branch base). Entirely danger-zone work, by design.

```
F55_VERDICT=WIRED
F55_METHOD_REFUSAL_IN_TRANSACTION=YES
F55_METHOD_REFUSAL_NAMES_EDGES=YES
F55_METHOD_CHECKS_WHOLE_HV=YES
F55_METHOD_FIXTURE_RED=YES
F55_METHOD_INVERSE_FIXTURE=PASS
F55_ERROR_CODE=CONSOLIDATION_METHOD_UNSUPPORTED
F55_ERROR_HTTP_STATUS=422
F55_I18N_KEY_PRESENT=YES
F55_CHECK_CONSTRAINT_UNCHANGED=YES
F55_RESOLVER_UNCHANGED=YES
F55_EXISTING_WRITERS_FOUND=NONE
F55_MIGRATION=0024_append_only_approval_records.sql
F55_MIGRATION_CHECK=PASS
F55_FORBIDDEN_OPERATIONS=15
F55_RUNTIME_CREDENTIAL_PROOF=PASS
F55_MIGRATION_REVERT_RED=YES
F55_DELIVERY_TEST=PASS
F55_INSERT_STILL_ALLOWED=YES
F55_SUITE=PASS
```

`F55_SUITE` — `pnpm lint && pnpm typecheck && pnpm -F api test` all green: lint
passes, typecheck passes, `pnpm -F api test` is 73 files / 348 tests. The
`@tide/db` suite (76 tests, run separately) also passes, including the full
migration up/down rollback cycle over `0024`.

## Part A — issuance refuses a hierarchy the roll-up cannot honour

**Where it sits.** `apps/api/src/data/issuance.repository.ts`, inside the same
`database.transaction()` as the issue, immediately after the `dueAt` /
`CALENDAR_UNAVAILABLE` block and before the `targets` query and every INSERT. It
mirrors the `CALENDAR_UNAVAILABLE` throw at `:212-218`. One query, not a
service-level read-then-decide, so it cannot race a hierarchy edited between a
check and the write. `F55_METHOD_REFUSAL_IN_TRANSACTION=YES`.

**What it checks.** Every edge of the hierarchy version being issued:

```sql
SELECT child_entity_id, parent_entity_id, method
  FROM entity_edge
 WHERE hv_id = ${input.hvId}::uuid
   AND tenant_id = ${input.tenantId}::uuid
   AND method <> 'FULL'
 ORDER BY child_entity_id, parent_entity_id
```

Not "edges reachable from entities that get submissions" — the whole hierarchy
version. `F55_METHOD_CHECKS_WHOLE_HV=YES`. If any row comes back it throws
`IssuanceError('CONSOLIDATION_METHOD_UNSUPPORTED', …, { hvId, edges: [{
childEntityId, parentEntityId, method }] })` — the offending edges are named in
the params so an operator sees which unit to fix. `F55_METHOD_REFUSAL_NAMES_EDGES=YES`.

**Error plumbing.** `CONSOLIDATION_METHOD_UNSUPPORTED` added to
`IssuanceErrorCode` (`issuance.errors.ts`); mapped in `api-errors.ts` beside
`CALENDAR_UNAVAILABLE` to `HttpStatus.UNPROCESSABLE_ENTITY` (422 — the request
is well-formed, the org data is not) with `messageKey
'submission.error.consolidationMethodUnsupported'`; that key added to
`apps/web/src/i18n.ts` (the single `vi` locale) next to `calendarUnavailable`.
`F55_ERROR_HTTP_STATUS=422`, `F55_I18N_KEY_PRESENT=YES`.

**What it does not do.** The `method` `CHECK` constraint is untouched —
`PROPORTIONAL` and `EQUITY` stay legal column values.
`F55_CHECK_CONSTRAINT_UNCHANGED=YES`. The resolver / `binding.repository.ts` is
untouched — the unweighted `SUM` is correct under the FULL-regardless-of-pct
decision. `F55_RESOLVER_UNCHANGED=YES`. The Administration screen and
`BRIEF-ADM1.md` are untouched.

**Fixtures** (`apps/api/test/issuance.integration.test.ts`, 2 new `it`s):

- *refuses issuance against a hierarchy whose edge uses an unimplemented
  consolidation method, naming the edge* — a `DRAFT` hierarchy version with one
  `PROPORTIONAL` edge (`ownership_pct = 60`, a row the column `CHECK` accepts —
  a hierarchy the system could legitimately hold, not a malformed row).
  `issue()` rejects with `CONSOLIDATION_METHOD_UNSUPPORTED` and `params.edges`
  naming `{ childEntityId, parentEntityId, method: 'PROPORTIONAL' }`, and no
  `submission` rows are created. `F55_METHOD_FIXTURE_RED=YES` — watched red by
  changing the filter to `method <> method` (accept every method): this fixture
  fails while the all-`FULL` inverse still passes; restored.
- *issues normally against a hierarchy whose edges are all FULL* — same shape
  with `method = 'FULL'`; `issue()` resolves and returns issued rows for both
  entities. `F55_METHOD_INVERSE_FIXTURE=PASS`. It cleans up its own submissions
  so the shared period is unchanged for later tests.

**Ruling — the fixture hierarchy versions are `DRAFT`, not `ACTIVE`.** `issue()`
does not filter `hierarchy_version.status`; `getPeriods()` picks the single
`ACTIVE` one. A second `ACTIVE` hierarchy in the seed tenant changed which one
`getPeriods()` returned and broke an unrelated test. *Cost if wrong:* none — the
issue path reads the hv by id regardless of status, which is what production
issuance also does.

## Part B — the database refuses to rewrite who approved

**Writer search — `F55_EXISTING_WRITERS_FOUND=NONE`.** Grepped `apps/api/src`
and `packages/db/src` for `UPDATE` / `DELETE FROM` / `TRUNCATE` against
`approval`, `submission_event`, `derivation_snapshot`, and for the Kysely forms
`updateTable(...)` / `deleteFrom(...)` on those names. Every hit is a `SELECT` /
`JOIN` read or an `INSERT`. The only `DELETE FROM derivation_snapshot` /
`DELETE FROM submission` anywhere are in **test setup**
(`submission.read.integration.test.ts`), which connects as the schema owner and
is unaffected by a role `REVOKE`. Not `BLOCKED`.

*(Noted, not acted on: the brief's prose says `approval` holds `on_behalf_of`
"at `0006_submission_workflow.sql:88-101`". `0006` does not; `0009` adds the
column. The brief's actionable spec — the three `REVOKE` lines — is exact.)*

**The migration.** `packages/db/migrations/0024_append_only_approval_records.sql`,
hand-written, symmetric:

```sql
-- up
REVOKE UPDATE, DELETE, TRUNCATE ON approval FROM tide_app;
REVOKE UPDATE, DELETE, TRUNCATE ON submission_event FROM tide_app;
REVOKE UPDATE, DELETE, TRUNCATE ON derivation_snapshot FROM tide_app;
-- down
GRANT UPDATE, DELETE ON approval TO tide_app;
GRANT UPDATE, DELETE ON submission_event TO tide_app;
GRANT UPDATE, DELETE ON derivation_snapshot TO tide_app;
```

`INSERT` and `SELECT` were never revoked, so the down restores exactly what
`0008` granted — `UPDATE, DELETE` — and nothing more. `TRUNCATE` was never
granted by `0008`, so it is revoked (belt-and-suspenders, matching the
`fact_value` / `audit_log` lines) but not re-granted. `F55_INSERT_STILL_ALLOWED=YES`.

`pnpm migration-check` passes (24 migrations, static `-- up`/`-- down` symmetry).
`pnpm -F @tide/db test` passes (76 tests) including *"rolls every migration back
and applies them again"*, which executes `0024` down then up. `F55_MIGRATION_CHECK=PASS`.

**Ruling — no `SET ROLE tide_app` unit test in `schema.test.ts`.** The brief
names the delivery test's runtime-credential proof as *the* proof and frames a
`SET ROLE` proof as "the exact mistake S2 corrected". The revocation's negative
fixture is the delivery-test extension, watched red by reverting `-- up`.
*Cost if wrong:* no fast unit-level regression guard for this revocation, only
the delivery test (CI + one local run) — which is the brief's deliberate design.

**The proof — `deploy/delivery-test.sh` forbidden-operations table only.**
Extended from 6 rows to **15** (five tables × `UPDATE` / `DELETE` / `TRUNCATE`),
same `WHERE false` shape, each refused in its own transaction as the runtime
credential enumerated from the running API pods. `F55_FORBIDDEN_OPERATIONS=15`.
The one line outside the heredoc that counts them (`all six … refused` →
`all fifteen … refused`) was updated with it — a stale count in a guard's own
log line. *Ruling, cost if wrong:* a one-word out-of-heredoc edit a reviewer can
revert; a guard that logs the wrong number is worse.

**The delivery-test runs** (`TIDE_INGRESS_PORT=18080`, k3d empty before each):

- *Reverted `-- up` (watched red)* — the three `REVOKE` lines commented out, so
  `0024` applied nothing. The credential guard reddened exactly where it must:
  `[delivery-test] credential role tide_runtime can UPDATE approval`. Exit 1;
  `cleanup()` deleted the cluster and registry and the `delivery-*` images.
  `F55_MIGRATION_REVERT_RED=YES`.
- *Restored (clean)* — all three per-credential guard passes reported
  `all fifteen forbidden operations refused` (`pods=1 variables=81
  roles=tide_runtime`), and no `can UPDATE|DELETE|TRUNCATE` line for `approval`,
  `submission_event` or `derivation_snapshot` anywhere. `[delivery-test]
  completed and cleaned up`. `F55_DELIVERY_TEST=PASS`,
  `F55_RUNTIME_CREDENTIAL_PROOF=PASS`.

The delivery test's own `F51 worker timing diagnostic: UNRELIABLE` line is an
observational diagnostic, not a gate, and is unrelated to this round.

**Machine, per the brief's warning.** The delivery test ran twice. k3d was empty
before each run, so each set `CLUSTER_WAS_PRESENT=0` and `cleanup()` removed its
own cluster/registry — no `CLUSTER_WAS_PRESENT` misattribution. Checked by hand
afterwards: `k3d cluster list` and `k3d registry list` both empty.
`tools/agent/dispose.sh` reported `removed 0 untagged image(s)` — no
`docker compose build` was run in this worktree (only `up postgres`), so the F53
built-image leak path was not exercised this round; the delivery test removed its
own `delivery-38405cc` images on both runs. No stray API processes; the pg-boss
client-address check has nothing to inspect with everything torn down.

## What this round could not do

- **Nothing was blocked.** Both refusals landed; the writer search found none;
  both watched-red controls were produced.
- The brief's prose slip about `on_behalf_of`'s migration (noted above) was not
  worth a stop — the actionable spec was exact.

## Orchestrator corrections at merge

Added by Claude while verifying this handback. Nothing in the round's work
changed.

**Verified by running, not by reading**, at the merge commit:

- `pnpm lint`, `pnpm typecheck`, `pnpm -F api test` — 73 files, 348 tests.
- **The grants, at the database.** Migrated a fresh database to `0024` and read
  `information_schema.role_table_grants`: `tide_app` now holds **only `INSERT`
  and `SELECT`** on `approval`, `submission_event`, `derivation_snapshot`,
  `fact_value` and `audit_log`. Append-only, not no-writes, on all five.
- **The refusal, as the application role.** `SET ROLE tide_app` then an `UPDATE
  ... WHERE false` on each of the three tables: `permission denied for table
  approval`, `... submission_event`, `... derivation_snapshot`. This is a local
  `SET ROLE` check and it is **not** the proof — the round's delivery-test run
  as the deployed runtime credential is, for the reason S2 recorded. It is a
  second, cheaper reading that agrees.
- **The Part A negative, broken by hand.** Changed `method <> 'FULL'` to
  `method <> method` — accept everything — and the `PROPORTIONAL` fixture went
  red while the twelve others passed. Restored.
- The refusal query is the whole hierarchy version scoped by tenant, not a
  subset reachable from the issued entities.

**The migration's down direction is right in a way that usually gets sloppy.**
It restores `UPDATE, DELETE` and deliberately not `TRUNCATE`, because `0008`
never granted `TRUNCATE` — so the down is what `0008` left, not the inverse of
the up. That distinction is stated in the file.

**The brief's citation error is mine and is corrected on `main`.**
`approval.on_behalf_of` is added by `0009:61`, not `0006`. The round reported it
without stopping because the three `REVOKE` lines were exact — the right call,
since a stop there would have cost a round-trip over a column list in prose.

**All three rulings stand.** `DRAFT` fixture hierarchies rather than a second
`ACTIVE` one, no `SET ROLE` unit test beside the runtime proof, and updating the
`all six` → `all fifteen` count in the guard's own log line: a stale count in a
guard's output is a small lie the next reader has to catch.

