import { DynamicModule, Module } from '@nestjs/common';

import { RequestContextProvider } from '../http/request-context';
import { TemplatePublishApplicationService } from './application.service';
import { TemplatePublishController, TemplateVersionController } from './template-publish.controller';
import {
  TEMPLATE_BINDING_REPOSITORY_FACTORY,
  TEMPLATE_WORKBOOK_FILE_STORE,
  type TemplatePublishModuleOptions,
} from './template-publish.tokens';

@Module({})
export class TemplatePublishModule {
  static forRoot(options: TemplatePublishModuleOptions): DynamicModule {
    return {
      module: TemplatePublishModule,
      controllers: [TemplatePublishController, TemplateVersionController],
      providers: [
        RequestContextProvider,
        TemplatePublishApplicationService,
        { provide: TEMPLATE_BINDING_REPOSITORY_FACTORY, useValue: options.repositoryFactory },
        { provide: TEMPLATE_WORKBOOK_FILE_STORE, useValue: options.fileStore },
      ],
    };
  }
}
