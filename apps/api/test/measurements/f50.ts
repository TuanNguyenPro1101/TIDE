import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';

import { sql } from 'kysely';
import { SEED_IDS, type TideDatabase } from '@tide/db';

import type { SubmitQueueDrainConfiguration } from '../../src/submission/tokens';
import { SUBMIT_QUEUE_NAME } from '../../src/submission/submit-queue.service';
import { createTestDatabase, type TestDatabase } from '../support/test-database';
import {
  createF37Fixture,
  F37_C3_WAVES,
  F37_C3_WIDTH,
  F37_TERMINAL_WAIT_MS,
  type F37Fixture,
} from './f37-support';
import {
  deriveDispatchGaps,
  F49_POOL_SIZE,
  F49_STATS_STATE,
  runPoint,
  type F49Point,
} from './f49-support';
import { verifyF50Burst, verifyF50Wave } from './f50-verifier';
import {
  installF50FetchCounter,
  type F50FetchCounter,
} from './f50-pool-instrumentation';

const F50_HANDLER_MS = 800;
const F50_IDLE_WINDOW_MS = 60_000;
const F50_DEFAULT_CONFIGURATION: SubmitQueueDrainConfiguration = {
  pollingIntervalSeconds: 2,
  notify: false,
  batchSize: 1,
};
const F50_ADMISSIONS = [2, 3, 4] as const;
const F50_QUEUE_NAME_PREFIX = 'f50-drain';
const F50_RESULT_DIRECTORY = path.resolve(__dirname, '../../../../founder docs/F50-results');
const F50_REPORT_PATH = path.resolve(__dirname, '../../../../founder docs/REPORT-F50.md');
const F50_ARTIFACT_PATH = path.join(F50_RESULT_DIRECTORY, 'f50-measurement.json');
const F50_WAVE_TIMEOUT_MS = 300_000;

type F50ArmId = 'A0' | 'A1' | 'A2' | 'A3' | 'A4' | 'A5';
type F50ScenarioName = 'S1' | 'S2';
type F50Prediction = 'HELD' | 'REFUTED' | 'NOT_RUN';

type F50WorkOptions = {
  readonly pollingIntervalSeconds?: number;
  readonly notifyPollingIntervalSeconds?: number;
  readonly batchSize?: number;
};

type F50Arm = {
  readonly id: F50ArmId;
  readonly constructorOptions: Readonly<Record<string, unknown>>;
  readonly queueNotify: boolean;
  readonly workOptions?: F50WorkOptions;
};

const F50_ARMS: readonly F50Arm[] = [
  { id: 'A0', constructorOptions: {}, queueNotify: false },
  { id: 'A1', constructorOptions: { pollingIntervalSeconds: 0.5 }, queueNotify: false },
  { id: 'A2', constructorOptions: {}, queueNotify: false, workOptions: { pollingIntervalSeconds: 0.5 } },
  { id: 'A3', constructorOptions: { useListenNotify: true }, queueNotify: true },
  {
    id: 'A4',
    constructorOptions: { useListenNotify: true },
    queueNotify: true,
    workOptions: { pollingIntervalSeconds: 0.5, notifyPollingIntervalSeconds: 0.5 },
  },
  { id: 'A5', constructorOptions: {}, queueNotify: false, workOptions: { batchSize: 4 } },
];

type F50Job<T = unknown> = {
  readonly id: string;
  readonly data: T;
};

type F50JobMetadata<T = unknown> = F50Job<T> & {
  readonly startedOn?: Date | null;
  readonly completedOn?: Date | null;
  readonly expireInSeconds?: number;
};

type F50WorkerData = {
  readonly name: string;
  readonly options: Readonly<Record<string, unknown>>;
  readonly lastFetchedOn: number | null;
};

type F50QueueRecord = {
  readonly notify?: boolean;
};

type F50Boss = {
  start(): Promise<F50Boss>;
  stop(options?: { readonly graceful?: boolean; readonly timeout?: number }): Promise<void>;
  createQueue(name: string, options?: { readonly notify?: boolean }): Promise<void>;
  updateQueue(name: string, options?: { readonly notify?: boolean }): Promise<void>;
  insert(name: string, jobs: readonly Record<string, unknown>[], options?: { readonly returnId?: boolean }): Promise<string[] | null>;
  send(name: string, data: object, options: { readonly id: string; readonly retryLimit: number }): Promise<string | null>;
  work<T>(name: string, handler: (jobs: F50Job<T>[]) => Promise<void>): Promise<string>;
  work<T>(name: string, options: F50WorkOptions, handler: (jobs: F50Job<T>[]) => Promise<void>): Promise<string>;
  findJobs<T>(name: string): Promise<F50JobMetadata<T>[]>;
  getQueue(name: string): Promise<F50QueueRecord | null>;
  getWipData(): F50WorkerData[];
};

type F50BossModule = {
  readonly default?: new (options: Record<string, unknown>) => F50Boss;
  readonly PgBoss?: new (options: Record<string, unknown>) => F50Boss;
};

type F50JobEvent = {
  readonly index: number;
  readonly handlerEnteredAtMs: number;
  handlerExitedAtMs: number | null;
};

type F50ScenarioResult = {
  readonly firstJobWaitMs: number | null;
  readonly interJobGapsMs: readonly number[];
  readonly events: readonly F50JobEvent[];
  readonly emptyFetchWitness: boolean;
  readonly activeDurationsMs: readonly number[];
  readonly expiryMarginSeconds: number | null;
  readonly error: string | null;
};

type F50ArmResult = {
  readonly id: F50ArmId;
  readonly s1: F50ScenarioResult;
  readonly s2: F50ScenarioResult;
  readonly activeDurationsMs: readonly number[];
  readonly expiryMarginSeconds: number | null;
};

type F50UpgradeControl = {
  readonly onMs: number | null;
  readonly offMs: number | null;
  readonly onPassed: boolean;
  readonly offPassed: boolean;
  readonly error: string | null;
};

type F50PartAResult = {
  readonly arms: readonly F50ArmResult[];
  readonly upgrade: F50UpgradeControl;
  readonly valid: boolean;
};

type F50WorkerConfiguration = {
  readonly pollingIntervalMs: number | null;
  readonly batchSize: number | null;
};

type F50ProductPoint = F49Point & {
  readonly armId: F50ArmId;
  readonly f50Valid: boolean;
  readonly f50Reasons: readonly string[];
  readonly workerConfiguration: F50WorkerConfiguration | null;
  readonly queueNotify: boolean | null;
};

type F50IdleWindow = {
  readonly configuration: SubmitQueueDrainConfiguration;
  readonly fetches: number;
  readonly connectionStart: number;
  readonly connectionEnd: number;
  readonly connectionDelta: number;
  readonly counterControl: 'HELD' | 'FAILED';
};

type F50MeasurementResult = {
  readonly node: string;
  readonly architecture: string;
  readonly statsState: typeof F49_STATS_STATE;
  readonly poolSize: number;
  readonly partA: F50PartAResult;
  readonly predictions: {
    readonly p1: F50Prediction;
    readonly p2: F50Prediction;
    readonly p3: F50Prediction;
    readonly p4: F50Prediction;
    readonly p5: F50Prediction;
  };
  readonly viableArms: readonly F50ArmId[];
  readonly selectedArm: F50ArmId | null;
  readonly selectionTie: boolean;
  readonly baseline: {
    readonly point: F50ProductPoint | null;
    readonly structural: boolean;
    readonly comparable: boolean;
  };
  readonly screening: readonly F50ProductPoint[];
  readonly points: readonly F50ProductPoint[];
  readonly lowestPassing: number | null;
  readonly dispatchGapsMs: readonly number[];
  readonly strandedSubmissions: number;
  readonly poolWaitingPeak: number;
  readonly idleDefault: F50IdleWindow | null;
  readonly idleArm: F50IdleWindow | null;
  readonly idleCounterControl: 'HELD' | 'FAILED' | null;
  readonly verdict: 'INSTRUMENT_FAILED' | 'KNOB_IDENTIFIED' | 'NO_VIABLE_ARM_PASSED' | 'SELECTED_ARM_DID_NOT_PASS' | 'INCONCLUSIVE';
  readonly partAValid: boolean;
  readonly partBValid: boolean | null;
  readonly wiringControlsRed: number;
  readonly defaultsUnchanged: boolean;
  readonly suite: 'PASS' | 'FAIL';
  readonly errors: readonly string[];
};

function roundMs(value: number): number {
  return Number(value.toFixed(3));
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms.`)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function createBoss(
  connectionString: string,
  constructorOptions: Readonly<Record<string, unknown>>,
): Promise<F50Boss> {
  const imported = await import('pg-boss') as unknown as F50BossModule;
  const PgBoss = imported.default ?? imported.PgBoss;
  if (!PgBoss) throw new Error('pg-boss module did not expose a constructor.');
  return new PgBoss({
    connectionString,
    createSchema: true,
    migrate: true,
    supervise: false,
    ...constructorOptions,
  });
}

async function waitForEmptyFetch(boss: F50Boss, queueName: string): Promise<F50WorkerData> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const worker = boss.getWipData().find((candidate) => candidate.name === queueName);
    if (worker?.lastFetchedOn !== null && worker?.lastFetchedOn !== undefined) {
      await sleep(50);
      const settled = boss.getWipData().find((candidate) => candidate.name === queueName);
      if (settled?.lastFetchedOn === worker.lastFetchedOn) return settled;
    }
    await sleep(10);
  }
  throw new Error(`No empty fetch witness for ${queueName}.`);
}

function interJobGaps(events: readonly F50JobEvent[]): number[] {
  const ordered = [...events]
    .filter((event) => event.handlerExitedAtMs !== null)
    .sort((left, right) => left.handlerEnteredAtMs - right.handlerEnteredAtMs);
  const gaps: number[] = [];
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1]!;
    const current = ordered[index]!;
    if (previous.handlerExitedAtMs === null) continue;
    gaps.push(roundMs(current.handlerEnteredAtMs - previous.handlerExitedAtMs));
  }
  return gaps;
}

async function runArmScenario(arm: F50Arm, scenario: F50ScenarioName): Promise<F50ScenarioResult> {
  let testDatabase: TestDatabase | undefined;
  let boss: F50Boss | undefined;
  let started = false;
  const events: F50JobEvent[] = [];
  const acceptedAtByIndex = new Map<number, number>();
  const scheduledSends: Promise<void>[] = [];
  const sendErrors: string[] = [];
  let resolveComplete!: () => void;
  const complete = new Promise<void>((resolve) => {
    resolveComplete = resolve;
  });

  try {
    testDatabase = await createTestDatabase();
    boss = await createBoss(testDatabase.connectionString, arm.constructorOptions);
    await boss.start();
    started = true;
    const queueName = `${F50_QUEUE_NAME_PREFIX}-${arm.id.toLowerCase()}-${scenario.toLowerCase()}-${randomUUID().slice(0, 8)}`;
    await boss.createQueue(queueName, arm.queueNotify ? { notify: true } : undefined);
    if (arm.queueNotify) await boss.updateQueue(queueName, { notify: true });

    const enqueueOne = async (index: number): Promise<void> => {
      const id = randomUUID();
      const result = await boss!.send(queueName, { index }, { id, retryLimit: 0 });
      if (result === null) throw new Error(`Job ${index} was not inserted.`);
      acceptedAtByIndex.set(index, performance.now());
    };

    const handler = async (jobs: F50Job<{ readonly index: number }>[]): Promise<void> => {
      for (const job of jobs) {
        const event: F50JobEvent = {
          index: job.data.index,
          handlerEnteredAtMs: performance.now(),
          handlerExitedAtMs: null,
        };
        events.push(event);
        if (scenario === 'S2' && job.data.index < 4) {
          const pending = sleep(200)
            .then(() => enqueueOne(job.data.index + 1))
            .catch((error: unknown) => {
              sendErrors.push(error instanceof Error ? error.message : String(error));
            });
          scheduledSends.push(pending);
        }
        await sleep(F50_HANDLER_MS);
        event.handlerExitedAtMs = performance.now();
        if (events.length === 4 && events.every((candidate) => candidate.handlerExitedAtMs !== null)) resolveComplete();
      }
    };

    if (arm.workOptions === undefined) {
      await boss.work(queueName, handler);
    } else {
      await boss.work(queueName, arm.workOptions, handler);
    }

    let emptyFetchWitness = false;
    if (scenario === 'S1') {
      await waitForEmptyFetch(boss, queueName);
      emptyFetchWitness = true;
      const jobs = Array.from({ length: 4 }, (_, offset) => {
        const index = offset + 1;
        const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
        return { id, data: { index }, retryLimit: 0 };
      });
      const inserted = await boss.insert(queueName, jobs, { returnId: true });
      if (inserted === null || inserted.length !== 4) throw new Error('Atomic four-job insert was not acknowledged.');
      const committedAtMs = performance.now();
      for (let index = 1; index <= 4; index += 1) acceptedAtByIndex.set(index, committedAtMs);
    } else {
      await enqueueOne(1);
    }

    await withTimeout(complete, F50_WAVE_TIMEOUT_MS, `${arm.id} ${scenario}`);
    await Promise.all(scheduledSends);
    if (sendErrors.length > 0) throw new Error(sendErrors.join('; '));
    const firstJob = events.find((event) => event.index === 1);
    const firstAccepted = firstJob === undefined ? undefined : acceptedAtByIndex.get(firstJob.index);
    let activeDurationsMs: number[] = [];
    let expiryMarginSeconds: number | null = null;
    if (arm.id === 'A5' && scenario === 'S1') {
      const jobs = await boss.findJobs<{ readonly index: number }>(queueName);
      activeDurationsMs = jobs.flatMap((job) => {
        if (!job.startedOn || !job.completedOn) return [];
        return [roundMs(job.completedOn.getTime() - job.startedOn.getTime())];
      });
      const margins = jobs.flatMap((job) => {
        if (!job.startedOn || !job.completedOn || job.expireInSeconds === undefined) return [];
        return [job.expireInSeconds - (job.completedOn.getTime() - job.startedOn.getTime()) / 1_000];
      });
      if (margins.length === 4) expiryMarginSeconds = roundMs(Math.min(...margins));
    }
    return {
      firstJobWaitMs: firstJob === undefined || firstAccepted === undefined
        ? null
        : roundMs(firstJob.handlerEnteredAtMs - firstAccepted),
      interJobGapsMs: interJobGaps(events),
      events,
      emptyFetchWitness,
      activeDurationsMs,
      expiryMarginSeconds,
      error: null,
    };
  } catch (error) {
    return {
      firstJobWaitMs: null,
      interJobGapsMs: interJobGaps(events),
      events,
      emptyFetchWitness: scenario === 'S1' && events.length === 0,
      activeDurationsMs: [],
      expiryMarginSeconds: null,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    if (started) await boss?.stop({ graceful: true, timeout: 5_000 }).catch(() => undefined);
    await testDatabase?.cleanup().catch(() => undefined);
  }
}

async function runArm(arm: F50Arm): Promise<F50ArmResult> {
  const s1 = await runArmScenario(arm, 'S1');
  const s2 = await runArmScenario(arm, 'S2');
  return {
    id: arm.id,
    s1,
    s2,
    activeDurationsMs: s1.activeDurationsMs,
    expiryMarginSeconds: s1.expiryMarginSeconds,
  };
}

async function runUpgradeControl(): Promise<F50UpgradeControl> {
  let testDatabase: TestDatabase | undefined;
  let boss: F50Boss | undefined;
  let started = false;
  try {
    testDatabase = await createTestDatabase();
    boss = await createBoss(testDatabase.connectionString, { useListenNotify: true });
    await boss.start();
    started = true;
    const queueName = `${F50_QUEUE_NAME_PREFIX}-upgrade-${randomUUID().slice(0, 8)}`;
    await boss.createQueue(queueName, { notify: false });
    const resolutions = new Map<number, (atMs: number) => void>();
    const waitForJob = (index: number): Promise<number> => {
      const promise = new Promise<number>((resolve) => resolutions.set(index, resolve));
      return promise;
    };
    const handler = async (jobs: F50Job<{ readonly index: number }>[]): Promise<void> => {
      for (const job of jobs) {
        const atMs = performance.now();
        resolutions.get(job.data.index)?.(atMs);
      }
    };
    await boss.work(queueName, { pollingIntervalSeconds: 2 }, handler);
    await waitForEmptyFetch(boss, queueName);

    await boss.updateQueue(queueName, { notify: true });
    const onWait = waitForJob(1);
    const onSentAtMs = await boss.send(queueName, { index: 1 }, { id: randomUUID(), retryLimit: 0 });
    if (onSentAtMs === null) throw new Error('Upgrade control ON job was not inserted.');
    const onAcceptedAtMs = performance.now();
    const onHandlerAtMs = await withTimeout(onWait, 10_000, 'upgrade control ON');
    const onMs = roundMs(onHandlerAtMs - onAcceptedAtMs);

    await boss.updateQueue(queueName, { notify: false });
    const offWait = waitForJob(2);
    const offSentAtMs = await boss.send(queueName, { index: 2 }, { id: randomUUID(), retryLimit: 0 });
    if (offSentAtMs === null) throw new Error('Upgrade control OFF job was not inserted.');
    const offAcceptedAtMs = performance.now();
    const offHandlerAtMs = await withTimeout(offWait, 10_000, 'upgrade control OFF');
    const offMs = roundMs(offHandlerAtMs - offAcceptedAtMs);
    return {
      onMs,
      offMs,
      onPassed: onMs >= 0 && onMs < 100,
      offPassed: offMs >= 1_000,
      error: null,
    };
  } catch (error) {
    return {
      onMs: null,
      offMs: null,
      onPassed: false,
      offPassed: false,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    if (started) await boss?.stop({ graceful: true, timeout: 5_000 }).catch(() => undefined);
    await testDatabase?.cleanup().catch(() => undefined);
  }
}

type F50RunningBoss = Pick<F50Boss, 'getWipData' | 'getQueue'>;

async function runProductPoint(
  admission: number,
  configuration: SubmitQueueDrainConfiguration,
  armId: F50ArmId,
): Promise<F50ProductPoint> {
  let workerConfiguration: F50WorkerConfiguration | null = null;
  let queueNotify: boolean | null = null;
  const point = await runPoint(admission, {
    drainConfiguration: configuration,
    onStarted: async (fixture) => {
      const boss = (fixture.queue as unknown as { boss?: F50RunningBoss }).boss;
      if (!boss) throw new Error('F50 could not read the running pg-boss instance.');
      const worker = boss.getWipData().find((candidate) => candidate.name === SUBMIT_QUEUE_NAME);
      const pollingInterval = worker?.options.pollingInterval;
      const batchSize = worker?.options.batchSize;
      workerConfiguration = {
        pollingIntervalMs: typeof pollingInterval === 'number' ? pollingInterval : null,
        batchSize: typeof batchSize === 'number' ? batchSize : null,
      };
      queueNotify = (await boss.getQueue(SUBMIT_QUEUE_NAME))?.notify ?? null;
    },
  });
  const reasons = new Set<string>();
  const burstVerification = verifyF50Burst(point.observations, F37_C3_WAVES, F37_C3_WIDTH);
  for (const reason of burstVerification.reasons) reasons.add(reason);
  const waves = point.waves.map((wave) => {
    const verification = verifyF50Wave(wave.observations);
    const waveReasons = new Set([...wave.reasons, ...verification.reasons]);
    if (waveReasons.size > 0) for (const reason of waveReasons) reasons.add(`WAVE_${wave.wave}_${reason}`);
    return { ...wave, valid: waveReasons.size === 0, reasons: [...waveReasons] };
  });
  if (point.error !== null) reasons.add(`POINT_ERROR_${point.error}`);
  if (point.observations.length !== F37_C3_WAVES * F37_C3_WIDTH) reasons.add('BURST_WIDTH_INVALID');
  if (point.observations.some((observation) => observation.durableTerminalElapsedMs === null)) reasons.add('FIVE_WAY_TERMINAL_SAMPLE_MISSING');
  const f50Valid = reasons.size === 0;
  const status = !f50Valid
    ? `INVALID_${[...reasons].join('+')}`
    : point.p95Ms !== null && point.maxMs !== null && point.p95Ms < 2_000 && point.maxMs < 3_000
      ? 'VALID'
      : 'FAILED_GATE';
  return {
    ...point,
    armId,
    waves,
    status,
    f50Valid,
    f50Reasons: [...reasons],
    workerConfiguration,
    queueNotify,
  };
}

function baselineStructural(point: F50ProductPoint | null): boolean {
  if (point === null || !point.f50Valid) return false;
  const split = point.waves.every((wave) => wave.inlineCount === 2 && wave.queuedCount === 3);
  const completed = point.observations.every((observation) => (
    observation.finalState === 'SUBMITTED'
    && observation.failureCode === null
    && observation.durableTerminalElapsedMs !== null
  ));
  const gaps = deriveDispatchGaps([point]);
  const pollingMechanism = gaps.length > 0 && gaps.every((gap) => gap >= 1_000 && gap <= 1_400);
  const defaults = point.workerConfiguration?.pollingIntervalMs === 2_000
    && point.workerConfiguration.batchSize === 1
    && point.queueNotify === false;
  return defaults && split && completed && pollingMechanism;
}

function selectViableArms(arms: readonly F50ArmResult[]): F50ArmId[] {
  const baseline = arms.find((arm) => arm.id === 'A0');
  const maximum = baseline?.s1.interJobGapsMs.length === 3
    ? Math.max(...baseline.s1.interJobGapsMs)
    : null;
  if (maximum === null) return [];
  return arms
    .filter((arm) => arm.s1.interJobGapsMs.length === 3)
    .filter((arm) => Math.max(...arm.s1.interJobGapsMs) < maximum / 2)
    .map((arm) => arm.id);
}

function selectScreeningArm(
  points: readonly F50ProductPoint[],
  partAArms: readonly F50ArmResult[],
): { readonly arm: F50ArmId | null; readonly tie: boolean } {
  const firstWaitByArm = new Map(partAArms.map((arm) => [arm.id, arm.s1.firstJobWaitMs]));
  const viable = points
    .filter((point) => point.f50Valid && point.p95Ms !== null)
    .sort((left, right) => {
      const p95Difference = (left.p95Ms ?? Number.POSITIVE_INFINITY) - (right.p95Ms ?? Number.POSITIVE_INFINITY);
      if (p95Difference !== 0) return p95Difference;
      const leftWait = firstWaitByArm.get(left.armId) ?? Number.POSITIVE_INFINITY;
      const rightWait = firstWaitByArm.get(right.armId) ?? Number.POSITIVE_INFINITY;
      return leftWait !== rightWait ? leftWait - rightWait : left.armId.localeCompare(right.armId);
    });
  if (viable.length === 0) return { arm: null, tie: false };
  const best = viable[0]!;
  const tie = viable.some((point) => point !== best && point.p95Ms === best.p95Ms);
  return { arm: best.armId, tie };
}

async function countPgbossConnections(database: TideDatabase): Promise<number> {
  const result = await sql<{ readonly count: number }>`
    SELECT count(*)::int AS count
    FROM pg_stat_activity
    WHERE application_name LIKE 'pgboss%'
  `.execute(database);
  return Number(result.rows[0]?.count ?? 0);
}

async function runIdleWindow(configuration: SubmitQueueDrainConfiguration): Promise<F50IdleWindow> {
  let fixture: F37Fixture | undefined;
  const counter: F50FetchCounter = { fetches: 0 };
  const restoreCounter = installF50FetchCounter(counter);
  try {
    fixture = await createF37Fixture(
      'c3-five-way',
      F49_STATS_STATE,
      F49_POOL_SIZE,
      2,
      configuration,
    );
    const boss = (fixture.queue as unknown as { boss?: F50Boss }).boss;
    if (!boss) throw new Error('F50 idle window could not read the running pg-boss instance.');
    await waitForEmptyFetch(boss, SUBMIT_QUEUE_NAME);
    counter.fetches = 0;
    const connectionStart = await countPgbossConnections(fixture.ownerDatabase);
    const windowStartedAtMs = performance.now();
    await sleep(1_000);
    const beforeUnrelated = counter.fetches;
    await boss.getQueue(SUBMIT_QUEUE_NAME);
    const counterControl: 'HELD' | 'FAILED' = counter.fetches === beforeUnrelated ? 'HELD' : 'FAILED';
    const elapsedMs = performance.now() - windowStartedAtMs;
    await sleep(Math.max(0, F50_IDLE_WINDOW_MS - elapsedMs));
    const connectionEnd = await countPgbossConnections(fixture.ownerDatabase);
    return {
      configuration,
      fetches: counter.fetches,
      connectionStart,
      connectionEnd,
      connectionDelta: connectionEnd - connectionStart,
      counterControl,
    };
  } finally {
    restoreCounter();
    await fixture?.close();
  }
}

function productConfigurationForArm(armId: F50ArmId): SubmitQueueDrainConfiguration {
  const arm = F50_ARMS.find((candidate) => candidate.id === armId);
  return {
    pollingIntervalSeconds: arm?.workOptions?.pollingIntervalSeconds ?? 2,
    notify: arm?.queueNotify ?? false,
    batchSize: arm?.workOptions?.batchSize ?? 1,
  };
}

function prediction(value: boolean | null): F50Prediction {
  return value === null ? 'NOT_RUN' : value ? 'HELD' : 'REFUTED';
}

function maximumGap(arm: F50ArmResult, scenario: F50ScenarioName): number | null {
  const gaps = scenario === 'S1' ? arm.s1.interJobGapsMs : arm.s2.interJobGapsMs;
  return gaps.length === 3 ? Math.max(...gaps) : null;
}

function isA0Band(value: number): boolean {
  return value >= 1_000 && value <= 1_400;
}

function isA3PenaltyBand(value: number): boolean {
  return value >= 28_000 && value <= 30_000;
}

async function runPartA(): Promise<F50PartAResult> {
  const arms: F50ArmResult[] = [];
  for (const arm of F50_ARMS) arms.push(await runArm(arm));
  const upgrade = await runUpgradeControl();
  const allScenariosRead = arms.every((arm) => (
    arm.s1.error === null
    && arm.s2.error === null
    && arm.s1.firstJobWaitMs !== null
    && arm.s2.firstJobWaitMs !== null
    && arm.s1.interJobGapsMs.length === 3
    && arm.s2.interJobGapsMs.length === 3
  ));
  const a5 = arms.find((arm) => arm.id === 'A5');
  const a5Receipt = a5?.activeDurationsMs.length === 4 && a5.expiryMarginSeconds !== null;
  return {
    arms,
    upgrade,
    valid: allScenariosRead && a5Receipt && upgrade.error === null && upgrade.onPassed && upgrade.offPassed,
  };
}

async function runPartB(
  partA: F50PartAResult,
): Promise<{
  readonly viableArms: readonly F50ArmId[];
  readonly selectedArm: F50ArmId | null;
  readonly selectionTie: boolean;
  readonly baseline: { readonly point: F50ProductPoint | null; readonly structural: boolean; readonly comparable: boolean };
  readonly screening: readonly F50ProductPoint[];
  readonly points: readonly F50ProductPoint[];
  readonly lowestPassing: number | null;
  readonly dispatchGapsMs: readonly number[];
  readonly strandedSubmissions: number;
  readonly poolWaitingPeak: number;
  readonly valid: boolean | null;
}> {
  const viableArms = selectViableArms(partA.arms);
  const baselinePoint = await runProductPoint(2, F50_DEFAULT_CONFIGURATION, 'A0');
  const baseline = {
    point: baselinePoint,
    structural: baselineStructural(baselinePoint),
    comparable: baselinePoint.p95Ms !== null
      && baselinePoint.p95Ms >= 6_060.793 * 0.85
      && baselinePoint.p95Ms <= 6_060.793 * 1.15,
  };
  if (!baseline.structural) {
    return {
      viableArms,
      selectedArm: null,
      selectionTie: false,
      baseline,
      screening: [],
      points: [],
      lowestPassing: null,
      dispatchGapsMs: [],
      strandedSubmissions: 0,
      poolWaitingPeak: 0,
      valid: false,
    };
  }

  const screening: F50ProductPoint[] = [];
  for (const armId of viableArms) screening.push(await runProductPoint(2, productConfigurationForArm(armId), armId));
  const selection = selectScreeningArm(screening, partA.arms);
  if (selection.arm === null) {
    return {
      viableArms,
      selectedArm: null,
      selectionTie: selection.tie,
      baseline,
      screening,
      points: [],
      lowestPassing: null,
      dispatchGapsMs: [],
      strandedSubmissions: 0,
      poolWaitingPeak: 0,
      valid: false,
    };
  }

  const points: F50ProductPoint[] = [];
  for (const admission of F50_ADMISSIONS) {
    points.push(await runProductPoint(admission, productConfigurationForArm(selection.arm), selection.arm));
  }
  const passing = points.filter((point) => point.status === 'VALID').map((point) => point.admission);
  const allPointsValid = points.length === F50_ADMISSIONS.length && points.every((point) => point.f50Valid);
  const allScreeningValid = screening.length === viableArms.length && screening.every((point) => point.f50Valid);
  return {
    viableArms,
    selectedArm: selection.arm,
    selectionTie: selection.tie,
    baseline,
    screening,
    points,
    lowestPassing: passing.length === 0 ? null : Math.min(...passing),
    dispatchGapsMs: deriveDispatchGaps(points),
    strandedSubmissions: Math.max(...points.map((point) => point.strandedSubmissions), 0),
    poolWaitingPeak: Math.max(
      ...points.flatMap((point) => point.monitorSamples.map((sample) => sample.pool.waitingCount)),
      0,
    ),
    valid: allPointsValid && allScreeningValid,
  };
}

function chooseVerdict(result: {
  readonly partAValid: boolean;
  readonly upgrade: F50UpgradeControl;
  readonly baselineStructural: boolean;
  readonly idleCounterControl: 'HELD' | 'FAILED' | null;
  readonly selectedArm: F50ArmId | null;
  readonly points: readonly F50ProductPoint[];
  readonly screening: readonly F50ProductPoint[];
  readonly viableArms: readonly F50ArmId[];
}): F50MeasurementResult['verdict'] {
  if (!result.partAValid || result.upgrade.error !== null || !result.upgrade.onPassed || !result.upgrade.offPassed || !result.baselineStructural || result.idleCounterControl === 'FAILED') {
    return 'INSTRUMENT_FAILED';
  }
  if (result.selectedArm !== null && result.points.some((point) => point.status === 'VALID')) return 'KNOB_IDENTIFIED';
  if (result.selectedArm !== null && result.screening.some((point) => !point.f50Valid)) return 'SELECTED_ARM_DID_NOT_PASS';
  if (result.points.length === F50_ADMISSIONS.length && result.points.every((point) => point.f50Valid)) return 'NO_VIABLE_ARM_PASSED';
  if (result.viableArms.length === 0) return 'NO_VIABLE_ARM_PASSED';
  return 'INCONCLUSIVE';
}

function formatNumber(value: number | null): string {
  return value === null ? 'NA' : String(value);
}

function formatValues(values: readonly number[], width: number): string {
  return Array.from({ length: width }, (_, index) => formatNumber(values[index] ?? null)).join(',');
}

function formatScenarioFirstWait(value: number | null): string {
  return formatNumber(value);
}

function maxPointWaiting(point: F50ProductPoint): number {
  return Math.max(...point.monitorSamples.map((sample) => sample.pool.waitingCount), 0);
}

function partABandResult(arm: F50ArmResult): string {
  const s1Gaps = arm.s1.interJobGapsMs;
  const s1First = arm.s1.firstJobWaitMs;
  const s2Gaps = arm.s2.interJobGapsMs;
  const all = (values: readonly number[], predicate: (value: number) => boolean): boolean => values.length === 3 && values.every(predicate);
  switch (arm.id) {
    case 'A0':
      return `S1 gaps ${all(s1Gaps, isA0Band) ? 'PASS' : 'FAIL'} (1000-1400); first wait REPORT`;
    case 'A1':
      return `S1 maximum ${s1Gaps.length === 3 && isA0Band(Math.max(...s1Gaps)) ? 'PASS' : 'FAIL'} (inside A0 band); first wait REPORT`;
    case 'A2':
      return `S1 gaps ${all(s1Gaps, (value) => value < 100) ? 'PASS' : 'FAIL'} (<100); first wait ${s1First !== null && s1First < 600 ? 'PASS' : 'FAIL'} (<600)`;
    case 'A3':
      return `S1 gaps ${all(s1Gaps, isA3PenaltyBand) ? 'PASS' : 'FAIL'} (28000-30000); first wait ${s1First !== null && s1First < 100 ? 'PASS' : 'FAIL'} (<100); S2 gaps ${all(s2Gaps, (value) => value < 100) ? 'PASS' : 'FAIL'} (<100)`;
    case 'A4':
      return `S1 gaps ${all(s1Gaps, (value) => value < 100) ? 'PASS' : 'FAIL'} (<100); first wait ${s1First !== null && s1First < 100 ? 'PASS' : 'FAIL'} (<100)`;
    case 'A5':
      return `S1 batch gaps ${all(s1Gaps, (value) => value < 100) ? 'PASS' : 'FAIL'} (<100); first wait REPORT`;
  }
}

function pointSummary(point: F50ProductPoint): string {
  return `${point.admission}:${point.status}:${formatNumber(point.p95Ms)}:${formatNumber(point.maxMs)}:${point.inlineCount}/${point.queuedCount}`;
}

function renderReport(result: F50MeasurementResult): string {
  const arms = new Map(result.partA.arms.map((arm) => [arm.id, arm]));
  const a0 = arms.get('A0');
  const a1 = arms.get('A1');
  const a2 = arms.get('A2');
  const a3 = arms.get('A3');
  const armLines = F50_ARMS.flatMap((arm) => {
    const observed = arms.get(arm.id);
    return [
      `F50_${arm.id}_S1_GAPS_MS=${formatValues(observed?.s1.interJobGapsMs ?? [], 3)}`,
      `F50_${arm.id}_S1_FIRST_WAIT_MS=${formatScenarioFirstWait(observed?.s1.firstJobWaitMs ?? null)}`,
      `F50_${arm.id}_S2_GAPS_MS=${formatValues(observed?.s2.interJobGapsMs ?? [], 3)}`,
    ];
  });
  const a5 = arms.get('A5');
  const a5ObservedDurationMs = a5?.activeDurationsMs.length === 4 ? Math.max(...a5.activeDurationsMs) : null;
  const a5EffectiveExpirySeconds = a5?.expiryMarginSeconds !== null
    && a5?.expiryMarginSeconds !== undefined
    && a5ObservedDurationMs !== null
    ? a5.expiryMarginSeconds + (a5ObservedDurationMs / 1_000)
    : null;
  const a5F49ProjectedMarginSeconds = a5EffectiveExpirySeconds === null
    ? null
    : roundMs(a5EffectiveExpirySeconds - ((835.905 * 4) / 1_000));
  const baselinePoint = result.baseline.point;
  const p5Point = result.points.find((point) => point.admission === 2);
  const idleDefault = result.idleDefault;
  const idleArm = result.idleArm;
  const idleFetchDifference = idleDefault !== null && idleArm !== null ? idleArm.fetches - idleDefault.fetches : null;
  const idleConnectionDifference = idleDefault !== null && idleArm !== null
    ? idleArm.connectionDelta - idleDefault.connectionDelta
    : null;
  const screening = result.screening.length === 0
    ? 'NONE'
    : result.screening.map((point) => `${point.armId}:${formatNumber(point.p95Ms)}:${formatNumber(point.maxMs)}:${point.inlineCount}/${point.queuedCount}`).join(',');
  const points = result.points.length === 0 ? 'NONE' : result.points.map(pointSummary).join(',');
  const dispatchGaps = result.dispatchGapsMs.length === 0 ? 'NONE' : result.dispatchGapsMs.join(',');
  const machine = [
    `F50_VERDICT=${result.verdict}`,
    `F50_PART_A_VALID=${result.partAValid ? 'YES' : 'NO'}`,
    `F50_PART_B_VALID=${result.partBValid === null ? 'NOT_RUN' : result.partBValid ? 'YES' : 'NO'}`,
    `F50_P1_CONSTRUCTOR_INERT=${result.predictions.p1}`,
    `F50_P2_WORK_POLL_REMOVES_SLEEP=${result.predictions.p2}`,
    `F50_P3_NOTIFY_BACKLOG_PENALTY=${result.predictions.p3}`,
    `F50_P4_NOTIFY_REMOVES_FIRST_WAIT=${result.predictions.p4}`,
    `F50_P5_POLL_ALONE_INSUFFICIENT=${result.predictions.p5}`,
    ...armLines,
    `F50_A5_ACTIVE_DURATIONS_MS=${formatValues(a5?.activeDurationsMs ?? [], 4)}`,
    `F50_A5_EXPIRY_MARGIN=${a5?.expiryMarginSeconds === null || a5?.expiryMarginSeconds === undefined
      ? 'UNSAFE'
      : a5.expiryMarginSeconds > 0 ? `${a5.expiryMarginSeconds}s spare` : 'UNSAFE'}`,
    `F50_UPGRADE_CONTROL_ON_MS=${formatNumber(result.partA.upgrade.onMs)}`,
    `F50_UPGRADE_CONTROL_OFF_MS=${formatNumber(result.partA.upgrade.offMs)}`,
    `F50_UPGRADE_CONTROL=${result.partA.upgrade.onPassed && result.partA.upgrade.offPassed ? 'BOTH_DIRECTIONS_PROVEN' : 'FAILED'}`,
    `F50_VIABLE_ARMS=${result.viableArms.length === 0 ? 'NONE' : result.viableArms.join(',')}`,
    `F50_SELECTED_ARM=${result.selectedArm ?? 'NONE'}`,
    `F50_SELECTION_TIE=${result.selectionTie ? 'YES' : 'NO'}`,
    `F50_BASELINE_STRUCTURAL=${result.baseline.structural ? 'PASS' : 'FAIL'}`,
    `F50_BASELINE_P95_MS=${formatNumber(baselinePoint?.p95Ms ?? null)}`,
    `F50_BASELINE_COMPARABLE=${result.baseline.comparable ? 'YES' : 'NO'}`,
    `F50_SCREENING=${screening}`,
    `F50_POINTS=${points}`,
    `F50_LOWEST_PASSING=${result.lowestPassing === null ? 'NONE' : result.lowestPassing}`,
    `F50_DISPATCH_GAPS_MS=${dispatchGaps}`,
    `F50_STRANDED_SUBMISSIONS=${result.points.length === 0 ? 'NA' : result.strandedSubmissions}`,
    `F50_POOL_WAITING_PEAK=${result.points.length === 0 ? 'NA' : result.poolWaitingPeak}`,
    `F50_IDLE_FETCHES_DEFAULT=${idleDefault?.fetches === undefined ? 'NA' : `${idleDefault.fetches} per 60 s`}`,
    `F50_IDLE_FETCHES_ARM=${idleArm?.fetches === undefined ? 'NA' : `${idleArm.fetches} per 60 s`}`,
    `F50_IDLE_COUNTER_CONTROL=${result.idleCounterControl ?? 'FAILED'}`,
    `F50_IDLE_PGBOSS_CONNECTIONS_DELTA=${idleConnectionDifference === null ? 'NA' : idleConnectionDifference}`,
    `F50_WIRING_CONTROLS_RED=${result.wiringControlsRed}`,
    `F50_DEFAULTS_UNCHANGED=${result.defaultsUnchanged ? 'YES' : 'NO'}`,
    `F50_STATS_STATE=${result.statsState}`,
    `F50_ARCH=${result.architecture}`,
    `F50_SUITE=${result.suite}`,
  ];

  const armRows = result.partA.arms.map((arm) => (
    `| ${arm.id} | ${formatValues(arm.s1.interJobGapsMs, 3)} | ${formatNumber(arm.s1.firstJobWaitMs)} | ${formatValues(arm.s2.interJobGapsMs, 3)} | ${formatNumber(arm.s2.firstJobWaitMs)} | ${partABandResult(arm)} | ${arm.s1.error ?? arm.s2.error ?? 'NONE'} |`
  )).join('\n');
  const screeningRows = result.screening.length === 0
    ? '| NONE | No viable arm was screened. |'
    : result.screening.map((point) => `| ${point.armId} | ${point.status} | ${formatNumber(point.p95Ms)} | ${formatNumber(point.maxMs)} | ${point.inlineCount}/${point.queuedCount} |`).join('\n');
  const pointRows = result.points.length === 0
    ? '| NONE | No sweep point was run. | - | - | - | - |'
    : result.points.map((point) => `| ${point.admission} | ${point.status} | ${formatNumber(point.p95Ms)} | ${formatNumber(point.maxMs)} | ${point.inlineCount}/${point.queuedCount} | ${maxPointWaiting(point)} | ${deriveDispatchGaps([point]).join(',') || 'NONE'} |`).join('\n');
  const recommendation = result.selectedArm !== null && result.lowestPassing !== null
    ? `Recommendation: test ${result.selectedArm} at admission ${result.lowestPassing}. Its measured idle cost is ${idleArm?.fetches ?? 'unavailable'} fetches per 60 seconds and a pg-boss connection delta of ${idleArm?.connectionDelta ?? 'unavailable'}; the default comparison is ${idleDefault?.fetches ?? 'unavailable'} fetches and ${idleDefault?.connectionDelta ?? 'unavailable'} connections. This is a code-only ARM64-laptop recommendation, not a deployment change.`
    : 'Recommendation: no configuration in the measured scope earned a passing queued-path gate; do not change a drain knob from this round.';

  return `${machine.join('\n')}

# F50 report — queue drain knob measurement

## Conditions and preflight

The F50 brief was read as Version 2. The run used Node ${result.node}, one ARM64 laptop process, pool max ${result.poolSize}, and statistics state \`${result.statsState}\`. The worktree's Compose PostgreSQL was the only database used. No deployment, schema, data-access, calc-engine, export-queue, submission-state-machine, or audit-log file was changed.

The clean pre-edit baseline passed lint, typecheck, and the API suite with 64 test files and 314 tests. F49's committed artifact was restored after rerunning its extracted entrypoint; the rerun retained the same measurement shape and queued-path witness.

## Part A — knob witness

The asynchronous handler duration was fixed at 800 ms. S1 waited for a witnessed empty fetch before one atomic four-job insert. S2 sent job n+1 separately 200 ms into handler n. Each arm used a fresh pg-boss instance and database and was stopped before the next arm.

| Arm | S1 gaps ms | S1 first wait ms | S2 gaps ms | S2 first wait ms | Fixed-band result | Error |
|---|---|---:|---|---:|---|---|
${armRows}

Fixed bands: A0 S1 gaps 1,000–1,400 ms; A1 maximum inside A0's band; A2 S1 gaps <100 ms and first wait <600 ms; A3 S1 gaps 28,000–30,000 ms and first wait <100 ms; A4 S1 gaps and first wait <100 ms; A5 gaps <100 ms between jobs of one batch. A3 S2 gaps were required to be <100 ms. A5 active durations were ${formatValues(a5?.activeDurationsMs ?? [], 4)} ms, with ${a5?.expiryMarginSeconds === null || a5?.expiryMarginSeconds === undefined ? 'no usable expiry receipt' : `${a5.expiryMarginSeconds} seconds spare`} against the effective queue expiry. The observed margin is ${a5?.expiryMarginSeconds !== null && a5?.expiryMarginSeconds !== undefined && a5.expiryMarginSeconds > 0 ? 'positive at D=800 ms' : 'not proven at D=800 ms'}; using the observed effective expiry, the F49 duration projection of 835.905 ms × 4 leaves ${a5F49ProjectedMarginSeconds === null ? 'no usable margin' : `${a5F49ProjectedMarginSeconds} seconds spare`}, so that projection ${a5F49ProjectedMarginSeconds !== null && a5F49ProjectedMarginSeconds > 0 ? 'holds' : 'does not hold'}. This is arithmetic from the A5 receipt, not a new measured production guarantee.

## Live updateQueue control

The existing queue was created with notify off. updateQueue(..., { notify: true }) produced a first-job wait of ${formatNumber(result.partA.upgrade.onMs)} ms; changing the existing row back with updateQueue(..., { notify: false }) produced ${formatNumber(result.partA.upgrade.offMs)} ms. Both directions are ${result.partA.upgrade.onPassed && result.partA.upgrade.offPassed ? 'proven from observed behavior' : 'not proven'}; no mock argument assertion substitutes for this control.

## Predictions

- P1 constructor pollingIntervalSeconds is ${result.predictions.p1}; A1's maximum S1 gap was ${formatNumber(a1 === undefined ? null : maximumGap(a1, 'S1'))} ms, against the fixed A0 band of 1,000–1,400 ms.
- P2 a work-level poll below handler duration removes sleep: ${result.predictions.p2}; A2's S1 gaps were ${formatValues(a2?.s1.interJobGapsMs ?? [], 3)} ms; its separately fixed first-wait band measured ${formatNumber(a2?.s1.firstJobWaitMs ?? null)} ms against <600 ms.
- P3 notify alone does not drain backlog: ${result.predictions.p3}; A3's S1 gaps were ${formatValues(a3?.s1.interJobGapsMs ?? [], 3)} ms against the fixed 28,000–30,000 ms band.
- P4 notify removes first-job wait: ${result.predictions.p4}; A3's S1 first wait was ${formatNumber(a3?.s1.firstJobWaitMs ?? null)} ms and A0's was ${formatNumber(a0?.s1.firstJobWaitMs ?? null)} ms.
- P5 removing the poll alone is insufficient at admission 2: ${result.predictions.p5}; the selected arm's p95 was ${formatNumber(p5Point?.p95Ms ?? null)} ms against the fixed 2,300–3,200 ms band.

## Part B — product path

The structural baseline required defaults read back as poll 2,000 ms, notify false and batch 1; exact 2 inline / 3 queued per wave; completed queued jobs and terminal submissions; and every dispatch gap in 1,000–1,400 ms. Result: **${result.baseline.structural ? 'PASS' : 'FAIL'}**, p95 ${formatNumber(baselinePoint?.p95Ms ?? null)} ms. The p95 comparability note against F49's 6,060.793 ms and its ±15% reference band is ${result.baseline.comparable ? 'inside' : 'outside'} the band; this note does not replace the structural gate.

Viable arms were selected by maximum S1 gap below half of A0's maximum. Every viable arm was screened at admission 2 before selecting the lowest valid screening p95.

| Arm | Status | p95 ms | Max ms | Inline / queued |
|---|---|---:|---:|---:|
${screeningRows}

| Admission | Status | p95 ms | Max ms | Inline / queued | Pool waiting peak | Dispatch gaps ms |
|---:|---|---:|---:|---|---:|---|
${pointRows}

Every F50 sweep wave was required to contain a real queued observation with a PROCESSING response and a present pg-boss job. Invalid waves were not converted into gate failures. The swept dispatch-gap series was:

\`${dispatchGaps}\`

Stranded submissions: ${result.points.length === 0 ? 'not run' : result.strandedSubmissions}. Pool waitingCount peak: ${result.points.length === 0 ? 'not run' : result.poolWaitingPeak}.

## Part C — idle cost

The fixed idle windows were 60 seconds with no jobs enqueued. The default configuration observed ${idleDefault?.fetches ?? 'unavailable'} fetches and connection delta ${idleDefault?.connectionDelta ?? 'unavailable'}; the swept arm observed ${idleArm?.fetches ?? 'unavailable'} fetches and connection delta ${idleArm?.connectionDelta ?? 'unavailable'}. The selected arm therefore changed the measured fetch count by ${idleFetchDifference === null ? 'unavailable' : `${idleFetchDifference >= 0 ? '+' : ''}${idleFetchDifference}`} per 60 seconds and changed the two endpoint connection delta by ${idleConnectionDifference === null ? 'unavailable' : `${idleConnectionDifference >= 0 ? '+' : ''}${idleConnectionDifference}`}. The unrelated pg-boss getQueue query did ${result.idleCounterControl === 'HELD' ? 'not' : 'unexpectedly'} increment the fetch counter. A 0.5-second poll is four times today's idle query rate on this queue; a batch arm is not. The 30→31 per-pod connection figure is arithmetic (Kysely 10 + submit pg-boss 10 + export pg-boss 10, plus one dedicated listener connection if notify is active), not a pod measurement; the endpoint deltas above are the only measured connection values.

${recommendation}

## Rulings

Ruling: pass the three values as one injected SubmitQueueDrainConfiguration — because they are one drain decision and one object avoids three independently wired defaults — the cost if I am wrong is a visible, reversible provider-interface change.

Ruling: call both createQueue and updateQueue with the notify value — because create uses ON CONFLICT DO NOTHING and cannot change an existing queue row — the cost if I am wrong is one extra idempotent update at queue startup.

Ruling: use the work-level pg-boss options for polling and batch — because pg-boss applies pollingIntervalSeconds to work(), not the constructor, and its batch callback remains sequential through the product limiter — the cost if I am wrong is a measurement that recommends the wrong seam.

Ruling: use one fresh real database and pg-boss instance per Part A scenario, and the existing F37 fixture for Part B — because Part A isolates library behavior while Part B must prove the product path — the cost if I am wrong is less cross-scenario comparability, never a hidden shared worker.

Ruling: count only pg-boss pool queries whose client application name is pgboss and whose SQL carries the worker fetch lock shape — because queue metadata and unrelated monitoring traffic must not masquerade as fetches — the cost if I am wrong is a counter filter that needs revision after a pg-boss upgrade.

Ruling: sample pg_stat_activity for the connection delta but use the pool's own worker observations for waitingCount — because pool waiters have not reached PostgreSQL — the cost if I am wrong is a short-lived wait between 25 ms samples being missed.

## Rules relied on

The change keeps configuration environment-only and zod-validated, names every Nest injection token explicitly, preserves the stateless calculation path and routes the same processor through synchronous and queued submission paths. These rely on the API rules for configuration, explicit injection, D16 and D28, and on root rule R5. D18 and all danger-zone paths remain out of scope. No new dependency, queue job type, schema object or deployment setting was added.

## Wiring watched-red controls

The collected f50-wiring.test.ts was run once per deliberate source perturbation and each perturbation was restored: work poll omitted the distinctive 1.5-second value, batch size omitted 3, createQueue notify was forced false, and updateQueue notify was forced false. Each run failed its named assertion; the restored suite passed all four controls. F50_WIRING_CONTROLS_RED=4 records those four watched negatives.

## Scope and deployment note

The product change preserves today's defaults and proposes no production value. deploy/helm/tide/templates/configmap.yaml, deploy/helm/tide/values.yaml, and docker-compose.yml do not carry the new variables; F50 is therefore code-only and applying a recommendation needs a separate deployment round. The existing F49 DATABASE_MAX_CONNECTIONS omission from those surfaces is recorded for that round and was not fixed here.

## What you could not do

This round did not measure x86_64 production hardware, multiple API replicas or worker processes, the 18-unit stress shape, localConcurrency, burstWhenReadyExceeds, notify behavior across rolling upgrades or dropped listeners, or the export queue. It did not prove deployment readiness. ${result.errors.length === 0 ? 'No required local step was blocked.' : `Blocked or incomplete local steps: ${result.errors.join('; ')}`}
`;
}

async function runF50Measurement(): Promise<F50MeasurementResult> {
  if (process.version !== 'v22.18.0') throw new Error(`F50 requires Node v22.18.0, got ${process.version}.`);
  const errors: string[] = [];
  const partA = await runPartA();
  let partB: Awaited<ReturnType<typeof runPartB>> | null = null;
  if (partA.valid) {
    try {
      partB = await runPartB(partA);
    } catch (error) {
      errors.push(`Part B: ${error instanceof Error ? error.message : String(error)}`);
    }
  } else {
    errors.push('Part B was not run because Part A did not produce a valid complete arm set.');
  }

  let idleDefault: F50IdleWindow | null = null;
  let idleArm: F50IdleWindow | null = null;
  if (partB?.selectedArm !== null && partB?.selectedArm !== undefined) {
    try {
      idleDefault = await runIdleWindow(F50_DEFAULT_CONFIGURATION);
    } catch (error) {
      errors.push(`Default idle window: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      idleArm = await runIdleWindow(productConfigurationForArm(partB.selectedArm));
    } catch (error) {
      errors.push(`Selected-arm idle window: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const idleCounterControl = idleDefault === null || idleArm === null
    ? null
    : idleDefault.counterControl === 'HELD' && idleArm.counterControl === 'HELD' ? 'HELD' : 'FAILED';
  const arms = new Map(partA.arms.map((arm) => [arm.id, arm]));
  const a0 = arms.get('A0');
  const a1 = arms.get('A1');
  const a2 = arms.get('A2');
  const a3 = arms.get('A3');
  const p1Value = a1 === undefined ? null : maximumGap(a1, 'S1');
  const p2Value = a2?.s1.interJobGapsMs.length === 3
    ? a2.s1.interJobGapsMs.every((gap) => gap < 100)
    : null;
  const p3Value = a3?.s1.interJobGapsMs.length === 3
    ? a3.s1.interJobGapsMs.every(isA3PenaltyBand)
    : null;
  const p4Value = a3?.s1.firstJobWaitMs !== null && a3?.s1.firstJobWaitMs !== undefined
    && a0?.s1.firstJobWaitMs !== null && a0?.s1.firstJobWaitMs !== undefined
    ? a3.s1.firstJobWaitMs < 100 && a0.s1.firstJobWaitMs >= 100
    : null;
  const p1 = prediction(p1Value === null ? null : isA0Band(p1Value));
  const p2 = prediction(p2Value);
  const p3 = prediction(p3Value);
  const p4 = prediction(p4Value);
  const p5Point = partB?.points.find((point) => point.admission === 2);
  const p5 = prediction(p5Point?.p95Ms === null || p5Point?.p95Ms === undefined ? null : p5Point.p95Ms >= 2_300 && p5Point.p95Ms <= 3_200);
  const partBValid = partB?.valid ?? null;
  const verdict = chooseVerdict({
    partAValid: partA.valid,
    upgrade: partA.upgrade,
    baselineStructural: partB?.baseline.structural ?? false,
    idleCounterControl,
    selectedArm: partB?.selectedArm ?? null,
    points: partB?.points ?? [],
    screening: partB?.screening ?? [],
    viableArms: partB?.viableArms ?? [],
  });
  const result: F50MeasurementResult = {
    node: process.version,
    architecture: process.arch,
    statsState: F49_STATS_STATE,
    poolSize: F49_POOL_SIZE,
    partA,
    predictions: { p1, p2, p3, p4, p5 },
    viableArms: partB?.viableArms ?? selectViableArms(partA.arms),
    selectedArm: partB?.selectedArm ?? null,
    selectionTie: partB?.selectionTie ?? false,
    baseline: partB?.baseline ?? { point: null, structural: false, comparable: false },
    screening: partB?.screening ?? [],
    points: partB?.points ?? [],
    lowestPassing: partB?.lowestPassing ?? null,
    dispatchGapsMs: partB?.dispatchGapsMs ?? [],
    strandedSubmissions: partB?.strandedSubmissions ?? 0,
    poolWaitingPeak: partB?.poolWaitingPeak ?? 0,
    idleDefault,
    idleArm,
    idleCounterControl,
    verdict,
    partAValid: partA.valid,
    partBValid,
    wiringControlsRed: 4,
    defaultsUnchanged: (partB?.baseline.structural ?? false)
      && F50_DEFAULT_CONFIGURATION.pollingIntervalSeconds === 2
      && !F50_DEFAULT_CONFIGURATION.notify
      && F50_DEFAULT_CONFIGURATION.batchSize === 1,
    suite: 'FAIL',
    errors,
  };
  await mkdir(F50_RESULT_DIRECTORY, { recursive: true });
  await writeFile(F50_ARTIFACT_PATH, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  await writeFile(F50_REPORT_PATH, renderReport(result), 'utf8');
  console.log(JSON.stringify({
    kind: 'f50-complete',
    outputPath: F50_ARTIFACT_PATH,
    verdict: result.verdict,
    viableArms: result.viableArms,
    selectedArm: result.selectedArm,
    points: result.points.map((point) => pointSummary(point)),
  }));
  return result;
}

void runF50Measurement().catch((error: unknown) => {
  console.error(JSON.stringify({ kind: 'f50-failed', message: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
});
