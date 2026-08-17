# D1 — submit fallbacks and measurement report

Measured and implemented on branch `feature/d1`. The final benchmark result is
committed in `tools/submit-benchmark-result.json` and names source commit
`9f4fd07`.

## Part A — synchronous submit measurement

The benchmark drives the public HTTP template publish, issuance, cell patch and
submit endpoints. It uses three submit-only runs at each size. Each fixture has
one binding per cell, so both axes are recorded rather than inferred.

| Bindings | Cells | Runs | Min (ms) | Median (ms) | P95 (ms) | Max (ms) | Median ms/cell |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 101 | 101 | 3 | 757.3 | 760.8 | 806.2 | 806.2 | 7.53 |
| 300 | 300 | 3 | 1,569.9 | 1,575.4 | 1,587.0 | 1,587.0 | 5.25 |
| 600 | 600 | 3 | 4,298.2 | 4,336.2 | 4,371.6 | 4,371.6 | 7.23 |
| 1,000 | 1,000 | 3 | 10,785.4 | 10,845.6 | 11,376.6 | 11,376.6 | 10.85 |

The 3,000 ms median budget and 2,000 ms p95 budget are both first crossed at
600 cells. Cost per binding is not constant: `7.53, 5.25, 7.23, 10.85 ms`,
with the 1,000-binding point 1.44× the 101-binding point. Four points do not
establish an exponent or a reliable curve, and behavior past 1,000 cells is
unknown. This report deliberately makes no linearity claim.

Conditions: Apple M4 host, arm64 Docker LinuxKit, pinned Node `v22.18.0`,
PostgreSQL in Docker, source commit `9f4fd07`, three runs per size. The API
timeout was set to 120,000 ms only inside the benchmark container so the
measurement could observe the synchronous cost rather than receive the
fallback response at 3,000 ms. The product default remains 3,000 ms. M4 is
faster than the target VM, so this direction is optimistic, not merely
unrepresentative.

The configured load-shed default is `2` concurrent recalculations. The first
measured over-budget size is 600 cells and the 1,000-cell submit is about 10.8
seconds, so two is a deliberately conservative pilot ceiling that leaves room
for ordinary API traffic while keeping the value environment-configurable. It
is not a capacity claim for the target VM.

## Part B — five fallbacks

- `0022_submission_processing.sql` adds `PROCESSING`; no data migration is
  needed. Its down path intentionally refuses while a row is still
  `PROCESSING`, matching the existing `0015` limitation.
- The shared state map now has `DRAFT → PROCESSING → SUBMITTED`, both
  `SAME_VERSION`. The normal UI spine still presents `Bản nháp → Đã nộp`; the
  transient state is shown only when a request is shed or times out.
- `SubmissionSubmitProcessorService.process` is the single recalculation
  boundary used by the HTTP coordinator and the pg-boss handler. The boundary
  test uses an engine that throws if HTTP owns recalculation.
- `SubmitRecalculationLimiter` and the configurable ceiling shed excess work
  to the one approved job type, `tide-submit-recalc`. Shed requests return a
  successful action whose state is `PROCESSING`.
- The request timeout is configurable and defaults to the pre-committed
  `3,000 ms`. On timeout the durable claim is made and the same job is queued;
  the processor continues without the browser waiting.
- The client UUID is persisted as the idempotent claim event ID for a draft
  submit. A primary-key collision is replayed only when tenant, submission,
  transition, actor and comment all match. The PostgreSQL fixture contains two
  tenants with different draft values; a cross-tenant collision is refused and
  the first tenant remains `DRAFT`. Retries do not create another event or
  write facts twice.

The existing `RETURNED → SUBMITTED` path remains synchronous and does not gain
`RETURNED → PROCESSING`; that would be another state-machine transition and
was not authorised in this round.

## Watched-red evidence

Each temporary mutation was restored immediately after the nonzero run.

1. State-machine guard, `pnpm -F @tide/shared exec vitest run test/contract.test.ts -t "processing state"`:

   ```text
   × ... exposes the processing state and the approved transition rules
     → expected true to be false
   ```

2. HTTP/queue boundary, `pnpm -F api exec vitest run test/submit.fallbacks.test.ts -t "shared processor boundary"`:

   ```text
   × ... routes synchronous HTTP recalculation through the shared processor boundary
     → expected "spy" to not be called at all, but actually been called 1 times
   ```

3. Load shed, `pnpm -F api exec vitest run test/submit.fallbacks.test.ts -t "load-sheds"`:

   ```text
   × ... load-sheds above the configured ceiling with a successful PROCESSING result
     → expected "spy" to not be called at all, but actually been called 1 times
   ```

4. Hard timeout, `pnpm -F api exec vitest run test/submit.fallbacks.test.ts -t "hard timeout"`:

   ```text
   × ... returns PROCESSING after the hard timeout while the shared work continues
     → expected fromState "SUBMITTED"; received "DRAFT"
   ```

5. Cross-tenant idempotency, `pnpm -F api exec vitest run test/submission.idempotency.integration.test.ts`:

   ```text
   × ... refuses a colliding token across tenants while both figures remain distinct
     → promise rejected "SubmissionCommitError ..." instead of resolving
   Serialized Error: { code: 'CONFLICT', ... }
   ```

## Acceptance evidence

- `pnpm lint` — green.
- `pnpm typecheck` — green.
- `pnpm -F api test` — 44 files, 233 tests, green.
- `pnpm -F web test` — 16 files, 90 tests, green.
- `pnpm -F @tide/db test` — 76 tests, including rollback/reapply, green.
- `pnpm migration-check` — 22 migrations, one existing `0001_init/A3`
  exemption, negative fixtures red as expected.
- `pnpm licence-check`, `pnpm dep-check`, and `pnpm container-licences` —
  green, with their negative fixtures failing for the intended names.
- No dependency, migration other than `0022`, approval path, calc engine,
  consolidation or product schema outside the authorised state change was
  added.

## Evidence not obtained

Part A was not measured on the target x86_64 VM, and no claim is made for the
5,000/20,000-cell slope beyond the measured 1,000-cell point. Part B was not
accepted through remote CI or manual browser UAT steps 14–17; those remain for
the founder's review. No asynchronous product switch was made, and no approve
or consolidation performance change was attempted.
