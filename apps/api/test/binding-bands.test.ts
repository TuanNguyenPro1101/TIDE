import { describe, expect, it } from 'vitest';
import { publishBindingBandSchema } from '@tide/shared';

import { expandBindingBands } from '../src/binding/bands';

const indicatorA = '00000000-0000-4000-8000-000000002101';
const indicatorB = '00000000-0000-4000-8000-000000002102';
const tuple = '00000000-0000-4000-8000-000000000701';
// Distinct tuple ids, distinct from `tuple`. Distinct is the point: an
// implementation that ignores the axis and copies band.dimTupleId into every
// row produces the right *number* of bindings, so only distinct ids asserted
// in row order tell that apart. tupleC lands with Task 2, the first place it is
// used, so every commit passes lint.
const tupleA = '00000000-0000-4000-8000-000000000702';
const tupleB = '00000000-0000-4000-8000-000000000703';
const tupleC = '00000000-0000-4000-8000-000000000704';

function band(overrides: Record<string, unknown> = {}) {
  return publishBindingBandSchema.parse({
    sheetName: 'BandForm',
    anchorCellRef: 'B2',
    direction: 'READ',
    indicatorId: indicatorA,
    dimTupleId: tuple,
    periodOffset: 0,
    entityScope: 'SELF',
    inputMode: 'INPUT_ONLY',
    sourceType: null,
    componentKey: null,
    currencyCode: null,
    axes: [
      { direction: 'ROW', field: 'indicatorId', values: [indicatorA, indicatorB] },
      { direction: 'COLUMN', field: 'periodOffset', values: [0, -1] },
      { direction: 'COLUMN', field: 'currencyCode', values: [null, null] },
    ],
    ...overrides,
  });
}

describe('binding bands', () => {
  it('expands a cartesian product with the later axis varying fastest', () => {
    const expanded = expandBindingBands([band()]);

    expect(expanded.issues).toEqual([]);
    expect(expanded.bindings.map(({ declaration }) => [
      declaration.cellRef,
      declaration.indicatorId,
      declaration.periodOffset,
      declaration.currencyCode,
    ])).toEqual([
      ['B2', indicatorA, 0, null],
      ['C2', indicatorA, 0, null],
      ['D2', indicatorA, -1, null],
      ['E2', indicatorA, -1, null],
      ['B3', indicatorB, 0, null],
      ['C3', indicatorB, 0, null],
      ['D3', indicatorB, -1, null],
      ['E3', indicatorB, -1, null],
    ]);
  });

  it('reports an overlap with both band indexes before publish validation', () => {
    const expanded = expandBindingBands([band(), band({ anchorCellRef: 'B2' })]);

    expect(expanded.collisions).toEqual(expect.arrayContaining([
      expect.objectContaining({
        cellRef: 'B2',
        firstBandIndex: 0,
        secondBandIndex: 1,
      }),
    ]));
  });

  it('rejects duplicate axis fields in the shared contract', () => {
    const parsed = publishBindingBandSchema.safeParse({
      ...band(),
      axes: [
        { direction: 'COLUMN', field: 'periodOffset', values: [0] },
        { direction: 'ROW', field: 'periodOffset', values: [1] },
      ],
    });

    expect(parsed.success).toBe(false);
  });

  it('accepts a dimension-tuple axis and rejects a value that is not a tuple id', () => {
    expect(() => band({
      axes: [{ direction: 'ROW', field: 'dimTupleId', values: [tupleA, tupleB] }],
    })).not.toThrow();

    expect(() => band({
      axes: [{ direction: 'ROW', field: 'dimTupleId', values: ['not-a-uuid'] }],
    })).toThrow();
  });

  it('varies the dimension tuple down the rows', () => {
    const expanded = expandBindingBands([band({
      axes: [{ direction: 'ROW', field: 'dimTupleId', values: [tupleA, tupleB, tupleC] }],
    })]);

    expect(expanded.issues).toEqual([]);
    // Assert the exact mapping, never the count. An implementation that ignores
    // the axis and copies band.dimTupleId into all three produces three bindings
    // too — and three distinct tuple ids are what tells the two apart.
    expect(expanded.bindings.map(({ declaration }) => [
      declaration.cellRef,
      declaration.dimTupleId,
    ])).toEqual([
      ['B2', tupleA],
      ['B3', tupleB],
      ['B4', tupleC],
    ]);
  });

  it('crosses the tuple axis with a period axis, later axis fastest', () => {
    const expanded = expandBindingBands([band({
      axes: [
        { direction: 'ROW', field: 'dimTupleId', values: [tupleA, tupleB] },
        { direction: 'COLUMN', field: 'periodOffset', values: [0, 1, 2] },
      ],
    })]);

    expect(expanded.issues).toEqual([]);
    expect(expanded.bindings.map(({ declaration }) => [
      declaration.cellRef,
      declaration.dimTupleId,
      declaration.periodOffset,
    ])).toEqual([
      ['B2', tupleA, 0], ['C2', tupleA, 1], ['D2', tupleA, 2],
      ['B3', tupleB, 0], ['C3', tupleB, 1], ['D3', tupleB, 2],
    ]);
  });

  // The control. Without it, an implementation that *required* the axis — or
  // that overwrote the tuple with the first axis value regardless — passes
  // everything above. This is the shape every existing band in the repository
  // uses.
  it('still takes the tuple from the band when no tuple axis is declared', () => {
    const expanded = expandBindingBands([band()]);

    expect(expanded.issues).toEqual([]);
    expect(new Set(expanded.bindings.map(({ declaration }) => declaration.dimTupleId)))
      .toEqual(new Set([tuple]));
  });

  it('copies periodGrain to every expanded declaration without adding an axis', () => {
    const expanded = expandBindingBands([band({
      periodGrain: 'MONTH',
      axes: [{ direction: 'COLUMN', field: 'periodOffset', values: [0, 1, 2] }],
    })]);

    // Wrong implementation rejected: accepting the author field but dropping
    // it in band expansion makes the publisher persist NULL for every cell.
    expect(expanded.bindings.map(({ declaration }) => declaration.periodGrain)).toEqual([
      'MONTH', 'MONTH', 'MONTH',
    ]);
    expect(expanded.bindings[0]?.declaration).not.toHaveProperty('axes');
  });
});
