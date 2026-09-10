/**
 * Engine-neutral value and address types.
 *
 * Nothing in this file may reference a concrete engine. If a type here cannot
 * be expressed without naming Univer, the abstraction is wrong — fix the
 * abstraction, do not leak the type.
 */

/** Excel error values. The engine reports these; it never throws for them. */
export type CellErrorCode =
  | '#REF!'
  | '#DIV/0!'
  | '#VALUE!'
  | '#NAME?'
  | '#N/A'
  | '#NULL!'
  | '#NUM!';

export interface CellError {
  readonly kind: 'error';
  readonly code: CellErrorCode;
}

/**
 * A calculated or entered cell value.
 *
 * `null` means empty. An empty cell and a cell holding 0 are different things
 * in every aggregation rule we have, so they must stay distinguishable.
 */
export type CellValue = number | string | boolean | CellError | null;

/**
 * Normalize user-entered text at the engine boundary.
 *
 * Excel text functions count the code points they receive. NFC gives the
 * server and browser one representation for Vietnamese text, so LEN/LEFT/
 * RIGHT/MID cannot silently disagree just because an input arrived as NFD.
 */
export function normalizeCellValue(value: CellValue): CellValue {
  return typeof value === 'string' ? value.normalize('NFC') : value;
}

/**
 * Zero-based sheet-relative coordinate.
 *
 * Deliberately not A1 notation: A1 is a presentation format, it is ambiguous
 * across locales, and arithmetic on it invites the off-by-one bugs that the
 * `OFFSET($X$n,ROW()-n,0)` idiom is made of. Fixtures may be authored in A1
 * and converted on load — see `parseA1`.
 */
export interface CellAddr {
  readonly sheet: string;
  readonly row: number;
  readonly col: number;
}

/** A cell whose value changed as a result of an edit or a recalculation. */
export interface CellDelta {
  readonly addr: CellAddr;
  readonly before: CellValue;
  readonly after: CellValue;
}

/**
 * Sparse address→value map. Keyed by `sheet!row:col` via `cellKey`, because
 * structural keys are not usable as Map keys in JavaScript.
 */
export type CellValueMap = ReadonlyMap<string, CellValue>;

export function cellKey(addr: CellAddr): string {
  return `${addr.sheet}!${addr.row}:${addr.col}`;
}

const A1_PATTERN = /^(?:'([^']+)'|([^!]+))!\$?([A-Z]+)\$?(\d+)$/;

/**
 * Parse `Sheet1!B7` or `'Parent Co'!$F$34` into a `CellAddr`.
 *
 * Provided for fixture authoring and for reading formulas out of real
 * workbooks. Product code should carry `CellAddr` and never re-parse strings.
 */
export function parseA1(reference: string): CellAddr {
  const match = A1_PATTERN.exec(reference.trim());
  if (!match) {
    throw new Error(`Not an absolute A1 reference: ${reference}`);
  }

  const sheet = match[1] ?? match[2];
  const columnLetters = match[3];
  const rowDigits = match[4];
  if (sheet === undefined || columnLetters === undefined || rowDigits === undefined) {
    throw new Error(`Not an absolute A1 reference: ${reference}`);
  }

  let col = 0;
  for (const letter of columnLetters) {
    col = col * 26 + (letter.charCodeAt(0) - 64);
  }

  return {
    sheet,
    row: Number(rowDigits) - 1,
    col: col - 1,
  };
}

/** A single cell as defined by a template: a formula, a literal, or empty. */
export interface CellDef {
  readonly addr: CellAddr;
  /** Excel formula without the leading `=`. Mutually exclusive with `value`. */
  readonly formula?: string;
  /** Literal content for input and reference cells. */
  readonly value?: CellValue;
  /**
   * Whether the user may type here. Derived from `input_mode` (D8) by the
   * binding layer; the engine only enforces it.
   */
  readonly locked?: boolean;
  /** Excel number-format code, e.g. '#,##0'. Engine-neutral on purpose. */
  readonly numberFormat?: string;
  /**
   * Codes this cell accepts, in catalogue order. Derived from a MEMBER
   * binding's dimension by the API at materialisation; never authored. The
   * server is the control (it refuses an unknown code at submit) — this is
   * what the grid offers.
   */
  readonly vocabulary?: readonly string[];
}

export interface SheetDef {
  readonly name: string;
  readonly cells: readonly CellDef[];
  /** Authored presentation width in pixels; absent columns use engine auto-fit. */
  readonly columnWidths?: Readonly<Record<number, number>>;
}

/**
 * A workbook as the template layer describes it.
 *
 * This is layout plus formulas — never the source of truth for data. Data
 * lives in the fact store. A `WorkbookDef` must be reconstructible from
 * `template` + `cell_binding` + facts, and nothing may be stored only here.
 */
export interface WorkbookDef {
  readonly sheets: readonly SheetDef[];
}
