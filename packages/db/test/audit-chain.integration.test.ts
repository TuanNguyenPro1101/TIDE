import path from 'node:path';

import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createHash } from 'node:crypto';

import { readAuditChain, verifyAuditChain } from '../src/audit-chain';
import { loadMigrations, rollbackMigrations, runMigrations } from '../src/migrate';
import { resetTestDatabase, testConnectionString, testPool } from './support/database';

const migrationDirectory = path.join(__dirname, '../migrations');

/**
 * The cross-check the unit tests cannot make.
 *
 * `audit-chain.test.ts` builds its rows in JavaScript, so at best it proves the
 * verifier agrees with a preimage written twice in the same language. These
 * rows are written by the **trigger in `0007_audit.sql`**, so a verifier that
 * accepts them has reproduced PostgreSQL's own hashes — and if the two ever
 * drift apart, this is the file that says so.
 */
describe('D13 — the verifier reproduces the hashes PostgreSQL wrote', () => {
  let pool: Pool;
  let tenantId: string;

  beforeAll(async () => {
    await resetTestDatabase();
    await runMigrations({ connectionString: testConnectionString(), migrationDirectory });
    pool = testPool();
    const { rows: [tenant] } = await pool.query<{ tenant_id: string }>(
      `INSERT INTO tenant (code, name) VALUES ('AUDIT', 'Audit chain tenant') RETURNING tenant_id`,
    );
    tenantId = tenant!.tenant_id;
    for (const index of [1, 2, 3, 4, 5]) {
      await pool.query(
        `INSERT INTO audit_log (tenant_id, actor, action, object_type, object_id, payload)
         VALUES ($1, $2, 'CHAIN_PROBE', 'probe', $3, $4::jsonb)`,
        [tenantId, `actor-${index}`, `object-${index}`, JSON.stringify({ index })],
      );
    }
  }, 120_000);

  afterAll(async () => {
    await pool?.end();
  });

  it('accepts the chain the trigger produced', async () => {
    const report = verifyAuditChain(await readAuditChain(testConnectionString()));
    expect(report.findings).toEqual([]);
    expect(report).toMatchObject({ ok: true, entries: 5, linked: 5, sequenceDisagreements: 0 });
  }, 60_000);

  // D13's open path, run as the credential the API actually holds. `seq` is
  // BIGSERIAL and `0008` grants tide_app both INSERT on the table and USAGE on
  // the sequence, so the writer may choose where its row lands in a
  // seq-ordered walk. `GENERATED ALWAYS AS IDENTITY` would not close this:
  // PostgreSQL allows OVERRIDING SYSTEM VALUE to anyone who may insert.
  it('stays intact when the application role chooses the sequence, and says so', async () => {
    await pool.query(`SET ROLE tide_app`);
    try {
      await pool.query(
        `INSERT INTO audit_log (seq, tenant_id, actor, action, object_type, object_id, payload)
         VALUES (0, $1, 'sequence-chooser', 'CHAIN_PROBE', 'probe', 'object-0', '{}'::jsonb)`,
        [tenantId],
      );
    } finally {
      await pool.query(`RESET ROLE`);
    }

    const report = verifyAuditChain(await readAuditChain(testConnectionString()));
    // Following the links, nothing is broken: the row's prev_hash is the real
    // tail and every hash reproduces. Following `seq`, this row now appears
    // first and the chain reads as broken from its second entry onwards.
    expect(report.ok).toBe(true);
    expect(report.entries).toBe(6);
    expect(report.linked).toBe(6);
    // The signal. Nothing in the product ever supplies `seq`, so any
    // disagreement at all means somebody wrote one by hand.
    expect(report.sequenceDisagreements).toBeGreaterThan(0);
  }, 60_000);
  // D13's first open path, and the proof that 0028 closed it.
  //
  // Both halves run against the same row set. Under 0028's preimage two very
  // different session configurations render `at` identically, so the stored
  // hash reproduces from either. Under 0007's preimage — restored here by
  // rolling the migration back — the same two sessions render the same
  // instant differently, which is why the chain could not be verified across
  // sessions and why an honest row and a forged one were indistinguishable.
  const SESSIONS = [
    { timeZone: 'UTC', dateStyle: 'ISO, MDY' },
    { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'SQL, DMY' },
  ] as const;

  async function renderedAt(projection: string): Promise<string[]> {
    const rendered: string[] = [];
    for (const session of SESSIONS) {
      await pool.query(`SET TimeZone TO '${session.timeZone}'`);
      await pool.query(`SET DateStyle TO '${session.dateStyle}'`);
      const { rows } = await pool.query<{ at_text: string }>(
        `SELECT ${projection} AS at_text FROM audit_log ORDER BY seq DESC LIMIT 1`,
      );
      rendered.push(rows[0]!.at_text);
    }
    await pool.query(`SET TimeZone TO 'UTC'`);
    await pool.query(`SET DateStyle TO 'ISO, MDY'`);
    return rendered;
  }

  it('reproduces the same hash from two sessions, which 0007 could not', async () => {
    const { rows: [stored] } = await pool.query<{
      tenant_id: string; actor: string; action: string; object_type: string;
      object_id: string; payload_hash: string; prev_hash: string; entry_hash: string;
    }>(
      `SELECT tenant_id::text, actor, action, object_type, object_id, payload_hash, prev_hash, entry_hash
         FROM audit_log ORDER BY seq DESC LIMIT 1`,
    );

    const modern = await renderedAt(`to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`);
    expect(new Set(modern).size).toBe(1);
    for (const atText of modern) {
      const preimage = [
        stored!.prev_hash, stored!.tenant_id, atText, stored!.actor,
        stored!.action, stored!.object_type, stored!.object_id, stored!.payload_hash,
      ].join('|');
      expect(createHash('sha256').update(preimage, 'utf8').digest('hex')).toBe(stored!.entry_hash);
    }

    // The defect itself, measured rather than described: the rendering 0007
    // hashed differs between the two sessions, so no verifier could have
    // reproduced an entry without knowing how the writer's session was set.
    const legacy = await renderedAt('at::text');
    expect(new Set(legacy).size).toBe(2);
  }, 60_000);

  it('restores the session-dependent preimage when 0028 is rolled back', async () => {
    // 0028 is the migration under test. A fixed step count silently retargets
    // whatever migration is newest once one lands after 0028, so roll back
    // exactly as far as 0028 — including any later migrations, which are
    // unrelated to audit_log and re-applied in the finally below.
    const migrations = await loadMigrations(migrationDirectory);
    const stepsTo0028 = migrations.length
      - migrations.findIndex((migration) => migration.version === '0028_audit_preimage_is_session_independent');
    await rollbackMigrations({ connectionString: testConnectionString(), migrationDirectory, steps: stepsTo0028 });
    try {
      await pool.query(
        `INSERT INTO audit_log (tenant_id, actor, action, object_type, object_id, payload)
         VALUES ($1, 'legacy-writer', 'CHAIN_PROBE', 'probe', 'legacy', '{}'::jsonb)`,
        [tenantId],
      );
      // Written by 0007's function, so the new reader cannot reproduce it —
      // and the tool reports that as unreproducible rather than as tampering,
      // which is the distinction the whole design turns on.
      const report = verifyAuditChain(await readAuditChain(testConnectionString()));
      expect(report.findings.map((finding) => finding.kind)).toContain('ENTRY_HASH_UNREPRODUCIBLE');
      expect(report.findings.find((finding) => finding.kind === 'ENTRY_HASH_UNREPRODUCIBLE')?.detail)
        .toMatch(/cannot tell you which/u);
    } finally {
      await runMigrations({ connectionString: testConnectionString(), migrationDirectory });
    }
  }, 120_000);
});
