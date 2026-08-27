import { performance } from 'node:perf_hooks';

export type F37SubmitPath = 'synchronous' | 'queued' | 'error';

export type F37JobObservation = {
  readonly exists: boolean;
  readonly state: string | null;
  readonly outputCode: string | null;
};

export type F37SubmitObservation = {
  readonly submissionId: string;
  readonly idempotencyKey: string;
  readonly barrierParticipants: number;
  readonly barrierReleasedAtMs: number;
  readonly submitStartedAtMs: number;
  readonly responseElapsedMs: number | null;
  readonly durableTerminalElapsedMs: number | null;
  readonly responseSinceWaveMs: number | null;
  readonly durableTerminalSinceWaveMs: number | null;
  readonly responseState: string | null;
  readonly path: F37SubmitPath;
  readonly job: F37JobObservation;
  readonly finalState: string | null;
  readonly failureCode: string | null;
  readonly unfinished: boolean;
};

export type F37SubmitValidity = {
  readonly valid: boolean;
  readonly reasons: readonly string[];
};

export type F37SourceWitness = {
  readonly observedCoordinateCount: number;
  readonly expectedCoordinateCount: number;
  readonly observedValueWitnessSha256: string;
  readonly expectedValueWitnessSha256: string;
  readonly closingComponentSetSha256: string;
  readonly expectedClosingComponentSetSha256: string;
};

export type F37WorkloadRow = {
  readonly submissionId: string;
  readonly entityId: string;
  readonly periodId: string;
  readonly templateVersionId: string;
  readonly state: string;
  readonly isCurrent: boolean;
  readonly versionNo: number;
  readonly supersedesId: string | null;
  readonly kind: string;
  readonly coordinate: string;
};

export type F37WorkloadValidity = {
  readonly valid: boolean;
  readonly reasons: readonly string[];
};

export type F37DetailWorkloadExpectation = {
  readonly cashflowTemplateVersionId: string;
  readonly debtPlanTemplateVersionId: string;
  readonly parentEntityId: string;
  readonly memberEntityId: string;
  readonly marchPeriodId: string;
};

export function verifyFixtureShape(observed: number, expected: number): F37WorkloadValidity {
  return observed === expected
    ? { valid: true, reasons: [] }
    : { valid: false, reasons: [`F37_SHAPE_OBSERVED_${observed}_EXPECTED_${expected}`] };
}

export function verifySourceWitness(witness: F37SourceWitness): F37WorkloadValidity {
  const reasons: string[] = [];
  if (witness.observedCoordinateCount !== witness.expectedCoordinateCount) reasons.push('SOURCE_FACT_IDENTITY_MISMATCH');
  if (witness.observedValueWitnessSha256 !== witness.expectedValueWitnessSha256) reasons.push('SOURCE_FACT_IDENTITY_MISMATCH');
  if (witness.closingComponentSetSha256 !== witness.expectedClosingComponentSetSha256) reasons.push('CLOSING_COMPONENT_SET_MISMATCH');
  return { valid: reasons.length === 0, reasons: [...new Set(reasons)] };
}

export function verifyCurrentSubmissionWorkload(rows: readonly F37WorkloadRow[], expectedCount: number): F37WorkloadValidity {
  const reasons = new Set<string>();
  if (rows.length !== expectedCount) reasons.add('SUBMIT_WORKLOAD_COUNT_MISMATCH');
  const coordinates = new Set<string>();
  const submissionIds = new Set<string>();
  for (const row of rows) {
    if (!row.isCurrent || row.state !== 'DRAFT' || row.versionNo !== 1 || row.supersedesId !== null) reasons.add('NON_CURRENT_SUBMISSION_SAMPLE');
    if (row.kind !== 'UNIT') reasons.add('SUBMISSION_KIND_INVALID');
    if (submissionIds.has(row.submissionId)) reasons.add('DUPLICATE_SUBMISSION_ID');
    submissionIds.add(row.submissionId);
    if (coordinates.has(row.coordinate)) reasons.add('DUPLICATE_SUBMISSION_COORDINATE');
    coordinates.add(row.coordinate);
  }
  return { valid: reasons.size === 0, reasons: [...reasons] };
}

export function verifyDetailSubmissionWorkload(
  rows: readonly F37WorkloadRow[],
  expected: F37DetailWorkloadExpectation,
): F37WorkloadValidity {
  const reasons = new Set<string>();
  const cashflowRows = rows.filter((row) => row.templateVersionId === expected.cashflowTemplateVersionId);
  const debtPlanRows = rows.filter((row) => row.templateVersionId === expected.debtPlanTemplateVersionId);
  const matchesShape = (row: F37WorkloadRow | undefined, templateVersionId: string, entityId: string): boolean => row !== undefined
    && row.templateVersionId === templateVersionId
    && row.entityId === entityId
    && row.periodId === expected.marchPeriodId
    && row.kind === 'UNIT'
    && row.state === 'DRAFT'
    && row.isCurrent
    && row.versionNo === 1
    && row.supersedesId === null;
  if (rows.length !== 2 || cashflowRows.length !== 1 || !matchesShape(cashflowRows[0], expected.cashflowTemplateVersionId, expected.parentEntityId)) reasons.add('C1_CASHFLOW_DETAIL_SHAPE_INVALID');
  if (rows.length !== 2 || debtPlanRows.length !== 1 || !matchesShape(debtPlanRows[0], expected.debtPlanTemplateVersionId, expected.memberEntityId)) reasons.add('C1_DEBT_PLAN_DETAIL_SHAPE_INVALID');
  const submissionIds = rows.map((row) => row.submissionId);
  if (new Set(submissionIds).size !== submissionIds.length) reasons.add('C1_DETAIL_SUBMISSION_ID_DUPLICATE');
  const coordinates = rows.map((row) => row.coordinate);
  if (new Set(coordinates).size !== coordinates.length) reasons.add('C1_DETAIL_COORDINATE_DUPLICATE');
  return { valid: reasons.size === 0, reasons: [...reasons] };
}

export type F37OperationOutcome<T> =
  | { readonly ok: true; readonly value: T; readonly submitStartedAtMs: number }
  | { readonly ok: false; readonly error: unknown; readonly submitStartedAtMs: number };

export type F37ResponseObservation<TResponse, TTerminal> = {
  readonly outcome: F37OperationOutcome<TResponse>;
  readonly responseElapsedMs: number;
  readonly responseSinceWaveMs: number;
  readonly terminal: TTerminal;
};

/**
 * Capture the response clock before waiting for durable terminal state. The
 * injected clock makes the ordering observable without a real sleep in the
 * focused control; production measurement uses performance.now implicitly.
 */
export async function observeResponseThenTerminal<TResponse, TTerminal>(
  waveStartedAtMs: number,
  operation: () => Promise<TResponse>,
  terminal: (outcome: F37OperationOutcome<TResponse>) => Promise<TTerminal>,
  now: () => number = () => performance.now(),
): Promise<F37ResponseObservation<TResponse, TTerminal>> {
  const submitStartedAtMs = now();
  let outcome: F37OperationOutcome<TResponse>;
  try {
    outcome = {
      ok: true,
      value: await operation(),
      submitStartedAtMs,
    };
  } catch (error) {
    outcome = { ok: false, error, submitStartedAtMs };
  }
  const responseAtMs = now();
  const terminalValue = await terminal(outcome);
  return {
    outcome,
    responseElapsedMs: responseAtMs - submitStartedAtMs,
    responseSinceWaveMs: responseAtMs - waveStartedAtMs,
    terminal: terminalValue,
  };
}

export type F37FiveWayVerification = {
  readonly valid: boolean;
  readonly reasons: readonly string[];
};

/** The fixed nearest-rank rule used by every F37 latency summary. */
export function nearestRank(values: readonly number[], percentile: number): number {
  if (values.length === 0) throw new Error('Cannot calculate a percentile over zero observations.');
  const sorted = [...values].sort((left, right) => left - right);
  const rank = Math.ceil(percentile * sorted.length);
  return sorted[Math.max(0, rank - 1)]!;
}

export type F37TimingSummary = {
  readonly count: number;
  readonly medianMs: number;
  readonly p95Ms: number;
  readonly maxMs: number;
  readonly p95Rank: number;
  readonly acknowledgementP95Ms: number;
};

/** Uses durable terminal time; acknowledgement time is reported separately. */
export function summariseSubmitTimings(
  observations: readonly Pick<F37SubmitObservation, 'responseElapsedMs' | 'durableTerminalElapsedMs'>[],
): F37TimingSummary {
  const durable = observations.map((observation) => observation.durableTerminalElapsedMs);
  const acknowledgements = observations.map((observation) => observation.responseElapsedMs);
  if (durable.some((value) => value === null) || acknowledgements.some((value) => value === null)) {
    throw new Error('F37 timing summary received an unfinished or errored observation.');
  }
  const durableMs = durable as number[];
  const acknowledgementMs = acknowledgements as number[];
  return {
    count: durableMs.length,
    medianMs: nearestRank(durableMs, 0.5),
    p95Ms: nearestRank(durableMs, 0.95),
    maxMs: Math.max(...durableMs),
    p95Rank: Math.ceil(0.95 * durableMs.length),
    acknowledgementP95Ms: nearestRank(acknowledgementMs, 0.95),
  };
}

export function verifySubmitObservation(observation: F37SubmitObservation): F37SubmitValidity {
  const reasons: string[] = [];
  if (observation.unfinished
    || observation.durableTerminalElapsedMs === null
    || observation.responseElapsedMs === null) {
    reasons.push('SUBMIT_TERMINAL_SAMPLE_MISSING');
  }
  if (observation.finalState !== 'SUBMITTED') reasons.push('SUBMIT_FINAL_STATE_NOT_SUBMITTED');
  if (observation.failureCode !== null) reasons.push('SUBMIT_FAILURE_CODE_PRESENT');
  if (observation.path === 'queued') {
    if (observation.responseState !== 'PROCESSING') reasons.push('QUEUED_RESPONSE_STATE_INVALID');
    if (!observation.job.exists
      || observation.job.state !== 'completed'
      || observation.job.outputCode !== null) {
      reasons.push('QUEUED_JOB_TERMINAL_WITNESS_INVALID');
    }
  } else if (observation.path === 'synchronous') {
    if (observation.responseState !== 'SUBMITTED') reasons.push('SYNCHRONOUS_RESPONSE_STATE_INVALID');
    if (observation.job.exists) reasons.push('SYNCHRONOUS_JOB_WITNESS_PRESENT');
  } else {
    reasons.push('SUBMIT_PATH_INVALID');
  }
  return { valid: reasons.length === 0, reasons };
}

export function verifySubmitObservations(
  observations: readonly F37SubmitObservation[],
): F37SubmitValidity {
  const reasons = new Set<string>();
  const submissionIds = new Set<string>();
  const idempotencyKeys = new Set<string>();
  for (const observation of observations) {
    if (submissionIds.has(observation.submissionId)) reasons.add('DUPLICATE_SUBMISSION_ID');
    submissionIds.add(observation.submissionId);
    if (idempotencyKeys.has(observation.idempotencyKey)) reasons.add('DUPLICATE_IDEMPOTENCY_KEY');
    idempotencyKeys.add(observation.idempotencyKey);
    for (const reason of verifySubmitObservation(observation).reasons) reasons.add(reason);
  }
  return { valid: reasons.size === 0, reasons: [...reasons] };
}

export type F37ReconciliationValidity = {
  readonly valid: boolean;
  readonly reason: string | null;
};

export function verifyReconciliationValue(value: unknown): F37ReconciliationValidity {
  return value === 0
    ? { valid: true, reason: null }
    : { valid: false, reason: 'CASHFLOW_RECONCILIATION_NOT_ZERO_OR_MISSING' };
}

/** The same validity gate is used by the real five-way result and its controls. */
export function verifyFiveWayResults(
  observations: readonly F37SubmitObservation[],
): F37FiveWayVerification {
  const reasons = new Set<string>();
  if (observations.length !== 5
    || observations.some((observation) => observation.barrierParticipants !== 5
      || observation.submitStartedAtMs < observation.barrierReleasedAtMs)) {
    reasons.add('FIVE_WAY_START_BARRIER_NOT_PROVEN');
  }
  const realQueued = observations.some((observation) => (
    observation.path === 'queued'
    && observation.responseState === 'PROCESSING'
    && observation.job.exists
  ));
  if (!realQueued) reasons.add('INVALID_CONCURRENCY_NOT_EXERCISED');
  if (observations.some((observation) => observation.unfinished)) {
    reasons.add('FIVE_WAY_TERMINAL_SAMPLE_MISSING');
  }
  for (const reason of verifySubmitObservations(observations).reasons) reasons.add(reason);
  return { valid: reasons.size === 0, reasons: [...reasons] };
}

export function verifyStressResults(
  observations: readonly F37SubmitObservation[],
  expectedWidth = 17,
): F37FiveWayVerification {
  const reasons = new Set<string>();
  if (observations.length !== expectedWidth || observations.some((observation) => observation.barrierParticipants !== expectedWidth || observation.submitStartedAtMs < observation.barrierReleasedAtMs)) reasons.add('STRESS_START_BARRIER_NOT_PROVEN');
  if (!observations.some((observation) => observation.path === 'queued' && observation.responseState === 'PROCESSING' && observation.job.exists)) reasons.add('INVALID_CONCURRENCY_NOT_EXERCISED');
  if (observations.some((observation) => observation.unfinished)) reasons.add('STRESS_TERMINAL_SAMPLE_MISSING');
  for (const reason of verifySubmitObservations(observations).reasons) reasons.add(reason);
  return { valid: reasons.size === 0, reasons: [...reasons] };
}
