import { Controller, Get, Inject, Res } from '@nestjs/common';
import { apiReadinessResponseSchema } from '@tide/shared';

import { READINESS_REPOSITORY, type PostgresReadinessRepository } from './data/readiness.repository';
import { ExportQueueService } from './export/queue.service';
import { SubmissionSubmitQueueService } from './submission/submit-queue.service';

@Controller()
export class ReadinessController {
  constructor(
    @Inject(READINESS_REPOSITORY) private readonly readiness: Pick<PostgresReadinessRepository, 'check'>,
    // getStatus changes only during startup (submit:85-109; export:114-138), not runtime health.
    @Inject(SubmissionSubmitQueueService) private readonly submitQueue: Pick<SubmissionSubmitQueueService, 'getStatus'>,
    @Inject(ExportQueueService) private readonly exportQueue: Pick<ExportQueueService, 'getStatus'>,
  ) {}

  @Get('readyz')
  async ready(@Res() response: { status(code: number): { json(value: unknown): void } }): Promise<void> {
    const databaseReady = await this.readiness.check();
    const submitStartup = this.submitQueue.getStatus().state;
    const exportStartup = this.exportQueue.getStatus().state;
    const ready = databaseReady && submitStartup !== 'unavailable';
    response.status(ready ? 200 : 503).json(apiReadinessResponseSchema.parse({
      status: ready ? 'ready' : 'not_ready', service: 'api', version: process.env.TIDE_REVISION ?? 'unknown',
      checks: { database: { state: databaseReady ? 'ok' : 'failed' }, submitQueue: { startup: submitStartup }, exportQueue: { startup: exportStartup } },
    }));
  }
}
