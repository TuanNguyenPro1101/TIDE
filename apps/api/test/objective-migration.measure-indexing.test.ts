/**
 * Rule 9 (a date repeated inside one kept block is a second measure) and
 * rule 10 (short blocks are not padded). Every kept-block owner is
 * exercised: a SINGLE code, a RESUBMISSION code's surviving block, and a
 * MULTI_MEASURE code's two blocks — because rule 9 applies to all three,
 * not only MULTI_MEASURE.
 *
 * Fixture -> wrong implementation it rejects:
 * - measure index by row position (1,2,3,4,5,6) or "by block alone"
 *   (a constant per block) instead of by date-ordinal within the block.
 * - rule 9 applied to MULTI_MEASURE codes only — the SINGLE and
 *   RESUBMISSION cases below must show the same [1,1,1,2,2,2] pattern.
 * - a MULTI_MEASURE code's second block starting back at measure 1
 *   instead of continuing from the first block's measure count.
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

/** measureIndex per row, in sheet order, for one code. */
function measureIndicesOf(result: ReturnType<typeof classifyRows>, code: string): number[] {
  return result.kept
    .filter((r) => r.code === code)
    .sort((a, b) => a.sourceRow - b.sourceRow)
    .map((r) => r.measureIndex);
}

describe('rule 9 — a repeated date within a kept block is a second measure', () => {
  it('a SINGLE code with J,F,M,J,F,M gets measure pattern [1,1,1,2,2,2], measureCount 2', () => {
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
            { date: JAN, code: 'NB-UNITF1-01' },
            { date: FEB, code: 'NB-UNITF1-01' },
            { date: MAR, code: 'NB-UNITF1-01' },
            { date: JAN, code: 'NB-UNITF1-01' },
            { date: FEB, code: 'NB-UNITF1-01' },
            { date: MAR, code: 'NB-UNITF1-01' },
          ],
        },
      ],
    });
    const kept = result.kept.filter((r) => r.code === 'NB-UNITF1-01');
    expect(kept.every((r) => r.classification === 'SINGLE')).toBe(true);
    expect(measureIndicesOf(result, 'NB-UNITF1-01')).toEqual([1, 1, 1, 2, 2, 2]);
    expect(kept.every((r) => r.measureCount === 2)).toBe(true);
    expect(result.measureMultiples.find((m) => m.code === 'NB-UNITF1-01')?.measureCount).toBe(2);
  });

  it('a RESUBMISSION code\'s surviving (last) block with J,F,M,J,F,M gets the same [1,1,1,2,2,2] pattern — rejects rule 9 applied to MULTI_MEASURE only', () => {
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
            { date: JAN, code: 'TC-UNITF2-01' }, // block 1: dropped
            { date: JAN, code: 'NB-FILLER-01' }, // separator (own unit; unit UNITF2 stays at 1 code)
            { date: JAN, code: 'TC-UNITF2-01' }, // block 2 start (kept)
            { date: FEB, code: 'TC-UNITF2-01' },
            { date: MAR, code: 'TC-UNITF2-01' },
            { date: JAN, code: 'TC-UNITF2-01' },
            { date: FEB, code: 'TC-UNITF2-01' },
            { date: MAR, code: 'TC-UNITF2-01' },
          ],
        },
      ],
    });
    const kept = result.kept.filter((r) => r.code === 'TC-UNITF2-01');
    expect(kept).toHaveLength(6);
    expect(kept.every((r) => r.classification === 'RESUBMISSION')).toBe(true);
    expect(measureIndicesOf(result, 'TC-UNITF2-01')).toEqual([1, 1, 1, 2, 2, 2]);
    expect(kept.every((r) => r.measureCount === 2)).toBe(true);
    expect(result.dropped.filter((r) => r.code === 'TC-UNITF2-01')).toHaveLength(1);
  });

  it('a MULTI_MEASURE code\'s second block continues numbering from the first block\'s measure count — rejects restarting at 1', () => {
    // Unit UNITF3: code X (2 blocks of 3 rows) plus 5 filler singles ->
    // share 1/6 -> MULTI_MEASURE.
    const fillers = Array.from({ length: 5 }, (_, i) => ({ date: JAN, code: `NB-UNITF3-${20 + i}` }));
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
            { date: JAN, code: 'NB-UNITF3-01' },
            { date: FEB, code: 'NB-UNITF3-01' },
            { date: MAR, code: 'NB-UNITF3-01' },
            ...fillers,
            { date: JAN, code: 'NB-UNITF3-01' },
            { date: FEB, code: 'NB-UNITF3-01' },
            { date: MAR, code: 'NB-UNITF3-01' },
          ],
        },
      ],
    });
    const kept = result.kept.filter((r) => r.code === 'NB-UNITF3-01');
    expect(kept).toHaveLength(6);
    expect(kept.every((r) => r.classification === 'MULTI_MEASURE')).toBe(true);
    // Block 1's three rows (J,F,M) are all their date's first occurrence ->
    // measure 1. Block 2's three rows are each their date's first
    // occurrence WITHIN block 2, but the code's offset from block 1 is 1,
    // so they land at measure 2 — not measure 1 again.
    expect(measureIndicesOf(result, 'NB-UNITF3-01')).toEqual([1, 1, 1, 2, 2, 2]);
    expect(kept.every((r) => r.measureCount === 2)).toBe(true);
    expect(result.dropped.filter((r) => r.code === 'NB-UNITF3-01')).toHaveLength(0);
  });

  it('an irregular 31-row block (March 11 times, Jan/Feb 10 times each) gets 11 measures, the 11th holding only March — the brief\'s own worked example', () => {
    // (Jan, Feb, Mar) repeated 10 times, then one extra Mar.
    const rows: { date: Date; code: string }[] = [];
    for (let i = 0; i < 10; i++) {
      rows.push({ date: JAN, code: 'NB-UNITF4-01' });
      rows.push({ date: FEB, code: 'NB-UNITF4-01' });
      rows.push({ date: MAR, code: 'NB-UNITF4-01' });
    }
    rows.push({ date: MAR, code: 'NB-UNITF4-01' }); // 31st row: March's 11th occurrence

    const result = classifyRows({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [],
      resultSheets: [{ quarter: Q1, sheetName: 'KQ', headerRow: 1, rows }],
    });

    const kept = result.kept.filter((r) => r.code === 'NB-UNITF4-01');
    expect(kept).toHaveLength(31);
    expect(kept.every((r) => r.classification === 'SINGLE')).toBe(true); // one contiguous block
    expect(kept.every((r) => r.measureCount === 11)).toBe(true);

    // Hand-derived: header at row 1, so row 2 is the first data row.
    // Iteration i (0-based) occupies rows 2+3i (Jan), 3+3i (Feb), 4+3i (Mar).
    const expectedSourceRowsByMeasure: number[][] = [];
    for (let i = 0; i < 10; i++) {
      expectedSourceRowsByMeasure.push([2 + 3 * i, 3 + 3 * i, 4 + 3 * i]);
    }
    expectedSourceRowsByMeasure.push([32]); // the 31st row, March's 11th occurrence

    const multiple = result.measureMultiples.find((m) => m.code === 'NB-UNITF4-01');
    expect(multiple?.measureCount).toBe(11);
    expect(multiple?.sourceRowsByMeasure).toEqual(expectedSourceRowsByMeasure);
  });
});

describe('rule 10 — short blocks are not padded', () => {
  it('a code reported only in January stays a single one-row measure — no invented February/March row', () => {
    const result = classifyRows({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [],
      resultSheets: [
        {
          quarter: Q1,
          sheetName: 'KQ',
          headerRow: 1,
          rows: [{ date: JAN, code: 'NB-UNITF5-01' }],
        },
      ],
    });
    const kept = result.kept.filter((r) => r.code === 'NB-UNITF5-01');
    expect(kept).toHaveLength(1);
    expect(kept[0]?.measureIndex).toBe(1);
    expect(kept[0]?.measureCount).toBe(1);
  });
});
