import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { CompiledQuery } from 'kysely';
import { SEED_IDS } from '@tide/db';

import {
  allPlanNodes,
  canonicalJson,
  canonicalise,
  captureCompiledResolution,
  sha256,
  structuralFieldsV2,
  structuralFingerprintV2,
  type ExplainNode,
  type ExplainPlan,
} from './resolve-bindings.measurement-support';
import {
  applicationFor,
  assertC1DetailWorkload,
  createF37Fixture,
  F37_CASH_SHEET,
  F37_STATS_STATES,
  type F37Fixture,
  type F37IssuedSubmission,
  type F37StatisticsState,
} from './f37-support';

const RESULTS_DIRECTORY = path.resolve(__dirname, '../../../../founder docs/F38-results');
const MARCH_PERIOD_ID = SEED_IDS.months[2]!;
const WATERMARK = '2026-12-31T23:59:59.000Z';
const EXPECTED_CASHFLOW_BINDING_COUNT = 101;
const EXPECTED_ENTITY_COUNT = 18;
const EXPECTED_DIRECT_EDGE_COUNT = 17;
const EXPECTED_PERIOD_COUNT = 66;
const EXPECTED_FACT_COUNT = 577;
const EXPECTED_ANALYSED_FINGERPRINT = '3fe37a609921e8d5b2a263229f24ebf2c52e287846826df41f9b16f8dcb7bd8b';
const EXPECTED_UNANALYSED_FINGERPRINT = '9567ab6e7a20ab3828bdbf693fe4b8f764d27ae32c1c79a8579b5e3e6acff078';
const EXPECTED_COMPILED_SQL_SHA256 = '659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c';
const RECORDED_WARMUPS = 2;
const RECORDED_OBSERVATIONS = 20;

type F38TimingSource = 'DETAIL' | 'EXPLAIN_ANALYZE';

type F38NodeMetric = {
  readonly path: string;
  readonly nodeType: string | null;
  readonly joinType: string | null;
  readonly relation: string | null;
  readonly planRows: number | null;
  readonly actualRows: number | null;
  readonly loops: number | null;
  readonly error: number | null;
};

type F38Timing = {
  readonly timingSource: F38TimingSource;
  readonly warmupsMs: readonly number[];
  readonly observationsMs: readonly number[];
  readonly count: number;
  readonly medianMs: number;
  readonly p95Ms: number;
  readonly maxMs: number;
  readonly medianRank: number;
  readonly p95Rank: number;
};

type F38InputManifest = {
  readonly entityId: string;
  readonly periodId: string;
  readonly scenarioId: string;
  readonly watermark: string;
  readonly cashflowBindingCount: number;
  readonly fixture: {
    readonly entityCount: number;
    readonly directEdgeCount: number;
    readonly periodCount: number;
    readonly factCount: number;
    readonly entityIdentitySha256: string;
    readonly edgeIdentitySha256: string;
    readonly periodIdentitySha256: string;
  };
};

type F38Artifact = {
  readonly schemaVersion: 1;
  readonly diagnostic: 'F38';
  readonly statisticsState: F37StatisticsState;
  readonly inputManifest: F38InputManifest;
  readonly fixtureManifest: F37Fixture['fixtureManifest'];
  readonly raw: {
    readonly compiledSql: string;
    readonly canonicalParameters: readonly unknown[];
    readonly explain: ExplainPlan;
  };
  readonly compiledSqlSha256: string;
  readonly canonicalParametersSha256: string;
  readonly planFingerprintV2: string;
  readonly nodeTable: readonly F38NodeMetric[];
  readonly globalMaxError: number | null;
  readonly divergencePath: string | null;
  readonly verdictPaths: readonly string[];
  readonly timing: F38Timing;
};

type F38VerifiedArtifact = {
  readonly artifact: F38Artifact;
  readonly derivedNodeTable: readonly F38NodeMetric[];
  readonly globalMaxError: number | null;
};

function roundMs(value: number): number {
  return Number(value.toFixed(3));
}

function numeric(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function rowError(planRows: number | null, actualRows: number | null, loops: number | null): number | null {
  if (loops === 0 || planRows === null || actualRows === null) return null;
  return Math.max(planRows, actualRows) / Math.max(1, Math.min(planRows, actualRows));
}

function nodeMetrics(root: ExplainNode): readonly F38NodeMetric[] {
  return allPlanNodes(root).map(({ node, path: nodePath }) => {
    const planRows = numeric(node['Plan Rows']);
    const actualRows = numeric(node['Actual Rows']);
    const loops = numeric(node['Actual Loops']);
    return {
      path: nodePath,
      nodeType: typeof node['Node Type'] === 'string' ? node['Node Type'] : null,
      joinType: typeof node['Join Type'] === 'string' ? node['Join Type'] : null,
      relation: typeof node['Relation Name'] === 'string' ? node['Relation Name'] : null,
      planRows,
      actualRows,
      loops,
      error: rowError(planRows, actualRows, loops),
    };
  });
}

function firstDivergence(left: ExplainNode, right: ExplainNode): string | null {
  const visit = (leftNode: ExplainNode, rightNode: ExplainNode, nodePath: string): string | null => {
    if (canonicalJson(structuralFieldsV2(leftNode)) !== canonicalJson(structuralFieldsV2(rightNode))) return nodePath;
    const leftChildren = leftNode.Plans ?? [];
    const rightChildren = rightNode.Plans ?? [];
    if (leftChildren.length !== rightChildren.length) return nodePath;
    for (const [index, child] of leftChildren.entries()) {
      const difference = visit(child, rightChildren[index]!, `${nodePath}.Plans[${index}]`);
      if (difference !== null) return difference;
    }
    return null;
  };
  return visit(left, right, 'Plan');
}

function verdictPaths(root: ExplainNode, divergencePath: string): readonly string[] {
  return allPlanNodes(root)
    .map(({ path: nodePath }) => nodePath)
    .filter((nodePath) => nodePath === divergencePath || nodePath.startsWith(`${divergencePath}.Plans[`));
}

function nearestRank(values: readonly number[], percentile: number): number {
  if (values.length === 0) throw new Error('F38 cannot calculate a percentile over zero observations.');
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(percentile * sorted.length) - 1)]!;
}

function timingSummary(warmupsMs: readonly number[], observationsMs: readonly number[]): F38Timing {
  if (warmupsMs.length !== RECORDED_WARMUPS || observationsMs.length !== RECORDED_OBSERVATIONS) {
    throw new Error(`F38 timing protocol expected ${RECORDED_WARMUPS} warmups and ${RECORDED_OBSERVATIONS} observations.`);
  }
  return {
    timingSource: 'DETAIL',
    warmupsMs,
    observationsMs,
    count: observationsMs.length,
    medianMs: nearestRank(observationsMs, 0.5),
    p95Ms: nearestRank(observationsMs, 0.95),
    maxMs: Math.max(...observationsMs),
    medianRank: Math.ceil(0.5 * observationsMs.length),
    p95Rank: Math.ceil(0.95 * observationsMs.length),
  };
}

function statisticsSuffix(state: F37StatisticsState): string {
  return state === 'five-tables-analysed-edge-unanalysed' ? 'edge-unanalysed' : 'edge-analysed';
}

function inputManifest(fixture: F37Fixture): F38InputManifest {
  const manifest = fixture.fixtureManifest;
  return {
    entityId: SEED_IDS.parent,
    periodId: MARCH_PERIOD_ID,
    scenarioId: SEED_IDS.scenarioPlan,
    watermark: WATERMARK,
    cashflowBindingCount: fixture.cashflowBindings.length,
    fixture: {
      entityCount: manifest.entityCount,
      directEdgeCount: manifest.directEdgeCount,
      periodCount: manifest.periodCount,
      factCount: fixture.statisticsManifest.factCounts.total,
      entityIdentitySha256: manifest.entityIdentitySha256,
      edgeIdentitySha256: manifest.edgeIdentitySha256,
      periodIdentitySha256: manifest.periodIdentitySha256,
    },
  };
}

function assertInputManifest(artifact: F38Artifact, expectedState: F37StatisticsState): void {
  const input = artifact.inputManifest;
  if (artifact.schemaVersion !== 1 || artifact.diagnostic !== 'F38') throw new Error('F38 artifact identity is invalid.');
  if (artifact.statisticsState !== expectedState) throw new Error(`F38 artifact statistics state mismatch: ${artifact.statisticsState}/${expectedState}.`);
  if (input.entityId !== SEED_IDS.parent || input.periodId !== MARCH_PERIOD_ID || input.scenarioId !== SEED_IDS.scenarioPlan || input.watermark !== WATERMARK) throw new Error('F38 C1 input manifest does not identify parent March scenario and watermark.');
  if (input.cashflowBindingCount !== EXPECTED_CASHFLOW_BINDING_COUNT) throw new Error(`F38 C1 cashflow binding manifest is ${input.cashflowBindingCount}, expected ${EXPECTED_CASHFLOW_BINDING_COUNT}.`);
  if (input.fixture.entityCount !== EXPECTED_ENTITY_COUNT || input.fixture.directEdgeCount !== EXPECTED_DIRECT_EDGE_COUNT || input.fixture.periodCount !== EXPECTED_PERIOD_COUNT || input.fixture.factCount !== EXPECTED_FACT_COUNT) throw new Error('F38 C1 fixture shape manifest is invalid.');
  if (!input.fixture.entityIdentitySha256 || !input.fixture.edgeIdentitySha256 || !input.fixture.periodIdentitySha256) throw new Error('F38 C1 fixture identity hashes are missing.');
  if (input.fixture.entityCount !== artifact.fixtureManifest.entityCount
    || input.fixture.directEdgeCount !== artifact.fixtureManifest.directEdgeCount
    || input.fixture.periodCount !== artifact.fixtureManifest.periodCount) throw new Error('F38 C1 input and fixture manifests disagree.');
  if (input.fixture.entityIdentitySha256 !== artifact.fixtureManifest.entityIdentitySha256
    || input.fixture.edgeIdentitySha256 !== artifact.fixtureManifest.edgeIdentitySha256
    || input.fixture.periodIdentitySha256 !== artifact.fixtureManifest.periodIdentitySha256
    || input.cashflowBindingCount !== artifact.fixtureManifest.bindingCounts.cashflow) throw new Error('F38 C1 fixture identity hashes are not bound to the input manifest.');
}

function assertTiming(artifact: F38Artifact): void {
  if (artifact.timing.timingSource !== 'DETAIL') throw new Error(`F38 timing source must be DETAIL, got ${artifact.timing.timingSource}.`);
  if (artifact.timing.warmupsMs.length !== RECORDED_WARMUPS || artifact.timing.observationsMs.length !== RECORDED_OBSERVATIONS || artifact.timing.count !== RECORDED_OBSERVATIONS) throw new Error('F38 detail timing protocol witness is invalid.');
  if (artifact.timing.medianRank !== 10 || artifact.timing.p95Rank !== 19) throw new Error('F38 nearest-rank timing witness is invalid.');
  if (artifact.timing.observationsMs.some((value) => !Number.isFinite(value) || value < 0)) throw new Error('F38 detail timing contains an invalid observation.');
  if (artifact.timing.medianMs !== nearestRank(artifact.timing.observationsMs, 0.5) || artifact.timing.p95Ms !== nearestRank(artifact.timing.observationsMs, 0.95) || artifact.timing.maxMs !== Math.max(...artifact.timing.observationsMs)) throw new Error('F38 detail timing summary is not derived from its observations.');
}

function assertRawArtifact(artifact: F38Artifact, expectedState: F37StatisticsState): F38VerifiedArtifact {
  assertInputManifest(artifact, expectedState);
  assertTiming(artifact);
  const compiledSqlSha256 = sha256(artifact.raw.compiledSql);
  const canonicalParametersSha256 = sha256(JSON.stringify(canonicalise(artifact.raw.canonicalParameters)));
  if (compiledSqlSha256 !== artifact.compiledSqlSha256 || canonicalParametersSha256 !== artifact.canonicalParametersSha256) throw new Error('F38 C1 compiled SQL or canonical parameter hash is not bound to the raw artifact.');
  if (compiledSqlSha256 !== EXPECTED_COMPILED_SQL_SHA256) throw new Error(`F38 compiled SQL hash changed: ${compiledSqlSha256}.`);
  const fingerprint = structuralFingerprintV2(artifact.raw.explain.Plan);
  const expectedFingerprint = expectedState === 'five-tables-analysed-edge-unanalysed' ? EXPECTED_UNANALYSED_FINGERPRINT : EXPECTED_ANALYSED_FINGERPRINT;
  if (fingerprint !== artifact.planFingerprintV2 || fingerprint !== expectedFingerprint) throw new Error(`F38 plan fingerprint mismatch: ${fingerprint}/${artifact.planFingerprintV2}/${expectedFingerprint}.`);
  const derivedNodeTable = nodeMetrics(artifact.raw.explain.Plan);
  if (canonicalJson(derivedNodeTable) !== canonicalJson(artifact.nodeTable)) throw new Error('F38 node table is not derived from the same raw EXPLAIN ANALYZE artifact.');
  const derivedGlobal = derivedNodeTable.reduce<number | null>((maximum, node) => node.error === null ? maximum : maximum === null ? node.error : Math.max(maximum, node.error), null);
  if (artifact.globalMaxError !== derivedGlobal) throw new Error('F38 global maximum error is not derived from the raw node table.');
  if (artifact.raw.explain['Execution Time'] === undefined || artifact.raw.explain['Planning Time'] === undefined) throw new Error('F38 raw artifact is not an EXPLAIN ANALYZE witness.');
  return { artifact, derivedNodeTable, globalMaxError: derivedGlobal };
}

function assertMagnitude(unanalysed: F38Artifact, analysed: F38Artifact): void {
  if (unanalysed.timing.timingSource !== 'DETAIL' || analysed.timing.timingSource !== 'DETAIL') throw new Error('F38 magnitude control requires DETAIL timing on both artifacts.');
  if (analysed.timing.p95Ms < unanalysed.timing.p95Ms * 20) throw new Error(`F38 magnitude reproduction failed: analysed p95 ${analysed.timing.p95Ms}ms is below 20x unanalysed p95 ${unanalysed.timing.p95Ms}ms.`);
}

function assertFingerprintsDiffer(unanalysed: F38Artifact, analysed: F38Artifact): void {
  if (unanalysed.planFingerprintV2 === analysed.planFingerprintV2) throw new Error('F38 C1 fingerprints did not differ.');
  if (unanalysed.compiledSqlSha256 !== analysed.compiledSqlSha256) throw new Error('F38 C1 compiled SQL hashes differ between statistics states.');
}

async function explainAnalyze(fixture: F37Fixture): Promise<{ readonly compiledSql: string; readonly canonicalParameters: readonly unknown[]; readonly explain: ExplainPlan }> {
  const compiled = await captureCompiledResolution(fixture.ownerDatabase, {
    tenantId: SEED_IDS.tenant,
    entityId: SEED_IDS.parent,
    periodId: MARCH_PERIOD_ID,
    bindings: fixture.cashflowBindings,
    scenarioId: SEED_IDS.scenarioPlan,
    watermark: new Date(WATERMARK),
  });
  const query = await fixture.ownerDatabase.executeQuery<{ readonly 'QUERY PLAN': unknown }>(CompiledQuery.raw(
    `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON) ${compiled.sql}`,
    [...compiled.parameters],
  ));
  const value = query.rows[0]?.['QUERY PLAN'];
  const parsed = typeof value === 'string' ? JSON.parse(value) as unknown : value;
  if (!Array.isArray(parsed) || parsed.length === 0 || typeof parsed[0] !== 'object' || parsed[0] === null) throw new Error('F38 EXPLAIN ANALYZE did not return a JSON plan.');
  return { compiledSql: compiled.sql, canonicalParameters: canonicalise(compiled.parameters) as readonly unknown[], explain: parsed[0] as ExplainPlan };
}

async function detailTiming(fixture: F37Fixture, submission: F37IssuedSubmission): Promise<F38Timing> {
  const application = applicationFor(fixture, SEED_IDS.parent, 'PARENT_APPROVER');
  const warmupsMs: number[] = [];
  for (let index = 0; index < RECORDED_WARMUPS; index += 1) {
    const started = performance.now();
    await application.detail(submission.submissionId);
    warmupsMs.push(roundMs(performance.now() - started));
  }
  const observationsMs: number[] = [];
  for (let index = 0; index < RECORDED_OBSERVATIONS; index += 1) {
    const started = performance.now();
    await application.detail(submission.submissionId);
    observationsMs.push(roundMs(performance.now() - started));
  }
  return timingSummary(warmupsMs, observationsMs);
}

async function runState(state: F37StatisticsState): Promise<F38Artifact> {
  const fixture = await createF37Fixture('c1-detail', state);
  try {
    const cash = fixture.cashflowSubmissions.find((submission) => submission.entityId === SEED_IDS.parent && submission.periodId === MARCH_PERIOD_ID && submission.kind === 'UNIT');
    const debt = fixture.debtSubmissions.find((submission) => submission.entityId === SEED_IDS.unitA && submission.periodId === MARCH_PERIOD_ID && submission.kind === 'UNIT');
    if (!cash || !debt) throw new Error('F38 C1 detail submissions are missing.');
    await assertC1DetailWorkload(fixture, cash, debt);
    const raw = await explainAnalyze(fixture);
    const timing = await detailTiming(fixture, cash);
    const nodeTable = nodeMetrics(raw.explain.Plan);
    const artifact: F38Artifact = {
      schemaVersion: 1,
      diagnostic: 'F38',
      statisticsState: state,
      inputManifest: inputManifest(fixture),
      fixtureManifest: fixture.fixtureManifest,
      raw,
      compiledSqlSha256: sha256(raw.compiledSql),
      canonicalParametersSha256: sha256(JSON.stringify(canonicalise(raw.canonicalParameters))),
      planFingerprintV2: structuralFingerprintV2(raw.explain.Plan),
      nodeTable,
      globalMaxError: nodeTable.reduce<number | null>((maximum, node) => node.error === null ? maximum : maximum === null ? node.error : Math.max(maximum, node.error), null),
      divergencePath: null,
      verdictPaths: [],
      timing,
    };
    return artifact;
  } finally {
    await fixture.close();
  }
}

async function updateDivergence(unanalysed: F38Artifact, analysed: F38Artifact): Promise<{ readonly unanalysed: F38Artifact; readonly analysed: F38Artifact; readonly divergencePath: string }> {
  const divergencePath = firstDivergence(unanalysed.raw.explain.Plan, analysed.raw.explain.Plan);
  if (!divergencePath) throw new Error('F38 C1 did not find a structural divergence.');
  const leftPaths = new Set(verdictPaths(unanalysed.raw.explain.Plan, divergencePath));
  const rightPaths = new Set(verdictPaths(analysed.raw.explain.Plan, divergencePath));
  const paths = [...new Set([...leftPaths, ...rightPaths])].sort();
  return {
    divergencePath,
    unanalysed: { ...unanalysed, divergencePath, verdictPaths: paths },
    analysed: { ...analysed, divergencePath, verdictPaths: paths },
  };
}

function loadArtifact(value: string): F38Artifact {
  return JSON.parse(value) as F38Artifact;
}

async function readResult(state: F37StatisticsState): Promise<F38Artifact> {
  const filename = `c1-${statisticsSuffix(state)}.json`;
  return loadArtifact(await readFile(path.join(RESULTS_DIRECTORY, filename), 'utf8'));
}

async function runControl(control: string, restore: boolean): Promise<void> {
  const unanalysed = await readResult('five-tables-analysed-edge-unanalysed');
  const analysed = await readResult('five-tables-plus-edge-analysed');
  if (control === 'artifact') {
    const candidate: F38Artifact = {
      ...unanalysed,
      nodeTable: unanalysed.nodeTable.map((node, index) => index === 0 ? { ...node, planRows: (node.planRows ?? 0) + 1 } : node),
    };
    if (restore) {
      assertRawArtifact(unanalysed, unanalysed.statisticsState);
      assertRawArtifact(analysed, analysed.statisticsState);
      assertFingerprintsDiffer(unanalysed, analysed);
      console.log('[f38-control] C1 raw-artifact binding restored.');
      return;
    }
    try { assertRawArtifact(candidate, candidate.statisticsState); } catch (error) { throw new Error(`F38_ARTIFACT_CONTROL ${error instanceof Error ? error.message : String(error)}`); }
    throw new Error('F38_ARTIFACT_CONTROL forged node table was accepted.');
  }
  if (control === 'timing') {
    const candidate: F38Artifact = { ...unanalysed, timing: { ...unanalysed.timing, timingSource: 'EXPLAIN_ANALYZE' } };
    if (restore) {
      assertRawArtifact(unanalysed, unanalysed.statisticsState);
      console.log('[f38-control] C2 DETAIL timing source restored.');
      return;
    }
    try { assertRawArtifact(candidate, candidate.statisticsState); } catch (error) { throw new Error(`F38_TIMING_CONTROL ${error instanceof Error ? error.message : String(error)}`); }
    throw new Error('F38_TIMING_CONTROL EXPLAIN_ANALYZE timing was accepted.');
  }
  if (control === 'magnitude') {
    const candidate: F38Artifact = { ...analysed, timing: { ...analysed.timing, p95Ms: unanalysed.timing.p95Ms * 2 } };
    if (restore) {
      assertMagnitude(unanalysed, analysed);
      console.log('[f38-control] C3 20x magnitude witness restored.');
      return;
    }
    try { assertMagnitude(unanalysed, candidate); } catch (error) { throw new Error(`F38_MAGNITUDE_CONTROL ${error instanceof Error ? error.message : String(error)}`); }
    throw new Error('F38_MAGNITUDE_CONTROL sub-20x magnitude was accepted.');
  }
  throw new Error(`Unknown F38_CONTROL=${control}.`);
}

async function measure(): Promise<void> {
  const first = await runState('five-tables-analysed-edge-unanalysed');
  const second = await runState('five-tables-plus-edge-analysed');
  const updated = await updateDivergence(first, second);
  const unanalysed = updated.unanalysed;
  const analysed = updated.analysed;
  const verifiedUnanalysed = assertRawArtifact(unanalysed, unanalysed.statisticsState);
  const verifiedAnalysed = assertRawArtifact(analysed, analysed.statisticsState);
  assertFingerprintsDiffer(unanalysed, analysed);
  assertMagnitude(unanalysed, analysed);
  if (verifiedUnanalysed.derivedNodeTable.length === 0 || verifiedAnalysed.derivedNodeTable.length === 0) throw new Error('F38 node attribution table is empty.');
  await mkdir(RESULTS_DIRECTORY, { recursive: true });
  await writeFile(path.join(RESULTS_DIRECTORY, 'c1-edge-unanalysed.json'), `${JSON.stringify(unanalysed, null, 2)}\n`, 'utf8');
  await writeFile(path.join(RESULTS_DIRECTORY, 'c1-edge-analysed.json'), `${JSON.stringify(analysed, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    kind: 'f38-complete',
    divergencePath: updated.divergencePath,
    verdictPaths: unanalysed.verdictPaths,
    unanalysed: { planFingerprintV2: unanalysed.planFingerprintV2, compiledSqlSha256: unanalysed.compiledSqlSha256, canonicalParametersSha256: unanalysed.canonicalParametersSha256, timing: unanalysed.timing, globalMaxError: unanalysed.globalMaxError },
    analysed: { planFingerprintV2: analysed.planFingerprintV2, compiledSqlSha256: analysed.compiledSqlSha256, canonicalParametersSha256: analysed.canonicalParametersSha256, timing: analysed.timing, globalMaxError: analysed.globalMaxError },
  }));
}

async function main(): Promise<void> {
  if (process.version !== 'v22.18.0') throw new Error(`F38 requires Node v22.18.0, got ${process.version}.`);
  const control = process.env.F38_CONTROL;
  if (control) {
    await runControl(control, process.env.F38_CONTROL_RESTORE === '1');
    return;
  }
  await measure();
}

void main().catch((error: unknown) => {
  console.error(JSON.stringify({ kind: 'f38-failed', message: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
});
