import { z } from 'zod';

export const meResponseSchema = z.object({
  displayName: z.string().nullable(),
  entityName: z.string().min(1),
  entityCode: z.string().min(1),
  roleCode: z.string().min(1),
});

export type MeResponse = z.infer<typeof meResponseSchema>;
