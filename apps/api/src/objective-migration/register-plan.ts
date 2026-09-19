/**
 * Pure planning logic for M7b (BRIEF-M7b.md, founder rulings 1-9 and "My
 * rulings" 10-12). No database, no service call — this turns M7a's `Dataset`
 * plus the entity catalogue into two plans:
 *
 *  - `RegisterPlan`: the 27-entity register content Part A/B needs — the
 *    dimension members the register cells require (ruling 10) and, per
 *    entity, the rows to type into its register form (ruling 3).
 *  - `planResultCells`: per quarter, the (code, measure, month) cells to
 *    write into that entity's already-generated result form (rulings 4-6,
 *    11-12).
 *
 * Both are plain functions over `Dataset` so they can be unit-tested without
 * a database (`AGENTS.md`: "a fixture that cannot tell the right answer from
 * the wrong one is not a fixture" — these are exercised directly, not only
 * through the loader).
 */
import { unitOfCode } from './classifier';
import { quarterAllowedDates } from './normalize';
import type { Dataset, DatasetResultRow, EntityCatalogRow, RegisterRow } from './types';

/** Ruling 10: the explicit marker for a register row whose level-3 cell is blank in the source. */
export const LEVEL3_PLACEHOLDER = '(Trống trong file gốc)';

export interface RegisterPlanRow {
  readonly code: string;
  readonly entityCode: string;
  readonly sourceRow: number;
  readonly ownerDepartment: string;
  readonly level1: string;
  readonly level2: string;
  readonly level3: string;
  readonly tctLink: string | null;
  readonly detail: string;
  readonly targetText: string;
  /** CHI_SO_1..measureCount (ruling 3). */
  readonly measureCount: number;
}

export interface RegisterPlan {
  readonly rows: readonly RegisterPlanRow[];
  /** Distinct level-1/2/3 text values that must exist as dimension members before any register form is typed. Level 3 always includes the placeholder. */
  readonly level1Members: readonly string[];
  readonly level2Members: readonly string[];
  readonly level3Members: readonly string[];
  /** `CHI_SO_1`..`CHI_SO_<max>`, `max` = the largest `measureCount` over every row (at least 1). */
  readonly measureMembers: readonly string[];
  /** Rows whose level-3 cell was blank in the source and now carries the placeholder (ruling 10). */
  readonly placeholderRows: readonly { readonly code: string; readonly sourceRow: number }[];
  /** Result-sheet codes that never appear in the register (ruling 5) — not planned, listed for the report. */
  readonly unregisteredCodes: readonly string[];
  /** Every catalogue entity, with its planned row count (0 for the entity ruling 2 says still gets created). */
  readonly entityRowCounts: ReadonlyMap<string, number>;
}

function measureCountFor(results: readonly DatasetResultRow[], quarter: string, code: string): number {
  let max = 0;
  for (const row of results) {
    if (row.quarter !== quarter || row.code !== code) continue;
    if (row.measureIndex > max) max = row.measureIndex;
  }
  return max;
}

/**
 * Builds the register plan (Part A/B's shared source of truth for what the
 * register form must contain) from M7a's `Dataset` and the entity catalogue.
 *
 * Ruling 1: entity = the code's middle token (never the register's own
 * `ownerUnit` column, which becomes the `owner_department` field instead).
 * Ruling 3: row count per code = max(Q1 measure count, Q2 measure count, 1).
 * Ruling 5: a result code absent from the register is simply never seen here
 * (the register, not the results, drives this plan) — callers cross-check
 * separately via `unregisteredCodes`.
 * Ruling 10: an empty level-3 cell gets the placeholder member.
 */
export function buildRegisterPlan(
  dataset: Dataset,
  entities: readonly EntityCatalogRow[],
  quarters: readonly string[],
): RegisterPlan {
  const entityCodes = new Set(entities.map((entity) => entity.code));
  const registeredCodes = new Set(dataset.register.map((row) => row.code));
  const level1 = new Set<string>();
  const level2 = new Set<string>();
  const level3 = new Set<string>([LEVEL3_PLACEHOLDER]);
  const placeholderRows: { code: string; sourceRow: number }[] = [];
  let maxMeasureCount = 1;

  const rows: RegisterPlanRow[] = dataset.register.map((registerRow: RegisterRow) => {
    const entityCode = unitOfCode(registerRow.code);
    if (entityCode === null || !entityCodes.has(entityCode)) {
      throw new Error(
        `Register code ${JSON.stringify(registerRow.code)} (row ${registerRow.sourceRow}) `
        + 'does not resolve to a catalogue entity.',
      );
    }
    const measureCount = Math.max(
      1,
      ...quarters.map((quarter) => measureCountFor(dataset.results, quarter, registerRow.code)),
    );
    maxMeasureCount = Math.max(maxMeasureCount, measureCount);
    const level3Value = registerRow.level3 === '' ? LEVEL3_PLACEHOLDER : registerRow.level3;
    if (registerRow.level3 === '') {
      placeholderRows.push({ code: registerRow.code, sourceRow: registerRow.sourceRow });
    }
    level1.add(registerRow.level1);
    level2.add(registerRow.level2);
    level3.add(level3Value);
    return {
      code: registerRow.code,
      entityCode,
      sourceRow: registerRow.sourceRow,
      ownerDepartment: registerRow.ownerUnit,
      level1: registerRow.level1,
      level2: registerRow.level2,
      level3: level3Value,
      tctLink: registerRow.tctLink === '' ? null : registerRow.tctLink,
      detail: registerRow.detail,
      targetText: registerRow.indicator,
      measureCount,
    };
  });

  const entityRowCounts = new Map<string, number>(entities.map((entity) => [entity.code, 0]));
  for (const row of rows) {
    entityRowCounts.set(row.entityCode, (entityRowCounts.get(row.entityCode) ?? 0) + 1);
  }

  const unregisteredCodes = [...new Set(
    dataset.results
      .map((row) => row.code)
      .filter((code) => !registeredCodes.has(code)),
  )].sort();

  return {
    rows,
    level1Members: [...level1].sort(),
    level2Members: [...level2].sort(),
    level3Members: [...level3].sort(),
    measureMembers: Array.from({ length: maxMeasureCount }, (_, index) => `CHI_SO_${index + 1}`),
    placeholderRows,
    unregisteredCodes,
    entityRowCounts,
  };
}

export interface ResultCellPlanRow {
  readonly code: string;
  readonly measureIndex: number;
  readonly monthOffset: number;
  readonly result: string;
  readonly status: string | null;
}

export interface ResultCellPlanExplanation {
  readonly code: string;
  readonly measureIndex: number;
  readonly explanation: string | null;
  readonly evidence: string | null;
}

export interface ResultCellPlan {
  readonly quarter: string;
  /** One entry per dataset row actually loaded (rule 4 — a code with no results is simply absent here). */
  readonly cells: readonly ResultCellPlanRow[];
  /** One entry per (code, measure) that has any row in this quarter, quarter-level (ruling 12). */
  readonly explanations: readonly ResultCellPlanExplanation[];
  readonly skipped: {
    /** Ruling 5 — the row's code is not in the register. */
    readonly unregistered: number;
    /** A row whose date could not be placed in one of the quarter's three months. Zero on the real file. */
    readonly dateAnomaly: number;
  };
}

export class ObjectiveMigrationExplanationConflictError extends Error {
  constructor(readonly code: string, readonly measureIndex: number, readonly values: readonly string[], readonly field: 'explanation' | 'evidence') {
    super(
      `(${code}, measure ${measureIndex}) carries more than one distinct non-empty ${field} `
      + `value in one quarter: ${JSON.stringify(values)}.`,
    );
    this.name = 'ObjectiveMigrationExplanationConflictError';
  }
}

/**
 * Resolves a raw status against `objectiveStatusCodes` first, then the
 * overrides file (ruling 6). `overrides` must already be validated (every
 * value one of `objectiveStatusCodes` — `status-overrides.ts`).
 */
export function resolveStatus(row: DatasetResultRow, overrides: ReadonlyMap<string, string>): string | null {
  if (row.status !== null) return row.status;
  return overrides.get(row.statusRaw) ?? null;
}

/**
 * Plans one quarter's result cells (rulings 4-6, 11-12). `registeredCodes`
 * restricts to codes the register plan actually has rows for (ruling 5).
 * `OBJ_MILESTONE` is never planned here at all (ruling 11 — always blank).
 */
export function planResultCells(
  quarter: string,
  results: readonly DatasetResultRow[],
  registeredCodes: ReadonlySet<string>,
  overrides: ReadonlyMap<string, string>,
): ResultCellPlan {
  const allowedDates = quarterAllowedDates(quarter);
  const cells: ResultCellPlanRow[] = [];
  let unregistered = 0;
  let dateAnomaly = 0;
  const explanationValues = new Map<string, Set<string>>();
  const evidenceValues = new Map<string, Set<string>>();
  const explanationOrder: string[] = [];

  for (const row of results) {
    if (row.quarter !== quarter) continue;
    if (!registeredCodes.has(row.code)) {
      unregistered += 1;
      continue;
    }
    const key = `${row.code}\u0000${row.measureIndex}`;
    if (!explanationValues.has(key)) {
      explanationValues.set(key, new Set());
      evidenceValues.set(key, new Set());
      explanationOrder.push(key);
    }
    if (row.reason.trim() !== '') explanationValues.get(key)!.add(row.reason.trim());
    if (row.attachment.trim() !== '') evidenceValues.get(key)!.add(row.attachment.trim());

    if (row.dateAnomaly || row.date === null) {
      dateAnomaly += 1;
      continue;
    }
    const monthOffset = allowedDates.indexOf(row.date);
    if (monthOffset === -1) {
      dateAnomaly += 1;
      continue;
    }
    cells.push({
      code: row.code,
      measureIndex: row.measureIndex,
      monthOffset,
      result: row.result,
      status: resolveStatus(row, overrides),
    });
  }

  const explanations: ResultCellPlanExplanation[] = explanationOrder.map((key) => {
    const [code, measureIndexText] = key.split('\u0000');
    const measureIndex = Number(measureIndexText);
    const explanationSet = [...explanationValues.get(key)!];
    const evidenceSet = [...evidenceValues.get(key)!];
    if (explanationSet.length > 1) {
      throw new ObjectiveMigrationExplanationConflictError(code!, measureIndex, explanationSet, 'explanation');
    }
    if (evidenceSet.length > 1) {
      throw new ObjectiveMigrationExplanationConflictError(code!, measureIndex, evidenceSet, 'evidence');
    }
    return {
      code: code!,
      measureIndex,
      explanation: explanationSet[0] ?? null,
      evidence: evidenceSet[0] ?? null,
    };
  });

  return {
    quarter,
    cells,
    explanations,
    skipped: { unregistered, dateAnomaly },
  };
}
