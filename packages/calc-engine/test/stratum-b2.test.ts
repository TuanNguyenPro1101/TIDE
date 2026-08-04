import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { fixtureSuiteSchema } from '../src/fixture';
import { platformCallKey, type PlatformCall } from '../src/platform-functions';
import { parseA1 } from '../src/types';

const suite = fixtureSuiteSchema.parse(
  JSON.parse(readFileSync(path.join(__dirname, '../fixtures/stratum-b2.json'), 'utf8')),
);

const expectedCalls: Record<string, PlatformCall> = {
  'agg-b2-001': { fn: 'AGG', args: ['cash_plan', 'receipts', 'bank', 'VTB'] },
  'agg-b2-002': {
    fn: 'AGG',
    args: ['cash_plan', 'receipts', 'bank', 'VTB', 'project', 'PROJ_A'],
  },
  'agg-b2-003': {
    fn: 'AGG',
    args: ['cash_plan', 'payments', 'bank', 'VTB', 'project', 'PROJ_A', 'timing', 'IN_MONTH'],
  },
  'agg-b2-004': { fn: 'AGG', args: ['cash_plan', 'receipts', 'bank', 'BIDV'] },
  'agg-b2-005': { fn: 'AGG', args: ['cash_plan', 'receipts', 'bank', 'NO_SUCH_BANK'] },
  'agg-b2-006': { fn: 'AGG', args: ['cash_plan', 'receipts', 'not_a_dimension', 'VTB'] },
  'agg-b2-007': {
    fn: 'AGG',
    args: ['cash_plan', 'receipts', 'bank', 'VTB', 'project', 'PROJ_A', 'timing', 'IN_MONTH'],
  },
  'agg-b2-008': { fn: 'AGG', args: ['shared_source', 'receipts', 'bank', 'VTB'] },
  'agg-b2-009': { fn: 'AGG', args: ['shared_source', 'payments', 'bank', 'VTB'] },
  'agg-b2-010': { fn: 'AGG', args: ['shared_source', 'value_probability', 'project', 'PROJ_A'] },
  'aggcount-b2-011': { fn: 'AGGCOUNT', args: ['shared_source', 'amount', 'bank', 'VTB'] },
  'aggavg-b2-012': { fn: 'AGGAVG', args: ['shared_source', 'amount', 'bank', 'VTB'] },
  'aggmin-b2-013': { fn: 'AGGMIN', args: ['shared_source', 'amount', 'bank', 'VTB'] },
  'aggmax-b2-014': { fn: 'AGGMAX', args: ['shared_source', 'amount', 'bank', 'VTB'] },
};

const unsupportedIds = new Set([
  'aggcount-b2-011',
  'aggavg-b2-012',
  'aggmin-b2-013',
  'aggmax-b2-014',
]);

const naIds = new Set(['agg-b2-005', 'agg-b2-006', 'agg-b2-007']);

describe('stratum B2 AGG specification corpus', () => {
  it('parses 10 AGG cases and one case per intentionally unsupported family member', () => {
    expect(suite.cases).toHaveLength(14);
    expect(suite.cases.filter((testCase) => testCase.functions[0] === 'AGG')).toHaveLength(10);
    expect(suite.cases.filter((testCase) => unsupportedIds.has(testCase.id))).toHaveLength(4);
  });

  it('marks every case as a hand-authored B2 specification test', () => {
    for (const testCase of suite.cases) {
      expect(testCase.stratum).toBe('B2_AGG');
      expect(testCase.provenance.handAuthored).toBe(true);
      expect(testCase.description).toMatch(/^Specification test, not an Excel golden value:/);
      expect(() => parseA1(testCase.target)).not.toThrow();
      for (const reference of Object.keys(testCase.inputs)) {
        expect(() => parseA1(reference)).not.toThrow();
      }
    }
  });

  it('uses platformCallKey for every resolved call and preserves the absent-call case', () => {
    for (const testCase of suite.cases) {
      const call = expectedCalls[testCase.id];
      expect(call, `missing expected call for ${testCase.id}`).toBeDefined();
      if (!call) {
        continue;
      }

      const key = platformCallKey(call);
      expect(testCase.formula).toBe(key);
      expect(testCase.platformData).toBeDefined();
      if (testCase.id === 'agg-b2-007') {
        expect(testCase.platformData).toEqual({});
      } else {
        expect(Object.keys(testCase.platformData ?? {})).toEqual([key]);
      }
    }
  });

  it('encodes empty, unknown, and expected-unsupported outcomes without inventing schema fields', () => {
    for (const testCase of suite.cases) {
      if (unsupportedIds.has(testCase.id)) {
        expect(testCase.expected).toBeNull();
        expect(testCase.description).toContain('expected runner status is unsupported');
      } else if (naIds.has(testCase.id)) {
        expect(testCase.expected).toEqual({ kind: 'error', code: '#N/A' });
      } else {
        expect(typeof testCase.expected).toBe('number');
      }
    }
  });

  it('contains no Vietnamese characters or business display labels', () => {
    expect(JSON.stringify(suite)).not.toMatch(/[À-ỹ]/);
    expect(JSON.stringify(suite)).not.toContain('GETPIVOTDATA');
  });
});
