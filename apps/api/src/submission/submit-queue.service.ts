import { Inject, Injectable } from '@nestjs/common';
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
import { SubmissionCommitError } from './commit.service';
import {
  SUBMISSION_SUBMIT_PROCESSOR,
  SUBMISSION_REPOSITORY_FACTORY,
  SUBMIT_RECALCULATION_LIMITER,
  SUBMIT_QUEUE_DATABASE_URL,
  SUBMIT_QUEUE_DRAIN_CONFIGURATION,
  SUBMIT_QUEUE_LOGGER,
  SUBMIT_QUEUE_MAX_CONNECTIONS,
} from './tokens';
import type { SubmitQueueDrainConfiguration } from './tokens';
import { SubmitRecalculationLimiter } from './submit-processing.service';
import type { SubmissionSubmitJob } from './types';
import type { SubmissionRepositoryFactory, SubmissionSubmitRecovery } from './types';
import type { SubmissionSubmitProcessor } from './submit-processing.service';

export const SUBMIT_QUEUE_NAME = 'tide-submit-recalc';
// pg-boss defaults every client's `application_name` to the bare string
// `pgboss` (`db.js:18`), so the submit and export pools are indistinguishable
// in `pg_stat_activity` today. A supplied name wins. The `pgboss-` prefix is
// load-bearing: five guards match `LIKE 'pgboss%'` so both pools stay counted.
export const SUBMIT_QUEUE_APPLICATION_NAME = 'pgboss-submit';
export const SUBMIT_PROCESSING_RECONCILE_INTERVAL_MS = 60_000;
// Claiming PROCESSING and inserting the pg-boss row are separate commits. Keep
// a just-claimed row out of worker-loss recovery for two scans: this is long
// enough to cover the handoff and the queue's 30-second database timeout plus
// its retry window, without changing the 60-second reconciliation cadence.
export const SUBMIT_PROCESSING_HANDOFF_GRACE_MS = SUBMIT_PROCESSING_RECONCILE_INTERVAL_MS * 2;
type BossJob<T> = Job<T>;

export interface SubmissionSubmitQueue {
  enqueue(job: SubmissionSubmitJob): Promise<void>;
}

interface BossClient {
  on(event: string, listener: (value: unknown) => void): void;
  start(): Promise<BossClient>;
  stop(options?: StopOptions): Promise<void>;
  createQueue(name: string, options?: { readonly notify?: boolean }): Promise<void>;
  updateQueue(name: string, options?: { readonly notify?: boolean }): Promise<void>;
  getQueue(name: string): Promise<{
    readonly queuedCount: number;
    readonly activeCount: number;
    readonly readyCount: number;
    readonly deferredCount: number;
  } | null>;
  work<T>(
    name: string,
    options: { readonly pollingIntervalSeconds: number; readonly batchSize: number },
    handler: (jobs: BossJob<T>[]) => Promise<void>,
  ): Promise<string>;
  getJobById<T>(name: string, id: string): Promise<JobWithMetadata<T> | null>;
  findJobs<T>(name: string): Promise<JobWithMetadata<T>[]>;
  send(
    name: string,
    data: SubmissionSubmitJob,
    options: { readonly id: string; readonly retryLimit: number },
  ): Promise<string | null>;
}

interface BossModule {
  readonly default?: new (options: ConstructorOptions) => BossClient;
  readonly PgBoss?: new (options: ConstructorOptions) => BossClient;
}

/** The one approved new job type: server-side submit recalculation. */
@Injectable()
export class SubmissionSubmitQueueService implements SubmissionSubmitQueue {
  private boss: BossClient | undefined;
  private startPromise: Promise<void> | undefined;
  private reconciliationTimer: ReturnType<typeof setInterval> | undefined;
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private heartbeat: QueueHeartbeat = 'unknown';
  // The heartbeat failure message is logged the way `lastError` is, and like it
  // is never serialised into the readiness response body.
  private heartbeatError: string | null = null;
  private backlog: QueueBacklog | null = null;
  private queueStatus: QueueStartStatus = toQueueStartStatus('unavailable', 0, null);

  constructor(
    @Inject(SUBMIT_QUEUE_DATABASE_URL)
    private readonly databaseUrl: string,
    @Inject(SUBMISSION_SUBMIT_PROCESSOR)
    private readonly processor: SubmissionSubmitProcessor,
    @Inject(SUBMISSION_REPOSITORY_FACTORY)
    private readonly repositoryFactory: SubmissionRepositoryFactory,
    @Inject(SUBMIT_RECALCULATION_LIMITER)
    private readonly limiter: SubmitRecalculationLimiter,
    @Inject(SUBMIT_QUEUE_LOGGER)
    private readonly logger: JsonLogger,
    @Inject(SUBMIT_QUEUE_DRAIN_CONFIGURATION)
    private readonly drainConfiguration: SubmitQueueDrainConfiguration,
    @Inject(SUBMIT_QUEUE_MAX_CONNECTIONS)
    private readonly maxConnections: number,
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
   * A real round trip through the boss client, not a flag: `getQueue` resolves
   * with the backlog counts (one call answers B2.3 and B2.4), or throws / returns
   * null if the client is unhealthy. Runs on an interval; nothing gates on it.
   */
  private async sampleHeartbeat(boss: BossClient): Promise<void> {
    try {
      const queue = await boss.getQueue(SUBMIT_QUEUE_NAME);
      if (queue === null) {
        throw new Error(`pg-boss has no queue named ${SUBMIT_QUEUE_NAME}`);
      }
      this.heartbeat = 'ok';
      this.heartbeatError = null;
      this.backlog = {
        queuedCount: queue.queuedCount,
        activeCount: queue.activeCount,
        // The runnable backlog: queuedCount minus future-dated deferred jobs.
        // This is the number that tells an operator whether the drain keeps up.
        readyCount: queue.readyCount,
        deferredCount: queue.deferredCount,
      };
      this.logger.log(
        {
          event: 'submit_queue_backlog',
          queue: SUBMIT_QUEUE_NAME,
          queuedCount: this.backlog.queuedCount,
          activeCount: this.backlog.activeCount,
          readyCount: this.backlog.readyCount,
          deferredCount: this.backlog.deferredCount,
        },
        'SubmitQueue',
      );
    } catch (error) {
      this.heartbeat = 'failed';
      this.heartbeatError = error instanceof Error ? error.message : String(error);
      this.logger.error(
        { event: 'submit_queue_heartbeat_failed', queue: SUBMIT_QUEUE_NAME, error: this.heartbeatError },
        'SubmitQueue',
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
            event: 'submit_queue_retrying',
            attempt,
            maxAttempts: QUEUE_START_MAX_ATTEMPTS,
            backoffMs,
            error: error instanceof Error ? error.message : String(error),
          },
          'SubmitQueue',
        );
      },
      onExhausted: ({ attempt, error }) => {
        this.queueStatus = toQueueStartStatus('unavailable', attempt, error);
        this.logger.error(
          {
            event: 'submit_queue_unavailable',
            attempt,
            maxAttempts: QUEUE_START_MAX_ATTEMPTS,
            error: error instanceof Error ? error.message : String(error),
          },
          'SubmitQueue',
        );
      },
    }).finally(() => {
      // A failed start is not a permanent state. Keep the successful promise
      // for callers that arrive after a healthy start, but let the next
      // enqueue create a fresh attempt after exhaustion.
      if (this.startPromise === tracked && this.queueStatus.state === 'unavailable') {
        this.startPromise = undefined;
      }
    });
    this.startPromise = tracked;
    return tracked;
  }

  async enqueue(job: SubmissionSubmitJob): Promise<void> {
    await this.start();
    const boss = this.boss;
    if (!boss) {
      throw new SubmissionCommitError(
        'QUEUE_UNAVAILABLE',
        'The submit queue is not available.',
        { submissionId: job.submissionId },
      );
    }
    try {
      const id = await boss.send(SUBMIT_QUEUE_NAME, job, {
        // pg-boss's primary key is (queue name, id), so a retry of this
        // idempotency token cannot create a second job. A null result is the
        // documented insert conflict, not a queue outage; the conflicting row
        // may be live or terminal, so inspect its state before calling it owned.
        id: job.idempotencyKey,
        retryLimit: 2,
      });
      if (id === null) {
        const existing = await boss.getJobById<SubmissionSubmitJob>(
          SUBMIT_QUEUE_NAME,
          job.idempotencyKey,
        );
        if (existing !== null && isLivePgBossJob(existing)) {
          this.logger.log(
            {
              event: 'submit_enqueue_replayed',
              submissionId: job.submissionId,
              tenantId: job.tenantId,
              jobId: existing.id,
              jobState: existing.state,
            },
            'SubmitQueue',
          );
        } else {
          this.logger.error(
            {
              event: 'submit_enqueue_replay_unowned',
              submissionId: job.submissionId,
              tenantId: job.tenantId,
              jobId: job.idempotencyKey,
              jobState: existing?.state ?? null,
            },
            'SubmitQueue',
          );
        }
        return;
      }
      this.logger.log(
        {
          event: 'submit_enqueued',
          submissionId: job.submissionId,
          tenantId: job.tenantId,
          jobId: id,
        },
        'SubmitQueue',
      );
    } catch (error) {
      this.logger.error(
        {
          event: 'submit_enqueue_failed',
          submissionId: job.submissionId,
          error: error instanceof Error ? error.message : String(error),
        },
        'SubmitQueue',
      );
      if (error instanceof SubmissionCommitError) throw error;
      throw new SubmissionCommitError(
        'QUEUE_UNAVAILABLE',
        'The submit queue could not accept the request.',
        { submissionId: job.submissionId },
      );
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
      // Keep pg-boss supervision in the API; the provisioning helper grants
      // the queue/job DML that expiry and retention use.
      supervise: true,
      // pg-boss forwards its whole config to `new pg.Pool` (`db.js:29`), so
      // `max` here bounds this client's own pool; without it node-postgres
      // applies 10. `application_name` is what makes this pool distinguishable
      // from the export pool in `pg_stat_activity`.
      max: this.maxConnections,
      application_name: SUBMIT_QUEUE_APPLICATION_NAME,
      ...(this.drainConfiguration.notify ? { useListenNotify: true } : {}),
    });
    boss.on('error', (error) => {
      this.logger.error(
        { event: 'submit_queue_error', error: error instanceof Error ? error.message : String(error) },
        'SubmitQueue',
      );
    });
    boss.on('warning', (warning) => {
      this.logger.warn({ event: 'submit_queue_warning', warning }, 'SubmitQueue');
    });
    try {
      await this.startWithClient(boss);
      this.logger.log({ event: 'submit_queue_started', queue: SUBMIT_QUEUE_NAME }, 'SubmitQueue');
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

  private async startWithClient(boss: BossClient): Promise<void> {
    await boss.start();
    await boss.createQueue(SUBMIT_QUEUE_NAME, { notify: this.drainConfiguration.notify });
    await boss.updateQueue(SUBMIT_QUEUE_NAME, { notify: this.drainConfiguration.notify });
    await this.reconcilePendingSubmissions(boss);
    await boss.work<SubmissionSubmitJob>(
      SUBMIT_QUEUE_NAME,
      {
        pollingIntervalSeconds: this.drainConfiguration.pollingIntervalSeconds,
        batchSize: this.drainConfiguration.batchSize,
      },
      async (jobs) => this.process(jobs),
    );
    this.boss = boss;
    this.reconciliationTimer = setInterval(() => {
      void this.reconcilePendingSubmissions(boss).catch((error: unknown) => {
        this.logger.error(
          { event: 'submit_reconcile_failed', error: error instanceof Error ? error.message : String(error) },
          'SubmitQueue',
        );
      });
    }, SUBMIT_PROCESSING_RECONCILE_INTERVAL_MS);
    this.reconciliationTimer.unref?.();
    // Runtime health, a dimension beside `startup`. `unref`'d, cleared on
    // shutdown, and it does not gate readiness — see readiness.controller.ts.
    this.heartbeatTimer = setInterval(() => {
      void this.sampleHeartbeat(boss);
    }, QUEUE_HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref?.();
  }

  private async reconcilePendingSubmissions(boss: BossClient): Promise<void> {
    const jobs = await boss.findJobs<SubmissionSubmitJob>(SUBMIT_QUEUE_NAME);
    const liveSubmissions = new Set(
      jobs
        .filter(isLivePgBossJob)
        .map((job) => `${job.data.tenantId}:${job.data.submissionId}`),
    );

    for (const tenantId of await this.repositoryFactory.listTenantIds()) {
      const repository = this.repositoryFactory.forTenant(tenantId);
      for (const pending of await repository.findPendingProcessing()) {
        const key = `${tenantId}:${pending.submissionId}`;
        if (liveSubmissions.has(key)) continue;
        const processingAt = pending.processingAt;
        if (processingAt !== null) {
          const handoffAgeMs = Date.now() - processingAt.getTime();
          if (handoffAgeMs < SUBMIT_PROCESSING_HANDOFF_GRACE_MS) {
            this.logger.log(
              {
                event: 'submit_reconcile_handoff_pending',
                submissionId: pending.submissionId,
                tenantId,
                processingAt: processingAt.toISOString(),
                handoffAgeMs,
                handoffGraceMs: SUBMIT_PROCESSING_HANDOFF_GRACE_MS,
              },
              'SubmitQueue',
            );
            continue;
          }
        }
        if (pending.actor === null || pending.actor.entityId.length === 0) {
          this.logger.error(
            { event: 'submit_reconcile_missing_actor', submissionId: pending.submissionId, tenantId },
            'SubmitQueue',
          );
          continue;
        }

        const recovery: SubmissionSubmitRecovery = {
          tenantId,
          submissionId: pending.submissionId,
          actor: pending.actor,
        };
        try {
          const recovered = await this.processor.recover(recovery, 'WORKER_LOST');
          this.logger.warn(
            {
              event: 'submit_reconciled_worker_lost',
              submissionId: pending.submissionId,
              tenantId,
              jobId: null,
              recoveryEventId: recovered.event?.eventId ?? null,
            },
            'SubmitQueue',
          );
        } catch (error) {
          this.logger.error(
            {
              event: 'submit_reconcile_recovery_failed',
              submissionId: pending.submissionId,
              tenantId,
              error: error instanceof Error ? error.message : String(error),
            },
            'SubmitQueue',
          );
        }
      }
    }
  }

  private async process(jobs: BossJob<SubmissionSubmitJob>[]): Promise<void> {
    for (const job of jobs) {
      const release = await this.limiter.acquire();
      try {
        await this.processor.process(job.data);
        this.logger.log(
          { event: 'submit_completed', submissionId: job.data.submissionId, jobId: job.id },
          'SubmitQueue',
        );
      } catch (error) {
        this.logger.error(
          {
            event: 'submit_failed',
            submissionId: job.data.submissionId,
            jobId: job.id,
            error: error instanceof Error ? error.message : String(error),
          },
          'SubmitQueue',
        );
        if (error instanceof SubmissionCommitError) {
          // Neither of these may be recovered to DRAFT. SUBMIT_CONTENDED means
          // the row was still busy; SUBMIT_ALREADY_CLAIMED means somebody else
          // owns it now, and returning *their* submission to DRAFT is a worse
          // outcome than the failed job. Both are also outside the persisted
          // failure vocabulary, which is what makes this a typecheck error
          // rather than a silent write.
          if (error.code === 'SUBMIT_CONTENDED' || error.code === 'SUBMIT_ALREADY_CLAIMED') throw error;
          const recovered = await this.processor.recover(job.data, error.code);
          this.logger.warn(
            {
              event: 'submit_recovered_to_draft',
              submissionId: job.data.submissionId,
              jobId: job.id,
              failureCode: error.code,
              recoveryEventId: recovered.event?.eventId ?? null,
            },
            'SubmitQueue',
          );
          continue;
        }
        throw error;
      } finally {
        release();
      }
    }
  }
}
