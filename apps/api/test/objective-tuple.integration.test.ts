import { afterEach, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createDatabase, SEED_IDS, type TideDatabase } from '@tide/db';

import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const TENANT = SEED_IDS.tenant;
const FOREIGN_TENANT = '00000000-0000-4000-8000-00000000a101';
const FOREIGN_DIMENSION = '00000000-0000-4000-8000-00000000a102';

type TupleSpec = {
  readonly dimensionId: string;
  readonly memberId: string;
};

const MEMBERSHIP_CASES = [
  {
    name: 'foreign member under the seeded dimension',
    memberId: '00000000-0000-4000-8000-00000000a111',
    dimensionId: SEED_IDS.dimensions.objectiveLevel1,
    plant: 'member-tenant',
  },
  {
    name: 'seeded member under the foreign dimension',
    memberId: '00000000-0000-4000-8000-00000000a112',
    dimensionId: FOREIGN_DIMENSION,
    plant: 'dimension-tenant',
  },
  {
    name: 'seeded member filed under another seeded dimension',
    memberId: SEED_IDS.dimensionMembers.objectiveLevel2[0],
    dimensionId: SEED_IDS.dimensions.objectiveLevel1,
    plant: 'dimension-match',
  },
] as const;

async function plantMembershipDecoy(testDatabase: TestDatabase, plant: string, memberId: string): Promise<void> {
  await sql`
    INSERT INTO tenant (tenant_id, code, name)
    VALUES (${sql.raw(`'${FOREIGN_TENANT}'::uuid`)}, 'FOREIGN_M4B', 'Foreign tenant')
  `.execute(testDatabase.database);
  if (plant === 'member-tenant') {
    await sql`
      INSERT INTO dimension_member (member_id, dimension_id, tenant_id, code, name, valid_from)
      VALUES (${sql.raw(`'${memberId}'::uuid`)}, ${sql.raw(`'${SEED_IDS.dimensions.objectiveLevel1}'::uuid`)},
              ${sql.raw(`'${FOREIGN_TENANT}'::uuid`)}, 'FOREIGN_MEMBER', 'Foreign member', DATE '2026-01-01')
    `.execute(testDatabase.database);
  } else if (plant === 'dimension-tenant') {
    await sql`
      INSERT INTO dimension (dimension_id, tenant_id, code, name)
      VALUES (${sql.raw(`'${FOREIGN_DIMENSION}'::uuid`)}, ${sql.raw(`'${FOREIGN_TENANT}'::uuid`)},
              'foreign_dimension', 'Foreign dimension')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO dimension_member (member_id, dimension_id, tenant_id, code, name, valid_from)
      VALUES (${sql.raw(`'${memberId}'::uuid`)}, ${sql.raw(`'${FOREIGN_DIMENSION}'::uuid`)},
              ${sql.raw(`'${TENANT}'::uuid`)}, 'SEEDED_MEMBER', 'Seeded member', DATE '2026-01-01')
    `.execute(testDatabase.database);
  }
}

async function nonEmptyTupleCount(testDatabase: TestDatabase): Promise<number> {
  const result = await sql<{ count: string }>`
    SELECT count(*)::text AS count
      FROM dim_tuple
     WHERE tenant_id = ${sql.raw(`'${TENANT}'::uuid`)}
       AND arity > 0
  `.execute(testDatabase.database);
  return Number(result.rows[0]?.count ?? 0);
}

async function intern(
  database: TideDatabase,
  pair: TupleSpec,
): Promise<readonly { tupleId: string }[]> {
  return new PostgresSubmissionRepository(database, TENANT).withTransaction((transaction) => (
    transaction.internObjectiveTuples([{ pairs: [pair] }])
  ));
}

describe('D43 objective tuple interning', () => {
  let testDatabases: TestDatabase[] = [];
  let ownedDatabases: TideDatabase[] = [];

  afterEach(async () => {
    await Promise.all(ownedDatabases.map((database) => database.destroy()));
    ownedDatabases = [];
    await Promise.all(testDatabases.map((database) => database.cleanup()));
    testDatabases = [];
  });

  it.each(MEMBERSHIP_CASES)('refuses $name before creating a tuple', async (fixture) => {
    const testDatabase = await createTestDatabase();
    testDatabases.push(testDatabase);
    if (fixture.plant !== 'dimension-match') {
      await plantMembershipDecoy(testDatabase, fixture.plant, fixture.memberId);
    }

    await expect(intern(testDatabase.database, {
      dimensionId: fixture.dimensionId,
      memberId: fixture.memberId,
    })).rejects.toMatchObject({ code: 'MEMBER_VALUE_UNKNOWN' });
    expect(await nonEmptyTupleCount(testDatabase)).toBe(0);
  }, 120_000);

  it('makes a contender wait on the holder and returns one shared tuple', async () => {
    const testDatabase = await createTestDatabase();
    testDatabases.push(testDatabase);
    const holder = createDatabase({ connectionString: testDatabase.connectionString });
    const contender = createDatabase({ connectionString: testDatabase.connectionString });
    ownedDatabases.push(holder, contender);
    const pair = {
      dimensionId: SEED_IDS.dimensions.objectiveLevel1,
      memberId: SEED_IDS.dimensionMembers.objectiveLevel1[0],
    };
    let holderReady!: () => void;
    const holderHasInterned = new Promise<void>((resolve) => { holderReady = resolve; });
    let release!: () => void;
    const releaseHolder = new Promise<void>((resolve) => { release = resolve; });
    const holderRun = new PostgresSubmissionRepository(holder, TENANT).withTransaction(async (transaction) => {
      const result = await transaction.internObjectiveTuples([{ pairs: [pair] }]);
      holderReady();
      await releaseHolder;
      return result;
    });
    await holderHasInterned;
    const contenderRun = intern(contender, pair);
    let waiting = false;
    try {
      for (let attempt = 0; attempt < 50 && !waiting; attempt += 1) {
        const result = await sql<{ count: string }>`
          SELECT count(*)::text AS count
            FROM pg_stat_activity
           WHERE datname = current_database()
             AND wait_event_type = 'Lock'
             AND state = 'active'
             AND query ILIKE '%insert into dim_tuple%'
        `.execute(testDatabase.database);
        waiting = Number(result.rows[0]?.count ?? 0) > 0;
        if (!waiting) await new Promise((resolve) => { setTimeout(resolve, 100); });
      }
    } finally {
      release();
    }
    const [holderResult, contenderResult] = await Promise.allSettled([holderRun, contenderRun]);
    const contenderOutcome = contenderResult.status === 'rejected'
      ? {
        status: 'rejected',
        code: (contenderResult.reason as { code?: string }).code,
        message: String(contenderResult.reason),
      }
      : { status: 'fulfilled' };
    console.log(`M4B_CONCURRENT_INTERN_WAIT=${waiting ? 'YES' : 'NO'}`);
    console.log(`M4B_R2_CONCURRENT_INTERN_RESULT=${JSON.stringify({
      holder: holderResult.status,
      contender: contenderOutcome,
    })}`);
    expect(waiting).toBe(true);
    expect(holderResult.status).toBe('fulfilled');
    expect(contenderResult.status).toBe('fulfilled');
    if (holderResult.status !== 'fulfilled' || contenderResult.status !== 'fulfilled') return;
    expect(holderResult.value[0]?.tupleId).toBe(contenderResult.value[0]?.tupleId);
    expect(await nonEmptyTupleCount(testDatabase)).toBe(1);
    const members = await sql<{ count: string }>`
      SELECT count(*)::text AS count
        FROM dim_tuple_member
       WHERE tenant_id = ${sql.raw(`'${TENANT}'::uuid`)}
    `.execute(testDatabase.database);
    expect(Number(members.rows[0]?.count)).toBe(1);
  }, 120_000);
});
