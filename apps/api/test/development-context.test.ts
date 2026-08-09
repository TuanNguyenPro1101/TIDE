import { describe, expect, it } from 'vitest';

import { developmentContextMiddleware } from '../src/http/development-context.middleware';
import type { RequestContext } from '../src/http/request-context';

const FALLBACK: RequestContext = {
  tenantId: '00000000-0000-4000-8000-0000000000f1',
  actor: { userId: 'fallback-user', entityId: '00000000-0000-4000-8000-0000000000f2' },
  roleCode: 'DEVELOPMENT',
};

function contextFor(headers: Record<string, string>): RequestContext {
  const request = { headers } as { headers: Record<string, string>; tideContext?: RequestContext };
  developmentContextMiddleware(FALLBACK)(request as never, undefined, () => {});
  return request.tideContext!;
}

describe('development request context', () => {
  it('takes tenant, user, entity and role from headers', () => {
    expect(contextFor({
      'x-tide-dev-tenant': '00000000-0000-4000-8000-0000000000a1',
      'x-tide-dev-user': 'someone',
      'x-tide-dev-entity': '00000000-0000-4000-8000-0000000000a2',
      'x-tide-dev-role': 'PARENT_APPROVER',
    })).toEqual({
      tenantId: '00000000-0000-4000-8000-0000000000a1',
      actor: { userId: 'someone', entityId: '00000000-0000-4000-8000-0000000000a2' },
      roleCode: 'PARENT_APPROVER',
    });
  });

  // Reads are scoped by role, so a development context that cannot express one
  // leaves the parent's whole view — the progress board included — unreachable
  // without Keycloak. Both branches are asserted here because "always the
  // header" and "always the fallback" are indistinguishable from one of them.
  it('falls back to the configured role when the header is absent', () => {
    expect(contextFor({ 'x-tide-dev-user': 'someone' })).toEqual({
      tenantId: FALLBACK.tenantId,
      actor: { userId: 'someone', entityId: FALLBACK.actor.entityId },
      roleCode: 'DEVELOPMENT',
    });
  });
});
