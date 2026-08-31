import type { F37SubmitObservation } from './f37-verifier';
import { verifySubmitObservations } from './f37-verifier';

export type F49Bottleneck = 'DATABASE_BOUND' | 'DB_CALL_ELAPSED_DOMINANT' | 'CPU_BOUND' | 'MIXED';
export type F49CalibrationVerdict = F49Bottleneck | 'UNATTRIBUTED_NON_CPU';

export type F49WaveValidity = {
  readonly valid: boolean;
  readonly reasons: readonly string[];
};

export function verifyF49Wave(observations: readonly F37SubmitObservation[]): F49WaveValidity {
  const reasons = new Set<string>();
  if (observations.length !== 5) reasons.add('FIVE_WAY_WIDTH_INVALID');
  if (observations.some((observation) => (
    observation.barrierParticipants !== 5
    || observation.submitStartedAtMs < observation.barrierReleasedAtMs
  ))) reasons.add('FIVE_WAY_START_BARRIER_NOT_PROVEN');
  if (new Set(observations.map((observation) => observation.submissionId)).size !== observations.length) {
    reasons.add('DUPLICATE_SUBMISSION_ID');
  }
  if (new Set(observations.map((observation) => observation.idempotencyKey)).size !== observations.length) {
    reasons.add('DUPLICATE_IDEMPOTENCY_KEY');
  }
  for (const reason of verifySubmitObservations(observations).reasons) reasons.add(reason);
  return { valid: reasons.size === 0, reasons: [...reasons] };
}

export function verifyF49Burst(
  observations: readonly F37SubmitObservation[],
  waves: number,
  width: number,
): F49WaveValidity {
  const reasons = new Set<string>();
  if (observations.length !== waves * width) reasons.add('BURST_WIDTH_INVALID');
  for (let index = 0; index < waves; index += 1) {
    const wave = observations.slice(index * width, (index + 1) * width);
    if (wave.length !== width) {
      reasons.add(`WAVE_${index + 1}_WIDTH_INVALID`);
      continue;
    }
    for (const reason of verifyF49Wave(wave).reasons) reasons.add(`WAVE_${index + 1}_${reason}`);
  }
  return { valid: reasons.size === 0, reasons: [...reasons] };
}

export function classifyF49Intervals(
  processorMs: number,
  databaseMs: number,
  cpuMs: number,
): F49Bottleneck {
  if (processorMs <= 0) return 'MIXED';
  const databaseShare = databaseMs / processorMs;
  const cpuShare = cpuMs / processorMs;
  if (databaseShare >= 0.6 && cpuShare < 0.3) return 'DATABASE_BOUND';
  if (databaseShare >= 0.6 && cpuShare >= 0.3) return 'DB_CALL_ELAPSED_DOMINANT';
  if (cpuShare >= 0.6 && databaseShare < 0.3) return 'CPU_BOUND';
  return 'MIXED';
}

export function classifyCalibrationIntervals(
  elapsedMs: number,
  databaseMs: number,
  cpuMs: number,
): F49CalibrationVerdict {
  if (elapsedMs <= 0) return 'UNATTRIBUTED_NON_CPU';
  const databaseShare = databaseMs / elapsedMs;
  const cpuShare = cpuMs / elapsedMs;
  if (databaseShare < 0.3 && cpuShare < 0.6) return 'UNATTRIBUTED_NON_CPU';
  return classifyF49Intervals(elapsedMs, databaseMs, cpuMs);
}

export function withinInjectedDelay(measuredMs: number, injectedMs: number): boolean {
  return measuredMs > 0 && Math.abs(measuredMs - injectedMs) <= injectedMs * 0.2;
}
