import {
  UnsupportedFunctionError,
  type CalcSession,
  type ICalcEngine,
  type LoadOptions,
} from '../src/engine';
import {
  workbookFromFixture,
  workbookSignature,
  type FixtureWorkbook,
} from '../src/fixture-runner';
import type { FixtureCase } from '../src/fixture';
import type { PlatformDataset } from '../src/platform-functions';
import { cellKey, type CellAddr, type CellDelta, type CellValue, type CellValueMap, type WorkbookDef } from '../src/types';

export type FakeBehavior =
  | { readonly kind: 'correct' }
  | { readonly kind: 'value'; readonly value: CellValue }
  | { readonly kind: 'unsupported'; readonly functionName: string };

interface FakeSession extends CalcSession {
  readonly target: CellAddr;
  readonly formula: string;
  readonly signature: string;
  readonly values: Map<string, CellValue>;
  disposed: boolean;
}

export interface FakeCalcEngineOptions {
  readonly expectedBySignature: ReadonlyMap<string, CellValue>;
  readonly behaviorBySignature?: ReadonlyMap<string, FakeBehavior>;
  readonly defaultBehavior?: FakeBehavior;
}

function formulaCell(workbook: WorkbookDef) {
  const cell = workbook.sheets.flatMap((sheet) => sheet.cells).find((candidate) => candidate.formula);
  if (!cell?.formula) {
    throw new Error('FakeCalcEngine received a workbook without a formula cell');
  }
  return cell;
}

export function signatureForFixture(testCase: FixtureCase): string {
  return workbookSignature(workbookFromFixture(testCase));
}

export class FakeCalcEngine implements ICalcEngine {
  public disposedSessions = 0;

  public lastPlatformData: PlatformDataset | undefined;

  private readonly expectedBySignature: ReadonlyMap<string, CellValue>;

  private readonly behaviorBySignature: ReadonlyMap<string, FakeBehavior>;

  private readonly defaultBehavior: FakeBehavior;

  constructor(options: FakeCalcEngineOptions) {
    this.expectedBySignature = options.expectedBySignature;
    this.behaviorBySignature = options.behaviorBySignature ?? new Map();
    this.defaultBehavior = options.defaultBehavior ?? { kind: 'correct' };
  }

  async loadWorkbook(def: WorkbookDef, inputs: CellValueMap, options?: LoadOptions): Promise<CalcSession> {
    const cell = formulaCell(def);
    const target = cell.addr;
    const workbook: FixtureWorkbook = { def, inputs, target };
    this.lastPlatformData = options?.platformData;
    return {
      __brand: 'CalcSession',
      target,
      formula: cell.formula,
      signature: workbookSignature(workbook),
      values: new Map(),
      disposed: false,
    };
  }

  async setCellValue(session: CalcSession, addr: CellAddr, value: CellValue): Promise<readonly CellDelta[]> {
    const fakeSession = this.session(session);
    const key = cellKey(addr);
    const before = fakeSession.values.get(key) ?? null;
    fakeSession.values.set(key, value);
    return [{ addr, before, after: value }];
  }

  async recalcAll(session: CalcSession): Promise<CellValueMap> {
    const fakeSession = this.session(session);
    const behavior = this.behaviorBySignature.get(fakeSession.signature) ?? this.defaultBehavior;

    if (behavior.kind === 'unsupported') {
      throw new UnsupportedFunctionError(behavior.functionName, fakeSession.target);
    }

    let value: CellValue;
    if (behavior.kind === 'value') {
      value = behavior.value;
    } else {
      if (!this.expectedBySignature.has(fakeSession.signature)) {
        throw new Error(`No fake expected value configured for ${fakeSession.signature}`);
      }
      value = this.expectedBySignature.get(fakeSession.signature) ?? null;
    }

    fakeSession.values.set(cellKey(fakeSession.target), value);
    return new Map(fakeSession.values);
  }

  getValue(session: CalcSession, addr: CellAddr): CellValue {
    const fakeSession = this.session(session);
    return fakeSession.values.get(cellKey(addr)) ?? null;
  }

  getFormula(session: CalcSession, addr: CellAddr): string | null {
    const fakeSession = this.session(session);
    return cellKey(addr) === cellKey(fakeSession.target) ? fakeSession.formula : null;
  }

  dispose(session: CalcSession): void {
    const fakeSession = this.session(session);
    fakeSession.disposed = true;
    this.disposedSessions += 1;
  }

  private session(session: CalcSession): FakeSession {
    const fakeSession = session as FakeSession;
    if (fakeSession.disposed) {
      throw new Error('FakeCalcEngine session has been disposed');
    }
    return fakeSession;
  }
}
