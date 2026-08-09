import { z } from 'zod';

import { currencyCodeSchema, decimalStringSchema } from './values';
import { submissionIdSchema } from './submission';

export const cellHistorySourceTypeSchema = z.enum(['INPUT', 'DERIVED', 'ADJUSTMENT', 'ROLLUP']);
export type CellHistorySourceType = z.infer<typeof cellHistorySourceTypeSchema>;

export const cellHistoryRowSchema = z.object({
  factId: z.string().uuid(),
  value: decimalStringSchema,
  validFrom: z.string().datetime({ offset: true }),
  createdBy: z.string().min(1),
  reason: z.string().nullable(),
  isLive: z.boolean(),
});
export type CellHistoryRow = z.infer<typeof cellHistoryRowSchema>;

export const cellHistoryComponentSchema = z.object({
  sourceType: cellHistorySourceTypeSchema,
  componentKey: z.string().min(1),
  currencyCode: currencyCodeSchema,
  liveValue: decimalStringSchema.nullable(),
  rows: z.array(cellHistoryRowSchema),
});
export type CellHistoryComponent = z.infer<typeof cellHistoryComponentSchema>;

export const cellHistoryRequestSchema = z.object({
  sheetName: z.string().trim().min(1).max(255),
  cellRef: z.string().trim().min(1).max(32),
});
export type CellHistoryRequest = z.infer<typeof cellHistoryRequestSchema>;

export const cellHistoryResponseSchema = z.object({
  submissionId: submissionIdSchema,
  sheetName: z.string().min(1),
  cellRef: z.string().min(1),
  bindingId: z.string().uuid().nullable(),
  totalValue: decimalStringSchema.nullable(),
  currencyCode: currencyCodeSchema.nullable(),
  components: z.array(cellHistoryComponentSchema),
});
export type CellHistoryResponse = z.infer<typeof cellHistoryResponseSchema>;
