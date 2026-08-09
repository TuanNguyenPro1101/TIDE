import { randomUUID } from 'node:crypto';

import * as XLSX from 'xlsx';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cellKey, createCalcEngine } from '@tide/calc-engine';
import { SEED_IDS, type TideDatabase } from '@tide/db';
import { sql } from 'kysely';

import { BindingService } from '../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresExportRepositoryFactory } from '../src/data/export.repository';
import { ExportApplicationService } from '../src/export/application.service';
import { InMemoryExportFileStore } from '../src/export/file-store';
import { ExportQueueService } from '../src/export/queue.service';
import { XlsxExportGenerator } from '../src/export/generator';
import { PdfExportGenerator } from '../src/export/pdf.generator';
import { RequestContextProvider } from '../src/http/request-context';
import { PostgresSubmissionRepositoryFactory } from '../src/data/submission.repository';
import { publishDemoWorkbook } from '../src/demo/publish';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const OTHER_TENANT = '00000000-0000-0000-0000-000000000099';

describe('xlsx export against seeded PostgreSQL', () => {
  let testDatabase: TestDatabase;
  let database: TideDatabase;
  let workbookFileStore: InMemoryWorkbookFileStore;
  let submissionRepositoryFactory: PostgresSubmissionRepositoryFactory;
  let exportRepositoryFactory: PostgresExportRepositoryFactory;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    database = testDatabase.database;
    workbookFileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(database, workbookFileStore);
    submissionRepositoryFactory = new PostgresSubmissionRepositoryFactory(database);
    exportRepositoryFactory = new PostgresExportRepositoryFactory(database);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('exports approved snapshot values, not a later correction, with stable addresses and numeric formulas', async () => {
    const repository = submissionRepositoryFactory.forTenant(SEED_IDS.tenant);
    const generator = new XlsxExportGenerator(
      submissionRepositoryFactory,
      workbookFileStore,
      createCalcEngine,
    );
    const first = await generator.generate({
      tenantId: SEED_IDS.tenant,
      submissionId: SEED_IDS.submissions.unitC,
    });

    const firstBook = XLSX.read(first, { type: 'buffer', cellNF: true });
    const firstSheet = firstBook.Sheets['Dòng tiền'];
    const firstCells = ['B10', 'B11', 'B12', 'B14', 'B17', 'B18'].map((address) => ({
      address,
      value: firstSheet?.[address]?.v,
      formula: firstSheet?.[address]?.f,
    }));
    expect(firstCells.map((cell) => cell.address)).toEqual(['B10', 'B11', 'B12', 'B14', 'B17', 'B18']);
    expect(firstSheet?.B10?.z).toContain('VND');
    expect(firstSheet?.B14?.f).toBeUndefined();
    expect(typeof firstSheet?.B14?.v).toBe('number');

    const detail = await repository.getSubmissionDetail(SEED_IDS.submissions.unitC);
    if (!detail?.snapshot) throw new Error('The seeded approved submission must have a snapshot.');
    const screen = await new BindingService(
      repository.bindingRepository,
      workbookFileStore,
    ).materialise({
      tvId: detail.summary.tvId,
      entityId: detail.summary.entityId,
      periodId: detail.summary.periodId,
      scenarioId: detail.summary.scenarioId,
      watermark: detail.snapshot.factWatermark,
      evalContext: detail.snapshot.evalContext,
      submissionOverlay: detail.overlay,
    });
    expect(firstSheet?.B10?.v).toBe(screen.inputs.get(cellKey({ sheet: 'Dòng tiền', row: 9, col: 1 })));
    expect(firstSheet?.B11?.v).toBe(screen.inputs.get(cellKey({ sheet: 'Dòng tiền', row: 10, col: 1 })));
    expect(firstSheet?.B12?.v).toBe(screen.inputs.get(cellKey({ sheet: 'Dòng tiền', row: 11, col: 1 })));
    expect(firstSheet?.B17?.v).toBe(screen.inputs.get(cellKey({ sheet: 'Dòng tiền', row: 16, col: 1 })));

    // This correction is at the same fact coordinate but is valid after the
    // approved watermark. A live/current query would change the export.
    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
        dim_tuple_id, fiscal_year, source_type, component_key, value_num,
        currency_code, valid_from, created_by, submission_id, snapshot_id, reason
      ) VALUES (
        ${sql.raw(`'${randomUUID()}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.unitC}'::uuid`)}, ${sql.raw(`'${SEED_IDS.januaryDays[0]}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.indicators.cashOpening}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'INPUT', 'opening-balance',
        9999999999, 'VND', TIMESTAMPTZ '2026-02-04 08:00:00+00', 'export-fixture',
        ${sql.raw(`'${SEED_IDS.submissions.unitC}'::uuid`)}, ${sql.raw(`'${SEED_IDS.snapshot}'::uuid`)}, NULL
      )
    `.execute(database);

    const second = await generator.generate({
      tenantId: SEED_IDS.tenant,
      submissionId: SEED_IDS.submissions.unitC,
    });
    const secondSheet = XLSX.read(second, { type: 'buffer', cellNF: true }).Sheets['Dòng tiền'];
    expect(['B10', 'B11', 'B12', 'B14', 'B17', 'B18'].map((address) => ({
      address,
      value: secondSheet?.[address]?.v,
      formula: secondSheet?.[address]?.f,
    }))).toEqual(firstCells);
  }, 60_000);

  it('renders a seeded approved submission as a PDF from the same snapshot path', async () => {
    const generator = new PdfExportGenerator(
      submissionRepositoryFactory,
      workbookFileStore,
      createCalcEngine,
    );
    const pdf = await generator.generate({
      tenantId: SEED_IDS.tenant,
      submissionId: SEED_IDS.submissions.unitC,
    });
    const document = await PDFDocument.load(pdf);
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe('%PDF-');
    expect(document.getPageCount()).toBeGreaterThan(0);
  }, 60_000);

  it('creates a tenant-scoped request and hides it from a foreign tenant', async () => {
    await sql`
      INSERT INTO tenant (tenant_id, code, name)
      VALUES (${sql.raw(`'${OTHER_TENANT}'::uuid`)}, 'OTHER_EXPORT', 'Other export tenant')
    `.execute(database);
    const exportId = randomUUID();
    const repository = exportRepositoryFactory.forTenant(SEED_IDS.tenant);
    const created = await repository.create({
      exportId,
      submissionId: SEED_IDS.submissions.unitC,
      format: 'XLSX',
      requestedBy: 'unit-user',
    });
    expect(created).toMatchObject({ exportId, tenantId: SEED_IDS.tenant, state: 'QUEUED' });
    expect(await exportRepositoryFactory.forTenant(OTHER_TENANT).get(exportId)).toBeUndefined();

    const claimed = await repository.claimQueued(exportId);
    expect(claimed?.state).toBe('RUNNING');
    await repository.markDone(exportId, `${exportId}.xlsx`);
    expect((await repository.get(exportId))?.state).toBe('DONE');

    const foreignApplication = new ExportApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: OTHER_TENANT,
          actor: { userId: 'other-user', entityId: 'other-entity' },
          roleCode: 'TEST',
        },
      }),
      exportRepositoryFactory,
      {} as ExportQueueService,
      new InMemoryExportFileStore(),
    );
    await expect(foreignApplication.file(exportId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  }, 60_000);

  it('selects only this tenant\'s old DONE objects and marks the row EXPIRED after deletion', async () => {
    const oldExportId = randomUUID();
    const youngExportId = randomUUID();
    const repository = exportRepositoryFactory.forTenant(SEED_IDS.tenant);
    await sql`
      INSERT INTO export_request (
        export_id, tenant_id, submission_id, format, state, file_id, requested_by, requested_at
      ) VALUES
        (${sql.raw(`'${oldExportId}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
         ${sql.raw(`'${SEED_IDS.submissions.unitC}'::uuid`)}, 'XLSX', 'DONE', 'old-retention.xlsx', 'retention-fixture', TIMESTAMPTZ '2026-07-01 00:00:00+00'),
        (${sql.raw(`'${youngExportId}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
         ${sql.raw(`'${SEED_IDS.submissions.unitC}'::uuid`)}, 'XLSX', 'DONE', 'young-retention.xlsx', 'retention-fixture', TIMESTAMPTZ '2026-08-06 00:00:00+00')
    `.execute(database);

    const cutoff = new Date('2026-08-01T00:00:00Z');
    expect(await repository.findDoneBefore(cutoff)).toEqual([
      { exportId: oldExportId, fileId: 'old-retention.xlsx' },
    ]);
    expect(await exportRepositoryFactory.forTenant(OTHER_TENANT).findDoneBefore(cutoff)).toEqual([]);

    await repository.markExpired(oldExportId);
    expect(await repository.get(oldExportId)).toMatchObject({
      state: 'EXPIRED',
      fileId: 'old-retention.xlsx',
    });
    expect(await repository.get(youngExportId)).toMatchObject({
      state: 'DONE',
      fileId: 'young-retention.xlsx',
    });
  }, 60_000);
});
