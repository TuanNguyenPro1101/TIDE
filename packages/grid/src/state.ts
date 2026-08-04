import { isSubmissionCellEditable, type SubmissionState } from '@tide/shared';

/** Keep editability coupled to the shared submission state machine (D46). */
export function gridReadOnlyForSubmissionState(state: SubmissionState): boolean {
  return !isSubmissionCellEditable(state);
}
