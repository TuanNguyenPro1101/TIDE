import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { UnsupportedFunctionError, type ICalcEngine } from './engine';
import {
  COMPARISON,
  matches,
  type FixtureCase,
  type FixtureStratum,
  type FixtureSuite,
} from './fixture';
import {
  cellKey,
  parseA1,
  type CellAddr,
  type CellDef,
  type CellValue,
  type CellValueMap,
  type SheetDef,
  type WorkbookDef,
} from './types';

export const FIXTURE_STRATA: readonly FixtureStratum[] = [
  'A_COMMITMENT',
  'B_PILOT',
  'B2_AGG',
  'C_REPO_WIDE',
];

export type FixtureOutcome = 'pass' | 'mismatch' | 'unsupported';

export interface FixtureCaseResult {
  /** What a correct engine should produce for this case. */
  readonly expectedOutcome: FixtureOutcome;
  readonly id: string;
  readonly stratum: FixtureStratum;
  readonly functions: readonly string[];
  readonly formula: string;
  readonly expected: CellValue;
  readonly tolerance: number;
  readonly outcome: FixtureOutcome | null;
  readonly actual?: CellValue;
  readonly unsupportedFunction?: string;
}

export interface FixtureRunnerError {
  readonly caseId: string;
  readonly phase: 'load' | 'recalc' | 'read' | 'dispose';
  readonly name: string;
  readonly message: string;
}

export interface OutcomeCounts {
  pass: number;
  mismatch: number;
  unsupported: number;
}

export interface FixtureMismatch {
  readonly caseId: string;
  readonly stratum: FixtureStratum;
  readonly formula: string;
  readonly expected: CellValue;
  readonly actual: CellValue;
}

export interface FixtureRunReport {
  readonly reportVersion: 1;
  readonly generatedAt: string;
  readonly suiteVersion: 1;
  readonly totalCases: number;
  readonly counts: OutcomeCounts;
  readonly failureCount: number;
  readonly byStratum: Readonly<Record<FixtureStratum, OutcomeCounts>>;
  readonly byFunction: Readonly<Record<string, OutcomeCounts>>;
  readonly unsupportedFunctions: readonly string[];
  readonly mismatches: readonly FixtureMismatch[];
  readonly errors: readonly FixtureRunnerError[];
  readonly cases: readonly FixtureCaseResult[];
}

export interface FixtureReportOutputs {
  readonly jsonPath: string;
  readonly htmlPath: string;
}

export interface FixtureRunnerOptions {
  readonly outputs?: FixtureReportOutputs;
}

export interface FixtureWorkbook {
  readonly def: WorkbookDef;
  readonly inputs: CellValueMap;
  readonly target: CellAddr;
}

/**
 * Turn one golden case into the engine-neutral workbook and value map expected
 * by ICalcEngine. The formula cell is part of the definition; every fixture
 * input is both a literal definition cell and an entry in the input map.
 */
export function workbookFromFixture(testCase: FixtureCase): FixtureWorkbook {
  const cellsByKey = new Map<string, CellDef>();
  const inputs = new Map<string, CellValue>();

  for (const [reference, value] of Object.entries(testCase.inputs)) {
    const addr = parseA1(reference);
    const key = cellKey(addr);
    cellsByKey.set(key, { addr, value });
    inputs.set(key, value);
  }

  // Precedents that are themselves formulas. Only used where the nesting is
  // the thing under test — `SUBTOTAL` ignoring inner `SUBTOTAL` results is the
  // case that matters. They are definition cells, never input values: their
  // value is the engine's to compute, which is the whole point.
  for (const [reference, formula] of Object.entries(testCase.inputFormulas ?? {})) {
    const addr = parseA1(reference);
    cellsByKey.set(cellKey(addr), { addr, formula });
  }

  const target = parseA1(testCase.target);
  cellsByKey.set(cellKey(target), { addr: target, formula: testCase.formula });

  const cellsBySheet = new Map<string, CellDef[]>();
  for (const cell of cellsByKey.values()) {
    const sheetCells = cellsBySheet.get(cell.addr.sheet) ?? [];
    sheetCells.push(cell);
    cellsBySheet.set(cell.addr.sheet, sheetCells);
  }

  const sheets: SheetDef[] = [...cellsBySheet.entries()].map(([name, cells]) => ({
    name,
    cells: cells.sort((left, right) => {
      if (left.addr.row !== right.addr.row) {
        return left.addr.row - right.addr.row;
      }
      return left.addr.col - right.addr.col;
    }),
  }));

  return {
    def: { sheets },
    inputs,
    target,
  };
}

/** Stable identity for a fixture workbook, useful to engine test doubles. */
export function workbookSignature(workbook: FixtureWorkbook): string {
  const formulaCell = workbook.def.sheets
    .flatMap((sheet) => sheet.cells)
    .find((cell) => cell.formula !== undefined);

  if (!formulaCell?.formula) {
    throw new Error('Fixture workbook has no formula cell');
  }

  return JSON.stringify({
    target: cellKey(formulaCell.addr),
    formula: formulaCell.formula,
    inputs: [...workbook.inputs.entries()].sort(([left], [right]) => left.localeCompare(right)),
  });
}

function emptyCounts(): OutcomeCounts {
  return { pass: 0, mismatch: 0, unsupported: 0 };
}

function increment(counts: OutcomeCounts, outcome: FixtureOutcome): void {
  counts[outcome] += 1;
}

function errorDetails(error: unknown): { name: string; message: string } {
  if (error instanceof Error) {
    return { name: error.name, message: error.message };
  }
  return { name: 'UnknownError', message: String(error) };
}

function valueText(value: unknown): string {
  const json = JSON.stringify(value);
  return json === undefined ? String(value) : json;
}

function collectReport(
  suite: FixtureSuite,
  cases: readonly FixtureCaseResult[],
  errors: readonly FixtureRunnerError[],
): FixtureRunReport {
  const counts = emptyCounts();
  const byStratum = Object.fromEntries(
    FIXTURE_STRATA.map((stratum) => [stratum, emptyCounts()]),
  ) as Record<FixtureStratum, OutcomeCounts>;
  const byFunction: Record<string, OutcomeCounts> = {};
  const unsupportedFunctions = new Set<string>();
  const mismatches: FixtureMismatch[] = [];

  for (const result of cases) {
    if (result.outcome === null) {
      continue;
    }

    increment(counts, result.outcome);
    increment(byStratum[result.stratum], result.outcome);

    for (const functionName of new Set(result.functions)) {
      byFunction[functionName] ??= emptyCounts();
      increment(byFunction[functionName], result.outcome);
    }

    if (result.outcome === 'unsupported' && result.unsupportedFunction) {
      unsupportedFunctions.add(result.unsupportedFunction);
    }

    if (result.outcome === 'mismatch' && result.actual !== undefined) {
      mismatches.push({
        caseId: result.id,
        stratum: result.stratum,
        formula: result.formula,
        expected: result.expected,
        actual: result.actual,
      });
    }
  }

  // A case only fails when its outcome differs from what a correct engine is
  // expected to produce. The four unbuilt `AGG` family members are specified to
  // come back `unsupported` (D42); counting them as failures would mean a fully
  // correct Phase 1 engine can never turn the gate green, and a gate that is
  // always red is a gate nobody reads.
  const unexpected = cases.filter((result) => result.outcome !== result.expectedOutcome);
  const failureCount = unexpected.length + errors.length;

  return {
    reportVersion: 1,
    generatedAt: new Date().toISOString(),
    suiteVersion: suite.version,
    totalCases: cases.length,
    counts,
    failureCount,
    byStratum,
    byFunction,
    unsupportedFunctions: [...unsupportedFunctions].sort(),
    mismatches,
    errors,
    cases,
  };
}

/** Run every case, collecting failures instead of stopping at the first one. */
export async function runFixtureSuite(
  engine: ICalcEngine,
  suite: FixtureSuite,
  options: FixtureRunnerOptions = {},
): Promise<FixtureRunReport> {
  const results: FixtureCaseResult[] = [];
  const errors: FixtureRunnerError[] = [];

  for (const testCase of suite.cases) {
    const workbook = workbookFromFixture(testCase);
    const platformData = testCase.platformData
      ? new Map(Object.entries(testCase.platformData))
      : undefined;
    const tolerance = testCase.toleranceOverride ?? COMPARISON.relativeTolerance;
    let outcome: FixtureOutcome | null = null;
    let actual: CellValue | undefined;
    let unsupportedFunction: string | undefined;
    let phase: FixtureRunnerError['phase'] = 'load';
    let session: Parameters<ICalcEngine['getValue']>[0] | undefined;

    try {
      session = await engine.loadWorkbook(workbook.def, workbook.inputs, platformData
        ? { platformData }
        : undefined);
      phase = 'recalc';
      await engine.recalcAll(session);
      phase = 'read';
      actual = engine.getValue(session, workbook.target);
      outcome = matches(actual, testCase.expected, tolerance) ? 'pass' : 'mismatch';
    } catch (error) {
      if (error instanceof UnsupportedFunctionError) {
        outcome = 'unsupported';
        unsupportedFunction = error.functionName.toUpperCase();
      } else {
        const details = errorDetails(error);
        errors.push({ caseId: testCase.id, phase, ...details });
      }
    } finally {
      if (session) {
        try {
          phase = 'dispose';
          engine.dispose(session);
        } catch (error) {
          const details = errorDetails(error);
          errors.push({ caseId: testCase.id, phase, ...details });
        }
      }
    }

    results.push({
      id: testCase.id,
      stratum: testCase.stratum,
      functions: testCase.functions,
      formula: testCase.formula,
      expected: testCase.expected,
      expectedOutcome: testCase.expectedOutcome,
      tolerance,
      outcome,
      ...(actual === undefined ? {} : { actual }),
      ...(unsupportedFunction === undefined ? {} : { unsupportedFunction }),
    });
  }

  const report = collectReport(suite, results, errors);
  if (options.outputs) {
    writeFixtureReports(report, options.outputs);
  }
  return report;
}

export function fixtureRunExitCode(report: FixtureRunReport): 0 | 1 {
  return report.failureCount === 0 ? 0 : 1;
}

export function formatHumanSummary(report: FixtureRunReport): string {
  const lines = [
    `Fixture runner: ${report.totalCases} cases`,
    `pass=${report.counts.pass} mismatch=${report.counts.mismatch} unsupported=${report.counts.unsupported} errors=${report.errors.length}`,
    '',
    'By stratum:',
  ];

  for (const stratum of FIXTURE_STRATA) {
    const counts = report.byStratum[stratum] ?? emptyCounts();
    lines.push(
      `  ${stratum}: pass=${counts.pass} mismatch=${counts.mismatch} unsupported=${counts.unsupported}`,
    );
  }

  lines.push('', 'By function:');
  for (const functionName of Object.keys(report.byFunction).sort()) {
    const counts = report.byFunction[functionName] ?? emptyCounts();
    lines.push(
      `  ${functionName}: pass=${counts.pass} mismatch=${counts.mismatch} unsupported=${counts.unsupported}`,
    );
  }

  lines.push('', 'Unsupported functions:');
  lines.push(
    ...(report.unsupportedFunctions.length > 0
      ? report.unsupportedFunctions.map((functionName) => `  ${functionName}`)
      : ['  none']),
  );

  lines.push('', 'Mismatches:');
  lines.push(
    ...(report.mismatches.length > 0
      ? report.mismatches.map(
          (mismatch) =>
            `  ${mismatch.caseId}: ${mismatch.formula} expected=${valueText(mismatch.expected)} actual=${valueText(mismatch.actual)}`,
        )
      : ['  none']),
  );

  if (report.errors.length > 0) {
    lines.push('', 'Runner errors:');
    lines.push(
      ...report.errors.map(
        (error) => `  ${error.caseId} (${error.phase}): ${error.name}: ${error.message}`,
      ),
    );
  }

  return lines.join('\n');
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function countsRow(label: string, counts: OutcomeCounts): string {
  return `<tr><th scope="row">${escapeHtml(label)}</th><td>${counts.pass}</td><td>${counts.mismatch}</td><td>${counts.unsupported}</td></tr>`;
}

/** Render a disk-openable report with inline CSS and no external resources. */
export function renderHtmlReport(report: FixtureRunReport): string {
  const stratumRows = FIXTURE_STRATA
    .map((stratum) => countsRow(stratum, report.byStratum[stratum] ?? emptyCounts()))
    .join('');
  const functionRows = Object.keys(report.byFunction)
    .sort()
    .map((functionName) =>
      countsRow(functionName, report.byFunction[functionName] ?? emptyCounts()),
    )
    .join('');
  const unsupported = report.unsupportedFunctions.length
    ? report.unsupportedFunctions.map((name) => `<li>${escapeHtml(name)}</li>`).join('')
    : '<li>None</li>';
  const mismatches = report.mismatches.length
    ? report.mismatches
        .map(
          (mismatch) =>
            `<tr><td>${escapeHtml(mismatch.caseId)}</td><td><code>${escapeHtml(mismatch.formula)}</code></td><td><code>${escapeHtml(valueText(mismatch.expected))}</code></td><td><code>${escapeHtml(valueText(mismatch.actual))}</code></td></tr>`,
        )
        .join('')
    : '<tr><td colspan="4">None</td></tr>';
  const errorRows = report.errors
    .map(
      (error) =>
        `<tr><td>${escapeHtml(error.caseId)}</td><td>${escapeHtml(error.phase)}</td><td>${escapeHtml(error.name)}</td><td>${escapeHtml(error.message)}</td></tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>TIDE fixture report</title>
  <style>
    :root { color-scheme: light; font-family: system-ui, sans-serif; }
    body { margin: 2rem auto; max-width: 1100px; padding: 0 1rem; color: #17202a; background: #f7f9fb; }
    h1, h2 { color: #102a43; }
    .cards { display: flex; flex-wrap: wrap; gap: .75rem; margin: 1rem 0 2rem; }
    .card { background: white; border: 1px solid #d9e2ec; border-radius: .5rem; min-width: 9rem; padding: 1rem; }
    .card strong { display: block; font-size: 1.5rem; }
    table { border-collapse: collapse; background: white; margin: .75rem 0 2rem; width: 100%; }
    th, td { border: 1px solid #d9e2ec; padding: .5rem .65rem; text-align: left; vertical-align: top; }
    thead th { background: #eaf2f8; }
    code { overflow-wrap: anywhere; }
    .fail { color: #a61b1b; }
    .pass { color: #176b3a; }
  </style>
</head>
<body>
  <h1>TIDE fixture report</h1>
  <p>Generated ${escapeHtml(report.generatedAt)}. Report version ${report.reportVersion}.</p>
  <div class="cards">
    <div class="card"><strong>${report.totalCases}</strong>cases</div>
    <div class="card pass"><strong>${report.counts.pass}</strong>pass</div>
    <div class="card"><strong>${report.counts.mismatch}</strong>mismatch</div>
    <div class="card"><strong>${report.counts.unsupported}</strong>unsupported</div>
    <div class="card"><strong>${report.errors.length}</strong>runner errors</div>
  </div>
  <h2>By stratum</h2>
  <table><thead><tr><th>Stratum</th><th>Pass</th><th>Mismatch</th><th>Unsupported</th></tr></thead><tbody>${stratumRows}</tbody></table>
  <h2>By function</h2>
  <table><thead><tr><th>Function</th><th>Pass</th><th>Mismatch</th><th>Unsupported</th></tr></thead><tbody>${functionRows}</tbody></table>
  <h2>Unsupported functions</h2>
  <ul>${unsupported}</ul>
  <h2>Mismatches</h2>
  <table><thead><tr><th>Case</th><th>Formula</th><th>Expected</th><th>Actual</th></tr></thead><tbody>${mismatches}</tbody></table>
  ${report.errors.length > 0 ? `<h2>Runner errors</h2><table><thead><tr><th>Case</th><th>Phase</th><th>Name</th><th>Message</th></tr></thead><tbody>${errorRows}</tbody></table>` : ''}
</body>
</html>
`;
}

export function writeFixtureReports(report: FixtureRunReport, outputs: FixtureReportOutputs): void {
  for (const outputPath of [outputs.jsonPath, outputs.htmlPath]) {
    mkdirSync(dirname(outputPath), { recursive: true });
  }
  writeFileSync(outputs.jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  writeFileSync(outputs.htmlPath, renderHtmlReport(report), 'utf8');
}
