import { Injectable, Inject } from '@nestjs/common';
import type { ConstructorOptions, Job, JobWithMetadata, StopOptions } from 'pg-boss' with { 'resolution-mode': 'import' };

import { JsonLogger } from '../json.logger';
import { isLivePgBossJob } from '../queue/job-state';
import {
  QUEUE_HEARTBEAT_INTERVAL_MS,
  QUEUE_START_MAX_ATTEMPTS,
  startWithRetry,
  toQueueStartStatus,
  type QueueBacklog,
  type QueueHealth,
  type QueueHeartbeat,
  type QueueStartStatus,
} from '../queue/start-retry';
import type { RenderDriftVerification } from '../submission/render-drift.service';
import { ExportError } from './export.errors';
import type { ExportFileStore, ExportGenerator, ExportJob, ExportRepositoryFactory } from './types';

export const EXPORT_QUEUE_DATABASE_URL = Symbol('EXPORT_QUEUE_DATABASE_URL');
export const EXPORT_REPOSITORY_FACTORY = Symbol('EXPORT_REPOSITORY_FACTORY');
export const EXPORT_GENERATORS = Symbol('EXPORT_GENERATORS');
export const EXPORT_FILE_STORE = Symbol('EXPORT_FILE_STORE');
export const EXPORT_RETENTION_DAYS = Symbol('EXPORT_RETENTION_DAYS');
export const EXPORT_QUEUE_MAX_CONNECTIONS = Symbol('EXPORT_QUEUE_MAX_CONNECTIONS');
export const EXPORT_QUEUE_DRAIN_CONFIGURATION = Symbol('EXPORT_QUEUE_DRAIN_CONFIGURATION');
export const EXPORT_QUEUE_NAME = 'tide-export-xlsx';
// pg-boss defaults `application_name` to the bare string `pgboss`; a supplied
// name wins. The `pgboss-` prefix keeps the five `LIKE 'pgboss%'` guards
// counting this pool. Paired with `pgboss-submit` in submit-queue.service.ts.
export const EXPORT_QUEUE_APPLICATION_NAME = 'pgboss-export';
export const EXPORT_RETENTION_QUEUE_NAME = 'tide-export-retention';
const EXPORT_RETENTION_CRON = '0 3 * * *';
/**
 * Quiet hours where the users are, not where the server thinks it is.
 * pg-boss schedules in UTC unless told otherwise, so `0 3 * * *` fires at
 * 10:00 in Vietnam — mid-morning, and mid-morning at period close is the
 * busiest the system ever gets. The whole point of 03:00 is that nobody is
 * working; naming the zone is what makes that true.
 */
const EXPORT_RETENTION_TIMEZONE = 'Asia/Ho_Chi_Minh';

/**
 * D7-GAP — the nightly re-verification of every approved render (0025).
 *
 * It rides this boss rather than opening its own. A second pg-boss client is a
 * second connection pool, and the deployed envelope is a committed formula
 * (`R × 30`, `deploy/database-roles.md`); a housekeeping job is not worth
 * moving it. The retention queue already established that this client hosts
 * scheduled work that is not an export.
 *
 * 03:30 rather than 03:00 so the two nightly jobs do not start together: this
 * one loads the calc engine and re-renders every approved submission, and the
 * point of quiet hours is that nothing else is competing.
 */
export const RENDER_DRIFT_QUEUE_NAME = 'tide-render-drift';
const RENDER_DRIFT_CRON = '30 3 * * *';
const RENDER_DRIFT_TIMEZONE = EXPORT_RETENTION_TIMEZONE;
export const RENDER_DRIFT_VERIFIER = Symbol('RENDER_DRIFT_VERIFIER');

// Mirrors the submit queue (`submit-queue.service.ts:34-39`). A boot-only
// reconcile leaves an export whose worker died after start stuck QUEUED/RUNNING
// until the pod restarts; a periodic run closes that.
export const EXPORT_RECONCILE_INTERVAL_MS = 60_000;
// `create()` writes the export_request row and then enqueues, in two separate
// commits (`application.service.ts:39` then `:50`). A reconcile tick landing
// between them sees a QUEUED row with no live job. Keep a just-requested export
// out of worker-loss recovery for two scans so a normal handoff is not failed.
export const EXPORT_HANDOFF_GRACE_MS = EXPORT_RECONCILE_INTERVAL_MS * 2;

export type ExportQueueDrainConfiguration = {
  readonly pollingIntervalSeconds: number;
  readonly notify: boolean;
  readonly batchSize: number;
};

type RetentionJob = Record<string, never>;
type BossJob<T> = Job<T>;

function exportErrorDetails(error: unknown): {
  readonly errorName: string;
  readonly errorMessage: string;
  readonly errorStack: string | null;
} {
  if (error instanceof Error) {
    return {
      errorName: error.name,
      errorMessage: error.message,
      errorStack: error.stack ?? null,
    };
  }
  return {
    errorName: typeof error,
    errorMessage: String(error),
    errorStack: null,
  };
}

function exportJobKey(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const value = data as { readonly tenantId?: unknown; readonly exportId?: unknown };
  if (typeof value.tenantId !== 'string' || value.tenantId.length === 0) return undefined;
  if (typeof value.exportId !== 'string' || value.exportId.length === 0) return undefined;
  return `${value.tenantId}:${value.exportId}`;
}

interface BossClient {
  on(event: string, listener: (value: unknown) => void): void;
  start(): Promise<BossClient>;
  stop(options?: StopOptions): Promise<void>;
  createQueue(name: string, options?: { readonly notify?: boolean }): Promise<void>;
  // createQueue's SQL ends `ON CONFLICT DO NOTHING` (pg-boss/dist/plans.js:523),
  // so on any database where the queue already exists `notify` is silently
  // discarded. updateQueue is what actually applies it.
  updateQueue(name: string, options?: { readonly notify?: boolean }): Promise<void>;
  getQueue(name: string): Promise<{
    readonly queuedCount: number;
    readonly activeCount: number;
    readonly readyCount: number;
    readonly deferredCount: number;
  } | null>;
  work<T>(name: string, handler: (jobs: BossJob<T>[]) => Promise<void>): Promise<string>;
  work<T>(
    name: string,
    options: { readonly pollingIntervalSeconds: number; readonly batchSize: number },
    handler: (jobs: BossJob<T>[]) => Promise<void>,
  ): Promise<string>;
  findJobs<T>(name: string): Promise<JobWithMetadata<T>[]>;
  send(name: string, data: ExportJob, options: { readonly retryLimit: number }): Promise<string | null>;
  schedule(
    name: string,
    cron: string,
    data?: object | null,
    options?: { readonly tz?: string },
  ): Promise<void>;
}

interface BossModule {
  readonly default?: new (options: ConstructorOptions) => BossClient;
  readonly PgBoss?: new (options: ConstructorOptions) => BossClient;
}

/**
 * One pg-boss job type owns the whole export lifecycle. The HTTP process also
 * consumes it, so a separate worker deployment is not needed for this round.
 */
@Injectable()
export class ExportQueueService {
  private boss: BossClient | undefined;
  private startPromise: Promise<void> | undefined;
  private reconciliationTimer: ReturnType<typeof setInterval> | undefined;
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private heartbeat: QueueHeartbeat = 'unknown';
  // Logged like `lastError`, and like it never serialised into the response body.
  private heartbeatError: string | null = null;
  private backlog: QueueBacklog | null = null;
  private queueStatus: QueueStartStatus = toQueueStartStatus('unavailable', 0, null);

  constructor(
    @Inject(EXPORT_QUEUE_DATABASE_URL)
    private readonly databaseUrl: string,
    @Inject(EXPORT_REPOSITORY_FACTORY)
    private readonly repositoryFactory: ExportRepositoryFactory,
    @Inject(EXPORT_GENERATORS)
    private readonly generators: ReadonlyMap<import('@tide/shared').ExportFormat, ExportGenerator>,
    @Inject(EXPORT_FILE_STORE)
    private readonly fileStore: ExportFileStore,
    @Inject(EXPORT_RETENTION_DAYS)
    private readonly retentionDays: number,
    @Inject(JsonLogger)
    private readonly logger: JsonLogger,
    @Inject(EXPORT_QUEUE_DRAIN_CONFIGURATION)
    private readonly drainConfiguration: ExportQueueDrainConfiguration,
    @Inject(EXPORT_QUEUE_MAX_CONNECTIONS)
    private readonly maxConnections: number,
    @Inject(RENDER_DRIFT_VERIFIER)
    private readonly renderDriftVerifier: RenderDriftVerification,
  ) {}

  getStatus(): QueueStartStatus {
    return { ...this.queueStatus };
  }

  getHealth(): QueueHealth {
    return {
      startup: this.queueStatus.state,
      heartbeat: this.heartbeat,
      backlog: this.backlog === null ? null : { ...this.backlog },
    };
  }

  /**
   * A real round trip through the boss client — `getQueue` resolves with the
   * backlog counts (one call for B2.3 and B2.4) or throws / returns null when
   * the client is unhealthy. Samples the worked queue only; the retention queue
   * is a once-a-day cron whose backlog carries no operational signal. Nothing
   * gates on this.
   */
  private async sampleHeartbeat(boss: BossClient): Promise<void> {
    try {
      const queue = await boss.getQueue(EXPORT_QUEUE_NAME);
      if (queue === null) {
        throw new Error(`pg-boss has no queue named ${EXPORT_QUEUE_NAME}`);
      }
      this.heartbeat = 'ok';
      this.heartbeatError = null;
      this.backlog = {
        queuedCount: queue.queuedCount,
        activeCount: queue.activeCount,
        // The runnable backlog: queuedCount minus future-dated deferred jobs.
        readyCount: queue.readyCount,
        deferredCount: queue.deferredCount,
      };
      this.logger.log(
        {
          event: 'export_queue_backlog',
          queue: EXPORT_QUEUE_NAME,
          queuedCount: this.backlog.queuedCount,
          activeCount: this.backlog.activeCount,
          readyCount: this.backlog.readyCount,
          deferredCount: this.backlog.deferredCount,
        },
        'ExportQueue',
      );
    } catch (error) {
      this.heartbeat = 'failed';
      this.heartbeatError = error instanceof Error ? error.message : String(error);
      this.logger.error(
        { event: 'export_queue_heartbeat_failed', queue: EXPORT_QUEUE_NAME, error: this.heartbeatError },
        'ExportQueue',
      );
    }
  }

  async start(): Promise<void> {
    if (this.startPromise) return this.startPromise;
    this.queueStatus = toQueueStartStatus('starting', 0, null);
    let tracked!: Promise<void>;
    tracked = startWithRetry({
      run: async () => {
        await this.startInternal();
        this.queueStatus = toQueueStartStatus('connected', this.queueStatus.attempt, null);
      },
      onAttempt: (attempt) => {
        this.queueStatus = toQueueStartStatus('starting', attempt, this.queueStatus.lastError);
      },
      onRetry: ({ attempt, error, backoffMs }) => {
        this.queueStatus = toQueueStartStatus('starting', attempt, error);
        this.logger.warn(
          {
            event: 'export_queue_retrying',
            attempt,
            maxAttempts: QUEUE_START_MAX_ATTEMPTS,
            backoffMs,
            error: error instanceof Error ? error.message : String(error),
          },
          'ExportQueue',
        );
      },
      onExhausted: ({ attempt, error }) => {
        this.queueStatus = toQueueStartStatus('unavailable', attempt, error);
        this.logger.error(
          {
            event: 'export_queue_unavailable',
            attempt,
            maxAttempts: QUEUE_START_MAX_ATTEMPTS,
            error: error instanceof Error ? error.message : String(error),
          },
          'ExportQueue',
        );
      },
    }).finally(() => {
      if (this.startPromise === tracked && this.queueStatus.state === 'unavailable') {
        this.startPromise = undefined;
      }
    });
    this.startPromise = tracked;
    return tracked;
  }

  async enqueue(job: ExportJob): Promise<void> {
    await this.start();
    const boss = this.boss;
    if (!boss) {
      throw new ExportError('QUEUE_UNAVAILABLE', 'The export queue is not available.');
    }
    try {
      const id = await boss.send(EXPORT_QUEUE_NAME, job, { retryLimit: 0 });
      if (!id) throw new Error('pg-boss did not return an export job id.');
    } catch (error) {
      this.logger.error(
        { event: 'export_enqueue_failed', exportId: job.exportId, error: error instanceof Error ? error.message : String(error) },
        'ExportQueue',
      );
      throw new ExportError('QUEUE_UNAVAILABLE', 'The export queue could not accept the request.');
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.startPromise) await this.startPromise;
    const boss = this.boss;
    this.boss = undefined;
    if (this.reconciliationTimer !== undefined) clearInterval(this.reconciliationTimer);
    this.reconciliationTimer = undefined;
    if (this.heartbeatTimer !== undefined) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = undefined;
    if (!boss) return;
    await boss.stop({ graceful: true, timeout: 30_000 });
  }

  private async startInternal(): Promise<void> {
    const imported = await import('pg-boss') as unknown as BossModule;
    const PgBoss = imported.default ?? imported.PgBoss;
    if (!PgBoss) throw new Error('pg-boss module did not expose a constructor.');
    const boss = new PgBoss({
      connectionString: this.databaseUrl,
      createSchema: false,
      migrate: false,
      // The API keeps pg-boss's maintenance loop. Its queue/job grants are
      // provisioned beside the schema, so expiry and retention still run here.
      supervise: true,
      // pg-boss forwards its whole config to `new pg.Pool` (`db.js:29`); `max`
      // bounds this client's own pool (node-postgres would otherwise apply 10),
      // and `application_name` separates it from the submit pool in
      // `pg_stat_activity`.
      max: this.maxConnections,
      application_name: EXPORT_QUEUE_APPLICATION_NAME,
      // LISTEN/NOTIFY wakeups are a constructor-level opt-in; only add the key
      // when enabled so the default construction is byte-identical to before.
      ...(this.drainConfiguration.notify ? { useListenNotify: true } : {}),
    });
    boss.on('error', (error) => {
      this.logger.error(
        { event: 'export_queue_error', error: error instanceof Error ? error.message : String(error) },
        'ExportQueue',
      );
    });
    boss.on('warning', (warning) => {
      this.logger.warn({ event: 'export_queue_warning', warning }, 'ExportQueue');
    });
    try {
      await this.startWithClient(boss);
      this.logger.log(
        {
          event: 'export_queue_started',
          queues: [EXPORT_QUEUE_NAME, EXPORT_RETENTION_QUEUE_NAME, RENDER_DRIFT_QUEUE_NAME],
        },
        'ExportQueue',
      );
    } catch (error) {
      this.boss = undefined;
      if (this.reconciliationTimer !== undefined) clearInterval(this.reconciliationTimer);
      this.reconciliationTimer = undefined;
      if (this.heartbeatTimer !== undefined) clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
      await boss.stop({ graceful: false, timeout: 5_000 }).catch(() => undefined);
      throw error;
    }
  }

  /**
   * The boot sequence, separated from constructing the client so a fixture can
   * assert it. The order is not incidental: queues exist before anyone works
   * or sends them, and reconciliation reads the job table before this process
   * starts adding to it.
   */
  private async startWithClient(boss: BossClient): Promise<void> {
    await boss.start();
    // pg-boss 12 fetches a batch for every handler invocation. The queue is
    // created explicitly before both work and send; relying on implicit
    // queue creation was the v7 behaviour we are removing. createQueue's SQL
    // ends `ON CONFLICT DO NOTHING`, so updateQueue is what applies `notify`
    // on a database where the queue already exists.
    const notify = { notify: this.drainConfiguration.notify };
    await boss.createQueue(EXPORT_QUEUE_NAME, notify);
    await boss.updateQueue(EXPORT_QUEUE_NAME, notify);
    await boss.createQueue(EXPORT_RETENTION_QUEUE_NAME, notify);
    await boss.updateQueue(EXPORT_RETENTION_QUEUE_NAME, notify);
    await boss.createQueue(RENDER_DRIFT_QUEUE_NAME, notify);
    await boss.updateQueue(RENDER_DRIFT_QUEUE_NAME, notify);
    await this.reconcilePendingExports(boss);
    // The poll interval is a `work()` option, not a constructor option:
    // `checkWorkArgs` re-applies pg-boss's 2,000 ms default to whatever is
    // passed to `work()` (attorney.js:325, :499-501). The retention queue is
    // fed by a once-a-day cron with nobody waiting, so it keeps that default
    // and takes no options.
    await boss.work<ExportJob>(
      EXPORT_QUEUE_NAME,
      {
        pollingIntervalSeconds: this.drainConfiguration.pollingIntervalSeconds,
        batchSize: this.drainConfiguration.batchSize,
      },
      async (jobs) => this.process(jobs),
    );
    await boss.work<RetentionJob>(EXPORT_RETENTION_QUEUE_NAME, async (jobs) => this.processRetention(jobs));
    await boss.work<RetentionJob>(RENDER_DRIFT_QUEUE_NAME, async () => this.processRenderDrift());
    // schedule is an upsert in pg-boss. Calling it on every API start keeps
    // the schedule present and is safe when several API pods start together.
    await boss.schedule(
      EXPORT_RETENTION_QUEUE_NAME,
      EXPORT_RETENTION_CRON,
      {},
      { tz: EXPORT_RETENTION_TIMEZONE },
    );
    await boss.schedule(
      RENDER_DRIFT_QUEUE_NAME,
      RENDER_DRIFT_CRON,
      {},
      { tz: RENDER_DRIFT_TIMEZONE },
    );
    this.boss = boss;
    // A boot-only reconcile cannot see a worker that dies after start. Match
    // the submit queue's 60-second periodic run (submit-queue.service.ts:289).
    this.reconciliationTimer = setInterval(() => {
      void this.reconcilePendingExports(boss).catch((error: unknown) => {
        this.logger.error(
          { event: 'export_reconcile_failed', error: error instanceof Error ? error.message : String(error) },
          'ExportQueue',
        );
      });
    }, EXPORT_RECONCILE_INTERVAL_MS);
    this.reconciliationTimer.unref?.();
    // Runtime health beside `startup`. `unref`'d, cleared on shutdown, and it
    // does not gate readiness — see readiness.controller.ts.
    this.heartbeatTimer = setInterval(() => {
      void this.sampleHeartbeat(boss);
    }, QUEUE_HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref?.();
  }

  private async process(jobs: BossJob<ExportJob>[]): Promise<void> {
    for (const job of jobs) {
      await this.processOne(job.data);
    }
  }

  /**
   * D7-GAP — re-verify every approved render, nightly.
   *
   * The verifier logs the finding itself; a drifted tenant is not a failed
   * job. What is left here is the failure of the *run*, which is a different
   * thing and must not be silent either: a verification that never completed
   * has told us nothing, and nothing is not the same as clean.
   */
  private async processRenderDrift(): Promise<void> {
    try {
      await this.renderDriftVerifier.verifyAllTenants();
    } catch (error) {
      this.logger.error(
        {
          event: 'render_drift_run_failed',
          error: error instanceof Error ? error.message : String(error),
        },
        'RenderDrift',
      );
      throw error;
    }
  }

  private async processRetention(jobs: BossJob<RetentionJob>[]): Promise<void> {
    for (const _job of jobs) {
      await this.runRetention();
    }
  }

  private async runRetention(now = new Date()): Promise<void> {
    const cutoff = new Date(now.getTime() - this.retentionDays * 24 * 60 * 60 * 1000);
    let firstError: unknown;

    for (const tenantId of await this.repositoryFactory.listTenantIds()) {
      const repository = this.repositoryFactory.forTenant(tenantId);
      for (const candidate of await repository.findDoneBefore(cutoff)) {
        try {
          // Object first, state second: EXPIRED never advertises a file that
          // still exists, and a failed delete leaves DONE for a retry.
          await this.fileStore.delete(candidate.fileId);
          await repository.markExpired(candidate.exportId);
          this.logger.log(
            { event: 'export_expired', exportId: candidate.exportId, tenantId },
            'ExportQueue',
          );
        } catch (error) {
          firstError ??= error;
          this.logger.error(
            {
              event: 'export_retention_failed',
              exportId: candidate.exportId,
              tenantId,
              error: error instanceof Error ? error.message : String(error),
            },
            'ExportQueue',
          );
        }
      }
    }

    if (firstError) throw firstError;
  }

  /**
   * A pg-boss schema reset, a crash, or a lost pod can leave our durable
   * export_request row behind after its work ticket is gone. We fail that
   * request explicitly instead of presenting QUEUED/RUNNING as if work still
   * existed. The next request can then be made deliberately by the user.
   */
  private async reconcilePendingExports(boss: BossClient): Promise<void> {
    const jobs = await boss.findJobs<ExportJob>(EXPORT_QUEUE_NAME);
    const liveExports = new Set(
      jobs
        .filter(isLivePgBossJob)
        .map((job) => exportJobKey(job.data))
        .filter((key): key is string => key !== undefined),
    );

    for (const tenantId of await this.repositoryFactory.listTenantIds()) {
      const repository = this.repositoryFactory.forTenant(tenantId);
      for (const pending of await repository.findPending()) {
        const key = `${tenantId}:${pending.exportId}`;
        if (liveExports.has(key)) continue;
        // The row was written before its pg-boss job; a periodic tick can land
        // in that gap. Skip a just-requested export so a normal handoff is not
        // failed, and log it so a genuinely stuck one is still visible.
        const handoffAgeMs = Date.now() - pending.requestedAt.getTime();
        if (handoffAgeMs < EXPORT_HANDOFF_GRACE_MS) {
          this.logger.log(
            {
              event: 'export_reconcile_handoff_pending',
              exportId: pending.exportId,
              tenantId,
              requestedAt: pending.requestedAt.toISOString(),
              handoffAgeMs,
              handoffGraceMs: EXPORT_HANDOFF_GRACE_MS,
            },
            'ExportQueue',
          );
          continue;
        }
        await repository.markFailed(pending.exportId, 'WORKER_LOST');
        this.logger.warn(
          { event: 'export_reconciled_worker_lost', exportId: pending.exportId, tenantId },
          'ExportQueue',
        );
      }
    }
  }

  private async processOne(input: ExportJob): Promise<void> {
    const repository = this.repositoryFactory.forTenant(input.tenantId);
    const claimed = await repository.claimQueued(input.exportId);
    if (!claimed) return;

    let fileId: string | undefined;
    let fileWritten = false;
    let rowRecorded = false;
    try {
      const generator = this.generators.get(claimed.format);
      if (!generator) {
        throw new ExportError('FORMAT_UNSUPPORTED', 'The requested export format is not available.');
      }
      const contents = await generator.generate({
        tenantId: input.tenantId,
        submissionId: input.submissionId,
      });
      fileId = `${input.exportId}.${claimed.format.toLowerCase()}`;
      // File first, state second: a DONE row always has a readable file (D18).
      await this.fileStore.write(fileId, contents);
      fileWritten = true;
      await repository.markDone(input.exportId, fileId);
      rowRecorded = true;
      this.logger.log({ event: 'export_completed', exportId: input.exportId }, 'ExportQueue');
    } catch (error) {
      const code = error instanceof ExportError ? error.code : 'GENERATION_FAILED';
      let compensationError: unknown;
      if (fileWritten && !rowRecorded && fileId !== undefined) {
        try {
          await this.fileStore.delete(fileId);
          this.logger.log(
            { event: 'export_file_compensated', exportId: input.exportId, fileId },
            'ExportQueue',
          );
        } catch (deleteError) {
          compensationError = deleteError;
          this.logger.error(
            {
              event: 'export_file_compensation_failed',
              exportId: input.exportId,
              fileId,
              error: deleteError instanceof Error ? deleteError.message : String(deleteError),
            },
            'ExportQueue',
          );
        }
      }
      try {
        await repository.markFailed(input.exportId, code);
      } catch (markError) {
        this.logger.error(
          { event: 'export_failure_persist_failed', exportId: input.exportId, error: markError instanceof Error ? markError.message : String(markError) },
          'ExportQueue',
        );
        throw markError;
      }
      this.logger.error(
        {
          event: 'export_failed',
          exportId: input.exportId,
          error: code,
          ...exportErrorDetails(error),
        },
        'ExportQueue',
      );
      if (compensationError) throw compensationError;
    }
  }
}
