import { Inject, Module, type DynamicModule, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { createCalcEngine } from '@tide/calc-engine';
import { createDatabase } from '@tide/db';
import type { ApiEnvironment } from '@tide/shared';

import { AppController } from './app.controller';
import { AdministrationModule } from './administration/administration.module';
import { createWorkbookFileStore } from './binding/file-store';
import { PostgresAppUserRepository } from './data/app-user.repository';
import { PostgresBindingRepository } from './data/binding.repository';
import { PostgresExportRepositoryFactory } from './data/export.repository';
import { PostgresReadinessRepository, READINESS_REPOSITORY } from './data/readiness.repository';
import { PostgresSubmissionRepositoryFactory } from './data/submission.repository';
import { CatalogueModule } from './catalogue/catalogue.module';
import { ExportModule } from './export/export.module';
import { FilesystemExportFileStore, MinioExportFileStore } from './export/file-store';
import {
  developmentContextMiddleware,
} from './http/development-context.middleware';
import {
  KeycloakContextAdapter,
  KeycloakJwtVerifier,
  keycloakContextMiddleware,
  type KeycloakContextMiddleware,
} from './http/keycloak-context.middleware';
import type { RequestContext } from './http/request-context';
import { JsonLogger } from './json.logger';
import { IssuanceModule } from './issuance/issuance.module';
import { LiquidityReportModule } from './reports/liquidity-report.module';
import { ObjectiveReportModule } from './reports/objective-report.module';
import { MeModule } from './me/me.module';
import { ReadinessController } from './readiness.controller';
import { SubmissionModule } from './submission/submission.module';
import { SubmissionSubmitQueueService } from './submission/submit-queue.service';
import { TemplatePublishModule } from './template-publish/template-publish.module';

export const REQUEST_CONTEXT_MIDDLEWARE = Symbol('REQUEST_CONTEXT_MIDDLEWARE');

/**
 * The demo tenant and actor the development middleware falls back to. Real
 * identity replaces this wholesale; nothing downstream reads it.
 */
const DEVELOPMENT_CONTEXT: RequestContext = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  actor: {
    userId: 'dev-user',
    entityId: '00000000-0000-4000-8000-000000000102',
  },
  roleCode: 'DEVELOPMENT',
};

@Module({ controllers: [AppController] })
export class AppModule implements NestModule {
  constructor(
    @Inject(REQUEST_CONTEXT_MIDDLEWARE)
    private readonly requestContextMiddleware: KeycloakContextMiddleware,
  ) {}

  /**
   * Round 11 built the five routes and left them unmounted, so the product
   * still answered only `/healthz`. They are mounted here behind one
   * environment-selected request-context adapter: the development header
   * adapter or the production Keycloak JWKS adapter.
   */
  static forEnvironment(environment: ApiEnvironment): DynamicModule {
    const database = createDatabase({
      connectionString: environment.DATABASE_URL,
      maxConnections: environment.DATABASE_MAX_CONNECTIONS,
    });
    const submissionRepositoryFactory = new PostgresSubmissionRepositoryFactory(database);
    const bindingRepositoryFactory = {
      forTenant: (tenantId: string) => PostgresBindingRepository.fromDatabase(database, tenantId),
    };
    const workbookFileStore = createWorkbookFileStore(environment);
    const exportFileStore = environment.EXPORT_STORAGE_DRIVER === 'minio'
      ? new MinioExportFileStore({
        endpoint: environment.EXPORT_S3_ENDPOINT ?? (() => {
          throw new Error('EXPORT_S3_ENDPOINT is required when EXPORT_STORAGE_DRIVER=minio.');
        })(),
        bucket: environment.EXPORT_S3_BUCKET ?? (() => {
          throw new Error('EXPORT_S3_BUCKET is required when EXPORT_STORAGE_DRIVER=minio.');
        })(),
        region: environment.EXPORT_S3_REGION,
        accessKey: environment.EXPORT_S3_ACCESS_KEY_ID ?? (() => {
          throw new Error('EXPORT_S3_ACCESS_KEY_ID is required when EXPORT_STORAGE_DRIVER=minio.');
        })(),
        secretKey: environment.EXPORT_S3_SECRET_ACCESS_KEY ?? (() => {
          throw new Error('EXPORT_S3_SECRET_ACCESS_KEY is required when EXPORT_STORAGE_DRIVER=minio.');
        })(),
      })
      : new FilesystemExportFileStore(environment.EXPORT_DIRECTORY ?? (() => {
        throw new Error('EXPORT_DIRECTORY is required when EXPORT_STORAGE_DRIVER=filesystem.');
      })());
    const requestContextMiddleware = environment.NODE_ENV === 'production'
      ? keycloakContextMiddleware(new KeycloakContextAdapter(
        new KeycloakJwtVerifier({
          issuer: environment.KEYCLOAK_ISSUER_URL,
          audience: environment.KEYCLOAK_AUDIENCE,
        }),
        new PostgresAppUserRepository(database),
      ))
      : developmentContextMiddleware(DEVELOPMENT_CONTEXT);

    return {
      module: AppModule,
      controllers: [AppController, ReadinessController],
      providers: [
        { provide: REQUEST_CONTEXT_MIDDLEWARE, useValue: requestContextMiddleware },
        { provide: READINESS_REPOSITORY, useValue: new PostgresReadinessRepository(database) },
      ],
      imports: [
        AdministrationModule.forRoot({ database }),
        CatalogueModule.forRoot({ database }),
        SubmissionModule.forRoot({
          repositoryFactory: submissionRepositoryFactory,
          fileStore: workbookFileStore,
          // One engine per use, disposed by the service (D16). Never a singleton.
          engineFactory: createCalcEngine,
          databaseUrl: environment.DATABASE_URL,
          submitMaxConcurrentRecalculations: environment.SUBMIT_MAX_CONCURRENT_RECALCULATIONS,
          submitTimeoutMs: environment.SUBMIT_TIMEOUT_MS,
          submitQueueDrainConfiguration: {
            pollingIntervalSeconds: environment.SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS,
            notify: environment.SUBMIT_QUEUE_NOTIFY,
            batchSize: environment.SUBMIT_QUEUE_BATCH_SIZE,
          },
          submitQueueMaxConnections: environment.SUBMIT_QUEUE_MAX_CONNECTIONS,
          logger: new JsonLogger(),
        }),
        IssuanceModule.forRoot({ database }),
        LiquidityReportModule.forRoot({ database }),
        ObjectiveReportModule.forRoot({ database }),
        MeModule.forRoot({ database }),
        ExportModule.forRoot({
          repositoryFactory: new PostgresExportRepositoryFactory(database),
          submissionRepositoryFactory,
          workbookFileStore,
          exportFileStore,
          engineFactory: createCalcEngine,
          databaseUrl: environment.DATABASE_URL,
          retentionDays: environment.EXPORT_RETENTION_DAYS,
          maxConnections: environment.EXPORT_QUEUE_MAX_CONNECTIONS,
          drainConfiguration: {
            pollingIntervalSeconds: environment.EXPORT_QUEUE_POLLING_INTERVAL_SECONDS,
            notify: environment.EXPORT_QUEUE_NOTIFY,
            batchSize: environment.EXPORT_QUEUE_BATCH_SIZE,
          },
          logger: new JsonLogger(),
        }),
        TemplatePublishModule.forRoot({
          database,
          repositoryFactory: bindingRepositoryFactory,
          fileStore: workbookFileStore,
        }),
      ],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(this.requestContextMiddleware).forRoutes('*');
  }
}
