import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS } from '@tide/db';
import { authoredTemplateDocumentSchema } from '@tide/shared';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { PostgresTemplateAuthoringRepository } from '../src/data/template-authoring.repository';
import { publishDemoWorkbook } from '../src/demo/publish';
import { RequestContextProvider } from '../src/http/request-context';
import { TemplateAuthoringApplicationService } from '../src/template-publish/authoring.service';
import { TemplatePublishApplicationService } from '../src/template-publish/application.service';
import type { TestDatabase } from './support/test-database';
import { createTestDatabase } from './support/test-database';

const CUSTOM_TEMPLATE_ID = '00000000-0000-4000-8000-000000006001';
const CUSTOM_VERSION_ID = '00000000-0000-4000-8000-000000006002';
const FOREIGN_TENANT_ID = '00000000-0000-4000-8000-000000006003';
const FOREIGN_TEMPLATE_ID = '00000000-0000-4000-8000-000000006004';
const FOREIGN_VERSION_ID = '00000000-0000-4000-8000-000000006005';

const draftDocument = authoredTemplateDocumentSchema.parse({
  sheets: [{
    name: 'DraftForm',
    cells: [{ addr: { sheet: 'DraftForm', row: 0, col: 0 }, value: 'DRAFT_VALUE' }],
  }],
  bindings: [],
  bands: [],
});

function context(
  tenantId: string,
  roleCode: 'PARENT_APPROVER' | 'UNIT_APPROVER' = 'PARENT_APPROVER',
): RequestContextProvider {
  return new RequestContextProvider({
    tideContext: {
      tenantId,
      actor: {
        userId: 'template-author',
        entityId: roleCode === 'UNIT_APPROVER' ? SEED_IDS.unitA : SEED_IDS.parent,
      },
      roleCode,
    },
  });
}

function authoringFor(
  database: TestDatabase['database'],
  fileStore: InMemoryWorkbookFileStore,
  tenantId: string = SEED_IDS.tenant,
  roleCode: 'PARENT_APPROVER' | 'UNIT_APPROVER' = 'PARENT_APPROVER',
): TemplateAuthoringApplicationService {
  return new TemplateAuthoringApplicationService(
    context(tenantId, roleCode),
    new PostgresTemplateAuthoringRepository(database),
    fileStore,
  );
}

function publishingFor(
  database: TestDatabase['database'],
  fileStore: InMemoryWorkbookFileStore,
  tenantId: string = SEED_IDS.tenant,
  roleCode: 'PARENT_APPROVER' | 'UNIT_APPROVER' = 'PARENT_APPROVER',
): TemplatePublishApplicationService {
  return new TemplatePublishApplicationService(
    context(tenantId, roleCode),
    { forTenant: (id) => PostgresBindingRepository.fromDatabase(database, id) },
    fileStore,
  );
}

describe('template authoring persistence against seeded PostgreSQL', () => {
  let testDatabase: TestDatabase;
  let fileStore: InMemoryWorkbookFileStore;
  let authoring: TemplateAuthoringApplicationService;
  let publishing: TemplatePublishApplicationService;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    fileStore = new InMemoryWorkbookFileStore();
    authoring = authoringFor(testDatabase.database, fileStore);
    publishing = publishingFor(testDatabase.database, fileStore);

    await testDatabase.database.insertInto('template').values({
      template_id: CUSTOM_TEMPLATE_ID,
      tenant_id: SEED_IDS.tenant,
      code: 'DRAFT_FIXTURE',
      name: 'Draft fixture',
    }).execute();
    await testDatabase.database.insertInto('template_version').values({
      tv_id: CUSTOM_VERSION_ID,
      template_id: CUSTOM_TEMPLATE_ID,
      tenant_id: SEED_IDS.tenant,
      version_no: 1,
      status: 'DRAFT',
      workbook_file_id: null,
      authored_document_file_id: null,
      published_at: null,
      published_by: null,
    }).execute();
    // BRIEF-U2: a generated result template is pinned to exactly one unit and
    // one quarter (migration 0033). Pin this fixture's version so GET
    // /templates can be asserted against a scoped and an unscoped version in
    // the same response.
    await testDatabase.database.insertInto('template_version_issuance_scope').values({
      tv_id: CUSTOM_VERSION_ID,
      tenant_id: SEED_IDS.tenant,
      entity_id: SEED_IDS.unitA,
      period_id: SEED_IDS.quarters[0],
    }).execute();

    await testDatabase.database.insertInto('tenant').values({
      tenant_id: FOREIGN_TENANT_ID,
      code: 'FOREIGN_TENANT',
      name: 'Foreign tenant',
    }).execute();
    await testDatabase.database.insertInto('template').values({
      template_id: FOREIGN_TEMPLATE_ID,
      tenant_id: FOREIGN_TENANT_ID,
      code: 'FOREIGN_TEMPLATE',
      name: 'Foreign template',
    }).execute();
    const foreignDocument = authoredTemplateDocumentSchema.parse({
      sheets: [{ name: 'ForeignForm', cells: [{
        addr: { sheet: 'ForeignForm', row: 0, col: 0 },
        value: 'TENANT_B_ONLY',
      }] }],
      bindings: [],
      bands: [],
    });
    const foreignFileId = await fileStore.writeJson(foreignDocument, 'foreign-authored-document');
    await testDatabase.database.insertInto('template_version').values({
      tv_id: FOREIGN_VERSION_ID,
      template_id: FOREIGN_TEMPLATE_ID,
      tenant_id: FOREIGN_TENANT_ID,
      version_no: 1,
      status: 'DRAFT',
      workbook_file_id: null,
      authored_document_file_id: foreignFileId,
      published_at: null,
      published_by: null,
    }).execute();
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('saves a draft document and reads the same sheets, bindings, and bands back', async () => {
    const saved = await authoring.saveVersion(CUSTOM_VERSION_ID, draftDocument);
    expect(saved.tvId).toBe(CUSTOM_VERSION_ID);

    await expect(authoring.getVersion(CUSTOM_VERSION_ID)).resolves.toMatchObject({
      tvId: CUSTOM_VERSION_ID,
      status: 'DRAFT',
      document: draftDocument,
    });
  });

  it('does not lose a saved draft when an invalid publish is rejected', async () => {
    await expect(publishing.publish(CUSTOM_VERSION_ID, {
      ...draftDocument,
      bindings: [{
        sheetName: 'DraftForm',
        cellRef: 'Z99',
        direction: 'READ',
        indicatorId: SEED_IDS.indicators.cashReceipts,
        dimTupleId: SEED_IDS.emptyTuple,
        inputMode: 'INPUT_ONLY',
        sourceType: null,
        componentKey: null,
      }],
    })).rejects.toMatchObject({ name: 'PublishValidationError' });

    await expect(authoring.getVersion(CUSTOM_VERSION_ID)).resolves.toMatchObject({
      document: draftDocument,
      status: 'DRAFT',
    });
  });

  it('refuses to replace the authored document after publication', async () => {
    await publishing.publish(CUSTOM_VERSION_ID, draftDocument);

    await expect(authoring.saveVersion(CUSTOM_VERSION_ID, draftDocument))
      .rejects.toMatchObject({ code: 'TEMPLATE_VERSION_NOT_DRAFT' });
  });

  it('returns issuanceScope for a scoped version and null for an unscoped one, in the same response', async () => {
    const templates = await authoring.listTemplates();

    const draftFixtureTemplate = templates.templates.find((template) => template.templateId === CUSTOM_TEMPLATE_ID);
    const scopedVersion = draftFixtureTemplate?.versions.find((version) => version.tvId === CUSTOM_VERSION_ID);
    expect(scopedVersion?.issuanceScope).toEqual({
      entityId: SEED_IDS.unitA,
      entityCode: 'UNIT_A',
      entityName: 'Đơn vị A',
      periodId: SEED_IDS.quarters[0],
      periodCode: '2026-Q1',
    });

    const demoTemplate = templates.templates.find((template) => template.templateId === SEED_IDS.template);
    const unscopedVersion = demoTemplate?.versions.find((version) => version.tvId === SEED_IDS.templateVersion);
    expect(unscopedVersion?.issuanceScope).toBeNull();
  });

  it('keeps templates and versions tenant-scoped, including direct version access', async () => {
    const templates = await authoring.listTemplates();
    expect(templates.templates.map((template) => template.code)).not.toContain('FOREIGN_TEMPLATE');
    expect(templates.templates).toEqual(expect.arrayContaining([
      expect.objectContaining({ templateId: SEED_IDS.template }),
    ]));

    const foreignAuthoring = authoringFor(testDatabase.database, fileStore, FOREIGN_TENANT_ID);
    await expect(foreignAuthoring.getVersion(SEED_IDS.templateVersion))
      .rejects.toMatchObject({ code: 'TEMPLATE_VERSION_NOT_FOUND' });
    await expect(foreignAuthoring.saveVersion(SEED_IDS.templateVersion, draftDocument))
      .rejects.toMatchObject({ code: 'TEMPLATE_VERSION_NOT_FOUND' });

    await expect(authoring.getVersion(FOREIGN_VERSION_ID))
      .rejects.toMatchObject({ code: 'TEMPLATE_VERSION_NOT_FOUND' });
  });

  it('creates an empty first draft and refuses a duplicate code per tenant', async () => {
    const created = await authoring.createTemplate({
      code: 'SCREEN_CREATED',
      name: 'SCREEN_CREATED_NAME',
    });

    expect(created).toMatchObject({
      templateId: expect.any(String),
      tvId: expect.any(String),
      versionNo: 1,
      status: 'DRAFT',
      document: {
        sheets: [{ name: 'SCREEN_CREATED', cells: [] }],
        bindings: [],
        bands: [],
      },
    });
    await expect(authoring.getVersion(created.tvId)).resolves.toMatchObject({
      tvId: created.tvId,
      templateId: created.templateId,
      status: 'DRAFT',
      document: created.document,
    });

    await expect(authoring.createTemplate({
      code: 'SCREEN_CREATED',
      name: 'SCREEN_CREATED_OTHER_NAME',
    })).rejects.toMatchObject({
      code: 'TEMPLATE_CODE_EXISTS',
      params: { code: 'SCREEN_CREATED' },
    });

    const foreignAuthoring = authoringFor(testDatabase.database, fileStore, FOREIGN_TENANT_ID);
    await expect(foreignAuthoring.createTemplate({
      code: 'SCREEN_CREATED',
      name: 'FOREIGN_SCREEN_CREATED_NAME',
    })).resolves.toMatchObject({
      versionNo: 1,
      status: 'DRAFT',
    });
  });

  it('stores the authored source on each new version and allocates after the highest version', async () => {
    const demoFileStore = new InMemoryWorkbookFileStore();
    const demoPublishing = publishingFor(testDatabase.database, demoFileStore);
    await publishDemoWorkbook(testDatabase.database, demoFileStore);

    const v2 = await demoPublishing.createVersion(SEED_IDS.template, {
      sourceVersionId: SEED_IDS.templateVersion,
    });
    expect(v2.versionNo).toBe(2);
    expect(await testDatabase.database
      .selectFrom('template_version')
      .select('authored_document_file_id')
      .where('tv_id', '=', v2.tvId)
      .executeTakeFirstOrThrow()).toEqual({
      authored_document_file_id: expect.stringMatching(/^authored-/),
    });
    await demoPublishing.publish(v2.tvId, v2.document);

    const v3 = await demoPublishing.createVersion(SEED_IDS.template, {
      sourceVersionId: SEED_IDS.templateVersion,
    });
    expect(v3.versionNo).toBe(3);
    await expect(demoFileStore.readJson(
      (await PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant)
        .getTemplateVersion(v3.tvId))!.authoredDocumentFileId!,
    )).resolves.toEqual(v3.document);
  });

  it('refuses every template authoring write to a unit approver', async () => {
    const parentAuthoring = authoringFor(testDatabase.database, fileStore);
    const parentPublishing = publishingFor(testDatabase.database, fileStore);
    const unitAuthoring = authoringFor(testDatabase.database, fileStore, SEED_IDS.tenant, 'UNIT_APPROVER');
    const unitPublishing = publishingFor(testDatabase.database, fileStore, SEED_IDS.tenant, 'UNIT_APPROVER');

    await expect(unitAuthoring.createTemplate({
      code: `ROLE_GATE_CREATE_${randomUUID().slice(0, 8)}`,
      name: 'ROLE_GATE_CREATE',
    })).rejects.toMatchObject({ code: 'UNAUTHORISED' });

    const saveDraft = await parentAuthoring.createTemplate({
      code: `ROLE_GATE_SAVE_${randomUUID().slice(0, 8)}`,
      name: 'ROLE_GATE_SAVE',
    });
    await expect(unitAuthoring.saveVersion(saveDraft.tvId, saveDraft.document))
      .rejects.toMatchObject({ code: 'UNAUTHORISED' });

    const publishDraft = await parentAuthoring.createTemplate({
      code: `ROLE_GATE_PUBLISH_${randomUUID().slice(0, 8)}`,
      name: 'ROLE_GATE_PUBLISH',
    });
    await expect(unitPublishing.publish(publishDraft.tvId, publishDraft.document))
      .rejects.toMatchObject({ code: 'UNAUTHORISED' });

    const versionSource = await parentAuthoring.createTemplate({
      code: `ROLE_GATE_VERSION_${randomUUID().slice(0, 8)}`,
      name: 'ROLE_GATE_VERSION',
    });
    await parentPublishing.publish(versionSource.tvId, versionSource.document);
    await expect(unitPublishing.createVersion(versionSource.templateId, {
      sourceVersionId: versionSource.tvId,
    })).rejects.toMatchObject({ code: 'UNAUTHORISED' });
  });
});
