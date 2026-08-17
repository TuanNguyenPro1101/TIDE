import { describe, expect, it } from 'vitest';
import { submissionStates } from '@tide/shared';
import { gridReadOnlyForSubmissionState } from '../src/state';

describe('grid editability', () => {
  it('keeps every shared state read-only except DRAFT and RETURNED', () => {
    for (const state of submissionStates) {
      expect(gridReadOnlyForSubmissionState(state), state).toBe(!['DRAFT', 'RETURNED'].includes(state));
    }
  });
});
