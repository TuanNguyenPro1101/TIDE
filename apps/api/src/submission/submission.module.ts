import { DynamicModule, Module } from '@nestjs/common';
import type { ICalcEngine } from '@tide/calc-engine';

import type { WorkbookFileStore } from '../binding/types';
import { JsonLogger } from '../json.logger';
import { RequestContextProvider } from '../http/request-context';
import { SubmissionApplicationService } from './application.service';
import {
  CALC_ENGINE_FACTORY,
  SUBMISSION_SUBMIT_COORDINATOR,
  SUBMISSION_SUBMIT_PROCESSOR,
  SUBMISSION_SUBMIT_QUEUE,
  SUBMIT_MAX_CONCURRENT_RECALCULATIONS,
  SUBMIT_QUEUE_DATABASE_URL,
  SUBMIT_QUEUE_DRAIN_CONFIGURATION,
  SUBMIT_QUEUE_LOGGER,
  SUBMIT_QUEUE_MAX_CONNECTIONS,
  SUBMIT_RECALCULATION_LIMITER,
  SUBMIT_TIMEOUT_MS,
  SUBMISSION_REPOSITORY_FACTORY,
  WORKBOOK_FILE_STORE,
} from './tokens';
import type { SubmitQueueDrainConfiguration } from './tokens';
import { SubmissionSubmitCoordinatorService } from './submit-coordinator.service';
import { SubmissionSubmitProcessorService, SubmitRecalculationLimiter } from './submit-processing.service';
import { SubmissionSubmitQueueService } from './submit-queue.service';
import { SubmissionController } from './submission.controller';
import type { SubmissionRepositoryFactory } from './types';

export interface SubmissionModuleOptions {
  readonly repositoryFactory: SubmissionRepositoryFactory;
  readonly fileStore: WorkbookFileStore;
  readonly engineFactory: () => ICalcEngine;
  readonly databaseUrl: string;
  readonly submitMaxConcurrentRecalculations: number;
  readonly submitTimeoutMs: number;
  readonly submitQueueDrainConfiguration: SubmitQueueDrainConfiguration;
  readonly submitQueueMaxConnections: number;
  readonly logger: JsonLogger;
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
        SubmissionSubmitProcessorService,
        SubmissionSubmitQueueService,
        SubmitRecalculationLimiter,
        SubmissionSubmitCoordinatorService,
        { provide: SUBMIT_RECALCULATION_LIMITER, useExisting: SubmitRecalculationLimiter },
        { provide: SUBMISSION_REPOSITORY_FACTORY, useValue: options.repositoryFactory },
        { provide: WORKBOOK_FILE_STORE, useValue: options.fileStore },
        { provide: CALC_ENGINE_FACTORY, useValue: options.engineFactory },
        { provide: SUBMISSION_SUBMIT_PROCESSOR, useExisting: SubmissionSubmitProcessorService },
        { provide: SUBMISSION_SUBMIT_QUEUE, useExisting: SubmissionSubmitQueueService },
        { provide: SUBMISSION_SUBMIT_COORDINATOR, useExisting: SubmissionSubmitCoordinatorService },
        {
          provide: SUBMIT_MAX_CONCURRENT_RECALCULATIONS,
          useValue: options.submitMaxConcurrentRecalculations,
        },
        { provide: SUBMIT_TIMEOUT_MS, useValue: options.submitTimeoutMs },
        { provide: SUBMIT_QUEUE_DRAIN_CONFIGURATION, useValue: options.submitQueueDrainConfiguration },
        { provide: SUBMIT_QUEUE_MAX_CONNECTIONS, useValue: options.submitQueueMaxConnections },
        { provide: SUBMIT_QUEUE_DATABASE_URL, useValue: options.databaseUrl },
        { provide: SUBMIT_QUEUE_LOGGER, useValue: options.logger },
      ],
      exports: [SubmissionApplicationService, SubmissionSubmitQueueService],
    };
  }
}
