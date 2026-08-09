import { DynamicModule, Module } from '@nestjs/common';

import { PostgresTemplateAuthoringRepository } from '../data/template-authoring.repository';
import { RequestContextProvider } from '../http/request-context';
import { TemplatePublishApplicationService } from './application.service';
import { TemplateAuthoringApplicationService } from './authoring.service';
import {
  TemplateAuthoringController,
  TemplateDocumentController,
  TemplatePublishController,
  TemplateVersionController,
} from './template-publish.controller';
import {
  TEMPLATE_BINDING_REPOSITORY_FACTORY,
  TEMPLATE_AUTHORING_REPOSITORY,
  TEMPLATE_WORKBOOK_FILE_STORE,
  type TemplatePublishModuleOptions,
} from './template-publish.tokens';

@Module({})
export class TemplatePublishModule {
  static forRoot(options: TemplatePublishModuleOptions): DynamicModule {
    return {
      module: TemplatePublishModule,
      controllers: [
        TemplateAuthoringController,
        TemplateDocumentController,
        TemplatePublishController,
        TemplateVersionController,
      ],
      providers: [
        RequestContextProvider,
        TemplatePublishApplicationService,
        TemplateAuthoringApplicationService,
        {
          provide: TEMPLATE_AUTHORING_REPOSITORY,
          useValue: new PostgresTemplateAuthoringRepository(options.database),
        },
        { provide: TEMPLATE_BINDING_REPOSITORY_FACTORY, useValue: options.repositoryFactory },
        { provide: TEMPLATE_WORKBOOK_FILE_STORE, useValue: options.fileStore },
      ],
    };
  }
}
