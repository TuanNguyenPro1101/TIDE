import { Module, type DynamicModule } from '@nestjs/common';
import type { TideDatabase } from '@tide/db';

import { PostgresObjectiveReportRepository } from '../data/objective-report.repository';
import { RequestContextProvider } from '../http/request-context';
import { ObjectiveReportController } from './objective-report.controller';
import { ObjectiveReportService } from './objective-report.service';
import { OBJECTIVE_REPORT_REPOSITORY } from './objective-report.tokens';

@Module({})
export class ObjectiveReportModule {
  static forRoot(options: { readonly database: TideDatabase }): DynamicModule {
    return {
      module: ObjectiveReportModule,
      controllers: [ObjectiveReportController],
      providers: [
        RequestContextProvider,
        ObjectiveReportService,
        {
          provide: OBJECTIVE_REPORT_REPOSITORY,
          useValue: new PostgresObjectiveReportRepository(options.database),
        },
      ],
    };
  }
}
