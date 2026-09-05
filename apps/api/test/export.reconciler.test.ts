import { afterEach, describe, expect, it, vi } from 'vitest';

import { JsonLogger } from '../src/json.logger';
import {
  ExportQueueService,
  EXPORT_HANDOFF_GRACE_MS,
  EXPORT_RECONCILE_INTERVAL_MS,
} from '../src/export/queue.service';
import { InMemoryExportFileStore } from '../src/export/file-store';
import type {
  ExportRepositoryFactory,
  ExportRequestRecord,
  TenantExportRepository,
} from '../src/export/types';

// F53 Part B — the export reconciler must run periodically, and the naive copy
// of the submit queue's 60s interval fails a fresh export in the gap between
// `create()` writing the row and the enqueue that follows. Three fixtures:
// stale orphan is failed, fresh export is spared, and the timer actually exists
// and is cleared on shutdown.

const TENANT = '00000000-0000-0000-0000-0000000000b1';

class RecordingLogger extends JsonLogger {
  readonly logs: unknown[] = [];
  readonly warns: unknown[] = [];
  override log(message: unknown): void { this.logs.push(message); }
  override warn(message: unknown): void { this.warns.push(message); }
  override error(): void { /* swallowed */ }
}

function pendingExport(exportId: string, requestedAt: Date, state: 'QUEUED' | 'RUNNING' = 'QUEUED'): ExportRequestRecord {
  return {
    exportId,
    tenantId: TENANT,
    submissionId: '00000000-0000-0000-0000-0000000000b9',
    format: 'XLSX',
    state,
    fileId: null,
    error: null,
    requestedAt,
  };
}

function serviceWith(
  repositoryFactory: ExportRepositoryFactory,
  logger: JsonLogger = new JsonLogger(),
): ExportQueueService {
  return new ExportQueueService(
    'postgres://unused',
    repositoryFactory,
    new Map(),
    new InMemoryExportFileStore(),
    30,
    logger,
    { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
    10,
    { verifyAllTenants: async () => [] },
  );
}

function reconcile(queue: ExportQueueService, boss: unknown): Promise<void> {
  return (queue as unknown as {
    reconcilePendingExports(value: unknown): Promise<void>;
  }).reconcilePendingExports(boss);
}

describe('F53 export periodic reconciler', () => {
  it('marks a QUEUED export with no live job and a requested_at older than the grace FAILED / WORKER_LOST', async () => {
    const stale = pendingExport('00000000-0000-0000-0000-00000000b101', new Date(Date.now() - EXPORT_HANDOFF_GRACE_MS - 60_000));
    const markFailed = vi.fn(async () => undefined);
    const repository = {
      findPending: async () => [stale],
      markFailed,
    } as unknown as TenantExportRepository;
    const queue = serviceWith({ forTenant: () => repository, listTenantIds: async () => [TENANT] });

    await reconcile(queue, { findJobs: vi.fn(async () => []) });

    expect(markFailed).toHaveBeenCalledWith(stale.exportId, 'WORKER_LOST');
  });

  it('leaves a QUEUED export with no live job untouched while its requested_at is inside the grace', async () => {
    // The control on the regression this part exists to avoid: a reconcile tick
    // between `create()`'s row insert and its enqueue must not fail the export.
    // Watched red by deleting the grace `continue` in reconcilePendingExports:
    // markFailed is then called and this assertion flips.
    const fresh = pendingExport('00000000-0000-0000-0000-00000000b102', new Date(Date.now() - 1_000));
    const markFailed = vi.fn(async () => undefined);
    const logger = new RecordingLogger();
    const repository = {
      findPending: async () => [fresh],
      markFailed,
    } as unknown as TenantExportRepository;
    const queue = serviceWith({ forTenant: () => repository, listTenantIds: async () => [TENANT] }, logger);

    await reconcile(queue, { findJobs: vi.fn(async () => []) });

    expect(markFailed).not.toHaveBeenCalled();
    expect(logger.logs).toContainEqual(
      expect.objectContaining({ event: 'export_reconcile_handoff_pending', exportId: fresh.exportId }),
    );
  });

  it('installs the 60s periodic reconciler, runs it, and clears it on shutdown', async () => {
    vi.useFakeTimers();
    try {
      const findJobs = vi.fn(async () => []);
      const client = {
        on: vi.fn(),
        start: vi.fn(async () => client),
        stop: vi.fn(async () => undefined),
        createQueue: vi.fn(async () => undefined),
        updateQueue: vi.fn(async () => undefined),
        work: vi.fn(async () => 'f53-reconciler-worker'),
        schedule: vi.fn(async () => undefined),
        findJobs,
      };
      const queue = serviceWith({ forTenant: () => ({} as TenantExportRepository), listTenantIds: async () => [] });
      vi.spyOn(queue as unknown as { startInternal(): Promise<void> }, 'startInternal').mockImplementation(async () => {
        await (queue as unknown as { startWithClient(value: unknown): Promise<void> }).startWithClient(client);
      });

      await queue.start();
      expect(findJobs).toHaveBeenCalledTimes(1); // boot reconcile only

      await vi.advanceTimersByTimeAsync(EXPORT_RECONCILE_INTERVAL_MS);
      expect(findJobs).toHaveBeenCalledTimes(2); // one periodic tick at 60s

      // A second tick, and this is the assertion that makes the fixture about
      // periodicity. With only the first advance, a setTimeout — which fires
      // once and is exactly the pre-round defect — satisfies every other line
      // here. Watched red by swapping setInterval for setTimeout in the source.
      await vi.advanceTimersByTimeAsync(EXPORT_RECONCILE_INTERVAL_MS);
      expect(findJobs).toHaveBeenCalledTimes(3); // it repeats, not fires once

      await (queue as unknown as { onApplicationShutdown(): Promise<void> }).onApplicationShutdown();
      await vi.advanceTimersByTimeAsync(EXPORT_RECONCILE_INTERVAL_MS * 3);
      expect(findJobs).toHaveBeenCalledTimes(3); // cleared — no fourth call
    } finally {
      vi.useRealTimers();
    }
  });
});

afterEach(() => {
  vi.clearAllMocks();
});
