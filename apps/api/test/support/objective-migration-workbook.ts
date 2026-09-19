/**
 * Builds synthetic `.xlsx` workbooks in a temp directory, with neutral
 * tokens (`KH-UNITA-01`, `NB-UNITB-02`, ...), for the M7a objective-migration
 * tests (BRIEF-M7a.md: "Tests build synthetic workbooks in a temp
 * directory"). Writes real files via `XLSX.writeFile` / `XLSX.readFile` so
 * tests exercise the reader's actual Excel-serial and range-detection
 * behaviour, not an in-memory stand-in.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as XLSX from 'xlsx';

import type { SourceMap } from '../../src/objective-migration/types';

/** Noon UTC avoids any host-timezone rounding crossing a day boundary. */
export function excelDate(iso: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) throw new Error(`excelDate expects "YYYY-MM-DD", got ${JSON.stringify(iso)}`);
  const [, year, month, day] = match;
  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 12, 0, 0));
}

/** A `dd/mm/yyyy` text cell (not an Excel date serial) for the same ISO date. */
export function textDate(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

export interface SyntheticRegisterRow {
  level1?: string;
  level2?: string;
  level3?: string;
  tctLink?: string;
  ownerUnit?: string;
  coordinatingUnit?: string;
  code: string;
  detail?: string;
  indicator?: string;
}

export interface SyntheticResultRow {
  /** An Excel date serial (`excelDate`), `dd/mm/yyyy` text (`textDate`), a raw anomalous string/number, or blank. */
  date: Date | string | number | null;
  code: string;
  ownerUnit?: string;
  result?: string;
  milestone?: string;
  status?: string;
  reason?: string;
  attachment?: string;
}

export interface SyntheticResultSheetSpec {
  quarter: string;
  sheetName: string;
  headerRow: number;
  rows: SyntheticResultRow[];
}

export interface SyntheticWorkbookSpec {
  registerSheetName: string;
  registerHeaderRow: number;
  registerRows: SyntheticRegisterRow[];
  resultSheets: SyntheticResultSheetSpec[];
}

const REGISTER_HEADERS = [
  'level1',
  'level2',
  'level3',
  'tctLink',
  'ownerUnit',
  'coordinatingUnit',
  'code',
  'detail',
  'indicator',
];
const RESULT_HEADERS = ['date', 'code', 'ownerUnit', 'result', 'milestone', 'status', 'reason', 'attachment'];

type CellValue = string | number | Date | null;

function buildSheet(headerRow: number, headers: string[], dataRows: CellValue[][]): XLSX.WorkSheet {
  const aoa: CellValue[][] = [];
  for (let i = 0; i < headerRow - 1; i++) aoa.push([]);
  aoa.push(headers);
  for (const row of dataRows) aoa.push(row);
  return XLSX.utils.aoa_to_sheet(aoa);
}

export function buildSyntheticWorkbook(spec: SyntheticWorkbookSpec): XLSX.WorkBook {
  const workbook = XLSX.utils.book_new();

  const registerData = spec.registerRows.map((row) => [
    row.level1 ?? '',
    row.level2 ?? '',
    row.level3 ?? '',
    row.tctLink ?? '',
    row.ownerUnit ?? '',
    row.coordinatingUnit ?? '',
    row.code,
    row.detail ?? '',
    row.indicator ?? '',
  ]);
  XLSX.utils.book_append_sheet(
    workbook,
    buildSheet(spec.registerHeaderRow, REGISTER_HEADERS, registerData),
    spec.registerSheetName,
  );

  for (const resultSheet of spec.resultSheets) {
    const data = resultSheet.rows.map((row) => [
      row.date,
      row.code,
      row.ownerUnit ?? '',
      row.result ?? '',
      row.milestone ?? '',
      row.status ?? '',
      row.reason ?? '',
      row.attachment ?? '',
    ]);
    XLSX.utils.book_append_sheet(
      workbook,
      buildSheet(resultSheet.headerRow, RESULT_HEADERS, data),
      resultSheet.sheetName,
    );
  }

  return workbook;
}

export function sourceMapFor(spec: SyntheticWorkbookSpec): SourceMap {
  return {
    register: {
      sheet: spec.registerSheetName,
      headerRow: spec.registerHeaderRow,
      columns: {
        level1: 'A',
        level2: 'B',
        level3: 'C',
        tctLink: 'D',
        ownerUnit: 'E',
        coordinatingUnit: 'F',
        code: 'G',
        detail: 'H',
        indicator: 'I',
      },
    },
    results: spec.resultSheets.map((resultSheet) => ({
      quarter: resultSheet.quarter,
      sheet: resultSheet.sheetName,
      headerRow: resultSheet.headerRow,
    })),
    resultColumns: {
      date: 'A',
      code: 'B',
      ownerUnit: 'C',
      result: 'D',
      milestone: 'E',
      status: 'F',
      reason: 'G',
      attachment: 'H',
    },
  };
}

export interface WrittenSyntheticWorkbook {
  workbookPath: string;
  sourceMap: SourceMap;
  dir: string;
}

/** Writes the workbook to a fresh temp directory (outside the repo) and returns its path plus a matching source map. */
export function writeSyntheticWorkbook(spec: SyntheticWorkbookSpec): WrittenSyntheticWorkbook {
  const workbook = buildSyntheticWorkbook(spec);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tide-m7a-fixture-'));
  const workbookPath = path.join(dir, 'synthetic.xlsx');
  XLSX.writeFile(workbook, workbookPath);
  return { workbookPath, sourceMap: sourceMapFor(spec), dir };
}
