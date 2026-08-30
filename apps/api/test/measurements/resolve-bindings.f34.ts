import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { SEED_IDS, type TideDatabase } from '@tide/db';
import { sql } from 'kysely';
import { PostgresBindingRepository } from '../../src/data/binding.repository';
import { InMemoryWorkbookFileStore } from '../../src/binding/file-store';
import { loadDemoOpeningBalances } from '../../src/demo/opening-balances';
import { publishDemoWorkbook } from '../../src/demo/publish';
import { createTestDatabase } from '../support/test-database';
import {
  allPlanNodes,
  canonicalBindingIdAliases,
  canonicalResolution,
  canonicalResolverBindingPayload,
  canonicalSha256,
  captureCompiledResolution,
  captureDatabaseMeasurementManifest,
  explainCompiledResolution,
  resolverBindingPayload,
  sha256,
  structuralFieldsV2,
  structuralFingerprintV2,
  type DatabaseMeasurementManifest,
  type ExplainNode,
  type ExplainPlan,
  type ResolveBindingsInput,
} from './resolve-bindings.measurement-support';

const BASELINE_PATH = path.resolve(__dirname, 'resolve-bindings.f34.baseline.json');
const CURRENT_SOURCE_PATH = path.resolve(__dirname, 'resolve-bindings.f44.current-source.json');
const HISTORICAL_SOURCE_REVISION = 'f8c22a0';
const EXPECTED_FACT_TOTAL = 159;
const EXPECTED_BINDINGS = 101;
const EXPECTED_RESOLVED_FACTS = 14;
const EXPECTED_RESOLVED_PERIODS = 101;
const MAX_WALL_MS = 40_000;

const REQUIRED_UNANALYSED_RELATIONS = [
  'period',
  'indicator',
  'cell_binding',
  'entity_edge',
  'fact_value_2026',
] as const;

type ExecutionStatus =
  | 'COMPLETED'
  | 'TIMED_OUT'
  | 'INVALID_STATISTICS_STATE'
  | 'UNPROVED_WALL_BUDGET';

type Phase = {
  readonly name: string;
  readonly sequence: number;
  readonly startedAt: string;
  readonly completedAt: string;
};

type Baseline = {
  readonly schemaVersion: 1;
  readonly sourceRevision: string;
  readonly workload: {
    readonly entityId: string;
    readonly periodId: string;
    readonly scenarioId: string;
    readonly templateVersionId: string;
    readonly bindings: number;
    readonly resolvedFacts: number;
    readonly resolvedPeriods: number;
    readonly resolvedRows: number;
  };
  readonly factCounts: DatabaseMeasurementManifest['factCounts'];
  readonly hashes: {
    readonly compiledSqlSha256: string;
    readonly canonicalBindingPayloadSha256: string;
    readonly canonicalResolverOutputSha256: string;
    readonly planFingerprintV2: string;
  };
};

type CurrentSource = {
  readonly schemaVersion: 1;
  readonly compiledSqlSha256: string;
};

type RedactedProjectionNode = {
  readonly path: string;
  readonly depth: number;
  readonly planRows: number | null;
  readonly fields: Record<string, unknown>;
};

type MeasurementArtifact = {
  readonly schemaVersion: 1;
  readonly diagnostic: 'F34';
  readonly sourceRevision: string;
  readonly executionStatus: ExecutionStatus;
  readonly timeoutPhase?: string;
  readonly sqlState?: string;
  readonly resolverElapsedMs?: number;
  readonly totalWallMs: number;
  readonly phaseSequence: readonly Phase[];
  readonly planCapturedAt: number | null;
  readonly resolverStartedAt: number | null;
  readonly workload: {
    readonly entityId: string;
    readonly periodId: string;
    readonly scenarioId: string;
    readonly templateVersionId: string;
    readonly watermark: string;
    readonly bindings: number;
    readonly facts: number;
    readonly resolvedFacts: number | null;
    readonly resolvedPeriods: number | null;
    readonly resolvedRows: number | null;
    readonly factCounts: DatabaseMeasurementManifest['factCounts'];
    readonly compiledSqlSha256: string | null;
    readonly canonicalParametersSha256: string | null;
    readonly canonicalBindingPayloadSha256: string | null;
    readonly canonicalResolverOutputSha256: string | null;
  };
  readonly statisticsManifest: DatabaseMeasurementManifest;
  readonly offendingStatisticsRelations?: readonly string[];
  readonly plan: {
    readonly fingerprintV2: string;
    readonly baselineFingerprintV2Match: boolean | null;
    readonly baselineCompiledSqlMatch: boolean | null;
    readonly rawPlanSha256: string;
    readonly redactedProjection: readonly RedactedProjectionNode[];
    readonly rawPlan: ExplainPlan;
  } | null;
};

class InvalidStatisticsState extends Error {
  readonly relations: readonly string[];

  constructor(relations: readonly string[]) {
    super(`Invalid required statistics state: ${relations.join(', ')}`);
    this.name = 'InvalidStatisticsState';
    this.relations = relations;
  }
}

function requiredOutputPath(): string {
  const value = process.env.F34_OUTPUT_PATH;
  if (!value) throw new Error('F34_OUTPUT_PATH is required.');
  return path.resolve(value);
}

function expectedBindingCount(): number {
  const value = process.env.F34_EXPECTED_BINDINGS;
  if (value === undefined) return EXPECTED_BINDINGS;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) throw new Error('F34_EXPECTED_BINDINGS must be a non-negative integer.');
  return parsed;
}

function baseline(): Baseline | null {
  if (process.env.F34_WRITE_BASELINE === '1') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as unknown;
  } catch (error) {
    throw new Error(`Cannot read committed F34 baseline: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Committed F34 baseline must be an object.');
  }
  const value = parsed as Record<string, unknown>;
  if (value.schemaVersion !== 1 || value.sourceRevision !== HISTORICAL_SOURCE_REVISION) {
    throw new Error('Committed F34 baseline has an unexpected schema or source revision.');
  }
  const hashes = value.hashes;
  if (typeof hashes !== 'object' || hashes === null || Array.isArray(hashes)
    || typeof (hashes as Record<string, unknown>).planFingerprintV2 !== 'string'
    || !/^[0-9a-f]{64}$/i.test((hashes as Record<string, unknown>).planFingerprintV2 as string)) {
    throw new Error('Committed F34 baseline is missing a valid V2 plan fingerprint.');
  }
  return parsed as Baseline;
}

function currentSource(): CurrentSource {
  const parsed = JSON.parse(readFileSync(CURRENT_SOURCE_PATH, 'utf8')) as unknown;
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Current F44 source identity must be an object.');
  }
  const value = parsed as Record<string, unknown>;
  if (value.schemaVersion !== 1
    || typeof value.compiledSqlSha256 !== 'string'
    || !/^[0-9a-f]{64}$/i.test(value.compiledSqlSha256)) {
    throw new Error('Current F44 source identity is invalid.');
  }
  return value as CurrentSource;
}

function currentRevision(): string {
  return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
}

function writeJson(filePath: string, value: unknown): void {
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function highResolutionTimestamp(): number {
  return performance.timeOrigin + performance.now();
}

function relationStatistics(
  manifest: DatabaseMeasurementManifest,
  relation: string,
): DatabaseMeasurementManifest['relationStatistics'][number] {
  const row = manifest.relationStatistics.find((candidate) => candidate.relation === relation);
  if (!row) throw new Error(`Statistics manifest is missing relation ${relation}.`);
  return row;
}

function assertRequiredStatistics(manifest: DatabaseMeasurementManifest): void {
  const offenders = REQUIRED_UNANALYSED_RELATIONS.flatMap((relation) => {
    const row = relationStatistics(manifest, relation);
    return row.lastAnalyze !== null || row.lastAutoanalyze !== null ? [
      `${relation}(last_analyze=${row.lastAnalyze?.toISOString() ?? 'null'},last_autoanalyze=${row.lastAutoanalyze?.toISOString() ?? 'null'})`,
    ] : [];
  });
  if (offenders.length > 0) throw new InvalidStatisticsState(offenders);
}

function assertFactCounts(
  actual: DatabaseMeasurementManifest['factCounts'],
  expected: DatabaseMeasurementManifest['factCounts'],
): void {
  if (actual.total !== expected.total) {
    throw new Error(`Fact count mismatch: expected ${expected.total}, got ${actual.total}.`);
  }
  if (actual.byPartition.length !== expected.byPartition.length) {
    throw new Error('Fact partition count manifest has a different shape.');
  }
  for (let index = 0; index < expected.byPartition.length; index += 1) {
    const expectedPartition = expected.byPartition[index]!;
    const actualPartition = actual.byPartition[index]!;
    if (actualPartition.relation !== expectedPartition.relation || actualPartition.count !== expectedPartition.count) {
      throw new Error(
        `Fact partition mismatch: expected ${expectedPartition.relation}=${expectedPartition.count}, `
        + `got ${actualPartition.relation}=${actualPartition.count}.`,
      );
    }
  }
}

function assertBaselineWorkload(
  value: Baseline,
  manifest: DatabaseMeasurementManifest,
  bindings: number,
  input: ResolveBindingsInput,
): void {
  if (value.workload.entityId !== input.entityId
    || value.workload.periodId !== input.periodId
    || value.workload.scenarioId !== input.scenarioId
    || value.workload.templateVersionId !== SEED_IDS.templateVersion
    || value.workload.bindings !== bindings
    || value.workload.resolvedFacts !== EXPECTED_RESOLVED_FACTS
    || value.workload.resolvedPeriods !== EXPECTED_RESOLVED_PERIODS
    || value.workload.resolvedRows !== EXPECTED_RESOLVED_FACTS + EXPECTED_RESOLVED_PERIODS) {
    throw new Error('Committed F34 baseline workload does not match the exact F21 cell.');
  }
  assertFactCounts(manifest.factCounts, value.factCounts);
}

function redactSqlText(value: string): string {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const timestampValue = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
  let redacted = value.replace(/'((?:''|[^'])*)'/g, (_literal, inner: string) => {
    const content = inner.replaceAll("''", "'").trim();
    if (content.startsWith('{') || content.startsWith('[')) return '<json>';
    if (uuid.test(content)) return '<uuid>';
    if (timestampValue.test(content)) return '<timestamp>';
    return '<string>';
  });
  redacted = redacted.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
  redacted = redacted.replace(/\b\d{4}-\d{2}-\d{2}(?:T| )\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b/g, '<timestamp>');
  redacted = redacted.replace(/\b\d+(?:\.\d+)?\b/g, '<number>');
  return redacted;
}

function redactValue(value: unknown): unknown {
  if (typeof value === 'string') return redactSqlText(value);
  if (Array.isArray(value)) return value.map(redactValue);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, redactValue(child)]));
  }
  return value;
}

function stringLeaves(value: unknown, result: Set<string>): void {
  if (typeof value === 'string') {
    if (value.length > 0) result.add(value);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((child) => stringLeaves(child, result));
    return;
  }
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach((child) => stringLeaves(child, result));
  }
}

function redactedProjection(
  plan: ExplainPlan,
  bindings: Parameters<typeof resolverBindingPayload>[0],
): readonly RedactedProjectionNode[] {
  const projection = allPlanNodes(plan.Plan).map(({ node, path: nodePath }) => ({
    path: nodePath,
    depth: (nodePath.match(/\.Plans\[/g) ?? []).length,
    planRows: typeof node['Plan Rows'] === 'number' ? node['Plan Rows'] : null,
    fields: redactValue(structuralFieldsV2(node)) as Record<string, unknown>,
  }));
  const serialized = JSON.stringify(projection);
  const payloadStrings = new Set<string>();
  stringLeaves(resolverBindingPayload(bindings), payloadStrings);
  for (const value of payloadStrings) {
    if (serialized.includes(value)) throw new Error('Redacted projection contains a binding-payload string.');
  }
  if (/postgres(?:ql)?:\/\/\S+|bearer\s+\S+|(?:password|passwd|secret|token)\s*[:=]/i.test(serialized)) {
    throw new Error('Redacted projection contains a credential or bearer-token pattern.');
  }
  return projection;
}

function phaseRecord(phases: Phase[], name: string, startedAt: number, completedAt: number): void {
  phases.push({
    name,
    sequence: phases.length + 1,
    startedAt: new Date(startedAt).toISOString(),
    completedAt: new Date(completedAt).toISOString(),
  });
}

async function runPhase<T>(phases: Phase[], name: string, operation: () => Promise<T>): Promise<T> {
  const startedAt = Date.now();
  try {
    return await operation();
  } finally {
    phaseRecord(phases, name, startedAt, Date.now());
  }
}

function assertPlanBeforeResolver(phases: readonly Phase[], planCapturedAt: number, resolverStartedAt: number): void {
  const planSequence = phases.find((phase) => phase.name === 'plan')?.sequence;
  const resolverSequence = phases.find((phase) => phase.name === 'resolver')?.sequence;
  if (planSequence === undefined || resolverSequence === undefined || planSequence >= resolverSequence
    || planCapturedAt >= resolverStartedAt) {
    throw new Error(
      `Phase ordering assertion failed: observed sequence ${phases.map((phase) => phase.name).join(' -> ')}, `
      + `planCapturedAt=${planCapturedAt}, resolverStartedAt=${resolverStartedAt}.`,
    );
  }
}

function isStatementTimeout(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { readonly code?: unknown }).code === '57014';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function buildArtifact(input: {
  readonly sourceRevision: string;
  readonly status: ExecutionStatus;
  readonly totalWallMs: number;
  readonly phases: readonly Phase[];
  readonly planCapturedAt: number | null;
  readonly resolverStartedAt: number | null;
  readonly workload: MeasurementArtifact['workload'];
  readonly statisticsManifest: DatabaseMeasurementManifest;
  readonly plan: MeasurementArtifact['plan'];
  readonly timeoutPhase?: string;
  readonly sqlState?: string;
  readonly resolverElapsedMs?: number;
  readonly offendingStatisticsRelations?: readonly string[];
}): MeasurementArtifact {
  return {
    schemaVersion: 1,
    diagnostic: 'F34',
    sourceRevision: input.sourceRevision,
    executionStatus: input.status,
    ...(input.timeoutPhase === undefined ? {} : { timeoutPhase: input.timeoutPhase }),
    ...(input.sqlState === undefined ? {} : { sqlState: input.sqlState }),
    ...(input.resolverElapsedMs === undefined ? {} : { resolverElapsedMs: input.resolverElapsedMs }),
    totalWallMs: Number(input.totalWallMs.toFixed(3)),
    phaseSequence: input.phases,
    planCapturedAt: input.planCapturedAt,
    resolverStartedAt: input.resolverStartedAt,
    workload: input.workload,
    statisticsManifest: input.statisticsManifest,
    ...(input.offendingStatisticsRelations === undefined
      ? {}
      : { offendingStatisticsRelations: input.offendingStatisticsRelations }),
    plan: input.plan,
  };
}

function printResult(artifact: MeasurementArtifact): void {
  const summary = {
    diagnostic: artifact.diagnostic,
    executionStatus: artifact.executionStatus,
    totalWallMs: artifact.totalWallMs,
    resolverElapsedMs: artifact.resolverElapsedMs ?? null,
    sqlState: artifact.sqlState ?? null,
    bindings: artifact.workload.bindings,
    facts: artifact.workload.facts,
    resolvedFacts: artifact.workload.resolvedFacts,
    resolvedPeriods: artifact.workload.resolvedPeriods,
    compiledSqlSha256: artifact.workload.compiledSqlSha256,
    canonicalParametersSha256: artifact.workload.canonicalParametersSha256,
    canonicalBindingPayloadSha256: artifact.workload.canonicalBindingPayloadSha256,
    canonicalResolverOutputSha256: artifact.workload.canonicalResolverOutputSha256,
    rawPlanSha256: artifact.plan?.rawPlanSha256 ?? null,
    planFingerprintV2: artifact.plan?.fingerprintV2 ?? null,
    baselineFingerprintV2Match: artifact.plan?.baselineFingerprintV2Match ?? null,
    baselineCompiledSqlMatch: artifact.plan?.baselineCompiledSqlMatch ?? null,
    offendingStatisticsRelations: artifact.offendingStatisticsRelations ?? [],
  };
  console.log(`F34_SUMMARY ${JSON.stringify(summary)}`);
  console.log('F34_REDACTED_PLAN_BEGIN');
  console.log(JSON.stringify(artifact.plan?.redactedProjection ?? []));
  console.log('F34_REDACTED_PLAN_END');
}

async function main(): Promise<void> {
  const outputPath = requiredOutputPath();
  const committedBaseline = baseline();
  const expectedCurrentSource = currentSource();
  const sourceRevision = currentRevision();
  if (sourceRevision === HISTORICAL_SOURCE_REVISION) {
    throw new Error('Current F44 artefact must not claim the historical F34 source revision.');
  }
  const phases: Phase[] = [];
  const overallStarted = performance.now();
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>> | undefined;
  try {
    testDatabase = await runPhase(phases, 'database-bootstrap', createTestDatabase);
    const { database } = testDatabase;
    const fileStore = new InMemoryWorkbookFileStore();
    await runPhase(phases, 'publish', () => publishDemoWorkbook(database, fileStore).then(() => undefined));
    await runPhase(phases, 'opening-balance-load', () => loadDemoOpeningBalances(
      database,
      { demonstrationPeriodCode: '2026-12' },
    ).then(() => undefined));
    if (process.env.F34_CONTROL_ANALYZE === '1') {
      await sql.raw('ANALYZE entity_edge').execute(database);
    }
    const watermark = new Date();
    const manifest = await runPhase(phases, 'statistics-capture', () => captureDatabaseMeasurementManifest(database));
    const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
    const loadedBindings = await runPhase(phases, 'binding-load', () => repository.getBindings(
      SEED_IDS.templateVersion,
      SEED_IDS.tenant,
    ));
    const bindings = process.env.F34_CONTROL_MUTATE_BINDINGS === '1'
      ? loadedBindings.map((binding, index) => index === 0
        ? { ...binding, componentKey: `${binding.componentKey}__f44_control` }
        : binding)
      : loadedBindings;
    const expectedBindings = expectedBindingCount();
    if (bindings.length !== expectedBindings) {
      throw new Error(`expected ${expectedBindings}, got ${bindings.length}`);
    }
    if (manifest.factCounts.total !== EXPECTED_FACT_TOTAL) {
      throw new Error(`Expected ${EXPECTED_FACT_TOTAL} facts, got ${manifest.factCounts.total}.`);
    }

    const input: ResolveBindingsInput = {
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitB,
      periodId: SEED_IDS.months[2],
      bindings,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark,
    };
    if (committedBaseline) assertBaselineWorkload(committedBaseline, manifest, bindings.length, input);

    try {
      assertRequiredStatistics(manifest);
    } catch (error) {
      if (!(error instanceof InvalidStatisticsState)) throw error;
      const totalWallMs = performance.now() - overallStarted;
      const workload: MeasurementArtifact['workload'] = {
        entityId: input.entityId,
        periodId: input.periodId,
        scenarioId: input.scenarioId,
        templateVersionId: SEED_IDS.templateVersion,
        watermark: watermark.toISOString(),
        bindings: bindings.length,
        facts: manifest.factCounts.total,
        resolvedFacts: null,
        resolvedPeriods: null,
        resolvedRows: null,
        factCounts: manifest.factCounts,
        compiledSqlSha256: null,
        canonicalParametersSha256: null,
        canonicalBindingPayloadSha256: null,
        canonicalResolverOutputSha256: null,
      };
      const artifact = buildArtifact({
        sourceRevision,
        status: 'INVALID_STATISTICS_STATE',
        totalWallMs,
        phases,
        planCapturedAt: null,
        resolverStartedAt: null,
        workload,
        statisticsManifest: manifest,
        plan: null,
        offendingStatisticsRelations: error.relations,
      });
      writeJson(outputPath, artifact);
      printResult(artifact);
      return;
    }

    let compiledSqlSha256: string | undefined;
    let canonicalParametersSha256: string | undefined;
    const canonicalBindingPayloadSha256 = canonicalSha256(canonicalResolverBindingPayload(bindings));
    const canonicalBindingAliases = canonicalBindingIdAliases(bindings);
    let plan: ExplainPlan | undefined;
    let planCapturedAt: number | null = null;
    let resolverStartedAt: number | null = null;
    let resolverElapsedMs: number | undefined;
    let sqlState: string | undefined;
    let resolution: Awaited<ReturnType<PostgresBindingRepository['resolveBindings']>> | undefined;

    await database.connection().execute(async (connection) => {
      const dedicated = connection as TideDatabase;
      const compiled = await runPhase(phases, 'compile', () => captureCompiledResolution(dedicated, input));
      compiledSqlSha256 = sha256(compiled.sql);
      canonicalParametersSha256 = canonicalSha256(compiled.parameters);
      if (compiledSqlSha256 !== expectedCurrentSource.compiledSqlSha256) {
        throw new Error(`Current compiled SQL hash mismatch: expected ${expectedCurrentSource.compiledSqlSha256}, got ${compiledSqlSha256}.`);
      }
      const executeResolver = async (): Promise<void> => {
        const resolverStartedPerf = performance.now();
        resolverStartedAt = highResolutionTimestamp();
        const resolverPhaseStarted = Date.now();
        try {
          resolution = await PostgresBindingRepository
            .fromDatabase(dedicated, SEED_IDS.tenant)
            .resolveBindings(input);
          resolverElapsedMs = performance.now() - resolverStartedPerf;
        } catch (error) {
          resolverElapsedMs = performance.now() - resolverStartedPerf;
          if (!isStatementTimeout(error)) throw error;
          sqlState = '57014';
        } finally {
          phaseRecord(phases, 'resolver', resolverPhaseStarted, Date.now());
        }
      };
      if (process.env.F34_CONTROL_REVERSE_PHASES === '1') await executeResolver();
      plan = await runPhase(phases, 'plan', async () => {
        const explained = await explainCompiledResolution(dedicated, compiled);
        planCapturedAt = highResolutionTimestamp();
        return explained;
      });
      if (process.env.F34_CONTROL_REVERSE_PHASES !== '1') await executeResolver();
    });

    if (!planCapturedAt || !resolverStartedAt) throw new Error('Plan or resolver timestamp was not captured.');
    assertPlanBeforeResolver(phases, planCapturedAt, resolverStartedAt);

    const totalWallMs = performance.now() - overallStarted;
    if (!plan || !compiledSqlSha256 || !canonicalParametersSha256) {
      throw new Error('Compiled SQL, parameters or planned plan was not captured.');
    }
    const rawPlanSha256 = sha256(JSON.stringify(plan));
    const projection = redactedProjection(plan, bindings);
    const baseWorkload = {
      entityId: input.entityId,
      periodId: input.periodId,
      scenarioId: input.scenarioId,
      templateVersionId: SEED_IDS.templateVersion,
      watermark: watermark.toISOString(),
      bindings: bindings.length,
      facts: manifest.factCounts.total,
      resolvedFacts: resolution?.facts.length ?? null,
      resolvedPeriods: resolution?.periods.length ?? null,
      resolvedRows: resolution === undefined ? null : resolution.facts.length + resolution.periods.length,
      factCounts: manifest.factCounts,
      compiledSqlSha256,
      canonicalParametersSha256,
      canonicalBindingPayloadSha256,
      canonicalResolverOutputSha256: resolution === undefined
        ? null
        : sha256(canonicalResolution(resolution, canonicalBindingAliases)),
    } satisfies MeasurementArtifact['workload'];

    if (resolution && (resolution.facts.length !== EXPECTED_RESOLVED_FACTS
      || resolution.periods.length !== EXPECTED_RESOLVED_PERIODS)) {
      throw new Error(
        `Resolution witness failed: expected ${EXPECTED_RESOLVED_FACTS}/${EXPECTED_RESOLVED_PERIODS}, `
        + `got ${resolution.facts.length}/${resolution.periods.length}.`,
      );
    }
    if (committedBaseline) {
      if (compiledSqlSha256 !== expectedCurrentSource.compiledSqlSha256) {
        throw new Error(`Current compiled SQL hash mismatch: expected ${expectedCurrentSource.compiledSqlSha256}, got ${compiledSqlSha256}.`);
      }
      if (canonicalBindingPayloadSha256 !== committedBaseline.hashes.canonicalBindingPayloadSha256) {
        throw new Error(
          `Binding-payload hash does not match the committed baseline: `
          + `binding=${canonicalBindingPayloadSha256}/${committedBaseline.hashes.canonicalBindingPayloadSha256}.`,
        );
      }
      if (resolution && baseWorkload.canonicalResolverOutputSha256 !== committedBaseline.hashes.canonicalResolverOutputSha256) {
        throw new Error(
          `Canonical resolver output hash mismatch: expected ${committedBaseline.hashes.canonicalResolverOutputSha256}, `
          + `got ${baseWorkload.canonicalResolverOutputSha256}.`,
        );
      }
    }

    let status: ExecutionStatus = sqlState === '57014' ? 'TIMED_OUT' : 'COMPLETED';
    if (totalWallMs > MAX_WALL_MS) status = 'UNPROVED_WALL_BUDGET';
    const artifact = buildArtifact({
      sourceRevision,
      status,
      totalWallMs,
      phases,
      planCapturedAt,
      resolverStartedAt,
      workload: baseWorkload,
      statisticsManifest: manifest,
      plan: {
        fingerprintV2: structuralFingerprintV2(plan.Plan),
        baselineFingerprintV2Match: committedBaseline
          ? structuralFingerprintV2(plan.Plan) === committedBaseline.hashes.planFingerprintV2
          : null,
        baselineCompiledSqlMatch: committedBaseline
          ? compiledSqlSha256 === committedBaseline.hashes.compiledSqlSha256
          : null,
        rawPlanSha256,
        redactedProjection: projection,
        rawPlan: plan,
      },
      resolverElapsedMs,
      ...(sqlState === undefined ? {} : { sqlState, timeoutPhase: 'resolver' }),
    });
    // The committed baseline is created only from this completed, unmodified cell.
    if (process.env.F34_WRITE_BASELINE === '1') {
      if (status !== 'COMPLETED' || !resolution) {
        throw new Error(`Cannot write F34 baseline from ${status}.`);
      }
      let existing = true;
      try {
        readFileSync(BASELINE_PATH, 'utf8');
      } catch {
        existing = false;
      }
      if (existing) throw new Error('F34 baseline already exists; refusing to overwrite it.');
      if (!baseWorkload.canonicalResolverOutputSha256) {
        throw new Error('Completed baseline is missing its canonical resolver output hash.');
      }
      writeJson(BASELINE_PATH, {
        schemaVersion: 1,
        sourceRevision: HISTORICAL_SOURCE_REVISION,
        workload: {
          entityId: input.entityId,
          periodId: input.periodId,
          scenarioId: input.scenarioId,
          templateVersionId: SEED_IDS.templateVersion,
          bindings: bindings.length,
          resolvedFacts: resolution.facts.length,
          resolvedPeriods: resolution.periods.length,
          resolvedRows: resolution.facts.length + resolution.periods.length,
        },
        factCounts: manifest.factCounts,
        hashes: {
          compiledSqlSha256,
          canonicalBindingPayloadSha256,
          canonicalResolverOutputSha256: baseWorkload.canonicalResolverOutputSha256,
          planFingerprintV2: structuralFingerprintV2(plan.Plan),
        },
      } satisfies Baseline);
    }
    writeJson(outputPath, artifact);
    printResult(artifact);
  } catch (error) {
    process.stderr.write(`F34_ERROR ${errorMessage(error)}\n`);
    process.exitCode = 1;
  } finally {
    if (testDatabase) await testDatabase.cleanup();
  }
}

void main();
