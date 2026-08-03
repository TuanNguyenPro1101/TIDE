import { apiEnvironmentSchema, type ApiEnvironment } from '@tide/shared';

export function loadEnvironment(environment: NodeJS.ProcessEnv = process.env): ApiEnvironment {
  const parsed = apiEnvironmentSchema.safeParse(environment);

  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid API environment: ${details}`);
  }

  return parsed.data;
}
