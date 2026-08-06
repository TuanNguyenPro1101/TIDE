import { z } from 'zod';

export * from './api-contract';
export * from './binding';
export * from './errors';
export * from './submission';
export * from './values';

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string().min(1),
  version: z.string().min(1),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const apiEnvironmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  PORT: z.coerce.number().int().min(1).max(65_535),
  DATABASE_URL: z.string().min(1),
  KEYCLOAK_ISSUER_URL: z.string().url(),
  KEYCLOAK_AUDIENCE: z.string().min(1),
  /** Where published workbook JSON lives until the IFileStore MinIO adapter exists. */
  WORKBOOK_DIRECTORY: z.string().min(1).default('./var/workbooks'),
  /** Separate writable seam for generated files; never shares published workbooks. */
  EXPORT_DIRECTORY: z.string().min(1).default('./var/exports'),
});

export type ApiEnvironment = z.infer<typeof apiEnvironmentSchema>;
