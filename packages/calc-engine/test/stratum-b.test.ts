import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { fixtureSuiteSchema, type FixtureCase } from '../src/fixture';
import { parseA1 } from '../src/types';

const suite = fixtureSuiteSchema.parse(
  JSON.parse(readFileSync(path.join(__dirname, '../fixtures/stratum-b.json'), 'utf8')),
);

/**
 * These tests validate the corpus itself, not the engine. The engine does not
 * exist yet — Gate 1 decides whether we keep it. A malformed or leaky corpus
 * would make that gate meaningless, so the corpus gets its own gate first.
 */
describe('stratum B corpus', () => {
  it('parses against the fixture schema', () => {
    expect(suite.cases.length).toBeGreaterThan(0);
  });

  it('references no sheet name that is not a token', () => {
    // A structural invariant, not a diacritic scan. The first leak check only
    // looked for Vietnamese characters and therefore missed a real client sheet
    // name that happens to carry no diacritics at all. Every sheet reference in
    // formula must be an anonymiser token, which is checkable without the
    // corpus and catches the whole class.
    const sheetReference = /(?:'([^']+)'|([A-Za-z0-9_À-ỹ.]+))!/g;
    for (const testCase of suite.cases) {
      for (const [, quoted, bare] of testCase.formula.matchAll(sheetReference)) {
        expect(quoted ?? bare, `unanonymised sheet in ${testCase.id}`).toMatch(/^S\d+$/);
      }
    }
  });

  it('carries no business content', () => {
    // Sheet names, workbook names and text values are tokenised on extraction.
    // Vietnamese text surviving anywhere means an identifier leaked — which is
    // exactly what happened on the first extraction run, via `description`.
    const blob = JSON.stringify(suite);
    expect(blob).not.toMatch(/[À-ỹ]/);
    for (const testCase of suite.cases) {
      expect(testCase.provenance.workbook).toMatch(/^PILOT_\d+$/);
      expect(testCase.provenance.sheet).toMatch(/^S\d+$/);
    }
  });

  it('never uses an error as an expected value', () => {
    // A cell broken at source proves nothing about an engine. 8.3% of the pilot
    // workbook and 32.2% of the USD workbook are in this state.
    for (const testCase of suite.cases) {
      expect(testCase.expected).not.toBeNull();
      expect(typeof testCase.expected).not.toBe('object');
    }
  });

  it('addresses every target and input as a resolvable coordinate', () => {
    for (const testCase of suite.cases) {
      expect(() => parseA1(testCase.target)).not.toThrow();
      for (const reference of Object.keys(testCase.inputs)) {
        expect(() => parseA1(reference)).not.toThrow();
      }
    }
  });

  it('covers every function the pilot cluster actually uses', () => {
    // ENGINEERING-DECISIONS §3.9: the whole cash-flow cluster uses six
    // functions. GETPIVOTDATA is the seventh and is deliberately absent — see
    // the B2 note below.
    const covered = new Set(suite.cases.flatMap((testCase) => testCase.functions));
    for (const fn of ['SUM', 'SUBTOTAL', 'SUMIF', 'ROUND', 'MAX']) {
      expect(covered, `missing coverage for ${fn}`).toContain(fn);
    }
  });

  it('has no GETPIVOTDATA case, because none can be extracted', () => {
    // All 23 GETPIVOTDATA calls in the corpus are cached as #REF!, so no
    // golden value exists for any of them. Stratum B2 therefore cannot be a
    // golden-file test and must be hand-authored against chosen AGG semantics.
    // That is a weaker claim than the rest of the suite and is stated as such
    // in the Gate 1 report rather than papered over.
    const withPivot = suite.cases.filter((testCase) => testCase.functions.includes('GETPIVOTDATA'));
    expect(withPivot).toHaveLength(0);
  });

  it('reports how many cases actually discriminate', () => {
    // A case expecting 0 from all-zero inputs proves a function is supported,
    // but not that it computes correctly: an engine returning 0 for everything
    // would pass it. Both kinds are useful at Gate 1 — support is the primary
    // question — but the split has to be visible, not buried.
    const discriminating = suite.cases.filter(
      (testCase: FixtureCase) => typeof testCase.expected === 'number' && testCase.expected !== 0,
    );
    expect(discriminating.length).toBeGreaterThan(0);
    console.info(
      `stratum B: ${discriminating.length}/${suite.cases.length} cases have a non-zero expected value`,
    );
  });
});
