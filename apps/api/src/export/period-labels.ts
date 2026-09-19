import {
  PERIOD_HEADER_ROW,
  periodOffsetToYearMonth,
  periodOffsetsByColumn as selectPeriodOffsetsByColumn,
} from '@tide/shared';
import type { BindingRecord } from '../binding/types';
import { bindingCell } from './render';

/** API exports have no browser i18n runtime; keep their document labels together. */
const EXPORT_LABELS = {
  month: (month: number, year: number) => `Tháng ${String(month).padStart(2, '0')}/${year}`,
} as const;

export interface ExportPeriodHeader {
  readonly col: number;
  readonly label: string;
}

export interface PeriodHeaderCell {
  readonly row: number;
  readonly col: number;
  readonly hasBinding: boolean;
  readonly hasFormula: boolean;
  readonly value: unknown;
}

/** Pick the forecast offset for each visible column from its binding metadata. */
export function periodOffsetsByColumn(
  bindings: readonly BindingRecord[],
  sheetName: string,
): ReadonlyMap<number, number> {
  return selectPeriodOffsetsByColumn(bindings.flatMap((binding) => {
    const address = bindingCell(binding);
    return address?.sheet === sheetName ? [[address.col, binding.periodOffset] as const] : [];
  }));
}

export function periodHeadersForSheet(
  periodCode: string,
  bindings: readonly BindingRecord[],
  sheetName: string,
  occupiedCells: readonly PeriodHeaderCell[] = [],
): readonly ExportPeriodHeader[] {
  // Same rule as the grid's periodHeaderLabels: a quarterly result workbook
  // owns its child-month captions as literals, and its offsets are not months
  // counted from the period code, so nothing here may parse it as YYYY-MM.
  if (!/^\d{4}-\d{2}$/u.test(periodCode.trim())) return [];
  const occupiedByColumn = new Map(
    occupiedCells
      .filter((cell) => cell.row === PERIOD_HEADER_ROW)
      .map((cell) => [cell.col, cell]),
  );
  return [...periodOffsetsByColumn(bindings, sheetName).entries()]
    .sort(([left], [right]) => left - right)
    .map(([col, offset]) => {
      const cell = occupiedByColumn.get(col);
      if (cell !== undefined
        && (cell.hasBinding || cell.hasFormula || (cell.value !== null && cell.value !== ''))) {
        return null;
      }
      const { year, month } = periodOffsetToYearMonth(periodCode, offset);
      return { col, label: EXPORT_LABELS.month(month, year) };
    })
    .filter((header): header is ExportPeriodHeader => header !== null);
}
