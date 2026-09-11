#!/usr/bin/env node

import { spawn, spawnSync } from 'node:child_process';
import { accessSync, constants, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..');
function checkoutRevision() {
  const result = spawnSync('git', ['-C', repoRoot, 'rev-parse', '--short', 'HEAD'], {
    encoding: 'utf8',
  });
  return result.status === 0 && result.stdout.trim().length > 0 ? result.stdout.trim() : 'unknown';
}

const expectedBuildRevision = process.env.DEMO_PREFLIGHT_EXPECTED_REVISION ?? checkoutRevision();

export function normalizeNodeVersion(value) {
  const bare = value.trim().replace(/^v/u, '');
  if (!/^\d+\.\d+\.\d+$/u.test(bare)) throw new Error(`invalid Node version: ${value}`);
  return { bare, runtime: `v${bare}` };
}

const expectedNodeVersion = normalizeNodeVersion(readFileSync(join(repoRoot, '.nvmrc'), 'utf8'));
const rootPackage = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
const expectedIssuer = 'http://keycloak.localhost:8081/realms/tide';
const stackMode = process.env.DEMO_PREFLIGHT_STACK === '1';
const stackApiBase = process.env.DEMO_PREFLIGHT_STACK_API_BASE ?? 'http://127.0.0.1:3000';
const stackWebBase = process.env.DEMO_PREFLIGHT_STACK_WEB_BASE ?? 'http://127.0.0.1:8080';
const stackKeycloakBase = process.env.DEMO_PREFLIGHT_STACK_KEYCLOAK_BASE ?? 'http://127.0.0.1:8081';
const stackResetContract = process.env.DEMO_PREFLIGHT_RESET_CONTRACT;
// pg-boss warned at roughly 433 seconds in the acceptance environment. Keep
// this limit well below that material drift while allowing normal clock jitter.
export const CLOCK_SKEW_LIMIT_SECONDS = 60;
const localDatabasePattern = /^postgres(?:ql)?:\/\/tide:[^@]+@(127\.0\.0\.1|localhost):(5432|15432)\/tide(?:\?.*)?$/;
const databaseUrl = process.env.DATABASE_URL ?? 'postgresql://tide:tide_dev_password@127.0.0.1:5432/tide';
const workbookDirectory = join(repoRoot, 'var', 'workbooks');
const exportDirectory = join(repoRoot, 'var', 'exports');

export function isLocalDatabaseUrl(value) {
  return localDatabasePattern.test(value);
}

export function clockSkewSeconds(databaseEpoch, hostEpoch) {
  if (!Number.isFinite(databaseEpoch) || !Number.isFinite(hostEpoch)) return Number.POSITIVE_INFINITY;
  return Math.abs(databaseEpoch - hostEpoch);
}

export function isClockSkewAcceptable(databaseEpoch, hostEpoch, limit = CLOCK_SKEW_LIMIT_SECONDS) {
  return clockSkewSeconds(databaseEpoch, hostEpoch) <= limit;
}

export function isExpectedResetResult(value, demonstrationPeriodCode = value?.periods?.[1]?.code) {
  const periods = value?.periods;
  const yearPeriod = value?.yearPeriod;
  const entities = value?.expectedEntities;
  const rows = value?.issuedRows;
  const expectedPeriodCodes = ['2026-03', demonstrationPeriodCode];
  if (
    value?.event !== 'demo_reset_complete'
    || !Array.isArray(periods)
    || periods.length !== expectedPeriodCodes.length
    || typeof yearPeriod?.periodId !== 'string'
    || yearPeriod.code !== '2026'
    || typeof demonstrationPeriodCode !== 'string'
    || demonstrationPeriodCode === '2026-03'
    || JSON.stringify(periods.map((period) => period?.code)) !== JSON.stringify(expectedPeriodCodes)
    || periods.some((period) => typeof period?.periodId !== 'string')
    || periods.some((period) => period.periodId === yearPeriod.periodId)
    || value.issued !== 25
    || value.skipped !== 0
    || !Array.isArray(entities)
    || !Array.isArray(rows)
    || entities.length !== 4
    || rows.length !== 25
  ) return false;

  const expectedCodes = ['PARENT', 'UNIT_A', 'UNIT_B', 'UNIT_C'];
  const expectedTemplates = ['CASHFLOW_DEMO', 'DEBT_PLAN'];
  const expectedAnnualTemplate = 'OBJECTIVE_REGISTER';
  const actualCodes = entities.map((entity) => entity.code).sort();
  if (JSON.stringify(actualCodes) !== JSON.stringify(expectedCodes)) return false;
  const expectedEntityIds = entities.map((entity) => entity.entityId).sort();
  const parentId = entities.find((entity) => entity.code === 'PARENT')?.entityId;
  const hasExpectedRows = (templateRows) => {
    const unitRows = templateRows.filter((row) => row.kind === 'UNIT');
    const consolidatedRows = templateRows.filter((row) => row.kind === 'CONSOLIDATED');
    const actualUnitIds = unitRows.map((row) => row.entityId).sort();
    return templateRows.length === 5
      && JSON.stringify(actualUnitIds) === JSON.stringify(expectedEntityIds)
      && consolidatedRows.length === 1
      && consolidatedRows[0]?.entityId === parentId
      && templateRows.every((row) => row.state === 'DRAFT');
  };
  const monthlyRowsValid = periods.every((period) => expectedTemplates.every((templateCode) => {
    const templateRows = rows.filter((row) => (
      row.templateCode === templateCode
      && row.periodId === period.periodId
      && row.periodCode === period.code
    ));
    return hasExpectedRows(templateRows);
  }));
  const annualRows = rows.filter((row) => (
    row.templateCode === expectedAnnualTemplate
    && row.periodId === yearPeriod.periodId
    && row.periodCode === yearPeriod.code
  ));
  return monthlyRowsValid && hasExpectedRows(annualRows);
}

function isJsonObject(value) {
  return value !== null && typeof value === 'object';
}

export function isRecognizableViteResponse({ configText, html }) {
  try {
    const config = JSON.parse(configText);
    return isJsonObject(config)
      && config.apiBaseUrl === '/api'
      && isJsonObject(config.keycloak)
      && config.keycloak.clientId === 'tide-web'
      && config.keycloak.issuerUrl === expectedIssuer
      && html.includes('<html lang="vi">')
      && html.includes('/src/main.tsx');
  } catch {
    return false;
  }
}

export function isBuildIdentity(value, expectedRevision = expectedBuildRevision) {
  return typeof value === 'string'
    && value.length > 0
    && value !== 'unknown'
    && expectedRevision !== 'unknown'
    && value === expectedRevision;
}

export function isRecognizableApiHealth(body, expectedRevision = expectedBuildRevision) {
  try {
    const value = JSON.parse(body);
    return value?.status === 'ok' && value?.service === 'api' && isBuildIdentity(value?.version, expectedRevision);
  } catch {
    return false;
  }
}

export function isRecognizableWebHealth(body, expectedRevision = expectedBuildRevision) {
  try {
    const value = JSON.parse(body);
    return value?.status === 'ok' && value?.service === 'web' && isBuildIdentity(value?.version, expectedRevision);
  } catch {
    return false;
  }
}

export function isProcessGroupGone(pid) {
  if (!pid) return true;
  if (process.platform === 'linux') {
    try {
      for (const entry of readdirSync('/proc')) {
        if (!/^\d+$/u.test(entry)) continue;
        try {
          const stat = readFileSync(`/proc/${entry}/stat`, 'utf8');
          const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
          if (Number(fields[2]) === pid && fields[0] !== 'Z') return false;
        } catch {
          // A process can disappear while /proc is being read.
        }
      }
      return true;
    } catch {
      // Fall back to the portable process-group probe below.
    }
  }
  try {
    process.kill(-pid, 0);
    return false;
  } catch (error) {
    return error?.code === 'ESRCH';
  }
}

function fail(message) {
  process.stderr.write(`demo-preflight: FAIL — ${message}\n`);
  process.exit(1);
}

function commandExists(command) {
  return spawnSync('sh', ['-c', `command -v ${command}`], { stdio: 'ignore' }).status === 0;
}

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    ...options,
  });
}

function portHasListener(port) {
  const result = run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t']);
  if (result.status !== 0 && result.status !== 1) {
    fail(`không đọc được trạng thái port ${port}`);
  }
  return result.status === 0 && result.stdout.trim().length > 0;
}

function curl(url, args = [], allowHttpError = false) {
  const curlArgs = [
    '--silent',
    '--show-error',
    '--retry',
    '3',
    '--retry-all-errors',
    '--retry-delay',
    '1',
    '--connect-timeout',
    '2',
    '--max-time',
    '15',
    ...args,
  ];
  if (!allowHttpError) curlArgs.push('--fail');
  curlArgs.push(url);
  return run('curl', curlArgs);
}

function assertOwnedPort(port, url, expectedBody) {
  if (!portHasListener(port)) {
    process.stdout.write(`demo-preflight: PASS — port ${port} đang trống\n`);
    return;
  }
  const response = curl(url);
  if (response.status !== 0 || (expectedBody !== undefined && !expectedBody(response.stdout))) {
    fail(`port ${port} đang bị một service không đúng TIDE chiếm dụng`);
  }
  process.stdout.write(`demo-preflight: PASS — port ${port} thuộc service TIDE mong đợi\n`);
}

function assertWebPort(port) {
  if (!portHasListener(port)) {
    process.stdout.write(`demo-preflight: PASS — port ${port} đang trống\n`);
    return;
  }
  const health = curl('http://127.0.0.1:8080/healthz');
  if (health.status === 0 && isRecognizableWebHealth(health.stdout)) {
    process.stdout.write('demo-preflight: PASS — port 8080 thuộc web Nginx của TIDE\n');
    return;
  }
  const config = curl('http://127.0.0.1:8080/config.json');
  const html = curl('http://127.0.0.1:8080/');
  if (
    config.status === 0
    && html.status === 0
    && isRecognizableViteResponse({ configText: config.stdout, html: html.stdout })
  ) {
    process.stdout.write('demo-preflight: PASS — port 8080 thuộc Vite dev server của TIDE\n');
    return;
  }
  fail('port 8080 đang bị service không đúng TIDE chiếm dụng');
}

function assertWritable(directory, label) {
  try {
    mkdirSync(directory, { recursive: true });
    accessSync(directory, constants.W_OK);
    const probe = join(directory, `.demo-preflight-${process.pid}`);
    writeFileSync(probe, 'ok', { flag: 'wx' });
    rmSync(probe);
  } catch {
    fail(`${label} không writable`);
  }
  process.stdout.write(`demo-preflight: PASS — ${label} writable\n`);
}

function assertKeycloak() {
  const result = curl(`${expectedIssuer}/.well-known/openid-configuration`);
  if (result.status !== 0) {
    fail('Keycloak OIDC discovery không trả HTTP 200');
  }
  let discovery;
  try {
    discovery = JSON.parse(result.stdout);
  } catch {
    fail('Keycloak OIDC discovery không phải JSON hợp lệ');
  }
  if (discovery.issuer !== expectedIssuer) {
    fail('issuer Keycloak không khớp keycloak.localhost:8081');
  }
  process.stdout.write(`demo-preflight: PASS — Keycloak issuer ${expectedIssuer}\n`);
}

function assertDatabaseClock() {
  const result = run('docker', [
    'compose', 'exec', '-T', 'postgres',
    'psql', '-U', 'tide', '-d', 'tide', '-Atqc',
    'SELECT extract(epoch FROM clock_timestamp())::double precision',
  ], { timeout: 15_000 });
  if (result.error || result.status !== 0) {
    fail('không đọc được clock PostgreSQL trong thời hạn 15 giây');
  }
  const databaseEpoch = Number(result.stdout.trim());
  const hostEpoch = Date.now() / 1_000;
  const skew = clockSkewSeconds(databaseEpoch, hostEpoch);
  if (!isClockSkewAcceptable(databaseEpoch, hostEpoch)) {
    fail(`clock PostgreSQL lệch ${skew.toFixed(1)} giây; cần đồng bộ Docker/host trước khi demo`);
  }
  process.stdout.write(`demo-preflight: PASS — PostgreSQL clock skew ${skew.toFixed(1)}s (limit ${CLOCK_SKEW_LIMIT_SECONDS}s)\n`);
}

function parseResetResult(output) {
  const lines = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    try {
      const value = JSON.parse(lines[index]);
      if (value.event === 'demo_reset_complete') return value;
    } catch {
      // The reset command emits progress lines before its final JSON contract.
    }
  }
  return undefined;
}

async function fetchWithTimeout(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    return { ok: response.ok, status: response.status, text: await response.text() };
  } finally {
    clearTimeout(timer);
  }
}

async function runStackPreflight() {
  if (!stackResetContract) fail('stack preflight thiếu DEMO_PREFLIGHT_RESET_CONTRACT');

  let resetResult;
  try {
    resetResult = JSON.parse(readFileSync(stackResetContract, 'utf8').trim());
  } catch {
    fail('stack preflight không đọc được contract demo:reset thật');
  }
  const demonstrationPeriodCode = process.env.DEMO_PERIOD_CODE;
  if (!isExpectedResetResult(resetResult, demonstrationPeriodCode)) {
    fail('stack preflight contract không đúng 2026-03 + kỳ demo được suy ra + YEAR 2026 / 2 mẫu biểu theo tháng và OBJECTIVE_REGISTER theo năm x (4 UNIT + 1 CONSOLIDATED) / DRAFT');
  }
  process.stdout.write(`demo-preflight: PASS — issuance contract thật đúng end state 2026-03 + ${resetResult.periods[1].code} + YEAR ${resetResult.yearPeriod.code}, 25 hồ sơ trên 3 mẫu biểu/kỳ phát hành, tất cả DRAFT\n`);

  let oidc;
  try {
    oidc = await fetchWithTimeout(`${stackKeycloakBase}/realms/tide/.well-known/openid-configuration`);
  } catch {
    fail('stack preflight không kết nối được Keycloak OIDC');
  }
  if (!oidc.ok) fail(`stack preflight Keycloak trả HTTP ${oidc.status}`);
  try {
    if (JSON.parse(oidc.text).issuer !== expectedIssuer) {
      fail('stack preflight issuer Keycloak không khớp canonical issuer');
    }
  } catch {
    fail('stack preflight Keycloak OIDC không phải JSON hợp lệ');
  }
  process.stdout.write(`demo-preflight: PASS — Keycloak issuer ${expectedIssuer}\n`);

  let apiHealth;
  try {
    apiHealth = await fetchWithTimeout(`${stackApiBase}/healthz`);
  } catch {
    fail('stack preflight không kết nối được API');
  }
  if (!apiHealth.ok || !isRecognizableApiHealth(apiHealth.text, expectedBuildRevision)) {
    fail(`stack preflight API không healthy hoặc revision không khớp checkout (HTTP ${apiHealth.status}, expected ${expectedBuildRevision})`);
  }
  process.stdout.write('demo-preflight: PASS — API Compose healthy\n');

  let webHealth;
  try {
    webHealth = await fetchWithTimeout(`${stackWebBase}/healthz`);
  } catch {
    fail('stack preflight không kết nối được web');
  }
  if (!webHealth.ok || !isRecognizableWebHealth(webHealth.text, expectedBuildRevision)) {
    fail(`stack preflight web không phải TIDE Nginx của checkout (HTTP ${webHealth.status}, expected ${expectedBuildRevision})`);
  }
  process.stdout.write('demo-preflight: PASS — web Compose healthy\n');
}

export function runChildWithTimeout(child, { timeoutMs, graceMs }) {
  return new Promise((resolve, reject) => {
    let timedOut = false;
    let finished = false;
    let timeoutHandle;
    let killHandle;
    let leaderExit;

    const isGroupGone = () => isProcessGroupGone(child.pid);

    const waitForGroupGone = async (waitMs) => {
      const deadline = Date.now() + waitMs;
      while (!isGroupGone() && Date.now() < deadline) {
        await new Promise((waitResolve) => setTimeout(waitResolve, 25));
      }
      return isGroupGone();
    };

    const signalGroup = (signal) => {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, signal);
      } catch {
        try { child.kill(signal); } catch { /* process already exited */ }
      }
    };
    const finish = (status, signal, error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeoutHandle);
      clearTimeout(killHandle);
      resolve({ status, signal, error, timedOut });
    };

    const onClose = (status, signal) => {
      leaderExit = { status, signal };
      if (!timedOut || isGroupGone()) finish(status, signal);
    };
    child.once('close', onClose);
    child.once('error', (error) => {
      leaderExit = { status: null, signal: null, error };
      if (!timedOut || isGroupGone()) finish(null, null, error);
    });
    timeoutHandle = setTimeout(() => {
      timedOut = true;
      signalGroup('SIGTERM');
      killHandle = setTimeout(async () => {
        signalGroup('SIGKILL');
        const gone = await waitForGroupGone(Math.max(graceMs, 1_000));
        if (!gone) {
          reject(new Error('timed-out process group did not exit after SIGKILL'));
          return;
        }
        finish(leaderExit?.status ?? null, leaderExit?.signal ?? 'SIGKILL');
      }, graceMs);
    }, timeoutMs);
  });
}

async function runDemoReset() {
  const output = [];
  const errors = [];
  const child = spawn('pnpm', ['demo:reset'], {
    cwd: repoRoot,
    detached: true,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      KEYCLOAK_ISSUER_URL: expectedIssuer,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => output.push(chunk.toString()));
  child.stderr.on('data', (chunk) => errors.push(chunk.toString()));

  const exit = await runChildWithTimeout(child, { timeoutMs: 120_000, graceMs: 3_000 });

  if (exit.timedOut) fail('demo:reset vượt quá 120 giây');
  if (exit.status !== 0) {
    const detail = errors.join('').includes('non-local') ? 'database không local' : 'demo:reset thất bại';
    fail(`${detail} (exit ${exit.status ?? 'unknown'})`);
  }

  const result = parseResetResult(output.join(''));
  if (!isExpectedResetResult(result)) {
    fail('demo:reset không trả đúng end state 2026-03 + kỳ demo được suy ra + YEAR 2026 / 2 mẫu biểu theo tháng và OBJECTIVE_REGISTER theo năm x (4 UNIT + 1 CONSOLIDATED) / DRAFT');
  }
  process.stdout.write(`demo-preflight: PASS — demo:reset end state 2026-03 + ${result.periods[1].code} + YEAR ${result.yearPeriod.code}, 25 hồ sơ trên 3 mẫu biểu/kỳ phát hành, tất cả DRAFT\n`);
}

async function main() {
  if (rootPackage.engines?.node !== expectedNodeVersion.bare) {
    fail('.nvmrc và engines.node không đồng nhất');
  }
  if (process.version !== expectedNodeVersion.runtime) fail(`Node phải là ${expectedNodeVersion.runtime}`);
  process.stdout.write(`demo-preflight: PASS — Node ${expectedNodeVersion.runtime}\n`);

  if (stackMode) {
    await runStackPreflight();
    return;
  }

  for (const command of ['node', 'pnpm', 'docker', 'curl', 'lsof']) {
    if (!commandExists(command)) fail(`thiếu command ${command}`);
  }
  if (run('docker', ['compose', 'version'], { stdio: 'ignore' }).status !== 0) {
    fail('docker compose không khả dụng');
  }
  if (run('docker', ['info'], { stdio: 'ignore' }).status !== 0) {
    fail('Docker daemon không reachable');
  }
  process.stdout.write('demo-preflight: PASS — required commands và Docker reachable\n');

  if (!isLocalDatabaseUrl(databaseUrl)) {
    fail('refusing to use a non-local tide database');
  }
  process.stdout.write('demo-preflight: PASS — database URL là local (credentials không được in)\n');

  assertDatabaseClock();
  assertOwnedPort(3000, 'http://127.0.0.1:3000/healthz', (body) => isRecognizableApiHealth(body));
  assertWebPort(8080);
  if (!portHasListener(8081)) fail('port 8081 chưa có Keycloak mong đợi');
  assertKeycloak();
  assertWritable(workbookDirectory, 'var/workbooks');
  assertWritable(exportDirectory, 'var/exports');
  await runDemoReset();
  process.stdout.write('demo-preflight: PASS — không tự khởi động container; demo:reset đã tự dọn API tạm\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
