import { describe, expect, it, vi } from 'vitest';

import { apiEnvironmentSchema } from '@tide/shared';
import * as tideDatabase from '@tide/db';
import { AppModule } from '../../src/app.module';
import { createF37RuntimeDatabase } from './f37-support';

describe('F49 database connection wiring', () => {
  it('retains a distinctive DATABASE_MAX_CONNECTIONS value in ApiEnvironment', () => {
    const environment = apiEnvironmentSchema.parse({
      NODE_ENV: 'test',
      PORT: 3000,
      DATABASE_URL: 'postgres://tide:tide_dev_password@127.0.0.1:15432/tide',
      KEYCLOAK_ISSUER_URL: 'http://localhost:8081/realms/tide',
      KEYCLOAK_AUDIENCE: 'tide-api',
      EXPORT_DIRECTORY: './var/exports',
      DATABASE_MAX_CONNECTIONS: '17',
    });

    expect((environment as Record<string, unknown>).DATABASE_MAX_CONNECTIONS).toBe(17);
  });

  it('passes the configured ceiling to both the F37 harness pool and AppModule database pool', async () => {
    const environment = apiEnvironmentSchema.parse({
      NODE_ENV: 'test',
      PORT: 3000,
      DATABASE_URL: 'postgres://tide:tide_dev_password@127.0.0.1:15432/tide',
      KEYCLOAK_ISSUER_URL: 'http://localhost:8081/realms/tide',
      KEYCLOAK_AUDIENCE: 'tide-api',
      EXPORT_DIRECTORY: './var/exports',
      DATABASE_MAX_CONNECTIONS: '17',
    });
    const createDatabaseSpy = vi.spyOn(tideDatabase, 'createDatabase');
    const harnessDatabase = createF37RuntimeDatabase(environment.DATABASE_URL, 'f49-harness', environment.DATABASE_MAX_CONNECTIONS);
    AppModule.forEnvironment(environment);
    expect(createDatabaseSpy).toHaveBeenCalledTimes(2);
    expect(createDatabaseSpy.mock.calls.map(([options]) => options)).toEqual([
      expect.objectContaining({
        connectionString: expect.stringContaining('application_name=f49-harness'),
        maxConnections: 17,
      }),
      expect.objectContaining({
        connectionString: environment.DATABASE_URL,
        maxConnections: 17,
      }),
    ]);
    createDatabaseSpy.mockRestore();
    await harnessDatabase.destroy();
  });
});
