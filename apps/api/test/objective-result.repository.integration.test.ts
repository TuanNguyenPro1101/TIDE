import { afterEach, describe, expect, it } from 'vitest';
import { sql, type KyselyPlugin } from 'kysely';
import { SEED_IDS, tupleSignature, type TideDatabase } from '@tide/db';

import { PostgresObjectiveResultRepository } from '../src/data/objective-result.repository';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const APPROVED_A_SUBMISSION_ID = '00000000-0000-4000-8000-00000000e501';
const DRAFT_B_SUBMISSION_ID = '00000000-0000-4000-8000-00000000e502';
const APPROVED_EMPTY_C_SUBMISSION_ID = '00000000-0000-4000-8000-00000000e503';
const APPROVED_A_SNAPSHOT_ID = '00000000-0000-4000-8000-00000000e511';
const APPROVED_EMPTY_C_SNAPSHOT_ID = '00000000-0000-4000-8000-00000000e512';
const A_RECORD_IDS = [
  '00000000-0000-4000-8000-00000000e521',
  '00000000-0000-4000-8000-00000000e522',
] as const;
const A_TUPLE_IDS = [
  '00000000-0000-4000-8000-00000000e531',
  '00000000-0000-4000-8000-00000000e532',
] as const;
const A_OBJECTIVE_MEMBER_IDS = [
  '00000000-0000-4000-8000-00000000e541',
  '00000000-0000-4000-8000-00000000e542',
] as const;
const B_RECORD_ID = '00000000-0000-4000-8000-00000000e551';
const B_TUPLE_ID = '00000000-0000-4000-8000-00000000e552';
const B_OBJECTIVE_MEMBER_ID = '00000000-0000-4000-8000-00000000e553';
const FOREIGN_TENANT_ID = '00000000-0000-4000-8000-00000000e561';
const FOREIGN_ENTITY_ID = '00000000-0000-4000-8000-00000000e562';
const FOREIGN_YEAR_ID = '00000000-0000-4000-8000-00000000e563';
const FOREIGN_QUARTER_ID = '00000000-0000-4000-8000-00000000e564';
const FOREIGN_MONTH_IDS = [
  '00000000-0000-4000-8000-00000000e565',
  '00000000-0000-4000-8000-00000000e566',
  '00000000-0000-4000-8000-00000000e567',
] as const;
const FOREIGN_COLLECTION_ID = '00000000-0000-4000-8000-00000000e568';
const FOREIGN_RECORD_ID = '00000000-0000-4000-8000-00000000e569';
const FOREIGN_TUPLE_ID = '00000000-0000-4000-8000-00000000e570';
const NESTED_PERIOD_ID = '00000000-0000-4000-8000-00000000e571';

type FixtureRow = {
  readonly recordId: string;
  readonly tupleId: string;
  readonly objectiveMemberId: string;
  readonly objectiveCode: string;
  readonly measure: string;
  readonly measureMemberId: string;
  readonly owner: string;
  readonly detail: string;
  readonly target: string;
  readonly tct: string | null;
};

const SOURCE_ROWS: readonly FixtureRow[] = [
  {
    recordId: A_RECORD_IDS[0],
    tupleId: A_TUPLE_IDS[0],
    objectiveMemberId: A_OBJECTIVE_MEMBER_IDS[0],
    objectiveCode: 'OBJ-A',
    measure: 'MEASURE_ALPHA',
    measureMemberId: SEED_IDS.dimensionMembers.objectiveMeasure[0],
    owner: 'OWNER_A',
    detail: 'A detail alpha',
    target: 'A target alpha',
    tct: 'TCT-A',
  },
  {
    recordId: A_RECORD_IDS[1],
    tupleId: A_TUPLE_IDS[1],
    objectiveMemberId: A_OBJECTIVE_MEMBER_IDS[0],
    objectiveCode: 'OBJ-A',
    measure: 'MEASURE_BETA',
    measureMemberId: SEED_IDS.dimensionMembers.objectiveMeasure[1],
    owner: 'OWNER_A',
    detail: 'A detail beta',
    target: 'A target beta',
    tct: null,
  },
];

function uuid(value: string) {
  return sql.raw(`'${value}'::uuid`);
}

async function insertSubmission(
  database: TideDatabase,
  input: { readonly submissionId: string; readonly entityId: string; readonly state: 'DRAFT' | 'APPROVED'; readonly snapshotId?: string },
): Promise<void> {
  await sql`
    INSERT INTO submission (
      submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id,
      state, due_at, submitted_at, created_at, kind, version_no, is_current, snapshot_id
    ) VALUES (
      ${uuid(input.submissionId)}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.objectiveRegisterTemplateVersion)},
      ${uuid(input.entityId)}, ${uuid(SEED_IDS.year)}, ${uuid(SEED_IDS.scenarioPlan)},
      ${input.state === 'APPROVED' ? 'DRAFT' : input.state}, TIMESTAMPTZ '2026-12-31 08:00:00+00', NULL,
      TIMESTAMPTZ '2026-01-02 08:00:00+00', 'UNIT', 1, TRUE, NULL
    )
  `.execute(database);

  if (input.state !== 'APPROVED' || !input.snapshotId) return;
  await sql`
    INSERT INTO derivation_snapshot (
      snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
      eval_context, fx_rate_scenario, calendar_version, created_at
    ) VALUES (
      ${uuid(input.snapshotId)}, ${uuid(SEED_IDS.tenant)}, ${uuid(input.submissionId)},
      ${uuid(SEED_IDS.objectiveRegisterTemplateVersion)}, TIMESTAMPTZ '2026-12-31 08:00:00+00',
      '{"today":"2026-12-31"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO',
      TIMESTAMPTZ '2026-12-31 08:00:00+00'
    )
  `.execute(database);
  await sql`
    UPDATE submission
       SET snapshot_id = ${uuid(input.snapshotId)}, state = 'APPROVED'
     WHERE submission_id = ${uuid(input.submissionId)}
       AND tenant_id = ${uuid(SEED_IDS.tenant)}
  `.execute(database);
  await sql`
    INSERT INTO approval (
      approval_id, submission_id, tenant_id, step_no, actor, decision,
      comment, signature_ref, at
    ) VALUES (
      gen_random_uuid(), ${uuid(input.submissionId)}, ${uuid(SEED_IDS.tenant)}, 1,
      'm5b-source-approver', 'APPROVED', 'approved source fixture', 'm5b-source-signature',
      TIMESTAMPTZ '2026-12-31 08:00:00+00'
    )
  `.execute(database);
}

async function insertTuple(
  database: TideDatabase,
  input: { readonly tupleId: string; readonly objectiveMemberId: string; readonly objectiveCode: string; readonly measureMemberId: string },
): Promise<void> {
  const signature = tupleSignature([
    { dimensionId: SEED_IDS.dimensions.objective, memberId: input.objectiveMemberId },
    { dimensionId: SEED_IDS.dimensions.objectiveMeasure, memberId: input.measureMemberId },
  ]);
  await database.insertInto('dimension_member').values({
    member_id: input.objectiveMemberId,
    dimension_id: SEED_IDS.dimensions.objective,
    tenant_id: SEED_IDS.tenant,
    code: input.objectiveCode,
    name: input.objectiveCode,
    parent_member_id: null,
    valid_from: '2026-01-01',
    valid_to: null,
  }).onConflict((conflict) => conflict
    .columns(['dimension_id', 'code'])
    .doNothing())
    .execute();
  await database.insertInto('dim_tuple').values({
    tuple_id: input.tupleId,
    tenant_id: SEED_IDS.tenant,
    signature: signature.signature,
    arity: signature.arity,
  }).execute();
  await database.insertInto('dim_tuple_member').values([
    {
      tuple_id: input.tupleId,
      dimension_id: SEED_IDS.dimensions.objective,
      member_id: input.objectiveMemberId,
      tenant_id: SEED_IDS.tenant,
    },
    {
      tuple_id: input.tupleId,
      dimension_id: SEED_IDS.dimensions.objectiveMeasure,
      member_id: input.measureMemberId,
      tenant_id: SEED_IDS.tenant,
    },
  ]).execute();
}

async function insertProjectedRow(
  database: TideDatabase,
  row: FixtureRow,
  businessKey = row.recordId,
  entityId: string = SEED_IDS.unitA,
): Promise<void> {
  await database.insertInto('record').values({
    record_id: row.recordId,
    tenant_id: SEED_IDS.tenant,
    collection_id: SEED_IDS.collections.objective,
    entity_id: entityId,
    period_id: SEED_IDS.year,
    dim_tuple_id: row.tupleId,
    ingest_batch_id: null,
    created_by: 'm5b-source-fixture',
    business_key: businessKey,
  }).execute();

  const values = [
    ['objectiveCode', row.objectiveCode, null],
    ['ownerDepartment', row.owner, null],
    ['level1', null, SEED_IDS.dimensionMembers.objectiveLevel1[0]],
    ['level2', null, SEED_IDS.dimensionMembers.objectiveLevel2[0]],
    ['level3', null, SEED_IDS.dimensionMembers.objectiveLevel3[0]],
    ['tctObjectiveLink', row.tct, null],
    ['detail', row.detail, null],
    ['targetText', row.target, null],
  ] as const;
  await database.insertInto('record_value').values(values.flatMap(([fieldKey, text, member]) => ({
    record_id: row.recordId,
    field_id: SEED_IDS.collectionFields[fieldKey],
    tenant_id: SEED_IDS.tenant,
    value_num: null,
    value_text: text,
    value_date: null,
    value_member: member,
    currency_code: null,
  }))).execute();
}

async function insertForeignDecoy(database: TideDatabase): Promise<void> {
  await database.insertInto('tenant').values({
    tenant_id: FOREIGN_TENANT_ID,
    code: 'M5B_FOREIGN',
    name: 'M5B foreign tenant',
    created_at: '2026-01-01',
  }).execute();
  await database.insertInto('entity').values({
    entity_id: FOREIGN_ENTITY_ID,
    tenant_id: FOREIGN_TENANT_ID,
    code: 'FOREIGN_ENTITY',
    name: 'Foreign entity',
    entity_type: 'MEMBER_UNIT',
    valid_from: '2026-01-01',
    valid_to: null,
    created_at: '2026-01-01',
  }).execute();
  await database.insertInto('period').values([
    {
      period_id: FOREIGN_YEAR_ID,
      tenant_id: FOREIGN_TENANT_ID,
      grain: 'YEAR',
      code: 'FOREIGN-2026',
      start_date: '2026-01-01',
      end_date: '2026-12-31',
      fiscal_year: 2026,
      parent_period_id: null,
      is_closed: false,
    },
    {
      period_id: FOREIGN_QUARTER_ID,
      tenant_id: FOREIGN_TENANT_ID,
      grain: 'QUARTER',
      code: 'FOREIGN-Q1',
      start_date: '2026-01-01',
      end_date: '2026-03-31',
      fiscal_year: 2026,
      parent_period_id: FOREIGN_YEAR_ID,
      is_closed: false,
    },
    ...FOREIGN_MONTH_IDS.map((periodId, index) => ({
      period_id: periodId,
      tenant_id: FOREIGN_TENANT_ID,
      grain: 'MONTH',
      code: `FOREIGN-2026-0${index + 1}`,
      start_date: `2026-0${index + 1}-01`,
      end_date: `2026-0${index + 1}-${index === 1 ? '28' : '31'}`,
      fiscal_year: 2026,
      parent_period_id: FOREIGN_QUARTER_ID,
      is_closed: false,
    })),
  ]).execute();
  await sql`
    INSERT INTO collection (collection_id, tenant_id, code, name)
    VALUES (${uuid(FOREIGN_COLLECTION_ID)}, ${uuid(FOREIGN_TENANT_ID)}, 'objective', 'Foreign objective collection')
  `.execute(database);
  await database.insertInto('dim_tuple').values({
    tuple_id: FOREIGN_TUPLE_ID,
    tenant_id: FOREIGN_TENANT_ID,
    signature: '',
    arity: 0,
  }).execute();
  await database.insertInto('record').values({
    record_id: FOREIGN_RECORD_ID,
    tenant_id: FOREIGN_TENANT_ID,
    collection_id: FOREIGN_COLLECTION_ID,
    entity_id: FOREIGN_ENTITY_ID,
    period_id: FOREIGN_YEAR_ID,
    dim_tuple_id: FOREIGN_TUPLE_ID,
    ingest_batch_id: null,
    created_by: 'foreign-fixture',
    business_key: 'FOREIGN-RECORD',
  }).execute();
}

async function createSourceFixture(bulkRows = 0, nestedMonth = false): Promise<TestDatabase> {
  const testDatabase = await createTestDatabase();
  const database = testDatabase.database;
  await insertSubmission(database, {
    submissionId: APPROVED_A_SUBMISSION_ID,
    entityId: SEED_IDS.unitA,
    state: 'APPROVED',
    snapshotId: APPROVED_A_SNAPSHOT_ID,
  });
  await insertSubmission(database, {
    submissionId: DRAFT_B_SUBMISSION_ID,
    entityId: SEED_IDS.unitB,
    state: 'DRAFT',
  });
  await insertSubmission(database, {
    submissionId: APPROVED_EMPTY_C_SUBMISSION_ID,
    entityId: SEED_IDS.unitC,
    state: 'APPROVED',
    snapshotId: APPROVED_EMPTY_C_SNAPSHOT_ID,
  });
  for (const row of SOURCE_ROWS) {
    await insertTuple(database, row);
    await insertProjectedRow(database, row, `${row.objectiveCode}:${row.measure}`);
  }
  const draftRow: FixtureRow = {
    recordId: B_RECORD_ID,
    tupleId: B_TUPLE_ID,
    objectiveMemberId: B_OBJECTIVE_MEMBER_ID,
    objectiveCode: 'AAA-B',
    measure: 'MEASURE_GAMMA',
    measureMemberId: SEED_IDS.dimensionMembers.objectiveMeasure[2],
    owner: 'OWNER_B',
    detail: 'B detail',
    target: 'B target',
    tct: 'TCT-B',
  };
  await insertTuple(database, draftRow);
  await insertProjectedRow(database, { ...draftRow, recordId: B_RECORD_ID }, 'AAA-B:MEASURE_GAMMA', SEED_IDS.unitB);
  for (let index = 0; index < bulkRows; index += 1) {
    const recordId = `00000000-0000-4000-8000-${String(1000 + index).padStart(12, '0')}`;
    await insertProjectedRow(database, { ...SOURCE_ROWS[0]!, recordId }, `BULK-${String(index).padStart(3, '0')}`);
  }
  await insertForeignDecoy(database);
  if (nestedMonth) {
    await database.insertInto('period').values({
      period_id: NESTED_PERIOD_ID,
      tenant_id: SEED_IDS.tenant,
      grain: 'QUARTER',
      code: '2026-Q1-NESTED',
      start_date: '2026-02-01',
      end_date: '2026-02-28',
      fiscal_year: 2026,
      parent_period_id: SEED_IDS.quarters[0],
      is_closed: false,
    }).execute();
    await database
      .updateTable('period')
      .set({ parent_period_id: NESTED_PERIOD_ID })
      .where('period_id', '=', SEED_IDS.months[1])
      .where('tenant_id', '=', SEED_IDS.tenant)
      .execute();
  }
  return testDatabase;
}

describe('objective result source repository', () => {
  const databases: TestDatabase[] = [];

  afterEach(async () => {
    await Promise.all(databases.splice(0).map((database) => database.cleanup()));
  });

  it('returns the selected entity approved rows, tuples, year, quarter, months, and result indicators', async () => {
    const testDatabase = await createSourceFixture();
    databases.push(testDatabase);
    const source = await new PostgresObjectiveResultRepository(testDatabase.database).getSource({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitA,
      quarterPeriodId: SEED_IDS.quarters[0],
    });

    expect(source.entity).toMatchObject({ entityId: SEED_IDS.unitA, code: 'UNIT_A' });
    expect(source.entity.name).toBeTruthy();
    expect(source.yearPeriodId).toBe(SEED_IDS.year);
    expect(source.quarter).toEqual({ periodId: SEED_IDS.quarters[0], code: '2026-Q1' });
    expect(source.months).toEqual([
      { periodId: SEED_IDS.months[0], code: '2026-01', startDate: '2026-01-01' },
      { periodId: SEED_IDS.months[1], code: '2026-02', startDate: '2026-02-01' },
      { periodId: SEED_IDS.months[2], code: '2026-03', startDate: '2026-03-01' },
    ]);
    expect(source.indicators).toEqual({
      OBJ_RESULT: SEED_IDS.indicators.objectiveResult,
      OBJ_STATUS: SEED_IDS.indicators.objectiveStatus,
      OBJ_MILESTONE: SEED_IDS.indicators.objectiveMilestone,
      OBJ_EXPLANATION: SEED_IDS.indicators.objectiveExplanation,
      OBJ_EVIDENCE: SEED_IDS.indicators.objectiveEvidence,
    });
    expect(source.rows).toEqual([
      {
        recordId: A_RECORD_IDS[0],
        dimTupleId: A_TUPLE_IDS[0],
        objectiveCode: 'OBJ-A',
        ownerDepartment: 'OWNER_A',
        level1: 'L1_ALPHA',
        level2: 'L2_ALPHA',
        level3: 'L3_ALPHA',
        tctObjectiveLink: 'TCT-A',
        measure: 'MEASURE_ALPHA',
        detail: 'A detail alpha',
        targetText: 'A target alpha',
      },
      {
        recordId: A_RECORD_IDS[1],
        dimTupleId: A_TUPLE_IDS[1],
        objectiveCode: 'OBJ-A',
        ownerDepartment: 'OWNER_A',
        level1: 'L1_ALPHA',
        level2: 'L2_ALPHA',
        level3: 'L3_ALPHA',
        tctObjectiveLink: null,
        measure: 'MEASURE_BETA',
        detail: 'A detail beta',
        targetText: 'A target beta',
      },
    ]);
  }, 60_000);

  it('reads all three MONTH descendants when one month is nested below an intermediate period', async () => {
    const testDatabase = await createSourceFixture(0, true);
    databases.push(testDatabase);
    const source = await new PostgresObjectiveResultRepository(testDatabase.database).getSource({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitA,
      quarterPeriodId: SEED_IDS.quarters[0],
    });

    expect(source.months.map((month) => month.periodId)).toEqual(SEED_IDS.months.slice(0, 3));
  }, 60_000);

  it('refuses a row whose stored objective code crosses its tuple objective member', async () => {
    const testDatabase = await createSourceFixture();
    databases.push(testDatabase);
    await testDatabase.database
      .updateTable('record_value')
      .set({ value_text: 'OBJ-CROSSED' })
      .where('record_id', '=', A_RECORD_IDS[0])
      .where('field_id', '=', SEED_IDS.collectionFields.objectiveCode)
      .execute();

    await expect(new PostgresObjectiveResultRepository(testDatabase.database).getSource({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitA,
      quarterPeriodId: SEED_IDS.quarters[0],
    })).rejects.toMatchObject({ code: 'OBJECTIVE_RESULT_SOURCE_INVALID' });
  }, 60_000);

  it('refuses a row when the nullable TCT field row is absent rather than present with NULL', async () => {
    const testDatabase = await createSourceFixture();
    databases.push(testDatabase);
    await testDatabase.database
      .deleteFrom('record_value')
      .where('record_id', '=', A_RECORD_IDS[0])
      .where('field_id', '=', SEED_IDS.collectionFields.tctObjectiveLink)
      .execute();

    await expect(new PostgresObjectiveResultRepository(testDatabase.database).getSource({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitA,
      quarterPeriodId: SEED_IDS.quarters[0],
    })).rejects.toMatchObject({ code: 'OBJECTIVE_RESULT_SOURCE_INVALID' });
  }, 60_000);

  it('refuses a DRAFT register even when projected rows exist', async () => {
    const testDatabase = await createSourceFixture();
    databases.push(testDatabase);
    await expect(new PostgresObjectiveResultRepository(testDatabase.database).getSource({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitB,
      quarterPeriodId: SEED_IDS.quarters[0],
    })).rejects.toMatchObject({ code: 'OBJECTIVE_REGISTER_NOT_APPROVED' });
  }, 60_000);

  it('refuses an approved register with no projected rows as empty', async () => {
    const testDatabase = await createSourceFixture();
    databases.push(testDatabase);
    await expect(new PostgresObjectiveResultRepository(testDatabase.database).getSource({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      quarterPeriodId: SEED_IDS.quarters[0],
    })).rejects.toMatchObject({ code: 'OBJECTIVE_REGISTER_EMPTY' });
  }, 60_000);

  it('keeps one set-based statement for one and seventy-three projected rows', async () => {
    const oneDatabase = await createSourceFixture();
    databases.push(oneDatabase);
    let oneStatements = 0;
    const oneCounter: KyselyPlugin = {
      transformQuery: ({ node }) => node,
      async transformResult({ result }) {
        oneStatements += 1;
        return result;
      },
    };
    await new PostgresObjectiveResultRepository(oneDatabase.database.withPlugin(oneCounter) as TideDatabase).getSource({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitA,
      quarterPeriodId: SEED_IDS.quarters[0],
    });

    const bulkDatabase = await createSourceFixture(71);
    databases.push(bulkDatabase);
    let bulkStatements = 0;
    const bulkCounter: KyselyPlugin = {
      transformQuery: ({ node }) => node,
      async transformResult({ result }) {
        bulkStatements += 1;
        return result;
      },
    };
    const source = await new PostgresObjectiveResultRepository(bulkDatabase.database.withPlugin(bulkCounter) as TideDatabase).getSource({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitA,
      quarterPeriodId: SEED_IDS.quarters[0],
    });
    console.log(`M5B_SOURCE_STATEMENTS_1=${oneStatements}`);
    console.log(`M5B_SOURCE_STATEMENTS_73=${bulkStatements}`);
    expect(source.rows).toHaveLength(73);
    expect(oneStatements).toBeGreaterThan(0);
    expect(bulkStatements).toBe(oneStatements);
  }, 120_000);
});
