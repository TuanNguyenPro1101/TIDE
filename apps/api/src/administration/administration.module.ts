import { Module, type DynamicModule } from '@nestjs/common';
import type { TideDatabase } from '@tide/db';

import { PostgresAdministrationRepository } from '../data/administration.repository';
import { PostgresIssuanceRepository } from '../data/issuance.repository';
import { RequestContextProvider } from '../http/request-context';
import { AdministrationController } from './administration.controller';
import { AdministrationService } from './administration.service';
import {
  ADMINISTRATION_ISSUED_PERIODS_REPOSITORY,
  ADMINISTRATION_REPOSITORY,
} from './administration.tokens';

@Module({})
export class AdministrationModule {
  static forRoot(options: { readonly database: TideDatabase }): DynamicModule {
    return {
      module: AdministrationModule,
      controllers: [AdministrationController],
      providers: [
        RequestContextProvider,
        AdministrationService,
        {
          provide: ADMINISTRATION_REPOSITORY,
          useValue: new PostgresAdministrationRepository(options.database),
        },
        {
          provide: ADMINISTRATION_ISSUED_PERIODS_REPOSITORY,
          useValue: new PostgresIssuanceRepository(options.database),
        },
      ],
    };
  }
}
