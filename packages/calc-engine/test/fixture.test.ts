import { describe, expect, it } from 'vitest';

import { COMPARISON, fixtureCaseSchema, matches } from '../src/fixture';
import { platformCallKey } from '../src/platform-functions';
import { parseA1 } from '../src/types';

describe('parseA1', () => {
  it('parses bare and quoted sheet names, absolute or not', () => {
    expect(parseA1('Sheet1!B7')).toEqual({ sheet: 'Sheet1', row: 6, col: 1 });
    expect(parseA1("'Cong ty me'!$F$34")).toEqual({ sheet: 'Cong ty me', row: 33, col: 5 });
  });

  it('handles multi-letter columns', () => {
    expect(parseA1('S!AA1').col).toBe(26);
    expect(parseA1('S!AU34')).toEqual({ sheet: 'S', row: 33, col: 46 });
  });

  it('rejects references without a sheet', () => {
    expect(() => parseA1('B7')).toThrow(/absolute A1/);
  });
});

describe('matches', () => {
  it('accepts values within the relative tolerance and rejects beyond it', () => {
    expect(matches(1_000_000, 1_000_000 + 1e-7)).toBe(true);
    expect(matches(1_000_000, 1_000_001)).toBe(false);
  });

  it('scales tolerance with magnitude rather than using an absolute epsilon', () => {
    // A cash-flow figure in đồng is ~1e11. An absolute epsilon would either
    // wave through a real discrepancy here or reject valid float noise on
    // small ratio cells.
    const big = 234_000_000_000;
    expect(matches(big, big * (1 + COMPARISON.relativeTolerance / 2))).toBe(true);
    expect(matches(big, big + 1_000)).toBe(false);
  });

  it('never treats NaN as a match', () => {
    expect(matches(Number.NaN, Number.NaN)).toBe(false);
  });

  it('distinguishes empty from zero', () => {
    expect(matches(null, 0)).toBe(false);
    expect(matches(0, null)).toBe(false);
  });

  it('compares error values by code', () => {
    const ref = { kind: 'error', code: '#REF!' };
    expect(matches(ref, { kind: 'error', code: '#REF!' })).toBe(true);
    expect(matches(ref, { kind: 'error', code: '#DIV/0!' })).toBe(false);
    expect(matches(ref, 0)).toBe(false);
  });

  it('does not coerce across types', () => {
    expect(matches('0', 0)).toBe(false);
    expect(matches(false, 0)).toBe(false);
  });
});

describe('fixtureCaseSchema', () => {
  const validCase = {
    id: 'subtotal-9-nested',
    stratum: 'B_PILOT',
    functions: ['SUBTOTAL'],
    description: 'SUBTOTAL(9,…) over a range containing nested SUBTOTAL rows',
    inputs: { 'S!F8': 1, 'S!F9': 2 },
    target: 'S!F7',
    formula: 'SUBTOTAL(9,F8:F14)',
    expected: 3,
    provenance: { workbook: 'PILOT_CASHFLOW', sheet: 'S', cell: 'F7', occurrences: 176 },
  };

  it('accepts a well-formed case and defaults handAuthored', () => {
    const parsed = fixtureCaseSchema.parse(validCase);
    expect(parsed.provenance.handAuthored).toBe(false);
  });

  it('requires a sheet-qualified target', () => {
    expect(() => fixtureCaseSchema.parse({ ...validCase, target: 'F7' })).toThrow();
  });

  it('requires provenance', () => {
    const { provenance: _omitted, ...withoutProvenance } = validCase;
    expect(() => fixtureCaseSchema.parse(withoutProvenance)).toThrow();
  });

  it('rejects an unknown stratum', () => {
    expect(() => fixtureCaseSchema.parse({ ...validCase, stratum: 'D_MISC' })).toThrow();
  });
});

describe('platformCallKey', () => {
  it('is stable and argument-order sensitive', () => {
    expect(platformCallKey({ fn: 'PRIOR', args: ['CASH_OPENING', 1] })).toBe(
      'PRIOR("CASH_OPENING",1)',
    );
    expect(platformCallKey({ fn: 'AGG', args: ['a', 'b'] })).not.toBe(
      platformCallKey({ fn: 'AGG', args: ['b', 'a'] }),
    );
  });
});
