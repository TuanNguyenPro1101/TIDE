import { describe, expect, it } from 'vitest';

import { verifyF50Wave } from './f50-verifier';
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

describe('F50 queued-wave validator', () => {
  it('rejects an all-inline wave as concurrency not exercised', () => {
    const result = verifyF50Wave(Array.from({ length: 5 }, (_, index) => observation(index)));

    expect(result.valid).toBe(false);
    expect(result.reasons).toContain('INVALID_CONCURRENCY_NOT_EXERCISED');
  });

  it('accepts a valid five-wide wave with one real queued observation', () => {
    const result = verifyF50Wave([
      observation(1),
      observation(2),
      observation(3),
      observation(4),
      observation(5, {
        responseState: 'PROCESSING',
        path: 'queued',
        job: { exists: true, state: 'completed', outputCode: null },
      }),
    ]);

    expect(result).toEqual({ valid: true, reasons: [] });
  });
});
