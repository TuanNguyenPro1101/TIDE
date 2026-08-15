import { describe, expect, it } from 'vitest';

import { DEMO_WORKBOOK } from '../src/demo/publish';
import { DEBT_PLAN_WORKBOOK } from '../src/demo/publish-debt-plan';

const demoDef = DEMO_WORKBOOK.def!;
if (!demoDef) throw new Error('Demo workbook has no definition');
const demoBindings = DEMO_WORKBOOK.bindings;
if (!demoBindings) throw new Error('Demo workbook has no bindings');
const seededWorkbooks = [
  ['CASHFLOW_DEMO', DEMO_WORKBOOK],
  ['DEBT_PLAN', DEBT_PLAN_WORKBOOK],
] as const;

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

// The currency belongs to the renderer, not to an authored document (D24): the
// grid shows a bare number and the export composes `[$VND]` onto it. A document
// that carries its own currency renders one row unlike every other money row on
// screen — which is what shipped, twice.
//
// Enumerated over every seeded document, not over one. The previous version of
// this guard walked every cell of CASHFLOW_DEMO and passed while DEBT_PLAN row
// 14 still held `[$VND] #,##0`: a guard that reads one document tests one
// document.
describe('seeded workbooks carry no currency of their own', () => {
  for (const [name, workbook] of seededWorkbooks) {
    it(`${name} formats every explicit cell without a currency`, () => {
      const formatted = workbook.def!.sheets.flatMap((sheet) => sheet.cells)
        .filter((cell) => cell.numberFormat !== undefined);
      expect(formatted).not.toHaveLength(0);
      expect(formatted.filter((cell) => cell.numberFormat!.includes('[$'))).toEqual([]);
    });
  }
});

describe('seeded workbooks do not freeze a relative period label', () => {
  for (const [name, workbook] of seededWorkbooks) {
    it(`${name} leaves month headings to the period-aware renderers`, () => {
      const staticPeriodLabels = workbook.def!.sheets
        .flatMap((sheet) => sheet.cells)
        .filter((cell) => typeof cell.value === 'string' && /^Tháng \d+$/u.test(cell.value));

      expect(staticPeriodLabels).toEqual([]);
    });
  }
});
