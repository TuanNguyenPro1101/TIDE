import { describe, expect, it } from 'vitest';

import {
  absoluteWallRatio,
  directionalRatio,
  performanceVerdict,
  timingValidity,
} from './resolve-bindings.f44.gates';

describe('F44 fixed gates', () => {
  it('uses max for P2b and rejects the concrete slow-unanalysed regression', () => {
    const b2 = { unanalysed: [2_000], analysed: [300] } as const;
    expect(directionalRatio(b2)).toBe(0.15);
    expect(absoluteWallRatio(715, b2)).toBeCloseTo(2.7972028, 6);
    expect(absoluteWallRatio(715, b2)).toBeGreaterThan(1.25);
  });

  it('checks both sides of the P2b boundary', () => {
    const b2 = { unanalysed: [1_250], analysed: [500] } as const;
    expect(absoluteWallRatio(1_000, b2)).toBe(1.25);
    expect(absoluteWallRatio(1_000, { ...b2, unanalysed: [1_251] })).toBeGreaterThan(1.25);
  });

  it('invalidates a noisy constituent state instead of hiding it behind the other state', () => {
    expect(timingValidity({ unanalysed: [1_000, 1_000, 1_000], analysed: [1_000, 1_000, 1_600] })).toBe('INVALID');
  });

  it('rejects a valid semantic divergence even when timing is invalid', () => {
    expect(performanceVerdict({
      semantic: 'DIVERGES', g0: true, inputWitness: true,
      timingMain: 'INVALID', timingB2: 'VALID', p2b: 'NOT_RUN', locator: 'AMBIGUOUS',
      debtPlanTwoStates: false, snapshotArmGuarded: false, controlsWatchedRed: false,
      p2: 'NOT_RUN', p5: false, suite: 'PASS',
    })).toBe('B2_REJECTED');
    expect(performanceVerdict({
      semantic: 'PASS', g0: true, inputWitness: true,
      timingMain: 'INVALID', timingB2: 'VALID', p2b: 'NOT_RUN', locator: 'RESOLVED',
      debtPlanTwoStates: true, snapshotArmGuarded: true, controlsWatchedRed: true,
      p2: 'PASS', p5: true, suite: 'PASS',
    })).toBe('INCONCLUSIVE');
  });

  it('does not land when a performance leg was not run', () => {
    expect(performanceVerdict({
      semantic: 'PASS', g0: true, inputWitness: true,
      timingMain: 'VALID', timingB2: 'VALID', p2b: 'NOT_RUN', locator: 'RESOLVED',
      debtPlanTwoStates: true, snapshotArmGuarded: true, controlsWatchedRed: true,
      p2: 'PASS', p5: true, suite: 'PASS',
    })).toBe('INCONCLUSIVE');
    expect(performanceVerdict({
      semantic: 'PASS', g0: true, inputWitness: true,
      timingMain: 'VALID', timingB2: 'VALID', p2b: 'PASS', locator: 'RESOLVED',
      debtPlanTwoStates: true, snapshotArmGuarded: true, controlsWatchedRed: true,
      p2: 'NOT_RUN', p5: true, suite: 'PASS',
    })).toBe('INCONCLUSIVE');
  });
});
