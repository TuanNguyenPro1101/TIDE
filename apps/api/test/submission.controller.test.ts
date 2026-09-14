import { describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';

import { SubmissionController } from '../src/submission/submission.controller';
import type { SubmissionApplicationService } from '../src/submission/application.service';
import type { RequestContextProvider } from '../src/http/request-context';
import { SubmissionCommitError } from '../src/submission/commit.service';

const submissionId = '00000000-0000-4000-8000-00000000b901';
const bindingId = '00000000-0000-4000-8000-00000000b911';
const indicatorId = '00000000-0000-4000-8000-00000000b912';
const dimTupleId = '00000000-0000-4000-8000-00000000b913';
const summary = {
  submissionId,
  tenantId: '00000000-0000-4000-8000-00000000b902',
  tvId: '00000000-0000-4000-8000-00000000b903',
  templateCode: 'FIXTURE_FORM',
  templateName: 'Biểu mẫu kiểm thử',
  entityId: '00000000-0000-4000-8000-00000000b904',
  entityCode: 'UNIT_FIXTURE',
  entityName: 'Fixture Unit',
  periodId: '00000000-0000-4000-8000-00000000b905',
  periodCode: '2026-01',
  scenarioId: '00000000-0000-4000-8000-00000000b906',
  kind: 'UNIT' as const,
  state: 'DRAFT' as const,
  versionNo: 1,
  supersedesId: null,
  isCurrent: true,
  dueAt: null,
  submittedAt: null,
  createdAt: new Date('2026-01-05T00:00:00.000Z'),
};

function application(): Partial<Record<keyof SubmissionApplicationService, unknown>> {
  return {
    list: vi.fn().mockResolvedValue({ items: [summary], total: 1 }),
    detail: vi.fn().mockResolvedValue({
      detail: {
        summary,
        fiscalYear: 2026,
        snapshot: null,
        latestEvent: null,
        latestApproval: null,
        consolidation: null,
        cells: [],
        overlay: { state: 'DRAFT', cells: [] },
      },
      materialised: {
        editable: [{ sheet: 'S1', row: 0, col: 0 }],
        def: {
          sheets: [{
            name: 'S1',
            cells: [{
              addr: { sheet: 'S1', row: 0, col: 0 },
              value: 10,
              locked: false,
              vocabulary: ['M4_CONTROLLER_ALPHA', 'M4_CONTROLLER_OMEGA'],
            }],
          }],
        },
        bindings: [{
          bindingId,
          tenantId: summary.tenantId,
          tvId: summary.tvId,
          sheetName: 'S1',
          cellRef: 'A1',
          direction: 'READ',
          indicatorId,
          dimTupleId,
          periodOffset: 0,
          periodGrain: 'MONTH',
          entityScope: 'SELF',
          inputMode: 'INPUT_ONLY',
          sourceType: 'INPUT',
          componentKey: 'opening-balance',
          valueType: 'MONEY',
        }],
        indicatorCodeById: new Map([[indicatorId, 'INDICATOR_A']]),
        inputs: new Map([['S1!0:0', 10]]),
        platformData: new Map(),
        adjustments: [],
        issues: [],
      },
    }),
    patch: vi.fn().mockResolvedValue({
      submissionId,
      cells: [{
        sheetName: 'S1',
        cellRef: 'A1',
        rawValue: '10',
        valueType: 'NUMBER',
        updatedBy: 'actor',
        updatedAt: new Date('2026-01-05T00:00:00.000Z'),
      }],
      updatedAt: new Date('2026-01-05T00:00:00.000Z'),
    }),
    submit: vi.fn().mockResolvedValue({
      submission: { ...summary, state: 'SUBMITTED' as const, submittedAt: new Date('2026-01-05T00:00:00.000Z') },
      event: {
        eventId: '00000000-0000-4000-8000-00000000b907',
        submissionId,
        fromState: 'DRAFT' as const,
        toState: 'SUBMITTED' as const,
        actor: 'actor',
        actorName: null,
        comment: null,
        failureCode: null,
        at: new Date('2026-01-05T00:00:00.000Z'),
      },
    }),
    approve: vi.fn().mockResolvedValue({
      submission: { ...summary, state: 'APPROVED' as const },
      event: {
        eventId: '00000000-0000-4000-8000-00000000b908',
        submissionId,
        fromState: 'UNDER_REVIEW' as const,
        toState: 'APPROVED' as const,
        actor: 'actor',
        actorName: null,
        comment: null,
        failureCode: null,
        at: new Date('2026-01-05T00:00:00.000Z'),
      },
    }),
    transition: vi.fn().mockResolvedValue({
      submission: { ...summary, state: 'UNDER_REVIEW' as const },
      event: {
        eventId: '00000000-0000-4000-8000-00000000b909',
        submissionId,
        fromState: 'SUBMITTED' as const,
        toState: 'UNDER_REVIEW' as const,
        actor: 'actor',
        actorName: null,
        comment: null,
        failureCode: null,
        at: new Date('2026-01-05T00:00:00.000Z'),
      },
    }),
    revise: vi.fn().mockResolvedValue({
      submission: {
        ...summary,
        submissionId: '00000000-0000-4000-8000-00000000b917',
        state: 'DRAFT' as const,
        versionNo: 2,
        supersedesId: submissionId,
        isCurrent: true,
        createdAt: new Date('2026-01-06T00:00:00.000Z'),
      },
      event: {
        eventId: '00000000-0000-4000-8000-00000000b918',
        submissionId: '00000000-0000-4000-8000-00000000b917',
        fromState: 'APPROVED' as const,
        toState: 'DRAFT' as const,
        actor: 'actor',
        actorName: null,
        comment: 'Approved figures need a corrected forecast assumption.',
        failureCode: null,
        at: new Date('2026-01-06T00:00:00.000Z'),
      },
    }),
    events: vi.fn().mockResolvedValue({ submissionId, events: [] }),
    refreshConsolidationInputs: vi.fn().mockResolvedValue({
      consolidation: {
        submissionId,
        entityId: summary.entityId,
        hierarchyVersionId: '00000000-0000-4000-8000-00000000b910',
        state: 'DRAFT' as const,
        canRefresh: true,
        stale: false,
        readiness: 'WAITING_FOR_UNIT_APPROVALS' as const,
        eligibleCount: 0,
        approvedCount: 0,
        pinnedCount: 0,
        included: [],
        missing: [],
      },
    }),
  };
}

function requestContext(
  entityId = summary.entityId,
  roleCode = 'UNIT_APPROVER',
): RequestContextProvider {
  return {
    get: () => ({
      tenantId: summary.tenantId,
      actor: { userId: 'actor', entityId },
      roleCode,
    }),
  } as RequestContextProvider;
}

function controller(
  service = application(),
  entityId = summary.entityId,
  roleCode = 'UNIT_APPROVER',
) {
  return new SubmissionController(
    service as SubmissionApplicationService,
    requestContext(entityId, roleCode),
  );
}

describe('SubmissionController contract boundary', () => {
  it('only exposes edit and transition metadata to the submission entity', async () => {
    const own = await controller(application(), summary.entityId).detail(submissionId);
    const foreign = await controller(application(), '00000000-0000-4000-8000-00000000b999').detail(submissionId);

    expect(own).toMatchObject({
      canEditCells: true,
      legalNextStates: ['PROCESSING', 'CANCELLED'],
    });
    expect(foreign).toMatchObject({
      canEditCells: false,
      legalNextStates: [],
    });
  });

  it('offers a parent only the two review transitions and never edit or approval', async () => {
    const parentEntityId = '00000000-0000-4000-8000-00000000b999';
    const submittedService = application();
    const submittedDetail = submittedService.detail as ReturnType<typeof vi.fn>;
    const submittedResult = await submittedDetail();
    submittedDetail.mockResolvedValue({
      ...submittedResult,
      detail: {
        ...submittedResult.detail,
        summary: { ...submittedResult.detail.summary, state: 'SUBMITTED' },
      },
    });
    const submitted = await controller(
      submittedService,
      parentEntityId,
      'PARENT_APPROVER',
    ).detail(submissionId);
    expect(submitted).toMatchObject({
      canEditCells: false,
      legalNextStates: ['UNDER_REVIEW'],
    });

    const reviewService = application();
    const reviewDetail = reviewService.detail as ReturnType<typeof vi.fn>;
    const reviewResult = await reviewDetail();
    reviewDetail.mockResolvedValue({
      ...reviewResult,
      detail: {
        ...reviewResult.detail,
        summary: { ...reviewResult.detail.summary, state: 'UNDER_REVIEW' },
      },
    });
    const review = await controller(
      reviewService,
      parentEntityId,
      'PARENT_APPROVER',
    ).detail(submissionId);
    expect(review).toMatchObject({
      canEditCells: false,
      legalNextStates: ['RETURNED'],
    });
    expect(review.legalNextStates).not.toContain('APPROVED');
  });

  it('validates and serialises list, detail, events, patch, submit, approve, and a generic transition', async () => {
    const current = controller();
    await expect(current.list({ page: '1', pageSize: '50' })).resolves.toMatchObject({
      page: 1,
      pageSize: 50,
      total: 1,
    });
    const detailResponse = await current.detail(submissionId);
    expect(detailResponse).toMatchObject({
      submission: { submissionId },
      legalNextStates: ['PROCESSING', 'CANCELLED'],
      workbook: {
        sheets: [{
          cells: [{
            binding: {
              indicatorId,
              entityScope: 'SELF',
              periodOffset: 0,
              periodGrain: 'MONTH',
              sourceType: 'INPUT',
              componentKey: 'opening-balance',
            },
          }],
        }],
      },
    });
    expect(detailResponse.workbook.sheets[0]?.cells[0]?.binding).not.toHaveProperty('description');
    expect(detailResponse.workbook.sheets[0]?.cells[0]?.vocabulary)
      .toEqual(['M4_CONTROLLER_ALPHA', 'M4_CONTROLLER_OMEGA']);
    expect(JSON.stringify(detailResponse)).not.toContain('Số liệu nhập');
    await expect(current.events(submissionId)).resolves.toEqual({
      submissionId,
      events: [],
    });
    await expect(current.refreshConsolidationInputs(submissionId, { submissionId })).resolves.toEqual({
      consolidation: expect.objectContaining({ submissionId, canRefresh: true }),
    });
    await expect(current.patch(submissionId, {
      submissionId,
      cells: [{ sheetName: 'S1', cellRef: 'A1', rawValue: '10', valueType: 'NUMBER' }],
    })).resolves.toMatchObject({ submissionId });
    await expect(current.submit(submissionId, {
      submissionId,
      idempotencyKey: '00000000-0000-4000-8000-00000000b911',
    })).resolves.toMatchObject({
      event: { toState: 'SUBMITTED' },
    });
    await expect(current.approve(submissionId, { submissionId })).resolves.toMatchObject({
      event: { toState: 'APPROVED' },
    });
    await expect(current.transition(submissionId, {
      submissionId,
      target: 'UNDER_REVIEW',
    })).resolves.toMatchObject({
      event: { toState: 'UNDER_REVIEW' },
    });
  });

  it('serialises a successful submitted replay with no new event', async () => {
    const service = application();
    const submit = service.submit as ReturnType<typeof vi.fn>;
    submit.mockResolvedValue({
      submission: { ...summary, state: 'SUBMITTED' as const },
      event: null,
    });

    await expect(controller(service).submit(submissionId, {
      submissionId,
      idempotencyKey: '00000000-0000-4000-8000-00000000b911',
    })).resolves.toMatchObject({
      submission: { state: 'SUBMITTED' },
      event: null,
    });
  });

  it('validates and serialises a dedicated approved-submission revision', async () => {
    const current = controller();
    await expect(current.revise(submissionId, {
      submissionId,
      comment: 'Approved figures need a corrected forecast assumption.',
    })).resolves.toMatchObject({
      submission: {
        submissionId: '00000000-0000-4000-8000-00000000b917',
        state: 'DRAFT',
        versionNo: 2,
        supersedesId: submissionId,
      },
      event: {
        fromState: 'APPROVED',
        toState: 'DRAFT',
      },
    });
    await expect(current.revise(submissionId, {
      submissionId,
      comment: '   ',
    })).rejects.toBeInstanceOf(HttpException);
  });

  it('omits the revision action from a superseded approved detail payload', async () => {
    const service = application();
    const detailMock = service.detail as ReturnType<typeof vi.fn>;
    const base = await detailMock();
    detailMock.mockResolvedValue({
      ...base,
      detail: {
        ...base.detail,
        summary: {
          ...base.detail.summary,
          state: 'APPROVED',
          isCurrent: false,
        },
      },
    });
    await expect(controller(service).detail(submissionId)).resolves.toMatchObject({
      submission: { state: 'APPROVED', isCurrent: false },
      legalNextStates: [],
    });
  });

  it('projects an approved record and omits a returned decision from the approval block', async () => {
    const service = application();
    const detailMock = service.detail as ReturnType<typeof vi.fn>;
    const base = await detailMock();
    const draft = await controller(service).detail(submissionId);
    expect(draft.approval).toBeNull();
    detailMock.mockResolvedValue({
      ...base,
      detail: {
        ...base.detail,
        summary: { ...base.detail.summary, state: 'APPROVED' },
        snapshot: {
          snapshotId: '00000000-0000-4000-8000-00000000b914',
          factWatermark: new Date('2026-02-01T08:00:00.000Z'),
          evalContext: { today: '2026-02-01' },
        },
        latestApproval: {
          approvalId: '00000000-0000-4000-8000-00000000b915',
          submissionId,
          actor: 'approver-fixture',
          actorName: 'Nguyễn Văn An',
          decision: 'APPROVED',
          comment: 'Approved fixture.',
          onBehalfOf: 'delegate-fixture',
          at: new Date('2026-02-01T08:00:00.000Z'),
        },
      },
    });

    const approved = await controller(service).detail(submissionId);
    expect(approved.approval).toEqual({
      actor: 'approver-fixture',
      actorName: 'Nguyễn Văn An',
      decision: 'APPROVED',
      at: '2026-02-01T08:00:00.000Z',
      onBehalfOf: 'delegate-fixture',
      comment: 'Approved fixture.',
      versionNo: 1,
      snapshotId: '00000000-0000-4000-8000-00000000b914',
    });

    detailMock.mockResolvedValue({
      ...base,
      detail: {
        ...base.detail,
        summary: { ...base.detail.summary, state: 'RETURNED' },
        latestApproval: {
          approvalId: '00000000-0000-4000-8000-00000000b916',
          submissionId,
          actor: 'return-fixture',
          decision: 'RETURNED',
          comment: 'Returned fixture.',
          onBehalfOf: null,
          at: new Date('2026-01-31T08:00:00.000Z'),
        },
      },
    });

    const returned = await controller(service).detail(submissionId);
    expect(returned.approval).toBeNull();
  });

  it('rejects malformed bodies with a message key and no rendered sentence', async () => {
    const error = await controller().approve(submissionId, {
      submissionId,
      comment: 42,
    }).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(HttpException);
    const response = (error as HttpException).getResponse() as {
      error: { code: string; messageKey: string; params: Record<string, unknown> };
    };
    expect(response.error.code).toBe('VALIDATION_FAILED');
    expect(response.error.messageKey).toBe('api.error.validationFailed');
    expect(response.error.params).not.toHaveProperty('message');
    expect((error as HttpException).getStatus()).toBe(400);
  });

  it('rejects a path/body id mismatch through the same validation envelope', async () => {
    const otherId = '00000000-0000-4000-8000-00000000b999';
    const error = await controller().patch(submissionId, {
      submissionId: otherId,
      cells: [{ sheetName: 'S1', cellRef: 'A1', rawValue: '10', valueType: 'NUMBER' }],
    }).catch((value: unknown) => value);
    expect((error as HttpException).getStatus()).toBe(400);
    expect((error as HttpException).getResponse()).toEqual({
      error: {
        code: 'VALIDATION_FAILED',
        messageKey: 'api.error.validationFailed',
        params: { issues: [{ path: ['submissionId'], code: 'custom' }] },
      },
    });
  });

  it('maps a concurrent approve conflict to HTTP 409 with a message key', async () => {
    const current = controller({
      ...application(),
      approve: vi.fn().mockRejectedValue(new SubmissionCommitError(
        'CONFLICT',
        'internal conflict detail',
      )),
    } as unknown as SubmissionApplicationService);
    const error = await current.approve(submissionId, { submissionId }).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(409);
    expect((error as HttpException).getResponse()).toEqual({
      error: {
        code: 'CONFLICT',
        messageKey: 'submission.error.conflict',
        params: {},
      },
    });
  });

  it('validates a required return comment at the contract boundary', async () => {
    const current = controller({
      ...application(),
      transition: vi.fn().mockRejectedValue(new SubmissionCommitError(
        'COMMENT_REQUIRED',
        'internal comment requirement',
      )),
    } as unknown as SubmissionApplicationService);
    const error = await current.transition(submissionId, {
      submissionId,
      target: 'RETURNED',
    }).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(409);
    expect((error as HttpException).getResponse()).toEqual({
      error: {
        code: 'COMMENT_REQUIRED',
        messageKey: 'submission.error.commentRequired',
        params: {},
      },
    });
  });
});
