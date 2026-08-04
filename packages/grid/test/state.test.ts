import { describe, expect, it } from 'vitest';
import { gridReadOnlyForSubmissionState } from '../src/state';

describe('grid editability', () => {
  it('allows edits only for DRAFT and RETURNED', () => {
    expect(gridReadOnlyForSubmissionState('DRAFT')).toBe(false);
    expect(gridReadOnlyForSubmissionState('RETURNED')).toBe(false);
    expect(gridReadOnlyForSubmissionState('SUBMITTED')).toBe(true);
    expect(gridReadOnlyForSubmissionState('UNDER_REVIEW')).toBe(true);
    expect(gridReadOnlyForSubmissionState('APPROVED')).toBe(true);
    expect(gridReadOnlyForSubmissionState('CANCELLED')).toBe(true);
  });
});
