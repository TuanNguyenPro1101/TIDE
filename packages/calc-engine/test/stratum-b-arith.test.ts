import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { fixtureSuiteSchema, type FixtureCase } from '../src/fixture';
import { parseA1 } from '../src/types';

const pilotSuite = fixtureSuiteSchema.parse(
  JSON.parse(readFileSync(path.join(__dirname, '../fixtures/stratum-b.json'), 'utf8')),
);
const companionSuite = fixtureSuiteSchema.parse(
  JSON.parse(readFileSync(path.join(__dirname, '../fixtures/stratum-b-arith.json'), 'utf8')),
);

describe('stratum B arithmetic companions', () => {
  it('parses hand-authored companions with non-zero expected values', () => {
    // A floor, not an exact count: the corpus is expected to grow, and an
    // equality assertion here breaks on every addition without protecting
    // anything. The properties below are what actually matter.
    expect(companionSuite.cases.length).toBeGreaterThanOrEqual(12);
    for (const testCase of companionSuite.cases) {
      expect(testCase.stratum).toBe('B_PILOT');
      expect(testCase.provenance.handAuthored).toBe(true);
      expect(typeof testCase.expected).toBe('number');
      expect(testCase.expected).not.toBe(0);
      expect(testCase.platformData).toBeUndefined();
    }
  });

  it('addresses every target and input as a resolvable coordinate', () => {
    for (const testCase of companionSuite.cases) {
      expect(() => parseA1(testCase.target)).not.toThrow();
      for (const reference of Object.keys(testCase.inputs)) {
        expect(() => parseA1(reference)).not.toThrow();
      }
    }
  });

  it('covers the zero-only shape families and the nested SUBTOTAL range', () => {
    const formulas = new Set(companionSuite.cases.map((testCase) => testCase.formula));
    for (const formula of [
      'SUM(S2!C45:C54)',
      '+SUM(C6:C6)',
      'SUM(C5,C7,C9,C17,C34,C63,C24,C38,C56,C44,C49)',
      '+SUM(C87,C90,C92,C94,C96,C98,C101,C103,C106,C111)',
      'SUMIF($B$130:$B$189,"TEXT_29",$F$130:$F$189)',
      'ROUND(F8+F21-F33+F44-F51-F59,0)',
      'SUBTOTAL(9,D56:D98)+D100',
      'SUBTOTAL(9,C28:C37)*10%',
      '+SUBTOTAL(9,E60:E68)',
    ]) {
      expect(formulas, `missing companion for ${formula}`).toContain(formula);
    }

    // The nesting case has to contain a real inner formula. SUBTOTAL's defining
    // behaviour is that it ignores nested SUBTOTAL results; flatten the inner
    // one to a literal and the outer call has nothing to ignore, so the case
    // passes on an engine that would double every consolidated total in the
    // pilot form — the shape that occurs 176 times.
    const nested = companionSuite.cases.find(
      (testCase) => testCase.inputFormulas !== undefined,
    );
    expect(nested, 'no companion exercises nested SUBTOTAL').toBeDefined();
    expect(Object.values(nested?.inputFormulas ?? {}).join()).toMatch(/SUBTOTAL/i);
    expect(nested?.provenance.occurrences).toBe(176);
  });

  it('raises the discriminating ratio for the combined B corpus', () => {
    const allCases: readonly FixtureCase[] = [...pilotSuite.cases, ...companionSuite.cases];
    const discriminating = allCases.filter(
      (testCase) => typeof testCase.expected === 'number' && testCase.expected !== 0,
    );
    // Assert the claim in this test's name — the ratio improved — rather than a
    // count that grows with every addition. Extracted cases inherit whatever the
    // source workbook contained (10/33 discriminate, because its plan columns
    // are empty); every companion is non-zero by construction, so the combined
    // ratio must exceed the extracted one.
    const extracted = pilotSuite.cases.filter(
      (testCase) => typeof testCase.expected === 'number' && testCase.expected !== 0,
    );
    const combinedRatio = discriminating.length / allCases.length;
    const extractedRatio = extracted.length / pilotSuite.cases.length;
    expect(combinedRatio).toBeGreaterThan(extractedRatio);
    expect(combinedRatio).toBeGreaterThanOrEqual(0.5);
    console.info(
      `stratum B with arithmetic companions: ${discriminating.length}/${allCases.length} cases have a non-zero expected value`,
    );
  });

  it('contains no Vietnamese characters or error expected values', () => {
    expect(JSON.stringify(companionSuite)).not.toMatch(/[À-ỹ]/);
    for (const testCase of companionSuite.cases) {
      expect(testCase.expected).not.toBeNull();
      expect(typeof testCase.expected).not.toBe('object');
    }
  });
});
