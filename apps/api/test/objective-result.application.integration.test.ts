import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import * as XLSX from 'xlsx';
import { createCalcEngine } from '@tide/calc-engine';
import { SEED_IDS, tupleSignature } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { PostgresIssuanceRepository } from '../src/data/issuance.repository';
import { PostgresObjectiveResultRepository } from '../src/data/objective-result.repository';
import { PostgresSubmissionRepository, PostgresSubmissionRepositoryFactory } from '../src/data/submission.repository';
import { XlsxExportGenerator } from '../src/export/generator';
import { RequestContextProvider } from '../src/http/request-context';
import { IssuanceApplicationService } from '../src/issuance/application.service';
import { ObjectiveResultApplicationService } from '../src/objective-results/application.service';
import { SubmissionCommitService } from '../src/submission/commit.service';
import type { BindingRepository } from '../src/binding/types';
import type { TestDatabase } from './support/test-database';
import { createTestDatabase } from './support/test-database';

const TEMPLATE_ID = '00000000-0000-4000-8000-00000000f301';
const VERSION_ID = '00000000-0000-4000-8000-00000000f302';
const CONCURRENT_TEMPLATE_ID = '00000000-0000-4000-8000-00000000f303';
const CONCURRENT_VERSION_ID = '00000000-0000-4000-8000-00000000f304';
const SCOPED_TEMPLATE_ID = '00000000-0000-4000-8000-00000000f308';
const SCOPED_VERSION_ID = '00000000-0000-4000-8000-00000000f309';
const INVALID_TEMPLATE_ID = '00000000-0000-4000-8000-00000000f305';
const INVALID_VERSION_ID = '00000000-0000-4000-8000-00000000f306';
const CONFLICT_ROUTE_ID = '00000000-0000-4000-8000-00000000f307';
const EXPORT_TEMPLATE_ID = '00000000-0000-4000-8000-00000000f30a';
const EXPORT_VERSION_ID = '00000000-0000-4000-8000-00000000f30b';
const APPROVED_SUBMISSION_ID = '00000000-0000-4000-8000-00000000f311';
const SNAPSHOT_ID = '00000000-0000-4000-8000-00000000f312';
const RECORD_IDS = [
  '00000000-0000-4000-8000-00000000f321',
  '00000000-0000-4000-8000-00000000f322',
] as const;
const TUPLE_IDS = [
  '00000000-0000-4000-8000-00000000f331',
  '00000000-0000-4000-8000-00000000f332',
] as const;
const OBJECTIVE_MEMBER_ID = '00000000-0000-4000-8000-00000000f341';
const FOREIGN_TENANT_ID = '00000000-0000-4000-8000-00000000f351';
const FOREIGN_TEMPLATE_ID = '00000000-0000-4000-8000-00000000f352';
const FOREIGN_VERSION_ID = '00000000-0000-4000-8000-00000000f353';
const FOREIGN_ENTITY_ID = '00000000-0000-4000-8000-00000000f354';
const FOREIGN_PERIOD_ID = '00000000-0000-4000-8000-00000000f355';
const ENTITY_ID = SEED_IDS.unitA;
const QUARTER_ID = SEED_IDS.quarters[0];

class RecordingWorkbookFileStore extends InMemoryWorkbookFileStore {
  readonly writtenFileIds: string[] = [];

  override async writeJson(workbook: unknown, preferredFileId?: string): Promise<string> {
    const fileId = await super.writeJson(workbook, preferredFileId);
    this.writtenFileIds.push(fileId);
    return fileId;
  }
}

function uuid(value: string) {
  return sql.raw(`'${value}'::uuid`);
}

async function insertDraftTemplate(
  database: TestDatabase['database'],
  templateId: string,
  versionId: string,
  code: string,
): Promise<void> {
  await database.insertInto('template').values({
    template_id: templateId,
    tenant_id: SEED_IDS.tenant,
    code,
    name: `${code} name`,
  }).execute();
  await database.insertInto('template_version').values({
    tv_id: versionId,
    template_id: templateId,
    tenant_id: SEED_IDS.tenant,
    version_no: 1,
    status: 'DRAFT',
    workbook_file_id: null,
    authored_document_file_id: null,
    published_at: null,
    published_by: null,
  }).execute();
}

async function insertApprovedRegister(database: TestDatabase['database']): Promise<void> {
  await sql`
    INSERT INTO submission (
      submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id,
      state, due_at, submitted_at, created_at, kind, version_no, is_current, snapshot_id
    ) VALUES (
      ${uuid(APPROVED_SUBMISSION_ID)}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.objectiveRegisterTemplateVersion)},
      ${uuid(ENTITY_ID)}, ${uuid(SEED_IDS.year)}, ${uuid(SEED_IDS.scenarioPlan)},
      'DRAFT', TIMESTAMPTZ '2026-12-31 08:00:00+00', NULL,
      TIMESTAMPTZ '2026-01-02 08:00:00+00', 'UNIT', 1, TRUE, NULL
    )
  `.execute(database);
  await sql`
    INSERT INTO derivation_snapshot (
      snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
      eval_context, fx_rate_scenario, calendar_version, created_at
    ) VALUES (
      ${uuid(SNAPSHOT_ID)}, ${uuid(SEED_IDS.tenant)}, ${uuid(APPROVED_SUBMISSION_ID)},
      ${uuid(SEED_IDS.objectiveRegisterTemplateVersion)}, TIMESTAMPTZ '2026-12-31 08:00:00+00',
      '{"today":"2026-12-31"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO',
      TIMESTAMPTZ '2026-12-31 08:00:00+00'
    )
  `.execute(database);
  await sql`
    UPDATE submission
       SET snapshot_id = ${uuid(SNAPSHOT_ID)}, state = 'APPROVED'
     WHERE submission_id = ${uuid(APPROVED_SUBMISSION_ID)}
       AND tenant_id = ${uuid(SEED_IDS.tenant)}
  `.execute(database);
  await sql`
    INSERT INTO approval (
      approval_id, submission_id, tenant_id, step_no, actor, decision,
      comment, signature_ref, at
    ) VALUES (
      gen_random_uuid(), ${uuid(APPROVED_SUBMISSION_ID)}, ${uuid(SEED_IDS.tenant)}, 1,
      'm5b-application-approver', 'APPROVED', 'approved source fixture', 'm5b-application-signature',
      TIMESTAMPTZ '2026-12-31 08:00:00+00'
    )
  `.execute(database);
}

async function insertTuple(
  database: TestDatabase['database'],
  tupleId: string,
  measureMemberId: string,
): Promise<void> {
  const signature = tupleSignature([
    { dimensionId: SEED_IDS.dimensions.objective, memberId: OBJECTIVE_MEMBER_ID },
    { dimensionId: SEED_IDS.dimensions.objectiveMeasure, memberId: measureMemberId },
  ]);
  await database.insertInto('dimension_member').values({
    member_id: OBJECTIVE_MEMBER_ID,
    dimension_id: SEED_IDS.dimensions.objective,
    tenant_id: SEED_IDS.tenant,
    code: 'OBJ-M5B',
    name: 'OBJ-M5B',
    parent_member_id: null,
    valid_from: '2026-01-01',
    valid_to: null,
  }).onConflict((conflict) => conflict.columns(['dimension_id', 'code']).doNothing()).execute();
  await database.insertInto('dim_tuple').values({
    tuple_id: tupleId,
    tenant_id: SEED_IDS.tenant,
    signature: signature.signature,
    arity: signature.arity,
  }).execute();
  await database.insertInto('dim_tuple_member').values([
    {
      tuple_id: tupleId,
      dimension_id: SEED_IDS.dimensions.objective,
      member_id: OBJECTIVE_MEMBER_ID,
      tenant_id: SEED_IDS.tenant,
    },
    {
      tuple_id: tupleId,
      dimension_id: SEED_IDS.dimensions.objectiveMeasure,
      member_id: measureMemberId,
      tenant_id: SEED_IDS.tenant,
    },
  ]).execute();
}

async function insertSourceRecord(
  database: TestDatabase['database'],
  input: { readonly recordId: string; readonly tupleId: string; readonly measureIndex: number; readonly detail: string; readonly target: string },
): Promise<void> {
  await database.insertInto('record').values({
    record_id: input.recordId,
    tenant_id: SEED_IDS.tenant,
    collection_id: SEED_IDS.collections.objective,
    entity_id: ENTITY_ID,
    period_id: SEED_IDS.year,
    dim_tuple_id: input.tupleId,
    ingest_batch_id: null,
    created_by: 'm5b-application-fixture',
    business_key: `OBJ-M5B:MEASURE-${input.measureIndex}`,
  }).execute();
  await database.insertInto('record_value').values([
    ['objectiveCode', 'OBJ-M5B', null],
    ['ownerDepartment', `OWNER-${input.measureIndex}`, null],
    ['level1', null, SEED_IDS.dimensionMembers.objectiveLevel1[0]],
    ['level2', null, SEED_IDS.dimensionMembers.objectiveLevel2[0]],
    ['level3', null, SEED_IDS.dimensionMembers.objectiveLevel3[0]],
    ['tctObjectiveLink', `TCT-${input.measureIndex}`, null],
    ['detail', input.detail, null],
    ['targetText', input.target, null],
  ].map(([fieldKey, valueText, valueMember]) => ({
    record_id: input.recordId,
    field_id: SEED_IDS.collectionFields[fieldKey as keyof typeof SEED_IDS.collectionFields],
    tenant_id: SEED_IDS.tenant,
    value_num: null,
    value_text: valueText,
    value_date: null,
    value_member: valueMember,
    currency_code: null,
  }))).execute();
}

function context(roleCode: 'PARENT_APPROVER' | 'UNIT_APPROVER' = 'PARENT_APPROVER'): RequestContextProvider {
  return new RequestContextProvider({
    tideContext: {
      tenantId: SEED_IDS.tenant,
      actor: { userId: 'm5b-application-user', entityId: ENTITY_ID },
      roleCode,
    },
  });
}

function applicationFor(
  database: TestDatabase['database'],
  fileStore: InMemoryWorkbookFileStore,
  roleCode: 'PARENT_APPROVER' | 'UNIT_APPROVER' = 'PARENT_APPROVER',
): ObjectiveResultApplicationService {
  return new ObjectiveResultApplicationService(
    context(roleCode),
    { forTenant: (tenantId) => PostgresBindingRepository.fromDatabase(database, tenantId) },
    fileStore,
    new PostgresObjectiveResultRepository(database),
  );
}

function issuanceApplicationFor(database: TestDatabase['database']): IssuanceApplicationService {
  return new IssuanceApplicationService(
    context(),
    new PostgresIssuanceRepository(database),
  );
}

function barrierApplicationFor(
  database: TestDatabase['database'],
  fileStore: RecordingWorkbookFileStore,
): { readonly application: ObjectiveResultApplicationService; readonly arrivals: () => number } {
  const delegate = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
  let arrivalCount = 0;
  let release!: () => void;
  const bothArrived = new Promise<void>((resolve) => { release = resolve; });
  const repository = Object.create(delegate) as BindingRepository;
  repository.withTransaction = async <T>(callback: (transaction: BindingRepository) => Promise<T>) => {
    arrivalCount += 1;
    if (arrivalCount === 2) release();
    await bothArrived;
    return delegate.withTransaction(callback);
  };
  return {
    application: new ObjectiveResultApplicationService(
      context(),
      { forTenant: () => repository },
      fileStore,
      new PostgresObjectiveResultRepository(database),
    ),
    arrivals: () => arrivalCount,
  };
}

describe('objective result generation and publishing', () => {
  let testDatabase: TestDatabase;
  let fileStore: RecordingWorkbookFileStore;
  let application: ObjectiveResultApplicationService;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    fileStore = new RecordingWorkbookFileStore();
    await insertDraftTemplate(testDatabase.database, TEMPLATE_ID, VERSION_ID, 'M5B_RESULT');
    await insertDraftTemplate(testDatabase.database, CONCURRENT_TEMPLATE_ID, CONCURRENT_VERSION_ID, 'M5B_CONCURRENT');
    await insertDraftTemplate(testDatabase.database, SCOPED_TEMPLATE_ID, SCOPED_VERSION_ID, 'M5B_SCOPED');
    await insertDraftTemplate(testDatabase.database, INVALID_TEMPLATE_ID, INVALID_VERSION_ID, 'M5B_INVALID');
    await insertDraftTemplate(testDatabase.database, EXPORT_TEMPLATE_ID, EXPORT_VERSION_ID, 'M5B_EXPORT');
    await insertApprovedRegister(testDatabase.database);
    await insertTuple(testDatabase.database, TUPLE_IDS[0], SEED_IDS.dimensionMembers.objectiveMeasure[0]);
    await insertTuple(testDatabase.database, TUPLE_IDS[1], SEED_IDS.dimensionMembers.objectiveMeasure[1]);
    await insertSourceRecord(testDatabase.database, {
      recordId: RECORD_IDS[0], tupleId: TUPLE_IDS[0], measureIndex: 1,
      detail: 'DETAIL-M5B-A', target: 'TARGET-M5B-A',
    });
    await insertSourceRecord(testDatabase.database, {
      recordId: RECORD_IDS[1], tupleId: TUPLE_IDS[1], measureIndex: 2,
      detail: 'DETAIL-M5B-B', target: 'TARGET-M5B-B',
    });
    application = applicationFor(testDatabase.database, fileStore);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('publishes the generated document through BindingService with 9N bindings', async () => {
    const result = await application.generateAndPublish(VERSION_ID, {
      entityId: ENTITY_ID,
      quarterPeriodId: QUARTER_ID,
    });
    expect(result).toMatchObject({
      tvId: VERSION_ID,
      status: 'PUBLISHED',
      entityId: ENTITY_ID,
      yearPeriodId: SEED_IDS.year,
      quarterPeriodId: QUARTER_ID,
      objectiveCount: 2,
      bindingCount: 18,
    });
    const repository = PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant);
    const version = await repository.getTemplateVersion(VERSION_ID);
    expect(version?.status).toBe('PUBLISHED');
    expect(version?.authoredDocumentFileId).toBeTruthy();
    const authored = await fileStore.readJson(version!.authoredDocumentFileId!);
    expect(authored).toMatchObject({
      sheets: [expect.objectContaining({
        name: 'OBJECTIVES',
        cells: expect.arrayContaining([
          expect.objectContaining({ value: 'DETAIL-M5B-A' }),
          expect.objectContaining({ value: 'MEASURE_ALPHA' }),
          expect.objectContaining({ value: 'DETAIL-M5B-B' }),
          expect.objectContaining({ value: 'MEASURE_BETA' }),
        ]),
      })],
      bands: expect.arrayContaining([
        expect.objectContaining({ anchorCellRef: 'J3', periodGrain: 'MONTH' }),
      ]),
    });
    await expect(repository.getBindings(VERSION_ID, SEED_IDS.tenant)).resolves.toHaveLength(18);

    const sourceRoutes = await sql<{
      readonly step_no: number;
      readonly role_code: string;
      readonly sla_hours: number;
      readonly is_final: boolean;
    }>`
      SELECT step_no, role_code, sla_hours, is_final
        FROM workflow_route
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND tv_id = ${uuid(SEED_IDS.objectiveRegisterTemplateVersion)}
       ORDER BY step_no
    `.execute(testDatabase.database);
    const targetRoutes = await sql<typeof sourceRoutes.rows[number]>`
      SELECT step_no, role_code, sla_hours, is_final
        FROM workflow_route
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND tv_id = ${uuid(VERSION_ID)}
       ORDER BY step_no
    `.execute(testDatabase.database);
    expect(targetRoutes.rows).toEqual(sourceRoutes.rows);
    const scope = await sql<{ readonly entity_id: string; readonly period_id: string }>`
      SELECT entity_id::text, period_id::text
        FROM template_version_issuance_scope
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND tv_id = ${uuid(VERSION_ID)}
    `.execute(testDatabase.database);
    expect(scope.rows).toEqual([{ entity_id: ENTITY_ID, period_id: QUARTER_ID }]);

    const issued = await issuanceApplicationFor(testDatabase.database).issue({
      tvId: VERSION_ID,
      periodId: QUARTER_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      entityId: ENTITY_ID,
    });
    expect(issued.issued).toHaveLength(1);
    expect(issued.issued[0]).toMatchObject({ entityId: ENTITY_ID, kind: 'UNIT', state: 'DRAFT' });
    const persisted = await sql<{ readonly entity_id: string; readonly kind: string }>`
      SELECT entity_id::text, kind
        FROM submission
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND tv_id = ${uuid(VERSION_ID)}
         AND period_id = ${uuid(QUARTER_ID)}
         AND scenario_id = ${uuid(SEED_IDS.scenarioPlan)}
       ORDER BY entity_id, kind
    `.execute(testDatabase.database);
    expect(persisted.rows).toEqual([{ entity_id: ENTITY_ID, kind: 'UNIT' }]);
  });

  it('refuses a UNIT_APPROVER before generation and leaves the draft untouched', async () => {
    const unitApplication = applicationFor(testDatabase.database, fileStore, 'UNIT_APPROVER');
    await expect(unitApplication.generateAndPublish(INVALID_VERSION_ID, {
      entityId: ENTITY_ID,
      quarterPeriodId: QUARTER_ID,
    })).rejects.toMatchObject({ code: 'UNAUTHORISED' });
    await expect(PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant)
      .getTemplateVersion(INVALID_VERSION_ID)).resolves.toMatchObject({ status: 'DRAFT' });
  });

  it('keeps a generated template bound to its owner and quarter for issuance', async () => {
    await application.generateAndPublish(SCOPED_VERSION_ID, {
      entityId: ENTITY_ID,
      quarterPeriodId: QUARTER_ID,
    });

    const issue = (input: {
      readonly entityId?: string;
      readonly periodId: string;
    }) => issuanceApplicationFor(testDatabase.database).issue({
      tvId: SCOPED_VERSION_ID,
      periodId: input.periodId,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      ...(input.entityId === undefined ? {} : { entityId: input.entityId }),
    });

    await expect(issue({ entityId: ENTITY_ID, periodId: QUARTER_ID })).resolves.toMatchObject({
      issued: [expect.objectContaining({ entityId: ENTITY_ID, kind: 'UNIT' })],
    });
    const beforeMismatch = await sql<{ readonly submissions: string; readonly events: string }>`
      SELECT
        (SELECT count(*) FROM submission
          WHERE tenant_id = ${uuid(SEED_IDS.tenant)} AND tv_id = ${uuid(SCOPED_VERSION_ID)})::text AS submissions,
        (SELECT count(*) FROM submission_event
          WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
            AND submission_id IN (SELECT submission_id FROM submission WHERE tv_id = ${uuid(SCOPED_VERSION_ID)}))::text AS events
    `.execute(testDatabase.database);

    await expect(issue({ entityId: SEED_IDS.unitB, periodId: QUARTER_ID }))
      .rejects.toMatchObject({ code: 'ISSUANCE_SCOPE_MISMATCH' });
    await expect(issue({ entityId: ENTITY_ID, periodId: SEED_IDS.quarters[1] }))
      .rejects.toMatchObject({ code: 'ISSUANCE_SCOPE_MISMATCH' });
    await expect(issue({ periodId: QUARTER_ID }))
      .rejects.toMatchObject({ code: 'ISSUANCE_SCOPE_MISMATCH' });

    const afterMismatch = await sql<{ readonly submissions: string; readonly events: string }>`
      SELECT
        (SELECT count(*) FROM submission
          WHERE tenant_id = ${uuid(SEED_IDS.tenant)} AND tv_id = ${uuid(SCOPED_VERSION_ID)})::text AS submissions,
        (SELECT count(*) FROM submission_event
          WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
            AND submission_id IN (SELECT submission_id FROM submission WHERE tv_id = ${uuid(SCOPED_VERSION_ID)}))::text AS events
    `.execute(testDatabase.database);
    expect(afterMismatch.rows).toEqual(beforeMismatch.rows);
  });

  it('fails closed when the target already has a different persisted scope', async () => {
    await sql`
      INSERT INTO template_version_issuance_scope (tv_id, tenant_id, entity_id, period_id)
      VALUES (${uuid(INVALID_VERSION_ID)}, ${uuid(SEED_IDS.tenant)},
              ${uuid(SEED_IDS.unitB)}, ${uuid(SEED_IDS.quarters[1])})
    `.execute(testDatabase.database);
    try {
      await expect(application.generateAndPublish(INVALID_VERSION_ID, {
        entityId: ENTITY_ID,
        quarterPeriodId: QUARTER_ID,
      })).rejects.toMatchObject({ code: 'OBJECTIVE_RESULT_SCOPE_CONFLICT' });
      await expect(PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant)
        .getTemplateVersion(INVALID_VERSION_ID)).resolves.toMatchObject({ status: 'DRAFT' });
    } finally {
      await sql`
        DELETE FROM template_version_issuance_scope
         WHERE tv_id = ${uuid(INVALID_VERSION_ID)}
           AND tenant_id = ${uuid(SEED_IDS.tenant)}
      `.execute(testDatabase.database);
    }
  });

  it('does not read a foreign-tenant scope decoy without the tenant predicate', async () => {
    await sql`
      INSERT INTO tenant (tenant_id, code, name)
      VALUES (${uuid(FOREIGN_TENANT_ID)}, 'M5B_FOREIGN_TENANT', 'M5b foreign tenant')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO entity (entity_id, tenant_id, code, name, entity_type, valid_from)
      VALUES (${uuid(FOREIGN_ENTITY_ID)}, ${uuid(FOREIGN_TENANT_ID)}, 'M5B_FOREIGN_ENTITY',
              'M5b foreign entity', 'MEMBER_UNIT', DATE '2026-01-01')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year)
      VALUES (${uuid(FOREIGN_PERIOD_ID)}, ${uuid(FOREIGN_TENANT_ID)}, 'QUARTER', '2026-Q1',
              DATE '2026-01-01', DATE '2026-03-31', 2026)
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO template (template_id, tenant_id, code, name)
      VALUES (${uuid(FOREIGN_TEMPLATE_ID)}, ${uuid(FOREIGN_TENANT_ID)}, 'M5B_FOREIGN_TEMPLATE',
              'M5b foreign template')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO template_version (
        tv_id, template_id, tenant_id, version_no, status
      )
      VALUES (${uuid(FOREIGN_VERSION_ID)}, ${uuid(FOREIGN_TEMPLATE_ID)},
              ${uuid(FOREIGN_TENANT_ID)}, 1, 'DRAFT')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO template_version_issuance_scope (tv_id, tenant_id, entity_id, period_id)
      VALUES (${uuid(FOREIGN_VERSION_ID)}, ${uuid(FOREIGN_TENANT_ID)},
              ${uuid(FOREIGN_ENTITY_ID)}, ${uuid(FOREIGN_PERIOD_ID)})
    `.execute(testDatabase.database);
    await sql`
      UPDATE template_version
         SET status = 'PUBLISHED',
             workbook_file_id = 'foreign-workbook',
             published_at = TIMESTAMPTZ '2026-01-01 00:00:00+00',
             published_by = 'foreign-publisher'
       WHERE tv_id = ${uuid(FOREIGN_VERSION_ID)}
         AND tenant_id = ${uuid(FOREIGN_TENANT_ID)}
    `.execute(testDatabase.database);

    const repository = new PostgresIssuanceRepository(testDatabase.database);
    await expect(repository.getIssuanceScope({
      tenantId: SEED_IDS.tenant,
      tvId: FOREIGN_VERSION_ID,
    })).resolves.toBeUndefined();
    await expect(repository.getIssuanceScope({
      tenantId: FOREIGN_TENANT_ID,
      tvId: FOREIGN_VERSION_ID,
    })).resolves.toMatchObject({
      tenantId: FOREIGN_TENANT_ID,
      entityId: FOREIGN_ENTITY_ID,
      periodId: FOREIGN_PERIOD_ID,
    });
  });

  it('publishes at most once when two calls race on the same draft', async () => {
    const beforeFiles = fileStore.writtenFileIds.length;
    const barrier = barrierApplicationFor(testDatabase.database, fileStore);
    const results = await Promise.allSettled([
      barrier.application.generateAndPublish(CONCURRENT_VERSION_ID, { entityId: ENTITY_ID, quarterPeriodId: QUARTER_ID }),
      barrier.application.generateAndPublish(CONCURRENT_VERSION_ID, { entityId: ENTITY_ID, quarterPeriodId: QUARTER_ID }),
    ]);
    expect(barrier.arrivals()).toBe(2);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected).toMatchObject({ reason: { code: 'TEMPLATE_VERSION_NOT_DRAFT' } });
    const repository = PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant);
    await expect(repository.getBindings(CONCURRENT_VERSION_ID, SEED_IDS.tenant)).resolves.toHaveLength(18);
    const version = await repository.getTemplateVersion(CONCURRENT_VERSION_ID);
    expect(version).toMatchObject({ status: 'PUBLISHED' });
    const scope = await sql<{ readonly entity_id: string; readonly period_id: string }>`
      SELECT entity_id::text, period_id::text
        FROM template_version_issuance_scope
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND tv_id = ${uuid(CONCURRENT_VERSION_ID)}
    `.execute(testDatabase.database);
    expect(scope.rows).toEqual([{ entity_id: ENTITY_ID, period_id: QUARTER_ID }]);
    const raceFileIds = fileStore.writtenFileIds.slice(beforeFiles);
    expect(raceFileIds).toHaveLength(4);
    const referencedFileIds = new Set([version!.workbookFileId, version!.authoredDocumentFileId]);
    const orphanFileIds = raceFileIds.filter((fileId) => !referencedFileIds.has(fileId));
    console.log(`M5B_ORPHAN_FILE_IDS=${orphanFileIds.join(',')}`);
    console.log(`M5B_ORPHAN_FILE_COUNT=${orphanFileIds.length}`);
    expect(orphanFileIds).toHaveLength(2);
    await Promise.all(orphanFileIds.map((fileId) => expect(fileStore.readJson(fileId)).resolves.toBeDefined()));
  });

  it('rejects a foreign entity or quarter before writing the draft', async () => {
    await expect(application.generateAndPublish(INVALID_VERSION_ID, {
      entityId: '00000000-0000-4000-8000-00000000f399',
      quarterPeriodId: QUARTER_ID,
    })).rejects.toMatchObject({ code: 'OBJECTIVE_RESULT_SOURCE_INVALID' });
    await expect(application.generateAndPublish(INVALID_VERSION_ID, {
      entityId: ENTITY_ID,
      quarterPeriodId: '00000000-0000-4000-8000-00000000f398',
    })).rejects.toMatchObject({ code: 'OBJECTIVE_RESULT_PERIOD_INVALID' });
    await expect(PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant)
      .getTemplateVersion(INVALID_VERSION_ID)).resolves.toMatchObject({ status: 'DRAFT' });
  });

  it('fails closed when the approved source route is missing or the target has an extra route', async () => {
    await sql`
      DELETE FROM workflow_route
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND tv_id = ${uuid(SEED_IDS.objectiveRegisterTemplateVersion)}
    `.execute(testDatabase.database);
    try {
      await expect(application.generateAndPublish(INVALID_VERSION_ID, {
        entityId: ENTITY_ID,
        quarterPeriodId: QUARTER_ID,
      })).rejects.toMatchObject({ code: 'OBJECTIVE_RESULT_SOURCE_INVALID' });
      await expect(PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant)
        .getTemplateVersion(INVALID_VERSION_ID)).resolves.toMatchObject({ status: 'DRAFT' });
    } finally {
      await sql`
        INSERT INTO workflow_route (route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final)
        VALUES (${uuid(SEED_IDS.objectiveRegisterWorkflowRoute)}, ${uuid(SEED_IDS.tenant)},
                ${uuid(SEED_IDS.objectiveRegisterTemplateVersion)}, 1, 'UNIT_APPROVER', 48, TRUE)
      `.execute(testDatabase.database);
    }

    await sql`
      INSERT INTO workflow_route (route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final)
      VALUES (${uuid(CONFLICT_ROUTE_ID)}, ${uuid(SEED_IDS.tenant)}, ${uuid(INVALID_VERSION_ID)},
              2, 'PARENT_APPROVER', 24, TRUE)
    `.execute(testDatabase.database);
    try {
      await expect(application.generateAndPublish(INVALID_VERSION_ID, {
        entityId: ENTITY_ID,
        quarterPeriodId: QUARTER_ID,
      })).rejects.toMatchObject({ code: 'OBJECTIVE_RESULT_SOURCE_INVALID' });
      await expect(PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant)
        .getTemplateVersion(INVALID_VERSION_ID)).resolves.toMatchObject({ status: 'DRAFT' });
    } finally {
      await sql`
        DELETE FROM workflow_route
         WHERE route_id = ${uuid(CONFLICT_ROUTE_ID)}
      `.execute(testDatabase.database);
    }
  });
  // M6's fourth delivery leg found this in a cluster: a quarterly result
  // workbook could be generated, filled and approved, and then no XLSX could
  // be made of it, because the export's period captions parsed '2026-Q1' as a
  // month code. Nothing below the delivery test had ever exported one.
  it('exports an approved quarterly result as XLSX with the typed text intact', async () => {
    await application.generateAndPublish(EXPORT_VERSION_ID, {
      entityId: ENTITY_ID,
      quarterPeriodId: QUARTER_ID,
    });
    const issued = await issuanceApplicationFor(testDatabase.database).issue({
      tvId: EXPORT_VERSION_ID,
      periodId: QUARTER_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      entityId: ENTITY_ID,
    });
    const submissionId = issued.issued[0]!.submissionId;
    const resultCell = await sql<{ readonly sheet_name: string; readonly cell_ref: string }>`
      SELECT binding.sheet_name, binding.cell_ref
        FROM cell_binding binding
        JOIN indicator ON indicator.indicator_id = binding.indicator_id
       WHERE binding.tv_id = ${uuid(EXPORT_VERSION_ID)}
         AND indicator.code = 'OBJ_RESULT'
         AND binding.period_grain = 'MONTH'
         AND binding.period_offset = 2
       ORDER BY binding.cell_ref
       LIMIT 1
    `.execute(testDatabase.database);
    const cell = resultCell.rows[0]!;
    const preparer = { userId: 'm5b-export-preparer', entityId: ENTITY_ID } as const;
    const approver = { userId: 'm5b-export-approver', entityId: ENTITY_ID } as const;
    const repository = new PostgresSubmissionRepository(testDatabase.database, SEED_IDS.tenant);
    await repository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId,
      actor: preparer,
      cells: [{
        sheetName: cell.sheet_name,
        cellRef: cell.cell_ref,
        rawValue: 'Hoàn thành 3 hạng mục, còn 1 hạng mục chuyển quý sau',
        valueType: 'TEXT',
        reason: null,
      }],
    }));
    const service = new SubmissionCommitService(repository, fileStore, createCalcEngine);
    await service.submit(submissionId, preparer);
    await service.transition(submissionId, approver, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });
    await service.approve(submissionId, approver, { roleCode: 'UNIT_APPROVER' });

    const xlsx = await new XlsxExportGenerator(
      new PostgresSubmissionRepositoryFactory(testDatabase.database),
      fileStore,
      createCalcEngine,
    ).generate({ tenantId: SEED_IDS.tenant, submissionId });
    const sheet = XLSX.read(xlsx, { type: 'buffer' }).Sheets[cell.sheet_name];
    expect(sheet?.[cell.cell_ref]?.v).toBe('Hoàn thành 3 hạng mục, còn 1 hạng mục chuyển quý sau');
  }, 120_000);
});
