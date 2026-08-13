import { z } from 'zod';

export const submissionStates = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'RETURNED',
  'APPROVED',
  'CANCELLED',
] as const;

export const submissionStateSchema = z.enum(submissionStates);
export type SubmissionState = z.infer<typeof submissionStateSchema>;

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
  { from: 'DRAFT', to: 'SUBMITTED', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'DRAFT', to: 'CANCELLED', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'SUBMITTED', to: 'UNDER_REVIEW', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'SUBMITTED', to: 'CANCELLED', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'UNDER_REVIEW', to: 'APPROVED', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'UNDER_REVIEW', to: 'RETURNED', commentRequired: true, versionEffect: 'SAME_VERSION' },
  { from: 'UNDER_REVIEW', to: 'CANCELLED', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'RETURNED', to: 'SUBMITTED', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'RETURNED', to: 'CANCELLED', commentRequired: false, versionEffect: 'SAME_VERSION' },
  { from: 'APPROVED', to: 'DRAFT', commentRequired: false, versionEffect: 'NEW_VERSION' },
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
