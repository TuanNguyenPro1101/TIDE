import { describe, expect, it, afterAll, beforeAll } from 'vitest';
import { sql } from 'kysely';
import { SEED_IDS } from '@tide/db';
import { createCalcEngine } from '@tide/calc-engine';
import {
  publishTemplateRequestSchema,
  type PublishTemplateRequest,
} from '@tide/shared';

import manualDocument from './fixtures/manual-template-10x6x2.json';
import { BindingService, PublishValidationError } from '../src/binding/binding.service';
import { expandBindingBands } from '../src/binding/bands';
import { registerIndicatorComponents } from '../src/binding/component-registry.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import type { BindingRepository, PublishWorkbookDocument } from '../src/binding/types';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { PostgresSubmissionRepositoryFactory } from '../src/data/submission.repository';
import { DEMO_WORKBOOK, publishDemoWorkbook } from '../src/demo/publish';
import { RequestContextProvider } from '../src/http/request-context';
import { TemplatePublishApplicationService } from '../src/template-publish/application.service';
import { SubmissionApplicationService } from '../src/submission/application.service';
import { SubmissionController } from '../src/submission/submission.controller';
import type { TestDatabase } from './support/test-database';
import { createTestDatabase } from './support/test-database';

const MANUAL_TEMPLATE_ID = '00000000-0000-4000-8000-000000002001';
const MANUAL_TEMPLATE_VERSION_ID = '00000000-0000-4000-8000-000000002002';
const FAILED_TEMPLATE_VERSION_ID = '00000000-0000-4000-8000-000000002003';
const WRITTEN_TEMPLATE_VERSION_ID = '00000000-0000-4000-8000-000000002004';
const REGISTRY_TEMPLATE_ID = '00000000-0000-4000-8000-000000002005';
const REGISTRY_BOOTSTRAP_VERSION_ID = '00000000-0000-4000-8000-000000002006';
const REGISTRY_DIVERGENT_VERSION_ID = '00000000-0000-4000-8000-000000002007';
const BAND_TEMPLATE_VERSION_ID = '00000000-0000-4000-8000-000000002008';
const BAND_OVERLAP_VERSION_ID = '00000000-0000-4000-8000-000000002009';
const BAND_COMPONENT_VERSION_ID = '00000000-0000-4000-8000-00000000200a';
const BAND_OWNER_VERSION_ID = '00000000-0000-4000-8000-00000000200b';
const BAND_CURRENCY_VERSION_ID = '00000000-0000-4000-8000-00000000200c';
const BAND_INVALID_CURRENCY_VERSION_ID = '00000000-0000-4000-8000-00000000200d';
const BAND_PERIOD_GRAIN_VERSION_ID = '00000000-0000-4000-8000-00000000200e';
const BAND_PERIOD_GRAIN_HTTP_VERSION_ID = '00000000-0000-4000-8000-00000000200f';
const REGISTRY_BOOTSTRAP_INDICATOR_ID = '00000000-0000-4000-8000-000000002201';
const MANUAL_INDICATOR_IDS = Array.from(
  { length: 10 },
  (_, index) => `00000000-0000-4000-8000-00000000210${(index + 1).toString(16)}`,
);
const PERIOD_GRAIN_HTTP_SUBMISSION_ID = '00000000-0000-4000-8000-00000000230a';
const PERIOD_GRAIN_HTTP_FACT_ID = '00000000-0000-4000-8000-00000000230b';

const registryWorkbook = {
  sheets: [{
    name: 'RegistryForm',
    cells: [{ addr: { sheet: 'RegistryForm', row: 0, col: 0 }, value: null }],
  }],
} as const;

function registryBinding(componentKey: string) {
  return {
    sheetName: 'RegistryForm',
    cellRef: 'A1',
    direction: 'READ' as const,
    indicatorId: REGISTRY_BOOTSTRAP_INDICATOR_ID,
    dimTupleId: SEED_IDS.emptyTuple,
    periodOffset: 0,
    entityScope: 'SELF' as const,
    inputMode: 'INPUT_ONLY' as const,
    sourceType: 'INPUT' as const,
    componentKey,
  };
}

function uuid(value: string) {
  return sql.raw(`'${value}'::uuid`);
}

async function countRows(
  database: TestDatabase['database'],
  table: 'cell_binding' | 'platform_call',
  tvId: string,
): Promise<number> {
  const result = await sql<{ count: string }>`
    SELECT count(*)::text AS count
      FROM ${sql.raw(table)}
     WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
       AND tv_id = ${uuid(tvId)}
  `.execute(database);
  return Number(result.rows[0]?.count ?? '0');
}

const bindingComparisonColumns = [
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
] as const;

async function bindingRows(
  database: TestDatabase['database'],
  tvId: string,
) {
  return database
    .selectFrom('cell_binding')
    .select(bindingComparisonColumns)
    .where('tenant_id', '=', SEED_IDS.tenant)
    .where('tv_id', '=', tvId)
    .orderBy('sheet_name')
    .orderBy('cell_ref')
    .execute();
}

function manualBand(indicatorIds = MANUAL_INDICATOR_IDS) {
  return {
    sheetName: 'ManualForm',
    anchorCellRef: 'B2',
    direction: 'READ' as const,
    indicatorId: indicatorIds[0]!,
    dimTupleId: SEED_IDS.emptyTuple,
    periodOffset: 0,
    entityScope: 'SELF' as const,
    inputMode: 'INPUT_ONLY' as const,
    sourceType: null,
    componentKey: null,
    currencyCode: null,
    axes: [
      { direction: 'ROW' as const, field: 'indicatorId' as const, values: indicatorIds },
      { direction: 'COLUMN' as const, field: 'periodOffset' as const, values: [0, -1, -2, -3, -4, -5] },
      { direction: 'COLUMN' as const, field: 'currencyCode' as const, values: [null, null] },
    ],
  };
}

function bandRequest(overrides: Record<string, unknown> = {}): PublishTemplateRequest {
  return publishTemplateRequestSchema.parse({
    sheets: manualDocument.sheets,
    bands: [manualBand()],
    workbookFileId: 'manual-template-10x6x2',
    ...overrides,
  });
}

function applicationFor(
  database: TestDatabase['database'],
  fileStore: InMemoryWorkbookFileStore,
) {
  return new TemplatePublishApplicationService(
    new RequestContextProvider({
      tideContext: {
        tenantId: SEED_IDS.tenant,
        actor: { userId: 'spike-author', entityId: SEED_IDS.parent },
        roleCode: 'PARENT_APPROVER',
      },
    }),
    { forTenant: (tenantId) => PostgresBindingRepository.fromDatabase(database, tenantId) },
    fileStore,
  );
}

function failingAfterWrites(root: PostgresBindingRepository): BindingRepository {
  const wrapped = Object.create(root) as BindingRepository;
  wrapped.withTransaction = async (callback) => root.withTransaction(async (transaction) => {
    const failing = Object.create(transaction) as BindingRepository;
    failing.publishTemplateVersion = async () => {
      throw new Error('forced publish failure after binding writes');
    };
    return callback(failing);
  });
  return wrapped;
}

describe('template publish spike against seeded PostgreSQL', () => {
  let testDatabase: TestDatabase;
  let request: PublishTemplateRequest;
  let repository: PostgresBindingRepository;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    repository = PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant);
    request = publishTemplateRequestSchema.parse(manualDocument);

    await testDatabase.database.insertInto('indicator').values(MANUAL_INDICATOR_IDS.map((indicatorId, index) => ({
      indicator_id: indicatorId,
      tenant_id: SEED_IDS.tenant,
      code: `SPIKE_IND_${String(index + 1).padStart(2, '0')}`,
      name: `Indicator ${String(index + 1).padStart(2, '0')}`,
      parent_id: null,
      agg_method: 'SUM',
      input_mode: 'INPUT_ONLY',
      value_type: 'MONEY',
      unit: 'VND',
      sign_convention: 'NATURAL',
    }))).execute();
    await testDatabase.database.insertInto('indicator').values({
      indicator_id: REGISTRY_BOOTSTRAP_INDICATOR_ID,
      tenant_id: SEED_IDS.tenant,
      code: 'REGISTRY_BOOTSTRAP',
      name: 'Registry bootstrap indicator',
      parent_id: null,
      agg_method: 'SUM',
      input_mode: 'INPUT_ONLY',
      value_type: 'MONEY',
      unit: 'VND',
      sign_convention: 'NATURAL',
    }).execute();
    await testDatabase.database.insertInto('template').values({
      template_id: MANUAL_TEMPLATE_ID,
      tenant_id: SEED_IDS.tenant,
      code: 'MANUAL_SPIKE',
      name: 'Manual form spike',
    }).execute();
    await testDatabase.database.insertInto('template_version').values([
      {
        tv_id: MANUAL_TEMPLATE_VERSION_ID,
        template_id: MANUAL_TEMPLATE_ID,
        tenant_id: SEED_IDS.tenant,
        version_no: 1,
        status: 'DRAFT',
        workbook_file_id: null,
        published_at: null,
        published_by: null,
      },
      {
        tv_id: FAILED_TEMPLATE_VERSION_ID,
        template_id: MANUAL_TEMPLATE_ID,
        tenant_id: SEED_IDS.tenant,
        version_no: 2,
        status: 'DRAFT',
        workbook_file_id: null,
        published_at: null,
        published_by: null,
      },
      {
        tv_id: WRITTEN_TEMPLATE_VERSION_ID,
        template_id: MANUAL_TEMPLATE_ID,
        tenant_id: SEED_IDS.tenant,
        version_no: 3,
        status: 'DRAFT',
        workbook_file_id: null,
        published_at: null,
        published_by: null,
      },
      {
        tv_id: BAND_TEMPLATE_VERSION_ID,
        template_id: MANUAL_TEMPLATE_ID,
        tenant_id: SEED_IDS.tenant,
        version_no: 4,
        status: 'DRAFT',
        workbook_file_id: null,
        published_at: null,
        published_by: null,
      },
      {
        tv_id: BAND_OVERLAP_VERSION_ID,
        template_id: MANUAL_TEMPLATE_ID,
        tenant_id: SEED_IDS.tenant,
        version_no: 5,
        status: 'DRAFT',
        workbook_file_id: null,
        published_at: null,
        published_by: null,
      },
      {
        tv_id: BAND_COMPONENT_VERSION_ID,
        template_id: MANUAL_TEMPLATE_ID,
        tenant_id: SEED_IDS.tenant,
        version_no: 6,
        status: 'DRAFT',
        workbook_file_id: null,
        published_at: null,
        published_by: null,
      },
      {
        tv_id: BAND_OWNER_VERSION_ID,
        template_id: MANUAL_TEMPLATE_ID,
        tenant_id: SEED_IDS.tenant,
        version_no: 7,
        status: 'DRAFT',
        workbook_file_id: null,
        published_at: null,
        published_by: null,
      },
      {
        tv_id: BAND_CURRENCY_VERSION_ID,
        template_id: MANUAL_TEMPLATE_ID,
        tenant_id: SEED_IDS.tenant,
        version_no: 8,
        status: 'DRAFT',
        workbook_file_id: null,
        published_at: null,
        published_by: null,
      },
      {
        tv_id: BAND_INVALID_CURRENCY_VERSION_ID,
        template_id: MANUAL_TEMPLATE_ID,
        tenant_id: SEED_IDS.tenant,
        version_no: 9,
        status: 'DRAFT',
        workbook_file_id: null,
        published_at: null,
        published_by: null,
      },
      {
        tv_id: BAND_PERIOD_GRAIN_VERSION_ID,
        template_id: MANUAL_TEMPLATE_ID,
        tenant_id: SEED_IDS.tenant,
        version_no: 10,
        status: 'DRAFT',
        workbook_file_id: null,
        authored_document_file_id: null,
        published_at: null,
        published_by: null,
      },
      {
        tv_id: BAND_PERIOD_GRAIN_HTTP_VERSION_ID,
        template_id: MANUAL_TEMPLATE_ID,
        tenant_id: SEED_IDS.tenant,
        version_no: 11,
        status: 'DRAFT',
        workbook_file_id: null,
        authored_document_file_id: null,
        published_at: null,
        published_by: null,
      },
    ]).execute();
    await testDatabase.database.insertInto('indicator_component').values({
      tenant_id: SEED_IDS.tenant,
      indicator_id: MANUAL_INDICATOR_IDS[0]!,
      component_key: 'registered-band-component',
      name: 'registered-band-component',
    }).execute();
    await testDatabase.database.insertInto('template').values({
      template_id: REGISTRY_TEMPLATE_ID,
      tenant_id: SEED_IDS.tenant,
      code: 'REGISTRY_SPIKE',
      name: 'Registry spike',
    }).execute();
    await testDatabase.database.insertInto('template_version').values([
      {
        tv_id: REGISTRY_BOOTSTRAP_VERSION_ID,
        template_id: REGISTRY_TEMPLATE_ID,
        tenant_id: SEED_IDS.tenant,
        version_no: 1,
        status: 'DRAFT',
        workbook_file_id: null,
        published_at: null,
        published_by: null,
      },
      {
        tv_id: REGISTRY_DIVERGENT_VERSION_ID,
        template_id: REGISTRY_TEMPLATE_ID,
        tenant_id: SEED_IDS.tenant,
        version_no: 2,
        status: 'DRAFT',
        workbook_file_id: null,
        published_at: null,
        published_by: null,
      },
    ]).execute();
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('publishes the hand-authored 10x6x2 document through the request context', async () => {
    const fileStore = new InMemoryWorkbookFileStore(new Map([
      ['manual-template-10x6x2', manualDocument],
    ]));
    const application = new TemplatePublishApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId: 'spike-author', entityId: SEED_IDS.parent },
          roleCode: 'PARENT_APPROVER',
        },
      }),
      { forTenant: (tenantId) => PostgresBindingRepository.fromDatabase(testDatabase.database, tenantId) },
      fileStore,
    );

    await expect(application.publish(MANUAL_TEMPLATE_VERSION_ID, request)).resolves.toEqual({
      tvId: MANUAL_TEMPLATE_VERSION_ID,
      status: 'PUBLISHED',
      workbookFileId: 'manual-template-10x6x2',
      bindingCount: 120,
      platformCallCount: 0,
    });
    expect(await countRows(testDatabase.database, 'cell_binding', MANUAL_TEMPLATE_VERSION_ID)).toBe(120);
    expect(await countRows(testDatabase.database, 'platform_call', MANUAL_TEMPLATE_VERSION_ID)).toBe(0);

    const version = await testDatabase.database
      .selectFrom('template_version')
      .select(['published_by', 'tenant_id'])
      .where('tv_id', '=', MANUAL_TEMPLATE_VERSION_ID)
      .executeTakeFirstOrThrow();
    expect(version).toEqual({ published_by: 'spike-author', tenant_id: SEED_IDS.tenant });
  });

  it('writes and reads the workbook when no workbookFileId is supplied', async () => {
    const fileStore = new InMemoryWorkbookFileStore();
    const requestWithoutFileId = publishTemplateRequestSchema.parse({
      ...request,
      bindings: request.bindings?.map((binding, index) => {
        const withoutId = { ...binding };
        delete withoutId.bindingId;
        if (index === 0) {
          withoutId.currencyCode = 'USD';
        }
        return withoutId;
      }),
    });
    delete requestWithoutFileId.workbookFileId;
    const application = new TemplatePublishApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId: 'spike-author', entityId: SEED_IDS.parent },
          roleCode: 'PARENT_APPROVER',
        },
      }),
      { forTenant: (tenantId) => PostgresBindingRepository.fromDatabase(testDatabase.database, tenantId) },
      fileStore,
    );

    const result = await application.publish(WRITTEN_TEMPLATE_VERSION_ID, requestWithoutFileId);

    expect(result.workbookFileId).toMatch(/^workbook-/);
    await expect(fileStore.readJson(result.workbookFileId)).resolves.toEqual({
      sheets: manualDocument.sheets,
    });
    const declared = requestWithoutFileId.bindings?.[0];
    const persistedBinding = await testDatabase.database
      .selectFrom('cell_binding')
      .select('currency_code')
      .where('tv_id', '=', WRITTEN_TEMPLATE_VERSION_ID)
      .where('sheet_name', '=', declared!.sheetName)
      .where('cell_ref', '=', declared!.cellRef)
      .executeTakeFirstOrThrow();
    expect(persistedBinding.currency_code).toBe('USD');
  });

  it('expands the 10x6x2 band to the same persisted bindings as the manual document', async () => {
    const fileStore = new InMemoryWorkbookFileStore(new Map([
      ['manual-template-10x6x2', manualDocument],
    ]));
    const result = await applicationFor(testDatabase.database, fileStore).publish(
      BAND_TEMPLATE_VERSION_ID,
      bandRequest(),
    );

    expect(result.bindingCount).toBe(120);
    expect(await bindingRows(testDatabase.database, BAND_TEMPLATE_VERSION_ID))
      .toEqual(await bindingRows(testDatabase.database, MANUAL_TEMPLATE_VERSION_ID));
  });

  it('persists periodGrain from an authored band and returns NULL for an omitted field', async () => {
    const fileStore = new InMemoryWorkbookFileStore(new Map([
      ['manual-template-10x6x2', manualDocument],
    ]));
    const requestWithGrain = publishTemplateRequestSchema.parse({
      ...bandRequest(),
      bands: [{ ...manualBand(), periodGrain: 'MONTH' }],
    });
    await applicationFor(testDatabase.database, fileStore).publish(
      BAND_PERIOD_GRAIN_VERSION_ID,
      requestWithGrain,
    );

    const persisted = await PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant)
      .getBindings(BAND_PERIOD_GRAIN_VERSION_ID, SEED_IDS.tenant);
    expect(persisted).toHaveLength(120);
    expect(new Set(persisted.map((binding) => binding.periodGrain))).toEqual(new Set(['MONTH']));
    expect((await repository.getBindings(MANUAL_TEMPLATE_VERSION_ID, SEED_IDS.tenant))[0]?.periodGrain)
      .toBeNull();
  });

  it('carries persisted MONTH through the real application and materialised HTTP response', async () => {
    const fileStore = new InMemoryWorkbookFileStore(new Map([
      ['manual-template-10x6x2', manualDocument],
    ]));
    const requestWithOneMonthlyBinding = publishTemplateRequestSchema.parse({
      ...bandRequest(),
      bands: [{
        ...manualBand([MANUAL_INDICATOR_IDS[0]!]),
        periodGrain: 'MONTH',
        axes: [{ direction: 'COLUMN', field: 'periodOffset', values: [0] }],
      }],
    });
    await applicationFor(testDatabase.database, fileStore).publish(
      BAND_PERIOD_GRAIN_HTTP_VERSION_ID,
      requestWithOneMonthlyBinding,
    );

    await sql`
      INSERT INTO submission (
        submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id,
        state, kind, version_no, is_current
      ) VALUES (
        ${uuid(PERIOD_GRAIN_HTTP_SUBMISSION_ID)}, ${uuid(SEED_IDS.tenant)},
        ${uuid(BAND_PERIOD_GRAIN_HTTP_VERSION_ID)}, ${uuid(SEED_IDS.unitC)},
        ${uuid(SEED_IDS.quarters[0])}, ${uuid(SEED_IDS.scenarioPlan)},
        'DRAFT', 'UNIT', 1, TRUE
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
        dim_tuple_id, fiscal_year, source_type, component_key, value_num,
        currency_code, valid_from, created_by, submission_id, snapshot_id, reason
      ) VALUES (
        ${uuid(PERIOD_GRAIN_HTTP_FACT_ID)}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.unitC)},
        ${uuid(SEED_IDS.months[0])}, ${uuid(MANUAL_INDICATOR_IDS[0]!)}, ${uuid(SEED_IDS.scenarioPlan)},
        ${uuid(SEED_IDS.emptyTuple)}, 2026, 'INPUT', 'http-month', '7301', 'VND',
        TIMESTAMPTZ '2026-01-15 08:00:00+00', 'm5a-http-fixture', NULL, NULL, NULL
      )
    `.execute(testDatabase.database);

    const context = new RequestContextProvider({
      tideContext: {
        tenantId: SEED_IDS.tenant,
        actor: { userId: 'm5a-http-reader', entityId: SEED_IDS.unitC },
        roleCode: 'TEST',
      },
    });
    const application = new SubmissionApplicationService(
      context,
      new PostgresSubmissionRepositoryFactory(testDatabase.database),
      fileStore,
      createCalcEngine,
    );
    const response = await new SubmissionController(application, context).detail(PERIOD_GRAIN_HTTP_SUBMISSION_ID);
    const monthlyCell = response.workbook.sheets
      .flatMap((sheet) => sheet.cells)
      .find((cell) => cell.addr.sheet === 'ManualForm' && cell.addr.row === 1 && cell.addr.col === 1);

    expect(monthlyCell).toMatchObject({
      value: 7301,
      binding: expect.objectContaining({ periodGrain: 'MONTH' }),
    });
  }, 60_000);

  it('measures one band and at most twelve authored UUIDs for the R1 shape', () => {
    const authoredBand = manualBand();
    const manualAuthoredUuids = new Set([
      ...(request.bindings ?? []).flatMap((binding) => binding.bindingId ? [binding.bindingId] : []),
      ...(request.bindings ?? []).map((binding) => binding.indicatorId),
      ...(request.bindings ?? []).map((binding) => binding.dimTupleId),
    ]);
    const authoredUuids = new Set([
      BAND_TEMPLATE_VERSION_ID,
      authoredBand.dimTupleId,
      ...authoredBand.axes
        .filter((axis) => axis.field === 'indicatorId')
        .flatMap((axis) => axis.values),
    ]);

    expect(request.bindings).toHaveLength(120);
    expect(manualAuthoredUuids.size).toBe(131);
    expect([authoredBand]).toHaveLength(1);
    expect(authoredUuids.size).toBe(12);
    expect(expandBindingBands([authoredBand]).bindings).toHaveLength(120);
  });

  it('rejects overlapping bands with both locations and writes no rows', async () => {
    const overlapping = publishTemplateRequestSchema.parse({
      sheets: manualDocument.sheets,
      bands: [manualBand(), { ...manualBand([MANUAL_INDICATOR_IDS[1]!]), anchorCellRef: 'B2' }],
      workbookFileId: 'manual-template-10x6x2',
    });
    const service = new BindingService(
      repository,
      new InMemoryWorkbookFileStore(new Map([['manual-template-10x6x2', manualDocument]])),
    );
    let failure: PublishValidationError | undefined;
    try {
      await service.publish({
        tvId: BAND_OVERLAP_VERSION_ID,
        workbook: overlapping,
        publishedBy: 'spike-author',
      });
    } catch (error) {
      failure = error as PublishValidationError;
    }

    expect(failure).toBeInstanceOf(PublishValidationError);
    expect(failure?.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'BINDING_BAND_OVERLAP',
        cellRef: 'B2',
        params: expect.objectContaining({
          firstBand: 'band[0]',
          secondBand: 'band[1]',
        }),
      }),
    ]));
    expect(await countRows(testDatabase.database, 'cell_binding', BAND_OVERLAP_VERSION_ID)).toBe(0);
    expect(await countRows(testDatabase.database, 'platform_call', BAND_OVERLAP_VERSION_ID)).toBe(0);
  });

  it('sends an expanded unregistered component through the existing registry validator', async () => {
    const invalidComponent = publishTemplateRequestSchema.parse({
      sheets: manualDocument.sheets,
      bands: [{
        ...manualBand([MANUAL_INDICATOR_IDS[0]!]),
        componentKey: 'unregistered-band-component',
        sourceType: 'INPUT',
      }],
      workbookFileId: 'manual-template-10x6x2',
    });
    const service = new BindingService(
      repository,
      new InMemoryWorkbookFileStore(new Map([['manual-template-10x6x2', manualDocument]])),
    );

    await expect(service.publish({
      tvId: BAND_COMPONENT_VERSION_ID,
      workbook: invalidComponent,
      publishedBy: 'spike-author',
    })).rejects.toMatchObject({
      issues: expect.arrayContaining([
        expect.objectContaining({
          code: 'BINDING_COMPONENT_UNREGISTERED',
          params: expect.objectContaining({
            registeredComponents: ['registered-band-component'],
          }),
        }),
      ]),
    });
    expect(await countRows(testDatabase.database, 'cell_binding', BAND_COMPONENT_VERSION_ID)).toBe(0);
  });

  it('sends a fact owner at a negative offset through the existing coordinate validator', async () => {
    const invalidOwner = publishTemplateRequestSchema.parse({
      sheets: manualDocument.sheets,
      bands: [{
        ...manualBand([MANUAL_INDICATOR_IDS[0]!]),
        direction: 'WRITE',
        componentKey: 'registered-band-component',
        sourceType: 'INPUT',
        axes: [{ direction: 'COLUMN', field: 'periodOffset', values: [-1] }],
      }],
      workbookFileId: 'manual-template-10x6x2',
    });
    const service = new BindingService(
      repository,
      new InMemoryWorkbookFileStore(new Map([['manual-template-10x6x2', manualDocument]])),
    );

    await expect(service.publish({
      tvId: BAND_OWNER_VERSION_ID,
      workbook: invalidOwner,
      publishedBy: 'spike-author',
    })).rejects.toMatchObject({
      issues: expect.arrayContaining([
        expect.objectContaining({ code: 'BINDING_FACT_OWNER_COORDINATE_INVALID', cellRef: 'B2' }),
      ]),
    });
    expect(await countRows(testDatabase.database, 'cell_binding', BAND_OWNER_VERSION_ID)).toBe(0);
  });

  it('expands and persists each currency axis value at its own cell', async () => {
    const currencyBand = publishTemplateRequestSchema.parse({
      sheets: manualDocument.sheets,
      bands: [{
        ...manualBand([MANUAL_INDICATOR_IDS[0]!]),
        currencyCode: 'VND',
        axes: [{ direction: 'COLUMN', field: 'currencyCode', values: ['VND', 'USD'] }],
      }],
      workbookFileId: 'manual-template-10x6x2',
    });
    const service = new BindingService(
      repository,
      new InMemoryWorkbookFileStore(new Map([['manual-template-10x6x2', manualDocument]])),
    );

    await service.publish({
      tvId: BAND_CURRENCY_VERSION_ID,
      workbook: currencyBand,
      publishedBy: 'spike-author',
    });

    const persisted = await testDatabase.database
      .selectFrom('cell_binding')
      .select(['cell_ref', 'currency_code'])
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('tv_id', '=', BAND_CURRENCY_VERSION_ID)
      .orderBy('cell_ref')
      .execute();
    expect(persisted).toEqual([
      { cell_ref: 'B2', currency_code: 'VND' },
      { cell_ref: 'C2', currency_code: 'USD' },
    ]);
  });

  it('rejects an axis currency the tenant does not have through the binding FK', async () => {
    const invalidCurrencyBand = publishTemplateRequestSchema.parse({
      sheets: manualDocument.sheets,
      bands: [{
        ...manualBand([MANUAL_INDICATOR_IDS[0]!]),
        currencyCode: 'VND',
        axes: [{ direction: 'COLUMN', field: 'currencyCode', values: ['VND', 'EUR'] }],
      }],
      workbookFileId: 'manual-template-10x6x2',
    });
    const service = new BindingService(
      repository,
      new InMemoryWorkbookFileStore(new Map([['manual-template-10x6x2', manualDocument]])),
    );

    await expect(service.publish({
      tvId: BAND_INVALID_CURRENCY_VERSION_ID,
      workbook: invalidCurrencyBand,
      publishedBy: 'spike-author',
    })).rejects.toMatchObject({
      code: '23503',
      constraint: 'cell_binding_currency_tenant_fk',
    });
    expect(await countRows(testDatabase.database, 'cell_binding', BAND_INVALID_CURRENCY_VERSION_ID)).toBe(0);
    expect(await countRows(testDatabase.database, 'platform_call', BAND_INVALID_CURRENCY_VERSION_ID)).toBe(0);
  });

  it('does not guess between VND and USD facts for a binding with no currency coordinate', async () => {
    await testDatabase.database.insertInto('fact_value').values([
      {
        fact_id: '00000000-0000-4000-8000-000000003101',
        tenant_id: SEED_IDS.tenant,
        entity_id: SEED_IDS.unitA,
        period_id: SEED_IDS.months[0],
        indicator_id: MANUAL_INDICATOR_IDS[0]!,
        scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple,
        fiscal_year: 2026,
        source_type: 'INPUT',
        component_key: 'manual-coordinate',
        value_num: '100',
        currency_code: 'VND',
        valid_from: '2026-01-15T08:00:00.000Z',
        created_by: 'spike-fixture',
        submission_id: null,
        snapshot_id: null,
        reason: null,
      },
      {
        fact_id: '00000000-0000-4000-8000-000000003102',
        tenant_id: SEED_IDS.tenant,
        entity_id: SEED_IDS.unitA,
        period_id: SEED_IDS.months[0],
        indicator_id: MANUAL_INDICATOR_IDS[0]!,
        scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple,
        fiscal_year: 2026,
        source_type: 'INPUT',
        component_key: 'manual-coordinate',
        value_num: '200',
        currency_code: 'USD',
        valid_from: '2026-01-15T08:00:00.000Z',
        created_by: 'spike-fixture',
        submission_id: null,
        snapshot_id: null,
        reason: null,
      },
    ]).execute();

    const binding = (await repository.getBindings(MANUAL_TEMPLATE_VERSION_ID, SEED_IDS.tenant))
      .find((candidate) => candidate.cellRef === 'B2');
    expect(binding).toBeDefined();
    const facts = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitA,
      periodId: SEED_IDS.months[0],
      bindings: [binding!],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-01T00:00:00.000Z'),
    });
    expect(facts.map((fact) => [fact.currencyCode, fact.valueNum]).sort()).toEqual([
      ['USD', '200.000000000'],
      ['VND', '100.000000000'],
    ]);

    const fileStore = new InMemoryWorkbookFileStore(new Map([
      ['manual-template-10x6x2', manualDocument],
    ]));
    const materialised = await new BindingService(repository, fileStore).materialise({
      tvId: MANUAL_TEMPLATE_VERSION_ID,
      entityId: SEED_IDS.unitA,
      periodId: SEED_IDS.months[0],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-01T00:00:00.000Z'),
      evalContext: { today: '2026-02-01' },
    });
    expect(materialised.inputs.get('ManualForm!1:1')).toEqual({ kind: 'error', code: '#N/A' });
    expect(materialised.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'FACT_MULTIPLE_CURRENCIES',
        messageKey: 'binding.materialise.multipleCurrencies',
        params: { currencies: ['USD', 'VND'] },
      }),
    ]));
  });

  it('returns located issues without a file or partial binding/platform rows', async () => {
    let writes = 0;
    const fileStore = {
      readJson: async () => manualDocument,
      writeJson: async () => {
        writes += 1;
        return 'unexpected-write';
      },
    };
    const invalid: PublishWorkbookDocument = {
      ...manualDocument,
      bindings: [
        ...(request.bindings ?? []),
        { ...(request.bindings?.[0]!), cellRef: 'Z99' },
      ],
    };
    await expect(new BindingService(repository, fileStore).publish({
      tvId: SEED_IDS.templateVersion,
      workbook: invalid,
      publishedBy: 'spike-author',
    })).rejects.toBeInstanceOf(PublishValidationError);
    expect(writes).toBe(0);
    expect(await countRows(testDatabase.database, 'cell_binding', SEED_IDS.templateVersion)).toBe(0);
    expect(await countRows(testDatabase.database, 'platform_call', SEED_IDS.templateVersion)).toBe(0);
  });

  it('rolls back binding and platform writes when publication fails after them', async () => {
    const failed = new BindingService(
      failingAfterWrites(repository),
      new InMemoryWorkbookFileStore(),
    );
    await expect(failed.publish({
      tvId: FAILED_TEMPLATE_VERSION_ID,
      workbook: DEMO_WORKBOOK,
      publishedBy: 'spike-author',
    })).rejects.toThrow('forced publish failure');
    expect(await countRows(testDatabase.database, 'cell_binding', FAILED_TEMPLATE_VERSION_ID)).toBe(0);
    expect(await countRows(testDatabase.database, 'platform_call', FAILED_TEMPLATE_VERSION_ID)).toBe(0);
    const version = await testDatabase.database
      .selectFrom('template_version')
      .select('status')
      .where('tv_id', '=', FAILED_TEMPLATE_VERSION_ID)
      .executeTakeFirstOrThrow();
    expect(version.status).toBe('DRAFT');
  });

  it('bootstraps an indicator component on its first publish', async () => {
    await new BindingService(repository, new InMemoryWorkbookFileStore()).publish({
      tvId: REGISTRY_BOOTSTRAP_VERSION_ID,
      workbook: registryWorkbook,
      bindings: [registryBinding('registered-component')],
      publishedBy: 'registry-author',
    });

    const components = await testDatabase.database
      .selectFrom('indicator_component')
      .select(['component_key', 'name'])
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('indicator_id', '=', REGISTRY_BOOTSTRAP_INDICATOR_ID)
      .execute();
    expect(components).toEqual([{ component_key: 'registered-component', name: 'registered-component' }]);
  });

  it('adds a new component only through the deliberate registration path', async () => {
    await expect(registerIndicatorComponents(testDatabase.database, {
      tenantId: SEED_IDS.tenant,
      components: [{
        indicatorId: MANUAL_INDICATOR_IDS[1]!,
        componentKey: 'cli-component',
        name: 'CLI component',
      }],
    })).resolves.toEqual({ registered: 1 });

    const component = await testDatabase.database
      .selectFrom('indicator_component')
      .select(['component_key', 'name'])
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('indicator_id', '=', MANUAL_INDICATOR_IDS[1]!)
      .executeTakeFirstOrThrow();
    expect(component).toEqual({ component_key: 'cli-component', name: 'CLI component' });
  });

  it('rejects a divergent component spelling and names the registered keys', async () => {
    const service = new BindingService(repository, new InMemoryWorkbookFileStore());
    let failure: PublishValidationError | undefined;
    try {
      await service.publish({
        tvId: REGISTRY_DIVERGENT_VERSION_ID,
        workbook: registryWorkbook,
        bindings: [registryBinding('different-spelling')],
        publishedBy: 'registry-author',
      });
    } catch (error) {
      failure = error as PublishValidationError;
    }

    expect(failure).toBeInstanceOf(PublishValidationError);
    expect(failure?.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'BINDING_COMPONENT_UNREGISTERED',
        cellRef: 'A1',
        params: {
          indicatorId: REGISTRY_BOOTSTRAP_INDICATOR_ID,
          componentKey: 'different-spelling',
          registeredComponents: ['registered-component'],
        },
      }),
    ]));
    expect(await countRows(testDatabase.database, 'cell_binding', REGISTRY_DIVERGENT_VERSION_ID)).toBe(0);
    const components = await testDatabase.database
      .selectFrom('indicator_component')
      .select('component_key')
      .where('indicator_id', '=', REGISTRY_BOOTSTRAP_INDICATOR_ID)
      .execute();
    expect(components.map((row) => row.component_key)).toEqual(['registered-component']);
  });

  it('publishes the demo with both registered CASH_OPENING components', async () => {
    await publishDemoWorkbook(testDatabase.database, new InMemoryWorkbookFileStore());
    const components = await testDatabase.database
      .selectFrom('indicator_component')
      .select('component_key')
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('indicator_id', '=', SEED_IDS.indicators.cashOpening)
      .orderBy('component_key')
      .execute();
    expect(components.map((row) => row.component_key)).toEqual([
      'legacy-coefficient',
      'opening-balance',
    ]);
  });
});
