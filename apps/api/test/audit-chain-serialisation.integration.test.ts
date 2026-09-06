import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createDatabase, SEED_IDS, type TideDatabase } from '@tide/db';

import { createTestDatabase, type TestDatabase } from './support/test-database';

/**
 * D13/F66 — the advisory lock is the only thing serialising audit inserts, and
 * nothing in the repository referred to it.
 *
 * `audit_log_chain` reads its predecessor with
 * `SELECT entry_hash FROM audit_log ORDER BY seq DESC LIMIT 1`, which under
 * READ COMMITTED sees committed rows only. Two concurrent inserts therefore
 * read the *same* predecessor and both write the same `prev_hash`: the chain
 * forks, and every later verification walks past the fork without noticing,
 * because each individual entry hash is still correct.
 *
 * `pg_advisory_xact_lock(hashtext('audit_log_chain'))` at `0007_audit.sql:37`
 * is what prevents that, and until this file existed someone could delete that
 * line and merge with the whole suite green.
 *
 * The wait is **observed in `pg_stat_activity`**, not inferred from elapsed
 * time: a test that concludes "it blocked" because something took a while
 * cannot tell a lock from a slow machine.
 *
 * What this does not cover, deliberately: `audit_log.seq` is `BIGSERIAL`, not
 * `GENERATED ALWAYS AS IDENTITY`, so an explicit `seq` is legal and can place a
 * row out of chain order. That is D13-FIX, and this fixture would stay green
 * through it.
 */

function auditInsert(actor: string) {
  return sql`
    INSERT INTO audit_log (tenant_id, actor, action, object_type, object_id, payload)
    VALUES (
      ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}, ${actor}, 'F66_CHAIN_PROBE',
      'audit_probe', ${actor}, '{}'::jsonb
    )
  `;
}

describe('D13 — concurrent audit inserts are serialised into one chain', () => {
  let testDatabase: TestDatabase;
  let holder: TideDatabase;
  let contender: TideDatabase;

  beforeEach(async () => {
    testDatabase = await createTestDatabase();
    holder = createDatabase({ connectionString: testDatabase.connectionString });
    contender = createDatabase({ connectionString: testDatabase.connectionString });
  }, 120_000);

  afterEach(async () => {
    await holder?.destroy();
    await contender?.destroy();
    await testDatabase?.cleanup();
  });

  /** Rows in `seq` order, which is the order any verifier would walk them in. */
  async function chain() {
    const { rows } = await sql<{
      seq: string;
      actor: string;
      at_text: string;
      tenant_id: string;
      action: string;
      object_type: string;
      object_id: string;
      payload_text: string;
      payload_hash: string;
      prev_hash: string;
      entry_hash: string;
    }>`
      SELECT seq::text, actor, to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at_text, tenant_id::text, action, object_type,
             object_id, payload::text AS payload_text, payload_hash, prev_hash, entry_hash
        FROM audit_log
       WHERE action = 'F66_CHAIN_PROBE'
       ORDER BY seq
    `.execute(testDatabase.database);
    return rows;
  }

  async function contenderIsWaitingOnTheAdvisoryLock(): Promise<boolean> {
    const { rows } = await sql<{ count: number }>`
      SELECT count(*)::int AS count
        FROM pg_stat_activity
       WHERE datname = current_database()
         AND wait_event_type = 'Lock'
         AND wait_event = 'advisory'
         AND state = 'active'
    `.execute(testDatabase.database);
    return (rows[0]?.count ?? 0) > 0;
  }

  it('makes the second writer wait, and the two rows form one unbroken chain', async () => {
    let released: (() => void) | undefined;
    const barrier = new Promise<void>((resolve) => { released = resolve; });

    // The holder keeps its transaction — and therefore the advisory lock —
    // open until the contender has been observed waiting for it.
    const holderTransaction = holder.transaction().execute(async (transaction) => {
      await auditInsert('f66-holder').execute(transaction);
      await barrier;
    });

    // Give the holder's INSERT time to take the lock before the contender asks
    // for it; without this the contender may simply win the race and the test
    // would prove nothing either way.
    await new Promise((resolve) => { setTimeout(resolve, 250); });
    const contenderInsert = auditInsert('f66-contender').execute(contender);

    let waiting = false;
    try {
      for (let attempt = 0; attempt < 40 && !waiting; attempt += 1) {
        waiting = await contenderIsWaitingOnTheAdvisoryLock();
        if (!waiting) await new Promise((resolve) => { setTimeout(resolve, 100); });
      }
    } finally {
      // Released here, not after the assertion: a failed assertion would
      // otherwise leave the holder's transaction open, and teardown would hang
      // on destroy() rather than report. Watched: with the lock removed from
      // 0007 the first draft of this file timed out its afterEach instead of
      // failing, which is a guard that stops reporting exactly when it fires.
      released?.();
      await holderTransaction;
      await contenderInsert;
    }
    const rows = await chain();
    expect(rows.map((row) => row.actor)).toEqual(['f66-holder', 'f66-contender']);
    // A fork is exactly two rows sharing a prev_hash, and each of them still
    // hashing correctly on its own. Assert the link, not the entry.
    expect(new Set(rows.map((row) => row.prev_hash)).size).toBe(rows.length);
    expect(rows[1]!.prev_hash).toBe(rows[0]!.entry_hash);

    for (const row of rows) {
      const payloadHash = createHash('sha256').update(row.payload_text, 'utf8').digest('hex');
      expect(row.payload_hash).toBe(payloadHash);
      expect(row.entry_hash).toBe(createHash('sha256').update([
        row.prev_hash, row.tenant_id, row.at_text, row.actor, row.action,
        row.object_type, row.object_id, row.payload_hash,
      ].join('|'), 'utf8').digest('hex'));
    }

    // Last, because it is the *mechanism* and the fork above is the defect:
    // with the lock removed both assertions fire, and the chain one says what
    // actually went wrong. Kept because the two can diverge — a contender that
    // happens to arrive after the holder commits forks nothing and still
    // proves no serialisation happened.
    expect(waiting).toBe(true);
  }, 120_000);
});
