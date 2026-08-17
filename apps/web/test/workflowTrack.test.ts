import { describe, expect, it } from 'vitest';

import { workflowTrack } from '../src/features/submissions/SubmissionDetail';

/**
 * The progress track and the state badge sit inches apart on the same screen.
 * When they disagree, the one people believe is the one that looks like a
 * summary — which is the track. So it has to be right.
 */
describe('workflow track', () => {
  it('shows RETURNED as the current step and ticks nothing after it', () => {
    const track = workflowTrack('RETURNED');
    const returned = track.find((step) => step.state === 'RETURNED');

    expect(returned, 'RETURNED must appear in the track at all').toBeDefined();
    expect(returned!.isCurrent).toBe(true);
    // the regression: APPROVED must not read as reached
    expect(track.find((step) => step.state === 'APPROVED')!.isPast).toBe(false);
    expect(track.find((step) => step.state === 'UNDER_REVIEW')!.isPast).toBe(true);
  });

  it('ticks the whole spine only once approved', () => {
    const track = workflowTrack('APPROVED');
    expect(track.at(-1)!.state).toBe('APPROVED');
    expect(track.at(-1)!.isCurrent).toBe(true);
    expect(track.slice(0, -1).every((step) => step.isPast)).toBe(true);
    expect(track.every((step) => step.isDone)).toBe(true);
  });

  it('marks terminal states done without completing an in-progress review', () => {
    expect(workflowTrack('CANCELLED').every((step) => step.isDone)).toBe(true);
    expect(workflowTrack('UNDER_REVIEW').find((step) => step.state === 'UNDER_REVIEW')!.isDone).toBe(false);
    expect(workflowTrack('UNDER_REVIEW').find((step) => step.state === 'APPROVED')!.isDone).toBe(false);
  });

  it('shows PROCESSING as a transient step without changing the normal submit spine', () => {
    const track = workflowTrack('PROCESSING');
    const processing = track.find((step) => step.state === 'PROCESSING');
    expect(processing!.isCurrent).toBe(true);
    expect(track.find((step) => step.state === 'APPROVED')!.isPast).toBe(false);
    expect(track.slice(0, track.indexOf(processing!)).every((step) => step.isPast)).toBe(true);
  });

  it('never marks a state ahead of the current one as past', () => {
    for (const state of ['DRAFT', 'PROCESSING', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED', 'APPROVED', 'CANCELLED'] as const) {
      const track = workflowTrack(state);
      const currentIndex = track.findIndex((step) => step.isCurrent);
      expect(currentIndex, `${state} must appear in its own track`).toBeGreaterThanOrEqual(0);
      expect(track.slice(currentIndex).every((step) => !step.isPast)).toBe(true);
    }
  });
});
