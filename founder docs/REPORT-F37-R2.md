F37_R2_LOCAL_SCREEN=FAIL
F37_PILOT_GATE_CLOSED=NO

# F37 Round 2 — real current submissions at pilot shape

Measurement date: 2026-08-27. Round base: `d96bda005e213008dc7ff69f3c0d9428780d9fe9`. Worktree: `/Users/zik/TIDE-f37-r2-real-entities`, branch `feature/f37-r2-real-entities`. The round used Node `v22.18.0`, Apple silicon `arm64`, 10 logical CPUs, PostgreSQL `17.10` in the worktree Compose service on `127.0.0.1:15432`, with no Compose CPU or memory limit. The API and instrument ran on the host; the queue worker connected as `tide_runtime`; the product limiter ceiling remained 2 and the PostgreSQL `statement_timeout` remained 30 seconds.

The local screen is `FAIL`, not `INVALID`: every final cell passed its fixture, statistics, queue-identity and result-validity checks, but the analysed C1, C2 and C3 samples breached the fixed latency criteria. The measured conclusion is unchanged after this acceptance rerun: the pilot gate remains closed because this is an ARM64 lower-bound screen with only the two existing templates; it is not pilot-performance approval.

## Answers first

1. The first failure was the analysed C1 detail screen: CASHFLOW p95 was `10,251.883 ms` and DEBT_PLAN p95 was `2,231.699 ms`. C2 then failed its durable completion budget, and C3 failed its five-way durable budget. No final cell was invalid or lost a required denominator.
2. `ANALYZE entity_edge` changed the V2 plan fingerprint for C1, C2 and C3 from `9567ab6e7a20ab3828bdbf693fe4b8f764d27ae32c1c79a8579b5e3e6acff078` to `3fe37a609921e8d5b2a263229f24ebf2c52e287846826df41f9b16f8dcb7bd8b`. The compiled SQL hash stayed fixed at `659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c`. Wall time also rose materially in every paired screen; the fresh-cell numbers are below.
3. Across the five-way C3 screen, 10 submissions were synchronous and 15 used the real PROCESSING/pg-boss load-shed path. Every one of the 25 submissions reached `SUBMITTED`. Each wave peaked at 2 active resolver sessions and a live queue backlog of 3 `created`, 0 `retry`, 1 `active` job.
4. C4 used all 17 member units. All 17 reached `SUBMITTED` before the fixed 900,000 ms characterization bound; there were no unfinished rows. Its maximum durable time was `28,939.302 ms`. C4 has no 3-second pass threshold by design.
5. Unmeasured: the x86_64 runner/production-like CPU shape, a third or later template, production replicas and CI delivery behavior. B1.2 and B1.4 remain outside this local screen.

## Fixture and identity

Each cell used a fresh private database created by `createTestDatabase()` and then destroyed. All fixture pairs have identical canonical fixture/source/logical-workload manifests; the offline verifier reports `fixturePairsEqual: {"c1":true,"c2":true,"c3":true}`. Every database contained 18 entities (1 `PARENT`, 17 `MEMBER_UNIT`), 17 direct active edges to the seeded parent, 66 periods, CASHFLOW binding count 101 and DEBT_PLAN binding count 37. The measured templates and selected periods were issued through `PostgresIssuanceRepository.issue`; no submission or submission-event rows were hand-written.

| artifact | private database | selected periods | submissions / workload | fact rows |
|---|---|---|---:|---:|
| `c1-edge-unanalysed.json` | `tide_api_a193e4ea8e694810bdb0e2cca473b774` | 2026-03 | 38 / 0 | 577 |
| `c1-edge-analysed.json` | `tide_api_2b6613102f4c4ff2891b7a1cc916569b` | 2026-03 | 38 / 0 | 577 |
| `c2-edge-unanalysed.json` | `tide_api_9c167d4cfc5d455cbd4f23ddce2f71a2` | 2026-03, 2026-04 | 38 / 22 | 499 |
| `c2-edge-analysed.json` | `tide_api_3510c6fb6fb24a0dbbc4fb3f1b5f23e2` | 2026-03, 2026-04 | 38 / 22 | 499 |
| `c3-edge-unanalysed.json` | `tide_api_5e6697a5628344a69956d454f1bc9070` | 2026-03..2026-07 | 95 / 25 | 607 |
| `c3-edge-analysed.json` | `tide_api_955b2472664849dcad6a5d74d697ae77` | 2026-03..2026-07 | 95 / 25 | 607 |
| `c4-edge-unanalysed.json` | `tide_api_20e4dbedaa9f4d65b68a05069b4c2e4d` | 2026-03 | 19 / 17 | 463 |

The current-submission coordinate manifests were:

| cell | submission-coordinate SHA-256 | current rows |
|---|---|---:|
| C1 | `75c97468f81c5afdf1ca53cb129c6c81d1789aa16e6f6eebb8f1d423d8d84279` | 38 |
| C2 | `198a7debd8ba7c98ffa0207176c2a8d68cb80a6390e5146dac7cb9ff0bcd3ff8` | 38 |
| C3 | `49ca94b5c6e9995ab5bce739ca522d7c138fa34e8bb5856cd1acdafd67adc42c` | 95 |
| C4 | `fbca67fb4f9ec701ea889e5728ab6a5f58ef10de4e7cb4ba4dfd2a2a91c70c3c` | 19 |

The final fixture hardening also enumerates every expected 2026 forecast and
controlled-opening coordinate, rejects duplicate live coordinates, validates
the complete forecast-period identity, requires the resolver observer marker,
compares every source value against an independent seed/fixture contract, and
compares each measured submission row with its configured actor entity. The
explicit C1 detail workload witness is also retained in both C1 artifacts:
current parent `UNIT` CASHFLOW at March and current member `UNIT` DEBT_PLAN at
March. These are preflight witnesses; they do not alter the seven measured
cells.

The shared fixture identity witnesses were entity `c27d1bfb019f0c3875e34192258f8f720f1092e4b972598e0c561dd852268215`, edge `716e1b2c6be42535b2857fb3353f524d5a10967aed89b270209516db623b444d`, and period `152db44904cb892490f091171ca5ff2c465eae72749b92e82cc921f7fb745855` for C1/C2/C4, with C3’s five-period witness `691c9aaf5d21d8f9f5ffbc11bbe79855465eaf97b9ffce8a23571856b0d2dd79`.

## Source-fact manifest

The instrument inserted only neutral, tenant-scoped `fact_value` rows in the fresh private databases. It never updated, deleted or truncated `fact_value`. It loaded openings through `OpeningBalanceLoaderService` and `PostgresOpeningBalanceRepository`, and read the whole current B4 component sum so the reconciliation witness included the seeded late-closing adjustment. The fixture now independently derives expected values for seeded forecast/closing rows, controlled openings, neutral rows and the C1 receipt source; every enumerated row is checked for tenant, scenario, tuple, source, component, currency and value. Every C1–C4 workload had a numeric B33 reconciliation result of exactly zero.

| cell | locked coordinates | opening coordinates | C1 receipts | live rows | direct INSERTs | opening loads | reconciliation checks | component-set SHA-256 | coordinate SHA-256 | value witness SHA-256 |
|---|---:|---:|---:|---:|---:|---:|---:|---|---|---|
| C1 | 360 | 18 | 17 | 418 | 294 | 18 | 18 | `38ddd9e3558d4576d92578d028e172d714d3d337d462ae963e953928073e2e34` | `9c748f25a4cac92e1b1166858c37661c40155dcfacaf8b48c56358a41259e441` | `044ed0fd4a2e9f073faf0532ab637725d202f92433171f0e889e299d3cc30b55` |
| C2 | 360 | 36 | 0 | 436 | 312 | 36 | 36 | `37013065aaa6c7f735bc0fa12c2c4a16546618e1dd0a5e2fba609d3489a2d8bf` | `bf4e016ee0ee6fd9d55214dbc5d318487aa357b6362e98b486e581eeb4bd4f8c` | `ecec7572e724fc474514fc866ea068839fe241f7ff8f72aa2113fba9b6a75bd6` |
| C3 | 360 | 90 | 0 | 544 | 366 | 90 | 90 | `63589bbc56482b984caf43af1288b68e69171b758928c20854c4647400557f90` | `fc9ad07671362c5a9e4a22f8377d023a229f32709b60bb3c53bf934d7060f47a` | `7486e325571a9b759d882b5478743aa528e313240820e65e319901fad98183e1` |
| C4 | 360 | 18 | 0 | 400 | 294 | 18 | 18 | `32c39fbdc126dc08f800d02d0aa2ca6089983ee58f56c13912445a35ad951b6b` | `ac3b28a7cfdf2969c1771a008194afc99702224db6c75d33e4994b8235acc3c2` | `6818b38f8b93eac6c73b0d1ff05131bbdddf58cc1f843c6adc87fd084050877a` |

## Timing matrix

All submit timings are durable business-terminal times measured from immediately before the submit call. Acknowledgement p95 is listed separately and was never substituted for durable completion. C2 has two excluded warm-ups plus 20 recorded submits; C3 has five waves of five; C4 has one 17-unit wave. `PASS`/`FAIL` below is the fixed screen budget only; C4’s `PASS` is a valid characterization, not a latency approval.

| cell | status | median durable ms | p95 durable ms | max durable ms | acknowledgement p95 ms | path / terminal witness |
|---|---|---:|---:|---:|---:|---|
| C1 edge unanalysed CASHFLOW | PASS | 66.676 | 76.341 | 77.359 | 76.341 | 20 detail reads |
| C1 edge unanalysed DEBT_PLAN | PASS | 16.755 | 18.073 | 24.524 | 18.073 | 20 detail reads; linked value non-empty |
| C1 edge analysed CASHFLOW | FAIL | 9,914.022 | 10,251.883 | 11,612.968 | 10,251.883 | 20 detail reads |
| C1 edge analysed DEBT_PLAN | FAIL | 2,170.134 | 2,231.699 | 2,556.810 | 2,231.699 | 20 detail reads; linked value non-empty |
| C2 edge unanalysed | PASS | 729.141 | 734.556 | 735.406 | 734.556 | 22/22 `SUBMITTED`; 22 synchronous |
| C2 edge analysed | FAIL | 6,716.307 | 9,534.095 | 12,481.263 | 9,534.095 | 22/22 `SUBMITTED`; 17 synchronous, 5 queued |
| C3 edge unanalysed | FAIL | 1,974.980 | 6,021.727 | 6,243.322 | 733.285 | 25/25 `SUBMITTED`; 10 synchronous, 15 queued |
| C3 edge analysed | FAIL | 22,395.439 | 41,083.445 | 41,151.317 | 13,358.069 | 25/25 `SUBMITTED`; 10 synchronous, 15 queued |
| C4 edge unanalysed | PASS characterization | 12,909.438 | 28,939.302 | 28,939.302 | 831.857 | 17/17 `SUBMITTED`; 2 synchronous, 15 queued |

C3 per-wave path counts were synchronous 2, load-shed 3 and queued 3 in each of five waves. Each unanalysed wave’s peak was `{created:3,retry:0,active:1}` with 2 active resolver sessions. Each analysed wave had synchronous 2, load-shed 3 and queued 3; its peak queue backlog was the same and its peak active resolver count was 2. C4’s peak was `{created:15,retry:0,active:1}` with 2 active resolver sessions. These are per-wave maxima, not a claim that all maxima occurred at one simultaneous instant.

The final analysed C3 artifact contains 25 valid terminal samples; all completed before the fixed 180,000 ms per-submit terminal wait. The C4 wave completed before its fixed 900,000 ms characterization bound, leaving zero unfinished submissions.

## Plan and statistics witnesses

The compiled SQL SHA-256 was identical in all seven artifacts: `659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c`. V2 plan fingerprints were:

| shape | edge unanalysed | edge analysed |
|---|---|---|
| C1 detail | `9567ab6e7a20ab3828bdbf693fe4b8f764d27ae32c1c79a8579b5e3e6acff078` | `3fe37a609921e8d5b2a263229f24ebf2c52e287846826df41f9b16f8dcb7bd8b` |
| C2 single submit | `9567ab6e7a20ab3828bdbf693fe4b8f764d27ae32c1c79a8579b5e3e6acff078` | `3fe37a609921e8d5b2a263229f24ebf2c52e287846826df41f9b16f8dcb7bd8b` |
| C3 five-way | `9567ab6e7a20ab3828bdbf693fe4b8f764d27ae32c1c79a8579b5e3e6acff078` | `3fe37a609921e8d5b2a263229f24ebf2c52e287846826df41f9b16f8dcb7bd8b` |
| C4 stress | `0e823038d8960c2dd519c425eb1e3f1b61cde54f4f6feed01219d3b3c92c60fb` | not measured by the brief |

Every artifact enumerated the shared relation set: `tenant`, `entity`, `period`, `indicator`, `cell_binding`, `fact_value`, `entity_edge`, `fact_value_2025`, `fact_value_2026`, `fact_value_2027`, `fact_value_2028`, `fact_value_default`, including `last_analyze`, `last_autoanalyze`, `reltuples`, `relpages`, and `pg_stats` row counts. The five required relations were analysed in both states. `entity_edge` had null `last_analyze` and `last_autoanalyze` in the unanalysed state, and non-null `last_analyze` with null `last_autoanalyze` in the analysed state. The runtime witness was `tide_runtime`, a member of `tide_app`, pg-boss version 37; queue existence was false for C1 and true for C2–C4; foreign-database, foreign-role and idle resolver counts were zero.

## Watched-red controls and restored results

These are the final instrument outputs. The red invocation is intentionally non-zero because it feeds the same verifier a distinguishable invalid witness; the restored invocation is the corresponding green case.

### Shape (real fixture)

```text
{"kind":"f37-r2-failed","message":"F37_SHAPE_CONTROL observed 18 entities; expected 19."}
exit=1
[f37-r2-control] shape witness restored: 18 entities.
exit=0
```

### Source-coordinate and whole-cell component identity

```text
{"kind":"f37-r2-failed","message":"F37_SOURCE_CONTROL SOURCE_FACT_IDENTITY_MISMATCH,CLOSING_COMPONENT_SET_MISMATCH"}
exit=1
[f37-r2-control] source-coordinate and whole-cell component witnesses restored.
exit=0
```

### Current-row identity

```text
{"kind":"f37-r2-failed","message":"F37_CURRENT_CONTROL NON_CURRENT_SUBMISSION_SAMPLE"}
exit=1
[f37-r2-control] current-row witness restored.
exit=0
```

### Logical-coordinate uniqueness

```text
{"kind":"f37-r2-failed","message":"F37_DUPLICATE_CONTROL DUPLICATE_SUBMISSION_COORDINATE"}
exit=1
[f37-r2-control] logical-coordinate uniqueness restored.
exit=0
```

### CASHFLOW B33 reconciliation

```text
{"kind":"f37-r2-failed","message":"F37_RECONCILIATION_CONTROL CASHFLOW_RECONCILIATION_NOT_ZERO_OR_MISSING"}
exit=1
[f37-r2-control] reconciliation zero restored.
exit=0
```

### Response clock

```text
{"kind":"f37-r2-failed","message":"F37_RESPONSE_TIMING_CONTROL response captured after terminal wait: 30010ms."}
exit=1
[f37-r2-control] response timestamp precedes durable terminal wait.
exit=0
```

### Terminal timing, percentile and failed-terminal validity

```text
{"kind":"f37-r2-failed","message":"F37_TERMINAL_CONTROL durableP95=19000/24000, reasons=SUBMIT_FINAL_STATE_NOT_SUBMITTED,SUBMIT_FAILURE_CODE_PRESENT,QUEUED_JOB_TERMINAL_WITNESS_INVALID"}
exit=1
[f37-r2-control] durable timing and terminal validity restored.
exit=0
```

The two p95 values are nearest-rank positions 19/20 and 24/25.

### Five-way barrier

```text
{"kind":"f37-r2-failed","message":"F37_BARRIER_CONTROL FIVE_WAY_START_BARRIER_NOT_PROVEN"}
exit=1
[f37-r2-control] five-way start barrier restored.
exit=0
```

### Real queued path

```text
{"kind":"f37-r2-failed","message":"F37_QUEUE_CONTROL INVALID_CONCURRENCY_NOT_EXERCISED"}
exit=1
[f37-r2-control] real queued path restored.
exit=0
```

### C1 detail workload shape (new)

The real-path C1 verifier queries the two issued rows immediately before
preparation and timing. It requires the current March parent `UNIT` CASHFLOW
row and current March member `UNIT` DEBT_PLAN row, both `DRAFT`, version 1, with
no superseding current row. Its distinguishable decoy changes the DEBT_PLAN
owner to the parent.

```text
{"kind":"f37-r2-failed","message":"F37_DETAIL_CONTROL C1_DEBT_PLAN_DETAIL_SHAPE_INVALID"}
exit=1
[f37-r2-control] C1 detail workload shape restored.
exit=0
```

### Artifact status derivation and tamper control (new)

The offline verifier now derives detail and submit counts, nearest-rank
summaries, p95/max budget results, terminal validity, queue witnesses, status
counts, validity reasons, and cell status from raw observations. It checks raw
observation IDs and idempotency keys against the workload rows and recomputes
logical-coordinate hashes; the stored `status` is compared only as a witness,
never used as the verdict. The temporary-copy control changed every artifact's
stored status to `PASS` while leaving the raw observations unchanged:

```text
{"kind":"f37-r2-failed","message":"F37_ARTIFACT_TAMPER_CONTROL F37-R2 artifact verification failed: c1-edge-analysed.json:CELL_STATUS_MISMATCH_EXPECTED_FAIL_ACTUAL_PASS|c2-edge-analysed.json:CELL_STATUS_MISMATCH_EXPECTED_FAIL_ACTUAL_PASS|c3-edge-unanalysed.json:CELL_STATUS_MISMATCH_EXPECTED_FAIL_ACTUAL_PASS|c3-edge-analysed.json:CELL_STATUS_MISMATCH_EXPECTED_FAIL_ACTUAL_PASS"}
exit=1
[f37-r2-control] artifact status derivation restored.
exit=0
```

### Offline artifact verifier

The committed verifier reads the seven cell JSON files without reconstructing SQL or starting PostgreSQL. The earlier fact-count watched-red control remains:

```text
{"kind":"f37-r2-failed","message":"F37-R2 artifact verification failed: c4-edge-unanalysed.json:FACT_COUNT_EXPECTED_463"}
verifier_exit=1
```

The restored committed set verified with:

```text
{"kind":"f37-r2-artifacts-verified","directory":"/Users/zik/TIDE-f37-r2-real-entities/founder docs/F37-R2-results","localScreen":"FAIL","pilotGateClosed":"NO","files":["c1-edge-unanalysed.json","c1-edge-analysed.json","c2-edge-unanalysed.json","c2-edge-analysed.json","c3-edge-unanalysed.json","c3-edge-analysed.json","c4-edge-unanalysed.json"]}
```

The instrument also fail-closed on a wrong database target before a write:

```text
{"kind":"f37-r2-failed","message":"F37-R2 DATABASE_URL must target 127.0.0.1:15432/tide."}
exit=1
```

## Verification receipts

All commands below used Node `22.18.0`, the exact `DATABASE_URL` target above, and bounded shell alarms.

| command | result |
|---|---|
| `pnpm brief-language-check` | PASS — 49 handoff documents, 2 exempted; closest to threshold 14.1% |
| `pnpm lint` | PASS — all ESLint/boundary/design-token/hardcoded-display checks; negative fixtures correctly failed |
| `pnpm typecheck` | PASS — all six workspace typechecks |
| `pnpm -F api test` | PASS — 54 files, 287 tests, Vitest duration 362.44 s |
| `pnpm -F @tide/db test` | PASS — 3 files, 76 tests, Vitest duration 4.07 s |
| `pnpm -F api exec tsx test/measurements/resolve-bindings.equality.ts` | PASS — scalar equality and batch equality both true, including duplicate-binding control |
| `pnpm licence-check` | PASS — 301 production packages; allowlist fixture correctly failed; SPDX 13 cases passed |
| `pnpm dep-check` | PASS — seven package manifests; banned-dependency fixture correctly found Redis, Univer Pro and Next |
| `F37_R2_VERIFY_RESULTS=1 pnpm -F api measure:f37-r2` | PASS — seven artifacts verified; recomputed `FAIL` / `NO` verdict above |

The final follow-up controls also passed their restored checks: the C1 detail
control rejected a parent-owned DEBT_PLAN row and the temporary-copy artifact
control rejected forged PASS statuses. The final artifact verifier was run
after regeneration, not only against the original evidence.

The first licence invocation hit a sandbox-only pnpm `_tmp_*` permission error; the exact gate passed on the approved rerun. The worktree’s generated pnpm linker was temporarily made hoisted so the existing owner-only pg-boss provisioning helper could resolve its declared `pg-boss` dependency; no lockfile, dependency declaration or committed generated file changed.

The required pg-boss hygiene query was run while the owned C4 worker was held live against its private database:

```text
172.18.0.1|2
```

After the worker shutdown, the same query returned no rows and exit 0. The instrument’s own live witness was `addressPresent:true,count:2`, followed by an empty after-shutdown witness.

The F37-R2 Compose project was disposed successfully. The final host check
found a separate primary-checkout Compose project named `tide` running
`tide-api-1`, `tide-postgres-1`, `tide-keycloak-1` and `tide-minio-1`; the
primary checkout also had unrelated modified web/tool files. I did not stop or
alter that user-owned stack. Consequently the global demo ports were not free
at handback, but no F37-R2 container, private database, or API process
remained.

## Rules and files

This instrument relies on D4/D45 (INSERT-only fact evidence), D11 (tenant-scoped access), D16 (hierarchy identity), D24 (native currency), D28 (the real coordinator/pg-boss handoff), D65 (the existing submission/consolidation boundary), R5 (server recalculation) and R6 (approved-data immutability). It invoked those existing boundaries and did not change product behavior, resolver SQL, consolidation, queues, state transitions, schema, seed data, thresholds or delivery.

Changed files:

- `apps/api/package.json` — one measurement script only.
- `apps/api/test/measurements/resolve-bindings.measurement-support.ts` — exported the existing shared statistics relation list.
- `apps/api/test/measurements/f37.ts`, `f37-support.ts`, `f37-verifier.ts`, `f37-artifact-verifier.ts` — F37-R2 fixture, measurements, validity gates and offline artifact verifier.
- `founder docs/F37-R2-results/` — exactly seven cell artifacts plus `index.json`.
- `founder docs/REPORT-F37-R2.md` — this report.

No file under `apps/api/src`, `apps/web/src`, `packages`, `deploy`, Helm, workflows, seed data or the frozen demo was changed. `git diff --name-status d96bda0..HEAD -- apps/api/src apps/web/src packages tools` was empty for this round. The pre-existing `poc-demo-1..d96bda0` history contains the earlier product/document changes; the tag was not moved.

## Replay commands

The local database password is intentionally not repeated in a committed report. Set `DATABASE_URL` to the same local worktree URL before running these commands; the instrument refuses any other host, port or database.

POSIX:

```bash
cd /Users/zik/TIDE-f37-r2-real-entities
export DATABASE_URL='postgresql://tide:<local-worktree-password>@127.0.0.1:15432/tide'
fnm exec --using 22.18.0 -- pnpm -F api exec tsx test/measurements/resolve-bindings.equality.ts
F37_R2_CELL=c1-detail F37_R2_STATS_STATE=five-tables-analysed-edge-unanalysed fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
F37_R2_CELL=c1-detail F37_R2_STATS_STATE=five-tables-plus-edge-analysed fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
F37_R2_CELL=c2-single-submit F37_R2_STATS_STATE=five-tables-analysed-edge-unanalysed fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
F37_R2_CELL=c2-single-submit F37_R2_STATS_STATE=five-tables-plus-edge-analysed fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
F37_R2_CELL=c3-five-way F37_R2_STATS_STATE=five-tables-analysed-edge-unanalysed fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
F37_R2_CELL=c3-five-way F37_R2_STATS_STATE=five-tables-plus-edge-analysed fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
F37_R2_CELL=c4-stress F37_R2_STATS_STATE=five-tables-analysed-edge-unanalysed fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
F37_R2_VERIFY_RESULTS=1 fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
```

PowerShell (same instrument, no Windows-specific fork):

```powershell
Set-Location /Users/zik/TIDE-f37-r2-real-entities
$env:DATABASE_URL = 'postgresql://tide:<local-worktree-password>@127.0.0.1:15432/tide'
fnm exec --using 22.18.0 -- pnpm -F api exec tsx test/measurements/resolve-bindings.equality.ts
$env:F37_R2_CELL = 'c1-detail'; $env:F37_R2_STATS_STATE = 'five-tables-analysed-edge-unanalysed'; fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
$env:F37_R2_CELL = 'c1-detail'; $env:F37_R2_STATS_STATE = 'five-tables-plus-edge-analysed'; fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
$env:F37_R2_CELL = 'c2-single-submit'; $env:F37_R2_STATS_STATE = 'five-tables-analysed-edge-unanalysed'; fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
$env:F37_R2_CELL = 'c2-single-submit'; $env:F37_R2_STATS_STATE = 'five-tables-plus-edge-analysed'; fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
$env:F37_R2_CELL = 'c3-five-way'; $env:F37_R2_STATS_STATE = 'five-tables-analysed-edge-unanalysed'; fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
$env:F37_R2_CELL = 'c3-five-way'; $env:F37_R2_STATS_STATE = 'five-tables-plus-edge-analysed'; fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
$env:F37_R2_CELL = 'c4-stress'; $env:F37_R2_STATS_STATE = 'five-tables-analysed-edge-unanalysed'; fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
$env:F37_R2_VERIFY_RESULTS = '1'; fnm exec --using 22.18.0 -- pnpm -F api measure:f37-r2
```

## What the numbers say

The measured bottleneck is the resolver path under the analysed `entity_edge` state, not the number of periods: at 18 entities, the analysed detail and durable-submit samples are far outside the fixed screen budgets while the unanalysed cells are materially faster. The next experiment should isolate the analysed resolver/edge plan on the same 18-entity fixture and then repeat on the production-like x86 shape. That is a separate founder decision and brief; this round made no optimisation or threshold change.

The round could not establish x86 or CI behavior, could not close the pilot gate, and did not run `deploy/delivery-test.sh` as prohibited by the brief.
