import * as XLSX from 'xlsx';
import { cellKey, type CalcSession, type CellValue, type ICalcEngine } from '@tide/calc-engine';
import { PERIOD_HEADER_ROW } from '@tide/shared';

import type { BindingRecord, MaterialisedWorkbook, WorkbookFileStore } from '../binding/types';
import type { SubmissionRepositoryFactory } from '../submission/types';
import { ExportError } from './export.errors';
import { measureColumnWidths } from './layout';
import { ExportMaterialiser } from './materialiser';
import { periodHeadersForSheet } from './period-labels';
import {
  bindingMap,
  renderCellsForSheet,
} from './render';
import type { ExportGenerator } from './types';

function worksheetValue(value: CellValue): XLSX.CellObject | undefined {
  if (value === null) return undefined;
  if (typeof value === 'number') return { v: value, t: 'n' };
  if (typeof value === 'boolean') return { v: value, t: 'b' };
  if (typeof value === 'string') return { v: value, t: 's' };
  return { v: value.code, t: 'e' };
}

function makeWorksheet(
  materialised: MaterialisedWorkbook,
  sheet: MaterialisedWorkbook['def']['sheets'][number],
  periodCode: string,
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

  const renderedCells = renderCellsForSheet(materialised, sheet, engine, session, recalculated, bindingByCell);
  for (const rendered of renderedCells) {
    const cell = rendered.cell;
    minRow = Math.min(minRow, cell.addr.row);
    minCol = Math.min(minCol, cell.addr.col);
    maxRow = Math.max(maxRow, cell.addr.row);
    maxCol = Math.max(maxCol, cell.addr.col);
    const value = rendered.value;
    const output = worksheetValue(value);
    if (!output) continue;
    const numberFormat = rendered.numberFormat;
    output.z = numberFormat;
    displayCells.push({ col: cell.addr.col, value, numberFormat });
    worksheet[XLSX.utils.encode_cell({ r: cell.addr.row, c: cell.addr.col })] = output;
  }

  const occupiedCells = renderedCells.map(({ cell, value }) => ({
    row: cell.addr.row,
    col: cell.addr.col,
    hasBinding: bindingByCell.has(cellKey(cell.addr)),
    hasFormula: cell.formula !== undefined,
    value,
  }));
  for (const header of periodHeadersForSheet(periodCode, materialised.bindings, sheet.name, occupiedCells)) {
    const address = XLSX.utils.encode_cell({ r: PERIOD_HEADER_ROW, c: header.col });
    worksheet[address] = { v: header.label, t: 's' };
    minRow = Math.min(minRow, PERIOD_HEADER_ROW);
    minCol = Math.min(minCol, header.col);
    maxRow = Math.max(maxRow, PERIOD_HEADER_ROW);
    maxCol = Math.max(maxCol, header.col);
    displayCells.push({ col: header.col, value: header.label });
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
  private readonly materialiser: ExportMaterialiser;

  constructor(
    private readonly repositoryFactory: SubmissionRepositoryFactory,
    private readonly workbookFileStore: WorkbookFileStore,
    private readonly engineFactory: () => ICalcEngine,
  ) {
    this.materialiser = new ExportMaterialiser(repositoryFactory, workbookFileStore);
  }

  async generate(input: { readonly tenantId: string; readonly submissionId: string }): Promise<Buffer> {
    const { detail, materialised } = await this.materialiser.prepare(input);

    const bindingByCell = bindingMap(materialised);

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
          makeWorksheet(materialised, sheet, detail.summary.periodCode, engine, session, recalculated, bindingByCell),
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
