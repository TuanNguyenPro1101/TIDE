/**
 * Field normalization (BRIEF-M7a.md, "Field normalization").
 */
import * as XLSX from 'xlsx';
import { objectiveStatusCodes, type ObjectiveStatusCode } from '@tide/shared';

function lastDayOfMonth(year: number, month: number): number {
  // Day 0 of `month + 1` (UTC) is the last day of `month`.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * The three allowed dates (ISO `YYYY-MM-DD`, last day of each month) for a
 * `YYYY-Qn` quarter code, e.g. `2026-Q1` -> `["2026-01-31", "2026-02-28", "2026-03-31"]`.
 */
export function quarterAllowedDates(quarterCode: string): readonly string[] {
  const match = /^(\d{4})-Q([1-4])$/.exec(quarterCode);
  if (!match) {
    throw new Error(`Source map quarter code is not "YYYY-Qn": ${JSON.stringify(quarterCode)}`);
  }
  const year = Number(match[1]);
  const quarter = Number(match[2]);
  const startMonth = (quarter - 1) * 3 + 1;
  return [0, 1, 2].map((offset) => {
    const month = startMonth + offset;
    const day = lastDayOfMonth(year, month);
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  });
}

export interface DateNormalizationResult {
  /** Normalized ISO date, or `null` when the cell could not be read as a date at all. */
  iso: string | null;
  /** Human-readable original value, for the reconciliation report. */
  raw: string;
  /** True when `iso` is `null`, or `iso` is not one of the quarter's three allowed dates. */
  anomaly: boolean;
}

/**
 * Handles both Excel date serials (`cell.t === 'n'`, formatted as a date)
 * and `dd/mm/yyyy` text (`cell.t === 's'`). Anything else, or a date outside
 * the quarter's three allowed dates, is an anomaly — the row is still kept
 * and listed (BRIEF-M7a.md, Field normalization).
 */
export function normalizeDate(
  cell: XLSX.CellObject | undefined,
  allowedDates: readonly string[],
): DateNormalizationResult {
  if (cell === undefined || cell.v === undefined || cell.v === null || String(cell.v).trim() === '') {
    return { iso: null, raw: '', anomaly: true };
  }

  let year: number | undefined;
  let month: number | undefined;
  let day: number | undefined;

  if (cell.t === 'n') {
    const parsed = XLSX.SSF.parse_date_code(cell.v as number);
    if (parsed) {
      year = parsed.y;
      month = parsed.m;
      day = parsed.d;
    }
  } else if (cell.t === 's') {
    const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(cell.v).trim());
    if (match) {
      day = Number(match[1]);
      month = Number(match[2]);
      year = Number(match[3]);
    }
  } else if (cell.t === 'd') {
    const value = cell.v as Date;
    year = value.getUTCFullYear();
    month = value.getUTCMonth() + 1;
    day = value.getUTCDate();
  }

  const raw = cell.w ?? String(cell.v).trim();
  if (year === undefined || month === undefined || day === undefined) {
    return { iso: null, raw, anomaly: true };
  }
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { iso, raw, anomaly: !allowedDates.includes(iso) };
}

export interface StatusNormalizationResult {
  status: ObjectiveStatusCode | null;
  raw: string;
}

/**
 * Trimmed, Unicode-NFC, case-insensitive equality against
 * `objectiveStatusCodes`. Anything else keeps its raw text and gets
 * `status: null` — this never guesses a meaning (`Chưa đạt` does not become
 * `Không đạt`, `0` does not become anything).
 */
export function normalizeStatus(rawText: string): StatusNormalizationResult {
  const trimmed = rawText.trim();
  const key = trimmed.normalize('NFC').toLowerCase();
  const match = objectiveStatusCodes.find((code) => code.normalize('NFC').toLowerCase() === key);
  return { status: match ?? null, raw: trimmed };
}
