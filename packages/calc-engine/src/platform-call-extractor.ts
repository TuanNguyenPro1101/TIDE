/**
 * Finding the platform-function calls in a workbook — and nothing else.
 *
 * ## Why this is not "writing a formula parser"
 *
 * `/AGENTS.md` bans writing a formula parser, and the ban is right: a parser we
 * maintain would drift from the one that actually evaluates, and the two would
 * disagree about a figure someone signed.
 *
 * This module writes no parser. It calls `LexerTreeBuilder` from
 * `@univerjs/engine-formula` — **the engine's own lexer**, the same code that
 * tokenises a formula before evaluating it. So there is exactly one thing in
 * the system that decides where a call starts and ends, which is the point of
 * the ban.
 *
 * That is also why this lives here rather than in the API: `packages/calc-engine`
 * and `packages/grid` are the only two places `@univerjs/*` may be imported
 * (D47), and no Univer type appears in anything exported below.
 *
 * ## What it deliberately does not know
 *
 * Whether a call is *allowed* is a template question, and the answer is an i18n
 * message key shown to a finance author (D29). This module reports a typed
 * violation with a cell address; the binding layer turns it into a
 * `template_issue`. Nothing here knows what a cash-flow forecast is.
 */

import { LexerTreeBuilder, sequenceNodeType } from '@univerjs/engine-formula';

import {
  isPlatformFunction,
  platformCallKey,
  type PlatformArg,
  type PlatformFunctionName,
} from './platform-functions';
import { cellKey, type CellAddr, type WorkbookDef } from './types';

/**
 * One argument as it appears in the formula text.
 *
 * A reference is kept as a reference on purpose. D40 allows an argument to be a
 * *static* cell, and whether a cell is static is a fact about the workbook, not
 * about the formula — so the decision belongs one step later, in
 * `resolvePlatformCall`, where the workbook is in hand.
 */
export type ExtractedArg =
  | { readonly kind: 'literal'; readonly value: PlatformArg }
  | { readonly kind: 'reference'; readonly ref: string };

export interface ExtractedPlatformCall {
  readonly at: CellAddr;
  readonly fn: PlatformFunctionName;
  readonly args: readonly ExtractedArg[];
  /** The formula text of just this call, for an error message the author can find. */
  readonly text: string;
}

export type PlatformArgViolation =
  | {
      readonly kind: 'NON_STATIC_ARGUMENT';
      readonly at: CellAddr;
      readonly fn: PlatformFunctionName;
      readonly argIndex: number;
      /** The cell the argument points at — the one the author has to fix. */
      readonly ref: string;
    }
  | {
      readonly kind: 'UNRESOLVABLE_ARGUMENT';
      readonly at: CellAddr;
      readonly fn: PlatformFunctionName;
      readonly argIndex: number;
      readonly ref: string;
    };

export interface ResolveOptions {
  /**
   * Cells a binding fills, keyed by `cellKey`. D40 calls these static: their
   * value is known before evaluation starts, which is the whole test — it is
   * just known by the binding layer rather than by the workbook.
   *
   * At publish the value is not known yet, so pass `undefined` and the call
   * comes back `deferred` rather than resolved. At materialise the binding has
   * resolved, so pass the value and the call resolves like any literal.
   */
  readonly boundCells?: ReadonlyMap<string, PlatformArg | undefined>;
}

export interface ResolvedPlatformCall {
  readonly at: CellAddr;
  readonly fn: PlatformFunctionName;
  readonly args: readonly PlatformArg[];
  /** Matches `platformCallKey`, so the resolver and the engine agree by construction. */
  readonly callKey: string;
}

interface SequenceNode {
  readonly nodeType: number;
  readonly token: string;
}

function isSequenceNode(node: unknown): node is SequenceNode {
  return typeof node === 'object' && node !== null && 'nodeType' in node && 'token' in node;
}

/** `"CASH_OPENING"` → `CASH_OPENING`; Excel escapes an inner quote by doubling it. */
function unquote(token: string): string {
  return token.slice(1, -1).replace(/""/g, '"');
}

function toArg(node: SequenceNode): ExtractedArg | null {
  switch (node.nodeType) {
    case sequenceNodeType.STRING:
      return { kind: 'literal', value: unquote(node.token) };
    case sequenceNodeType.NUMBER:
      return { kind: 'literal', value: Number(node.token) };
    case sequenceNodeType.REFERENCE:
      return { kind: 'reference', ref: node.token };
    default:
      return null;
  }
}

const lexerTreeBuilder = new LexerTreeBuilder();

/**
 * Every platform-function call in one formula, including calls nested inside
 * ordinary Excel functions — `IF(A1>0, PRIOR("X",1), 0)` contains one.
 */
export function extractCallsFromFormula(formula: string, at: CellAddr): ExtractedPlatformCall[] {
  const sequence = lexerTreeBuilder.sequenceNodesBuilder(formula);
  if (!sequence) return [];

  const calls: ExtractedPlatformCall[] = [];

  for (let index = 0; index < sequence.length; index += 1) {
    const node = sequence[index];
    if (!isSequenceNode(node)) continue;
    if (node.nodeType !== sequenceNodeType.FUNCTION) continue;
    if (!isPlatformFunction(node.token)) continue;

    const fn = node.token.toUpperCase() as PlatformFunctionName;
    const args: ExtractedArg[] = [];
    const text: string[] = [node.token];
    let depth = 0;
    let cursor = index + 1;
    // A nested platform call inside this one's arguments is found by the outer
    // loop on its own pass; here we only need to know where this call ends.
    for (; cursor < sequence.length; cursor += 1) {
      const inner = sequence[cursor];
      const token = isSequenceNode(inner) ? inner.token : String(inner);
      text.push(token);

      if (token === '(') { depth += 1; continue; }
      if (token === ')') {
        depth -= 1;
        if (depth === 0) break;
        continue;
      }
      if (depth === 1 && isSequenceNode(inner)) {
        const arg = toArg(inner);
        if (arg) args.push(arg);
      }
    }

    calls.push({ at, fn, args, text: text.join('') });
  }

  return calls;
}

/** Every platform-function call in a workbook, in sheet then cell order. */
export function extractPlatformCalls(def: WorkbookDef): ExtractedPlatformCall[] {
  const calls: ExtractedPlatformCall[] = [];
  for (const sheet of def.sheets) {
    for (const cell of sheet.cells) {
      if (cell.formula === undefined) continue;
      calls.push(...extractCallsFromFormula(cell.formula, cell.addr));
    }
  }
  return calls;
}

function staticValues(def: WorkbookDef): Map<string, PlatformArg> {
  const values = new Map<string, PlatformArg>();
  for (const sheet of def.sheets) {
    for (const cell of sheet.cells) {
      // A cell holding a formula is not static — that is the whole of D40. Its
      // value is not knowable until evaluation has started, and by then the
      // resolver has already had to decide what to fetch.
      if (cell.formula !== undefined) continue;
      const value = cell.value;
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        values.set(cellKey(cell.addr), value);
      }
    }
  }
  return values;
}

/**
 * Turn extracted calls into resolved ones, or report why they cannot be — D40.
 *
 * Both halves are returned. A publish that stopped at the first violation would
 * make an author fix one error, republish, and find the next; the validator
 * exists so they see the whole list at design time.
 */
export function resolvePlatformCalls(
  def: WorkbookDef,
  calls: readonly ExtractedPlatformCall[] = extractPlatformCalls(def),
  options: ResolveOptions = {},
): {
  readonly resolved: ResolvedPlatformCall[];
  /** Valid under D40, but waiting on a binding before it has a key. */
  readonly deferred: ExtractedPlatformCall[];
  readonly violations: PlatformArgViolation[];
} {
  const values = staticValues(def);
  const boundCells = options.boundCells ?? new Map<string, PlatformArg | undefined>();
  const resolved: ResolvedPlatformCall[] = [];
  const deferred: ExtractedPlatformCall[] = [];
  const violations: PlatformArgViolation[] = [];

  for (const call of calls) {
    const args: PlatformArg[] = [];
    let failed = false;
    let waiting = false;

    call.args.forEach((arg, argIndex) => {
      if (arg.kind === 'literal') {
        args.push(arg.value);
        return;
      }
      const ref = arg.ref.replace(/\$/g, '');
      const addr: CellAddr = { ...parseLocalRef(ref, call.at.sheet) };
      const key = cellKey(addr);

      if (boundCells.has(key)) {
        const bound = boundCells.get(key);
        if (bound === undefined) {
          waiting = true;
          return;
        }
        args.push(bound);
        return;
      }

      const value = values.get(key);
      if (value === undefined) {
        failed = true;
        violations.push({
          // Either the cell holds a formula, or it is not in the workbook at
          // all. Both are unusable to a resolver that must know what to fetch
          // before evaluation begins; the message distinguishes them.
          kind: hasCell(def, addr) ? 'NON_STATIC_ARGUMENT' : 'UNRESOLVABLE_ARGUMENT',
          at: call.at,
          fn: call.fn,
          argIndex,
          ref: arg.ref,
        });
        return;
      }
      args.push(value);
    });

    if (failed) continue;
    if (waiting) {
      deferred.push(call);
      continue;
    }
    resolved.push({
      at: call.at,
      fn: call.fn,
      args,
      callKey: platformCallKey({ fn: call.fn, args }),
    });
  }

  return { resolved, deferred, violations };
}

const LOCAL_REF = /^([A-Z]+)(\d+)$/;

/** `A5` relative to the sheet the formula lives on. Cross-sheet refs keep their sheet. */
function parseLocalRef(ref: string, sheet: string): CellAddr {
  const separator = ref.lastIndexOf('!');
  if (separator !== -1) {
    return parseLocalRef(ref.slice(separator + 1), ref.slice(0, separator).replace(/^'|'$/g, ''));
  }
  const match = LOCAL_REF.exec(ref.toUpperCase());
  if (!match) {
    return { sheet, row: -1, col: -1 };
  }
  let col = 0;
  for (const character of match[1]!) {
    col = col * 26 + (character.charCodeAt(0) - 64);
  }
  return { sheet, row: Number(match[2]) - 1, col: col - 1 };
}

function hasCell(def: WorkbookDef, addr: CellAddr): boolean {
  return def.sheets.some(
    (sheet) => sheet.name === addr.sheet
      && sheet.cells.some((cell) => cell.addr.row === addr.row && cell.addr.col === addr.col),
  );
}
