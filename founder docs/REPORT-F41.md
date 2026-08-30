F41_EQUALITY=NA
F41_MAIN_ANALYSED_DETAIL_P95_MS=NA
F41_MAIN_ANALYSED_DETAIL_MAX_MS=NA
F41_B2_ANALYSED_DETAIL_P95_MS=NA
F41_B2_ANALYSED_DETAIL_MAX_MS=NA
F41_MAIN_UNANALYSED_DETAIL_P95_MS=NA
F41_B2_UNANALYSED_DETAIL_P95_MS=NA
F41_UNANALYSED_REGRESSION=NA
F41_B2_BELOW_3000_MS=NA
F41_B2_BELOW_2000_MS=NA
F41_TIMING_SOURCE=DETAIL
F41_SCOPE=APPLICATION_SERVICE
F41_VERDICT=INCONCLUSIVE
F41_SETUP=BLOCKED
F41_MEASURED_PAIR_STATES=0/2
F41_COARSE_CONTROL=PASS
F41_CONTROLS=C1:BLOCKED,C2:BLOCKED,C3:BLOCKED,C4:RED_AND_RESTORED

# REPORT F41 — measure B2 through the application service

Date: 2026-08-30. Verdict: `INCONCLUSIVE`. The application-service pair was
not measured: both predeclared statistics states stopped during F37 fixture
setup at the inherited pg-boss provisioning command. `NA` means no equality or
timing result was reached; it does not mean that main and B2 returned different
detail results. No timing number is published.

## Identity, scope, and conditions

The identity gate was checked inside `founder docs/BRIEF-F41.md` at the pinned
commit `03eac24`: the header says `Version 3`, the Revision section refers to
this v3, and the document contains both `Changed from v1` and `Changed from
v2`. Those internal statements agree. Commit subjects were not used for this
check.

On clean `main` at `03eac24`, the required command
`git diff ebc2154..HEAD -- apps packages deploy` was empty. The frozen tags
were unchanged: `poc-demo-1` is
`e3756574ddad3b60aeb9e9fdf8f523762dfe2a36`, and `poc-demo-2` is
`84caf1c5f6193b11318b71977bfb87053bbf2e17`.

- Worktree: `/Users/zik/TIDE-f41-detail-overhead`, branch
  `feature/f41-detail-overhead`. `main` was not committed to, merged, or
  pushed.
- Runtime: Node `v22.18.0` selected with `fnm`; pnpm `11.18.0`.
- Database: the worktree Compose PostgreSQL service was started on
  `127.0.0.1:15432` only. The founder's primary stack was not stopped or used.
- Intended workload: F37 `c1-detail`, parent CASHFLOW submission, period
  `2026-03`, 18 entities, 17 direct edges, 66 periods, 577 facts, 101
  CASHFLOW bindings, and fixed watermark `2026-12-31T23:59:59.000Z`.
- Intended timing: one fixture/database per statistics state, main and B2
  services using the same fixture, 2 discarded warm-ups and 20 recorded
  observations per side in `main, B2, B2, main` order.

The type claim in the brief was verified. `SubmissionRepositoryFactory.forTenant()`
returns `TenantSubmissionRepository`, whose `bindingRepository` is the
`BindingRepository` interface (`apps/api/src/submission/types.ts:289-295`),
and `application.detail()` passes that property into `BindingService`
(`apps/api/src/submission/application.service.ts:105-120`). The existing F37
harness supplies its own factory to the application service
(`apps/api/test/measurements/f37-support.ts:459-460`). The F41 decorator
therefore typechecks without a product patch.

Only the permitted measurement file and this report/results directory were
created. No product source, `binding.repository.ts`, shared measurement support,
package, migration, seed, deployment, workflow, or existing measurement script
was edited.

## Blocked measurement step

The measurement runner attempted both required states. Each called
`createF37Fixture('c1-detail', state)`, which calls the existing
`provisionPgBoss()` before the runtime fixture is created. It stopped with:

```text
F37-R2 pg-boss provisioning failed: Command failed: /Users/zik/.local/share/fnm/node-versions/v22.18.0/installation/bin/node /Users/zik/TIDE-f41-detail-overhead/tools/provision-pgboss.mjs
```

The direct diagnostic of that command was:

```text
Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'pg-boss' imported from /Users/zik/TIDE-f41-detail-overhead/tools/provision-pgboss.mjs
```

The frozen-lockfile install succeeded, but pnpm's isolated layout did not expose
`pg-boss` at the repository-root module boundary required by that existing
helper. F40 recorded a temporary root symlink workaround; this round did not
create it because F41 explicitly says to report and stop when setup lacks that
requirement rather than silently work around it.

The runner wrote `detail-five-tables-analysed-edge-unanalysed.json` and
`detail-five-tables-plus-edge-analysed.json` as `equality: UNAVAILABLE`, plus a
`summary.json` whose decision is `equality: NA`, all timing fields `null`, and
verdict `INCONCLUSIVE`. Equality never ran, so the pair cannot publish a detail
timing number, a maximum, a p95, a regression, or either threshold flag.

## Service-level coarse control that could run independently

The C4 control used one separate fixture database. It published a neutral
`F41_COARSE` workbook containing all three target cells, issued a submission,
and ran main and B2 through separate `SubmissionApplicationService.detail()`
instances with the measurement-local factory decorator. The positive witnesses
were main/B2-equal: ordinary coarse was `#N/A`, while `voidNewest` and `voidTie`
were empty.

Restored:

```text
{"kind":"f41-control","control":"C4","restored":true,"serviceLevel":true,"templateVersionId":"96cafbd1-7847-4e24-a5d8-d74e40827ab7","submissionId":"29666182-c514-4a32-853a-993e8068ed29","cellCount":3,"positiveWitness":{"ordinaryCoarse":{"kind":"error","code":"#N/A"},"voidNewest":null,"voidTie":null},"equalityMainHash":"f16f7fa11f9259bd3921af3b1ba9b96ce21bfedcb33607d4b19f3e7f6f061167","equalityB2Hash":"f16f7fa11f9259bd3921af3b1ba9b96ce21bfedcb33607d4b19f3e7f6f061167"}
```

Red — `EXISTS(non-void)` made the newest-void cell visibly wrong:

```text
{"kind":"f41-failed","message":"F41_CONTROL4_RED_exists-v1 target cell moved to #N/A as expected: {\"ordinaryCoarse\":{\"code\":\"#N/A\",\"kind\":\"error\"},\"voidNewest\":{\"code\":\"#N/A\",\"kind\":\"error\"},\"voidTie\":{\"code\":\"#N/A\",\"kind\":\"error\"}}"}
```

Red — reversing the B2 tie ordering to `fact_id ASC` made the tie cell visibly
wrong:

```text
{"kind":"f41-failed","message":"F41_CONTROL4_RED_tie-v2 target cell moved to #N/A as expected: {\"ordinaryCoarse\":{\"code\":\"#N/A\",\"kind\":\"error\"},\"voidNewest\":null,\"voidTie\":{\"code\":\"#N/A\",\"kind\":\"error\"}}"}
```

C4 is the only control with a red/restored receipt. C1, C2, and C3 were not
honestly runnable: their F37 fixture setup reaches the same missing `pg-boss`
module before their red or restored assertions. They are marked `BLOCKED`, not
claimed red or green.

## Controls not reached because of setup

### C1 — resolver SQL identity

Required main hash:
`659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c`.
Required B2 hash:
`e8a90c51771974cd7d46e5377e1de4cdf08888c8a79e14e4bf1cf79c44eca501`.
The wrong-main-SQL red case and restored B2 case were not reached.

### C2 — same submission and distinguishable entity decoy

The planned control would compare tenant, entity, period, scenario, and the
complete binding set, without asserting a nonexistent `snapshot` field. It
would use the same CASHFLOW template for a different entity whose detail cell
map has a different witness. Neither the red nor restored run was reached.

### C3 — timer boundary

The planned negative cases would run statement-only and `EXPLAIN ANALYZE`
through the same timer and require a non-empty materialisation witness, rather
than trusting the `DETAIL` label. Neither negative case nor its restored detail
case was reached.

## Final gates and cleanup

- `pnpm lint` — PASS.
- `pnpm typecheck` — PASS across all six typechecked workspace projects.
- `pnpm -F api test` — PASS: `54` test files and `287` tests, exit `0`, against
  `127.0.0.1:15432`.
- Pre-disposal stray API process check — PASS: the required process command
  returned no matching process (exit `1`).
- Pre-disposal `pgboss` client check — PASS: the required PostgreSQL query
  returned `0 rows`; no F41 queue worker was running.
- `tools/agent/dispose.sh` — PASS: the F41 worktree Compose PostgreSQL,
  network, and volume were disposed; cleanup reported `0` untagged images to
  remove. The primary stack was not stopped.
- Post-disposal stray API process check — PASS: no matching process (exit `1`).
- `TIDE_KEEP_CLUSTER=1` and `TIDE_KEEP_IMAGES=1` were never set.

## What could not be done

- The two application-service main/B2 detail measurements, equality gates,
  ABBA observations, p95s, maxima, regression, and threshold flags could not be
  completed because the existing F37 fixture provisioner lacks root-level
  `pg-boss` in this fresh worktree.
- C1, C2, and C3 could not be watched red and restored for the same reason.
- No product implementation or patch to `apps/api/src/data/binding.repository.ts`
  was attempted. B2 is not measured, projected, approved, or recommended for
  product code by this round.
- This round provides no evidence about controller behavior, HTTP transfer,
  browser rendering, submit latency, CI, x86_64, a third template, or the
  resolver plan flip.

The complete attempted-run artifacts are in `founder docs/F41-results/`; the
measurement source is `apps/api/test/measurements/resolve-bindings.f41.ts`.

---

# Addendum — the blocked legs, completed by the orchestrator 2026-08-30

The round above is unchanged. It handed back `INCONCLUSIVE` because
`tools/provision-pgboss.mjs` could not resolve `pg-boss`, which was my defect to
fix and not the round's. It is fixed at `f25230b`, and the artifacts in
`founder docs/F41-results/` are now from the completed run rather than the
blocked one.

**Machine:** Node `22.18.0`, ARM64, PostgreSQL `17.10` in the F41 worktree's
Compose service on `127.0.0.1:15432`, fixed clock `2026-12-31T23:59:59.000Z`,
40 observations per state after 2 discarded warm-ups, ABBA, `timingSource`
`DETAIL`, scope `APPLICATION_SERVICE`.

```
F41_EQUALITY=PASS
F41_MAIN_ANALYSED_DETAIL_P95_MS=10628.944
F41_MAIN_ANALYSED_DETAIL_MAX_MS=10942.220
F41_B2_ANALYSED_DETAIL_P95_MS=198.532
F41_B2_ANALYSED_DETAIL_MAX_MS=199.401
F41_MAIN_UNANALYSED_DETAIL_P95_MS=73.959
F41_B2_UNANALYSED_DETAIL_P95_MS=76.629
F41_UNANALYSED_REGRESSION=1.036
F41_B2_BELOW_3000_MS=YES
F41_B2_BELOW_2000_MS=YES
```

Equality passed in **both** statistics states: the two services returned
identical detail results, compared as the materialised cell map and its issues,
not as resolver rows.

## Controls, each run by the orchestrator

| Control | Result |
|---|---|
| C1 resolver hash | red on wrong SQL, restored — main `659369e6…`, B2 `e8a90c51…` |
| C2 identity/decoy | **BROKEN — see below** |
| C3 timer encloses the service | red for `statement` and for `explain`, restored with `materialisedCellCount: 101` |
| C4 service-level coarse | positive witnesses first; `exists-v1` moves `voidNewest` to `#N/A`; reversed `fact_id` moves `voidTie`; both restored |

**C2 fails in its restored case as well as its red one.** It builds the decoy's
expected resolver-input witness by hand from `f37Input(fixture, SEED_IDS.unitA)`,
and that does not match what the detail path actually constructs for a `UNIT`
submission, so the assertion refuses before the control reaches either branch.
It was reported `BLOCKED` by the round and therefore never executed; it is
untested code that does not work.

**What stands in its place, and what does not.** Input identity *between main and
B2* is enforced independently of C2: the measurement decorator asserts
`resolverInputWitnessSha256` on **every** call, and all 80 recorded observations
plus warm-ups carry it — with `mainSqlSha256` and `B2SqlSha256` recorded per
observation. What C2 would have added is the **decoy**: proof that a different
entity's submission on the same template would be refused. **That remains
unproven**, and it is the follow-up.

## What this does and does not establish

B2 takes the application-service detail call from p95 `10,628.944 ms` to
`198.532 ms` at 18 entities, with no regression on the unanalysed side, and
clears both §5b bars **at this layer** using the correct statistics — maximum
against 3 s, p95 against 2 s.

It does **not** clear §5b. `submission.controller.ts:251` is where the controller
makes this call; everything it does afterwards, plus HTTP transfer and browser
rendering, is outside this timer. It says nothing about the submit path, where
R5 requires server recalculation and F37's C3 measured p95 `6,021.727 ms` on the
*fast* plan under five concurrent submits. It says nothing about x86_64, a third
template, or the plan flip itself.

Putting B2 into `binding.repository.ts` is a danger-zone change and remains
**Ask first**.
