import { submissionStates, type IssuanceProgressResponse } from '@tide/shared';
import { describe, expect, it } from 'vitest';

import { visibleProgressStates } from '../src/features/submissions/SubmissionProgressBoard';

function summary(processingCount: number): IssuanceProgressResponse['summary'] {
  return submissionStates.map((state) => ({
    state,
    count: state === 'PROCESSING' ? processingCount : 0,
  }));
}

describe('submission progress summary visibility', () => {
  it('hides an empty processing tile but keeps processing visible when occupied', () => {
    expect(visibleProgressStates(summary(0))).not.toContain('PROCESSING');
    expect(visibleProgressStates(summary(1))).toContain('PROCESSING');
  });
});
