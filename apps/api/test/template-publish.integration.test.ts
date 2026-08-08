import { describe, expect, it, afterAll, beforeAll } from 'vitest';
import { sql } from 'kysely';
import { SEED_IDS } from '@tide/db';
import {
  publishTemplateRequestSchema,
  type PublishTemplateRequest,
} from '@tide/shared';

import manualDocument from './fixtures/manual-template-10x6x2.json';
import { BindingService, PublishValidationError } from '../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import type { BindingRepository, PublishWorkbookDocument } from '../src/binding/types';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { DEMO_WORKBOOK } from '../src/demo/publish';
import { RequestContextProvider } from '../src/http/request-context';
import { TemplatePublishApplicationService } from '../src/template-publish/application.service';
import type { TestDatabase } from './support/test-database';
import { createTestDatabase } from './support/test-database';

const MANUAL_TEMPLATE_ID = '00000000-0000-4000-8000-000000002001';
const MANUAL_TEMPLATE_VERSION_ID = '00000000-0000-4000-8000-000000002002';
const FAILED_TEMPLATE_VERSION_ID = '00000000-0000-4000-8000-000000002003';
const WRITTEN_TEMPLATE_VERSION_ID = '00000000-0000-4000-8000-000000002004';
const MANUAL_INDICATOR_IDS = Array.from(
  { length: 10 },
  (_, index) => `00000000-0000-4000-8000-00000000210${(index + 1).toString(16)}`,
);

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
});
