import { z } from 'zod';

import {
  entityIdSchema,
  periodIdSchema,
  scenarioIdSchema,
  submissionStateSchema,
} from './submission';

export const objectiveStatusCodes = [
  'Đạt',
  'Chưa đánh giá',
  'Đang thực hiện',
  'Không đạt',
  'Chưa thực hiện',
  'Đã hoàn thành',
] as const;

export const objectiveStatusCodeSchema = z.enum(objectiveStatusCodes);
export type ObjectiveStatusCode = z.infer<typeof objectiveStatusCodeSchema>;

export const objectiveStatusCountSchema = z.object({
  statusCode: objectiveStatusCodeSchema,
  count: z.number().int().safe().nonnegative(),
});

const objectiveStatusCountsSchema = z.array(objectiveStatusCountSchema)
  .length(objectiveStatusCodes.length)
  .superRefine((counts, context) => {
    const seen = new Set(counts.map((count) => count.statusCode));
    if (seen.size !== objectiveStatusCodes.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'statusCounts must contain each status exactly once',
      });
    }
  });

export type ObjectiveStatusCount = z.infer<typeof objectiveStatusCountSchema>;

const linkedPercentSchema = z.number().finite().min(0).max(100).nullable();

export const objectiveReportSummarySchema = z.object({
  objectiveCount: z.number().int().safe().nonnegative(),
  linkedObjectiveCount: z.number().int().safe().nonnegative(),
  linkedPercent: linkedPercentSchema,
  statusCounts: objectiveStatusCountsSchema,
});
export type ObjectiveReportSummary = z.infer<typeof objectiveReportSummarySchema>;

export const objectiveReportRequestSchema = z.object({
  periodId: periodIdSchema,
  scenarioId: scenarioIdSchema,
  entityId: entityIdSchema.optional(),
});
export type ObjectiveReportRequest = z.infer<typeof objectiveReportRequestSchema>;

export const objectiveReportEntityRowSchema = objectiveReportSummarySchema.extend({
  entityId: entityIdSchema,
  entityCode: z.string().trim().min(1),
  entityName: z.string().trim().min(1),
});
export type ObjectiveReportEntityRow = z.infer<typeof objectiveReportEntityRowSchema>;

export const objectiveReportAttentionItemSchema = z.object({
  entityId: entityIdSchema,
  entityCode: z.string().trim().min(1),
  entityName: z.string().trim().min(1),
  objectiveCode: z.string().trim().min(1),
  measure: z.string().trim().min(1),
  statusCode: z.enum(['Không đạt', 'Chưa đánh giá']),
  quarterResult: z.string().nullable(),
  explanation: z.string().nullable(),
});
export type ObjectiveReportAttentionItem = z.infer<typeof objectiveReportAttentionItemSchema>;

export const objectiveReportPendingEntitySchema = z.object({
  entityId: entityIdSchema,
  entityCode: z.string().trim().min(1),
  entityName: z.string().trim().min(1),
  reason: z.enum(['NOT_SUBMITTED', 'NOT_APPROVED']),
  currentState: submissionStateSchema.nullable(),
});
export type ObjectiveReportPendingEntity = z.infer<typeof objectiveReportPendingEntitySchema>;

export const objectiveReportResponseSchema = z.object({
  periodId: periodIdSchema,
  periodCode: z.string().trim().min(1),
  scenarioId: scenarioIdSchema,
  summary: objectiveReportSummarySchema,
  rows: z.array(objectiveReportEntityRowSchema),
  attention: z.array(objectiveReportAttentionItemSchema),
  pending: z.array(objectiveReportPendingEntitySchema),
});
export type ObjectiveReportResponse = z.infer<typeof objectiveReportResponseSchema>;
