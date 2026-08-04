/**
 * Platform semantic functions — D36.
 *
 * These are the functions a spreadsheet does not have and the product exists
 * to provide: they address data by business meaning (indicator, period,
 * entity, scenario) instead of by cell coordinate, so they survive a form
 * being restructured. They are a contractual commitment — Appendix A of the
 * scope document.
 *
 * They are NOT the same thing as reimplementing an Excel function the engine
 * happens to lack. That is forbidden (D36). If the engine is missing enough
 * Excel functions to matter, we change engine.
 *
 * ## Resolution happens before evaluation, never during
 *
 * The engine must never reach into the database. Two reasons, both hard:
 *
 *  - Server calculation is stateless and must stay that way (D16). A query
 *    inside the evaluation loop makes calculation depend on request-scoped
 *    infrastructure.
 *  - The same workbook evaluates in the browser, which has no database at all.
 *    Any design that queries mid-evaluation cannot run client-side, and
 *    instant recalculation while typing is the reason users accept the
 *    product.
 *
 * So the binding layer walks the template, collects every platform-function
 * call, resolves them all in one batch, and hands the engine a finished
 * `PlatformDataset`. The engine looks values up in memory.
 */

import type { CellValue } from './types';

export const PLATFORM_FUNCTIONS = [
  'PRIOR',
  'SAMEPERIOD',
  'YTD',
  /**
   * `QUARTER` is listed under date functions in Appendix A, but Excel has no
   * such function — it is period semantics, which is exactly what a platform
   * function is for. It resolves against the `period` tree (D15), not against
   * a date literal. Treating it as "an Excel function the engine is missing"
   * and hand-writing it would be the banned half of D36.
   */
  'QUARTER',
  /**
   * `TODAY` resolves from the **evaluation context injected at load**, never
   * from the system clock (D41).
   *
   * A volatile clock read breaks R5. A user entering at 23:50 and submitting at
   * 00:05 would have the server compute a different figure from the one on
   * their screen, and the number entering approval would be one nobody ever
   * saw. The context is pinned at submission and stored in
   * `derivation_snapshot` (D7), so recalculating a signed submission two years
   * later still reproduces the signed figure.
   */
  'TODAY',
  'PLAN',
  'ACTUAL',
  'VAR',
  'VARPCT',
  'ROLLUP',
  'FX',
  'RATE',
  /**
   * The aggregation family (D42, full specification in `AGG-SPEC.md`).
   *
   * One argument shape, aggregation carried by the **name** — the same way
   * Excel splits `SUMIFS`/`COUNTIFS`/`AVERAGEIFS`, which is the idiom the
   * client's authors already use. Putting the method in a trailing parameter
   * would have been impossible to extend: field/value varargs leave no room
   * for an optional trailing argument, so Phase 2 would have had to invent a
   * second, differently-shaped function for the same job.
   *
   * **Phase 1 implements `AGG` only.** The rest are specified and listed here
   * deliberately: a template using one must fail as `UnsupportedFunctionError`
   * — a named, reportable gap — rather than as an unknown name.
   *
   * The empty-set result belongs to each member, not to the family: `AGG` over
   * no matching records is `0`, but `AGGAVG` over no records is `#N/A`.
   */
  'AGG',
  'AGGCOUNT',
  'AGGAVG',
  'AGGMIN',
  'AGGMAX',
] as const;

/** Implemented in Phase 1. Everything else in the family reports as unsupported. */
export const PHASE_1_PLATFORM_FUNCTIONS: readonly PlatformFunctionName[] = [
  'PRIOR',
  'SAMEPERIOD',
  'YTD',
  'QUARTER',
  'TODAY',
  'PLAN',
  'ACTUAL',
  'VAR',
  'VARPCT',
  'ROLLUP',
  'FX',
  'RATE',
  'AGG',
];

export type PlatformFunctionName = (typeof PLATFORM_FUNCTIONS)[number];

export function isPlatformFunction(name: string): name is PlatformFunctionName {
  return (PLATFORM_FUNCTIONS as readonly string[]).includes(name.toUpperCase());
}

/**
 * An argument to a platform function.
 *
 * Literals only — and that restriction is load-bearing, not incidental. If an
 * argument could be a cell reference whose value is itself computed, the
 * resolver could not know what to fetch until evaluation was already running,
 * which is exactly the mid-evaluation query the design forbids.
 *
 * Consequence for template authors: `PRIOR("CASH_OPENING", 1)` is valid,
 * `PRIOR(A1, 1)` is not. The template validator rejects the second at design
 * time, where the author can see it — not at submit time.
 */
export type PlatformArg = string | number | boolean;

export interface PlatformCall {
  readonly fn: PlatformFunctionName;
  readonly args: readonly PlatformArg[];
}

/**
 * Deterministic key for a resolved call. Both the resolver and the engine
 * derive it the same way, so the dataset needs no ordering guarantees.
 */
export function platformCallKey(call: PlatformCall): string {
  return `${call.fn}(${call.args.map((arg) => JSON.stringify(arg)).join(',')})`;
}

/**
 * Values for every platform-function call in a workbook, fetched once at load.
 *
 * A call that is absent from the dataset is a resolver bug, not an empty
 * value: the engine must surface it as `#N/A` rather than silently treating it
 * as zero. A silent zero in a cash-flow forecast is the failure mode this
 * whole architecture exists to prevent.
 */
export type PlatformDataset = ReadonlyMap<string, CellValue>;
