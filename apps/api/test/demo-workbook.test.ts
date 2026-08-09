import { describe, expect, it } from 'vitest';

import { DEMO_WORKBOOK } from '../src/demo/publish';

const demoDef = DEMO_WORKBOOK.def!;
if (!demoDef) throw new Error('Demo workbook has no definition');
const demoBindings = DEMO_WORKBOOK.bindings;
if (!demoBindings) throw new Error('Demo workbook has no bindings');

function cellAt(cellRef: string) {
  const match = /^([A-Z]+)(\d+)$/u.exec(cellRef);
  if (!match) throw new Error(`Invalid fixture address: ${cellRef}`);
  const col = match[1]!.charCodeAt(0) - 65;
  const row = Number(match[2]) - 1;
  const sheet = demoDef.sheets[0];
  if (!sheet) throw new Error('Demo workbook has no sheets');
  return sheet.cells.find((cell) => cell.addr.row === row && cell.addr.col === col);
}

describe('demo workbook cash-flow row order', () => {
  it('keeps payment before closing and reconciliation, with formulas shifted by the row move', () => {
    expect(cellAt('B17')).toMatchObject({ value: null });
    expect(cellAt('B18')).toMatchObject({ formula: 'B10+B11+B12-B17' });
    expect(cellAt('B19')).toMatchObject({ formula: 'IF(B9="","",B9-B10)' });
    const sheet = demoDef.sheets[0];
    if (!sheet) throw new Error('Demo workbook has no sheets');
    expect(sheet.cells.find((cell) => cell.value === 'Tiền chi trong kỳ')?.addr.row).toBe(16);
    expect(demoBindings.find((binding) => binding.componentKey === 'payments')?.cellRef).toBe('B17');
    expect(demoBindings.find((binding) => binding.componentKey === 'closing-balance')?.cellRef).toBe('B18');
  });
});
