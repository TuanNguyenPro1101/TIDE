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

export const issueSubmissionsRequestSchema = z.object({
  tvId: templateVersionIdSchema,
  periodId: periodIdSchema,
  scenarioId: scenarioIdSchema,
  hvId: z.string().uuid(),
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

export const progressStateCountSchema = z.object({
  state: submissionStateSchema,
  count: z.number().int().nonnegative(),
});
