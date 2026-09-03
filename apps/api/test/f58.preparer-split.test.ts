import { describe, expect, it } from 'vitest';
import type { SubmissionState } from '@tide/shared';

import { RequestContextProvider } from '../src/http/request-context';
import { SubmissionApplicationService } from '../src/submission/application.service';
import {
  isActorAuthorisedForTransition,
  legalTransitionsForActor,
} from '../src/submission/action-authorization';
import type {
  SubmissionCommitService,
  SubmissionTransitionAuthorization,
} from '../src/submission/commit.service';
import type {
  SubmissionActor,
  SubmissionRecord,
  SubmissionRepository,
  SubmissionRepositoryFactory,
  SubmissionTransactionRepository,
} from '../src/submission/types';

const UNIT_A = '00000000-0000-4000-8000-000000000102';
const PARENT = '00000000-0000-4000-8000-000000000101';
const SUBMISSION_ID = '00000000-0000-4000-8000-00000000f580';

const unitPreparer = {
  actor: { userId: 'f58-unit-a-preparer', entityId: UNIT_A },
  roleCode: 'UNIT_PREPARER',
} as const;
const unitApprover = {
  actor: { userId: 'f58-unit-a-approver', entityId: UNIT_A },
  roleCode: 'UNIT_APPROVER',
} as const;
const parentApprover = {
  actor: { userId: 'f58-parent-approver', entityId: PARENT },
  roleCode: 'PARENT_APPROVER',
} as const;

type TransitionAuthorizationIsRequired = Parameters<SubmissionCommitService['transition']> extends [
  string,
  SubmissionActor,
  SubmissionState,
  SubmissionTransitionAuthorization,
  ...(string | undefined)[],
] ? true : false;

// Compile-time witness: the optional authorization parameter previously made
// a caller omission legal and let the implementation skip its only guard.
const transitionAuthorizationIsRequired: TransitionAuthorizationIsRequired = true;
void transitionAuthorizationIsRequired;

function submission(overrides: Partial<SubmissionRecord> = {}): SubmissionRecord {
  return {
    submissionId: SUBMISSION_ID,
    tenantId: '00000000-0000-4000-8000-000000000001',
    tvId: '00000000-0000-4000-8000-000000002002',
    entityId: UNIT_A,
    periodId: '00000000-0000-4000-8000-000000000321',
    scenarioId: '00000000-0000-4000-8000-000000000601',
    fiscalYear: 2026,
    state: 'APPROVED',
    kind: 'UNIT',
    versionNo: 1,
    supersedesId: null,
    isCurrent: true,
    dueAt: null,
    submittedAt: new Date('2026-01-30T00:00:00.000Z'),
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    snapshot: {
      snapshotId: '00000000-0000-4000-8000-00000000f581',
      factWatermark: new Date('2026-01-30T00:00:00.000Z'),
      evalContext: { today: '2026-01-30' },
    },
    ...overrides,
  };
}

function actionSubmission(value: Partial<SubmissionRecord> = {}) {
  return submission(value);
}

function applicationFor(
  roleCode: string,
  transactionSubmission: SubmissionRecord,
  operation: () => Promise<never>,
): { application: SubmissionApplicationService; operationReached: () => boolean } {
  let operationCalled = false;
  const transaction = {
    bindingRepository: {},
    getSubmission: async () => transactionSubmission,
    createApprovedSubmissionVersion: async () => {
      operationCalled = true;
      return operation();
    },
    getWorkflowRoute: async () => {
      throw new Error('approval workflow reached before the role gate');
    },
    compareAndSetState: async () => {
      throw new Error('transition state write reached before the role gate');
    },
  } as unknown as SubmissionTransactionRepository;
  const repository = {
    withTransaction: async <T>(callback: (value: SubmissionTransactionRepository) => Promise<T>) => callback(transaction),
    getSubmissionSummary: async () => undefined,
  } as unknown as SubmissionRepository;
  const factory = {
    forTenant: () => repository,
  } as unknown as SubmissionRepositoryFactory;
  const application = new SubmissionApplicationService(
    new RequestContextProvider({
      tideContext: {
        tenantId: '00000000-0000-4000-8000-000000000001',
        actor: { userId: `f58-${roleCode.toLowerCase()}`, entityId: roleCode === 'PARENT_APPROVER' ? PARENT : UNIT_A },
        roleCode,
      },
    }),
    factory,
    {} as ConstructorParameters<typeof SubmissionApplicationService>[2],
    () => { throw new Error('calculation must not run in a rejected fixture'); },
  );
  return { application, operationReached: () => operationCalled };
}

describe('F58 role-aware action authorization', () => {
  it('lets the parent open a current approved unit revision while both unit roles cannot', () => {
    const current = actionSubmission();

    expect(legalTransitionsForActor(unitPreparer, current)).not.toContain('DRAFT');
    expect(legalTransitionsForActor(unitApprover, current)).not.toContain('DRAFT');
    expect(legalTransitionsForActor(parentApprover, current)).toContain('DRAFT');
    expect(isActorAuthorisedForTransition(unitPreparer, current, 'DRAFT')).toBe(false);
    expect(isActorAuthorisedForTransition(unitApprover, current, 'DRAFT')).toBe(false);
    expect(isActorAuthorisedForTransition(parentApprover, current, 'DRAFT')).toBe(true);
  });

  it('keeps a superseded approved unit unavailable for revision even to the parent', () => {
    const superseded = actionSubmission({ isCurrent: false });

    expect(legalTransitionsForActor(parentApprover, superseded)).not.toContain('DRAFT');
    expect(isActorAuthorisedForTransition(parentApprover, superseded, 'DRAFT')).toBe(false);
  });

  it('gives a preparer only draft work and excludes approve and return from the same review', () => {
    const draft = actionSubmission({ state: 'DRAFT' });
    const underReview = actionSubmission({ state: 'UNDER_REVIEW' });

    expect(legalTransitionsForActor(unitPreparer, draft)).toEqual(['PROCESSING', 'CANCELLED']);
    expect(legalTransitionsForActor(unitPreparer, underReview)).not.toContain('APPROVED');
    expect(legalTransitionsForActor(unitPreparer, underReview)).not.toContain('RETURNED');
    expect(isActorAuthorisedForTransition(unitPreparer, underReview, 'APPROVED')).toBe(false);
    expect(isActorAuthorisedForTransition(unitPreparer, underReview, 'RETURNED')).toBe(false);
    expect(legalTransitionsForActor(unitApprover, underReview)).toEqual(['APPROVED', 'RETURNED', 'CANCELLED']);
  });

  it.each(['UNIT_APPROVER', 'UNIT_PREPARER'] as const)(
    'refuses %s at the submission gate before the dedicated revision operation',
    async (roleCode) => {
      const { application, operationReached } = applicationFor(
        roleCode,
        submission(),
        async () => { throw new Error('createApprovedSubmissionVersion was reached'); },
      );

      await expect(application.revise({
        submissionId: SUBMISSION_ID,
        comment: 'F58 unit role must not open a revision.',
      })).rejects.toMatchObject({ code: 'UNAUTHORISED' });
      expect(operationReached()).toBe(false);
    },
  );

  it('refuses the generic approved-to-draft transition for a unit role at the same gate', async () => {
    const { application } = applicationFor('UNIT_APPROVER', submission(), async () => {
      throw new Error('version operation was reached');
    });

    await expect(application.transition({
      submissionId: SUBMISSION_ID,
      target: 'DRAFT',
      comment: 'F58 generic revision must use the dedicated gate.',
    })).rejects.toMatchObject({ code: 'UNAUTHORISED' });
  });

  it('refuses a preparer approval on the same unit submission before the workflow write', async () => {
    const { application } = applicationFor('UNIT_PREPARER', submission({ state: 'UNDER_REVIEW' }), async () => {
      throw new Error('version operation was reached');
    });

    await expect(application.approve({ submissionId: SUBMISSION_ID }))
      .rejects.toMatchObject({ code: 'UNAUTHORISED' });
  });

  it('refuses a preparer return on the same unit submission', async () => {
    const { application } = applicationFor('UNIT_PREPARER', submission({ state: 'UNDER_REVIEW' }), async () => {
      throw new Error('version operation was reached');
    });

    await expect(application.transition({
      submissionId: SUBMISSION_ID,
      target: 'RETURNED',
      comment: 'F58 preparer cannot return.',
    })).rejects.toMatchObject({ code: 'UNAUTHORISED' });
  });

  it('does not grant an action map to an unknown role', () => {
    expect(legalTransitionsForActor({
      actor: { userId: 'f58-unknown', entityId: UNIT_A },
      roleCode: 'UNIT_APROVER',
    }, actionSubmission())).toEqual([]);
  });
});
