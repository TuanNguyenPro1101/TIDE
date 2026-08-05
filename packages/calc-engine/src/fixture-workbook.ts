import type { FixtureCase } from './fixture';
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

export interface FixtureWorkbook {
  readonly def: WorkbookDef;
  readonly inputs: CellValueMap;
  readonly target: CellAddr;
}

/**
 * Turn one golden case into the engine-neutral workbook and value map expected
 * by ICalcEngine. This module deliberately has no filesystem dependency so it
 * can be imported by the Chromium parity test.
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

  // Keep formula precedents as formulas where nesting is the thing under test.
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

  return { def: { sheets }, inputs, target };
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
