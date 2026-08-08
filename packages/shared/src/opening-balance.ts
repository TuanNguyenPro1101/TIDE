import { z } from 'zod';

import { decimalStringSchema } from './values';

const openingBalanceReasonSchema = z.string().trim().min(1).max(4_000);

/** One initial INPUT component at a fully declared fact coordinate. */
export const openingBalanceEntrySchema = z.object({
  entityId: z.string().uuid(),
  periodId: z.string().uuid(),
  indicatorId: z.string().uuid(),
  scenarioId: z.string().uuid(),
  dimTupleId: z.string().uuid(),
  fiscalYear: z.number().int().min(1).max(9_999),
  value: decimalStringSchema,
  currencyCode: z.string().trim().regex(/^[A-Z]{3}$/),
  validFrom: z.string().datetime({ offset: true }),
  reason: openingBalanceReasonSchema,
});
export type OpeningBalanceEntry = z.infer<typeof openingBalanceEntrySchema>;

/**
 * A single-tenant controlled load. The loader fixes source_type to INPUT and
 * leaves submission/snapshot provenance empty because this is pre-submission
 * opening data; the audit row carries the actor for the load.
 */
export const openingBalanceLoadSchema = z.object({
  tenantId: z.string().uuid(),
  actor: z.string().trim().min(1).max(255),
  approvedBy: z.string().trim().min(1).max(255),
  entries: z.array(openingBalanceEntrySchema).min(1).max(10_000),
});
export type OpeningBalanceLoad = z.infer<typeof openingBalanceLoadSchema>;
