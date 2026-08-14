import { z } from 'zod';

import { periodIdSchema, scenarioIdSchema } from './submission';

const decimalStringSchema = z.string().regex(/^-?\d+(?:\.\d+)?$/);

export const liquidityReportRequestSchema = z.object({
  periodId: periodIdSchema,
  scenarioId: scenarioIdSchema,
  entityId: z.string().uuid().optional(),
});

export const liquidityReportMoneySchema = z.object({
  valueNum: decimalStringSchema,
  currencyCode: z.string().trim().min(1),
});

export const liquidityReportPeriodSchema = z.object({
  periodId: periodIdSchema,
  code: z.string().trim().min(1),
  periodOffset: z.number().int().nonnegative(),
});

export const liquidityReportMetricSchema = liquidityReportMoneySchema.nullable();

export const liquidityReportValueSchema = z.object({
  periodId: periodIdSchema,
  closingBalance: liquidityReportMetricSchema,
  minimumBuffer: liquidityReportMetricSchema,
  fundingNeed: liquidityReportMetricSchema,
});

export const liquidityReportRowSchema = z.object({
  entityId: z.string().uuid(),
  entityCode: z.string().trim().min(1),
  entityName: z.string().trim().min(1),
  status: z.enum(['REPORTED', 'NOT_REPORTED']),
  values: z.array(liquidityReportValueSchema),
});

export const liquidityReportTotalSchema = z.object({
  periodId: periodIdSchema,
  fundingNeed: liquidityReportMetricSchema,
});

export const liquidityReportResponseSchema = z.object({
  periodId: periodIdSchema,
  scenarioId: scenarioIdSchema,
  periods: z.array(liquidityReportPeriodSchema),
  rows: z.array(liquidityReportRowSchema),
  totals: z.array(liquidityReportTotalSchema),
});

export type LiquidityReportRequest = z.infer<typeof liquidityReportRequestSchema>;
export type LiquidityReportMoney = z.infer<typeof liquidityReportMoneySchema>;
export type LiquidityReportResponse = z.infer<typeof liquidityReportResponseSchema>;
