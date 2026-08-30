import { describe, expect, it } from 'vitest';

import * as baselineComparator from './resolve-bindings.f43.baseline';

const baseline = {
  schemaVersion: 1,
  diagnostic: 'F43',
  sourceRevision: 'ff9f95b',
  caseName: 'cashflow',
  templateVersionId: '00000000-0000-4000-8000-000000000001',
  bindingCount: 1,
  states: {
    unanalysed: {
      compiledSqlSha256: 'a'.repeat(64),
      canonicalParametersSha256: 'b'.repeat(64),
      canonicalResolutionSha256: 'c'.repeat(64),
      resolution: { facts: [], periods: [] },
    },
    analysed: {
      compiledSqlSha256: 'd'.repeat(64),
      canonicalParametersSha256: 'e'.repeat(64),
      canonicalResolutionSha256: 'f'.repeat(64),
      resolution: { facts: [], periods: [] },
    },
  },
} as const satisfies baselineComparator.F43ResolverBaseline;

const changedSource = {
  ...baseline,
  states: {
    ...baseline.states,
    unanalysed: { ...baseline.states.unanalysed, compiledSqlSha256: '0'.repeat(64) },
  },
} as const satisfies baselineComparator.F43ResolverBaseline;

describe('F44 resolver baseline comparator', () => {
  it('separates a changed SQL source from an unchanged answer and input witness', () => {
    expect(() => baselineComparator.assertResolverBaseline(baseline, changedSource)).not.toThrow();

    const assertSourceIdentity = (baselineComparator as {
      readonly assertResolverSourceIdentity?: (
        expected: baselineComparator.F43ResolverBaseline,
        actual: baselineComparator.F43ResolverBaseline,
      ) => void;
    }).assertResolverSourceIdentity;
    expect(assertSourceIdentity).toBeTypeOf('function');
    expect(() => assertSourceIdentity!(baseline, changedSource)).toThrow('source identity mismatch');
  });
});
