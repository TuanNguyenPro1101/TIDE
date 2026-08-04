import { z } from 'zod';

export const apiErrorParamsSchema = z.record(z.unknown());
export type ApiErrorParams = z.infer<typeof apiErrorParamsSchema>;

/** API errors carry translation data, never a rendered user-facing sentence. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string().trim().min(1),
    messageKey: z.string().trim().min(1),
    params: apiErrorParamsSchema,
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
