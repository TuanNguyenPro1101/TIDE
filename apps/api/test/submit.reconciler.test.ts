import { describe, expect, it, vi } from 'vitest';

import { JsonLogger } from '../src/json.logger';
import { SubmissionCommitService, type CommitResult } from '../src/submission/commit.service';
import {
  SUBMIT_PROCESSING_HANDOFF_GRACE_MS,
  SubmissionSubmitQueueService,
} from '../src/submission/submit-queue.service';
import { SubmitRecalculationLimiter } from '../src/submission/submit-processing.service';
import type {
  SubmissionRecord,
  SubmissionEventIdentity,
  SubmissionSubmitRecovery,
  SubmissionSubmitJob,
  SubmissionTransactionRepository,
} from '../src/submission/types';
import type { TenantSubmissionRepository } from '../src/submission/types';
import type { WorkbookFileStore } from '../src/binding/types';

const IDS = {
  tenant: '00000000-0000-4000-8000-00000000e101',
  stranded: '00000000-0000-4000-8000-00000000e102',
  inFlight: '00000000-0000-4000-8000-00000000e103',
  handoff: '00000000-0000-4000-8000-00000000e10a',
  strandedEntity: '00000000-0000-4000-8000-00000000e104',
  inFlightEntity: '00000000-0000-4000-8000-00000000e105',
  handoffEntity: '00000000-0000-4000-8000-00000000e10b',
  templateVersion: '00000000-0000-4000-8000-00000000e106',
  period: '00000000-0000-4000-8000-00000000e107',
  scenario: '00000000-0000-4000-8000-00000000e108',
  retryToken: '00000000-0000-4000-8000-00000000e109',
  strandedToken: '00000000-0000-4000-8000-00000000e10c',
} as const;

const strandedActor = { userId: 'stranded-submit-user', entityId: IDS.strandedEntity } as const;
const inFlightActor = { userId: 'in-flight-submit-user', entityId: IDS.inFlightEntity } as const;
const handoffActor = { userId: 'handoff-submit-user', entityId: IDS.handoffEntity } as const;
const EXPECTED_HANDOFF_GRACE_MS = 120_000;

function processingSubmission(
  submissionId: string,
  entityId: string,
): SubmissionRecord {
  return {
    submissionId,
    tenantId: IDS.tenant,
    tvId: IDS.templateVersion,
    entityId,
    periodId: IDS.period,
    scenarioId: IDS.scenario,
    fiscalYear: 2026,
    state: 'PROCESSING',
    kind: 'UNIT',
    versionNo: 1,
    supersedesId: null,
    isCurrent: true,
    dueAt: null,
    submittedAt: null,
    createdAt: new Date('2026-08-18T00:00:00.000Z'),
    snapshot: null,
  };
}

function reconcilerFixture() {
  const state = new Map<string, SubmissionRecord['state']>([
    [IDS.stranded, 'PROCESSING'],
    [IDS.inFlight, 'PROCESSING'],
    [IDS.handoff, 'PROCESSING'],
  ]);
  const events = new Map<string, SubmissionEventIdentity>();
  const records = new Map<string, SubmissionRecord>([
    [IDS.stranded, processingSubmission(IDS.stranded, IDS.strandedEntity)],
    [IDS.inFlight, processingSubmission(IDS.inFlight, IDS.inFlightEntity)],
    [IDS.handoff, processingSubmission(IDS.handoff, IDS.handoffEntity)],
  ]);
  const processingActors = new Map<string, { readonly userId: string; readonly entityId: string }>([
    [IDS.stranded, strandedActor],
    [IDS.inFlight, inFlightActor],
    [IDS.handoff, handoffActor],
  ]);
  const now = Date.now();
  const processingAt = new Map<string, Date>([
    // Keep these ages fixed around the promised boundary. Deriving both from
    // the exported constant would let a drastically shortened grace move the
    // fixture with it and leave the wrong rule green.
    [IDS.stranded, new Date(now - EXPECTED_HANDOFF_GRACE_MS - 1_000)],
    [IDS.inFlight, new Date(now - EXPECTED_HANDOFF_GRACE_MS - 1_000)],
    // This row models the observed race: PROCESSING is committed, but the
    // separate pg-boss INSERT has not become visible yet. It is just inside
    // the two-scan grace boundary.
    [IDS.handoff, new Date(now - EXPECTED_HANDOFF_GRACE_MS + 1_000)],
  ]);

  const transaction: SubmissionTransactionRepository = {
    bindingRepository: {} as SubmissionTransactionRepository['bindingRepository'],
    async createApprovedSubmissionVersion() { throw new Error('not used by the reconciler fixture'); },
    async getSubmission(submissionId) {
      const record = records.get(submissionId);
      return record ? { ...record, state: state.get(submissionId)! } : undefined;
    },
    async getSubmissionEventById(eventId) { return events.get(eventId); },
    async getWorkflowRoute() { throw new Error('not used by the reconciler fixture'); },
    async compareAndSetState(input) {
      if (state.get(input.submissionId) !== input.from) return false;
      state.set(input.submissionId, input.to);
      return true;
    },
    async insertSubmissionEvent(input) {
      state.set(input.submissionId, input.to);
      return {
        eventId: `${input.submissionId}-recovery`,
        submissionId: input.submissionId,
        fromState: input.from,
        toState: input.to,
        actor: input.actor,
        actorName: null,
        comment: input.comment,
        failureCode: input.failureCode ?? null,
        at: new Date('2026-08-18T00:01:00.000Z'),
      };
    },
    async insertIdempotentSubmissionEvent(input) {
      if (events.has(input.eventId)) return undefined;
      state.set(input.submissionId, input.to);
      const event = {
        eventId: input.eventId,
        submissionId: input.submissionId,
        fromState: input.from,
        toState: input.to,
        actor: input.actor,
        actorName: null,
        comment: input.comment,
        failureCode: input.failureCode ?? null,
        at: new Date('2026-08-18T00:02:00.000Z'),
      } as const;
      events.set(input.eventId, { tenantId: IDS.tenant, event });
      return event;
    },
    async createSnapshot() { throw new Error('not used by the reconciler fixture'); },
    async pointSubmissionAtSnapshot() { throw new Error('not used by the reconciler fixture'); },
    async insertFacts() { throw new Error('not used by the reconciler fixture'); },
    async internObjectiveTuples() { throw new Error('not used by the reconciler fixture'); },
    async projectObjectiveRegister() { throw new Error('not used by the reconciler fixture'); },
    async insertApproval() { throw new Error('not used by the reconciler fixture'); },
    async insertApprovalAudit() { throw new Error('not used by the reconciler fixture'); },
    async patchDraftCells() { throw new Error('not used by the reconciler fixture'); },
    async refreshConsolidationInputs() { throw new Error('not used by the reconciler fixture'); },
    async getConsolidationReadiness() { return null; },
  };

  const repository = {
    withTransaction<T>(callback: (value: SubmissionTransactionRepository) => Promise<T>) {
      return callback(transaction);
    },
    async findPendingProcessing() {
      return [...records.keys()].map((submissionId) => ({
        submissionId,
        actor: processingActors.get(submissionId) ?? null,
        processingAt: processingAt.get(submissionId) ?? null,
      }));
    },
  } as unknown as TenantSubmissionRepository;
  const commit = new SubmissionCommitService(
    repository,
    {} as WorkbookFileStore,
    () => { throw new Error('the reconciler must not recalculate'); },
  );
  const processor = {
    process: vi.fn(async (_job: SubmissionSubmitJob): Promise<CommitResult> => {
      throw Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' });
    }),
    recover: vi.fn((job: SubmissionSubmitRecovery, code: 'WORKER_LOST') => (
      commit.recoverProcessingFailure(job.submissionId, job.actor, code)
    )),
  };
  const repositoryFactory = {
    listTenantIds: vi.fn(async () => [IDS.tenant]),
    forTenant: vi.fn(() => repository),
  };
  const queue = new SubmissionSubmitQueueService(
    'postgres://unused',
    processor,
    repositoryFactory,
    new SubmitRecalculationLimiter(1),
    new JsonLogger(),
    { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
    10,
  );
  const boss = {
    findJobs: vi.fn(async () => [{
      state: 'active',
      data: {
        tenantId: IDS.tenant,
        submissionId: IDS.inFlight,
        actor: inFlightActor,
        comment: null,
        idempotencyKey: IDS.retryToken,
      },
    }, {
      // The stranded submission does have a job — it is just finished with.
      // Without this row the liveness predicate is only ever asked about an
      // `active` job, so a version of it that counted a terminal state as live
      // would leave this submission in PROCESSING for ever and no fixture would
      // notice. That predicate is now shared with `enqueue` (P2), so one wrong
      // edit has two blast radii and both need a guard.
      state: 'failed',
      data: {
        tenantId: IDS.tenant,
        submissionId: IDS.stranded,
        actor: strandedActor,
        comment: null,
        idempotencyKey: IDS.strandedToken,
      },
    }]),
  };

  return {
    queue,
    boss,
    processor,
    state,
    commit,
  };
}

describe('submit worker-loss reconciliation', () => {
  it('recovers an abandoned 57014 submit, leaves an in-flight job alone, and permits resubmit', async () => {
    expect(SUBMIT_PROCESSING_HANDOFF_GRACE_MS).toBe(EXPECTED_HANDOFF_GRACE_MS);
    const fixture = reconcilerFixture();
    const abandonedJob: SubmissionSubmitJob = {
      tenantId: IDS.tenant,
      submissionId: IDS.stranded,
      actor: strandedActor,
      comment: null,
      idempotencyKey: IDS.retryToken,
    };

    await expect((fixture.queue as unknown as {
      process(jobs: Array<{ readonly data: SubmissionSubmitJob }>): Promise<void>;
    }).process([{ data: abandonedJob }])).rejects.toMatchObject({ code: '57014' });
    expect(fixture.processor.recover).not.toHaveBeenCalled();

    await (fixture.queue as unknown as {
      reconcilePendingSubmissions(boss: unknown): Promise<void>;
    }).reconcilePendingSubmissions(fixture.boss);

    expect(fixture.processor.recover).toHaveBeenCalledTimes(1);
    expect(fixture.processor.recover).toHaveBeenCalledWith(
      { tenantId: IDS.tenant, submissionId: IDS.stranded, actor: strandedActor },
      'WORKER_LOST',
    );
    expect(fixture.state.get(IDS.stranded)).toBe('DRAFT');
    expect(fixture.state.get(IDS.inFlight)).toBe('PROCESSING');
    expect(fixture.state.get(IDS.handoff)).toBe('PROCESSING');
    expect(fixture.processor.recover).not.toHaveBeenCalledWith(
      { tenantId: IDS.tenant, submissionId: IDS.handoff, actor: handoffActor },
      'WORKER_LOST',
    );

    const resubmit = await fixture.commit.claimProcessing(
      IDS.stranded,
      strandedActor,
      undefined,
      IDS.retryToken,
    );
    expect(resubmit.kind).toBe('CLAIMED');
    expect(fixture.state.get(IDS.stranded)).toBe('PROCESSING');
  });
});
