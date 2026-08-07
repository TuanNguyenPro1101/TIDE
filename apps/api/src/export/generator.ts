import * as XLSX from 'xlsx';
import {
  cellKey,
  parseA1,
  type CalcSession,
  type CellDef,
  type CellValue,
  type ICalcEngine,
} from '@tide/calc-engine';

import { BindingService } from '../binding/binding.service';
import { PublishedWorkbookCache } from '../binding/file-store';
import type { BindingRecord, MaterialisedWorkbook, WorkbookFileStore } from '../binding/types';
import type { SubmissionRepositoryFactory } from '../submission/types';
import { ExportError } from './export.errors';
import { measureColumnWidths } from './layout';
import type { ExportGenerator } from './types';

function bindingAddress(binding: BindingRecord): string | undefined {
  try {
    return cellKey(parseA1(`${binding.sheetName}!${binding.cellRef}`));
  } catch {
    return undefined;
  }
}

function worksheetValue(value: CellValue): XLSX.CellObject | undefined {
  if (value === null) return undefined;
  if (typeof value === 'number') return { v: value, t: 'n' };
  if (typeof value === 'boolean') return { v: value, t: 'b' };
  if (typeof value === 'string') return { v: value, t: 's' };
  return { v: value.code, t: 'e' };
}

function valueForCell(
  engine: ICalcEngine,
  session: CalcSession,
  recalculated: ReadonlyMap<string, CellValue>,
  materialised: MaterialisedWorkbook,
  cell: CellDef,
): CellValue {
  const key = cellKey(cell.addr);
  if (cell.formula !== undefined) {
    return recalculated.has(key)
      ? recalculated.get(key) ?? null
      : engine.getValue(session, cell.addr);
  }
  if (materialised.inputs.has(key)) return materialised.inputs.get(key) ?? null;
  return cell.value ?? null;
}

function numberFormatForCell(
  materialised: MaterialisedWorkbook,
  bindingByCell: ReadonlyMap<string, BindingRecord>,
  cell: CellDef,
  value: CellValue,
): string | undefined {
  const key = cellKey(cell.addr);
  const binding = bindingByCell.get(key);
  if (binding?.valueType !== 'MONEY') return cell.numberFormat;

  const currencyCode = materialised.currencyByCell.get(key) ?? binding.currencyCode ?? null;
  if (!currencyCode && typeof value === 'number') {
    throw new ExportError(
      'CURRENCY_UNRESOLVED',
      `No native currency can be resolved for ${cell.addr.sheet}!${cell.addr.row}:${cell.addr.col}.`,
      { cell: `${cell.addr.sheet}!${cell.addr.row}:${cell.addr.col}` },
    );
  }
  return currencyCode
    ? `[$${currencyCode}]${cell.numberFormat ?? '#,##0'}`
    : cell.numberFormat;
}

function makeWorksheet(
  materialised: MaterialisedWorkbook,
  sheet: MaterialisedWorkbook['def']['sheets'][number],
  engine: ICalcEngine,
  session: CalcSession,
  recalculated: ReadonlyMap<string, CellValue>,
  bindingByCell: ReadonlyMap<string, BindingRecord>,
): XLSX.WorkSheet {
  const worksheet: XLSX.WorkSheet = {};
  const displayCells: { col: number; value: CellValue; numberFormat?: string }[] = [];
  let minRow = Number.POSITIVE_INFINITY;
  let minCol = Number.POSITIVE_INFINITY;
  let maxRow = -1;
  let maxCol = -1;

  for (const cell of sheet.cells) {
    minRow = Math.min(minRow, cell.addr.row);
    minCol = Math.min(minCol, cell.addr.col);
    maxRow = Math.max(maxRow, cell.addr.row);
    maxCol = Math.max(maxCol, cell.addr.col);
    const value = valueForCell(engine, session, recalculated, materialised, cell);
    const output = worksheetValue(value);
    if (!output) continue;
    const numberFormat = numberFormatForCell(materialised, bindingByCell, cell, value);
    output.z = numberFormat;
    displayCells.push({ col: cell.addr.col, value, numberFormat });
    worksheet[XLSX.utils.encode_cell({ r: cell.addr.row, c: cell.addr.col })] = output;
  }

  if (maxRow >= 0 && maxCol >= 0) {
    worksheet['!ref'] = XLSX.utils.encode_range({
      s: { r: minRow, c: minCol },
      e: { r: maxRow, c: maxCol },
    });
    worksheet['!cols'] = measureColumnWidths(displayCells).map((wch) => ({ wch }));
  }
  return worksheet;
}

export class XlsxExportGenerator implements ExportGenerator {
  private readonly cache = new PublishedWorkbookCache();

  constructor(
    private readonly repositoryFactory: SubmissionRepositoryFactory,
    private readonly workbookFileStore: WorkbookFileStore,
    private readonly engineFactory: () => ICalcEngine,
  ) {}

  async generate(input: { readonly tenantId: string; readonly submissionId: string }): Promise<Buffer> {
    const repository = this.repositoryFactory.forTenant(input.tenantId);
    const detail = await repository.getSubmissionDetail(input.submissionId);
    if (!detail) {
      throw new ExportError('NOT_FOUND', 'The submission was not found.', { submissionId: input.submissionId });
    }
    if (!detail.snapshot) {
      // A draft has no immutable derivation context. Exporting it from "now"
      // would make identical requests depend on the wall clock and would
      // violate D19; submit first so the normal snapshot is available.
      throw new ExportError(
        'SNAPSHOT_MISSING',
        'The submission has no pinned derivation snapshot.',
        { submissionId: input.submissionId },
      );
    }

    const materialised = await new BindingService(
      repository.bindingRepository,
      this.workbookFileStore,
      this.cache,
    ).materialise({
      tvId: detail.summary.tvId,
      entityId: detail.summary.entityId,
      periodId: detail.summary.periodId,
      scenarioId: detail.summary.scenarioId,
      watermark: detail.snapshot.factWatermark,
      evalContext: detail.snapshot.evalContext,
      ...(detail.summary.kind === 'CONSOLIDATED'
        ? { consolidatedSubmissionId: detail.summary.submissionId }
        : {}),
      submissionOverlay: detail.overlay,
    });

    const blockingIssues = materialised.issues.filter((issue) => issue.severity === 'ERROR');
    if (blockingIssues.length > 0) {
      throw new ExportError(
        'MATERIALISE_FAILED',
        'The submission could not be materialised for export.',
        { issueCodes: blockingIssues.map((issue) => issue.code) },
      );
    }

    const bindingByCell = new Map<string, BindingRecord>();
    for (const binding of materialised.bindings) {
      const key = bindingAddress(binding);
      if (key) bindingByCell.set(key, binding);
    }

    const engine = this.engineFactory();
    let session: CalcSession | undefined;
    try {
      session = await engine.loadWorkbook(
        materialised.def,
        materialised.inputs,
        { platformData: materialised.platformData },
      );
      const recalculated = await engine.recalcAll(session);
      const workbook = XLSX.utils.book_new();
      for (const sheet of materialised.def.sheets) {
        XLSX.utils.book_append_sheet(
          workbook,
          makeWorksheet(materialised, sheet, engine, session, recalculated, bindingByCell),
          sheet.name,
        );
      }
      return XLSX.write(workbook, {
        bookType: 'xlsx',
        type: 'buffer',
        compression: true,
      }) as Buffer;
    } catch (error) {
      if (error instanceof ExportError) throw error;
      throw new ExportError(
        'GENERATION_FAILED',
        'The workbook engine could not generate the export.',
      );
    } finally {
      if (session) engine.dispose(session);
    }
  }
}
