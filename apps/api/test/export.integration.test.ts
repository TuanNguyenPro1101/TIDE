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
    // The shared seed deliberately leaves editable forecast rows empty. Add one
    // fixture-local outflow before the approved watermark so this export guard
    // still exercises an outflow address without seeding a figure the demo user
    // is meant to type.
    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
        dim_tuple_id, fiscal_year, source_type, component_key, value_num,
        currency_code, valid_from, created_by, submission_id, snapshot_id, reason
      ) VALUES (
        ${sql.raw(`'${randomUUID()}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.unitC}'::uuid`)}, ${sql.raw(`'${SEED_IDS.januaryDays[0]}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.indicators.cashSupplierPayments}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'INPUT', 'outflow', 80000000,
        'VND', TIMESTAMPTZ '2026-01-31 07:30:00+00', 'export-fixture',
        ${sql.raw(`'${SEED_IDS.submissions.unitC}'::uuid`)}, ${sql.raw(`'${SEED_IDS.snapshot}'::uuid`)},
        'Fixture-only supplier payment before the approved watermark.'
      )
    `.execute(database);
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
    // These six semantic cells preserve the old export coverage after the row
    // move: carry, adjustment, receipt, operating net, an outflow, and closing.
    // The assertion stays on exact addresses so a stale workbook cannot pass.
    const firstCells = ['B4', 'B32', 'B7', 'B25', 'B8', 'B26'].map((address) => ({
      address,
      value: firstSheet?.[address]?.v,
      formula: firstSheet?.[address]?.f,
    }));
    expect(firstCells.map((cell) => cell.address)).toEqual(['B4', 'B32', 'B7', 'B25', 'B8', 'B26']);
    expect(firstSheet?.B4?.z).toContain('VND');
    expect(firstSheet?.B32?.z).toContain('VND');
    // The debt sheet's equivalent row asserts the rendered text as well as the
    // format, and this one must too: the founder's finding was that the cell
    // *read* differently from its neighbours, and a format string is a proxy
    // for that, not the thing itself.
    expect(firstSheet?.B33?.z).toBe('[$VND] #,##0;[$VND] -#,##0');
    expect(firstSheet?.B33?.w).toBe('VND -1,400,000,000');
    expect(firstSheet?.B4?.f).toBeUndefined();
    expect(typeof firstSheet?.B25?.v).toBe('number');
    expect(typeof firstSheet?.B26?.v).toBe('number');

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
    expect(firstSheet?.B4?.v).toBe(screen.inputs.get(cellKey({ sheet: 'Dòng tiền', row: 3, col: 1 })));
    expect(firstSheet?.B32?.v).toBe(screen.inputs.get(cellKey({ sheet: 'Dòng tiền', row: 31, col: 1 })));
    expect(firstSheet?.B7?.v).toBe(screen.inputs.get(cellKey({ sheet: 'Dòng tiền', row: 6, col: 1 })));
    expect(firstSheet?.B8?.v).toBe(screen.inputs.get(cellKey({ sheet: 'Dòng tiền', row: 7, col: 1 })));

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
    expect(['B4', 'B32', 'B7', 'B25', 'B8', 'B26'].map((address) => ({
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
      submissionRepositoryFactory,
      {} as ExportQueueService,
      new InMemoryExportFileStore(),
    );
    await expect(foreignApplication.file(exportId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  }, 60_000);

  it('keeps same-tenant exports inside the actor entity on create, status, and file', async () => {
    const submissionRepository = submissionRepositoryFactory.forTenant(SEED_IDS.tenant);
    const ownSummary = await submissionRepository.getSubmissionSummary(SEED_IDS.submissions.unitA);
    const foreignSummary = await submissionRepository.getSubmissionSummary(SEED_IDS.submissions.unitB);
    expect(ownSummary?.entityId).toBe(SEED_IDS.unitA);
    expect(foreignSummary?.entityId).toBe(SEED_IDS.unitB);

    const figures = await database
      .selectFrom('submission_cell_value')
      .select(['submission_id', 'raw_value'])
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('submission_id', 'in', [SEED_IDS.submissions.unitA, SEED_IDS.submissions.unitB])
      .where('cell_ref', '=', 'B31')
      .orderBy('submission_id')
      .execute();
    expect(figures.map((row) => [row.submission_id, row.raw_value])).toEqual([
      [SEED_IDS.submissions.unitA, '1000000000'],
      [SEED_IDS.submissions.unitB, '1600000000'],
    ]);

    const queue = { enqueue: async () => undefined } as unknown as ExportQueueService;
    const ownContext = new RequestContextProvider({
      tideContext: {
        tenantId: SEED_IDS.tenant,
        actor: { userId: 'unit-a-exporter', entityId: SEED_IDS.unitA },
        roleCode: 'UNIT_APPROVER',
      },
    });
    const ownFileStore = new InMemoryExportFileStore();
    const ownApplication = new ExportApplicationService(
      ownContext,
      exportRepositoryFactory,
      submissionRepositoryFactory,
      queue,
      ownFileStore,
    );
    const ownExport = await ownApplication.create(SEED_IDS.submissions.unitA, { format: 'XLSX' });
    expect(ownExport.submissionId).toBe(SEED_IDS.submissions.unitA);
    const ownRepository = exportRepositoryFactory.forTenant(SEED_IDS.tenant);
    await ownRepository.claimQueued(ownExport.exportId);
    const ownFileId = `${ownExport.exportId}.xlsx`;
    await ownFileStore.write(ownFileId, Buffer.from('own export'));
    await ownRepository.markDone(ownExport.exportId, ownFileId);
    await expect(ownApplication.status(ownExport.exportId)).resolves.toMatchObject({ state: 'DONE' });
    const ownFile = await ownApplication.file(ownExport.exportId);
    const ownChunks: Buffer[] = [];
    for await (const chunk of ownFile.stream) ownChunks.push(Buffer.from(chunk));
    expect(Buffer.concat(ownChunks).toString()).toBe('own export');

    const foreignExportId = randomUUID();
    const foreignExport = await exportRepositoryFactory.forTenant(SEED_IDS.tenant).create({
      exportId: foreignExportId,
      submissionId: SEED_IDS.submissions.unitB,
      format: 'XLSX',
      requestedBy: 'fixture-queue',
    });
    expect(foreignExport).toBeDefined();

    const foreignApplication = new ExportApplicationService(
      ownContext,
      exportRepositoryFactory,
      submissionRepositoryFactory,
      queue,
      new InMemoryExportFileStore(),
    );
    await expect(foreignApplication.create(SEED_IDS.submissions.unitB, { format: 'XLSX' }))
      .rejects.toMatchObject({ code: 'UNAUTHORISED' });
    await expect(foreignApplication.status(foreignExportId))
      .rejects.toMatchObject({ code: 'UNAUTHORISED' });
    await expect(foreignApplication.file(foreignExportId))
      .rejects.toMatchObject({ code: 'UNAUTHORISED' });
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
