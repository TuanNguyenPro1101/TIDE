import { Inject, Injectable } from '@nestjs/common';
import {
  objectiveReportResponseSchema,
  type ObjectiveReportRequest,
} from '@tide/shared';

import { SubmissionCommitError } from '../submission/commit.service';
import { RequestContextProvider } from '../http/request-context';
import { OBJECTIVE_REPORT_REPOSITORY } from './objective-report.tokens';
import type { ObjectiveReportRepository } from './objective-report.types';

@Injectable()
export class ObjectiveReportService {
  constructor(
    @Inject(RequestContextProvider)
    private readonly requestContext: RequestContextProvider,
    @Inject(OBJECTIVE_REPORT_REPOSITORY)
    private readonly repository: ObjectiveReportRepository,
  ) {}

  async getReport(input: ObjectiveReportRequest) {
    const context = this.requestContext.get();
    if (context.roleCode !== 'PARENT_APPROVER'
      && input.entityId !== undefined
      && input.entityId !== context.actor.entityId) {
      throw new SubmissionCommitError(
        'UNAUTHORISED',
        'The actor entity cannot read another unit through the objective report.',
        { entityId: input.entityId },
      );
    }
    const entityId = context.roleCode === 'PARENT_APPROVER'
      ? input.entityId
      : context.actor.entityId;
    return objectiveReportResponseSchema.parse(await this.repository.getReport({
      ...input,
      tenantId: context.tenantId,
      ...(entityId === undefined ? {} : { entityId }),
    }));
  }
}
