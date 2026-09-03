import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { afterAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module';
import { assertDevelopmentContextAllowed } from '../src/http/development-context.middleware';

/**
 * The assembly, not the pieces.
 *
 * Round 11 shipped 27 passing tests and an application that answered exactly
 * `/healthz`: every test built its subject by hand, so nothing ever ran Nest's
 * injector over the module, and nothing noticed the routes were never mounted.
 * A suite that verifies the parts and never the assembly is how a product
 * passes CI and does not start.
 *
 * This boots the real module graph and asks the router what it mapped.
 */
const environment = {
  NODE_ENV: 'test',
  PORT: 0,
  DATABASE_URL: 'postgres://tide:tide_dev_password@127.0.0.1:5432/tide_boot_check',
  KEYCLOAK_ISSUER_URL: 'http://localhost:8080/realms/tide',
  KEYCLOAK_AUDIENCE: 'tide-api',
  WORKBOOK_DIRECTORY: './var/workbooks',
  WORKBOOK_STORAGE_DRIVER: 'filesystem',
  EXPORT_RETENTION_DAYS: 30,
  EXPORT_DIRECTORY: './var/exports',
  EXPORT_STORAGE_DRIVER: 'filesystem',
  SUBMIT_MAX_CONCURRENT_RECALCULATIONS: 2,
  DATABASE_MAX_CONNECTIONS: 10,
  SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS: 2,
  SUBMIT_QUEUE_NOTIFY: false,
  SUBMIT_QUEUE_BATCH_SIZE: 1,
  EXPORT_QUEUE_POLLING_INTERVAL_SECONDS: 2,
  EXPORT_QUEUE_NOTIFY: false,
  EXPORT_QUEUE_BATCH_SIZE: 1,
  SUBMIT_QUEUE_MAX_CONNECTIONS: 10,
  EXPORT_QUEUE_MAX_CONNECTIONS: 10,
  SUBMIT_TIMEOUT_MS: 3_000,
} as const;

let app: INestApplication | undefined;

afterAll(async () => {
  await app?.close();
});

describe('the application boots with its routes mounted', () => {
  it('maps every route in the submission contract', async () => {
    app = await NestFactory.create(AppModule.forEnvironment(environment), { logger: false });
    await app.init();

    const router = app.getHttpAdapter().getInstance()._router
      ?? app.getHttpAdapter().getInstance().router;
    const routes = (router?.stack ?? [])
      .filter((layer: { route?: unknown }) => layer.route)
      .map((layer: { route: { path: string; methods: Record<string, boolean> } }) => (
        `${Object.keys(layer.route.methods)[0]?.toUpperCase()} ${layer.route.path}`
      ));

    expect(routes).toEqual(expect.arrayContaining([
      'GET /healthz',
      'GET /readyz',
      'GET /catalogue',
      'GET /administration',
      'GET /me',
      'GET /templates',
      'POST /templates',
      'GET /template-versions/:tvId',
      'PUT /template-versions/:tvId/document',
      'GET /submissions',
      'POST /issuances',
      'GET /issuances/periods',
      'GET /issuances/progress',
      'GET /submissions/:submissionId',
      'GET /submissions/:submissionId/events',
      'GET /submissions/:submissionId/cell-history',
      'POST /submissions/:submissionId/consolidation/refresh',
      'PATCH /submissions/:submissionId/cells',
      'POST /submissions/:submissionId/submit',
      'POST /submissions/:submissionId/approve',
      'POST /submissions/:submissionId/revise',
      'POST /submissions/:submissionId/transition',
      'POST /submissions/:submissionId/export',
      'GET /exports/:exportId',
      'GET /exports/:exportId/file',
      'POST /template-versions/:tvId/publish',
      'POST /templates/:templateId/versions',
    ]));
  }, 30_000);

  it('refuses to boot the development context in production', () => {
    // The safety property: a misconfigured deployment fails to start rather
    // than serving every tenant's data to an unauthenticated caller.
    expect(() => assertDevelopmentContextAllowed({ ...environment, NODE_ENV: 'production' }))
      .toThrow(/cannot run in production/i);
  });
});
