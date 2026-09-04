import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, type TideDatabase } from '@tide/db';
import { sql } from 'kysely';

import { apiEnvironmentSchema } from '@tide/shared';
import { SUBMIT_QUEUE_APPLICATION_NAME, SUBMIT_QUEUE_NAME } from '../../src/submission/submit-queue.service';
import { EXPORT_QUEUE_APPLICATION_NAME } from '../../src/export/queue.service';
import { createTestDatabase, type TestDatabase } from '../support/test-database';

/**
 * F52 A3 — the connection budget PTSC provisions against.
 *
 * Two different questions, kept apart:
 *  - the CONFIGURED worst case is arithmetic over three pool caps, and is what
 *    a DBA sizes `max_connections` for;
 *  - the CAP itself is proved by exceeding it — a workload that never opens
 *    more than three connections cannot tell a cap of 3 from a cap of 20.
 *
 * All numbers here are from an ARM64 laptop against Compose PostgreSQL 17 on
 * 127.0.0.1:15432.
 */

interface BossClient {
  start(): Promise<BossClient>;
  stop(options?: { graceful?: boolean; timeout?: number }): Promise<void>;
  createQueue(name: string): Promise<void>;
  send(name: string, data: object, options: { readonly id: string; readonly retryLimit: number }): Promise<string | null>;
}
interface BossModule {
  readonly default?: new (options: Record<string, unknown>) => BossClient;
  readonly PgBoss?: new (options: Record<string, unknown>) => BossClient;
}

async function makeBoss(connectionString: string, max: number, applicationName: string): Promise<BossClient> {
  const imported = (await import('pg-boss')) as unknown as BossModule;
  const PgBoss = imported.default ?? imported.PgBoss;
  if (!PgBoss) throw new Error('pg-boss module did not expose a constructor.');
  const boss = new PgBoss({
    connectionString,
    createSchema: true,
    migrate: true,
    supervise: false,
    max,
    application_name: applicationName,
  });
  await boss.start();
  await boss.createQueue(SUBMIT_QUEUE_NAME);
  return boss;
}

function submitJob(index: number): object {
  return {
    tenantId: '00000000-0000-4000-8000-0000000c0001',
    submissionId: `00000000-0000-4000-8000-0000000c${String(1000 + index).slice(-4)}`,
    actor: { userId: 'f52-cap-proof', entityId: '00000000-0000-4000-8000-0000000c0002' },
    comment: null,
    idempotencyKey: `00000000-0000-4000-8000-0000000c${String(9000 + index).slice(-4)}`,
  };
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const F52_CAP_LOCKER_APPLICATION_NAME = 'f52-cap-locker';
const F52_CAP_OBSERVER_APPLICATION_NAME = 'f52-cap-observer';
const F52_DEMAND_OBSERVER_APPLICATION_NAME = 'f52-demand-observer';
const F61_HELD_OBSERVER_APPLICATION_NAME = 'f61-held-observer';
const F52_ASSERTION_APPLICATION_NAME = 'f52-session-assertion';

function capApplicationName(cap: number): string {
  return `pgboss-cap-${cap}-${Math.floor(cap * 7 + 3)}`;
}

function connectionWithApplicationName(connectionString: string, applicationName: string): string {
  const url = new URL(connectionString);
  url.searchParams.set('application_name', applicationName);
  return url.toString();
}

function namedDatabase(connectionString: string, applicationName: string): TideDatabase {
  return createDatabase({ connectionString: connectionWithApplicationName(connectionString, applicationName) });
}

async function assertNoF52Sessions(
  testDatabase: TestDatabase,
  applicationNames: readonly string[],
): Promise<void> {
  const assertionDatabase = namedDatabase(testDatabase.connectionString, F52_ASSERTION_APPLICATION_NAME);
  try {
    const { rows } = await sql<{ readonly application_name: string; readonly count: number }>`
      SELECT application_name, count(*)::int AS count
      FROM pg_stat_activity
      WHERE datname = current_database()
        AND application_name IN (${sql.join(applicationNames.map((name) => sql`${name}`))})
      GROUP BY application_name
    `.execute(assertionDatabase);
    const active = rows
      .filter((row) => Number(row.count) > 0)
      .map((row) => `${row.application_name}=${row.count}`);
    if (active.length > 0) {
      throw new Error(`F52 teardown sessions remain: ${active.join(', ')}`);
    }
  } finally {
    await assertionDatabase.destroy();
  }
}

/**
 * Boot a pg-boss client at `cap`, take an ACCESS EXCLUSIVE lock on pgboss.job
 * from an owner transaction so every send() blocks holding its pool
 * connection, fire six concurrent sends, and sample how many server sessions
 * the client's pool actually opens. Release the lock and require all six to
 * complete — a cap that deadlocks is not a cap that works.
 */
async function runCapProof(
  testDatabase: TestDatabase,
  cap: number,
): Promise<{ readonly peakSessions: number; readonly allCompleted: boolean }> {
  const applicationName = capApplicationName(cap);
  const boss = await makeBoss(testDatabase.connectionString, cap, applicationName);
  const locker = namedDatabase(testDatabase.connectionString, F52_CAP_LOCKER_APPLICATION_NAME);
  const observer = namedDatabase(testDatabase.connectionString, F52_CAP_OBSERVER_APPLICATION_NAME);

  let release!: () => void;
  const lockHeld = new Promise<void>((resolve) => { release = resolve; });
  const lockAcquired = new Promise<void>((resolve, reject) => {
    void locker.transaction().execute(async (trx) => {
      await sql`LOCK TABLE pgboss.job IN ACCESS EXCLUSIVE MODE`.execute(trx);
      resolve();
      await lockHeld;
    }).catch(reject);
  });

  try {
    await lockAcquired;

    const sends = Array.from({ length: 6 }, (_, index) =>
      boss.send(SUBMIT_QUEUE_NAME, submitJob(index), { id: submitJobId(index), retryLimit: 0 }));

    let peakSessions = 0;
    for (let sample = 0; sample < 60; sample += 1) {
      const { rows } = await sql<{ readonly count: number }>`
        SELECT count(*)::int AS count
        FROM pg_stat_activity
        WHERE datname = current_database()
          AND application_name = ${applicationName}
      `.execute(observer);
      peakSessions = Math.max(peakSessions, Number(rows[0]?.count ?? 0));
      await wait(25);
    }

    release();
    const results = await Promise.all(sends);
    const allCompleted = results.length === 6 && results.every((value) => value !== undefined);
    console.log(JSON.stringify({ kind: 'f52-cap-proof', cap, peakSessions, allCompleted }));
    return { peakSessions, allCompleted };
  } finally {
    release();
    await Promise.all([
      boss.stop({ graceful: false, timeout: 5_000 }),
      locker.destroy(),
      observer.destroy(),
    ]);
  }
}

function submitJobId(index: number): string {
  return `00000000-0000-4000-8000-0000000c${String(7000 + index).slice(-4)}`;
}

describe('F52 A3 — configured connection budget', () => {
  it('is R x (application + submit-queue + export-queue) pool maxima, 30 per pod at the shipped defaults', () => {
    const defaults = apiEnvironmentSchema.parse({
      NODE_ENV: 'test',
      PORT: 3000,
      DATABASE_URL: 'postgres://tide:tide@127.0.0.1:15432/tide',
      KEYCLOAK_ISSUER_URL: 'http://localhost:8080/realms/tide',
      KEYCLOAK_AUDIENCE: 'tide-api',
      EXPORT_DIRECTORY: './var/exports',
    });

    const perReplica = defaults.DATABASE_MAX_CONNECTIONS
      + defaults.SUBMIT_QUEUE_MAX_CONNECTIONS
      + defaults.EXPORT_QUEUE_MAX_CONNECTIONS;

    expect(defaults.DATABASE_MAX_CONNECTIONS).toBe(10);
    expect(defaults.SUBMIT_QUEUE_MAX_CONNECTIONS).toBe(10);
    expect(defaults.EXPORT_QUEUE_MAX_CONNECTIONS).toBe(10);
    expect(perReplica).toBe(30);

    // Shipped: SUBMIT_QUEUE_NOTIFY=false, so no dedicated LISTEN connection.
    expect(defaults.SUBMIT_QUEUE_NOTIFY).toBe(false);
    const notifyEnabledPerReplica = perReplica + 1; // one LISTEN conn, submit client only

    for (const replicas of [1, 2, 3]) {
      expect(replicas * perReplica).toBe(replicas * 30);
      expect(replicas * notifyEnabledPerReplica).toBe(replicas * 31);
    }
  });
});

describe('F52 A3 — the cap is proved by exceeding it', () => {
  let testDatabase: TestDatabase | undefined;
  let ownedApplicationNames: readonly string[] = [];

  afterEach(async () => {
    const current = testDatabase;
    testDatabase = undefined;
    try {
      if (current) await assertNoF52Sessions(current, ownedApplicationNames);
    } finally {
      if (current) await current.cleanup();
      ownedApplicationNames = [];
    }
  });

  it('cap 3: six contending sends open exactly three sessions, and all six complete', async () => {
    testDatabase = await createTestDatabase();
    ownedApplicationNames = [
      F52_CAP_LOCKER_APPLICATION_NAME,
      F52_CAP_OBSERVER_APPLICATION_NAME,
      capApplicationName(3),
    ];
    const { peakSessions, allCompleted } = await runCapProof(testDatabase, 3);
    expect(peakSessions).toBe(3);
    expect(allCompleted).toBe(true);
  }, 60_000);

  it('cap 6: the same <=3 assertion is violated — the control can fail', async () => {
    testDatabase = await createTestDatabase();
    ownedApplicationNames = [
      F52_CAP_LOCKER_APPLICATION_NAME,
      F52_CAP_OBSERVER_APPLICATION_NAME,
      capApplicationName(6),
    ];
    const { peakSessions, allCompleted } = await runCapProof(testDatabase, 6);
    // Watched red: with cap 6 the pool opens more than three sessions, so the
    // cap-3 assertion above would be red here. Recorded as F52_CAP_PROOF_RED.
    expect(peakSessions).toBeGreaterThan(3);
    expect(allCompleted).toBe(true);
  }, 60_000);
});

describe('F52 A3 — observed connection demand, both clients booted', () => {
  let testDatabase: TestDatabase | undefined;
  let ownedApplicationNames: readonly string[] = [];

  afterEach(async () => {
    const current = testDatabase;
    testDatabase = undefined;
    try {
      if (current) await assertNoF52Sessions(current, ownedApplicationNames);
    } finally {
      if (current) await current.cleanup();
      ownedApplicationNames = [];
    }
  });

  it('samples per-client demand with both pg-boss pools live under a concurrent send burst', async () => {
    testDatabase = await createTestDatabase();
    // The C3 fixture starts no export client, so demand for both clients is
    // observed here rather than off a C3 run. This is a synthetic 8+8
    // concurrent-send burst, not the C3 HTTP sweep — that sweep's per-client
    // demand is in Part B. Both pools carry the shipped max (10) and the
    // production application names.
    const submitBoss = await makeBoss(testDatabase.connectionString, 10, SUBMIT_QUEUE_APPLICATION_NAME);
    const exportBoss = await makeBoss(testDatabase.connectionString, 10, EXPORT_QUEUE_APPLICATION_NAME);
    const observer = namedDatabase(testDatabase.connectionString, F52_DEMAND_OBSERVER_APPLICATION_NAME);
    ownedApplicationNames = [
      F52_DEMAND_OBSERVER_APPLICATION_NAME,
      SUBMIT_QUEUE_APPLICATION_NAME,
      EXPORT_QUEUE_APPLICATION_NAME,
    ];

    try {
      const burst = [
        ...Array.from({ length: 8 }, (_, index) =>
          submitBoss.send(SUBMIT_QUEUE_NAME, submitJob(index), { id: submitJobId(100 + index), retryLimit: 0 })),
        ...Array.from({ length: 8 }, (_, index) =>
          exportBoss.send(SUBMIT_QUEUE_NAME, submitJob(index), { id: submitJobId(200 + index), retryLimit: 0 })),
      ];

      const peak: Record<string, number> = {
        [SUBMIT_QUEUE_APPLICATION_NAME]: 0,
        [EXPORT_QUEUE_APPLICATION_NAME]: 0,
      };
      for (let sample = 0; sample < 40; sample += 1) {
        const { rows } = await sql<{ readonly application_name: string; readonly count: number }>`
          SELECT application_name, count(*)::int AS count
          FROM pg_stat_activity
          WHERE datname = current_database()
            AND usename = current_user
            AND application_name IN (${SUBMIT_QUEUE_APPLICATION_NAME}, ${EXPORT_QUEUE_APPLICATION_NAME})
          GROUP BY application_name
        `.execute(observer);
        for (const row of rows) {
          peak[row.application_name] = Math.max(peak[row.application_name] ?? 0, Number(row.count));
        }
        await wait(25);
      }

      await Promise.all(burst);
      console.log(JSON.stringify({ kind: 'f52-observed-demand', cadenceMs: 25, peak }));

      // Both clients were live and observed; neither exceeds its configured cap.
      expect(peak[SUBMIT_QUEUE_APPLICATION_NAME]).toBeGreaterThan(0);
      expect(peak[EXPORT_QUEUE_APPLICATION_NAME]).toBeGreaterThan(0);
      expect(peak[SUBMIT_QUEUE_APPLICATION_NAME]).toBeLessThanOrEqual(10);
      expect(peak[EXPORT_QUEUE_APPLICATION_NAME]).toBeLessThanOrEqual(10);
    } finally {
      await Promise.all([
        submitBoss.stop({ graceful: false, timeout: 5_000 }),
        exportBoss.stop({ graceful: false, timeout: 5_000 }),
        observer.destroy(),
      ]);
    }
  }, 60_000);
});

describe('F61 Part B — observer teardown session guard', () => {
  let testDatabase: TestDatabase | undefined;
  let ownedApplicationNames: readonly string[] = [];

  afterEach(async () => {
    const current = testDatabase;
    testDatabase = undefined;
    try {
      if (current) await assertNoF52Sessions(current, ownedApplicationNames);
    } finally {
      if (current) await current.cleanup();
      ownedApplicationNames = [];
    }
  });

  it('turns a held observer into a named red assertion, then passes after release', async () => {
    testDatabase = await createTestDatabase();
    ownedApplicationNames = [F61_HELD_OBSERVER_APPLICATION_NAME];
    const observer = namedDatabase(testDatabase.connectionString, F61_HELD_OBSERVER_APPLICATION_NAME);
    let release!: () => void;
    let ready!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const sessionReady = new Promise<void>((resolve) => { ready = resolve; });
    let transaction: Promise<void> | undefined;
    let observerDestroyed = false;

    try {
      transaction = observer.transaction().execute(async (trx) => {
        await sql`SELECT 1`.execute(trx);
        ready();
        await hold;
      });
      await sessionReady;

      let redMessage = '';
      try {
        await assertNoF52Sessions(testDatabase, ownedApplicationNames);
      } catch (error) {
        redMessage = error instanceof Error ? error.message : String(error);
        console.log(`F61_PART_B_NEGATIVE_RED=${redMessage}`);
      }
      expect(redMessage).toContain(F61_HELD_OBSERVER_APPLICATION_NAME);

      release();
      await transaction;
      await observer.destroy();
      observerDestroyed = true;
      await assertNoF52Sessions(testDatabase, ownedApplicationNames);
      console.log(`F61_PART_B_NEGATIVE_GREEN=${F61_HELD_OBSERVER_APPLICATION_NAME}=0`);
    } finally {
      release();
      if (transaction) await transaction;
      if (!observerDestroyed) await observer.destroy();
    }
  }, 60_000);
});
