import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { validateF34Artifact } from './resolve-bindings.f34-artifact';
import { structuralFingerprintV2, type ExplainNode } from './resolve-bindings.measurement-support';

const HASH = 'a'.repeat(64);

function phase(name: string, sequence: number): Record<string, unknown> {
  return {
    name,
    sequence,
    startedAt: '2026-08-26T06:00:00.000Z',
    completedAt: '2026-08-26T06:00:00.001Z',
  };
}

function statisticsManifest(): Record<string, unknown> {
  const relations = ['tenant', 'entity', 'period', 'indicator', 'cell_binding', 'fact_value', 'entity_edge',
    'fact_value_2025', 'fact_value_2026', 'fact_value_2027', 'fact_value_2028', 'fact_value_default'];
  return {
    serverVersion: 'PostgreSQL 17.10',
    plannerSettings: [],
    relationStatistics: relations.map((relation) => ({
      relation,
      lastAnalyze: null,
      lastAutoanalyze: null,
      pgStatsRows: 0,
      reltuples: 0,
      relpages: 0,
    })),
    entityEdgeColumnStatistics: [],
    factCounts: {
      total: 159,
      byPartition: [{ relation: 'fact_value_2026', count: 159 }],
    },
  };
}

function workload(): Record<string, unknown> {
  return {
    entityId: 'entity',
    periodId: 'period',
    scenarioId: 'scenario',
    templateVersionId: 'template',
    watermark: '2026-08-26T06:00:00.000Z',
    bindings: 101,
    facts: 159,
    resolvedFacts: 14,
    resolvedPeriods: 101,
    resolvedRows: 115,
    factCounts: { total: 159, byPartition: [{ relation: 'fact_value_2026', count: 159 }] },
    compiledSqlSha256: HASH,
    canonicalParametersSha256: HASH,
    canonicalBindingPayloadSha256: HASH,
    canonicalResolverOutputSha256: HASH,
  };
}

function plan(): Record<string, unknown> {
  const rawPlan = { Plan: { 'Node Type': 'Result' } };
  return {
    fingerprintV2: structuralFingerprintV2(rawPlan.Plan as ExplainNode),
    baselineFingerprintV2Match: false,
    rawPlanSha256: createHash('sha256').update(JSON.stringify(rawPlan)).digest('hex'),
    redactedProjection: [{ path: 'Plan', depth: 0, planRows: 1, fields: {} }],
    rawPlan,
  };
}

function artifact(status: string): Record<string, unknown> {
  return {
    schemaVersion: 1,
    diagnostic: 'F34',
    sourceRevision: 'f8c22a0',
    executionStatus: status,
    totalWallMs: status === 'UNPROVED_WALL_BUDGET' ? 40_001 : 100,
    phaseSequence: [phase('database-bootstrap', 1), phase('plan', 2), phase('resolver', 3)],
    planCapturedAt: 2,
    resolverStartedAt: 3,
    resolverElapsedMs: 100,
    workload: workload(),
    statisticsManifest: statisticsManifest(),
    plan: plan(),
  };
}

describe('F34 artifact validator', () => {
  it('accepts completed, timed-out, and unproved artifacts with their required witnesses', () => {
    validateF34Artifact(artifact('COMPLETED'));

    const timedOut = artifact('TIMED_OUT');
    timedOut.sqlState = '57014';
    timedOut.timeoutPhase = 'resolver';
    timedOut.resolverElapsedMs = 40_000;
    const timedOutWorkload = timedOut.workload as Record<string, unknown>;
    timedOutWorkload.canonicalResolverOutputSha256 = null;
    timedOutWorkload.resolvedFacts = null;
    timedOutWorkload.resolvedPeriods = null;
    timedOutWorkload.resolvedRows = null;
    validateF34Artifact(timedOut);

    const unproved = artifact('UNPROVED_WALL_BUDGET');
    validateF34Artifact(unproved);
  });

  it('rejects a timed-out artifact without resolver timeout phase', () => {
    const timedOut = artifact('TIMED_OUT');
    timedOut.sqlState = '57014';
    timedOut.resolverElapsedMs = 40_000;
    const timedOutWorkload = timedOut.workload as Record<string, unknown>;
    timedOutWorkload.canonicalResolverOutputSha256 = null;
    timedOutWorkload.resolvedFacts = null;
    timedOutWorkload.resolvedPeriods = null;
    timedOutWorkload.resolvedRows = null;

    expect(() => validateF34Artifact(timedOut)).toThrow(
      'F34 artifact invalid: TIMED_OUT requires timeoutPhase=resolver.',
    );
  });

  it('rejects invalid statistics and wall-budget artifacts that omit their evidence', () => {
    const invalidStatistics = artifact('INVALID_STATISTICS_STATE');
    invalidStatistics.plan = null;
    invalidStatistics.planCapturedAt = null;
    invalidStatistics.resolverStartedAt = null;
    invalidStatistics.resolverElapsedMs = null;
    invalidStatistics.workload = workload();
    const invalidWorkload = invalidStatistics.workload as Record<string, unknown>;
    invalidWorkload.resolvedFacts = null;
    invalidWorkload.resolvedPeriods = null;
    invalidWorkload.resolvedRows = null;
    invalidWorkload.compiledSqlSha256 = null;
    invalidWorkload.canonicalParametersSha256 = null;
    invalidWorkload.canonicalBindingPayloadSha256 = null;
    invalidWorkload.canonicalResolverOutputSha256 = null;
    invalidStatistics.offendingStatisticsRelations = ['entity_edge(last_analyze=now,last_autoanalyze=null)'];
    validateF34Artifact(invalidStatistics);
    delete invalidStatistics.offendingStatisticsRelations;
    expect(() => validateF34Artifact(invalidStatistics)).toThrow(
      'F34 artifact invalid: INVALID_STATISTICS_STATE requires named offendingStatisticsRelations.',
    );

    const unproved = artifact('UNPROVED_WALL_BUDGET');
    unproved.totalWallMs = 40_000;
    expect(() => validateF34Artifact(unproved)).toThrow(
      'F34 artifact invalid: UNPROVED_WALL_BUDGET requires totalWallMs > 40000.',
    );
  });

  it('recomputes the plan fingerprint and its baseline comparison', () => {
    const wrongFingerprint = artifact('COMPLETED');
    (wrongFingerprint.plan as Record<string, unknown>).fingerprintV2 = 'b'.repeat(64);
    expect(() => validateF34Artifact(wrongFingerprint)).toThrow(
      'F34 artifact invalid: plan.fingerprintV2 does not match rawPlan',
    );

    const wrongBaselineResult = artifact('COMPLETED');
    (wrongBaselineResult.plan as Record<string, unknown>).baselineFingerprintV2Match = true;
    expect(() => validateF34Artifact(wrongBaselineResult)).toThrow(
      'F34 artifact invalid: plan.baselineFingerprintV2Match must be false.',
    );
  });
});
