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
 *
 * `XLSX.SSF` has no locale: it renders `#,##0` with en-US separators. That is
 * the right thing for a width, because both conventions are one character per
 * separator, and it is harmless in an `.xlsx`, where Excel re-renders the format
 * from the reader's own machine. **It is not the right thing for a PDF**, whose
 * text is drawn once — see `vietnameseNumericText`.
 */
export function formattedCellText(value: CellValue, numberFormat?: string): string {
  if (value === null) return '';
  const error = errorText(value);
  if (error) return error;
  if (typeof value === 'string') return value;
  return XLSX.SSF.format(numberFormat ?? 'General', value);
}

/**
 * Runs of digits with their separators, so a literal `.` inside a format's text
 * (`Tr.đ`) is left alone.
 */
const NUMERIC_RUN = /\d[\d.,]*\d|\d/gu;

/**
 * Rewrite a formatted number into Vietnamese convention: `.` groups thousands
 * and `,` marks the decimal, which is the reverse of what `XLSX.SSF` emits.
 *
 * The PoC browser walk of 2026-08-31 found the PDF handing a Vietnamese finance
 * reader `VND 4,222,000,000` while the web UI showed `4.222.000.000` for the
 * same figure through `Intl.NumberFormat('vi-VN')`. The `.xlsx` was never wrong,
 * and no test read the drawn text, which is why it shipped.
 */
export function vietnameseNumericText(text: string): string {
  return text.replace(NUMERIC_RUN, (run) => run.replace(/[.,]/gu, (character) => (character === ',' ? '.' : ',')));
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
