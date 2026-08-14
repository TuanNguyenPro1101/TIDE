import type { TideDatabase } from '@tide/db';
import { SEED_IDS } from '@tide/db';

import { BindingService } from '../binding/binding.service';
import type { PublishWorkbookDocument, WorkbookFileStore } from '../binding/types';
import { PostgresBindingRepository } from '../data/binding.repository';

export const DEBT_PLAN_WORKBOOK_FILE_ID = 'seed-workbook-debt-plan-v1';
export const DEBT_PLAN_AUTHORED_DOCUMENT_FILE_ID = 'seed-authored-debt-plan-v1';
export const DEBT_PLAN_PUBLISHED_AT = new Date('2026-01-21T07:10:00.000Z');

const PERIOD_OFFSETS = [0, 1, 2, 3, 4, 5];
const DEBT_SHEET = 'Kế hoạch vay – trả nợ';

function columnName(column: number): string {
  return String.fromCharCode('B'.charCodeAt(0) + column);
}

function valueRow(row: number) {
  return PERIOD_OFFSETS.map((offset) => ({
    addr: { sheet: DEBT_SHEET, row: row - 1, col: offset + 1 },
    value: null,
  }));
}

function formulaRow(
  row: number,
  formula: (column: string, previous: string | null) => string,
  numberFormat?: string,
) {
  return PERIOD_OFFSETS.map((offset) => {
    const column = columnName(offset);
    const previous = offset === 0 ? null : columnName(offset - 1);
    return {
      addr: { sheet: DEBT_SHEET, row: row - 1, col: offset + 1 },
      formula: formula(column, previous),
      ...(numberFormat === undefined ? {} : { numberFormat }),
    };
  });
}

const debtBands: NonNullable<PublishWorkbookDocument['bands']> = [
  {
    sheetName: DEBT_SHEET, anchorCellRef: 'B4', direction: 'READ',
    indicatorId: SEED_IDS.indicators.cashClosing, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'DERIVED_ONLY', sourceType: null, componentKey: null,
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
  {
    sheetName: DEBT_SHEET, anchorCellRef: 'B5', direction: 'READ',
    indicatorId: SEED_IDS.indicators.cashMinBuffer, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'DERIVED_ONLY', sourceType: null, componentKey: null,
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
  {
    sheetName: DEBT_SHEET, anchorCellRef: 'B6', direction: 'READ',
    indicatorId: SEED_IDS.indicators.cashFundingNeed, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'DERIVED_ONLY', sourceType: null, componentKey: null,
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
  {
    sheetName: DEBT_SHEET, anchorCellRef: 'B10', direction: 'WRITE',
    indicatorId: SEED_IDS.indicators.debtDrawdown, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'INPUT_ONLY', sourceType: 'INPUT', componentKey: 'debt-drawdown',
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
  {
    sheetName: DEBT_SHEET, anchorCellRef: 'B11', direction: 'READ',
    indicatorId: SEED_IDS.indicators.cashLoanPrincipal, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'DERIVED_ONLY', sourceType: null, componentKey: null,
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
  {
    sheetName: DEBT_SHEET, anchorCellRef: 'B12', direction: 'READ',
    indicatorId: SEED_IDS.indicators.debtClosing, dimTupleId: SEED_IDS.emptyTuple,
    entityScope: 'SELF', inputMode: 'DERIVED_ONLY', sourceType: 'DERIVED', componentKey: 'debt-closing',
    axes: [{ direction: 'COLUMN', field: 'periodOffset', values: PERIOD_OFFSETS }],
  },
];

const debtCells = [
  { addr: { sheet: DEBT_SHEET, row: 0, col: 0 }, value: 'Kế hoạch vay – trả nợ' },
  { addr: { sheet: DEBT_SHEET, row: 1, col: 0 }, value: 'Chỉ tiêu' },
  ...PERIOD_OFFSETS.map((offset) => ({
    addr: { sheet: DEBT_SHEET, row: 1, col: offset + 1 },
    value: `Tháng ${offset + 1}`,
  })),
  { addr: { sheet: DEBT_SHEET, row: 3, col: 0 }, value: 'Số dư tiền cuối kỳ · từ biểu mẫu dòng tiền' },
  { addr: { sheet: DEBT_SHEET, row: 4, col: 0 }, value: 'Định mức tồn quỹ tối thiểu' },
  { addr: { sheet: DEBT_SHEET, row: 5, col: 0 }, value: 'Nhu cầu vốn bổ sung' },
  { addr: { sheet: DEBT_SHEET, row: 7, col: 0 }, value: 'I. DƯ NỢ VAY' },
  { addr: { sheet: DEBT_SHEET, row: 8, col: 0 }, value: 'Dư nợ đầu kỳ' },
  { addr: { sheet: DEBT_SHEET, row: 9, col: 0 }, value: 'Rút vốn vay trong kỳ' },
  { addr: { sheet: DEBT_SHEET, row: 10, col: 0 }, value: 'Trả nợ gốc trong kỳ' },
  { addr: { sheet: DEBT_SHEET, row: 11, col: 0 }, value: 'Dư nợ cuối kỳ' },
  { addr: { sheet: DEBT_SHEET, row: 13, col: 0 }, value: 'Chênh lệch so với nhu cầu vốn' },
  ...valueRow(4),
  ...valueRow(5),
  ...valueRow(6),
  ...valueRow(10),
  ...valueRow(11),
  ...formulaRow(12, (column) => `${column}9+${column}10-${column}11`),
  ...formulaRow(14, (column) => `${column}10-${column}6`, '[$VND] #,##0'),
  { addr: { sheet: DEBT_SHEET, row: 8, col: 1 }, value: null },
  ...formulaRow(9, (_column, previous) => `${previous}12`).slice(1),
];

export const DEBT_PLAN_WORKBOOK: PublishWorkbookDocument = {
  def: { sheets: [{ name: DEBT_SHEET, cells: debtCells }] },
  bindings: [
    {
      sheetName: DEBT_SHEET, cellRef: 'B9', direction: 'READ',
      indicatorId: SEED_IDS.indicators.debtClosing, dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: -1, entityScope: 'SELF', inputMode: 'DERIVED_ONLY', sourceType: null, componentKey: null,
    },
  ],
  bands: debtBands,
};

function isAlreadyExists(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && ['EEXIST', 'FILE_ALREADY_EXISTS'].includes(String((error as { code?: unknown }).code));
}

async function ensureWorkbookFile(fileStore: WorkbookFileStore): Promise<void> {
  try {
    await fileStore.writeJson(DEBT_PLAN_WORKBOOK.def, DEBT_PLAN_WORKBOOK_FILE_ID);
  } catch (error) {
    if (!isAlreadyExists(error)) throw error;
    await fileStore.readJson(DEBT_PLAN_WORKBOOK_FILE_ID);
  }
}

export async function publishDebtPlanWorkbook(
  database: TideDatabase,
  fileStore: WorkbookFileStore,
  publishedBy = 'seed-demo',
): Promise<{ readonly published: boolean; readonly fileId: string }> {
  const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
  const version = await repository.getTemplateVersion(SEED_IDS.debtTemplateVersion);
  if (!version) {
    throw new Error(`Seed debt template version not found: ${SEED_IDS.debtTemplateVersion}`);
  }

  await ensureWorkbookFile(fileStore);
  if (version.status === 'PUBLISHED') {
    if (version.workbookFileId !== DEBT_PLAN_WORKBOOK_FILE_ID) {
      throw new Error('The seeded debt template version points at a different workbook file.');
    }
    return { published: false, fileId: DEBT_PLAN_WORKBOOK_FILE_ID };
  }
  if (version.status !== 'DRAFT') {
    throw new Error(`The seeded debt template version cannot be published from ${version.status}.`);
  }

  await new BindingService(repository, fileStore).publish({
    tvId: SEED_IDS.debtTemplateVersion,
    workbook: DEBT_PLAN_WORKBOOK,
    publishedBy,
    workbookFileId: DEBT_PLAN_WORKBOOK_FILE_ID,
    authoredDocumentFileId: DEBT_PLAN_AUTHORED_DOCUMENT_FILE_ID,
    publishedAt: DEBT_PLAN_PUBLISHED_AT,
  });
  return { published: true, fileId: DEBT_PLAN_WORKBOOK_FILE_ID };
}
