import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { sql, type KyselyPlugin } from 'kysely';
import { SEED_IDS, tupleSignature, type TideDatabase } from '@tide/db';

import { PostgresObjectiveReportRepository } from '../src/data/objective-report.repository';
import { RequestContextProvider } from '../src/http/request-context';
import { ObjectiveReportService } from '../src/reports/objective-report.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const QUARTER_ID = SEED_IDS.quarters[0];
const YEAR_ID = SEED_IDS.year;
const SCENARIO_ID = SEED_IDS.scenarioPlan;
const EXTRA_ENTITY_ID = '00000000-0000-4000-8000-00000000d101';
const EXTRA_ENTITY_EDGE_ID = '00000000-0000-4000-8000-00000000d102';
const OBJECTIVE_MEMBER_IDS = [
  '00000000-0000-4000-8000-00000000d111',
  '00000000-0000-4000-8000-00000000d112',
  '00000000-0000-4000-8000-00000000d113',
] as const;
const TUPLE_IDS = [
  '00000000-0000-4000-8000-00000000d121',
  '00000000-0000-4000-8000-00000000d122',
  '00000000-0000-4000-8000-00000000d123',
] as const;
const TV_IDS = {
  newerUnitA: '00000000-0000-4000-8000-00000000d130',
  unitA: '00000000-0000-4000-8000-00000000d131',
  unitB: '00000000-0000-4000-8000-00000000d132',
  unitC: '00000000-0000-4000-8000-00000000d133',
  unitD: '00000000-0000-4000-8000-00000000d134',
  generic: '00000000-0000-4000-8000-00000000d135',
} as const;
const SUBMISSION_IDS = {
  newerUnitA: '00000000-0000-4000-8000-00000000d140',
  unitA: '00000000-0000-4000-8000-00000000d141',
  unitB: '00000000-0000-4000-8000-00000000d142',
  unitC: '00000000-0000-4000-8000-00000000d143',
  unitD: '00000000-0000-4000-8000-00000000d144',
  generic: '00000000-0000-4000-8000-00000000d145',
} as const;

type FixtureRow = {
  readonly rowId: string;
  readonly entityId: string;
  readonly objectiveMemberId: string;
  readonly tupleId: string;
  readonly objectiveCode: string;
  readonly measureMemberId: string;
  readonly measure: string;
  readonly tct: string | null;
  readonly thirdResult: string;
  readonly thirdStatus: string | null;
  readonly explanation: string;
};

const BASE_ROWS: readonly FixtureRow[] = [
  {
    rowId: '00000000-0000-4000-8000-00000000d151',
    entityId: SEED_IDS.unitA,
    objectiveMemberId: OBJECTIVE_MEMBER_IDS[0],
    tupleId: TUPLE_IDS[0],
    objectiveCode: 'OBJ_SHARED',
    measureMemberId: SEED_IDS.dimensionMembers.objectiveMeasure[0],
    measure: 'MEASURE_ALPHA',
    tct: 'TCT-A',
    thirdResult: '30',
    thirdStatus: 'Không đạt',
    explanation: 'A alpha explanation',
  },
  {
    rowId: '00000000-0000-4000-8000-00000000d152',
    entityId: SEED_IDS.unitA,
    objectiveMemberId: OBJECTIVE_MEMBER_IDS[0],
    tupleId: TUPLE_IDS[1],
    objectiveCode: 'OBJ_SHARED',
    measureMemberId: SEED_IDS.dimensionMembers.objectiveMeasure[1],
    measure: 'MEASURE_BETA',
    tct: null,
    thirdResult: '40',
    thirdStatus: 'Chưa đánh giá',
    explanation: 'A beta explanation',
  },
  {
    rowId: '00000000-0000-4000-8000-00000000d153',
    entityId: SEED_IDS.unitB,
    objectiveMemberId: OBJECTIVE_MEMBER_IDS[1],
    tupleId: TUPLE_IDS[2],
    objectiveCode: 'OBJ_BETA',
    measureMemberId: SEED_IDS.dimensionMembers.objectiveMeasure[0],
    measure: 'MEASURE_ALPHA',
    tct: 'TCT-B',
    thirdResult: '70',
    thirdStatus: 'Không đạt',
    explanation: 'B alpha explanation',
  },
  {
    rowId: '00000000-0000-4000-8000-00000000d154',
    entityId: SEED_IDS.unitB,
    objectiveMemberId: OBJECTIVE_MEMBER_IDS[1],
    tupleId: '00000000-0000-4000-8000-00000000d124',
    objectiveCode: 'OBJ_BETA',
    measureMemberId: SEED_IDS.dimensionMembers.objectiveMeasure[1],
    measure: 'MEASURE_BETA',
    tct: null,
    thirdResult: '80',
    thirdStatus: null,
    explanation: 'B beta explanation',
  },
  {
    rowId: '00000000-0000-4000-8000-00000000d155',
    entityId: SEED_IDS.unitC,
    objectiveMemberId: OBJECTIVE_MEMBER_IDS[2],
    tupleId: '00000000-0000-4000-8000-00000000d125',
    objectiveCode: 'OBJ_DRAFT_DECOY',
    measureMemberId: SEED_IDS.dimensionMembers.objectiveMeasure[0],
    measure: 'MEASURE_DRAFT_DECOY',
    tct: null,
    thirdResult: '999998',
    thirdStatus: 'Đạt',
    explanation: 'Draft decoy explanation',
  },
];

function uuid(value: string) {
  return sql.raw(`'${value}'::uuid`);
}

async function insertObjectiveRow(database: TideDatabase, row: FixtureRow): Promise<void> {
  const signature = tupleSignature([
    { dimensionId: SEED_IDS.dimensions.objective, memberId: row.objectiveMemberId },
    { dimensionId: SEED_IDS.dimensions.objectiveMeasure, memberId: row.measureMemberId },
  ]);
  await database.insertInto('dimension_member').values({
    member_id: row.objectiveMemberId,
    dimension_id: SEED_IDS.dimensions.objective,
    tenant_id: SEED_IDS.tenant,
    code: row.objectiveCode,
    name: row.objectiveCode,
    parent_member_id: null,
    valid_from: '2026-01-01',
    valid_to: null,
  }).onConflict((conflict) => conflict.columns(['dimension_id', 'code']).doNothing()).execute();
  await database.insertInto('dim_tuple').values({
    tuple_id: row.tupleId,
    tenant_id: SEED_IDS.tenant,
    signature: signature.signature,
    arity: signature.arity,
  }).execute();
  await database.insertInto('dim_tuple_member').values([
    {
      tuple_id: row.tupleId,
      dimension_id: SEED_IDS.dimensions.objective,
      member_id: row.objectiveMemberId,
      tenant_id: SEED_IDS.tenant,
    },
    {
      tuple_id: row.tupleId,
      dimension_id: SEED_IDS.dimensions.objectiveMeasure,
      member_id: row.measureMemberId,
      tenant_id: SEED_IDS.tenant,
    },
  ]).execute();
  await database.insertInto('record').values({
    record_id: row.rowId,
    tenant_id: SEED_IDS.tenant,
    collection_id: SEED_IDS.collections.objective,
    entity_id: row.entityId,
    period_id: YEAR_ID,
    dim_tuple_id: row.tupleId,
    ingest_batch_id: null,
    created_by: 'm6-report-fixture',
    business_key: `${row.objectiveCode}:${row.measure}`,
  }).execute();
  const values: Array<[string, string | null, string | null]> = [
    ['objectiveCode', row.objectiveCode, null],
    ['ownerDepartment', `OWNER_${row.entityId.slice(-3)}`, null],
    ['level1', null, SEED_IDS.dimensionMembers.objectiveLevel1[0]],
    ['level2', null, SEED_IDS.dimensionMembers.objectiveLevel2[0]],
    ['level3', null, SEED_IDS.dimensionMembers.objectiveLevel3[0]],
    ['detail', `Detail ${row.rowId}`, null],
    ['targetText', `Target ${row.rowId}`, null],
  ];
  if (row.tct !== null) values.splice(5, 0, ['tctObjectiveLink', row.tct, null]);
  await database.insertInto('record_value').values(values.map(([field, text, member]) => ({
    record_id: row.rowId,
    field_id: SEED_IDS.collectionFields[field === 'ownerDepartment' ? 'ownerDepartment' : field as keyof typeof SEED_IDS.collectionFields],
    tenant_id: SEED_IDS.tenant,
    value_num: null,
    value_text: text,
    value_date: null,
    value_member: member,
    currency_code: null,
  }))).execute();
}

async function insertResultTemplate(
  database: TideDatabase,
  input: { readonly tvId: string; readonly entityId: string; readonly rows?: readonly FixtureRow[] },
): Promise<void> {
  const templateId = `00000000-0000-4000-8000-${input.tvId.slice(-12)}`;
  await database.insertInto('template').values({
    template_id: templateId,
    tenant_id: SEED_IDS.tenant,
    code: `M6_RESULT_${input.tvId.slice(-3)}`,
    name: `M6 result ${input.entityId.slice(-1)}`,
  }).execute();
  await database.insertInto('template_version').values({
    tv_id: input.tvId,
    template_id: templateId,
    tenant_id: SEED_IDS.tenant,
    version_no: 1,
    status: 'DRAFT',
    workbook_file_id: null,
    authored_document_file_id: null,
    published_at: null,
    published_by: null,
  }).execute();
  await database.insertInto('template_version_issuance_scope').values({
    tv_id: input.tvId,
    tenant_id: SEED_IDS.tenant,
    entity_id: input.entityId,
    period_id: QUARTER_ID,
  }).execute();
  const rows = (input.rows ?? BASE_ROWS).filter((row) => row.entityId === input.entityId);
  for (const row of rows) {
    for (const [indicatorId, prefix] of [
      [SEED_IDS.indicators.objectiveResult, 'R'],
      [SEED_IDS.indicators.objectiveStatus, 'S'],
    ] as const) {
      for (const [offset, cellSuffix] of [[0, 'J'], [1, 'K'], [2, 'L']] as const) {
        await database.insertInto('cell_binding').values({
          binding_id: randomUUID(),
          tv_id: input.tvId,
          tenant_id: SEED_IDS.tenant,
          sheet_name: 'OBJECTIVES',
          cell_ref: `${prefix}${cellSuffix}${row.rowId.slice(-3)}`,
          direction: 'READ',
          indicator_id: indicatorId,
          dim_tuple_id: row.tupleId,
          period_offset: offset,
          period_grain: 'MONTH',
          entity_scope: 'SELF',
          input_mode: 'INPUT_ONLY',
          component_key: null,
          source_type: null,
          currency_code: null,
          adjustment_reason: null,
        }).execute();
      }
    }
    for (const [indicatorId, prefix] of [
      [SEED_IDS.indicators.objectiveExplanation, 'Q'],
    ] as const) {
      await database.insertInto('cell_binding').values({
        binding_id: randomUUID(),
        tv_id: input.tvId,
        tenant_id: SEED_IDS.tenant,
        sheet_name: 'OBJECTIVES',
        cell_ref: `${prefix}${row.rowId.slice(-3)}`,
        direction: 'READ',
        indicator_id: indicatorId,
        dim_tuple_id: row.tupleId,
        period_offset: 0,
        period_grain: null,
        entity_scope: 'SELF',
        input_mode: 'INPUT_ONLY',
        component_key: null,
        source_type: null,
        currency_code: null,
        adjustment_reason: null,
      }).execute();
    }
  }
  await database.updateTable('template_version').set({
    status: 'PUBLISHED',
    workbook_file_id: `workbook-m6-${input.entityId.slice(-3)}`,
    published_at: '2026-01-05',
    published_by: 'm6-report-fixture',
  }).where('tv_id', '=', input.tvId).execute();
}

async function insertSubmission(
  database: TideDatabase,
  input: { readonly submissionId: string; readonly tvId: string; readonly entityId: string; readonly state: 'DRAFT' | 'SUBMITTED' | 'APPROVED'; readonly cells?: readonly { readonly cellRef: string; readonly rawValue: string | null }[]; readonly createdAt?: string },
): Promise<void> {
  await database.insertInto('submission').values({
    submission_id: input.submissionId,
    tenant_id: SEED_IDS.tenant,
    tv_id: input.tvId,
    entity_id: input.entityId,
    period_id: QUARTER_ID,
    scenario_id: SCENARIO_ID,
    state: input.state === 'APPROVED' ? 'DRAFT' : input.state,
    locked_by: null,
    lock_expires_at: null,
    due_at: '2026-01-09',
    submitted_at: input.state === 'SUBMITTED' || input.state === 'APPROVED' ? '2026-01-05' : null,
    snapshot_id: null,
    created_at: input.createdAt ?? '2026-01-02',
    kind: 'UNIT',
    version_no: 1,
    supersedes_id: null,
    is_current: true,
    hv_id: null,
  }).execute();
  for (const cell of input.cells ?? []) {
    await database.insertInto('submission_cell_value').values({
      submission_id: input.submissionId,
      sheet_name: 'OBJECTIVES',
      cell_ref: cell.cellRef,
      tenant_id: SEED_IDS.tenant,
      raw_value: cell.rawValue,
      value_type: 'TEXT',
      updated_by: 'm6-report-fixture',
      updated_at: '2026-01-04',
      reason: null,
    }).execute();
  }
  if (input.state !== 'APPROVED') return;
  const snapshotId = `00000000-0000-4000-8000-${input.submissionId.slice(-12)}`;
  await database.insertInto('derivation_snapshot').values({
    snapshot_id: snapshotId,
    tenant_id: SEED_IDS.tenant,
    submission_id: input.submissionId,
    tv_id: input.tvId,
    fact_watermark: '2026-01-05',
    eval_context: JSON.stringify({ today: '2026-01-05' }),
    fx_rate_scenario: 'PLAN-DEFAULT',
    calendar_version: '2026-DEMO',
    created_at: '2026-01-05',
  }).execute();
  await database.updateTable('submission').set({ state: 'APPROVED', snapshot_id: snapshotId }).where('submission_id', '=', input.submissionId).execute();
}

function cellsForRow(row: FixtureRow): readonly { readonly cellRef: string; readonly rawValue: string | null }[] {
  const prefix = row.rowId.slice(-3);
  const values = row.entityId === SEED_IDS.unitA && row.rowId.endsWith('151')
    ? ['10', '20', row.thirdResult]
    : ['1', '2', row.thirdResult];
  const statuses = row.entityId === SEED_IDS.unitA && row.rowId.endsWith('151')
    ? ['Đạt', 'Đang thực hiện', row.thirdStatus]
    : [row.thirdStatus, row.thirdStatus, row.thirdStatus];
  return [
    ...values.map((rawValue, index) => ({ cellRef: `R${['J', 'K', 'L'][index]}${prefix}`, rawValue })),
    ...statuses.map((rawValue, index) => ({ cellRef: `S${['J', 'K', 'L'][index]}${prefix}`, rawValue })),
    { cellRef: `Q${prefix}`, rawValue: row.explanation },
  ];
}

async function insertForeignDecoy(database: TideDatabase): Promise<void> {
  const tenantId = '00000000-0000-4000-8000-00000000d201';
  const parentId = '00000000-0000-4000-8000-00000000d211';
  const entityId = '00000000-0000-4000-8000-00000000d202';
  const hierarchyId = '00000000-0000-4000-8000-00000000d203';
  const yearId = '00000000-0000-4000-8000-00000000d204';
  const quarterId = '00000000-0000-4000-8000-00000000d205';
  const scenarioId = '00000000-0000-4000-8000-00000000d206';
  const templateId = '00000000-0000-4000-8000-00000000d207';
  const tvId = '00000000-0000-4000-8000-00000000d208';
  const submissionId = '00000000-0000-4000-8000-00000000d209';
  await database.insertInto('tenant').values({ tenant_id: tenantId, code: 'M6_FOREIGN', name: 'M6 foreign tenant', created_at: '2026-01-01' }).execute();
  await database.insertInto('entity').values([
    { entity_id: parentId, tenant_id: tenantId, code: 'FOREIGN_PARENT', name: 'Foreign parent', entity_type: 'PARENT', valid_from: '2026-01-01', valid_to: null, created_at: '2026-01-01' },
    { entity_id: entityId, tenant_id: tenantId, code: 'FOREIGN_ONLY', name: 'Foreign only', entity_type: 'MEMBER_UNIT', valid_from: '2026-01-01', valid_to: null, created_at: '2026-01-01' },
  ]).execute();
  await database.insertInto('hierarchy_version').values({ hv_id: hierarchyId, tenant_id: tenantId, code: 'M6_FOREIGN_HIERARCHY', status: 'ACTIVE', valid_from: '2026-01-01', valid_to: null, created_at: '2026-01-01' }).execute();
  await database.insertInto('entity_edge').values({ hv_id: hierarchyId, child_entity_id: entityId, parent_entity_id: parentId, tenant_id: tenantId, ownership_pct: 100, method: 'FULL' }).execute();
  await database.insertInto('period').values([
    { period_id: yearId, tenant_id: tenantId, grain: 'YEAR', code: 'FOREIGN-2026', start_date: '2026-01-01', end_date: '2026-12-31', fiscal_year: 2026, parent_period_id: null, is_closed: false },
    { period_id: quarterId, tenant_id: tenantId, grain: 'QUARTER', code: 'FOREIGN-Q1', start_date: '2026-01-01', end_date: '2026-03-31', fiscal_year: 2026, parent_period_id: yearId, is_closed: false },
  ]).execute();
  await database.insertInto('scenario').values({ scenario_id: scenarioId, tenant_id: tenantId, code: 'FOREIGN_PLAN', kind: 'PLAN', version_no: 1 }).execute();
  await database.insertInto('template').values({ template_id: templateId, tenant_id: tenantId, code: 'FOREIGN_RESULT', name: 'Foreign result' }).execute();
  await database.insertInto('template_version').values({ tv_id: tvId, template_id: templateId, tenant_id: tenantId, version_no: 1, status: 'DRAFT', workbook_file_id: null, authored_document_file_id: null, published_at: null, published_by: null }).execute();
  await database.insertInto('template_version_issuance_scope').values({ tv_id: tvId, tenant_id: tenantId, entity_id: entityId, period_id: quarterId }).execute();
  await database.updateTable('template_version').set({ status: 'PUBLISHED', workbook_file_id: 'workbook-m6-foreign', published_at: '2026-01-05', published_by: 'm6-foreign-fixture' }).where('tv_id', '=', tvId).execute();
  await database.insertInto('submission').values({ submission_id: submissionId, tenant_id: tenantId, tv_id: tvId, entity_id: entityId, period_id: quarterId, scenario_id: scenarioId, state: 'DRAFT', locked_by: null, lock_expires_at: null, due_at: '2026-01-09', submitted_at: null, snapshot_id: null, created_at: '2026-01-02', kind: 'UNIT', version_no: 1, supersedes_id: null, is_current: true, hv_id: null }).execute();
  await database.insertInto('submission_cell_value').values({ submission_id: submissionId, sheet_name: 'OBJECTIVES', cell_ref: 'LFOREIGN', tenant_id: tenantId, raw_value: '999', value_type: 'TEXT', updated_by: 'm6-foreign-fixture', updated_at: '2026-01-05', reason: null }).execute();
  const snapshotId = '00000000-0000-4000-8000-00000000d210';
  await database.insertInto('derivation_snapshot').values({ snapshot_id: snapshotId, tenant_id: tenantId, submission_id: submissionId, tv_id: tvId, fact_watermark: '2026-01-05', eval_context: JSON.stringify({ today: '2026-01-05' }), fx_rate_scenario: 'FOREIGN', calendar_version: '2026-FOREIGN', created_at: '2026-01-05' }).execute();
  await database.updateTable('submission').set({ state: 'APPROVED', snapshot_id: snapshotId }).where('submission_id', '=', submissionId).execute();
}

async function createFixture(options: { readonly extraRows?: number; readonly newerUnitADraft?: boolean; readonly onlyUnitAFirstRow?: boolean } = {}): Promise<TestDatabase> {
  const fixture = await createTestDatabase();
  const database = fixture.database;
  await database.insertInto('entity').values({ entity_id: EXTRA_ENTITY_ID, tenant_id: SEED_IDS.tenant, code: 'UNIT_D', name: 'Unit D', entity_type: 'MEMBER_UNIT', valid_from: '2025-01-01', valid_to: '2025-12-31', created_at: '2026-01-01' }).execute();
  await database.insertInto('entity_edge').values({ hv_id: SEED_IDS.hierarchy, child_entity_id: EXTRA_ENTITY_ID, parent_entity_id: SEED_IDS.parent, tenant_id: SEED_IDS.tenant, ownership_pct: 100, method: 'FULL' }).execute();
  const baseRows = options.onlyUnitAFirstRow ? BASE_ROWS.filter((row) => row.rowId.endsWith('151')) : BASE_ROWS;
  const allRows = [...baseRows];
  for (const row of baseRows) await insertObjectiveRow(database, row);
  for (let index = 0; index < (options.extraRows ?? 0); index += 1) {
    const row: FixtureRow = {
      rowId: `00000000-0000-4000-8000-0000000d${String(200 + index).padStart(4, '0')}`,
      entityId: SEED_IDS.unitA,
      objectiveMemberId: `00000000-0000-4000-8000-0000000e${String(200 + index).padStart(4, '0')}`,
      tupleId: `00000000-0000-4000-8000-0000000f${String(200 + index).padStart(4, '0')}`,
      objectiveCode: `OBJ_EXTRA_${index}`,
      measureMemberId: SEED_IDS.dimensionMembers.objectiveMeasure[0],
      measure: 'MEASURE_ALPHA',
      tct: null,
      thirdResult: String(index + 1),
      thirdStatus: 'Đạt',
      explanation: `Extra explanation ${index}`,
    };
    allRows.push(row);
    await insertObjectiveRow(database, row);
  }
  await insertResultTemplate(database, { tvId: TV_IDS.unitA, entityId: SEED_IDS.unitA, rows: allRows });
  await insertResultTemplate(database, { tvId: TV_IDS.unitB, entityId: SEED_IDS.unitB, rows: allRows });
  await insertResultTemplate(database, { tvId: TV_IDS.unitC, entityId: SEED_IDS.unitC, rows: allRows });
  await insertResultTemplate(database, { tvId: TV_IDS.unitD, entityId: EXTRA_ENTITY_ID, rows: allRows });
  await insertSubmission(database, { submissionId: SUBMISSION_IDS.unitA, tvId: TV_IDS.unitA, entityId: SEED_IDS.unitA, state: 'APPROVED', cells: allRows.filter((row) => row.entityId === SEED_IDS.unitA).flatMap(cellsForRow) });
  await insertSubmission(database, { submissionId: SUBMISSION_IDS.unitB, tvId: TV_IDS.unitB, entityId: SEED_IDS.unitB, state: 'APPROVED', cells: baseRows.filter((row) => row.entityId === SEED_IDS.unitB).flatMap(cellsForRow) });
  await insertSubmission(database, { submissionId: SUBMISSION_IDS.unitC, tvId: TV_IDS.unitC, entityId: SEED_IDS.unitC, state: 'DRAFT' });
  await insertSubmission(database, { submissionId: SUBMISSION_IDS.unitD, tvId: TV_IDS.unitD, entityId: EXTRA_ENTITY_ID, state: 'SUBMITTED' });
  if (options.newerUnitADraft === true) {
    await insertResultTemplate(database, { tvId: TV_IDS.newerUnitA, entityId: SEED_IDS.unitA, rows: allRows });
    await insertSubmission(database, {
      submissionId: SUBMISSION_IDS.newerUnitA,
      tvId: TV_IDS.newerUnitA,
      entityId: SEED_IDS.unitA,
      state: 'DRAFT',
      createdAt: '2026-01-06',
    });
  }
  await database.insertInto('template').values({ template_id: '00000000-0000-4000-8000-00000000d161', tenant_id: SEED_IDS.tenant, code: 'M6_GENERIC', name: 'M6 generic' }).execute();
  await database.insertInto('template_version').values({ tv_id: TV_IDS.generic, template_id: '00000000-0000-4000-8000-00000000d161', tenant_id: SEED_IDS.tenant, version_no: 1, status: 'PUBLISHED', workbook_file_id: 'workbook-m6-generic', authored_document_file_id: null, published_at: '2026-01-05', published_by: 'm6-report-fixture' }).execute();
  await insertSubmission(database, { submissionId: SUBMISSION_IDS.generic, tvId: TV_IDS.generic, entityId: SEED_IDS.unitC, state: 'APPROVED', cells: [{ cellRef: 'Lgeneric', rawValue: '999999' }] });
  await insertForeignDecoy(database);
  return fixture;
}

function serviceFor(database: TideDatabase, roleCode: string, entityId: string): ObjectiveReportService {
  return new ObjectiveReportService(
    new RequestContextProvider({ tideContext: { tenantId: SEED_IDS.tenant, actor: { userId: `m6-${roleCode}`, entityId }, roleCode } }),
    new PostgresObjectiveReportRepository(database),
  );
}

function statusMap(counts: readonly { readonly statusCode: string; readonly count: number }[]): Map<string, number> {
  return new Map(counts.map((count) => [count.statusCode, count.count]));
}

describe('objective report against tenant-scoped PostgreSQL', () => {
  const databases: TestDatabase[] = [];

  afterEach(async () => {
    await Promise.all(databases.splice(0).map((database) => database.cleanup()));
  });

  it('returns third-month values, two measures, all six statuses, link coverage, attention, and pending states', async () => {
    const fixture = await createFixture();
    databases.push(fixture);
    const report = await serviceFor(fixture.database, 'PARENT_APPROVER', SEED_IDS.parent).getReport({ periodId: QUARTER_ID, scenarioId: SCENARIO_ID });

    expect(report.periodCode).toBe('2026-Q1');
    expect(report.rows.map((row) => row.entityCode)).toEqual(['UNIT_A', 'UNIT_B']);
    expect(report.summary).toMatchObject({ objectiveCount: 4, linkedObjectiveCount: 2, linkedPercent: 50 });
    expect(statusMap(report.summary.statusCounts)).toEqual(new Map([
      ['Đạt', 0], ['Chưa đánh giá', 2], ['Đang thực hiện', 0], ['Không đạt', 2],
      ['Chưa thực hiện', 0], ['Đã hoàn thành', 0],
    ]));
    const unitA = report.rows.find((row) => row.entityId === SEED_IDS.unitA)!;
    expect(unitA.objectiveCount).toBe(2);
    expect(statusMap(unitA.statusCounts).get('Không đạt')).toBe(1);
    expect(report.rows.map((row) => ({
      entityCode: row.entityCode,
      objectiveCount: row.objectiveCount,
      statusTotal: row.statusCounts.reduce((total, item) => total + item.count, 0),
    }))).toEqual([
      { entityCode: 'UNIT_A', objectiveCount: 2, statusTotal: 2 },
      { entityCode: 'UNIT_B', objectiveCount: 2, statusTotal: 2 },
    ]);
    expect(report.summary.objectiveCount).toBe(report.rows.reduce((total, row) => total + row.objectiveCount, 0));
    expect(report.summary.linkedObjectiveCount).toBe(report.rows.reduce((total, row) => total + row.linkedObjectiveCount, 0));
    expect(report.attention).toEqual(expect.arrayContaining([
      expect.objectContaining({ entityCode: 'UNIT_A', objectiveCode: 'OBJ_SHARED', measure: 'MEASURE_ALPHA', statusCode: 'Không đạt', quarterResult: '30', explanation: 'A alpha explanation' }),
      expect.objectContaining({ entityCode: 'UNIT_A', objectiveCode: 'OBJ_SHARED', measure: 'MEASURE_BETA', statusCode: 'Chưa đánh giá', quarterResult: '40', explanation: 'A beta explanation' }),
      expect.objectContaining({ entityCode: 'UNIT_B', objectiveCode: 'OBJ_BETA', measure: 'MEASURE_BETA', statusCode: 'Chưa đánh giá', quarterResult: '80', explanation: 'B beta explanation' }),
    ]));
    expect(report.pending).toEqual([
      expect.objectContaining({ entityCode: 'UNIT_C', reason: 'NOT_SUBMITTED', currentState: 'DRAFT' }),
      expect.objectContaining({ entityCode: 'UNIT_D', reason: 'NOT_APPROVED', currentState: 'SUBMITTED' }),
    ]);
    expect(JSON.stringify(report)).not.toContain('999999');
    expect(JSON.stringify(report)).not.toContain('FOREIGN_ONLY');

    const drillDown = await serviceFor(fixture.database, 'PARENT_APPROVER', SEED_IDS.parent).getReport({
      periodId: QUARTER_ID,
      scenarioId: SCENARIO_ID,
      entityId: SEED_IDS.unitA,
    });
    expect(drillDown.rows.map((row) => row.entityCode)).toEqual(['UNIT_A']);
    expect(drillDown.summary.objectiveCount).toBe(2);
  }, 60_000);

  it('scopes every aggregate, attention row, and pending result to a unit actor', async () => {
    const fixture = await createFixture();
    databases.push(fixture);
    const own = await serviceFor(fixture.database, 'UNIT_APPROVER', SEED_IDS.unitA).getReport({ periodId: QUARTER_ID, scenarioId: SCENARIO_ID });
    expect(own.rows.map((row) => row.entityCode)).toEqual(['UNIT_A']);
    expect(own.summary.objectiveCount).toBe(2);
    expect(own.summary.linkedObjectiveCount).toBe(1);
    expect(own.attention.every((item) => item.entityId === SEED_IDS.unitA)).toBe(true);
    expect(own.pending).toEqual([]);
    await expect(serviceFor(fixture.database, 'UNIT_APPROVER', SEED_IDS.unitA).getReport({
      periodId: QUARTER_ID,
      scenarioId: SCENARIO_ID,
      entityId: '00000000-0000-4000-8000-000000000103',
    })).rejects.toMatchObject({ code: 'UNAUTHORISED' });
  }, 60_000);

  it('uses the newest scoped submission across result templates instead of UUID order', async () => {
    const fixture = await createFixture({ newerUnitADraft: true });
    databases.push(fixture);

    const report = await serviceFor(fixture.database, 'UNIT_APPROVER', SEED_IDS.unitA)
      .getReport({ periodId: QUARTER_ID, scenarioId: SCENARIO_ID });

    expect(report.rows).toEqual([]);
    expect(report.summary.objectiveCount).toBe(0);
    expect(report.attention).toEqual([]);
    expect(report.pending).toEqual([
      expect.objectContaining({ entityCode: 'UNIT_A', reason: 'NOT_SUBMITTED', currentState: 'DRAFT' }),
    ]);
  }, 60_000);

  it('keeps one SQL statement for one and seventy-three approved result rows', async () => {
    const one = await createFixture({ onlyUnitAFirstRow: true });
    databases.push(one);
    let oneStatements = 0;
    const onePlugin: KyselyPlugin = {
      transformQuery: ({ node }) => node,
      async transformResult({ result }) { oneStatements += 1; return result; },
    };
    const oneReport = await serviceFor(one.database.withPlugin(onePlugin) as TideDatabase, 'UNIT_APPROVER', SEED_IDS.unitA)
      .getReport({ periodId: QUARTER_ID, scenarioId: SCENARIO_ID });
    expect(oneReport.summary.objectiveCount).toBe(1);

    const bulk = await createFixture({ extraRows: 71 });
    databases.push(bulk);
    let bulkStatements = 0;
    const bulkPlugin: KyselyPlugin = {
      transformQuery: ({ node }) => node,
      async transformResult({ result }) { bulkStatements += 1; return result; },
    };
    const bulkReport = await serviceFor(bulk.database.withPlugin(bulkPlugin) as TideDatabase, 'UNIT_APPROVER', SEED_IDS.unitA)
      .getReport({ periodId: QUARTER_ID, scenarioId: SCENARIO_ID });
    expect(bulkReport.summary.objectiveCount).toBe(73);
    expect(oneStatements).toBe(1);
    expect(bulkStatements).toBe(1);
  }, 120_000);
});
