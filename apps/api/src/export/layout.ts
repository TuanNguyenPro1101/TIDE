import * as XLSX from 'xlsx';
import type { CellValue } from '@tide/calc-engine';

/**
 * A workbook column is measured in approximate character widths. Keep a small
 * amount of breathing room so a value that exactly fills its display width is
 * not visually pressed against the next column.
 */
export const EXPORT_COLUMN_PADDING = 2;
export const EXPORT_DEFAULT_COLUMN_WIDTH = 8.43;
/**
 * Cap auto-sized columns so a long configured label cannot make the workbook
 * unusable. A caller that needs more room can still set a deliberate template
 * layout; auto-sizing is for readable exports, not an unbounded layout engine.
 */
export const EXPORT_MAX_COLUMN_WIDTH = 64;

export interface DisplayCell {
  readonly col: number;
  readonly value: CellValue;
  readonly numberFormat?: string;
}

function errorText(value: CellValue): string | undefined {
  return typeof value === 'object' && value !== null && 'code' in value
    ? value.code
    : undefined;
}

/**
 * Return the text Excel/SheetJS will display after applying the cell format.
 * Widths must be based on this, not on the underlying number's raw length.
 */
export function formattedCellText(value: CellValue, numberFormat?: string): string {
  if (value === null) return '';
  const error = errorText(value);
  if (error) return error;
  if (typeof value === 'string') return value;
  return XLSX.SSF.format(numberFormat ?? 'General', value);
}

export function displayedWidth(value: CellValue, numberFormat?: string): number {
  const lines = formattedCellText(value, numberFormat).split(/\r?\n/u);
  return Math.max(0, ...lines.map((line) => Array.from(line.normalize('NFC')).length));
}

/**
 * Compute Excel !cols widths from formatted display values. `wch` is a
 * character-width unit, so it intentionally shares the same measurement as
 * `displayedWidth` and is not a pixel estimate.
 */
export function measureColumnWidths(cells: readonly DisplayCell[]): readonly number[] {
  const maxColumn = cells.reduce((max, cell) => Math.max(max, cell.col), -1);
  if (maxColumn < 0) return [];

  const widths = Array.from({ length: maxColumn + 1 }, () => EXPORT_DEFAULT_COLUMN_WIDTH);
  for (const cell of cells) {
    const required = Math.ceil(displayedWidth(cell.value, cell.numberFormat) + EXPORT_COLUMN_PADDING);
    widths[cell.col] = Math.max(
      widths[cell.col] ?? EXPORT_DEFAULT_COLUMN_WIDTH,
      Math.min(EXPORT_MAX_COLUMN_WIDTH, required),
    );
  }
  return widths;
}
