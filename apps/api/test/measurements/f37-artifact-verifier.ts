import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

import {
  summariseSubmitTimings,
  verifyDetailSubmissionWorkload,
  verifyFiveWayResults,
  verifyStressResults,
  verifySubmitObservations,
  type F37SubmitObservation,
  type F37TimingSummary,
  type F37WorkloadRow,
} from './f37-verifier';

const EXPECTED_FILES = [
  'c1-edge-unanalysed.json',
  'c1-edge-analysed.json',
  'c2-edge-unanalysed.json',
  'c2-edge-analysed.json',
  'c3-edge-unanalysed.json',
  'c3-edge-analysed.json',
  'c4-edge-unanalysed.json',
] as const;

const C3_PAIR_FILES = [
  'c3-edge-unanalysed.json',
  'c3-edge-analysed.json',
] as const;

const EXPECTED_RELATIONS = [
  'tenant',
  'entity',
  'period',
  'indicator',
  'cell_binding',
  'fact_value',
  'entity_edge',
  'fact_value_2025',
  'fact_value_2026',
  'fact_value_2027',
  'fact_value_2028',
  'fact_value_default',
] as const;

const ENTITY_PARENT_ID = '00000000-0000-4000-8000-000000000101';
const ENTITY_UNIT_A_ID = '00000000-0000-4000-8000-000000000102';
const MARCH_PERIOD_ID = '00000000-0000-4000-8000-000000000323';
const SCENARIO_PLAN_ID = '00000000-0000-4000-8000-000000000601';
const HEX_64 = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type JsonObject = { readonly [key: string]: unknown };
type ExpectedCell = {
  readonly cell: 'c1-detail' | 'c2-single-submit' | 'c3-five-way' | 'c4-stress';
  readonly statisticsState: 'five-tables-analysed-edge-unanalysed' | 'five-tables-plus-edge-analysed';
  readonly submissionCount: number;
  readonly workloadCount: number;
  readonly selectedPeriodCount: number;
  readonly source: { readonly locked: number; readonly opening: number; readonly receipts: number; readonly direct: number; readonly loads: number; readonly reconciliation: number; readonly facts: number };
};

const EXPECTED: Readonly<Record<string, ExpectedCell>> = {
  'c1-edge-unanalysed.json': { cell: 'c1-detail', statisticsState: 'five-tables-analysed-edge-unanalysed', submissionCount: 38, workloadCount: 0, selectedPeriodCount: 1, source: { locked: 360, opening: 18, receipts: 17, direct: 294, loads: 18, reconciliation: 18, facts: 577 } },
  'c1-edge-analysed.json': { cell: 'c1-detail', statisticsState: 'five-tables-plus-edge-analysed', submissionCount: 38, workloadCount: 0, selectedPeriodCount: 1, source: { locked: 360, opening: 18, receipts: 17, direct: 294, loads: 18, reconciliation: 18, facts: 577 } },
  'c2-edge-unanalysed.json': { cell: 'c2-single-submit', statisticsState: 'five-tables-analysed-edge-unanalysed', submissionCount: 38, workloadCount: 22, selectedPeriodCount: 2, source: { locked: 360, opening: 36, receipts: 0, direct: 312, loads: 36, reconciliation: 36, facts: 499 } },
  'c2-edge-analysed.json': { cell: 'c2-single-submit', statisticsState: 'five-tables-plus-edge-analysed', submissionCount: 38, workloadCount: 22, selectedPeriodCount: 2, source: { locked: 360, opening: 36, receipts: 0, direct: 312, loads: 36, reconciliation: 36, facts: 499 } },
  'c3-edge-unanalysed.json': { cell: 'c3-five-way', statisticsState: 'five-tables-analysed-edge-unanalysed', submissionCount: 95, workloadCount: 25, selectedPeriodCount: 5, source: { locked: 360, opening: 90, receipts: 0, direct: 366, loads: 90, reconciliation: 90, facts: 607 } },
  'c3-edge-analysed.json': { cell: 'c3-five-way', statisticsState: 'five-tables-plus-edge-analysed', submissionCount: 95, workloadCount: 25, selectedPeriodCount: 5, source: { locked: 360, opening: 90, receipts: 0, direct: 366, loads: 90, reconciliation: 90, facts: 607 } },
  'c4-edge-unanalysed.json': { cell: 'c4-stress', statisticsState: 'five-tables-analysed-edge-unanalysed', submissionCount: 19, workloadCount: 17, selectedPeriodCount: 1, source: { locked: 360, opening: 18, receipts: 0, direct: 294, loads: 18, reconciliation: 18, facts: 463 } },
};

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asObject(value: unknown, name: string, errors: string[]): JsonObject {
  if (!isObject(value)) {
    errors.push(`${name}_MISSING`);
    return {};
  }
  return value;
}

function asNumber(value: unknown, name: string, errors: string[]): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    errors.push(`${name}_INVALID`);
    return null;
  }
  return value;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value instanceof Object && !Array.isArray(value)) {
    return `{${Object.entries(value as JsonObject).sort(([left], [right]) => left.localeCompare(right)).map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function collectForbidden(value: unknown, pathName: string, errors: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((child, index) => collectForbidden(child, `${pathName}[${index}]`, errors));
    return;
  }
  if (!isObject(value)) {
    if (typeof value === 'string' && /(?:postgres(?:ql)?|mysql):\/\/[^\s:@/]+:[^\s@/]+@/i.test(value)) errors.push(`CREDENTIAL_IN_${pathName}`);
    if (typeof value === 'string' && /bearer\s+[a-z0-9._-]+/i.test(value)) errors.push(`BEARER_IN_${pathName}`);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    const lower = key.toLowerCase();
    if (['querytext', 'sqltext', 'workbookjson', 'rawvalue', 'cellvalue', 'factvalue', 'valuenum', 'rawpgbossoutput'].includes(lower)) errors.push(`FORBIDDEN_FIELD_${pathName}.${key}`);
    collectForbidden(child, `${pathName}.${key}`, errors);
  }
}

function expectedSourceWitness(artifact: JsonObject, expected: ExpectedCell, errors: string[]): void {
  const source = asObject(artifact.sourceManifest, 'sourceManifest', errors);
  const expectedPairs: readonly [string, number][] = [
    ['lockedCoordinateCount', expected.source.locked],
    ['openingCoordinateCount', expected.source.opening],
    ['receiptCoordinateCount', expected.source.receipts],
    ['directInsertCount', expected.source.direct],
    ['openingLoadCount', expected.source.loads],
    ['reconciliationCoordinateCount', expected.source.reconciliation],
  ];
  for (const [field, expectedValue] of expectedPairs) if (source[field] !== expectedValue) errors.push(`SOURCE_${field}_EXPECTED_${expectedValue}`);
  for (const field of ['expectedComponentSetSha256', 'coordinateSha256', 'valueWitnessSha256']) if (typeof source[field] !== 'string' || !HEX_64.test(source[field])) errors.push(`SOURCE_${field}_INVALID`);
  if (typeof artifact.environment === 'object' && artifact.environment !== null && (artifact.environment as JsonObject).factCount !== expected.source.facts) errors.push(`FACT_COUNT_EXPECTED_${expected.source.facts}`);
}

function expectedStatistics(artifact: JsonObject, expected: ExpectedCell, errors: string[]): void {
  const statistics = asObject(artifact.statisticsManifest, 'statisticsManifest', errors);
  const relations = Array.isArray(statistics.relationStatistics) ? statistics.relationStatistics : [];
  const names = relations.map((row) => isObject(row) ? row.relation : null).filter((name): name is string => typeof name === 'string').sort();
  if (canonical(names) !== canonical([...EXPECTED_RELATIONS].sort())) errors.push('STATISTICS_RELATION_SET_INVALID');
  for (const relation of relations) {
    const row = asObject(relation, 'relationStatistics', errors);
    for (const field of ['pgStatsRows', 'reltuples', 'relpages']) asNumber(row[field], `STATISTICS_${String(row.relation)}_${field}`, errors);
    if (row.relation === 'entity_edge') {
      const lastAnalyze = row.lastAnalyze;
      const lastAuto = row.lastAutoanalyze;
      if (expected.statisticsState === 'five-tables-analysed-edge-unanalysed' && (lastAnalyze !== null || lastAuto !== null)) errors.push('EDGE_EXPECTED_UNANALYSED');
      if (expected.statisticsState === 'five-tables-plus-edge-analysed' && (typeof lastAnalyze !== 'string' || lastAuto !== null)) errors.push('EDGE_EXPECTED_ANALYSED');
    } else if (['tenant', 'entity', 'period', 'indicator', 'fact_value'].includes(String(row.relation)) && typeof row.lastAnalyze !== 'string') {
      errors.push(`STATISTICS_${String(row.relation)}_NOT_ANALYSED`);
    }
  }
  const factCounts = asObject(statistics.factCounts, 'factCounts', errors);
  const total = asNumber(factCounts.total, 'FACT_PARTITION_TOTAL', errors);
  const partitions = Array.isArray(factCounts.byPartition) ? factCounts.byPartition : [];
  const partitionNames = partitions.map((row) => isObject(row) ? row.relation : null).filter((name): name is string => typeof name === 'string').sort();
  if (canonical(partitionNames) !== canonical(['fact_value_2025', 'fact_value_2026', 'fact_value_2027', 'fact_value_2028', 'fact_value_default'].sort())) errors.push('FACT_PARTITION_SET_INVALID');
  const partitionTotal = partitions.reduce((sum, row) => sum + (isObject(row) && typeof row.count === 'number' ? row.count : 0), 0);
  if (total === null || partitionTotal !== total) errors.push('FACT_PARTITION_TOTAL_MISMATCH');
  const edgeStats = Array.isArray(statistics.entityEdgeColumnStatistics) ? statistics.entityEdgeColumnStatistics : [];
  if (expected.statisticsState === 'five-tables-plus-edge-analysed' && edgeStats.length === 0) errors.push('EDGE_COLUMN_STATISTICS_MISSING');
}

function expectedFixture(artifact: JsonObject, expected: ExpectedCell, errors: string[]): void {
  const environment = asObject(artifact.environment, 'environment', errors);
  if (environment.node !== 'v22.18.0') errors.push('NODE_VERSION_INVALID');
  for (const [field, expectedValue] of [['entityCount', 18], ['directEdgeCount', 17], ['periodCount', 66], ['submissionCount', expected.submissionCount]] as const) if (environment[field] !== expectedValue) errors.push(`ENV_${field}_EXPECTED_${expectedValue}`);
  const fixture = asObject(artifact.fixtureManifest, 'fixtureManifest', errors);
  for (const [field, expectedValue] of [['entityCount', 18], ['parentCount', 1], ['memberUnitCount', 17], ['directEdgeCount', 17], ['periodCount', 66], ['submissionCount', expected.submissionCount]] as const) if (fixture[field] !== expectedValue) errors.push(`FIXTURE_${field}_EXPECTED_${expectedValue}`);
  const selected = Array.isArray(fixture.selectedPeriods) ? fixture.selectedPeriods : [];
  if (selected.length !== expected.selectedPeriodCount) errors.push(`SELECTED_PERIOD_COUNT_EXPECTED_${expected.selectedPeriodCount}`);
  for (const period of selected) {
    const row = asObject(period, 'selectedPeriod', errors);
    if (typeof row.periodId !== 'string' || !UUID.test(row.periodId) || typeof row.code !== 'string' || !/^2026-(0[1-9]|1[0-2])$/.test(row.code) || row.grain !== 'MONTH') errors.push('SELECTED_PERIOD_IDENTITY_INVALID');
  }
  const bindings = asObject(fixture.bindingCounts, 'bindingCounts', errors);
  if (bindings.cashflow !== 101 || bindings.debtPlan !== 37) errors.push('BINDING_COUNTS_INVALID');
  for (const field of ['entityIdentitySha256', 'edgeIdentitySha256', 'periodIdentitySha256', 'submissionCoordinateSha256']) if (typeof fixture[field] !== 'string' || !HEX_64.test(fixture[field])) errors.push(`FIXTURE_${field}_INVALID`);
  expectedSourceWitness(artifact, expected, errors);
  expectedStatistics(artifact, expected, errors);
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function sameSet(left: readonly string[], right: readonly string[]): boolean {
  return canonical([...new Set(left)].sort()) === canonical([...new Set(right)].sort());
}

function compareCanonical(actual: unknown, expected: unknown, name: string, errors: string[]): void {
  if (canonical(actual) !== canonical(expected)) errors.push(`${name}_MISMATCH`);
}

function requiredString(value: unknown, name: string, errors: string[]): string {
  if (typeof value !== 'string' || value.length === 0) {
    errors.push(`${name}_INVALID`);
    return '';
  }
  return value;
}

function requiredUuid(value: unknown, name: string, errors: string[]): string {
  const result = requiredString(value, name, errors);
  if (result !== '' && !UUID.test(result)) errors.push(`${name}_INVALID`);
  return result;
}

function requiredBoolean(value: unknown, name: string, errors: string[]): boolean {
  if (typeof value !== 'boolean') {
    errors.push(`${name}_INVALID`);
    return false;
  }
  return value;
}

function requiredNumber(value: unknown, name: string, errors: string[]): number {
  const result = asNumber(value, name, errors);
  return result ?? 0;
}

function nullableNumber(value: unknown, name: string, errors: string[]): number | null {
  if (value === null) return null;
  return asNumber(value, name, errors);
}

function nullableString(value: unknown, name: string, errors: string[]): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') {
    errors.push(`${name}_INVALID`);
    return null;
  }
  return value;
}

function expectedCoordinate(row: Pick<F37WorkloadRow, 'templateVersionId' | 'entityId' | 'periodId' | 'kind'>): string {
  return `${row.templateVersionId}|${row.entityId}|${row.periodId}|${SCENARIO_PLAN_ID}|${row.kind}`;
}

function parseWorkloadRows(value: unknown, name: string, errors: string[], allowParent = false): F37WorkloadRow[] {
  const rowsValue = Array.isArray(value) ? value : [];
  if (!Array.isArray(value)) errors.push(`${name}_ROWS_MISSING`);
  const rows: F37WorkloadRow[] = [];
  const submissionIds = new Set<string>();
  const coordinates = new Set<string>();
  for (const [index, child] of rowsValue.entries()) {
    const record = asObject(child, `${name}[${index}]`, errors);
    const row: F37WorkloadRow = {
      submissionId: requiredUuid(record.submissionId, `${name}[${index}].submissionId`, errors),
      entityId: requiredUuid(record.entityId, `${name}[${index}].entityId`, errors),
      periodId: requiredUuid(record.periodId, `${name}[${index}].periodId`, errors),
      templateVersionId: requiredUuid(record.templateVersionId, `${name}[${index}].templateVersionId`, errors),
      state: requiredString(record.state, `${name}[${index}].state`, errors),
      isCurrent: requiredBoolean(record.isCurrent, `${name}[${index}].isCurrent`, errors),
      versionNo: requiredNumber(record.versionNo, `${name}[${index}].versionNo`, errors),
      supersedesId: record.supersedesId === null ? null : requiredUuid(record.supersedesId, `${name}[${index}].supersedesId`, errors),
      kind: requiredString(record.kind, `${name}[${index}].kind`, errors),
      coordinate: requiredString(record.coordinate, `${name}[${index}].coordinate`, errors),
    };
    if ((!allowParent && row.entityId === ENTITY_PARENT_ID) || row.kind !== 'UNIT' || row.versionNo !== 1 || !row.isCurrent || row.supersedesId !== null) errors.push(`${name}[${index}]_IDENTITY_INVALID`);
    if (row.coordinate !== expectedCoordinate(row)) errors.push(`${name}[${index}]_COORDINATE_INVALID`);
    if (submissionIds.has(row.submissionId)) errors.push(`${name}_SUBMISSION_ID_DUPLICATE`);
    if (coordinates.has(row.coordinate)) errors.push(`${name}_COORDINATE_DUPLICATE`);
    submissionIds.add(row.submissionId);
    coordinates.add(row.coordinate);
    rows.push(row);
  }
  return rows;
}

function expectedDetailWorkload(artifact: JsonObject, expected: ExpectedCell, errors: string[]): ParsedWorkload | null {
  if (expected.cell !== 'c1-detail') {
    if (artifact.detailWorkload !== null) errors.push('DETAIL_WORKLOAD_UNEXPECTED');
    return null;
  }
  const detail = asObject(artifact.detailWorkload, 'detailWorkload', errors);
  const rows = parseWorkloadRows(detail.rows, 'detailWorkload', errors, true);
  if (rows.length !== 2) errors.push('DETAIL_WORKLOAD_ROW_COUNT_INVALID');
  const projected = rows.map((row) => ({ coordinate: row.coordinate, entityId: row.entityId, periodId: row.periodId, templateVersionId: row.templateVersionId, kind: row.kind })).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  const coordinateHash = sha256(JSON.stringify(projected));
  if (typeof detail.coordinateSha256 !== 'string' || !HEX_64.test(detail.coordinateSha256)) errors.push('DETAIL_WORKLOAD_COORDINATE_HASH_INVALID');
  else if (detail.coordinateSha256 !== coordinateHash) errors.push('DETAIL_WORKLOAD_COORDINATE_HASH_MISMATCH');
  const fixture = asObject(artifact.fixtureManifest, 'fixtureManifest', errors);
  const templateIds = asObject(fixture.templateVersionIds, 'fixture.templateVersionIds', errors);
  const validity = verifyDetailSubmissionWorkload(rows, {
    cashflowTemplateVersionId: typeof templateIds.cashflow === 'string' ? templateIds.cashflow : '',
    debtPlanTemplateVersionId: typeof templateIds.debtPlan === 'string' ? templateIds.debtPlan : '',
    parentEntityId: ENTITY_PARENT_ID,
    memberEntityId: ENTITY_UNIT_A_ID,
    marchPeriodId: MARCH_PERIOD_ID,
  });
  if (!validity.valid) errors.push(...validity.reasons.map((reason) => `DETAIL_WORKLOAD_${reason}`));
  return { rows, bySubmissionId: new Map(rows.map((row) => [row.submissionId, row])) };
}

type ParsedWorkload = {
  readonly rows: readonly F37WorkloadRow[];
  readonly bySubmissionId: ReadonlyMap<string, F37WorkloadRow>;
};

function expectedWorkload(artifact: JsonObject, expected: ExpectedCell, errors: string[]): ParsedWorkload {
  const workload = asObject(artifact.workload, 'workload', errors);
  if (workload.expectedCount !== expected.workloadCount) errors.push(`WORKLOAD_COUNT_EXPECTED_${expected.workloadCount}`);
  const rows = parseWorkloadRows(workload.rows, 'workload', errors);
  if (rows.length !== expected.workloadCount) errors.push('WORKLOAD_ROW_COUNT_MISMATCH');
  const projected = rows.map((row) => ({ coordinate: row.coordinate, entityId: row.entityId, periodId: row.periodId, templateVersionId: row.templateVersionId, kind: row.kind })).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  const coordinateHash = sha256(JSON.stringify(projected));
  if (typeof workload.coordinateSha256 !== 'string' || !HEX_64.test(workload.coordinateSha256)) errors.push('WORKLOAD_COORDINATE_HASH_INVALID');
  else if (workload.coordinateSha256 !== coordinateHash) errors.push('WORKLOAD_COORDINATE_HASH_MISMATCH');
  return { rows, bySubmissionId: new Map(rows.map((row) => [row.submissionId, row])) };
}

function parseJob(value: unknown, name: string, errors: string[]): { readonly exists: boolean; readonly state: string | null; readonly outputCode: string | null } {
  const job = asObject(value, name, errors);
  const exists = requiredBoolean(job.exists, `${name}.exists`, errors);
  const state = nullableString(job.state, `${name}.state`, errors);
  const outputCode = nullableString(job.outputCode, `${name}.outputCode`, errors);
  if (!exists && (state !== null || outputCode !== null)) errors.push(`${name}_ABSENT_JOB_HAS_STATE`);
  return { exists, state, outputCode };
}

function parseObservation(value: unknown, name: string, errors: string[]): F37SubmitObservation {
  const record = asObject(value, name, errors);
  const pathValue = requiredString(record.path, `${name}.path`, errors);
  const job = parseJob(record.job, `${name}.job`, errors);
  const observation: F37SubmitObservation = {
    submissionId: requiredUuid(record.submissionId, `${name}.submissionId`, errors),
    idempotencyKey: requiredUuid(record.idempotencyKey, `${name}.idempotencyKey`, errors),
    barrierParticipants: requiredNumber(record.barrierParticipants, `${name}.barrierParticipants`, errors),
    barrierReleasedAtMs: requiredNumber(record.barrierReleasedAtMs, `${name}.barrierReleasedAtMs`, errors),
    submitStartedAtMs: requiredNumber(record.submitStartedAtMs, `${name}.submitStartedAtMs`, errors),
    responseElapsedMs: nullableNumber(record.responseElapsedMs, `${name}.responseElapsedMs`, errors),
    durableTerminalElapsedMs: nullableNumber(record.durableTerminalElapsedMs, `${name}.durableTerminalElapsedMs`, errors),
    responseSinceWaveMs: nullableNumber(record.responseSinceWaveMs, `${name}.responseSinceWaveMs`, errors),
    durableTerminalSinceWaveMs: nullableNumber(record.durableTerminalSinceWaveMs, `${name}.durableTerminalSinceWaveMs`, errors),
    responseState: nullableString(record.responseState, `${name}.responseState`, errors),
    path: pathValue === 'synchronous' || pathValue === 'queued' || pathValue === 'error' ? pathValue : 'error',
    job,
    finalState: nullableString(record.finalState, `${name}.finalState`, errors),
    failureCode: nullableString(record.failureCode, `${name}.failureCode`, errors),
    unfinished: requiredBoolean(record.unfinished, `${name}.unfinished`, errors),
  };
  if (observation.path === 'error') errors.push(`${name}.path_INVALID`);
  for (const [field, valueToCheck] of [['responseElapsedMs', observation.responseElapsedMs], ['durableTerminalElapsedMs', observation.durableTerminalElapsedMs], ['responseSinceWaveMs', observation.responseSinceWaveMs], ['durableTerminalSinceWaveMs', observation.durableTerminalSinceWaveMs]] as const) {
    if (valueToCheck !== null && valueToCheck < 0) errors.push(`${name}.${field}_NEGATIVE`);
  }
  return observation;
}

function observationStatusCounts(observations: readonly F37SubmitObservation[]): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const observation of observations) {
    let status = 'OTHER_FAILURE';
    if (observation.unfinished) status = 'UNFINISHED';
    else if (observation.failureCode === 'WORKER_LOST') status = 'WORKER_LOST';
    else if (observation.failureCode === '57014' || observation.job.outputCode === '57014') status = '57014';
    else if (observation.finalState === 'SUBMITTED') status = 'SUBMITTED';
    else if (observation.failureCode) status = 'DETERMINISTIC_FAILURE';
    counts[status] = (counts[status] ?? 0) + 1;
  }
  return counts;
}

function compareSubmitSummary(value: unknown, name: string, derived: F37TimingSummary | null, errors: string[]): void {
  if (derived === null) {
    if (value !== null) errors.push(`${name}_EXPECTED_NULL`);
    return;
  }
  const summary = asObject(value, name, errors);
  for (const field of ['count', 'medianMs', 'p95Ms', 'maxMs', 'p95Rank', 'acknowledgementP95Ms']) requiredNumber(summary[field], `${name}.${field}`, errors);
  compareCanonical({ count: summary.count, medianMs: summary.medianMs, p95Ms: summary.p95Ms, maxMs: summary.maxMs, p95Rank: summary.p95Rank, acknowledgementP95Ms: summary.acknowledgementP95Ms }, derived, name, errors);
}

function compareValidity(value: JsonObject, name: string, reasons: readonly string[], errors: string[]): void {
  const valid = reasons.length === 0;
  if (value.valid !== valid) errors.push(`${name}.VALIDITY_MISMATCH`);
  const storedReasons = Array.isArray(value.invalidReasons) && value.invalidReasons.every((reason) => typeof reason === 'string') ? value.invalidReasons as string[] : [];
  if (!Array.isArray(value.invalidReasons)) errors.push(`${name}.INVALID_REASONS_MISSING`);
  else if (!sameSet(storedReasons, reasons)) errors.push(`${name}.REASONS_MISMATCH`);
}

function compareObservationIdentity(observations: readonly F37SubmitObservation[], workload: ParsedWorkload, name: string, errors: string[]): void {
  const observedIds = observations.map((observation) => observation.submissionId);
  const workloadIds = workload.rows.map((row) => row.submissionId);
  if (!sameSet(observedIds, workloadIds) || observedIds.length !== workloadIds.length) errors.push(`${name}_WORKLOAD_OBSERVATION_ID_MISMATCH`);
  for (const observation of observations) if (!workload.bySubmissionId.has(observation.submissionId)) errors.push(`${name}_OBSERVATION_NOT_IN_WORKLOAD`);
}

type DerivedMeasurements = {
  readonly invalidReasons: readonly string[];
  readonly budgetFailures: readonly string[];
  readonly criteria: { readonly c1Cashflow: boolean | null; readonly c1DebtPlan: boolean | null; readonly c2: boolean | null; readonly c3: boolean | null; readonly failures: readonly string[] };
  readonly status: 'PASS' | 'FAIL' | 'INVALID';
};

function detailSummary(observations: readonly JsonObject[], name: string, errors: string[]): { readonly summary: F37TimingSummary | null; readonly submissionId: string | null } {
  const values: number[] = [];
  let submissionId: string | null = null;
  for (const [index, value] of observations.entries()) {
    const record = asObject(value, `${name}.observations[${index}]`, errors);
    const id = requiredUuid(record.submissionId, `${name}.observations[${index}].submissionId`, errors);
    if (submissionId === null) submissionId = id;
    else if (submissionId !== id) errors.push(`${name}_SUBMISSION_ID_MISMATCH`);
    if (record.template !== name) errors.push(`${name}_TEMPLATE_MISMATCH`);
    const elapsed = requiredNumber(record.elapsedMs, `${name}.observations[${index}].elapsedMs`, errors);
    if (elapsed < 0) errors.push(`${name}_ELAPSED_NEGATIVE`);
    values.push(elapsed);
  }
  if (values.length === 0) return { summary: null, submissionId };
  const summary = summariseSubmitTimings(values.map((elapsedMs) => ({ responseElapsedMs: elapsedMs, durableTerminalElapsedMs: elapsedMs })));
  return { summary, submissionId };
}

function expectedMeasurements(artifact: JsonObject, expected: ExpectedCell, workload: ParsedWorkload, detailWorkload: ParsedWorkload | null, errors: string[]): DerivedMeasurements {
  const invalidReasons = new Set<string>();
  const budgetFailures = new Set<string>();
  let c1Cashflow: boolean | null = null;
  let c1DebtPlan: boolean | null = null;
  let c2: boolean | null = null;
  let c3: boolean | null = null;
  const c1 = asObject(artifact.c1, 'c1', errors);
  if (expected.cell === 'c1-detail') {
    if (detailWorkload === null) invalidReasons.add('C1_DETAIL_WORKLOAD_MISSING');
    const fixture = asObject(artifact.fixtureManifest, 'fixtureManifest', errors);
    const templateIds = asObject(fixture.templateVersionIds, 'fixture.templateVersionIds', errors);
    const detailRows = detailWorkload?.rows ?? [];
    const detailValidity = verifyDetailSubmissionWorkload(detailRows, {
      cashflowTemplateVersionId: requiredUuid(templateIds.cashflow, 'fixture.templateVersionIds.cashflow', errors),
      debtPlanTemplateVersionId: requiredUuid(templateIds.debtPlan, 'fixture.templateVersionIds.debtPlan', errors),
      parentEntityId: ENTITY_PARENT_ID,
      memberEntityId: ENTITY_UNIT_A_ID,
      marchPeriodId: MARCH_PERIOD_ID,
    });
    for (const reason of detailValidity.reasons) invalidReasons.add(reason);
    const cashRow = detailRows.find((row) => row.templateVersionId === templateIds.cashflow);
    const debtRow = detailRows.find((row) => row.templateVersionId === templateIds.debtPlan);
    for (const [template, row] of [
      ['cashflow', asObject(c1.cashflow, 'c1.cashflow', errors)],
      ['debtPlan', asObject(c1.debtPlan, 'c1.debtPlan', errors)],
    ] as const) {
      const warmups = Array.isArray(row.warmupsMs) ? row.warmupsMs : [];
      const observations = Array.isArray(row.observations) ? row.observations : [];
      if (warmups.length !== 2 || warmups.some((value) => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) { errors.push(`C1_${template.toUpperCase()}_WARMUP_INVALID`); invalidReasons.add(`C1_${template.toUpperCase()}_WARMUP_INVALID`); }
      if (observations.length !== 20) { errors.push(`C1_${template.toUpperCase()}_COUNT_INVALID`); invalidReasons.add(`C1_${template.toUpperCase()}_COUNT_INVALID`); }
      const detail = detailSummary(observations.filter(isObject), template === 'cashflow' ? 'CASHFLOW_DEMO' : 'DEBT_PLAN', errors);
      compareSubmitSummary(row.summary, `c1.${template}.summary`, detail.summary, errors);
      if (row.submissionId !== (template === 'cashflow' ? cashRow?.submissionId : debtRow?.submissionId)) errors.push(`C1_${template.toUpperCase()}_SUBMISSION_ID_MISMATCH`);
      if (template === 'cashflow') {
        if (row.childrenReceiptWitness !== true) invalidReasons.add('C1_CHILDREN_RECEIPT_WITNESS_INVALID');
        c1Cashflow = detail.summary !== null && detail.summary.p95Ms < 2_000 && detail.summary.maxMs < 3_000;
      } else {
        if (row.linkedValueWitness !== true) invalidReasons.add('C1_DEBT_LINKED_VALUE_WITNESS_INVALID');
        c1DebtPlan = detail.summary !== null && detail.summary.p95Ms < 2_000 && detail.summary.maxMs < 3_000;
      }
    }
    if (c1Cashflow === false) budgetFailures.add('C1_CASHFLOW_SCREEN_BUDGET');
    if (c1DebtPlan === false) budgetFailures.add('C1_DEBT_PLAN_SCREEN_BUDGET');
  } else if (expected.cell === 'c2-single-submit') {
    const submit = asObject(artifact.c2, 'c2', errors);
    const warmupValues = Array.isArray(submit.warmups) ? submit.warmups : [];
    const observationValues = Array.isArray(submit.observations) ? submit.observations : [];
    if (warmupValues.length !== 2 || observationValues.length !== 20) { errors.push('C2_OBSERVATION_COUNT_INVALID'); invalidReasons.add('C2_OBSERVATION_COUNT_INVALID'); }
    const warmups = warmupValues.map((value, index) => parseObservation(value, `c2.warmups[${index}]`, errors));
    const observations = observationValues.map((value, index) => parseObservation(value, `c2.observations[${index}]`, errors));
    const all = [...warmups, ...observations];
    const validity = verifySubmitObservations(all).reasons;
    for (const reason of validity) invalidReasons.add(reason);
    compareValidity(submit, 'c2', [...invalidReasons], errors);
    compareCanonical(submit.statusCounts, observationStatusCounts(observations), 'c2.statusCounts', errors);
    const derivedSummary = invalidReasons.size === 0 ? summariseSubmitTimings(observations) : null;
    compareSubmitSummary(submit.summary, 'c2.summary', derivedSummary, errors);
    compareObservationIdentity(all, workload, 'C2', errors);
    c2 = invalidReasons.size === 0 && derivedSummary !== null && derivedSummary.p95Ms < 2_000 && derivedSummary.maxMs < 3_000;
    if (c2 === false) budgetFailures.add('C2_SINGLE_SUBMIT_SCREEN_BUDGET');
  } else {
    const isC3 = expected.cell === 'c3-five-way';
    const key = isC3 ? 'c3' : 'c4';
    const submit = asObject(artifact[key], key, errors);
    const waveValues = Array.isArray(submit.waves) ? submit.waves : [];
    const expectedWaveCount = isC3 ? 5 : 1;
    const expectedWidth = isC3 ? 5 : 17;
    if (waveValues.length !== expectedWaveCount) { errors.push(`WAVE_COUNT_EXPECTED_${expectedWaveCount}`); invalidReasons.add(`WAVE_COUNT_EXPECTED_${expectedWaveCount}`); }
    const parsedWaves: F37SubmitObservation[][] = [];
    for (const [waveIndex, waveChild] of waveValues.entries()) {
      const wave = asObject(waveChild, `${key}.waves[${waveIndex}]`, errors);
      const rawObservations = Array.isArray(wave.observations) ? wave.observations : [];
      if (rawObservations.length !== expectedWidth) { errors.push(`${key.toUpperCase()}_WAVE_WIDTH_INVALID`); invalidReasons.add(`${key.toUpperCase()}_WAVE_WIDTH_INVALID`); }
      const observations = rawObservations.map((value, index) => parseObservation(value, `${key}.waves[${waveIndex}].observations[${index}]`, errors));
      parsedWaves.push(observations);
      const verifier = isC3 ? verifyFiveWayResults(observations) : verifyStressResults(observations, expectedWidth);
      for (const reason of verifier.reasons) invalidReasons.add(reason);
      const storedVerifier = asObject(wave.verifier, `${key}.waves[${waveIndex}].verifier`, errors);
      compareCanonical(storedVerifier, verifier, `${key}.waves[${waveIndex}].verifier`, errors);
      const storedCounts = { synchronousCount: wave.synchronousCount, loadShedCount: wave.loadShedCount, queuedCount: wave.queuedCount };
      const derivedCounts = { synchronousCount: observations.filter((observation) => observation.path === 'synchronous').length, loadShedCount: observations.filter((observation) => observation.path === 'queued').length, queuedCount: observations.filter((observation) => observation.path === 'queued').length };
      compareCanonical(storedCounts, derivedCounts, `${key}.waves[${waveIndex}].pathCounts`, errors);
      compareCanonical(wave.statusCounts, observationStatusCounts(observations), `${key}.waves[${waveIndex}].statusCounts`, errors);
      const firstResponseMs = observations.map((observation) => observation.responseSinceWaveMs).filter((value): value is number => value !== null);
      const durable = observations.map((observation) => observation.durableTerminalSinceWaveMs).filter((value): value is number => value !== null);
      compareCanonical(wave.firstResponseMs, firstResponseMs.length === 0 ? null : Math.min(...firstResponseMs), `${key}.waves[${waveIndex}].firstResponseMs`, errors);
      compareCanonical(wave.lastResponseMs, firstResponseMs.length === 0 ? null : Math.max(...firstResponseMs), `${key}.waves[${waveIndex}].lastResponseMs`, errors);
      compareCanonical(wave.lastDurableTerminalMs, durable.length === 0 ? null : Math.max(...durable), `${key}.waves[${waveIndex}].lastDurableTerminalMs`, errors);
      if (typeof wave.monitorSampleCount !== 'number' || !Number.isFinite(wave.monitorSampleCount) || wave.monitorSampleCount <= 0) { errors.push(`${key.toUpperCase()}_QUEUE_MONITOR_WITNESS_INVALID`); invalidReasons.add('QUEUE_MONITOR_SAMPLE_MISSING'); }
    }
    const allObservations = parsedWaves.flat();
    if (allObservations.length !== expected.workloadCount) { errors.push(`${key.toUpperCase()}_OBSERVATION_DENOMINATOR_INVALID`); invalidReasons.add(`${key.toUpperCase()}_OBSERVATION_DENOMINATOR_INVALID`); }
    const storedAll = Array.isArray(submit.allObservations) ? submit.allObservations : [];
    if (!Array.isArray(submit.allObservations)) errors.push(`${key.toUpperCase()}_ALL_OBSERVATIONS_MISSING`);
    else compareCanonical(storedAll, waveValues.flatMap((value) => isObject(value) && Array.isArray(value.observations) ? value.observations : []), `${key}.allObservations`, errors);
    const globalValidity = verifySubmitObservations(allObservations).reasons;
    for (const reason of globalValidity) invalidReasons.add(reason);
    compareValidity(submit, key, [...invalidReasons], errors);
    compareCanonical(submit.aggregateStatusCounts, observationStatusCounts(allObservations), `${key}.aggregateStatusCounts`, errors);
    compareObservationIdentity(allObservations, workload, key.toUpperCase(), errors);
    const derivedSummary = invalidReasons.size === 0 ? summariseSubmitTimings(allObservations) : null;
    compareSubmitSummary(submit.summary, `${key}.summary`, derivedSummary, errors);
    if (isC3) {
      c3 = invalidReasons.size === 0 && derivedSummary !== null && derivedSummary.p95Ms < 2_000 && derivedSummary.maxMs < 3_000;
      if (c3 === false) budgetFailures.add('C3_FIVE_WAY_SCREEN_BUDGET');
    }
  }
  const criteria = { c1Cashflow, c1DebtPlan, c2, c3, failures: [...budgetFailures] };
  return { invalidReasons: [...invalidReasons], budgetFailures: [...budgetFailures], criteria, status: invalidReasons.size > 0 ? 'INVALID' : budgetFailures.size > 0 ? 'FAIL' : 'PASS' };
}

function artifactErrors(artifact: JsonObject, filename: string): { readonly errors: readonly string[]; readonly status: 'PASS' | 'FAIL' | 'INVALID' } {
  const errors: string[] = [];
  const expected = EXPECTED[filename];
  if (!expected) return { errors: ['UNEXPECTED_ARTIFACT'], status: 'INVALID' };
  if (artifact.schemaVersion !== 2 || artifact.diagnostic !== 'F37-R2' || artifact.cell !== expected.cell || artifact.statisticsState !== expected.statisticsState) errors.push('ARTIFACT_IDENTITY_INVALID');
  const plan = asObject(artifact.planWitness, 'planWitness', errors);
  if (typeof plan.compiledSqlSha256 !== 'string' || !HEX_64.test(plan.compiledSqlSha256) || typeof plan.planFingerprintV2 !== 'string' || !HEX_64.test(plan.planFingerprintV2)) errors.push('PLAN_WITNESS_INVALID');
  const runtime = asObject(artifact.runtimeIdentity, 'runtimeIdentity', errors);
  const environment = asObject(artifact.environment, 'environment', errors);
  if (runtime.runtimeCurrentUser !== 'tide_runtime' || runtime.runtimeDatabase !== environment.databaseIdentity || typeof runtime.runtimeApplicationName !== 'string' || runtime.runtimeRoleIsMemberOfTideApp !== true || runtime.observerForeignDatabaseSessions !== 0 || runtime.observerForeignRoleSessions !== 0 || runtime.idleActiveResolverSessions !== 0) errors.push('RUNTIME_IDENTITY_INVALID');
  if (expected.cell !== 'c1-detail' && (runtime.pgBossVersion !== 37 || runtime.submitQueueExists !== true)) errors.push('PGBOSS_IDENTITY_INVALID');
  expectedFixture(artifact, expected, errors);
  const workload = expectedWorkload(artifact, expected, errors);
  const detailWorkload = expectedDetailWorkload(artifact, expected, errors);
  const measurements = expectedMeasurements(artifact, expected, workload, detailWorkload, errors);
  compareCanonical(artifact.screenCriteria, measurements.criteria, 'screenCriteria', errors);
  if (!sameSet(Array.isArray(artifact.warnings) && artifact.warnings.every((warning) => typeof warning === 'string') ? artifact.warnings as string[] : [], measurements.invalidReasons)) errors.push('WARNINGS_MISMATCH');
  if (!Array.isArray(artifact.warnings)) errors.push('WARNINGS_MISSING');
  const reconciliation = asObject(artifact.reconciliationWitness, 'reconciliationWitness', errors);
  const expectedReconciliationCount = expected.cell === 'c1-detail' ? 1 : expected.workloadCount;
  if (reconciliation.checked !== expectedReconciliationCount || reconciliation.zero !== expectedReconciliationCount) errors.push('RECONCILIATION_WITNESS_INVALID');
  collectForbidden(artifact, filename, errors);
  if (artifact.status !== measurements.status) errors.push(`CELL_STATUS_MISMATCH_EXPECTED_${measurements.status}_ACTUAL_${String(artifact.status)}`);
  return { errors: [...new Set(errors)], status: errors.length > 0 ? 'INVALID' : measurements.status };
}

function pairedManifest(artifact: JsonObject): string {
  const workload = isObject(artifact.workload) ? artifact.workload : {};
  const detailWorkload = isObject(artifact.detailWorkload) ? artifact.detailWorkload : null;
  const logicalRows = (value: JsonObject | null): unknown => value !== null && Array.isArray(value.rows)
    ? value.rows.map((row) => {
      if (!isObject(row)) return row;
      return { entityId: row.entityId, periodId: row.periodId, templateVersionId: row.templateVersionId, state: row.state, isCurrent: row.isCurrent, versionNo: row.versionNo, supersedesId: row.supersedesId, kind: row.kind, coordinate: row.coordinate };
    }).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)))
    : [];
  return canonical({ fixtureManifest: artifact.fixtureManifest, sourceManifest: artifact.sourceManifest, workload: { expectedCount: workload.expectedCount, rows: logicalRows(workload) }, detailWorkload: detailWorkload === null ? null : { rows: logicalRows(detailWorkload) } });
}

export type F37ArtifactIndex = {
  readonly schemaVersion: 1;
  readonly diagnostic: 'F37-R2';
  readonly expectedFiles: readonly string[];
  readonly cells: readonly { readonly filename: string; readonly database: string; readonly cell: string; readonly statisticsState: string; readonly status: string; readonly errors: readonly string[]; readonly compiledSqlSha256: string | null; readonly planFingerprintV2: string | null }[];
  readonly compiledSqlSha256: string | null;
  readonly fixturePairsEqual: Readonly<Record<string, boolean>>;
  readonly localScreen: 'PASS' | 'FAIL' | 'INVALID';
  readonly pilotGateClosed: 'NO';
};

export async function verifyF37Artifacts(directory: string): Promise<F37ArtifactIndex> {
  const files = await readdir(directory);
  const jsonFiles = files.filter((file) => file.endsWith('.json')).sort();
  const errors: string[] = [];
  const expectedWithIndex = [...EXPECTED_FILES, 'index.json'].sort();
  if (canonical(jsonFiles) !== canonical([...EXPECTED_FILES].sort()) && canonical(jsonFiles) !== canonical(expectedWithIndex)) errors.push(`ARTIFACT_FILE_SET_INVALID:${jsonFiles.join(',')}`);
  const records = new Map<string, JsonObject>();
  for (const filename of EXPECTED_FILES) {
    try {
      records.set(filename, JSON.parse(await readFile(path.join(directory, filename), 'utf8')) as JsonObject);
    } catch (error) {
      errors.push(`READ_${filename}:${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const cells = EXPECTED_FILES.map((filename) => {
    const artifact = records.get(filename);
    if (!artifact) return { filename, database: 'unknown', cell: 'unknown', statisticsState: 'unknown', status: 'INVALID', errors: ['ARTIFACT_MISSING'], compiledSqlSha256: null, planFingerprintV2: null };
    const artifactValidation = artifactErrors(artifact, filename);
    errors.push(...artifactValidation.errors.map((reason) => `${filename}:${reason}`));
    const environment = isObject(artifact.environment) ? artifact.environment : {};
    const plan = isObject(artifact.planWitness) ? artifact.planWitness : {};
    return { filename, database: typeof environment.databaseIdentity === 'string' ? environment.databaseIdentity : 'unknown', cell: typeof artifact.cell === 'string' ? artifact.cell : 'unknown', statisticsState: typeof artifact.statisticsState === 'string' ? artifact.statisticsState : 'unknown', status: artifactValidation.status, errors: artifactValidation.errors, compiledSqlSha256: typeof plan.compiledSqlSha256 === 'string' ? plan.compiledSqlSha256 : null, planFingerprintV2: typeof plan.planFingerprintV2 === 'string' ? plan.planFingerprintV2 : null };
  });
  const databaseIds = new Set(cells.map((cell) => cell.database));
  if (databaseIds.size !== EXPECTED_FILES.length || cells.some((cell) => !/^tide_api_[0-9a-f]{32}$/.test(cell.database))) errors.push('PRIVATE_DATABASE_IDENTITY_INVALID');
  const compiledHashes = [...new Set(cells.map((cell) => cell.compiledSqlSha256).filter((hash): hash is string => hash !== null))];
  if (compiledHashes.length !== 1) errors.push('COMPILED_SQL_HASH_NOT_STABLE');
  const fixturePairsEqual: Record<string, boolean> = {};
  for (const cell of ['c1', 'c2', 'c3']) {
    const unanalysed = records.get(`${cell}-edge-unanalysed.json`);
    const analysed = records.get(`${cell}-edge-analysed.json`);
    const equal = unanalysed !== undefined && analysed !== undefined && pairedManifest(unanalysed) === pairedManifest(analysed);
    fixturePairsEqual[cell] = equal;
    if (!equal) errors.push(`FIXTURE_PAIR_${cell.toUpperCase()}_MISMATCH`);
  }
  if (errors.length > 0) throw new Error(`F37-R2 artifact verification failed: ${[...new Set(errors)].join('|')}`);
  const hasInvalid = cells.some((cell) => cell.status === 'INVALID');
  const hasFail = cells.some((cell) => cell.status === 'FAIL');
  const index: F37ArtifactIndex = { schemaVersion: 1, diagnostic: 'F37-R2', expectedFiles: [...EXPECTED_FILES], cells, compiledSqlSha256: compiledHashes[0] ?? null, fixturePairsEqual, localScreen: hasInvalid ? 'INVALID' : hasFail ? 'FAIL' : 'PASS', pilotGateClosed: 'NO' };
  await writeFile(path.join(directory, 'index.json'), `${JSON.stringify(index, null, 2)}\n`, 'utf8');
  return index;
}

export type F37C3PairArtifactIndex = {
  readonly schemaVersion: 1;
  readonly diagnostic: 'F37-R2-C3-pair';
  readonly expectedFiles: readonly string[];
  readonly cells: readonly { readonly filename: string; readonly database: string; readonly cell: string; readonly statisticsState: string; readonly status: string; readonly errors: readonly string[]; readonly compiledSqlSha256: string | null; readonly planFingerprintV2: string | null }[];
  readonly compiledSqlSha256: string | null;
  readonly fixturePairEqual: boolean;
  readonly localScreen: 'PASS' | 'FAIL' | 'INVALID';
};

export async function verifyF37C3PairArtifacts(directory: string): Promise<F37C3PairArtifactIndex> {
  const files = await readdir(directory);
  const jsonFiles = files.filter((file) => file.endsWith('.json')).sort();
  const errors: string[] = [];
  if (canonical(jsonFiles) !== canonical([...C3_PAIR_FILES].sort())) errors.push(`ARTIFACT_FILE_SET_INVALID:${jsonFiles.join(',')}`);
  const records = new Map<string, JsonObject>();
  for (const filename of C3_PAIR_FILES) {
    try {
      records.set(filename, JSON.parse(await readFile(path.join(directory, filename), 'utf8')) as JsonObject);
    } catch (error) {
      errors.push(`READ_${filename}:${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const cells = C3_PAIR_FILES.map((filename) => {
    const artifact = records.get(filename);
    if (!artifact) return { filename, database: 'unknown', cell: 'unknown', statisticsState: 'unknown', status: 'INVALID', errors: ['ARTIFACT_MISSING'], compiledSqlSha256: null, planFingerprintV2: null };
    const artifactValidation = artifactErrors(artifact, filename);
    errors.push(...artifactValidation.errors.map((reason) => `${filename}:${reason}`));
    const environment = isObject(artifact.environment) ? artifact.environment : {};
    const plan = isObject(artifact.planWitness) ? artifact.planWitness : {};
    return { filename, database: typeof environment.databaseIdentity === 'string' ? environment.databaseIdentity : 'unknown', cell: typeof artifact.cell === 'string' ? artifact.cell : 'unknown', statisticsState: typeof artifact.statisticsState === 'string' ? artifact.statisticsState : 'unknown', status: artifactValidation.status, errors: artifactValidation.errors, compiledSqlSha256: typeof plan.compiledSqlSha256 === 'string' ? plan.compiledSqlSha256 : null, planFingerprintV2: typeof plan.planFingerprintV2 === 'string' ? plan.planFingerprintV2 : null };
  });
  const databaseIds = new Set(cells.map((cell) => cell.database));
  if (databaseIds.size !== C3_PAIR_FILES.length || cells.some((cell) => !/^tide_api_[0-9a-f]{32}$/.test(cell.database))) errors.push('PRIVATE_DATABASE_IDENTITY_INVALID');
  const compiledHashes = [...new Set(cells.map((cell) => cell.compiledSqlSha256).filter((hash): hash is string => hash !== null))];
  if (compiledHashes.length !== 1) errors.push('COMPILED_SQL_HASH_NOT_STABLE');
  const unanalysed = records.get('c3-edge-unanalysed.json');
  const analysed = records.get('c3-edge-analysed.json');
  const fixturePairEqual = unanalysed !== undefined && analysed !== undefined && pairedManifest(unanalysed) === pairedManifest(analysed);
  if (!fixturePairEqual) errors.push('FIXTURE_PAIR_C3_MISMATCH');
  if (errors.length > 0) throw new Error(`F37-R2 C3-pair artifact verification failed: ${[...new Set(errors)].join('|')}`);
  const hasInvalid = cells.some((cell) => cell.status === 'INVALID');
  const hasFail = cells.some((cell) => cell.status === 'FAIL');
  return { schemaVersion: 1, diagnostic: 'F37-R2-C3-pair', expectedFiles: [...C3_PAIR_FILES], cells, compiledSqlSha256: compiledHashes[0] ?? null, fixturePairEqual, localScreen: hasInvalid ? 'INVALID' : hasFail ? 'FAIL' : 'PASS' };
}

export { EXPECTED_FILES };
