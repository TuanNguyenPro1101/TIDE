import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

type StatisticsState = 'unanalysed' | 'analysed';
type Volume = 159 | 359 | 1159;
type JsonObject = Record<string, unknown>;

type Cell = {
  readonly name: string;
  readonly volume: Volume;
  readonly replicate: number;
  readonly statisticsState: StatisticsState;
  readonly orderIndex: number;
  readonly startedAtMs: number;
  readonly completedAtMs: number;
  readonly medianMs: number;
  readonly maxRelativeSpread: number;
  readonly fingerprint: string;
};

const EXPECTED_COMPILED_SQL_SHA256 =
  '6acdf43d7de7b5d6eb15fcc50aa8f4d20bb238bda0139b8935cdd69b3d148dbc';
const EXPECTED_TARGET_PATH = 'Plan.Plans[11].Plans[0].Plans[0].Plans[0].Plans[1]';
const EXPECTED_TARGET_LOOPS = 5959;
const EXPECTED_VOLUMES: readonly Volume[] = [159, 359, 1159];
const EXPECTED_REPLICATE_ORDERS: readonly (readonly StatisticsState[])[] = [
  ['unanalysed', 'analysed'],
  ['analysed', 'unanalysed'],
  ['unanalysed', 'analysed'],
];

function fail(message: string): never {
  throw new Error(message);
}

function object(value: unknown, label: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return fail(`${label} must be an object.`);
  }
  return value as JsonObject;
}

function required(parent: JsonObject, key: string, label: string): unknown {
  if (!(key in parent)) return fail(`${label}.${key} is missing.`);
  return parent[key];
}

function stringValue(parent: JsonObject, key: string, label: string): string {
  const value = required(parent, key, label);
  if (typeof value !== 'string') return fail(`${label}.${key} must be a string.`);
  return value;
}

function numberValue(parent: JsonObject, key: string, label: string): number {
  const value = required(parent, key, label);
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fail(`${label}.${key} must be a finite number.`);
  }
  return value;
}

function arrayValue(parent: JsonObject, key: string, label: string): readonly unknown[] {
  const value = required(parent, key, label);
  if (!Array.isArray(value)) return fail(`${label}.${key} must be an array.`);
  return value;
}

function hashValue(parent: JsonObject, key: string, label: string): string {
  const value = stringValue(parent, key, label);
  if (!/^[0-9a-f]{64}$/.test(value)) return fail(`${label}.${key} is not a SHA-256 hex digest.`);
  return value;
}

function equalNumber(actual: number, expected: number, label: string): void {
  if (actual !== expected) fail(`${label} expected ${expected}, got ${actual}.`);
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)]!;
}

function expectedFileNames(): readonly string[] {
  const names: string[] = [];
  for (const volume of EXPECTED_VOLUMES) {
    for (let replicate = 1; replicate <= EXPECTED_REPLICATE_ORDERS.length; replicate += 1) {
      for (const statisticsState of EXPECTED_REPLICATE_ORDERS[replicate - 1]!) {
        names.push(`candidate-${volume}-r${replicate}-${statisticsState}.json`);
      }
    }
  }
  return names;
}

function readCell(directory: string, name: string): Cell {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path.join(directory, name), 'utf8')) as unknown;
  } catch (error) {
    return fail(`${name}: cannot read JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const root = object(parsed, name);
  const volumeValue = numberValue(root, 'volume', name);
  if (!EXPECTED_VOLUMES.includes(volumeValue as Volume)) fail(`${name}.volume is unexpected: ${volumeValue}.`);
  const volume = volumeValue as Volume;
  const replicate = numberValue(root, 'replicate', name);
  if (!Number.isInteger(replicate) || replicate < 1 || replicate > 3) fail(`${name}.replicate is invalid: ${replicate}.`);
  const statisticsState = stringValue(root, 'statisticsState', name);
  if (statisticsState !== 'unanalysed' && statisticsState !== 'analysed') {
    fail(`${name}.statisticsState is invalid: ${statisticsState}.`);
  }
  const state = statisticsState as StatisticsState;
  const orderIndex = numberValue(root, 'orderIndex', name);
  if (orderIndex !== 0 && orderIndex !== 1) fail(`${name}.orderIndex is invalid: ${orderIndex}.`);
  const expectedState = EXPECTED_REPLICATE_ORDERS[replicate - 1]![orderIndex];
  if (expectedState !== state) fail(`${name}.orderIndex does not match its replicate order.`);

  const startedAt = stringValue(root, 'startedAt', name);
  const completedAt = stringValue(root, 'completedAt', name);
  const startedAtMs = Date.parse(startedAt);
  const completedAtMs = Date.parse(completedAt);
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(completedAtMs) || completedAtMs < startedAtMs) {
    fail(`${name} has invalid execution timestamps.`);
  }

  const workload = object(required(root, 'workload', name), `${name}.workload`);
  equalNumber(numberValue(workload, 'facts', `${name}.workload`), volume, `${name}.workload.facts`);
  equalNumber(numberValue(workload, 'bindings', `${name}.workload`), 101, `${name}.workload.bindings`);
  equalNumber(numberValue(workload, 'resolvedFacts', `${name}.workload`), 11, `${name}.workload.resolvedFacts`);
  equalNumber(numberValue(workload, 'resolvedPeriods', `${name}.workload`), 101, `${name}.workload.resolvedPeriods`);
  const compiledSqlSha256 = hashValue(workload, 'compiledSqlSha256', `${name}.workload`);
  if (compiledSqlSha256 !== EXPECTED_COMPILED_SQL_SHA256) {
    fail(`${name}.workload.compiledSqlSha256 expected ${EXPECTED_COMPILED_SQL_SHA256}, got ${compiledSqlSha256}.`);
  }
  hashValue(workload, 'canonicalParametersSha256', `${name}.workload`);
  hashValue(workload, 'canonicalOutputSha256', `${name}.workload`);

  const timing = object(required(root, 'timing', name), `${name}.timing`);
  numberValue(timing, 'firstExecutionMs', `${name}.timing`);
  const warmups = arrayValue(timing, 'excludedWarmupsMs', `${name}.timing`);
  if (warmups.length !== 2) fail(`${name}.timing.excludedWarmupsMs expected 2 values, got ${warmups.length}.`);
  warmups.forEach((value, index) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${name}.timing.excludedWarmupsMs[${index}] is invalid.`);
  });
  const observations = arrayValue(timing, 'observationsMs', `${name}.timing`);
  if (observations.length !== 5) fail(`${name}.timing.observationsMs expected 5 values, got ${observations.length}.`);
  const observationValues = observations.map((value, index) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      fail(`${name}.timing.observationsMs[${index}] is invalid.`);
    }
    return value;
  });
  const medianMs = numberValue(timing, 'medianMs', `${name}.timing`);
  if (medianMs !== median(observationValues)) fail(`${name}.timing.medianMs does not match its observations.`);
  const maxRelativeSpread = numberValue(timing, 'maxRelativeSpread', `${name}.timing`);
  if (maxRelativeSpread < 0 || maxRelativeSpread > 1.15) fail(`${name}.timing.maxRelativeSpread is outside the fixed bound.`);

  const plan = object(required(root, 'plan', name), `${name}.plan`);
  const fingerprint = hashValue(plan, 'fingerprint', `${name}.plan`);
  equalNumber(numberValue(plan, 'normalCoordinateRows', `${name}.plan`), 725, `${name}.plan.normalCoordinateRows`);
  equalNumber(numberValue(plan, 'coarseCoordinateRows', `${name}.plan`), 202, `${name}.plan.coarseCoordinateRows`);
  equalNumber(numberValue(plan, 'factPartitionLoops', `${name}.plan`), 927, `${name}.plan.factPartitionLoops`);
  equalNumber(numberValue(plan, 'tempReadBlocks', `${name}.plan`), 0, `${name}.plan.tempReadBlocks`);
  equalNumber(numberValue(plan, 'tempWrittenBlocks', `${name}.plan`), 0, `${name}.plan.tempWrittenBlocks`);
  equalNumber(numberValue(plan, 'workersPlanned', `${name}.plan`), 0, `${name}.plan.workersPlanned`);
  equalNumber(numberValue(plan, 'workersLaunched', `${name}.plan`), 0, `${name}.plan.workersLaunched`);
  if (plan.jit !== null) fail(`${name}.plan.jit must be null.`);

  const targetJoin = object(required(plan, 'targetJoin', `${name}.plan`), `${name}.plan.targetJoin`);
  if (stringValue(targetJoin, 'path', `${name}.plan.targetJoin`) !== EXPECTED_TARGET_PATH) {
    fail(`${name}.plan.targetJoin.path is unexpected.`);
  }
  const expectedNodeType = state === 'unanalysed' ? 'Merge Join' : 'Hash Join';
  if (stringValue(targetJoin, 'nodeType', `${name}.plan.targetJoin`) !== expectedNodeType) {
    fail(`${name}.plan.targetJoin.nodeType expected ${expectedNodeType}.`);
  }
  if (stringValue(targetJoin, 'joinType', `${name}.plan.targetJoin`) !== 'Inner') {
    fail(`${name}.plan.targetJoin.joinType expected Inner.`);
  }
  if (stringValue(targetJoin, 'condition', `${name}.plan.targetJoin`) !== '(es_1.binding_id = bp_3.binding_id)') {
    fail(`${name}.plan.targetJoin.condition is unexpected.`);
  }
  equalNumber(numberValue(targetJoin, 'planRows', `${name}.plan.targetJoin`), 1, `${name}.plan.targetJoin.planRows`);
  equalNumber(numberValue(targetJoin, 'actualRows', `${name}.plan.targetJoin`), 105, `${name}.plan.targetJoin.actualRows`);
  equalNumber(numberValue(targetJoin, 'actualLoops', `${name}.plan.targetJoin`), EXPECTED_TARGET_LOOPS, `${name}.plan.targetJoin.actualLoops`);

  const manifest = object(required(root, 'statisticsManifest', name), `${name}.statisticsManifest`);
  const relationStatistics = arrayValue(manifest, 'relationStatistics', `${name}.statisticsManifest`);
  const entityEdgeRows = relationStatistics
    .map((value, index) => object(value, `${name}.statisticsManifest.relationStatistics[${index}]`))
    .filter((row) => row.relation === 'entity_edge');
  if (entityEdgeRows.length !== 1) fail(`${name}.statisticsManifest must contain exactly one entity_edge row.`);
  const entityEdge = entityEdgeRows[0]!;
  const lastAnalyze = required(entityEdge, 'lastAnalyze', `${name}.entity_edge`);
  const lastAutoanalyze = required(entityEdge, 'lastAutoanalyze', `${name}.entity_edge`);
  if (state === 'unanalysed' && (lastAnalyze !== null || lastAutoanalyze !== null)) {
    fail(`${name}.entity_edge must have null analyze timestamps.`);
  }
  if (state === 'analysed' && (typeof lastAnalyze !== 'string' || lastAnalyze.length === 0 || lastAutoanalyze !== null)) {
    fail(`${name}.entity_edge must have manual analyze and null autoanalyze timestamps.`);
  }

  return {
    name,
    volume,
    replicate,
    statisticsState: state,
    orderIndex,
    startedAtMs,
    completedAtMs,
    medianMs,
    maxRelativeSpread,
    fingerprint,
  };
}

function verifyDirectory(directory: string): readonly Cell[] {
  const expected = expectedFileNames();
  const expectedSorted = [...expected].sort();
  const actual = readdirSync(directory).filter((name) => name.endsWith('.json')).sort();
  if (actual.length !== expectedSorted.length || actual.some((name, index) => name !== expectedSorted[index])) {
    fail(`Expected exactly the 18 F31 JSON filenames; found ${actual.join(', ')}.`);
  }
  return actual.map((name) => readCell(directory, name));
}

function verifyExecutionOrder(cells: readonly Cell[]): void {
  const ordered = [...cells].sort((left, right) => left.startedAtMs - right.startedAtMs);
  const expected = expectedFileNames();
  for (let index = 0; index < ordered.length; index += 1) {
    if (ordered[index]!.name !== expected[index]) {
      fail(`Execution order mismatch at ${index}: expected ${expected[index]}, got ${ordered[index]!.name}.`);
    }
    if (index > 0 && ordered[index - 1]!.completedAtMs > ordered[index]!.startedAtMs) {
      fail(`Execution intervals overlap between ${ordered[index - 1]!.name} and ${ordered[index]!.name}.`);
    }
  }
}

function verifyVerdict(cells: readonly Cell[]): void {
  const summaries = EXPECTED_VOLUMES.map((volume) => {
    const unanalysed = cells.filter((cell) => cell.volume === volume && cell.statisticsState === 'unanalysed');
    const analysed = cells.filter((cell) => cell.volume === volume && cell.statisticsState === 'analysed');
    if (unanalysed.length !== 3 || analysed.length !== 3) fail(`Volume ${volume} does not have three cells per state.`);
    for (const stateCells of [unanalysed, analysed]) {
      const fingerprints = new Set(stateCells.map((cell) => cell.fingerprint));
      if (fingerprints.size !== 1) fail(`Volume ${volume} has ${fingerprints.size} fingerprints within a state.`);
      const medians = stateCells.map((cell) => cell.medianMs);
      if (Math.max(...medians) / Math.min(...medians) > 1.15) fail(`Volume ${volume} replicate spread exceeds 1.15.`);
    }
    const unanalysedMedians = unanalysed.map((cell) => cell.medianMs);
    const analysedMedians = analysed.map((cell) => cell.medianMs);
    const U = median(unanalysedMedians);
    const A = median(analysedMedians);
    return {
      volume,
      U: Number(U.toFixed(3)),
      A: Number(A.toFixed(3)),
      symmetricRatio: Number((Math.max(U, A) / Math.min(U, A)).toFixed(6)),
      signedGap: Number((U - A).toFixed(3)),
      lowestU: Math.min(...unanalysedMedians),
      highestA: Math.max(...analysedMedians),
    };
  });
  const persists = summaries.every((summary) =>
    summary.symmetricRatio > 1.25
    && summary.signedGap > 0
    && summary.lowestU > summary.highestA,
  );
  if (!persists) fail(`Recomputed F31 verdict was not PERSISTS: ${JSON.stringify(summaries)}.`);
  console.log(JSON.stringify({ kind: 'f31-artifact-verification', valid: true, files: cells.length, verdict: 'PERSISTS', summaries }));
}

function main(): void {
  const directory = path.resolve(process.env.F31_PLANS_DIR ?? path.resolve(__dirname, '../../../../founder docs/F31-plans'));
  const cells = verifyDirectory(directory);
  verifyExecutionOrder(cells);
  verifyVerdict(cells);
}

main();
