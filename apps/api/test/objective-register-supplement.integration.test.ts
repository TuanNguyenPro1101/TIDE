import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createCalcEngine } from '@tide/calc-engine';
import { SEED_IDS } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { PostgresIssuanceRepository } from '../src/data/issuance.repository';
import { PostgresObjectiveResultRepository } from '../src/data/objective-result.repository';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { PostgresTemplateAuthoringRepository } from '../src/data/template-authoring.repository';
import { publishObjectiveRegisterWorkbook } from '../src/demo/publish-objective-register';
import { RequestContextProvider } from '../src/http/request-context';
import { IssuanceApplicationService } from '../src/issuance/application.service';
import { IssuanceError } from '../src/issuance/issuance.errors';
import { ObjectiveResultApplicationService } from '../src/objective-results/application.service';
import { SubmissionCommitService } from '../src/submission/commit.service';
import { TemplateAuthoringApplicationService } from '../src/template-publish/authoring.service';
import { TemplatePublishApplicationService } from '../src/template-publish/application.service';
import type { TestDatabase } from './support/test-database';
import { createTestDatabase } from './support/test-database';

type RegisterRow = {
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

const REGISTER_ROWS: readonly RegisterRow[] = [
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
];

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

const UNIT_AUTHORIZATION = { roleCode: 'UNIT_APPROVER' } as const;
const UNIT_A_PREPARER = { userId: 'sr1-unit-a-preparer', entityId: SEED_IDS.unitA } as const;
const UNIT_A_APPROVER = { userId: 'sr1-unit-a-approver', entityId: SEED_IDS.unitA } as const;
const UNIT_B_PREPARER = { userId: 'sr1-unit-b-preparer', entityId: SEED_IDS.unitB } as const;
const UNIT_B_APPROVER = { userId: 'sr1-unit-b-approver', entityId: SEED_IDS.unitB } as const;

function parentContext(): RequestContextProvider {
  return new RequestContextProvider({
    tideContext: {
      tenantId: SEED_IDS.tenant,
      actor: { userId: 'sr1-parent-approver', entityId: SEED_IDS.parent },
      roleCode: 'PARENT_APPROVER',
    },
  });
}

function patchRow(row: RegisterRow) {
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
    valueType: 'TEXT' as const,
    reason: null,
  }));
}

function clearRegisterRow(rowNumber: number) {
  return Object.values(COLUMNS).map((column) => ({
    sheetName: 'REGISTER',
    cellRef: `${column}${rowNumber}`,
    rawValue: '',
    valueType: 'TEXT' as const,
    reason: null,
  }));
}

async function recordKeys(testDatabase: TestDatabase, entityId: string): Promise<string[]> {
  const result = await testDatabase.database.selectFrom('record')
    .select('business_key')
    .where('tenant_id', '=', SEED_IDS.tenant)
    .where('collection_id', '=', SEED_IDS.collections.objective)
    .where('entity_id', '=', entityId)
    .where('period_id', '=', SEED_IDS.year)
    .orderBy('business_key')
    .execute();
  const keys: string[] = [];
  for (const row of result) {
    if (row.business_key === null) throw new Error('Objective register record has no business key.');
    keys.push(row.business_key);
  }
  return keys;
}

async function submissionState(testDatabase: TestDatabase, submissionId: string): Promise<string> {
  const result = await testDatabase.database.selectFrom('submission')
    .select('state')
    .where('tenant_id', '=', SEED_IDS.tenant)
    .where('submission_id', '=', submissionId)
    .executeTakeFirstOrThrow();
  return result.state;
}

function unitSubmissionId(
  issued: Awaited<ReturnType<IssuanceApplicationService['issue']>>,
  entityId: string,
): string {
  const submission = issued.issued.find((row) => row.kind === 'UNIT' && row.entityId === entityId);
  if (!submission) throw new Error(`No issued UNIT submission for entity ${entityId}.`);
  return submission.submissionId;
}

describe('D71: supplement an objective register through the product path', () => {
  let testDatabase: TestDatabase;
  let fileStore: InMemoryWorkbookFileStore;
  let issuer: IssuanceApplicationService;
  let publisher: TemplatePublishApplicationService;
  let authoring: TemplateAuthoringApplicationService;
  let resultGenerator: ObjectiveResultApplicationService;
  let submissionRepository: PostgresSubmissionRepository;
  let commitService: SubmissionCommitService;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    fileStore = new InMemoryWorkbookFileStore();
    await publishObjectiveRegisterWorkbook(testDatabase.database, fileStore, 'sr1-register-publisher');
    const context = parentContext();
    issuer = new IssuanceApplicationService(context, new PostgresIssuanceRepository(testDatabase.database));
    publisher = new TemplatePublishApplicationService(
      context,
      { forTenant: (tenantId) => PostgresBindingRepository.fromDatabase(testDatabase.database, tenantId) },
      fileStore,
    );
    authoring = new TemplateAuthoringApplicationService(
      context,
      new PostgresTemplateAuthoringRepository(testDatabase.database),
      fileStore,
    );
    resultGenerator = new ObjectiveResultApplicationService(
      context,
      { forTenant: (tenantId) => PostgresBindingRepository.fromDatabase(testDatabase.database, tenantId) },
      fileStore,
      new PostgresObjectiveResultRepository(testDatabase.database),
    );
    submissionRepository = new PostgresSubmissionRepository(testDatabase.database, SEED_IDS.tenant);
    commitService = new SubmissionCommitService(submissionRepository, fileStore, createCalcEngine);
    await testDatabase.database.insertInto('dimension_member').values([
      {
        member_id: '00000000-0000-4000-8000-00000000b101',
        dimension_id: SEED_IDS.dimensions.objectiveLevel1,
        tenant_id: SEED_IDS.tenant,
        code: 'SHARED',
        name: 'Shared level 1',
        valid_from: '2026-01-01',
      },
      {
        member_id: '00000000-0000-4000-8000-00000000b102',
        dimension_id: SEED_IDS.dimensions.objectiveLevel2,
        tenant_id: SEED_IDS.tenant,
        code: 'SHARED',
        name: 'Shared level 2',
        valid_from: '2026-01-01',
      },
    ]).execute();
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('appends a single-unit supplement while preserving the earlier Q2 result version', async () => {
    // Step 1: publish v1, issue every unit, and approve A/B for unit A and C for unit B.
    const issuedV1 = await issuer.issue({
      tvId: SEED_IDS.objectiveRegisterTemplateVersion,
      periodId: SEED_IDS.year,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
    });
    const unitASubmissionV1 = unitSubmissionId(issuedV1, SEED_IDS.unitA);
    const unitBSubmissionV1 = unitSubmissionId(issuedV1, SEED_IDS.unitB);
    await submissionRepository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: unitASubmissionV1,
      actor: UNIT_A_PREPARER,
      cells: [...patchRow(REGISTER_ROWS[0]!), ...patchRow(REGISTER_ROWS[1]!)],
    }));
    await commitService.submit(unitASubmissionV1, UNIT_A_PREPARER);
    await commitService.transition(unitASubmissionV1, UNIT_A_APPROVER, 'UNDER_REVIEW', UNIT_AUTHORIZATION);
    await commitService.approve(unitASubmissionV1, UNIT_A_APPROVER, UNIT_AUTHORIZATION);
    await submissionRepository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: unitBSubmissionV1,
      actor: UNIT_B_PREPARER,
      cells: patchRow(REGISTER_ROWS[2]!),
    }));
    await commitService.submit(unitBSubmissionV1, UNIT_B_PREPARER);
    await commitService.transition(unitBSubmissionV1, UNIT_B_APPROVER, 'UNDER_REVIEW', UNIT_AUTHORIZATION);
    await commitService.approve(unitBSubmissionV1, UNIT_B_APPROVER, UNIT_AUTHORIZATION);
    const unitBKeysBefore = await recordKeys(testDatabase, SEED_IDS.unitB);
    expect(await recordKeys(testDatabase, SEED_IDS.unitA)).toEqual([
      'L1-UNIT-01:MEASURE_ALPHA',
      'L1-UNIT-02:MEASURE_BETA',
    ]);

    // D3: a generated result must copy the register's 72h route. A default
    // inserted by createTemplate would conflict with this source route at publish.
    await sql`
      UPDATE workflow_route
         SET sla_hours = 72
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND tv_id = ${SEED_IDS.objectiveRegisterTemplateVersion}::uuid
         AND step_no = 1
    `.execute(testDatabase.database);
    const registerRoute = await sql<{
      readonly step_no: number;
      readonly role_code: string;
      readonly sla_hours: number;
      readonly is_final: boolean;
    }>`
      SELECT step_no, role_code, sla_hours, is_final
        FROM workflow_route
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND tv_id = ${SEED_IDS.objectiveRegisterTemplateVersion}::uuid
       ORDER BY step_no
    `.execute(testDatabase.database);
    expect(registerRoute.rows).toEqual([
      { step_no: 1, role_code: 'UNIT_APPROVER', sla_hours: 72, is_final: true },
    ]);

    // Step 2: generate Q2 before the supplement and retain its exact stored artifacts.
    const resultTemplate = await authoring.createTemplate({
      code: 'SR1_RESULT_TEMPLATE',
      name: 'SR1 result template',
    });
    const q2Result = await resultGenerator.generateAndPublish(resultTemplate.tvId, {
      entityId: SEED_IDS.unitA,
      quarterPeriodId: SEED_IDS.quarters[1]!,
    });
    expect(q2Result).toMatchObject({ objectiveCount: 2, status: 'PUBLISHED' });
    const generatedRoute = await sql<{
      readonly step_no: number;
      readonly role_code: string;
      readonly sla_hours: number;
      readonly is_final: boolean;
    }>`
      SELECT step_no, role_code, sla_hours, is_final
        FROM workflow_route
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND tv_id = ${q2Result.tvId}::uuid
       ORDER BY step_no
    `.execute(testDatabase.database);
    expect(generatedRoute.rows).toEqual([
      { step_no: 1, role_code: 'UNIT_APPROVER', sla_hours: 72, is_final: true },
    ]);
    const q2VersionBefore = await testDatabase.database.selectFrom('template_version')
      .selectAll()
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('tv_id', '=', q2Result.tvId)
      .executeTakeFirstOrThrow();
    const q2BindingsBefore = await testDatabase.database.selectFrom('cell_binding')
      .selectAll()
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('tv_id', '=', q2Result.tvId)
      .orderBy('binding_id')
      .execute();
    const q2AuthoredBefore = await fileStore.readJson(q2VersionBefore.authored_document_file_id!);
    const q2WorkbookBefore = await fileStore.readJson(q2VersionBefore.workbook_file_id!);
    const q2BindingCount = q2Result.bindingCount;
    expect(q2BindingCount).toBe(18);

    // Step 3: publish register v2 through the same catalogue application service.
    const registerV2 = await publisher.createVersion(SEED_IDS.objectiveRegisterTemplate, {
      sourceVersionId: SEED_IDS.objectiveRegisterTemplateVersion,
    });
    const publishedRegisterV2 = await publisher.publish(registerV2.tvId, registerV2.document);
    expect(publishedRegisterV2).toMatchObject({ status: 'PUBLISHED', bindingCount: 900 });
    await expect(testDatabase.database.selectFrom('template_version')
      .select('status')
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('tv_id', '=', SEED_IDS.objectiveRegisterTemplateVersion)
      .executeTakeFirstOrThrow()).resolves.toMatchObject({ status: 'RETIRED' });

    // Step 4: issue v2 only to unit A through the application service.
    let issuedV2: Awaited<ReturnType<IssuanceApplicationService['issue']>>;
    try {
      issuedV2 = await issuer.issue({
        tvId: registerV2.tvId,
        periodId: SEED_IDS.year,
        scenarioId: SEED_IDS.scenarioPlan,
        hvId: SEED_IDS.hierarchy,
        entityId: SEED_IDS.unitA,
      });
    } catch (error) {
      if (error instanceof IssuanceError) {
        throw new Error(`D71 step 4 expected one unit-A row; got ${error.code}`);
      }
      throw error;
    }
    expect(issuedV2.issued).toHaveLength(1);
    expect(issuedV2.issued[0]).toMatchObject({ kind: 'UNIT', entityId: SEED_IDS.unitA, state: 'DRAFT' });
    const unitASubmissionV2 = unitSubmissionId(issuedV2, SEED_IDS.unitA);

    // Step 5: A and C conflict. Approval must roll back both state and projection.
    const repeatedA = { ...REGISTER_ROWS[0]!, row: 51 };
    await submissionRepository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: unitASubmissionV2,
      actor: UNIT_A_PREPARER,
      cells: [...patchRow(REGISTER_ROWS[2]!), ...patchRow(repeatedA)],
    }));
    await commitService.submit(unitASubmissionV2, UNIT_A_PREPARER);
    await commitService.transition(unitASubmissionV2, UNIT_A_APPROVER, 'UNDER_REVIEW', UNIT_AUTHORIZATION);
    const stateBeforeConflict = await submissionState(testDatabase, unitASubmissionV2);
    const keysBeforeConflict = await recordKeys(testDatabase, SEED_IDS.unitA);
    await expect(commitService.approve(unitASubmissionV2, UNIT_A_APPROVER, UNIT_AUTHORIZATION))
      .rejects.toMatchObject({
        code: 'OBJECTIVE_REGISTER_KEY_CONFLICT',
        params: { conflicts: ['L1-UNIT-01:MEASURE_ALPHA'] },
      });
    expect(await submissionState(testDatabase, unitASubmissionV2)).toBe(stateBeforeConflict);
    expect(await recordKeys(testDatabase, SEED_IDS.unitA)).toEqual(keysBeforeConflict);

    // Step 6: return with a comment, remove the repeated row, resubmit and approve.
    await commitService.transition(
      unitASubmissionV2,
      UNIT_A_APPROVER,
      'RETURNED',
      UNIT_AUTHORIZATION,
      'Remove the repeated objective key before resubmitting.',
    );
    await submissionRepository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: unitASubmissionV2,
      actor: UNIT_A_PREPARER,
      cells: clearRegisterRow(repeatedA.row),
    }));
    await commitService.submit(unitASubmissionV2, UNIT_A_PREPARER);
    await commitService.transition(unitASubmissionV2, UNIT_A_APPROVER, 'UNDER_REVIEW', UNIT_AUTHORIZATION);
    await commitService.approve(unitASubmissionV2, UNIT_A_APPROVER, UNIT_AUTHORIZATION);

    // Step 7: the committed literal set proves v2 appended; B is unchanged.
    expect(await recordKeys(testDatabase, SEED_IDS.unitA)).toEqual([
      'L1-UNIT-01:MEASURE_ALPHA',
      'L1-UNIT-02:MEASURE_BETA',
      'L1-UNIT-03:MEASURE_GAMMA',
    ]);
    expect(unitBKeysBefore).toEqual(['L1-UNIT-03:MEASURE_GAMMA']);
    expect(await recordKeys(testDatabase, SEED_IDS.unitB)).toEqual(unitBKeysBefore);

    // Step 8: v2 approval did not rewrite the Q2 template version or either file.
    const q2VersionAfter = await testDatabase.database.selectFrom('template_version')
      .selectAll()
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('tv_id', '=', q2Result.tvId)
      .executeTakeFirstOrThrow();
    const q2BindingsAfter = await testDatabase.database.selectFrom('cell_binding')
      .selectAll()
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('tv_id', '=', q2Result.tvId)
      .orderBy('binding_id')
      .execute();
    expect(q2VersionAfter).toEqual(q2VersionBefore);
    expect(q2BindingsAfter).toEqual(q2BindingsBefore);
    expect(await fileStore.readJson(q2VersionAfter.authored_document_file_id!)).toEqual(q2AuthoredBefore);
    expect(await fileStore.readJson(q2VersionAfter.workbook_file_id!)).toEqual(q2WorkbookBefore);

    const q3Draft = await publisher.createVersion(resultTemplate.templateId, {
      sourceVersionId: q2Result.tvId,
    });
    const q3Result = await resultGenerator.generateAndPublish(q3Draft.tvId, {
      entityId: SEED_IDS.unitA,
      quarterPeriodId: SEED_IDS.quarters[2]!,
    });
    expect(q3Result.objectiveCount).toBe(3);
  }, 120_000);
});
