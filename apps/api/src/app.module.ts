import { Module, type DynamicModule, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { createCalcEngine } from '@tide/calc-engine';
import { createDatabase } from '@tide/db';
import type { ApiEnvironment } from '@tide/shared';

import { AppController } from './app.controller';
import { FilesystemWorkbookFileStore } from './binding/file-store';
import { PostgresSubmissionRepositoryFactory } from './data/submission.repository';
import {
  assertDevelopmentContextAllowed,
  developmentContextMiddleware,
} from './http/development-context.middleware';
import type { RequestContext } from './http/request-context';
import { SubmissionModule } from './submission/submission.module';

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
};

@Module({ controllers: [AppController] })
export class AppModule implements NestModule {
  private static developmentContext = false;

  /**
   * Round 11 built the five routes and left them unmounted, so the product
   * still answered only `/healthz`. They are mounted here, behind a request
   * context that **refuses to boot in production** — the alternative to
   * trusting a header is not serving nothing, it is serving something that
   * cannot reach production by accident.
   */
  static forEnvironment(environment: ApiEnvironment): DynamicModule {
    assertDevelopmentContextAllowed(environment);
    AppModule.developmentContext = true;

    const database = createDatabase({ connectionString: environment.DATABASE_URL });

    return {
      module: AppModule,
      controllers: [AppController],
      imports: [
        SubmissionModule.forRoot({
          repositoryFactory: new PostgresSubmissionRepositoryFactory(database),
          fileStore: new FilesystemWorkbookFileStore(environment.WORKBOOK_DIRECTORY),
          // One engine per use, disposed by the service (D16). Never a singleton.
          engineFactory: createCalcEngine,
        }),
      ],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    if (!AppModule.developmentContext) return;
    consumer.apply(developmentContextMiddleware(DEVELOPMENT_CONTEXT)).forRoutes('*');
  }
}
