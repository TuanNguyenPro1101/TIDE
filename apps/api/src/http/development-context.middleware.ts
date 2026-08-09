import type { ApiEnvironment } from '@tide/shared';

import type { IncomingRequestLike, RequestContext } from './request-context';

/**
 * Typed structurally rather than against `express`. The API depends on
 * `@nestjs/platform-express`, not on express itself, and adding `@types/express`
 * to reach three header reads would be a dependency bought for a type.
 */
interface HeaderBearingRequest {
  readonly headers: Record<string, string | string[] | undefined>;
}

/**
 * A development-only stand-in for Keycloak, and the reason the routes are
 * reachable at all before it exists.
 *
 * Round 11 built the whole HTTP layer and then did not mount it, because the
 * only alternatives on offer were "trust a header" or "serve nothing". Both
 * are wrong. This is the third: **the routes are mounted, the identity is
 * obviously fake, and production cannot boot into it.**
 *
 * `installDevelopmentContext` throws when `NODE_ENV` is `production`. That is
 * deliberate and it is the safety property — a misconfigured deployment fails
 * to start rather than serving every tenant's data to an unauthenticated
 * caller. When the Keycloak adapter lands it replaces this middleware and
 * populates the same `tideContext`; nothing downstream changes.
 */
export const DEVELOPMENT_CONTEXT_HEADERS = {
  tenant: 'x-tide-dev-tenant',
  user: 'x-tide-dev-user',
  entity: 'x-tide-dev-entity',
  // Reads are scoped by role now, so a context that cannot express one leaves
  // the parent's whole view — the progress board included — unreachable
  // without Keycloak. This header exists so a local demo can be the parent.
  role: 'x-tide-dev-role',
} as const;

export function developmentContextMiddleware(fallback: RequestContext) {
  return (request: HeaderBearingRequest, _response: unknown, next: () => void): void => {
    const header = (name: string): string | undefined => {
      const value = request.headers[name];
      return Array.isArray(value) ? value[0] : value;
    };

    (request as HeaderBearingRequest & IncomingRequestLike & { tideContext?: RequestContext }).tideContext = {
      tenantId: header(DEVELOPMENT_CONTEXT_HEADERS.tenant) ?? fallback.tenantId,
      actor: {
        userId: header(DEVELOPMENT_CONTEXT_HEADERS.user) ?? fallback.actor.userId,
        entityId: header(DEVELOPMENT_CONTEXT_HEADERS.entity) ?? fallback.actor.entityId,
      },
      roleCode: header(DEVELOPMENT_CONTEXT_HEADERS.role) ?? fallback.roleCode,
    };
    next();
  };
}

export function assertDevelopmentContextAllowed(environment: ApiEnvironment): void {
  if (environment.NODE_ENV === 'production') {
    throw new Error(
      'The development request context cannot run in production. '
      + 'Install the Keycloak adapter before deploying, or the API will serve '
      + 'unauthenticated requests as a real tenant.',
    );
  }
}
