UNPROVED — Q1: the ubuntu-24.04 GitHub-hosted runner class has not run this probe, so SQLSTATE 57014 at the unchanged 30,000 ms timeout is not established.
UNPROVED — Q2: the GitHub-runner planned fingerprint and complete required fresh-statistics state are unknown until the founder pushes; the local V2 cell selected `f5fdc88f360ff1195a974aa3eb5372ac559014cce99557c89d4a4e219c999754` with the required state valid.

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

The exact package command for the initial implementation cell was:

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

The initial local planned structural fingerprint above is the legacy V1 value,
an observation rather than a cross-database gate. The acceptance follow-up
preserves that exact F31 V1 definition and adds a separate F34 V2 definition;
V2 recursively normalizes dynamic literals only inside retained arrays/objects,
while direct retained fields keep V1's normalization. Two fresh V2 cells now
agree, including the nested `Sort Key` watermark.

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
planFingerprintV2=f5fdc88f360ff1195a974aa3eb5372ac559014cce99557c89d4a4e219c999754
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
apps/api/test/measurements/resolve-bindings.f34-artifact.test.ts
apps/api/test/measurements/resolve-bindings.f34-artifact.ts
apps/api/test/measurements/resolve-bindings.f34.ts
apps/api/test/measurements/resolve-bindings.measurement-support.ts
founder docs/REPORT-F34.md
```

The measurement support now owns the exact F31 structural normalisation,
retained fields, explicit legacy V1 fingerprint, separate recursive V2
fingerprint, canonical resolver form, plan traversal, and compile-only resolver
sentinel. F31's generator and offline verifier import V1; F34 imports V2. The
F34 entrypoint reuses the existing publication, controlled opening-balance load,
database setup, plan traversal, and manifest support. Its raw JSON artifact has
the complete raw plan and manifest; its console projection is redacted.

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
+          pnpm -F api exec tsx test/measurements/resolve-bindings.f34-artifact.ts "$RUNNER_TEMP/f34-runner-attribution.json"

      - name: Check licences
```

The step has no `continue-on-error`, ignored exit, upload, or new job. A valid
resolver SQLSTATE `57014` is represented by the diagnostic as `TIMED_OUT` and
exit 0; malformed artifacts, non-57014 errors, failed pre-execution witnesses,
and a 45-second shell timeout fail `validate`. The existing delivery job still
has `needs: validate`, so it remains eligible and is not masked by this step.

## Acceptance follow-up

The acceptance of `34cadb3` was NO-GO for two measurement-only reasons: the
F34 fingerprint was not stable across fresh cells, and a timeout artifact did
not state which phase timed out. Both are corrected on this branch without
touching product source, resolver SQL, demo/deploy paths, thresholds, or the
F31 evidence contract.

### Structural fingerprints

The shared module now names the previous algorithm `structuralFieldsV1` and
`structuralFingerprintV1`. F31's generator and offline verifier use those V1
exports. The retained field list remains one shared `STRUCTURAL_FIELDS` array.
F34 uses `structuralFingerprintV2`: direct retained scalar fields preserve V1
normalization, while strings nested in retained arrays/objects are recursively
normalized for UUID, date, arbitrary string, and numeric literals. This keeps
relation and index names structural while removing the live watermark from the
nested `Sort Key`. The V2 baseline is:

```text
planFingerprintV2=f5fdc88f360ff1195a974aa3eb5372ac559014cce99557c89d4a4e219c999754
```

The committed V2 fixture also proves that a retained `Index Name` change still
changes the fingerprint. The two fresh exact cells below were run under Node
22.18.0, on the Apple silicon host with 10 logical CPUs, against separate
fresh private databases created by the F34 harness and PostgreSQL 17.10 in the
isolated worktree Compose service. The resolver, compiled SQL, binding payload,
and output were unchanged; only the run watermark/timings and raw plan hash
were expected to be per-cell.

Cell 1:

```text
F34_SUMMARY {"diagnostic":"F34","executionStatus":"COMPLETED","totalWallMs":2673.016,"resolverElapsedMs":2180.7606679999994,"sqlState":null,"bindings":101,"facts":159,"resolvedFacts":14,"resolvedPeriods":101,"compiledSqlSha256":"659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c","canonicalParametersSha256":"41d1a11a63460cf86bc05fed011af0ae9a32dee090290b3a860fb81dc8b19c87","canonicalBindingPayloadSha256":"8d5508204eb9a68d5b9881ec1336c5f595d4380564a1ccead0e0d34cf64bfb21","canonicalResolverOutputSha256":"661a22f83eb530e467fe1b6bfa3064ff2057b4c0be3615d5bb0f8ffca4423ed7","rawPlanSha256":"2b93ea9fe6aa41876cf25a85378aebee50eb2969e7061609ad0e1c267dcdbbbe","planFingerprintV2":"f5fdc88f360ff1195a974aa3eb5372ac559014cce99557c89d4a4e219c999754","baselineFingerprintV2Match":true,"offendingStatisticsRelations":[]}
```

Cell 2:

```text
F34_SUMMARY {"diagnostic":"F34","executionStatus":"COMPLETED","totalWallMs":2638.824,"resolverElapsedMs":2138.163668,"sqlState":null,"bindings":101,"facts":159,"resolvedFacts":14,"resolvedPeriods":101,"compiledSqlSha256":"659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c","canonicalParametersSha256":"c6bf95ee00ccf81b4b1b6d841d155b40e51e96b81134938900f944aadfd91b85","canonicalBindingPayloadSha256":"8d5508204eb9a68d5b9881ec1336c5f595d4380564a1ccead0e0d34cf64bfb21","canonicalResolverOutputSha256":"661a22f83eb530e467fe1b6bfa3064ff2057b4c0be3615d5bb0f8ffca4423ed7","rawPlanSha256":"aacd2860d5bdfea070cff1cee26bd73e019e2064cfb6d8beb9cf1d4161728d3f","planFingerprintV2":"f5fdc88f360ff1195a974aa3eb5372ac559014cce99557c89d4a4e219c999754","baselineFingerprintV2Match":true,"offendingStatisticsRelations":[]}
```

The required equality check was:

```text
F34_FRESH_CELL_EQUALITY {"planFingerprintV2":true,"redactedProjection":true,"compiledSqlSha256":true,"canonicalBindingPayloadSha256":true,"canonicalResolverOutputSha256":true}
F34_FRESH_CELL_FINGERPRINT f5fdc88f360ff1195a974aa3eb5372ac559014cce99557c89d4a4e219c999754
F34_FRESH_CELL_WALL_MS 2673.016 2638.824
```

The V2 fixture's restored focused run was:

```text
 RUN v3.2.7 /workspace/apps/api

 ✓ test/measurements/resolve-bindings.f34-artifact.test.ts (3 tests) 2ms
 ✓ test/measurements/resolve-bindings.f34.fingerprint.test.ts (2 tests) 2ms

 Test Files  2 passed (2)
      Tests  5 passed (5)
   Start at  06:54:25
   Duration  519ms (transform 92ms, setup 0ms, collect 270ms, tests 4ms, environment 0ms, prepare 109ms)
```

The deliberate V2 normalization break was watched red and then restored:

```text
 RUN v3.2.7 /workspace/apps/api

 ❯ test/measurements/resolve-bindings.f34.fingerprint.test.ts (2 tests | 1 failed) 4ms
   ✓ F34 structural fingerprints > preserves the F31 V1 contract for retained structure and runtime measurements 1ms
   × F34 structural fingerprints > normalizes literals recursively in retained arrays while preserving real structure 2ms
     → expected '3049eb99d13380553f7372774cfc969746ebb…' not to be '3049eb99d13380553f7372774cfc969746ebb…' // Object.is equality

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  test/measurements/resolve-bindings.f34.fingerprint.test.ts > F34 structural fingerprints > normalizes literals recursively in retained arrays while preserving real structure
AssertionError: expected '3049eb99d13380553f7372774cfc969746ebb…' not to be '3049eb99d13380553f7372774cfc969746ebb…' // Object.is equality
 ❯ test/measurements/resolve-bindings.f34.fingerprint.test.ts:64:58
     62|     };
     63|
     64|     expect(structuralFingerprintV2(literalMutation)).not.toBe(structur…
       |                                                          ^
     65|     expect(structuralFingerprintV1(literalMutation)).not.toBe(structur…
     66|     expect(structuralFingerprintV2(retainedMutation)).not.toBe(structur…

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯

 Test Files  1 failed (1)
      Tests  1 failed (1)
   Start at  06:53:40
   Duration  406ms (transform 88ms, setup 0ms, collect 248ms, tests 4ms, environment 0ms, prepare 78ms)

undefined
/workspace/apps/api:
[ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL] Command failed with exit code 1: vitest run test/measurements/resolve-bindings.f34.fingerprint.test.ts
```

### Timeout artifact and validator

When the resolver-scoped catch observes SQLSTATE `57014`, F34 now writes
`timeoutPhase: "resolver"` for both `TIMED_OUT` and
`UNPROVED_WALL_BUDGET` outcomes. The committed pure validator
`resolve-bindings.f34-artifact.ts` is the workflow check; it validates all four
statuses, required hashes and raw-plan witness, complete output witnesses,
statistics relations, phase ordering, the timeout code/phase, invalid-state
offenders and null pre-execution fields, and the fixed wall-budget boundary.
The malformed-timeout fixture is a real Vitest test of that validator rather
than an inline YAML expression.

Its restored focused run was:

```text
 RUN v3.2.7 /workspace/apps/api

 ✓ test/measurements/resolve-bindings.f34-artifact.test.ts (3 tests) 2ms
 ✓ test/measurements/resolve-bindings.f34.fingerprint.test.ts (2 tests) 2ms

 Test Files  2 passed (2)
      Tests  5 passed (5)
   Start at  06:54:25
   Duration  519ms (transform 92ms, setup 0ms, collect 270ms, tests 4ms, environment 0ms, prepare 109ms)
```

The validator's deliberate malformed-timeout break was watched red and then
restored:

```text
 RUN v3.2.7 /workspace/apps/api

 ❯ test/measurements/resolve-bindings.f34-artifact.test.ts (3 tests | 1 failed) 6ms
   ✓ F34 artifact validator > accepts completed, timed-out, and unproved artifacts with their required witnesses 1ms
   × F34 artifact validator > rejects a timed-out artifact without resolver timeout phase 4ms
     → expected [Function] to throw error not including 'F34 artifact invalid: TIMED_OUT requi…'
   ✓ F34 artifact validator > rejects invalid statistics and wall-budget artifacts that omit their evidence 0ms

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  test/measurements/resolve-bindings.f34-artifact.test.ts > F34 artifact validator > rejects a timed-out artifact without resolver timeout phase
AssertionError: expected [Function] to throw error not including 'F34 artifact invalid: TIMED_OUT requi…'
 ❯ test/measurements/resolve-bindings.f34-artifact.test.ts:117:53
    115|     timedOutWorkload.resolvedRows = null;
    116|
    117|     expect(() => validateF34Artifact(timedOut)).not.toThrow(
       |                                                     ^
    118|     'F34 artifact invalid: TIMED_OUT requires timeoutPhase=resolver.…

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯

 Test Files  1 failed (1)
      Tests  1 failed (1)
   Start at  06:54:07
   Duration  171ms (transform 36ms, setup 0ms, collect 37ms, tests 6ms, environment 0ms, prepare 56ms)

undefined
/workspace/apps/api:
[ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL] Command failed with exit code 1: vitest run test/measurements/resolve-bindings.f34-artifact.test.ts
```

The final pure-helper validation of both fresh artifacts was:

```text
F34_ARTIFACT_VALID executionStatus=COMPLETED
F34_ARTIFACT_VALID executionStatus=COMPLETED
```

The final F31 check continued to use V1 and returned the unchanged result:

```text
{"kind":"f31-artifact-verification","valid":true,"files":18,"verdict":"PERSISTS","summaries":[{"volume":159,"U":115.848,"A":86.465,"symmetricRatio":1.339825,"signedGap":29.383,"lowestU":115.22,"highestA":87.52},{"volume":359,"U":117.741,"A":86.732,"symmetricRatio":1.357527,"signedGap":31.009,"lowestU":117.667,"highestA":87.518},{"volume":1159,"U":116.407,"A":86.433,"symmetricRatio":1.346789,"signedGap":29.974,"lowestU":116.041,"highestA":87.603}]}
```

### Follow-up command results

The final gates ran under Node `v22.18.0`, with the required commands bounded
externally. `pnpm lint` exited 0; its Univer, package-boundary, design-token,
and hardcoded-display-string fixtures all passed. `pnpm typecheck` exited 0;
all six checked workspace projects passed. `pnpm -F api test` exited 0 with 54
test files and 286 tests; Vitest duration was 381.88s. `pnpm licence-check`
exited 0 with 301 production packages and its SPDX fixtures passed.
`pnpm dep-check` exited 0 after its banned-dependency fixture correctly found
the three fixture entries. `pnpm brief-language-check` exited 0 with 45
handoff documents and 2 exemptions.

The first final typecheck attempt did fail on the new validator's nullable
phase-sequence narrowing (`TS18047` for `planSequence` and
`resolverSequence`); the validator was corrected, and the exact final gate
above passed. No API/dev process or delivery test was started. The final
product-scope diff from `f8c22a0` remained empty.

## Initial implementation commands and results (historical)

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

Implementation commit: `8f9cede`. Acceptance follow-up commit:
`0e255a8`. This report is finalized in that follow-up commit; no push, merge,
or main edit was performed.

## CTO final acceptance — fail-closed fingerprint witness

Independent acceptance confirmed the two requested follow-up fixes, then found
one remaining false-green in the new artifact validator. Replacing a completed
artifact's `fingerprintV2` with 64 `b` characters while leaving its raw plan
unchanged still returned:

```text
F34_ARTIFACT_VALID executionStatus=COMPLETED
```

That accepted a generated claim instead of recomputing the witness. After the
two allowed implementer round-trips, the CTO corrected this inline in the
measurement-only validator: it now recomputes V2 from `rawPlan.Plan`, compares
the stored fingerprint, and recomputes `baselineFingerprintV2Match` against the
committed baseline. The pure fixture carries both negative cases.

The same tampered artifact then failed with exit 1:

```text
F34_ARTIFACT_INVALID F34 artifact invalid: plan.fingerprintV2 does not match rawPlan: expected f5fdc88f360ff1195a974aa3eb5372ac559014cce99557c89d4a4e219c999754, got bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.
```

The independently constructed timeout contrast also held: removing
`timeoutPhase` failed with
`TIMED_OUT requires timeoutPhase=resolver`, while the otherwise identical
artifact with `timeoutPhase: "resolver"` returned
`F34_ARTIFACT_VALID executionStatus=TIMED_OUT`.

Two new private-database cells on the final source independently returned
`COMPLETED`. They were 2,464.446 ms and 2,411.798 ms total and agreed on:

```text
fingerprintV2=f5fdc88f360ff1195a974aa3eb5372ac559014cce99557c89d4a4e219c999754
baselineFingerprintV2Match=true
redactedProjection=true
compiledSqlSha256=true
canonicalBindingPayloadSha256=true
canonicalResolverOutputSha256=true
bindings/facts/resolvedFacts/resolvedPeriods/resolvedRows=101/159/14/101/115
```

Both full artifacts passed the final pure validator. The final Node 22.18.0
gates passed on the inline correction: lint; typecheck; API 54 files / 287
tests in 378.11 seconds; licence check over 301 production packages; dependency
check; and brief-language check. The final scope diff from `f8c22a0` remained
empty for `apps/api/src`, `apps/web`, `packages`, demo scripts, and `deploy`.

This closes local acceptance of the diagnostic only. Q1 and Q2 remain
`UNPROVED` until the founder pushes the merged local main and the exact
GitHub-runner `validate` log is read. The final branch HEAD is reported in the
CTO handback; it is not pushed from this round.
