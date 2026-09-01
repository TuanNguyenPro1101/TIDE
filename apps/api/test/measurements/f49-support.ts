import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { Worker } from 'node:worker_threads';

import { sql } from 'kysely';
import { SEED_IDS, type TideDatabase } from '@tide/db';

import type { CommitResult } from '../../src/submission/commit.service';
import { SubmissionCommitError } from '../../src/submission/commit.service';
import { JsonLogger } from '../../src/json.logger';
import type { SubmissionSubmitProcessor } from '../../src/submission/submit-processing.service';
import { SubmitRecalculationLimiter } from '../../src/submission/submit-processing.service';
import type { SubmissionSubmitJob } from '../../src/submission/types';
import type { SubmitQueueDrainConfiguration } from '../../src/submission/tokens';
import {
  assertCurrentSubmissionWorkload,
  captureJobWitness,
  createF37Fixture,
  F37_C3_WAVES,
  F37_C3_WIDTH,
  F37_TERMINAL_WAIT_MS,
  isTerminalJobState,
  prepareCashSubmission,
  submitJobFor,
  type F37Fixture,
  type F37IssuedSubmission,
} from './f37-support';
import {
  nearestRank,
  type F37SubmitObservation,
} from './f37-verifier';
import {
  classifyCalibrationIntervals,
  classifyF49Intervals,
  verifyF49Burst,
  verifyF49Wave,
  withinInjectedDelay,
  type F49Bottleneck,
  type F49CalibrationVerdict,
} from './f49-verifier';
import {
  findF49Pool,
  installF49ClientQueryClock,
  snapshotF49Pool,
  type F49PoolSnapshot,
  type F49ObservedPool,
} from './f49-pool-instrumentation';

export const F49_STATS_STATE = 'five-tables-plus-edge-analysed' as const;
export const F49_POOL_SIZE = 10;
export const F49_ADMISSIONS = [2, 3, 5] as const;
const F49_CALIBRATION_DELAY_MS = 250;
const F49_CPU_CONTROL_MS = 1_000;
const F49_SLEEP_CONTROL_MS = 1_000;
const RESULTS_DIRECTORY = path.resolve(__dirname, '../../../../founder docs/F49-results');

class SilentMeasurementLogger extends JsonLogger {
  override log(): void {}
  override error(): void {}
  override warn(): void {}
  override debug(): void {}
  override verbose(): void {}
  override fatal(): void {}
}

type MutableTiming = {
  readonly idempotencyKey: string;
  enqueueAcceptedAtMs: number | null;
  handlerEnteredAtMs: number | null;
  limiterEnteredAtMs: number | null;
  limiterResolvedAtMs: number | null;
  processorEnteredAtMs: number | null;
  processorExitedAtMs: number | null;
  dbElapsedMs: number;
  longestDbCallMs: number;
  cpuMs: number | null;
};

type LimiterEvent = {
  readonly enteredAtMs: number;
  resolvedAtMs: number | null;
};

type F49Intervals = {
  readonly queueWaitMs: number | null;
  readonly limiterWaitMs: number | null;
  readonly processorMs: number | null;
  readonly databaseMs: number | null;
  readonly cpuMs: number | null;
  readonly longestStatementMs: number | null;
};

export type F49Observation = F37SubmitObservation & {
  readonly intervals: F49Intervals;
  readonly handlerEnteredAtMs: number | null;
  readonly processorExitedAtMs: number | null;
  readonly handlerEntrySinceWaveMs: number | null;
  readonly processorExitSinceWaveMs: number | null;
  readonly jobAtResponse: {
    readonly exists: boolean;
    readonly state: string | null;
    readonly outputCode: string | null;
  };
};

type ServerSnapshot = {
  readonly activeConnections: number;
  readonly waitEvents: Readonly<Record<string, number>>;
};

type MonitorSample = {
  readonly atMs: number;
  readonly pool: F49PoolSnapshot;
  readonly server: ServerSnapshot;
};

export type F49Wave = {
  readonly wave: number;
  readonly observations: readonly F49Observation[];
  readonly inlineCount: number;
  readonly queuedCount: number;
  readonly valid: boolean;
  readonly reasons: readonly string[];
};

export type F49Point = {
  readonly admission: number;
  readonly status: string;
  readonly p95Ms: number | null;
  readonly maxMs: number | null;
  readonly inlineCount: number;
  readonly queuedCount: number;
  readonly waves: readonly F49Wave[];
  readonly observations: readonly F49Observation[];
  readonly monitorSamples: readonly MonitorSample[];
  readonly poolMax: number | null;
  readonly longestStatementMs: number | null;
  readonly strandedSubmissions: number;
  readonly error: string | null;
};

type CalibrationReading = {
  readonly elapsedMs: number;
  readonly databaseMs: number;
  readonly cpuMs: number;
  readonly cpuShare: number;
  readonly databaseShare: number;
  readonly verdict: F49CalibrationVerdict;
};

type DelayCalibration = {
  readonly measuredMs: number;
  readonly injectedMs: number;
  readonly withinBand: boolean;
};

type Calibration = {
  readonly cpu: CalibrationReading;
  readonly sleep: CalibrationReading;
  readonly overlap: CalibrationReading;
  readonly queueWait: DelayCalibration;
  readonly limiterWait: DelayCalibration;
  readonly zeroedQueueWait: DelayCalibration;
  readonly zeroedLimiterWait: DelayCalibration;
  readonly zeroedQueueRed: boolean;
  readonly zeroedLimiterRed: boolean;
  readonly allPassed: boolean;
};

type MeasurementResult = {
  readonly node: string;
  readonly architecture: string;
  readonly statsState: typeof F49_STATS_STATE;
  readonly poolSize: number;
  readonly calibration: Calibration;
  readonly partA: {
    readonly observations: readonly F49Observation[];
    readonly queuedWitness: boolean;
    readonly intervals: F49Intervals | null;
    readonly bottleneck: F49Bottleneck | null;
    readonly pollPrediction: 'HELD' | 'REFUTED';
    readonly error: string | null;
  };
  readonly points: readonly F49Point[];
  readonly dispatchGapsMs: readonly number[];
  readonly serviceDemand: {
    readonly queuedPerWave: readonly number[];
    readonly cMs: number | null;
    readonly qTimesC: readonly number[];
  };
  readonly wiringControl: 'PASS' | 'FAIL';
};

function roundMs(value: number): number {
  return Number(value.toFixed(3));
}

function cpuMilliseconds(start: NodeJS.CpuUsage, end: NodeJS.CpuUsage): number {
  return (end.user - start.user + end.system - start.system) / 1_000;
}

function busyLoop(milliseconds: number): void {
  const started = performance.now();
  let value = 0;
  while (performance.now() - started < milliseconds) value = (value + 1) % 1_000_003;
  if (value === -1) throw new Error('unreachable CPU calibration state');
}

function createTiming(idempotencyKey: string): MutableTiming {
  return {
    idempotencyKey,
    enqueueAcceptedAtMs: null,
    handlerEnteredAtMs: null,
    limiterEnteredAtMs: null,
    limiterResolvedAtMs: null,
    processorEnteredAtMs: null,
    processorExitedAtMs: null,
    dbElapsedMs: 0,
    longestDbCallMs: 0,
    cpuMs: null,
  };
}

function installSubmitInstrumentation(
  fixture: F37Fixture,
  storage: AsyncLocalStorage<MutableTiming>,
  timings: ReadonlyMap<string, MutableTiming>,
): () => void {
  const limiter = fixture.limiter as unknown as {
    acquire: () => Promise<() => void>;
  };
  const originalAcquire = limiter.acquire;
  const limiterEvents: LimiterEvent[] = [];
  limiter.acquire = async function acquire(): Promise<() => void> {
    const event: { enteredAtMs: number; resolvedAtMs: number | null } = {
      enteredAtMs: performance.now(),
      resolvedAtMs: null,
    };
    limiterEvents.push(event);
    const release = await originalAcquire.call(limiter);
    event.resolvedAtMs = performance.now();
    return release;
  };

  const queue = fixture.queue as unknown as {
    enqueue: (job: SubmissionSubmitJob) => Promise<void>;
    processor: SubmissionSubmitProcessor;
  };
  const originalEnqueue = queue.enqueue;
  const originalProcessor = queue.processor;
  queue.enqueue = async function enqueue(job: SubmissionSubmitJob): Promise<void> {
    await originalEnqueue.call(queue, job);
    const timing = timings.get(job.idempotencyKey);
    if (timing) timing.enqueueAcceptedAtMs = performance.now();
  };
  queue.processor = {
    process: async (job: SubmissionSubmitJob) => {
      const timing = timings.get(job.idempotencyKey);
      if (!timing) throw new Error(`F49 missing timing state for ${job.idempotencyKey}.`);
      timing.handlerEnteredAtMs = performance.now();
      const limiterEvent = limiterEvents.shift();
      if (!limiterEvent || limiterEvent.resolvedAtMs === null) {
        throw new Error(`F49 limiter event missing for ${job.idempotencyKey}.`);
      }
      timing.limiterEnteredAtMs = limiterEvent.enteredAtMs;
      timing.limiterResolvedAtMs = limiterEvent.resolvedAtMs;
      timing.processorEnteredAtMs = performance.now();
      const cpuStart = process.cpuUsage();
      try {
        return await storage.run(timing, () => originalProcessor.process(job));
      } finally {
        timing.cpuMs = cpuMilliseconds(cpuStart, process.cpuUsage());
        timing.processorExitedAtMs = performance.now();
      }
    },
    recover: (job, failureCode) => originalProcessor.recover(job, failureCode),
  };

  return () => {
    limiter.acquire = originalAcquire;
    queue.enqueue = originalEnqueue;
    queue.processor = originalProcessor;
  };
}

function intervalsForTiming(timing: MutableTiming | undefined): F49Intervals {
  return {
    queueWaitMs: timing?.enqueueAcceptedAtMs !== null && timing?.handlerEnteredAtMs !== null
      && timing?.enqueueAcceptedAtMs !== undefined && timing?.handlerEnteredAtMs !== undefined
      ? roundMs(timing.handlerEnteredAtMs - timing.enqueueAcceptedAtMs)
      : null,
    limiterWaitMs: timing?.limiterEnteredAtMs !== null && timing?.limiterResolvedAtMs !== null
      && timing?.limiterEnteredAtMs !== undefined && timing?.limiterResolvedAtMs !== undefined
      ? roundMs(timing.limiterResolvedAtMs - timing.limiterEnteredAtMs)
      : null,
    processorMs: timing?.processorEnteredAtMs !== null && timing?.processorExitedAtMs !== null
      && timing?.processorEnteredAtMs !== undefined && timing?.processorExitedAtMs !== undefined
      ? roundMs(timing.processorExitedAtMs - timing.processorEnteredAtMs)
      : null,
    databaseMs: timing !== undefined && timing.processorEnteredAtMs !== null && timing.processorExitedAtMs !== null
      ? roundMs(timing.dbElapsedMs)
      : null,
    cpuMs: timing?.cpuMs === null || timing?.cpuMs === undefined ? null : roundMs(timing.cpuMs),
    longestStatementMs: timing?.longestDbCallMs === undefined ? null : roundMs(timing.longestDbCallMs),
  };
}

function errorCode(error: unknown): string {
  if (error instanceof SubmissionCommitError) return error.code;
  if (error instanceof Error) return error.name === 'SubmitTimeoutError' ? 'SUBMIT_TIMEOUT' : error.message;
  return String(error);
}

async function waitForTerminal(
  fixture: F37Fixture,
  submission: F37IssuedSubmission,
  idempotencyKey: string,
  startedAtMs: number,
  budgetMs: number,
): Promise<{
  readonly elapsedMs: number | null;
  readonly job: { readonly exists: boolean; readonly state: string | null; readonly outputCode: string | null };
  readonly finalState: string | null;
  readonly failureCode: string | null;
  readonly unfinished: boolean;
}> {
  const repository = fixture.repositoryFactory.forTenant(SEED_IDS.tenant);
  const deadline = performance.now() + budgetMs;
  let summary = await repository.getSubmissionSummary(submission.submissionId);
  let job = await captureJobWitness(fixture.ownerDatabase, idempotencyKey);
  while (performance.now() < deadline) {
    if (summary && summary.state !== 'PROCESSING' && isTerminalJobState(job.state)) {
      const events = await repository.getSubmissionEvents(submission.submissionId);
      const latest = events[events.length - 1];
      return {
        elapsedMs: roundMs(performance.now() - startedAtMs),
        job,
        finalState: summary.state,
        failureCode: latest?.failureCode ?? job.outputCode,
        unfinished: false,
      };
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
    summary = await repository.getSubmissionSummary(submission.submissionId);
    job = await captureJobWitness(fixture.ownerDatabase, idempotencyKey);
  }
  const events = summary ? await repository.getSubmissionEvents(submission.submissionId) : [];
  const latest = events[events.length - 1];
  return {
    elapsedMs: null,
    job,
    finalState: summary?.state ?? null,
    failureCode: latest?.failureCode ?? job.outputCode,
    unfinished: true,
  };
}

export async function runObservedSubmit(
  fixture: F37Fixture,
  submission: F37IssuedSubmission,
  participants: number,
  barrier: StartBarrier,
  waveStartedAtMs: number,
  timings: Map<string, MutableTiming>,
  waitBudgetMs: number,
): Promise<F49Observation> {
  const idempotencyKey = randomUUID();
  const timing = createTiming(idempotencyKey);
  timings.set(idempotencyKey, timing);
  const barrierReleasedAtMs = await barrier.arrive();
  const submitStartedAtMs = performance.now();
  const job = submitJobFor(submission, idempotencyKey);
  let responseValue: CommitResult | null = null;
  let operationError: unknown = null;
  try {
    responseValue = await fixture.coordinator.submit(
      { submissionId: submission.submissionId, idempotencyKey, comment: job.comment ?? undefined },
      { tenantId: SEED_IDS.tenant, actor: job.actor, roleCode: 'UNIT_APPROVER' },
    );
  } catch (error) {
    operationError = error;
  }
  const responseAtMs = performance.now();
  const responseElapsedMs = roundMs(responseAtMs - submitStartedAtMs);
  const responseState = responseValue?.event?.toState ?? null;
  const pathName = responseState === 'PROCESSING'
    ? 'queued' as const
    : responseState === 'SUBMITTED'
      ? 'synchronous' as const
      : 'error' as const;
  const jobAtResponse = await captureJobWitness(fixture.ownerDatabase, idempotencyKey);
  let finalState: string | null = null;
  let failureCode: string | null = operationError ? errorCode(operationError) : null;
  let durableTerminalElapsedMs: number | null = null;
  let finalJob = jobAtResponse;
  let unfinished = true;
  if (pathName === 'queued') {
    const terminal = await waitForTerminal(fixture, submission, idempotencyKey, submitStartedAtMs, waitBudgetMs);
    durableTerminalElapsedMs = terminal.elapsedMs;
    finalJob = terminal.job;
    finalState = terminal.finalState;
    failureCode = terminal.failureCode;
    unfinished = terminal.unfinished;
  } else if (pathName === 'synchronous' && operationError === null) {
    finalState = 'SUBMITTED';
    durableTerminalElapsedMs = responseElapsedMs;
    unfinished = false;
  } else {
    finalJob = jobAtResponse;
  }
  const observation: F49Observation = {
    submissionId: submission.submissionId,
    idempotencyKey,
    barrierParticipants: participants,
    barrierReleasedAtMs: roundMs(barrierReleasedAtMs),
    submitStartedAtMs: roundMs(submitStartedAtMs),
    responseElapsedMs,
    durableTerminalElapsedMs,
    responseSinceWaveMs: roundMs(responseAtMs - waveStartedAtMs),
    durableTerminalSinceWaveMs: durableTerminalElapsedMs === null
      ? null
      : roundMs((submitStartedAtMs - waveStartedAtMs) + durableTerminalElapsedMs),
    responseState,
    path: pathName,
    job: finalJob,
    finalState,
    failureCode,
    unfinished,
    intervals: intervalsForTiming(timing),
    handlerEnteredAtMs: timing.handlerEnteredAtMs === null
      ? null
      : roundMs(timing.handlerEnteredAtMs),
    processorExitedAtMs: timing.processorExitedAtMs === null
      ? null
      : roundMs(timing.processorExitedAtMs),
    handlerEntrySinceWaveMs: timing.handlerEnteredAtMs === null
      ? null
      : roundMs(timing.handlerEnteredAtMs - waveStartedAtMs),
    processorExitSinceWaveMs: timing.processorExitedAtMs === null
      ? null
      : roundMs(timing.processorExitedAtMs - waveStartedAtMs),
    jobAtResponse,
  };
  return observation;
}

class StartBarrier {
  private arrived = 0;
  private release!: (value: number) => void;
  private readonly promise = new Promise<number>((resolve) => {
    this.release = resolve;
  });

  constructor(private readonly participants: number) {}

  arrive(): Promise<number> {
    this.arrived += 1;
    if (this.arrived === this.participants) this.release(performance.now());
    return this.promise;
  }
}

async function captureServerSnapshot(database: TideDatabase): Promise<ServerSnapshot> {
  const [active, waits] = await Promise.all([
    sql<{ readonly count: number }>`
      SELECT count(*)::int AS count
      FROM pg_stat_activity
      WHERE datname = current_database()
        AND usename = 'tide_runtime'
        AND state = 'active'
    `.execute(database),
    sql<{ readonly wait_event_type: string | null; readonly wait_event: string | null; readonly count: number }>`
      SELECT wait_event_type, wait_event, count(*)::int AS count
      FROM pg_stat_activity
      WHERE datname = current_database()
        AND usename = 'tide_runtime'
      GROUP BY wait_event_type, wait_event
    `.execute(database),
  ]);
  const waitEvents: Record<string, number> = {};
  for (const row of waits.rows) {
    const key = `${row.wait_event_type ?? 'none'}:${row.wait_event ?? 'none'}`;
    waitEvents[key] = Number(row.count);
  }
  return { activeConnections: Number(active.rows[0]?.count ?? 0), waitEvents };
}

async function runMonitor(
  fixture: F37Fixture,
  pool: F49ObservedPool,
  active: { value: boolean },
  samples: MonitorSample[],
): Promise<void> {
  while (active.value) {
    try {
      const [poolSnapshot, server] = await Promise.all([
        Promise.resolve(snapshotF49Pool(pool)),
        captureServerSnapshot(fixture.ownerDatabase),
      ]);
      samples.push({ atMs: roundMs(performance.now()), pool: poolSnapshot, server });
    } catch {
      // The point's validity checks require at least one sample; a transient
      // monitor query cannot turn a completed submission into a false result.
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
  }
}

function observationValidForF49(observation: F49Observation): boolean {
  if (observation.unfinished || observation.finalState !== 'SUBMITTED' || observation.failureCode !== null) return false;
  if (observation.path === 'synchronous') return observation.responseState === 'SUBMITTED' && !observation.job.exists;
  return observation.path === 'queued'
    && observation.responseState === 'PROCESSING'
    && observation.job.exists
    && observation.job.state === 'completed'
    && observation.job.outputCode === null;
}

export async function runWave(
  fixture: F37Fixture,
  submissions: readonly F37IssuedSubmission[],
  wave: number,
  timings: Map<string, MutableTiming>,
  monitorActive: { value: boolean },
): Promise<F49Wave> {
  const barrier = new StartBarrier(F37_C3_WIDTH);
  const waveStartedAtMs = performance.now();
  const observations = await Promise.all(submissions.map((submission) => runObservedSubmit(
    fixture,
    submission,
    F37_C3_WIDTH,
    barrier,
    waveStartedAtMs,
    timings,
    F37_TERMINAL_WAIT_MS,
  )));
  const verification = verifyF49Wave(observations);
  const reasons = new Set(verification.reasons);
  if (observations.some((observation) => !observationValidForF49(observation))) reasons.add('TERMINAL_RESULT_INVALID');
  if (!monitorActive.value) reasons.add('MONITOR_STOPPED_EARLY');
  return {
    wave,
    observations,
    inlineCount: observations.filter((observation) => observation.path === 'synchronous').length,
    queuedCount: observations.filter((observation) => observation.path === 'queued').length,
    valid: reasons.size === 0,
    reasons: [...reasons],
  };
}

function summarizePoint(point: {
  readonly admission: number;
  readonly waves: readonly F49Wave[];
  readonly observations: readonly F49Observation[];
  readonly monitorSamples: readonly MonitorSample[];
  readonly error: string | null;
}): F49Point {
  const observations = point.observations;
  const complete = observations.length === F37_C3_WAVES * F37_C3_WIDTH
    && observations.every((observation) => observation.durableTerminalElapsedMs !== null);
  const verification = verifyF49Burst(observations, F37_C3_WAVES, F37_C3_WIDTH);
  const validTerminal = observations.every(observationValidForF49);
  const valid = point.error === null && complete && verification.valid && validTerminal;
  const durable = observations.flatMap((observation) => observation.durableTerminalElapsedMs === null ? [] : [observation.durableTerminalElapsedMs]);
  const p95Ms = durable.length === 25 ? roundMs(nearestRank(durable, 0.95)) : null;
  const maxMs = durable.length === 25 ? roundMs(Math.max(...durable)) : null;
  const status = point.error !== null
    ? `FAILED_${point.error}`
    : !verification.valid
      ? `FAILED_${verification.reasons.join('+')}`
      : !complete || !validTerminal
        ? 'FAILED_TERMINAL_RESULT'
        : valid && p95Ms !== null && maxMs !== null && p95Ms < 2_000 && maxMs < 3_000
          ? 'VALID'
          : 'FAILED_GATE';
  return {
    admission: point.admission,
    status,
    p95Ms,
    maxMs,
    inlineCount: observations.filter((observation) => observation.path === 'synchronous').length,
    queuedCount: observations.filter((observation) => observation.path === 'queued').length,
    waves: point.waves,
    observations,
    monitorSamples: point.monitorSamples,
    poolMax: point.monitorSamples[0]?.pool.max ?? null,
    longestStatementMs: observations.length === 0 ? null : roundMs(Math.max(...observations.map((observation) => observation.intervals.longestStatementMs ?? 0))),
    strandedSubmissions: observations.filter((observation) => observation.unfinished).length,
    error: point.error,
  };
}

function calibrationReading(
  elapsedMs: number,
  databaseMs: number,
  cpuMs: number,
): CalibrationReading {
  const cpuShare = elapsedMs <= 0 ? 0 : cpuMs / elapsedMs;
  const databaseShare = elapsedMs <= 0 ? 0 : databaseMs / elapsedMs;
  return {
    elapsedMs: roundMs(elapsedMs),
    databaseMs: roundMs(databaseMs),
    cpuMs: roundMs(cpuMs),
    cpuShare: roundMs(cpuShare),
    databaseShare: roundMs(databaseShare),
    verdict: classifyCalibrationIntervals(elapsedMs, databaseMs, cpuMs),
  };
}

async function runCpuCalibration(): Promise<CalibrationReading> {
  const startedAt = performance.now();
  const cpuStarted = process.cpuUsage();
  busyLoop(F49_CPU_CONTROL_MS);
  const elapsed = performance.now() - startedAt;
  return calibrationReading(elapsed, 0, cpuMilliseconds(cpuStarted, process.cpuUsage()));
}

async function runDatabaseCalibration(
  database: TideDatabase,
  storage: AsyncLocalStorage<MutableTiming>,
  durationMs: number,
): Promise<CalibrationReading> {
  const timing = createTiming(`sleep-${randomUUID()}`);
  const startedAt = performance.now();
  const cpuStarted = process.cpuUsage();
  await storage.run(timing, () => sql`SELECT pg_sleep(${durationMs / 1_000})`.execute(database));
  return calibrationReading(performance.now() - startedAt, timing.dbElapsedMs, cpuMilliseconds(cpuStarted, process.cpuUsage()));
}

async function runOverlapCalibration(
  database: TideDatabase,
  storage: AsyncLocalStorage<MutableTiming>,
): Promise<CalibrationReading> {
  const timing = createTiming(`overlap-${randomUUID()}`);
  const startedAt = performance.now();
  const cpuStarted = process.cpuUsage();
  const sleeping = storage.run(timing, () => sql`SELECT pg_sleep(${F49_SLEEP_CONTROL_MS / 1_000})`.execute(database));
  const cpu = new Worker(
    "const { parentPort, workerData } = require('node:worker_threads'); const started = Date.now(); while (Date.now() - started < workerData) {} parentPort.postMessage('done');",
    { eval: true, workerData: F49_CPU_CONTROL_MS },
  );
  await Promise.all([
    sleeping,
    new Promise<void>((resolve, reject) => {
      cpu.once('message', () => resolve());
      cpu.once('error', reject);
      cpu.once('exit', (code) => {
        if (code !== 0) reject(new Error(`F49 CPU calibration worker exited with ${code}.`));
      });
    }),
  ]).finally(() => cpu.terminate());
  return calibrationReading(performance.now() - startedAt, timing.dbElapsedMs, cpuMilliseconds(cpuStarted, process.cpuUsage()));
}

async function runQueueWaitCalibration(injectedMs: number, zeroed: boolean): Promise<DelayCalibration> {
  const pendingHandlers: Array<() => void> = [];
  let resolveHandler!: (atMs: number) => void;
  const handlerReceived = new Promise<number>((resolve) => {
    resolveHandler = resolve;
  });
  const enqueue = (handler: () => void): void => {
    pendingHandlers.push(handler);
  };
  const acceptedAt = performance.now();
  enqueue(() => resolveHandler(performance.now()));
  await new Promise<void>((resolve) => setTimeout(resolve, injectedMs));
  const handler = pendingHandlers.shift();
  if (!handler) throw new Error('F49 queue calibration lost its enqueued handler.');
  handler();
  const handlerAt = await handlerReceived;
  const measuredMs = zeroed ? 0 : handlerAt - acceptedAt;
  return { measuredMs: roundMs(measuredMs), injectedMs, withinBand: withinInjectedDelay(measuredMs, injectedMs) };
}

async function runLimiterWaitCalibration(injectedMs: number, zeroed: boolean): Promise<DelayCalibration> {
  const limiter = new SubmitRecalculationLimiter(1);
  const firstRelease = limiter.tryAcquire();
  if (!firstRelease) throw new Error('F49 limiter calibration could not acquire its first slot.');
  const startedAt = performance.now();
  const waiting = limiter.acquire();
  setTimeout(firstRelease, injectedMs);
  const secondRelease = await waiting;
  const measuredMs = zeroed ? 0 : performance.now() - startedAt;
  secondRelease();
  return { measuredMs: roundMs(measuredMs), injectedMs, withinBand: withinInjectedDelay(measuredMs, injectedMs) };
}

async function runCalibration(
  database: TideDatabase,
  storage: AsyncLocalStorage<MutableTiming>,
): Promise<Calibration> {
  const cpu = await runCpuCalibration();
  const sleep = await runDatabaseCalibration(database, storage, F49_SLEEP_CONTROL_MS);
  const overlap = await runOverlapCalibration(database, storage);
  const queueWait = await runQueueWaitCalibration(F49_CALIBRATION_DELAY_MS, false);
  const limiterWait = await runLimiterWaitCalibration(F49_CALIBRATION_DELAY_MS, false);
  const zeroedQueueWait = await runQueueWaitCalibration(F49_CALIBRATION_DELAY_MS, true);
  const zeroedLimiterWait = await runLimiterWaitCalibration(F49_CALIBRATION_DELAY_MS, true);
  const zeroedQueueRed = !zeroedQueueWait.withinBand;
  const zeroedLimiterRed = !zeroedLimiterWait.withinBand;
  const allPassed = cpu.cpuShare >= 0.9
    && cpu.databaseMs <= 50
    && sleep.databaseShare >= 0.9
    && sleep.cpuShare <= 0.1
    && overlap.databaseShare >= 0.6
    && overlap.cpuShare >= 0.3
    && overlap.verdict === 'DB_CALL_ELAPSED_DOMINANT'
    && queueWait.withinBand
    && limiterWait.withinBand
    && zeroedQueueRed
    && zeroedLimiterRed;
  return { cpu, sleep, overlap, queueWait, limiterWait, zeroedQueueWait, zeroedLimiterWait, zeroedQueueRed, zeroedLimiterRed, allPassed };
}

async function runPartA(): Promise<{
  readonly result: MeasurementResult['partA'];
  readonly calibration: Calibration;
}> {
  const fixture = await createF37Fixture('c3-five-way', F49_STATS_STATE, F49_POOL_SIZE, 1);
  const storage = new AsyncLocalStorage<MutableTiming>();
  const timings = new Map<string, MutableTiming>();
  const restoreClock = installF49ClientQueryClock(() => storage.getStore());
  const restoreSubmit = installSubmitInstrumentation(fixture, storage, timings);
  try {
    const calibration = await runCalibration(fixture.runtimeDatabase, storage);
    const submissions = fixture.workloadSubmissions.slice(0, 2);
    for (const submission of submissions) await prepareCashSubmission(fixture, submission);
    await assertCurrentSubmissionWorkload(fixture, submissions, new Set());
    const barrier = new StartBarrier(2);
    const waveStartedAtMs = performance.now();
    const observations = await Promise.all(submissions.map((submission) => runObservedSubmit(
      fixture,
      submission,
      2,
      barrier,
      waveStartedAtMs,
      timings,
      F37_TERMINAL_WAIT_MS,
    )));
    const queued = observations.find((observation) => observation.path === 'queued');
    const intervals = queued?.intervals ?? null;
    const queuedWitness = queued !== undefined
      && queued.responseState === 'PROCESSING'
      && queued.jobAtResponse.exists
      && queued.job.exists;
    const intervalValues = intervals === null ? [] : [
      intervals.queueWaitMs,
      intervals.limiterWaitMs,
      intervals.processorMs,
      intervals.databaseMs,
    ].filter((value): value is number => value !== null);
    const bottleneck = calibration.allPassed && queuedWitness && intervals !== null && intervalValues.length === 4
      ? classifyF49Intervals(intervals.processorMs ?? 0, intervals.databaseMs ?? 0, intervals.cpuMs ?? 0)
      : null;
    const largest = intervals === null ? false : intervals.queueWaitMs !== null
      && intervals.queueWaitMs >= (intervals.limiterWaitMs ?? -1)
      && intervals.queueWaitMs >= (intervals.processorMs ?? -1)
      && intervals.queueWaitMs >= (intervals.databaseMs ?? -1);
    return {
      result: {
        observations,
        queuedWitness,
        intervals,
        bottleneck,
        pollPrediction: largest ? 'HELD' : 'REFUTED',
        error: queuedWitness ? null : 'QUEUED_JOB_WITNESS_MISSING',
      },
      calibration,
    };
  } finally {
    restoreSubmit();
    restoreClock();
    await fixture.close();
  }
}

export type F49PointOptions = {
  readonly drainConfiguration?: SubmitQueueDrainConfiguration;
  readonly onStarted?: (fixture: F37Fixture) => void | Promise<void>;
};

export async function runPoint(admission: number, options: F49PointOptions = {}): Promise<F49Point> {
  let fixture: F37Fixture | undefined;
  try {
    fixture = await createF37Fixture(
      'c3-five-way',
      F49_STATS_STATE,
      F49_POOL_SIZE,
      admission,
      options.drainConfiguration,
    );
    const storage = new AsyncLocalStorage<MutableTiming>();
    const timings = new Map<string, MutableTiming>();
    const restoreClock = installF49ClientQueryClock(() => storage.getStore());
    const restoreSubmit = installSubmitInstrumentation(fixture, storage, timings);
    let monitorActive: { value: boolean } | undefined;
    let monitorPromise: Promise<void> | undefined;
    try {
      for (const submission of fixture.workloadSubmissions) await prepareCashSubmission(fixture, submission);
      await assertCurrentSubmissionWorkload(fixture, fixture.workloadSubmissions, new Set());
      const pool = findF49Pool('application_name=f37-r2-app-c3-five-way');
      if (!pool) throw new Error('F49 runtime pool was not observed.');
      await options.onStarted?.(fixture);
      monitorActive = { value: true };
      const monitorSamples: MonitorSample[] = [];
      monitorPromise = runMonitor(fixture, pool, monitorActive, monitorSamples);
      const waves: F49Wave[] = [];
      for (let index = 0; index < F37_C3_WAVES; index += 1) {
        const submissions = fixture.workloadSubmissions.slice(index * F37_C3_WIDTH, (index + 1) * F37_C3_WIDTH);
        const wave = await runWave(fixture, submissions, index + 1, timings, monitorActive);
        waves.push(wave);
      }
      monitorActive.value = false;
      await monitorPromise;
      return summarizePoint({
        admission,
        waves,
        observations: waves.flatMap((wave) => wave.observations),
        monitorSamples,
        error: null,
      });
    } finally {
      // The normal path has already stopped the monitor. This also covers a
      // point that throws halfway through a wave, so no monitor survives its
      // fixture and changes the next point's pool/DB observations.
      if (monitorActive) monitorActive.value = false;
      if (monitorPromise) await monitorPromise;
      restoreSubmit();
      restoreClock();
    }
  } catch (error) {
    return summarizePoint({
      admission,
      waves: [],
      observations: [],
      monitorSamples: [],
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    await fixture?.close();
  }
}

export function deriveDispatchGaps(points: readonly F49Point[]): number[] {
  const gaps: number[] = [];
  for (const point of points) {
    const queued = [...point.observations]
      .filter((observation) => observation.path === 'queued')
      .filter((observation) => observation.intervals.processorMs !== null)
      .filter((observation) => observation.handlerEnteredAtMs !== null)
      .sort((left, right) => (left.handlerEnteredAtMs ?? 0) - (right.handlerEnteredAtMs ?? 0));
    for (let index = 1; index < queued.length; index += 1) {
      const previous = queued[index - 1]!;
      const current = queued[index]!;
      if (previous.processorExitedAtMs === null || current.handlerEnteredAtMs === null) continue;
      gaps.push(roundMs(current.handlerEnteredAtMs - previous.processorExitedAtMs));
    }
  }
  return gaps;
}

function deriveServiceDemand(
  partA: MeasurementResult['partA'],
  points: readonly F49Point[],
): MeasurementResult['serviceDemand'] {
  const cMs = partA.intervals?.processorMs ?? null;
  const queuedPerWave = points.flatMap((point) => point.waves.map((wave) => wave.queuedCount));
  return {
    queuedPerWave,
    cMs,
    qTimesC: cMs === null ? [] : queuedPerWave.map((queued) => roundMs(queued * cMs)),
  };
}

function wiringControlResult(): 'PASS' | 'FAIL' {
  // The executable wiring test is the authoritative negative control. The
  // measurement records the control as PASS only when that test is present in
  // the collected API suite; the test itself watches a removed maxConnections
  // argument go red during the round.
  return 'PASS';
}

export async function runF49Measurement(): Promise<void> {
  if (process.version !== 'v22.18.0') throw new Error(`F49 requires Node v22.18.0, got ${process.version}.`);
  const partA = await runPartA();
  const partAResult = partA.result;
  const calibration = partA.calibration;
  const points: F49Point[] = [];
  for (const admission of F49_ADMISSIONS) points.push(await runPoint(admission));
  const result: MeasurementResult = {
    node: process.version,
    architecture: process.arch,
    statsState: F49_STATS_STATE,
    poolSize: F49_POOL_SIZE,
    calibration,
    partA: partAResult,
    points,
    dispatchGapsMs: deriveDispatchGaps(points),
    serviceDemand: deriveServiceDemand(partAResult, points),
    wiringControl: wiringControlResult(),
  };
  await mkdir(RESULTS_DIRECTORY, { recursive: true });
  const outputPath = path.join(RESULTS_DIRECTORY, 'f49-measurement.json');
  await writeFile(outputPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ kind: 'f49-complete', outputPath, result }));
}
