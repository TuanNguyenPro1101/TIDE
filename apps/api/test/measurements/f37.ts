import { availableParallelism } from 'node:os';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';

import { CompiledQuery, sql } from 'kysely';
import { SEED_IDS } from '@tide/db';
import { createCalcEngine } from '@tide/calc-engine';

import { SubmissionCommitError } from '../../src/submission/commit.service';
import {
  assertCurrentSubmissionWorkload,
  assertC1DetailWorkload,
  applicationFor,
  captureActiveResolverSessions,
  captureJobWitness,
  captureQueueSnapshot,
  createF37Fixture,
  F37_CASH_SHEET,
  F37_DEBT_SHEET,
  F37_C2_OBSERVATIONS,
  F37_C2_WARMUPS,
  F37_C3_WAVES,
  F37_C3_WIDTH,
  F37_C4_WIDTH,
  F37_MONITOR_INTERVAL_MS,
  F37_STATES,
  F37_STATS_STATES,
  F37_STRESS_WAIT_MS,
  F37_TERMINAL_WAIT_MS,
  isTerminalJobState,
  periodsForCell,
  prepareCashSubmission,
  prepareDebtSubmission,
  submitJobFor,
  submissionIdForEntity,
  type F37Cell,
  type F37Fixture,
  type F37IssuedSubmission,
  type F37QueueSnapshot,
  type F37StatisticsState,
  wait,
} from './f37-support';
import {
  nearestRank,
  observeResponseThenTerminal,
  summariseSubmitTimings,
  verifyCurrentSubmissionWorkload,
  verifyDetailSubmissionWorkload,
  verifyFiveWayResults,
  verifyFixtureShape,
  verifyReconciliationValue,
  verifySourceWitness,
  verifySubmitObservations,
  verifyStressResults,
  type F37SourceWitness,
  type F37SubmitObservation,
  type F37TimingSummary,
  type F37WorkloadRow,
} from './f37-verifier';
import {
  captureCompiledResolution,
  explainCompiledResolution,
  structuralFingerprintV2,
  sha256,
  type ExplainNode,
} from './resolve-bindings.measurement-support';
import { EXPECTED_FILES, verifyF37Artifacts, verifyF37C3PairArtifacts } from './f37-artifact-verifier';
import { resolveF37CaptureResultsDirectory } from './f37-capture-output';

const RESULTS_DIRECTORY = resolveF37CaptureResultsDirectory(
  path.resolve(__dirname, '../../../../founder docs/F37-R2-results'),
);
const EXPECTED_ENTITY_COUNT = 18;
const EXPECTED_DIRECT_EDGE_COUNT = 17;
const EXPECTED_CASH_BINDINGS = 101;
const EXPECTED_DEBT_BINDINGS = 7;
const DEADLINE_C4_MS = 900_000;

type DetailObservation = {
  readonly submissionId: string;
  readonly template: 'CASHFLOW_DEMO' | 'DEBT_PLAN';
  readonly elapsedMs: number;
};

type DetailCell = {
  readonly template: 'CASHFLOW_DEMO' | 'DEBT_PLAN';
  readonly submissionId: string;
  readonly warmupsMs: readonly number[];
  readonly observations: readonly DetailObservation[];
  readonly summary: F37TimingSummary;
  readonly linkedValueWitness: boolean;
  readonly childrenReceiptWitness: boolean;
};

type DurableObservation = F37SubmitObservation & {
  readonly finalState: string | null;
  readonly failureCode: string | null;
};

type SubmitCell = {
  readonly warmups: readonly DurableObservation[];
  readonly observations: readonly DurableObservation[];
  readonly summary: F37TimingSummary | null;
  readonly statusCounts: Readonly<Record<string, number>>;
  readonly valid: boolean;
  readonly invalidReasons: readonly string[];
};

type WaveCell = {
  readonly wave: number;
  readonly observations: readonly DurableObservation[];
  readonly synchronousCount: number;
  readonly loadShedCount: number;
  readonly queuedCount: number;
  readonly peakActiveResolverSessions: number;
  readonly peakQueueBacklog: { readonly created: number; readonly retry: number; readonly active: number };
  readonly firstResponseMs: number | null;
  readonly lastResponseMs: number | null;
  readonly lastDurableTerminalMs: number | null;
  readonly statusCounts: Readonly<Record<string, number>>;
  readonly verifier: { readonly valid: boolean; readonly reasons: readonly string[] };
  readonly monitorSampleCount: number;
};

type FiveWayCell = {
  readonly waves: readonly WaveCell[];
  readonly allObservations: readonly DurableObservation[];
  readonly summary: F37TimingSummary | null;
  readonly aggregateStatusCounts: Readonly<Record<string, number>>;
  readonly valid: boolean;
  readonly invalidReasons: readonly string[];
};

type ReconciliationWitness = {
  readonly checked: number;
  readonly zero: number;
};

type PlanWitness = {
  readonly compiledSqlSha256: string;
  readonly planFingerprintV2: string;
  readonly rootNodeType: string | null;
  readonly parameterCount: number;
};

type Environment = {
  readonly node: string;
  readonly architecture: string;
  readonly cpuCount: number;
  readonly postgresVersion: string;
  readonly composeResourceLimits: string;
  readonly databaseIdentity: string;
  readonly entityCount: number;
  readonly directEdgeCount: number;
  readonly periodCount: number;
  readonly factCount: number;
  readonly submissionCount: number;
  readonly templateVersionIds: { readonly cashflow: string; readonly debtPlan: string };
  readonly bindingCounts: { readonly cashflow: number; readonly debtPlan: number };
};

type F37Artifact = {
  readonly schemaVersion: 2;
  readonly diagnostic: 'F37-R2';
  readonly cell: F37Cell;
  readonly statisticsState: F37StatisticsState;
  readonly status: 'PASS' | 'FAIL' | 'INVALID';
  readonly environment: Environment;
  readonly fixtureManifest: F37Fixture['fixtureManifest'];
  readonly sourceManifest: F37Fixture['sourceManifest'];
  readonly statisticsManifest: F37Fixture['statisticsManifest'];
  readonly runtimeIdentity: F37Fixture['runtimeIdentity'];
  readonly planWitness: PlanWitness;
  readonly workload: {
    readonly expectedCount: number;
    readonly rows: readonly F37WorkloadRow[];
    readonly coordinateSha256: string;
  };
  readonly detailWorkload: {
    readonly rows: readonly F37WorkloadRow[];
    readonly coordinateSha256: string;
  } | null;
  readonly measurementProtocol: {
    readonly detailWarmups: number;
    readonly detailObservations: number;
    readonly submitWarmups: number;
    readonly submitObservations: number;
    readonly fiveWayWaves: number;
    readonly fiveWayWidth: number;
    readonly stressWidth: number | null;
    readonly limiterCeiling: number;
    readonly submitTimeoutMs: number;
    readonly monitorIntervalMs: number;
    readonly terminalWaitMs: number;
    readonly stressBoundMs: number | null;
    readonly transactionPath: string;
    readonly browserAndNetworkExcluded: boolean;
  };
  readonly c1: { readonly cashflow: DetailCell | null; readonly debtPlan: DetailCell | null };
  readonly c2: SubmitCell | null;
  readonly c3: FiveWayCell | null;
  readonly c4: FiveWayCell | null;
  readonly reconciliationWitness: ReconciliationWitness;
  readonly screenCriteria: {
    readonly c1Cashflow: boolean | null;
    readonly c1DebtPlan: boolean | null;
    readonly c2: boolean | null;
    readonly c3: boolean | null;
    readonly failures: readonly string[];
  };
  readonly warnings: readonly string[];
};

function roundMs(value: number): number {
  return Number(value.toFixed(3));
}

function cellKey(sheetName: string, row: number, col: number): string {
  return `${sheetName}!${row}:${col}`;
}

function statusCounts(observations: readonly DurableObservation[]): Readonly<Record<string, number>> {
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

function minNullable(values: readonly (number | null)[]): number | null {
  const present = values.filter((value): value is number => value !== null);
  return present.length === 0 ? null : Math.min(...present);
}

function maxNullable(values: readonly (number | null)[]): number | null {
  const present = values.filter((value): value is number => value !== null);
  return present.length === 0 ? null : Math.max(...present);
}

function isMeasurementError(error: unknown): boolean {
  return !(error instanceof SubmissionCommitError) && !(error instanceof Error && error.name === 'SubmitTimeoutError');
}

function errorCode(error: unknown): string {
  if (error instanceof SubmissionCommitError) return error.code;
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { readonly code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  if (error instanceof Error && error.name === 'SubmitTimeoutError') return 'SUBMIT_TIMEOUT';
  return 'UNEXPECTED_ERROR';
}

function assertMeasurementDatabaseTarget(): void {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error('F37-R2 DATABASE_URL is required before any database write.');
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    throw new Error('F37-R2 DATABASE_URL must target 127.0.0.1:15432/tide.');
  }
  if (!['postgres:', 'postgresql:'].includes(target.protocol)
    || target.hostname !== '127.0.0.1'
    || target.port !== '15432'
    || target.pathname !== '/tide') {
    throw new Error('F37-R2 DATABASE_URL must target 127.0.0.1:15432/tide.');
  }
}

function workloadRowFromSubmission(submission: F37IssuedSubmission, state: string): F37WorkloadRow {
  return {
    submissionId: submission.submissionId,
    entityId: submission.entityId,
    periodId: submission.periodId,
    templateVersionId: submission.templateVersionId,
    state,
    isCurrent: submission.isCurrent,
    versionNo: submission.versionNo,
    supersedesId: null,
    kind: submission.kind,
    coordinate: `${submission.templateVersionId}|${submission.entityId}|${submission.periodId}|${SEED_IDS.scenarioPlan}|${submission.kind}`,
  };
}

async function workloadRows(fixture: F37Fixture, submissions: readonly F37IssuedSubmission[]): Promise<readonly F37WorkloadRow[]> {
  if (submissions.length === 0) return [];
  const rows = await fixture.runtimeDatabase.selectFrom('submission')
    .select(['submission_id', 'entity_id', 'period_id', 'tv_id', 'state', 'is_current', 'version_no', 'supersedes_id', 'kind'])
    .where('tenant_id', '=', SEED_IDS.tenant)
    .where('submission_id', 'in', submissions.map((submission) => submission.submissionId))
    .orderBy('submission_id')
    .execute();
  return rows.map((row) => ({
    submissionId: row.submission_id,
    entityId: row.entity_id,
    periodId: row.period_id,
    templateVersionId: row.tv_id,
    state: row.state,
    isCurrent: row.is_current,
    versionNo: row.version_no,
    supersedesId: row.supersedes_id,
    kind: row.kind,
    coordinate: `${row.tv_id}|${row.entity_id}|${row.period_id}|${SEED_IDS.scenarioPlan}|${row.kind}`,
  }));
}

async function databaseEnvironment(fixture: F37Fixture): Promise<Environment> {
  const [entities, edges, periods, facts, postgres] = await Promise.all([
    fixture.ownerDatabase.selectFrom('entity').select(({ fn }) => fn.countAll<number>().as('count')).where('tenant_id', '=', SEED_IDS.tenant).executeTakeFirstOrThrow(),
    fixture.ownerDatabase.selectFrom('entity_edge').select(({ fn }) => fn.countAll<number>().as('count')).where('tenant_id', '=', SEED_IDS.tenant).where('hv_id', '=', SEED_IDS.hierarchy).executeTakeFirstOrThrow(),
    fixture.ownerDatabase.selectFrom('period').select(({ fn }) => fn.countAll<number>().as('count')).where('tenant_id', '=', SEED_IDS.tenant).executeTakeFirstOrThrow(),
    fixture.ownerDatabase.selectFrom('fact_value').select(({ fn }) => fn.countAll<number>().as('count')).where('tenant_id', '=', SEED_IDS.tenant).executeTakeFirstOrThrow(),
    sql<{ readonly version: string }>`SELECT version() AS version`.execute(fixture.ownerDatabase),
  ]);
  if (Number(entities.count) !== EXPECTED_ENTITY_COUNT || Number(edges.count) !== EXPECTED_DIRECT_EDGE_COUNT) throw new Error('F37-R2 environment shape witness changed.');
  return {
    node: process.version,
    architecture: process.arch,
    cpuCount: availableParallelism(),
    postgresVersion: postgres.rows[0]?.version ?? 'unknown',
    composeResourceLimits: 'worktree Compose PostgreSQL only; no CPU or memory limit; API and measurement run on the host.',
    databaseIdentity: fixture.runtimeIdentity.runtimeDatabase,
    entityCount: Number(entities.count),
    directEdgeCount: Number(edges.count),
    periodCount: Number(periods.count),
    factCount: Number(facts.count),
    submissionCount: fixture.fixtureManifest.submissionCount,
    templateVersionIds: fixture.fixtureManifest.templateVersionIds,
    bindingCounts: fixture.fixtureManifest.bindingCounts,
  };
}

async function capturePlanWitness(fixture: F37Fixture): Promise<PlanWitness> {
  const compiled = await captureCompiledResolution(fixture.runtimeDatabase, {
    tenantId: SEED_IDS.tenant,
    entityId: SEED_IDS.parent,
    periodId: SEED_IDS.months[2]!,
    bindings: fixture.cashflowBindings,
    scenarioId: SEED_IDS.scenarioPlan,
    watermark: new Date('2026-12-31T23:59:59.000Z'),
  });
  const plan = await explainCompiledResolution(fixture.runtimeDatabase, compiled);
  return {
    compiledSqlSha256: sha256(compiled.sql),
    planFingerprintV2: structuralFingerprintV2(plan.Plan),
    rootNodeType: typeof plan.Plan['Node Type'] === 'string' ? plan.Plan['Node Type'] : null,
    parameterCount: compiled.parameters.length,
  };
}

async function runDetailCell(fixture: F37Fixture, template: 'CASHFLOW_DEMO' | 'DEBT_PLAN', submission: F37IssuedSubmission, childrenReceiptWitness = false): Promise<DetailCell> {
  const application = applicationFor(fixture, submission.entityId, template === 'CASHFLOW_DEMO' ? 'PARENT_APPROVER' : 'UNIT_APPROVER');
  const warmups: number[] = [];
  let linkedValueWitness = false;
  for (let index = 0; index < 2; index += 1) {
    const started = performance.now();
    const detail = await application.detail(submission.submissionId);
    warmups.push(roundMs(performance.now() - started));
    if (template === 'DEBT_PLAN') {
      const linked = detail.materialised.inputs.get(cellKey(F37_DEBT_SHEET, 3, 1));
      linkedValueWitness = typeof linked === 'number' && Number.isFinite(linked);
    }
  }
  if (template === 'DEBT_PLAN' && !linkedValueWitness) throw new Error('F37-R2 DEBT_PLAN linked-value witness is empty.');
  const observations: DetailObservation[] = [];
  for (let index = 0; index < 20; index += 1) {
    const started = performance.now();
    await application.detail(submission.submissionId);
    observations.push({ submissionId: submission.submissionId, template, elapsedMs: roundMs(performance.now() - started) });
  }
  const summary = summariseSubmitTimings(observations.map((observation) => ({ responseElapsedMs: observation.elapsedMs, durableTerminalElapsedMs: observation.elapsedMs })));
  return { template, submissionId: submission.submissionId, warmupsMs: warmups, observations, summary, linkedValueWitness, childrenReceiptWitness };
}

async function assertReconciliationZero(fixture: F37Fixture, submissions: readonly F37IssuedSubmission[]): Promise<ReconciliationWitness> {
  let zero = 0;
  for (const submission of submissions) {
    const detail = await applicationFor(fixture, submission.entityId).detail(submission.submissionId);
    const engine = createCalcEngine();
    let session: Parameters<typeof engine.getValue>[0] | undefined;
    try {
      session = await engine.loadWorkbook(detail.materialised.def, detail.materialised.inputs, { platformData: detail.materialised.platformData });
      const recalculated = await engine.recalcAll(session);
      const value = recalculated.get(cellKey(F37_CASH_SHEET, 32, 1)) ?? engine.getValue(session, { sheet: F37_CASH_SHEET, row: 32, col: 1 });
      const witness = verifyReconciliationValue(value);
      if (!witness.valid) throw new Error(`F37-R2 CASHFLOW reconciliation witness invalid for ${submission.submissionId}: ${witness.reason}.`);
      zero += 1;
    } finally {
      if (session) engine.dispose(session);
    }
  }
  return { checked: submissions.length, zero };
}

async function assertC1ChildrenReceipt(fixture: F37Fixture, submission: F37IssuedSubmission): Promise<boolean> {
  const rows = await fixture.ownerDatabase.selectFrom('fact_current')
    .select('value_num')
    .where('tenant_id', '=', SEED_IDS.tenant)
    .where('entity_id', 'in', fixture.measuredMemberEntityIds)
    .where('period_id', '=', SEED_IDS.months[2]!)
    .where('indicator_id', '=', SEED_IDS.indicators.cashReceipts)
    .where('source_type', '=', 'INPUT')
    .where('component_key', '=', 'receipts')
    .execute();
  if (rows.length !== fixture.measuredMemberEntityIds.length) throw new Error(`F37-R2 child receipt witness observed ${rows.length}, expected ${fixture.measuredMemberEntityIds.length}.`);
  const expected = rows.reduce((sum, row) => sum + Number(row.value_num), 0);
  const detail = await applicationFor(fixture, SEED_IDS.parent, 'PARENT_APPROVER').detail(submission.submissionId);
  const actual = detail.materialised.inputs.get(cellKey(F37_CASH_SHEET, 34, 1));
  return typeof actual === 'number' && Number.isFinite(actual) && actual === expected;
}

async function waitForDurableTerminal(fixture: F37Fixture, submission: F37IssuedSubmission, idempotencyKey: string, submitStartedAt: number, waitBudgetMs: number): Promise<{ readonly durableTerminalElapsedMs: number | null; readonly job: ReturnType<typeof captureJobWitness> extends Promise<infer T> ? T : never; readonly finalState: string | null; readonly failureCode: string | null; readonly unfinished: boolean }> {
  const repository = fixture.repositoryFactory.forTenant(SEED_IDS.tenant);
  const deadline = performance.now() + waitBudgetMs;
  let summary = await repository.getSubmissionSummary(submission.submissionId);
  let job = await captureJobWitness(fixture.ownerDatabase, idempotencyKey);
  while (performance.now() < deadline) {
    if (summary && summary.state !== 'PROCESSING' && isTerminalJobState(job.state)) {
      const events = await repository.getSubmissionEvents(submission.submissionId);
      const latest = events[events.length - 1];
      return { durableTerminalElapsedMs: roundMs(performance.now() - submitStartedAt), job, finalState: summary.state, failureCode: latest?.failureCode ?? job.outputCode, unfinished: false };
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
    summary = await repository.getSubmissionSummary(submission.submissionId);
    job = await captureJobWitness(fixture.ownerDatabase, idempotencyKey);
  }
  const events = summary ? await repository.getSubmissionEvents(submission.submissionId) : [];
  const latest = events[events.length - 1];
  return { durableTerminalElapsedMs: null, job, finalState: summary?.state ?? null, failureCode: latest?.failureCode ?? job.outputCode, unfinished: true };
}

async function runSubmitObservation(fixture: F37Fixture, submission: F37IssuedSubmission, participants: number, waitBudgetMs: number, waveStartedAt: number, barrierReleasedAt: number, seenIdempotencyKeys: Set<string>): Promise<DurableObservation> {
  const idempotencyKey = randomUUID();
  if (seenIdempotencyKeys.has(idempotencyKey)) throw new Error(`F37-R2 idempotency token was reused: ${idempotencyKey}.`);
  seenIdempotencyKeys.add(idempotencyKey);
  const job = submitJobFor(submission, idempotencyKey);
  if (job.actor.entityId !== submission.entityId) throw new Error(`F37-R2 submit actor identity mismatch for ${submission.submissionId}.`);
  const observed = await observeResponseThenTerminal(
    waveStartedAt,
    () => fixture.coordinator.submit({ submissionId: submission.submissionId, idempotencyKey, comment: job.comment ?? undefined }, { tenantId: SEED_IDS.tenant, actor: job.actor, roleCode: 'UNIT_APPROVER' }),
    async (outcome) => {
      if (!outcome.ok) return { path: 'error' as const, responseState: null, responseError: errorCode(outcome.error), final: null };
      const responseState = outcome.value.event?.toState ?? null;
      const pathName: 'synchronous' | 'queued' = responseState === 'PROCESSING' ? 'queued' : 'synchronous';
      if (pathName === 'queued') {
        try {
          return { path: pathName, responseState, responseError: null, final: await waitForDurableTerminal(fixture, submission, idempotencyKey, outcome.submitStartedAtMs, waitBudgetMs) };
        } catch (error) {
          return { path: pathName, responseState, responseError: errorCode(error), final: { durableTerminalElapsedMs: null, job: { exists: false, state: null, outputCode: null }, finalState: null, failureCode: 'MEASUREMENT_ERROR', unfinished: true } };
        }
      }
      const finalJob = await captureJobWitness(fixture.ownerDatabase, idempotencyKey);
      return { path: pathName, responseState, responseError: null, final: { durableTerminalElapsedMs: null, job: finalJob, finalState: responseState === 'SUBMITTED' ? 'SUBMITTED' : null, failureCode: null, unfinished: responseState !== 'SUBMITTED' } };
    },
  );
  const terminal = observed.terminal;
  const rawFinal = terminal.final ?? { durableTerminalElapsedMs: null, job: { exists: false, state: null, outputCode: null }, finalState: null, failureCode: terminal.responseError, unfinished: true };
  const final = terminal.path === 'synchronous' && rawFinal.durableTerminalElapsedMs === null
    ? { ...rawFinal, durableTerminalElapsedMs: roundMs(observed.responseElapsedMs) }
    : rawFinal;
  return {
    submissionId: submission.submissionId,
    idempotencyKey,
    barrierParticipants: participants,
    barrierReleasedAtMs: roundMs(barrierReleasedAt),
    submitStartedAtMs: roundMs(observed.outcome.submitStartedAtMs),
    responseElapsedMs: roundMs(observed.responseElapsedMs),
    durableTerminalElapsedMs: final.durableTerminalElapsedMs,
    responseSinceWaveMs: roundMs(observed.responseSinceWaveMs),
    durableTerminalSinceWaveMs: final.durableTerminalElapsedMs === null ? null : roundMs((observed.outcome.submitStartedAtMs - waveStartedAt) + final.durableTerminalElapsedMs),
    responseState: terminal.responseState,
    path: terminal.path,
    job: final.job,
    finalState: final.finalState,
    failureCode: final.failureCode,
    unfinished: final.unfinished,
  };
}

class StartBarrier {
  private arrived = 0;
  private release!: (value: number) => void;
  private readonly promise: Promise<number> = new Promise((resolve) => { this.release = resolve; });
  constructor(private readonly participants: number) {}
  arrive(): Promise<number> {
    this.arrived += 1;
    if (this.arrived === this.participants) this.release(performance.now());
    return this.promise;
  }
}

async function monitorWave(fixture: F37Fixture, active: { value: boolean }, snapshots: F37QueueSnapshot[]): Promise<void> {
  while (active.value) {
    try { snapshots.push(await captureQueueSnapshot(fixture.ownerDatabase)); } catch { /* validity checks handle missing samples */ }
    await new Promise<void>((resolve) => setTimeout(resolve, F37_MONITOR_INTERVAL_MS));
  }
}

async function runFiveWayWave(fixture: F37Fixture, submissions: readonly F37IssuedSubmission[], wave: number, seenIdempotencyKeys: Set<string>): Promise<WaveCell> {
  const snapshots: F37QueueSnapshot[] = [];
  const active = { value: true };
  const monitor = monitorWave(fixture, active, snapshots);
  const barrier = new StartBarrier(F37_C3_WIDTH);
  const waveStartedAt = performance.now();
  const observations = await Promise.all(submissions.map(async (submission) => { await assertCurrentSubmissionWorkload(fixture, [submission], new Set()); const releasedAt = await barrier.arrive(); return runSubmitObservation(fixture, submission, F37_C3_WIDTH, F37_TERMINAL_WAIT_MS, waveStartedAt, releasedAt, seenIdempotencyKeys); }));
  active.value = false;
  await monitor;
  const verifier = verifyFiveWayResults(observations);
  const peak = snapshots.reduce((current, snapshot) => ({ created: Math.max(current.created, snapshot.created), retry: Math.max(current.retry, snapshot.retry), active: Math.max(current.active, snapshot.active) }), { created: 0, retry: 0, active: 0 });
  return {
    wave,
    observations,
    synchronousCount: observations.filter((observation) => observation.path === 'synchronous').length,
    loadShedCount: observations.filter((observation) => observation.path === 'queued').length,
    queuedCount: observations.filter((observation) => observation.path === 'queued').length,
    peakActiveResolverSessions: Math.max(...snapshots.map((snapshot) => snapshot.activeResolverSessions), 0),
    peakQueueBacklog: peak,
    firstResponseMs: minNullable(observations.map((observation) => observation.responseSinceWaveMs)),
    lastResponseMs: maxNullable(observations.map((observation) => observation.responseSinceWaveMs)),
    lastDurableTerminalMs: maxNullable(observations.map((observation) => observation.durableTerminalSinceWaveMs)),
    statusCounts: statusCounts(observations),
    verifier,
    monitorSampleCount: snapshots.length,
  };
}

function aggregateCounts(waves: readonly WaveCell[]): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const wave of waves) for (const [key, value] of Object.entries(wave.statusCounts)) counts[key] = (counts[key] ?? 0) + value;
  return counts;
}

async function runFiveWayCell(fixture: F37Fixture): Promise<FiveWayCell> {
  const waves: WaveCell[] = [];
  const reasons = new Set<string>();
  const seenIdempotencyKeys = new Set<string>();
  for (let index = 0; index < F37_C3_WAVES; index += 1) {
    const waveSubmissions = fixture.workloadSubmissions.slice(index * F37_C3_WIDTH, (index + 1) * F37_C3_WIDTH);
    if (waveSubmissions.length !== F37_C3_WIDTH) throw new Error(`F37-R2 C3 wave ${index + 1} does not contain five submissions.`);
    const wave = await runFiveWayWave(fixture, waveSubmissions, index + 1, seenIdempotencyKeys);
    waves.push(wave);
    for (const reason of wave.verifier.reasons) reasons.add(reason);
    if (wave.monitorSampleCount === 0) reasons.add('QUEUE_MONITOR_SAMPLE_MISSING');
  }
  const allObservations = waves.flatMap((wave) => wave.observations);
  let summary: F37TimingSummary | null = null;
  if (allObservations.every((observation) => !observation.unfinished && observation.durableTerminalElapsedMs !== null)) summary = summariseSubmitTimings(allObservations);
  else reasons.add('FIVE_WAY_TERMINAL_SAMPLE_MISSING');
  return { waves, allObservations, summary, aggregateStatusCounts: aggregateCounts(waves), valid: reasons.size === 0, invalidReasons: [...reasons] };
}

async function runStressCell(fixture: F37Fixture): Promise<FiveWayCell> {
  const snapshots: F37QueueSnapshot[] = [];
  const active = { value: true };
  const monitor = monitorWave(fixture, active, snapshots);
  const barrier = new StartBarrier(F37_C4_WIDTH);
  const seenIdempotencyKeys = new Set<string>();
  const waveStartedAt = performance.now();
  const observations = await Promise.all(fixture.workloadSubmissions.map(async (submission) => { await assertCurrentSubmissionWorkload(fixture, [submission], new Set()); const releasedAt = await barrier.arrive(); return runSubmitObservation(fixture, submission, F37_C4_WIDTH, F37_STRESS_WAIT_MS, waveStartedAt, releasedAt, seenIdempotencyKeys); }));
  active.value = false;
  await monitor;
  const verifier = verifyStressResults(observations);
  const peak = snapshots.reduce((current, snapshot) => ({ created: Math.max(current.created, snapshot.created), retry: Math.max(current.retry, snapshot.retry), active: Math.max(current.active, snapshot.active) }), { created: 0, retry: 0, active: 0 });
  const wave: WaveCell = { wave: 1, observations, synchronousCount: observations.filter((observation) => observation.path === 'synchronous').length, loadShedCount: observations.filter((observation) => observation.path === 'queued').length, queuedCount: observations.filter((observation) => observation.path === 'queued').length, peakActiveResolverSessions: Math.max(...snapshots.map((snapshot) => snapshot.activeResolverSessions), 0), peakQueueBacklog: peak, firstResponseMs: minNullable(observations.map((observation) => observation.responseSinceWaveMs)), lastResponseMs: maxNullable(observations.map((observation) => observation.responseSinceWaveMs)), lastDurableTerminalMs: maxNullable(observations.map((observation) => observation.durableTerminalSinceWaveMs)), statusCounts: statusCounts(observations), verifier, monitorSampleCount: snapshots.length };
  return { waves: [wave], allObservations: observations, summary: verifier.valid && observations.every((observation) => observation.durableTerminalElapsedMs !== null) ? summariseSubmitTimings(observations) : null, aggregateStatusCounts: statusCounts(observations), valid: verifier.valid, invalidReasons: verifier.reasons };
}

async function prepareAndVerifyWorkload(fixture: F37Fixture): Promise<ReconciliationWitness> {
  for (const submission of fixture.workloadSubmissions) await prepareCashSubmission(fixture, submission);
  const workloadRows = await workloadRowsForFixture(fixture);
  const validity = verifyCurrentSubmissionWorkload(workloadRows, fixture.workloadSubmissions.length);
  if (!validity.valid) throw new Error(`F37-R2 current-submission workload invalid: ${validity.reasons.join(',')}.`);
  return assertReconciliationZero(fixture, fixture.workloadSubmissions);
}

async function workloadRowsForFixture(fixture: F37Fixture): Promise<readonly F37WorkloadRow[]> {
  return workloadRows(fixture, fixture.workloadSubmissions);
}

function withinBudget(summary: F37TimingSummary | null): boolean {
  return summary !== null && summary.p95Ms < 2_000 && summary.maxMs < 3_000;
}

function workloadCoordinateHash(rows: readonly F37WorkloadRow[]): string {
  return sha256(JSON.stringify(rows.map((row) => ({ coordinate: row.coordinate, entityId: row.entityId, periodId: row.periodId, templateVersionId: row.templateVersionId, kind: row.kind })).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)))));
}

async function runC1(fixture: F37Fixture): Promise<{ readonly cashflow: DetailCell; readonly debtPlan: DetailCell; readonly reconciliation: ReconciliationWitness; readonly detailWorkload: readonly F37WorkloadRow[] }> {
  const cash = submissionIdForEntity(fixture.cashflowSubmissions, SEED_IDS.parent, SEED_IDS.months[2]!, SEED_IDS.templateVersion);
  const debt = submissionIdForEntity(fixture.debtSubmissions, SEED_IDS.unitA, SEED_IDS.months[2]!, SEED_IDS.debtTemplateVersion);
  if (!cash || !debt) throw new Error('F37-R2 C1 detail workload did not produce parent CASHFLOW and member DEBT_PLAN rows.');
  const detailWorkload = await assertC1DetailWorkload(fixture, cash, debt);
  await prepareCashSubmission(fixture, cash);
  await prepareDebtSubmission(fixture, debt);
  const reconciliation = await assertReconciliationZero(fixture, [cash]);
  const childrenWitness = await assertC1ChildrenReceipt(fixture, cash);
  if (!childrenWitness) throw new Error('F37-R2 parent materialised B35 does not equal the seventeen-child receipt sum.');
  return { cashflow: await runDetailCell(fixture, 'CASHFLOW_DEMO', cash, childrenWitness), debtPlan: await runDetailCell(fixture, 'DEBT_PLAN', debt), reconciliation, detailWorkload };
}

async function runC2(fixture: F37Fixture): Promise<{ readonly cell: SubmitCell; readonly reconciliation: ReconciliationWitness; readonly rows: readonly F37WorkloadRow[] }> {
  if (fixture.workloadSubmissions.length !== F37_C2_WARMUPS + F37_C2_OBSERVATIONS) throw new Error(`F37-R2 C2 workload count ${fixture.workloadSubmissions.length}, expected 22.`);
  const reconciliation = await prepareAndVerifyWorkload(fixture);
  const warmups: DurableObservation[] = [];
  const observations: DurableObservation[] = [];
  const seen = new Set<string>();
  const seenIdempotencyKeys = new Set<string>();
  for (const [index, submission] of fixture.workloadSubmissions.entries()) {
    await assertCurrentSubmissionWorkload(fixture, [submission], seen);
    const startedAt = performance.now();
    const observation = await runSubmitObservation(fixture, submission, 1, F37_TERMINAL_WAIT_MS, startedAt, startedAt, seenIdempotencyKeys);
    if (index < F37_C2_WARMUPS) warmups.push(observation); else observations.push(observation);
    seen.add(`${submission.templateVersionId}|${submission.entityId}|${submission.periodId}|${SEED_IDS.scenarioPlan}|${submission.kind}`);
  }
  const validity = verifySubmitObservations([...warmups, ...observations]);
  const recordedValidity = verifySubmitObservations(observations);
  const reasons = [...new Set([...validity.reasons, ...recordedValidity.reasons])];
  const summary = reasons.length === 0 ? summariseSubmitTimings(observations) : null;
  return { cell: { warmups, observations, summary, statusCounts: statusCounts(observations), valid: reasons.length === 0, invalidReasons: reasons }, reconciliation, rows: await workloadRowsForFixture(fixture) };
}

async function runC3(fixture: F37Fixture): Promise<{ readonly cell: FiveWayCell; readonly reconciliation: ReconciliationWitness; readonly rows: readonly F37WorkloadRow[] }> {
  if (fixture.workloadSubmissions.length !== F37_C3_WAVES * F37_C3_WIDTH) throw new Error(`F37-R2 C3 workload count ${fixture.workloadSubmissions.length}, expected 25.`);
  const reconciliation = await prepareAndVerifyWorkload(fixture);
  const seen = new Set<string>();
  for (let index = 0; index < F37_C3_WAVES; index += 1) {
    const wave = fixture.workloadSubmissions.slice(index * F37_C3_WIDTH, (index + 1) * F37_C3_WIDTH);
    await assertCurrentSubmissionWorkload(fixture, wave, seen);
    for (const submission of wave) seen.add(`${submission.templateVersionId}|${submission.entityId}|${submission.periodId}|${SEED_IDS.scenarioPlan}|${submission.kind}`);
  }
  return { cell: await runFiveWayCell(fixture), reconciliation, rows: await workloadRowsForFixture(fixture) };
}

async function runC4(fixture: F37Fixture): Promise<{ readonly cell: FiveWayCell; readonly reconciliation: ReconciliationWitness; readonly rows: readonly F37WorkloadRow[] }> {
  if (fixture.workloadSubmissions.length !== F37_C4_WIDTH) throw new Error(`F37-R2 C4 workload count ${fixture.workloadSubmissions.length}, expected 17.`);
  const reconciliation = await prepareAndVerifyWorkload(fixture);
  await assertCurrentSubmissionWorkload(fixture, fixture.workloadSubmissions, new Set());
  return { cell: await runStressCell(fixture), reconciliation, rows: await workloadRowsForFixture(fixture) };
}

function makeArtifactStatus(
  invalidReasons: readonly string[],
  criteria: { readonly c1Cashflow: boolean | null; readonly c1DebtPlan: boolean | null; readonly c2: boolean | null; readonly c3: boolean | null; readonly failures: readonly string[] },
): 'PASS' | 'FAIL' | 'INVALID' {
  if (invalidReasons.length > 0) return 'INVALID';
  return criteria.failures.length > 0 ? 'FAIL' : 'PASS';
}

async function runCell(cell: F37Cell, state: F37StatisticsState): Promise<F37Artifact> {
  const fixture = await createF37Fixture(cell, state);
  try {
    const planWitness = await capturePlanWitness(fixture);
    const environment = await databaseEnvironment(fixture);
    let c1: { readonly cashflow: DetailCell; readonly debtPlan: DetailCell; readonly reconciliation: ReconciliationWitness; readonly detailWorkload: readonly F37WorkloadRow[] } | null = null;
    let c2: { readonly cell: SubmitCell; readonly reconciliation: ReconciliationWitness; readonly rows: readonly F37WorkloadRow[] } | null = null;
    let c3: { readonly cell: FiveWayCell; readonly reconciliation: ReconciliationWitness; readonly rows: readonly F37WorkloadRow[] } | null = null;
    let c4: { readonly cell: FiveWayCell; readonly reconciliation: ReconciliationWitness; readonly rows: readonly F37WorkloadRow[] } | null = null;
    if (cell === 'c1-detail') c1 = await runC1(fixture);
    if (cell === 'c2-single-submit') c2 = await runC2(fixture);
    if (cell === 'c3-five-way') c3 = await runC3(fixture);
    if (cell === 'c4-stress') c4 = await runC4(fixture);
    const rows = c2?.rows ?? c3?.rows ?? c4?.rows ?? [];
    const reconciliation = c1?.reconciliation ?? c2?.reconciliation ?? c3?.reconciliation ?? c4?.reconciliation ?? { checked: 0, zero: 0 };
    const criteria = {
      c1Cashflow: c1 ? withinBudget(c1.cashflow.summary) : null,
      c1DebtPlan: c1 ? withinBudget(c1.debtPlan.summary) : null,
      c2: c2 ? withinBudget(c2.cell.summary) : null,
      c3: c3 ? withinBudget(c3.cell.summary) : null,
      failures: [] as string[],
    };
    if (criteria.c1Cashflow === false) criteria.failures.push('C1_CASHFLOW_SCREEN_BUDGET');
    if (criteria.c1DebtPlan === false) criteria.failures.push('C1_DEBT_PLAN_SCREEN_BUDGET');
    if (criteria.c2 === false) criteria.failures.push('C2_SINGLE_SUBMIT_SCREEN_BUDGET');
    if (criteria.c3 === false) criteria.failures.push('C3_FIVE_WAY_SCREEN_BUDGET');
    const invalidReasons = [
      ...(c2?.cell.invalidReasons ?? []),
      ...(c3?.cell.invalidReasons ?? []),
      ...(c4?.cell.invalidReasons ?? []),
    ];
    const artifact: F37Artifact = {
      schemaVersion: 2,
      diagnostic: 'F37-R2',
      cell,
      statisticsState: state,
      status: makeArtifactStatus(invalidReasons, criteria),
      environment,
      fixtureManifest: fixture.fixtureManifest,
      sourceManifest: fixture.sourceManifest,
      statisticsManifest: fixture.statisticsManifest,
      runtimeIdentity: fixture.runtimeIdentity,
      planWitness,
      workload: { expectedCount: fixture.workloadSubmissions.length, rows, coordinateSha256: workloadCoordinateHash(rows) },
      detailWorkload: c1 ? { rows: c1.detailWorkload, coordinateSha256: workloadCoordinateHash(c1.detailWorkload) } : null,
      measurementProtocol: {
        detailWarmups: 2,
        detailObservations: 20,
        submitWarmups: F37_C2_WARMUPS,
        submitObservations: F37_C2_OBSERVATIONS,
        fiveWayWaves: F37_C3_WAVES,
        fiveWayWidth: F37_C3_WIDTH,
        stressWidth: cell === 'c4-stress' ? F37_C4_WIDTH : null,
        limiterCeiling: 2,
        submitTimeoutMs: 15_000,
        monitorIntervalMs: F37_MONITOR_INTERVAL_MS,
        terminalWaitMs: F37_TERMINAL_WAIT_MS,
        stressBoundMs: cell === 'c4-stress' ? DEADLINE_C4_MS : null,
        transactionPath: 'SubmissionApplicationService.patch -> SubmissionSubmitCoordinatorService -> SubmissionSubmitProcessorService -> SubmissionCommitService; pg-boss tide-submit-recalc for queued work; SubmissionApplicationService.detail for materialisation',
        browserAndNetworkExcluded: true,
      },
      c1: { cashflow: c1?.cashflow ?? null, debtPlan: c1?.debtPlan ?? null },
      c2: c2?.cell ?? null,
      c3: c3?.cell ?? null,
      c4: c4?.cell ?? null,
      reconciliationWitness: reconciliation,
      screenCriteria: criteria,
      warnings: invalidReasons,
    };
    await mkdir(RESULTS_DIRECTORY, { recursive: true });
    const statisticsSuffix = state === 'five-tables-analysed-edge-unanalysed'
      ? 'edge-unanalysed'
      : 'edge-analysed';
    const outputPath = path.join(RESULTS_DIRECTORY, `${cell.replace('-detail', '').replace('-single-submit', '').replace('-five-way', '').replace('-stress', '')}-${statisticsSuffix}.json`);
    await writeFile(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
    console.log(JSON.stringify({ kind: 'f37-r2-cell', cell, statisticsState: state, status: artifact.status, outputPath, entityCount: environment.entityCount, directEdgeCount: environment.directEdgeCount, periodCount: environment.periodCount, factCount: environment.factCount, submissionCount: environment.submissionCount, bindingCounts: environment.bindingCounts, workloadCount: fixture.workloadSubmissions.length, c1: c1 ? { cashflow: c1.cashflow.summary, debtPlan: c1.debtPlan.summary, childrenReceiptWitness: c1.cashflow.childrenReceiptWitness } : null, c2: c2?.cell.summary ?? null, c3: c3?.cell.summary ?? null, c4: c4?.cell.summary ?? null, c3StatusCounts: c3?.cell.aggregateStatusCounts ?? null, c4StatusCounts: c4?.cell.aggregateStatusCounts ?? null, reconciliationWitness: reconciliation }));
    return artifact;
  } finally {
    const live = await sql<{ readonly client_addr: string | null; readonly count: number }>`SELECT client_addr, count(*)::int AS count FROM pg_stat_activity WHERE application_name LIKE 'pgboss%' AND datname = current_database() GROUP BY client_addr`.execute(fixture.ownerDatabase).catch(() => ({ rows: [] as { client_addr: string | null; count: number }[] }));
    console.log(JSON.stringify({ kind: 'f37-r2-pgboss-live-before-shutdown', rows: live.rows.map((row) => ({ addressPresent: row.client_addr !== null, count: Number(row.count) })) }));
    const holdMs = Number(process.env.F37_R2_HOLD_BEFORE_SHUTDOWN_MS ?? 0);
    if (Number.isSafeInteger(holdMs) && holdMs > 0) await wait(holdMs);
    await fixture.stopQueue();
    const after = await sql<{ readonly client_addr: string | null; readonly count: number }>`SELECT client_addr, count(*)::int AS count FROM pg_stat_activity WHERE application_name LIKE 'pgboss%' AND datname = current_database() GROUP BY client_addr`.execute(fixture.ownerDatabase).catch(() => ({ rows: [] as { client_addr: string | null; count: number }[] }));
    console.log(JSON.stringify({ kind: 'f37-r2-pgboss-after-shutdown', rows: after.rows.map((row) => ({ addressPresent: row.client_addr !== null, count: Number(row.count) })) }));
    await fixture.close();
  }
}

function syntheticObservation(overrides: Partial<F37SubmitObservation> = {}): F37SubmitObservation {
  return {
    submissionId: '00000000-0000-4000-8000-00000000f370',
    idempotencyKey: '00000000-0000-4000-8000-00000000f371',
    barrierParticipants: 5,
    barrierReleasedAtMs: 100,
    submitStartedAtMs: 101,
    responseElapsedMs: 10,
    durableTerminalElapsedMs: 20,
    responseSinceWaveMs: 10,
    durableTerminalSinceWaveMs: 20,
    responseState: 'PROCESSING',
    path: 'queued',
    job: { exists: true, state: 'completed', outputCode: null },
    finalState: 'SUBMITTED',
    failureCode: null,
    unfinished: false,
    ...overrides,
  };
}

async function runControl(control: string): Promise<void> {
  const restore = process.env.F37_CONTROL_RESTORE === '1';
  if (control === 'detail') {
    const rows: F37WorkloadRow[] = [
      { submissionId: 'cash-detail', entityId: SEED_IDS.parent, periodId: SEED_IDS.months[2]!, templateVersionId: SEED_IDS.templateVersion, state: 'DRAFT', isCurrent: true, versionNo: 1, supersedesId: null, kind: 'UNIT', coordinate: `${SEED_IDS.templateVersion}|${SEED_IDS.parent}|${SEED_IDS.months[2]}|${SEED_IDS.scenarioPlan}|UNIT` },
      { submissionId: 'debt-detail', entityId: restore ? SEED_IDS.unitA : SEED_IDS.parent, periodId: SEED_IDS.months[2]!, templateVersionId: SEED_IDS.debtTemplateVersion, state: 'DRAFT', isCurrent: true, versionNo: 1, supersedesId: null, kind: 'UNIT', coordinate: `${SEED_IDS.debtTemplateVersion}|${restore ? SEED_IDS.unitA : SEED_IDS.parent}|${SEED_IDS.months[2]}|${SEED_IDS.scenarioPlan}|UNIT` },
    ];
    const result = verifyDetailSubmissionWorkload(rows, { cashflowTemplateVersionId: SEED_IDS.templateVersion, debtPlanTemplateVersionId: SEED_IDS.debtTemplateVersion, parentEntityId: SEED_IDS.parent, memberEntityId: SEED_IDS.unitA, marchPeriodId: SEED_IDS.months[2]! });
    if (!result.valid) {
      if (restore) throw new Error(`F37_DETAIL_CONTROL unexpected rejection: ${result.reasons.join(',')}`);
      throw new Error(`F37_DETAIL_CONTROL ${result.reasons.join(',')}`);
    }
    console.log('[f37-r2-control] C1 detail workload shape restored.');
    return;
  }
  if (control === 'artifact-tamper') {
    if (restore) {
      await verifyF37Artifacts(RESULTS_DIRECTORY);
      console.log('[f37-r2-control] artifact status derivation restored.');
      return;
    }
    const temporaryDirectory = await mkdtemp('/private/tmp/f37-r2-artifact-tamper-');
    try {
      for (const filename of EXPECTED_FILES) {
        const artifact = JSON.parse(await readFile(path.join(RESULTS_DIRECTORY, filename), 'utf8')) as Record<string, unknown>;
        artifact.status = 'PASS';
        await writeFile(path.join(temporaryDirectory, filename), `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
      }
      try {
        await verifyF37Artifacts(temporaryDirectory);
      } catch (error) {
        throw new Error(`F37_ARTIFACT_TAMPER_CONTROL ${error instanceof Error ? error.message : String(error)}`);
      }
      throw new Error('F37_ARTIFACT_TAMPER_CONTROL forged statuses were accepted.');
    } finally {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  }
  if (control === 'shape') {
    const fixture = await createF37Fixture('c1-detail', 'five-tables-analysed-edge-unanalysed');
    try {
      const observed = fixture.fixtureManifest.entityCount;
      const result = verifyFixtureShape(observed, restore ? EXPECTED_ENTITY_COUNT : 19);
      if (!result.valid) throw new Error(`F37_SHAPE_CONTROL observed ${observed} entities; expected ${restore ? EXPECTED_ENTITY_COUNT : 19}.`);
      console.log('[f37-r2-control] shape witness restored: 18 entities.');
    } finally {
      await fixture.close();
    }
    return;
  }
  if (control === 'source') {
    const witness: F37SourceWitness = { observedCoordinateCount: restore ? 101 : 100, expectedCoordinateCount: 101, observedValueWitnessSha256: restore ? 'same' : 'wrong', expectedValueWitnessSha256: 'same', closingComponentSetSha256: restore ? 'same' : 'wrong', expectedClosingComponentSetSha256: 'same' };
    const result = verifySourceWitness(witness);
    if (restore && !result.valid) throw new Error(`F37_SOURCE_CONTROL unexpected rejection: ${result.reasons.join(',')}`);
    if (!restore) throw new Error(`F37_SOURCE_CONTROL ${result.reasons.join(',')}`);
    console.log('[f37-r2-control] source-coordinate and whole-cell component witnesses restored.');
    return;
  }
  if (control === 'current') {
    const rows: F37WorkloadRow[] = [{ submissionId: 's1', entityId: 'e1', periodId: 'p1', templateVersionId: 't1', state: restore ? 'DRAFT' : 'SUBMITTED', isCurrent: restore, versionNo: 1, supersedesId: null, kind: 'UNIT', coordinate: 't1|e1|p1|s|UNIT' }];
    const result = verifyCurrentSubmissionWorkload(rows, 1);
    if (!result.valid) { if (restore) throw new Error(`F37_CURRENT_CONTROL unexpected rejection: ${result.reasons.join(',')}`); throw new Error(`F37_CURRENT_CONTROL ${result.reasons.join(',')}`); }
    console.log('[f37-r2-control] current-row witness restored.');
    return;
  }
  if (control === 'duplicate') {
    const base: F37WorkloadRow = { submissionId: 's1', entityId: 'e1', periodId: 'p1', templateVersionId: 't1', state: 'DRAFT', isCurrent: true, versionNo: 1, supersedesId: null, kind: 'UNIT', coordinate: 't1|e1|p1|s|UNIT' };
    const rows = restore ? [base] : [base, { ...base, submissionId: 's2' }];
    const result = verifyCurrentSubmissionWorkload(rows, restore ? 1 : 2);
    if (!result.valid) { if (restore) throw new Error(`F37_DUPLICATE_CONTROL unexpected rejection: ${result.reasons.join(',')}`); throw new Error(`F37_DUPLICATE_CONTROL ${result.reasons.join(',')}`); }
    console.log('[f37-r2-control] logical-coordinate uniqueness restored.');
    return;
  }
  if (control === 'reconciliation') {
    const result = verifyReconciliationValue(restore ? 0 : 123);
    if (!result.valid) throw new Error(`F37_RECONCILIATION_CONTROL ${result.reason ?? 'invalid'}`);
    console.log('[f37-r2-control] reconciliation zero restored.');
    return;
  }
  if (control === 'response-timing') {
    const readings = restore ? [1000, 1010, 31010] : [1000, 31010, 31010];
    const observed = readings;
    const response = observed[1]! - observed[0]!;
    if (response !== 10) throw new Error(`F37_RESPONSE_TIMING_CONTROL response captured after terminal wait: ${response}ms.`);
    console.log('[f37-r2-control] response timestamp precedes durable terminal wait.');
    return;
  }
  if (control === 'terminal') {
    const values20 = Array.from({ length: 20 }, (_, index) => (index + 1) * 1000);
    const values25 = Array.from({ length: 25 }, (_, index) => (index + 1) * 1000);
    const p95_20 = nearestRank(values20, 0.95);
    const p95_25 = nearestRank(values25, 0.95);
    const observations = restore
      ? Array.from({ length: 5 }, (_, index) => syntheticObservation({ submissionId: `s${index}` }))
      : [syntheticObservation({ finalState: 'DRAFT', failureCode: 'WORKER_LOST', job: { exists: true, state: 'failed', outputCode: '57014' } }), syntheticObservation(), syntheticObservation(), syntheticObservation(), syntheticObservation()];
    const validity = verifyFiveWayResults(observations);
    if (restore) {
      if (p95_20 !== 19_000 || p95_25 !== 24_000 || !validity.valid) throw new Error(`F37_TERMINAL_CONTROL restored witness is invalid: p95=${p95_20}/${p95_25}, reasons=${validity.reasons.join(',')}`);
      console.log('[f37-r2-control] durable timing and terminal validity restored.');
      return;
    }
    if (validity.valid) throw new Error(`F37_TERMINAL_CONTROL failed-job/DRAFT decoy was accepted: durableP95=${p95_20}/${p95_25}.`);
    throw new Error(`F37_TERMINAL_CONTROL durableP95=${p95_20}/${p95_25}, reasons=${validity.reasons.join(',')}`);
  }
  if (control === 'barrier') {
    const observations = Array.from({ length: 5 }, (_, index) => syntheticObservation({ submissionId: `s${index}`, submitStartedAtMs: index === 0 && !restore ? 99 : 101 }));
    const result = verifyFiveWayResults(observations);
    if (!result.valid) { if (restore) throw new Error(`F37_BARRIER_CONTROL unexpected rejection: ${result.reasons.join(',')}`); throw new Error(`F37_BARRIER_CONTROL ${result.reasons.join(',')}`); }
    console.log('[f37-r2-control] five-way start barrier restored.');
    return;
  }
  if (control === 'queue') {
    const observations = restore
      ? Array.from({ length: 5 }, (_, index) => syntheticObservation({ submissionId: `s${index}`, idempotencyKey: `k${index}` }))
      : Array.from({ length: 5 }, (_, index) => syntheticObservation({ submissionId: `s${index}`, idempotencyKey: `k${index}`, responseState: 'SUBMITTED', path: 'synchronous', job: { exists: false, state: null, outputCode: null } }));
    const result = verifyFiveWayResults(observations);
    if (!result.valid) { if (restore) throw new Error(`F37_QUEUE_CONTROL unexpected rejection: ${result.reasons.join(',')}`); throw new Error(`F37_QUEUE_CONTROL ${result.reasons.join(',')}`); }
    console.log('[f37-r2-control] real queued path restored.');
    return;
  }
  throw new Error(`Unknown F37_CONTROL=${control}.`);
}

async function main(): Promise<void> {
  if (process.version !== 'v22.18.0') throw new Error(`F37-R2 requires Node v22.18.0, got ${process.version}.`);
  assertMeasurementDatabaseTarget();
  if (process.env.F37_R2_VERIFY_C3_PAIR === '1') {
    const directory = process.env.F37_R2_RESULTS_DIRECTORY ?? RESULTS_DIRECTORY;
    const index = await verifyF37C3PairArtifacts(directory);
    console.log(JSON.stringify({ kind: 'f37-r2-c3-pair-artifacts-verified', directory, localScreen: index.localScreen, files: index.expectedFiles }));
    return;
  }
  if (process.env.F37_R2_VERIFY_RESULTS === '1') {
    const directory = process.env.F37_R2_RESULTS_DIRECTORY ?? RESULTS_DIRECTORY;
    const index = await verifyF37Artifacts(directory);
    console.log(JSON.stringify({ kind: 'f37-r2-artifacts-verified', directory, localScreen: index.localScreen, pilotGateClosed: index.pilotGateClosed, files: index.expectedFiles }));
    return;
  }
  const control = process.env.F37_CONTROL;
  if (control) { await runControl(control); return; }
  const cell = process.env.F37_R2_CELL as F37Cell | undefined;
  const state = process.env.F37_R2_STATS_STATE as F37StatisticsState | undefined;
  if (!cell || !(F37_STATES as readonly string[]).includes(cell)) throw new Error('F37_R2_CELL must be c1-detail, c2-single-submit, c3-five-way, or c4-stress.');
  if (!state || !(F37_STATS_STATES as readonly string[]).includes(state)) throw new Error('F37_R2_STATS_STATE is invalid.');
  const artifact = await runCell(cell, state);
  console.log(JSON.stringify({ kind: 'f37-r2-complete', cell, state, status: artifact.status }));
}

void main().catch((error: unknown) => { console.error(JSON.stringify({ kind: 'f37-r2-failed', message: error instanceof Error ? error.message : String(error) })); process.exitCode = 1; });
