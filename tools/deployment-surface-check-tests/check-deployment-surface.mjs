import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const repositoryRoot = new URL('../..', import.meta.url).pathname.replace(/\/$/u, '');
const guardPath = join(repositoryRoot, 'tools', 'deployment-surface-check.mjs');
const sourceSchemaPath = join(repositoryRoot, 'packages', 'shared', 'src', 'index.ts');
const sourceChartPath = join(repositoryRoot, 'deploy', 'helm', 'tide');
const sourceComposePath = join(repositoryRoot, 'docker-compose.yml');

function createFixture(name, mutate) {
  const directory = mkdtempSync(join(tmpdir(), `tide-f51-${name}-`));
  const schemaPath = join(directory, 'schema.ts');
  const chartPath = join(directory, 'chart');
  const composePath = join(directory, 'docker-compose.yml');
  cpSync(sourceSchemaPath, schemaPath);
  cpSync(sourceChartPath, chartPath, { recursive: true });
  cpSync(sourceComposePath, composePath);
  mutate({ schemaPath, chartPath, composePath });
  return { directory, schemaPath, chartPath, composePath };
}

function runGuard(fixture) {
  return spawnSync('node', [guardPath], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      F51_SCHEMA_PATH: fixture.schemaPath,
      F51_CHART_DIR: fixture.chartPath,
      F51_COMPOSE_FILE: fixture.composePath,
    },
    timeout: 300_000,
  });
}

function outputOf(result) {
  return `${result.stdout ?? ''}${result.stderr ?? ''}`;
}

function assertPositive(fixture, label) {
  const result = runGuard(fixture);
  assert.equal(result.status, 0, `${label} should pass:\n${outputOf(result)}`);
  assert.match(outputOf(result), /F51_SURFACE_GUARD=PASS/u);
}

function runNegative(name, mutate, expectedMessage) {
  const fixture = createFixture(name, mutate);
  try {
    const result = runGuard(fixture);
    const output = outputOf(result);
    assert.notEqual(result.status, 0, `${name} did not go red:\n${output}`);
    assert.match(output, expectedMessage, `${name} failed for the wrong reason:\n${output}`);
    console.log(`WATCHED_RED ${name}: ${expectedMessage.source}`);
  } finally {
    rmSync(fixture.directory, { recursive: true, force: true });
  }

  const restored = createFixture(`${name}-restored`, () => undefined);
  try {
    assertPositive(restored, `${name} restored tree`);
    console.log(`RESTORED ${name}`);
  } finally {
    rmSync(restored.directory, { recursive: true, force: true });
  }
}

const clean = createFixture('clean', () => undefined);
try {
  assertPositive(clean, 'real deployment surface');
} finally {
  rmSync(clean.directory, { recursive: true, force: true });
}

runNegative(
  'missing-key',
  ({ schemaPath }) => {
    const source = readFileSync(schemaPath, 'utf8');
    writeFileSync(schemaPath, source.replace(
      '}).superRefine((environment',
      '  F51_MISSING_SCHEMA_KEY: z.string(),\n}).superRefine((environment',
    ));
  },
  /schema key F51_MISSING_SCHEMA_KEY is neither mapped nor excluded/u,
);

runNegative(
  'stale-exclusion',
  ({ composePath }) => {
    const source = readFileSync(composePath, 'utf8');
    writeFileSync(composePath, source.replace(
      '      KEYCLOAK_AUDIENCE: tide-api\n',
      '      KEYCLOAK_AUDIENCE: tide-api\n      WORKBOOK_DIRECTORY: /app/var/workbooks\n',
    ));
  },
  /excluded Compose key WORKBOOK_DIRECTORY is present in services\.api\.environment/u,
);

runNegative(
  'wrong-values-path',
  ({ chartPath }) => {
    const path = join(chartPath, 'templates', 'configmap.yaml');
    const source = readFileSync(path, 'utf8');
    writeFileSync(path, source.replace(
      '{{ .Values.api.submitQueuePollingIntervalSeconds | quote }}',
      '{{ .Values.api.submitQueuePollingIntervalSecondsWrong | quote }}',
    ));
  },
  /Helm sentinel for SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS did not reach its declared ConfigMap/u,
);

runNegative(
  'missing-envfrom',
  ({ chartPath }) => {
    const path = join(chartPath, 'templates', 'api-deployment.yaml');
    const source = readFileSync(path, 'utf8');
    writeFileSync(path, source.replace(
      '            - configMapRef:\n                name: {{ include "tide.fullname" . }}-api-config\n',
      '',
    ));
  },
  /Helm object .*api-config containing NODE_ENV is not mounted by the API envFrom/u,
);

runNegative(
  'wrong-compose-service',
  ({ composePath }) => {
    const keyLine = '      DATABASE_MAX_CONNECTIONS: ${DATABASE_MAX_CONNECTIONS:-10}\n';
    const source = readFileSync(composePath, 'utf8');
    const removed = source.replace(keyLine, '');
    const webStart = removed.indexOf('\n  web:\n');
    assert.notEqual(webStart, -1, 'fixture Compose file has no web service');
    const environmentStart = removed.indexOf('    environment:\n', webStart);
    assert.notEqual(environmentStart, -1, 'fixture Compose web service has no environment');
    const insertAt = environmentStart + '    environment:\n'.length;
    writeFileSync(composePath, `${removed.slice(0, insertAt)}${keyLine}${removed.slice(insertAt)}`);
  },
  /Compose services\.api\.environment is missing DATABASE_MAX_CONNECTIONS/u,
);

runNegative(
  'missing-configmap-checksum',
  ({ chartPath }) => {
    const path = join(chartPath, 'templates', 'api-deployment.yaml');
    const source = readFileSync(path, 'utf8');
    writeFileSync(path, source.replace(
      '        checksum/api-config: {{ include (print $.Template.BasePath "/configmap.yaml") . | sha256sum }}\n',
      '',
    ));
  },
  /Helm pod-template hash did not change when the configured value changed/u,
);

// F67 — the guard enumerated `envFrom:` and called it the environment.
// Kubernetes gives a container's own `env:` precedence, so one literal entry
// shadows the ConfigMap value every other negative in this file proves was
// mounted, and all of them stay green. The auditor's example is reproduced
// exactly: a schema key the chart already routes through envFrom, set again as
// a literal, doubling the pool the operator provisioned for.
runNegative(
  'container-env-shadows-envfrom',
  ({ chartPath }) => {
    const path = join(chartPath, 'templates', 'api-deployment.yaml');
    const source = readFileSync(path, 'utf8');
    const anchor = '          envFrom:\n';
    assert.ok(source.includes(anchor), 'fixture chart has no API envFrom block');
    writeFileSync(path, source.replace(
      anchor,
      '          env:\n            - name: EXPORT_QUEUE_MAX_CONNECTIONS\n              value: "99"\n' + anchor,
    ));
  },
  /sets EXPORT_QUEUE_MAX_CONNECTIONS in env:, which overrides the ConfigMap/u,
);

console.log('F51 deployment-surface fixtures passed: six wiring negatives, a container-env override, and the checksum rollout control watched red/restored.');
