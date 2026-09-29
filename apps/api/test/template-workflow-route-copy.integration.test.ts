import { randomUUID } from 'node:crypto';

import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SEED_IDS } from '@tide/db';
import { createCalcEngine } from '@tide/calc-engine';
import { publishTemplateRequestSchema } from '@tide/shared';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { PostgresIssuanceRepository } from '../src/data/issuance.repository';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { PostgresTemplateAuthoringRepository } from '../src/data/template-authoring.repository';
import { publishDemoWorkbook } from '../src/demo/publish';
import { RequestContextProvider } from '../src/http/request-context';
import { IssuanceApplicationService } from '../src/issuance/application.service';
import { IssuanceError } from '../src/issuance/issuance.errors';
import { SubmissionCommitService } from '../src/submission/commit.service';
import { TemplateAuthoringApplicationService } from '../src/template-publish/authoring.service';
import { TemplatePublishApplicationService } from '../src/template-publish/application.service';
import type { TestDatabase } from './support/test-database';
import { createTestDatabase } from './support/test-database';

function parentContext(): RequestContextProvider {
  return new RequestContextProvider({
    tideContext: {
      tenantId: SEED_IDS.tenant,
      actor: { userId: 'sr1-route-copy-author', entityId: SEED_IDS.parent },
      roleCode: 'PARENT_APPROVER',
    },
  });
}

function templatePublisher(
  database: TestDatabase['database'],
  fileStore: InMemoryWorkbookFileStore,
): TemplatePublishApplicationService {
  return new TemplatePublishApplicationService(
    parentContext(),
    { forTenant: (tenantId) => PostgresBindingRepository.fromDatabase(database, tenantId) },
    fileStore,
  );
}

function issuanceService(database: TestDatabase['database']): IssuanceApplicationService {
  return new IssuanceApplicationService(
    parentContext(),
    new PostgresIssuanceRepository(database),
  );
}

type RouteStep = {
  readonly stepNo: number;
  readonly roleCode: 'UNIT_APPROVER' | 'PARENT_APPROVER';
  readonly slaHours: number;
  readonly isFinal: boolean;
};

type StoredRouteStep = {
  readonly route_id: string;
  readonly tenant_id: string;
  readonly step_no: number;
  readonly role_code: string;
  readonly sla_hours: number;
  readonly is_final: boolean;
};

async function readRoute(
  database: TestDatabase['database'],
  tvId: string,
): Promise<readonly StoredRouteStep[]> {
  const result = await sql<StoredRouteStep>`
    SELECT route_id::text AS route_id, tenant_id::text AS tenant_id,
           step_no, role_code, sla_hours, is_final
      FROM workflow_route
     WHERE tenant_id = ${SEED_IDS.tenant}::uuid
       AND tv_id = ${tvId}::uuid
     ORDER BY step_no
  `.execute(database);
  return result.rows;
}

async function readTenantRouteIds(database: TestDatabase['database']): Promise<readonly string[]> {
  const result = await sql<{ readonly route_id: string }>`
    SELECT route_id::text AS route_id
      FROM workflow_route
     WHERE tenant_id = ${SEED_IDS.tenant}::uuid
  `.execute(database);
  return result.rows.map((row) => row.route_id);
}

async function replaceRoute(
  database: TestDatabase['database'],
  tvId: string,
  steps: readonly RouteStep[],
): Promise<readonly StoredRouteStep[]> {
  await sql`
    DELETE FROM workflow_route
     WHERE tenant_id = ${SEED_IDS.tenant}::uuid
       AND tv_id = ${tvId}::uuid
  `.execute(database);
  if (steps.length > 0) {
    const routeRows = sql.join(steps.map((step) => sql`(
      ${randomUUID()}::uuid,
      ${SEED_IDS.tenant}::uuid,
      ${tvId}::uuid,
      ${step.stepNo},
      ${step.roleCode},
      ${step.slaHours},
      ${step.isFinal}
    )`), sql`, `);
    await sql`
      INSERT INTO workflow_route (
        route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final
      ) VALUES ${routeRows}
    `.execute(database);
  }
  return readRoute(database, tvId);
}

function routeShape(rows: readonly StoredRouteStep[]) {
  return rows.map(({ step_no, role_code, sla_hours, is_final }) => ({
    step_no,
    role_code,
    sla_hours,
    is_final,
  }));
}

const DR1_TEMPLATE_CODE = 'DR1_BRAND_NEW';
const DR1_UNIT_PREPARER = { userId: 'dr1-unit-a-preparer', entityId: SEED_IDS.unitA } as const;
const DR1_UNIT_APPROVER = { userId: 'dr1-unit-a-approver', entityId: SEED_IDS.unitA } as const;
const DR1_UNIT_AUTHORIZATION = { roleCode: 'UNIT_APPROVER' } as const;

function dr1TemplateDocument() {
  return publishTemplateRequestSchema.parse({
    sheets: [{
      name: DR1_TEMPLATE_CODE,
      cells: [{ addr: { sheet: DR1_TEMPLATE_CODE, row: 0, col: 0 }, value: null }],
    }],
    bindings: [{
      sheetName: DR1_TEMPLATE_CODE,
      cellRef: 'A1',
      direction: 'WRITE',
      indicatorId: SEED_IDS.indicators.cashReceipts,
      dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0,
      entityScope: 'SELF',
      inputMode: 'INPUT_ONLY',
      sourceType: 'INPUT',
      componentKey: 'receipts',
      currencyCode: 'VND',
    }],
    bands: [],
  });
}

async function createAndIssueBrandNewTemplate(
  testDatabase: TestDatabase,
  fileStore: InMemoryWorkbookFileStore,
  publisher: TemplatePublishApplicationService,
) {
  const authoring = new TemplateAuthoringApplicationService(
    parentContext(),
    new PostgresTemplateAuthoringRepository(testDatabase.database),
    fileStore,
  );
  const created = await authoring.createTemplate({
    code: DR1_TEMPLATE_CODE,
    name: 'DR1 brand-new template',
  });
  expect(await readRoute(testDatabase.database, created.tvId)).toEqual([]);

  const published = await publisher.publish(created.tvId, dr1TemplateDocument());
  expect(published.status).toBe('PUBLISHED');

  let issued: Awaited<ReturnType<IssuanceApplicationService['issue']>>;
  try {
    issued = await issuanceService(testDatabase.database).issue({
      tvId: created.tvId,
      periodId: SEED_IDS.months[0]!,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      entityId: SEED_IDS.unitA,
    });
  } catch (error) {
    if (error instanceof IssuanceError) {
      throw new Error(`DR1 expected successful issuance; got ${error.code}`);
    }
    throw error;
  }
  return { created, issued };
}

describe('workflow route copying when publishing a template version', () => {
  let testDatabase: TestDatabase;
  let fileStore: InMemoryWorkbookFileStore;
  let publisher: TemplatePublishApplicationService;

  beforeEach(async () => {
    testDatabase = await createTestDatabase();
    fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(testDatabase.database, fileStore);
    publisher = templatePublisher(testDatabase.database, fileStore);
  }, 60_000);

  afterEach(async () => {
    await testDatabase?.cleanup();
  });

  it('R0: publishes and issues a second version through the application service', async () => {
    const created = await publisher.createVersion(SEED_IDS.template, {
      sourceVersionId: SEED_IDS.templateVersion,
    });
    await publisher.publish(created.tvId, created.document);

    let result: Awaited<ReturnType<IssuanceApplicationService['issue']>>;
    try {
      result = await issuanceService(testDatabase.database).issue({
        tvId: created.tvId,
        periodId: SEED_IDS.months[0]!,
        scenarioId: SEED_IDS.scenarioPlan,
        hvId: SEED_IDS.hierarchy,
        entityId: SEED_IDS.unitA,
      });
    } catch (error) {
      if (error instanceof IssuanceError) {
        throw new Error(`R0 expected successful issuance; got ${error.code}`);
      }
      throw error;
    }

    expect(result.issued).toEqual([
      expect.objectContaining({ kind: 'UNIT', entityId: SEED_IDS.unitA, state: 'DRAFT' }),
    ]);
  });

  it('D4 (R1): copies every step from the nearest route-bearing version, not the default', async () => {
    const sourceRoute = await replaceRoute(testDatabase.database, SEED_IDS.templateVersion, [
      { stepNo: 1, roleCode: 'UNIT_APPROVER', slaHours: 72, isFinal: false },
      { stepNo: 2, roleCode: 'PARENT_APPROVER', slaHours: 24, isFinal: true },
    ]);
    const created = await publisher.createVersion(SEED_IDS.template, {
      sourceVersionId: SEED_IDS.templateVersion,
    });
    await publisher.publish(created.tvId, created.document);

    const targetRoute = await readRoute(testDatabase.database, created.tvId);
    expect(routeShape(targetRoute)).toEqual([
      { step_no: 1, role_code: 'UNIT_APPROVER', sla_hours: 72, is_final: false },
      { step_no: 2, role_code: 'PARENT_APPROVER', sla_hours: 24, is_final: true },
    ]);
    expect(targetRoute.map((row) => row.route_id)).not.toEqual(sourceRoute.map((row) => row.route_id));
  });

  it('R2: preserves an owned route and gives v3 the nearest predecessor route', async () => {
    await replaceRoute(testDatabase.database, SEED_IDS.templateVersion, [
      { stepNo: 1, roleCode: 'UNIT_APPROVER', slaHours: 24, isFinal: true },
    ]);
    const v2 = await publisher.createVersion(SEED_IDS.template, {
      sourceVersionId: SEED_IDS.templateVersion,
    });
    const ownedRoute = await replaceRoute(testDatabase.database, v2.tvId, [
      { stepNo: 1, roleCode: 'PARENT_APPROVER', slaHours: 36, isFinal: true },
    ]);
    await publisher.publish(v2.tvId, v2.document);

    const v2AfterPublish = await readRoute(testDatabase.database, v2.tvId);
    expect(v2AfterPublish.map((row) => row.route_id)).toEqual(ownedRoute.map((row) => row.route_id));

    const v3 = await publisher.createVersion(SEED_IDS.template, { sourceVersionId: v2.tvId });
    await publisher.publish(v3.tvId, v3.document);
    const v3Route = await readRoute(testDatabase.database, v3.tvId);
    expect(routeShape(v3Route)).toEqual([
      { step_no: 1, role_code: 'PARENT_APPROVER', sla_hours: 36, is_final: true },
    ]);
    expect(v3Route[0]?.route_id).not.toBe(ownedRoute[0]?.route_id);
  });

  it('R3: filters predecessor routes by the target template', async () => {
    const sourceRoute = await replaceRoute(testDatabase.database, SEED_IDS.templateVersion, [
      { stepNo: 1, roleCode: 'UNIT_APPROVER', slaHours: 72, isFinal: true },
    ]);
    const t1V2Id = randomUUID();
    await testDatabase.database.insertInto('template_version').values({
      tv_id: t1V2Id,
      template_id: SEED_IDS.template,
      tenant_id: SEED_IDS.tenant,
      version_no: 2,
      status: 'RETIRED',
      workbook_file_id: null,
      authored_document_file_id: null,
      published_at: null,
      published_by: null,
    }).execute();

    const t2Id = randomUUID();
    const t2V1Id = randomUUID();
    const t2V2Id = randomUUID();
    await testDatabase.database.insertInto('template').values({
      template_id: t2Id,
      tenant_id: SEED_IDS.tenant,
      code: 'ROUTE_COPY_DECOY',
      name: 'Route copy decoy',
    }).execute();
    await testDatabase.database.insertInto('template_version').values([
      {
        tv_id: t2V1Id,
        template_id: t2Id,
        tenant_id: SEED_IDS.tenant,
        version_no: 1,
        status: 'RETIRED',
        workbook_file_id: null,
        authored_document_file_id: null,
        published_at: null,
        published_by: null,
      },
      {
        tv_id: t2V2Id,
        template_id: t2Id,
        tenant_id: SEED_IDS.tenant,
        version_no: 2,
        status: 'RETIRED',
        workbook_file_id: null,
        authored_document_file_id: null,
        published_at: null,
        published_by: null,
      },
    ]).execute();
    await replaceRoute(testDatabase.database, t2V2Id, [
      { stepNo: 1, roleCode: 'PARENT_APPROVER', slaHours: 10, isFinal: true },
    ]);

    const v3 = await publisher.createVersion(SEED_IDS.template, {
      sourceVersionId: SEED_IDS.templateVersion,
    });
    await publisher.publish(v3.tvId, v3.document);
    const targetRoute = await readRoute(testDatabase.database, v3.tvId);
    expect(routeShape(targetRoute)).toEqual([
      { step_no: 1, role_code: 'UNIT_APPROVER', sla_hours: 72, is_final: true },
    ]);
    expect(targetRoute[0]?.route_id).not.toBe(sourceRoute[0]?.route_id);
  });

  it('R4: publishes with the default route when no predecessor has one', async () => {
    await replaceRoute(testDatabase.database, SEED_IDS.templateVersion, []);
    const existingRouteIds = await readTenantRouteIds(testDatabase.database);
    const created = await publisher.createVersion(SEED_IDS.template, {
      sourceVersionId: SEED_IDS.templateVersion,
    });

    const published = await publisher.publish(created.tvId, created.document);
    expect(published.status).toBe('PUBLISHED');
    const targetRoute = await readRoute(testDatabase.database, created.tvId);
    expect(routeShape(targetRoute)).toEqual([
      { step_no: 1, role_code: 'UNIT_APPROVER', sla_hours: 48, is_final: true },
    ]);
    expect(targetRoute).toHaveLength(1);
    expect(targetRoute[0]?.tenant_id).toBe(SEED_IDS.tenant);
    expect(existingRouteIds).not.toContain(targetRoute[0]?.route_id);
  });

  it('rejects a workflow-route ensure request whose tenant differs from the repository tenant', async () => {
    const repository = PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant);
    await expect(repository.withTransaction(async (transaction) => {
      if (!transaction.ensureWorkflowRoute) {
        throw new Error('The binding repository cannot ensure a workflow route.');
      }
      await transaction.ensureWorkflowRoute({
        targetTvId: SEED_IDS.templateVersion,
        tenantId: '00000000-0000-4000-8000-00000000e901',
      });
    })).rejects.toThrow('Workflow route ensure must use the repository tenant.');
  });

  it('D1: a brand-new catalogue template issues with a 48-working-hour deadline', async () => {
    const { issued } = await createAndIssueBrandNewTemplate(testDatabase, fileStore, publisher);

    expect(issued.issued).toHaveLength(1);
    expect(issued.issued[0]).toMatchObject({
      kind: 'UNIT',
      entityId: SEED_IDS.unitA,
      state: 'DRAFT',
      dueAt: '2026-01-09T04:00:00.000Z',
    });
  });

  it('D2: the brand-new template reaches APPROVED under the default final route', async () => {
    const { issued } = await createAndIssueBrandNewTemplate(testDatabase, fileStore, publisher);
    expect(issued.issued).toHaveLength(1);
    const submissionId = issued.issued[0]!.submissionId;
    const submissionRepository = new PostgresSubmissionRepository(testDatabase.database, SEED_IDS.tenant);
    const commitService = new SubmissionCommitService(submissionRepository, fileStore, createCalcEngine);

    await submissionRepository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId,
      actor: DR1_UNIT_PREPARER,
      cells: [{
        sheetName: DR1_TEMPLATE_CODE,
        cellRef: 'A1',
        rawValue: '250',
        valueType: 'NUMBER',
        reason: null,
      }],
    }));
    await commitService.submit(submissionId, DR1_UNIT_PREPARER);
    await commitService.transition(
      submissionId,
      DR1_UNIT_APPROVER,
      'UNDER_REVIEW',
      DR1_UNIT_AUTHORIZATION,
    );
    await commitService.approve(submissionId, DR1_UNIT_APPROVER, DR1_UNIT_AUTHORIZATION);

    const submission = await testDatabase.database.selectFrom('submission')
      .select('state')
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('submission_id', '=', submissionId)
      .executeTakeFirstOrThrow();
    expect(submission.state).toBe('APPROVED');
  });

});
