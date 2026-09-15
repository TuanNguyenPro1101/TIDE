import { describe, expect, it } from 'vitest';
import { parseA1 } from '@tide/calc-engine';

import type { ObjectiveResultSource } from '../src/data/objective-result.repository';
import { expandBindingBands } from '../src/binding/bands';
import { countObjectiveResultDataRows, generateObjectiveResultDocument } from '../src/objective-results/generator';

const IDS = {
  entity: '00000000-0000-4000-8000-00000000f101',
  year: '00000000-0000-4000-8000-00000000f102',
  quarter: '00000000-0000-4000-8000-00000000f103',
  months: [
    '00000000-0000-4000-8000-00000000f104',
    '00000000-0000-4000-8000-00000000f105',
    '00000000-0000-4000-8000-00000000f106',
  ],
  result: '00000000-0000-4000-8000-00000000f111',
  status: '00000000-0000-4000-8000-00000000f112',
  milestone: '00000000-0000-4000-8000-00000000f113',
  explanation: '00000000-0000-4000-8000-00000000f114',
  evidence: '00000000-0000-4000-8000-00000000f115',
  tuples: [
    '00000000-0000-4000-8000-00000000f121',
    '00000000-0000-4000-8000-00000000f122',
  ],
  records: [
    '00000000-0000-4000-8000-00000000f131',
    '00000000-0000-4000-8000-00000000f132',
  ],
} as const;

const SOURCE: ObjectiveResultSource = {
  entity: { entityId: IDS.entity, code: 'UNIT_X', name: 'Unit X' },
  yearPeriodId: IDS.year,
  quarter: { periodId: IDS.quarter, code: '2026-Q1' },
  months: [
    { periodId: IDS.months[0], code: '2026-01', startDate: '2026-01-01' },
    { periodId: IDS.months[1], code: '2026-02', startDate: '2026-02-01' },
    { periodId: IDS.months[2], code: '2026-03', startDate: '2026-03-01' },
  ],
  indicators: {
    OBJ_RESULT: IDS.result,
    OBJ_STATUS: IDS.status,
    OBJ_MILESTONE: IDS.milestone,
    OBJ_EXPLANATION: IDS.explanation,
    OBJ_EVIDENCE: IDS.evidence,
  },
  rows: [
    {
      recordId: IDS.records[0],
      dimTupleId: IDS.tuples[0],
      objectiveCode: 'OBJ-A',
      ownerDepartment: 'OWNER-A',
      level1: 'LEVEL-1-A',
      level2: 'LEVEL-2-A',
      level3: 'LEVEL-3-A',
      tctObjectiveLink: 'TCT-A',
      measure: 'MEASURE-A',
      detail: 'DETAIL-A',
      targetText: 'TARGET-A',
    },
    {
      recordId: IDS.records[1],
      dimTupleId: IDS.tuples[1],
      objectiveCode: 'OBJ-A',
      ownerDepartment: 'OWNER-B',
      level1: 'LEVEL-1-B',
      level2: 'LEVEL-2-B',
      level3: 'LEVEL-3-B',
      tctObjectiveLink: null,
      measure: 'MEASURE-B',
      detail: 'DETAIL-B',
      targetText: 'TARGET-B',
    },
  ],
};

function cellAt(document: ReturnType<typeof generateObjectiveResultDocument>['document'], cellRef: string) {
  const address = parseA1(`OBJECTIVES!${cellRef}`);
  const sheet = document.def?.sheets[0] ?? document.sheets?.[0];
  if (!sheet) throw new Error('The generated document has no sheet.');
  return sheet.cells.find((cell) => cell.addr.row === address.row && cell.addr.col === address.col);
}

describe('objective result document generator', () => {
  it('writes the fixed two-row layout and exact static cells', () => {
    const generated = generateObjectiveResultDocument(SOURCE);
    const sheet = generated.document.def?.sheets[0] ?? generated.document.sheets?.[0];
    expect(sheet?.name).toBe('OBJECTIVES');
    expect(generated.rowCount).toBe(2);

    expect([
      'A3', 'B3', 'C3', 'D3', 'E3', 'F3', 'G3', 'H3', 'I3',
      'A4', 'B4', 'C4', 'D4', 'E4', 'F4', 'G4', 'H4', 'I4',
    ].map((cellRef) => [cellRef, cellAt(generated.document, cellRef)?.value, cellAt(generated.document, cellRef)?.locked])).toEqual([
      ['A3', 'OBJ-A', true], ['B3', 'OWNER-A', true], ['C3', 'LEVEL-1-A', true],
      ['D3', 'LEVEL-2-A', true], ['E3', 'LEVEL-3-A', true], ['F3', 'TCT-A', true],
      ['G3', 'MEASURE-A', true], ['H3', 'DETAIL-A', true], ['I3', 'TARGET-A', true],
      ['A4', 'OBJ-A', true], ['B4', 'OWNER-B', true], ['C4', 'LEVEL-1-B', true],
      ['D4', 'LEVEL-2-B', true], ['E4', 'LEVEL-3-B', true], ['F4', null, true],
      ['G4', 'MEASURE-B', true], ['H4', 'DETAIL-B', true], ['I4', 'TARGET-B', true],
    ]);
  });

  it('derives rowCount from the rows actually present in the generated document', () => {
    const generated = generateObjectiveResultDocument(SOURCE);
    const sheet = generated.document.def?.sheets[0] ?? generated.document.sheets?.[0];
    const truncated = {
      ...generated.document,
      def: {
        ...generated.document.def!,
        sheets: [{
          ...sheet!,
          cells: sheet!.cells.filter((cell) => cell.addr.row !== 3),
        }],
      },
    };

    expect(SOURCE.rows).toHaveLength(2);
    expect(countObjectiveResultDataRows(truncated)).toBe(1);
    expect(generated.rowCount).toBe(2);
  });

  it('creates five bands, real month labels, and exact tuple axes', () => {
    const generated = generateObjectiveResultDocument(SOURCE);
    const bands = generated.document.bands ?? [];
    expect(bands).toHaveLength(5);
    expect(bands.map((band) => [band.anchorCellRef, band.indicatorId])).toEqual([
      ['J3', IDS.result],
      ['M3', IDS.status],
      ['P3', IDS.milestone],
      ['Q3', IDS.explanation],
      ['R3', IDS.evidence],
    ]);
    expect(bands.map((band) => [band.periodGrain ?? null, band.axes])).toEqual([
      ['MONTH', [
        { direction: 'ROW', field: 'dimTupleId', values: [...IDS.tuples] },
        { direction: 'COLUMN', field: 'periodOffset', values: [0, 1, 2] },
      ]],
      ['MONTH', [
        { direction: 'ROW', field: 'dimTupleId', values: [...IDS.tuples] },
        { direction: 'COLUMN', field: 'periodOffset', values: [0, 1, 2] },
      ]],
      [null, [{ direction: 'ROW', field: 'dimTupleId', values: [...IDS.tuples] }]],
      [null, [{ direction: 'ROW', field: 'dimTupleId', values: [...IDS.tuples] }]],
      [null, [{ direction: 'ROW', field: 'dimTupleId', values: [...IDS.tuples] }]],
    ]);

    expect(['J2', 'K2', 'L2', 'M2', 'N2', 'O2'].map((cellRef) => [cellRef, cellAt(generated.document, cellRef)?.value])).toEqual([
      ['J2', '2026-01'], ['K2', '2026-02'], ['L2', '2026-03'],
      ['M2', '2026-01'], ['N2', '2026-02'], ['O2', '2026-03'],
    ]);

  });

  it('expands the five bands to the exact 18 binding coordinates', () => {
    const generated = generateObjectiveResultDocument(SOURCE);
    const expanded = expandBindingBands(generated.document.bands ?? []);
    expect(expanded.issues).toEqual([]);
    expect(expanded.bindings).toHaveLength(18);
    expect(expanded.bindings.map(({ declaration }) => [
      declaration.cellRef,
      declaration.indicatorId,
      declaration.dimTupleId,
      declaration.periodOffset ?? 0,
      declaration.periodGrain ?? null,
    ])).toEqual([
      ['J3', IDS.result, IDS.tuples[0], 0, 'MONTH'],
      ['K3', IDS.result, IDS.tuples[0], 1, 'MONTH'],
      ['L3', IDS.result, IDS.tuples[0], 2, 'MONTH'],
      ['J4', IDS.result, IDS.tuples[1], 0, 'MONTH'],
      ['K4', IDS.result, IDS.tuples[1], 1, 'MONTH'],
      ['L4', IDS.result, IDS.tuples[1], 2, 'MONTH'],
      ['M3', IDS.status, IDS.tuples[0], 0, 'MONTH'],
      ['N3', IDS.status, IDS.tuples[0], 1, 'MONTH'],
      ['O3', IDS.status, IDS.tuples[0], 2, 'MONTH'],
      ['M4', IDS.status, IDS.tuples[1], 0, 'MONTH'],
      ['N4', IDS.status, IDS.tuples[1], 1, 'MONTH'],
      ['O4', IDS.status, IDS.tuples[1], 2, 'MONTH'],
      ['P3', IDS.milestone, IDS.tuples[0], 0, null],
      ['P4', IDS.milestone, IDS.tuples[1], 0, null],
      ['Q3', IDS.explanation, IDS.tuples[0], 0, null],
      ['Q4', IDS.explanation, IDS.tuples[1], 0, null],
      ['R3', IDS.evidence, IDS.tuples[0], 0, null],
      ['R4', IDS.evidence, IDS.tuples[1], 0, null],
    ]);
  });

  it('contains no formulas and no bindings in the literal A:I columns', () => {
    const generated = generateObjectiveResultDocument(SOURCE);
    const sheet = generated.document.def?.sheets[0] ?? generated.document.sheets?.[0];
    expect(sheet?.cells.filter((cell) => cell.formula !== undefined)).toEqual([]);
    const expanded = expandBindingBands(generated.document.bands ?? []);
    expect(expanded.bindings.filter(({ declaration }) => parseA1(`OBJECTIVES!${declaration.cellRef}`).col < 9)).toEqual([]);
  });
});
