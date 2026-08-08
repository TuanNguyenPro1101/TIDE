import { Module, type DynamicModule } from '@nestjs/common';
import type { TideDatabase } from '@tide/db';

import { PostgresCatalogueRepository } from '../data/catalogue.repository';
import { RequestContextProvider } from '../http/request-context';
import { CatalogueController } from './catalogue.controller';
import { CatalogueService } from './catalogue.service';
import { CATALOGUE_REPOSITORY } from './catalogue.tokens';

export interface CatalogueModuleOptions {
  readonly database: TideDatabase;
}

@Module({})
export class CatalogueModule {
  static forRoot(options: CatalogueModuleOptions): DynamicModule {
    return {
      module: CatalogueModule,
      controllers: [CatalogueController],
      providers: [
        RequestContextProvider,
        CatalogueService,
        {
          provide: CATALOGUE_REPOSITORY,
          useValue: new PostgresCatalogueRepository(options.database),
        },
      ],
    };
  }
}
