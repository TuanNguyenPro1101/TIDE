import type { CellDef } from '@tide/calc-engine';

import type { ObjectiveResultSource } from '../data/objective-result.repository';
import type { PublishWorkbookDocument } from '../binding/types';
import {
  OBJECTIVE_RESULT_LABELS,
  OBJECTIVE_RESULT_SHEET,
  objectiveResultMonthLabel,
} from './labels';

type ObjectiveResultBand = NonNullable<PublishWorkbookDocument['bands']>[number];

function cell(row: number, col: number, value: CellDef['value'], locked: boolean): CellDef {
  return {
    addr: { sheet: OBJECTIVE_RESULT_SHEET, row, col },
    value,
    locked,
  };
}

function headingCells(): readonly CellDef[] {
  const labels = [
    OBJECTIVE_RESULT_LABELS.objectiveCode,
    OBJECTIVE_RESULT_LABELS.ownerDepartment,
    OBJECTIVE_RESULT_LABELS.level1,
    OBJECTIVE_RESULT_LABELS.level2,
    OBJECTIVE_RESULT_LABELS.level3,
    OBJECTIVE_RESULT_LABELS.tctObjectiveLink,
    OBJECTIVE_RESULT_LABELS.measure,
    OBJECTIVE_RESULT_LABELS.detail,
    OBJECTIVE_RESULT_LABELS.targetText,
    OBJECTIVE_RESULT_LABELS.result,
    OBJECTIVE_RESULT_LABELS.result,
    OBJECTIVE_RESULT_LABELS.result,
    OBJECTIVE_RESULT_LABELS.status,
    OBJECTIVE_RESULT_LABELS.status,
    OBJECTIVE_RESULT_LABELS.status,
    OBJECTIVE_RESULT_LABELS.milestone,
    OBJECTIVE_RESULT_LABELS.explanation,
    OBJECTIVE_RESULT_LABELS.evidence,
  ];
  return labels.map((label, col) => cell(0, col, label, true));
}

function monthHeadingCells(source: ObjectiveResultSource): readonly CellDef[] {
  return source.months.flatMap((month, index) => [
    cell(1, 9 + index, objectiveResultMonthLabel(month.code), true),
    cell(1, 12 + index, objectiveResultMonthLabel(month.code), true),
  ]);
}

function staticRowCells(sourceRow: ObjectiveResultSource['rows'][number], row: number): readonly CellDef[] {
  const values: readonly CellDef['value'][] = [
    sourceRow.objectiveCode,
    sourceRow.ownerDepartment,
    sourceRow.level1,
    sourceRow.level2,
    sourceRow.level3,
    sourceRow.tctObjectiveLink,
    sourceRow.measure,
    sourceRow.detail,
    sourceRow.targetText,
  ];
  return values.map((value, col) => cell(row, col, value, true));
}

function writableRowCells(row: number): readonly CellDef[] {
  return Array.from({ length: 9 }, (_, index) => cell(row, 9 + index, null, false));
}

function band(input: {
  readonly anchorCellRef: string;
  readonly indicatorId: string;
  readonly tupleIds: readonly string[];
  readonly periodGrain?: 'MONTH';
  readonly periodOffsets?: readonly number[];
}): ObjectiveResultBand {
  const periodAxis = input.periodOffsets === undefined
    ? []
    : [{ direction: 'COLUMN' as const, field: 'periodOffset' as const, values: [...input.periodOffsets] }];
  return {
    sheetName: OBJECTIVE_RESULT_SHEET,
    anchorCellRef: input.anchorCellRef,
    direction: 'WRITE',
    indicatorId: input.indicatorId,
    dimTupleId: input.tupleIds[0]!,
    periodOffset: 0,
    ...(input.periodGrain === undefined ? {} : { periodGrain: input.periodGrain }),
    entityScope: 'SELF',
    inputMode: 'INPUT_ONLY',
    sourceType: 'INPUT',
    componentKey: 'value',
    currencyCode: null,
    axes: [
      { direction: 'ROW', field: 'dimTupleId', values: [...input.tupleIds] },
      ...periodAxis,
    ],
  };
}

export function countObjectiveResultDataRows(document: PublishWorkbookDocument): number {
  const sheets = document.def?.sheets ?? document.sheets ?? [];
  return new Set(
    sheets.flatMap((sheet) => sheet.cells
      .filter((dataCell) => dataCell.addr.row >= 2)
      .map((dataCell) => `${sheet.name}:${dataCell.addr.row}`)),
  ).size;
}

export function generateObjectiveResultDocument(source: ObjectiveResultSource): {
  readonly document: PublishWorkbookDocument;
  readonly rowCount: number;
} {
  if (source.rows.length === 0) {
    throw new Error('Cannot generate an objective result document without source rows.');
  }
  const tupleIds = source.rows.map((sourceRow) => sourceRow.dimTupleId);
  const dataCells = source.rows.flatMap((sourceRow, index) => {
    const row = index + 2;
    return [...staticRowCells(sourceRow, row), ...writableRowCells(row)];
  });
  const bands: readonly ObjectiveResultBand[] = [
    band({
      anchorCellRef: 'J3',
      indicatorId: source.indicators.OBJ_RESULT,
      tupleIds,
      periodGrain: 'MONTH',
      periodOffsets: [0, 1, 2],
    }),
    band({
      anchorCellRef: 'M3',
      indicatorId: source.indicators.OBJ_STATUS,
      tupleIds,
      periodGrain: 'MONTH',
      periodOffsets: [0, 1, 2],
    }),
    band({ anchorCellRef: 'P3', indicatorId: source.indicators.OBJ_MILESTONE, tupleIds }),
    band({ anchorCellRef: 'Q3', indicatorId: source.indicators.OBJ_EXPLANATION, tupleIds }),
    band({ anchorCellRef: 'R3', indicatorId: source.indicators.OBJ_EVIDENCE, tupleIds }),
  ];
  const document: PublishWorkbookDocument = {
      def: {
        sheets: [{
          name: OBJECTIVE_RESULT_SHEET,
          cells: [...headingCells(), ...monthHeadingCells(source), ...dataCells],
        }],
      },
      bands,
    };
  return {
    document,
    rowCount: countObjectiveResultDataRows(document),
  };
}
