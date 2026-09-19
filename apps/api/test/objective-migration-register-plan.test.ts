import { describe, expect, it } from 'vitest';

import {
  buildRegisterPlan,
  LEVEL3_PLACEHOLDER,
  ObjectiveMigrationExplanationConflictError,
  planResultCells,
  resolveStatus,
} from '../src/objective-migration/register-plan';
import { loadStatusOverrides, StatusOverrideInvalidError, validateStatusOverrides } from '../src/objective-migration/status-overrides';
import type { Dataset, DatasetResultRow, EntityCatalogRow, RegisterRow } from '../src/objective-migration/types';

const ENTITIES: EntityCatalogRow[] = [
  { sourceRow: 1, code: 'BR1', name: 'Branch 1', entityType: 'BRANCH' },
  { sourceRow: 2, code: 'UN1', name: 'Unit 1', entityType: 'MEMBER_UNIT' },
  { sourceRow: 3, code: 'TCT', name: 'Parent', entityType: 'PARENT' },
];

function registerRow(overrides: Partial<RegisterRow> & { code: string }): RegisterRow {
  return {
    sourceRow: 1,
    level1: 'L1',
    level2: 'L2',
    level3: 'L3',
    tctLink: '',
    ownerUnit: 'OWN',
    coordinatingUnit: '',
    detail: 'Detail',
    indicator: 'Target',
    ...overrides,
  };
}

function resultRow(overrides: Partial<DatasetResultRow> & { code: string; quarter: string }): DatasetResultRow {
  return {
    sourceRow: 1,
    unit: null,
    classification: 'SINGLE',
    measureIndex: 1,
    measureCount: 1,
    date: '2026-01-31',
    dateAnomaly: false,
    status: 'Đạt',
    statusRaw: 'Đạt',
    result: 'result text',
    milestone: '',
    reason: '',
    attachment: '',
    ownerUnit: '',
    ...overrides,
  };
}

describe('buildRegisterPlan (BRIEF-M7b.md rulings 1, 3, 10)', () => {
  it('takes the LARGER of a code\'s Q1/Q2 measure counts, not either alone', () => {
    // Rejects: loading only the Q1 measure count (would give 1) or only Q2
    // (would give 1) instead of the true max across both quarters (2).
    const dataset: Dataset = {
      register: [registerRow({ code: 'KH-UN1-01' })],
      results: [
        resultRow({ quarter: '2026-Q1', code: 'KH-UN1-01', measureIndex: 1 }),
        resultRow({ quarter: '2026-Q1', code: 'KH-UN1-01', measureIndex: 2, date: '2026-02-28' }),
        resultRow({ quarter: '2026-Q2', code: 'KH-UN1-01', measureIndex: 1, date: '2026-04-30' }),
      ],
    };
    const plan = buildRegisterPlan(dataset, ENTITIES, ['2026-Q1', '2026-Q2']);
    expect(plan.rows).toHaveLength(1);
    expect(plan.rows[0]).toMatchObject({ code: 'KH-UN1-01', measureCount: 2 });
    expect(plan.measureMembers).toEqual(['CHI_SO_1', 'CHI_SO_2']);
  });

  it('gives a code with zero result rows in either quarter exactly one measure ("at least 1")', () => {
    const dataset: Dataset = { register: [registerRow({ code: 'KH-UN1-02' })], results: [] };
    const plan = buildRegisterPlan(dataset, ENTITIES, ['2026-Q1', '2026-Q2']);
    expect(plan.rows[0]).toMatchObject({ code: 'KH-UN1-02', measureCount: 1 });
  });

  it('derives the entity from the code\'s middle token, never the ownerUnit column', () => {
    const dataset: Dataset = {
      register: [registerRow({ code: 'KH-BR1-01', ownerUnit: 'SOME_OTHER_DEPARTMENT' })],
      results: [],
    };
    const plan = buildRegisterPlan(dataset, ENTITIES, ['2026-Q1', '2026-Q2']);
    expect(plan.rows[0]!.entityCode).toBe('BR1');
    expect(plan.rows[0]!.ownerDepartment).toBe('SOME_OTHER_DEPARTMENT');
  });

  it('gives an empty level-3 cell the placeholder member, and lists the row (ruling 10)', () => {
    const dataset: Dataset = { register: [registerRow({ code: 'KH-UN1-01', level3: '' })], results: [] };
    const plan = buildRegisterPlan(dataset, ENTITIES, ['2026-Q1', '2026-Q2']);
    expect(plan.rows[0]!.level3).toBe(LEVEL3_PLACEHOLDER);
    expect(plan.level3Members).toContain(LEVEL3_PLACEHOLDER);
    expect(plan.placeholderRows).toEqual([{ code: 'KH-UN1-01', sourceRow: 1 }]);
  });

  it('counts an entity with zero register codes as zero rows, not as absent from the map', () => {
    const dataset: Dataset = { register: [registerRow({ code: 'KH-UN1-01' })], results: [] };
    const plan = buildRegisterPlan(dataset, ENTITIES, ['2026-Q1', '2026-Q2']);
    expect(plan.entityRowCounts.get('TCT')).toBe(0);
    expect(plan.entityRowCounts.get('BR1')).toBe(0);
    expect(plan.entityRowCounts.get('UN1')).toBe(1);
  });

  it('lists a result code absent from the register, and never plans a row for it (ruling 5)', () => {
    const dataset: Dataset = {
      register: [registerRow({ code: 'KH-UN1-01' })],
      results: [resultRow({ quarter: '2026-Q1', code: 'NB-UN1-99' })],
    };
    const plan = buildRegisterPlan(dataset, ENTITIES, ['2026-Q1', '2026-Q2']);
    expect(plan.unregisteredCodes).toEqual(['NB-UN1-99']);
    expect(plan.rows.some((row) => row.code === 'NB-UN1-99')).toBe(false);
  });
});

describe('planResultCells (BRIEF-M7b.md rulings 4-6, 11-12)', () => {
  const registeredCodes = new Set(['KH-UN1-01']);

  it('leaves a registered code with no result rows in a quarter as a present, blank row (rule 4)', () => {
    const plan = planResultCells('2026-Q1', [], registeredCodes, new Map());
    expect(plan.cells).toHaveLength(0);
    // The row is "present, blank" upstream (buildRegisterPlan always emits
    // the register row); this only asserts the loader never invents a cell.
  });

  it('never plans OBJ_MILESTONE at all (ruling 11 — always blank)', () => {
    const plan = planResultCells('2026-Q1', [
      resultRow({ quarter: '2026-Q1', code: 'KH-UN1-01', milestone: '2026-01-31' }),
    ], registeredCodes, new Map());
    expect(plan.cells[0]).not.toHaveProperty('milestone');
  });

  it('an unmapped status stays blank unless the overrides file names it (ruling 6)', () => {
    const row = resultRow({ quarter: '2026-Q1', code: 'KH-UN1-01', status: null, statusRaw: 'Chưa đạt' });
    expect(resolveStatus(row, new Map())).toBeNull();
    expect(resolveStatus(row, new Map([['Chưa đạt', 'Không đạt']]))).toBe('Không đạt');
  });

  it('quarter-level explanation/evidence: one non-empty value across the quarter is taken', () => {
    const plan = planResultCells('2026-Q1', [
      resultRow({ quarter: '2026-Q1', code: 'KH-UN1-01', reason: 'Explain', attachment: 'Evidence', date: '2026-01-31' }),
      resultRow({ quarter: '2026-Q1', code: 'KH-UN1-01', reason: '', attachment: '', date: '2026-02-28', measureIndex: 1 }),
    ], registeredCodes, new Map());
    expect(plan.explanations).toEqual([{ code: 'KH-UN1-01', measureIndex: 1, explanation: 'Explain', evidence: 'Evidence' }]);
  });

  it('refuses two distinct non-empty explanation values for the same (code, measure) in one quarter (ruling 12)', () => {
    // Rejects: silently choosing one of the two values.
    expect(() => planResultCells('2026-Q1', [
      resultRow({ quarter: '2026-Q1', code: 'KH-UN1-01', reason: 'First', date: '2026-01-31' }),
      resultRow({ quarter: '2026-Q1', code: 'KH-UN1-01', reason: 'Second', date: '2026-02-28', measureIndex: 1 }),
    ], registeredCodes, new Map())).toThrow(ObjectiveMigrationExplanationConflictError);
  });

  it('a result code absent from the register does not produce a planned cell (ruling 5)', () => {
    const plan = planResultCells('2026-Q1', [
      resultRow({ quarter: '2026-Q1', code: 'NB-UN1-99' }),
    ], registeredCodes, new Map());
    expect(plan.cells).toHaveLength(0);
    expect(plan.skipped.unregistered).toBe(1);
  });
});

describe('status overrides (BRIEF-M7b.md ruling 6)', () => {
  it('rejects an override whose target is not a status code', () => {
    // Rejects: trusting the overrides file blindly.
    expect(() => validateStatusOverrides({ 'Chưa đạt': 'NOT_A_STATUS_CODE' })).toThrow(StatusOverrideInvalidError);
  });

  it('accepts an override targeting a real status code', () => {
    const map = validateStatusOverrides({ 'Chưa đạt': 'Không đạt' });
    expect(map.get('Chưa đạt')).toBe('Không đạt');
  });

  it('an undefined file path loads to an empty map', async () => {
    await expect(loadStatusOverrides(undefined)).resolves.toEqual(new Map());
  });
});
