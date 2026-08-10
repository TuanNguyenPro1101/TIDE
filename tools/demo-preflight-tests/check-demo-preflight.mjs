import assert from 'node:assert/strict';

import { isExpectedResetResult, isLocalDatabaseUrl } from '../demo-preflight.mjs';

assert.equal(
  isLocalDatabaseUrl('postgresql://tide:fixture-password@127.0.0.1:5432/tide'),
  true,
  'the supported local database URL must pass',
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

assert.equal(isExpectedResetResult({
  event: 'demo_reset_complete',
  period: '2026-03',
  units: ['UNIT_A', 'UNIT_B', 'UNIT_C', 'PARENT'],
  states: { UNIT: 'DRAFT', CONSOLIDATED: 'DRAFT' },
  issued: 5,
}), true, 'the exact clean demo end state must pass');
assert.equal(isExpectedResetResult({
  event: 'demo_reset_complete',
  period: '2026-03',
  units: ['UNIT_A', 'UNIT_B', 'UNIT_C', 'PARENT'],
  states: { UNIT: 'DRAFT', CONSOLIDATED: 'APPROVED' },
  issued: 5,
}), false, 'an approved row must fail the clean demo end-state guard');

console.log('demo-preflight fixture checks correctly reject unsafe inputs.');
