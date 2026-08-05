import { UnsupportedFunctionError, type ICalcEngine } from './engine';
import { workbookFromFixture } from './fixture-workbook';
import type { FixtureCase, FixtureStratum, FixtureSuite } from './fixture';
import type { CellValue } from './types';

export type ExactFixtureStatus = 'value' | 'unsupported' | 'error';

export interface ExactFixtureResult {
  readonly id: string;
  readonly stratum: FixtureStratum;
  readonly status: ExactFixtureStatus;
  /** JSON serialization is compared byte-for-byte between Node and Chromium. */
  readonly serializedValue: string;
  readonly value?: CellValue;
  readonly unsupportedFunction?: string;
  readonly error?: { readonly name: string; readonly message: string };
}

export interface ExactFixtureReport {
  readonly reportVersion: 1;
  readonly totalCases: number;
  readonly results: readonly ExactFixtureResult[];
}

function serialize(value: unknown): string {
  const result = JSON.stringify(value);
  if (result === undefined) {
    throw new Error('Fixture parity value is not JSON serializable');
  }
  return result;
}

function errorDetails(error: unknown): { name: string; message: string } {
  if (error instanceof Error) {
    return { name: error.name, message: error.message };
  }
  return { name: 'UnknownError', message: String(error) };
}

/** Evaluate one case with no numeric tolerance or golden-value substitution. */
export async function evaluateFixtureExactly(
  engine: ICalcEngine,
  testCase: FixtureCase,
): Promise<ExactFixtureResult> {
  const workbook = workbookFromFixture(testCase);
  const platformData = testCase.platformData
    ? new Map(Object.entries(testCase.platformData))
    : undefined;
  let session: Parameters<ICalcEngine['getValue']>[0] | undefined;

  try {
    session = await engine.loadWorkbook(
      workbook.def,
      workbook.inputs,
      platformData ? { platformData } : undefined,
    );
    await engine.recalcAll(session);
    const value = engine.getValue(session, workbook.target);
    return {
      id: testCase.id,
      stratum: testCase.stratum,
      status: 'value',
      value,
      serializedValue: serialize({ status: 'value', value }),
    };
  } catch (error) {
    if (error instanceof UnsupportedFunctionError) {
      const unsupportedFunction = error.functionName.toUpperCase();
      return {
        id: testCase.id,
        stratum: testCase.stratum,
        status: 'unsupported',
        unsupportedFunction,
        serializedValue: serialize({ status: 'unsupported', unsupportedFunction }),
      };
    }

    const details = errorDetails(error);
    return {
      id: testCase.id,
      stratum: testCase.stratum,
      status: 'error',
      error: details,
      serializedValue: serialize({ status: 'error', error: details }),
    };
  } finally {
    if (session) {
      engine.dispose(session);
    }
  }
}

/** Run all cases and retain every result so parity never hides a later divergence. */
export async function runFixtureExactly(
  engine: ICalcEngine,
  suite: FixtureSuite,
  options: { readonly concurrency?: number } = {},
): Promise<ExactFixtureReport> {
  const results: ExactFixtureResult[] = [];
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? 1));
  for (let index = 0; index < suite.cases.length; index += concurrency) {
    const batch = suite.cases.slice(index, index + concurrency);
    results.push(...await Promise.all(batch.map((testCase) => evaluateFixtureExactly(engine, testCase))));
  }
  return { reportVersion: 1, totalCases: results.length, results };
}
