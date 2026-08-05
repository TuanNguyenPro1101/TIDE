import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadEnvironment } from './config';
import { JsonLogger } from './json.logger';

async function bootstrap(): Promise<void> {
  const environment = loadEnvironment();
  const app = await NestFactory.create(AppModule.forEnvironment(environment), {
    logger: new JsonLogger(),
  });

  app.enableShutdownHooks(['SIGINT', 'SIGTERM']);
  await app.listen(environment.PORT, '0.0.0.0');
}

void bootstrap().catch((error: unknown) => {
  const logger = new JsonLogger();
  logger.fatal(error instanceof Error ? error.message : error, 'Bootstrap');
  process.exitCode = 1;
});
