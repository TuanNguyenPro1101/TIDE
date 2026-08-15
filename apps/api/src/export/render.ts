import {
  cellKey,
  parseA1,
  type CellAddr,
  type CalcSession,
  type CellDef,
  type CellValue,
  type ICalcEngine,
} from '@tide/calc-engine';

import type { BindingRecord, MaterialisedWorkbook } from '../binding/types';
import { ExportError } from './export.errors';

export function bindingAddress(binding: BindingRecord): string | undefined {
  const address = bindingCell(binding);
  return address ? cellKey(address) : undefined;
}

export function bindingCell(binding: BindingRecord): CellAddr | undefined {
  try {
    return parseA1(`${binding.sheetName}!${binding.cellRef}`);
  } catch {
    return undefined;
  }
}

export function bindingMap(materialised: MaterialisedWorkbook): ReadonlyMap<string, BindingRecord> {
  const result = new Map<string, BindingRecord>();
  for (const binding of materialised.bindings) {
    const key = bindingAddress(binding);
    if (key) result.set(key, binding);
  }
  return result;
}

export function valueForCell(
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

function currencyNumberFormat(currencyCode: string, authoredFormat: string): string {
  const positiveFormat = authoredFormat
    .split(';', 1)[0]!
    .replace(/^\[\$[^\]]+\]\s*/u, '');
  return `[$${currencyCode}] ${positiveFormat};[$${currencyCode}] -${positiveFormat}`;
}

export function numberFormatForCell(
  materialised: MaterialisedWorkbook,
  bindingByCell: ReadonlyMap<string, BindingRecord>,
  cell: CellDef,
  value: CellValue,
): string | undefined {
  const key = cellKey(cell.addr);
  const binding = bindingByCell.get(key);
  if (!binding) {
    if (typeof value !== 'number' || cell.numberFormat === undefined) return cell.numberFormat;
    const currencies = [...new Set(materialised.currencyByCell.values())];
    const currencyCode = currencies.length === 1 ? currencies[0] : undefined;
    return currencyCode ? currencyNumberFormat(currencyCode, cell.numberFormat) : cell.numberFormat;
  }
  if (binding.valueType !== 'MONEY') return cell.numberFormat;

  const currencyCode = materialised.currencyByCell.get(key)
    ?? binding.currencyCode
    ?? binding.indicatorUnit
    ?? null;
  if (!currencyCode && typeof value === 'number') {
    throw new ExportError(
      'CURRENCY_UNRESOLVED',
      `No native currency can be resolved for ${cell.addr.sheet}!${cell.addr.row}:${cell.addr.col}.`,
      { cell: `${cell.addr.sheet}!${cell.addr.row}:${cell.addr.col}` },
    );
  }
  return currencyCode
    ? currencyNumberFormat(currencyCode, cell.numberFormat ?? '#,##0')
    : cell.numberFormat;
}

export interface RenderCell {
  readonly cell: CellDef;
  readonly value: CellValue;
  readonly numberFormat?: string;
}

export function renderCellsForSheet(
  materialised: MaterialisedWorkbook,
  sheet: MaterialisedWorkbook['def']['sheets'][number],
  engine: ICalcEngine,
  session: CalcSession,
  recalculated: ReadonlyMap<string, CellValue>,
  bindingByCell: ReadonlyMap<string, BindingRecord>,
): readonly RenderCell[] {
  return sheet.cells.map((cell) => {
    const value = valueForCell(engine, session, recalculated, materialised, cell);
    return {
      cell,
      value,
      numberFormat: numberFormatForCell(materialised, bindingByCell, cell, value),
    };
  });
}
