import { describe, expect, it } from 'vitest';

import { deriveDispatchGaps } from './f49-support';

describe('extracted F49 measurement support', () => {
  it('derives a handoff gap from reusable queued observations', () => {
    const queuedObservation = (handlerEnteredAtMs: number, processorExitedAtMs: number) => ({
      path: 'queued',
      intervals: { processorMs: 10 },
      handlerEnteredAtMs,
      processorExitedAtMs,
    });

    expect(deriveDispatchGaps([{
      observations: [
        queuedObservation(100, 90),
        queuedObservation(125, 110),
      ],
    } as never])).toEqual([35]);
  });
});
