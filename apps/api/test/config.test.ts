import { describe, expect, it } from 'vitest';

import { loadEnvironment } from '../src/config';

const baseEnvironment = {
  NODE_ENV: 'test',
  PORT: '3000',
  DATABASE_URL: 'postgres://tide:tide@localhost:5432/tide',
  KEYCLOAK_ISSUER_URL: 'http://localhost:8080/realms/tide',
  KEYCLOAK_AUDIENCE: 'tide-api',
  WORKBOOK_DIRECTORY: './var/workbooks',
  EXPORT_DIRECTORY: './var/exports',
  EXPORT_STORAGE_DRIVER: 'minio',
  EXPORT_S3_BUCKET: 'tide-exports',
  EXPORT_S3_ACCESS_KEY_ID: 'fixture-access',
  EXPORT_S3_SECRET_ACCESS_KEY: 'fixture-secret',
} as const;

describe('API file storage configuration', () => {
  it.each([
    ['https://host:9000', { host: 'host', port: 9000, useSSL: true }],
    ['https://host', { host: 'host', port: 443, useSSL: true }],
    ['http://host', { host: 'host', port: 80, useSSL: false }],
  ])('parses %s into the MinIO client endpoint shape', (rawEndpoint, expected) => {
    const environment = loadEnvironment({ ...baseEnvironment, EXPORT_S3_ENDPOINT: rawEndpoint });
    expect(environment.EXPORT_S3_ENDPOINT).toEqual(expected);
  });

  it('fails at boot and names the missing bucket for a half-configured MinIO driver', () => {
    expect(() => loadEnvironment({
      ...baseEnvironment,
      EXPORT_S3_ENDPOINT: 'https://host:9000',
      EXPORT_S3_BUCKET: undefined,
    })).toThrow(/EXPORT_S3_BUCKET/);
  });

  it('requires a separate workbook bucket when the workbook driver is MinIO', () => {
    expect(() => loadEnvironment({
      ...baseEnvironment,
      EXPORT_S3_ENDPOINT: 'https://host:9000',
      WORKBOOK_STORAGE_DRIVER: 'minio',
      WORKBOOK_S3_BUCKET: undefined,
    })).toThrow(/WORKBOOK_S3_BUCKET/);
  });

  it('reuses the export S3 connection settings when exports stay on the filesystem', () => {
    expect(() => loadEnvironment({
      ...baseEnvironment,
      EXPORT_STORAGE_DRIVER: 'filesystem',
      EXPORT_S3_ENDPOINT: undefined,
      EXPORT_S3_ACCESS_KEY_ID: undefined,
      EXPORT_S3_SECRET_ACCESS_KEY: undefined,
      EXPORT_S3_BUCKET: undefined,
      WORKBOOK_STORAGE_DRIVER: 'minio',
      WORKBOOK_S3_BUCKET: 'tide-workbooks',
    })).toThrow(/EXPORT_S3_ENDPOINT/);
  });

  it('fails at boot and names the missing directory for a filesystem driver', () => {
    expect(() => loadEnvironment({
      ...baseEnvironment,
      EXPORT_STORAGE_DRIVER: undefined,
      EXPORT_S3_ENDPOINT: undefined,
      EXPORT_S3_BUCKET: undefined,
      EXPORT_S3_ACCESS_KEY_ID: undefined,
      EXPORT_S3_SECRET_ACCESS_KEY: undefined,
      EXPORT_DIRECTORY: undefined,
    })).toThrow(/EXPORT_DIRECTORY/);
  });

  it('fails at boot and names EXPORT_RETENTION_DAYS when it is not a positive integer', () => {
    expect(() => loadEnvironment({
      ...baseEnvironment,
      EXPORT_RETENTION_DAYS: '0',
    })).toThrow(/EXPORT_RETENTION_DAYS/);
  });
});
