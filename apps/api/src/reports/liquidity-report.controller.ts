import { Controller, Get, Inject, Query } from '@nestjs/common';
import { liquidityReportRequestSchema, liquidityReportResponseSchema } from '@tide/shared';

import { mapApiError, validationHttpError } from '../http/api-errors';
import { LiquidityReportService } from './liquidity-report.service';

function parseQuery(input: unknown) {
  const parsed = liquidityReportRequestSchema.safeParse(input);
  if (!parsed.success) throw validationHttpError(parsed.error);
  return parsed.data;
}

@Controller('reports')
export class LiquidityReportController {
  constructor(
    @Inject(LiquidityReportService)
    private readonly service: LiquidityReportService,
  ) {}

  @Get('liquidity')
  async getLiquidity(@Query() query: Record<string, unknown>) {
    try {
      return liquidityReportResponseSchema.parse(await this.service.getReport(parseQuery(query)));
    } catch (error) {
      throw mapApiError(error);
    }
  }
}
