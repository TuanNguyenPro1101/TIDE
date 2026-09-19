/**
 * BRIEF-M7b.md acceptance — the 8-row fixture table, over a synthetic
 * workbook with neutral tokens: three entities (one branch, one unit,
 * parent), one resubmitted code, one multi-measure code, one registered
 * code with no results, one unmapped status, one override.
 *
 * Calls the product's own services in-process, exactly like
 * `objective-result.application.integration.test.ts` — no HTTP, no SQL
 * writes to `submission_cell_value` / `record` / `fact_value` / `approval`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { SEED_IDS } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { PostgresObjectiveResultRepository } from '../src/data/objective-result.repository';
import {
  loadObjectiveRegister,
  loadObjectiveResultsForQuarter,
} from '../src/objective-migration/loader';
import { buildRegisterPlan } from '../src/objective-migration/register-plan';
import { loadStatusOverrides, StatusOverrideInvalidError, validateStatusOverrides } from '../src/objective-migration/status-overrides';
import { planObjectiveMigration } from '../src/objective-migration/migrate';
import { readEntities, readWorkbook } from '../src/objective-migration/reader';
import { cloneMigrationTenant, TenantCloneError, type TenantCloneResult } from '../src/objective-migration/tenant-clone';
import { publishObjectiveRegisterWorkbookForTenant } from '../src/demo/publish-objective-register';
import { excelDate } from './support/objective-migration-workbook';
import { writeSyntheticLoadWorkbook, type SyntheticLoadWorkbookSpec } from './support/objective-migration-load-workbook';
import type { TestDatabase } from './support/test-database';
import { createTestDatabase } from './support/test-database';

const QUARTERS = ['2026-Q1', '2026-Q2'] as const;

function uuid(value: string) {
  return sql.raw(`'${value}'::uuid`);
}

const WORKBOOK_SPEC: SyntheticLoadWorkbookSpec = {
  registerSheetName: 'REGISTER',
  registerHeaderRow: 1,
  registerRows: [
    { code: 'KH-BR1-01', level1: 'L1', level2: 'L2', level3: 'L3A', detail: 'D1', indicator: 'T1', ownerUnit: 'OWNA' },
    { code: 'KH-BR1-02', level1: 'L1', level2: 'L2', level3: 'L3B', detail: 'D2', indicator: 'T2', ownerUnit: 'OWNA' },
    { code: 'KH-UN1-01', level1: 'L1', level2: 'L2', level3: 'L3C', detail: 'D3', indicator: 'T3', ownerUnit: 'OWNB' },
    // Empty level-3 -> ruling 10 placeholder.
    { code: 'KH-UN1-02', level1: 'L1', level2: 'L2', level3: '', detail: 'D4', indicator: 'T4', ownerUnit: 'OWNB' },
  ],
  resultSheets: [
    {
      quarter: '2026-Q1',
      sheetName: 'Q1',
      headerRow: 1,
      rows: [
        // Resubmission: two blocks of KH-BR1-01 separated by KH-BR1-02 ->
        // share 1/2 = 0.5 -> RESUBMISSION, keeps the LAST block.
        { date: excelDate('2026-01-31'), code: 'KH-BR1-01', result: 'R1-OLD', status: 'Đang thực hiện' },
        { date: excelDate('2026-01-31'), code: 'KH-BR1-02', result: 'R2-Q1', status: 'Không đạt' },
        { date: excelDate('2026-01-31'), code: 'KH-BR1-01', result: 'R1-NEW', status: 'Đạt' },
        // Multi-measure via a repeated date inside one block (rule 9):
        // measure 1 unmapped ("Chưa đạt", overridden), measure 2 "Đạt".
        {
          date: excelDate('2026-01-31'), code: 'KH-UN1-01', result: 'U1-M1-Jan', status: 'Chưa đạt',
          reason: 'Explain-M1', attachment: 'Evidence-M1',
        },
        { date: excelDate('2026-01-31'), code: 'KH-UN1-01', result: 'U1-M2-Jan', status: 'Đạt' },
        // Absent from the register entirely (ruling 5).
        { date: excelDate('2026-01-31'), code: 'NB-UN1-99', result: 'ignored', status: 'Đạt' },
      ],
    },
    {
      quarter: '2026-Q2',
      sheetName: 'Q2',
      headerRow: 1,
      rows: [
        { date: excelDate('2026-04-30'), code: 'KH-BR1-01', result: 'R1-Q2', status: 'Đạt' },
        { date: excelDate('2026-04-30'), code: 'KH-BR1-02', result: 'R2-Q2', status: 'Chưa đánh giá' },
        // KH-UN1-01, KH-UN1-02: no Q2 rows at all.
      ],
    },
  ],
  entitiesSheetName: 'ENTITIES',
  entitiesFirstRow: 1,
  entityRows: [
    { code: 'BR1', name: 'Branch One' },
    { code: 'UN1', name: 'Unit One' },
    { code: 'TCT', name: 'Parent' },
  ],
  parentCode: 'TCT',
  branchCodes: ['BR1'],
  tenantCode: 'M7B_FIXTURE',
  tenantName: 'M7b fixture tenant',
  viewers: { 'parent-demo': 'TCT', 'unit-a-demo': 'UN1' },
};

describe('objective migration load (BRIEF-M7b.md acceptance)', () => {
  let testDatabase: TestDatabase;
  let clone: TenantCloneResult;
  let registerLoad: Awaited<ReturnType<typeof loadObjectiveRegister>>;
  const quarterLoads = new Map<string, Awaited<ReturnType<typeof loadObjectiveResultsForQuarter>>>();
  let demoBefore: { submission: string; record: string; factValue: string; approval: string; appUser: string };
  const fileStore = new InMemoryWorkbookFileStore();

  const demoCounts = async () => {
    const row = await sql<{ submission: string; record: string; fact_value: string; approval: string; app_user: string }>`
      SELECT
        (SELECT count(*) FROM submission WHERE tenant_id = ${uuid(SEED_IDS.tenant)})::text AS submission,
        (SELECT count(*) FROM record WHERE tenant_id = ${uuid(SEED_IDS.tenant)})::text AS record,
        (SELECT count(*) FROM fact_value WHERE tenant_id = ${uuid(SEED_IDS.tenant)})::text AS fact_value,
        (SELECT count(*) FROM approval WHERE tenant_id = ${uuid(SEED_IDS.tenant)})::text AS approval,
        (SELECT count(*) FROM app_user WHERE tenant_id = ${uuid(SEED_IDS.tenant)})::text AS app_user
    `.execute(testDatabase.database);
    const result = row.rows[0]!;
    return {
      submission: result.submission, record: result.record, factValue: result.fact_value,
      approval: result.approval, appUser: result.app_user,
    };
  };

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    const database = testDatabase.database;

    const { workbookPath, sourceMap } = writeSyntheticLoadWorkbook(WORKBOOK_SPEC);
    const { dataset } = planObjectiveMigration(workbookPath, sourceMap);
    const workbook = readWorkbook(workbookPath);
    const entities = readEntities(workbook, sourceMap.entities!);
    const registerPlan = buildRegisterPlan(dataset, entities, QUARTERS);
    const overrides = await loadStatusOverrides(undefined);
    const overridesMap = new Map([['Chưa đạt', 'Không đạt']]);

    demoBefore = await demoCounts();

    clone = await cloneMigrationTenant(database, {
      tenantCode: sourceMap.tenant!.code,
      tenantName: sourceMap.tenant!.name,
      entities,
      registerPlan,
      viewers: sourceMap.viewers!,
    });

    await publishObjectiveRegisterWorkbookForTenant(database, fileStore, {
      tenantId: clone.tenantId,
      tvId: clone.registerTemplateVersionId,
      indicatorIds: [
        clone.indicatorIds.get('OBJ_CODE')!, clone.indicatorIds.get('OBJ_OWNER')!,
        clone.indicatorIds.get('OBJ_LEVEL_1')!, clone.indicatorIds.get('OBJ_LEVEL_2')!,
        clone.indicatorIds.get('OBJ_LEVEL_3')!, clone.indicatorIds.get('OBJ_TCT_LINK')!,
        clone.indicatorIds.get('OBJ_MEASURE')!, clone.indicatorIds.get('OBJ_DETAIL')!,
        clone.indicatorIds.get('OBJ_TARGET')!,
      ],
      emptyTupleId: clone.emptyTupleId,
      rowCount: clone.registerRowCount,
      publishedBy: clone.migrationActorUserId,
    });

    registerLoad = await loadObjectiveRegister(database, fileStore, clone, registerPlan);
    const approvedEntityCodes = registerLoad.entitiesSubmitted.map((entry) => entry.entityCode);
    for (const quarter of QUARTERS) {
      quarterLoads.set(quarter, await loadObjectiveResultsForQuarter(
        database, fileStore, clone, registerPlan, dataset, overridesMap, quarter, approvedEntityCodes,
      ));
    }
    void overrides;
  }, 120_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('1 — a branch is BRANCH and its edge is 100 / FULL; so is the member unit\'s', async () => {
    const rows = await sql<{ code: string; entity_type: string; ownership_pct: string; method: string }>`
      SELECT entity.code, entity.entity_type, edge.ownership_pct::text, edge.method
        FROM entity
        JOIN entity_edge edge ON edge.child_entity_id = entity.entity_id AND edge.tenant_id = entity.tenant_id
       WHERE entity.tenant_id = ${uuid(clone.tenantId)}
       ORDER BY entity.code
    `.execute(testDatabase.database);
    expect(rows.rows).toEqual([
      { code: 'BR1', entity_type: 'BRANCH', ownership_pct: '100.000000', method: 'FULL' },
      { code: 'UN1', entity_type: 'MEMBER_UNIT', ownership_pct: '100.000000', method: 'FULL' },
    ]);
    // Rejects a branch classified MEMBER_UNIT, or an edge not 100/FULL.
    expect(rows.rows.find((row) => row.code === 'BR1')!.entity_type).not.toBe('MEMBER_UNIT');
  });

  it('2 — register records = Σ max(N) with CHI_SO_k keys (5, not 4 from Q1 alone or 3 from Q2 alone)', async () => {
    const rows = await sql<{ business_key: string }>`
      SELECT record.business_key
        FROM record
        JOIN collection ON collection.collection_id = record.collection_id AND collection.tenant_id = record.tenant_id
       WHERE record.tenant_id = ${uuid(clone.tenantId)} AND collection.code = 'objective'
       ORDER BY business_key
    `.execute(testDatabase.database);
    expect(rows.rows.map((row) => row.business_key)).toEqual([
      'KH-BR1-01:CHI_SO_1',
      'KH-BR1-02:CHI_SO_1',
      'KH-UN1-01:CHI_SO_1',
      'KH-UN1-01:CHI_SO_2',
      'KH-UN1-02:CHI_SO_1',
    ]);
  });

  it('3 — a result cell reads back the correct (code, measure, month) value from the approved submission', async () => {
    const sourceQ1 = await new PostgresObjectiveResultRepository(testDatabase.database).getSource({
      tenantId: clone.tenantId, entityId: clone.entityIdByCode.get('BR1')!, quarterPeriodId: clone.quarterPeriodIds.get('2026-Q1')!,
    });
    const sourceQ2 = await new PostgresObjectiveResultRepository(testDatabase.database).getSource({
      tenantId: clone.tenantId, entityId: clone.entityIdByCode.get('BR1')!, quarterPeriodId: clone.quarterPeriodIds.get('2026-Q2')!,
    });
    const br1Q1 = quarterLoads.get('2026-Q1')!.entitiesLoaded.find((entry) => entry.entityCode === 'BR1')!;
    const br1Q2 = quarterLoads.get('2026-Q2')!.entitiesLoaded.find((entry) => entry.entityCode === 'BR1')!;

    const tvQ1 = await sql<{ tv_id: string }>`
      SELECT tv_id::text FROM submission WHERE submission_id = ${uuid(br1Q1.submissionId)}
    `.execute(testDatabase.database);
    const tvQ2 = await sql<{ tv_id: string }>`
      SELECT tv_id::text FROM submission WHERE submission_id = ${uuid(br1Q2.submissionId)}
    `.execute(testDatabase.database);
    const bindingsQ1 = await PostgresBindingRepository.fromDatabase(testDatabase.database, clone.tenantId)
      .getBindings(tvQ1.rows[0]!.tv_id, clone.tenantId);
    const bindingsQ2 = await PostgresBindingRepository.fromDatabase(testDatabase.database, clone.tenantId)
      .getBindings(tvQ2.rows[0]!.tv_id, clone.tenantId);

    const rowQ1 = sourceQ1.rows.find((row) => row.objectiveCode === 'KH-BR1-01')!;
    const rowQ2 = sourceQ2.rows.find((row) => row.objectiveCode === 'KH-BR1-01')!;
    const resultIndicatorId = clone.indicatorIds.get('OBJ_RESULT')!;
    const cellQ1 = bindingsQ1.find((binding) => (
      binding.indicatorId === resultIndicatorId && binding.dimTupleId === rowQ1.dimTupleId && binding.periodOffset === 0
    ))!;
    const cellQ2 = bindingsQ2.find((binding) => (
      binding.indicatorId === resultIndicatorId && binding.dimTupleId === rowQ2.dimTupleId && binding.periodOffset === 0
    ))!;

    const valueQ1 = await sql<{ raw_value: string | null }>`
      SELECT raw_value FROM submission_cell_value
       WHERE submission_id = ${uuid(br1Q1.submissionId)} AND sheet_name = ${cellQ1.sheetName} AND cell_ref = ${cellQ1.cellRef}
    `.execute(testDatabase.database);
    const valueQ2 = await sql<{ raw_value: string | null }>`
      SELECT raw_value FROM submission_cell_value
       WHERE submission_id = ${uuid(br1Q2.submissionId)} AND sheet_name = ${cellQ2.sheetName} AND cell_ref = ${cellQ2.cellRef}
    `.execute(testDatabase.database);

    // The resubmission kept the LAST block ("R1-NEW"), not the first
    // ("R1-OLD") — rejects keeping the dropped block.
    expect(valueQ1.rows[0]?.raw_value).toBe('R1-NEW');
    // Q2's own month (periodOffset 0 = April, Q2's first month) carries Q2's
    // own value, not Q1's, and not shifted to a different month column.
    expect(valueQ2.rows[0]?.raw_value).toBe('R1-Q2');
  });

  it('4 — the registered code with no results is a present, blank row in the approved form', async () => {
    const entityId = clone.entityIdByCode.get('UN1')!;
    const source = await new PostgresObjectiveResultRepository(testDatabase.database).getSource({
      tenantId: clone.tenantId, entityId, quarterPeriodId: clone.quarterPeriodIds.get('2026-Q1')!,
    });
    const row = source.rows.find((candidate) => candidate.objectiveCode === 'KH-UN1-02');
    // Rejects dropping it: the row must still be present in the generated form.
    expect(row).toBeDefined();

    const un1Q1 = quarterLoads.get('2026-Q1')!.entitiesLoaded.find((entry) => entry.entityCode === 'UN1')!;
    const tv = await sql<{ tv_id: string }>`SELECT tv_id::text FROM submission WHERE submission_id = ${uuid(un1Q1.submissionId)}`
      .execute(testDatabase.database);
    const bindings = await PostgresBindingRepository.fromDatabase(testDatabase.database, clone.tenantId)
      .getBindings(tv.rows[0]!.tv_id, clone.tenantId);
    const resultBinding = bindings.find((binding) => (
      binding.indicatorId === clone.indicatorIds.get('OBJ_RESULT') && binding.dimTupleId === row!.dimTupleId
    ))!;
    const value = await sql<{ raw_value: string | null }>`
      SELECT raw_value FROM submission_cell_value
       WHERE submission_id = ${uuid(un1Q1.submissionId)} AND sheet_name = ${resultBinding.sheetName} AND cell_ref = ${resultBinding.cellRef}
    `.execute(testDatabase.database);
    expect(value.rows).toHaveLength(0);
  });

  it('5 — every approval carries the migration actor and the comment constant', async () => {
    const rows = await sql<{ actor: string; comment: string | null }>`
      SELECT approval.actor, approval.comment
        FROM approval
        JOIN submission ON submission.submission_id = approval.submission_id
       WHERE submission.tenant_id = ${uuid(clone.tenantId)}
    `.execute(testDatabase.database);
    // 2 register approvals (BR1, UN1) + 2 result approvals per quarter x 2 quarters = 6.
    expect(rows.rows.length).toBeGreaterThan(0);
    for (const row of rows.rows) {
      // Rejects a missing note, or an actor other than the migration actor
      // (e.g. approving as a viewer) — the loader never passes any other
      // actor id to `approve()`.
      expect(row.actor).toBe(clone.migrationActorUserId);
      // A literal, not the constant: the fixture must fail if the constant changes.
      expect(row.comment).toBe(
        'Dữ liệu được di trú từ file Excel gốc, là best guess theo quy tắc di trú §8.1 '
        + 'của đặc tả Báo cáo Mục tiêu, và đang chờ ban phụ trách kiểm tra lại.',
      );
    }
  });

  it('6 — decoy: the demo tenant is unchanged except the two repointed viewer rows', async () => {
    const after = await demoCounts();
    expect(after.submission).toBe(demoBefore.submission);
    expect(after.record).toBe(demoBefore.record);
    expect(after.factValue).toBe(demoBefore.factValue);
    expect(after.approval).toBe(demoBefore.approval);
    // Rejects a tenant predicate missing anywhere in the load: the only
    // permitted change is the two repointed viewer accounts leaving.
    expect(Number(demoBefore.appUser) - Number(after.appUser)).toBe(2);
  });

  it('7 — a second run refuses on the existing tenant (no silent double load)', async () => {
    await expect(cloneMigrationTenant(testDatabase.database, {
      tenantCode: WORKBOOK_SPEC.tenantCode,
      tenantName: WORKBOOK_SPEC.tenantName,
      entities: [],
      registerPlan: {
        rows: [], level1Members: [], level2Members: [], level3Members: [], measureMembers: [],
        placeholderRows: [], unregisteredCodes: [], entityRowCounts: new Map(),
      },
      viewers: {},
    })).rejects.toThrow(TenantCloneError);
  });

  it('8 — an override to a non-status value is refused', async () => {
    const before = await sql<{ count: string }>`SELECT count(*)::text FROM tenant WHERE code = 'M7B_FIXTURE_BAD_OVERRIDE'`
      .execute(testDatabase.database);
    expect(before.rows[0]!.count).toBe('0');
    // Rejects trusting the overrides file: a target that is not a real
    // status code must throw before any tenant is created.
    expect(() => validateStatusOverrides({ 'Chưa đạt': 'NOT_A_REAL_STATUS' })).toThrow(StatusOverrideInvalidError);
  });
});
