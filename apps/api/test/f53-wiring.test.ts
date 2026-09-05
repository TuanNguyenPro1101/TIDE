import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiEnvironmentSchema } from '@tide/shared';
import { JsonLogger } from '../src/json.logger';
import {
  ExportQueueService,
  EXPORT_QUEUE_NAME,
  EXPORT_RETENTION_QUEUE_NAME,
} from '../src/export/queue.service';
import { InMemoryExportFileStore } from '../src/export/file-store';

// F53 Part A — the export queue's drain knobs, mirroring F50's f50-wiring.test.ts.
// A wiring test that only asserts createQueue's argument would stay green while
// the behaviour is absent: createQueue's SQL ends `ON CONFLICT DO NOTHING`, so
// updateQueue is what actually applies `notify`. Assert every seam, and assert
// the retention queue is NOT given the fast poll.

const bossHarness = vi.hoisted(() => {
  const client = {
    on: vi.fn(),
    start: vi.fn(async () => client),
    stop: vi.fn(async () => undefined),
    createQueue: vi.fn(async () => undefined),
    updateQueue: vi.fn(async () => undefined),
    work: vi.fn(async () => 'f53-worker'),
    findJobs: vi.fn(async () => []),
    schedule: vi.fn(async () => undefined),
  };
  return {
    client,
    options: undefined as Record<string, unknown> | undefined,
  };
});

vi.mock('pg-boss', () => ({
  default: vi.fn((options: Record<string, unknown>) => {
    bossHarness.options = options;
    return bossHarness.client;
  }),
}));

const environmentBase = {
  NODE_ENV: 'test',
  PORT: 3000,
  DATABASE_URL: 'postgres://tide:tide_dev_password@127.0.0.1:15432/tide',
  KEYCLOAK_ISSUER_URL: 'http://localhost:8081/realms/tide',
  KEYCLOAK_AUDIENCE: 'tide-api',
  EXPORT_DIRECTORY: './var/exports',
};

function queueService(configuration: { readonly pollingIntervalSeconds: number; readonly notify: boolean; readonly batchSize: number }): ExportQueueService {
  return new ExportQueueService(
    'postgres://unused',
    { listTenantIds: vi.fn(async () => []), forTenant: vi.fn() },
    new Map(),
    new InMemoryExportFileStore(),
    30,
    new JsonLogger(),
    configuration,
    10,
    { verifyAllTenants: async () => [] },
  );
}

afterEach(() => {
  bossHarness.options = undefined;
  vi.clearAllMocks();
});

describe('F53 export queue-drain configuration', () => {
  it('parses defaults and both explicit notify spellings without truthiness coercion', () => {
    const defaults = apiEnvironmentSchema.parse(environmentBase);
    const disabled = apiEnvironmentSchema.parse({
      ...environmentBase,
      EXPORT_QUEUE_POLLING_INTERVAL_SECONDS: '1.5',
      EXPORT_QUEUE_NOTIFY: 'false',
      EXPORT_QUEUE_BATCH_SIZE: '3',
    });
    const enabled = apiEnvironmentSchema.parse({ ...environmentBase, EXPORT_QUEUE_NOTIFY: 'true' });

    // The schema default is today's pg-boss behaviour: a checkout with no
    // environment variables is unchanged. The deployment overrides the poll.
    expect(defaults.EXPORT_QUEUE_POLLING_INTERVAL_SECONDS).toBe(2);
    expect(defaults.EXPORT_QUEUE_NOTIFY).toBe(false);
    expect(defaults.EXPORT_QUEUE_BATCH_SIZE).toBe(1);
    expect(disabled.EXPORT_QUEUE_POLLING_INTERVAL_SECONDS).toBe(1.5);
    expect(disabled.EXPORT_QUEUE_NOTIFY).toBe(false);
    expect(disabled.EXPORT_QUEUE_BATCH_SIZE).toBe(3);
    expect(enabled.EXPORT_QUEUE_NOTIFY).toBe(true);
  });

  it('refuses a polling interval pg-boss would assert on', () => {
    // pg-boss asserts pollingIntervalSeconds >= 0.5 (attorney.js:498). Without
    // this bound the pod boots and then dies inside the library naming no
    // variable. Assert the behaviour at the boundary, not the constant.
    expect(() => apiEnvironmentSchema.parse({
      ...environmentBase,
      EXPORT_QUEUE_POLLING_INTERVAL_SECONDS: '0.25',
    })).toThrow();
    expect(apiEnvironmentSchema.parse({
      ...environmentBase,
      EXPORT_QUEUE_POLLING_INTERVAL_SECONDS: '0.5',
    }).EXPORT_QUEUE_POLLING_INTERVAL_SECONDS).toBe(0.5);
  });

  it('passes all three values to the real pg-boss construction seam, notify on both createQueue and updateQueue for both queues', async () => {
    const queue = queueService({ pollingIntervalSeconds: 1.5, notify: true, batchSize: 3 });

    try {
      await queue.start();

      expect(bossHarness.options).toMatchObject({ useListenNotify: true });
      expect(bossHarness.client.createQueue).toHaveBeenCalledWith(EXPORT_QUEUE_NAME, { notify: true });
      expect(bossHarness.client.updateQueue).toHaveBeenCalledWith(EXPORT_QUEUE_NAME, { notify: true });
      expect(bossHarness.client.createQueue).toHaveBeenCalledWith(EXPORT_RETENTION_QUEUE_NAME, { notify: true });
      expect(bossHarness.client.updateQueue).toHaveBeenCalledWith(EXPORT_RETENTION_QUEUE_NAME, { notify: true });
      expect(bossHarness.client.work).toHaveBeenCalledWith(
        EXPORT_QUEUE_NAME,
        { pollingIntervalSeconds: 1.5, batchSize: 3 },
        expect.any(Function),
      );
      // The retention queue keeps pg-boss's default poll: work() is called with
      // no options at all, one job a day with nobody waiting.
      expect(bossHarness.client.work).toHaveBeenCalledWith(
        EXPORT_RETENTION_QUEUE_NAME,
        expect.any(Function),
      );
    } finally {
      await queue.onApplicationShutdown();
    }
  });

  it('omits the listener option and disables notify on both queues when notify is disabled', async () => {
    const queue = queueService({ pollingIntervalSeconds: 2, notify: false, batchSize: 1 });

    try {
      await queue.start();

      expect(bossHarness.options).not.toHaveProperty('useListenNotify');
      expect(bossHarness.client.createQueue).toHaveBeenCalledWith(EXPORT_QUEUE_NAME, { notify: false });
      expect(bossHarness.client.updateQueue).toHaveBeenCalledWith(EXPORT_QUEUE_NAME, { notify: false });
      expect(bossHarness.client.createQueue).toHaveBeenCalledWith(EXPORT_RETENTION_QUEUE_NAME, { notify: false });
      expect(bossHarness.client.updateQueue).toHaveBeenCalledWith(EXPORT_RETENTION_QUEUE_NAME, { notify: false });
      expect(bossHarness.client.work).toHaveBeenCalledWith(
        EXPORT_QUEUE_NAME,
        { pollingIntervalSeconds: 2, batchSize: 1 },
        expect.any(Function),
      );
    } finally {
      await queue.onApplicationShutdown();
    }
  });
});
