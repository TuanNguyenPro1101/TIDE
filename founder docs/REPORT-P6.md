# P6 report — queue startup recovery

Status: partial. F5 is implemented and verified for both queue services. F6 is
blocked by the pinned pg-boss API; no raw `pgboss.*` query was added.

## What changed

- Added `apps/api/src/queue/start-retry.ts`, the shared bounded startup retry
  policy: six attempts, exponential delays of 1/2/4/8/16 seconds, and a
  structured `starting`/`connected`/`unavailable` status.
- Applied the same policy to submit and export startup.
- Cleared each service's cached start promise after exhaustion, so a later
  `enqueue` starts a fresh recovery attempt.
- Made export `enqueue` call `start()`, matching submit and allowing a queue
  that was unavailable at boot to recover when work arrives.
- Added retry, exhaustion, and status assertions for both services in
  `apps/api/test/queue.start.test.ts`.

The services expose `getStatus()` and log the current retry/exhaustion state;
`/healthz` and its existing meaning are unchanged. No endpoint, schema,
dependency, queue job type, or data-layer file was added.

Rules relied on: D28 (the queue is the submit handoff and must recover without
creating another job), D18 (exports remain queued), D16 (startup has no
calculation state), the API queue health decision in `apps/api/AGENTS.md`, and
the root worktree/observability rules.

## Watched-red controls

Each source mutation was restored immediately after its failing run.

### Control 1 — cached failed start remains cached

Mutation: disabled the `startPromise` clear in both services. Command:

```text
pnpm -F api exec vitest run test/queue.start.test.ts -t "can start again after an exhausted boot attempt"
```

Exit: 1. Verbatim output:

```text
 ❯ test/queue.start.test.ts (6 tests | 2 failed | 4 skipped) 7ms
   ↓ queue startup recovery > submit retries a transient boot failure and reports connected
   ↓ queue startup recovery > export retries a transient boot failure and reports connected
   ↓ queue startup recovery > submit stops at the bounded retry ceiling and reports the failure
   ↓ queue startup recovery > export stops at the bounded retry ceiling and reports the failure
   × queue startup recovery > submit enqueue can start again after an exhausted boot attempt 5ms
     → promise rejected "SubmissionCommitError: The submit queue i… { …(2) }" instead of resolving
   × queue startup recovery > export enqueue can start again after an exhausted boot attempt 2ms
     → promise rejected "ExportError: The export queue is not avai… { …(2) }" instead of resolving

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  test/queue.start.test.ts > queue startup recovery > submit enqueue can start again after an exhausted boot attempt
AssertionError: promise rejected "SubmissionCommitError: The submit queue i… { …(2) }" instead of resolving
 ❯ test/queue.start.test.ts:134:42
    132|     await settleStart();
    133|     await firstFailure;
    134|     await expect(queue.enqueue(submitJob)).resolves.toBeUndefined();
       |                                          ^
    135|     expect(start).toHaveBeenCalledTimes(QUEUE_START_MAX_ATTEMPTS + 1);
    136|     expect(boss.send).toHaveBeenCalledTimes(1);

Caused by: SubmissionCommitError: The submit queue is not available.
 ❯ SubmissionSubmitQueueService.enqueue src/submission/submit-queue.service.ts:136:13
 ❯ test/queue.start.test.ts:134:5

Serialized Error: { code: 'QUEUE_UNAVAILABLE', params: { submissionId: '00000000-0000-4000-8000-00000000f602' } }

 FAIL  test/queue.start.test.ts > queue startup recovery > export enqueue can start again after an exhausted boot attempt
AssertionError: promise rejected "ExportError: The export queue is not avai… { …(2) }" instead of resolving
 ❯ test/queue.start.test.ts:157:42
    155|     await settleStart();
    156|     await firstFailure;
    157|     await expect(queue.enqueue(exportJob)).resolves.toBeUndefined();
       |                                          ^
    158|     expect(start).toHaveBeenCalledTimes(QUEUE_START_MAX_ATTEMPTS + 1);
    159|     expect(boss.send).toHaveBeenCalledTimes(1);

Caused by: ExportError: The export queue is not available.
 ❯ ExportQueueService.enqueue src/export/queue.service.ts:162:13
 ❯ test/queue.start.test.ts:157:5

Serialized Error: { code: 'QUEUE_UNAVAILABLE', params: {} }

 Test Files  1 failed (1)
      Tests  2 failed | 4 skipped (6)
```

### Control 2 — retry ceiling is shortened

Mutation: changed the shared retry loop from `attempt <= maxAttempts` to
`attempt < maxAttempts`. Command:

```text
pnpm -F api exec vitest run test/queue.start.test.ts -t "stops at the bounded retry ceiling"
```

Exit: 1. Verbatim output:

```text
 ❯ test/queue.start.test.ts (6 tests | 2 failed | 4 skipped) 6ms
   ↓ queue startup recovery > submit retries a transient boot failure and reports connected
   ↓ queue startup recovery > export retries a transient boot failure and reports connected
   × queue startup recovery > submit stops at the bounded retry ceiling and reports the failure 4ms
     → expected "startInternal" to be called 6 times, but got 5 times
   × queue startup recovery > export stops at the bounded retry ceiling and reports the failure 1ms
     → expected "startInternal" to be called 6 times, but got 5 times

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯

AssertionError: expected "startInternal" to be called 6 times, but got 5 times
 ❯ test/queue.start.test.ts:102:19
    100|     await pending;
    101| 
    102|     expect(start).toHaveBeenCalledTimes(QUEUE_START_MAX_ATTEMPTS);
       |                   ^

 Test Files  1 failed (1)
      Tests  2 failed | 4 skipped (6)
```

### Control 3 — export enqueue no longer starts the queue

Mutation: removed `await this.start()` from export `enqueue`. Command:

```text
pnpm -F api exec vitest run test/queue.start.test.ts -t "export enqueue can start again"
```

Exit: 1. Verbatim output:

```text
 ❯ test/queue.start.test.ts (6 tests | 1 failed | 5 skipped) 5ms
   ↓ queue startup recovery > submit retries a transient boot failure and reports connected
   ↓ queue startup recovery > export retries a transient boot failure and reports connected
   ↓ queue startup recovery > submit stops at the bounded retry ceiling and reports the failure
   ↓ queue startup recovery > export stops at the bounded retry ceiling and reports the failure
   ↓ queue startup recovery > submit enqueue can start again after an exhausted boot attempt
   × queue startup recovery > export enqueue can start again after an exhausted boot attempt 4ms
     → promise rejected "ExportError: The export queue is not avai… { …(2) }" instead of resolving

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

AssertionError: promise rejected "ExportError: The export queue is not avai… { …(2) }" instead of resolving
 ❯ test/queue.start.test.ts:157:42
    155|     await settleStart();
    156|     await firstFailure;
    157|     await expect(queue.enqueue(exportJob)).resolves.toBeUndefined();
       |                                          ^

Caused by: ExportError: The export queue is not available.
Serialized Error: { code: 'QUEUE_UNAVAILABLE', params: {} }

 Test Files  1 failed (1)
      Tests  1 failed | 5 skipped (6)
```

## F6 blocker, with the installed library evidence

The exact pinned declaration is:

```text
export interface FindJobsOptions extends ConnectionOptions {
    id?: string;
    key?: string;
    data?: object;
    queued?: boolean;
}
```

The exact pg-boss 12.27.0 query builder is:

```text
const { queued, byKey, byData, byId } = options;
if (queued) {
    whereConditions.push(`AND state < '${JOB_STATES.active}'`);
}
```

There is no state-list option and no limit option. `queued: true` filters to
states before `active` and therefore excludes the live `active` state required
by `isLivePgBossJob`. The brief forbids a raw query against the unowned
`pgboss` schema. F6 was therefore not changed and has no red/green fixture in
this branch. The next decision must either permit an upstream/library API
change or explicitly authorize another safe mechanism.

## Required checks

- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm -F api test`: exit 0 — 48 files, 261 tests.
- `pnpm -F web test`: exit 0 — 20 files, 116 tests.
- `TIDE_INGRESS_PORT=18080 ./deploy/delivery-test.sh`: exit 0; the forced
  queue path completed and the disposable cluster and tagged images were
  cleaned up by the script. It did emit three curl timeouts while waiting for a
  submit response, but recovered and completed the leg; no F21 failure occurred
  in this local run.

## Could not do

F6 could not be implemented without violating the brief's explicit pg-boss
boundary. No browser or UAT work was applicable to this server-only round.
