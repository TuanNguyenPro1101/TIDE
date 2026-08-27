import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const EXPECTED_FILES = [
  'c1-edge-unanalysed.json',
  'c1-edge-analysed.json',
  'c2-edge-unanalysed.json',
  'c2-edge-analysed.json',
  'c3-edge-unanalysed.json',
  'c3-edge-analysed.json',
  'c4-edge-unanalysed.json',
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

function expectedWorkload(artifact: JsonObject, expected: ExpectedCell, errors: string[]): void {
  const workload = asObject(artifact.workload, 'workload', errors);
  if (workload.expectedCount !== expected.workloadCount) errors.push(`WORKLOAD_COUNT_EXPECTED_${expected.workloadCount}`);
  const rows = Array.isArray(workload.rows) ? workload.rows : [];
  if (rows.length !== expected.workloadCount) errors.push('WORKLOAD_ROW_COUNT_MISMATCH');
  const coordinates = new Set<string>();
  for (const row of rows) {
    const record = asObject(row, 'workloadRow', errors);
    if (typeof record.submissionId !== 'string' || !UUID.test(record.submissionId) || typeof record.entityId !== 'string' || !UUID.test(record.entityId) || record.entityId === ENTITY_PARENT_ID || record.kind !== 'UNIT' || record.versionNo !== 1 || record.isCurrent !== true || record.supersedesId !== null) errors.push('WORKLOAD_IDENTITY_INVALID');
    if (typeof record.coordinate !== 'string' || coordinates.has(record.coordinate)) errors.push('WORKLOAD_COORDINATE_DUPLICATE_OR_INVALID');
    if (typeof record.coordinate === 'string') coordinates.add(record.coordinate);
  }
  if (typeof workload.coordinateSha256 !== 'string' || !HEX_64.test(workload.coordinateSha256)) errors.push('WORKLOAD_COORDINATE_HASH_INVALID');
}

function verifyObservation(record: JsonObject, errors: string[]): void {
  if (record.unfinished === true) return;
  if (record.finalState !== 'SUBMITTED' || record.failureCode !== null || record.durableTerminalElapsedMs === null) errors.push('SUCCESS_OBSERVATION_NOT_SUBMITTED');
  if (record.path === 'queued') {
    const job = asObject(record.job, 'job', errors);
    if (record.responseState !== 'PROCESSING' || job.exists !== true || job.state !== 'completed' || job.outputCode !== null) errors.push('QUEUED_SUCCESS_WITNESS_INVALID');
  } else if (record.path === 'synchronous') {
    const job = asObject(record.job, 'job', errors);
    if (record.responseState !== 'SUBMITTED' || job.exists !== false) errors.push('SYNCHRONOUS_SUCCESS_WITNESS_INVALID');
  } else errors.push('OBSERVATION_PATH_INVALID');
}

function expectedMeasurements(artifact: JsonObject, expected: ExpectedCell, errors: string[]): void {
  const c1 = asObject(artifact.c1, 'c1', errors);
  const c2 = artifact.c2;
  const c3 = artifact.c3;
  const c4 = artifact.c4;
  if (expected.cell === 'c1-detail') {
    for (const template of ['cashflow', 'debtPlan']) {
      const detail = asObject(c1[template], `c1.${template}`, errors);
      if (!Array.isArray(detail.warmupsMs) || detail.warmupsMs.length !== 2 || !Array.isArray(detail.observations) || detail.observations.length !== 20) errors.push(`C1_${template.toUpperCase()}_COUNT_INVALID`);
      const summary = asObject(detail.summary, `c1.${template}.summary`, errors);
      for (const field of ['count', 'medianMs', 'p95Ms', 'maxMs', 'p95Rank', 'acknowledgementP95Ms']) asNumber(summary[field], `C1_${template}_${field}`, errors);
    }
    return;
  }
  const submit = expected.cell === 'c2-single-submit' ? asObject(c2, 'c2', errors) : expected.cell === 'c3-five-way' ? asObject(c3, 'c3', errors) : asObject(c4, 'c4', errors);
  const waves = expected.cell === 'c2-single-submit' ? [] : (Array.isArray(submit.waves) ? submit.waves : []);
  if (expected.cell === 'c2-single-submit') {
    if (!Array.isArray(submit.warmups) || submit.warmups.length !== 2 || !Array.isArray(submit.observations) || submit.observations.length !== 20) errors.push('C2_OBSERVATION_COUNT_INVALID');
    for (const row of [...(Array.isArray(submit.warmups) ? submit.warmups : []), ...(Array.isArray(submit.observations) ? submit.observations : [])]) verifyObservation(asObject(row, 'c2Observation', errors), errors);
  } else {
    const expectedWaves = expected.cell === 'c3-five-way' ? 5 : 1;
    if (waves.length !== expectedWaves) errors.push(`WAVE_COUNT_EXPECTED_${expectedWaves}`);
    const all = waves.flatMap((wave) => {
      const value = asObject(wave, 'wave', errors);
      const observations = Array.isArray(value.observations) ? value.observations : [];
      if (observations.length !== (expected.cell === 'c3-five-way' ? 5 : 17)) errors.push('WAVE_WIDTH_INVALID');
      if (typeof value.synchronousCount !== 'number' || typeof value.loadShedCount !== 'number' || typeof value.queuedCount !== 'number' || value.loadShedCount !== value.queuedCount || value.synchronousCount + value.queuedCount !== observations.length) errors.push('WAVE_PATH_COUNTS_INVALID');
      if (value.monitorSampleCount !== undefined && (typeof value.monitorSampleCount !== 'number' || value.monitorSampleCount <= 0)) errors.push('QUEUE_MONITOR_WITNESS_INVALID');
      return observations;
    });
    if (all.length !== expected.workloadCount) errors.push('WAVE_OBSERVATION_DENOMINATOR_INVALID');
    for (const row of all) verifyObservation(asObject(row, 'waveObservation', errors), errors);
    if (all.every((row) => isObject(row) && row.path !== 'queued')) errors.push('REAL_QUEUE_PATH_NOT_EXERCISED');
  }
}

function artifactErrors(artifact: JsonObject, filename: string): readonly string[] {
  const errors: string[] = [];
  const expected = EXPECTED[filename];
  if (!expected) return ['UNEXPECTED_ARTIFACT'];
  if (artifact.schemaVersion !== 2 || artifact.diagnostic !== 'F37-R2' || artifact.cell !== expected.cell || artifact.statisticsState !== expected.statisticsState) errors.push('ARTIFACT_IDENTITY_INVALID');
  const plan = asObject(artifact.planWitness, 'planWitness', errors);
  if (typeof plan.compiledSqlSha256 !== 'string' || !HEX_64.test(plan.compiledSqlSha256) || typeof plan.planFingerprintV2 !== 'string' || !HEX_64.test(plan.planFingerprintV2)) errors.push('PLAN_WITNESS_INVALID');
  const runtime = asObject(artifact.runtimeIdentity, 'runtimeIdentity', errors);
  const environment = asObject(artifact.environment, 'environment', errors);
  if (runtime.runtimeCurrentUser !== 'tide_runtime' || runtime.runtimeDatabase !== environment.databaseIdentity || typeof runtime.runtimeApplicationName !== 'string' || runtime.runtimeRoleIsMemberOfTideApp !== true || runtime.observerForeignDatabaseSessions !== 0 || runtime.observerForeignRoleSessions !== 0 || runtime.idleActiveResolverSessions !== 0) errors.push('RUNTIME_IDENTITY_INVALID');
  if (expected.cell !== 'c1-detail' && (runtime.pgBossVersion !== 37 || runtime.submitQueueExists !== true)) errors.push('PGBOSS_IDENTITY_INVALID');
  expectedFixture(artifact, expected, errors);
  expectedWorkload(artifact, expected, errors);
  expectedMeasurements(artifact, expected, errors);
  const reconciliation = asObject(artifact.reconciliationWitness, 'reconciliationWitness', errors);
  const expectedReconciliationCount = expected.cell === 'c1-detail' ? 1 : expected.workloadCount;
  if (reconciliation.checked !== expectedReconciliationCount || reconciliation.zero !== expectedReconciliationCount) errors.push('RECONCILIATION_WITNESS_INVALID');
  collectForbidden(artifact, filename, errors);
  return [...new Set(errors)];
}

function pairedManifest(artifact: JsonObject): string {
  return canonical({ fixtureManifest: artifact.fixtureManifest, sourceManifest: artifact.sourceManifest });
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
    const artifactValidationErrors = artifactErrors(artifact, filename);
    errors.push(...artifactValidationErrors.map((reason) => `${filename}:${reason}`));
    const environment = isObject(artifact.environment) ? artifact.environment : {};
    const plan = isObject(artifact.planWitness) ? artifact.planWitness : {};
    return { filename, database: typeof environment.databaseIdentity === 'string' ? environment.databaseIdentity : 'unknown', cell: typeof artifact.cell === 'string' ? artifact.cell : 'unknown', statisticsState: typeof artifact.statisticsState === 'string' ? artifact.statisticsState : 'unknown', status: typeof artifact.status === 'string' ? artifact.status : 'INVALID', errors: artifactValidationErrors, compiledSqlSha256: typeof plan.compiledSqlSha256 === 'string' ? plan.compiledSqlSha256 : null, planFingerprintV2: typeof plan.planFingerprintV2 === 'string' ? plan.planFingerprintV2 : null };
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

export { EXPECTED_FILES };
