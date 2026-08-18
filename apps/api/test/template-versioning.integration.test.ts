import * as XLSX from 'xlsx';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS } from '@tide/db';

import {
  publishTemplateRequestSchema,
  type PublishTemplateRequest,
} from '@tide/shared';

import { BindingService } from '../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { publishDemoWorkbook } from '../src/demo/publish';
import { XlsxExportGenerator } from '../src/export/generator';
import { RequestContextProvider } from '../src/http/request-context';
import { TemplatePublishApplicationService } from '../src/template-publish/application.service';
import type { TestDatabase } from './support/test-database';
import { createTestDatabase } from './support/test-database';

const BAND_TEMPLATE_ID = '00000000-0000-4000-8000-000000004001';
const BAND_SOURCE_VERSION_ID = '00000000-0000-4000-8000-000000004002';

function context(): RequestContextProvider {
  return new RequestContextProvider({
    tideContext: {
      tenantId: SEED_IDS.tenant,
      actor: { userId: 'version-author', entityId: SEED_IDS.parent },
      roleCode: 'PARENT_APPROVER',
    },
  });
}

function applicationFor(
  database: TestDatabase['database'],
  fileStore: InMemoryWorkbookFileStore,
): TemplatePublishApplicationService {
  return new TemplatePublishApplicationService(
    context(),
    { forTenant: (tenantId) => PostgresBindingRepository.fromDatabase(database, tenantId) },
    fileStore,
  );
}

function bandDocument(): PublishTemplateRequest {
  return publishTemplateRequestSchema.parse({
    sheets: [{
      name: 'VersionForm',
      cells: [
        { addr: { sheet: 'VersionForm', row: 0, col: 0 }, value: null },
        { addr: { sheet: 'VersionForm', row: 0, col: 1 }, value: null },
      ],
    }],
    bands: [{
      sheetName: 'VersionForm',
      anchorCellRef: 'A1',
      direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashReceipts,
      dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0,
      entityScope: 'SELF',
      inputMode: 'INPUT_ONLY',
      sourceType: null,
      componentKey: null,
      axes: [{ direction: 'COLUMN', field: 'periodOffset', values: [0, 1] }],
    }],
  });
}

async function bindingRows(database: TestDatabase['database'], tvId: string) {
  const rows = await database
    .selectFrom('cell_binding')
    .select([
      'sheet_name',
      'cell_ref',
      'direction',
      'indicator_id',
      'dim_tuple_id',
      'period_offset',
      'entity_scope',
      'input_mode',
      'source_type',
      'component_key',
      'currency_code',
      'adjustment_reason',
    ])
    .where('tenant_id', '=', SEED_IDS.tenant)
    .where('tv_id', '=', tvId)
    .orderBy('sheet_name')
    .orderBy('cell_ref')
    .execute();
  return rows;
}

function exportedFigureCells(buffer: Buffer): readonly unknown[] {
  const book = XLSX.read(buffer, { type: 'buffer', cellNF: true });
  const sheet = book.Sheets['Dòng tiền'];
  return ['B4', 'B7', 'B8', 'B12', 'B15', 'B17', 'B20', 'B21', 'B23', 'B25', 'B26', 'B28', 'B29', 'B31', 'B32', 'B33', 'B35', 'B36']
    .map((address) => ({
      address,
      value: sheet?.[address]?.v,
      formula: sheet?.[address]?.f,
    }));
}

describe('template versioning against seeded PostgreSQL', () => {
  let testDatabase: TestDatabase;
  let fileStore: InMemoryWorkbookFileStore;
  let application: TemplatePublishApplicationService;
  let demoV2Id: string;
  let draftBeforeVersioning: {
    readonly tv_id: string;
    readonly state: string;
    readonly version_no: number;
    readonly is_current: boolean;
  };
  let draftCellsBeforeVersioning: readonly unknown[];
  let approvedExportBeforeVersioning: readonly unknown[];

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    fileStore = new InMemoryWorkbookFileStore();
    application = applicationFor(testDatabase.database, fileStore);
    await publishDemoWorkbook(testDatabase.database, fileStore);

    const generator = new XlsxExportGenerator(
      {
        listTenantIds: async () => [SEED_IDS.tenant],
        forTenant: (tenantId) => new PostgresSubmissionRepository(testDatabase.database, tenantId),
      },
      fileStore,
      (await import('@tide/calc-engine')).createCalcEngine,
    );
    approvedExportBeforeVersioning = exportedFigureCells(await generator.generate({
      tenantId: SEED_IDS.tenant,
      submissionId: SEED_IDS.submissions.unitC,
    }));
    draftBeforeVersioning = await testDatabase.database
      .selectFrom('submission')
      .select(['tv_id', 'state', 'version_no', 'is_current'])
      .where('submission_id', '=', SEED_IDS.submissions.unitA)
      .executeTakeFirstOrThrow();
    draftCellsBeforeVersioning = await testDatabase.database
      .selectFrom('submission_cell_value')
      .select(['sheet_name', 'cell_ref', 'raw_value', 'value_type'])
      .where('submission_id', '=', SEED_IDS.submissions.unitA)
      .orderBy('sheet_name')
      .orderBy('cell_ref')
      .execute();

    const created = await application.createVersion(SEED_IDS.template, {
      sourceVersionId: SEED_IDS.templateVersion,
    });
    demoV2Id = created.tvId;
    await application.publish(created.tvId, created.document);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('retires v1 without breaking an approved v1 materialisation or xlsx export', async () => {
    const repository = PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant);
    const generator = new XlsxExportGenerator(
      {
        listTenantIds: async () => [SEED_IDS.tenant],
        forTenant: (tenantId) => new PostgresSubmissionRepository(testDatabase.database, tenantId),
      },
      fileStore,
      (await import('@tide/calc-engine')).createCalcEngine,
    );
    const version = await repository.getTemplateVersion(SEED_IDS.templateVersion);
    expect(version?.status).toBe('RETIRED');

    const materialised = await new BindingService(
      repository,
      fileStore,
    ).materialise({
      tvId: SEED_IDS.templateVersion,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.months[0],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-01-31T08:00:00.000Z'),
      evalContext: { today: '2026-01-31' },
    });
    expect(materialised.inputs.get('Dòng tiền!30:1')).toBe(1000000000);

    const after = await generator.generate({
      tenantId: SEED_IDS.tenant,
      submissionId: SEED_IDS.submissions.unitC,
    });
    expect(exportedFigureCells(after)).toEqual(approvedExportBeforeVersioning);
  }, 60_000);

  it('finds v2 as the highest published version and leaves the old version retired', async () => {
    const rows = await testDatabase.database
      .selectFrom('template_version')
      .select(['tv_id', 'version_no', 'status'])
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('template_id', '=', SEED_IDS.template)
      .orderBy('version_no', 'desc')
      .execute();

    expect(rows.slice(0, 2)).toEqual([
      expect.objectContaining({ tv_id: demoV2Id, version_no: 2, status: 'PUBLISHED' }),
      expect.objectContaining({ tv_id: SEED_IDS.templateVersion, version_no: 1, status: 'RETIRED' }),
    ]);
    await expect(testDatabase.database
      .selectFrom('template_version')
      .select(['tv_id', 'version_no', 'status'])
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('template_id', '=', SEED_IDS.template)
      .where('status', '=', 'PUBLISHED')
      .orderBy('version_no', 'desc')
      .executeTakeFirstOrThrow())
      .resolves.toEqual({ tv_id: demoV2Id, version_no: 2, status: 'PUBLISHED' });
  });

  it('round-trips an authored band document and publishes identical binding semantics', async () => {
    await testDatabase.database.insertInto('template').values({
      template_id: BAND_TEMPLATE_ID,
      tenant_id: SEED_IDS.tenant,
      code: 'VERSION_BAND_TEMPLATE',
      name: 'Version band template',
    }).execute();
    await testDatabase.database.insertInto('template_version').values({
      tv_id: BAND_SOURCE_VERSION_ID,
      template_id: BAND_TEMPLATE_ID,
      tenant_id: SEED_IDS.tenant,
      version_no: 1,
      status: 'DRAFT',
      workbook_file_id: null,
      published_at: null,
      published_by: null,
    }).execute();

    const sourceDocument = bandDocument();
    await application.publish(BAND_SOURCE_VERSION_ID, sourceDocument);
    const source = await PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant)
      .getTemplateVersion(BAND_SOURCE_VERSION_ID);
    expect(source?.authoredDocumentFileId).toBeTruthy();
    expect(source?.authoredDocumentFileId).not.toBe(source?.workbookFileId);
    const stored = await fileStore.readJson(source!.authoredDocumentFileId!);

    const created = await application.createVersion(BAND_TEMPLATE_ID, {
      sourceVersionId: BAND_SOURCE_VERSION_ID,
    });
    expect(created.document).toEqual(stored);
    expect(created.document.bands).toHaveLength(1);

    await application.publish(created.tvId, created.document);
    expect(await bindingRows(testDatabase.database, created.tvId))
      .toEqual(await bindingRows(testDatabase.database, BAND_SOURCE_VERSION_ID));
  });

  it('does not move a draft submission when a new template version is published', async () => {
    const after = await testDatabase.database
      .selectFrom('submission')
      .select(['tv_id', 'state', 'version_no', 'is_current'])
      .where('submission_id', '=', SEED_IDS.submissions.unitA)
      .executeTakeFirstOrThrow();
    const cellsAfter = await testDatabase.database
      .selectFrom('submission_cell_value')
      .select(['sheet_name', 'cell_ref', 'raw_value', 'value_type'])
      .where('submission_id', '=', SEED_IDS.submissions.unitA)
      .orderBy('sheet_name')
      .orderBy('cell_ref')
      .execute();

    expect(after).toEqual(draftBeforeVersioning);
    expect(cellsAfter).toEqual(draftCellsBeforeVersioning);
  });

  it('refuses a second open draft for the same template with the existing draft located', async () => {
    const first = await application.createVersion(SEED_IDS.template, {
      sourceVersionId: demoV2Id,
    });

    await expect(application.createVersion(SEED_IDS.template, {
      sourceVersionId: demoV2Id,
    })).rejects.toMatchObject({
      code: 'TEMPLATE_DRAFT_EXISTS',
      params: expect.objectContaining({
        templateId: SEED_IDS.template,
        existingDraftTvId: expect.any(String),
      }),
    });

    const drafts = await testDatabase.database
      .selectFrom('template_version')
      .select('tv_id')
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('template_id', '=', SEED_IDS.template)
      .where('status', '=', 'DRAFT')
      .execute();
    expect(drafts).toEqual([{ tv_id: first.tvId }]);
  });

  it('refuses publishing both published and retired versions', async () => {
    const source = await PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant)
      .getTemplateVersion(SEED_IDS.templateVersion);
    const published = await testDatabase.database
      .selectFrom('template_version')
      .select('tv_id')
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('template_id', '=', SEED_IDS.template)
      .where('status', '=', 'PUBLISHED')
      .where('tv_id', '=', demoV2Id)
      .executeTakeFirstOrThrow();

    await expect(application.publish(SEED_IDS.templateVersion, {
      sheets: [],
      bindings: [],
    })).rejects.toMatchObject({ code: 'TEMPLATE_VERSION_NOT_DRAFT' });
    await expect(application.publish(published.tv_id, {
      sheets: [],
      bindings: [],
    })).rejects.toMatchObject({ code: 'TEMPLATE_VERSION_NOT_DRAFT' });
    expect(source?.status).toBe('RETIRED');
  });

  // Every other case here publishes a v2 that is a byte copy of v1, so a
  // resolution that leaked from the submission's pinned version to "the current
  // published one" would produce identical numbers and stay green. This one
  // publishes a version that computes differently and asserts the approved
  // figures do not move.
  it('does not move approved v1 figures when a later version computes differently', async () => {
    const generator = new XlsxExportGenerator(
      {
        listTenantIds: async () => [SEED_IDS.tenant],
        forTenant: (tenantId) => new PostgresSubmissionRepository(testDatabase.database, tenantId),
      },
      fileStore,
      (await import('@tide/calc-engine')).createCalcEngine,
    );
    const before = exportedFigureCells(await generator.generate({
      tenantId: SEED_IDS.tenant,
      submissionId: SEED_IDS.submissions.unitC,
    }));

    // An earlier case in this file deliberately leaves an open draft behind.
    await testDatabase.database
      .deleteFrom('template_version')
      .where('template_id', '=', SEED_IDS.template)
      .where('status', '=', 'DRAFT')
      .execute();

    const created = await application.createVersion(SEED_IDS.template, {
      sourceVersionId: demoV2Id,
    });
    const changed = JSON.parse(JSON.stringify(created.document));
    let touched = 0;
    for (const sheet of changed.sheets ?? []) {
      for (const cell of sheet.cells ?? []) {
        if (cell.formula === 'B4+B25') { cell.formula = 'B4+B12'; touched += 1; }
      }
    }
    expect(touched).toBe(1);
    await application.publish(created.tvId, changed);

    const v3Export = exportedFigureCells(await generator.generate({
      tenantId: SEED_IDS.tenant,
      submissionId: SEED_IDS.submissions.unitC,
    }));
    expect(v3Export).toEqual(before);
  }, 60_000);

});
