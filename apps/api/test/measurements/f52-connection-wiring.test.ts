import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { TideDatabase } from '@tide/db';

import { apiEnvironmentSchema } from '@tide/shared';
import { AppModule } from '../../src/app.module';
import { READINESS_REPOSITORY } from '../../src/data/readiness.repository';
import { SubmissionSubmitQueueService } from '../../src/submission/submit-queue.service';
import { ExportQueueService } from '../../src/export/queue.service';
import { createTestDatabase, type TestDatabase } from '../support/test-database';

/**
 * F52 A2 — the middle link nothing else covers.
 *
 * F51's surface guard proves schema key -> rendered ConfigMap/Compose ->
 * container `envFrom`. A queue-service test with a mocked pg-boss proves
 * injected value -> `new PgBoss`. Neither proves `AppModule.forEnvironment`
 * carries the parsed environment value to the module providers, so `AppModule`
 * could hardcode `10` and both stay green.
 *
 * This boots the real module graph from a schema-parsed environment carrying a
 * distinctive, non-default sentinel per client (17 for submit, 19 for export),
 * starts both queue services exactly as `main.ts` does, and asserts the `max`
 * and the distinct `application_name` reach each `new PgBoss({...})` call.
 */

// Every `new PgBoss({...})` in the process, in call order.
const bossConstructions: Array<Record<string, unknown>> = [];

const fakeClient = {
  on: vi.fn(),
  start: vi.fn(async () => fakeClient),
  stop: vi.fn(async () => undefined),
  createQueue: vi.fn(async () => undefined),
  updateQueue: vi.fn(async () => undefined),
  work: vi.fn(async () => 'f52-worker'),
  findJobs: vi.fn(async () => []),
  getJobById: vi.fn(async () => null),
  send: vi.fn(async () => 'f52-job'),
  schedule: vi.fn(async () => undefined),
};

vi.mock('pg-boss', () => ({
  default: vi.fn((options: Record<string, unknown>) => {
    bossConstructions.push(options);
    return fakeClient;
  }),
}));

const SUBMIT_SENTINEL = 17;
const EXPORT_SENTINEL = 19;

function environment(testDatabaseUrl: string): Record<string, unknown> {
  return apiEnvironmentSchema.parse({
    NODE_ENV: 'test',
    PORT: 3000,
    DATABASE_URL: testDatabaseUrl,
    KEYCLOAK_ISSUER_URL: 'http://localhost:8080/realms/tide',
    KEYCLOAK_AUDIENCE: 'tide-api',
    WORKBOOK_DIRECTORY: './var/workbooks',
    WORKBOOK_STORAGE_DRIVER: 'filesystem',
    EXPORT_RETENTION_DAYS: 30,
    EXPORT_DIRECTORY: './var/exports',
    EXPORT_STORAGE_DRIVER: 'filesystem',
    SUBMIT_MAX_CONCURRENT_RECALCULATIONS: 2,
    DATABASE_MAX_CONNECTIONS: 10,
    SUBMIT_QUEUE_MAX_CONNECTIONS: String(SUBMIT_SENTINEL),
    EXPORT_QUEUE_MAX_CONNECTIONS: String(EXPORT_SENTINEL),
    SUBMIT_TIMEOUT_MS: 15_000,
  });
}

function constructionFor(applicationName: string): Record<string, unknown> {
  const matches = bossConstructions.filter((options) => options.application_name === applicationName);
  expect(matches, `exactly one new PgBoss({ application_name: '${applicationName}' })`).toHaveLength(1);
  return matches[0]!;
}

describe('F52 A2 connection wiring — schema sentinel reaches both pg-boss pools', () => {
  let database: TestDatabase | undefined;
  let app: INestApplication | undefined;

  beforeAll(async () => {
    database = await createTestDatabase();
    app = await NestFactory.create(
      AppModule.forEnvironment(environment(database.connectionString) as never),
      { logger: false },
    );
    await app.init();
    // Exactly what apps/api/src/main.ts does after boot.
    await app.get(ExportQueueService).start();
    await app.get(SubmissionSubmitQueueService).start();
  }, 60_000);

  afterAll(async () => {
    await app?.get(SubmissionSubmitQueueService).onApplicationShutdown();
    await app?.get(ExportQueueService).onApplicationShutdown();
    await app?.close();
    // AppModule.forEnvironment owns a pg pool that nothing disposes on shutdown
    // (in production the process just exits). Close it before the test drops
    // its database, or the force-drop terminates idle backends and pg re-emits
    // an unhandled 'error' on the pool.
    const internalDatabase = (app?.get(READINESS_REPOSITORY) as { database: TideDatabase } | undefined)?.database;
    await internalDatabase?.destroy();
    await database?.cleanup();
  });

  it('threads SUBMIT_QUEUE_MAX_CONNECTIONS through AppModule to the submit pg-boss pool', () => {
    const submit = constructionFor('pgboss-submit');
    expect(submit.max).toBe(SUBMIT_SENTINEL);
  });

  it('threads EXPORT_QUEUE_MAX_CONNECTIONS through AppModule to the export pg-boss pool', () => {
    const exportPool = constructionFor('pgboss-export');
    expect(exportPool.max).toBe(EXPORT_SENTINEL);
  });

  it('gives the two pools distinct application names, neither the pg-boss default', () => {
    const names = bossConstructions.map((options) => options.application_name);
    expect(names).toContain('pgboss-submit');
    expect(names).toContain('pgboss-export');
    expect(new Set(names).size).toBe(names.length);
    expect(names).not.toContain('pgboss');
  });

  it('does not cross the two sentinels — a swapped wiring would fail here', () => {
    expect(constructionFor('pgboss-submit').max).not.toBe(EXPORT_SENTINEL);
    expect(constructionFor('pgboss-export').max).not.toBe(SUBMIT_SENTINEL);
  });
});
