// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { defaultRuntimeConfig, loadRuntimeConfig } from '../src/runtime-config';

const CANONICAL_ISSUER = 'http://keycloak.localhost:8081/realms/tide';

function response(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

describe('same-origin runtime configuration', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps development and container defaults on the seeded realm issuer', () => {
    expect(defaultRuntimeConfig.keycloak.issuerUrl).toBe(CANONICAL_ISSUER);

    const viteConfig = readFileSync(path.resolve(__dirname, '../vite.config.ts'), 'utf8');
    expect(viteConfig).toContain('?? DEFAULT_KEYCLOAK_ISSUER_URL');
    const entrypoint = readFileSync(path.resolve(__dirname, '../entrypoint.sh'), 'utf8');
    expect(entrypoint).toContain(`TIDE_KEYCLOAK_ISSUER_URL:-${CANONICAL_ISSUER}`);
  });

  it('loads API and Keycloak settings before the SPA starts', async () => {
    const fetchMock = vi.fn(async () => response({
      apiBaseUrl: '/api',
      keycloak: {
        issuerUrl: 'http://keycloak.localhost:8081/realms/tide',
        clientId: 'tide-web',
      },
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(loadRuntimeConfig()).resolves.toEqual({
      apiBaseUrl: '/api',
      keycloak: {
        issuerUrl: 'http://keycloak.localhost:8081/realms/tide',
        clientId: 'tide-web',
      },
    });
    expect(fetchMock).toHaveBeenCalledWith('/config.json', { cache: 'no-store' });
  });

  it('rejects an API base URL that would bypass the same-origin proxy', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({
      apiBaseUrl: 'https://external.invalid/api',
      keycloak: {
        issuerUrl: 'http://keycloak.localhost:8081/realms/tide',
        clientId: 'tide-web',
      },
    })));

    await expect(loadRuntimeConfig()).rejects.toThrow('runtime configuration is invalid');
  });
});
