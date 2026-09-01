import { describe, expect, it, vi } from 'vitest';

import { JsonLogger } from '../src/json.logger';
import { SubmissionCommitError } from '../src/submission/commit.service';
import { SubmissionSubmitQueueService } from '../src/submission/submit-queue.service';
import { SubmitRecalculationLimiter } from '../src/submission/submit-processing.service';

describe('D65 queued submit recovery', () => {
  it('returns a forced queued consolidation failure to DRAFT with its real code', async () => {
    const job = {
      id: 'd65-queue-job',
      data: {
        tenantId: '00000000-0000-4000-8000-000000000001',
        submissionId: '00000000-0000-4000-8000-000000000904',
        actor: {
          userId: 'd65-parent',
          entityId: '00000000-0000-4000-8000-000000000101',
        },
        comment: 'D65 queued refusal.',
        idempotencyKey: '00000000-0000-4000-8000-00000000d659',
      },
    };
    const process = vi.fn(async () => {
      throw new SubmissionCommitError(
        'CONSOLIDATION_NOT_READY',
        'The exact current approved child set is not ready.',
      );
    });
    const recover = vi.fn(async () => ({
      submissionId: job.data.submissionId,
      snapshotId: null,
      factsWritten: 0,
      event: { failureCode: 'CONSOLIDATION_NOT_READY' },
    }));
    const queue = new SubmissionSubmitQueueService(
      'postgres://unused',
      { process, recover } as never,
      {} as never,
      new SubmitRecalculationLimiter(1),
      new JsonLogger(),
      { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      10,
    );

    await (queue as unknown as {
      process(jobs: readonly typeof job[]): Promise<void>;
    }).process([job]);

    expect(process).toHaveBeenCalledWith(job.data);
    expect(recover).toHaveBeenCalledWith(job.data, 'CONSOLIDATION_NOT_READY');
  });
});
