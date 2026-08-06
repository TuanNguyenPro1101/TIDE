import { Inject, Injectable, Scope } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';

import type { SubmissionActor } from '../submission/types';

export interface IncomingRequestLike {
  /** Set by the authentication adapter; raw headers are deliberately ignored. */
  readonly tideContext?: RequestContext;
}

export interface RequestContext {
  readonly tenantId: string;
  readonly actor: SubmissionActor;
  /** Stored from app_user; permissions remain TIDE-owned and are not inferred from JWT roles. */
  readonly roleCode: string;
}

export class RequestContextError extends Error {
  constructor() {
    super('The authenticated request context is missing.');
    this.name = 'RequestContextError';
  }
}

/** One request-scoped source for tenant and actor. Keycloak will populate `tideContext`. */
@Injectable({ scope: Scope.REQUEST })
export class RequestContextProvider {
  constructor(@Inject(REQUEST) private readonly request: IncomingRequestLike) {}

  get(): RequestContext {
    const context = this.request.tideContext;
    if (!context) throw new RequestContextError();
    return context;
  }
}
