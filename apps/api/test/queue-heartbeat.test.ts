import { afterEach, describe, expect, it, vi } from 'vitest';

import { JsonLogger } from '../src/json.logger';
import { ExportQueueService } from '../src/export/queue.service';
import { InMemoryExportFileStore } from '../src/export/file-store';
import { SubmitRecalculationLimiter } from '../src/submission/submit-processing.service';
import { SubmissionSubmitQueueService } from '../src/submission/submit-queue.service';
import { QUEUE_HEARTBEAT_INTERVAL_MS } from '../src/queue/start-retry';

// F54 Parts B and C — one mechanism. `boss.getQueue(name)` is the heartbeat and
// returns the four backlog counts. Interval 60s, `unref`'d, cleared on shutdown,
// nothing gates on it. Proven per service so the export queue — the second copy —
// is covered too.

interface LogLine { readonly event?: unknown; readonly [key: string]: unknown }

class RecordingLogger extends JsonLogger {
  readonly logs: LogLine[] = [];
  readonly errors: LogLine[] = [];
  override log(message: unknown): void { this.logs.push(message as LogLine); }
  override error(message: unknown): void { this.errors.push(message as LogLine); }
  override warn(): void { /* ignored */ }
}

const SAMPLE = { queuedCount: 9, activeCount: 3, readyCount: 7, deferredCount: 2 };

function fakeClient(getQueue: ReturnType<typeof vi.fn>) {
  return {
    on: vi.fn(),
    start: vi.fn(async function (this: unknown) { return this; }),
    stop: vi.fn(async () => undefined),
    createQueue: vi.fn(async () => undefined),
    updateQueue: vi.fn(async () => undefined),
    findJobs: vi.fn(async () => []),
    getJobById: vi.fn(async () => null),
    send: vi.fn(async () => 'job'),
    schedule: vi.fn(async () => undefined),
    work: vi.fn(async () => 'worker'),
    getQueue,
  };
}

function submitService(logger: JsonLogger): SubmissionSubmitQueueService {
  return new SubmissionSubmitQueueService(
    'postgres://unused',
    { process: vi.fn(), recover: vi.fn() } as never,
    { listTenantIds: vi.fn(async () => []), forTenant: vi.fn() } as never,
    new SubmitRecalculationLimiter(1),
    logger,
    { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
    10,
  );
}

function exportService(logger: JsonLogger): ExportQueueService {
  return new ExportQueueService(
    'postgres://unused',
    { listTenantIds: vi.fn(async () => []), forTenant: vi.fn() },
    new Map(),
    new InMemoryExportFileStore(),
    30,
    logger,
    { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
    10,
    { verifyAllTenants: async () => [] },
  );
}

async function boot(service: object, client: object): Promise<void> {
  vi.spyOn(service as { startInternal: () => Promise<void> }, 'startInternal').mockImplementation(async () => {
    await (service as { startWithClient(value: unknown): Promise<void> }).startWithClient(client);
  });
  await (service as { start(): Promise<void> }).start();
}

function health(service: object) {
  return (service as { getHealth(): { startup: string; heartbeat: string; backlog: unknown } }).getHealth();
}

const CASES: ReadonlyArray<{
  readonly name: string;
  readonly make: (logger: JsonLogger) => object;
  readonly backlogEvent: string;
  readonly failedEvent: string;
  readonly queueName: string;
}> = [
  { name: 'submit', make: submitService, backlogEvent: 'submit_queue_backlog', failedEvent: 'submit_queue_heartbeat_failed', queueName: 'tide-submit-recalc' },
  { name: 'export', make: exportService, backlogEvent: 'export_queue_backlog', failedEvent: 'export_queue_heartbeat_failed', queueName: 'tide-export-xlsx' },
];

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each(CASES)('$name queue heartbeat and backlog', (testCase) => {
  it('is unknown/null before the first sample, then reports ok with the four counts and a stdout line', async () => {
    vi.useFakeTimers();
    const logger = new RecordingLogger();
    const getQueue = vi.fn(async () => ({ ...SAMPLE }));
    const service = testCase.make(logger);
    try {
      await boot(service, fakeClient(getQueue));

      expect(health(service)).toEqual({ startup: 'connected', heartbeat: 'unknown', backlog: null });
      expect(getQueue).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(QUEUE_HEARTBEAT_INTERVAL_MS);

      expect(getQueue).toHaveBeenCalledExactlyOnceWith(testCase.queueName);
      expect(health(service)).toEqual({ startup: 'connected', heartbeat: 'ok', backlog: SAMPLE });

      const line = logger.logs.find((entry) => entry.event === testCase.backlogEvent);
      expect(line).toMatchObject({
        event: testCase.backlogEvent,
        queue: testCase.queueName,
        queuedCount: 9, activeCount: 3, readyCount: 7, deferredCount: 2,
      });
    } finally {
      await (service as { onApplicationShutdown(): Promise<void> }).onApplicationShutdown();
    }
  });

  it('reports failed on a rejecting getQueue, logs it, and never serialises the message', async () => {
    vi.useFakeTimers();
    const logger = new RecordingLogger();
    const getQueue = vi.fn()
      .mockResolvedValueOnce({ ...SAMPLE })
      .mockRejectedValue(new Error('connection terminated unexpectedly'));
    const service = testCase.make(logger);
    try {
      await boot(service, fakeClient(getQueue));

      await vi.advanceTimersByTimeAsync(QUEUE_HEARTBEAT_INTERVAL_MS);
      expect(health(service).heartbeat).toBe('ok');

      await vi.advanceTimersByTimeAsync(QUEUE_HEARTBEAT_INTERVAL_MS);
      expect(health(service).heartbeat).toBe('failed');

      const failure = logger.errors.find((entry) => entry.event === testCase.failedEvent);
      expect(failure).toMatchObject({ event: testCase.failedEvent, queue: testCase.queueName });
      // The message is present in the log line but the health object has no
      // field that could carry it into the response body.
      expect(Object.keys(health(service))).toEqual(['startup', 'heartbeat', 'backlog']);
    } finally {
      await (service as { onApplicationShutdown(): Promise<void> }).onApplicationShutdown();
    }
  });

  it('clears the heartbeat interval on shutdown', async () => {
    vi.useFakeTimers();
    const getQueue = vi.fn(async () => ({ ...SAMPLE }));
    const service = testCase.make(new RecordingLogger());
    await boot(service, fakeClient(getQueue));

    await vi.advanceTimersByTimeAsync(QUEUE_HEARTBEAT_INTERVAL_MS);
    expect(getQueue).toHaveBeenCalledTimes(1);

    await (service as { onApplicationShutdown(): Promise<void> }).onApplicationShutdown();
    await vi.advanceTimersByTimeAsync(QUEUE_HEARTBEAT_INTERVAL_MS * 3);
    expect(getQueue).toHaveBeenCalledTimes(1);
  });
});
