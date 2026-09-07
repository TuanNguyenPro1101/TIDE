import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const repositoryRoot = new URL('../..', import.meta.url).pathname.replace(/\/$/u, '');
const guardPath = join(repositoryRoot, 'tools', 'route-coverage-check.mjs');
const sourceScript = join(repositoryRoot, 'deploy', 'delivery-test.sh');
const sourceControllers = join(repositoryRoot, 'apps', 'api', 'src');

function runGuard({ scriptPath, exemptionsPath, controllerRoot }) {
  return spawnSync('node', [guardPath], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      TIDE_ROUTE_DELIVERY_SCRIPT: scriptPath,
      TIDE_ROUTE_EXEMPTIONS: exemptionsPath,
      TIDE_ROUTE_CONTROLLER_ROOT: controllerRoot,
    },
  });
}

function fixture(name, mutate) {
  const directory = mkdtempSync(join(tmpdir(), `tide-f70-${name}-`));
  const scriptPath = join(directory, 'delivery-test.sh');
  const exemptionsPath = join(directory, 'exemptions.json');
  cpSync(sourceScript, scriptPath);
  writeFileSync(exemptionsPath, '{}');
  mutate({ scriptPath, exemptionsPath });
  return { directory, scriptPath, exemptionsPath, controllerRoot: sourceControllers };
}

function runNegative(name, mutate, expected) {
  const current = fixture(name, mutate);
  try {
    const result = runGuard(current);
    assert.notEqual(result.status, 0, `${name} did not go red:\n${result.stdout}${result.stderr}`);
    assert.match(result.stderr, expected, `${name} failed for the wrong reason:\n${result.stderr}`);
    console.log(`WATCHED_RED ${name}`);
  } finally {
    rmSync(current.directory, { recursive: true, force: true });
  }
}

// The control: the real tree passes, so a red below is the mutation and not
// the guard being broken.
const clean = fixture('clean', () => {});
try {
  const result = runGuard(clean);
  assert.equal(result.status, 0, `the unmutated tree must pass:\n${result.stdout}${result.stderr}`);
  assert.match(result.stdout, /Route coverage passed: \d+ routes declared/u);
} finally {
  rmSync(clean.directory, { recursive: true, force: true });
}

// F70's own defect, reproduced: an endpoint the delivery test never calls.
// This is the exact shape that let the administration tab and the audit
// timeline ship with zero cluster coverage.
runNegative(
  'route-never-exercised',
  ({ scriptPath }) => {
    const source = readFileSync(scriptPath, 'utf8');
    assert.ok(source.includes('/api/administration'), 'fixture script has no administration leg');
    writeFileSync(scriptPath, source.replaceAll('/api/administration', '/api/nothing-here'));
  },
  /GET \/administration/u,
);

// An exemption is a claim about a route that exists. Left behind after the
// route is deleted or renamed, it silently exempts nothing and hides the next
// gap — so a stale one is a failure too.
runNegative(
  'stale-exemption',
  ({ exemptionsPath }) => {
    writeFileSync(exemptionsPath, JSON.stringify({
      'GET /a-route-that-was-deleted': 'kept after the route went away',
    }, null, 2));
  },
  /Exemptions for routes that no longer exist/u,
);

// The method is half the route. This guard collected bare paths until
// 2026-09-07, so a verb that never ran was covered by any other verb at the
// same path — the defect it exists to catch, one level down. Turning every
// POST into a GET leaves every *path* in the script untouched, which is
// precisely why the old comparison stayed green on it.
runNegative(
  'verb-never-exercised',
  ({ scriptPath }) => {
    const source = readFileSync(scriptPath, 'utf8');
    assert.ok(source.includes('--request POST'), 'fixture script issues no POST');
    writeFileSync(scriptPath, source.replaceAll('--request POST', '--request GET'));
  },
  /POST \/issuances/u,
);

console.log(
  'F70 route-coverage fixtures passed: an unexercised route, a stale exemption '
  + 'and an unexercised verb watched red.',
);
