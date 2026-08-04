import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  COMPARISON,
  fixtureSuiteSchema,
  type FixtureCase,
  type FixtureSuite,
} from '../src/fixture';
import {
  fixtureRunExitCode,
  formatHumanSummary,
  runFixtureSuite,
  workbookFromFixture,
  type FixtureReportOutputs,
} from '../src/fixture-runner';
import { main as fixtureRunnerMain } from '../src/fixture-runner-cli';
import { UnsupportedFunctionError } from '../src/engine';
import { FakeCalcEngine, signatureForFixture, type FakeBehavior } from './fake-calc-engine';

function makeCase(
  id: string,
  formula: string,
  expected: number,
  extra: Partial<FixtureCase> = {},
): FixtureCase {
  return {
    id,
    stratum: 'B_PILOT',
    functions: ['SUM'],
    description: `Test case ${id}`,
    inputs: { 'S1!A1': 1 },
    target: 'S1!Z1',
    formula,
    expected,
    provenance: { workbook: 'TEST', sheet: 'S1', cell: 'Z1' },
    ...extra,
  };
}

function suiteOf(cases: readonly FixtureCase[]): FixtureSuite {
  return fixtureSuiteSchema.parse({ version: 1, extractedBy: 'test', cases });
}

function expectedMap(suite: FixtureSuite): Map<string, number | string | boolean | null> {
  return new Map(suite.cases.map((testCase) => [signatureForFixture(testCase), testCase.expected]));
}

describe('fixture runner', () => {
  it('continues through pass, mismatch, tolerance and unsupported outcomes', async () => {
    const cases = [
      makeCase('correct', 'SUM(A1)', 10),
      makeCase('wrong', 'SUM(A1)+1', 10),
      makeCase('inside-tolerance', 'SUM(A1)+2', 100),
      makeCase('outside-tolerance', 'SUM(A1)+3', 100),
      makeCase('unsupported', 'UNSUPPORTED(A1)', 10, { functions: ['UNSUPPORTED'] }),
    ];
    const suite = suiteOf(cases);
    const behaviorBySignature = new Map<string, FakeBehavior>([
      [signatureForFixture(cases[0]), { kind: 'correct' }],
      [signatureForFixture(cases[1]), { kind: 'value', value: 11 }],
      [
        signatureForFixture(cases[2]),
        { kind: 'value', value: 100 * (1 + COMPARISON.relativeTolerance / 2) },
      ],
      [
        signatureForFixture(cases[3]),
        { kind: 'value', value: 100 * (1 + COMPARISON.relativeTolerance * 2) },
      ],
      [signatureForFixture(cases[4]), { kind: 'unsupported', functionName: 'UNSUPPORTED' }],
    ]);
    const engine = new FakeCalcEngine({
      expectedBySignature: expectedMap(suite),
      behaviorBySignature,
    });

    const report = await runFixtureSuite(engine, suite);

    expect(report.counts).toEqual({ pass: 2, mismatch: 2, unsupported: 1 });
    expect(report.byStratum.B_PILOT).toEqual({ pass: 2, mismatch: 2, unsupported: 1 });
    expect(report.byFunction.SUM).toEqual({ pass: 2, mismatch: 2, unsupported: 0 });
    expect(report.mismatches).toEqual([
      {
        caseId: 'wrong',
        stratum: 'B_PILOT',
        formula: 'SUM(A1)+1',
        expected: 10,
        actual: 11,
      },
      {
        caseId: 'outside-tolerance',
        stratum: 'B_PILOT',
        formula: 'SUM(A1)+3',
        expected: 100,
        actual: 100 * (1 + COMPARISON.relativeTolerance * 2),
      },
    ]);
    expect(report.mismatches.map((mismatch) => mismatch.caseId)).toEqual([
      'wrong',
      'outside-tolerance',
    ]);
    expect(report.unsupportedFunctions).toEqual(['UNSUPPORTED']);
    expect(fixtureRunExitCode(report)).toBe(1);
    expect(engine.disposedSessions).toBe(5);
  });

  it('uses a case tolerance override instead of the default', async () => {
    const testCase = makeCase('override-tolerance', 'SUM(A1)', 100, {
      toleranceOverride: COMPARISON.relativeTolerance * 3,
    });
    const suite = suiteOf([testCase]);
    const engine = new FakeCalcEngine({
      expectedBySignature: expectedMap(suite),
      behaviorBySignature: new Map([
        [
          signatureForFixture(testCase),
          { kind: 'value', value: 100 * (1 + COMPARISON.relativeTolerance * 2) },
        ],
      ]),
    });

    const report = await runFixtureSuite(engine, suite);

    expect(report.counts).toEqual({ pass: 1, mismatch: 0, unsupported: 0 });
    expect(report.cases[0]?.tolerance).toBe(COMPARISON.relativeTolerance * 3);
  });

  it('passes a platform dataset through load and emits JSON and standalone HTML', async () => {
    const testCase = makeCase('platform', 'PRIOR("CASH",1)', 9, {
      functions: ['PRIOR'],
      platformData: { 'PRIOR("CASH",1)': 9 },
    });
    const suite = suiteOf([testCase]);
    const outputDirectory = mkdtempSync(path.join(tmpdir(), 'tide-fixture-report-'));
    const outputs: FixtureReportOutputs = {
      jsonPath: path.join(outputDirectory, 'report.json'),
      htmlPath: path.join(outputDirectory, 'report.html'),
    };
    const engine = new FakeCalcEngine({ expectedBySignature: expectedMap(suite) });

    try {
      const report = await runFixtureSuite(engine, suite, { outputs });
      const json = JSON.parse(readFileSync(outputs.jsonPath, 'utf8')) as typeof report;
      const html = readFileSync(outputs.htmlPath, 'utf8');

      expect(report.counts).toEqual({ pass: 1, mismatch: 0, unsupported: 0 });
      expect(engine.lastPlatformData?.get('PRIOR("CASH",1)')).toBe(9);
      expect(json.counts).toEqual(report.counts);
      expect(html).toContain('<style>');
      expect(html).not.toMatch(/<(?:script|link)[^>]+(?:src|href)=/);
      expect(html).not.toContain('http://');
    } finally {
      rmSync(outputDirectory, { recursive: true, force: true });
    }
  });

  it('returns a nonzero CLI result for one mismatching case', async () => {
    const testCase = makeCase('cli-mismatch', 'SUM(A1)', 11);
    const outputDirectory = mkdtempSync(path.join(tmpdir(), 'tide-fixture-cli-'));
    const suitePath = path.join(outputDirectory, 'suite.json');
    const enginePath = path.join(__dirname, 'fixture-runner-engine.cjs');
    const jsonPath = path.join(outputDirectory, 'report.json');
    const htmlPath = path.join(outputDirectory, 'report.html');
    writeFileSync(suitePath, JSON.stringify({ version: 1, extractedBy: 'test', cases: [testCase] }));

    try {
      await expect(
        fixtureRunnerMain([
          '--suite',
          suitePath,
          '--engine',
          enginePath,
          '--json',
          jsonPath,
          '--html',
          htmlPath,
        ]),
      ).resolves.toBe(1);
      expect(JSON.parse(readFileSync(jsonPath, 'utf8'))).toMatchObject({
        counts: { pass: 0, mismatch: 1, unsupported: 0 },
      });
    } finally {
      rmSync(outputDirectory, { recursive: true, force: true });
    }
  });

  it('runs all 33 real stratum B cases through a correct fake', async () => {
    const suite = fixtureSuiteSchema.parse(
      JSON.parse(readFileSync(path.join(__dirname, '../fixtures/stratum-b.json'), 'utf8')),
    );
    const report = await runFixtureSuite(
      new FakeCalcEngine({ expectedBySignature: expectedMap(suite) }),
      suite,
    );

    expect(report.totalCases).toBe(33);
    expect(report.counts).toEqual({ pass: 33, mismatch: 0, unsupported: 0 });
    expect(fixtureRunExitCode(report)).toBe(0);
    expect(formatHumanSummary(report)).toContain('pass=33 mismatch=0 unsupported=0');
  });

  it('disposes a session even when the engine throws UnsupportedFunctionError', async () => {
    const testCase = makeCase('unsupported-dispose', 'MISSING(A1)', 0, {
      functions: ['MISSING'],
    });
    const suite = suiteOf([testCase]);
    const engine = new FakeCalcEngine({
      expectedBySignature: expectedMap(suite),
      behaviorBySignature: new Map([
        [signatureForFixture(testCase), { kind: 'unsupported', functionName: 'MISSING' }],
      ]),
    });

    const report = await runFixtureSuite(engine, suite);

    expect(report.cases[0]?.outcome).toBe('unsupported');
    expect(report.errors).toHaveLength(0);
    expect(engine.disposedSessions).toBe(1);
    expect(new UnsupportedFunctionError('MISSING').name).toBe('UnsupportedFunctionError');
  });

  it('builds one formula cell and literal input cells from a fixture', () => {
    const workbook = workbookFromFixture(makeCase('workbook', 'SUM(A1:A2)', 3, {
      inputs: { 'S1!A1': 1, 'S1!A2': 2 },
    }));
    const cells = workbook.def.sheets[0]?.cells ?? [];

    expect(cells).toHaveLength(3);
    expect(cells.find((cell) => cell.formula)?.formula).toBe('SUM(A1:A2)');
    expect(workbook.inputs.size).toBe(2);
    expect(workbook.target).toEqual({ sheet: 'S1', row: 0, col: 25 });
  });
});
