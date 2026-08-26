import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import {
  structuralFingerprintV2,
  type ExplainNode,
} from './resolve-bindings.measurement-support';

const HASH_PATTERN = /^[0-9a-f]{64}$/i;
const BASELINE_PATH = path.resolve(__dirname, 'resolve-bindings.f34.baseline.json');
const REQUIRED_STATISTICS_RELATIONS = [
  'period',
  'indicator',
  'cell_binding',
  'entity_edge',
  'fact_value_2026',
] as const;

export const F34_STATUSES = [
  'COMPLETED',
  'TIMED_OUT',
  'INVALID_STATISTICS_STATE',
  'UNPROVED_WALL_BUDGET',
] as const;

export type F34ExecutionStatus = typeof F34_STATUSES[number];
type JsonObject = Record<string, unknown>;

function invalid(message: string): never {
  throw new Error(`F34 artifact invalid: ${message}`);
}

function object(value: unknown, name: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) invalid(`${name} must be an object.`);
  return value as JsonObject;
}

function required(value: JsonObject, key: string, name: string): unknown {
  if (!(key in value)) invalid(`${name}.${key} is required.`);
  return value[key];
}

function stringValue(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length === 0) invalid(`${name} must be a non-empty string.`);
  return value;
}

function nullableString(value: unknown, name: string): void {
  if (value !== null && value !== undefined && (typeof value !== 'string' || value.length === 0)) {
    invalid(`${name} must be a non-empty string or null.`);
  }
}

function numberValue(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid(`${name} must be a finite number.`);
  return value;
}

function nonNegativeInteger(value: unknown, name: string): number {
  const number = numberValue(value, name);
  if (!Number.isInteger(number) || number < 0) invalid(`${name} must be a non-negative integer.`);
  return number;
}

function hashValue(value: unknown, name: string): string {
  const hash = stringValue(value, name);
  if (!HASH_PATTERN.test(hash)) invalid(`${name} must be a SHA-256 hex digest.`);
  return hash;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function baselineFingerprintV2(): string {
  const parsed = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as unknown;
  const baseline = object(parsed, 'baseline');
  const hashes = object(required(baseline, 'hashes', 'baseline'), 'baseline.hashes');
  return hashValue(required(hashes, 'planFingerprintV2', 'baseline.hashes'), 'baseline.hashes.planFingerprintV2');
}

function nullableHash(value: unknown, name: string): void {
  if (value !== null && value !== undefined) hashValue(value, name);
}

function validateFactCounts(value: unknown, name: string): void {
  const counts = object(value, name);
  nonNegativeInteger(required(counts, 'total', name), `${name}.total`);
  const partitions = required(counts, 'byPartition', name);
  if (!Array.isArray(partitions) || partitions.length === 0) invalid(`${name}.byPartition must be a non-empty array.`);
  const relations = new Set<string>();
  partitions.forEach((partition, index) => {
    const row = object(partition, `${name}.byPartition[${index}]`);
    const relation = stringValue(required(row, 'relation', `${name}.byPartition[${index}]`), `${name}.byPartition[${index}].relation`);
    if (relations.has(relation)) invalid(`${name}.byPartition contains duplicate relation ${relation}.`);
    relations.add(relation);
    nonNegativeInteger(required(row, 'count', `${name}.byPartition[${index}]`), `${name}.byPartition[${index}].count`);
  });
  const partitionTotal = partitions.reduce((sum, partition) => sum + Number((partition as JsonObject).count), 0);
  if (partitionTotal !== Number(counts.total)) invalid(`${name}.byPartition does not sum to total.`);
}

function validateStatisticsManifest(value: unknown): void {
  const manifest = object(value, 'statisticsManifest');
  stringValue(required(manifest, 'serverVersion', 'statisticsManifest'), 'statisticsManifest.serverVersion');
  const settings = required(manifest, 'plannerSettings', 'statisticsManifest');
  if (!Array.isArray(settings)) invalid('statisticsManifest.plannerSettings must be an array.');
  settings.forEach((entry, index) => {
    const setting = object(entry, `statisticsManifest.plannerSettings[${index}]`);
    stringValue(required(setting, 'name', `statisticsManifest.plannerSettings[${index}]`), `statisticsManifest.plannerSettings[${index}].name`);
    stringValue(required(setting, 'setting', `statisticsManifest.plannerSettings[${index}]`), `statisticsManifest.plannerSettings[${index}].setting`);
    nullableString(setting.unit, `statisticsManifest.plannerSettings[${index}].unit`);
    stringValue(required(setting, 'source', `statisticsManifest.plannerSettings[${index}]`), `statisticsManifest.plannerSettings[${index}].source`);
  });
  const statistics = required(manifest, 'relationStatistics', 'statisticsManifest');
  if (!Array.isArray(statistics)) invalid('statisticsManifest.relationStatistics must be an array.');
  const relations = new Set<string>();
  statistics.forEach((entry, index) => {
    const row = object(entry, `statisticsManifest.relationStatistics[${index}]`);
    const relation = stringValue(
      required(row, 'relation', `statisticsManifest.relationStatistics[${index}]`),
      `statisticsManifest.relationStatistics[${index}].relation`,
    );
    if (relations.has(relation)) invalid(`statisticsManifest.relationStatistics contains duplicate relation ${relation}.`);
    relations.add(relation);
    nullableString(row.lastAnalyze, `statisticsManifest.relationStatistics[${index}].lastAnalyze`);
    nullableString(row.lastAutoanalyze, `statisticsManifest.relationStatistics[${index}].lastAutoanalyze`);
    nonNegativeInteger(row.pgStatsRows, `statisticsManifest.relationStatistics[${index}].pgStatsRows`);
    numberValue(row.reltuples, `statisticsManifest.relationStatistics[${index}].reltuples`);
    numberValue(row.relpages, `statisticsManifest.relationStatistics[${index}].relpages`);
  });
  REQUIRED_STATISTICS_RELATIONS.forEach((relation) => {
    if (!relations.has(relation)) invalid(`statisticsManifest.relationStatistics is missing ${relation}.`);
  });
  if (!('entityEdgeColumnStatistics' in manifest) || !Array.isArray(manifest.entityEdgeColumnStatistics)) {
    invalid('statisticsManifest.entityEdgeColumnStatistics must be an array.');
  }
  validateFactCounts(required(manifest, 'factCounts', 'statisticsManifest'), 'statisticsManifest.factCounts');
}

function validateWorkload(value: unknown): JsonObject {
  const workload = object(value, 'workload');
  for (const field of ['entityId', 'periodId', 'scenarioId', 'templateVersionId', 'watermark']) {
    stringValue(required(workload, field, 'workload'), `workload.${field}`);
  }
  for (const field of ['bindings', 'facts']) nonNegativeInteger(required(workload, field, 'workload'), `workload.${field}`);
  for (const field of ['resolvedFacts', 'resolvedPeriods', 'resolvedRows']) {
    const resolved = workload[field];
    if (resolved !== null && resolved !== undefined) nonNegativeInteger(resolved, `workload.${field}`);
  }
  validateFactCounts(required(workload, 'factCounts', 'workload'), 'workload.factCounts');
  for (const field of [
    'compiledSqlSha256',
    'canonicalParametersSha256',
    'canonicalBindingPayloadSha256',
    'canonicalResolverOutputSha256',
  ]) nullableHash(workload[field], `workload.${field}`);
  return workload;
}

function validatePhases(value: unknown): readonly JsonObject[] {
  if (!Array.isArray(value) || value.length === 0) invalid('phaseSequence must be a non-empty array.');
  return value.map((entry, index) => {
    const phase = object(entry, `phaseSequence[${index}]`);
    stringValue(required(phase, 'name', `phaseSequence[${index}]`), `phaseSequence[${index}].name`);
    if (phase.sequence !== index + 1) invalid(`phaseSequence[${index}].sequence must be ${index + 1}.`);
    const started = stringValue(required(phase, 'startedAt', `phaseSequence[${index}]`), `phaseSequence[${index}].startedAt`);
    const completed = stringValue(required(phase, 'completedAt', `phaseSequence[${index}]`), `phaseSequence[${index}].completedAt`);
    const startedAt = Date.parse(started);
    const completedAt = Date.parse(completed);
    if (!Number.isFinite(startedAt) || !Number.isFinite(completedAt) || completedAt < startedAt) {
      invalid(`phaseSequence[${index}] has invalid timing.`);
    }
    return phase;
  });
}

function validateOrdering(root: JsonObject, phases: readonly JsonObject[]): void {
  const sequenceFor = (name: string): number | undefined => {
    const phase = phases.find((candidate) => candidate.name === name);
    return phase === undefined ? undefined : nonNegativeInteger(phase.sequence, `phaseSequence.${name}.sequence`);
  };
  const planSequence = sequenceFor('plan');
  const resolverSequence = sequenceFor('resolver');
  if (planSequence === undefined || resolverSequence === undefined || planSequence >= resolverSequence) {
    invalid('phaseSequence must place plan before resolver.');
  }
  const planCapturedAt = numberValue(root.planCapturedAt, 'planCapturedAt');
  const resolverStartedAt = numberValue(root.resolverStartedAt, 'resolverStartedAt');
  if (planCapturedAt >= resolverStartedAt) invalid('planCapturedAt must be before resolverStartedAt.');
}

function validatePlan(value: unknown): JsonObject {
  const plan = object(value, 'plan');
  const fingerprint = hashValue(required(plan, 'fingerprintV2', 'plan'), 'plan.fingerprintV2');
  const baselineMatch = required(plan, 'baselineFingerprintV2Match', 'plan');
  if (baselineMatch !== null && typeof baselineMatch !== 'boolean') {
    invalid('plan.baselineFingerprintV2Match must be boolean or null.');
  }
  hashValue(required(plan, 'rawPlanSha256', 'plan'), 'plan.rawPlanSha256');
  if (!Array.isArray(required(plan, 'redactedProjection', 'plan'))) invalid('plan.redactedProjection must be an array.');
  const rawPlan = object(required(plan, 'rawPlan', 'plan'), 'plan.rawPlan');
  const rawRoot = object(required(rawPlan, 'Plan', 'plan.rawPlan'), 'plan.rawPlan.Plan');
  const rawPlanSha256 = hashValue(plan.rawPlanSha256, 'plan.rawPlanSha256');
  if (sha256(JSON.stringify(rawPlan)) !== rawPlanSha256) invalid('plan.rawPlanSha256 does not match rawPlan.');
  const recomputedFingerprint = structuralFingerprintV2(rawRoot as ExplainNode);
  if (fingerprint !== recomputedFingerprint) {
    invalid(`plan.fingerprintV2 does not match rawPlan: expected ${recomputedFingerprint}, got ${fingerprint}.`);
  }
  if (baselineMatch !== null) {
    const recomputedBaselineMatch = recomputedFingerprint === baselineFingerprintV2();
    if (baselineMatch !== recomputedBaselineMatch) {
      invalid(`plan.baselineFingerprintV2Match must be ${recomputedBaselineMatch}.`);
    }
  }
  return plan;
}

function requirePlanAndCompiledHash(root: JsonObject, workload: JsonObject): void {
  if (root.plan === null || root.plan === undefined) invalid(`${String(root.executionStatus)} requires plan evidence.`);
  validatePlan(root.plan);
  hashValue(workload.compiledSqlSha256, 'workload.compiledSqlSha256');
  validateOrdering(root, validatePhases(root.phaseSequence));
}

function requireCanonicalHash(workload: JsonObject, field: string): void {
  hashValue(workload[field], `workload.${field}`);
}

function validateInvalidStatisticsArtifact(root: JsonObject, workload: JsonObject): void {
  if (root.plan !== null) invalid('INVALID_STATISTICS_STATE must have plan=null.');
  if (root.planCapturedAt !== null || root.resolverStartedAt !== null) {
    invalid('INVALID_STATISTICS_STATE must have null plan/resolver timestamps.');
  }
  nullableString(root.sqlState, 'sqlState');
  nullableString(root.timeoutPhase, 'timeoutPhase');
  if (root.sqlState !== undefined && root.sqlState !== null) invalid('INVALID_STATISTICS_STATE must not have sqlState.');
  if (root.timeoutPhase !== undefined && root.timeoutPhase !== null) invalid('INVALID_STATISTICS_STATE must not have timeoutPhase.');
  if (root.resolverElapsedMs !== undefined && root.resolverElapsedMs !== null) {
    invalid('INVALID_STATISTICS_STATE must not have resolverElapsedMs.');
  }
  const offenders = root.offendingStatisticsRelations;
  if (!Array.isArray(offenders) || offenders.length === 0 || offenders.some((entry) => typeof entry !== 'string' || entry.length === 0)) {
    invalid('INVALID_STATISTICS_STATE requires named offendingStatisticsRelations.');
  }
  for (const field of ['compiledSqlSha256', 'canonicalParametersSha256', 'canonicalBindingPayloadSha256', 'canonicalResolverOutputSha256']) {
    if (workload[field] !== null) invalid(`INVALID_STATISTICS_STATE requires workload.${field}=null.`);
  }
  for (const field of ['resolvedFacts', 'resolvedPeriods', 'resolvedRows']) {
    if (workload[field] !== null) invalid(`INVALID_STATISTICS_STATE requires workload.${field}=null.`);
  }
}

export function validateF34Artifact(value: unknown): asserts value is JsonObject {
  const root = object(value, 'artifact');
  if (root.schemaVersion !== 1) invalid('schemaVersion must be 1.');
  if (root.diagnostic !== 'F34') invalid('diagnostic must be F34.');
  stringValue(required(root, 'sourceRevision', 'artifact'), 'sourceRevision');
  if (!F34_STATUSES.includes(root.executionStatus as F34ExecutionStatus)) invalid('executionStatus is not supported.');
  const status = root.executionStatus as F34ExecutionStatus;
  const totalWallMs = numberValue(root.totalWallMs, 'totalWallMs');
  const workload = validateWorkload(required(root, 'workload', 'artifact'));
  validateStatisticsManifest(required(root, 'statisticsManifest', 'artifact'));
  const phases = validatePhases(required(root, 'phaseSequence', 'artifact'));

  if (status === 'INVALID_STATISTICS_STATE') {
    validateInvalidStatisticsArtifact(root, workload);
    return;
  }

  requirePlanAndCompiledHash(root, workload);
  if (status === 'COMPLETED') {
    if (root.sqlState !== undefined && root.sqlState !== null) invalid('COMPLETED must not have sqlState.');
    if (root.timeoutPhase !== undefined && root.timeoutPhase !== null) invalid('COMPLETED must not have timeoutPhase.');
    if (numberValue(root.resolverElapsedMs, 'resolverElapsedMs') <= 0) invalid('resolverElapsedMs must be positive.');
    requireCanonicalHash(workload, 'canonicalParametersSha256');
    requireCanonicalHash(workload, 'canonicalBindingPayloadSha256');
    requireCanonicalHash(workload, 'canonicalResolverOutputSha256');
    for (const field of ['resolvedFacts', 'resolvedPeriods', 'resolvedRows']) nonNegativeInteger(workload[field], `workload.${field}`);
    return;
  }

  if (status === 'TIMED_OUT') {
    if (root.sqlState !== '57014') invalid('TIMED_OUT requires sqlState=57014.');
    if (root.timeoutPhase !== 'resolver') invalid('TIMED_OUT requires timeoutPhase=resolver.');
    if (numberValue(root.resolverElapsedMs, 'resolverElapsedMs') <= 0) invalid('resolverElapsedMs must be positive.');
    requireCanonicalHash(workload, 'canonicalParametersSha256');
    requireCanonicalHash(workload, 'canonicalBindingPayloadSha256');
    if (workload.canonicalResolverOutputSha256 !== null) invalid('TIMED_OUT requires canonicalResolverOutputSha256=null.');
    for (const field of ['resolvedFacts', 'resolvedPeriods', 'resolvedRows']) {
      if (workload[field] !== null) invalid(`TIMED_OUT requires workload.${field}=null.`);
    }
    return;
  }

  if (totalWallMs <= 40_000) invalid('UNPROVED_WALL_BUDGET requires totalWallMs > 40000.');
  if (root.sqlState !== undefined && root.sqlState !== null) {
    if (root.sqlState !== '57014') invalid('UNPROVED_WALL_BUDGET with sqlState requires sqlState=57014.');
    if (root.timeoutPhase !== 'resolver') invalid('UNPROVED_WALL_BUDGET with sqlState requires timeoutPhase=resolver.');
  } else if (root.timeoutPhase !== undefined && root.timeoutPhase !== null) {
    invalid('UNPROVED_WALL_BUDGET without sqlState must not have timeoutPhase.');
  }
  void phases;
}

function main(): void {
  const artifactPath = process.argv[2] ?? process.env.F34_ARTIFACT_PATH;
  if (!artifactPath) throw new Error('F34 artifact path is required.');
  const value = JSON.parse(readFileSync(artifactPath, 'utf8')) as unknown;
  validateF34Artifact(value);
  console.log(`F34_ARTIFACT_VALID executionStatus=${value.executionStatus}`);
}

if (process.argv[1]?.endsWith('resolve-bindings.f34-artifact.ts')) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`F34_ARTIFACT_INVALID ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
