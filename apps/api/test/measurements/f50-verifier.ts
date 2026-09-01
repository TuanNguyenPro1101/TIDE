import type { F37SubmitObservation } from './f37-verifier';
import { verifyF49Wave, type F49WaveValidity } from './f49-verifier';

export type F50WaveValidity = F49WaveValidity;

/**
 * F50 keeps the F49 shape and terminal checks, then requires the measurement
 * to have exercised the queued path in every five-wide wave.
 */
export function verifyF50Wave(observations: readonly F37SubmitObservation[]): F50WaveValidity {
  const reasons = new Set(verifyF49Wave(observations).reasons);
  const realQueued = observations.some((observation) => (
    observation.path === 'queued'
    && observation.responseState === 'PROCESSING'
    && observation.job.exists
  ));
  if (!realQueued) reasons.add('INVALID_CONCURRENCY_NOT_EXERCISED');
  return { valid: reasons.size === 0, reasons: [...reasons] };
}

export function verifyF50Burst(
  observations: readonly F37SubmitObservation[],
  waves: number,
  width: number,
): F50WaveValidity {
  const reasons = new Set<string>();
  if (observations.length !== waves * width) reasons.add('BURST_WIDTH_INVALID');
  for (let index = 0; index < waves; index += 1) {
    const wave = observations.slice(index * width, (index + 1) * width);
    if (wave.length !== width) {
      reasons.add(`WAVE_${index + 1}_WIDTH_INVALID`);
      continue;
    }
    for (const reason of verifyF50Wave(wave).reasons) reasons.add(`WAVE_${index + 1}_${reason}`);
  }
  return { valid: reasons.size === 0, reasons: [...reasons] };
}
