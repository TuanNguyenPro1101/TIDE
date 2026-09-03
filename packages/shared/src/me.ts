import { z } from 'zod';

export const roleCodeSchema = z.enum(['PARENT_APPROVER', 'UNIT_APPROVER', 'UNIT_PREPARER']);
export type RoleCode = z.infer<typeof roleCodeSchema>;

export const meResponseSchema = z.object({
  displayName: z.string().nullable(),
  entityName: z.string().min(1),
  entityCode: z.string().min(1),
  roleCode: roleCodeSchema,
});

export type MeResponse = z.infer<typeof meResponseSchema>;
