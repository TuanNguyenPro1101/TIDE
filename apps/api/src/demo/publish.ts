import type { TideDatabase } from '@tide/db';
import { SEED_IDS } from '@tide/db';

import { BindingService } from '../binding/binding.service';
import type { WorkbookFileStore, PublishWorkbookDocument } from '../binding/types';
import { PostgresBindingRepository } from '../data/binding.repository';

export const DEMO_WORKBOOK_FILE_ID = 'seed-workbook-cashflow-v1';
export const DEMO_AUTHORED_DOCUMENT_FILE_ID = 'seed-authored-cashflow-v1';
export const DEMO_PUBLISHED_AT = new Date('2026-01-21T07:00:00.000Z');

/**
 * The demo is deliberately one publish document. The workbook layout and the
 * binding declarations travel together so the seed cannot grow a second,
 * hand-written coordinate system (D50).
 */
export const DEMO_WORKBOOK: PublishWorkbookDocument = {
  def: {
    sheets: [{
      name: 'Dòng tiền',
      cells: [
        { addr: { sheet: 'Dòng tiền', row: 0, col: 0 }, value: 'Dòng tiền' },
        { addr: { sheet: 'Dòng tiền', row: 8, col: 0 }, value: 'Số dư đầu kỳ · đối chiếu số liệu nguồn' },
        { addr: { sheet: 'Dòng tiền', row: 9, col: 0 }, value: 'Số dư đầu kỳ · kỳ trước' },
        { addr: { sheet: 'Dòng tiền', row: 10, col: 0 }, value: 'Số dư đầu kỳ · điều chỉnh' },
        // The label states whose figure this is, and it must agree with the
        // binding below. B12 reads SELF at offset 0, so "đơn vị con" would tell
        // a finance reader the number was consolidated from subsidiaries when
        // it is the unit's own. Change the two together or not at all.
        { addr: { sheet: 'Dòng tiền', row: 11, col: 0 }, value: 'Tiền thu trong kỳ' },
        { addr: { sheet: 'Dòng tiền', row: 12, col: 0 }, value: 'Biến động tiền thuần · cấp trên' },
        { addr: { sheet: 'Dòng tiền', row: 13, col: 0 }, value: 'Biến động tiền thuần' },
        { addr: { sheet: 'Dòng tiền', row: 14, col: 0 }, value: 'Tiền thu trong kỳ · đơn vị con' },
        { addr: { sheet: 'Dòng tiền', row: 15, col: 0 }, value: 'Tiền thu kỳ trước · đơn vị con' },
        { addr: { sheet: 'Dòng tiền', row: 16, col: 0 }, value: 'Số dư cuối kỳ' },
        { addr: { sheet: 'Dòng tiền', row: 17, col: 0 }, value: 'Chênh lệch số dư đầu kỳ' },
        { addr: { sheet: 'Dòng tiền', row: 18, col: 0 }, value: 'Tiền chi trong kỳ' },
        { addr: { sheet: 'Dòng tiền', row: 8, col: 1 }, value: null },
        { addr: { sheet: 'Dòng tiền', row: 9, col: 1 }, value: null },
        { addr: { sheet: 'Dòng tiền', row: 10, col: 1 }, value: null },
        { addr: { sheet: 'Dòng tiền', row: 11, col: 1 }, value: null },
        { addr: { sheet: 'Dòng tiền', row: 12, col: 1 }, value: null },
        { addr: { sheet: 'Dòng tiền', row: 13, col: 1 }, formula: 'B10+B11+B12-B19+B13' },
        { addr: { sheet: 'Dòng tiền', row: 14, col: 1 }, value: null },
        { addr: { sheet: 'Dòng tiền', row: 15, col: 1 }, value: null },
        { addr: { sheet: 'Dòng tiền', row: 16, col: 1 }, formula: 'B10+B11+B12-B19' },
        // A reconciliation is undefined until the unit supplies its source
        // figure. Without the guard February prints -3,425,000,000 — the whole
        // carried balance — on the one screen that exists to show the carry
        // working. `IF` is used because Gate 1 has a fixture for it; `ISBLANK`
        // has none, and an unmeasured function is not a thing to build on.
        { addr: { sheet: 'Dòng tiền', row: 17, col: 1 }, formula: 'IF(B9="","",B9-B10)' },
        { addr: { sheet: 'Dòng tiền', row: 18, col: 1 }, value: null },
      ],
    }],
  },
  bindings: [
    {
      // The source opening balance remains an owning INPUT component. B10 is
      // deliberately a separate, non-owning carry-forward read.
      bindingId: SEED_IDS.bindings[7],
      sheetName: 'Dòng tiền',
      cellRef: 'B9',
      direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashOpening,
      dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0,
      entityScope: 'SELF',
      inputMode: 'DERIVED_PLUS_ADJUSTMENT',
      sourceType: 'INPUT',
      componentKey: 'opening-balance',
      adjustmentReason: null,
    },
    {
      // B10 is a non-owning carry-forward read. It must not name a component:
      // commit.service.ts writes every owned fact at the submission's own
      // period/entity coordinate, so an offset -1 owner would write last
      // month's value into this month's fact coordinate.
      bindingId: SEED_IDS.bindings[0],
      sheetName: 'Dòng tiền',
      cellRef: 'B10',
      direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashClosing,
      dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: -1,
      entityScope: 'SELF',
      inputMode: 'DERIVED_ONLY',
      sourceType: null,
      componentKey: null,
      adjustmentReason: null,
    },
    {
      bindingId: SEED_IDS.bindings[3],
      sheetName: 'Dòng tiền',
      cellRef: 'B11',
      direction: 'WRITE',
      indicatorId: SEED_IDS.indicators.cashOpening,
      dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0,
      entityScope: 'SELF',
      inputMode: 'DERIVED_PLUS_ADJUSTMENT',
      sourceType: 'ADJUSTMENT',
      componentKey: 'legacy-coefficient',
      adjustmentReason: 'UNVERIFIED: inherited legacy coefficient; source meaning is unknown.',
    },
    {
      // B12 is the unit's receipt input. The component key is also the
      // registered vocabulary used by the delivery fixture.
      bindingId: SEED_IDS.bindings[1],
      sheetName: 'Dòng tiền',
      cellRef: 'B12',
      direction: 'WRITE',
      indicatorId: SEED_IDS.indicators.cashReceipts,
      dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0,
      entityScope: 'SELF',
      inputMode: 'INPUT_ONLY',
      sourceType: 'INPUT',
      componentKey: 'receipts',
    },
    {
      // Keep B18 as the reconciliation guard. B19 is the unit's payment
      // input so the closing formula can subtract it without moving any of
      // the existing carry-forward or hierarchy probes.
      bindingId: SEED_IDS.bindings[9],
      sheetName: 'Dòng tiền',
      cellRef: 'B19',
      direction: 'WRITE',
      indicatorId: SEED_IDS.indicators.cashPayments,
      dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0,
      entityScope: 'SELF',
      inputMode: 'INPUT_ONLY',
      sourceType: 'INPUT',
      componentKey: 'payments',
    },
    {
      bindingId: SEED_IDS.bindings[2],
      sheetName: 'Dòng tiền',
      cellRef: 'B13',
      direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashNet,
      dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0,
      entityScope: 'PARENT',
      inputMode: 'DERIVED_ONLY',
      sourceType: null,
      componentKey: null,
    },
    {
      // B14 reads a server-produced CASH_NET component. DERIVED_ONLY keeps the
      // cell locked and matches the indicator; CALCULATED described the old
      // DTO declaration rather than the fact source that owns this value.
      bindingId: SEED_IDS.bindings[4],
      sheetName: 'Dòng tiền',
      cellRef: 'B14',
      direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashNet,
      dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0,
      entityScope: 'SELF',
      inputMode: 'DERIVED_ONLY',
      sourceType: 'DERIVED',
      componentKey: 'net-movement',
    },
    {
      // B17 owns the server-derived closing balance. Like B14, it is READ in
      // the binding model so a browser cannot supply the number; approval
      // writes the recalculated DERIVED component.
      bindingId: SEED_IDS.bindings[8],
      sheetName: 'Dòng tiền',
      cellRef: 'B17',
      direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashClosing,
      dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0,
      entityScope: 'SELF',
      inputMode: 'DERIVED_ONLY',
      sourceType: 'DERIVED',
      componentKey: 'closing-balance',
    },
    {
      // These rows deliberately exercise the consolidation path. The parent
      // submission resolves CHILDREN through entity_edge; only unitC has facts,
      // so the label and the scope describe the same figure (D37).
      bindingId: SEED_IDS.bindings[5],
      sheetName: 'Dòng tiền',
      cellRef: 'B15',
      direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashReceipts,
      dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0,
      entityScope: 'CHILDREN',
      inputMode: 'INPUT_ONLY',
      sourceType: null,
      componentKey: null,
    },
    {
      // This second CHILDREN row keeps the prior-period path visible in the
      // same parent form instead of retargeting the current-period fixture.
      bindingId: SEED_IDS.bindings[6],
      sheetName: 'Dòng tiền',
      cellRef: 'B16',
      direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashReceipts,
      dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: -1,
      entityScope: 'CHILDREN',
      inputMode: 'INPUT_ONLY',
      sourceType: null,
      componentKey: null,
    },
  ],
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
