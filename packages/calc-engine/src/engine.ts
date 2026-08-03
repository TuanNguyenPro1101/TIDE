/**
 * `ICalcEngine` — the only way the product talks to a formula engine.
 *
 * Univer is the chosen engine (Apache-2.0, pinned). This interface exists
 * anyway, and it is not ceremony:
 *
 *  - the engine may fail to meet the budget at Phase 2–3 scale;
 *  - the OSS/Pro boundary may move in a future release;
 *  - the client may raise a question about provenance.
 *
 * Behind an interface, replacing the engine costs about two weeks. Without
 * one, it means rewriting the product. Nothing outside
 * `packages/calc-engine/` may import `@univerjs/*` — ESLint enforces this and
 * a fixture test proves the rule fires.
 */

import type { PlatformDataset } from './platform-functions';
import type { CellAddr, CellDelta, CellValue, CellValueMap, WorkbookDef } from './types';

/**
 * An opaque handle to a loaded workbook.
 *
 * Deliberately opaque: callers may not reach inside, so no engine detail can
 * leak into product code through it.
 *
 * **A session never outlives a request on the server** (D16). Load, calculate,
 * return, dispose. Caching sessions in server memory would force sticky
 * sessions, put hundreds of workbooks in RAM at period close, and lose
 * everything on restart. The browser is the one place a session is legitimately
 * long-lived — that is what makes typing feel instant.
 */
export interface CalcSession {
  readonly __brand: 'CalcSession';
}

export interface LoadOptions {
  /**
   * Values for every platform-function call in the workbook, resolved before
   * load (D36). Omit only for workbooks that contain none — a golden-file
   * fixture for plain Excel functions, for example.
   */
  readonly platformData?: PlatformDataset;
}

export interface ICalcEngine {
  /**
   * Build a calculating workbook from a template definition and its input
   * values, and evaluate it once.
   *
   * `inputs` supplies the values of input cells — user entries, figures
   * carried from the previous period, reference data. It is separate from
   * `def` because the definition is per template version while the values are
   * per submission: the same `WorkbookDef` serves every unit and every period.
   */
  loadWorkbook(def: WorkbookDef, inputs: CellValueMap, options?: LoadOptions): Promise<CalcSession>;

  /**
   * Apply one edit and return every cell whose value changed.
   *
   * The deltas are what the binding layer writes to `submission_cell_value`,
   * batched client-side (D17). Returning them beats an event subscription: no
   * listener lifecycle to leak, and the caller cannot miss a change that
   * happened before it subscribed.
   *
   * Rejects if the cell is locked (D8).
   */
  setCellValue(session: CalcSession, addr: CellAddr, value: CellValue): Promise<readonly CellDelta[]>;

  /**
   * Recalculate everything and return the full value map.
   *
   * This is the server-side path behind submission (R5): the figures that
   * enter approval are the ones this returns, never the ones the browser
   * posted.
   */
  recalcAll(session: CalcSession): Promise<CellValueMap>;

  /** Current value of one cell. Pure read of already-computed state. */
  getValue(session: CalcSession, addr: CellAddr): CellValue;

  /**
   * The formula stored in a cell, without the leading `=`, or `null` if the
   * cell holds a literal. Needed by the cell-history UI, which must show the
   * user what produced a number (step 12 of the acceptance scenario).
   */
  getFormula(session: CalcSession, addr: CellAddr): string | null;

  /**
   * Release the session. Mandatory on the server, in a `finally`.
   *
   * Calling any other method afterwards throws rather than returning stale
   * values — a stale figure in a financial report is worse than an error.
   */
  dispose(session: CalcSession): void;
}

/**
 * Thrown when a workbook uses a function the engine does not implement.
 *
 * Carries the function name because the Gate 1 report is a list of exactly
 * these. Never catch this to substitute a hand-written implementation — that
 * is the banned half of D36.
 */
export class UnsupportedFunctionError extends Error {
  constructor(
    readonly functionName: string,
    readonly at?: CellAddr,
  ) {
    const where = at ? ` at ${at.sheet}!${at.row}:${at.col}` : '';
    super(`Engine does not support ${functionName}()${where}`);
    this.name = 'UnsupportedFunctionError';
  }
}
