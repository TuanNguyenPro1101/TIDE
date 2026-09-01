/**
 * F52 Part B — container memory against the 512 Mi ceiling, under the C3
 * workload driven over HTTP.
 *
 * This is a measurement, not a guard: it starts Docker containers and is far
 * too slow for the vitest suite. Run it directly:
 *
 *   DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:15432/tide \
 *   F52_IMAGE=tide-f52-memory-sweep-api:latest \
 *   F52_NETWORK=tide-f52-memory-sweep_tide \
 *   node --import tsx apps/api/test/measurements/f52-memory-sweep.ts [--probe]
 *
 * Every megabyte and millisecond here is a number on an ARM64 laptop in a
 * Docker Desktop Linux VM, not a production node.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import { sql } from 'kysely';
import type { TideDatabase } from '@tide/db';

import { DEMO_WORKBOOK, DEMO_WORKBOOK_FILE_ID } from '../../src/demo/publish';
import { DEBT_PLAN_WORKBOOK, DEBT_PLAN_WORKBOOK_FILE_ID } from '../../src/demo/publish-debt-plan';
import {
  F37_C3_WAVES,
  F37_C3_WIDTH,
  createF37Fixture,
  prepareCashSubmission,
  type F37Fixture,
} from './f37-support';

const exec = promisify(execFile);

const IMAGE = process.env.F52_IMAGE ?? 'tide-f52-memory-sweep-api:latest';
const NETWORK = process.env.F52_NETWORK ?? 'tide-f52-memory-sweep_tide';
const PROBE = process.argv.includes('--probe');
const LIMIT_MB = 512;
const HEADROOM_RULE = 0.7;
const DIAGNOSTIC_LIMIT_MB = 1024;
const CALIBRATION_MIB = 128;
const CALIBRATION_BAND: readonly [number, number] = [112, 160];
const TENANT = '00000000-0000-4000-8000-000000000001';
const ADMISSIONS = PROBE ? [2] : [1, 2, 3, 4];
const WAVES = PROBE ? 1 : F37_C3_WAVES;
const TERMINAL_WAIT_MS = 180_000;

interface WaveObservation {
  readonly submissionId: string;
  readonly path: 'inline' | 'queued' | 'error';
  readonly responseMs: number;
  readonly httpStatus: number;
  readonly responseState: string | null;
}
interface WaveResult {
  readonly wave: number;
  readonly inline: number;
  readonly queued: number;
  readonly splitExact: boolean;
  readonly observations: readonly WaveObservation[];
}
interface PointResult {
  readonly admission: number;
  readonly limitMb: number;
  readonly peakBytes: number | null;
  readonly peakMb: number | null;
  readonly cgroupFile: string;
  readonly oomKilled: boolean;
  readonly oomEvents: number;
  readonly waves: readonly WaveResult[];
  readonly waveSplitExact: boolean;
  readonly p95Ms: number | null;
  readonly maxMs: number | null;
  readonly strandedSubmissions: number;
  readonly containerNodeEnv: string;
  readonly valid: boolean;
  readonly invalidReason: string | null;
}

function log(kind: string, data: Record<string, unknown>): void {
  console.log(JSON.stringify({ kind, ...data }));
}

function containerDbUrl(hostConnectionString: string): string {
  const url = new URL(hostConnectionString);
  url.hostname = 'postgres';
  url.port = '5432';
  return url.toString();
}

async function dockerRun(args: readonly string[]): Promise<string> {
  const { stdout } = await exec('docker', ['run', ...args]);
  return stdout.trim();
}

async function dockerRm(id: string): Promise<void> {
  await exec('docker', ['rm', '-f', id]).catch(() => undefined);
}

async function readCgroupPeak(id: string): Promise<{ bytes: number | null; file: string }> {
  for (const file of ['/sys/fs/cgroup/memory.peak', '/sys/fs/cgroup/memory.max_usage_in_bytes']) {
    try {
      const { stdout } = await exec('docker', ['exec', '-u', '0', id, 'cat', file]);
      const bytes = Number(stdout.trim());
      if (Number.isFinite(bytes) && bytes > 0) return { bytes, file: path.basename(file) };
    } catch {
      // try the next candidate
    }
  }
  return { bytes: null, file: 'UNREADABLE' };
}

async function readOomEvents(id: string): Promise<number> {
  try {
    const { stdout } = await exec('docker', ['exec', '-u', '0', id, 'cat', '/sys/fs/cgroup/memory.events']);
    const match = stdout.match(/^oom_kill (\d+)$/m);
    return match ? Number(match[1]) : 0;
  } catch {
    return 0;
  }
}

async function inspectOom(id: string): Promise<boolean> {
  try {
    const { stdout } = await exec('docker', ['inspect', '--format', '{{.State.OOMKilled}}', id]);
    return stdout.trim() === 'true';
  } catch {
    return false;
  }
}

async function waitForHealthz(port: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/healthz`);
      if (response.ok) return true;
    } catch {
      // not up yet
    }
    await sleep(500);
  }
  return false;
}

async function bootContainer(
  name: string,
  dbUrl: string,
  workbookDir: string,
  admission: number,
  limitMb: number,
): Promise<{ id: string; port: number }> {
  const id = await dockerRun([
    '-d', '--name', name,
    '--network', NETWORK,
    `--memory=${limitMb}m`, `--memory-swap=${limitMb}m`,
    '-v', `${workbookDir}:/app/var/workbooks:ro`,
    '-e', `DATABASE_URL=${dbUrl}`,
    '-e', 'NODE_ENV=development',
    '-e', `SUBMIT_MAX_CONCURRENT_RECALCULATIONS=${admission}`,
    '-e', 'WORKBOOK_STORAGE_DRIVER=filesystem',
    '-e', 'WORKBOOK_DIRECTORY=/app/var/workbooks',
    '-e', 'EXPORT_STORAGE_DRIVER=filesystem',
    '-e', 'EXPORT_DIRECTORY=/tmp/tide-exports',
    '-e', 'KEYCLOAK_ISSUER_URL=http://keycloak:8080/realms/tide',
    '-e', 'KEYCLOAK_AUDIENCE=tide-api',
    '-p', '127.0.0.1::3000',
    IMAGE,
  ]);
  const { stdout } = await exec('docker', ['port', id, '3000/tcp']);
  const port = Number(stdout.trim().split(':').pop());
  return { id, port };
}

async function submitOne(
  port: number,
  submission: { submissionId: string; entityId: string },
): Promise<WaveObservation> {
  const start = performance.now();
  try {
    const response = await fetch(`http://127.0.0.1:${port}/submissions/${submission.submissionId}/submit`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-tide-dev-tenant': TENANT,
        'x-tide-dev-user': `f52-${submission.entityId.slice(-4)}`,
        'x-tide-dev-entity': submission.entityId,
        'x-tide-dev-role': 'UNIT_APPROVER',
      },
      body: JSON.stringify({ submissionId: submission.submissionId, idempotencyKey: randomUUID(), comment: 'F52 Part B memory sweep.' }),
    });
    const responseMs = Math.round((performance.now() - start) * 1000) / 1000;
    const text = await response.text().catch(() => '');
    let body: { submission?: { state?: string }; event?: { toState?: string } } = {};
    try { body = JSON.parse(text) as typeof body; } catch { /* non-JSON error body */ }
    const state = body.event?.toState ?? body.submission?.state ?? null;
    const path: WaveObservation['path'] = state === 'PROCESSING' ? 'queued' : state === 'SUBMITTED' ? 'inline' : 'error';
    if (path === 'error') log('f52-submit-error', { submissionId: submission.submissionId, status: response.status, body: text.slice(0, 300) });
    return { submissionId: submission.submissionId, path, responseMs, httpStatus: response.status, responseState: state ?? `HTTP ${response.status}` };
  } catch (error) {
    const responseMs = Math.round((performance.now() - start) * 1000) / 1000;
    return {
      submissionId: submission.submissionId,
      path: 'error',
      responseMs,
      httpStatus: 0,
      responseState: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Client-side barrier: every request is prepared and parked; the last one to
 * arrive releases all five at once. This reproduces F50's StartBarrier over
 * HTTP — Promise.all alone lets fast requests finish before slow ones start.
 */
async function driveWave(
  port: number,
  submissions: readonly { submissionId: string; entityId: string }[],
  wave: number,
  admission: number,
  sequential: boolean,
): Promise<WaveResult> {
  let arrived = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const arrive = async (): Promise<void> => {
    arrived += 1;
    if (arrived === submissions.length) release();
    await gate;
  };

  let observations: WaveObservation[];
  if (sequential) {
    observations = [];
    for (const submission of submissions) observations.push(await submitOne(port, submission));
  } else {
    observations = await Promise.all(submissions.map(async (submission) => {
      await arrive();
      return submitOne(port, submission);
    }));
  }

  const inline = observations.filter((o) => o.path === 'inline').length;
  const queued = observations.filter((o) => o.path === 'queued').length;
  const splitExact = inline === admission && queued === submissions.length - admission;
  return { wave, inline, queued, splitExact, observations };
}

async function strandedCount(ownerDatabase: TideDatabase, submissionIds: readonly string[]): Promise<number> {
  if (submissionIds.length === 0) return 0;
  const { rows } = await sql<{ readonly count: number }>`
    SELECT count(*)::int AS count
    FROM submission
    WHERE submission_id = ANY(${sql.raw(`ARRAY[${submissionIds.map((id) => `'${id}'`).join(',')}]::uuid[]`)})
      AND state = 'PROCESSING'
  `.execute(ownerDatabase);
  return Number(rows[0]?.count ?? 0);
}

async function waitTerminalViaHost(
  ownerDatabase: TideDatabase,
  submissionIds: readonly string[],
  timeoutMs: number,
): Promise<void> {
  if (submissionIds.length === 0) return;
  const deadline = Date.now() + timeoutMs;
  const idsArray = sql.raw(`ARRAY[${submissionIds.map((id) => `'${id}'`).join(',')}]::uuid[]`);
  while (Date.now() < deadline) {
    const { rows } = await sql<{ readonly pending: number }>`
      SELECT count(*)::int AS pending
      FROM submission
      WHERE submission_id = ANY(${idsArray})
        AND state = 'PROCESSING'
    `.execute(ownerDatabase);
    if (Number(rows[0]?.pending ?? 0) === 0) return;
    await sleep(250);
  }
}

async function noHostQueueSession(ownerDatabase: TideDatabase): Promise<boolean> {
  const { rows } = await sql<{ readonly count: number }>`
    SELECT count(*)::int AS count
    FROM pg_stat_activity
    WHERE datname = current_database()
      AND application_name LIKE 'pgboss%'
  `.execute(ownerDatabase);
  return Number(rows[0]?.count ?? 0) === 0;
}

async function writeWorkbookDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'f52-workbooks-'));
  await writeFile(path.join(dir, `${DEMO_WORKBOOK_FILE_ID}.json`), `${JSON.stringify(DEMO_WORKBOOK.def)}\n`, 'utf8');
  await writeFile(path.join(dir, `${DEBT_PLAN_WORKBOOK_FILE_ID}.json`), `${JSON.stringify(DEBT_PLAN_WORKBOOK.def)}\n`, 'utf8');
  return dir;
}

function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? null;
}

async function runMemoryPoint(admission: number, limitMb: number, sequentialWave1: boolean): Promise<PointResult> {
  let fixture: F37Fixture | undefined;
  let workbookDir: string | undefined;
  let containerId: string | undefined;
  const containerName = `f52-api-a${admission}-${limitMb}-${Date.now().toString(36)}`;
  try {
    fixture = await createF37Fixture('c3-five-way', 'five-tables-plus-edge-analysed', 10, admission);
    for (const submission of fixture.workloadSubmissions) await prepareCashSubmission(fixture, submission);

    await fixture.stopQueue();
    const hostClear = await noHostQueueSession(fixture.ownerDatabase);
    log('f52-no-host-worker', { admission, hostClear });
    if (!hostClear) {
      return invalidPoint(admission, limitMb, 'F52_NO_HOST_WORKER=NO — a host pgboss session survived stopQueue');
    }

    workbookDir = await writeWorkbookDir();
    const dbUrl = containerDbUrl(fixture.testDatabase.connectionString);
    const booted = await bootContainer(containerName, dbUrl, workbookDir, admission, limitMb);
    containerId = booted.id;
    const healthy = await waitForHealthz(booted.port, 90_000);
    if (!healthy) {
      const { stdout: logs } = await exec('docker', ['logs', '--tail', '40', containerId]).catch(() => ({ stdout: '' }));
      log('f52-container-unhealthy', { admission, logs });
      return invalidPoint(admission, limitMb, 'container did not answer /healthz within 90s');
    }

    const waves: WaveResult[] = [];
    const responseMsByPath: number[] = [];
    const allQueuedIds: string[] = [];
    for (let index = 0; index < WAVES; index += 1) {
      const slice = fixture.workloadSubmissions.slice(index * F37_C3_WIDTH, (index + 1) * F37_C3_WIDTH);
      const wave = await driveWave(booted.port, slice, index + 1, admission, sequentialWave1 && index === 0);
      waves.push(wave);
      for (const o of wave.observations) responseMsByPath.push(o.responseMs);
      allQueuedIds.push(...wave.observations.filter((o) => o.path === 'queued').map((o) => o.submissionId));
      await waitTerminalViaHost(fixture.ownerDatabase, wave.observations.map((o) => o.submissionId), TERMINAL_WAIT_MS);
      log('f52-wave', { admission, wave: index + 1, inline: wave.inline, queued: wave.queued, splitExact: wave.splitExact });
    }

    const peak = await readCgroupPeak(containerId);
    const oomEvents = await readOomEvents(containerId);
    const oomKilled = await inspectOom(containerId);
    const { stdout: nodeEnvOut } = await exec('docker', ['exec', containerId, 'printenv', 'NODE_ENV']).catch(() => ({ stdout: 'unknown' }));
    const stranded = await strandedCount(fixture.ownerDatabase, allQueuedIds);

    const waveSplitExact = waves.every((w) => w.splitExact);
    // `stranded` belongs in validity, not only in the report. waitTerminalViaHost
    // returns silently when its deadline passes, so a point whose queued work
    // never finished would otherwise read its peak early and still be VALID —
    // understating exactly the number this instrument exists to produce.
    const valid = waveSplitExact && peak.bytes !== null && !sequentialWave1 && stranded === 0;
    return {
      admission,
      limitMb,
      peakBytes: peak.bytes,
      peakMb: peak.bytes === null ? null : Math.round((peak.bytes / 1048576) * 100) / 100,
      cgroupFile: peak.file,
      oomKilled,
      oomEvents,
      waves,
      waveSplitExact,
      p95Ms: percentile(responseMsByPath, 95),
      maxMs: responseMsByPath.length ? Math.max(...responseMsByPath) : null,
      strandedSubmissions: stranded,
      containerNodeEnv: nodeEnvOut.trim(),
      valid,
      invalidReason: valid ? null : (!waveSplitExact ? 'a wave split was not exact' : peak.bytes === null ? 'cgroup peak unreadable' : 'sequential drive'),
    };
  } finally {
    if (containerId) await dockerRm(containerId);
    if (workbookDir) await rm(workbookDir, { recursive: true, force: true }).catch(() => undefined);
    await fixture?.close();
  }
}

function invalidPoint(admission: number, limitMb: number, reason: string): PointResult {
  return {
    admission, limitMb, peakBytes: null, peakMb: null, cgroupFile: 'UNREADABLE',
    oomKilled: false, oomEvents: 0, waves: [], waveSplitExact: false,
    p95Ms: null, maxMs: null, strandedSubmissions: 0, containerNodeEnv: 'unknown',
    valid: false, invalidReason: reason,
  };
}

/**
 * Calibration container: allocate AND touch exactly 128 MiB and require the
 * kernel high-water mark to rise by that much (band 112-160 MiB). A reader that
 * reports half the increase fails the band. `disabledReader` zeroes the reader
 * to prove the control can go red.
 */
async function runCalibration(disabledReader: boolean): Promise<{ deltaMb: number; passed: boolean }> {
  const name = `f52-calib-${disabledReader ? 'disabled' : 'live'}-${Date.now().toString(36)}`;
  const script = [
    'const fs=require("node:fs");',
    `const read=()=>{try{return Number(fs.readFileSync("/sys/fs/cgroup/memory.peak","utf8").trim())}catch(e){return Number(fs.readFileSync("/sys/fs/cgroup/memory.max_usage_in_bytes","utf8").trim())}};`,
    disabledReader ? 'const reader=()=>0;' : 'const reader=read;',
    'const before=reader();',
    `const buf=Buffer.alloc(${CALIBRATION_MIB}*1024*1024);`,
    'for(let i=0;i<buf.length;i+=4096){buf[i]=7;}',
    'buf[buf.length-1]=7;',
    'const after=reader();',
    'console.log(JSON.stringify({before,after,deltaMb:(after-before)/1048576}));',
  ].join('');
  let containerId: string | undefined;
  try {
    containerId = await dockerRun([
      '-d', '--name', name, `--memory=${LIMIT_MB}m`, `--memory-swap=${LIMIT_MB}m`,
      '--entrypoint', 'node', IMAGE, '-e', script,
    ]);
    await exec('docker', ['wait', containerId]);
    const { stdout } = await exec('docker', ['logs', containerId]);
    const parsed = JSON.parse(stdout.trim().split('\n').pop() ?? '{}') as { deltaMb?: number };
    const deltaMb = Math.round((parsed.deltaMb ?? 0) * 100) / 100;
    const passed = deltaMb >= CALIBRATION_BAND[0] && deltaMb <= CALIBRATION_BAND[1];
    return { deltaMb, passed };
  } finally {
    if (containerId) await dockerRm(containerId);
  }
}

function decisionRow(peakMb: number | null, limitMb: number): 'FITS' | 'NEEDS_MORE' | 'REFUSED' | 'NOT_MEASURED' {
  if (peakMb === null) return 'NOT_MEASURED';
  if (peakMb <= HEADROOM_RULE * limitMb) return 'FITS';
  if (peakMb <= limitMb) return 'NEEDS_MORE';
  return 'REFUSED';
}

/**
 * Idle baseline: the container booted, healthy, no waves driven. It answers
 * "how much of the per-point peak is recalc work and how much is just the
 * running API" — which is what makes the flat curve across admissions legible.
 */
async function runIdleBaseline(): Promise<{ peakMb: number | null; cgroupFile: string }> {
  let fixture: F37Fixture | undefined;
  let workbookDir: string | undefined;
  let containerId: string | undefined;
  const name = `f52-api-idle-${Date.now().toString(36)}`;
  try {
    fixture = await createF37Fixture('c3-five-way', 'five-tables-plus-edge-analysed', 10, 2);
    await fixture.stopQueue();
    workbookDir = await writeWorkbookDir();
    const booted = await bootContainer(name, containerDbUrl(fixture.testDatabase.connectionString), workbookDir, 2, LIMIT_MB);
    containerId = booted.id;
    if (!(await waitForHealthz(booted.port, 90_000))) return { peakMb: null, cgroupFile: 'UNREADABLE' };
    await sleep(15_000);
    const peak = await readCgroupPeak(containerId);
    return { peakMb: peak.bytes === null ? null : Math.round((peak.bytes / 1048576) * 100) / 100, cgroupFile: peak.file };
  } finally {
    if (containerId) await dockerRm(containerId);
    if (workbookDir) await rm(workbookDir, { recursive: true, force: true }).catch(() => undefined);
    await fixture?.close();
  }
}

async function main(): Promise<void> {
  log('f52-partb-start', { image: IMAGE, network: NETWORK, probe: PROBE, admissions: ADMISSIONS, waves: WAVES, limitMb: LIMIT_MB });

  if (process.argv.includes('--idle')) {
    const idle = await runIdleBaseline();
    log('f52-idle-baseline', idle);
    return;
  }

  // Instrument controls first — a blind sampler must be shown to fail.
  const calibDisabled = await runCalibration(true);
  log('f52-calibration-disabled', calibDisabled);
  const calibLive = await runCalibration(false);
  log('f52-calibration-live', calibLive);

  // Sequential-drive negative: one wave driven sequentially must fail the split.
  const seqNegative = await runMemoryPoint(2, LIMIT_MB, true);
  const seqWave1 = seqNegative.waves[0];
  const sequentialNegativeRed = seqWave1 ? !seqWave1.splitExact : false;
  log('f52-sequential-negative', { splitExact: seqWave1?.splitExact ?? null, red: sequentialNegativeRed });

  const points: PointResult[] = [];
  for (const admission of ADMISSIONS) {
    const point = await runMemoryPoint(admission, LIMIT_MB, false);
    log('f52-point', {
      admission, peakMb: point.peakMb, cgroupFile: point.cgroupFile, oomKilled: point.oomKilled,
      oomEvents: point.oomEvents, p95Ms: point.p95Ms, maxMs: point.maxMs,
      waveSplitExact: point.waveSplitExact, stranded: point.strandedSubmissions,
      valid: point.valid, invalidReason: point.invalidReason,
    });
    points.push(point);
  }

  const p4 = points.find((p) => p.admission === 4) ?? null;
  const p2 = points.find((p) => p.admission === 2) ?? null;
  let diagnostic: PointResult | null = null;
  if (!PROBE && p4 && (p4.oomKilled || (p4.peakMb !== null && p4.peakMb > LIMIT_MB))) {
    diagnostic = await runMemoryPoint(4, DIAGNOSTIC_LIMIT_MB, false);
    log('f52-diagnostic', { admission: 4, limitMb: DIAGNOSTIC_LIMIT_MB, peakMb: diagnostic.peakMb, oomKilled: diagnostic.oomKilled });
  }

  const p4Basis = p4?.oomKilled ? (diagnostic?.peakMb ?? null) : (p4?.peakMb ?? null);
  const p4Row = p4?.oomKilled ? 'REFUSED' : decisionRow(p4?.peakMb ?? null, LIMIT_MB);
  const p2Row = decisionRow(p2?.peakMb ?? null, LIMIT_MB);

  const artifact = {
    round: 'F52-PartB',
    machine: 'ARM64 Apple-silicon laptop, Docker Desktop Linux VM, Compose PostgreSQL 17',
    image: IMAGE,
    probe: PROBE,
    limitMb: LIMIT_MB,
    headroomRule: HEADROOM_RULE,
    calibration: { disabled: calibDisabled, live: calibLive, band: CALIBRATION_BAND },
    sequentialNegative: { wave: seqWave1 ?? null, red: sequentialNegativeRed },
    points,
    diagnostic,
    decision: { p4Basis, p4Row, p2Row },
  };
  const artifactPath = path.resolve(__dirname, '../../../../founder docs/F52-results/f52-partb-measurement.json');
  await writeFile(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  log('f52-partb-artifact', { artifactPath });

  log('f52-partb-summary', {
    calibrationLivePassed: calibLive.passed,
    calibrationDisabledRed: !calibDisabled.passed,
    sequentialNegativeRed,
    points: points.map((p) => ({ admission: p.admission, peakMb: p.peakMb, oomKilled: p.oomKilled, valid: p.valid })),
    p4Row, p2Row,
  });
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error('F52 Part B failed:', error instanceof Error ? error.stack : String(error));
    process.exit(1);
  },
);
