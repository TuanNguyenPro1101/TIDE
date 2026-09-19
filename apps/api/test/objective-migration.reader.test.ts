/**
 * Reader: register + result rows off a synthetic workbook (BRIEF-M7a.md,
 * rule 1: a result row is one whose code cell is non-empty after trimming).
 *
 * Fixture -> wrong implementation it rejects:
 * - a header offset different from row 1, plus blank rows before/after
 *   data -> an off-by-one row index, or including blank rows as data.
 * - a sheet name the source map does not have -> silently returning no
 *   rows instead of failing loud.
 */
import { describe, expect, it } from 'vitest';

import { readRegister, readResults, readWorkbook } from '../src/objective-migration/reader';
import { excelDate, writeSyntheticWorkbook } from './support/objective-migration-workbook';

describe('reader', () => {
  it('reads register rows starting after the header row, skipping a fully blank row, with 1-based sheet row numbers', () => {
    const { workbookPath, sourceMap } = writeSyntheticWorkbook({
      registerSheetName: 'Sổ đăng ký',
      registerHeaderRow: 4, // header sits on row 4, so data starts row 5
      registerRows: [
        { code: 'KH-UNITA-01', level1: 'L1-A', indicator: 'IND-A' },
        { code: '   ' }, // blank after trim: must be skipped, not counted
        { code: 'NB-UNITB-01', level1: 'L1-B', indicator: 'IND-B' },
      ],
      resultSheets: [{ quarter: '2026-Q1', sheetName: 'KQ Q1', headerRow: 2, rows: [] }],
    });

    const workbook = readWorkbook(workbookPath);
    const rows = readRegister(workbook, sourceMap);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ sourceRow: 5, code: 'KH-UNITA-01', level1: 'L1-A', indicator: 'IND-A' });
    // Row 6 (the blank-code row) is skipped entirely: row 7 keeps its real
    // sheet row number, not 6 — this is what catches an off-by-one.
    expect(rows[1]).toMatchObject({ sourceRow: 7, code: 'NB-UNITB-01', level1: 'L1-B', indicator: 'IND-B' });
  });

  it('reads result rows with all eight columns, trimmed, and the raw date cell for the caller to normalize', () => {
    const { workbookPath, sourceMap } = writeSyntheticWorkbook({
      registerSheetName: 'Sổ đăng ký',
      registerHeaderRow: 1,
      registerRows: [],
      resultSheets: [
        {
          quarter: '2026-Q1',
          sheetName: 'KQ Q1',
          headerRow: 3,
          rows: [
            {
              date: excelDate('2026-01-31'),
              code: '  KH-UNITA-01  ',
              ownerUnit: '  ĐẦU MỐI A  ',
              result: '  kết quả  ',
              milestone: '  mốc  ',
              status: '  Đạt  ',
              reason: '  lý do  ',
              attachment: '  file.pdf  ',
            },
          ],
        },
      ],
    });

    const workbook = readWorkbook(workbookPath);
    const resultSheet = sourceMap.results[0];
    if (!resultSheet) throw new Error('fixture needs at least one result sheet');
    const [row] = readResults(workbook, sourceMap, resultSheet);

    if (!row) throw new Error('expected one result row');
    expect(row.sourceRow).toBe(4);
    expect(row.code).toBe('KH-UNITA-01');
    expect(row.ownerUnitRaw).toBe('ĐẦU MỐI A');
    expect(row.result).toBe('kết quả');
    expect(row.milestone).toBe('mốc');
    expect(row.statusRaw).toBe('Đạt');
    expect(row.reason).toBe('lý do');
    expect(row.attachment).toBe('file.pdf');
    expect(row.dateCell?.v).toBeDefined();
  });

  it('throws loudly when the source map names a sheet the workbook does not have', () => {
    const { workbookPath, sourceMap } = writeSyntheticWorkbook({
      registerSheetName: 'Sổ đăng ký',
      registerHeaderRow: 1,
      registerRows: [{ code: 'KH-UNITA-01' }],
      resultSheets: [{ quarter: '2026-Q1', sheetName: 'KQ Q1', headerRow: 1, rows: [] }],
    });
    const workbook = readWorkbook(workbookPath);
    const brokenSourceMap = { ...sourceMap, register: { ...sourceMap.register, sheet: 'không tồn tại' } };
    expect(() => readRegister(workbook, brokenSourceMap)).toThrow();
  });
});
