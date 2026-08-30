export type TimingObservationSet = {
  readonly unanalysed: readonly number[];
  readonly analysed: readonly number[];
};

export type TimingValidity = 'VALID' | 'INVALID';

export type SemanticEvidence = 'PASS' | 'DIVERGES' | 'INVALID';

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)]!;
}

export function timingValidity(observations: TimingObservationSet, spreadCeiling = 0.2): TimingValidity {
  const valid = (values: readonly number[]): boolean => {
    const centre = median(values);
    return Math.max(...values.map((value) => Math.abs(value - centre) / centre)) <= spreadCeiling;
  };
  return valid(observations.unanalysed) && valid(observations.analysed) ? 'VALID' : 'INVALID';
}

export function directionalRatio(observations: TimingObservationSet): number {
  return median(observations.analysed) / median(observations.unanalysed);
}

export function absoluteWallRatio(
  mainUnanalysedMedianMs: number,
  b2: TimingObservationSet,
): number {
  return Math.max(median(b2.unanalysed), median(b2.analysed)) / mainUnanalysedMedianMs;
}

export function performanceVerdict(input: {
  readonly semantic: SemanticEvidence;
  readonly g0: boolean;
  readonly inputWitness: boolean;
  readonly timingMain: TimingValidity;
  readonly timingB2: TimingValidity;
  readonly p2b: 'PASS' | 'FAIL' | 'NOT_RUN';
  readonly locator: 'RESOLVED' | 'AMBIGUOUS';
  readonly debtPlanTwoStates: boolean;
  readonly snapshotArmGuarded: boolean;
  readonly controlsWatchedRed: boolean;
  readonly p2: 'PASS' | 'FAIL' | 'NOT_RUN';
  readonly p5: boolean;
  readonly suite: 'PASS' | 'FAIL';
}): 'B2_LANDED' | 'B2_REJECTED' | 'INCONCLUSIVE' {
  if (input.semantic === 'DIVERGES' && input.g0 && input.inputWitness) return 'B2_REJECTED';
  if (input.p2b === 'FAIL' && input.timingMain === 'VALID' && input.timingB2 === 'VALID') return 'B2_REJECTED';
  if (input.timingMain === 'INVALID' || input.timingB2 === 'INVALID') return 'INCONCLUSIVE';
  if (input.locator === 'AMBIGUOUS' || !input.g0) return 'INCONCLUSIVE';
  if (input.semantic === 'INVALID' || !input.debtPlanTwoStates || !input.snapshotArmGuarded || !input.controlsWatchedRed) return 'INCONCLUSIVE';
  if (input.p2 !== 'PASS' || input.p2b !== 'PASS' || !input.p5 || input.suite === 'FAIL') return 'INCONCLUSIVE';
  return 'B2_LANDED';
}
