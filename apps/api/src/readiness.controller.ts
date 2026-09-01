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
    // Gate on the submit queue being fully connected, not merely "not
    // unavailable". A 'starting' window lasts ~31 s (six retries with backoff)
    // and re-arms on the next enqueue, so `!== 'unavailable'` reported ready
    // for exactly the window in which a load-shed submit strands: it commits
    // PROCESSING and then the enqueue that follows fails, so a pod that answers
    // during 'starting' actively creates broken state.
    //
    // exportStartup stays computed and reported but out of `ready` on purpose.
    // A dead export queue fails exports cleanly with a recorded state and a
    // reconciler that retries — no broken state is created — and the chart runs
    // one API replica, so gating on it would turn a degraded export path into a
    // total outage of submit, drafts and reporting.
    const ready = databaseReady && submitStartup === 'connected';
    response.status(ready ? 200 : 503).json(apiReadinessResponseSchema.parse({
      status: ready ? 'ready' : 'not_ready', service: 'api', version: process.env.TIDE_REVISION ?? 'unknown',
      checks: { database: { state: databaseReady ? 'ok' : 'failed' }, submitQueue: { startup: submitStartup }, exportQueue: { startup: exportStartup } },
    }));
  }
}
