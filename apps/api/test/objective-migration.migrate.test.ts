/**
 * End-to-end orchestration: `planObjectiveMigration` over a synthetic
 * workbook — register cross-check, dataset shape, and the accounting
 * guard that refuses to write on a mismatch.
 *
 * Fixture -> wrong implementation it rejects:
 * - register cross-check -> silently dropping or silently keeping a
 *   result code that is not in the register, instead of flagging it.
 * - accounting guard -> a mismatch between input and kept+dropped being
 *   allowed to reach disk.
 */
import { describe, expect, it } from 'vitest';

import { AccountingMismatchError, assertAccountingBalances, planObjectiveMigration } from '../src/objective-migration/migrate';
import type { QuarterClassification } from '../src/objective-migration/classifier';
import { excelDate, writeSyntheticWorkbook } from './support/objective-migration-workbook';

const JAN = excelDate('2026-01-31');

describe('planObjectiveMigration', () => {
  it('flags a result code absent from the register, and keeps codes that are present', () => {
    const { workbookPath, sourceMap } = writeSyntheticWorkbook({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [{ code: 'KH-UNITA-01' }, { code: 'KH-UNITA-02' }],
      resultSheets: [
        {
          quarter: '2026-Q1',
          sheetName: 'KQ1',
          headerRow: 1,
          rows: [
            { date: JAN, code: 'KH-UNITA-01' }, // in register
            { date: JAN, code: 'KH-UNITA-99' }, // NOT in register
          ],
        },
      ],
    });

    const result = planObjectiveMigration(workbookPath, sourceMap);
    expect(result.dataset.register).toHaveLength(2);
    expect(result.dataset.results).toHaveLength(2);

    // The reconciliation report's "missing from register" section names the
    // absent code and its source row, and does not name the present one.
    const section = result.reconciliationMarkdown.split('### Mã không có trong sổ đăng ký')[1]?.split('###')[0] ?? '';
    expect(section).toContain('KH-UNITA-99');
    expect(section).toContain('3'); // its source row (header row 1, data starts row 2)
    expect(section).not.toContain('KH-UNITA-01');
  });

  it('writes a TypeScript-shaped dataset with quarter, sourceRow, code, unit, classification, measureIndex, measureCount, date, status, statusRaw for every kept row', () => {
    const { workbookPath, sourceMap } = writeSyntheticWorkbook({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [{ code: 'KH-UNITA-01' }],
      resultSheets: [
        {
          quarter: '2026-Q1',
          sheetName: 'KQ1',
          headerRow: 1,
          rows: [{ date: JAN, code: 'KH-UNITA-01', status: 'Đạt', result: 'r', milestone: 'm', reason: 'l', attachment: 'a', ownerUnit: 'X' }],
        },
      ],
    });

    const result = planObjectiveMigration(workbookPath, sourceMap);
    expect(result.dataset.results).toEqual([
      {
        quarter: '2026-Q1',
        sourceRow: 2,
        code: 'KH-UNITA-01',
        unit: 'UNITA',
        classification: 'SINGLE',
        measureIndex: 1,
        measureCount: 1,
        date: '2026-01-31',
        dateAnomaly: false,
        status: 'Đạt',
        statusRaw: 'Đạt',
        result: 'r',
        milestone: 'm',
        reason: 'l',
        attachment: 'a',
        ownerUnit: 'X',
      },
    ]);
  });
});

describe('assertAccountingBalances — the write refusal', () => {
  function classification(overrides: Partial<QuarterClassification>): QuarterClassification {
    return {
      quarter: '2026-Q1',
      input: 5,
      kept: [],
      dropped: [],
      distinctCodes: 0,
      multiBlockCodes: 0,
      affectedRows: 0,
      unitShares: [],
      measureMultiples: [],
      dateAnomalies: [],
      unmappedStatuses: [],
      malformedCodes: [],
      ...overrides,
    };
  }

  it('passes when kept + dropped equals input', () => {
    const stats = classification({
      input: 2,
      kept: [{} as never],
      dropped: [{} as never],
    });
    expect(() => assertAccountingBalances(stats)).not.toThrow();
  });

  it('refuses when kept + dropped is short of input — the accounting mismatch a bug would produce', () => {
    const stats = classification({
      input: 5,
      kept: [{} as never, {} as never],
      dropped: [{} as never],
    });
    expect(() => assertAccountingBalances(stats)).toThrow(AccountingMismatchError);
  });

  it('refuses when kept + dropped exceeds input (double-counting)', () => {
    const stats = classification({
      input: 2,
      kept: [{} as never, {} as never],
      dropped: [{} as never, {} as never],
    });
    expect(() => assertAccountingBalances(stats)).toThrow(AccountingMismatchError);
  });
});
