import { describe, expect, afterEach, it, vi } from 'vitest';

import { apiEnvironmentSchema } from '@tide/shared';
import { JsonLogger } from '../../src/json.logger';
import { SubmitRecalculationLimiter } from '../../src/submission/submit-processing.service';
import { SubmissionSubmitQueueService } from '../../src/submission/submit-queue.service';

const bossHarness = vi.hoisted(() => {
  const client = {
    on: vi.fn(),
    start: vi.fn(async () => client),
    stop: vi.fn(async () => undefined),
    createQueue: vi.fn(async () => undefined),
    updateQueue: vi.fn(async () => undefined),
    work: vi.fn(async () => 'f50-worker'),
    findJobs: vi.fn(async () => []),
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

function queueService(configuration: { readonly pollingIntervalSeconds: number; readonly notify: boolean; readonly batchSize: number }): SubmissionSubmitQueueService {
  return new SubmissionSubmitQueueService(
    'postgres://unused',
    { process: vi.fn(), recover: vi.fn() } as never,
    { listTenantIds: vi.fn(async () => []), forTenant: vi.fn() } as never,
    new SubmitRecalculationLimiter(1),
    new JsonLogger(),
    configuration,
    10,
  );
}

afterEach(() => {
  bossHarness.options = undefined;
  vi.clearAllMocks();
});

describe('F50 queue-drain configuration', () => {
  it('parses defaults and both explicit notify spellings without truthiness coercion', () => {
    const defaults = apiEnvironmentSchema.parse(environmentBase);
    const disabled = apiEnvironmentSchema.parse({
      ...environmentBase,
      SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS: '1.5',
      SUBMIT_QUEUE_NOTIFY: 'false',
      SUBMIT_QUEUE_BATCH_SIZE: '3',
    });
    const enabled = apiEnvironmentSchema.parse({ ...environmentBase, SUBMIT_QUEUE_NOTIFY: 'true' });

    expect(defaults.SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS).toBe(2);
    expect(defaults.SUBMIT_QUEUE_NOTIFY).toBe(false);
    expect(defaults.SUBMIT_QUEUE_BATCH_SIZE).toBe(1);
    expect(disabled.SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS).toBe(1.5);
    expect(disabled.SUBMIT_QUEUE_NOTIFY).toBe(false);
    expect(disabled.SUBMIT_QUEUE_BATCH_SIZE).toBe(3);
    expect(enabled.SUBMIT_QUEUE_NOTIFY).toBe(true);
  });

  it('refuses a polling interval pg-boss would assert on', () => {
    // pg-boss asserts pollingIntervalSeconds >= 0.5 (attorney.js:498). Without
    // this bound the pod boots and then dies inside the library, naming no
    // variable. Assert the behaviour at the boundary, not the constant.
    expect(() => apiEnvironmentSchema.parse({
      ...environmentBase,
      SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS: '0.25',
    })).toThrow();
    expect(apiEnvironmentSchema.parse({
      ...environmentBase,
      SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS: '0.5',
    }).SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS).toBe(0.5);
  });

  it('passes all three values to the real pg-boss construction seam', async () => {
    const queue = queueService({ pollingIntervalSeconds: 1.5, notify: true, batchSize: 3 });

    try {
      await queue.start();

      expect(bossHarness.options).toMatchObject({ useListenNotify: true });
      expect(bossHarness.client.createQueue).toHaveBeenCalledWith('tide-submit-recalc', { notify: true });
      expect(bossHarness.client.updateQueue).toHaveBeenCalledWith('tide-submit-recalc', { notify: true });
      expect(bossHarness.client.work).toHaveBeenCalledWith(
        'tide-submit-recalc',
        { pollingIntervalSeconds: 1.5, batchSize: 3 },
        expect.any(Function),
      );
    } finally {
      await queue.onApplicationShutdown();
    }
  });

  it('omits the listener option when notify is disabled', async () => {
    const queue = queueService({ pollingIntervalSeconds: 2, notify: false, batchSize: 1 });

    try {
      await queue.start();

      expect(bossHarness.options).not.toHaveProperty('useListenNotify');
      expect(bossHarness.client.createQueue).toHaveBeenCalledWith('tide-submit-recalc', { notify: false });
      expect(bossHarness.client.updateQueue).toHaveBeenCalledWith('tide-submit-recalc', { notify: false });
      expect(bossHarness.client.work).toHaveBeenCalledWith(
        'tide-submit-recalc',
        { pollingIntervalSeconds: 2, batchSize: 1 },
        expect.any(Function),
      );
    } finally {
      await queue.onApplicationShutdown();
    }
  });
});
