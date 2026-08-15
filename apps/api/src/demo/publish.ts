import type { TideDatabase } from '@tide/db';
import { SEED_IDS } from '@tide/db';

import { BindingService } from '../binding/binding.service';
import type { WorkbookFileStore, PublishWorkbookDocument } from '../binding/types';
import { PostgresBindingRepository } from '../data/binding.repository';

export const DEMO_WORKBOOK_FILE_ID = 'seed-workbook-cashflow-v2';
export const DEMO_AUTHORED_DOCUMENT_FILE_ID = 'seed-authored-cashflow-v2';
export const DEMO_PUBLISHED_AT = new Date('2026-01-21T07:00:00.000Z');

/**
 * The demo is deliberately one publish document. The workbook layout and the
 * binding declarations travel together so the seed cannot grow a second,
 * hand-written coordinate system (D50).
 */
const PERIOD_OFFSETS = [0, 1, 2, 3, 4, 5];
const DEMO_SHEET = 'Dòng tiền';

function columnName(column: number): string {
  return String.fromCharCode('B'.charCodeAt(0) + column);
}

function formulaRow(row: number, formula: (column: string, previous: string | null) => string) {
  return PERIOD_OFFSETS.map((offset) => {
    const column = columnName(offset);
    const previous = offset === 0 ? null : columnName(offset - 1);
    return {
      addr: { sheet: DEMO_SHEET, row: row - 1, col: offset + 1 },
      formula: formula(column, previous),
    };
  });
}

function valueRow(row: number) {
  return PERIOD_OFFSETS.map((offset) => ({
    addr: { sheet: DEMO_SHEET, row: row - 1, col: offset + 1 },
    value: null,
  }));
}

const demoBands: NonNullable<PublishWorkbookDocument['bands']> = [
  {
    sheetName: DEMO_SHEET, anchorCellRef: 'B7', direction: 'WRITE',
    indicatorId: SEED_IDS.indicators.cashReceipts, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'INPUT_ONLY', sourceType: 'INPUT', componentKey: 'receipts',
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
  {
    // Component keys are scoped by indicator. A shared key keeps this one
    // four-row band contiguous while indicatorId remains the row identity.
    sheetName: DEMO_SHEET, anchorCellRef: 'B8', direction: 'WRITE',
    indicatorId: SEED_IDS.indicators.cashSupplierPayments, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'INPUT_ONLY', sourceType: 'INPUT', componentKey: 'outflow',
    axes: [
      { direction: 'ROW', field: 'indicatorId', values: [
        SEED_IDS.indicators.cashSupplierPayments,
        SEED_IDS.indicators.cashPayroll,
        SEED_IDS.indicators.cashTax,
        SEED_IDS.indicators.cashOtherPayments,
      ] },
      { direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS },
    ],
  },
  {
    sheetName: DEMO_SHEET, anchorCellRef: 'B12', direction: 'READ',
    indicatorId: SEED_IDS.indicators.cashOperatingNet, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'DERIVED_ONLY', sourceType: 'DERIVED', componentKey: 'operating-net',
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
  {
    sheetName: DEMO_SHEET, anchorCellRef: 'B15', direction: 'WRITE',
    indicatorId: SEED_IDS.indicators.cashAssetDisposal, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'INPUT_ONLY', sourceType: 'INPUT', componentKey: 'investing-flow',
    axes: [
      { direction: 'ROW', field: 'indicatorId', values: [SEED_IDS.indicators.cashAssetDisposal, SEED_IDS.indicators.cashCapex] },
      { direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS },
    ],
  },
  {
    sheetName: DEMO_SHEET, anchorCellRef: 'B17', direction: 'READ',
    indicatorId: SEED_IDS.indicators.cashInvestingNet, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'DERIVED_ONLY', sourceType: 'DERIVED', componentKey: 'investing-net',
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
  {
    sheetName: DEMO_SHEET, anchorCellRef: 'B20', direction: 'WRITE',
    indicatorId: SEED_IDS.indicators.cashLoanDrawdown, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'INPUT_ONLY', sourceType: 'INPUT', componentKey: 'loan-drawdown',
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
  {
    sheetName: DEMO_SHEET, anchorCellRef: 'B21', direction: 'READ',
    indicatorId: SEED_IDS.indicators.cashLoanPrincipal, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'DERIVED_ONLY', sourceType: 'DERIVED', componentKey: 'loan-principal',
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
  {
    sheetName: DEMO_SHEET, anchorCellRef: 'B23', direction: 'READ',
    indicatorId: SEED_IDS.indicators.cashFinancingNet, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'DERIVED_ONLY', sourceType: 'DERIVED', componentKey: 'financing-net',
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
  {
    sheetName: DEMO_SHEET, anchorCellRef: 'B25', direction: 'READ',
    indicatorId: SEED_IDS.indicators.cashNet, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'DERIVED_ONLY', sourceType: 'DERIVED', componentKey: 'net-movement',
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
  {
    sheetName: DEMO_SHEET, anchorCellRef: 'B26', direction: 'READ',
    indicatorId: SEED_IDS.indicators.cashClosing, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'DERIVED_ONLY', sourceType: 'DERIVED', componentKey: 'closing-balance',
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
  {
    sheetName: DEMO_SHEET, anchorCellRef: 'B28', direction: 'READ',
    indicatorId: SEED_IDS.indicators.cashMinBuffer, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'DERIVED_ONLY', sourceType: 'DERIVED', componentKey: 'min-buffer',
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
  {
    sheetName: DEMO_SHEET, anchorCellRef: 'B29', direction: 'READ',
    indicatorId: SEED_IDS.indicators.cashFundingNeed, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'DERIVED_ONLY', sourceType: 'DERIVED', componentKey: 'funding-need',
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
];

const demoCells = [
  { addr: { sheet: DEMO_SHEET, row: 0, col: 0 }, value: 'Dòng tiền' },
  { addr: { sheet: DEMO_SHEET, row: 1, col: 0 }, value: 'Chỉ tiêu' },
  ...PERIOD_OFFSETS.map((offset) => ({ addr: { sheet: DEMO_SHEET, row: 1, col: offset + 1 }, value: `Tháng ${offset + 1}` })),
  { addr: { sheet: DEMO_SHEET, row: 3, col: 0 }, value: 'SỐ DƯ TIỀN ĐẦU KỲ' },
  { addr: { sheet: DEMO_SHEET, row: 3, col: 1 }, value: null },
  { addr: { sheet: DEMO_SHEET, row: 5, col: 0 }, value: 'I. HOẠT ĐỘNG KINH DOANH' },
  { addr: { sheet: DEMO_SHEET, row: 6, col: 0 }, value: 'Thu từ khách hàng' },
  { addr: { sheet: DEMO_SHEET, row: 7, col: 0 }, value: 'Chi trả nhà cung cấp' },
  { addr: { sheet: DEMO_SHEET, row: 8, col: 0 }, value: 'Chi lương và bảo hiểm' },
  { addr: { sheet: DEMO_SHEET, row: 9, col: 0 }, value: 'Nộp thuế' },
  { addr: { sheet: DEMO_SHEET, row: 10, col: 0 }, value: 'Chi khác' },
  { addr: { sheet: DEMO_SHEET, row: 11, col: 0 }, value: 'Dòng tiền hoạt động kinh doanh' },
  { addr: { sheet: DEMO_SHEET, row: 13, col: 0 }, value: 'II. HOẠT ĐỘNG ĐẦU TƯ' },
  { addr: { sheet: DEMO_SHEET, row: 14, col: 0 }, value: 'Thu thanh lý tài sản' },
  { addr: { sheet: DEMO_SHEET, row: 15, col: 0 }, value: 'Chi mua sắm tài sản cố định' },
  { addr: { sheet: DEMO_SHEET, row: 16, col: 0 }, value: 'Dòng tiền hoạt động đầu tư' },
  { addr: { sheet: DEMO_SHEET, row: 18, col: 0 }, value: 'III. HOẠT ĐỘNG TÀI CHÍNH' },
  { addr: { sheet: DEMO_SHEET, row: 19, col: 0 }, value: 'Rút vốn vay' },
  { addr: { sheet: DEMO_SHEET, row: 20, col: 0 }, value: 'Trả nợ gốc vay' },
  { addr: { sheet: DEMO_SHEET, row: 22, col: 0 }, value: 'Dòng tiền hoạt động tài chính' },
  { addr: { sheet: DEMO_SHEET, row: 24, col: 0 }, value: 'DÒNG TIỀN THUẦN TRONG KỲ' },
  { addr: { sheet: DEMO_SHEET, row: 25, col: 0 }, value: 'SỐ DƯ TIỀN CUỐI KỲ' },
  { addr: { sheet: DEMO_SHEET, row: 27, col: 0 }, value: 'Định mức tồn quỹ tối thiểu' },
  { addr: { sheet: DEMO_SHEET, row: 28, col: 0 }, value: 'Nhu cầu vốn bổ sung' },
  { addr: { sheet: DEMO_SHEET, row: 30, col: 0 }, value: 'Số dư đầu kỳ · đối chiếu số liệu nguồn' },
  { addr: { sheet: DEMO_SHEET, row: 31, col: 0 }, value: 'Số dư đầu kỳ · điều chỉnh' },
  { addr: { sheet: DEMO_SHEET, row: 32, col: 0 }, value: 'Chênh lệch số dư đầu kỳ' },
  { addr: { sheet: DEMO_SHEET, row: 34, col: 0 }, value: 'Thu từ khách hàng · đơn vị con' },
  { addr: { sheet: DEMO_SHEET, row: 35, col: 0 }, value: 'Thu kỳ trước · đơn vị con' },
  ...valueRow(7), ...valueRow(8), ...valueRow(9), ...valueRow(10), ...valueRow(11), ...valueRow(15), ...valueRow(16),
  ...valueRow(20), ...valueRow(21), ...valueRow(28),
  ...formulaRow(12, (column) => `${column}7-SUM(${column}8:${column}11)`),
  ...formulaRow(17, (column) => `${column}15-${column}16`),
  ...formulaRow(23, (column) => `${column}20-${column}21`),
  ...formulaRow(25, (column) => `${column}12+${column}17+${column}23`),
  ...formulaRow(26, (column) => `${column}4+${column}25`),
  ...formulaRow(29, (column) => `IF(${column}26<${column}28,${column}28-${column}26,0)`),
  { addr: { sheet: DEMO_SHEET, row: 30, col: 1 }, value: null },
  { addr: { sheet: DEMO_SHEET, row: 31, col: 1 }, value: null },
  {
    addr: { sheet: DEMO_SHEET, row: 32, col: 1 },
    formula: 'IF(B31="","",B31-B4)',
    numberFormat: '[$VND] #,##0',
  },
  { addr: { sheet: DEMO_SHEET, row: 34, col: 1 }, value: null },
  { addr: { sheet: DEMO_SHEET, row: 35, col: 1 }, value: null },
  // B4 carries the opening-balance binding and takes its currency format from
  // the binding's MONEY value type. C4..G4 carry the same figure by formula and
  // own no binding, so the export renderer has nothing to read and prints a
  // bare number — the J5 defect, in the row a reader looks at first.
  ...formulaRow(4, (_column, previous) => `${previous}26`)
    .slice(1)
    .map((cell) => ({ ...cell, numberFormat: '[$VND] #,##0' })),
];

export const DEMO_WORKBOOK: PublishWorkbookDocument = {
  def: { sheets: [{ name: DEMO_SHEET, cells: demoCells }] },
  bindings: [
    {
      bindingId: SEED_IDS.bindings[7], sheetName: DEMO_SHEET, cellRef: 'B31', direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashOpening, dimTupleId: SEED_IDS.emptyTuple, periodOffset: 0,
      entityScope: 'SELF', inputMode: 'DERIVED_PLUS_ADJUSTMENT', sourceType: 'INPUT', componentKey: 'opening-balance', adjustmentReason: null,
    },
    {
      bindingId: SEED_IDS.bindings[0], sheetName: DEMO_SHEET, cellRef: 'B4', direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashClosing, dimTupleId: SEED_IDS.emptyTuple, periodOffset: -1,
      entityScope: 'SELF', inputMode: 'DERIVED_ONLY', sourceType: null, componentKey: null, adjustmentReason: null,
    },
    {
      bindingId: SEED_IDS.bindings[3], sheetName: DEMO_SHEET, cellRef: 'B32', direction: 'WRITE',
      indicatorId: SEED_IDS.indicators.cashOpening, dimTupleId: SEED_IDS.emptyTuple, periodOffset: 0,
      entityScope: 'SELF', inputMode: 'DERIVED_PLUS_ADJUSTMENT', sourceType: 'ADJUSTMENT', componentKey: 'legacy-coefficient',
      adjustmentReason: 'UNVERIFIED: inherited legacy coefficient; source meaning is unknown.',
    },
    {
      bindingId: SEED_IDS.bindings[5], sheetName: DEMO_SHEET, cellRef: 'B35', direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashReceipts, dimTupleId: SEED_IDS.emptyTuple, periodOffset: 0,
      entityScope: 'CHILDREN', inputMode: 'INPUT_ONLY', sourceType: null, componentKey: null,
    },
    {
      bindingId: SEED_IDS.bindings[6], sheetName: DEMO_SHEET, cellRef: 'B36', direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashReceipts, dimTupleId: SEED_IDS.emptyTuple, periodOffset: -1,
      entityScope: 'CHILDREN', inputMode: 'INPUT_ONLY', sourceType: null, componentKey: null,
    },
  ],
  bands: demoBands,
};

function isAlreadyExists(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && ['EEXIST', 'FILE_ALREADY_EXISTS'].includes(String((error as { code?: unknown }).code));
}

async function ensureWorkbookFile(fileStore: WorkbookFileStore): Promise<void> {
  try {
    await fileStore.writeJson(DEMO_WORKBOOK.def, DEMO_WORKBOOK_FILE_ID);
  } catch (error) {
    if (!isAlreadyExists(error)) throw error;
    // Published files are immutable. An existing id is acceptable only when
    // it is already readable; the publish transaction below remains the sole
    // writer of the database rows.
    await fileStore.readJson(DEMO_WORKBOOK_FILE_ID);
  }
}

/** Publish the seeded demo through the same path used by a real author. */
export async function publishDemoWorkbook(
  database: TideDatabase,
  fileStore: WorkbookFileStore,
  publishedBy = 'seed-demo',
): Promise<{ readonly published: boolean; readonly fileId: string }> {
  const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
  const version = await repository.getTemplateVersion(SEED_IDS.templateVersion);
  if (!version) {
    throw new Error(`Seed template version not found: ${SEED_IDS.templateVersion}`);
  }

  await ensureWorkbookFile(fileStore);

  if (version.status === 'PUBLISHED') {
    if (version.workbookFileId !== DEMO_WORKBOOK_FILE_ID) {
      throw new Error('The seeded template version points at a different workbook file.');
    }
    return { published: false, fileId: DEMO_WORKBOOK_FILE_ID };
  }
  if (version.status !== 'DRAFT') {
    throw new Error(`The seeded template version cannot be published from ${version.status}.`);
  }

  await new BindingService(repository, fileStore).publish({
    tvId: SEED_IDS.templateVersion,
    workbook: DEMO_WORKBOOK,
    publishedBy,
    workbookFileId: DEMO_WORKBOOK_FILE_ID,
    authoredDocumentFileId: DEMO_AUTHORED_DOCUMENT_FILE_ID,
    publishedAt: DEMO_PUBLISHED_AT,
  });

  return { published: true, fileId: DEMO_WORKBOOK_FILE_ID };
}
