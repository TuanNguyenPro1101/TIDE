import { describe, expect, it, vi } from 'vitest';
import type { ICalcEngine } from '@tide/calc-engine';

import { JsonLogger } from '../src/json.logger';
import { SubmissionCommitError, SubmissionCommitService, type CommitResult } from '../src/submission/commit.service';
import { SubmissionSubmitCoordinatorService } from '../src/submission/submit-coordinator.service';
import { SubmitRecalculationLimiter } from '../src/submission/submit-processing.service';
import { SubmissionSubmitQueueService } from '../src/submission/submit-queue.service';
import type {
  SubmissionRecord,
  SubmissionEventIdentity,
  SubmissionRepository,
  SubmissionSubmitJob,
  SubmissionSubmitRecovery,
  SubmissionTransactionRepository,
} from '../src/submission/types';
import type { WorkbookFileStore } from '../src/binding/types';

const IDS = {
  tenant: '00000000-0000-4000-8000-00000000d101',
  submission: '00000000-0000-4000-8000-00000000d102',
  entity: '00000000-0000-4000-8000-00000000d103',
  templateVersion: '00000000-0000-4000-8000-00000000d104',
  period: '00000000-0000-4000-8000-00000000d105',
  scenario: '00000000-0000-4000-8000-00000000d106',
  token: '00000000-0000-4000-8000-00000000d107',
  event: '00000000-0000-4000-8000-00000000d108',
  finalEvent: '00000000-0000-4000-8000-00000000d109',
} as const;

const actor = { userId: 'submit-fallback-actor', entityId: IDS.entity };

function finalResult(): CommitResult {
  return {
    submissionId: IDS.submission,
    snapshotId: '00000000-0000-4000-8000-00000000d110',
    factsWritten: 0,
    event: {
      eventId: IDS.finalEvent,
      submissionId: IDS.submission,
      fromState: 'PROCESSING',
      toState: 'SUBMITTED',
      actor: actor.userId,
      actorName: null,
      comment: null,
      failureCode: null,
      at: new Date('2026-08-17T00:00:00.000Z'),
    },
  };
}

function fixtureRepository(options: { readonly draftClaimGate?: Promise<void> } = {}): {
  readonly repository: SubmissionRepository & {
    getSubmissionSummary(): Promise<{ readonly state: SubmissionRecord['state'] }>;
  };
  readonly state: () => SubmissionRecord['state'];
  readonly setState: (state: SubmissionRecord['state']) => void;
  readonly setSummaryStates: (states: readonly SubmissionRecord['state'][]) => void;
  readonly eventLookups: () => number;
  readonly eventCount: () => number;
} {
  let currentState: SubmissionRecord['state'] = 'DRAFT';
  let summaryStates: SubmissionRecord['state'][] = [];
  let eventLookups = 0;
  const events = new Map<string, SubmissionEventIdentity>();
  const submission: SubmissionRecord = {
    submissionId: IDS.submission,
    tenantId: IDS.tenant,
    tvId: IDS.templateVersion,
    entityId: IDS.entity,
    periodId: IDS.period,
    scenarioId: IDS.scenario,
    fiscalYear: 2026,
    state: 'DRAFT',
    kind: 'UNIT',
    versionNo: 1,
    supersedesId: null,
    isCurrent: true,
    dueAt: null,
    submittedAt: null,
    createdAt: new Date('2026-08-17T00:00:00.000Z'),
    snapshot: null,
  };
  const transaction: SubmissionTransactionRepository = {
    bindingRepository: {} as SubmissionTransactionRepository['bindingRepository'],
    async createApprovedSubmissionVersion() { throw new Error('not used by submit fallback fixture'); },
    async getSubmission() { return { ...submission, state: currentState }; },
    async getSubmissionEventById(eventId) {
      eventLookups += 1;
      return events.get(eventId);
    },
    async getWorkflowRoute() { throw new Error('not used by submit fallback fixture'); },
    async compareAndSetState(input) {
      if (input.from === 'DRAFT') {
        if (options.draftClaimGate) await options.draftClaimGate;
      }
      if (currentState !== input.from) return false;
      currentState = input.to;
      return true;
    },
    async insertIdempotentSubmissionEvent(input) {
      if (events.has(input.eventId)) return undefined;
      currentState = input.to;
      const event = {
        eventId: input.eventId,
        submissionId: input.submissionId,
        fromState: input.from,
        toState: input.to,
        actor: input.actor,
        actorName: null,
        comment: input.comment,
        failureCode: input.failureCode ?? null,
        at: new Date('2026-08-17T00:00:00.000Z'),
      } as const;
      events.set(input.eventId, { tenantId: IDS.tenant, event });
      return event;
    },
    async insertSubmissionEvent(input) {
      currentState = input.to;
      return {
        eventId: IDS.finalEvent,
        submissionId: input.submissionId,
        fromState: input.from,
        toState: input.to,
        actor: input.actor,
        actorName: null,
        comment: input.comment,
        failureCode: input.failureCode ?? null,
        at: new Date('2026-08-17T00:00:00.000Z'),
      };
    },
    async createSnapshot() { throw new Error('not used by coordinator fixture'); },
    async pointSubmissionAtSnapshot() { throw new Error('not used by coordinator fixture'); },
    async insertFacts() { throw new Error('not used by coordinator fixture'); },
    async internObjectiveTuples() { throw new Error('not used by coordinator fixture'); },
    async projectObjectiveRegister() { throw new Error('not used by coordinator fixture'); },
    async insertApproval() { throw new Error('not used by coordinator fixture'); },
    async insertApprovalAudit() { throw new Error('not used by coordinator fixture'); },
    async patchDraftCells() { throw new Error('not used by coordinator fixture'); },
    async refreshConsolidationInputs() { throw new Error('not used by coordinator fixture'); },
    async getConsolidationReadiness() { return null; },
  };
  return {
    repository: {
      async getSubmissionSummary() {
        return { state: summaryStates.shift() ?? currentState };
      },
      withTransaction<T>(callback: (value: SubmissionTransactionRepository) => Promise<T>) {
        return callback(transaction);
      },
    },
    state: () => currentState,
    setState: (state) => { currentState = state; },
    setSummaryStates: (states) => { summaryStates = [...states]; },
    eventLookups: () => eventLookups,
    eventCount: () => events.size,
  };
}

function coordinatorFixture(input: {
  readonly processor: {
    process: (job: SubmissionSubmitJob) => Promise<CommitResult>;
    recover: (job: SubmissionSubmitRecovery, failureCode: never) => Promise<CommitResult>;
  };
  readonly queue?: { enqueue: (job: SubmissionSubmitJob) => Promise<void> };
  readonly limiter?: SubmitRecalculationLimiter;
  readonly timeoutMs?: number;
  readonly draftClaimGate?: Promise<void>;
}) {
  const fixture = fixtureRepository({ draftClaimGate: input.draftClaimGate });
  const coordinator = new SubmissionSubmitCoordinatorService(
    { forTenant: () => fixture.repository } as never,
    {} as WorkbookFileStore,
    () => { throw new Error('HTTP must not own the recalculation.'); },
    input.processor,
    input.queue ?? { enqueue: vi.fn().mockResolvedValue(undefined) },
    input.limiter ?? new SubmitRecalculationLimiter(2),
    input.timeoutMs ?? 100,
    new JsonLogger(),
  );
  return { coordinator, fixture };
}

const request = {
  submissionId: IDS.submission,
  idempotencyKey: IDS.token,
};
const context = {
  tenantId: IDS.tenant,
  actor,
  roleCode: 'UNIT_APPROVER',
} as const;

describe('D28 submit fallbacks', () => {
  it('routes synchronous HTTP recalculation through the shared processor boundary', async () => {
    const processor = {
      process: vi.fn().mockResolvedValue(finalResult()),
      recover: vi.fn().mockResolvedValue(finalResult()),
    };
    const { coordinator } = coordinatorFixture({ processor });

    const result = await coordinator.submit(request, context);

    expect(processor.process).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: IDS.tenant,
      submissionId: IDS.submission,
      idempotencyKey: IDS.token,
    }));
    expect(result).toEqual(finalResult());
  });

  it('load-sheds above the configured ceiling with a successful PROCESSING result', async () => {
    const processor = {
      process: vi.fn().mockResolvedValue(finalResult()),
      recover: vi.fn().mockResolvedValue(finalResult()),
    };
    const queue = { enqueue: vi.fn().mockResolvedValue(undefined) };
    const limiter = new SubmitRecalculationLimiter(1);
    const held = limiter.tryAcquire();
    const { coordinator, fixture } = coordinatorFixture({ processor, queue, limiter });

    const result = await coordinator.submit(request, context);

    expect(queue.enqueue).toHaveBeenCalledWith(expect.objectContaining({ submissionId: IDS.submission }));
    expect(processor.process).not.toHaveBeenCalled();
    expect(result.event).toMatchObject({ fromState: 'DRAFT', toState: 'PROCESSING' });
    expect(fixture.state()).toBe('PROCESSING');
    held?.();
  });

  it('returns PROCESSING after the hard timeout while the shared work continues', async () => {
    let resolve!: (result: CommitResult) => void;
    const processor = {
      process: vi.fn().mockReturnValue(new Promise<CommitResult>((complete) => { resolve = complete; })),
      recover: vi.fn().mockResolvedValue(finalResult()),
    };
    const { coordinator, fixture } = coordinatorFixture({ processor, timeoutMs: 10 });

    const result = await coordinator.submit(request, context);

    expect(result.event).toMatchObject({ fromState: 'DRAFT', toState: 'PROCESSING' });
    expect(fixture.state()).toBe('PROCESSING');
    resolve(finalResult());
    await new Promise((complete) => setImmediate(complete));
  });

  it('hands a late self-replay to the queue after the timed-out claim commits', async () => {
    let releaseClaim!: () => void;
    const claimGate = new Promise<void>((resolve) => { releaseClaim = resolve; });
    let resolveProcessing!: (result: CommitResult) => void;
    const processor = {
      process: vi.fn().mockReturnValue(new Promise<CommitResult>((resolve) => { resolveProcessing = resolve; })),
      recover: vi.fn().mockResolvedValue(finalResult()),
    };
    const queue = { enqueue: vi.fn().mockResolvedValue(undefined) };
    const { coordinator, fixture } = coordinatorFixture({
      processor,
      queue,
      timeoutMs: 10,
      draftClaimGate: claimGate,
    });
    setTimeout(releaseClaim, 150);

    const result = await coordinator.submit(request, context);

    expect(fixture.eventLookups()).toBeGreaterThanOrEqual(2);
    expect(result.event).toMatchObject({ eventId: IDS.token, toState: 'PROCESSING' });
    expect(fixture.state()).toBe('PROCESSING');
    expect(queue.enqueue).toHaveBeenCalledTimes(1);
    resolveProcessing(finalResult());
  });

  it('replays a failed timed-out handoff through site 3 with the original claim event', async () => {
    let resolveProcessing!: (result: CommitResult) => void;
    let successfulHandoffs = 0;
    const processor = {
      process: vi.fn().mockReturnValue(new Promise<CommitResult>((resolve) => { resolveProcessing = resolve; })),
      recover: vi.fn().mockResolvedValue(finalResult()),
    };
    const queue = {
      enqueue: vi.fn()
        .mockRejectedValueOnce(new Error('queue unavailable'))
        .mockImplementation(async () => { successfulHandoffs += 1; }),
    };
    const { coordinator, fixture } = coordinatorFixture({ processor, queue, timeoutMs: 10 });

    await expect(coordinator.submit(request, context)).rejects.toThrow('queue unavailable');
    expect(fixture.state()).toBe('PROCESSING');

    const retry = await coordinator.submit(request, context);

    expect(queue.enqueue).toHaveBeenCalledTimes(2);
    expect(successfulHandoffs).toBe(1);
    expect(retry.event).toMatchObject({ eventId: IDS.token, fromState: 'DRAFT', toState: 'PROCESSING' });
    resolveProcessing(finalResult());
  });

  it('replays a failed load-shed handoff through site 2 with the original claim event', async () => {
    let successfulHandoffs = 0;
    const processor = {
      process: vi.fn(),
      recover: vi.fn().mockResolvedValue(finalResult()),
    };
    const queue = {
      enqueue: vi.fn()
        .mockRejectedValueOnce(new Error('queue unavailable'))
        .mockImplementation(async () => { successfulHandoffs += 1; }),
    };
    const limiter = new SubmitRecalculationLimiter(1);
    const held = limiter.tryAcquire();
    const { coordinator, fixture } = coordinatorFixture({ processor, queue, limiter });

    await expect(coordinator.submit(request, context)).rejects.toThrow('queue unavailable');
    fixture.setSummaryStates(['DRAFT']);

    const retry = await coordinator.submit(request, context);

    expect(queue.enqueue).toHaveBeenCalledTimes(2);
    expect(successfulHandoffs).toBe(1);
    expect(retry.event).toMatchObject({ eventId: IDS.token, fromState: 'DRAFT', toState: 'PROCESSING' });
    held?.();
  });

  it('treats a duplicate queue send for one token as one job owner', async () => {
    const send = vi.fn()
      .mockResolvedValueOnce(IDS.token)
      .mockResolvedValueOnce(null);
    const getJobById = vi.fn().mockResolvedValue({ id: IDS.token, state: 'active' });
    const logger = new JsonLogger();
    const log = vi.spyOn(logger, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const queue = new SubmissionSubmitQueueService(
      'postgres://unused',
      { process: vi.fn(), recover: vi.fn() } as never,
      {} as never,
      new SubmitRecalculationLimiter(1),
      logger,
      { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      10,
    );
    (queue as unknown as {
      boss: { send: typeof send; getJobById: typeof getJobById };
      startPromise: Promise<void>;
    }).boss = { send, getJobById };
    (queue as unknown as { startPromise: Promise<void> }).startPromise = Promise.resolve();
    const job: SubmissionSubmitJob = {
      tenantId: IDS.tenant,
      submissionId: IDS.submission,
      actor,
      comment: null,
      idempotencyKey: IDS.token,
    };

    await queue.enqueue(job);
    await queue.enqueue(job);

    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenNthCalledWith(1, 'tide-submit-recalc', job, {
      retryLimit: 2,
      id: IDS.token,
    });
    expect(send).toHaveBeenNthCalledWith(2, 'tide-submit-recalc', job, {
      retryLimit: 2,
      id: IDS.token,
    });
    expect(getJobById).toHaveBeenCalledWith('tide-submit-recalc', IDS.token);
    expect(log).toHaveBeenCalledWith(expect.objectContaining({
      event: 'submit_enqueue_replayed',
      jobId: IDS.token,
      jobState: 'active',
    }), 'SubmitQueue');
    expect(error).not.toHaveBeenCalled();
  });

  it('does not report a failed duplicate queue send as a handoff', async () => {
    const send = vi.fn().mockResolvedValue(null);
    const getJobById = vi.fn().mockResolvedValue({ id: IDS.token, state: 'failed' });
    const logger = new JsonLogger();
    const log = vi.spyOn(logger, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const queue = new SubmissionSubmitQueueService(
      'postgres://unused',
      { process: vi.fn(), recover: vi.fn() } as never,
      {} as never,
      new SubmitRecalculationLimiter(1),
      logger,
      { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      10,
    );
    (queue as unknown as {
      boss: { send: typeof send; getJobById: typeof getJobById };
      startPromise: Promise<void>;
    }).boss = { send, getJobById };
    (queue as unknown as { startPromise: Promise<void> }).startPromise = Promise.resolve();

    const job: SubmissionSubmitJob = {
      tenantId: IDS.tenant,
      submissionId: IDS.submission,
      actor,
      comment: null,
      idempotencyKey: IDS.token,
    };

    await queue.enqueue(job);

    expect(getJobById).toHaveBeenCalledWith('tide-submit-recalc', IDS.token);
    expect(error).toHaveBeenCalledWith(expect.objectContaining({
      event: 'submit_enqueue_replay_unowned',
      jobId: IDS.token,
      jobState: 'failed',
    }), 'SubmitQueue');
    expect(log).not.toHaveBeenCalled();
  });

  // The handoff is attempted twice on purpose: the retry replays the claim and
  // site 3 hands the same job over again. What keeps that from becoming a second
  // *job* is the deterministic pg-boss id, and `queue.enqueue` is a mock here so
  // this fixture cannot see it — that guarantee is proved against real pg-boss in
  // `submit.queue.integration.test.ts`. What this fixture owns is the claim: one
  // event, however many times the unit presses the button.
  it('keeps a genuine duplicate submit to one claim event, and re-offers the same job', async () => {
    const processor = {
      process: vi.fn(),
      recover: vi.fn().mockResolvedValue(finalResult()),
    };
    const queue = { enqueue: vi.fn().mockResolvedValue(undefined) };
    const limiter = new SubmitRecalculationLimiter(1);
    const held = limiter.tryAcquire();
    const { coordinator, fixture } = coordinatorFixture({ processor, queue, limiter });

    await coordinator.submit(request, context);
    await coordinator.submit(request, context);

    expect(queue.enqueue).toHaveBeenCalledTimes(2);
    expect(fixture.eventCount()).toBe(1);
    held?.();
  });

  it('returns success when the timed-out inline transaction has already submitted', async () => {
    let releaseClaim!: () => void;
    const claimGate = new Promise<void>((resolve) => { releaseClaim = resolve; });
    let resolveProcessing!: (result: CommitResult) => void;
    const processor = {
      process: vi.fn().mockReturnValue(new Promise<CommitResult>((resolve) => { resolveProcessing = resolve; })),
      recover: vi.fn().mockResolvedValue(finalResult()),
    };
    const queue = { enqueue: vi.fn().mockResolvedValue(undefined) };
    const { coordinator, fixture } = coordinatorFixture({
      processor,
      queue,
      timeoutMs: 10,
      draftClaimGate: claimGate,
    });

    setTimeout(() => {
      fixture.setState('SUBMITTED');
      releaseClaim();
      resolveProcessing(finalResult());
    }, 20);

    const result = await coordinator.submit(request, context);

    expect(result).toMatchObject({ submissionId: IDS.submission, event: null });
    expect(fixture.state()).toBe('SUBMITTED');
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('does not enqueue a site 3 replay when the submission has already submitted', async () => {
    let resolveProcessing!: (result: CommitResult) => void;
    const processor = {
      process: vi.fn().mockReturnValue(new Promise<CommitResult>((resolve) => { resolveProcessing = resolve; })),
      recover: vi.fn().mockResolvedValue(finalResult()),
    };
    const queue = { enqueue: vi.fn().mockResolvedValue(undefined) };
    const { coordinator, fixture } = coordinatorFixture({ processor, queue, timeoutMs: 10 });

    await coordinator.submit(request, context);
    fixture.setState('SUBMITTED');
    fixture.setSummaryStates(['PROCESSING', 'SUBMITTED']);

    const result = await coordinator.submit(request, context);

    expect(queue.enqueue).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ submissionId: IDS.submission, event: null });
    resolveProcessing(finalResult());
  });

  it('does not enqueue a load-shed replay when the submission has already submitted', async () => {
    const processor = {
      process: vi.fn(),
      recover: vi.fn().mockResolvedValue(finalResult()),
    };
    const queue = { enqueue: vi.fn().mockResolvedValue(undefined) };
    const limiter = new SubmitRecalculationLimiter(1);
    const held = limiter.tryAcquire();
    const { coordinator, fixture } = coordinatorFixture({ processor, queue, limiter });

    await coordinator.submit(request, context);
    fixture.setState('SUBMITTED');
    fixture.setSummaryStates(['DRAFT', 'SUBMITTED']);

    const result = await coordinator.submit(request, context);

    expect(queue.enqueue).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ submissionId: IDS.submission, event: null });
    held?.();
  });

  it('bounds the post-timeout claim wait instead of waiting on a row lock forever', async () => {
    let releaseClaim!: () => void;
    const claimGate = new Promise<void>((resolve) => { releaseClaim = resolve; });
    let resolveProcessing!: (result: CommitResult) => void;
    const processor = {
      process: vi.fn().mockReturnValue(new Promise<CommitResult>((resolve) => { resolveProcessing = resolve; })),
      recover: vi.fn().mockResolvedValue(finalResult()),
    };
    const { coordinator } = coordinatorFixture({ processor, timeoutMs: 10, draftClaimGate: claimGate });
    const started = Date.now();

    await expect(coordinator.submit(request, context)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(Date.now() - started).toBeLessThan(2_500);
    releaseClaim();
    resolveProcessing(finalResult());
  });

  it('has the pg-boss handler call the same processor boundary', async () => {
    const processor = {
      process: vi.fn().mockResolvedValue(finalResult()),
      recover: vi.fn().mockResolvedValue(finalResult()),
    };
    const queue = new SubmissionSubmitQueueService(
      'postgres://unused',
      processor,
      {} as never,
      new SubmitRecalculationLimiter(1),
      new JsonLogger(),
      { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      10,
    );

    await (queue as unknown as {
      process(jobs: Array<{ readonly data: SubmissionSubmitJob }>): Promise<void>;
    }).process([{ data: {
      tenantId: IDS.tenant,
      submissionId: IDS.submission,
      actor,
      comment: null,
      idempotencyKey: IDS.token,
    } }]);

    expect(processor.process).toHaveBeenCalledTimes(1);
  });

  it('returns a deterministic queued failure to DRAFT and records its code', async () => {
    const fixture = fixtureRepository();
    const commit = new SubmissionCommitService(
      fixture.repository,
      {} as WorkbookFileStore,
      () => { throw new Error('recovery does not recalculate'); },
    );

    await expect(commit.claimProcessing(
      IDS.submission,
      actor,
      undefined,
      IDS.token,
    )).resolves.toMatchObject({ kind: 'CLAIMED' });
    expect(fixture.state()).toBe('PROCESSING');

    const recovered = await commit.recoverProcessingFailure(
      IDS.submission,
      actor,
      'MIN_CASH_COMMENT_REQUIRED',
    );

    expect(fixture.state()).toBe('DRAFT');
    expect(recovered.event).toMatchObject({
      fromState: 'PROCESSING',
      toState: 'DRAFT',
      actor: actor.userId,
      failureCode: 'MIN_CASH_COMMENT_REQUIRED',
    });
  });

  it('returns deterministic processor failures to draft instead of retrying them', async () => {
    const failure = new SubmissionCommitError(
      'MIN_CASH_COMMENT_REQUIRED',
      'missing comment',
    );
    const processor = {
      process: vi.fn().mockRejectedValue(failure),
      recover: vi.fn().mockResolvedValue(finalResult()),
    };
    const queue = new SubmissionSubmitQueueService(
      'postgres://unused',
      processor,
      {} as never,
      new SubmitRecalculationLimiter(1),
      new JsonLogger(),
      { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      10,
    );
    const job = {
      tenantId: IDS.tenant,
      submissionId: IDS.submission,
      actor,
      comment: null,
      idempotencyKey: IDS.token,
    };

    await (queue as unknown as {
      process(jobs: Array<{ readonly data: SubmissionSubmitJob }>): Promise<void>;
    }).process([{ data: job }]);

    expect(processor.recover).toHaveBeenCalledWith(job, 'MIN_CASH_COMMENT_REQUIRED');
  });
});
