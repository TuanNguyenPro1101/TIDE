import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadEnvironment } from './config';
import { requestContextAdapterName } from './http/keycloak-context.middleware';
import { JsonLogger } from './json.logger';
import { ExportQueueService } from './export/queue.service';
import { SubmissionSubmitQueueService } from './submission/submit-queue.service';

async function bootstrap(): Promise<void> {
  const environment = loadEnvironment();
  const logger = new JsonLogger();
  logger.log({ event: 'request_context_adapter', adapter: requestContextAdapterName(environment.NODE_ENV) }, 'Bootstrap');
  const app = await NestFactory.create(AppModule.forEnvironment(environment), {
    logger,
  });

  app.enableShutdownHooks(['SIGINT', 'SIGTERM']);
  await app.listen(environment.PORT, '0.0.0.0');
  // Health is available before this optional queue connection is ready. A
  // queue outage therefore does not turn a live API into a dead container.
  void app.get(ExportQueueService).start();
  void app.get(SubmissionSubmitQueueService).start();
}

void bootstrap().catch((error: unknown) => {
  const logger = new JsonLogger();
  logger.fatal(error instanceof Error ? error.message : error, 'Bootstrap');
  process.exitCode = 1;
});
