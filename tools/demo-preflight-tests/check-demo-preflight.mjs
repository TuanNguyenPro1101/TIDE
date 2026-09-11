import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  isExpectedResetResult,
  isBuildIdentity,
  isRecognizableApiHealth,
  isClockSkewAcceptable,
  isLocalDatabaseUrl,
  isProcessGroupGone,
  isRecognizableViteResponse,
  isRecognizableWebHealth,
  normalizeNodeVersion,
  runChildWithTimeout,
} from '../demo-preflight.mjs';

const testDirectory = path.dirname(fileURLToPath(import.meta.url));

assert.deepEqual(normalizeNodeVersion('22.18.0'), {
  bare: '22.18.0',
  runtime: 'v22.18.0',
}, 'a bare .nvmrc value must compare as bare to engines and v-prefixed to process.version');
assert.deepEqual(normalizeNodeVersion('v22.18.0'), {
  bare: '22.18.0',
  runtime: 'v22.18.0',
}, 'a v-prefixed version must normalize to the same semantic version');

assert.equal(
  isLocalDatabaseUrl('postgresql://tide:fixture-password@127.0.0.1:5432/tide'),
  true,
  'the supported local database URL must pass',
);
assert.equal(
  isLocalDatabaseUrl('postgresql://tide:fixture-password@127.0.0.1:15432/tide'),
  true,
  'the supported worktree database URL must pass',
);
assert.equal(
  isLocalDatabaseUrl('postgresql://tide:fixture-password@database.example:5432/tide'),
  false,
  'a remote database URL must be refused',
);
assert.equal(
  isLocalDatabaseUrl('postgresql://tide:fixture-password@127.0.0.1:5433/tide'),
  false,
  'a non-demo database port must be refused',
);

assert.equal(
  isClockSkewAcceptable(1_700_000_000, 1_700_000_000.5),
  true,
  'normal host and database clock jitter must pass',
);
assert.equal(
  isClockSkewAcceptable(1_700_000_000, 1_700_000_061),
  false,
  'material host-ahead clock drift must fail before pg-boss warns',
);
assert.equal(
  isClockSkewAcceptable(1_700_000_061, 1_700_000_000),
  false,
  'material database-ahead clock drift must fail before pg-boss warns',
);

const demoPeriodHelper = path.resolve(testDirectory, '../demo-period.sh');
const validDemoPeriod = spawnSync(
  'bash',
  ['-c', `source "${demoPeriodHelper}"; demo_period_code_for_today`],
  {
    encoding: 'utf8',
    env: { ...process.env, DEMO_TODAY: '2026-08-18', DEMO_CALENDAR_END: '2026-12-31' },
  },
);
assert.equal(validDemoPeriod.status, 0, 'a current month inside the seeded calendar must be usable');
assert.equal(validDemoPeriod.stdout, '2026-09', 'the demonstration period must follow today');

const expiredDemoPeriod = spawnSync(
  'bash',
  ['-c', `source "${demoPeriodHelper}"; demo_period_code_for_today`],
  {
    encoding: 'utf8',
    env: { ...process.env, DEMO_TODAY: '2027-01-01', DEMO_CALENDAR_END: '2026-12-31' },
  },
);
const expiredOutput = `${expiredDemoPeriod.stdout}${expiredDemoPeriod.stderr}`;
assert.notEqual(expiredDemoPeriod.status, 0, 'a month beyond the seeded calendar must refuse the demo');
assert.match(expiredOutput, /mở rộng working_calendar bằng các ngày thực tế của năm 2027/u);

const cleanPeriods = [
  { periodId: 'period-march', code: '2026-03' },
  { periodId: 'period-derived', code: '2026-08' },
];
const cleanYearPeriod = { periodId: 'period-year', code: '2026' };
const cleanContract = {
  event: 'demo_reset_complete',
  periods: cleanPeriods,
  yearPeriod: cleanYearPeriod,
  expectedEntities: [
    { code: 'PARENT', entityId: 'parent-id' },
    { code: 'UNIT_A', entityId: 'unit-a-id' },
    { code: 'UNIT_B', entityId: 'unit-b-id' },
    { code: 'UNIT_C', entityId: 'unit-c-id' },
  ],
  issuedRows: cleanPeriods.flatMap((period) => ['CASHFLOW_DEMO', 'DEBT_PLAN'].flatMap((templateCode) => [
    { kind: 'UNIT', entityId: 'parent-id', state: 'DRAFT', templateCode, periodId: period.periodId, periodCode: period.code },
    { kind: 'UNIT', entityId: 'unit-a-id', state: 'DRAFT', templateCode, periodId: period.periodId, periodCode: period.code },
    { kind: 'UNIT', entityId: 'unit-b-id', state: 'DRAFT', templateCode, periodId: period.periodId, periodCode: period.code },
    { kind: 'UNIT', entityId: 'unit-c-id', state: 'DRAFT', templateCode, periodId: period.periodId, periodCode: period.code },
    { kind: 'CONSOLIDATED', entityId: 'parent-id', state: 'DRAFT', templateCode, periodId: period.periodId, periodCode: period.code },
  ])),
  issued: 25,
  skipped: 0,
};
cleanContract.issuedRows.push(...['OBJECTIVE_REGISTER'].flatMap((templateCode) => [
  { kind: 'UNIT', entityId: 'parent-id', state: 'DRAFT', templateCode, periodId: cleanYearPeriod.periodId, periodCode: cleanYearPeriod.code },
  { kind: 'UNIT', entityId: 'unit-a-id', state: 'DRAFT', templateCode, periodId: cleanYearPeriod.periodId, periodCode: cleanYearPeriod.code },
  { kind: 'UNIT', entityId: 'unit-b-id', state: 'DRAFT', templateCode, periodId: cleanYearPeriod.periodId, periodCode: cleanYearPeriod.code },
  { kind: 'UNIT', entityId: 'unit-c-id', state: 'DRAFT', templateCode, periodId: cleanYearPeriod.periodId, periodCode: cleanYearPeriod.code },
  { kind: 'CONSOLIDATED', entityId: 'parent-id', state: 'DRAFT', templateCode, periodId: cleanYearPeriod.periodId, periodCode: cleanYearPeriod.code },
]));

assert.equal(isExpectedResetResult(cleanContract, '2026-08'), true, 'the exact clean demo end state must pass');
assert.equal(isExpectedResetResult({
  ...cleanContract,
  periods: [cleanPeriods[0]],
  issuedRows: cleanContract.issuedRows.filter((row) => row.periodCode === '2026-03'),
  issued: 10,
}), false, 'a contract missing the derived period must fail the end-state guard');
assert.equal(isExpectedResetResult({
  ...cleanContract,
  issuedRows: cleanContract.issuedRows.map((row) => row.kind === 'UNIT' && row.entityId === 'unit-b-id'
    ? { ...row, entityId: 'wrong-id' }
    : row),
}), false, 'a wrong entity id must fail the end-state guard');
assert.equal(isExpectedResetResult({
  ...cleanContract,
  issuedRows: cleanContract.issuedRows.map((row, index) => index === 9 ? { ...row, kind: 'UNIT' } : row),
}), false, 'a missing kind and duplicate row must fail the end-state guard');
assert.equal(isExpectedResetResult({
  ...cleanContract,
  issuedRows: cleanContract.issuedRows.map((row) => row.kind === 'CONSOLIDATED'
    ? { ...row, state: 'APPROVED' }
    : row),
}), false, 'an approved row must fail the clean demo end-state guard');
assert.equal(isExpectedResetResult({
  ...cleanContract,
  issuedRows: cleanContract.issuedRows.map((row, index) => index === 5
    ? { ...row, templateCode: 'UNEXPECTED_FORM' }
    : row),
}), false, 'an issuance row from an unexpected template must fail the end-state guard');
assert.equal(isExpectedResetResult({
  ...cleanContract,
  issuedRows: cleanContract.issuedRows.filter((row) => row.templateCode !== 'OBJECTIVE_REGISTER'),
  issued: 20,
}), false, 'a contract missing the annual register issuance must fail the end-state guard');

assert.equal(isBuildIdentity('abc1234', 'abc1234'), true);
assert.equal(isBuildIdentity('unknown', 'abc1234'), false);
assert.equal(isBuildIdentity('abc1234', 'def5678'), false);
assert.equal(isRecognizableApiHealth('{"status":"ok","service":"api","version":"abc1234"}', 'abc1234'), true);
assert.equal(isRecognizableApiHealth('{"status":"ok","service":"api","version":"unknown"}', 'abc1234'), false);
assert.equal(isRecognizableWebHealth('{"status":"ok","service":"web","version":"abc1234"}', 'abc1234'), true);
assert.equal(isRecognizableWebHealth('{"status":"ok","service":"web","version":"unknown"}', 'abc1234'), false);
assert.equal(isRecognizableWebHealth('{"status":"ok","service":"web","version":"def5678"}', 'abc1234'), false);
assert.equal(isRecognizableViteResponse({
  configText: JSON.stringify({
    apiBaseUrl: '/api',
    keycloak: { clientId: 'tide-web', issuerUrl: 'http://keycloak.localhost:8081/realms/tide' },
  }),
  html: '<html lang="vi"><script type="module" src="/src/main.tsx"></script>',
}), true, 'the TIDE Vite identity must pass');
assert.equal(isRecognizableWebHealth('{"status":"ok","service":"other","version":"0.1.0"}'), false);
assert.equal(isRecognizableViteResponse({
  configText: JSON.stringify({
    apiBaseUrl: '/api',
    keycloak: { clientId: 'tide-web', issuerUrl: 'http://other-host/realms/tide' },
  }),
  html: '<html lang="vi"><script type="module" src="/src/main.tsx"></script>',
}), false, 'a wrong issuer must not pass as TIDE Vite');
assert.equal(isRecognizableViteResponse({
  configText: JSON.stringify({
    apiBaseUrl: '/api',
    keycloak: { clientId: 'other-app', issuerUrl: 'http://keycloak.localhost:8081/realms/tide' },
  }),
  html: '<html lang="vi"><script type="module" src="/src/main.tsx"></script>',
}), false, 'an unrelated service must not pass as TIDE Vite');

const child = spawn(process.execPath, ['-e', `
  const { spawn } = require('node:child_process');
  spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);"], { stdio: 'ignore' });
  process.on('SIGTERM', () => process.exit(0));
  setInterval(() => {}, 1000);
`], {
  detached: true,
  stdio: 'ignore',
});
try {
  const timeoutResult = await runChildWithTimeout(child, { timeoutMs: 100, graceMs: 100 });
  assert.equal(timeoutResult.timedOut, true, 'timeout fixture must terminate a stuck process group');
  assert.equal(timeoutResult.status, 0, 'the leader may exit on SIGTERM while a descendant remains');
  assert.equal(isProcessGroupGone(child.pid), true, 'the timed-out process group must have no live members');
} finally {
  try { process.kill(-child.pid, 'SIGKILL'); } catch { /* group already gone */ }
}

console.log('demo-preflight fixture checks correctly reject unsafe inputs.');
