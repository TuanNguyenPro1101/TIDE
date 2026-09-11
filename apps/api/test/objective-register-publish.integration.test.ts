import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS } from '@tide/db';

import { BindingService } from '../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { publishObjectiveRegisterWorkbook } from '../src/demo/publish-objective-register';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const REGISTER_SHEET = 'REGISTER';
const REGISTER_INDICATORS = [
  'OBJ_CODE',
  'OBJ_LEVEL_1',
  'OBJ_LEVEL_2',
  'OBJ_LEVEL_3',
  'OBJ_TCT_LINK',
  'OBJ_MEASURE',
  'OBJ_DETAIL',
  'OBJ_TARGET',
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

  it('materialises the complete 100 by 8 editable matrix with own vocabularies', async () => {
    const fileStore = new InMemoryWorkbookFileStore();
    const publishStartedAt = performance.now();
    const publishResult = await publishObjectiveRegisterWorkbook(testDatabase.database, fileStore);
    const publishSeconds = (performance.now() - publishStartedAt) / 1_000;

    expect(publishResult.published).toBe(true);
    expect(publishSeconds).toBeLessThan(30);
    expect(publishResult.fileId).toBe('seed-workbook-objective-register-v1');

    const repository = PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant);
    const materialised = await new BindingService(repository, fileStore).materialise({
      tvId: SEED_IDS.objectiveRegisterTemplateVersion,
      entityId: SEED_IDS.unitA,
      periodId: SEED_IDS.year,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-01T00:00:00.000Z'),
      evalContext: { today: '2026-02-01' },
    });

    expect(publishResult.bandCount).toBe(1);
    expect(publishResult.bindingCount).toBe(800);
    expect(materialised.bindings).toHaveLength(800);
    expect(materialised.editable).toHaveLength(800);

    const expectedMatrix = [];
    for (let row = 2; row <= 101; row += 1) {
      for (let column = 0; column < REGISTER_INDICATORS.length; column += 1) {
        expectedMatrix.push({
          cellRef: cellRef(row, column),
          indicatorCode: REGISTER_INDICATORS[column],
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
    // Every bound column carries a heading above its first data row, and the
    // heading is not an input: a column added later without one is caught here.
    // The editable-set assertion above already proves the headings are locked.
    for (let column = 0; column < REGISTER_INDICATORS.length; column += 1) {
      const heading = cells.find((candidate) => (
        candidate.addr.sheet === REGISTER_SHEET
        && candidate.addr.row === 0
        && candidate.addr.col === column + 1
      ));
      expect(typeof heading?.value === 'string' && heading.value.trim().length > 0).toBe(true);
    }
    for (const indicatorCode of REGISTER_INDICATORS) {
      const indicatorColumn = REGISTER_INDICATORS.indexOf(indicatorCode);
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
