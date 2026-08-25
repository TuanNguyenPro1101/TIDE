import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

type JsonObject = Record<string, any>;
type Artifact = JsonObject;
type Variant = 'main' | 'candidate';

const mode = process.env.F33_VERIFY_MODE ?? 'full';
const directory = path.resolve(process.env.F33_PLANS_DIR ?? path.resolve(__dirname, '../../../../founder docs/F33-plans'));
const snapshotPath = process.env.F33_SNAPSHOT_FILE ? path.resolve(process.env.F33_SNAPSHOT_FILE) : null;
const integrationPath = process.env.F33_INTEGRATION_FILE ? path.resolve(process.env.F33_INTEGRATION_FILE) : null;

const MAIN_SQL = '659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c';
const CANDIDATE_SQL = [
  'a5c4fdfeed320bb03f97da43ff8c1dac3c552fdc7e9b48426ebfb6a7493e8785',
  '3d41e11995fb663d995fe03cae321fd21f477e7dcc18c70fd2ddb673a9a6c848',
];
const EXPECTED_SOURCE = {
  main: 'e7d7bc8e92866c28aa251ad6fde4a8ceeb1edec1af8b88b3611dba236fdc4de2',
  candidate: '571e8200035a730fe221d940a34c66ac99962de831498a4f84c30e6ea90385ae',
} as const;
const FACT_RELATIONS = new Set(['fact_value', 'fact_value_2025', 'fact_value_2026', 'fact_value_2027', 'fact_value_2028', 'fact_value_default']);
const SCOPE_RELATIONS = new Set(['entity_edge', 'hierarchy_version', 'period', 'consolidation_input', 'submission', 'derivation_snapshot', 'indicator']);
const COMMON_CTES = new Set([
  'requests', 'request_methods', 'period_order', 'base_period', 'binding_period',
  'period_resolution', 'requested_periods', 'period_scope', 'period_ancestors',
  'unsupported_values', 'active_hierarchy', 'pinned_children', 'subtree',
  'entity_scope', 'normal_coordinates', 'coarse_coordinates', 'candidates',
  'live_components', 'component_values', 'resolved_values', 'coarse_candidates',
  'coarse_values', 'jsonb_to_recordset',
]);

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function fail(message: string): never {
  throw new Error(message);
}

function readArtifact(fileName: string): Artifact {
  const filePath = path.join(directory, fileName);
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as Artifact;
  } catch (error) {
    fail('cannot read ' + fileName + ': ' + (error instanceof Error ? error.message : String(error)));
  }
}

function expectedFiles(): readonly string[] {
  if (mode === 'preflight') return ['main-159-r1-unanalysed.json', 'candidate-159-r1-unanalysed.json'];
  const result: string[] = [];
  for (const shape of ['demo'] as const) {
    for (const volume of [159, 359, 1159] as const) {
      for (const variant of ['main', 'candidate'] as const) {
        for (const replicate of [1, 2, 3] as const) {
          for (const state of ['unanalysed', 'analysed'] as const) {
            result.push(shape + '-' + variant + '-' + volume + '-r' + replicate + '-' + state + '.json');
          }
        }
      }
    }
  }
  if (mode === 'full-with-pilot') {
    for (const variant of ['main', 'candidate'] as const) {
      for (const replicate of [1, 2, 3] as const) {
        for (const state of ['unanalysed', 'analysed'] as const) {
          result.push('pilot-' + variant + '-r' + replicate + '-' + state + '.json');
        }
      }
    }
  }
  return result;
}

function assertFileSet(files: readonly string[], expected: readonly string[]): void {
  const actual = files.filter((file) => file.endsWith('.json')).sort();
  const wanted = [...expected].sort();
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
    fail('filename set mismatch: expected ' + wanted.length + ', got ' + actual.length + '; missing='
      + JSON.stringify(wanted.filter((file) => !actual.includes(file))) + '; unexpected='
      + JSON.stringify(actual.filter((file) => !wanted.includes(file))));
  }
}

function allNodes(root: JsonObject): readonly JsonObject[] {
  const nodes: JsonObject[] = [];
  const visit = (node: JsonObject): void => {
    nodes.push(node);
    for (const child of node.Plans ?? []) visit(child);
  };
  visit(root);
  return nodes;
}

function rawPlanMetrics(plan: JsonObject): JsonObject {
  const nodes = allNodes(plan.Plan);
  return {
    sharedBlocks: Number(plan.Plan['Shared Hit Blocks'] ?? 0) + Number(plan.Plan['Shared Read Blocks'] ?? 0),
    tempReadBlocks: Number(plan.Plan['Temp Read Blocks'] ?? 0),
    tempWrittenBlocks: Number(plan.Plan['Temp Written Blocks'] ?? 0),
    workersPlanned: nodes.reduce((sum, node) => sum + Number(node['Workers Planned'] ?? 0), 0),
    workersLaunched: nodes.reduce((sum, node) => sum + Number(node['Workers Launched'] ?? 0), 0),
    jit: plan.JIT ?? null,
    rowsReturned: Number(plan.Plan['Actual Rows'] ?? 0),
    relationNames: [...new Set(nodes
      .map((node) => node['Relation Name'])
      .filter((value): value is string => typeof value === 'string'))].sort(),
  };
}

function structuralFields(node: JsonObject): JsonObject {
  const fields: JsonObject = {};
  for (const field of [
    'Node Type', 'Join Type', 'Relation Name', 'Index Name', 'CTE Name',
    'Subplan Name', 'Parent Relationship', 'Join Filter', 'Hash Cond',
    'Merge Cond', 'Index Cond', 'Filter', 'Recheck Cond', 'Sort Key',
  ]) {
    if (node[field] !== undefined) fields[field] = typeof node[field] === 'string'
      ? String(node[field]).replace(/'[0-9a-f]{8}-[0-9a-f-]{27}'::uuid/g, '<uuid>::uuid').replace(/'\d{4}-\d{2}-\d{2}[^']*'/g, '<date>')
      : node[field];
  }
  return fields;
}

function fingerprint(plan: JsonObject): string {
  const shape = (node: JsonObject): unknown => ({
    fields: structuralFields(node),
    children: (node.Plans ?? []).map((child: JsonObject) => shape(child)),
  });
  return sha256(JSON.stringify(shape(plan.Plan)));
}

function sqlReferences(text: string): readonly string[] {
  const refs = new Set<string>();
  const pattern = /\b(?:FROM|JOIN|UPDATE|INTO|TABLE)\s+([a-z_][a-z0-9_]*)/gi;
  for (const match of text.matchAll(pattern)) refs.add(match[1]!.toLowerCase());
  return [...refs].sort();
}

function assertStatementSeparation(artifact: Artifact): void {
  const statements = artifact.statements;
  if (!Array.isArray(statements)) fail('statements missing');
  const expectedCount = artifact.capture.variant === 'candidate' ? 2 : 1;
  if (statements.length !== expectedCount) fail('statement count mismatch: expected ' + expectedCount + ', got ' + statements.length);
  for (const statement of statements) {
    if (sha256(String(statement.sql)) !== statement.sqlSha256) fail('compiled SQL hash mismatch in retained statement');
    const planMetrics = rawPlanMetrics(statement.rawPlan);
    const planRelations = new Set<string>(planMetrics.relationNames as string[]);
    const refs = sqlReferences(String(statement.sql));
    if (artifact.capture.variant === 'candidate' && statement === statements[0]) {
      if (/\bfact_value(?:_[a-z0-9_]+)?\b|\bfact_current\b|\bfact_cell\b/i.test(statement.sql)) {
        fail('statement 1 references a fact-bearing relation');
      }
      for (const relation of planRelations) {
        if (FACT_RELATIONS.has(relation)) fail('statement 1 plan references fact relation ' + relation);
        if (!SCOPE_RELATIONS.has(relation) && relation !== 'entity' && relation !== 'period' && relation !== 'indicator') {
          fail('statement 1 unknown plan relation ' + relation);
        }
      }
      for (const ref of refs) {
        if (!COMMON_CTES.has(ref) && !SCOPE_RELATIONS.has(ref) && !['entity', 'period', 'indicator'].includes(ref)) {
          fail('statement 1 unknown SQL relation ' + ref);
        }
      }
    }
    if (artifact.capture.variant === 'candidate' && statement === statements[1]) {
      if (!/\bfact_value(?:_[a-z0-9_]+)?\b/i.test(statement.sql)) fail('statement 2 does not reference fact_value');
      if (/(?:\bentity_edge\b|\bhierarchy_version\b|\bperiod\b|\bconsolidation_input\b|\bsubmission\b|\bderivation_snapshot\b|\bindicator\b|\bWITH\s+RECURSIVE)/i.test(statement.sql)) {
        fail('statement 2 references a prohibited scope relation');
      }
      for (const relation of planRelations) {
        if (!FACT_RELATIONS.has(relation)) fail('statement 2 unknown plan relation ' + relation);
      }
      for (const ref of refs) {
        if (!COMMON_CTES.has(ref) && !FACT_RELATIONS.has(ref)) fail('statement 2 unknown SQL relation ' + ref);
      }
    }
    if (planMetrics.tempReadBlocks !== 0 || planMetrics.tempWrittenBlocks !== 0) fail('temporary blocks are non-zero');
    if (planMetrics.workersPlanned !== 0 || planMetrics.workersLaunched !== 0) fail('workers are non-zero');
    if (planMetrics.jit !== null) fail('JIT is present');
  }
}

function rowKindCounts(statement: JsonObject): JsonObject {
  const counts: JsonObject = {};
  for (const row of statement.rawRows ?? []) {
    const kind = String(row.row_kind ?? row.result_kind ?? 'UNKNOWN');
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}

function validateArtifact(fileName: string): JsonObject {
  const artifact = readArtifact(fileName);
  const variant = artifact.capture?.variant as Variant;
  if (variant !== 'main' && variant !== 'candidate') fail(fileName + ': invalid variant');
  if (artifact.sourceSha256 !== EXPECTED_SOURCE[variant]) fail(fileName + ': source hash mismatch');
  const stats = artifact.statisticsManifest?.relationStatistics?.find((row: JsonObject) => row.relation === 'entity_edge');
  if (!stats) fail(fileName + ': entity_edge statistics missing');
  const state = artifact.capture.statisticsState;
  if (state === 'unanalysed' && (stats.lastAnalyze !== null || stats.lastAutoanalyze !== null)) fail(fileName + ': unanalysed entity_edge is analysed');
  if (state === 'analysed' && (stats.lastAnalyze === null || stats.lastAutoanalyze !== null)) fail(fileName + ': analysed entity_edge state is invalid');
  assertStatementSeparation(artifact);
  const statements = artifact.statements as readonly JsonObject[];
  const hashes = statements.map((statement) => String(statement.sqlSha256));
  if (variant === 'main' && hashes[0] !== MAIN_SQL) fail(fileName + ': main compiled SQL hash mismatch');
  if (variant === 'candidate' && JSON.stringify(hashes) !== JSON.stringify(CANDIDATE_SQL)) fail(fileName + ': candidate compiled SQL hashes mismatch');
  const resultWitness = artifact.workload;
  const expectedEntities = artifact.capture.shape === 'pilot' ? 19 : 4;
  const expectedFacts = artifact.capture.shape === 'pilot' ? 174 : Number(artifact.capture.volume);
  if (Number(resultWitness.entities) !== expectedEntities || Number(resultWitness.periods) !== 66
    || Number(resultWitness.facts) !== expectedFacts || Number(resultWitness.bindings) !== 101
    || Number(resultWitness.resolvedFacts) !== 11 || Number(resultWitness.resolvedPeriods) !== 101) {
    fail(fileName + ': workload witness mismatch');
  }
  const firstCounts = rowKindCounts(statements[0]!);
  if (variant === 'main') {
    if (firstCounts.FACT !== 11 || firstCounts.PERIOD !== 101) fail(fileName + ': main raw result witness mismatch');
  } else {
    if (firstCounts.NORMAL_COORDINATE === undefined || firstCounts.COARSE_COORDINATE === undefined || firstCounts.PERIOD !== 101) {
      fail(fileName + ': candidate statement 1 raw stage witness missing');
    }
    if (artifact.capture.shape === 'demo' && (firstCounts.NORMAL_COORDINATE !== 725 || firstCounts.COARSE_COORDINATE !== 202)) {
      fail(fileName + ': candidate coordinate row witness mismatch: ' + JSON.stringify(firstCounts));
    }
    const secondCounts = rowKindCounts(statements[1]!);
    if (secondCounts.RESOLVED !== 11) fail(fileName + ': candidate fact result witness mismatch: ' + JSON.stringify(secondCounts));
  }
  if (artifact.capture.shape === 'pilot') {
    const diagnostics = artifact.diagnostics;
    if (typeof diagnostics?.detailMs !== 'number' || typeof diagnostics?.submitMs !== 'number'
      || diagnostics.submitState !== 'SUBMITTED' || diagnostics.eventToState !== 'SUBMITTED') {
      fail(fileName + ': direct handler diagnostic witness mismatch');
    }
  }
  return artifact;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

function rootBlocks(artifact: Artifact): number {
  return (artifact.statements as readonly JsonObject[]).reduce((sum, statement) => sum + Number(rawPlanMetrics(statement.rawPlan).sharedBlocks), 0);
}

function artifactMedian(artifact: Artifact): number {
  const values = artifact.timing.observationsMs as readonly number[];
  return median(values);
}

function validateSnapshot(): void {
  if (!snapshotPath) fail('F33_SNAPSHOT_FILE is required');
  const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8')) as JsonObject;
  if (snapshot.readCommitted.observedValue !== snapshot.readCommitted.insertedValue) fail('snapshot READ COMMITTED witness did not observe inserted value');
  if (snapshot.readCommitted.controlValue !== snapshot.readCommitted.insertedValue) fail('snapshot READ COMMITTED control did not observe inserted value');
  if (snapshot.repeatableRead.observedValue !== snapshot.repeatableRead.baselineValue) fail('snapshot REPEATABLE READ observed inserted value');
  if (snapshot.repeatableRead.controlValue !== snapshot.repeatableRead.insertedValue) fail('snapshot REPEATABLE READ control did not observe inserted value');
  if (snapshot.repeatableRead.postTransactionValue !== snapshot.repeatableRead.insertedValue) fail('snapshot post-transaction resolver did not observe inserted value');
  if (snapshot.readCommitted.resolverStatementCount !== 2 || snapshot.repeatableRead.resolverStatementCount !== 2) fail('snapshot candidate statement count mismatch');
}

function validatePreflight(): void {
  validateSnapshot();
  const files = readdirSync(directory);
  assertFileSet(files, expectedFiles());
  const main = validateArtifact('main-159-r1-unanalysed.json');
  const candidate = validateArtifact('candidate-159-r1-unanalysed.json');
  if (artifactMedian(candidate) / artifactMedian(main) > 1.25) fail('preflight wall ratio exceeded 1.25');
  if (rootBlocks(candidate) / rootBlocks(main) > 1.25) fail('preflight buffer ratio exceeded 1.25');
  console.log(JSON.stringify({
    kind: 'f33-preflight-verification',
    valid: true,
    wallRatio: Number((artifactMedian(candidate) / artifactMedian(main)).toFixed(6)),
    bufferRatio: Number((rootBlocks(candidate) / rootBlocks(main)).toFixed(6)),
    snapshotSafeUnder: 'repeatable read',
  }));
}

function validateFull(): void {
  validateSnapshot();
  const files = readdirSync(directory);
  assertFileSet(files, expectedFiles());
  const artifacts = expectedFiles().map(validateArtifact);
  const groups = new Map<string, Artifact[]>();
  const invalidCells: string[] = [];
  const hardGateBreaches: string[] = [];
  const candidateFirstExecutionBreaches: string[] = [];
  for (const artifact of artifacts) {
    const key = artifact.capture.shape + ':' + artifact.capture.volume + ':' + artifact.capture.variant + ':' + artifact.capture.statisticsState;
    const list = groups.get(key) ?? [];
    list.push(artifact);
    groups.set(key, list);
    if (Number(artifact.timing.maxRelativeSpread) > 0.20) invalidCells.push(key + ': observation spread=' + artifact.timing.maxRelativeSpread + ' > 0.20');
    if (artifact.capture.variant === 'candidate' && Number(artifact.timing.firstExecutionMs) >= 10000) {
      candidateFirstExecutionBreaches.push(key + ': first=' + artifact.timing.firstExecutionMs + ' ms >= 10000 ms');
    }
  }
  for (const [key, group] of groups) {
    if (group.length !== 3) {
      invalidCells.push(key + ': expected three replicates, got ' + group.length);
      continue;
    }
    const fingerprints = new Set(group.map((artifact) => fingerprint(artifact.statements[0].rawPlan)));
    if (fingerprints.size !== 1) invalidCells.push(key + ': plan fingerprint changed across replicates');
    const medians = group.map(artifactMedian);
    if (Math.max(...medians) / Math.min(...medians) > 1.15) invalidCells.push(key + ': replicate wall spread exceeded 1.15');
  }
  const comparePair = (shape: 'demo' | 'pilot', volume: number, state: 'unanalysed' | 'analysed'): void => {
    const main = artifacts.find((a) => a.capture.shape === shape && a.capture.variant === 'main'
      && a.capture.volume === volume && a.capture.statisticsState === state)!;
    const candidate = artifacts.find((a) => a.capture.shape === shape && a.capture.variant === 'candidate'
      && a.capture.volume === volume && a.capture.statisticsState === state)!;
    const wall = artifactMedian(candidate) / artifactMedian(main);
    const buffers = rootBlocks(candidate) / rootBlocks(main);
    if (wall > 1.25) hardGateBreaches.push(shape + ' wall gate=' + wall + ' > 1.25 at ' + volume + '/' + state);
    if (buffers > 1.25) hardGateBreaches.push(shape + ' buffer gate=' + buffers + ' > 1.25 at ' + volume + '/' + state);
  };
  const compareStatistics = (shape: 'demo' | 'pilot', volume: number): void => {
    const candidates = artifacts.filter((a) => a.capture.shape === shape && a.capture.variant === 'candidate' && a.capture.volume === volume);
    const u = median(candidates.filter((a) => a.capture.statisticsState === 'unanalysed').map(artifactMedian));
    const a = median(candidates.filter((a) => a.capture.statisticsState === 'analysed').map(artifactMedian));
    if (Math.max(u, a) / Math.min(u, a) > 1.25) hardGateBreaches.push(shape + ' candidate statistics ratio=' + (Math.max(u, a) / Math.min(u, a)) + ' > 1.25 at ' + volume);
  };
  for (const volume of [159, 359, 1159] as const) {
    for (const state of ['unanalysed', 'analysed'] as const) comparePair('demo', volume, state);
    compareStatistics('demo', volume);
  }
  if (mode === 'full-with-pilot') {
    for (const state of ['unanalysed', 'analysed'] as const) comparePair('pilot', 159, state);
    compareStatistics('pilot', 159);
  }
  if (integrationPath) {
    const integration = JSON.parse(readFileSync(integrationPath, 'utf8')) as JsonObject;
    if (integration.allMainRunsPassed !== true || integration.allCandidateRunsPassed !== true) {
      hardGateBreaches.push('integration run did not pass all six exact commands');
    }
    if (integration.candidateMedian / integration.mainMedian > 1.25) hardGateBreaches.push('integration wall ratio=' + (integration.candidateMedian / integration.mainMedian) + ' > 1.25');
  }
  if (candidateFirstExecutionBreaches.length >= 2) hardGateBreaches.push(...candidateFirstExecutionBreaches);
  const performanceVerdict = hardGateBreaches.length > 0
    ? 'NO'
    : invalidCells.length > 0 || candidateFirstExecutionBreaches.length === 1
      ? 'INCONCLUSIVE'
      : 'YES';
  console.log(JSON.stringify({
    kind: 'f33-artifact-verification',
    valid: invalidCells.length === 0 && candidateFirstExecutionBreaches.length === 0,
    files: artifacts.length,
    snapshotSafeUnder: 'repeatable read',
    performanceVerdict,
    invalidCells,
    candidateFirstExecutionBreaches,
    hardGateBreaches,
  }));
  if (invalidCells.length > 0 || candidateFirstExecutionBreaches.length > 0) process.exitCode = 2;
}

if (mode === 'preflight') validatePreflight();
else validateFull();
