import { createHash } from 'node:crypto';

import { afterEach, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { SEED_IDS } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { publishDemoWorkbook } from '../src/demo/publish';
import { createTestDatabase, type TestDatabase } from './support/test-database';

interface AuditRow {
  readonly tenant_id: string;
  readonly at_text: string;
  readonly actor: string;
  readonly action: string;
  readonly object_type: string;
  readonly object_id: string;
  readonly payload_text: string;
  readonly payload_hash: string;
  readonly prev_hash: string;
  readonly entry_hash: string;
}

async function auditRows(testDatabase: TestDatabase): Promise<AuditRow[]> {
  const { rows } = await sql<AuditRow>`
    SELECT tenant_id::text, to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at_text, actor, action, object_type, object_id,
           payload::text AS payload_text, payload_hash, prev_hash, entry_hash
      FROM audit_log
     WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
     ORDER BY seq
  `.execute(testDatabase.database);
  return rows;
}

function expectChain(rows: readonly AuditRow[]): void {
  let previous = '';
  for (const row of rows) {
    expect(row.prev_hash).toBe(previous);
    const payloadHash = createHash('sha256').update(row.payload_text, 'utf8').digest('hex');
    expect(row.payload_hash).toBe(payloadHash);
    const entryHash = createHash('sha256')
      .update([
        row.prev_hash,
        row.tenant_id,
        row.at_text,
        row.actor,
        row.action,
        row.object_type,
        row.object_id,
        row.payload_hash,
      ].join('|'), 'utf8')
      .digest('hex');
    expect(row.entry_hash).toBe(entryHash);
    previous = row.entry_hash;
  }
}

describe('seeded audit history against PostgreSQL', () => {
  const fixtures: TestDatabase[] = [];

  afterEach(async () => {
    while (fixtures.length > 0) {
      await fixtures.pop()!.cleanup();
    }
  });

  it('records the seed actions and template publish with identical hashes in two clean databases', async () => {
    const first = await createTestDatabase();
    fixtures.push(first);
    await publishDemoWorkbook(first.database, new InMemoryWorkbookFileStore());

    const second = await createTestDatabase();
    fixtures.push(second);
    await publishDemoWorkbook(second.database, new InMemoryWorkbookFileStore());

    const firstRows = await auditRows(first);
    const secondRows = await auditRows(second);
    expect(firstRows.map((row) => row.action)).toEqual([
      'SUBMISSION_RETURNED',
      'SUBMISSION_APPROVED',
      'TEMPLATE_PUBLISHED',
    ]);
    expect(firstRows.map((row) => row.entry_hash)).toEqual(secondRows.map((row) => row.entry_hash));
    expect(firstRows.at(-1)).toMatchObject({
      actor: 'seed-demo',
      object_type: 'template_version',
      object_id: SEED_IDS.templateVersion,
    });
    expectChain(firstRows);
    expectChain(secondRows);
  }, 60_000);
});
