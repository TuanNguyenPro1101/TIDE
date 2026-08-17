import { describe, expect, it, vi } from 'vitest';
import type { ICalcEngine } from '@tide/calc-engine';

import { JsonLogger } from '../src/json.logger';
import { SubmissionCommitService, type CommitResult } from '../src/submission/commit.service';
import { SubmissionSubmitCoordinatorService } from '../src/submission/submit-coordinator.service';
import { SubmitRecalculationLimiter } from '../src/submission/submit-processing.service';
import { SubmissionSubmitQueueService } from '../src/submission/submit-queue.service';
import type {
  SubmissionRecord,
  SubmissionEventIdentity,
  SubmissionRepository,
  SubmissionSubmitJob,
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
      comment: null,
      at: new Date('2026-08-17T00:00:00.000Z'),
    },
  };
}

function fixtureRepository(): {
  readonly repository: SubmissionRepository & {
    getSubmissionSummary(): Promise<{ readonly state: SubmissionRecord['state'] }>;
  };
  readonly state: () => SubmissionRecord['state'];
} {
  let currentState: SubmissionRecord['state'] = 'DRAFT';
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
    async getSubmission() { return { ...submission, state: currentState }; },
    async getSubmissionEventById(eventId) { return events.get(eventId); },
    async getWorkflowRoute() { throw new Error('not used by submit fallback fixture'); },
    async compareAndSetState(input) {
      if (currentState !== input.from) return false;
      currentState = input.to;
      return true;
    },
    async insertIdempotentSubmissionEvent(input) {
      if (events.has(input.eventId)) return undefined;
      const event = {
        eventId: input.eventId,
        submissionId: input.submissionId,
        fromState: input.from,
        toState: input.to,
        actor: input.actor,
        comment: input.comment,
        at: new Date('2026-08-17T00:00:00.000Z'),
      } as const;
      events.set(input.eventId, { tenantId: IDS.tenant, event });
      return event;
    },
    async insertSubmissionEvent(input) {
      return {
        eventId: IDS.finalEvent,
        submissionId: input.submissionId,
        fromState: input.from,
        toState: input.to,
        actor: input.actor,
        comment: input.comment,
        at: new Date('2026-08-17T00:00:00.000Z'),
      };
    },
    async createSnapshot() { throw new Error('not used by coordinator fixture'); },
    async pointSubmissionAtSnapshot() { throw new Error('not used by coordinator fixture'); },
    async insertFacts() { throw new Error('not used by coordinator fixture'); },
    async insertApproval() { throw new Error('not used by coordinator fixture'); },
    async insertApprovalAudit() { throw new Error('not used by coordinator fixture'); },
    async patchDraftCells() { throw new Error('not used by coordinator fixture'); },
    async refreshConsolidationInputs() { throw new Error('not used by coordinator fixture'); },
  };
  return {
    repository: {
      async getSubmissionSummary() {
        return { state: currentState };
      },
      withTransaction<T>(callback: (value: SubmissionTransactionRepository) => Promise<T>) {
        return callback(transaction);
      },
    },
    state: () => currentState,
  };
}

function coordinatorFixture(input: {
  readonly processor: { process: (job: SubmissionSubmitJob) => Promise<CommitResult> };
  readonly queue?: { enqueue: (job: SubmissionSubmitJob) => Promise<void> };
  readonly limiter?: SubmitRecalculationLimiter;
  readonly timeoutMs?: number;
}) {
  const fixture = fixtureRepository();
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
    const processor = { process: vi.fn().mockResolvedValue(finalResult()) };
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
    const processor = { process: vi.fn().mockResolvedValue(finalResult()) };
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
    };
    const { coordinator, fixture } = coordinatorFixture({ processor, timeoutMs: 10 });

    const result = await coordinator.submit(request, context);

    expect(result.event).toMatchObject({ fromState: 'DRAFT', toState: 'PROCESSING' });
    expect(fixture.state()).toBe('PROCESSING');
    resolve(finalResult());
    await new Promise((complete) => setImmediate(complete));
  });

  it('has the pg-boss handler call the same processor boundary', async () => {
    const processor = { process: vi.fn().mockResolvedValue(finalResult()) };
    const queue = new SubmissionSubmitQueueService(
      'postgres://unused',
      processor,
      new SubmitRecalculationLimiter(1),
      new JsonLogger(),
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
});
