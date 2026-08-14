import { Module, type DynamicModule } from '@nestjs/common';
import type { TideDatabase } from '@tide/db';

import { PostgresLiquidityReportRepository } from '../data/liquidity-report.repository';
import { RequestContextProvider } from '../http/request-context';
import { LiquidityReportController } from './liquidity-report.controller';
import { LiquidityReportService } from './liquidity-report.service';
import { LIQUIDITY_REPORT_REPOSITORY } from './liquidity-report.tokens';

@Module({})
export class LiquidityReportModule {
  static forRoot(options: { readonly database: TideDatabase }): DynamicModule {
    return {
      module: LiquidityReportModule,
      controllers: [LiquidityReportController],
      providers: [
        RequestContextProvider,
        LiquidityReportService,
        {
          provide: LIQUIDITY_REPORT_REPOSITORY,
          useValue: new PostgresLiquidityReportRepository(options.database),
        },
      ],
    };
  }
}
