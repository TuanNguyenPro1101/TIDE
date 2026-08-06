import { HorizontalAlign } from '@univerjs/core';
import { describe, expect, it } from 'vitest';
import { toWorkbookData } from '../src/native-instance';

describe('native grid workbook adapter', () => {
  it('uses the grid locale for number-format display and sizes columns to content', () => {
    const snapshot = toWorkbookData({
      sheets: [{
        name: 'S1',
        cells: [
          { addr: { sheet: 'S1', row: 0, col: 0 }, value: 'Chỉ tiêu' },
          { addr: { sheet: 'S1', row: 0, col: 1 }, value: 1_000_000_000, numberFormat: '#,##0' },
          { addr: { sheet: 'S1', row: 1, col: 0 }, value: '12', numberFormat: '#,##0' },
        ],
      }],
    });
    const sheet = snapshot.sheets.S1 as {
      columnData: Record<number, { w: number }>;
      cellData: Record<number, Record<number, { displayV?: string; s?: string; v?: unknown }>>;
    };

    expect(sheet.cellData[0]?.[1]).toMatchObject({
      v: 1_000_000_000,
      displayV: '1.000.000.000',
      s: 'tide-number-format-#,##0',
    });
    expect(sheet.cellData[1]?.[0]).toMatchObject({
      v: 12,
      displayV: '12',
      s: 'tide-number-format-#,##0',
    });
    expect(sheet.columnData[0]?.w).toBeGreaterThan(96);
    expect(sheet.columnData[1]?.w).toBeGreaterThan(96);
    // Right alignment travels with the format: the renderer is handed a
    // string, and an unaligned money column hides magnitude errors.
    expect(snapshot.styles['tide-number-format-#,##0']).toEqual({
      n: { pattern: '#,##0' },
      ht: HorizontalAlign.RIGHT,
    });
  });
});
