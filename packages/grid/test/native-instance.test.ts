import { HorizontalAlign } from '@univerjs/core';
import { describe, expect, it } from 'vitest';
import { readCellValue, toWorkbookData } from '../src/native-instance';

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

  it('keeps authored widths while auto-fitting columns without one', () => {
    const snapshot = toWorkbookData({
      sheets: [{
        name: 'S1',
        columnWidths: { 0: 180 },
        cells: [
          { addr: { sheet: 'S1', row: 0, col: 0 }, value: 'short' },
          { addr: { sheet: 'S1', row: 0, col: 1 }, value: 'Nhãn dài cần tự căn theo nội dung của ô' },
        ],
      }],
    });
    const sheet = snapshot.sheets.S1 as { columnData: Record<number, { w: number }> };

    expect(sheet.columnData[0]?.w).toBe(180);
    expect(sheet.columnData[1]?.w).toBeGreaterThan(180);
  });

  it('emits a formatted numeric edit as a number, not localized text', () => {
    const range = {
      getValue: () => '1.000.000.000',
      getRawValue: () => 1_000_000_000,
    };

    expect(readCellValue(range, true)).toBe(1_000_000_000);
  });

  it('keeps the existing display read for non-numeric cells', () => {
    const range = {
      getValue: () => 'calculated display',
      getRawValue: () => 'stored raw value',
    };

    expect(readCellValue(range, false)).toBe('calculated display');
  });
});
