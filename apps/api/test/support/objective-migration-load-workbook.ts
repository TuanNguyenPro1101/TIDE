/**
 * M7b's extension of the M7a synthetic workbook builder
 * (`objective-migration-workbook.ts`): adds the entity catalogue sheet and
 * the `entities` / `tenant` / `viewers` keys BRIEF-M7b.md's loader needs,
 * without touching the M7a support file or its fixtures.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as XLSX from 'xlsx';

import type { SourceMap } from '../../src/objective-migration/types';
import {
  buildSyntheticWorkbook,
  sourceMapFor,
  type SyntheticWorkbookSpec,
  type WrittenSyntheticWorkbook,
} from './objective-migration-workbook';

export interface SyntheticEntityRow {
  code: string;
  name: string;
}

export interface SyntheticLoadWorkbookSpec extends SyntheticWorkbookSpec {
  entitiesSheetName: string;
  entitiesFirstRow: number;
  entityRows: SyntheticEntityRow[];
  parentCode: string;
  branchCodes: string[];
  tenantCode: string;
  tenantName: string;
  viewers: Record<string, string>;
}

export function writeSyntheticLoadWorkbook(spec: SyntheticLoadWorkbookSpec): WrittenSyntheticWorkbook {
  const workbook = buildSyntheticWorkbook(spec);
  const entitiesSheet = XLSX.utils.aoa_to_sheet(
    Array.from({ length: spec.entitiesFirstRow - 1 }, () => [] as unknown[]).concat(
      spec.entityRows.map((row) => [row.code, row.name]),
    ),
  );
  XLSX.utils.book_append_sheet(workbook, entitiesSheet, spec.entitiesSheetName);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tide-m7b-fixture-'));
  const workbookPath = path.join(dir, 'synthetic.xlsx');
  XLSX.writeFile(workbook, workbookPath);

  const sourceMap: SourceMap = {
    ...sourceMapFor(spec),
    entities: {
      sheet: spec.entitiesSheetName,
      firstRow: spec.entitiesFirstRow,
      lastRow: spec.entitiesFirstRow + spec.entityRows.length - 1,
      codeColumn: 'A',
      nameColumn: 'B',
      parentCode: spec.parentCode,
      branchCodes: spec.branchCodes,
    },
    tenant: { code: spec.tenantCode, name: spec.tenantName },
    viewers: spec.viewers,
  };

  return { workbookPath, sourceMap, dir };
}
