import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { fixtureSuiteSchema } from '../src/fixture';

const suite = fixtureSuiteSchema.parse(
  JSON.parse(readFileSync(path.join(__dirname, '../fixtures/stratum-a.json'), 'utf8')),
);

const excelFunctions = [
  'SUM',
  'SUBTOTAL',
  'AVERAGE',
  'MIN',
  'MAX',
  'COUNT',
  'COUNTA',
  'PRODUCT',
  'ABS',
  'ROUND',
  'ROUNDUP',
  'ROUNDDOWN',
  'IF',
  'IFS',
  'IFERROR',
  'AND',
  'OR',
  'NOT',
  'SWITCH',
  'SUMIF',
  'SUMIFS',
  'COUNTIF',
  'COUNTIFS',
  'AVERAGEIF',
  'AVERAGEIFS',
  'VLOOKUP',
  'HLOOKUP',
  'XLOOKUP',
  'INDEX',
  'MATCH',
  'CHOOSE',
  'YEAR',
  'MONTH',
  'DAY',
  'EOMONTH',
  'EDATE',
  'DATEDIF',
  'CONCAT',
  'LEFT',
  'RIGHT',
  'MID',
  'LEN',
  'TRIM',
  'TEXT',
] as const;

const platformFunctions = [
  'PRIOR',
  'SAMEPERIOD',
  'YTD',
  'PLAN',
  'ACTUAL',
  'VAR',
  'VARPCT',
  'ROLLUP',
  'FX',
  'RATE',
] as const;

describe('stratum A corpus', () => {
  it('contains one hand-authored case for every committed function', () => {
    const covered = new Set(suite.cases.flatMap((testCase) => testCase.functions));
    expect(suite.cases).toHaveLength(excelFunctions.length + platformFunctions.length);
    expect([...covered].sort()).toEqual(
      [...excelFunctions, ...platformFunctions].sort(),
    );
  });

  it('marks every case hand-authored and keeps expected values usable', () => {
    for (const testCase of suite.cases) {
      expect(testCase.stratum).toBe('A_COMMITMENT');
      expect(testCase.provenance.handAuthored).toBe(true);
      expect(testCase.expected).not.toBeNull();
      expect(typeof testCase.expected).not.toBe('object');
    }
  });

  it('provides resolved platform data only for platform cases', () => {
    for (const testCase of suite.cases) {
      const isPlatformCase = testCase.functions.some((fn) =>
        (platformFunctions as readonly string[]).includes(fn),
      );
      if (isPlatformCase) {
        expect(testCase.platformData).toBeDefined();
        expect(Object.keys(testCase.platformData ?? {})).toContain(testCase.formula);
      } else {
        expect(testCase.platformData).toBeUndefined();
      }
    }
  });

  it('deliberately omits functions outside this hand-authored commitment set', () => {
    const covered = new Set(suite.cases.flatMap((testCase) => testCase.functions));
    expect(covered).not.toContain('QUARTER');
    expect(covered).not.toContain('TODAY');
    expect(covered).not.toContain('AGG');
  });

  it('contains no Vietnamese business content', () => {
    expect(JSON.stringify(suite)).not.toMatch(/[À-ỹ]/);
  });
});
