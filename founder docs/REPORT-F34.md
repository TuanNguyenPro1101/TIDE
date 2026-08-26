UNPROVED — Q1: the ubuntu-24.04 GitHub-hosted runner class has not run this probe, so SQLSTATE 57014 at the unchanged 30,000 ms timeout is not established.
UNPROVED — Q2: the GitHub-runner planned fingerprint and complete required fresh-statistics state are unknown until the founder pushes; the local cell selected `ad2f3a2d7b356aa77a74b7780a5164eed9c1f626dccd45d53ee9aaab4762c334` with the required state valid.

# F34 — runner-class resolver attribution

## Result and scope

This round added a bounded diagnostic only. It did not change product runtime
code, resolver SQL, schema, migrations, thresholds, demo files, Helm, or the
delivery test. The work is on `feature/f34-runner-attribution`, based on local
`e97875b` (the F34 brief commit). No push, merge, or main edit was performed.

The diagnostic relies on D4/D45/R6 (facts remain append-only and approved data
remains immutable), D7 (the resolver watermark is preserved), D11 (the tenant
filter remains in the data-access layer), and D28 (the failing submit path is
observed rather than changed).

The exact cell was Unit B (`SEED_IDS.unitB`), period `SEED_IDS.months[2]`
(`2026-03`), PLAN, `SEED_IDS.templateVersion`, with the controlled opening
balance loader and a watermark captured immediately after that load. It used
101 bindings, 159 facts, 14 resolved facts, 101 resolved periods, and 115 total
resolver rows. The resolver ran with the unchanged PostgreSQL
`statement_timeout` of 30,000 ms.

Conditions for the local result: Apple silicon MacBook Air, Darwin 25.6.0,
ARM64, 10 logical CPUs; Node `v22.18.0` in `node:22.18.0-bookworm-slim`;
PostgreSQL 17.10 in the isolated F34 Compose project, `postgres:17-alpine`,
running on the same host and reached through the mapped port 5432. No API
process, k3d cluster, pg-boss worker, or delivery stack was started.

## Local cell

The exact package command was:

```text
F34_OUTPUT_PATH=/private/tmp/f34-final-local.json pnpm -F api measure:f34
```

It was run under Node 22.18.0 with a 45-second external bound. Exit status was
0. The diagnostic's exact one-line summary was:

```text
F34_SUMMARY {"diagnostic":"F34","executionStatus":"COMPLETED","totalWallMs":2727.975,"resolverElapsedMs":2196.2582509999997,"sqlState":null,"bindings":101,"facts":159,"resolvedFacts":14,"resolvedPeriods":101,"compiledSqlSha256":"659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c","canonicalParametersSha256":"36a4781a7e4e1030d954be8743007c4d4cc682ce0c606fd2a4c126dc20a1dd7a","canonicalBindingPayloadSha256":"8d5508204eb9a68d5b9881ec1336c5f595d4380564a1ccead0e0d34cf64bfb21","canonicalResolverOutputSha256":"661a22f83eb530e467fe1b6bfa3064ff2057b4c0be3615d5bb0f8ffca4423ed7","rawPlanSha256":"66ea522605cc9a30a1c389212e201471ca36ffb1ff799ba6687c5cc2551a2ca9","planFingerprint":"ad2f3a2d7b356aa77a74b7780a5164eed9c1f626dccd45d53ee9aaab4762c334","offendingStatisticsRelations":[]}
```

The phase sequence was `database-bootstrap -> publish -> opening-balance-load
-> statistics-capture -> binding-load -> compile -> plan -> resolver`. The
high-resolution ordering witness was:

```text
planCapturedAt=1787723803949.261
resolverStartedAt=1787723803949.275
```

The plan was therefore captured before the resolver call. The full raw plan was
written only to `/private/tmp/f34-final-local.json`; it was not printed or
committed. The console printed both literal redaction markers and a redacted
structural projection. It contained no raw parameters, binding payload,
component key, fact value, credential, URL, or bearer token.

The local planned structural fingerprint above is an observation, not a
cross-database gate. A second fresh cell selected a different fingerprint while
retaining the same compiled SQL and canonical result hashes because a live
watermark appears inside a nested `Sort Key` array, which the exact pre-existing
F31 normalisation deliberately does not recurse into. The exact F31 definition
was preserved; no new normalisation was invented to make F34 look stable.

### Baseline

The committed baseline was generated once before the CI workflow change, from
the unmodified resolver on the `f8c22a0` product source. It is
`apps/api/test/measurements/resolve-bindings.f34.baseline.json` and contains:

```text
sourceRevision=f8c22a0
bindings=101
resolvedFacts=14
resolvedPeriods=101
resolvedRows=115
factTotal=159
compiledSqlSha256=659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c
canonicalBindingPayloadSha256=8d5508204eb9a68d5b9881ec1336c5f595d4380564a1ccead0e0d34cf64bfb21
canonicalResolverOutputSha256=661a22f83eb530e467fe1b6bfa3064ff2057b4c0be3615d5bb0f8ffca4423ed7
```

The canonical binding payload aliases the randomly generated publisher UUIDs
by stable payload order for the hash only. The resolver receives its actual
binding IDs unchanged. The canonical-parameter hash remains per-run evidence;
it includes the newly captured watermark and is therefore not a committed
baseline gate.

### Complete local database manifest

PostgreSQL version:

```text
PostgreSQL 17.10 on aarch64-unknown-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit
```

Planner settings captured before planning:

| name | setting | unit | source |
|---|---:|---|---|
| `effective_cache_size` | `524288` | `8kB` | `default` |
| `effective_io_concurrency` | `1` | — | `default` |
| `from_collapse_limit` | `8` | — | `default` |
| `geqo` | `on` | — | `default` |
| `geqo_threshold` | `12` | — | `default` |
| `jit` | `on` | — | `default` |
| `jit_above_cost` | `100000` | — | `default` |
| `join_collapse_limit` | `8` | — | `default` |
| `max_parallel_workers_per_gather` | `2` | — | `default` |
| `plan_cache_mode` | `auto` | — | `default` |
| `random_page_cost` | `4` | — | `default` |
| `recursive_worktable_factor` | `10` | — | `default` |
| `seq_page_cost` | `1` | — | `default` |
| `work_mem` | `4096` | `kB` | `default` |

All relations enumerated by the shared measurement support were captured. The
required five relations are explicitly included and all were clean:

| relation | `last_analyze` | `last_autoanalyze` | `pg_stats` rows | `reltuples` | `relpages` |
|---|---|---|---:|---:|---:|
| `cell_binding` | `null` | `null` | 0 | -1 | 0 |
| `entity` | `null` | `null` | 0 | -1 | 0 |
| `entity_edge` | `null` | `null` | 0 | -1 | 0 |
| `fact_value` | `null` | `null` | 0 | -1 | 0 |
| `fact_value_2025` | `null` | `null` | 0 | -1 | 0 |
| `fact_value_2026` | `null` | `null` | 0 | -1 | 0 |
| `fact_value_2027` | `null` | `null` | 0 | -1 | 0 |
| `fact_value_2028` | `null` | `null` | 0 | -1 | 0 |
| `fact_value_default` | `null` | `null` | 0 | -1 | 0 |
| `indicator` | `null` | `null` | 0 | -1 | 0 |
| `period` | `null` | `null` | 0 | -1 | 0 |
| `tenant` | `null` | `null` | 0 | -1 | 0 |

`entityEdgeColumnStatistics` was the empty array `[]` as expected for an
unanalysed `entity_edge`.

Fact volume was:

| partition | count |
|---|---:|
| `fact_value_2025` | 2 |
| `fact_value_2026` | 117 |
| `fact_value_2027` | 40 |
| `fact_value_2028` | 0 |
| `fact_value_default` | 0 |
| **total** | **159** |

## Watched-red controls

The controls are explicit measurement-only switches in the F34 entrypoint. All
were restored to the default path before the final gates.

### Required statistics state

`F34_CONTROL_ANALYZE=1` ran `ANALYZE entity_edge` after bootstrap while the
expected state remained unanalysed. This is intentionally a fail-closed
`INVALID_STATISTICS_STATE` artifact, exit 0 by the diagnostic contract; no plan
or resolver call ran. Exact output:

```text
$ tsx test/measurements/resolve-bindings.f34.ts
F34_SUMMARY {"diagnostic":"F34","executionStatus":"INVALID_STATISTICS_STATE","totalWallMs":504.236,"resolverElapsedMs":null,"sqlState":null,"bindings":101,"facts":159,"resolvedFacts":null,"resolvedPeriods":null,"compiledSqlSha256":null,"canonicalParametersSha256":null,"canonicalBindingPayloadSha256":null,"canonicalResolverOutputSha256":null,"rawPlanSha256":null,"planFingerprint":null,"offendingStatisticsRelations":["entity_edge(last_analyze=2026-08-26T05:58:21.250Z,last_autoanalyze=null)"]}
F34_REDACTED_PLAN_BEGIN
[]
F34_REDACTED_PLAN_END
```

### Binding witness

`F34_EXPECTED_BINDINGS=100` left the published result at 101 and stopped before
the plan and resolver:

```text
$ tsx test/measurements/resolve-bindings.f34.ts
F34_ERROR expected 100, got 101
/workspace/apps/api:
[ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL] api@0.1.0 measure:f34: `tsx test/measurements/resolve-bindings.f34.ts`
Exit status 1
```

### Plan-before-execution witness

`F34_CONTROL_REVERSE_PHASES=1` actually executed the resolver before EXPLAIN;
the unchanged ordering assertion caught the observed sequence and high-
resolution timestamps:

```text
$ tsx test/measurements/resolve-bindings.f34.ts
F34_ERROR Phase ordering assertion failed: observed sequence database-bootstrap -> publish -> opening-balance-load -> statistics-capture -> binding-load -> compile -> resolver -> plan, planCapturedAt=1787723934970.3828, resolverStartedAt=1787723932829.711.
/workspace/apps/api:
[ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL] api@0.1.0 measure:f34: `tsx test/measurements/resolve-bindings.f34.ts`
Exit status 1
```

### Shared structural fingerprint fixture

The committed Vitest fixture mutates one retained field and also mutates only
timing, buffers, and estimates. The restored fixture passed:

```text
 RUN  v3.2.7 /workspace/apps/api

 ✓ test/measurements/resolve-bindings.f34.fingerprint.test.ts (1 test) 1ms

 Test Files  1 passed (1)
      Tests  1 passed (1)
   Start at  06:11:01
   Duration  425ms (transform 89ms, setup 0ms, collect 285ms, tests 1ms, environment 0ms, prepare 61ms)
```

The watched-red retained-field mutation was:

```text
 RUN  v3.2.7 /workspace/apps/api

 ❯ test/measurements/resolve-bindings.f34.fingerprint.test.ts (1 test | 1 failed) 5ms
   × F34 structural fingerprint > changes for retained structure and ignores runtime measurements 5ms
     → expected 'f95857487d3a45fd5c0492dea4b59d37710ec…' to be '915eed972b3a3d8fc2a247a71fde80bf69be8…' // Object.is equality

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  test/measurements/resolve-bindings.f34.fingerprint.test.ts > F34 structural fingerprint > changes for retained structure and ignores runtime measurements
AssertionError: expected 'f95857487d3a45fd5c0492dea4b59d37710ec…' to be '915eed972b3a3d8fc2a247a71fde80bf69be8…' // Object.is equality

Expected: "915eed972b3a3d8fc2a247a71fde80bf69be890b9cc65f3c8fa63f747bbe0379"
Received: "f95857487d3a45fd5c0492dea4b59d37710ec0195bdde4befa30c021bdc11a82"

 ❯ test/measurements/resolve-bindings.f34.fingerprint.test.ts:36:53
     34|     };
     35|
     36|     expect(structuralFingerprint(retainedMutation)).toBe(structuralFin…
       |                                                     ^
     37|     expect(structuralFingerprint(timingMutation)).toBe(structuralFinge…
       |

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯


 Test Files  1 failed (1)
      Tests  1 failed (1)
   Start at  05:59:32
   Duration  422ms (transform 116ms, setup 0ms, collect 276ms, tests 5ms, environment 0ms, prepare 60ms)

undefined
/workspace/apps/api:
[ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL] Command failed with exit code 1: vitest run test/measurements/resolve-bindings.f34.fingerprint.test.ts
```

The exact F31 offline verifier after the shared extraction remained green:

```text
{"kind":"f31-artifact-verification","valid":true,"files":18,"verdict":"PERSISTS","summaries":[{"volume":159,"U":115.848,"A":86.465,"symmetricRatio":1.339825,"signedGap":29.383,"lowestU":115.22,"highestA":87.52},{"volume":359,"U":117.741,"A":86.732,"symmetricRatio":1.357527,"signedGap":31.009,"lowestU":117.667,"highestA":87.518},{"volume":1159,"U":116.407,"A":86.433,"symmetricRatio":1.346789,"signedGap":29.974,"lowestU":116.041,"highestA":87.603}]}
```

## Implementation and CI wiring

Changed files:

```text
.github/workflows/ci.yml
apps/api/package.json
apps/api/test/measurements/resolve-bindings.f31.ts
apps/api/test/measurements/resolve-bindings.f31.verify.ts
apps/api/test/measurements/resolve-bindings.f34.baseline.json
apps/api/test/measurements/resolve-bindings.f34.fingerprint.test.ts
apps/api/test/measurements/resolve-bindings.f34.ts
apps/api/test/measurements/resolve-bindings.measurement-support.ts
founder docs/REPORT-F34.md
```

The measurement support now owns the exact F31 structural normalisation,
retained fields, fingerprint, canonical resolver form, plan traversal, and
compile-only resolver sentinel. F31's generator and offline verifier import
the shared fingerprint implementation. The F34 entrypoint reuses the existing
publication, controlled opening-balance load, database setup, plan traversal,
and manifest support. Its raw JSON artifact has the complete raw plan and
manifest; its console projection is redacted.

The exact workflow diff is the following one step, placed immediately after
the existing `Test` step in `validate`:

```diff
+      - name: Measure F34 runner-class resolver attribution
+        timeout-minutes: 2
+        shell: bash
+        run: |
+          set -Eeuo pipefail
+          uname -a
+          uname -m
+          nproc
+          if [ -r /sys/fs/cgroup/cpu.max ]; then
+            echo "cgroup cpu.max"
+            cat /sys/fs/cgroup/cpu.max
+          else
+            echo "cgroup cpu.max unavailable"
+          fi
+          if [ -r /sys/fs/cgroup/memory.max ]; then
+            echo "cgroup memory.max"
+            cat /sys/fs/cgroup/memory.max
+          else
+            echo "cgroup memory.max unavailable"
+          fi
+          grep '^MemTotal:' /proc/meminfo
+          echo "RUNNER_NAME=${RUNNER_NAME:-unknown}"
+          echo "RUNNER_ARCH=${RUNNER_ARCH:-unknown}"
+          echo "GITHUB_RUN_ID=${GITHUB_RUN_ID:-unknown}"
+          echo "GITHUB_JOB=${GITHUB_JOB:-unknown}"
+          timeout 45s env F34_OUTPUT_PATH="$RUNNER_TEMP/f34-runner-attribution.json" pnpm -F api measure:f34
+          test -s "$RUNNER_TEMP/f34-runner-attribution.json"
+          node -e "const fs=require('node:fs'); const file=process.env.RUNNER_TEMP+'/f34-runner-attribution.json'; const value=JSON.parse(fs.readFileSync(file,'utf8')); const statuses=new Set(['COMPLETED','TIMED_OUT','INVALID_STATISTICS_STATE','UNPROVED_WALL_BUDGET']); if (!value || value.diagnostic !== 'F34' || !statuses.has(value.executionStatus)) { throw new Error('malformed F34 artifact'); } if (value.executionStatus === 'TIMED_OUT' && value.sqlState !== '57014') { throw new Error('F34 timeout artifact is missing SQLSTATE 57014'); }"

      - name: Check licences
```

The step has no `continue-on-error`, ignored exit, upload, or new job. A valid
resolver SQLSTATE `57014` is represented by the diagnostic as `TIMED_OUT` and
exit 0; malformed artifacts, non-57014 errors, failed pre-execution witnesses,
and a 45-second shell timeout fail `validate`. The existing delivery job still
has `needs: validate`, so it remains eligible and is not masked by this step.

## Commands and results

All commands below ran in the Node 22.18.0 container. The long-running commands
had explicit external bounds.

| command | result |
|---|---|
| `node --version` | `v22.18.0` |
| `F34_OUTPUT_PATH=/private/tmp/f34-final-local.json pnpm -F api measure:f34` | exit 0; `COMPLETED`; 2,727.975 ms total; 2,196.258 ms resolver |
| `pnpm -F api exec tsx test/measurements/resolve-bindings.f31.verify.ts` | exit 0; 18 files; `PERSISTS` |
| `pnpm -F api exec vitest run test/measurements/resolve-bindings.f34.fingerprint.test.ts` | exit 0; 1 file; 1 test |
| `pnpm lint` | exit 0; all boundary, token, and display-string fixtures passed |
| `pnpm typecheck` | exit 0; all 6 checked workspace projects passed |
| `pnpm -F api test` | exit 0; 53 test files, 282 tests; Vitest duration 375.30 s |
| `pnpm licence-check` | exit 0; 301 production packages; SPDX fixtures passed |
| `pnpm dep-check` | exit 0; 7 package manifests; banned-dependency fixture passed |
| `pnpm brief-language-check` | exit 0; 45 handoff documents, 2 exempted |

The API suite's expected fixture logs included submit timeout/recovery,
export failure-persistence, queue-unavailable, and D65 failure events; all
corresponding tests passed. One initial container wrapper attempt for root
`typecheck` failed because a fresh container had not initialized the Corepack
pnpm shim (`sh: 1: pnpm: not found`); rerunning with the same Corepack setup as
CI passed. A separate initial API-test wrapper omitted its external log mount;
the exact suite was rerun with the mount and passed.

The product-scope check was run before commit:

```text
git diff --name-only f8c22a0...HEAD -- apps/api/src apps/web packages tools/demo-up.sh tools/demo-reset.sh tools/demo-period.sh deploy
```

It produced no output. No product or demonstration path changed.

## What this probe still accepts and what remains unproven

The bare PostgreSQL service used here cannot reproduce k3d CPU limits,
co-tenancy on the CI VM, API pool contention, pg-boss concurrency, or the
forced-queue request chronology. It can therefore distinguish the exact F21
workload and planner state on a runner-class-like bare database, but a local
completion cannot establish that the delivery failure is absent or present.

The two runner questions remain `UNPROVED` until the founder pushes and reads
the `validate` log. The delivery test was intentionally not run, as the brief
forbids it and it is not the runner-class experiment. No change was made to
`statement_timeout`, submit timeout, polling/reconciler budgets, queue
behaviour, or any product SQL.

The first F34 implementation attempt also exposed and corrected two
measurement-only problems before this report: millisecond timestamps were too
coarse for the plan/resolver ordering witness, and random publisher binding IDs
made an allegedly canonical baseline unstable. The final baseline uses stable
aliases only for canonical hashes, while the actual query payload remains
unchanged.

Implementation commit: `8f9cede`. This report is finalized in the follow-up
commit immediately after it; the final branch HEAD is reported with handback.
