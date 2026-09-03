import {
  createLocalJWKSet,
  decodeProtectedHeader,
  errors as joseErrors,
  jwtVerify,
  type JSONWebKeySet,
} from 'jose';
import { roleCodeSchema } from '@tide/shared';

import {
  AppUserLookupUnavailableError,
  type AppUserRecord,
  type AppUserRepository,
} from '../data/app-user.repository';
import type { IncomingRequestLike, RequestContext } from './request-context';

const JWKS_CACHE_MAX_AGE_MS = 5 * 60 * 1_000;
const JWKS_REFRESH_COOLDOWN_MS = 30 * 1_000;
const JWKS_FAILURE_BACKOFF_MS = 30 * 1_000;
const JWKS_REQUEST_TIMEOUT_MS = 5_000;
const CLOCK_TOLERANCE_SECONDS = 5;

export interface KeycloakContextRequest extends IncomingRequestLike {
  readonly method?: string;
  readonly url?: string;
  readonly originalUrl?: string;
  readonly path?: string;
  readonly headers: Record<string, string | string[] | undefined>;
}

export interface KeycloakContextResponse {
  statusCode?: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

export type KeycloakContextMiddleware = (
  request: KeycloakContextRequest,
  response: KeycloakContextResponse,
  next: () => void,
) => void | Promise<void>;

export class AuthenticationUnavailableError extends Error {
  constructor() {
    super('The authentication provider is temporarily unavailable.');
    this.name = 'AuthenticationUnavailableError';
  }
}

export class DatabaseUnavailableError extends Error {
  constructor() {
    super('The application data store is temporarily unavailable.');
    this.name = 'DatabaseUnavailableError';
  }
}

class InvalidAuthenticationError extends Error {
  constructor() {
    super('The bearer token is not accepted.');
    this.name = 'InvalidAuthenticationError';
  }
}

interface CachedKeySet {
  readonly verifyKey: ReturnType<typeof createLocalJWKSet>;
  readonly expiresAt: number;
}

interface KeycloakJwtVerifierOptions {
  readonly issuer: string;
  readonly audience: string;
  readonly fetcher?: typeof fetch;
  readonly now?: () => number;
  readonly cacheMaxAgeMs?: number;
  readonly refreshCooldownMs?: number;
  readonly failureBackoffMs?: number;
}

function jwksUrlForIssuer(issuer: string): URL {
  const base = issuer.endsWith('/') ? issuer : `${issuer}/`;
  return new URL('protocol/openid-connect/certs', base);
}

function parseJwks(value: unknown): JSONWebKeySet {
  if (
    typeof value !== 'object'
    || value === null
    || !Array.isArray((value as { keys?: unknown }).keys)
  ) {
    throw new AuthenticationUnavailableError();
  }
  return value as JSONWebKeySet;
}

/**
 * Local JWKS verification with a lazy network boundary.
 *
 * The constructor only stores URLs. The first fetch happens inside verify(),
 * never while the Nest module is being assembled or while /healthz is served.
 */
export class KeycloakJwtVerifier {
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly cacheMaxAgeMs: number;
  private readonly refreshCooldownMs: number;
  private readonly failureBackoffMs: number;
  private readonly jwksUrl: URL;
  private cached: CachedKeySet | undefined;
  private loadPromise: Promise<CachedKeySet> | undefined;
  private lastForcedRefreshAt = 0;
  private unavailableUntil = 0;

  constructor(private readonly options: KeycloakJwtVerifierOptions) {
    this.fetcher = options.fetcher ?? fetch;
    this.now = options.now ?? Date.now;
    this.cacheMaxAgeMs = options.cacheMaxAgeMs ?? JWKS_CACHE_MAX_AGE_MS;
    this.refreshCooldownMs = options.refreshCooldownMs ?? JWKS_REFRESH_COOLDOWN_MS;
    this.failureBackoffMs = options.failureBackoffMs ?? JWKS_FAILURE_BACKOFF_MS;
    this.jwksUrl = jwksUrlForIssuer(options.issuer);
  }

  async verify(token: string): Promise<{ readonly subject: string }> {
    let header: ReturnType<typeof decodeProtectedHeader>;
    try {
      header = decodeProtectedHeader(token);
    } catch {
      throw new InvalidAuthenticationError();
    }
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || header.kid.length === 0) {
      throw new InvalidAuthenticationError();
    }

    const first = await this.loadKeys(false);
    try {
      return await this.verifyWithKeySet(token, first.verifyKey);
    } catch (error) {
      if (!(error instanceof joseErrors.JWKSNoMatchingKey)) {
        throw new InvalidAuthenticationError();
      }
    }

    // A new Keycloak signing key is the one legitimate reason to refresh a
    // cached set. The cooldown makes repeated unknown-kid requests bounded.
    const refreshed = await this.loadKeys(true);
    try {
      return await this.verifyWithKeySet(token, refreshed.verifyKey);
    } catch (error) {
      if (error instanceof joseErrors.JWKSNoMatchingKey) {
        throw new InvalidAuthenticationError();
      }
      throw new InvalidAuthenticationError();
    }
  }

  private async verifyWithKeySet(
    token: string,
    verifyKey: ReturnType<typeof createLocalJWKSet>,
  ): Promise<{ readonly subject: string }> {
    try {
      const result = await jwtVerify(token, verifyKey, {
        issuer: this.options.issuer,
        audience: this.options.audience,
        algorithms: ['RS256'],
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
      });
      if (
        typeof result.payload.exp !== 'number'
        || typeof result.payload.sub !== 'string'
        || result.payload.sub.length === 0
      ) {
        throw new InvalidAuthenticationError();
      }
      return { subject: result.payload.sub };
    } catch (error) {
      if (error instanceof joseErrors.JWKSNoMatchingKey) throw error;
      if (error instanceof InvalidAuthenticationError) throw error;
      throw new InvalidAuthenticationError();
    }
  }

  private async loadKeys(force: boolean): Promise<CachedKeySet> {
    const now = this.now();
    if (this.unavailableUntil > now) {
      throw new AuthenticationUnavailableError();
    }
    if (!force && this.cached && this.cached.expiresAt > now) {
      return this.cached;
    }
    if (force && this.cached && now - this.lastForcedRefreshAt < this.refreshCooldownMs) {
      return this.cached;
    }
    if (this.loadPromise) return this.loadPromise;

    if (force) this.lastForcedRefreshAt = now;
    this.loadPromise = this.fetchKeys(now);
    try {
      return await this.loadPromise;
    } finally {
      this.loadPromise = undefined;
    }
  }

  private async fetchKeys(startedAt: number): Promise<CachedKeySet> {
    try {
      const response = await this.fetcher(this.jwksUrl, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(JWKS_REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`JWKS HTTP ${response.status}`);
      const keySet = createLocalJWKSet(parseJwks(await response.json()));
      const cached: CachedKeySet = {
        verifyKey: keySet,
        expiresAt: startedAt + this.cacheMaxAgeMs,
      };
      this.cached = cached;
      this.unavailableUntil = 0;
      return cached;
    } catch (error) {
      if (error instanceof AuthenticationUnavailableError) {
        this.unavailableUntil = this.now() + this.failureBackoffMs;
        throw error;
      }
      this.unavailableUntil = this.now() + this.failureBackoffMs;
      throw new AuthenticationUnavailableError();
    }
  }
}

export class KeycloakContextAdapter {
  constructor(
    private readonly verifier: KeycloakJwtVerifier,
    private readonly appUsers: AppUserRepository,
  ) {}

  async authenticate(authorization: string | undefined): Promise<RequestContext> {
    const token = bearerToken(authorization);
    if (token === undefined) throw new InvalidAuthenticationError();

    const verified = await this.verifier.verify(token);
    let appUser: AppUserRecord | undefined;
    try {
      appUser = await this.appUsers.findActiveByExternalSubject(verified.subject);
    } catch (error) {
      if (error instanceof AppUserLookupUnavailableError) {
        throw new DatabaseUnavailableError();
      }
      throw error;
    }
    if (!appUser) throw new InvalidAuthenticationError();
    const role = roleCodeSchema.safeParse(appUser.roleCode);
    if (!role.success) throw new InvalidAuthenticationError();

    return {
      tenantId: appUser.tenantId,
      actor: {
        userId: appUser.userId,
        entityId: appUser.entityId,
      },
      roleCode: role.data,
    };
  }
}

export function keycloakContextMiddleware(adapter: KeycloakContextAdapter): KeycloakContextMiddleware {
  return async (request, response, next) => {
    const requestPath = request.originalUrl ?? request.url ?? request.path;
    if (request.method?.toUpperCase() === 'GET' && ['/healthz', '/readyz'].includes(requestPath?.split('?')[0] ?? '')) {
      next();
      return;
    }

    try {
      const authorization = headerValue(request.headers.authorization ?? request.headers.Authorization);
      (request as KeycloakContextRequest & { tideContext?: RequestContext }).tideContext =
        await adapter.authenticate(authorization);
      next();
    } catch (error) {
      const authUnavailable = error instanceof AuthenticationUnavailableError;
      const databaseUnavailable = error instanceof DatabaseUnavailableError;
      const invalid = error instanceof InvalidAuthenticationError;
      const status = authUnavailable || databaseUnavailable ? 503 : invalid ? 401 : 500;
      response.statusCode = status;
      response.setHeader('content-type', 'application/json');
      if (authUnavailable || databaseUnavailable) response.setHeader('retry-after', '5');
      response.end(JSON.stringify({
        error: {
          code: authUnavailable
            ? 'AUTH_UNAVAILABLE'
            : databaseUnavailable
              ? 'DATABASE_UNAVAILABLE'
              : invalid
                ? 'REQUEST_CONTEXT_INVALID'
                : 'INTERNAL_ERROR',
          messageKey: authUnavailable
            ? 'api.error.authUnavailable'
            : databaseUnavailable
              ? 'api.error.databaseUnavailable'
              : invalid
                ? 'api.error.requestContextInvalid'
                : 'api.error.internal',
          params: {},
        },
      }));
    }
  };
}

export function requestContextAdapterName(nodeEnvironment: 'development' | 'test' | 'production'): string {
  return nodeEnvironment === 'production' ? 'keycloak-jwks' : 'development-header';
}

function bearerToken(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const match = /^Bearer\s+([^\s]+)$/i.exec(value.trim());
  return match?.[1];
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
