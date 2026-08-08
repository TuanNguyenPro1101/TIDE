import { z } from 'zod';

const componentKeySchema = z.string().trim().min(1).max(255);

export const indicatorComponentRegistrationSchema = z.object({
  tenantId: z.string().uuid(),
  components: z.array(z.object({
    indicatorId: z.string().uuid(),
    componentKey: componentKeySchema,
    name: z.string().trim().min(1).max(255),
  })).min(1).max(10_000),
});

export type IndicatorComponentRegistration = z.infer<typeof indicatorComponentRegistrationSchema>;
