import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SUBMIT_QUEUE_NAME } from '../src/submission/submit-queue.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

type RealBoss = {
  start(): Promise<RealBoss>;
  stop(): Promise<void>;
  createQueue(name: string): Promise<void>;
  send(
    name: string,
    data: object,
    options: { readonly id: string; readonly retryLimit: number },
  ): Promise<string | null>;
  fail(name: string, id: string): Promise<unknown>;
  getJobById(name: string, id: string): Promise<{ readonly id: string; readonly state: string } | null>;
};

type BossConstructor = new (options: {
  readonly connectionString: string;
  readonly createSchema: boolean;
  readonly migrate: boolean;
  readonly supervise: boolean;
}) => RealBoss;

type BossModule = {
  readonly default?: BossConstructor;
  readonly PgBoss?: BossConstructor;
};

const IDS = {
  failed: '00000000-0000-4000-8000-00000000f101',
  fresh: '00000000-0000-4000-8000-00000000f102',
} as const;

describe('pg-boss submit idempotency semantics', () => {
  let testDatabase: TestDatabase;
  let boss: RealBoss;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    const imported = await import('pg-boss') as unknown as BossModule;
    const PgBoss = imported.default ?? imported.PgBoss;
    if (!PgBoss) throw new Error('pg-boss module did not expose a constructor.');
    boss = new PgBoss({
      connectionString: testDatabase.connectionString,
      createSchema: true,
      migrate: true,
      supervise: false,
    });
    await boss.start();
    await boss.createQueue(SUBMIT_QUEUE_NAME);
  }, 30_000);

  afterAll(async () => {
    await boss?.stop();
    await testDatabase?.cleanup();
  }, 30_000);

  it('returns null for a failed duplicate while a different id still enqueues', async () => {
    const job = {
      tenantId: '00000000-0000-4000-8000-00000000f103',
      submissionId: '00000000-0000-4000-8000-00000000f104',
      actor: { userId: 'pgboss-test-actor', entityId: '00000000-0000-4000-8000-00000000f105' },
      comment: null,
      idempotencyKey: IDS.failed,
    };

    await expect(boss.send(SUBMIT_QUEUE_NAME, job, { id: IDS.failed, retryLimit: 0 }))
      .resolves.toBe(IDS.failed);
    await boss.fail(SUBMIT_QUEUE_NAME, IDS.failed);
    await expect(boss.getJobById(SUBMIT_QUEUE_NAME, IDS.failed))
      .resolves.toMatchObject({ id: IDS.failed, state: 'failed' });

    await expect(boss.send(SUBMIT_QUEUE_NAME, job, { id: IDS.failed, retryLimit: 0 }))
      .resolves.toBeNull();
    await expect(boss.send(
      SUBMIT_QUEUE_NAME,
      { ...job, idempotencyKey: IDS.fresh },
      { id: IDS.fresh, retryLimit: 0 },
    )).resolves.toBe(IDS.fresh);
  });
});
