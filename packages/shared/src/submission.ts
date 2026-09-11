import { z } from 'zod';

export const submissionStates = [
  'DRAFT',
  'PROCESSING',
  'SUBMITTED',
  'UNDER_REVIEW',
  'RETURNED',
  'APPROVED',
  'CANCELLED',
] as const;

export const submissionStateSchema = z.enum(submissionStates);
export type SubmissionState = z.infer<typeof submissionStateSchema>;

export const submissionFailureCodes = [
  'NOT_FOUND',
  'UNAUTHORISED',
  'ILLEGAL_TRANSITION',
  'CONFLICT',
  'SNAPSHOT_MISSING',
  'MATERIALISE_FAILED',
  'VALUE_INVALID',
  'CURRENCY_UNRESOLVED',
  'ADJUSTMENT_REASON_MISSING',
  'ADJUSTMENT_REASON_STALE',
  'COMMENT_REQUIRED',
  'MIN_CASH_COMMENT_REQUIRED',
  'MEMBER_VALUE_UNKNOWN',
  'REGISTRATION_ROW_INCOMPLETE',
  'OBJECTIVE_CODE_DUPLICATE',
  'OBJECTIVE_CODE_MALFORMED',
  'OBJECTIVE_REGISTER_KEY_CONFLICT',
  'OBJECTIVE_REGISTER_REVISION_UNSUPPORTED',
  'QUEUE_UNAVAILABLE',
  'WORKER_LOST',
  'CONSOLIDATION_NOT_READY',
] as const;

export const submissionFailureCodeSchema = z.enum(submissionFailureCodes);
export type SubmissionFailureCode = z.infer<typeof submissionFailureCodeSchema>;

export const consolidationReadinessValues = [
  'WAITING_FOR_UNIT_APPROVALS',
  'READY_TO_REFRESH',
  'READY',
  'STALE',
  'INVALID_HIERARCHY',
] as const;

export const consolidationReadinessSchema = z.enum(consolidationReadinessValues);
export type ConsolidationReadiness = z.infer<typeof consolidationReadinessSchema>;

export const submissionKinds = ['UNIT', 'CONSOLIDATED'] as const;
export const submissionKindSchema = z.enum(submissionKinds);
export type SubmissionKind = z.infer<typeof submissionKindSchema>;

export const submissionVersionEffectSchema = z.enum(['SAME_VERSION', 'NEW_VERSION']);
export type SubmissionVersionEffect = z.infer<typeof submissionVersionEffectSchema>;

const transitionDefinitionSchema = z.object({
  from: submissionStateSchema,
  to: submissionStateSchema,
  commentRequired: z.boolean(),
  versionEffect: submissionVersionEffectSchema,
});

/**
 * The single shared state-machine contract consumed by the API and SPA.
 * RETURNED is an explicit state: a return records a required comment, and a
 * resubmission moves directly from RETURNED to SUBMITTED without a new row.
 */
export const submissionTransitionMap = [
  { from: 'DRAFT', to: 'PROCESSING', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'PROCESSING', to: 'SUBMITTED', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'PROCESSING', to: 'DRAFT', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'DRAFT', to: 'CANCELLED', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'SUBMITTED', to: 'UNDER_REVIEW', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'SUBMITTED', to: 'CANCELLED', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'UNDER_REVIEW', to: 'APPROVED', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'UNDER_REVIEW', to: 'RETURNED', commentRequired: true, versionEffect: 'SAME_VERSION' },
  { from: 'UNDER_REVIEW', to: 'CANCELLED', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'RETURNED', to: 'SUBMITTED', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'RETURNED', to: 'CANCELLED', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'APPROVED', to: 'DRAFT', commentRequired: true, versionEffect: 'NEW_VERSION' },
] as const satisfies readonly z.input<typeof transitionDefinitionSchema>[];

export type SubmissionTransition = (typeof submissionTransitionMap)[number];

export function getTransition(
  from: SubmissionState,
  to: SubmissionState,
): SubmissionTransition | undefined {
  return submissionTransitionMap.find((transition) => transition.from === from && transition.to === to);
}

export function canTransition(from: SubmissionState, to: SubmissionState): boolean {
  return getTransition(from, to) !== undefined;
}

export function legalNextStates(from: SubmissionState): SubmissionState[] {
  return submissionTransitionMap
    .filter((transition) => transition.from === from)
    .map((transition) => transition.to);
}

export function transitionRequiresComment(from: SubmissionState, to: SubmissionState): boolean {
  return getTransition(from, to)?.commentRequired ?? false;
}

export function isSubmissionCellEditable(state: SubmissionState): boolean {
  return state === 'DRAFT' || state === 'RETURNED';
}

/** D52 — a changed adjustment needs the unit's own reason, not the template's. */
export function adjustmentReasonRequired(input: {
  readonly originalValue: number | null;
  readonly draftValue: number | null;
  readonly draftReason: string | null;
}): boolean {
  const valueChanged = input.originalValue !== input.draftValue;
  const reasonMissing = input.draftReason === null || input.draftReason.trim().length === 0;
  return valueChanged && reasonMissing;
}

export interface SubmitCommentPeriodValue {
  readonly indicatorCode: string;
  readonly periodOffset: number;
  readonly value: number | null;
  /**
   * Whether this form owns the figure — a binding that writes a fact, rather
   * than one that only displays what another form wrote.
   */
  readonly owning: boolean;
}

/**
 * R5/D52 — a submit explanation is required only when the server's computed
 * closing balance is strictly below a supplied minimum buffer. A missing
 * buffer is not a zero threshold, so it cannot create a shortfall.
 *
 * The closing must be **owned** by the form being submitted. A template that
 * merely reads someone else's closing — `DEBT_PLAN` reads the one
 * `CASHFLOW_DEMO` writes — shows the shortfall without being able to change
 * it, so demanding a second explanation there charges twice for one fact. The
 * buffer is deliberately not tested this way: a threshold is supplied from
 * outside by definition, and no form owns it.
 */
export function shortfallPeriodOffsets(
  values: readonly SubmitCommentPeriodValue[],
): readonly number[] {
  const closings = new Map<number, number | null>();
  const buffers = new Map<number, number | null>();
  for (const value of values) {
    if (value.indicatorCode === 'CASH_CLOSING') {
      if (!value.owning) continue;
      closings.set(value.periodOffset, value.value);
    } else if (value.indicatorCode === 'CASH_MIN_BUFFER') {
      buffers.set(value.periodOffset, value.value);
    }
  }
  return [...closings.keys()].filter((periodOffset) => {
    const closing = closings.get(periodOffset);
    const buffer = buffers.get(periodOffset);
    return typeof closing === 'number'
      && Number.isFinite(closing)
      && typeof buffer === 'number'
      && Number.isFinite(buffer)
      && closing < buffer;
  }).sort((left, right) => left - right);
}

/** D52 — the boolean predicate shared by server submit and the SPA. */
export function submitCommentRequired(values: readonly SubmitCommentPeriodValue[]): boolean {
  return shortfallPeriodOffsets(values).length > 0;
}

export function isNewVersionTransition(from: SubmissionState, to: SubmissionState): boolean {
  return getTransition(from, to)?.versionEffect === 'NEW_VERSION';
}

/**
 * Returns the version for a legal transition. Returning and resubmitting use
 * the existing row; only revising APPROVED creates version_no + 1.
 */
export function nextVersionNo(
  currentVersionNo: number,
  from: SubmissionState,
  to: SubmissionState,
): number {
  if (!Number.isSafeInteger(currentVersionNo) || currentVersionNo < 1) {
    throw new Error('currentVersionNo must be a positive safe integer.');
  }

  const transition = getTransition(from, to);
  if (!transition) {
    throw new Error(`Illegal submission transition: ${from} -> ${to}`);
  }

  return transition.versionEffect === 'NEW_VERSION' ? currentVersionNo + 1 : currentVersionNo;
}

export const submissionIdSchema = z.string().uuid();
export const entityIdSchema = z.string().uuid();
export const periodIdSchema = z.string().uuid();
export const scenarioIdSchema = z.string().uuid();
export const templateVersionIdSchema = z.string().uuid();

export const entityCodeSchema = z.string().trim().min(1).max(255);
export const entityNameSchema = z.string().trim().min(1).max(255);
export const periodCodeSchema = z.string().trim().min(1).max(255);

export const submissionVersionNoSchema = z.number().int().positive().safe();

export const submissionSummarySchema = z.object({
  submissionId: submissionIdSchema,
  tenantId: z.string().uuid(),
  tvId: templateVersionIdSchema,
  templateCode: z.string().trim().min(1),
  templateName: z.string().trim().min(1),
  entityId: entityIdSchema,
  entityCode: entityCodeSchema,
  entityName: entityNameSchema,
  periodId: periodIdSchema,
  periodCode: periodCodeSchema,
  scenarioId: scenarioIdSchema,
  kind: submissionKindSchema,
  state: submissionStateSchema,
  versionNo: submissionVersionNoSchema,
  supersedesId: submissionIdSchema.nullable(),
  isCurrent: z.boolean(),
  dueAt: z.string().datetime({ offset: true }).nullable(),
  submittedAt: z.string().datetime({ offset: true }).nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type SubmissionSummary = z.infer<typeof submissionSummarySchema>;
