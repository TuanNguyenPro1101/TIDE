/**
 * `ICalcEngine` backed by Univer OSS.
 *
 * This is the **only** file permitted to import `@univerjs/*` — ESLint enforces
 * it and a fixture test proves the rule fires. Nothing here may leak a Univer
 * type through an exported signature; if it needs to, the interface is wrong
 * and the interface is what changes.
 *
 * One Univer instance per session, disposed with the session. That is D16
 * taken literally: load, calculate, return, discard. It costs an instance
 * construction per submission and buys the ability to run any number of
 * server replicas without sticky sessions.
 */

import { CellValueType, LocaleType, Univer, UniverInstanceType } from '@univerjs/core';
import { FUniver } from '@univerjs/core/facade';
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula';
import { UniverSheetsPlugin } from '@univerjs/sheets';
import {
  FormulaCalculationSessionController,
  TriggerCalculationController,
  UniverSheetsFormulaPlugin,
} from '@univerjs/sheets-formula';
import '@univerjs/sheets/facade';
import '@univerjs/sheets-formula/facade';

import { UnsupportedFunctionError, type CalcSession, type ICalcEngine, type LoadOptions } from './engine';
import {
  PHASE_1_PLATFORM_FUNCTIONS,
  PLATFORM_FUNCTIONS,
  platformCallKey,
  type PlatformDataset,
} from './platform-functions';
import {
  cellKey,
  type CellAddr,
  type CellDelta,
  type CellValue,
  type CellValueMap,
  type WorkbookDef,
  normalizeCellValue,
} from './types';

const CALCULATION_TIMEOUT_MS = 30_000;

interface UniverSession {
  readonly __brand: 'CalcSession';
  readonly univer: Univer;
  readonly api: ReturnType<typeof FUniver.newAPI>;
  readonly sheetNames: readonly string[];
  disposed: boolean;
}

/** Univer reports errors as `#N/A`-style strings in the cell value. */
const ERROR_TEXT = new Set(['#REF!', '#DIV/0!', '#VALUE!', '#NAME?', '#N/A', '#NULL!', '#NUM!']);

/**
 * `#NAME?` from a platform function means the function was never registered —
 * a named, reportable gap, not a wrong answer. The family members Phase 1 does
 * not build (D42) land here, and Gate 1 must count them as `unsupported`.
 */
const PLATFORM_NAMES: ReadonlySet<string> = new Set(PLATFORM_FUNCTIONS);

/**
 * Univer stores a cell's declared type alongside its value. Reading only the
 * value turns `TRUE` into `1`, which then fails a golden case for a reason
 * that has nothing to do with the engine.
 */
function toCellValue(raw: unknown, type?: unknown): CellValue {
  if (raw === undefined || raw === null || raw === '') {
    return null;
  }
  if (typeof raw === 'string' && ERROR_TEXT.has(raw)) {
    return { kind: 'error', code: raw as never };
  }
  if (type === CellValueType.BOOLEAN) {
    return Boolean(raw);
  }
  if (typeof raw === 'number' || typeof raw === 'boolean' || typeof raw === 'string') {
    return normalizeCellValue(raw);
  }
  return null;
}

function session(handle: CalcSession): UniverSession {
  const value = handle as unknown as UniverSession;
  if (value.disposed) {
    throw new Error('Calc session already disposed — a stale figure is worse than an error');
  }
  return value;
}

export class UniverCalcEngine implements ICalcEngine {
  async loadWorkbook(
    def: WorkbookDef,
    inputs: CellValueMap,
    options: LoadOptions = {},
  ): Promise<CalcSession> {
    const univer = new Univer({ locale: LocaleType.EN_US, locales: {} });
    univer.registerPlugin(UniverFormulaEnginePlugin);
    univer.registerPlugin(UniverSheetsPlugin);
    univer.registerPlugin(UniverSheetsFormulaPlugin);

    const sheetNames = def.sheets.map((sheet) => sheet.name);
    const sheets: Record<string, unknown> = {};
    let maxColumns = 1;

    for (const sheet of def.sheets) {
      const cellData: Record<number, Record<number, unknown>> = {};
      for (const cell of sheet.cells) {
        const row = (cellData[cell.addr.row] ??= {});
        if (cell.formula !== undefined) {
          row[cell.addr.col] = { f: `=${cell.formula.normalize('NFC')}` };
        } else {
          const supplied = inputs.get(cellKey(cell.addr));
          const value = normalizeCellValue(supplied === undefined ? (cell.value ?? null) : supplied);
          row[cell.addr.col] = value === null || value === undefined ? {} : { v: value };
        }
        maxColumns = Math.max(maxColumns, cell.addr.col + 1);
      }
      const rows = sheet.cells.reduce((max, cell) => Math.max(max, cell.addr.row + 1), 1);
      sheets[sheet.name] = {
        id: sheet.name,
        name: sheet.name,
        rowCount: rows + 10,
        columnCount: maxColumns + 10,
        cellData,
      };
    }

    univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
      id: 'tide',
      sheetOrder: sheetNames,
      sheets,
    });

    // Univer normally touches these controllers from the rendered lifecycle.
    // The calculation engine intentionally has no UI plugin, so that lifecycle
    // does not run in Chromium. Force the same formula controllers here; this
    // keeps browser evaluation real rather than treating a calculation timeout
    // as a successful parity result.
    univer.__getInjector().get(TriggerCalculationController);
    univer.__getInjector().get(FormulaCalculationSessionController);

    const api = FUniver.newAPI(univer);
    registerPlatformFunctions(api, options.platformData);
    await api.getFormula().onCalculationResultApplied(CALCULATION_TIMEOUT_MS);

    const handle: UniverSession = {
      __brand: 'CalcSession',
      univer,
      api,
      sheetNames,
      disposed: false,
    };
    return handle as unknown as CalcSession;
  }

  async setCellValue(
    handle: CalcSession,
    addr: CellAddr,
    value: CellValue,
  ): Promise<readonly CellDelta[]> {
    const active = session(handle);
    const sheet = active.api.getActiveWorkbook()?.getSheetByName(addr.sheet);
    if (!sheet) {
      throw new Error(`Unknown sheet ${addr.sheet}`);
    }
    const before = this.getValue(handle, addr);
    const normalized = normalizeCellValue(value);
    sheet.getRange(addr.row, addr.col).setValue(normalized === null ? '' : (normalized as never));
    await active.api.getFormula().onCalculationResultApplied(CALCULATION_TIMEOUT_MS);
    const after = this.getValue(handle, addr);
    return before === after ? [] : [{ addr, before, after }];
  }

  async recalcAll(handle: CalcSession): Promise<CellValueMap> {
    const active = session(handle);
    await active.api.getFormula().onCalculationResultApplied(CALCULATION_TIMEOUT_MS);

    const values = new Map<string, CellValue>();
    const workbook = active.api.getActiveWorkbook();
    for (const name of active.sheetNames) {
      const sheet = workbook?.getSheetByName(name);
      if (!sheet) {
        continue;
      }
      const data = sheet.getSheet().getCellMatrix();
      data.forValue((row: number, col: number, cell) => {
        const value = toCellValue(cell?.v, cell?.t);
        if (value !== null) {
          values.set(cellKey({ sheet: name, row, col }), value);
        }
        return true;
      });
    }
    return values;
  }

  getValue(handle: CalcSession, addr: CellAddr): CellValue {
    const active = session(handle);
    const sheet = active.api.getActiveWorkbook()?.getSheetByName(addr.sheet);
    if (!sheet) {
      return null;
    }
    const cell = sheet.getSheet().getCellMatrix().getValue(addr.row, addr.col);
    const value = toCellValue(cell?.v, cell?.t);

    // `#NAME?` on a cell whose formula calls a platform function means the
    // function is not registered — Phase 1 deliberately does not build the
    // whole AGG family (D42). Report it as a named gap, never as a bad number.
    if (value !== null && typeof value === 'object' && value.code === '#NAME?') {
      const formula = this.getFormula(handle, addr) ?? '';
      const called = [...PLATFORM_NAMES].find((name) =>
        new RegExp(`(?<![A-Z])${name}\\s*\\(`).test(formula.toUpperCase()),
      );
      if (called) {
        throw new UnsupportedFunctionError(called, addr);
      }
    }
    return value;
  }

  getFormula(handle: CalcSession, addr: CellAddr): string | null {
    const active = session(handle);
    const sheet = active.api.getActiveWorkbook()?.getSheetByName(addr.sheet);
    if (!sheet) {
      return null;
    }
    const raw = sheet.getRange(addr.row, addr.col).getFormula();
    if (typeof raw !== 'string' || raw.length === 0) {
      return null;
    }
    return raw.startsWith('=') ? raw.slice(1) : raw;
  }

  dispose(handle: CalcSession): void {
    const value = handle as unknown as UniverSession;
    if (value.disposed) {
      return;
    }
    value.disposed = true;
    value.univer.dispose();
  }
}

/**
 * Wire the platform functions to the dataset the binding layer resolved before
 * load (D36). The registered implementation is a **map lookup and nothing
 * else** — no I/O, no clock, no database. That is what lets the identical
 * workbook evaluate in a browser, and what keeps server calculation stateless.
 *
 * A call the resolver did not supply is `#N/A`, never `0` (D42). A silent zero
 * in a cash-flow forecast is the failure this architecture exists to prevent.
 */
function registerPlatformFunctions(
  api: ReturnType<typeof FUniver.newAPI>,
  dataset: PlatformDataset | undefined,
): void {
  const formula = api.getFormula();
  // Only what Phase 1 implements. Leaving the rest unregistered is deliberate:
  // Univer answers `#NAME?`, which `getValue` turns into a reportable
  // UnsupportedFunctionError instead of a silent number.
  for (const name of PHASE_1_PLATFORM_FUNCTIONS) {
    formula.registerFunction(
      name,
      (...args: unknown[]) => {
        const key = platformCallKey({
          fn: name,
          args: args.map((arg) => unwrap(arg)) as never,
        });
        const hit = dataset?.get(key);
        // A call the resolver did not supply, or supplied as an error, is
        // `#N/A` (D42). Univer takes the error as its literal string.
        if (hit === undefined || (hit !== null && typeof hit === 'object' && 'kind' in hit)) {
          return '#N/A';
        }
        return normalizeCellValue(hit as CellValue) as never;
      },
      `TIDE platform function ${name}`,
    );
  }
}

/** Univer hands arguments in as value objects; the dataset key needs scalars. */
function unwrap(arg: unknown): unknown {
  if (arg !== null && typeof arg === 'object') {
    const candidate = arg as { getValue?: () => unknown; value?: unknown };
    if (typeof candidate.getValue === 'function') {
      return candidate.getValue();
    }
    if ('value' in candidate) {
      return candidate.value;
    }
  }
  return arg;
}

export { UnsupportedFunctionError };
