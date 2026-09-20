import { z } from 'zod';

import { templateIssueSchema } from './binding';
import {
  entityIdSchema,
  entityCodeSchema,
  periodIdSchema,
  periodCodeSchema,
  scenarioIdSchema,
  submissionIdSchema,
  submissionFailureCodeSchema,
  consolidationReadinessSchema,
  submissionKindSchema,
  submissionStateSchema,
  submissionSummarySchema,
  templateVersionIdSchema,
} from './submission';
import { currencyCodeSchema } from './values';

const cellNameSchema = z.string().trim().min(1).max(255);
const cellRefSchema = z.string().trim().min(1).max(32);
const actorSchema = z.string().trim().min(1).max(255);
const commentSchema = z.string().trim().min(1).max(4_000);
export const periodGrainSchema = z.enum(['DAY', 'MONTH', 'QUARTER', 'YEAR']);
export type PeriodGrain = z.infer<typeof periodGrainSchema>;

const cellErrorSchema = z.object({
  kind: z.literal('error'),
  code: z.enum(['#REF!', '#DIV/0!', '#VALUE!', '#NAME?', '#N/A', '#NULL!', '#NUM!']),
});

/** Engine-neutral JSON value. No concrete spreadsheet engine crosses shared. */
export const materialisedCellValueSchema = z.union([
  z.number(),
  z.string(),
  z.boolean(),
  cellErrorSchema,
  z.null(),
]);
export type MaterialisedCellValue = z.infer<typeof materialisedCellValueSchema>;

export const materialisedCellAddressSchema = z.object({
  sheet: z.string().trim().min(1).max(255),
  row: z.number().int().nonnegative(),
  col: z.number().int().nonnegative(),
});

/** Structured binding metadata for the SPA's formula/source bar (D29). */
export const materialisedCellBindingSchema = z.object({
  indicatorId: z.string().uuid(),
  entityScope: z.enum(['SELF', 'PARENT', 'CHILDREN', 'SUBTREE']),
  periodOffset: z.number().int(),
  periodGrain: periodGrainSchema.nullable(),
  sourceType: z.enum(['INPUT', 'DERIVED', 'ADJUSTMENT', 'ROLLUP']).nullable(),
  componentKey: z.string().nullable(),
});
export type MaterialisedCellBinding = z.infer<typeof materialisedCellBindingSchema>;

export const materialisedCellSchema = z.object({
  addr: materialisedCellAddressSchema,
  formula: z.string().optional(),
  value: materialisedCellValueSchema,
  locked: z.boolean(),
  numberFormat: z.string().optional(),
  /**
   * Codes a MEMBER cell accepts, in catalogue order. Derived from the binding's
   * dimension at materialisation (M1c) — never authored, so `publishCellSchema`
   * carries no equivalent. The server still refuses an unknown code at submit.
   */
  vocabulary: z.array(z.string()).optional(),
  binding: materialisedCellBindingSchema.optional(),
});

export const materialisedWorkbookSchema = z.object({
  sheets: z.array(z.object({
    name: z.string().trim().min(1).max(255),
    cells: z.array(materialisedCellSchema),
  })),
  /** The materialised CellValueMap, represented as entries rather than object keys. */
  values: z.array(z.object({
    addr: materialisedCellAddressSchema,
    value: materialisedCellValueSchema,
  })),
  /** The materialised PlatformDataset Map, represented as stable key/value entries. */
  platformData: z.array(z.object({
    callKey: z.string().min(1),
    value: materialisedCellValueSchema,
  })),
});
export type MaterialisedWorkbook = z.infer<typeof materialisedWorkbookSchema>;

const publishBindingDirectionSchema = z.enum(['READ', 'WRITE']);
const publishBindingEntityScopeSchema = z.enum(['SELF', 'PARENT', 'CHILDREN', 'SUBTREE']);
const publishBindingInputModeSchema = z.enum([
  'INPUT_ONLY',
  'DERIVED_ONLY',
  'DERIVED_PLUS_ADJUSTMENT',
  'CALCULATED',
]);
const publishBindingSourceTypeSchema = z.enum(['INPUT', 'DERIVED', 'ADJUSTMENT', 'ROLLUP']).nullable();

/** The authoring wire shape is intentionally engine-neutral. */
const publishCellSchema = z.object({
  addr: materialisedCellAddressSchema,
  formula: z.string().optional(),
  value: materialisedCellValueSchema.optional(),
  locked: z.boolean().optional(),
  numberFormat: z.string().optional(),
});

const publishSheetSchema = z.object({
  name: cellNameSchema,
  cells: z.array(publishCellSchema),
  /** Zero-based authored widths; the grid auto-fits columns not listed here. */
  columnWidths: z.record(z.string().regex(/^\d+$/), z.number().finite().positive().max(2_000)).optional(),
});

const publishWorkbookDefinitionSchema = z.object({
  sheets: z.array(publishSheetSchema),
});

export const publishBindingDeclarationSchema = z.object({
  bindingId: z.string().uuid().optional(),
  sheetName: cellNameSchema,
  cellRef: cellRefSchema,
  direction: publishBindingDirectionSchema,
  indicatorId: z.string().uuid(),
  dimTupleId: z.string().uuid(),
  periodOffset: z.number().int().optional(),
  periodGrain: periodGrainSchema.optional(),
  entityScope: publishBindingEntityScopeSchema.optional(),
  inputMode: publishBindingInputModeSchema,
  sourceType: publishBindingSourceTypeSchema,
  componentKey: z.string().trim().min(1).max(255).nullable(),
  /** D24 — a nullable system dimension; omitted means currency-agnostic. */
  currencyCode: currencyCodeSchema.nullable().optional(),
  adjustmentReason: z.string().trim().min(1).max(4_000).nullable().optional(),
});
export type PublishBindingDeclaration = z.infer<typeof publishBindingDeclarationSchema>;

const publishBindingBandAxisDirectionSchema = z.enum(['ROW', 'COLUMN']);

export const publishBindingBandAxisSchema = z.discriminatedUnion('field', [
  z.object({
    direction: publishBindingBandAxisDirectionSchema,
    field: z.literal('periodOffset'),
    values: z.array(z.number().int()).min(1),
  }),
  z.object({
    direction: publishBindingBandAxisDirectionSchema,
    field: z.literal('currencyCode'),
    values: z.array(currencyCodeSchema.nullable()).min(1),
  }),
  z.object({
    direction: publishBindingBandAxisDirectionSchema,
    field: z.literal('indicatorId'),
    values: z.array(z.string().uuid()).min(1),
  }),
  z.object({
    direction: publishBindingBandAxisDirectionSchema,
    field: z.literal('dimTupleId'),
    values: z.array(z.string().uuid()).min(1),
  }),
]);

export const publishBindingBandSchema = z.object({
  sheetName: cellNameSchema,
  anchorCellRef: cellRefSchema,
  direction: publishBindingDirectionSchema,
  indicatorId: z.string().uuid(),
  dimTupleId: z.string().uuid(),
  periodOffset: z.number().int().optional(),
  periodGrain: periodGrainSchema.optional(),
  entityScope: publishBindingEntityScopeSchema.optional(),
  inputMode: publishBindingInputModeSchema,
  sourceType: publishBindingSourceTypeSchema,
  componentKey: z.string().trim().min(1).max(255).nullable(),
  /** D24 — a nullable system dimension; omitted means currency-agnostic. */
  currencyCode: currencyCodeSchema.nullable().optional(),
  adjustmentReason: z.string().trim().min(1).max(4_000).nullable().optional(),
  axes: z.array(publishBindingBandAxisSchema).min(1).max(3),
}).superRefine((band, context) => {
  const fields = band.axes.map((axis) => axis.field);
  if (new Set(fields).size !== fields.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['axes'],
      message: 'A band may vary each field at most once.',
    });
  }
});
export type PublishBindingBandAxis = z.infer<typeof publishBindingBandAxisSchema>;
export type PublishBindingBand = z.infer<typeof publishBindingBandSchema>;

/** The canonical authored source kept with a published template version. */
export const authoredTemplateDocumentSchema = z.object({
  sheets: z.array(publishSheetSchema),
  bindings: z.array(publishBindingDeclarationSchema).optional(),
  bands: z.array(publishBindingBandSchema).optional(),
}).passthrough();
export type AuthoredTemplateDocument = z.infer<typeof authoredTemplateDocumentSchema>;

/**
 * A publish request is the current hand-authored document shape: layout plus
 * bindings. `workbookFileId` is only for an already-mounted immutable file;
 * normal callers omit it and the API writes the workbook through its store.
 */
export const publishTemplateRequestSchema = z.object({
  def: publishWorkbookDefinitionSchema.optional(),
  sheets: z.array(publishSheetSchema).optional(),
  bindings: z.array(publishBindingDeclarationSchema).optional(),
  bands: z.array(publishBindingBandSchema).optional(),
  workbookFileId: z.string().trim().min(1).max(255).optional(),
}).passthrough().refine(
  (request) => request.def !== undefined || request.sheets !== undefined,
  { path: ['sheets'], message: 'A publish document must contain sheets or def.sheets.' },
);
export type PublishTemplateRequest = z.infer<typeof publishTemplateRequestSchema>;

export const templateIdSchema = z.string().uuid();

export const templateVersionStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'RETIRED']);
export type TemplateVersionStatus = z.infer<typeof templateVersionStatusSchema>;

// A generated result template is pinned to exactly one unit and one quarter
// (migration 0033, `template_version_issuance_scope`); null means the version
// carries no such pin and may be issued to any unit in the hierarchy.
export const templateVersionIssuanceScopeSchema = z.object({
  entityId: entityIdSchema,
  entityCode: entityCodeSchema,
  entityName: z.string().min(1),
  periodId: periodIdSchema,
  periodCode: periodCodeSchema,
});
export type TemplateVersionIssuanceScope = z.infer<typeof templateVersionIssuanceScopeSchema>;

export const templateVersionSummarySchema = z.object({
  tvId: templateVersionIdSchema,
  versionNo: z.number().int().positive().safe(),
  status: templateVersionStatusSchema,
  publishedAt: z.string().datetime({ offset: true }).nullable(),
  issuanceScope: templateVersionIssuanceScopeSchema.nullable(),
});
export type TemplateVersionSummary = z.infer<typeof templateVersionSummarySchema>;

export const templateSummarySchema = z.object({
  templateId: templateIdSchema,
  code: z.string().min(1),
  name: z.string().min(1),
  versions: z.array(templateVersionSummarySchema),
});
export type TemplateSummary = z.infer<typeof templateSummarySchema>;

export const templatesResponseSchema = z.object({
  templates: z.array(templateSummarySchema),
});
export type TemplatesResponse = z.infer<typeof templatesResponseSchema>;

export const createTemplateRequestSchema = z.object({
  code: z.string().trim().min(1).max(255),
  name: z.string().trim().min(1).max(255),
});
export type CreateTemplateRequest = z.infer<typeof createTemplateRequestSchema>;

export const templateVersionDocumentResponseSchema = z.object({
  tvId: templateVersionIdSchema,
  templateId: templateIdSchema,
  versionNo: z.number().int().positive().safe(),
  status: templateVersionStatusSchema,
  document: authoredTemplateDocumentSchema.nullable(),
});
export type TemplateVersionDocumentResponse = z.infer<typeof templateVersionDocumentResponseSchema>;

export const saveTemplateDocumentResponseSchema = z.object({
  tvId: templateVersionIdSchema,
  savedAt: z.string().datetime({ offset: true }),
});
export type SaveTemplateDocumentResponse = z.infer<typeof saveTemplateDocumentResponseSchema>;

/** Seed a new editable version from a published or retired authored version. */
export const createTemplateVersionRequestSchema = z.object({
  sourceVersionId: templateVersionIdSchema,
});
export type CreateTemplateVersionRequest = z.infer<typeof createTemplateVersionRequestSchema>;

export const createTemplateVersionResponseSchema = z.object({
  tvId: templateVersionIdSchema,
  templateId: templateIdSchema,
  versionNo: z.number().int().positive().safe(),
  status: z.literal('DRAFT'),
  document: authoredTemplateDocumentSchema,
});
export type CreateTemplateVersionResponse = z.infer<typeof createTemplateVersionResponseSchema>;

export const createTemplateResponseSchema = z.object({
  tvId: templateVersionIdSchema,
  templateId: templateIdSchema,
  versionNo: z.number().int().positive().safe(),
  status: z.literal('DRAFT'),
  document: authoredTemplateDocumentSchema,
});
export type CreateTemplateResponse = z.infer<typeof createTemplateResponseSchema>;

export const publishTemplateResponseSchema = z.object({
  tvId: templateVersionIdSchema,
  status: z.literal('PUBLISHED'),
  workbookFileId: z.string().min(1),
  bindingCount: z.number().int().nonnegative().safe(),
  platformCallCount: z.number().int().nonnegative().safe(),
});
export type PublishTemplateResponse = z.infer<typeof publishTemplateResponseSchema>;

export const objectiveResultRequestSchema = z.object({
  entityId: entityIdSchema,
  quarterPeriodId: periodIdSchema,
});
export type ObjectiveResultRequest = z.infer<typeof objectiveResultRequestSchema>;

export const objectiveResultResponseSchema = z.object({
  tvId: templateVersionIdSchema,
  status: z.literal('PUBLISHED'),
  workbookFileId: z.string().min(1),
  entityId: entityIdSchema,
  yearPeriodId: periodIdSchema,
  quarterPeriodId: periodIdSchema,
  objectiveCount: z.number().int().nonnegative().safe(),
  bindingCount: z.number().int().nonnegative().safe(),
});
export type ObjectiveResultResponse = z.infer<typeof objectiveResultResponseSchema>;

export const publishTemplateValidationResponseSchema = z.object({
  issues: z.array(templateIssueSchema),
});
export type PublishTemplateValidationResponse = z.infer<typeof publishTemplateValidationResponseSchema>;

/** D52 — the server-side adjustment context used by the typing-time guard. */
export const adjustmentSchema = z.object({
  sheetName: cellNameSchema,
  cellRef: cellRefSchema,
  originalValue: z.number().nullable(),
  draftValue: z.number().nullable(),
  draftReason: z.string().nullable(),
});
export type Adjustment = z.infer<typeof adjustmentSchema>;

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

export const submissionEventSchema = z.object({
  eventId: z.string().uuid(),
  submissionId: submissionIdSchema,
  fromState: submissionStateSchema.nullable(),
  toState: submissionStateSchema,
  actor: actorSchema,
  /** app_user.display_name, or null when the actor has no display name. */
  actorName: z.string().trim().min(1).nullable(),
  comment: commentSchema.nullable(),
  failureCode: submissionFailureCodeSchema.nullable(),
  at: z.string().datetime({ offset: true }),
});
export type SubmissionEvent = z.infer<typeof submissionEventSchema>;

export const submissionApprovalSchema = z.object({
  actor: actorSchema,
  /**
   * The approver's name from `app_user`. Null when the tenant has not filled
   * one in — readers fall back to `actor`, never to an empty string.
   */
  actorName: z.string().trim().min(1).nullable(),
  decision: z.enum(['APPROVED', 'RETURNED']),
  at: z.string().datetime({ offset: true }),
  onBehalfOf: actorSchema.nullable(),
  comment: commentSchema.nullable(),
  versionNo: z.number().int().positive().safe(),
  snapshotId: z.string().uuid().nullable(),
});
export type SubmissionApproval = z.infer<typeof submissionApprovalSchema>;

export const consolidationIncludedSchema = z.object({
  childSubmissionId: submissionIdSchema,
  entityId: entityIdSchema,
  entityCode: entityCodeSchema,
  versionNo: z.number().int().positive().safe(),
  state: submissionStateSchema,
  isCurrent: z.boolean(),
  stale: z.boolean(),
});
export type ConsolidationIncluded = z.infer<typeof consolidationIncludedSchema>;

export const consolidationMissingSchema = z.object({
  entityId: entityIdSchema,
  entityCode: entityCodeSchema,
  currentSubmissionId: submissionIdSchema.nullable(),
  currentState: submissionStateSchema.nullable(),
  currentVersionNo: z.number().int().positive().safe().nullable(),
});
export type ConsolidationMissing = z.infer<typeof consolidationMissingSchema>;

export const consolidationStateSchema = z.object({
  submissionId: submissionIdSchema,
  entityId: entityIdSchema,
  hierarchyVersionId: z.string().uuid(),
  state: submissionStateSchema,
  canRefresh: z.boolean(),
  stale: z.boolean(),
  readiness: consolidationReadinessSchema,
  eligibleCount: z.number().int().nonnegative(),
  approvedCount: z.number().int().nonnegative(),
  pinnedCount: z.number().int().nonnegative(),
  included: z.array(consolidationIncludedSchema),
  missing: z.array(consolidationMissingSchema),
});
export type ConsolidationState = z.infer<typeof consolidationStateSchema>;

export const submissionDetailSchema = z.object({
  submission: submissionSummarySchema,
  cells: z.array(submissionCellSchema),
  legalNextStates: z.array(submissionStateSchema),
  canEditCells: z.boolean(),
  /** The latest persisted event is needed for the first-paint return notice. */
  latestEvent: submissionEventSchema.nullable(),
  /** The immutable approval record is separate from the workflow event. */
  approval: submissionApprovalSchema.nullable(),
  consolidation: consolidationStateSchema.nullable(),
  /** The server's materialisation. The browser renders it and never rebuilds it (R-4). */
  workbook: materialisedWorkbookSchema,
  /** D52 — what the SPA needs to stop a changed adjustment before submit. */
  adjustments: z.array(adjustmentSchema),
  issues: z.array(templateIssueSchema),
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
  /** D28 fallback 5 — the retry identity is persisted as the submit event id. */
  idempotencyKey: z.string().uuid(),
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

export const reviseSubmissionRequestSchema = z.object({
  submissionId: submissionIdSchema,
  comment: commentSchema,
});
export type ReviseSubmissionRequest = z.infer<typeof reviseSubmissionRequestSchema>;

export const returnSubmissionRequestSchema = z.object({
  submissionId: submissionIdSchema,
  comment: commentSchema,
});
export type ReturnSubmissionRequest = z.infer<typeof returnSubmissionRequestSchema>;

/**
 * State-only transitions use one endpoint. SUBMITTED and APPROVED remain
 * accepted targets in the wire contract because they are legal map entries,
 * but the API reserves those targets for the submit and approve endpoints
 * whose domain rules do more than change state.
 */
export const transitionSubmissionRequestSchema = z.object({
  submissionId: submissionIdSchema,
  target: submissionStateSchema,
  comment: commentSchema.optional(),
});
export type TransitionSubmissionRequest = z.infer<typeof transitionSubmissionRequestSchema>;

export const submissionActionResponseSchema = z.object({
  submission: submissionSummarySchema,
  event: submissionEventSchema,
});
export const reviseSubmissionResponseSchema = submissionActionResponseSchema;

// A retry can discover that the original inline transaction already committed
// SUBMITTED before its idempotency claim finished. The state is still a
// successful response even when there is no new event to return.
export const submitSubmissionResponseSchema = z.object({
  submission: submissionSummarySchema,
  event: submissionEventSchema.nullable(),
});
// A non-final workflow route records an approval without changing the
// submission state. There is therefore no state-change event to return.
export const approveSubmissionResponseSchema = z.object({
  submission: submissionSummarySchema,
  event: submissionEventSchema.nullable(),
});
export const returnSubmissionResponseSchema = submissionActionResponseSchema;
export const transitionSubmissionResponseSchema = submissionActionResponseSchema;

export const submissionEventsResponseSchema = z.object({
  submissionId: submissionIdSchema,
  events: z.array(submissionEventSchema),
});

export const refreshConsolidationInputsRequestSchema = z.object({
  submissionId: submissionIdSchema,
});
export type RefreshConsolidationInputsRequest = z.infer<typeof refreshConsolidationInputsRequestSchema>;

export const refreshConsolidationInputsResponseSchema = z.object({
  consolidation: consolidationStateSchema,
});
export type RefreshConsolidationInputsResponse = z.infer<typeof refreshConsolidationInputsResponseSchema>;

export type SubmissionActionResponse = z.infer<typeof submissionActionResponseSchema>;
export type ReviseSubmissionResponse = z.infer<typeof reviseSubmissionResponseSchema>;
export type SubmitSubmissionResponse = z.infer<typeof submitSubmissionResponseSchema>;
export type ApproveSubmissionResponse = z.infer<typeof approveSubmissionResponseSchema>;
export type ReturnSubmissionResponse = z.infer<typeof returnSubmissionResponseSchema>;
export type TransitionSubmissionResponse = z.infer<typeof transitionSubmissionResponseSchema>;
export type SubmissionEventsResponse = z.infer<typeof submissionEventsResponseSchema>;

/**
 * Exports are deliberately a small async contract. The browser sends a
 * submission id and a format only; values are reconstructed from the pinned
 * fact/snapshot path on the server (R5, D18, D19).
 */
export const exportFormatSchema = z.enum(['XLSX', 'PDF']);
export type ExportFormat = z.infer<typeof exportFormatSchema>;

export const exportIdSchema = z.string().uuid();

export const exportStateSchema = z.enum(['QUEUED', 'RUNNING', 'DONE', 'FAILED', 'EXPIRED']);
export type ExportState = z.infer<typeof exportStateSchema>;

export const createExportRequestSchema = z.object({
  format: exportFormatSchema,
});
export type CreateExportRequest = z.infer<typeof createExportRequestSchema>;

export const createExportResponseSchema = z.object({
  exportId: exportIdSchema,
  state: exportStateSchema,
});
export type CreateExportResponse = z.infer<typeof createExportResponseSchema>;

export const exportStatusResponseSchema = z.object({
  exportId: exportIdSchema,
  submissionId: submissionIdSchema,
  format: exportFormatSchema,
  state: exportStateSchema,
  error: z.string().nullable(),
});
export type ExportStatusResponse = z.infer<typeof exportStatusResponseSchema>;
