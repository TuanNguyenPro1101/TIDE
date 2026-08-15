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
  it('publishes the six-month layout with contiguous forecast bands and shifted formulas', () => {
    expect(cellAt('B7')).toMatchObject({ value: null });
    expect(cellAt('G7')).toMatchObject({ value: null });
    expect(cellAt('B12')).toMatchObject({ formula: 'B7-SUM(B8:B11)' });
    expect(cellAt('B17')).toMatchObject({ formula: 'B15-B16' });
    expect(cellAt('B26')).toMatchObject({ formula: 'B4+B25' });
    expect(cellAt('B29')).toMatchObject({ formula: 'IF(B26<B28,B28-B26,0)' });
    expect(cellAt('B33')).toMatchObject({ formula: 'IF(B31="","",B31-B4)' });
    expect(cellAt('C4')).toMatchObject({ formula: 'B26' });
    expect(cellAt('G4')).toMatchObject({ formula: 'F26' });

    const explicitlyFormattedCells = demoDef.sheets.flatMap((sheet) => sheet.cells)
      .filter((cell) => cell.numberFormat !== undefined);
    expect(explicitlyFormattedCells).not.toHaveLength(0);
    expect(explicitlyFormattedCells.every((cell) => cell.numberFormat === '#,##0')).toBe(true);
    expect(explicitlyFormattedCells.some((cell) => cell.numberFormat?.includes('[$'))).toBe(false);
    const sheet = demoDef.sheets[0];
    if (!sheet) throw new Error('Demo workbook has no sheets');
    expect(sheet.cells.find((cell) => cell.value === 'Chi trả nhà cung cấp')?.addr.row).toBe(7);
    expect(sheet.cells.find((cell) => cell.value === 'SỐ DƯ TIỀN CUỐI KỲ')?.addr.row).toBe(25);
    expect(demoBindings.find((binding) => binding.componentKey === null)?.cellRef).toBe('B4');
    expect(demoBindings.find((binding) => binding.componentKey === 'opening-balance')?.cellRef).toBe('B31');
    expect(demoBindings.find((binding) => binding.componentKey === 'legacy-coefficient')?.cellRef).toBe('B32');
    expect(DEMO_WORKBOOK.bands).toHaveLength(12);
    expect(DEMO_WORKBOOK.bands?.[1]?.axes).toEqual([
      expect.objectContaining({ direction: 'ROW', field: 'indicatorId' }),
      expect.objectContaining({ direction: 'COLUMN', field: 'periodOffset', values: [0, 1, 2, 3, 4, 5] }),
    ]);
  });
});
