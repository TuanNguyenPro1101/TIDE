import { describe, expect, it } from 'vitest';

import type { JsonLogger } from '../src/json.logger';
import { RenderDriftVerifier } from '../src/submission/render-drift.service';
import type { SubmissionRepositoryFactory, TenantSubmissionRepository } from '../src/submission/types';

/**
 * The nightly verifier walks every tenant. Until 2026-09-07 that loop had no
 * per-tenant boundary, so one tenant throwing abandoned every tenant after it
 * in iteration order — and because the summary line is written *after* a
 * successful verify, the abandoned ones left no line at all. The night's log
 * read as a short, clean run, and nothing anywhere named the tenants that had
 * never been looked at.
 *
 * These stubs need no database: `verify()` calls `listApprovedRenders()` first,
 * so rejecting there is the whole fixture. Iteration order matters — the
 * failing tenant is deliberately in the middle, because a failure on the last
 * tenant cannot tell an isolated loop from an abandoned one.
 */
function lines() {
  const captured: { level: string; body: string }[] = [];
  const logger = {
    log: (message: unknown) => captured.push({ level: 'log', body: JSON.stringify(message) }),
    warn: (message: unknown) => captured.push({ level: 'warn', body: JSON.stringify(message) }),
    error: (message: unknown) => captured.push({ level: 'error', body: JSON.stringify(message) }),
  } as unknown as JsonLogger;
  return { captured, logger };
}

const TENANTS = ['tenant-first', 'tenant-broken', 'tenant-last'] as const;

function factory(failing: string | null): SubmissionRepositoryFactory {
  return {
    listTenantIds: async () => [...TENANTS],
    forTenant: (tenantId: string) => ({
      listApprovedRenders: async () => {
        if (failing !== null && tenantId === failing) throw new Error('file store unreachable');
        return [];
      },
    } as unknown as TenantSubmissionRepository),
  };
}

describe('the nightly render-drift verifier isolates one tenant from the rest', () => {
  it('verifies the tenants either side of a failing one, and names the one it could not reach', async () => {
    const { captured, logger } = lines();
    const verifier = new RenderDriftVerifier(
      factory('tenant-broken'),
      {} as never,
      (() => { throw new Error('the engine is never reached with no approved renders'); }) as never,
      logger,
    );

    await expect(verifier.verifyAllTenants()).rejects.toThrow(/tenant-broken/u);

    // The tenant *after* the failure is the assertion that matters: before the
    // fix it never ran, and said nothing about not running.
    const verified = captured.filter((line) => line.body.includes('render_drift_verified'));
    expect(verified).toHaveLength(2);
    expect(verified[0]!.body).toContain('tenant-first');
    expect(verified[1]!.body).toContain('tenant-last');

    // A tenant that could not be verified is an error line of its own, not a
    // gap between two log lines that a reader has to notice.
    const failures = captured.filter((line) => line.body.includes('render_drift_tenant_failed'));
    expect(failures).toHaveLength(1);
    expect(failures[0]!.level).toBe('error');
    expect(failures[0]!.body).toContain('tenant-broken');
    expect(failures[0]!.body).toContain('file store unreachable');
  });

  it('completes without throwing when every tenant is reachable', async () => {
    const { captured, logger } = lines();
    const verifier = new RenderDriftVerifier(
      factory(null),
      {} as never,
      (() => { throw new Error('the engine is never reached with no approved renders'); }) as never,
      logger,
    );

    const reports = await verifier.verifyAllTenants();
    expect(reports.map((report) => report.tenantId))
      .toEqual(['tenant-first', 'tenant-broken', 'tenant-last']);
    expect(captured.filter((line) => line.level === 'error')).toEqual([]);
  });
});
