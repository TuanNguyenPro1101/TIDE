import { describe, expect, it } from 'vitest';
import { publishBindingBandSchema } from '@tide/shared';

import { expandBindingBands } from '../src/binding/bands';

const indicatorA = '00000000-0000-4000-8000-000000002101';
const indicatorB = '00000000-0000-4000-8000-000000002102';
const tuple = '00000000-0000-4000-8000-000000000701';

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
});
