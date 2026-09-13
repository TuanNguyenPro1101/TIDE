import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS } from '@tide/db';

import { BindingService } from '../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { publishObjectiveRegisterWorkbook } from '../src/demo/publish-objective-register';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const REGISTER_SHEET = 'REGISTER';
const EXPECTED_COLUMNS = [
  { column: 'B', heading: 'Mã mục tiêu', indicatorCode: 'OBJ_CODE' },
  { column: 'C', heading: 'Ban đầu mối', indicatorCode: 'OBJ_OWNER' },
  { column: 'D', heading: 'Mục tiêu cấp 1', indicatorCode: 'OBJ_LEVEL_1' },
  { column: 'E', heading: 'Mục tiêu cấp 2', indicatorCode: 'OBJ_LEVEL_2' },
  { column: 'F', heading: 'Mục tiêu cấp 3', indicatorCode: 'OBJ_LEVEL_3' },
  { column: 'G', heading: 'Liên kết mục tiêu cấp trên', indicatorCode: 'OBJ_TCT_LINK' },
  { column: 'H', heading: 'Chỉ số đo lường', indicatorCode: 'OBJ_MEASURE' },
  { column: 'I', heading: 'Chi tiết', indicatorCode: 'OBJ_DETAIL' },
  { column: 'J', heading: 'Chỉ tiêu', indicatorCode: 'OBJ_TARGET' },
] as const;

const EXPECTED_VOCABULARY = {
  OBJ_LEVEL_1: ['L1_ALPHA', 'L1_BETA', 'L1_GAMMA'],
  OBJ_LEVEL_2: ['L2_ALPHA', 'L2_BETA', 'L2_GAMMA'],
  OBJ_LEVEL_3: ['L3_ALPHA', 'L3_BETA', 'L3_GAMMA'],
  OBJ_MEASURE: ['MEASURE_ALPHA', 'MEASURE_BETA', 'MEASURE_GAMMA'],
} as const;

function columnName(column: number): string {
  return String.fromCharCode('B'.charCodeAt(0) + column);
}

function cellRef(row: number, column: number): string {
  return columnName(column) + String(row);
}

function cellKey(sheet: string, row: number, column: number): string {
  return sheet + '!' + String(row) + ':' + String(column);
}

function bindingOrder(
  left: { readonly cellRef: string },
  right: { readonly cellRef: string },
): number {
  const leftRow = Number(left.cellRef.slice(1));
  const rightRow = Number(right.cellRef.slice(1));
  return leftRow - rightRow || left.cellRef.localeCompare(right.cellRef);
}

describe('objective register publish against seeded PostgreSQL', () => {
  let testDatabase: TestDatabase;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
  }, 120_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('publishes past stale v1 files and materialises the exact 100 by 9 editable matrix', async () => {
    const staleWorkbook = {
      sheets: [{
        name: REGISTER_SHEET,
        cells: [{ addr: { sheet: REGISTER_SHEET, row: 0, col: 1 }, value: 'stale' }],
      }],
    };
    const fileStore = new InMemoryWorkbookFileStore(new Map<string, unknown>([
      ['seed-workbook-objective-register-v1', staleWorkbook],
      ['seed-authored-objective-register-v1', { stale: true }],
    ]));
    const publishStartedAt = performance.now();
    const publishResult = await publishObjectiveRegisterWorkbook(testDatabase.database, fileStore);
    const publishSeconds = (performance.now() - publishStartedAt) / 1_000;

    expect(publishResult.published).toBe(true);
    expect(publishSeconds).toBeLessThan(30);

    const repository = PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant);
    const materialised = await new BindingService(repository, fileStore).materialise({
      tvId: SEED_IDS.objectiveRegisterTemplateVersion,
      entityId: SEED_IDS.unitA,
      periodId: SEED_IDS.year,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-01T00:00:00.000Z'),
      evalContext: { today: '2026-02-01' },
    });

    expect(materialised.issues.filter((issue) => issue.code === 'BINDING_CELL_MISSING')).toEqual([]);
    expect(publishResult.fileId).toBe('seed-workbook-objective-register-v2');
    const version = await PostgresBindingRepository
      .fromDatabase(testDatabase.database, SEED_IDS.tenant)
      .getTemplateVersion(SEED_IDS.objectiveRegisterTemplateVersion);
    expect(version?.workbookFileId).toBe('seed-workbook-objective-register-v2');
    expect(version?.authoredDocumentFileId).toBe('seed-authored-objective-register-v2');

    expect(publishResult.bandCount).toBe(1);
    expect(publishResult.bindingCount).toBe(900);
    expect(materialised.bindings).toHaveLength(900);
    expect(materialised.editable).toHaveLength(900);

    const expectedMatrix = [];
    for (let row = 2; row <= 101; row += 1) {
      for (let column = 0; column < EXPECTED_COLUMNS.length; column += 1) {
        expectedMatrix.push({
          cellRef: cellRef(row, column),
          indicatorCode: EXPECTED_COLUMNS[column]!.indicatorCode,
        });
      }
    }
    expect([...materialised.bindings]
      .sort(bindingOrder)
      .map((binding) => ({
        cellRef: binding.cellRef,
        indicatorCode: binding.indicatorCode,
      }))).toEqual(expectedMatrix);

    const editableKeys = new Set(materialised.editable.map((addr) => cellKey(addr.sheet, addr.row, addr.col)));
    expect([...editableKeys]).toEqual(expectedMatrix.map(({ cellRef }) => (
      REGISTER_SHEET + '!' + String(Number(cellRef.slice(1)) - 1) + ':'
        + String(cellRef.charCodeAt(0) - 'A'.charCodeAt(0))
    )));

    const cells = materialised.def.sheets[0]?.cells ?? [];
    // These are committed literals: a shifted heading or indicator must fail,
    // even if every column remains non-blank.
    for (const [column, expected] of EXPECTED_COLUMNS.entries()) {
      const heading = cells.find((candidate) => (
        candidate.addr.sheet === REGISTER_SHEET
        && candidate.addr.row === 0
        && candidate.addr.col === column + 1
      ));
      expect(heading?.value).toBe(expected.heading);
    }
    for (const [indicatorColumn, { indicatorCode }] of EXPECTED_COLUMNS.entries()) {
      const expectedVocabulary = EXPECTED_VOCABULARY[indicatorCode as keyof typeof EXPECTED_VOCABULARY];
      for (let row = 2; row <= 101; row += 1) {
        const cell = cells.find((candidate) => (
          candidate.addr.sheet === REGISTER_SHEET
          && candidate.addr.row === row - 1
          && candidate.addr.col === indicatorColumn + 1
        ));
        expect(cell).toBeDefined();
        if (expectedVocabulary === undefined) {
          expect(Object.hasOwn(cell!, 'vocabulary')).toBe(false);
        } else {
          expect(cell?.vocabulary).toEqual(expectedVocabulary);
        }
      }
    }
  });
});
