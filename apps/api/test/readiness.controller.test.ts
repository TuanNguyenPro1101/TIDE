import { describe, expect, it } from 'vitest';

import { ReadinessController } from '../src/readiness.controller';

function response() {
  let statusCode = 0;
  let body: unknown;
  return {
    status: (code: number) => { statusCode = code; return { json: (value: unknown) => { body = value; } }; },
    read: () => ({ statusCode, body }),
  };
}

describe('ReadinessController', () => {
  it('reports every check without serialising queue errors and allows startup queues', async () => {
    const controller = new ReadinessController(
      { check: async () => true },
      { getStatus: () => ({ state: 'starting', attempt: 1, maxAttempts: 6, lastError: 'postgres://secret@example' }) },
      { getStatus: () => ({ state: 'unavailable', attempt: 6, maxAttempts: 6, lastError: 'raw pg-boss error' }) },
    );
    const result = response();

    await controller.ready(result as never);

    expect(result.read()).toEqual({
      statusCode: 200,
      body: {
        status: 'ready', service: 'api', version: 'unknown',
        checks: { database: { state: 'ok' }, submitQueue: { startup: 'starting' }, exportQueue: { startup: 'unavailable' } },
      },
    });
  });

  it('returns 503 when the database fails or submit startup is unavailable', async () => {
    const controller = new ReadinessController(
      { check: async () => false },
      { getStatus: () => ({ state: 'unavailable', attempt: 6, maxAttempts: 6, lastError: 'raw' }) },
      { getStatus: () => ({ state: 'connected', attempt: 1, maxAttempts: 6, lastError: null }) },
    );
    const result = response();

    await controller.ready(result as never);

    expect(result.read()).toEqual({
      statusCode: 503,
      body: {
        status: 'not_ready', service: 'api', version: 'unknown',
        checks: { database: { state: 'failed' }, submitQueue: { startup: 'unavailable' }, exportQueue: { startup: 'connected' } },
      },
    });
  });
});
