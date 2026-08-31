import { describe, expect, it } from 'vitest';

import {
  classifyF49Intervals,
  verifyF49Wave,
  withinInjectedDelay,
} from './f49-verifier';
import type { F37SubmitObservation } from './f37-verifier';

function observation(index: number, overrides: Partial<F37SubmitObservation> = {}): F37SubmitObservation {
  return {
    submissionId: `submission-${index}`,
    idempotencyKey: `key-${index}`,
    barrierParticipants: 5,
    barrierReleasedAtMs: 100,
    submitStartedAtMs: 101,
    responseElapsedMs: 20,
    durableTerminalElapsedMs: 20,
    responseSinceWaveMs: 20,
    durableTerminalSinceWaveMs: 20,
    responseState: 'SUBMITTED',
    path: 'synchronous',
    job: { exists: false, state: null, outputCode: null },
    finalState: 'SUBMITTED',
    failureCode: null,
    unfinished: false,
    ...overrides,
  };
}

describe('F49 measurement validator', () => {
  it('accepts a five-wide all-inline wave without F37 queue requirement', () => {
    expect(verifyF49Wave(Array.from({ length: 5 }, (_, index) => observation(index)).map((row) => row))).toEqual({ valid: true, reasons: [] });
  });

  it('rejects duplicate idempotency keys even when terminal results are valid', () => {
    const result = verifyF49Wave([
      observation(1),
      observation(2, { idempotencyKey: 'key-1' }),
      observation(3),
      observation(4),
      observation(5),
    ]);
    expect(result.valid).toBe(false);
    expect(result.reasons).toContain('DUPLICATE_IDEMPOTENCY_KEY');
  });

  it('classifies high CPU and high driver-call elapsed time as DB_CALL_ELAPSED_DOMINANT', () => {
    expect(classifyF49Intervals(1_000, 700, 500)).toBe('DB_CALL_ELAPSED_DOMINANT');
  });

  it('rejects a zeroed injected delay', () => {
    expect(withinInjectedDelay(0, 250)).toBe(false);
  });
});
