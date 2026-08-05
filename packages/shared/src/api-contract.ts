import { z } from 'zod';

import {
  entityIdSchema,
  periodIdSchema,
  scenarioIdSchema,
  submissionIdSchema,
  submissionKindSchema,
  submissionStateSchema,
  submissionSummarySchema,
  templateVersionIdSchema,
} from './submission';

const cellNameSchema = z.string().trim().min(1).max(255);
const cellRefSchema = z.string().trim().min(1).max(32);
const actorSchema = z.string().trim().min(1).max(255);
const commentSchema = z.string().trim().min(1).max(4_000);

export const submissionCellValueTypeSchema = z.enum(['NUMBER', 'TEXT', 'BOOLEAN', 'DATE', 'EMPTY']);
export type SubmissionCellValueType = z.infer<typeof submissionCellValueTypeSchema>;

export const submissionCellSchema = z.object({
  sheetName: cellNameSchema,
  cellRef: cellRefSchema,
  rawValue: z.string().nullable(),
  valueType: submissionCellValueTypeSchema,
  updatedBy: actorSchema,
  updatedAt: z.string().datetime({ offset: true }),
});
export type SubmissionCell = z.infer<typeof submissionCellSchema>;

export const submissionDetailSchema = z.object({
  submission: submissionSummarySchema,
  cells: z.array(submissionCellSchema),
  legalNextStates: z.array(submissionStateSchema),
  canEditCells: z.boolean(),
});
export type SubmissionDetail = z.infer<typeof submissionDetailSchema>;

export const listSubmissionsRequestSchema = z.object({
  state: submissionStateSchema.optional(),
  kind: submissionKindSchema.optional(),
  entityId: entityIdSchema.optional(),
  periodId: periodIdSchema.optional(),
  scenarioId: scenarioIdSchema.optional(),
  page: z.number().int().positive().default(1),
  pageSize: z.number().int().positive().max(200).default(50),
});
export type ListSubmissionsRequest = z.infer<typeof listSubmissionsRequestSchema>;

export const listSubmissionsResponseSchema = z.object({
  items: z.array(submissionSummarySchema),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative().safe(),
  nextPage: z.number().int().positive().nullable(),
});
export type ListSubmissionsResponse = z.infer<typeof listSubmissionsResponseSchema>;

export const getSubmissionRequestSchema = z.object({
  submissionId: submissionIdSchema,
});
export type GetSubmissionRequest = z.infer<typeof getSubmissionRequestSchema>;

export const getSubmissionResponseSchema = submissionDetailSchema;
export type GetSubmissionResponse = z.infer<typeof getSubmissionResponseSchema>;

export const draftCellPatchSchema = z.object({
  sheetName: cellNameSchema,
  cellRef: cellRefSchema,
  rawValue: z.string().nullable(),
  valueType: submissionCellValueTypeSchema,
  /** D52 — the unit's own words. Only meaningful on an adjustment cell. */
  reason: z.string().trim().min(1).nullable().optional(),
});
export type DraftCellPatch = z.infer<typeof draftCellPatchSchema>;

export const patchDraftCellsRequestSchema = z.object({
  submissionId: submissionIdSchema,
  cells: z.array(draftCellPatchSchema).min(1).max(2_000),
}).superRefine((request, context) => {
  const seen = new Set<string>();
  for (const [index, cell] of request.cells.entries()) {
    const key = `${cell.sheetName}\u0000${cell.cellRef}`;
    if (seen.has(key)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['cells', index],
        message: 'A batch cannot contain the same cell more than once.',
      });
    }
    seen.add(key);
  }
});
export type PatchDraftCellsRequest = z.infer<typeof patchDraftCellsRequestSchema>;

export const patchDraftCellsResponseSchema = z.object({
  submissionId: submissionIdSchema,
  cells: z.array(submissionCellSchema),
  updatedAt: z.string().datetime({ offset: true }),
});
export type PatchDraftCellsResponse = z.infer<typeof patchDraftCellsResponseSchema>;

export const submitSubmissionRequestSchema = z.object({
  submissionId: submissionIdSchema,
  comment: commentSchema.optional(),
});
export type SubmitSubmissionRequest = z.infer<typeof submitSubmissionRequestSchema>;

export const approveSubmissionRequestSchema = z.object({
  submissionId: submissionIdSchema,
  comment: commentSchema.optional(),
  onBehalfOf: actorSchema.optional(),
  signatureRef: z.string().trim().min(1).max(255).optional(),
});
export type ApproveSubmissionRequest = z.infer<typeof approveSubmissionRequestSchema>;

export const returnSubmissionRequestSchema = z.object({
  submissionId: submissionIdSchema,
  comment: commentSchema,
});
export type ReturnSubmissionRequest = z.infer<typeof returnSubmissionRequestSchema>;

export const submissionEventSchema = z.object({
  eventId: z.string().uuid(),
  submissionId: submissionIdSchema,
  fromState: submissionStateSchema.nullable(),
  toState: submissionStateSchema,
  actor: actorSchema,
  comment: z.string().nullable(),
  at: z.string().datetime({ offset: true }),
});

export const submissionActionResponseSchema = z.object({
  submission: submissionSummarySchema,
  event: submissionEventSchema,
});

export const submitSubmissionResponseSchema = submissionActionResponseSchema;
export const approveSubmissionResponseSchema = submissionActionResponseSchema;
export const returnSubmissionResponseSchema = submissionActionResponseSchema;

export type SubmissionActionResponse = z.infer<typeof submissionActionResponseSchema>;
export type SubmitSubmissionResponse = z.infer<typeof submitSubmissionResponseSchema>;
export type ApproveSubmissionResponse = z.infer<typeof approveSubmissionResponseSchema>;
export type ReturnSubmissionResponse = z.infer<typeof returnSubmissionResponseSchema>;
