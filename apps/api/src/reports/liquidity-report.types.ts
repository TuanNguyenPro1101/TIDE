import type { LiquidityReportResponse } from '@tide/shared';

export interface LiquidityReportQuery {
  readonly tenantId: string;
  readonly periodId: string;
  readonly scenarioId: string;
  readonly entityId?: string;
}

export interface LiquidityReportRepository {
  getReport(input: LiquidityReportQuery): Promise<LiquidityReportResponse>;
}
