#!/usr/bin/env node

import { spawn, spawnSync } from 'node:child_process';
import { accessSync, constants, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const expectedNode = 'v22.18.0';
const expectedIssuer = 'http://keycloak.localhost:8081/realms/tide';
const localDatabasePattern = /^postgres(?:ql)?:\/\/tide:[^@]+@(127\.0\.0\.1|localhost):5432\/tide(?:\?.*)?$/;
const databaseUrl = process.env.DATABASE_URL ?? 'postgresql://tide:tide_dev_password@127.0.0.1:5432/tide';
const workbookDirectory = join(repoRoot, 'var', 'workbooks');
const exportDirectory = join(repoRoot, 'var', 'exports');

export function isLocalDatabaseUrl(value) {
  return localDatabasePattern.test(value);
}

export function isExpectedResetResult(value) {
  return value?.event === 'demo_reset_complete'
    && value.period === '2026-03'
    && value.issued === 5
    && JSON.stringify(value.units) === JSON.stringify(['UNIT_A', 'UNIT_B', 'UNIT_C', 'PARENT'])
    && value.states?.UNIT === 'DRAFT'
    && value.states?.CONSOLIDATED === 'DRAFT';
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

function curl(url, args = []) {
  return run('curl', [
    '--silent',
    '--show-error',
    '--fail',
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
    url,
  ]);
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

  const exit = await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        child.kill('SIGTERM');
      }
      resolve({ status: null, timedOut: true });
    }, 120_000);
    child.once('close', (status, signal) => {
      clearTimeout(timer);
      resolve({ status, signal, timedOut: false });
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      resolve({ status: null, error, timedOut: false });
    });
  });

  if (exit.timedOut) fail('demo:reset vượt quá 120 giây');
  if (exit.status !== 0) {
    const detail = errors.join('').includes('non-local') ? 'database không local' : 'demo:reset thất bại';
    fail(`${detail} (exit ${exit.status ?? 'unknown'})`);
  }

  const result = parseResetResult(output.join(''));
  if (!isExpectedResetResult(result)) {
    fail('demo:reset không trả đúng end state 2026-03 / 4 UNIT + 1 CONSOLIDATED / DRAFT');
  }
  process.stdout.write('demo-preflight: PASS — demo:reset end state 2026-03, 5 hồ sơ, tất cả DRAFT\n');
}

async function main() {
  if (process.version !== expectedNode) fail(`Node phải là ${expectedNode}`);
  process.stdout.write(`demo-preflight: PASS — Node ${expectedNode}\n`);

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

  assertOwnedPort(3000, 'http://127.0.0.1:3000/healthz', (body) => body.includes('"status":"ok"'));
  assertOwnedPort(8080, 'http://127.0.0.1:8080/healthz', (body) => body.includes('"service":"web"'));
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
