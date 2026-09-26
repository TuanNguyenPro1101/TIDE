#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const repositoryRoot = resolve(new URL('..', import.meta.url).pathname);
const schemaPath = resolve(process.env.F51_SCHEMA_PATH ?? join(repositoryRoot, 'packages/shared/src/index.ts'));
const chartPath = resolve(process.env.F51_CHART_DIR ?? join(repositoryRoot, 'deploy/helm/tide'));
const composePath = resolve(process.env.F51_COMPOSE_FILE ?? join(repositoryRoot, 'docker-compose.yml'));

// This is intentionally an explicit inventory. The schema is the outer set;
// these maps describe where each accepted environment value is deployed.
const HELM_MAPPING = Object.freeze({
  NODE_ENV: { valuesPath: 'api.nodeEnv', resource: 'ConfigMap' },
  PORT: { valuesPath: 'api.port', resource: 'ConfigMap' },
  DATABASE_URL: { valuesPath: 'secret.runtimeDatabaseUrl', resource: 'Secret' },
  KEYCLOAK_ISSUER_URL: { valuesPath: 'api.keycloakIssuerUrl', resource: 'ConfigMap' },
  KEYCLOAK_AUDIENCE: { valuesPath: 'api.keycloakAudience', resource: 'ConfigMap' },
  WORKBOOK_STORAGE_DRIVER: { valuesPath: 'api.workbookStorageDriver', resource: 'ConfigMap' },
  WORKBOOK_S3_BUCKET: { valuesPath: 'api.workbookS3Bucket', resource: 'ConfigMap' },
  WORKBOOK_DIRECTORY: { valuesPath: 'api.workbookDirectory', resource: 'ConfigMap' },
  EXPORT_STORAGE_DRIVER: { valuesPath: 'api.exportStorageDriver', resource: 'ConfigMap' },
  EXPORT_RETENTION_DAYS: { valuesPath: 'api.exportRetentionDays', resource: 'ConfigMap' },
  EXPORT_S3_ENDPOINT: { valuesPath: 'api.exportS3Endpoint', resource: 'ConfigMap' },
  EXPORT_S3_BUCKET: { valuesPath: 'api.exportS3Bucket', resource: 'ConfigMap' },
  EXPORT_S3_REGION: { valuesPath: 'api.exportS3Region', resource: 'ConfigMap' },
  EXPORT_S3_ACCESS_KEY_ID: { valuesPath: 'secret.exportS3AccessKeyId', resource: 'Secret' },
  EXPORT_S3_SECRET_ACCESS_KEY: { valuesPath: 'secret.exportS3SecretAccessKey', resource: 'Secret' },
  SUBMIT_MAX_CONCURRENT_RECALCULATIONS: { valuesPath: 'api.submitMaxConcurrentRecalculations', resource: 'ConfigMap' },
  DATABASE_MAX_CONNECTIONS: { valuesPath: 'api.databaseMaxConnections', resource: 'ConfigMap' },
  SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS: { valuesPath: 'api.submitQueuePollingIntervalSeconds', resource: 'ConfigMap' },
  SUBMIT_QUEUE_NOTIFY: { valuesPath: 'api.submitQueueNotify', resource: 'ConfigMap' },
  SUBMIT_QUEUE_BATCH_SIZE: { valuesPath: 'api.submitQueueBatchSize', resource: 'ConfigMap' },
  EXPORT_QUEUE_POLLING_INTERVAL_SECONDS: { valuesPath: 'api.exportQueuePollingIntervalSeconds', resource: 'ConfigMap' },
  EXPORT_QUEUE_NOTIFY: { valuesPath: 'api.exportQueueNotify', resource: 'ConfigMap' },
  EXPORT_QUEUE_BATCH_SIZE: { valuesPath: 'api.exportQueueBatchSize', resource: 'ConfigMap' },
  SUBMIT_QUEUE_MAX_CONNECTIONS: { valuesPath: 'api.submitQueueMaxConnections', resource: 'ConfigMap' },
  EXPORT_QUEUE_MAX_CONNECTIONS: { valuesPath: 'api.exportQueueMaxConnections', resource: 'ConfigMap' },
  SUBMIT_TIMEOUT_MS: { valuesPath: 'api.submitTimeoutMs', resource: 'ConfigMap' },
});

const HELM_EXCLUSIONS = Object.freeze({
  EXPORT_DIRECTORY: 'filesystem-only storage is not the deployed chart mode',
});

const COMPOSE_EXPECTED = Object.freeze({
  NODE_ENV: 'production',
  PORT: '3000',
  DATABASE_URL: 'postgresql://tide_runtime:tide_runtime_password@postgres:5432/tide',
  KEYCLOAK_ISSUER_URL: 'http://keycloak.localhost:8081/realms/tide',
  KEYCLOAK_AUDIENCE: 'tide-api',
  WORKBOOK_STORAGE_DRIVER: 'minio',
  WORKBOOK_S3_BUCKET: 'tide-workbooks',
  EXPORT_STORAGE_DRIVER: 'minio',
  EXPORT_RETENTION_DAYS: '30',
  EXPORT_S3_ENDPOINT: 'http://object-store:9000',
  EXPORT_S3_BUCKET: 'tide-exports',
  EXPORT_S3_REGION: 'us-east-1',
  EXPORT_S3_ACCESS_KEY_ID: 'tide-object-store',
  EXPORT_S3_SECRET_ACCESS_KEY: 'tide_object_store_password',
  // F54: the deployed admission ceiling. The schema default stays 2; this
  // pins what docker-compose.yml actually resolves to.
  SUBMIT_MAX_CONCURRENT_RECALCULATIONS: '4',
  DATABASE_MAX_CONNECTIONS: '10',
  SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS: '0.5',
  SUBMIT_QUEUE_NOTIFY: 'false',
  SUBMIT_QUEUE_BATCH_SIZE: '1',
  EXPORT_QUEUE_POLLING_INTERVAL_SECONDS: '0.5',
  EXPORT_QUEUE_NOTIFY: 'false',
  EXPORT_QUEUE_BATCH_SIZE: '1',
  SUBMIT_QUEUE_MAX_CONNECTIONS: '10',
  EXPORT_QUEUE_MAX_CONNECTIONS: '10',
  SUBMIT_TIMEOUT_MS: '15000',
});

const COMPOSE_EXCLUSIONS = Object.freeze({
  WORKBOOK_DIRECTORY: 'filesystem workbook path is unused by the object-store demo service',
  EXPORT_DIRECTORY: 'filesystem export path is unused by the object-store demo service',
});

function fail(message) {
  throw new Error(message);
}

function schemaKeysFromSource(source) {
  const marker = 'export const apiEnvironmentSchema = z.object({';
  const markerStart = source.indexOf(marker);
  if (markerStart === -1) fail('could not locate apiEnvironmentSchema in the configured schema file');

  const bodyStart = markerStart + marker.length;
  let depth = 1;
  let bodyEnd = -1;
  for (let index = bodyStart; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) {
        bodyEnd = index;
        break;
      }
    }
  }
  if (bodyEnd === -1) fail('apiEnvironmentSchema object is not balanced');

  const body = source.slice(bodyStart, bodyEnd);
  const keys = [...body.matchAll(/^\s{2}([A-Z][A-Z0-9_]*)\s*:/gmu)].map((match) => match[1]);
  if (keys.length === 0) fail('apiEnvironmentSchema has no enumerable keys');
  if (new Set(keys).size !== keys.length) fail('apiEnvironmentSchema contains a duplicate key');
  return keys;
}

function assertSurfaceCoverage(schemaKeys, mapping, exclusions, surface) {
  const schemaSet = new Set(schemaKeys);
  const mappingKeys = Object.keys(mapping);
  const exclusionKeys = Object.keys(exclusions);
  const seen = new Map();
  for (const key of [...mappingKeys, ...exclusionKeys]) {
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (!schemaSet.has(key)) fail(`${surface} surface names key ${key}, but it is not in apiEnvironmentSchema`);
  }
  for (const key of schemaKeys) {
    const count = seen.get(key) ?? 0;
    if (count === 0) fail(`schema key ${key} is neither mapped nor excluded on ${surface}`);
    if (count > 1) fail(`${surface} coverage is not disjoint for schema key ${key}`);
  }
  return { mapped: mappingKeys.length, excluded: exclusionKeys.length };
}

function scalarValue(raw) {
  const value = raw.trim();
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replaceAll("''", "'");
  return value;
}

function indentation(line) {
  return line.length - line.trimStart().length;
}

function resourceName(lines) {
  const metadataIndex = lines.findIndex((line) => line === 'metadata:');
  if (metadataIndex === -1) return null;
  for (let index = metadataIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim() !== '' && indentation(line) <= 0) break;
    const match = line.match(/^  name:\s*(.+)$/u);
    if (match) return scalarValue(match[1]);
  }
  return null;
}

function resourceData(lines) {
  const dataIndex = lines.findIndex((line) => line === 'data:');
  if (dataIndex === -1) return new Map();
  const data = new Map();
  for (let index = dataIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim() !== '' && indentation(line) <= 0) break;
    const match = line.match(/^  ([A-Z][A-Z0-9_]*)\s*:\s*(.+)$/u);
    if (match) data.set(match[1], scalarValue(match[2]));
  }
  return data;
}

function parseRenderedResources(rendered) {
  return rendered
    .split(/^---\s*$/mu)
    .map((document) => document.trim())
    .filter(Boolean)
    .map((document) => {
      const lines = document.split('\n');
      const kind = lines.find((line) => /^kind:\s*/u.test(line))?.replace(/^kind:\s*/u, '').trim() ?? null;
      return {
        kind,
        name: resourceName(lines),
        data: resourceData(lines),
        lines,
      };
    });
}

function renderHelm(releaseName, configuredChartPath, values) {
  const argumentsList = ['template', releaseName, configuredChartPath];
  for (const [valuesPath, value] of values) argumentsList.push('--set-string', `${valuesPath}=${value}`);
  const result = spawnSync('helm', argumentsList, {
    cwd: repositoryRoot,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    timeout: 60_000,
  });
  if (result.status !== 0) {
    fail(`Helm render failed: ${(result.stderr || result.stdout || 'unknown error').trim()}`);
  }
  return parseRenderedResources(result.stdout);
}

function decodeSecretValue(value) {
  try {
    return Buffer.from(value, 'base64').toString('utf8');
  } catch {
    return null;
  }
}

function apiEnvFromNames(deployment) {
  const names = new Set();
  const envFromIndex = deployment.lines.findIndex((line) => indentation(line) === 10 && line.trim() === 'envFrom:');
  if (envFromIndex === -1) return names;
  for (let index = envFromIndex + 1; index < deployment.lines.length; index += 1) {
    const line = deployment.lines[index];
    if (line.trim() !== '' && indentation(line) <= 10) break;
    const reference = line.match(/^            - (configMapRef|secretRef):\s*$/u);
    if (!reference) continue;
    const nameLine = deployment.lines[index + 1] ?? '';
    const nameMatch = nameLine.match(/^                name:\s*(.+)$/u);
    if (nameMatch) names.add(`${reference[1] === 'configMapRef' ? 'ConfigMap' : 'Secret'}:${scalarValue(nameMatch[1])}`);
  }
  return names;
}

/**
 * F67 — the names the API container sets **literally**, which win over envFrom.
 *
 * `apiEnvFromNames` above enumerates the ConfigMaps and Secrets mounted with
 * `envFrom:`, and every assertion in this guard is about whether a schema key
 * reaches one of those. Kubernetes gives `env:` precedence over `envFrom`, so a
 * single literal entry shadows the value the guard just proved was mounted and
 * every existing negative stays green. The guard read the source and called it
 * the environment.
 *
 * This reads the *other* half. It is deliberately a list of names rather than a
 * merge: the claim being defended is "the mounted value is what the process
 * sees", and a name appearing here is enough to make that claim false.
 */
function apiContainerEnvNames(deployment) {
  const names = new Set();
  const envIndex = deployment.lines.findIndex((line) => indentation(line) === 10 && line.trim() === 'env:');
  if (envIndex === -1) return names;
  for (let index = envIndex + 1; index < deployment.lines.length; index += 1) {
    const line = deployment.lines[index];
    if (line.trim() !== '' && indentation(line) <= 10) break;
    const nameMatch = line.match(/^            - name:\s*(.+)$/u);
    if (nameMatch) names.add(scalarValue(nameMatch[1]));
  }
  return names;
}

function assertRenderedHelmSurface(resources, sentinels) {
  const deployment = resources.find((resource) => resource.kind === 'Deployment' && resource.name?.endsWith('-api'));
  if (!deployment) fail('Helm render has no API Deployment to inspect');
  const mounted = apiEnvFromNames(deployment);
  const literal = apiContainerEnvNames(deployment);

  for (const [key, mapping] of Object.entries(HELM_MAPPING)) {
    const sentinel = sentinels.get(key);
    const target = resources.find((resource) => {
      if (resource.kind !== mapping.resource) return false;
      const value = resource.data.get(key);
      const decoded = mapping.resource === 'Secret' ? decodeSecretValue(value ?? '') : value;
      return decoded === sentinel;
    });
    if (!target) fail(`Helm sentinel for ${key} did not reach its declared ${mapping.resource}`);
    if (!mounted.has(`${mapping.resource}:${target.name}`)) {
      fail(`Helm object ${target.name} containing ${key} is not mounted by the API envFrom`);
    }
    if (literal.has(key)) {
      fail(`Helm API container sets ${key} in env:, which overrides the ${mapping.resource} this guard just proved was mounted`);
    }
  }
  console.log(`F51_API_CONTAINER_LITERAL_ENV=${literal.size}`);
}

function podTemplateHash(resources) {
  const deployment = resources.find((resource) => resource.kind === 'Deployment' && resource.name?.endsWith('-api'));
  if (!deployment) fail('Helm render has no API Deployment for pod-template hashing');
  const templateIndex = deployment.lines.findIndex((line) => line === '  template:');
  if (templateIndex === -1) fail('API Deployment has no pod template');
  return createHash('sha256').update(deployment.lines.slice(templateIndex).join('\n')).digest('hex');
}

function assertHashMoves(configuredChartPath) {
  const baseValue = '0.5';
  const changedValue = '0.6';
  const base = renderHelm('f51-hash', configuredChartPath, [
    ['api.submitQueuePollingIntervalSeconds', baseValue],
  ]);
  const changed = renderHelm('f51-hash', configuredChartPath, [
    ['api.submitQueuePollingIntervalSeconds', changedValue],
  ]);
  const baseHash = podTemplateHash(base);
  const changedHash = podTemplateHash(changed);
  if (baseHash === changedHash) fail('Helm pod-template hash did not change when the configured value changed');
  return { baseHash, changedHash };
}

function composeEnvironment(configuredComposePath) {
  const environment = { ...process.env, COMPOSE_PROJECT_NAME: 'f51-surface-guard' };
  for (const key of [
    'POSTGRES_PASSWORD',
    'TIDE_RUNTIME_PASSWORD',
    'OBJECT_STORE_ACCESS_KEY',
    'OBJECT_STORE_SECRET_KEY',
    'EXPORT_RETENTION_DAYS',
    'SUBMIT_TIMEOUT_MS',
    'SUBMIT_MAX_CONCURRENT_RECALCULATIONS',
    'DATABASE_MAX_CONNECTIONS',
    'SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS',
    'SUBMIT_QUEUE_NOTIFY',
    'SUBMIT_QUEUE_BATCH_SIZE',
    'SUBMIT_QUEUE_MAX_CONNECTIONS',
    'EXPORT_QUEUE_POLLING_INTERVAL_SECONDS',
    'EXPORT_QUEUE_NOTIFY',
    'EXPORT_QUEUE_BATCH_SIZE',
    'EXPORT_QUEUE_MAX_CONNECTIONS',
  ]) delete environment[key];

  const result = spawnSync('docker', [
    'compose',
    '--env-file',
    '/dev/null',
    '-f',
    configuredComposePath,
    'config',
    '--format',
    'json',
  ], {
    cwd: repositoryRoot,
    env: environment,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    timeout: 60_000,
  });
  if (result.status !== 0) fail(`docker compose config failed: ${(result.stderr || result.stdout || 'unknown error').trim()}`);
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    fail(`docker compose config did not return JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assertComposeSurface(configuredComposePath, schemaKeys) {
  const compose = composeEnvironment(configuredComposePath);
  const apiEnvironment = compose.services?.api?.environment;
  if (!apiEnvironment || typeof apiEnvironment !== 'object' || Array.isArray(apiEnvironment)) {
    fail('docker compose config has no services.api.environment object');
  }
  const composeMapping = Object.fromEntries(
    schemaKeys
      .filter((key) => !Object.hasOwn(COMPOSE_EXCLUSIONS, key))
      .map((key) => [key, { expected: COMPOSE_EXPECTED[key] }]),
  );
  assertSurfaceCoverage(schemaKeys, composeMapping, COMPOSE_EXCLUSIONS, 'Compose');

  for (const [key, mapping] of Object.entries(composeMapping)) {
    if (!Object.hasOwn(apiEnvironment, key)) fail(`Compose services.api.environment is missing ${key}`);
    const actual = apiEnvironment[key];
    if (String(actual) !== mapping.expected) {
      fail(`Compose ${key} resolved to ${String(actual)}, expected ${mapping.expected}`);
    }
  }
  for (const key of Object.keys(COMPOSE_EXCLUSIONS)) {
    if (Object.hasOwn(apiEnvironment, key)) fail(`excluded Compose key ${key} is present in services.api.environment`);
  }
  return { mapped: Object.keys(composeMapping).length };
}

function main() {
  const schemaKeys = schemaKeysFromSource(readFileSync(schemaPath, 'utf8'));
  const helmCoverage = assertSurfaceCoverage(schemaKeys, HELM_MAPPING, HELM_EXCLUSIONS, 'Helm');
  const sentinels = new Map(Object.keys(HELM_MAPPING).map((key) => [key, `F51_SENTINEL_${key}`]));
  const helmValues = Object.entries(HELM_MAPPING).map(([key, mapping]) => [mapping.valuesPath, sentinels.get(key)]);
  const rendered = renderHelm('f51-surface', chartPath, helmValues);
  assertRenderedHelmSurface(rendered, sentinels);
  const hashes = assertHashMoves(chartPath);
  const composeCoverage = assertComposeSurface(composePath, schemaKeys);

  console.log(`F51_SCHEMA_KEYS=${schemaKeys.length}`);
  console.log(`F51_MAPPED=${helmCoverage.mapped}`);
  console.log(`F51_COMPOSE_MAPPED=${composeCoverage.mapped}`);
  console.log('F51_SETS_EXHAUSTIVE_DISJOINT=YES');
  console.log(`F51_POD_TEMPLATE_HASH_BASE=${hashes.baseHash}`);
  console.log(`F51_POD_TEMPLATE_HASH_CHANGED=${hashes.changedHash}`);
  console.log('F51_SURFACE_GUARD=PASS');
}

try {
  main();
} catch (error) {
  console.error(`F51 deployment surface guard failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
