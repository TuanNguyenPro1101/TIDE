import { describe, expect, it } from 'vitest';

import { legalTransitionsForActor } from '../src/submission/action-authorization';

const context = {
  actor: { userId: 'd65-parent', entityId: 'parent' },
  roleCode: 'PARENT_APPROVER',
} as const;

describe('D65 effective action authorization', () => {
  it('removes submit and approve until the server readiness is READY', () => {
    expect(legalTransitionsForActor(context, {
      entityId: 'parent',
      kind: 'CONSOLIDATED',
      state: 'DRAFT',
      isCurrent: true,
    }, { readiness: 'WAITING_FOR_UNIT_APPROVALS' })).toEqual(['CANCELLED']);
    expect(legalTransitionsForActor(context, {
      entityId: 'parent',
      kind: 'CONSOLIDATED',
      state: 'UNDER_REVIEW',
      isCurrent: true,
    }, { readiness: 'STALE' })).toEqual(['RETURNED', 'CANCELLED']);
    expect(legalTransitionsForActor(context, {
      entityId: 'parent',
      kind: 'CONSOLIDATED',
      state: 'DRAFT',
      isCurrent: true,
    }, { readiness: 'READY' })).toEqual(['PROCESSING', 'CANCELLED']);
  });

  it('offers no new-version action from a superseded approved predecessor', () => {
    expect(legalTransitionsForActor(context, {
      entityId: 'parent',
      kind: 'CONSOLIDATED',
      state: 'APPROVED',
      isCurrent: false,
    })).toEqual([]);
  });
});
