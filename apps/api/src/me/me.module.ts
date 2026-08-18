import { Module, type DynamicModule } from '@nestjs/common';
import type { TideDatabase } from '@tide/db';

import { PostgresMeRepository } from '../data/me.repository';
import { RequestContextProvider } from '../http/request-context';
import { MeController } from './me.controller';
import { MeService } from './me.service';
import { ME_REPOSITORY } from './me.tokens';

@Module({})
export class MeModule {
  static forRoot(options: { readonly database: TideDatabase }): DynamicModule {
    return {
      module: MeModule,
      controllers: [MeController],
      providers: [
        RequestContextProvider,
        MeService,
        {
          provide: ME_REPOSITORY,
          useValue: new PostgresMeRepository(options.database),
        },
      ],
    };
  }
}
