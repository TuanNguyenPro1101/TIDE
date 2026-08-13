// @vitest-environment jsdom

import { StrictMode } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider, authorizationUrl, logoutUrl, useAuth } from '../src/auth';
import type { AuthContextValue } from '../src/auth';
import { configureApiClient, listSubmissions, resetApiClient } from '../src/features/submissions/api';
import type { RuntimeConfig } from '../src/runtime-config';

const config: RuntimeConfig = {
  apiBaseUrl: '/api',
  keycloak: {
    issuerUrl: 'https://identity.invalid/realms/demo',
    clientId: 'tide-web-test',
  },
};

const PKCE_VERIFIER = 'tide.auth.pkce.verifier';
const OAUTH_STATE = 'tide.auth.oauth.state';
const REDIRECT_URI = 'tide.auth.redirect.uri';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  const storage = {
    get length() {
      return values.size;
    },
    clear() {
      for (const key of values.keys()) delete (storage as Record<string, unknown>)[key];
      values.clear();
    },
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    key(index: number) {
      return [...values.keys()][index] ?? null;
    },
    removeItem(key: string) {
      values.delete(key);
      delete (storage as Record<string, unknown>)[key];
    },
    setItem(key: string, value: string) {
      const serialized = String(value);
      values.set(key, serialized);
      Object.defineProperty(storage, key, {
        configurable: true,
        enumerable: true,
        value: serialized,
        writable: true,
      });
    },
  } as Storage & Record<string, unknown>;
  return storage;
}

function ensureBrowserStorage(): void {
  let sessionStorage: Storage | undefined;
  let localStorage: Storage | undefined;
  try {
    sessionStorage = window.sessionStorage;
  } catch {
    sessionStorage = undefined;
  }
  try {
    localStorage = window.localStorage;
  } catch {
    localStorage = undefined;
  }
  if (!sessionStorage) {
    Object.defineProperty(window, 'sessionStorage', { configurable: true, value: memoryStorage() });
  }
  if (!localStorage) {
    Object.defineProperty(window, 'localStorage', { configurable: true, value: memoryStorage() });
  }
}

function AuthStatusProbe() {
  const auth = useAuth();
  return <output data-testid="auth-status">{auth.status}</output>;
}

function AuthCaptureProbe({ onCapture }: { onCapture: (auth: AuthContextValue) => void }) {
  const auth = useAuth();
  onCapture(auth);
  return <output data-testid="auth-status">{auth.status}</output>;
}

function prepareCallback(): void {
  window.history.replaceState({}, '', '/?code=single-use-code&state=single-use-state');
  window.sessionStorage.setItem(PKCE_VERIFIER, 'verifier-held-in-memory-flow');
  window.sessionStorage.setItem(OAUTH_STATE, 'single-use-state');
  window.sessionStorage.setItem(REDIRECT_URI, 'http://localhost/');
}

function tokenResponse() {
  return {
    ok: true,
    status: 200,
    json: async () => ({ access_token: 'memory-only-access-token' }),
  } as Response;
}

function expectNoTokenInStorage(): void {
  const entries = [window.sessionStorage, window.localStorage].flatMap((storage) => (
    Object.entries(storage).map(([key, value]) => [key, value] as const)
  ));
  expect(entries.some(([key, value]) => /access|refresh|token/i.test(key) || /access|refresh|token/i.test(value))).toBe(false);
}

beforeEach(ensureBrowserStorage);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetApiClient();
  ensureBrowserStorage();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
});

describe('authorization-code PKCE callback', () => {
  it('reuses the SSO session on login and has an explicit RP logout URL', () => {
    const login = new URL(authorizationUrl(config, 'challenge', 'state', 'http://localhost/'));
    expect(login.searchParams.get('prompt')).toBeNull();

    const logout = new URL(logoutUrl(config, 'http://localhost/'));
    expect(logout.pathname).toBe('/realms/demo/protocol/openid-connect/logout');
    expect(logout.searchParams.get('client_id')).toBe(config.keycloak.clientId);
    expect(logout.searchParams.get('post_logout_redirect_uri')).toBe('http://localhost/');
  });

  it('exchanges one callback code once when StrictMode invokes the effect twice', async () => {
    let releaseToken!: () => void;
    const tokenReady = new Promise<void>((resolve) => {
      releaseToken = resolve;
    });
    const fetchMock = vi.fn(async () => {
      await tokenReady;
      return tokenResponse();
    });
    vi.stubGlobal('fetch', fetchMock);
    prepareCallback();

    render(
      <StrictMode>
        <AuthProvider config={config}>
          <AuthStatusProbe />
        </AuthProvider>
      </StrictMode>,
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    releaseToken();
    await waitFor(() => expect(screen.getByTestId('auth-status').textContent).toBe('authenticated'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(PKCE_VERIFIER)).toBeNull();
    expect(window.sessionStorage.getItem(OAUTH_STATE)).toBeNull();
    expectNoTokenInStorage();
  });

  it('rejects a genuinely replayed callback after the first exchange cleared storage', async () => {
    const fetchMock = vi.fn(async () => tokenResponse());
    vi.stubGlobal('fetch', fetchMock);
    prepareCallback();

    const firstRender = render(
      <AuthProvider config={config}>
        <AuthStatusProbe />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('auth-status').textContent).toBe('authenticated'));
    firstRender.unmount();
    expect(window.sessionStorage.getItem(PKCE_VERIFIER)).toBeNull();

    window.history.replaceState({}, '', '/?code=single-use-code&state=single-use-state');
    render(
      <AuthProvider config={config}>
        <AuthStatusProbe />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('auth-status').textContent).toBe('unauthenticated'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refreshes an expired access token before the next API request', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/token')) {
        const body = String(init?.body);
        if (body.includes('grant_type=refresh_token')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              access_token: 'refreshed-access-token',
              refresh_token: 'rotated-refresh-token',
              expires_in: 300,
            }),
          } as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            access_token: 'expired-access-token',
            refresh_token: 'memory-only-refresh-token',
            expires_in: 0,
          }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [], page: 1, pageSize: 200, total: 0, nextPage: null }),
      } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    prepareCallback();
    let captured: AuthContextValue | null = null;
    let capturedStatus: AuthContextValue['status'] | null = null;

    render(
      <AuthProvider config={config}>
        <AuthCaptureProbe onCapture={(auth) => { captured = auth; capturedStatus = auth.status; }} />
      </AuthProvider>,
    );

    await waitFor(() => expect(capturedStatus).toBe('authenticated'));
    const auth = captured as unknown as AuthContextValue;
    configureApiClient({
      baseUrl: '/api',
      getAccessToken: () => auth.getAccessToken(),
      onUnauthorized: auth.expireSession,
      onAuthUnavailable: auth.markAuthUnavailable,
    });

    await listSubmissions();

    const tokenCalls = fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/token'));
    expect(tokenCalls).toHaveLength(2);
    const apiCall = fetchMock.mock.calls.find(([input]) => String(input).endsWith('/api/submissions?page=1&pageSize=200'));
    expect(apiCall).toBeDefined();
    expect(new Headers(apiCall?.[1]?.headers).get('Authorization')).toBe('Bearer refreshed-access-token');
    expect(auth.status).toBe('authenticated');
    expectNoTokenInStorage();
  });

  it('logs out and does not send an API request when refresh is rejected', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/token')) {
        const body = String(init?.body);
        if (body.includes('grant_type=refresh_token')) {
          return {
            ok: false,
            status: 400,
            json: async () => ({ error: 'invalid_grant' }),
          } as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            access_token: 'expired-access-token',
            refresh_token: 'memory-only-refresh-token',
            expires_in: 0,
          }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [], page: 1, pageSize: 200, total: 0, nextPage: null }),
      } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    prepareCallback();
    let captured: AuthContextValue | null = null;
    let capturedStatus: AuthContextValue['status'] | null = null;

    render(
      <AuthProvider config={config}>
        <AuthCaptureProbe onCapture={(auth) => { captured = auth; capturedStatus = auth.status; }} />
      </AuthProvider>,
    );

    await waitFor(() => expect(capturedStatus).toBe('authenticated'));
    const auth = captured as unknown as AuthContextValue;
    configureApiClient({
      baseUrl: '/api',
      getAccessToken: () => auth.getAccessToken(),
      onUnauthorized: auth.expireSession,
      onAuthUnavailable: auth.markAuthUnavailable,
    });

    await expect(listSubmissions()).rejects.toMatchObject({ messageKey: 'auth.sessionExpired', status: 401 });
    await waitFor(() => expect(capturedStatus).toBe('unauthenticated'));
    expect(fetchMock.mock.calls.filter(([input]) => String(input).includes('/api/'))).toHaveLength(0);
  });
});
