import { createHash } from 'node:crypto';

import {
  cellKey,
  type CellAddr,
  type CellValue,
  type CellValueMap,
  type ICalcEngine,
  type WorkbookDef,
} from '@tide/calc-engine';

/**
 * What an approved submission actually rendered, and its fingerprint.
 *
 * D7 pins identifiers — a `tv_id` and a `fact_watermark` — not content. Every
 * table the resolver walks to turn those identifiers into numbers is writable
 * by `tide_app`, so an approved figure can move with no UPDATE of approved
 * data and no new version. Closing those write paths one at a time only closes
 * the ones somebody enumerated; recomputing the whole render and comparing a
 * hash closes none of them and detects all of them, including the paths nobody
 * has listed yet.
 *
 * This module is the single definition of *what is hashed*. Approval writes
 * the hash and the drift verifier recomputes it: if the two ever disagreed
 * about the encoding, every submission would read as drifted and the signal
 * would be worthless. Both call `renderedCells` and `renderedHash` here.
 */

/**
 * Tagged, lossless encoding of one cell value.
 *
 * Untagged, an empty cell, the number 0, the string "0" and FALSE would all
 * collapse into the same bytes — and an aggregation rule that distinguishes
 * them (every one we have does) would be free to change the report without
 * changing the hash.
 */
function encodeCellValue(value: CellValue): string {
  if (value === null) return 'n';
  if (typeof value === 'number') return `d:${Object.is(value, -0) ? '0' : String(value)}`;
  if (typeof value === 'string') return `s:${value.normalize('NFC')}`;
  if (typeof value === 'boolean') return `b:${value ? '1' : '0'}`;
  return `e:${value.code}`;
}

function addressesOf(def: WorkbookDef): readonly CellAddr[] {
  return def.sheets.flatMap((sheet) => sheet.cells.map((cell) => cell.addr));
}

/**
 * Every coordinate the approved workbook renders, with its value.
 *
 * The set is the union of the template's authored cells and everything the
 * recalculation produced — not the bound cells alone. A binding repointed
 * under a PUBLISHED template version moves a value without moving a binding
 * *set*, and a workbook definition swapped underneath a pinned `tv_id` moves
 * cells that carry no binding at all. Enumerating one of the two would leave
 * the other invisible.
 */
export function renderedCells(
  def: WorkbookDef,
  engine: ICalcEngine,
  session: Parameters<ICalcEngine['getValue']>[0],
  recalculated: CellValueMap,
): ReadonlyMap<string, CellValue> {
  const cells = new Map<string, CellValue>();
  for (const addr of addressesOf(def)) {
    const key = cellKey(addr);
    cells.set(
      key,
      recalculated.has(key) ? recalculated.get(key) ?? null : engine.getValue(session, addr),
    );
  }
  for (const [key, value] of recalculated) {
    if (!cells.has(key)) {
      cells.set(key, value);
    }
  }
  return cells;
}

/** sha256 over the rendered cells, in sorted key order. */
export function renderedHash(cells: ReadonlyMap<string, CellValue>): string {
  const hash = createHash('sha256');
  for (const key of [...cells.keys()].sort()) {
    hash.update(`${key}\t${encodeCellValue(cells.get(key) ?? null)}\n`, 'utf8');
  }
  return hash.digest('hex');
}
