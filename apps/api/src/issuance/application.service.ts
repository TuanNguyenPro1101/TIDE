import { Inject, Injectable } from '@nestjs/common';
import { issueSubmissionsResponseSchema, type IssueSubmissionsRequest } from '@tide/shared';

import { RequestContextProvider } from '../http/request-context';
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

  async issue(input: IssueSubmissionsRequest) {
    const context = this.requestContext.get();
    try {
      return issueSubmissionsResponseSchema.parse(await this.repository.issue({
        ...input,
        tenantId: context.tenantId,
        actor: context.actor.userId,
      }));
    } catch (error) {
      if (error instanceof IssuanceError) throw error;
      throw error;
    }
  }
}
