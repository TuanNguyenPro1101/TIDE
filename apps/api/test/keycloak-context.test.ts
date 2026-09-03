import { generateKeyPair, exportJWK, SignJWT, type JWK } from 'jose';
import { describe, expect, it } from 'vitest';

import {
  KeycloakContextAdapter,
  KeycloakJwtVerifier,
  keycloakContextMiddleware,
  type KeycloakContextRequest,
  type KeycloakContextResponse,
} from '../src/http/keycloak-context.middleware';
import { AppUserLookupUnavailableError } from '../src/data/app-user.repository';

const ISSUER = 'http://keycloak.test/realms/tide';
const AUDIENCE = 'tide-api';
const SUBJECT = 'subject-parent';

interface TestResponse extends KeycloakContextResponse {
  readonly headers: Record<string, string>;
  body: string;
}

async function signingMaterial() {
  const pair = await generateKeyPair('RS256');
  const publicJwk = await exportJWK(pair.publicKey) as JWK & { kid: string; alg: string; use: string };
  publicJwk.kid = 'key-1';
  publicJwk.alg = 'RS256';
  publicJwk.use = 'sig';
  return { ...pair, publicJwk };
}

async function token(
  privateKey: Awaited<ReturnType<typeof signingMaterial>>['privateKey'],
  input: {
    readonly subject?: string;
    readonly issuer?: string;
    readonly audience?: string;
    readonly kid?: string;
    readonly expiration?: number | string;
    readonly claims?: Record<string, unknown>;
  } = {},
): Promise<string> {
  const builder = new SignJWT(input.claims ?? {})
    .setProtectedHeader({ alg: 'RS256', kid: input.kid ?? 'key-1' })
    .setIssuer(input.issuer ?? ISSUER)
    .setAudience(input.audience ?? AUDIENCE)
    .setSubject(input.subject ?? SUBJECT)
    .setIssuedAt();
  return builder
    .setExpirationTime(input.expiration ?? '5 minutes')
    .sign(privateKey);
}

function response(): TestResponse {
  return {
    headers: {},
    body: '',
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body = '') {
      this.body = body;
    },
  };
}

function request(authorization?: string, url = '/submissions'): KeycloakContextRequest {
  return {
    method: 'GET',
    url,
    headers: authorization === undefined ? {} : { authorization },
  };
}

async function run(
  middleware: ReturnType<typeof keycloakContextMiddleware>,
  currentRequest: KeycloakContextRequest,
) {
  const currentResponse = response();
  let nextCalls = 0;
  await middleware(currentRequest, currentResponse, () => { nextCalls += 1; });
  return { currentResponse, nextCalls, context: currentRequest.tideContext };
}

function jwksFetcher(publicJwk: JWK) {
  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    return new Response(JSON.stringify({ keys: [publicJwk] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { fetcher, calls: () => calls };
}

function adapter(fetcher: typeof fetch, subject = SUBJECT, roleCode = 'PARENT_APPROVER') {
  return new KeycloakContextAdapter(
    new KeycloakJwtVerifier({ issuer: ISSUER, audience: AUDIENCE, fetcher }),
    {
      async findActiveByExternalSubject(externalSubject) {
        if (externalSubject !== subject) return undefined;
        return {
          userId: 'tide-user-parent',
          tenantId: 'tenant-from-app-user',
          externalSubject,
          entityId: 'entity-from-app-user',
          roleCode,
        };
      },
    },
  );
}

describe('Keycloak request context', () => {
  it.each(['/healthz', '/readyz'])('does not fetch JWKS for %s and selects the adapter lazily', async (path) => {
    const material = await signingMaterial();
    const fetcher = jwksFetcher(material.publicJwk);
    const middleware = keycloakContextMiddleware(adapter(fetcher.fetcher));

    const result = await run(middleware, request(undefined, path));

    expect(result.nextCalls).toBe(1);
    expect(result.currentResponse.body).toBe('');
    expect(fetcher.calls()).toBe(0);
  });

  it('uses app_user tenant, entity and role rather than claims supplied by the token', async () => {
    const material = await signingMaterial();
    const fetcher = jwksFetcher(material.publicJwk);
    const middleware = keycloakContextMiddleware(adapter(fetcher.fetcher));
    const signed = await token(material.privateKey, {
      claims: { tenant_id: 'tenant-from-token', entity_id: 'entity-from-token', role: 'OWNER' },
    });

    const result = await run(middleware, request(`Bearer ${signed}`));

    expect(result.nextCalls).toBe(1);
    expect(result.context).toEqual({
      tenantId: 'tenant-from-app-user',
      actor: { userId: 'tide-user-parent', entityId: 'entity-from-app-user' },
      roleCode: 'PARENT_APPROVER',
    });
    expect(fetcher.calls()).toBe(1);
  });

  it.each([
    ['expired', { expiration: Math.floor(Date.now() / 1000) - 60 }],
    ['wrong issuer', { issuer: 'http://other.test/realms/tide' }],
    ['wrong audience', { audience: 'other-api' }],
  ])('returns 401 for a %s token', async (_label, overrides) => {
    const material = await signingMaterial();
    const fetcher = jwksFetcher(material.publicJwk);
    const middleware = keycloakContextMiddleware(adapter(fetcher.fetcher));
    const signed = await token(material.privateKey, overrides);

    const result = await run(middleware, request(`Bearer ${signed}`));

    expect(result.nextCalls).toBe(0);
    expect(result.currentResponse.statusCode).toBe(401);
  });

  it('returns 401 when the token has no expiration claim', async () => {
    const material = await signingMaterial();
    const fetcher = jwksFetcher(material.publicJwk);
    const middleware = keycloakContextMiddleware(adapter(fetcher.fetcher));
    const signed = await new SignJWT()
      .setProtectedHeader({ alg: 'RS256', kid: 'key-1' })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setSubject(SUBJECT)
      .setIssuedAt()
      .sign(material.privateKey);

    const result = await run(middleware, request(`Bearer ${signed}`));

    expect(result.nextCalls).toBe(0);
    expect(result.currentResponse.statusCode).toBe(401);
  });

  it('returns 401 for a bad signature and an unknown kid after one bounded refresh', async () => {
    const material = await signingMaterial();
    const other = await generateKeyPair('RS256');
    const fetcher = jwksFetcher(material.publicJwk);
    const middleware = keycloakContextMiddleware(adapter(fetcher.fetcher));

    const badSignature = await token(other.privateKey);
    const badResult = await run(middleware, request(`Bearer ${badSignature}`));
    expect(badResult.currentResponse.statusCode).toBe(401);

    const unknownKid = await token(material.privateKey, { kid: 'unknown-kid' });
    const unknownResult = await run(middleware, request(`Bearer ${unknownKid}`));
    expect(unknownResult.currentResponse.statusCode).toBe(401);
    expect(fetcher.calls()).toBe(2);

    const repeatedUnknown = await run(middleware, request(`Bearer ${unknownKid}`));
    expect(repeatedUnknown.currentResponse.statusCode).toBe(401);
    expect(fetcher.calls()).toBe(2);
  });

  it('returns 401 for an unknown or inactive app_user without a fallback tenant', async () => {
    const material = await signingMaterial();
    const fetcher = jwksFetcher(material.publicJwk);
    const signed = await token(material.privateKey, { subject: 'unknown-subject' });
    const middleware = keycloakContextMiddleware(adapter(fetcher.fetcher));

    const result = await run(middleware, request(`Bearer ${signed}`));

    expect(result.nextCalls).toBe(0);
    expect(result.currentResponse.statusCode).toBe(401);
    expect(result.context).toBeUndefined();
  });

  it('returns 401 when app_user carries an unknown role code', async () => {
    const material = await signingMaterial();
    const fetcher = jwksFetcher(material.publicJwk);
    const signed = await token(material.privateKey);
    const middleware = keycloakContextMiddleware(adapter(fetcher.fetcher, SUBJECT, 'UNIT_APROVER'));

    const result = await run(middleware, request(`Bearer ${signed}`));

    expect(result.nextCalls).toBe(0);
    expect(result.currentResponse.statusCode).toBe(401);
    expect(result.context).toBeUndefined();
  });

  it('returns 503 when JWKS is unavailable but keeps healthz available', async () => {
    let calls = 0;
    const fetcher: typeof fetch = async () => {
      calls += 1;
      throw new Error('connection refused');
    };
    const material = await signingMaterial();
    const middleware = keycloakContextMiddleware(adapter(fetcher));
    const signed = await token(material.privateKey);

    const protectedResult = await run(middleware, request(`Bearer ${signed}`));
    expect(protectedResult.currentResponse.statusCode).toBe(503);
    expect(JSON.parse(protectedResult.currentResponse.body)).toEqual(expect.objectContaining({
      error: expect.objectContaining({ code: 'AUTH_UNAVAILABLE' }),
    }));
    expect(calls).toBe(1);

    const healthResult = await run(middleware, request(undefined, '/healthz'));
    expect(healthResult.nextCalls).toBe(1);
    expect(healthResult.currentResponse.statusCode).toBeUndefined();
    expect(calls).toBe(1);
  });

  it('returns a distinct 503 when the app_user store is unavailable', async () => {
    const material = await signingMaterial();
    const fetcher = jwksFetcher(material.publicJwk);
    const signed = await token(material.privateKey);
    const unavailable = new KeycloakContextAdapter(
      new KeycloakJwtVerifier({ issuer: ISSUER, audience: AUDIENCE, fetcher: fetcher.fetcher }),
      {
        async findActiveByExternalSubject() {
          throw new AppUserLookupUnavailableError();
        },
      },
    );

    const result = await run(keycloakContextMiddleware(unavailable), request(`Bearer ${signed}`));

    expect(result.nextCalls).toBe(0);
    expect(result.currentResponse.statusCode).toBe(503);
    expect(JSON.parse(result.currentResponse.body)).toEqual({
      error: {
        code: 'DATABASE_UNAVAILABLE',
        messageKey: 'api.error.databaseUnavailable',
        params: {},
      },
    });
  });
});
