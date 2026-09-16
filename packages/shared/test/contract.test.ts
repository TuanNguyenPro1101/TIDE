import { describe, expect, it } from 'vitest';

import {
  apiEnvironmentSchema,
  apiErrorSchema,
  adjustmentReasonRequired,
  canTransition,
  decimalStringSchema,
  indicatorValueSchema,
  isSubmissionCellEditable,
  legalNextStates,
  nextVersionNo,
  patchDraftCellsRequestSchema,
  reviseSubmissionRequestSchema,
  returnSubmissionRequestSchema,
  transitionSubmissionRequestSchema,
  submissionTransitionMap,
  submissionEventSchema,
  submissionSummarySchema,
  submissionStates,
  transitionRequiresComment,
  materialisedWorkbookSchema,
  materialisedCellBindingSchema,
  publishBindingBandSchema,
  publishBindingDeclarationSchema,
  periodGrainSchema,
  administrationUserSchema,
  meResponseSchema,
  periodOffsetToYearMonth,
  periodOffsetsByColumn,
  createExportRequestSchema,
  openingBalanceLoadSchema,
  shortfallPeriodOffsets,
  submitCommentRequired,
  objectiveResultRequestSchema,
  objectiveResultResponseSchema,
  issueSubmissionsRequestSchema,
  objectiveReportRequestSchema,
  objectiveReportResponseSchema,
} from '../src';

const submissionId = '00000000-0000-4000-8000-000000000901';

describe('shared submission contract', () => {
  it('accepts a complete objective report and rejects unsafe bucket contracts', () => {
    const request = objectiveReportRequestSchema.parse({
      periodId: '00000000-0000-4000-8000-000000000301',
      scenarioId: '00000000-0000-4000-8000-000000000601',
      entityId: '00000000-0000-4000-8000-000000000102',
    });
    expect(request.entityId).toBe('00000000-0000-4000-8000-000000000102');

    const statuses = [
      'Đạt',
      'Chưa đánh giá',
      'Đang thực hiện',
      'Không đạt',
      'Chưa thực hiện',
      'Đã hoàn thành',
    ] as const;
    const response = objectiveReportResponseSchema.parse({
      periodId: request.periodId,
      periodCode: '2026-Q1',
      scenarioId: request.scenarioId,
      summary: {
        objectiveCount: 2,
        linkedObjectiveCount: 1,
        linkedPercent: 50,
        statusCounts: statuses.map((statusCode, index) => ({ statusCode, count: index === 0 ? 1 : 0 })),
      },
      rows: [{
        entityId: request.entityId,
        entityCode: 'UNIT_A',
        entityName: 'Đơn vị A',
        objectiveCount: 2,
        linkedObjectiveCount: 1,
        linkedPercent: 50,
        statusCounts: statuses.map((statusCode, index) => ({ statusCode, count: index === 0 ? 1 : 0 })),
      }],
      attention: [{
        entityId: request.entityId,
        entityCode: 'UNIT_A',
        entityName: 'Đơn vị A',
        objectiveCode: 'OBJ-001',
        measure: 'MEASURE_ALPHA',
        statusCode: 'Không đạt',
        quarterResult: '30',
        explanation: 'Needs a corrective action.',
      }],
      pending: [{
        entityId: '00000000-0000-4000-8000-000000000103',
        entityCode: 'UNIT_B',
        entityName: 'Đơn vị B',
        reason: 'NOT_APPROVED',
        currentState: 'SUBMITTED',
      }],
    });
    expect(response.summary.statusCounts).toHaveLength(6);
    expect(response.attention[0].quarterResult).toBe('30');

    const duplicateBuckets = statuses.map((statusCode, index) => ({
      statusCode: index === 5 ? 'Đạt' : statusCode,
      count: 0,
    }));
    expect(() => objectiveReportResponseSchema.parse({
      periodId: request.periodId,
      periodCode: '2026-Q1',
      scenarioId: request.scenarioId,
      summary: {
        objectiveCount: 0,
        linkedObjectiveCount: 0,
        linkedPercent: null,
        statusCounts: duplicateBuckets,
      },
      rows: [],
      attention: [],
      pending: [],
    })).toThrow();
    expect(() => objectiveReportResponseSchema.parse({
      periodId: request.periodId,
      periodCode: '2026-Q1',
      scenarioId: request.scenarioId,
      summary: {
        objectiveCount: 0,
        linkedObjectiveCount: 0,
        linkedPercent: 100.1,
        statusCounts: statuses.map((statusCode) => ({ statusCode, count: 0 })),
      },
      rows: [],
      attention: [],
      pending: [],
    })).toThrow();
    expect(() => objectiveReportResponseSchema.parse({
      periodId: request.periodId,
      periodCode: '2026-Q1',
      scenarioId: request.scenarioId,
      summary: {
        objectiveCount: 0,
        linkedObjectiveCount: 0,
        linkedPercent: null,
        statusCounts: statuses.map((statusCode) => ({ statusCode, count: -1 })),
      },
      rows: [],
      attention: [],
      pending: [],
    })).toThrow();
    expect(() => objectiveReportResponseSchema.parse({
      periodId: request.periodId,
      periodCode: '2026-Q1',
      scenarioId: request.scenarioId,
      summary: {
        objectiveCount: Number.MAX_SAFE_INTEGER + 1,
        linkedObjectiveCount: 0,
        linkedPercent: null,
        statusCounts: statuses.map((statusCode) => ({ statusCode, count: 0 })),
      },
      rows: [],
      attention: [],
      pending: [],
    })).toThrow();
  });

  it('accepts the objective-result generation request and published response', () => {
    const request = objectiveResultRequestSchema.parse({
      entityId: '00000000-0000-4000-8000-00000000f101',
      quarterPeriodId: '00000000-0000-4000-8000-00000000f103',
    });
    expect(request.quarterPeriodId).toBe('00000000-0000-4000-8000-00000000f103');
    const response = objectiveResultResponseSchema.parse({
      tvId: '00000000-0000-4000-8000-00000000f104',
      status: 'PUBLISHED',
      workbookFileId: 'workbook-f101',
      entityId: request.entityId,
      yearPeriodId: '00000000-0000-4000-8000-00000000f105',
      quarterPeriodId: request.quarterPeriodId,
      objectiveCount: 2,
      bindingCount: 18,
    });
    expect(response.bindingCount).toBe(18);
  });

  it('keeps issuance targeting optional so the existing request arm remains valid', () => {
    const base = {
      tvId: '00000000-0000-4000-8000-00000000f201',
      periodId: '00000000-0000-4000-8000-00000000f202',
      scenarioId: '00000000-0000-4000-8000-00000000f203',
      hvId: '00000000-0000-4000-8000-00000000f204',
    };
    expect(issueSubmissionsRequestSchema.parse(base)).not.toHaveProperty('entityId');
    expect(issueSubmissionsRequestSchema.parse({
      ...base,
      entityId: '00000000-0000-4000-8000-00000000f205',
    }).entityId).toBe('00000000-0000-4000-8000-00000000f205');
  });

  it('accepts exactly the four binding period grains at every wire seam', () => {
    const declaration = {
      sheetName: 'ResultForm',
      cellRef: 'B2',
      direction: 'READ',
      indicatorId: '00000000-0000-4000-8000-000000000701',
      dimTupleId: '00000000-0000-4000-8000-000000000702',
      inputMode: 'INPUT_ONLY',
      sourceType: null,
      componentKey: null,
    } as const;
    const band = {
      sheetName: 'ResultForm',
      anchorCellRef: 'B2',
      direction: 'READ',
      indicatorId: declaration.indicatorId,
      dimTupleId: declaration.dimTupleId,
      inputMode: 'INPUT_ONLY',
      sourceType: null,
      componentKey: null,
      axes: [{ direction: 'COLUMN', field: 'periodOffset', values: [0] }],
    } as const;
    const materialised = {
      indicatorId: declaration.indicatorId,
      entityScope: 'SELF',
      periodOffset: 0,
      sourceType: null,
      componentKey: null,
    } as const;

    for (const grain of ['DAY', 'MONTH', 'QUARTER', 'YEAR'] as const) {
      expect(periodGrainSchema.parse(grain)).toBe(grain);
      expect(publishBindingDeclarationSchema.parse({ ...declaration, periodGrain: grain }).periodGrain)
        .toBe(grain);
      expect(publishBindingBandSchema.parse({ ...band, periodGrain: grain }).periodGrain)
        .toBe(grain);
      expect(materialisedCellBindingSchema.parse({ ...materialised, periodGrain: grain }).periodGrain)
        .toBe(grain);
    }

    // Wrong implementation rejected: a broad string field or an accidental
    // fifth grain would allow an unimplemented coordinate algorithm through.
    expect(() => periodGrainSchema.parse('WEEK')).toThrow();
    expect(() => publishBindingDeclarationSchema.parse({ ...declaration, periodGrain: 'WEEK' })).toThrow();
    expect(() => publishBindingBandSchema.parse({ ...band, periodGrain: 'WEEK' })).toThrow();
    expect(() => materialisedCellBindingSchema.parse({ ...materialised, periodGrain: 'WEEK' })).toThrow();
    expect(materialisedCellBindingSchema.parse({ ...materialised, periodGrain: null }).periodGrain).toBeNull();
  });

  it('rejects a role typo at both response contract sites', () => {
    expect(() => meResponseSchema.parse({
      displayName: 'F58 preparer',
      entityName: 'Unit A',
      entityCode: 'UNIT_A',
      roleCode: 'UNIT_APROVER',
    })).toThrow();
    expect(() => administrationUserSchema.parse({
      userId: '00000000-0000-4000-8000-000000000955',
      displayName: 'F58 preparer',
      entityId: '00000000-0000-4000-8000-000000000102',
      entityCode: 'UNIT_A',
      entityName: 'Unit A',
      roleCode: 'UNIT_APROVER',
      isActive: true,
    })).toThrow();
  });

  it('keeps failure reasons nullable for ordinary events and closed for queued failures', () => {
    const ordinary = submissionEventSchema.parse({
      eventId: submissionId,
      submissionId,
      fromState: 'DRAFT',
      toState: 'PROCESSING',
      actor: 'actor',
      actorName: null,
      comment: null,
      failureCode: null,
      at: '2026-08-17T00:00:00.000Z',
    });
    expect(ordinary.failureCode).toBeNull();
    expect(submissionEventSchema.parse({ ...ordinary, failureCode: 'MIN_CASH_COMMENT_REQUIRED' }).failureCode)
      .toBe('MIN_CASH_COMMENT_REQUIRED');
    expect(submissionEventSchema.safeParse({ ...ordinary, failureCode: 'RAW_ERROR' }).success).toBe(false);
  });

  it('resolves relative period offsets across calendar boundaries', () => {
    expect(periodOffsetToYearMonth('2026-03', 0)).toEqual({ year: 2026, month: 3 });
    expect(periodOffsetToYearMonth('2026-03', 10)).toEqual({ year: 2027, month: 1 });
    expect(periodOffsetToYearMonth('2026-01', -1)).toEqual({ year: 2025, month: 12 });
  });

  it('selects one forecast offset per column from binding pairs', () => {
    expect(periodOffsetsByColumn([
      [0, 99],
      [1, -1],
      [1, 0],
      [1, 0],
      [2, -2],
    ])).toEqual(new Map([
      [1, 0],
      [2, -2],
    ]));
  });

  it('requires the unit reason only when the adjustment value changed', () => {
    expect(adjustmentReasonRequired({ originalValue: 7, draftValue: 7, draftReason: null })).toBe(false);
    expect(adjustmentReasonRequired({ originalValue: 7, draftValue: 9, draftReason: 'Unit explanation.' })).toBe(false);
    expect(adjustmentReasonRequired({ originalValue: 7, draftValue: 9, draftReason: null })).toBe(true);
    expect(adjustmentReasonRequired({ originalValue: null, draftValue: 0, draftReason: 'New baseline.' })).toBe(false);
  });

  it('requires a submit comment only for strict closing-buffer shortfalls', () => {
    const periods = [
      { indicatorCode: 'CASH_CLOSING', periodOffset: 0, value: 99, owning: true },
      { indicatorCode: 'CASH_MIN_BUFFER', periodOffset: 0, value: 100, owning: false },
      { indicatorCode: 'CASH_CLOSING', periodOffset: 1, value: 100, owning: true },
      { indicatorCode: 'CASH_MIN_BUFFER', periodOffset: 1, value: 100, owning: false },
      { indicatorCode: 'CASH_CLOSING', periodOffset: 2, value: 90, owning: true },
      { indicatorCode: 'CASH_MIN_BUFFER', periodOffset: 2, value: null, owning: false },
    ] as const;

    expect(shortfallPeriodOffsets(periods)).toEqual([0]);
    expect(submitCommentRequired(periods)).toBe(true);
    expect(submitCommentRequired([
      { indicatorCode: 'CASH_CLOSING', periodOffset: 0, value: 100, owning: true },
      { indicatorCode: 'CASH_MIN_BUFFER', periodOffset: 0, value: 100, owning: false },
    ])).toBe(false);
    expect(submitCommentRequired([
      { indicatorCode: 'CASH_CLOSING', periodOffset: 0, value: 99, owning: true },
    ])).toBe(false);
  });

  it('leaves a form that only displays another form closing unencumbered', () => {
    // DEBT_PLAN reads the closing and buffer CASHFLOW_DEMO writes. The same
    // figures that refuse the owning form must not refuse this one — the unit
    // has already explained them and cannot change them here.
    const readOnlyForm = [
      { indicatorCode: 'CASH_CLOSING', periodOffset: 0, value: 99, owning: false },
      { indicatorCode: 'CASH_MIN_BUFFER', periodOffset: 0, value: 100, owning: false },
    ] as const;
    const owningForm = readOnlyForm.map((value) => (
      value.indicatorCode === 'CASH_CLOSING' ? { ...value, owning: true } : value
    ));

    expect(shortfallPeriodOffsets(readOnlyForm)).toEqual([]);
    expect(submitCommentRequired(readOnlyForm)).toBe(false);
    // The control: identical numbers, owned, still refuse.
    expect(submitCommentRequired(owningForm)).toBe(true);
  });

  it('exposes the processing state and the approved transition rules', () => {
    expect(submissionTransitionMap).toHaveLength(12);
    expect(canTransition('DRAFT', 'PROCESSING')).toBe(true);
    expect(canTransition('PROCESSING', 'SUBMITTED')).toBe(true);
    expect(canTransition('PROCESSING', 'DRAFT')).toBe(true);
    expect(canTransition('UNDER_REVIEW', 'RETURNED')).toBe(true);
    expect(canTransition('RETURNED', 'SUBMITTED')).toBe(true);
    expect(canTransition('RETURNED', 'DRAFT')).toBe(false);
    expect(canTransition('APPROVED', 'DRAFT')).toBe(true);
    expect(canTransition('APPROVED', 'CANCELLED')).toBe(false);
    expect(transitionRequiresComment('UNDER_REVIEW', 'RETURNED')).toBe(true);
    expect(transitionRequiresComment('APPROVED', 'DRAFT')).toBe(true);
    expect(transitionRequiresComment('RETURNED', 'SUBMITTED')).toBe(false);
    expect(legalNextStates('DRAFT')).toEqual(['PROCESSING', 'CANCELLED']);
    expect(legalNextStates('RETURNED')).toEqual(['SUBMITTED', 'CANCELLED']);
  });

  it('keeps returned work on the same version and revises approved work', () => {
    expect(nextVersionNo(1, 'UNDER_REVIEW', 'RETURNED')).toBe(1);
    expect(nextVersionNo(1, 'RETURNED', 'SUBMITTED')).toBe(1);
    expect(nextVersionNo(1, 'APPROVED', 'DRAFT')).toBe(2);
    expect(isSubmissionCellEditable('DRAFT')).toBe(true);
    expect(isSubmissionCellEditable('RETURNED')).toBe(true);
    for (const state of submissionStates) {
      expect(isSubmissionCellEditable(state), state).toBe(['DRAFT', 'RETURNED'].includes(state));
    }
  });

  it('requires a batch for draft-cell patching and a reason for return', () => {
    const patch = patchDraftCellsRequestSchema.safeParse({
      submissionId,
      cells: [
        { sheetName: 'Dòng tiền', cellRef: 'B10', rawValue: '12', valueType: 'NUMBER', reason: 'Unit explanation.' },
      ],
    });
    expect(patch.success).toBe(true);

    const duplicate = patchDraftCellsRequestSchema.safeParse({
      submissionId,
      cells: [
        { sheetName: 'Dòng tiền', cellRef: 'B10', rawValue: '12', valueType: 'NUMBER' },
        { sheetName: 'Dòng tiền', cellRef: 'B10', rawValue: '13', valueType: 'NUMBER' },
      ],
    });
    expect(duplicate.success).toBe(false);
    expect(returnSubmissionRequestSchema.safeParse({ submissionId, comment: '' }).success).toBe(false);
    expect(returnSubmissionRequestSchema.safeParse({ submissionId, comment: 'Needs review.' }).success).toBe(true);
    expect(transitionSubmissionRequestSchema.safeParse({
      submissionId,
      target: 'UNDER_REVIEW',
    }).success).toBe(true);
    expect(transitionSubmissionRequestSchema.safeParse({
      submissionId,
      target: 'RETURNED',
      comment: 'Please explain the changed coefficient.',
    }).success).toBe(true);
    expect(reviseSubmissionRequestSchema.safeParse({ submissionId, comment: '' }).success).toBe(false);
    expect(reviseSubmissionRequestSchema.safeParse({ submissionId, comment: '   ' }).success).toBe(false);
    expect(reviseSubmissionRequestSchema.safeParse({
      submissionId,
      comment: 'Approved figures need a corrected forecast assumption.',
    }).success).toBe(true);
  });

  it('makes currency explicit and discriminates non-money indicator values', () => {
    expect(decimalStringSchema.safeParse('1234567.89').success).toBe(true);
    expect(decimalStringSchema.safeParse('12345678901234567890123456789.123456789').success).toBe(true);
    expect(decimalStringSchema.safeParse('123456789012345678901234567890.00').success).toBe(false);
    expect(indicatorValueSchema.safeParse({
      valueType: 'MONEY',
      value: '1234567.89',
      currencyCode: 'USD',
    }).success).toBe(true);
    expect(indicatorValueSchema.safeParse({ valueType: 'MONEY', value: 1000, currencyCode: 'VND' }).success).toBe(false);
    expect(indicatorValueSchema.safeParse({ valueType: 'RATIO', value: '0.25' }).success).toBe(true);
    expect(indicatorValueSchema.safeParse({ valueType: 'RATIO', value: 0.25 }).success).toBe(false);
    expect(indicatorValueSchema.safeParse({ valueType: 'QUANTITY', value: '-12.500' }).success).toBe(true);
    expect(indicatorValueSchema.safeParse({ valueType: 'COUNT', value: 12 }).success).toBe(true);
    expect(indicatorValueSchema.safeParse({ valueType: 'COUNT', value: '12' }).success).toBe(false);
  });

  it('uses one i18n-backed error shape', () => {
    expect(apiErrorSchema.parse({
      error: {
        code: 'SUBMISSION_RETURN_REQUIRED',
        messageKey: 'submission.return.commentRequired',
        params: { submissionId },
      },
    }).error.messageKey).toBe('submission.return.commentRequired');
  });

  it('accepts both asynchronous export formats', () => {
    expect(createExportRequestSchema.parse({ format: 'XLSX' })).toEqual({ format: 'XLSX' });
    expect(createExportRequestSchema.parse({ format: 'PDF' })).toEqual({ format: 'PDF' });
  });

  it('validates a controlled opening-balance load before persistence', () => {
    const load = openingBalanceLoadSchema.parse({
      tenantId: '00000000-0000-0000-0000-000000000901',
      actor: 'opening-loader',
      approvedBy: 'opening-approver',
      entries: [{
        entityId: '00000000-0000-0000-0000-000000000902',
        periodId: '00000000-0000-0000-0000-000000000903',
        indicatorId: '00000000-0000-0000-0000-000000000904',
        scenarioId: '00000000-0000-0000-0000-000000000905',
        dimTupleId: '00000000-0000-0000-0000-000000000906',
        fiscalYear: 2026,
        value: '1000000.00',
        currencyCode: 'VND',
        validFrom: '2026-01-01T08:00:00.000Z',
        reason: 'Opening balance from the signed opening statement.',
      }],
    });
    expect(load.entries[0]?.value).toBe('1000000.00');
    expect(openingBalanceLoadSchema.safeParse({
      ...load,
      entries: [{ ...load.entries[0], value: 1.5 }],
    }).success).toBe(false);
  });

  it('requires unit and period provenance on a submission summary', () => {
    const summary = submissionSummarySchema.parse({
      submissionId,
      tenantId: '00000000-0000-0000-0000-000000000902',
      tvId: '00000000-0000-0000-0000-000000000903',
      templateCode: 'FORM_A',
      templateName: 'Biểu mẫu A',
      entityId: '00000000-0000-0000-0000-000000000904',
      entityCode: 'UNIT_A',
      entityName: 'Unit A',
      periodId: '00000000-0000-0000-0000-000000000905',
      periodCode: '2026-01',
      scenarioId: '00000000-0000-0000-0000-000000000906',
      kind: 'UNIT',
      state: 'APPROVED',
      versionNo: 1,
      supersedesId: null,
      isCurrent: true,
      dueAt: null,
      submittedAt: '2026-01-31T08:00:00.000Z',
      createdAt: '2026-01-01T08:00:00.000Z',
    });
    expect(summary).toMatchObject({ entityCode: 'UNIT_A', entityName: 'Unit A', periodCode: '2026-01' });
    expect(submissionSummarySchema.safeParse({ ...summary, periodCode: undefined }).success).toBe(false);
  });

  it('carries a server workbook and JSON-safe map entries without an engine type', () => {
    const workbook = materialisedWorkbookSchema.parse({
      sheets: [{
        name: 'Dòng tiền',
        cells: [{
          addr: { sheet: 'Dòng tiền', row: 10, col: 1 },
          value: 600,
          locked: false,
          numberFormat: '#,##0',
        }],
      }],
      values: [{ addr: { sheet: 'Dòng tiền', row: 10, col: 1 }, value: 600 }],
      platformData: [{ callKey: 'TODAY()', value: '2026-01-31' }],
    });
    expect(workbook.platformData[0]).toEqual({ callKey: 'TODAY()', value: '2026-01-31' });
  });
});

describe('D28 fallback defaults', () => {
  // The hard timeout is not the performance budget. §5b's `< 3s, p95 < 2s` is
  // the number we measure against and never loosen; this is when a request is
  // handed to the queue instead. They were the same value until 2026-08-17,
  // which turned ordinary slowness on modest hardware into the asynchronous
  // path — the demo form is 101 bindings, 761 ms on an M4, and it tripped the
  // 3,000 ms limit inside the delivery cluster on the first run.
  //
  // Guarded because nothing else reads this default: without a fixture it can
  // go back to 3,000 in one edit and no gate would notice.
  it('waits longer than the performance budget before handing submit to the queue', () => {
    const environment = apiEnvironmentSchema.parse({
      NODE_ENV: 'test',
      PORT: 3000,
      DATABASE_URL: 'postgres://tide:tide@127.0.0.1:5432/tide',
      KEYCLOAK_ISSUER_URL: 'http://localhost:8081/realms/tide',
      KEYCLOAK_AUDIENCE: 'tide-api',
      EXPORT_STORAGE_DRIVER: 'filesystem',
      EXPORT_DIRECTORY: './var/exports',
    });

    expect(environment.SUBMIT_TIMEOUT_MS).toBeGreaterThan(3_000);
  });
});
