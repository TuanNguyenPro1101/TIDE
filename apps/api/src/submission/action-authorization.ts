import {
  isNewVersionTransition,
  legalNextStates,
  type ConsolidationReadiness,
  type SubmissionState,
} from '@tide/shared';

import type { RequestContext } from '../http/request-context';
import type { SubmissionRecord, SubmissionSummaryRecord } from './types';

type ActionContext = Pick<RequestContext, 'actor' | 'roleCode'>;
type ActionSubmission = Pick<
  SubmissionRecord | SubmissionSummaryRecord,
  'entityId' | 'kind' | 'state' | 'isCurrent'
>;

type ConsolidationActionState = {
  readonly readiness: ConsolidationReadiness;
};

/**
 * P9: ownership still grants the state map. A parent reviewing a foreign unit
 * receives only the two Bước 8 transitions, never the map's approval/cancel paths.
 */
export function legalTransitionsForActor(
  context: ActionContext,
  submission: ActionSubmission,
  consolidation?: ConsolidationActionState | null,
): readonly SubmissionState[] {
  let transitions: readonly SubmissionState[];
  if (submission.entityId === context.actor.entityId) {
    transitions = legalNextStates(submission.state);
  } else {
    if (context.roleCode !== 'PARENT_APPROVER' || submission.kind !== 'UNIT') {
      return [];
    }
    if (submission.state === 'SUBMITTED') transitions = ['UNDER_REVIEW'];
    else if (submission.state === 'UNDER_REVIEW') transitions = ['RETURNED'];
    else transitions = [];
  }
  if (!submission.isCurrent) {
    transitions = transitions.filter((target) => (
      !isNewVersionTransition(submission.state, target)
    ));
  }
  if (submission.kind !== 'CONSOLIDATED' || consolidation === undefined || consolidation === null) {
    return transitions;
  }
  if (submission.state === 'UNDER_REVIEW') {
    return consolidation.readiness === 'READY'
      ? transitions
      : transitions.filter((target) => target !== 'APPROVED');
  }
  if (submission.state === 'DRAFT' || submission.state === 'RETURNED') {
    return consolidation.readiness === 'READY'
      ? transitions
      : transitions.filter((target) => target !== 'PROCESSING' && target !== 'SUBMITTED');
  }
  return transitions;
}

/**
 * Authorisation only. An owner stays authorised for every target so the state
 * machine keeps answering ILLEGAL_TRANSITION for a move that does not exist —
 * routing the owner through the actor gate told them they lacked a permission
 * they hold.
 */
export function isActorAuthorisedForTransition(
  context: ActionContext,
  submission: ActionSubmission,
  target: SubmissionState,
): boolean {
  if (submission.entityId === context.actor.entityId) return true;
  return legalTransitionsForActor(context, submission).includes(target);
}

/** Editing remains an ownership capability even when review actions are present. */
export function canActorEdit(
  context: ActionContext,
  submission: Pick<ActionSubmission, 'entityId'>,
): boolean {
  return submission.entityId === context.actor.entityId;
}
