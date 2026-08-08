import { z } from 'zod';

export * from './api-contract';
export * from './binding';
export * from './component-registry';
export * from './errors';
export * from './opening-balance';
export * from './submission';
export * from './values';

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string().min(1),
  version: z.string().min(1),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

const exportS3EndpointSchema = z.string().url()
  .superRefine((value, context) => {
    const endpoint = new URL(value);
    if (endpoint.protocol !== 'http:' && endpoint.protocol !== 'https:') {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'EXPORT_S3_ENDPOINT must use http or https.',
      });
    }
    if (endpoint.username || endpoint.password) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'EXPORT_S3_ENDPOINT must not contain credentials.',
      });
    }
    if (endpoint.pathname !== '/' || endpoint.search || endpoint.hash) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'EXPORT_S3_ENDPOINT must be an origin without a path or query.',
      });
    }
  })
  .transform((value) => {
    const endpoint = new URL(value);
    return {
      host: endpoint.hostname,
      port: endpoint.port ? Number(endpoint.port) : endpoint.protocol === 'https:' ? 443 : 80,
      useSSL: endpoint.protocol === 'https:',
    } as const;
  });

export type ExportS3Endpoint = z.infer<typeof exportS3EndpointSchema>;

export const apiEnvironmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  PORT: z.coerce.number().int().min(1).max(65_535),
  DATABASE_URL: z.string().min(1),
  KEYCLOAK_ISSUER_URL: z.string().url(),
  KEYCLOAK_AUDIENCE: z.string().min(1),
  /** Where immutable published workbook JSON is mounted; it is not export storage. */
  WORKBOOK_DIRECTORY: z.string().min(1).default('./var/workbooks'),
  /** Completed export objects are retained for this many days. */
  EXPORT_RETENTION_DAYS: z.coerce.number().int().positive().default(30),
  /** Required only by the local filesystem export driver. */
  EXPORT_DIRECTORY: z.string().min(1).optional(),
  EXPORT_STORAGE_DRIVER: z.enum(['filesystem', 'minio']).default('filesystem'),
  EXPORT_S3_ENDPOINT: exportS3EndpointSchema.optional(),
  EXPORT_S3_BUCKET: z.string().min(1).optional(),
  EXPORT_S3_REGION: z.string().min(1).optional(),
  EXPORT_S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  EXPORT_S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
}).superRefine((environment, context) => {
  if (environment.EXPORT_STORAGE_DRIVER === 'filesystem') {
    if (environment.EXPORT_DIRECTORY === undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['EXPORT_DIRECTORY'],
        message: 'EXPORT_DIRECTORY is required when EXPORT_STORAGE_DRIVER=filesystem.',
      });
    }
    return;
  }

  const required = [
    ['EXPORT_S3_ENDPOINT', environment.EXPORT_S3_ENDPOINT],
    ['EXPORT_S3_BUCKET', environment.EXPORT_S3_BUCKET],
    ['EXPORT_S3_ACCESS_KEY_ID', environment.EXPORT_S3_ACCESS_KEY_ID],
    ['EXPORT_S3_SECRET_ACCESS_KEY', environment.EXPORT_S3_SECRET_ACCESS_KEY],
  ] as const;
  for (const [name, value] of required) {
    if (value === undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: [name],
        message: `${name} is required when EXPORT_STORAGE_DRIVER=minio.`,
      });
    }
  }
});

export type ApiEnvironment = z.infer<typeof apiEnvironmentSchema>;
