/**
 * Classification: blocks, unit derivation, share threshold,
 * keep/drop (rules 2-8, BRIEF-M7a.md). Each fixture names the wrong
 * implementation it rejects, per the acceptance table.
 */
import { describe, expect, it } from 'vitest';

import { classifyQuarter } from '../src/objective-migration/classifier';
import { readResults, readWorkbook } from '../src/objective-migration/reader';
import { excelDate, writeSyntheticWorkbook, type SyntheticWorkbookSpec } from './support/objective-migration-workbook';

const Q1 = '2026-Q1';
const JAN = excelDate('2026-01-31');
const FEB = excelDate('2026-02-28');
const MAR = excelDate('2026-03-31');

function classifyRows(spec: SyntheticWorkbookSpec) {
  const { workbookPath, sourceMap } = writeSyntheticWorkbook(spec);
  const workbook = readWorkbook(workbookPath);
  const resultSheet = sourceMap.results[0];
  if (!resultSheet) throw new Error('fixture needs at least one result sheet');
  const rows = readResults(workbook, sourceMap, resultSheet);
  return classifyQuarter(resultSheet.quarter, rows);
}

function classification(result: ReturnType<typeof classifyRows>, code: string): string {
  const row = result.kept.find((r) => r.code === code);
  if (!row) throw new Error(`code ${code} not found among kept rows`);
  return row.classification;
}

describe('share threshold (rule 5, rule 6)', () => {
  it('share of exactly 1/2 classifies RESUBMISSION — rejects ">" in place of "≥"', () => {
    // Unit UNITA: code X (2 blocks) and code Y (1 block) -> 1/2 = 0.5.
    const result = classifyRows({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [],
      resultSheets: [
        {
          quarter: Q1,
          sheetName: 'KQ',
          headerRow: 1,
          rows: [
            { date: JAN, code: 'KH-UNITA-01' }, // X block 1
            { date: JAN, code: 'KH-UNITA-02' }, // Y (separator, also unit's single code)
            { date: FEB, code: 'KH-UNITA-01' }, // X block 2
          ],
        },
      ],
    });
    expect(classification(result, 'KH-UNITA-01')).toBe('RESUBMISSION');
  });

  it('share of exactly 1/3 classifies MULTI_MEASURE', () => {
    // Unit UNITB: code Z (2 blocks), W and V (1 block each) -> 1/3.
    const result = classifyRows({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [],
      resultSheets: [
        {
          quarter: Q1,
          sheetName: 'KQ',
          headerRow: 1,
          rows: [
            { date: JAN, code: 'NB-UNITB-01' }, // Z block 1
            { date: JAN, code: 'NB-UNITB-02' }, // W
            { date: JAN, code: 'NB-UNITB-03' }, // V
            { date: FEB, code: 'NB-UNITB-01' }, // Z block 2
          ],
        },
      ],
    });
    expect(classification(result, 'NB-UNITB-01')).toBe('MULTI_MEASURE');
  });

  it('share is computed over distinct codes, not rows — rejects a row-weighted share', () => {
    // Unit UNITC: code X has 10 rows across 2 blocks; 7 other codes have 1
    // row each. By code: 1/8 = 0.125 -> MULTI_MEASURE. By row (wrong):
    // 10/17 ~= 0.588 -> would wrongly read RESUBMISSION.
    const fillerRows = Array.from({ length: 7 }, (_, i) => ({ date: JAN, code: `NB-UNITC-${20 + i}` }));
    const result = classifyRows({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [],
      resultSheets: [
        {
          quarter: Q1,
          sheetName: 'KQ',
          headerRow: 1,
          rows: [
            // X block 1: 5 rows.
            { date: JAN, code: 'NB-UNITC-01' },
            { date: JAN, code: 'NB-UNITC-01' },
            { date: JAN, code: 'NB-UNITC-01' },
            { date: JAN, code: 'NB-UNITC-01' },
            { date: JAN, code: 'NB-UNITC-01' },
            ...fillerRows,
            // X block 2: 5 rows.
            { date: FEB, code: 'NB-UNITC-01' },
            { date: FEB, code: 'NB-UNITC-01' },
            { date: FEB, code: 'NB-UNITC-01' },
            { date: FEB, code: 'NB-UNITC-01' },
            { date: FEB, code: 'NB-UNITC-01' },
          ],
        },
      ],
    });
    expect(classification(result, 'NB-UNITC-01')).toBe('MULTI_MEASURE');
    const share = result.unitShares.find((u) => u.unit === 'UNITC');
    expect(share?.multiBlockCodes).toBe(1);
    expect(share?.distinctCodes).toBe(8);
  });
});

describe('resubmission keeps the last block (rule 7)', () => {
  it('a resubmitted code with different statuses per block keeps the SECOND block\'s status — rejects keeping the first', () => {
    const result = classifyRows({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [],
      resultSheets: [
        {
          quarter: Q1,
          sheetName: 'KQ',
          headerRow: 1,
          rows: [
            { date: JAN, code: 'TC-UNITG-01', status: 'Đang thực hiện' }, // block 1, dropped
            { date: JAN, code: 'NB-FILLER-01' }, // separator, different unit
            { date: FEB, code: 'TC-UNITG-01', status: 'Đạt' }, // block 2, kept
          ],
        },
      ],
    });
    expect(classification(result, 'TC-UNITG-01')).toBe('RESUBMISSION');
    const kept = result.kept.filter((r) => r.code === 'TC-UNITG-01');
    expect(kept).toHaveLength(1);
    expect(kept[0]?.statusRaw).toBe('Đạt');
    // header at row 1 -> data rows 2 (block 1), 3 (filler), 4 (block 2 = kept).
    expect(kept[0]?.sourceRow).toBe(4);

    expect(result.dropped).toHaveLength(1);
    expect(result.dropped[0]?.code).toBe('TC-UNITG-01');
    expect(result.dropped[0]?.statusRaw).toBe('Đang thực hiện');
    expect(result.dropped[0]?.sourceRow).toBe(2);
    expect(result.dropped[0]?.replacedByRow).toBe(4);
  });
});

describe('block adjacency (rule 3) — separated runs vs. one adjacent run', () => {
  it('adjacent rows of the same code form ONE block (SINGLE), not several — rejects merging adjacent runs into two blocks / counting codes instead of runs', () => {
    const result = classifyRows({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [],
      resultSheets: [
        {
          quarter: Q1,
          sheetName: 'KQ',
          headerRow: 1,
          rows: [
            { date: JAN, code: 'NB-UNITD-05' },
            { date: FEB, code: 'NB-UNITD-05' },
            { date: MAR, code: 'NB-UNITD-05' },
          ],
        },
      ],
    });
    expect(classification(result, 'NB-UNITD-05')).toBe('SINGLE');
    expect(result.kept.filter((r) => r.code === 'NB-UNITD-05')).toHaveLength(3);
    expect(result.dropped).toHaveLength(0);
  });

  it('the same code in two runs separated by another code forms TWO blocks — rejects counting codes instead of runs', () => {
    const result = classifyRows({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [],
      resultSheets: [
        {
          quarter: Q1,
          sheetName: 'KQ',
          headerRow: 1,
          rows: [
            { date: JAN, code: 'NB-UNITD-06' }, // block 1
            { date: JAN, code: 'NB-UNITD-07' }, // separator (single code, also unit UNITD)
            { date: FEB, code: 'NB-UNITD-06' }, // block 2
          ],
        },
      ],
    });
    // unit UNITD codes = {06, 07}, multi = {06} -> share 1/2 -> RESUBMISSION.
    expect(classification(result, 'NB-UNITD-06')).toBe('RESUBMISSION');
    expect(result.dropped).toHaveLength(1);
    expect(result.dropped[0]?.sourceRow).toBe(2);
  });
});

describe('unit derivation (rule 2)', () => {
  it('the unit comes from the code\'s middle token, never the ownerUnit column — arranged so classification flips with the wrong source', () => {
    // Correct (by code token): unit REAL has exactly one code (2 blocks) -> share 1/1 = 1.0 -> RESUBMISSION.
    // Wrong (by ownerUnit column, all rows tagged "FAKE"): unit FAKE would
    // have 4 codes (1 multi + 3 filler singles) -> share 1/4 = 0.25 -> MULTI_MEASURE.
    // Asserting RESUBMISSION below is only correct if the code token is used.
    const result = classifyRows({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [],
      resultSheets: [
        {
          quarter: Q1,
          sheetName: 'KQ',
          headerRow: 1,
          rows: [
            { date: JAN, code: 'TC-REAL-01', ownerUnit: 'FAKE' }, // block 1
            { date: JAN, code: 'XX-OTHER-02', ownerUnit: 'FAKE' },
            { date: FEB, code: 'TC-REAL-01', ownerUnit: 'FAKE' }, // block 2
            { date: JAN, code: 'XX-OTHER-03', ownerUnit: 'FAKE' },
            { date: JAN, code: 'XX-OTHER-04', ownerUnit: 'FAKE' },
          ],
        },
      ],
    });
    const kept = result.kept.filter((r) => r.code === 'TC-REAL-01');
    expect(kept).toHaveLength(1);
    expect(kept[0]?.classification).toBe('RESUBMISSION');
    expect(kept[0]?.unit).toBe('REAL');
    // The raw ownerUnit column is still kept, separately, as trimmed text.
    expect(kept[0]?.ownerUnit).toBe('FAKE');
  });
});

describe('share is computed per quarter, independently (rule 5)', () => {
  it('a unit resubmitting in Q1 does not carry that classification into Q2', () => {
    const q1 = classifyRows({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [],
      resultSheets: [
        {
          quarter: Q1,
          sheetName: 'KQ1',
          headerRow: 1,
          rows: [
            { date: JAN, code: 'TC-DUAL-01' }, // block 1
            { date: JAN, code: 'NB-FILLER-01' },
            { date: FEB, code: 'TC-DUAL-01' }, // block 2
          ],
        },
      ],
    });
    expect(classification(q1, 'TC-DUAL-01')).toBe('RESUBMISSION');

    const q2 = classifyRows({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [],
      resultSheets: [
        {
          quarter: '2026-Q2',
          sheetName: 'KQ2',
          headerRow: 1,
          rows: [{ date: excelDate('2026-04-30'), code: 'TC-DUAL-01' }], // single occurrence only
        },
      ],
    });
    expect(classification(q2, 'TC-DUAL-01')).toBe('SINGLE');
  });
});

describe('malformed codes (rule 2) — reported, not guessed', () => {
  it('a code without exactly three tokens has no derivable unit, and is listed', () => {
    const result = classifyRows({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [],
      resultSheets: [
        {
          quarter: Q1,
          sheetName: 'KQ',
          headerRow: 1,
          rows: [{ date: JAN, code: 'BADCODE-01' }],
        },
      ],
    });
    expect(result.malformedCodes).toHaveLength(1);
    expect(result.malformedCodes[0]).toMatchObject({ code: 'BADCODE-01', sourceRows: [2] });
    const row = result.kept.find((r) => r.code === 'BADCODE-01');
    expect(row?.unit).toBeNull();
    expect(row?.classification).toBe('SINGLE');
  });

  it('a malformed multi-block code has no unit share to classify it by, so every block is kept (no row lost)', () => {
    const result = classifyRows({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [],
      resultSheets: [
        {
          quarter: Q1,
          sheetName: 'KQ',
          headerRow: 1,
          rows: [
            { date: JAN, code: 'A-B-C-D' }, // 4 tokens, block 1
            { date: JAN, code: 'NB-FILLER-01' },
            { date: FEB, code: 'A-B-C-D' }, // block 2
          ],
        },
      ],
    });
    expect(result.malformedCodes.find((m) => m.code === 'A-B-C-D')?.sourceRows).toEqual([2, 4]);
    const kept = result.kept.filter((r) => r.code === 'A-B-C-D');
    expect(kept).toHaveLength(2);
    expect(kept.every((r) => r.classification === 'MULTI_MEASURE')).toBe(true);
    expect(result.dropped.filter((r) => r.code === 'A-B-C-D')).toHaveLength(0);
  });
});

describe('accounting — every input row is kept or dropped exactly once (rule 7)', () => {
  it('input = kept + dropped, with hand-computed sheet row numbers — rejects silent loss and off-by-one row numbers', () => {
    // headerRow = 3, so data starts at row 4 — chosen to catch an
    // implementation that forgets the header offset.
    const result = classifyRows({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [],
      resultSheets: [
        {
          quarter: Q1,
          sheetName: 'KQ',
          headerRow: 3,
          rows: [
            { date: JAN, code: 'TC-ACC-01' }, // row 4: SINGLE, own unit
            { date: JAN, code: 'TC-ACC-02' }, // row 5: block 1 (dropped)
            { date: JAN, code: 'NB-FILLER-09' }, // row 6: separator, own unit
            { date: FEB, code: 'TC-ACC-02' }, // row 7: block 2 (kept)
            { date: JAN, code: 'NB-ACC3-01' }, // row 8: adjacent pair, one block
            { date: FEB, code: 'NB-ACC3-01' }, // row 9: adjacent pair, one block
          ],
        },
      ],
    });

    expect(result.input).toBe(6);
    expect(result.kept.length + result.dropped.length).toBe(result.input);

    const keptRows = result.kept.map((r) => r.sourceRow).sort((a, b) => a - b);
    const droppedRows = result.dropped.map((r) => r.sourceRow).sort((a, b) => a - b);
    expect(keptRows).toEqual([4, 6, 7, 8, 9]);
    expect(droppedRows).toEqual([5]);
    expect(result.dropped[0]?.replacedByRow).toBe(7);

    // No source row appears in both sets, and no row is missing.
    const union = new Set([...keptRows, ...droppedRows]);
    expect(union.size).toBe(6);
  });
});
