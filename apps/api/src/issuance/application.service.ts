import { Inject, Injectable } from '@nestjs/common';
import {
  issuancePeriodsResponseSchema,
  issuanceProgressResponseSchema,
  issueSubmissionsResponseSchema,
  type IssuanceProgressRequest,
  type IssueSubmissionsRequest,
} from '@tide/shared';

import { RequestContextProvider } from '../http/request-context';
import { assertParentApprover } from '../authorization/authorization';
import { IssuanceError } from './issuance.errors';
import { ISSUANCE_REPOSITORY } from './issuance.tokens';
import type { IssuanceRepository } from './types';

@Injectable()
export class IssuanceApplicationService {
  constructor(
    @Inject(RequestContextProvider)
    private readonly requestContext: RequestContextProvider,
    @Inject(ISSUANCE_REPOSITORY)
    private readonly repository: IssuanceRepository,
  ) {}

  async issue(input: IssueSubmissionsRequest, now = new Date()) {
    const context = this.requestContext.get();
    assertParentApprover(context.roleCode);
    try {
      return issueSubmissionsResponseSchema.parse(await this.repository.issue({
        ...input,
        tenantId: context.tenantId,
        actor: context.actor.userId,
        now,
      }));
    } catch (error) {
      if (error instanceof IssuanceError) throw error;
      throw error;
    }
  }

  async getProgress(input: IssuanceProgressRequest, now = new Date()) {
    const context = this.requestContext.get();
    try {
      return issuanceProgressResponseSchema.parse(await this.repository.getProgress({
        ...input,
        tenantId: context.tenantId,
        now,
        actorEntityId: context.actor.entityId,
        roleCode: context.roleCode,
      }));
    } catch (error) {
      if (error instanceof Error && error.name === 'WorkingCalendarUnavailableError') {
        throw new IssuanceError('CALENDAR_UNAVAILABLE', error.message, input);
      }
      throw error;
    }
  }

  async getPeriods() {
    const context = this.requestContext.get();
    return issuancePeriodsResponseSchema.parse(await this.repository.getPeriods({
      tenantId: context.tenantId,
      actorEntityId: context.actor.entityId,
      roleCode: context.roleCode,
    }));
  }
}
