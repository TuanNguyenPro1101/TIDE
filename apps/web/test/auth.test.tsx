// @vitest-environment jsdom

import { StrictMode } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider, useAuth } from '../src/auth';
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

function AuthStatusProbe() {
  const auth = useAuth();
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

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.history.replaceState({}, '', '/');
});

describe('authorization-code PKCE callback', () => {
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
});
