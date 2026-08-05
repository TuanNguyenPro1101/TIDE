import { z } from 'zod';

/** Pinned inputs for one server-side materialisation (D41). */
export const evalContextSchema = z.object({
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'today must be an ISO date.'),
}).passthrough();

export type EvalContext = z.infer<typeof evalContextSchema>;

export const templateIssueSeveritySchema = z.enum(['ERROR', 'WARNING', 'INFO']);
export type TemplateIssueSeverity = z.infer<typeof templateIssueSeveritySchema>;

/** Issues carry render keys and params, never display sentences (D29). */
export const templateIssueSchema = z.object({
  issueId: z.string().uuid().nullable().optional(),
  tvId: z.string().uuid().nullable().optional(),
  severity: templateIssueSeveritySchema,
  code: z.string().min(1),
  sheetName: z.string().nullable(),
  cellRef: z.string().nullable(),
  messageKey: z.string().min(1),
  params: z.record(z.string(), z.unknown()),
  detectedAt: z.string().datetime({ offset: true }).nullable().optional(),
});

export type TemplateIssue = z.infer<typeof templateIssueSchema>;
