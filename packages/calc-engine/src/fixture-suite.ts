import type { FixtureSuite } from './fixture';

/** The four committed Gate 1 fixture files, in report order. */
export const GATE_1_FIXTURE_FILES = [
  'stratum-a.json',
  'stratum-b-arith.json',
  'stratum-b.json',
  'stratum-b2.json',
] as const;

/** Combine the strata without changing a case or its precommitted expected value. */
export function combineFixtureSuites(suites: readonly FixtureSuite[]): FixtureSuite {
  const cases = suites.flatMap((suite) => suite.cases);
  const ids = new Set<string>();
  for (const testCase of cases) {
    if (ids.has(testCase.id)) {
      throw new Error(`Duplicate fixture id: ${testCase.id}`);
    }
    ids.add(testCase.id);
  }

  return {
    version: 1,
    extractedBy: suites.map((suite) => suite.extractedBy).join(' | '),
    cases,
  };
}
