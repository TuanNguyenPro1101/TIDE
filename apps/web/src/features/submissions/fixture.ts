import {
  isSubmissionCellEditable,
  legalNextStates,
  submissionDetailSchema,
  submissionSummarySchema,
  type SubmissionDetail,
  type SubmissionState,
  type SubmissionSummary,
} from '@tide/shared';

export type DemoSubmission = {
  summary: SubmissionSummary;
  detail: SubmissionDetail;
  cashFlowIndicators: readonly CashFlowIndicator[];
  unitKey: 'unitA' | 'unitB' | 'unitC' | 'unitP';
  stageKey: 'draft' | 'submitted' | 'underReview' | 'returned' | 'approved' | 'cancelled';
  returnedReasonKey?: 'demo.returnReason';
};

export type CashFlowComponent = {
  sourceType: 'INPUT' | 'ADJUSTMENT';
  amount: number;
  labelKey: 'detail.componentInput' | 'detail.componentAdjustment';
  reasonKey?: 'demo.adjustmentReason';
};

export type CashFlowIndicator = {
  code: 'CASH_OPENING' | 'CASH_RECEIPTS' | 'CASH_PAYMENTS' | 'CASH_NET';
  amount: number;
  components: readonly CashFlowComponent[];
};

const CASH_FLOW_INDICATORS: readonly CashFlowIndicator[] = [
  {
    code: 'CASH_OPENING',
    amount: 1_600_000_000,
    components: [
      { sourceType: 'INPUT', amount: 1_000_000_000, labelKey: 'detail.componentInput' },
      {
        sourceType: 'ADJUSTMENT',
        amount: 600_000_000,
        labelKey: 'detail.componentAdjustment',
        reasonKey: 'demo.adjustmentReason',
      },
    ],
  },
  {
    code: 'CASH_RECEIPTS',
    amount: 425_000_000,
    components: [{ sourceType: 'INPUT', amount: 425_000_000, labelKey: 'detail.componentInput' }],
  },
  {
    code: 'CASH_PAYMENTS',
    amount: 220_000_000,
    components: [{ sourceType: 'INPUT', amount: 220_000_000, labelKey: 'detail.componentInput' }],
  },
  {
    code: 'CASH_NET',
    amount: 205_000_000,
    components: [],
  },
] as const;

type DemoDefinition = {
  id: string;
  entityId: string;
  unitKey: DemoSubmission['unitKey'];
  state: SubmissionState;
  stageKey: DemoSubmission['stageKey'];
  dueAt: string;
  submittedAt: string | null;
  createdAt: string;
  returnedReasonKey?: 'demo.returnReason';
};

const tenantId = '00000000-0000-4000-8000-000000000001';
const tvId = '00000000-0000-4000-8000-000000000802';
const scenarioId = '00000000-0000-4000-8000-000000000601';
const periodId = '00000000-0000-4000-8000-000000000321';

const definitions: readonly DemoDefinition[] = [
  {
    id: '00000000-0000-4000-8000-000000000901',
    entityId: '00000000-0000-4000-8000-000000000102',
    unitKey: 'unitA' as const,
    state: 'DRAFT' as const,
    stageKey: 'draft' as const,
    dueAt: '2026-02-05T08:00:00+07:00',
    submittedAt: null,
    createdAt: '2026-01-05T08:00:00+07:00',
  },
  {
    id: '00000000-0000-4000-8000-000000000902',
    entityId: '00000000-0000-4000-8000-000000000103',
    unitKey: 'unitB' as const,
    state: 'RETURNED' as const,
    stageKey: 'returned' as const,
    dueAt: '2026-02-05T08:00:00+07:00',
    submittedAt: '2026-01-20T08:00:00+07:00',
    createdAt: '2026-01-06T08:00:00+07:00',
    returnedReasonKey: 'demo.returnReason' as const,
  },
  {
    id: '00000000-0000-4000-8000-000000000903',
    entityId: '00000000-0000-4000-8000-000000000104',
    unitKey: 'unitC' as const,
    state: 'UNDER_REVIEW' as const,
    stageKey: 'underReview' as const,
    dueAt: '2026-02-07T08:00:00+07:00',
    submittedAt: '2026-01-21T08:00:00+07:00',
    createdAt: '2026-01-07T08:00:00+07:00',
  },
  {
    id: '00000000-0000-4000-8000-000000000904',
    entityId: '00000000-0000-4000-8000-000000000105',
    unitKey: 'unitP' as const,
    state: 'APPROVED' as const,
    stageKey: 'approved' as const,
    dueAt: '2026-02-01T08:00:00+07:00',
    submittedAt: '2026-01-18T08:00:00+07:00',
    createdAt: '2026-01-04T08:00:00+07:00',
  },
] as const;

function buildSubmission(definition: (typeof definitions)[number]): DemoSubmission {
  const summary = submissionSummarySchema.parse({
    submissionId: definition.id,
    tenantId,
    tvId,
    entityId: definition.entityId,
    periodId,
    scenarioId,
    kind: 'UNIT',
    state: definition.state,
    versionNo: 1,
    supersedesId: null,
    isCurrent: true,
    dueAt: definition.dueAt,
    submittedAt: definition.submittedAt,
    createdAt: definition.createdAt,
  });

  const detail = submissionDetailSchema.parse({
    submission: summary,
    cells: [
      {
        sheetName: 'S1',
        cellRef: 'B10',
        rawValue: definition.state === 'RETURNED' ? '1600000000' : '1000000000',
        valueType: 'NUMBER',
        updatedBy: 'demo-user',
        updatedAt: '2026-01-22T08:00:00+07:00',
      },
    ],
    legalNextStates: legalNextStates(summary.state),
    canEditCells: isSubmissionCellEditable(summary.state),
  });

  return {
    summary,
    detail,
    cashFlowIndicators: CASH_FLOW_INDICATORS,
    unitKey: definition.unitKey,
    stageKey: definition.stageKey,
    ...(definition.returnedReasonKey ? { returnedReasonKey: definition.returnedReasonKey } : {}),
  };
}

export const DEMO_SUBMISSIONS = definitions.map(buildSubmission);

export function findDemoSubmission(submissionId: string): DemoSubmission {
  return DEMO_SUBMISSIONS.find((submission) => submission.summary.submissionId === submissionId)
    ?? DEMO_SUBMISSIONS[1]!;
}

export function withSubmissionState(
  submission: DemoSubmission,
  state: SubmissionState,
): DemoSubmission {
  const next = submissionSummarySchema.parse({
    ...submission.summary,
    state,
    submittedAt: state === 'SUBMITTED' && submission.summary.submittedAt === null
      ? '2026-01-22T08:00:00+07:00'
      : submission.summary.submittedAt,
  });
  return {
    ...submission,
    summary: next,
    detail: submissionDetailSchema.parse({
      ...submission.detail,
      submission: next,
      legalNextStates: legalNextStates(state),
      canEditCells: isSubmissionCellEditable(state),
    }),
    stageKey: state === 'DRAFT'
      ? 'draft'
      : state === 'SUBMITTED'
        ? 'submitted'
        : state === 'UNDER_REVIEW'
          ? 'underReview'
          : state === 'RETURNED'
            ? 'returned'
            : state === 'APPROVED'
              ? 'approved'
              : 'cancelled',
  };
}
