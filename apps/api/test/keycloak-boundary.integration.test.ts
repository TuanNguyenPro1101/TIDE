import { randomUUID } from 'node:crypto';

import { generateKeyPair, exportJWK, SignJWT, type JWK } from 'jose';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresAppUserRepository } from '../src/data/app-user.repository';
import { PostgresSubmissionRepositoryFactory } from '../src/data/submission.repository';
import {
  KeycloakContextAdapter,
  KeycloakJwtVerifier,
  keycloakContextMiddleware,
  type KeycloakContextRequest,
  type KeycloakContextResponse,
} from '../src/http/keycloak-context.middleware';
import { RequestContextProvider, type RequestContext } from '../src/http/request-context';
import { SubmissionApplicationService } from '../src/submission/application.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const ISSUER = 'http://keycloak.test/realms/tide';
const AUDIENCE = 'tide-api';

interface TestResponse extends KeycloakContextResponse {
  statusCode?: number;
  body: string;
}

describe('Keycloak identity boundary', () => {
  let testDatabase: TestDatabase;
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let publicJwk: JWK & { kid: string; alg: string; use: string };

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    publicJwk = await exportJWK(pair.publicKey) as JWK & { kid: string; alg: string; use: string };
    publicJwk.kid = 'integration-key';
    publicJwk.alg = 'RS256';
    publicJwk.use = 'sig';
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  async function signedToken(subject: string, claims: Record<string, unknown> = {}): Promise<string> {
    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: publicJwk.kid })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setSubject(subject)
      .setIssuedAt()
      .setExpirationTime('5 minutes')
      .sign(privateKey);
  }

  function adapter() {
    return new KeycloakContextAdapter(
      new KeycloakJwtVerifier({
        issuer: ISSUER,
        audience: AUDIENCE,
        fetcher: async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      }),
      new PostgresAppUserRepository(testDatabase.database),
    );
  }

  async function contextFor(subject: string, claims: Record<string, unknown> = {}): Promise<RequestContext> {
    const request: KeycloakContextRequest = {
      method: 'GET',
      url: '/submissions',
      headers: { authorization: `Bearer ${await signedToken(subject, claims)}` },
    };
    const result: TestResponse = {
      body: '',
      setHeader: () => undefined,
      end: (body = '') => { result.body = body; },
    };
    let nextCalls = 0;
    await keycloakContextMiddleware(adapter())(request, result, () => { nextCalls += 1; });
    expect(nextCalls).toBe(1);
    expect(result.statusCode).toBeUndefined();
    return request.tideContext!;
  }

  function application(context: RequestContext): SubmissionApplicationService {
    return new SubmissionApplicationService(
      new RequestContextProvider({ tideContext: context }),
      new PostgresSubmissionRepositoryFactory(testDatabase.database),
      new InMemoryWorkbookFileStore(),
      () => { throw new Error('The boundary test does not materialise a workbook.'); },
    );
  }

  it('uses the app_user tenant at the data boundary and cannot read a foreign tenant submission', async () => {
    const foreignTenant = randomUUID();
    const foreignEntity = randomUUID();
    const foreignPeriod = randomUUID();
    const foreignScenario = randomUUID();
    const foreignTemplate = randomUUID();
    const foreignTemplateVersion = randomUUID();
    const foreignSubmission = randomUUID();
    await sql`
      INSERT INTO tenant (tenant_id, code, name)
      VALUES (${sql`${foreignTenant}::uuid`}, 'FOREIGN', 'Foreign Tenant')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO entity (entity_id, tenant_id, code, name, entity_type, valid_from)
      VALUES (${sql`${foreignEntity}::uuid`}, ${sql`${foreignTenant}::uuid`}, 'FOREIGN_UNIT', 'Foreign Unit', 'MEMBER_UNIT', DATE '2026-01-01')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year)
      VALUES (${sql`${foreignPeriod}::uuid`}, ${sql`${foreignTenant}::uuid`}, 'YEAR', '2026', DATE '2026-01-01', DATE '2026-12-31', 2026)
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO scenario (scenario_id, tenant_id, code, kind, version_no)
      VALUES (${sql`${foreignScenario}::uuid`}, ${sql`${foreignTenant}::uuid`}, 'PLAN', 'PLAN', 1)
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO template (template_id, tenant_id, code, name)
      VALUES (${sql`${foreignTemplate}::uuid`}, ${sql`${foreignTenant}::uuid`}, 'FOREIGN_TEMPLATE', 'Foreign Template')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO template_version (tv_id, template_id, tenant_id, version_no, status)
      VALUES (${sql`${foreignTemplateVersion}::uuid`}, ${sql`${foreignTemplate}::uuid`}, ${sql`${foreignTenant}::uuid`}, 1, 'DRAFT')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission (submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state)
      VALUES (${sql`${foreignSubmission}::uuid`}, ${sql`${foreignTenant}::uuid`}, ${sql`${foreignTemplateVersion}::uuid`}, ${sql`${foreignEntity}::uuid`}, ${sql`${foreignPeriod}::uuid`}, ${sql`${foreignScenario}::uuid`}, 'DRAFT')
    `.execute(testDatabase.database);

    const context = await contextFor(SEED_IDS.users.parent.subject, { tenant_id: foreignTenant });
    expect(context.tenantId).toBe(SEED_IDS.tenant);
    expect(context.roleCode).toBe('PARENT_APPROVER');

    const own = await new PostgresSubmissionRepositoryFactory(testDatabase.database)
      .forTenant(context.tenantId)
      .getSubmissionSummary(SEED_IDS.submissions.unitA);
    const foreign = await new PostgresSubmissionRepositoryFactory(testDatabase.database)
      .forTenant(context.tenantId)
      .getSubmissionSummary(foreignSubmission);
    expect(own?.tenantId).toBe(SEED_IDS.tenant);
    expect(foreign).toBeUndefined();
  });

  it('rejects inactive app users as 401', async () => {
    await sql`
      UPDATE app_user SET is_active = FALSE
       WHERE external_subject = ${SEED_IDS.users.unitB.subject}
         AND tenant_id = ${sql`${SEED_IDS.tenant}::uuid`}
    `.execute(testDatabase.database);
    try {
      const request: KeycloakContextRequest = {
        method: 'GET',
        url: '/submissions',
        headers: { authorization: `Bearer ${await signedToken(SEED_IDS.users.unitB.subject)}` },
      };
      const result: TestResponse = {
        body: '',
        setHeader: () => undefined,
        end: (body = '') => { result.body = body; },
      };
      let nextCalls = 0;
      await keycloakContextMiddleware(adapter())(request, result, () => { nextCalls += 1; });
      expect(nextCalls).toBe(0);
      expect(result.statusCode).toBe(401);
    } finally {
      await sql`
        UPDATE app_user SET is_active = TRUE
         WHERE external_subject = ${SEED_IDS.users.unitB.subject}
           AND tenant_id = ${sql`${SEED_IDS.tenant}::uuid`}
      `.execute(testDatabase.database);
    }
  });

  it('lets the parent refresh consolidation while a child token is refused', async () => {
    const child = await contextFor(SEED_IDS.users.unitC.subject);
    await expect(application(child).refreshConsolidationInputs(SEED_IDS.submissions.consolidated))
      .rejects.toMatchObject({ code: 'UNAUTHORISED' });

    const parent = await contextFor(SEED_IDS.users.parent.subject);
    const result = await application(parent).refreshConsolidationInputs(SEED_IDS.submissions.consolidated);
    expect(result.consolidation.included.map((item) => item.entityCode)).toEqual(['UNIT_C']);
  });
});
