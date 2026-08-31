F48_VERDICT=GUARD_LANDED
F48_PREFLIGHT_EQUALITY=GREEN
F48_PREFLIGHT_F33=GREEN
F48_TEST_COLLECTED=YES
F48_BOTH_EXECUTORS=YES
F48_TRANSACTION_ISOLATION=DEFAULT_POSTGRES_ISOLATION
F48_SCALAR_GREEN=YES
F48_BATCH_GREEN=YES
F48_CONTROL_SCALAR_RED=YES
F48_CONTROL_BATCH_RED=YES
F48_CONTROL_EXECUTOR_RED=YES
F48_CONTROL_SWAPPED_FACTORY_RED=YES
F48_CONTROL_SKIP_ENV_STILL_RED=YES
F48_F33_DUPLICATE=REMOVED_DOCUMENTATION_ONLY_REFERENCES
F48_REGENERATION_PATH=cd_apps/api_and_run_pnpm_exec_tsx_test/measurements/resolve-bindings.f48-regenerate.ts
F48_SUITE_SECONDS_BEFORE=186.49
F48_SUITE_SECONDS_AFTER=195.90
F48_BASELINES_UNCHANGED=YES
F48_SUITE=PASS
F48_NODE=v22.18.0
F48_POSTGRES=127.0.0.1:15432

# F48 report — resolver equality guard

## Step 0 and preflight

Step 0 ran before any repository line was changed, on the isolated worktree
PostgreSQL. `F26_SKIP_EXPECTED` was unset.

- `resolve-bindings.equality.ts` ran unmodified with exit 0 and wall time
  `3.52s`. It reported `equality equal:true` for nine scalar cases and
  `batch-equality equal:true` for three batch cases.
- `resolve-bindings.f33-equality.ts` ran unmodified with exit 0 and wall time
  `1.80s`. It reported the same scalar and batch equality results.
- The pre-change full `pnpm -F api test` run was green: 60 test files and 301
  tests, exit 0, wall time `186.49s`.

The founder Compose stack was not used or stopped. The worktree database ran at
`127.0.0.1:15432` under Node `v22.18.0`.

## Changes

The shared matrix is now in
`apps/api/test/measurements/resolve-bindings.equality-cases.ts`. It owns the
fixture construction, the nine scalar cases, the three batch cases, and the
executor parameter. `pooledExecutor` calls
`PostgresBindingRepository.fromDatabase`; `transactionExecutor` calls
`database.transaction().execute` and then
`PostgresBindingRepository.fromTransaction`. No `setIsolationLevel` call is
present: the transaction uses PostgreSQL's default isolation, matching
production's `withTransaction` construction.

`apps/api/test/measurements/resolve-bindings.f48-equality.test.ts` runs both
executors and compares both result objects to the two committed JSON baselines.
Its assertions are unconditional and do not read `F26_SKIP_EXPECTED`. The
factory spies assert that the labelled executor actually invokes the matching
static factory. The test filename matches Vitest's default collection pattern.

The retained `resolve-bindings.equality.ts` is a thin pooled CLI that still
checks both baselines unconditionally. Baseline rewriting is separate in
`resolve-bindings.f48-regenerate.ts`; it runs the pooled matrix and writes the
scalar and batch JSON files. The regeneration CLI was executed successfully and
left both baseline files byte-identical.

`resolve-bindings.f33-equality.ts` was removed after checking references. No
runtime, package-script, workflow, or test reference read it; the remaining
mentions are historical documentation and review material. No workflow,
Vitest configuration, product source, package, or danger-zone file changed.

## Acceptance evidence

1. **Collected.** The full post-change `pnpm -F api test` output included:

   ```text
   ✓ test/measurements/resolve-bindings.f48-equality.test.ts (2 tests) 978ms
   Test Files  61 passed (61)
   Tests  303 passed (303)
   ```

   A second execution in the final required suite also included the same file
   and passed 61/61 files and 303/303 tests. The timed collection run took
   `195.90s`, versus `186.49s` before the change, an increase of `9.41s`.

2. **Scalar baseline red.** The authorized temporary change of the `normal`
   scalar `valueNum` from `1000000000.000000000` to
   `1000000001.000000000` made both tests fail with the labelled messages
   `pooled database scalar equality` and `default-isolation transaction scalar
   equality`; Vitest exited 1. The original value was restored and
   `git diff --exit-code` on both baseline files was clean.

3. **Batch baseline red alone.** With the scalar baseline untouched, changing
   only the first batch `valueNum` from `11.000000000` to `12.000000000` made
   both tests fail at `pooled database batch equality` and
   `default-isolation transaction batch equality`; Vitest exited 1. The batch
   file was restored byte-identically.

4. **Executor-specific red.** The transaction test's expectation was
   temporarily replaced with an impossible `{}` expectation. The focused run
   failed only that test with
   `default-isolation transaction deliberate expectation`; Vitest exited 1.
   The original baseline assertion was restored.

5. **Swapped-factory red.** The transaction-labelled test was temporarily wired
   to `pooledExecutor`. The focused run failed at the factory assertion with
   `default-isolation transaction executor must use fromTransaction: expected
   "fromTransaction" to be called 1 times, but got 0 times`; Vitest exited 1.
   The transaction call was restored to `transactionExecutor`.

6. **Skip environment remains red.** With the scalar baseline temporarily
   changed and `F26_SKIP_EXPECTED=1` set, both tests still failed at their
   scalar equality assertions and Vitest exited 1. The test contains no branch
   for that variable. The scalar baseline was restored.

Every temporary mutation was reverted before the next control or final suite.
At hand-back both baseline paths show no `git status` entry and no diff from
`HEAD`:

```text
apps/api/test/measurements/resolve-bindings.equality.baseline.json
apps/api/test/measurements/resolve-bindings.batch-equality.baseline.json
git diff --exit-code -- <both baseline paths>  # exit 0
```

## Verdict

The first matching verdict row is `GUARD_LANDED`: the two unmodified preflight
scripts were green, the collected guard was green for both executors, and all
six acceptance items were watched red and restored. The final required chain
was:

```text
pnpm lint       # exit 0
pnpm typecheck  # exit 0
pnpm -F api test # exit 0; 61 files, 303 tests
```

The feature branch is `feature/f48-equality-guard`. The worktree was disposed
with `tools/agent/dispose.sh`; before disposal the stray API-process check found
no matching process and the pg-boss query returned zero rows. Neither
`TIDE_KEEP_CLUSTER=1` nor `TIDE_KEEP_IMAGES=1` was set.

## What I could not do

This round did not and could not prove the concurrent write path, because the
guard exercises resolver reads and its transaction executor only. It did not
prove performance, the pilot gate, a third template, any coordinate outside
the twelve committed matrix answers, or the CI-hosted environment. It did not
change or implement product B2, and it did not modify or commit either
baseline. Those are outside F48's scope and remain open rather than being
implied by `GUARD_LANDED`.
