import { DynamicModule, Module } from '@nestjs/common';
import type { ICalcEngine } from '@tide/calc-engine';

import { JsonLogger } from '../json.logger';
import { RequestContextProvider } from '../http/request-context';
import type { SubmissionRepositoryFactory } from '../submission/types';
import type { WorkbookFileStore } from '../binding/types';
import { ExportApplicationService } from './application.service';
import { ExportController, ExportSubmissionController } from './export.controller';
import { XlsxExportGenerator } from './generator';
import { PdfExportGenerator } from './pdf.generator';
import { RenderDriftVerifier } from '../submission/render-drift.service';
import {
  EXPORT_FILE_STORE,
  EXPORT_GENERATORS,
  EXPORT_QUEUE_DATABASE_URL,
  EXPORT_QUEUE_DRAIN_CONFIGURATION,
  EXPORT_QUEUE_MAX_CONNECTIONS,
  EXPORT_RETENTION_DAYS,
  EXPORT_REPOSITORY_FACTORY,
  ExportQueueService,
  RENDER_DRIFT_VERIFIER,
  type ExportQueueDrainConfiguration,
} from './queue.service';
import { EXPORT_SUBMISSION_REPOSITORY_FACTORY } from './export.tokens';
import type { ExportFileStore, ExportGenerator, ExportRepositoryFactory } from './types';
export const EXPORT_WORKBOOK_FILE_STORE = Symbol('EXPORT_WORKBOOK_FILE_STORE');
export const EXPORT_CALC_ENGINE_FACTORY = Symbol('EXPORT_CALC_ENGINE_FACTORY');

export interface ExportModuleOptions {
  readonly repositoryFactory: ExportRepositoryFactory;
  readonly submissionRepositoryFactory: SubmissionRepositoryFactory;
  readonly workbookFileStore: WorkbookFileStore;
  readonly exportFileStore: ExportFileStore;
  readonly engineFactory: () => ICalcEngine;
  readonly databaseUrl: string;
  readonly retentionDays: number;
  readonly maxConnections: number;
  readonly drainConfiguration: ExportQueueDrainConfiguration;
  readonly logger: JsonLogger;
}

@Module({})
export class ExportModule {
  static forRoot(options: ExportModuleOptions): DynamicModule {
    return {
      module: ExportModule,
      controllers: [ExportSubmissionController, ExportController],
      providers: [
        ExportApplicationService,
        ExportQueueService,
        { provide: EXPORT_REPOSITORY_FACTORY, useValue: options.repositoryFactory },
        { provide: EXPORT_SUBMISSION_REPOSITORY_FACTORY, useValue: options.submissionRepositoryFactory },
        { provide: EXPORT_WORKBOOK_FILE_STORE, useValue: options.workbookFileStore },
        { provide: EXPORT_CALC_ENGINE_FACTORY, useValue: options.engineFactory },
        { provide: EXPORT_QUEUE_DATABASE_URL, useValue: options.databaseUrl },
        { provide: EXPORT_QUEUE_DRAIN_CONFIGURATION, useValue: options.drainConfiguration },
        { provide: EXPORT_QUEUE_MAX_CONNECTIONS, useValue: options.maxConnections },
        { provide: EXPORT_RETENTION_DAYS, useValue: options.retentionDays },
        { provide: EXPORT_FILE_STORE, useValue: options.exportFileStore },
        { provide: JsonLogger, useValue: options.logger },
        {
          // D7-GAP — the nightly render-drift verification runs on the export
          // client's boss; see RENDER_DRIFT_QUEUE_NAME for why it does not open
          // its own. Everything it needs is already provided to this module.
          provide: RENDER_DRIFT_VERIFIER,
          useFactory: (
            repositoryFactory: SubmissionRepositoryFactory,
            workbookFileStore: WorkbookFileStore,
            engineFactory: () => ICalcEngine,
            logger: JsonLogger,
          ): RenderDriftVerifier => new RenderDriftVerifier(
            repositoryFactory,
            workbookFileStore,
            engineFactory,
            logger,
          ),
          inject: [
            EXPORT_SUBMISSION_REPOSITORY_FACTORY,
            EXPORT_WORKBOOK_FILE_STORE,
            EXPORT_CALC_ENGINE_FACTORY,
            JsonLogger,
          ],
        },
        {
          provide: EXPORT_GENERATORS,
          useFactory: (
            repositoryFactory: SubmissionRepositoryFactory,
            workbookFileStore: WorkbookFileStore,
            engineFactory: () => ICalcEngine,
          ): ReadonlyMap<'XLSX' | 'PDF', ExportGenerator> => new Map<'XLSX' | 'PDF', ExportGenerator>([
            ['XLSX', new XlsxExportGenerator(repositoryFactory, workbookFileStore, engineFactory)],
            ['PDF', new PdfExportGenerator(repositoryFactory, workbookFileStore, engineFactory)],
          ]),
          inject: [EXPORT_SUBMISSION_REPOSITORY_FACTORY, EXPORT_WORKBOOK_FILE_STORE, EXPORT_CALC_ENGINE_FACTORY],
        },
        // This provider owns the request scope used by both export controllers
        // and the existing submission controllers. It is intentionally not
        // read by the pg-boss worker, which receives tenant_id in its job.
        RequestContextProvider,
      ],
      exports: [ExportQueueService],
    };
  }
}
