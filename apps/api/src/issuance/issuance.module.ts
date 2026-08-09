import { Module, type DynamicModule } from '@nestjs/common';
import type { TideDatabase } from '@tide/db';

import { PostgresIssuanceRepository } from '../data/issuance.repository';
import { RequestContextProvider } from '../http/request-context';
import { IssuanceApplicationService } from './application.service';
import { IssuanceController } from './issuance.controller';
import { ISSUANCE_REPOSITORY } from './issuance.tokens';

@Module({})
export class IssuanceModule {
  static forRoot(options: { readonly database: TideDatabase }): DynamicModule {
    const issuanceRepository = new PostgresIssuanceRepository(options.database);
    return {
      module: IssuanceModule,
      controllers: [IssuanceController],
      providers: [
        RequestContextProvider,
        IssuanceApplicationService,
        {
          provide: ISSUANCE_REPOSITORY,
          useValue: issuanceRepository,
        },
      ],
    };
  }
}
