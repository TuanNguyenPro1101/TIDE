import { afterEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { PDFDocument } from 'pdf-lib';
import { sql } from 'kysely';
import { createCalcEngine } from '@tide/calc-engine';
import { SEED_IDS, type TideDatabase } from '@tide/db';

import { BindingService } from '../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import type { PublishWorkbookDocument } from '../src/binding/types';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { PostgresSubmissionRepository, PostgresSubmissionRepositoryFactory } from '../src/data/submission.repository';
import { buildPdfRenderModel, PdfExportGenerator } from '../src/export/pdf.generator';
import { XlsxExportGenerator } from '../src/export/generator';
import { ExportMaterialiser } from '../src/export/materialiser';
import { SubmissionCommitService } from '../src/submission/commit.service';
import type { DraftCellPatchInput } from '../src/submission/types';
import { createTestDatabase, type TestDatabase } from './support/test-database';

// This fixture uses a neutral sheet token. The repository rule forbids adding
// client/template names to test sources; the real demo sheet is exercised by
// the period-chain and delivery fixtures.
const SHEET = 'SHEET_A';
const WORKBOOK_FILE_ID = 'round-d-demo-workbook';
const WORKBOOK: PublishWorkbookDocument = {
  def: {
    sheets: [{
      name: SHEET,
      cells: [
        { addr: { sheet: SHEET, row: 8, col: 0 }, value: null },
        { addr: { sheet: SHEET, row: 9, col: 0 }, value: null },
        { addr: { sheet: SHEET, row: 10, col: 0 }, value: null },
        { addr: { sheet: SHEET, row: 11, col: 0 }, value: null },
        { addr: { sheet: SHEET, row: 12, col: 0 }, value: null },
        { addr: { sheet: SHEET, row: 13, col: 0 }, formula: 'B10+B11+B12-B17+B13' },
        { addr: { sheet: SHEET, row: 14, col: 0 }, value: null },
        { addr: { sheet: SHEET, row: 15, col: 0 }, value: null },
        { addr: { sheet: SHEET, row: 16, col: 0 }, value: null },
        { addr: { sheet: SHEET, row: 17, col: 0 }, formula: 'B10+B11+B12-B17' },
        { addr: { sheet: SHEET, row: 18, col: 0 }, formula: 'IF(B9="","",B9-B10)' },
        { addr: { sheet: SHEET, row: 8, col: 1 }, value: null },
        { addr: { sheet: SHEET, row: 9, col: 1 }, value: null },
        { addr: { sheet: SHEET, row: 10, col: 1 }, value: null },
        { addr: { sheet: SHEET, row: 11, col: 1 }, value: null },
        { addr: { sheet: SHEET, row: 12, col: 1 }, value: null },
        { addr: { sheet: SHEET, row: 13, col: 1 }, formula: 'B10+B11+B12-B17+B13' },
        { addr: { sheet: SHEET, row: 14, col: 1 }, value: null },
        { addr: { sheet: SHEET, row: 15, col: 1 }, value: null },
        { addr: { sheet: SHEET, row: 16, col: 1 }, value: null },
        { addr: { sheet: SHEET, row: 17, col: 1 }, formula: 'B10+B11+B12-B17' },
        { addr: { sheet: SHEET, row: 18, col: 1 }, formula: 'IF(B9="","",B9-B10)' },
      ],
    }],
  },
  bindings: [
    {
      bindingId: SEED_IDS.bindings[7], sheetName: SHEET, cellRef: 'B9', direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashOpening, dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0, entityScope: 'SELF', inputMode: 'DERIVED_PLUS_ADJUSTMENT',
      sourceType: 'INPUT', componentKey: 'opening-balance', adjustmentReason: null,
    },
    {
      bindingId: SEED_IDS.bindings[0], sheetName: SHEET, cellRef: 'B10', direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashClosing, dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: -1, entityScope: 'SELF', inputMode: 'DERIVED_ONLY',
      sourceType: null, componentKey: null,
    },
    {
      bindingId: SEED_IDS.bindings[3], sheetName: SHEET, cellRef: 'B11', direction: 'WRITE',
      indicatorId: SEED_IDS.indicators.cashOpening, dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0, entityScope: 'SELF', inputMode: 'DERIVED_PLUS_ADJUSTMENT',
      sourceType: 'ADJUSTMENT', componentKey: 'legacy-coefficient',
      adjustmentReason: 'UNVERIFIED: inherited legacy coefficient; source meaning is unknown.',
    },
    {
      bindingId: SEED_IDS.bindings[1], sheetName: SHEET, cellRef: 'B12', direction: 'WRITE',
      indicatorId: SEED_IDS.indicators.cashReceipts, dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0, entityScope: 'SELF', inputMode: 'INPUT_ONLY',
      sourceType: 'INPUT', componentKey: 'receipts',
    },
    {
      bindingId: SEED_IDS.bindings[9], sheetName: SHEET, cellRef: 'B17', direction: 'WRITE',
      indicatorId: SEED_IDS.indicators.cashPayments, dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0, entityScope: 'SELF', inputMode: 'INPUT_ONLY',
      sourceType: 'INPUT', componentKey: 'payments',
    },
    {
      bindingId: SEED_IDS.bindings[2], sheetName: SHEET, cellRef: 'B13', direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashNet, dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0, entityScope: 'PARENT', inputMode: 'DERIVED_ONLY',
      sourceType: null, componentKey: null,
    },
    {
      bindingId: SEED_IDS.bindings[4], sheetName: SHEET, cellRef: 'B14', direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashNet, dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0, entityScope: 'SELF', inputMode: 'DERIVED_ONLY',
      sourceType: 'DERIVED', componentKey: 'net-movement',
    },
    {
      bindingId: SEED_IDS.bindings[8], sheetName: SHEET, cellRef: 'B18', direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashClosing, dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0, entityScope: 'SELF', inputMode: 'DERIVED_ONLY',
      sourceType: 'DERIVED', componentKey: 'closing-balance',
    },
    {
      bindingId: SEED_IDS.bindings[5], sheetName: SHEET, cellRef: 'B15', direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashReceipts, dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0, entityScope: 'CHILDREN', inputMode: 'INPUT_ONLY',
      sourceType: null, componentKey: null,
    },
    {
      bindingId: SEED_IDS.bindings[6], sheetName: SHEET, cellRef: 'B16', direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashReceipts, dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: -1, entityScope: 'CHILDREN', inputMode: 'INPUT_ONLY',
      sourceType: null, componentKey: null,
    },
  ],
};

const ACTOR = { userId: 'round-d-unit-a', entityId: SEED_IDS.unitA } as const;

interface DemoFixture {
  readonly testDatabase: TestDatabase;
  readonly database: TideDatabase;
  readonly fileStore: InMemoryWorkbookFileStore;
}

async function createDemoFixture(): Promise<DemoFixture> {
  const testDatabase = await createTestDatabase();
  const database = testDatabase.database;
  const fileStore = new InMemoryWorkbookFileStore();
  const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
  await fileStore.writeJson(WORKBOOK.def!, WORKBOOK_FILE_ID);
  await new BindingService(repository, fileStore).publish({
    tvId: SEED_IDS.templateVersion,
    workbook: WORKBOOK,
    publishedBy: 'round-d-publisher',
    workbookFileId: WORKBOOK_FILE_ID,
    publishedAt: new Date('2026-01-21T07:00:00.000Z'),
  });

  // B10 is a non-owning carry-forward read. The current-period opening fact
  // also supplies B9 because this neutral workbook has no seeded overlay.
  await sql`
    INSERT INTO fact_value (
      fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
      dim_tuple_id, fiscal_year, source_type, component_key, value_num,
      currency_code, valid_from, created_by, submission_id, snapshot_id, reason
    ) VALUES
      (gen_random_uuid(), ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitA}::uuid,
       ${SEED_IDS.priorMonth}::uuid, ${SEED_IDS.indicators.cashClosing}::uuid,
       ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2025,
       'DERIVED', 'closing-balance', 900000000, 'VND',
       TIMESTAMPTZ '2025-12-31 08:00:00+00', 'round-d-prior-close', NULL, NULL,
       'Prior-period closing balance for the receipt/payment sensitivity fixture.'),
      (gen_random_uuid(), ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitA}::uuid,
       ${SEED_IDS.months[0]}::uuid, ${SEED_IDS.indicators.cashOpening}::uuid,
       ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2026,
       'INPUT', 'opening-balance', 800000000, 'VND',
       TIMESTAMPTZ '2026-01-01 08:00:00+00', 'round-d-opening', NULL, NULL,
       'Current-period opening balance for the receipt/payment sensitivity fixture.')
  `.execute(database);

  return { testDatabase, database, fileStore };
}

async function insertExactUnitAExportFacts(database: TideDatabase): Promise<void> {
  await sql`
    INSERT INTO fact_value (
      fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
      dim_tuple_id, fiscal_year, source_type, component_key, value_num,
      currency_code, valid_from, created_by, submission_id, snapshot_id, reason
    ) VALUES
      (gen_random_uuid(), ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitA}::uuid,
       ${SEED_IDS.priorMonth}::uuid, ${SEED_IDS.indicators.cashClosing}::uuid,
       ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2025,
       'DERIVED', 'closing-balance', 4222000000, 'VND',
       TIMESTAMPTZ '2025-12-31 08:01:00+00', 'round-d-export', NULL, NULL,
       'Exact Unit A export witness: prior closing.'),
      (gen_random_uuid(), ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitA}::uuid,
       ${SEED_IDS.months[0]}::uuid, ${SEED_IDS.indicators.cashOpening}::uuid,
       ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2026,
       'INPUT', 'opening-balance', 4222000000, 'VND',
       TIMESTAMPTZ '2026-01-01 08:01:00+00', 'round-d-export', NULL, NULL,
       'Exact Unit A export witness: current opening.')
  `.execute(database);
}

async function buildUnitAPdfModel(fixture: DemoFixture) {
  const repositoryFactory = new PostgresSubmissionRepositoryFactory(fixture.database);
  const prepared = await new ExportMaterialiser(
    repositoryFactory,
    fixture.fileStore,
  ).prepare({ tenantId: SEED_IDS.tenant, submissionId: SEED_IDS.submissions.unitA });
  const engine = await createCalcEngine();
  const session = await engine.loadWorkbook(prepared.materialised.def, prepared.materialised.inputs);
  const recalculated = await engine.recalcAll(session);
  try {
    return buildPdfRenderModel(
      prepared.detail,
      prepared.materialised,
      engine,
      session,
      recalculated,
    );
  } finally {
    engine.dispose(session);
  }
}

async function patchInputs(
  fixture: DemoFixture,
  input: { readonly receipts?: number; readonly payments?: number; readonly adjustment?: number },
  includeAdjustment = true,
): Promise<void> {
  const repository = new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant);
  const cells: DraftCellPatchInput[] = [
    { sheetName: SHEET, cellRef: 'B12', rawValue: String(input.receipts ?? 0), valueType: 'NUMBER' as const, reason: null },
    { sheetName: SHEET, cellRef: 'B17', rawValue: String(input.payments ?? 0), valueType: 'NUMBER' as const, reason: null },
  ];
  if (includeAdjustment) {
    cells.unshift({
      sheetName: SHEET,
      cellRef: 'B11',
      rawValue: String(input.adjustment ?? 0),
      valueType: 'NUMBER' as const,
      reason: 'Round D adjustment fixture input.',
    });
  }
  await repository.withTransaction((transaction) => transaction.patchDraftCells({
    submissionId: SEED_IDS.submissions.unitA,
    actor: ACTOR,
    cells,
  }));
}

async function approveWithInputs(
  fixture: DemoFixture,
  input: { readonly receipts: number; readonly payments: number; readonly adjustment?: number },
): Promise<number> {
  await patchInputs(fixture, input);
  const service = new SubmissionCommitService(
    new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant),
    fixture.fileStore,
    createCalcEngine,
  );
  await service.submit(SEED_IDS.submissions.unitA, ACTOR);
  await service.transition(SEED_IDS.submissions.unitA, ACTOR, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });
  await service.approve(SEED_IDS.submissions.unitA, ACTOR, { roleCode: 'UNIT_APPROVER' });
  const { rows: [fact] } = await sql<{ value_num: string }>`
    SELECT value_num::text
      FROM fact_value
     WHERE submission_id = ${SEED_IDS.submissions.unitA}::uuid
       AND source_type = 'DERIVED'
       AND component_key = 'closing-balance'
  `.execute(fixture.database);
  return Number(fact!.value_num);
}

describe('revised demo approval inputs against seeded PostgreSQL', () => {
  const fixtures: TestDatabase[] = [];

  afterEach(async () => {
    while (fixtures.length > 0) await fixtures.pop()!.cleanup();
  });

  it('moves closing by exactly the receipt delta', async () => {
    const firstFixture = await createDemoFixture();
    fixtures.push(firstFixture.testDatabase);
    const first = await approveWithInputs(firstFixture, { receipts: 100000000, payments: 20000000 });
    const secondFixture = await createDemoFixture();
    fixtures.push(secondFixture.testDatabase);
    const second = await approveWithInputs(secondFixture, { receipts: 450000000, payments: 20000000 });
    expect(second - first).toBe(350000000);
  }, 120_000);

  it('moves closing down by exactly the payment delta', async () => {
    const firstFixture = await createDemoFixture();
    fixtures.push(firstFixture.testDatabase);
    const first = await approveWithInputs(firstFixture, { receipts: 400000000, payments: 100000000 });
    const secondFixture = await createDemoFixture();
    fixtures.push(secondFixture.testDatabase);
    const second = await approveWithInputs(secondFixture, { receipts: 400000000, payments: 260000000 });
    expect(second - first).toBe(-160000000);
  }, 120_000);

  it('writes receipt and payment inputs as separate registered components', async () => {
    const fixture = await createDemoFixture();
    fixtures.push(fixture.testDatabase);
    await approveWithInputs(fixture, { receipts: 321000000, payments: 123000000 });
    const { rows: facts } = await sql<{
      indicator_id: string;
      source_type: string;
      component_key: string;
      value_num: string;
    }>`
      SELECT indicator_id, source_type, component_key, value_num::text
        FROM fact_value
       WHERE submission_id = ${SEED_IDS.submissions.unitA}::uuid
         AND source_type = 'INPUT'
         AND component_key IN ('receipts', 'payments')
       ORDER BY component_key
    `.execute(fixture.database);
    expect(facts).toEqual([
      { indicator_id: SEED_IDS.indicators.cashPayments, source_type: 'INPUT', component_key: 'payments', value_num: '123000000.000000000' },
      { indicator_id: SEED_IDS.indicators.cashReceipts, source_type: 'INPUT', component_key: 'receipts', value_num: '321000000.000000000' },
    ]);
    const { rows: components } = await sql<{ indicator_id: string; component_key: string }>`
      SELECT indicator_id, component_key
        FROM indicator_component
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND component_key IN ('receipts', 'payments')
       ORDER BY component_key
    `.execute(fixture.database);
    expect(components).toEqual([
      { indicator_id: SEED_IDS.indicators.cashPayments, component_key: 'payments' },
      { indicator_id: SEED_IDS.indicators.cashReceipts, component_key: 'receipts' },
    ]);
  }, 60_000);

  it('exports Unit A in the post-Round-E row order with exact numeric cells', async () => {
    const fixture = await createDemoFixture();
    fixtures.push(fixture.testDatabase);
    await insertExactUnitAExportFacts(fixture.database);
    await approveWithInputs(fixture, {
      adjustment: 100000000,
      receipts: 1000000000,
      payments: 250000000,
    });

    const repositoryFactory = new PostgresSubmissionRepositoryFactory(fixture.database);
    const xlsx = await new XlsxExportGenerator(
      repositoryFactory,
      fixture.fileStore,
      createCalcEngine,
    ).generate({ tenantId: SEED_IDS.tenant, submissionId: SEED_IDS.submissions.unitA });
    const sheet = XLSX.read(xlsx, { type: 'buffer', cellNF: true }).Sheets[SHEET];
    const addresses = ['B9', 'B10', 'B11', 'B12', 'B17', 'B18', 'B19'];
    expect(addresses.map((address) => ({ address, value: sheet?.[address]?.v }))).toEqual([
      { address: 'B9', value: 4222000000 },
      { address: 'B10', value: 4222000000 },
      { address: 'B11', value: 100000000 },
      { address: 'B12', value: 1000000000 },
      { address: 'B17', value: 250000000 },
      { address: 'B18', value: 5072000000 },
      { address: 'B19', value: 0 },
    ]);
    expect(sheet?.B17?.z).toContain('VND');

    const pdf = await new PdfExportGenerator(
      repositoryFactory,
      fixture.fileStore,
      createCalcEngine,
    ).generate({ tenantId: SEED_IDS.tenant, submissionId: SEED_IDS.submissions.unitA });
    const document = await PDFDocument.load(pdf);
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe('%PDF-');
    expect(document.getPageCount()).toBeGreaterThan(0);

    const model = await buildUnitAPdfModel(fixture);
    expect(model.provenance.map((field) => field.label)).toEqual([
      'đơn vị',
      'kỳ',
      'mã hồ sơ',
      'phiên bản',
      'mã ảnh chụp',
      'người phê duyệt',
      'thời điểm phê duyệt',
    ]);
    const b13 = model.pages[0]?.rows.find((row) => row.row === 12)?.cells.find((cell) => cell.col === 1);
    expect(b13?.text).toBe('—');
  }, 120_000);

  it('keeps a returned-and-resubmitted approval readable in cell history', async () => {
    // A resubmission leaves a second derivation_snapshot behind. The history
    // query took whichever row the scan yielded first, so it read the earlier
    // submit's snapshot: its watermark precedes the approval and its id is not
    // the one the approval pinned its facts to. Every component then fell
    // outside both branches and the provenance panel came back empty.
    const fixture = await createDemoFixture();
    fixtures.push(fixture.testDatabase);
    await patchInputs(fixture, { receipts: 200000000, payments: 50000000, adjustment: 0 });
    const repository = new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant);
    const service = new SubmissionCommitService(repository, fixture.fileStore, createCalcEngine);

    await service.submit(SEED_IDS.submissions.unitA, ACTOR);
    await service.transition(SEED_IDS.submissions.unitA, ACTOR, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });
    await service.transition(SEED_IDS.submissions.unitA, ACTOR, 'RETURNED', { roleCode: 'UNIT_APPROVER' }, 'Bổ sung căn cứ.');
    await service.submit(SEED_IDS.submissions.unitA, ACTOR);
    await service.transition(SEED_IDS.submissions.unitA, ACTOR, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });
    await service.approve(SEED_IDS.submissions.unitA, ACTOR, { roleCode: 'UNIT_APPROVER' });

    const { rows: snapshots } = await sql`
      SELECT snapshot_id
        FROM derivation_snapshot
       WHERE submission_id = ${SEED_IDS.submissions.unitA}::uuid
    `.execute(fixture.database);
    // Without two snapshots this fixture proves nothing: it would pass on the
    // arbitrary-row query it exists to catch.
    expect(snapshots.length).toBeGreaterThan(1);

    const summary = await repository.getSubmissionSummary(SEED_IDS.submissions.unitA);
    const history = await repository.getCellHistory({
      submission: summary!,
      sheetName: SHEET,
      cellRef: 'B11',
    });
    expect(history.components).toHaveLength(1);
    expect(history.components[0]).toMatchObject({
      sourceType: 'ADJUSTMENT',
      componentKey: 'legacy-coefficient',
    });
    expect(history.totalValue).toBe('0.000000000');
  }, 90_000);

  it('approves an empty adjustment without writing an adjustment fact', async () => {
    const fixture = await createDemoFixture();
    fixtures.push(fixture.testDatabase);
    await patchInputs(fixture, { receipts: 200000000, payments: 50000000 }, false);
    const service = new SubmissionCommitService(
      new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant),
      fixture.fileStore,
      createCalcEngine,
    );
    await service.submit(SEED_IDS.submissions.unitA, ACTOR);
    await service.transition(SEED_IDS.submissions.unitA, ACTOR, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });
    const result = await service.approve(SEED_IDS.submissions.unitA, ACTOR, { roleCode: 'UNIT_APPROVER' });
    expect(result.event?.toState).toBe('APPROVED');
    const { rows: adjustmentFacts } = await sql`
      SELECT fact_id
        FROM fact_value
       WHERE submission_id = ${SEED_IDS.submissions.unitA}::uuid
         AND source_type = 'ADJUSTMENT'
         AND component_key = 'legacy-coefficient'
    `.execute(fixture.database);
    expect(adjustmentFacts).toEqual([]);
  }, 60_000);
});
