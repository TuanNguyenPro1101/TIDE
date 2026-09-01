import { Controller, Get, Inject, Res } from '@nestjs/common';
import { apiReadinessResponseSchema } from '@tide/shared';

import { READINESS_REPOSITORY, type PostgresReadinessRepository } from './data/readiness.repository';
import { ExportQueueService } from './export/queue.service';
import { SubmissionSubmitQueueService } from './submission/submit-queue.service';

@Controller()
export class ReadinessController {
  constructor(
    @Inject(READINESS_REPOSITORY) private readonly readiness: Pick<PostgresReadinessRepository, 'check'>,
    // getHealth carries the boot `startup` state and, as a separate dimension,
    // the runtime `heartbeat` and the last backlog sample.
    @Inject(SubmissionSubmitQueueService) private readonly submitQueue: Pick<SubmissionSubmitQueueService, 'getHealth'>,
    @Inject(ExportQueueService) private readonly exportQueue: Pick<ExportQueueService, 'getHealth'>,
  ) {}

  @Get('readyz')
  async ready(@Res() response: { status(code: number): { json(value: unknown): void } }): Promise<void> {
    const databaseReady = await this.readiness.check();
    const submitHealth = this.submitQueue.getHealth();
    const exportHealth = this.exportQueue.getHealth();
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
    //
    // The `heartbeat` dimension is reported but does NOT gate, deliberately.
    // F53 made this expression require `=== 'connected'` one CI run ago, and
    // with one replica that already means a continuous 503 while the queue is
    // down. Adding a second gate driven by a periodic probe a transient
    // database blip can fail compounds that blast radius before anyone has
    // operated the first change. Gating is a later call on operational
    // evidence; this round exposes the signal and stops there.
    const ready = databaseReady && submitHealth.startup === 'connected';
    response.status(ready ? 200 : 503).json(apiReadinessResponseSchema.parse({
      status: ready ? 'ready' : 'not_ready', service: 'api', version: process.env.TIDE_REVISION ?? 'unknown',
      checks: { database: { state: databaseReady ? 'ok' : 'failed' }, submitQueue: submitHealth, exportQueue: exportHealth },
    }));
  }
}
