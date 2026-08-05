/**
 * The only way to get a working `ICalcEngine`.
 *
 * `ICalcEngine` is the contract, and until now it was the *only* thing the
 * package exported — so a caller could name an engine and never obtain one.
 * Round 11 hit that and could not compose the API at all.
 *
 * The factory returns the interface, never the class. Nothing outside this
 * package learns which engine it got, which is the whole point of D47: a
 * caller that cannot see `UniverCalcEngine` cannot come to depend on it.
 *
 * **Server-side only, and one per request** (D16). Load, calculate, return,
 * `dispose()` in a `finally`. Do not hold one in a module singleton — that is
 * the session cache D16 exists to forbid, wearing a different name.
 */

import type { ICalcEngine } from './engine';
import { UniverCalcEngine } from './univer-engine';

export function createCalcEngine(): ICalcEngine {
  return new UniverCalcEngine();
}
