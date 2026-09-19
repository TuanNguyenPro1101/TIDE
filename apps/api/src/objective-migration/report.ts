/**
 * Builds `reconciliation.md` (BRIEF-M7a.md, Deliverables). Pure formatting
 * over already-computed quarter classifications; no I/O.
 */
import type {
  DateAnomalyRow,
  DroppedRow,
  MalformedCodeRow,
  MeasureMultiple,
  QuarterClassification,
  UnitShareRow,
  UnmappedStatus,
} from './classifier';
import * as L from './report-labels';

export interface RegisterMissingRow {
  quarter: string;
  code: string;
  sourceRows: number[];
}

function mdTable(columns: readonly string[], rows: readonly (readonly (string | number)[])[], emptyLabel: string): string {
  if (rows.length === 0) return emptyLabel;
  const header = `| ${columns.join(' | ')} |`;
  const divider = `| ${columns.map(() => '---').join(' | ')} |`;
  const body = rows.map((row) => `| ${row.join(' | ')} |`).join('\n');
  return `${header}\n${divider}\n${body}`;
}

function shareTable(rows: readonly UnitShareRow[]): string {
  return mdTable(
    L.SHARE_TABLE_COLUMNS,
    rows.map((row) => [row.unit, `${row.multiBlockCodes}/${row.distinctCodes}`, `${(row.share * 100).toFixed(1)}%`, row.classification]),
    L.SHARE_TABLE_EMPTY,
  );
}

function droppedTable(rows: readonly DroppedRow[]): string {
  return mdTable(
    L.DROPPED_COLUMNS,
    rows.map((row) => [row.code, row.sourceRow, row.date ?? '—', row.statusRaw === '' ? L.UNMAPPED_STATUS_BLANK_VALUE : row.statusRaw, row.replacedByRow]),
    L.DROPPED_EMPTY,
  );
}

function measureMultiplesTable(rows: readonly MeasureMultiple[]): string {
  return mdTable(
    L.MEASURE_MULTIPLES_COLUMNS,
    rows.map((row) => [
      row.code,
      row.measureCount,
      row.sourceRowsByMeasure.map((sourceRows, index) => `#${index + 1}: ${sourceRows.join(', ')}`).join('; '),
    ]),
    L.MEASURE_MULTIPLES_EMPTY,
  );
}

function anomaliesTable(rows: readonly DateAnomalyRow[]): string {
  return mdTable(
    L.ANOMALIES_COLUMNS,
    rows.map((row) => [row.code, row.sourceRow, row.raw === '' ? '—' : row.raw]),
    L.ANOMALIES_EMPTY,
  );
}

function unmappedStatusTable(rows: readonly UnmappedStatus[]): string {
  return mdTable(
    L.UNMAPPED_STATUS_COLUMNS,
    rows.map((row) => [row.raw === '' ? L.UNMAPPED_STATUS_BLANK_VALUE : row.raw, row.count]),
    L.UNMAPPED_STATUS_EMPTY,
  );
}

function registerMissingTable(rows: readonly RegisterMissingRow[]): string {
  return mdTable(
    L.REGISTER_MISSING_COLUMNS,
    rows.map((row) => [row.code, row.sourceRows.join(', ')]),
    L.REGISTER_MISSING_EMPTY,
  );
}

function malformedCodeTable(rows: readonly MalformedCodeRow[]): string {
  return mdTable(
    L.MALFORMED_CODE_COLUMNS,
    rows.map((row) => [row.code, row.sourceRows.join(', ')]),
    L.MALFORMED_CODE_EMPTY,
  );
}

function quarterSection(classification: QuarterClassification, registerMissing: readonly RegisterMissingRow[]): string {
  const kept = classification.kept.length;
  const dropped = classification.dropped.length;
  return [
    `## ${L.QUARTER_HEADING_PREFIX} ${classification.quarter}`,
    '',
    `${L.TOTALS_LABEL}: ${classification.input} = ${kept} + ${dropped}`,
    '',
    `### ${L.SHARE_TABLE_HEADING}`,
    '',
    shareTable(classification.unitShares),
    '',
    `### ${L.DROPPED_HEADING}`,
    '',
    droppedTable(classification.dropped),
    '',
    `### ${L.MEASURE_MULTIPLES_HEADING}`,
    '',
    measureMultiplesTable(classification.measureMultiples),
    '',
    `### ${L.ANOMALIES_HEADING}`,
    '',
    anomaliesTable(classification.dateAnomalies),
    '',
    `### ${L.UNMAPPED_STATUS_HEADING}`,
    '',
    unmappedStatusTable(classification.unmappedStatuses),
    '',
    `### ${L.REGISTER_MISSING_HEADING}`,
    '',
    registerMissingTable(registerMissing),
    '',
    `### ${L.MALFORMED_CODE_HEADING}`,
    '',
    malformedCodeTable(classification.malformedCodes),
  ].join('\n');
}

export function buildReconciliationReport(
  quarters: readonly QuarterClassification[],
  registerMissingByQuarter: readonly (readonly RegisterMissingRow[])[],
): string {
  const sections = quarters.map((quarter, index) => quarterSection(quarter, registerMissingByQuarter[index] ?? []));
  return [
    `# ${L.REPORT_TITLE}`,
    '',
    ...sections,
    '',
    `## ${L.RULINGS_HEADING}`,
    '',
    L.RULING_9,
    '',
    L.RULING_10,
    '',
  ].join('\n');
}
