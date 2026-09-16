import { z } from 'zod';

export * from './api-contract';
export * from './administration';
export * from './binding';
export * from './catalogue';
export * from './cell-history';
export * from './component-registry';
export * from './errors';
export * from './opening-balance';
export * from './objective-report';
export * from './period-cycle';
export * from './liquidity-report';
export * from './me';
export * from './submission';
export * from './values';

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string().min(1),
  version: z.string().min(1),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

// `startup` is the boot fact; `heartbeat` is the runtime one, a second
// dimension rather than an overload of the first. `backlog` is the cached
// sample from the same heartbeat call, null before the first sample. Nothing
// here gates readiness — `status` still turns only on the database and
// `submitQueue.startup === 'connected'`.
const queueHealthSchema = z.object({
  startup: z.enum(['starting', 'connected', 'unavailable']),
  heartbeat: z.enum(['ok', 'failed', 'unknown']),
  backlog: z.object({
    queuedCount: z.number().int().nonnegative(),
    activeCount: z.number().int().nonnegative(),
    readyCount: z.number().int().nonnegative(),
    deferredCount: z.number().int().nonnegative(),
  }).nullable(),
});

export const apiReadinessResponseSchema = z.object({
  status: z.enum(['ready', 'not_ready']), service: z.string().min(1), version: z.string().min(1),
  checks: z.object({
    database: z.object({ state: z.enum(['ok', 'failed']) }),
    submitQueue: queueHealthSchema,
    exportQueue: queueHealthSchema,
  }),
});

export type ApiReadinessResponse = z.infer<typeof apiReadinessResponseSchema>;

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
  /** Filesystem fallback for immutable published workbook JSON. */
  WORKBOOK_DIRECTORY: z.string().min(1).default('./var/workbooks'),
  WORKBOOK_STORAGE_DRIVER: z.enum(['filesystem', 'minio']).default('filesystem'),
  /** Published workbooks have a separate lifecycle from completed exports. */
  WORKBOOK_S3_BUCKET: z.string().min(1).optional(),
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
  /** D28 fallback 3 — sized from the D1 spike; queue work above this ceiling. */
  SUBMIT_MAX_CONCURRENT_RECALCULATIONS: z.coerce.number().int().positive().default(2),
  /** Maximum connections in the API-owned database pool. */
  DATABASE_MAX_CONNECTIONS: z.coerce.number().int().positive().default(10),
  /**
   * Base interval between submit-queue worker polls, in seconds. pg-boss
   * asserts this is at least 0.5 (`attorney.js:498`); rejecting it here fails
   * boot with a named variable instead of a library assertion.
   */
  SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS: z.coerce.number().min(0.5).default(2),
  /** Enable PostgreSQL LISTEN/NOTIFY wakeups for the submit queue. */
  SUBMIT_QUEUE_NOTIFY: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  /** Number of submit jobs fetched by one worker callback. */
  SUBMIT_QUEUE_BATCH_SIZE: z.coerce.number().int().positive().default(1),
  /**
   * Base interval between export-queue worker polls, in seconds. pg-boss
   * asserts this is at least 0.5 (`attorney.js:498`); rejecting it here fails
   * boot with a named variable instead of a library assertion. The schema
   * default matches pg-boss's own 2 s — the deployment overrides it to 0.5.
   */
  EXPORT_QUEUE_POLLING_INTERVAL_SECONDS: z.coerce.number().min(0.5).default(2),
  /** Enable PostgreSQL LISTEN/NOTIFY wakeups for the export queue. */
  EXPORT_QUEUE_NOTIFY: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  /** Number of export jobs fetched by one worker callback. */
  EXPORT_QUEUE_BATCH_SIZE: z.coerce.number().int().positive().default(1),
  /**
   * Maximum connections in each pg-boss client's own pool. pg-boss passes its
   * whole config object to `new pg.Pool`, so a `max` set in the constructor
   * options reaches the pool. Without it node-postgres applies its own `max: 10`
   * — so 10 is the value already in force today, named here so a DBA can see it
   * and PTSC can provision `R × (application + submit-queue + export-queue)`.
   */
  SUBMIT_QUEUE_MAX_CONNECTIONS: z.coerce.number().int().positive().default(10),
  EXPORT_QUEUE_MAX_CONNECTIONS: z.coerce.number().int().positive().default(10),
  /**
   * D28 fallback 4 — when to stop waiting, which is **not** the performance
   * budget. §5b's `< 3s, p95 < 2s` is the number we measure against and must
   * never loosen; this is the point at which a request is handed to the queue
   * and the user is told so.
   *
   * They were the same number until 2026-08-17 and that conflated two things.
   * The demo form is 101 bindings and takes 761 ms on an M4; the same form
   * tripped a 3,000 ms timeout inside the delivery cluster on its first run,
   * so ordinary slowness on modest hardware was being treated as pathology.
   * A user will wait several seconds for a submit; what this must catch is a
   * workbook that is genuinely too big to answer inline.
   */
  SUBMIT_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
}).superRefine((environment, context) => {
  if (environment.EXPORT_STORAGE_DRIVER === 'filesystem') {
    if (environment.EXPORT_DIRECTORY === undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['EXPORT_DIRECTORY'],
        message: 'EXPORT_DIRECTORY is required when EXPORT_STORAGE_DRIVER=filesystem.',
      });
    }
  }

  if (environment.WORKBOOK_STORAGE_DRIVER === 'minio' && environment.WORKBOOK_S3_BUCKET === undefined) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['WORKBOOK_S3_BUCKET'],
      message: 'WORKBOOK_S3_BUCKET is required when WORKBOOK_STORAGE_DRIVER=minio.',
    });
  }

  const needsS3Connection = environment.EXPORT_STORAGE_DRIVER === 'minio'
    || environment.WORKBOOK_STORAGE_DRIVER === 'minio';
  if (needsS3Connection) {
    const required = [
      ['EXPORT_S3_ENDPOINT', environment.EXPORT_S3_ENDPOINT],
      ['EXPORT_S3_ACCESS_KEY_ID', environment.EXPORT_S3_ACCESS_KEY_ID],
      ['EXPORT_S3_SECRET_ACCESS_KEY', environment.EXPORT_S3_SECRET_ACCESS_KEY],
    ] as const;
    for (const [name, value] of required) {
      if (value === undefined) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [name],
          message: `${name} is required when an S3 storage driver is enabled.`,
        });
      }
    }
  }

  if (environment.EXPORT_STORAGE_DRIVER === 'minio' && environment.EXPORT_S3_BUCKET === undefined) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['EXPORT_S3_BUCKET'],
      message: 'EXPORT_S3_BUCKET is required when EXPORT_STORAGE_DRIVER=minio.',
    });
  }
});

export type ApiEnvironment = z.infer<typeof apiEnvironmentSchema>;
