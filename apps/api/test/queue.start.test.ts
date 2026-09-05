import { afterEach, describe, expect, it, vi } from 'vitest';

import { JsonLogger } from '../src/json.logger';
import { ExportQueueService } from '../src/export/queue.service';
import { InMemoryExportFileStore } from '../src/export/file-store';
import { ExportError } from '../src/export/export.errors';
import { SubmitRecalculationLimiter } from '../src/submission/submit-processing.service';
import { SubmissionSubmitQueueService } from '../src/submission/submit-queue.service';
import {
  QUEUE_START_INITIAL_BACKOFF_MS,
  QUEUE_START_MAX_ATTEMPTS,
} from '../src/queue/start-retry';
import type { ExportJob } from '../src/export/types';
import type { SubmissionSubmitJob } from '../src/submission/types';

const submitJob: SubmissionSubmitJob = {
  tenantId: '00000000-0000-4000-8000-00000000f601',
  submissionId: '00000000-0000-4000-8000-00000000f602',
  actor: { userId: 'queue-start-test', entityId: '00000000-0000-4000-8000-00000000f603' },
  comment: null,
  idempotencyKey: '00000000-0000-4000-8000-00000000f604',
};

const exportJob: ExportJob = {
  tenantId: submitJob.tenantId,
  exportId: '00000000-0000-0000-0000-00000000f605',
  submissionId: submitJob.submissionId,
};

function submitQueue(logger = new JsonLogger()): SubmissionSubmitQueueService {
  return new SubmissionSubmitQueueService(
    'postgres://unused',
    { process: vi.fn(), recover: vi.fn() } as never,
    { listTenantIds: vi.fn(), forTenant: vi.fn() } as never,
    new SubmitRecalculationLimiter(1),
    logger,
    { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
    10,
  );
}

function exportQueue(logger = new JsonLogger()): ExportQueueService {
  return new ExportQueueService(
    'postgres://unused',
    { listTenantIds: vi.fn(), forTenant: vi.fn() },
    new Map(),
    new InMemoryExportFileStore(),
    30,
    logger,
    { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
    10,
    { verifyAllTenants: async () => [] },
  );
}

function startInternal(queue: object) {
  return vi.spyOn(queue as { startInternal: () => Promise<void> }, 'startInternal');
}

async function settleStart(): Promise<void> {
  await vi.runAllTimersAsync();
}

afterEach(() => {
  vi.useRealTimers();
});

describe('queue startup recovery', () => {
  it.each([
    ['submit', () => submitQueue()],
    ['export', () => exportQueue()],
  ])('%s retries a transient boot failure and reports connected', async (_name, createQueue) => {
    vi.useFakeTimers();
    const queue = createQueue();
    const start = startInternal(queue);
    start
      .mockRejectedValueOnce(new Error('database still starting'))
      .mockResolvedValueOnce(undefined);

    const pending = queue.start();
    await settleStart();
    await pending;

    expect(start).toHaveBeenCalledTimes(2);
    expect(queue.getStatus()).toMatchObject({
      state: 'connected',
      attempt: 2,
      maxAttempts: QUEUE_START_MAX_ATTEMPTS,
      lastError: null,
    });
  });

  it.each([
    ['submit', () => submitQueue()],
    ['export', () => exportQueue()],
  ])('%s stops at the bounded retry ceiling and reports the failure', async (_name, createQueue) => {
    vi.useFakeTimers();
    const logger = new JsonLogger();
    const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const queue = _name === 'submit' ? submitQueue(logger) : exportQueue(logger);
    const start = startInternal(queue).mockRejectedValue(new Error('database unavailable'));

    const pending = queue.start();
    await settleStart();
    await pending;

    expect(start).toHaveBeenCalledTimes(QUEUE_START_MAX_ATTEMPTS);
    expect(queue.getStatus()).toMatchObject({
      state: 'unavailable',
      attempt: QUEUE_START_MAX_ATTEMPTS,
      maxAttempts: QUEUE_START_MAX_ATTEMPTS,
      lastError: 'database unavailable',
    });
    expect(error).toHaveBeenCalledWith(expect.objectContaining({
      event: `${_name}_queue_unavailable`,
      attempt: QUEUE_START_MAX_ATTEMPTS,
      maxAttempts: QUEUE_START_MAX_ATTEMPTS,
    }), _name === 'submit' ? 'SubmitQueue' : 'ExportQueue');
    expect(error).toHaveBeenCalledTimes(1);
    expect(QUEUE_START_INITIAL_BACKOFF_MS).toBeGreaterThan(0);
  });

  it('submit enqueue can start again after an exhausted boot attempt', async () => {
    vi.useFakeTimers();
    const queue = submitQueue();
    const boss = { send: vi.fn().mockResolvedValue('submit-job-id') };
    const start = startInternal(queue).mockRejectedValue(new Error('database unavailable'));
    for (let attempt = 0; attempt < QUEUE_START_MAX_ATTEMPTS; attempt += 1) {
      start.mockRejectedValueOnce(new Error('database unavailable'));
    }
    start.mockImplementationOnce(async () => {
      (queue as unknown as { boss: typeof boss }).boss = boss;
    });

    const firstAttempt = queue.enqueue(submitJob);
    const firstFailure = expect(firstAttempt).rejects.toBeInstanceOf(Error);
    await settleStart();
    await firstFailure;
    await expect(queue.enqueue(submitJob)).resolves.toBeUndefined();
    expect(start).toHaveBeenCalledTimes(QUEUE_START_MAX_ATTEMPTS + 1);
    expect(boss.send).toHaveBeenCalledTimes(1);
  });

  it('export enqueue can start again after an exhausted boot attempt', async () => {
    vi.useFakeTimers();
    const queue = exportQueue();
    const boss = { send: vi.fn().mockResolvedValue('export-job-id') };
    const start = startInternal(queue).mockRejectedValue(new Error('database unavailable'));
    for (let attempt = 0; attempt < QUEUE_START_MAX_ATTEMPTS; attempt += 1) {
      start.mockRejectedValueOnce(new Error('database unavailable'));
    }
    start.mockImplementationOnce(async () => {
      (queue as unknown as { boss: typeof boss }).boss = boss;
    });

    const firstAttempt = queue.enqueue(exportJob);
    const firstFailure = expect(firstAttempt).rejects.toMatchObject({
      code: 'QUEUE_UNAVAILABLE',
    } satisfies Partial<ExportError>);
    await settleStart();
    await firstFailure;
    await expect(queue.enqueue(exportJob)).resolves.toBeUndefined();
    expect(start).toHaveBeenCalledTimes(QUEUE_START_MAX_ATTEMPTS + 1);
    expect(boss.send).toHaveBeenCalledTimes(1);
  });
});
