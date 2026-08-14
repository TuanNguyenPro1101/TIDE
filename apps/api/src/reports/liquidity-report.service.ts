import { Inject, Injectable } from '@nestjs/common';
import { liquidityReportResponseSchema, type LiquidityReportRequest } from '@tide/shared';

import { RequestContextProvider } from '../http/request-context';
import { SubmissionCommitError } from '../submission/commit.service';
import { LIQUIDITY_REPORT_REPOSITORY } from './liquidity-report.tokens';
import type { LiquidityReportRepository } from './liquidity-report.types';

@Injectable()
export class LiquidityReportService {
  constructor(
    @Inject(RequestContextProvider)
    private readonly requestContext: RequestContextProvider,
    @Inject(LIQUIDITY_REPORT_REPOSITORY)
    private readonly repository: LiquidityReportRepository,
  ) {}

  async getReport(input: LiquidityReportRequest) {
    const context = this.requestContext.get();
    if (context.roleCode !== 'PARENT_APPROVER'
      && input.entityId !== undefined
      && input.entityId !== context.actor.entityId) {
      throw new SubmissionCommitError(
        'UNAUTHORISED',
        'The actor entity cannot read another unit through the liquidity report.',
        { entityId: input.entityId },
      );
    }
    const entityId = context.roleCode === 'PARENT_APPROVER'
      ? input.entityId
      : context.actor.entityId;
    return liquidityReportResponseSchema.parse(await this.repository.getReport({
      ...input,
      tenantId: context.tenantId,
      ...(entityId === undefined ? {} : { entityId }),
    }));
  }
}
