import type { TideDatabase } from '@tide/db';
import { SEED_IDS } from '@tide/db';

import { BindingService } from '../binding/binding.service';
import type { WorkbookFileStore, PublishWorkbookDocument } from '../binding/types';
import { PostgresBindingRepository } from '../data/binding.repository';

export const DEMO_WORKBOOK_FILE_ID = 'seed-workbook-cashflow-v1';

/**
 * The demo is deliberately one publish document. The workbook layout and the
 * binding declarations travel together so the seed cannot grow a second,
 * hand-written coordinate system (D50).
 */
export const DEMO_WORKBOOK: PublishWorkbookDocument = {
  def: {
    sheets: [{
      name: 'Cash Flow',
      cells: [
        { addr: { sheet: 'Cash Flow', row: 0, col: 0 }, value: 'Dòng tiền' },
        { addr: { sheet: 'Cash Flow', row: 9, col: 0 }, value: 'Số dư đầu kỳ · số liệu nguồn' },
        { addr: { sheet: 'Cash Flow', row: 10, col: 0 }, value: 'Số dư đầu kỳ · điều chỉnh' },
        // The label states whose figure this is, and it must agree with the
        // binding below. B12 reads SELF at offset 0, so "đơn vị con" would tell
        // a finance reader the number was consolidated from subsidiaries when
        // it is the unit's own. Change the two together or not at all.
        { addr: { sheet: 'Cash Flow', row: 11, col: 0 }, value: 'Tiền thu trong kỳ' },
        { addr: { sheet: 'Cash Flow', row: 12, col: 0 }, value: 'Biến động tiền thuần · cấp trên' },
        { addr: { sheet: 'Cash Flow', row: 13, col: 0 }, value: 'Biến động tiền thuần' },
        { addr: { sheet: 'Cash Flow', row: 14, col: 0 }, value: 'Tiền thu trong kỳ · đơn vị con' },
        { addr: { sheet: 'Cash Flow', row: 15, col: 0 }, value: 'Tiền thu kỳ trước · đơn vị con' },
        { addr: { sheet: 'Cash Flow', row: 9, col: 1 }, value: null },
        { addr: { sheet: 'Cash Flow', row: 10, col: 1 }, value: null },
        { addr: { sheet: 'Cash Flow', row: 11, col: 1 }, value: null },
        { addr: { sheet: 'Cash Flow', row: 12, col: 1 }, value: null },
        { addr: { sheet: 'Cash Flow', row: 13, col: 1 }, formula: 'B10+B11+B12+B13' },
        { addr: { sheet: 'Cash Flow', row: 14, col: 1 }, value: null },
        { addr: { sheet: 'Cash Flow', row: 15, col: 1 }, value: null },
      ],
    }],
  },
  bindings: [
    {
      // B10 reads the INPUT component of a DERIVED_PLUS_ADJUSTMENT indicator.
      // The mode describes the indicator's two-component contract, not whether
      // this particular READ cell is editable. This is why it intentionally
      // differs from the old seed row's DERIVED_ONLY declaration.
      bindingId: SEED_IDS.bindings[0],
      sheetName: 'Cash Flow',
      cellRef: 'B10',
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
      bindingId: SEED_IDS.bindings[3],
      sheetName: 'Cash Flow',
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
      // B12 reads the CASH_RECEIPTS indicator, whose facts are unit inputs.
      // INPUT_ONLY is therefore the indicator contract; the old seed's
      // DERIVED_ONLY value was an undocumented mismatch.
      // The demo facts belong to unitC in the form's current month. SELF and
      // offset 0 keep that fixture visible; the old CHILDREN/-1 placeholder
      // pointed at no rows and made the roll-up look broken in the demo.
      bindingId: SEED_IDS.bindings[1],
      sheetName: 'Cash Flow',
      cellRef: 'B12',
      direction: 'READ',
      indicatorId: SEED_IDS.indicators.cashReceipts,
      dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0,
      entityScope: 'SELF',
      inputMode: 'INPUT_ONLY',
      sourceType: null,
      componentKey: null,
    },
    {
      bindingId: SEED_IDS.bindings[2],
      sheetName: 'Cash Flow',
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
      sheetName: 'Cash Flow',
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
      // These rows deliberately exercise the consolidation path. The parent
      // submission resolves CHILDREN through entity_edge; only unitC has facts,
      // so the label and the scope describe the same figure (D37).
      bindingId: SEED_IDS.bindings[5],
      sheetName: 'Cash Flow',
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
      sheetName: 'Cash Flow',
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
    && (error as { code?: unknown }).code === 'EEXIST';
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
  });

  return { published: true, fileId: DEMO_WORKBOOK_FILE_ID };
}
