import { randomUUID } from 'node:crypto';

import { afterEach, describe, expect, it } from 'vitest';
import { sql, type KyselyPlugin, type Transaction } from 'kysely';
import { createCalcEngine } from '@tide/calc-engine';
import { createDatabase, SEED_IDS, tupleSignature, type Database, type TideDatabase } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { publishObjectiveRegisterWorkbook } from '../src/demo/publish-objective-register';
import { PostgresIssuanceRepository } from '../src/data/issuance.repository';
import { PostgresObjectiveResultRepository } from '../src/data/objective-result.repository';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { SubmissionCommitService } from '../src/submission/commit.service';
import type {
  ObjectiveRegisterProjectionRow,
  SubmissionRecord,
  SubmissionRepository,
} from '../src/submission/types';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const PREPARER = { userId: 'm4b-preparer', entityId: SEED_IDS.unitA } as const;
const APPROVER = { userId: 'm4b-approver', entityId: SEED_IDS.unitA } as const;
const APPROVAL = { roleCode: 'UNIT_APPROVER' } as const;
const SHARED_LEVEL_1_MEMBER = '00000000-0000-4000-8000-00000000b101';
const SHARED_LEVEL_2_MEMBER = '00000000-0000-4000-8000-00000000b102';

const ROWS = [
  {
    row: 2,
    code: 'L1-UNIT-01',
    owner: 'OWNER_A',
    level1: 'SHARED',
    level2: 'SHARED',
    level3: 'L3_ALPHA',
    tct: 'TCT-01',
    measure: 'MEASURE_ALPHA',
    detail: 'First objective detail',
    target: 'First target',
  },
  {
    row: 51,
    code: 'L1-UNIT-02',
    owner: 'OWNER_A',
    level1: 'L1_BETA',
    level2: 'L2_BETA',
    level3: 'L3_BETA',
    tct: '',
    measure: 'MEASURE_BETA',
    detail: 'Second objective detail',
    target: 'Second target',
  },
  {
    row: 101,
    code: 'L1-UNIT-03',
    owner: 'OWNER_B',
    level1: 'L1_GAMMA',
    level2: 'L2_GAMMA',
    level3: 'L3_GAMMA',
    tct: 'TCT-03',
    measure: 'MEASURE_GAMMA',
    detail: 'Third objective detail',
    target: 'Third target',
  },
] as const;

const COLUMNS = {
  OBJ_CODE: 'B',
  OBJ_OWNER: 'C',
  OBJ_LEVEL_1: 'D',
  OBJ_LEVEL_2: 'E',
  OBJ_LEVEL_3: 'F',
  OBJ_TCT_LINK: 'G',
  OBJ_MEASURE: 'H',
  OBJ_DETAIL: 'I',
  OBJ_TARGET: 'J',
} as const;

let databases: TestDatabase[] = [];

async function createRegisterFixture(): Promise<{
  readonly testDatabase: TestDatabase;
  readonly fileStore: InMemoryWorkbookFileStore;
  readonly submissionId: string;
  readonly service: SubmissionCommitService;
}> {
  const testDatabase = await createTestDatabase();
  databases.push(testDatabase);
  const fileStore = new InMemoryWorkbookFileStore();
  await publishObjectiveRegisterWorkbook(testDatabase.database, fileStore, 'm4b-projection-publisher');
  const issued = await new PostgresIssuanceRepository(testDatabase.database).issue({
    tvId: SEED_IDS.objectiveRegisterTemplateVersion,
    periodId: SEED_IDS.year,
    scenarioId: SEED_IDS.scenarioPlan,
    hvId: SEED_IDS.hierarchy,
    tenantId: SEED_IDS.tenant,
    actor: 'm4b-projection-issuer',
    now: new Date(),
  });
  const submission = issued.issued.find((row) => row.kind === 'UNIT' && row.entityId === SEED_IDS.unitA);
  if (!submission) throw new Error('Projection fixture did not issue the Unit A register.');
  return {
    testDatabase,
    fileStore,
    submissionId: submission.submissionId,
    service: new SubmissionCommitService(
      new PostgresSubmissionRepository(testDatabase.database, SEED_IDS.tenant),
      fileStore,
      createCalcEngine,
    ),
  };
}

function patchRow(row: typeof ROWS[number]): readonly {
  readonly sheetName: string;
  readonly cellRef: string;
  readonly rawValue: string;
  readonly valueType: 'TEXT';
  readonly reason: null;
}[] {
  return (Object.entries({
    OBJ_CODE: row.code,
    OBJ_OWNER: row.owner,
    OBJ_LEVEL_1: row.level1,
    OBJ_LEVEL_2: row.level2,
    OBJ_LEVEL_3: row.level3,
    OBJ_TCT_LINK: row.tct,
    OBJ_MEASURE: row.measure,
    OBJ_DETAIL: row.detail,
    OBJ_TARGET: row.target,
  }) as [keyof typeof COLUMNS, string][]).map(([indicatorCode, rawValue]) => ({
    sheetName: 'REGISTER',
    cellRef: `${COLUMNS[indicatorCode]}${row.row}`,
    rawValue,
    valueType: 'TEXT',
    reason: null,
  }));
}

async function plantSharedMembers(testDatabase: TestDatabase): Promise<void> {
  await sql`
    INSERT INTO dimension_member (member_id, dimension_id, tenant_id, code, name, valid_from)
    VALUES
      (${sql.raw(`'${SHARED_LEVEL_1_MEMBER}'::uuid`)}, ${sql.raw(`'${SEED_IDS.dimensions.objectiveLevel1}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}, 'SHARED', 'Shared level 1', DATE '2026-01-01'),
      (${sql.raw(`'${SHARED_LEVEL_2_MEMBER}'::uuid`)}, ${sql.raw(`'${SEED_IDS.dimensions.objectiveLevel2}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}, 'SHARED', 'Shared level 2', DATE '2026-01-01')
  `.execute(testDatabase.database);
}

async function submitAndApprove(fixture: Awaited<ReturnType<typeof createRegisterFixture>>): Promise<void> {
  const repository = new PostgresSubmissionRepository(fixture.testDatabase.database, SEED_IDS.tenant);
  await repository.withTransaction((transaction) => transaction.patchDraftCells({
    submissionId: fixture.submissionId,
    actor: PREPARER,
    cells: ROWS.flatMap(patchRow),
  }));
  await fixture.service.submit(fixture.submissionId, PREPARER);
  await fixture.service.transition(fixture.submissionId, APPROVER, 'UNDER_REVIEW', APPROVAL);
  await fixture.service.approve(fixture.submissionId, APPROVER, APPROVAL);
}

type RegisterFixtureRow = {
  readonly row: number;
  readonly code: string;
  readonly owner: string;
  readonly level1: string;
  readonly level2: string;
  readonly level3: string;
  readonly tct: string;
  readonly measure: string;
  readonly detail: string;
  readonly target: string;
};

function projectionRow(row: RegisterFixtureRow, overrides: Partial<RegisterFixtureRow> = {}): ObjectiveRegisterProjectionRow {
  const value = { ...row, ...overrides };
  return {
    objectiveCode: value.code,
    ownerDepartment: value.owner,
    level1: value.level1,
    level2: value.level2,
    level3: value.level3,
    tctObjectiveLink: value.tct === '' ? null : value.tct,
    measure: value.measure,
    detail: value.detail,
    targetText: value.target,
  };
}

async function submissionFor(
  fixture: Awaited<ReturnType<typeof createRegisterFixture>>,
  entityId: string = SEED_IDS.unitA,
): Promise<SubmissionRecord> {
  const row = await sql<{ readonly submission_id: string }>`
    SELECT submission_id
      FROM submission
     WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
       AND tv_id = ${sql.raw(`'${SEED_IDS.objectiveRegisterTemplateVersion}'::uuid`)}
       AND entity_id = ${sql.raw(`'${entityId}'::uuid`)}
       AND period_id = ${sql.raw(`'${SEED_IDS.year}'::uuid`)}
       AND kind = 'UNIT'
     ORDER BY submission_id
     LIMIT 1
  `.execute(fixture.testDatabase.database);
  const submissionId = row.rows[0]?.submission_id;
  if (!submissionId) throw new Error(`No objective register submission for ${entityId}.`);
  const repository = new PostgresSubmissionRepository(fixture.testDatabase.database, SEED_IDS.tenant);
  const submission = await repository.withTransaction((transaction) => transaction.getSubmission(submissionId));
  if (!submission) throw new Error(`Submission ${submissionId} disappeared.`);
  return submission;
}

async function projectDirect(
  fixture: Awaited<ReturnType<typeof createRegisterFixture>>,
  submission: SubmissionRecord,
  rows: readonly ObjectiveRegisterProjectionRow[],
  database: TideDatabase = fixture.testDatabase.database,
  actor = 'm4b-direct-approver',
): Promise<void> {
  const repository = new PostgresSubmissionRepository(database, SEED_IDS.tenant);
  await repository.withTransaction((transaction) => transaction.projectObjectiveRegister({
    submission,
    actor,
    rows,
  }));
}

async function projectionSnapshot(database: TideDatabase): Promise<{
  readonly record: readonly unknown[];
  readonly recordValue: readonly unknown[];
  readonly tuple: readonly unknown[];
  readonly tupleMember: readonly unknown[];
  readonly dimensionMember: readonly unknown[];
}> {
  const [record, recordValue, tuple, tupleMember, dimensionMember] = await Promise.all([
    sql`SELECT * FROM record ORDER BY record_id`.execute(database),
    sql`SELECT * FROM record_value ORDER BY record_id, field_id`.execute(database),
    sql`SELECT * FROM dim_tuple ORDER BY tuple_id`.execute(database),
    sql`SELECT * FROM dim_tuple_member ORDER BY tuple_id, dimension_id`.execute(database),
    sql`SELECT * FROM dimension_member ORDER BY member_id`.execute(database),
  ]);
  return {
    record: record.rows,
    recordValue: recordValue.rows,
    tuple: tuple.rows,
    tupleMember: tupleMember.rows,
    dimensionMember: dimensionMember.rows,
  };
}

function registerRows(codes: readonly string[]): readonly ObjectiveRegisterProjectionRow[] {
  return codes.map((code, index) => projectionRow(ROWS[0]!, {
    code,
    tct: '',
    detail: `Direct detail ${index}`,
    target: `Direct target ${index}`,
  }));
}

async function resolveMemberId(database: TideDatabase, dimensionId: string, code: string): Promise<string> {
  const result = await sql<{ readonly member_id: string }>`
    SELECT member_id
      FROM dimension_member
     WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
       AND dimension_id = ${sql.raw(`'${dimensionId}'::uuid`)}
       AND code = ${code}
  `.execute(database);
  const memberId = result.rows[0]?.member_id;
  if (!memberId) throw new Error(`Missing expected member ${dimensionId}:${code}.`);
  return memberId;
}

function repositoryThatFailsAfterProjection(
  repository: SubmissionRepository,
  submission: SubmissionRecord,
  expectedRows: readonly ObjectiveRegisterProjectionRow[],
): SubmissionRepository {
  const expectedKeys = expectedRows.map((row) => `${row.objectiveCode}:${row.measure}`).sort();
  return {
    withTransaction<T>(callback: (transaction: import('../src/submission/types').SubmissionTransactionRepository) => Promise<T>) {
      return repository.withTransaction((transaction) => callback(new Proxy(transaction, {
        get(target, property, receiver) {
          if (property === 'insertApproval') {
            return async (): Promise<void> => {
              const connection = (target as unknown as { readonly db: Transaction<Database> }).db;
              const result = await sql<{ readonly business_key: string }>`
                SELECT business_key
                  FROM record
                 WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
                   AND collection_id = ${sql.raw(`'${SEED_IDS.collections.objective}'::uuid`)}
                   AND entity_id = ${sql.raw(`'${submission.entityId}'::uuid`)}
                   AND period_id = ${sql.raw(`'${submission.periodId}'::uuid`)}
                 ORDER BY business_key
              `.execute(connection);
              const actualKeys = result.rows.map((row) => row.business_key).sort();
              if (actualKeys.length !== expectedKeys.length || actualKeys.some((key, index) => key !== expectedKeys[index])) {
                throw new Error('projection had not run before insertApproval');
              }
              throw new Error('M4B injected insertApproval failure after projection');
            };
          }
          const value = Reflect.get(target, property, receiver);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      })));
    },
  };
}

describe('objective register projection on final approval', () => {
  afterEach(async () => {
    await Promise.all(databases.map((database) => database.cleanup()));
    databases = [];
  });

  it('projects exactly the three filled band rows with tenant-scoped tuples and values', async () => {
    const fixture = await createRegisterFixture();
    await plantSharedMembers(fixture.testDatabase);
    await submitAndApprove(fixture);

    const expectedByBusinessKey = new Map<string, {
      readonly row: typeof ROWS[number];
      readonly tuplePairs: readonly { readonly dimensionId: string; readonly memberId: string }[];
      readonly values: readonly {
        readonly field_code: string;
        readonly value_text: string | null;
        readonly value_member: string | null;
        readonly value_num: null;
        readonly value_date: null;
        readonly currency_code: null;
      }[];
    }>(await Promise.all(ROWS.map(async (row) => {
      const objectiveMemberId = await resolveMemberId(
        fixture.testDatabase.database,
        SEED_IDS.dimensions.objective,
        row.code,
      );
      const measureMemberId = await resolveMemberId(
        fixture.testDatabase.database,
        SEED_IDS.dimensions.objectiveMeasure,
        row.measure,
      );
      const values = [
        {
          field_code: 'objective_code',
          value_text: row.code,
          value_member: null,
          value_num: null,
          value_date: null,
          currency_code: null,
        },
        {
          field_code: 'owner_department',
          value_text: row.owner,
          value_member: null,
          value_num: null,
          value_date: null,
          currency_code: null,
        },
        {
          field_code: 'level_1',
          value_text: null,
          value_member: await resolveMemberId(fixture.testDatabase.database, SEED_IDS.dimensions.objectiveLevel1, row.level1),
          value_num: null,
          value_date: null,
          currency_code: null,
        },
        {
          field_code: 'level_2',
          value_text: null,
          value_member: await resolveMemberId(fixture.testDatabase.database, SEED_IDS.dimensions.objectiveLevel2, row.level2),
          value_num: null,
          value_date: null,
          currency_code: null,
        },
        {
          field_code: 'level_3',
          value_text: null,
          value_member: await resolveMemberId(fixture.testDatabase.database, SEED_IDS.dimensions.objectiveLevel3, row.level3),
          value_num: null,
          value_date: null,
          currency_code: null,
        },
        {
          field_code: 'tct_objective_link',
          value_text: row.tct === '' ? null : row.tct,
          value_member: null,
          value_num: null,
          value_date: null,
          currency_code: null,
        },
        {
          field_code: 'detail',
          value_text: row.detail,
          value_member: null,
          value_num: null,
          value_date: null,
          currency_code: null,
        },
        {
          field_code: 'target_text',
          value_text: row.target,
          value_member: null,
          value_num: null,
          value_date: null,
          currency_code: null,
        },
      ].sort((left, right) => left.field_code.localeCompare(right.field_code));
      const tuplePairs = [
        { dimensionId: SEED_IDS.dimensions.objective, memberId: objectiveMemberId },
        { dimensionId: SEED_IDS.dimensions.objectiveMeasure, memberId: measureMemberId },
      ];
      return [`${row.code}:${row.measure}`, { row, tuplePairs, values }] as const;
    })));

    const records = await sql<{
      record_id: string;
      tenant_id: string;
      collection_id: string;
      entity_id: string;
      period_id: string;
      dim_tuple_id: string;
      ingest_batch_id: string | null;
      created_by: string;
      business_key: string;
    }>`
      SELECT record_id, tenant_id, collection_id, entity_id, period_id, dim_tuple_id,
             ingest_batch_id, created_by, business_key
        FROM record
       WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND collection_id = ${sql.raw(`'${SEED_IDS.collections.objective}'::uuid`)}
       ORDER BY business_key
    `.execute(fixture.testDatabase.database);
    expect(records.rows).toHaveLength(3);
    expect(records.rows.map((record) => record.business_key)).toEqual([
      'L1-UNIT-01:MEASURE_ALPHA',
      'L1-UNIT-02:MEASURE_BETA',
      'L1-UNIT-03:MEASURE_GAMMA',
    ]);
    for (const record of records.rows) {
      const expected = expectedByBusinessKey.get(record.business_key);
      if (!expected) throw new Error(`Unexpected projection business key ${record.business_key}.`);
      expect(record).toMatchObject({
        tenant_id: SEED_IDS.tenant,
        collection_id: SEED_IDS.collections.objective,
        entity_id: SEED_IDS.unitA,
        period_id: SEED_IDS.year,
        ingest_batch_id: null,
        created_by: APPROVER.userId,
      });
      const memberRows = await sql<{ dimension_id: string; member_id: string }>`
        SELECT dimension_id, member_id
          FROM dim_tuple_member
         WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
           AND tuple_id = ${sql.raw(`'${record.dim_tuple_id}'::uuid`)}
         ORDER BY dimension_id
      `.execute(fixture.testDatabase.database);
      const tuple = await sql<{ signature: string; arity: number }>`
        SELECT signature, arity FROM dim_tuple
         WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
           AND tuple_id = ${sql.raw(`'${record.dim_tuple_id}'::uuid`)}
      `.execute(fixture.testDatabase.database);
      expect(memberRows.rows).toEqual([...expected.tuplePairs]
        .sort((left, right) => left.dimensionId.localeCompare(right.dimensionId))
        .map(({ dimensionId, memberId }) => ({ dimension_id: dimensionId, member_id: memberId })));
      expect(tuple.rows[0]).toEqual({
        signature: tupleSignature(expected.tuplePairs).signature,
        arity: 2,
      });

      const values = await sql<{
        field_code: string;
        value_text: string | null;
        value_member: string | null;
        value_num: string | null;
        value_date: string | null;
        currency_code: string | null;
      }>`
        SELECT field.code AS field_code, value.value_text, value.value_member,
               value.value_num, value.value_date, value.currency_code
          FROM record_value value
          JOIN collection_field field
            ON field.field_id = value.field_id
           AND field.tenant_id = value.tenant_id
         WHERE value.tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND value.record_id = ${sql.raw(`'${record.record_id}'::uuid`)}
         ORDER BY field.code
      `.execute(fixture.testDatabase.database);
      expect(values.rows).toEqual(expected.values);
    }

    const shared = await sql<{ level_1: string; level_2: string }>`
      SELECT max(value_member::text) FILTER (WHERE field.code = 'level_1') AS level_1,
             max(value_member::text) FILTER (WHERE field.code = 'level_2') AS level_2
        FROM record_value value
        JOIN collection_field field ON field.field_id = value.field_id AND field.tenant_id = value.tenant_id
       WHERE value.tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND value.record_id = ${sql.raw(`'${records.rows[0]!.record_id}'::uuid`)}
      `.execute(fixture.testDatabase.database);
    expect(shared.rows[0]).toEqual({
      level_1: SHARED_LEVEL_1_MEMBER,
      level_2: SHARED_LEVEL_2_MEMBER,
    });
  }, 120_000);

  it('uses the same bounded statement count for one row and one hundred distinct rows', async () => {
    const fixture = await createRegisterFixture();
    await plantSharedMembers(fixture.testDatabase);
    const submission = await submissionFor(fixture);
    let queries = 0;
    const counter: KyselyPlugin = {
      transformQuery: ({ node }) => node,
      async transformResult({ result }) {
        queries += 1;
        return result;
      },
    };
    const countedDatabase = fixture.testDatabase.database.withPlugin(counter) as TideDatabase;

    await projectDirect(fixture, submission, registerRows(['ONE-UNIT-01']), countedDatabase);
    const oneRowCount = queries;
    queries = 0;
    await projectDirect(
      fixture,
      submission,
      registerRows(Array.from({ length: 100 }, (_, index) => `BULK-UNIT-${String(index).padStart(2, '0')}`)),
      countedDatabase,
    );
    const hundredRowCount = queries;

    console.log(`M4B_STATEMENTS_1_ROW=${oneRowCount}`);
    console.log(`M4B_STATEMENTS_100_ROWS=${hundredRowCount}`);
    expect(oneRowCount).toBeGreaterThan(0);
    expect(hundredRowCount).toBe(oneRowCount);
    expect(hundredRowCount).toBeLessThanOrEqual(12);
  }, 120_000);

  it('does not project a non-final or consolidated register', async () => {
    const nonFinal = await createRegisterFixture();
    await plantSharedMembers(nonFinal.testDatabase);
    const beforeNonFinal = await projectionSnapshot(nonFinal.testDatabase.database);
    await sql`
      UPDATE workflow_route
         SET is_final = FALSE
       WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND tv_id = ${sql.raw(`'${SEED_IDS.objectiveRegisterTemplateVersion}'::uuid`)}
         AND step_no = 1
    `.execute(nonFinal.testDatabase.database);
    await submitAndApprove(nonFinal);
    expect(await projectionSnapshot(nonFinal.testDatabase.database)).toEqual(beforeNonFinal);

    const consolidated = await createRegisterFixture();
    const beforeConsolidated = await projectionSnapshot(consolidated.testDatabase.database);
    const unitSubmission = await submissionFor(consolidated);
    await projectDirect(
      consolidated,
      { ...unitSubmission, kind: 'CONSOLIDATED' },
      [projectionRow(ROWS[0]!)],
    );
    expect(await projectionSnapshot(consolidated.testDatabase.database)).toEqual(beforeConsolidated);
  }, 120_000);

  it('refuses a foreign-tenant objective dimension without changing projection tables', async () => {
    const fixture = await createRegisterFixture();
    await plantSharedMembers(fixture.testDatabase);
    const foreignTenant = randomUUID();
    const foreignDimension = randomUUID();
    await sql`
      INSERT INTO tenant (tenant_id, code, name)
      VALUES (${foreignTenant}::uuid, 'M4B_FOREIGN_DIM', 'M4B foreign dimension tenant')
    `.execute(fixture.testDatabase.database);
    await sql`
      UPDATE dimension
         SET code = 'objective_hidden'
       WHERE dimension_id = ${sql.raw(`'${SEED_IDS.dimensions.objective}'::uuid`)}
         AND tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
    `.execute(fixture.testDatabase.database);
    await sql`
      INSERT INTO dimension (dimension_id, tenant_id, code, name)
      VALUES (${foreignDimension}::uuid, ${foreignTenant}::uuid, 'objective', 'Foreign objective')
    `.execute(fixture.testDatabase.database);
    const before = await projectionSnapshot(fixture.testDatabase.database);
    const repository = new PostgresSubmissionRepository(fixture.testDatabase.database, SEED_IDS.tenant);
    await repository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: fixture.submissionId,
      actor: PREPARER,
      cells: ROWS.flatMap(patchRow),
    }));
    await fixture.service.submit(fixture.submissionId, PREPARER);
    await fixture.service.transition(fixture.submissionId, APPROVER, 'UNDER_REVIEW', APPROVAL);
    await expect(fixture.service.approve(fixture.submissionId, APPROVER, APPROVAL))
      .rejects.toMatchObject({ code: 'MATERIALISE_FAILED' });
    expect(await projectionSnapshot(fixture.testDatabase.database)).toEqual(before);
  }, 120_000);

  it('refuses a foreign-tenant objective member without referencing it', async () => {
    const fixture = await createRegisterFixture();
    await plantSharedMembers(fixture.testDatabase);
    const foreignTenant = randomUUID();
    const foreignMember = randomUUID();
    await sql`
      INSERT INTO tenant (tenant_id, code, name)
      VALUES (${foreignTenant}::uuid, 'M4B_FOREIGN_MEMBER', 'M4B foreign member tenant')
    `.execute(fixture.testDatabase.database);
    await sql`
      INSERT INTO dimension_member (member_id, dimension_id, tenant_id, code, name, valid_from)
      VALUES (
        ${foreignMember}::uuid,
        ${sql.raw(`'${SEED_IDS.dimensions.objective}'::uuid`)},
        ${foreignTenant}::uuid,
        ${ROWS[0]!.code}, ${ROWS[0]!.code}, DATE '2026-01-01'
      )
    `.execute(fixture.testDatabase.database);
    const before = await projectionSnapshot(fixture.testDatabase.database);

    const repository = new PostgresSubmissionRepository(fixture.testDatabase.database, SEED_IDS.tenant);
    await repository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: fixture.submissionId,
      actor: PREPARER,
      cells: ROWS.flatMap(patchRow),
    }));
    await fixture.service.submit(fixture.submissionId, PREPARER);
    await fixture.service.transition(fixture.submissionId, APPROVER, 'UNDER_REVIEW', APPROVAL);
    await expect(fixture.service.approve(fixture.submissionId, APPROVER, APPROVAL))
      .rejects.toMatchObject({ code: 'MEMBER_VALUE_UNKNOWN' });
    expect(await projectionSnapshot(fixture.testDatabase.database)).toEqual(before);
    const reference = await sql<{ readonly count: string }>`
      SELECT count(*)::text AS count
        FROM dim_tuple_member
       WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND member_id = ${foreignMember}::uuid
    `.execute(fixture.testDatabase.database);
    expect(reference.rows[0]?.count).toBe('0');
  }, 120_000);

  it('appends by code-and-measure, names every conflict, and reuses tuples across units', async () => {
    const fixture = await createRegisterFixture();
    await plantSharedMembers(fixture.testDatabase);
    await submitAndApprove(fixture);
    const unitASubmission = await submissionFor(fixture);
    await projectDirect(fixture, unitASubmission, [
      projectionRow(ROWS[0]!, { measure: 'MEASURE_BETA', tct: '' }),
      projectionRow(ROWS[0]!, { code: 'L1-UNIT-04', tct: 'TCT-04' }),
    ]);

    const appended = await sql<{ readonly business_key: string }>`
      SELECT business_key
        FROM record
       WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND collection_id = ${sql.raw(`'${SEED_IDS.collections.objective}'::uuid`)}
         AND entity_id = ${sql.raw(`'${SEED_IDS.unitA}'::uuid`)}
         AND period_id = ${sql.raw(`'${SEED_IDS.year}'::uuid`)}
       ORDER BY business_key
    `.execute(fixture.testDatabase.database);
    expect(appended.rows.map((row) => row.business_key)).toEqual([
      'L1-UNIT-01:MEASURE_ALPHA',
      'L1-UNIT-01:MEASURE_BETA',
      'L1-UNIT-02:MEASURE_BETA',
      'L1-UNIT-03:MEASURE_GAMMA',
      'L1-UNIT-04:MEASURE_ALPHA',
    ]);
    const objectiveMemberCount = await sql<{ readonly count: string }>`
      SELECT count(*)::text AS count
        FROM dimension_member
       WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND dimension_id = ${sql.raw(`'${SEED_IDS.dimensions.objective}'::uuid`)}
         AND code = 'L1-UNIT-01'
    `.execute(fixture.testDatabase.database);
    expect(objectiveMemberCount.rows[0]?.count).toBe('1');

    const beforeConflict = await projectionSnapshot(fixture.testDatabase.database);
    await expect(projectDirect(fixture, unitASubmission, [
      projectionRow(ROWS[0]!),
      projectionRow(ROWS[2]!),
      projectionRow(ROWS[0]!, { code: 'L1-UNIT-05' }),
    ])).rejects.toMatchObject({
      code: 'OBJECTIVE_REGISTER_KEY_CONFLICT',
      params: {
        conflicts: [
          'L1-UNIT-01:MEASURE_ALPHA',
          'L1-UNIT-03:MEASURE_GAMMA',
        ],
      },
    });
    expect(await projectionSnapshot(fixture.testDatabase.database)).toEqual(beforeConflict);

    await expect(projectDirect(fixture, unitASubmission, [
      projectionRow(ROWS[0]!),
      projectionRow(ROWS[0]!),
    ])).rejects.toMatchObject({
      code: 'OBJECTIVE_REGISTER_KEY_CONFLICT',
      params: { conflicts: ['L1-UNIT-01:MEASURE_ALPHA'] },
    });

    const unitBSubmission = await submissionFor(fixture, SEED_IDS.unitB);
    await projectDirect(fixture, unitBSubmission, [projectionRow(ROWS[0]!)]);
    const sameTuple = await sql<{ readonly tuple_count: string; readonly entity_count: string }>`
      SELECT count(DISTINCT dim_tuple_id)::text AS tuple_count,
             count(DISTINCT entity_id)::text AS entity_count
        FROM record
       WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND collection_id = ${sql.raw(`'${SEED_IDS.collections.objective}'::uuid`)}
         AND period_id = ${sql.raw(`'${SEED_IDS.year}'::uuid`)}
         AND business_key = 'L1-UNIT-01:MEASURE_ALPHA'
    `.execute(fixture.testDatabase.database);
    expect(sameTuple.rows[0]).toEqual({ tuple_count: '1', entity_count: '2' });
  }, 120_000);

  it('serializes overlapping projections on an observed advisory-lock wait', async () => {
    const fixture = await createRegisterFixture();
    const submission = await submissionFor(fixture);
    const holder = createDatabase({ connectionString: fixture.testDatabase.connectionString });
    const contender = createDatabase({ connectionString: fixture.testDatabase.connectionString });
    const holderRows = [
      projectionRow(ROWS[1]!, { code: 'RACE-UNIT-01', measure: 'MEASURE_ALPHA' }),
      projectionRow(ROWS[1]!, { code: 'RACE-UNIT-02', measure: 'MEASURE_BETA' }),
    ];
    const contenderRows = [
      projectionRow(ROWS[1]!, { code: 'RACE-UNIT-01', measure: 'MEASURE_ALPHA' }),
      projectionRow(ROWS[1]!, { code: 'RACE-UNIT-03', measure: 'MEASURE_GAMMA' }),
    ];
    let release: (() => void) | undefined;
    const holderReleased = new Promise<void>((resolve) => { release = resolve; });
    let holderEntered = false;
    const holderRepository = new PostgresSubmissionRepository(holder, SEED_IDS.tenant);
    const contenderRepository = new PostgresSubmissionRepository(contender, SEED_IDS.tenant);
    const holderTransaction = holderRepository.withTransaction(async (transaction) => {
      await transaction.projectObjectiveRegister({
        submission,
        actor: 'm4b-race-holder',
        rows: holderRows,
      });
      holderEntered = true;
      await holderReleased;
    });
    while (!holderEntered) await new Promise((resolve) => setTimeout(resolve, 25));
    let contenderDone = false;
    const contenderOutcome = contenderRepository.withTransaction(async (transaction) => {
      try {
        await transaction.projectObjectiveRegister({
          submission,
          actor: 'm4b-race-contender',
          rows: contenderRows,
        });
        return { ok: true as const };
      } catch (error) {
        return { ok: false as const, error };
      } finally {
        contenderDone = true;
      }
    });
    let waiting = false;
    try {
      for (let attempt = 0; attempt < 50 && !waiting; attempt += 1) {
        const activity = await sql<{ readonly count: number }>`
          SELECT count(*)::int AS count
            FROM pg_stat_activity
           WHERE datname = current_database()
             AND state = 'active'
             AND wait_event_type = 'Lock'
        `.execute(fixture.testDatabase.database);
        waiting = (activity.rows[0]?.count ?? 0) > 0;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 100));
      }
      console.log(`M4B_CONCURRENT_CONFLICT_WAIT=${waiting ? 'YES' : 'NO'}`);
      expect(waiting).toBe(true);
    } finally {
      release?.();
      await holderTransaction;
      await contenderOutcome;
      await holder.destroy();
      await contender.destroy();
    }
    const outcome = await contenderOutcome;
    expect(outcome.ok).toBe(false);
    if (outcome.ok) throw new Error('The overlapping contender unexpectedly projected.');
    expect(outcome.error).toMatchObject({
      code: 'OBJECTIVE_REGISTER_KEY_CONFLICT',
      params: { conflicts: ['RACE-UNIT-01:MEASURE_ALPHA'] },
    });
    const records = await sql<{ readonly business_key: string }>`
      SELECT business_key
        FROM record
       WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND collection_id = ${sql.raw(`'${SEED_IDS.collections.objective}'::uuid`)}
         AND entity_id = ${sql.raw(`'${SEED_IDS.unitA}'::uuid`)}
         AND period_id = ${sql.raw(`'${SEED_IDS.year}'::uuid`)}
       ORDER BY business_key
    `.execute(fixture.testDatabase.database);
    expect(records.rows.map((row) => row.business_key)).toEqual([
      'RACE-UNIT-01:MEASURE_ALPHA',
      'RACE-UNIT-02:MEASURE_BETA',
    ]);
  }, 120_000);

  it('allows disjoint projections while another scope is held', async () => {
    const fixture = await createRegisterFixture();
    const submission = await submissionFor(fixture);
    const holder = createDatabase({ connectionString: fixture.testDatabase.connectionString });
    const contender = createDatabase({ connectionString: fixture.testDatabase.connectionString });
    const holderRows = [projectionRow(ROWS[1]!, { code: 'DISJOINT-UNIT-01' })];
    const contenderRows = [projectionRow(ROWS[1]!, { code: 'DISJOINT-UNIT-02' })];
    let release: (() => void) | undefined;
    const holderReleased = new Promise<void>((resolve) => { release = resolve; });
    let holderEntered = false;
    const holderTransaction = new PostgresSubmissionRepository(holder, SEED_IDS.tenant)
      .withTransaction(async (transaction) => {
        await transaction.projectObjectiveRegister({
          submission,
          actor: 'm4b-disjoint-holder',
          rows: holderRows,
        });
        holderEntered = true;
        await holderReleased;
      });
    while (!holderEntered) await new Promise((resolve) => setTimeout(resolve, 25));
    let contenderDone = false;
    const contenderOutcome = new PostgresSubmissionRepository(contender, SEED_IDS.tenant)
      .withTransaction(async (transaction) => {
        await transaction.projectObjectiveRegister({
          submission,
          actor: 'm4b-disjoint-contender',
          rows: contenderRows,
        });
        contenderDone = true;
      });
    try {
      for (let attempt = 0; attempt < 50 && !contenderDone; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    } finally {
      release?.();
      await holderTransaction;
      await contenderOutcome;
      await holder.destroy();
      await contender.destroy();
    }
    const records = await sql<{ readonly business_key: string }>`
      SELECT business_key
        FROM record
       WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND collection_id = ${sql.raw(`'${SEED_IDS.collections.objective}'::uuid`)}
         AND entity_id = ${sql.raw(`'${SEED_IDS.unitA}'::uuid`)}
         AND period_id = ${sql.raw(`'${SEED_IDS.year}'::uuid`)}
       ORDER BY business_key
    `.execute(fixture.testDatabase.database);
    expect(records.rows.map((row) => row.business_key)).toEqual([
      'DISJOINT-UNIT-01:MEASURE_BETA',
      'DISJOINT-UNIT-02:MEASURE_BETA',
    ]);
  }, 120_000);

  it('rolls the projection back when insertApproval fails after the projection writes', async () => {
    const fixture = await createRegisterFixture();
    await plantSharedMembers(fixture.testDatabase);
    const repository = new PostgresSubmissionRepository(fixture.testDatabase.database, SEED_IDS.tenant);
    await repository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: fixture.submissionId,
      actor: PREPARER,
      cells: ROWS.flatMap(patchRow),
    }));
    await fixture.service.submit(fixture.submissionId, PREPARER);
    await fixture.service.transition(fixture.submissionId, APPROVER, 'UNDER_REVIEW', APPROVAL);
    const submission = await submissionFor(fixture);
    const expectedRows = ROWS.map((row) => projectionRow(row));
    const beforeProjection = await projectionSnapshot(fixture.testDatabase.database);
    const beforeSubmission = await sql`
      SELECT submission_id, state, is_current, supersedes_id
        FROM submission
       WHERE submission_id = ${sql.raw(`'${fixture.submissionId}'::uuid`)}
    `.execute(fixture.testDatabase.database);
    const beforeFacts = await sql`
      SELECT *
        FROM fact_value
       WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND submission_id = ${sql.raw(`'${fixture.submissionId}'::uuid`)}
       ORDER BY fact_id
    `.execute(fixture.testDatabase.database);
    const failingService = new SubmissionCommitService(
      repositoryThatFailsAfterProjection(repository, submission, expectedRows),
      fixture.fileStore,
      createCalcEngine,
    );

    await expect(failingService.approve(fixture.submissionId, APPROVER, APPROVAL))
      .rejects.toThrow('M4B injected insertApproval failure after projection');
    expect(await projectionSnapshot(fixture.testDatabase.database)).toEqual(beforeProjection);
    expect(await sql`
      SELECT submission_id, state, is_current, supersedes_id
        FROM submission
       WHERE submission_id = ${sql.raw(`'${fixture.submissionId}'::uuid`)}
    `.execute(fixture.testDatabase.database)).toEqual(beforeSubmission);
    expect(await sql`
      SELECT *
        FROM fact_value
       WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND submission_id = ${sql.raw(`'${fixture.submissionId}'::uuid`)}
       ORDER BY fact_id
    `.execute(fixture.testDatabase.database)).toEqual(beforeFacts);
  }, 120_000);

  it('refuses a parent revision of an approved objective register before creating a successor', async () => {
    const fixture = await createRegisterFixture();
    await plantSharedMembers(fixture.testDatabase);
    await submitAndApprove(fixture);
    const beforeProjection = await projectionSnapshot(fixture.testDatabase.database);
    const beforeSubmission = await sql`
      SELECT *
        FROM submission
       WHERE submission_id = ${sql.raw(`'${fixture.submissionId}'::uuid`)}
    `.execute(fixture.testDatabase.database);
    const beforeEvents = await sql`
      SELECT *
        FROM submission_event
       WHERE submission_id = ${sql.raw(`'${fixture.submissionId}'::uuid`)}
       ORDER BY at, event_id
    `.execute(fixture.testDatabase.database);

    await expect(fixture.service.revise(
      fixture.submissionId,
      { userId: 'm4b-parent-reviser', entityId: SEED_IDS.parent },
      { roleCode: 'PARENT_APPROVER' },
      'M4B register revision must be refused.',
    )).rejects.toMatchObject({
      code: 'OBJECTIVE_REGISTER_REVISION_UNSUPPORTED',
    });
    expect(await projectionSnapshot(fixture.testDatabase.database)).toEqual(beforeProjection);
    expect(await sql`
      SELECT *
        FROM submission
       WHERE submission_id = ${sql.raw(`'${fixture.submissionId}'::uuid`)}
    `.execute(fixture.testDatabase.database)).toEqual(beforeSubmission);
    expect(await sql`
      SELECT *
        FROM submission_event
       WHERE submission_id = ${sql.raw(`'${fixture.submissionId}'::uuid`)}
       ORDER BY at, event_id
    `.execute(fixture.testDatabase.database)).toEqual(beforeEvents);
    const successor = await sql<{ readonly count: string }>`
      SELECT count(*)::text AS count
        FROM submission
       WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND supersedes_id = ${sql.raw(`'${fixture.submissionId}'::uuid`)}
    `.execute(fixture.testDatabase.database);
    expect(successor.rows[0]?.count).toBe('0');
  }, 120_000);

  // The seam between two halves that were each proved alone: the projection
  // test asserted what approval writes, the result-source test asserted what
  // the generator requires, and nothing joined them. A blank TCT link was
  // written as a missing row and the generator refused it as incomplete.
  it('hands a blank TCT link to the result generator as a present NULL', async () => {
    const fixture = await createRegisterFixture();
    await plantSharedMembers(fixture.testDatabase);
    await submitAndApprove(fixture);

    const source = await new PostgresObjectiveResultRepository(fixture.testDatabase.database).getSource({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitA,
      quarterPeriodId: SEED_IDS.quarters[0],
    });

    expect(source.rows
      .map((row) => ({ code: row.objectiveCode, measure: row.measure, tct: row.tctObjectiveLink }))
      .sort((left, right) => left.code.localeCompare(right.code))).toEqual([
      { code: 'L1-UNIT-01', measure: 'MEASURE_ALPHA', tct: 'TCT-01' },
      { code: 'L1-UNIT-02', measure: 'MEASURE_BETA', tct: null },
      { code: 'L1-UNIT-03', measure: 'MEASURE_GAMMA', tct: 'TCT-03' },
    ]);
  }, 120_000);
});
