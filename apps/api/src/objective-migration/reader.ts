/**
 * Reads the register and result sheets named by a source map (BRIEF-M7a.md,
 * "The source, and the rule that it never enters the repo"). No sheet name,
 * column letter or code appears here — they come from the caller's source
 * map, which lives outside the repository.
 */
import * as XLSX from 'xlsx';

import type { RegisterRow, SourceMap, SourceMapResultSheet } from './types';

/** One raw result-sheet row: rule 1's "result row" (non-empty code cell). */
export interface RawResultRow {
  quarter: string;
  sourceRow: number;
  code: string;
  ownerUnitRaw: string;
  result: string;
  milestone: string;
  statusRaw: string;
  reason: string;
  attachment: string;
  dateCell: XLSX.CellObject | undefined;
}

export function readWorkbook(workbookPath: string): XLSX.WorkBook {
  return XLSX.readFile(workbookPath, { cellDates: false });
}

function requireSheet(workbook: XLSX.WorkBook, name: string): XLSX.WorkSheet {
  const sheet = workbook.Sheets[name];
  if (!sheet) {
    throw new Error(`Source map names a sheet the workbook does not have: ${JSON.stringify(name)}`);
  }
  return sheet;
}

/** Last 1-based row number the sheet's declared range covers. */
function sheetLastRow(sheet: XLSX.WorkSheet): number {
  const ref = sheet['!ref'];
  if (!ref) return 0;
  // XLSX.Range uses `{ r, c }`, not `{ row, col }` — decode_range's own shape.
  return XLSX.utils.decode_range(ref).e.r + 1;
}

function cellText(sheet: XLSX.WorkSheet, column: string, row: number): string {
  const cell = sheet[`${column}${row}`];
  if (cell === undefined || cell.v === undefined || cell.v === null) return '';
  return String(cell.v).trim();
}

/** Every register row whose code cell is non-empty after trimming. */
export function readRegister(workbook: XLSX.WorkBook, sourceMap: SourceMap): RegisterRow[] {
  const sheet = requireSheet(workbook, sourceMap.register.sheet);
  const columns = sourceMap.register.columns;
  const lastRow = sheetLastRow(sheet);
  const rows: RegisterRow[] = [];
  for (let row = sourceMap.register.headerRow + 1; row <= lastRow; row++) {
    const code = cellText(sheet, columns.code, row);
    if (code === '') continue;
    rows.push({
      sourceRow: row,
      level1: cellText(sheet, columns.level1, row),
      level2: cellText(sheet, columns.level2, row),
      level3: cellText(sheet, columns.level3, row),
      tctLink: cellText(sheet, columns.tctLink, row),
      ownerUnit: cellText(sheet, columns.ownerUnit, row),
      coordinatingUnit: cellText(sheet, columns.coordinatingUnit, row),
      code,
      detail: cellText(sheet, columns.detail, row),
      indicator: cellText(sheet, columns.indicator, row),
    });
  }
  return rows;
}

/** Every result row (rule 1) of one quarter's sheet, in sheet order. */
export function readResults(
  workbook: XLSX.WorkBook,
  sourceMap: SourceMap,
  resultSheet: SourceMapResultSheet,
): RawResultRow[] {
  const sheet = requireSheet(workbook, resultSheet.sheet);
  const columns = sourceMap.resultColumns;
  const lastRow = sheetLastRow(sheet);
  const rows: RawResultRow[] = [];
  for (let row = resultSheet.headerRow + 1; row <= lastRow; row++) {
    const code = cellText(sheet, columns.code, row);
    if (code === '') continue;
    rows.push({
      quarter: resultSheet.quarter,
      sourceRow: row,
      code,
      ownerUnitRaw: cellText(sheet, columns.ownerUnit, row),
      result: cellText(sheet, columns.result, row),
      milestone: cellText(sheet, columns.milestone, row),
      statusRaw: cellText(sheet, columns.status, row),
      reason: cellText(sheet, columns.reason, row),
      attachment: cellText(sheet, columns.attachment, row),
      dateCell: sheet[`${columns.date}${row}`],
    });
  }
  return rows;
}
