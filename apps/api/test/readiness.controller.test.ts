import { describe, expect, it } from 'vitest';

import { ReadinessController } from '../src/readiness.controller';
import type { QueueHealth } from '../src/queue/start-retry';

function response() {
  let statusCode = 0;
  let body: unknown;
  return {
    status: (code: number) => { statusCode = code; return { json: (value: unknown) => { body = value; } }; },
    read: () => ({ statusCode, body }),
  };
}

function health(overrides: Partial<QueueHealth> = {}): QueueHealth {
  return { startup: 'connected', heartbeat: 'unknown', backlog: null, ...overrides };
}

function controller(
  databaseReady: boolean,
  submit: QueueHealth,
  exportQueue: QueueHealth,
): ReadinessController {
  return new ReadinessController(
    { check: async () => databaseReady },
    { getHealth: () => submit },
    { getHealth: () => exportQueue },
  );
}

describe('ReadinessController', () => {
  // F53 C1 reversed this assertion: a 'starting' submit queue is not ready,
  // because that ~31 s window is exactly when a load-shed submit strands.
  it('reports every check without serialising queue errors and treats a starting submit queue as not ready', async () => {
    const result = response();
    await controller(
      true,
      health({ startup: 'starting', heartbeat: 'unknown', backlog: null }),
      health({ startup: 'unavailable', heartbeat: 'unknown', backlog: null }),
    ).ready(result as never);

    expect(result.read()).toEqual({
      statusCode: 503,
      body: {
        status: 'not_ready', service: 'api', version: 'unknown',
        checks: {
          database: { state: 'ok' },
          submitQueue: { startup: 'starting', heartbeat: 'unknown', backlog: null },
          exportQueue: { startup: 'unavailable', heartbeat: 'unknown', backlog: null },
        },
      },
    });
  });

  it('returns 503 when the database fails or submit startup is unavailable', async () => {
    const result = response();
    await controller(
      false,
      health({ startup: 'unavailable', heartbeat: 'failed', backlog: null }),
      health({ startup: 'connected', heartbeat: 'ok', backlog: { queuedCount: 0, activeCount: 0, readyCount: 0, deferredCount: 0 } }),
    ).ready(result as never);

    expect(result.read()).toEqual({
      statusCode: 503,
      body: {
        status: 'not_ready', service: 'api', version: 'unknown',
        checks: {
          database: { state: 'failed' },
          submitQueue: { startup: 'unavailable', heartbeat: 'failed', backlog: null },
          exportQueue: { startup: 'connected', heartbeat: 'ok', backlog: { queuedCount: 0, activeCount: 0, readyCount: 0, deferredCount: 0 } },
        },
      },
    });
  });

  // The asymmetry: a dead export queue fails exports cleanly with a reconciler
  // that retries, so it does not gate readiness.
  it('is ready when the database and submit queue are up even if the export queue is unavailable', async () => {
    const result = response();
    await controller(
      true,
      health({ startup: 'connected', heartbeat: 'ok', backlog: { queuedCount: 0, activeCount: 0, readyCount: 0, deferredCount: 0 } }),
      health({ startup: 'unavailable', heartbeat: 'failed', backlog: null }),
    ).ready(result as never);

    expect(result.read()).toMatchObject({
      statusCode: 200,
      body: { status: 'ready', checks: { submitQueue: { startup: 'connected' }, exportQueue: { startup: 'unavailable' } } },
    });
  });

  // Part B: the heartbeat is reported and deliberately does NOT gate. A failed
  // heartbeat on an otherwise-connected submit queue still answers 200/ready.
  // Watched red both ways: (1) in the sampler — hardcode heartbeat 'ok' and the
  // service-level queue-heartbeat.test.ts goes red; (2) here — add
  // `&& submitHealth.heartbeat !== 'failed'` to `ready` in the controller and
  // this `status: 'ready'` assertion goes red.
  it('reports a failed heartbeat without gating readiness', async () => {
    const result = response();
    await controller(
      true,
      health({ startup: 'connected', heartbeat: 'failed', backlog: null }),
      health({ startup: 'connected', heartbeat: 'ok', backlog: { queuedCount: 0, activeCount: 0, readyCount: 0, deferredCount: 0 } }),
    ).ready(result as never);

    const { statusCode, body } = result.read() as { statusCode: number; body: { status: string; checks: { submitQueue: QueueHealth } } };
    expect(statusCode).toBe(200);
    expect(body.status).toBe('ready');
    expect(body.checks.submitQueue.heartbeat).toBe('failed');
  });

  // Part C: the backlog sample reaches the body beside heartbeat, for both queues.
  it('carries the cached backlog counts into the readyz body for both queues', async () => {
    const result = response();
    await controller(
      true,
      health({ startup: 'connected', heartbeat: 'ok', backlog: { queuedCount: 7, activeCount: 2, readyCount: 5, deferredCount: 2 } }),
      health({ startup: 'connected', heartbeat: 'ok', backlog: { queuedCount: 3, activeCount: 1, readyCount: 3, deferredCount: 0 } }),
    ).ready(result as never);

    const { body } = result.read() as { body: { checks: { submitQueue: QueueHealth; exportQueue: QueueHealth } } };
    expect(body.checks.submitQueue.backlog).toEqual({ queuedCount: 7, activeCount: 2, readyCount: 5, deferredCount: 2 });
    expect(body.checks.exportQueue.backlog).toEqual({ queuedCount: 3, activeCount: 1, readyCount: 3, deferredCount: 0 });
  });
});
