/**
 * Pure classification over one quarter's result rows: blocks, multi-block
 * share, classification, drop/keep, and measure numbering. Rules 1-10,
 * BRIEF-M7a.md.
 */
import type { RawResultRow } from './reader';
import { normalizeDate, normalizeStatus, quarterAllowedDates } from './normalize';
import type { DatasetResultRow, ObjectiveClassification } from './types';

export interface Block {
  code: string;
  rows: RawResultRow[];
}

/** Rule 3: a maximal run of consecutive result rows with the same code. */
export function computeBlocks(rows: readonly RawResultRow[]): Block[] {
  const blocks: Block[] = [];
  let current: Block | null = null;
  for (const row of rows) {
    if (current !== null && current.code === row.code) {
      current.rows.push(row);
    } else {
      if (current !== null) blocks.push(current);
      current = { code: row.code, rows: [row] };
    }
  }
  if (current !== null) blocks.push(current);
  return blocks;
}

/**
 * Rule 2: the middle token of the code split on `-`. Every code in the real
 * file has exactly three tokens; a code that does not is reported (see
 * `malformedCodes` on the result) and never guessed at.
 */
export function unitOfCode(code: string): string | null {
  const tokens = code.split('-');
  return tokens.length === 3 ? (tokens[1] ?? null) : null;
}

function requireDefined<T>(value: T | undefined, message: string): T {
  if (value === undefined) throw new Error(message);
  return value;
}

export interface DroppedRow {
  quarter: string;
  code: string;
  sourceRow: number;
  date: string | null;
  status: string | null;
  statusRaw: string;
  /** First source row of the kept block that replaced this dropped row's block. */
  replacedByRow: number;
}

export interface UnitShareRow {
  quarter: string;
  unit: string;
  multiBlockCodes: number;
  distinctCodes: number;
  share: number;
  classification: 'RESUBMISSION' | 'MULTI_MEASURE';
}

export interface MeasureMultiple {
  quarter: string;
  code: string;
  unit: string | null;
  measureCount: number;
  /** Index 0 = measure 1's source rows, index 1 = measure 2's, ... */
  sourceRowsByMeasure: number[][];
}

export interface DateAnomalyRow {
  quarter: string;
  code: string;
  sourceRow: number;
  raw: string;
}

export interface UnmappedStatus {
  quarter: string;
  raw: string;
  count: number;
}

export interface MalformedCodeRow {
  quarter: string;
  code: string;
  sourceRows: number[];
}

export interface QuarterClassification {
  quarter: string;
  input: number;
  kept: DatasetResultRow[];
  dropped: DroppedRow[];
  distinctCodes: number;
  multiBlockCodes: number;
  affectedRows: number;
  unitShares: UnitShareRow[];
  measureMultiples: MeasureMultiple[];
  dateAnomalies: DateAnomalyRow[];
  unmappedStatuses: UnmappedStatus[];
  malformedCodes: MalformedCodeRow[];
}

/**
 * Ruling M7a-1: a multi-block code whose unit cannot be derived (a malformed
 * code, rule 2) has no (unit, quarter) share to classify it by — rule 6's
 * threshold is defined over a unit's share, and there is no unit. Every
 * block is kept so no row is lost; the code is also listed under
 * `malformedCodes` so the reviewing department can resolve it by hand. Cost if wrong: it
 * reclassifies that one code in M7b; no figure is lost. This never fires on
 * the real file — every code there has exactly three tokens (rule 2) — and
 * exists only so a future file with a malformed code fails safe instead of
 * throwing.
 */
const MALFORMED_CODE_FALLBACK: ObjectiveClassification = 'MULTI_MEASURE';

export function classifyQuarter(quarter: string, rows: readonly RawResultRow[]): QuarterClassification {
  const allowedDates = quarterAllowedDates(quarter);
  const blocks = computeBlocks(rows);

  const byCode = new Map<string, Block[]>();
  for (const block of blocks) {
    const list = byCode.get(block.code);
    if (list) list.push(block);
    else byCode.set(block.code, [block]);
  }

  const codeUnit = new Map<string, string | null>();
  const unitBuckets = new Map<string, { distinct: Set<string>; multi: Set<string> }>();
  const malformedCodes: MalformedCodeRow[] = [];

  for (const [code, codeBlocks] of byCode) {
    const unit = unitOfCode(code);
    codeUnit.set(code, unit);
    if (unit === null) {
      malformedCodes.push({
        quarter,
        code,
        sourceRows: codeBlocks.flatMap((block) => block.rows.map((row) => row.sourceRow)),
      });
      continue;
    }
    const bucket = unitBuckets.get(unit) ?? { distinct: new Set<string>(), multi: new Set<string>() };
    bucket.distinct.add(code);
    if (codeBlocks.length > 1) bucket.multi.add(code);
    unitBuckets.set(unit, bucket);
  }

  const unitShareValue = new Map<string, number>();
  const unitShares: UnitShareRow[] = [];
  for (const [unit, bucket] of unitBuckets) {
    if (bucket.multi.size === 0) continue;
    const share = bucket.multi.size / bucket.distinct.size;
    unitShareValue.set(unit, share);
    unitShares.push({
      quarter,
      unit,
      multiBlockCodes: bucket.multi.size,
      distinctCodes: bucket.distinct.size,
      share,
      classification: share >= 0.5 ? 'RESUBMISSION' : 'MULTI_MEASURE',
    });
  }

  let multiBlockCodes = 0;
  let affectedRows = 0;
  const kept: DatasetResultRow[] = [];
  const dropped: DroppedRow[] = [];
  const measureMultiples: MeasureMultiple[] = [];
  const dateAnomalies: DateAnomalyRow[] = [];
  const unmappedCounts = new Map<string, number>();

  for (const [code, codeBlocks] of byCode) {
    if (codeBlocks.length > 1) {
      multiBlockCodes++;
      affectedRows += codeBlocks.reduce((sum, block) => sum + block.rows.length, 0);
    }

    const unit = codeUnit.get(code) ?? null;
    let classification: ObjectiveClassification;
    if (codeBlocks.length === 1) {
      classification = 'SINGLE';
    } else if (unit === null) {
      classification = MALFORMED_CODE_FALLBACK;
    } else {
      const share = unitShareValue.get(unit) ?? 0;
      classification = share >= 0.5 ? 'RESUBMISSION' : 'MULTI_MEASURE';
    }

    let keptBlocks: Block[];
    let droppedBlocks: Block[];
    if (classification === 'SINGLE') {
      keptBlocks = [requireDefined(codeBlocks[0], `code ${code} has no blocks`)];
      droppedBlocks = [];
    } else if (classification === 'RESUBMISSION') {
      keptBlocks = [requireDefined(codeBlocks[codeBlocks.length - 1], `code ${code} has no blocks`)];
      droppedBlocks = codeBlocks.slice(0, -1);
    } else {
      keptBlocks = codeBlocks;
      droppedBlocks = [];
    }

    if (droppedBlocks.length > 0) {
      const firstKeptBlock = requireDefined(keptBlocks[0], `code ${code} has no kept blocks`);
      const firstKeptRow = requireDefined(firstKeptBlock.rows[0], `code ${code}'s kept block has no rows`);
      const replacedByRow = firstKeptRow.sourceRow;
      for (const block of droppedBlocks) {
        for (const row of block.rows) {
          const dn = normalizeDate(row.dateCell, allowedDates);
          const sn = normalizeStatus(row.statusRaw);
          dropped.push({
            quarter,
            code,
            sourceRow: row.sourceRow,
            date: dn.iso,
            status: sn.status,
            statusRaw: sn.raw,
            replacedByRow,
          });
        }
      }
    }

    // Rule 9: within each kept block, a row's measure index is the ordinal
    // of its date's occurrence within that block. Blocks are concatenated
    // in sheet order, so a later block's measure 1 continues from the
    // previous block's measure count.
    const codeKeptDrafts: Array<Omit<DatasetResultRow, 'measureCount'>> = [];
    const sourceRowsByMeasure: number[][] = [];
    let offset = 0;
    for (const block of keptBlocks) {
      const dateOrdinals = new Map<string, number>();
      let localMax = 0;
      for (const row of block.rows) {
        const dn = normalizeDate(row.dateCell, allowedDates);
        if (dn.anomaly) {
          dateAnomalies.push({ quarter, code, sourceRow: row.sourceRow, raw: dn.raw });
        }
        const dateKey = dn.iso ?? `__unparsed__:${dn.raw}`;
        const ordinal = (dateOrdinals.get(dateKey) ?? 0) + 1;
        dateOrdinals.set(dateKey, ordinal);
        localMax = Math.max(localMax, ordinal);

        const measureIndex = offset + ordinal;
        const measureSlot = sourceRowsByMeasure[measureIndex - 1] ?? [];
        measureSlot.push(row.sourceRow);
        sourceRowsByMeasure[measureIndex - 1] = measureSlot;

        const sn = normalizeStatus(row.statusRaw);
        if (sn.status === null) {
          unmappedCounts.set(sn.raw, (unmappedCounts.get(sn.raw) ?? 0) + 1);
        }

        codeKeptDrafts.push({
          quarter,
          sourceRow: row.sourceRow,
          code,
          unit,
          classification,
          measureIndex,
          date: dn.iso,
          dateAnomaly: dn.anomaly,
          status: sn.status,
          statusRaw: sn.raw,
          result: row.result,
          milestone: row.milestone,
          reason: row.reason,
          attachment: row.attachment,
          ownerUnit: row.ownerUnitRaw,
        });
      }
      offset += localMax;
    }

    const codeMeasureCount = offset;
    for (const draft of codeKeptDrafts) {
      kept.push({ ...draft, measureCount: codeMeasureCount });
    }
    if (codeMeasureCount > 1) {
      measureMultiples.push({ quarter, code, unit, measureCount: codeMeasureCount, sourceRowsByMeasure });
    }
  }

  const unmappedStatuses: UnmappedStatus[] = [...unmappedCounts.entries()].map(([raw, count]) => ({
    quarter,
    raw,
    count,
  }));

  return {
    quarter,
    input: rows.length,
    kept,
    dropped,
    distinctCodes: byCode.size,
    multiBlockCodes,
    affectedRows,
    unitShares,
    measureMultiples,
    dateAnomalies,
    unmappedStatuses,
    malformedCodes,
  };
}
