import type { RequestContext } from '../http/request-context';
import { SubmissionCommitError } from './commit.service';
import type { SubmissionSummaryRecord } from './types';

/** D62: parent approvers read the tenant; unit actors read their own entity. */
export function assertCanReadSubmission(
  context: Pick<RequestContext, 'actor' | 'roleCode'>,
  summary: Pick<SubmissionSummaryRecord, 'entityId' | 'submissionId'>,
): void {
  if (context.roleCode === 'PARENT_APPROVER' || summary.entityId === context.actor.entityId) {
    return;
  }
  throw new SubmissionCommitError(
    'UNAUTHORISED',
    'The actor entity cannot read this submission.',
    { submissionId: summary.submissionId },
  );
}
