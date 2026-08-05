import { DynamicModule, Module } from '@nestjs/common';
import type { ICalcEngine } from '@tide/calc-engine';

import type { WorkbookFileStore } from '../binding/types';
import { RequestContextProvider } from '../http/request-context';
import {
  CALC_ENGINE_FACTORY,
  SubmissionApplicationService,
  SUBMISSION_REPOSITORY_FACTORY,
  WORKBOOK_FILE_STORE,
} from './application.service';
import { SubmissionController } from './submission.controller';
import type { SubmissionRepositoryFactory } from './types';

export interface SubmissionModuleOptions {
  readonly repositoryFactory: SubmissionRepositoryFactory;
  readonly fileStore: WorkbookFileStore;
  readonly engineFactory: () => ICalcEngine;
}

/**
 * The HTTP contract is opt-in at composition time. The host must provide a
 * trusted request-context adapter and tenant repository factory; no spoofable
 * header or unauthenticated default is installed here.
 */
@Module({})
export class SubmissionModule {
  static forRoot(options: SubmissionModuleOptions): DynamicModule {
    return {
      module: SubmissionModule,
      controllers: [SubmissionController],
      providers: [
        RequestContextProvider,
        SubmissionApplicationService,
        { provide: SUBMISSION_REPOSITORY_FACTORY, useValue: options.repositoryFactory },
        { provide: WORKBOOK_FILE_STORE, useValue: options.fileStore },
        { provide: CALC_ENGINE_FACTORY, useValue: options.engineFactory },
      ],
      exports: [SubmissionApplicationService],
    };
  }
}
