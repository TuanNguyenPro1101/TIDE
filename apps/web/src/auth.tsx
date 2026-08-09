import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { configureApiClient } from './features/submissions/api';
import type { RuntimeConfig } from './runtime-config';

const SESSION_MARKER = 'tide.auth.active';
const PKCE_VERIFIER = 'tide.auth.pkce.verifier';
const OAUTH_STATE = 'tide.auth.oauth.state';
const REDIRECT_URI = 'tide.auth.redirect.uri';
const AVAILABILITY_TIMEOUT_MS = 4_000;

export type AuthStatus = 'checking' | 'unauthenticated' | 'authenticated' | 'unavailable';

export interface AuthContextValue {
  status: AuthStatus;
  errorKey: string | null;
  serviceUnavailable: boolean;
  apiBaseUrl: string;
  getAccessToken: () => string | null;
  expireSession: () => void;
  markAuthUnavailable: () => void;
  login: () => void;
  logout: () => void;
  retryAuthAvailability: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

class AuthUnavailableError extends Error {
  constructor() {
    super('The identity provider is unavailable.');
    this.name = 'AuthUnavailableError';
  }
}

class AuthFlowError extends Error {
  constructor() {
    super('The authorization flow could not be completed.');
    this.name = 'AuthFlowError';
  }
}

function storageGet(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // A blocked session store cannot hold a token and is therefore safe to ignore.
  }
}

function storageRemove(key: string): void {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // The access token remains memory-only even when session storage is blocked.
  }
}

function clearOAuthStorage(): void {
  storageRemove(PKCE_VERIFIER);
  storageRemove(OAUTH_STATE);
  storageRemove(REDIRECT_URI);
}

function setSessionMarker(): void {
  storageSet(SESSION_MARKER, 'active');
}

function clearSessionMarker(): void {
  storageRemove(SESSION_MARKER);
}

function clearOAuthParams(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('code') && !url.searchParams.has('error') && !url.searchParams.has('state')) return;
  url.search = '';
  window.history.replaceState({}, document.title, url.pathname + url.hash);
}

function randomUrlSafeBytes(length: number): string {
  const bytes = new Uint8Array(length);
  window.crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function urlSafeBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = '';
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = randomUrlSafeBytes(32);
  const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: urlSafeBase64(digest) };
}

async function assertKeycloakAvailable(issuerUrl: string): Promise<void> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), AVAILABILITY_TIMEOUT_MS);
  try {
    const response = await fetch(`${issuerUrl}/.well-known/openid-configuration`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new AuthUnavailableError();
  } catch (error) {
    if (error instanceof AuthUnavailableError) throw error;
    throw new AuthUnavailableError();
  } finally {
    window.clearTimeout(timeout);
  }
}

async function exchangeCode(config: RuntimeConfig, code: string, state: string | null): Promise<string> {
  const verifier = storageGet(PKCE_VERIFIER);
  const expectedState = storageGet(OAUTH_STATE);
  const redirectUri = storageGet(REDIRECT_URI) ?? `${window.location.origin}${window.location.pathname}`;
  try {
    if (!verifier || !expectedState || !state || state !== expectedState) throw new AuthFlowError();

    let response: Response;
    try {
      response = await fetch(`${config.keycloak.issuerUrl}/protocol/openid-connect/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: config.keycloak.clientId,
          code,
          code_verifier: verifier,
          redirect_uri: redirectUri,
        }),
      });
    } catch {
      throw new AuthUnavailableError();
    }

    if (!response.ok) throw new AuthFlowError();

    const payload: unknown = await response.json().catch(() => null);
    if (typeof payload !== 'object' || payload === null || typeof (payload as { access_token?: unknown }).access_token !== 'string') {
      throw new AuthFlowError();
    }
    return (payload as { access_token: string }).access_token;
  } finally {
    clearOAuthStorage();
  }
}

function authorizationUrl(config: RuntimeConfig, challenge: string, state: string, redirectUri: string): string {
  const url = new URL(`${config.keycloak.issuerUrl}/protocol/openid-connect/auth`);
  url.search = new URLSearchParams({
    client_id: config.keycloak.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid profile email',
    prompt: 'login',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  }).toString();
  return url.toString();
}

export function AuthProvider({ config, children }: { config: RuntimeConfig; children: ReactNode }) {
  const callbackParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const hasCallback = callbackParams.has('code') || callbackParams.has('error');
  const [status, setStatus] = useState<AuthStatus>(() => (
    hasCallback || storageGet(SESSION_MARKER) !== null ? 'checking' : 'unauthenticated'
  ));
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [serviceUnavailable, setServiceUnavailable] = useState(false);
  const accessTokenRef = useRef<string | null>(null);
  const codeExchangeRef = useRef<{ code: string; promise: Promise<string> } | null>(null);

  const getAccessToken = useCallback(() => accessTokenRef.current, []);

  const expireSession = useCallback(() => {
    accessTokenRef.current = null;
    clearSessionMarker();
    clearOAuthStorage();
    clearOAuthParams();
    setStatus('unauthenticated');
    setErrorKey('auth.sessionExpired');
  }, []);

  const markAuthUnavailable = useCallback(() => {
    setServiceUnavailable(true);
  }, []);

  const retryAuthAvailability = useCallback(async () => {
    try {
      await assertKeycloakAvailable(config.keycloak.issuerUrl);
      setServiceUnavailable(false);
      if (status === 'unavailable') {
        setStatus('unauthenticated');
        setErrorKey(null);
      }
    } catch {
      setServiceUnavailable(true);
      setStatus((current) => current === 'authenticated' ? current : 'unavailable');
      setErrorKey('auth.unavailable');
      throw new AuthUnavailableError();
    }
  }, [config.keycloak.issuerUrl, status]);

  const logout = useCallback(() => {
    accessTokenRef.current = null;
    clearSessionMarker();
    clearOAuthStorage();
    clearOAuthParams();
    setServiceUnavailable(false);
    setErrorKey(null);
    setStatus('unauthenticated');
  }, []);

  const login = useCallback(() => {
    setErrorKey(null);
    setStatus('checking');
    void (async () => {
      try {
        await assertKeycloakAvailable(config.keycloak.issuerUrl);
        const { verifier, challenge } = await createPkcePair();
        const state = randomUrlSafeBytes(24);
        const redirectUri = `${window.location.origin}${window.location.pathname}`;
        storageSet(PKCE_VERIFIER, verifier);
        storageSet(OAUTH_STATE, state);
        storageSet(REDIRECT_URI, redirectUri);
        setSessionMarker();
        window.location.assign(authorizationUrl(config, challenge, state, redirectUri));
      } catch (error) {
        clearOAuthStorage();
        if (error instanceof AuthUnavailableError) {
          setErrorKey('auth.unavailable');
          setStatus('unavailable');
        } else {
          setErrorKey('auth.loginFailed');
          setStatus('unauthenticated');
        }
      }
    })();
  }, [config]);

  useEffect(() => {
    let active = true;
    const code = callbackParams.get('code');
    const state = callbackParams.get('state');
    const oauthError = callbackParams.get('error');

    if (code || oauthError) {
      if (oauthError) {
        clearOAuthStorage();
        clearOAuthParams();
        setErrorKey('auth.loginFailed');
        setStatus('unauthenticated');
        return () => { active = false; };
      }
      const existingExchange = codeExchangeRef.current;
      const exchange = existingExchange?.code === code
        ? existingExchange.promise
        : exchangeCode(config, code!, state);
      if (!existingExchange || existingExchange.code !== code) {
        codeExchangeRef.current = { code: code!, promise: exchange };
      }

      void exchange
        .then((token) => {
          if (!active) return;
          accessTokenRef.current = token;
          setSessionMarker();
          clearOAuthParams();
          setErrorKey(null);
          setStatus('authenticated');
        })
        .catch((error: unknown) => {
          if (!active) return;
          accessTokenRef.current = null;
          clearOAuthParams();
          if (error instanceof AuthUnavailableError) {
            setErrorKey('auth.unavailable');
            setStatus('unavailable');
          } else {
            clearSessionMarker();
            setErrorKey('auth.loginFailed');
            setStatus('unauthenticated');
          }
        });
      return () => { active = false; };
    }

    if (storageGet(SESSION_MARKER) !== null) {
      void assertKeycloakAvailable(config.keycloak.issuerUrl)
        .then(() => {
          if (active) {
            setErrorKey(null);
            setStatus('unauthenticated');
          }
        })
        .catch(() => {
          if (active) {
            setErrorKey('auth.unavailable');
            setStatus('unavailable');
          }
        });
    }
    return () => { active = false; };
  }, [callbackParams, config]);

  const value = useMemo<AuthContextValue>(() => ({
    status,
    errorKey,
    serviceUnavailable,
    apiBaseUrl: config.apiBaseUrl,
    getAccessToken,
    expireSession,
    markAuthUnavailable,
    login,
    logout,
    retryAuthAvailability,
  }), [
    config.apiBaseUrl,
    errorKey,
    expireSession,
    getAccessToken,
    login,
    logout,
    markAuthUnavailable,
    retryAuthAvailability,
    serviceUnavailable,
    status,
  ]);

  useEffect(() => {
    configureApiClient({
      baseUrl: config.apiBaseUrl,
      getAccessToken,
      onUnauthorized: expireSession,
      onAuthUnavailable: markAuthUnavailable,
    });
  }, [config.apiBaseUrl, expireSession, getAccessToken, markAuthUnavailable]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider.');
  return value;
}
