import { periodOffsetToYearMonth } from '@tide/shared';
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

function mostCommonOffset(offsets: readonly number[]): number | undefined {
  if (offsets.length === 0) return undefined;
  const counts = new Map<number, number>();
  for (const offset of offsets) counts.set(offset, (counts.get(offset) ?? 0) + 1);
  return [...counts.entries()].sort(([leftOffset, leftCount], [rightOffset, rightCount]) => (
    rightCount - leftCount || leftOffset - rightOffset
  ))[0]?.[0];
}

/** Pick the forecast offset for each visible column from its binding metadata. */
export function periodOffsetsByColumn(
  bindings: readonly BindingRecord[],
  sheetName: string,
): ReadonlyMap<number, number> {
  const candidates = new Map<number, number[]>();
  for (const binding of bindings) {
    const address = bindingCell(binding);
    if (address?.sheet !== sheetName || address.col === 0) continue;
    const offsets = candidates.get(address.col) ?? [];
    offsets.push(binding.periodOffset);
    candidates.set(address.col, offsets);
  }

  const result = new Map<number, number>();
  for (const [col, offsets] of candidates) {
    const forecastOffsets = offsets.filter((offset) => offset >= 0);
    const selected = mostCommonOffset(forecastOffsets.length > 0 ? forecastOffsets : offsets);
    if (selected !== undefined) result.set(col, selected);
  }
  return result;
}

export function periodHeadersForSheet(
  periodCode: string,
  bindings: readonly BindingRecord[],
  sheetName: string,
): readonly ExportPeriodHeader[] {
  return [...periodOffsetsByColumn(bindings, sheetName).entries()]
    .sort(([left], [right]) => left - right)
    .map(([col, offset]) => {
      const { year, month } = periodOffsetToYearMonth(periodCode, offset);
      return { col, label: EXPORT_LABELS.month(month, year) };
    });
}
