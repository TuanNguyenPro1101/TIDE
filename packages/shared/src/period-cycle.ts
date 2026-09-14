import { z } from 'zod';

import {
  entityIdSchema,
  periodIdSchema,
  scenarioIdSchema,
  submissionIdSchema,
  submissionKindSchema,
  submissionStateSchema,
  templateVersionIdSchema,
} from './submission';

export interface PeriodYearMonth {
  readonly year: number;
  readonly month: number;
}

/** Row used as a candidate for injected period captions; occupied cells win. */
export const PERIOD_HEADER_ROW = 1;

export type PeriodOffsetPair = readonly [col: number, periodOffset: number];

/** Choose one period offset for each visible column from binding metadata. */
export function periodOffsetsByColumn(pairs: readonly PeriodOffsetPair[]): ReadonlyMap<number, number> {
  const candidates = new Map<number, number[]>();
  for (const [col, periodOffset] of pairs) {
    if (col === 0) continue;
    const offsets = candidates.get(col) ?? [];
    offsets.push(periodOffset);
    candidates.set(col, offsets);
  }

  const result = new Map<number, number>();
  for (const [col, offsets] of candidates) {
    const preferred = offsets.filter((offset) => offset >= 0);
    const selectedOffsets = preferred.length > 0 ? preferred : offsets;
    const counts = new Map<number, number>();
    for (const offset of selectedOffsets) counts.set(offset, (counts.get(offset) ?? 0) + 1);
    const selected = [...counts.entries()].sort(([leftOffset, leftCount], [rightOffset, rightCount]) => (
      rightCount - leftCount || leftOffset - rightOffset
    ))[0]?.[0];
    if (selected !== undefined) result.set(col, selected);
  }
  return result;
}

/** Resolve a relative forecast offset without creating a display string. */
export function periodOffsetToYearMonth(periodCode: string, offset: number): PeriodYearMonth {
  if (!Number.isInteger(offset)) throw new Error('period offset must be an integer.');
  const match = /^(\d{4})-(\d{2})$/u.exec(periodCode.trim());
  const year = Number(match?.[1]);
  const month = Number(match?.[2]);
  if (match === null || month < 1 || month > 12) {
    throw new Error(`Invalid period code: ${periodCode}`);
  }

  const monthIndex = year * 12 + month - 1 + offset;
  const resolvedYear = Math.floor(monthIndex / 12);
  const resolvedMonth = monthIndex - resolvedYear * 12 + 1;
  if (resolvedYear < 1 || resolvedYear > 9999) {
    throw new Error(`Period offset is outside the supported calendar: ${periodCode} (${offset}).`);
  }
  return { year: resolvedYear, month: resolvedMonth };
}

export const issueSubmissionsRequestSchema = z.object({
  tvId: templateVersionIdSchema,
  periodId: periodIdSchema,
  scenarioId: scenarioIdSchema,
  hvId: z.string().uuid(),
  entityId: entityIdSchema.optional(),
});
export type IssueSubmissionsRequest = z.infer<typeof issueSubmissionsRequestSchema>;

export const issuedSubmissionSchema = z.object({
  submissionId: submissionIdSchema,
  entityId: entityIdSchema,
  kind: submissionKindSchema,
  state: z.literal('DRAFT'),
  dueAt: z.string().datetime({ offset: true }),
});

export const skippedIssuanceSchema = z.object({
  entityId: entityIdSchema,
  kind: submissionKindSchema,
  reason: z.literal('ALREADY_ISSUED'),
});

export const issueSubmissionsResponseSchema = z.object({
  issued: z.array(issuedSubmissionSchema),
  skipped: z.array(skippedIssuanceSchema),
});
export type IssueSubmissionsResponse = z.infer<typeof issueSubmissionsResponseSchema>;

export const issuedPeriodOptionSchema = z.object({
  periodId: periodIdSchema,
  code: z.string().min(1),
  scenarioId: scenarioIdSchema,
  issuedAt: z.string().datetime({ offset: true }),
  hasApprovedData: z.boolean(),
});

export const issuancePeriodsResponseSchema = z.object({
  periods: z.array(issuedPeriodOptionSchema),
});
export type IssuancePeriodsResponse = z.infer<typeof issuancePeriodsResponseSchema>;

export const progressStateCountSchema = z.object({
  state: submissionStateSchema,
  count: z.number().int().nonnegative(),
});

export const issuanceProgressRequestSchema = z.object({
  periodId: periodIdSchema,
  scenarioId: scenarioIdSchema,
});
export type IssuanceProgressRequest = z.infer<typeof issuanceProgressRequestSchema>;

export const progressEventSchema = z.object({
  actor: z.string().min(1),
  /** app_user.display_name, or null when the actor has no display name. */
  actorName: z.string().trim().min(1).nullable(),
  at: z.string().datetime({ offset: true }),
});

export const issuanceProgressItemSchema = z.object({
  submissionId: submissionIdSchema,
  entityId: entityIdSchema,
  entityCode: z.string().min(1),
  entityName: z.string().min(1),
  templateCode: z.string().min(1),
  templateName: z.string().min(1),
  kind: submissionKindSchema,
  state: submissionStateSchema,
  dueAt: z.string().datetime({ offset: true }).nullable(),
  workingDaysRemaining: z.number().int().nullable(),
  lastEvent: progressEventSchema.nullable(),
});

export const issuanceProgressResponseSchema = z.object({
  periodId: periodIdSchema,
  scenarioId: scenarioIdSchema,
  items: z.array(issuanceProgressItemSchema),
  summary: z.array(progressStateCountSchema),
});
export type IssuanceProgressResponse = z.infer<typeof issuanceProgressResponseSchema>;
