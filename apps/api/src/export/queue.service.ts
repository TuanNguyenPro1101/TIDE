import { Injectable, Inject } from '@nestjs/common';

import { JsonLogger } from '../json.logger';
import { ExportError } from './export.errors';
import type { ExportGenerator, ExportJob, ExportRepositoryFactory } from './types';

export const EXPORT_QUEUE_DATABASE_URL = Symbol('EXPORT_QUEUE_DATABASE_URL');
export const EXPORT_REPOSITORY_FACTORY = Symbol('EXPORT_REPOSITORY_FACTORY');
export const EXPORT_GENERATOR = Symbol('EXPORT_GENERATOR');
export const EXPORT_FILE_STORE = Symbol('EXPORT_FILE_STORE');
export const EXPORT_QUEUE_NAME = 'tide-export-xlsx';

interface BossJob {
  readonly data: ExportJob;
}

interface BossClient {
  on(event: string, listener: (value: unknown) => void): void;
  start(): Promise<BossClient>;
  stop(options: { readonly graceful: boolean; readonly timeout: number }): Promise<void>;
  work(name: string, handler: (job: BossJob) => Promise<void>): Promise<string>;
  send(name: string, data: ExportJob, options: { readonly retryLimit: number }): Promise<string | null>;
}

interface BossModule {
  readonly default?: new (connectionString: string) => BossClient;
  readonly PgBoss?: new (connectionString: string) => BossClient;
}

/**
 * One pg-boss job type owns the whole export lifecycle. The HTTP process also
 * consumes it, so a separate worker deployment is not needed for this round.
 */
@Injectable()
export class ExportQueueService {
  private boss: BossClient | undefined;
  private startPromise: Promise<void> | undefined;

  constructor(
    @Inject(EXPORT_QUEUE_DATABASE_URL)
    private readonly databaseUrl: string,
    @Inject(EXPORT_REPOSITORY_FACTORY)
    private readonly repositoryFactory: ExportRepositoryFactory,
    @Inject(EXPORT_GENERATOR)
    private readonly generator: ExportGenerator,
    @Inject(EXPORT_FILE_STORE)
    private readonly fileStore: import('./types').ExportFileStore,
    @Inject(JsonLogger)
    private readonly logger: JsonLogger,
  ) {}

  async start(): Promise<void> {
    if (this.startPromise) return this.startPromise;
    this.startPromise = this.startInternal().catch((error: unknown) => {
      this.logger.error(
        { event: 'export_queue_unavailable', error: error instanceof Error ? error.message : String(error) },
        'ExportQueue',
      );
    });
    return this.startPromise;
  }

  async enqueue(job: ExportJob): Promise<void> {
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
    if (!boss) return;
    await boss.stop({ graceful: true, timeout: 30_000 });
  }

  private async startInternal(): Promise<void> {
    const imported = await import('pg-boss') as unknown as BossModule;
    const PgBoss = imported.default ?? imported.PgBoss;
    if (!PgBoss) throw new Error('pg-boss module did not expose a constructor.');
    const boss = new PgBoss(this.databaseUrl);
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
      await boss.start();
      await boss.work(EXPORT_QUEUE_NAME, async (job) => this.process(job));
      this.boss = boss;
      this.logger.log({ event: 'export_queue_started', queue: EXPORT_QUEUE_NAME }, 'ExportQueue');
    } catch (error) {
      await boss.stop({ graceful: false, timeout: 5_000 }).catch(() => undefined);
      throw error;
    }
  }

  private async process(job: { readonly data: ExportJob }): Promise<void> {
    const input = job.data;
    const repository = this.repositoryFactory.forTenant(input.tenantId);
    const claimed = await repository.claimQueued(input.exportId);
    if (!claimed) return;

    try {
      const contents = await this.generator.generate({
        tenantId: input.tenantId,
        submissionId: input.submissionId,
      });
      const fileId = `${input.exportId}.xlsx`;
      // File first, state second: a DONE row always has a readable file (D18).
      await this.fileStore.write(fileId, contents);
      await repository.markDone(input.exportId, fileId);
      this.logger.log({ event: 'export_completed', exportId: input.exportId }, 'ExportQueue');
    } catch (error) {
      const code = error instanceof ExportError ? error.code : 'GENERATION_FAILED';
      try {
        await repository.markFailed(input.exportId, code);
      } catch (markError) {
        this.logger.error(
          { event: 'export_failure_persist_failed', exportId: input.exportId, error: markError instanceof Error ? markError.message : String(markError) },
          'ExportQueue',
        );
      }
      this.logger.error(
        { event: 'export_failed', exportId: input.exportId, error: code },
        'ExportQueue',
      );
    }
  }
}
