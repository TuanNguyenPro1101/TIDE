import { describe, expect, it } from 'vitest';
import {
  extractCallsFromFormula,
  extractPlatformCalls,
  resolvePlatformCalls,
} from '../src/platform-call-extractor';
import { platformCallKey } from '../src/platform-functions';
import type { WorkbookDef } from '../src/types';

const at = { sheet: 'S1', row: 0, col: 0 };

describe('extracting platform calls', () => {
  it('reads literal arguments with their types intact', () => {
    const [call] = extractCallsFromFormula('PRIOR("CASH_OPENING",1)', at);
    expect(call?.fn).toBe('PRIOR');
    expect(call?.args).toEqual([
      { kind: 'literal', value: 'CASH_OPENING' },
      { kind: 'literal', value: 1 },
    ]);
  });

  it('finds a call nested inside an ordinary Excel function', () => {
    // The case a naive `startsWith` check misses, and the reason this uses the
    // engine's own lexer rather than a regex.
    const calls = extractCallsFromFormula('IF(A1>0, PRIOR("CASH_OPENING",1), 0)', at);
    expect(calls.map((call) => call.fn)).toEqual(['PRIOR']);
    expect(calls[0]?.args).toEqual([
      { kind: 'literal', value: 'CASH_OPENING' },
      { kind: 'literal', value: 1 },
    ]);
  });

  it('does not mistake an argument of a nested call for one of the outer call', () => {
    const calls = extractCallsFromFormula('AGG("PIPELINE","value","unit",PRIOR("X",1))', at);
    expect(calls.map((call) => call.fn)).toEqual(['AGG', 'PRIOR']);
    expect(calls[0]?.args).toHaveLength(3);
    expect(calls[1]?.args).toEqual([
      { kind: 'literal', value: 'X' },
      { kind: 'literal', value: 1 },
    ]);
  });

  it('ignores Excel functions', () => {
    expect(extractCallsFromFormula('SUM(A1:A5)+IF(B1>0,1,0)', at)).toEqual([]);
  });

  it('keeps a reference as a reference, absolute markers and all', () => {
    const [call] = extractCallsFromFormula('AGG("PIPELINE","value","project",$A5)', at);
    expect(call?.args.at(-1)).toEqual({ kind: 'reference', ref: '$A5' });
  });
});

describe('D40 — an argument must be knowable at load', () => {
  function workbook(cells: WorkbookDef['sheets'][number]['cells']): WorkbookDef {
    return { sheets: [{ name: 'S1', cells }] };
  }

  it('accepts a reference to a static label cell', () => {
    const def = workbook([
      { addr: { sheet: 'S1', row: 4, col: 0 }, value: 'PRJ_ALPHA' },
      { addr: at, formula: 'AGG("PIPELINE","value","project",$A5)' },
    ]);
    const { resolved, violations } = resolvePlatformCalls(def);
    expect(violations).toEqual([]);
    expect(resolved[0]?.args).toEqual(['PIPELINE', 'value', 'project', 'PRJ_ALPHA']);
  });

  it('rejects a reference to a cell that holds a formula', () => {
    const def = workbook([
      { addr: { sheet: 'S1', row: 0, col: 0 }, formula: 'CONCAT("PRJ_","ALPHA")' },
      { addr: { sheet: 'S1', row: 1, col: 0 }, formula: 'PRIOR(A1,1)' },
    ]);
    const { resolved, violations } = resolvePlatformCalls(def);
    expect(resolved).toEqual([]);
    expect(violations).toEqual([
      { kind: 'NON_STATIC_ARGUMENT', at: { sheet: 'S1', row: 1, col: 0 }, fn: 'PRIOR', argIndex: 0, ref: 'A1' },
    ]);
  });

  it('distinguishes a cell that is not in the workbook at all', () => {
    const def = workbook([{ addr: at, formula: 'PRIOR(Z99,1)' }]);
    expect(resolvePlatformCalls(def).violations[0]?.kind).toBe('UNRESOLVABLE_ARGUMENT');
  });

  it('reports every violation, not just the first', () => {
    // An author who has to republish once per error will stop reading them.
    const def = workbook([
      { addr: { sheet: 'S1', row: 0, col: 0 }, formula: 'PRIOR(Z1,1)' },
      { addr: { sheet: 'S1', row: 1, col: 0 }, formula: 'PRIOR(Z2,1)' },
    ]);
    expect(resolvePlatformCalls(def).violations).toHaveLength(2);
  });

  it('accepts a cell filled by a binding, and defers it until the value is known', () => {
    // D40 says "a literal, or a static cell — one holding a typed literal OR
    // FILLED BY BINDING". A bound cell is empty in the workbook and static all
    // the same: its value is known before evaluation starts, just by the
    // binding layer rather than by the sheet.
    const def = workbook([
      { addr: { sheet: 'S1', row: 4, col: 0 }, value: null },
      { addr: at, formula: 'AGG("PIPELINE","value","project",$A5)' },
    ]);
    const boundCells = new Map([['S1!4:0', undefined]]);

    const atPublish = resolvePlatformCalls(def, undefined, { boundCells });
    expect(atPublish.violations).toEqual([]);
    expect(atPublish.resolved).toEqual([]);
    expect(atPublish.deferred).toHaveLength(1);

    const atMaterialise = resolvePlatformCalls(def, undefined, {
      boundCells: new Map([['S1!4:0', 'PRJ_ALPHA']]),
    });
    expect(atMaterialise.deferred).toEqual([]);
    expect(atMaterialise.resolved[0]?.args).toEqual(['PIPELINE', 'value', 'project', 'PRJ_ALPHA']);
  });

  it('still rejects a formula cell even when other cells are bound', () => {
    const def = workbook([
      { addr: { sheet: 'S1', row: 0, col: 0 }, formula: 'CONCAT("A","B")' },
      { addr: { sheet: 'S1', row: 1, col: 0 }, formula: 'PRIOR(A1,1)' },
    ]);
    const result = resolvePlatformCalls(def, undefined, { boundCells: new Map([['S1!9:9', 'x']]) });
    expect(result.violations[0]?.kind).toBe('NON_STATIC_ARGUMENT');
  });

  it('derives callKey the same way the engine does', () => {
    const def = workbook([{ addr: at, formula: 'PRIOR("CASH_OPENING",1)' }]);
    const [call] = resolvePlatformCalls(def).resolved;
    expect(call?.callKey).toBe(platformCallKey({ fn: 'PRIOR', args: ['CASH_OPENING', 1] }));
  });
});

describe('walking a workbook', () => {
  it('finds calls across sheets and skips literal cells', () => {
    const def: WorkbookDef = {
      sheets: [
        { name: 'S1', cells: [
          { addr: { sheet: 'S1', row: 0, col: 0 }, value: 1000 },
          { addr: { sheet: 'S1', row: 1, col: 0 }, formula: 'PRIOR("A",1)' },
        ] },
        { name: 'S2', cells: [
          { addr: { sheet: 'S2', row: 0, col: 0 }, formula: 'YTD("B")' },
        ] },
      ],
    };
    expect(extractPlatformCalls(def).map((call) => [call.at.sheet, call.fn]))
      .toEqual([['S1', 'PRIOR'], ['S2', 'YTD']]);
  });
});
