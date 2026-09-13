import { describe, expect, it } from 'vitest';
import type { ICalcEngine } from '@tide/calc-engine';
import type { WorkbookFileStore } from '../src/binding/types';
import { SubmissionCommitService } from '../src/submission/commit.service';
import type {
  SubmissionRecord,
  SubmissionRepository,
  SubmissionTransactionRepository,
} from '../src/submission/types';

const actor = {
  userId: 'transition-actor',
  entityId: '00000000-0000-4000-8000-000000000102',
};

function repository(initialState: SubmissionRecord['state']): {
  readonly repository: SubmissionRepository;
  readonly state: () => SubmissionRecord['state'];
} {
  let currentState = initialState;
  let eventSequence = 0;
  const submission: SubmissionRecord = {
    submissionId: '00000000-0000-4000-8000-00000000c901',
    tenantId: '00000000-0000-4000-8000-000000000001',
    tvId: '00000000-0000-4000-8000-000000000802',
    entityId: actor.entityId,
    periodId: '00000000-0000-4000-8000-000000000321',
    scenarioId: '00000000-0000-4000-8000-000000000601',
    fiscalYear: 2026,
    state: initialState,
    kind: 'UNIT',
    versionNo: 1,
    supersedesId: null,
    isCurrent: true,
    dueAt: null,
    submittedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    snapshot: null,
  };

  const transaction: SubmissionTransactionRepository = {
    bindingRepository: {} as SubmissionTransactionRepository['bindingRepository'],
    async createApprovedSubmissionVersion() { throw new Error('not used by state-only transition tests'); },
    async getSubmission() {
      return { ...submission, state: currentState };
    },
    async getSubmissionEventById() { throw new Error('not used by state-only transition tests'); },
    async getWorkflowRoute() { throw new Error('not used by state-only transition tests'); },
    async compareAndSetState(input) {
      if (currentState !== input.from) return false;
      currentState = input.to;
      return true;
    },
    async insertSubmissionEvent(input) {
      eventSequence += 1;
      return {
        eventId: `00000000-0000-4000-8000-00000000c90${eventSequence}`,
        submissionId: input.submissionId,
        fromState: input.from,
        toState: input.to,
        actor: input.actor,
        actorName: null,
        comment: input.comment,
        failureCode: null,
        at: new Date('2026-01-01T00:00:00.000Z'),
      };
    },
    async insertIdempotentSubmissionEvent() { throw new Error('not used by state-only transition tests'); },
    async createSnapshot() { throw new Error('not used by state-only transition tests'); },
    async pointSubmissionAtSnapshot() { throw new Error('not used by state-only transition tests'); },
    async insertFacts() { throw new Error('not used by state-only transition tests'); },
    async internObjectiveTuples() { throw new Error('not used by state-only transition tests'); },
    async projectObjectiveRegister() { throw new Error('not used by state-only transition tests'); },
    async insertApproval() { throw new Error('not used by state-only transition tests'); },
    async insertApprovalAudit() { throw new Error('not used by state-only transition tests'); },
    async patchDraftCells() { throw new Error('not used by state-only transition tests'); },
    async refreshConsolidationInputs() { throw new Error('not used by state-only transition tests'); },
    async getConsolidationReadiness() { return null; },
  };

  return {
    repository: {
      withTransaction<T>(callback: (value: SubmissionTransactionRepository) => Promise<T>) {
        return callback(transaction);
      },
    },
    state: () => currentState,
  };
}

function service(repositoryForTest: SubmissionRepository): SubmissionCommitService {
  return new SubmissionCommitService(
    repositoryForTest,
    {} as WorkbookFileStore,
    () => ({} as ICalcEngine),
  );
}

describe('state-only submission transitions', () => {
  it.each(['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED'] as const)(
    'cancels a %s submission through the same map-driven path',
    async (state) => {
      const fixture = repository(state);
      const event = await service(fixture.repository).transition(
        '00000000-0000-4000-8000-00000000c901',
        actor,
        'CANCELLED',
        { roleCode: 'UNIT_APPROVER' },
      );

      expect(event).toMatchObject({ fromState: state, toState: 'CANCELLED', comment: null });
      expect(fixture.state()).toBe('CANCELLED');
    },
  );

  it('requires a return comment and records it as the transition event comment', async () => {
    const fixture = repository('UNDER_REVIEW');
    await expect(service(fixture.repository).transition(
      '00000000-0000-4000-8000-00000000c901',
      actor,
      'RETURNED',
      { roleCode: 'UNIT_APPROVER' },
    )).rejects.toMatchObject({ code: 'COMMENT_REQUIRED' });
    expect(fixture.state()).toBe('UNDER_REVIEW');

    await expect(service(fixture.repository).transition(
      '00000000-0000-4000-8000-00000000c901',
      actor,
      'RETURNED',
      { roleCode: 'UNIT_APPROVER' },
      'Please explain the changed coefficient.',
    )).resolves.toMatchObject({
      fromState: 'UNDER_REVIEW',
      toState: 'RETURNED',
      comment: 'Please explain the changed coefficient.',
    });
  });

  it('does not turn state-only transitions into submit, approve, or new-version paths', async () => {
    const returned = repository('RETURNED');
    await expect(service(returned.repository).transition(
      '00000000-0000-4000-8000-00000000c901',
      actor,
      'SUBMITTED',
      { roleCode: 'UNIT_APPROVER' },
    )).rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' });

    const review = repository('UNDER_REVIEW');
    await expect(service(review.repository).transition(
      '00000000-0000-4000-8000-00000000c901',
      actor,
      'APPROVED',
      { roleCode: 'UNIT_APPROVER' },
    )).rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' });

    const approved = repository('APPROVED');
    await expect(service(approved.repository).transition(
      '00000000-0000-4000-8000-00000000c901',
      actor,
      'DRAFT',
      { roleCode: 'UNIT_APPROVER' },
    )).rejects.toMatchObject({ code: 'UNAUTHORISED' });

    const processing = repository('PROCESSING');
    await expect(service(processing.repository).transition(
      '00000000-0000-4000-8000-00000000c901',
      actor,
      'DRAFT',
      { roleCode: 'UNIT_APPROVER' },
    )).rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' });
  });

  it('tells an owner a move is illegal, not that it is unauthorised', async () => {
    // APPROVED -> CANCELLED is absent from the map entirely, so the refusal
    // must come from the state machine and not from the role gate. D68 made
    // UNAUTHORISED a truthful answer for a move that exists but the actor's
    // role does not grant; it is still the wrong answer for a move nobody can
    // make. Deleted during F58 and restored with the rule it guards.
    const approved = repository('APPROVED');
    await expect(service(approved.repository).transition(
      '00000000-0000-4000-8000-00000000c901',
      actor,
      'CANCELLED',
      { roleCode: 'UNIT_APPROVER' },
    )).rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' });
  });

});
