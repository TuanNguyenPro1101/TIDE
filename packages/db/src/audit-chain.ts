import { createHash } from 'node:crypto';

import { sql } from 'kysely';

import { createDatabase } from './database';

/**
 * D13 — verify the audit chain by following its links, not its sequence.
 *
 * `audit_log.seq` is `BIGSERIAL`, so an explicit value is legal and the
 * application role holds both `INSERT` and `USAGE` on the sequence. A verifier
 * that walks `ORDER BY seq` therefore walks in an order **the writer chose**,
 * and `GENERATED ALWAYS AS IDENTITY` does not close that: PostgreSQL allows
 * `OVERRIDING SYSTEM VALUE` to anyone who may insert at all.
 *
 * The chain is already a linked list — `prev_hash` names a predecessor by its
 * `entry_hash` — so verifying it as one removes the writer's control over the
 * walk order without touching the schema. It also detects strictly more:
 *
 *   * an entry whose predecessor does not exist,
 *   * two entries claiming the same predecessor — a **fork**, which is what a
 *     concurrent insert produces when the advisory lock in `0007` is missing,
 *   * entries not reachable from the head at all,
 *   * more than one head, or none.
 *
 * A separate result, deliberately: an entry whose stored `entry_hash` cannot
 * be reproduced from its own stored fields. Since `0028` the preimage renders
 * `at` through `to_char(... AT TIME ZONE 'UTC', ...)`, which depends on no
 * session setting, so for entries written after that migration this **is** a
 * finding worth acting on. For entries written before it, the old preimage
 * went through `at::text` and rendered under the writing session's `DateStyle`
 * and `TimeZone` — unreproducible and intact at the same time — so the tool
 * still refuses to call it tampering. Their *links* verify either way: a
 * predecessor is named by hash, and nothing rehashes.
 */

export interface AuditChainRow {
  readonly seq: string;
  readonly tenantId: string;
  /** `to_char(at AT TIME ZONE 'UTC', ...)` — 0028's session-independent form. */
  readonly atText: string;
  readonly actor: string;
  readonly action: string;
  readonly objectType: string;
  readonly objectId: string;
  readonly payloadText: string;
  readonly payloadHash: string;
  readonly prevHash: string;
  readonly entryHash: string;
}

export interface AuditChainFinding {
  readonly kind:
    | 'PAYLOAD_HASH_MISMATCH'
    | 'ENTRY_HASH_UNREPRODUCIBLE'
    | 'PREDECESSOR_MISSING'
    | 'FORK'
    | 'UNREACHABLE'
    | 'NO_HEAD'
    | 'MULTIPLE_HEADS'
    | 'DUPLICATE_ENTRY_HASH';
  readonly seq: string | null;
  readonly detail: string;
}

export interface AuditChainReport {
  readonly entries: number;
  readonly linked: number;
  /** Entries whose position in the link order differs from their `seq` rank. */
  readonly sequenceDisagreements: number;
  readonly findings: readonly AuditChainFinding[];
  readonly ok: boolean;
}

function entryPreimage(row: AuditChainRow): string {
  return [
    row.prevHash, row.tenantId, row.atText, row.actor,
    row.action, row.objectType, row.objectId, row.payloadHash,
  ].join('|');
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function verifyAuditChain(rows: readonly AuditChainRow[]): AuditChainReport {
  const findings: AuditChainFinding[] = [];

  const byEntryHash = new Map<string, AuditChainRow>();
  for (const row of rows) {
    const existing = byEntryHash.get(row.entryHash);
    if (existing) {
      findings.push({
        kind: 'DUPLICATE_ENTRY_HASH',
        seq: row.seq,
        detail: `entry_hash ${row.entryHash} is also held by seq ${existing.seq}`,
      });
      continue;
    }
    byEntryHash.set(row.entryHash, row);
  }

  for (const row of rows) {
    if (sha256(row.payloadText) !== row.payloadHash) {
      findings.push({ kind: 'PAYLOAD_HASH_MISMATCH', seq: row.seq, detail: 'payload does not hash to payload_hash' });
    }
    if (sha256(entryPreimage(row)) !== row.entryHash) {
      findings.push({
        kind: 'ENTRY_HASH_UNREPRODUCIBLE',
        seq: row.seq,
        detail: 'entry_hash does not reproduce from the stored fields; for an entry written before 0028 this is '
          + 'the old session-dependent preimage rather than evidence of a forged row, and the chain cannot tell you which',
      });
    }
  }

  const successors = new Map<string, AuditChainRow[]>();
  const heads: AuditChainRow[] = [];
  for (const row of rows) {
    if (row.prevHash === '') {
      heads.push(row);
      continue;
    }
    if (!byEntryHash.has(row.prevHash)) {
      findings.push({
        kind: 'PREDECESSOR_MISSING',
        seq: row.seq,
        detail: `prev_hash ${row.prevHash} matches no entry`,
      });
      continue;
    }
    const group = successors.get(row.prevHash) ?? [];
    group.push(row);
    successors.set(row.prevHash, group);
  }

  for (const [prevHash, group] of successors) {
    if (group.length > 1) {
      findings.push({
        kind: 'FORK',
        seq: group[0]!.seq,
        detail: `${group.length} entries claim predecessor ${prevHash}: seq ${group.map((row) => row.seq).join(', ')}`,
      });
    }
  }
  if (heads.length === 0 && rows.length > 0) {
    findings.push({ kind: 'NO_HEAD', seq: null, detail: 'no entry has an empty prev_hash' });
  }
  if (heads.length > 1) {
    findings.push({
      kind: 'MULTIPLE_HEADS',
      seq: null,
      detail: `${heads.length} entries have an empty prev_hash: seq ${heads.map((row) => row.seq).join(', ')}`,
    });
  }

  // The walk. Following links rather than seq is the whole point, so the walk
  // order is also what the sequence is compared against.
  const linkOrder: AuditChainRow[] = [];
  const visited = new Set<string>();
  let cursor = heads[0];
  while (cursor && !visited.has(cursor.entryHash)) {
    visited.add(cursor.entryHash);
    linkOrder.push(cursor);
    cursor = (successors.get(cursor.entryHash) ?? [])[0];
  }

  for (const row of rows) {
    if (!visited.has(row.entryHash) && !findings.some((finding) => finding.seq === row.seq)) {
      findings.push({ kind: 'UNREACHABLE', seq: row.seq, detail: 'entry is not reachable from the head' });
    }
  }

  const bySeq = [...rows].sort((left, right) => (BigInt(left.seq) < BigInt(right.seq) ? -1 : 1));
  let sequenceDisagreements = 0;
  for (const [index, row] of linkOrder.entries()) {
    if (bySeq[index]?.entryHash !== row.entryHash) sequenceDisagreements += 1;
  }

  return {
    entries: rows.length,
    linked: linkOrder.length,
    sequenceDisagreements,
    findings,
    ok: findings.length === 0 && linkOrder.length === rows.length,
  };
}

/**
 * Read the chain with the session rendering pinned.
 *
 * The pin does not make the preimage session-independent — only a migration
 * does that — but it makes *this* tool's answer reproducible, which is the
 * least a verifier can offer.
 */
export async function readAuditChain(connectionString: string): Promise<readonly AuditChainRow[]> {
  const database = createDatabase({ connectionString });
  try {
    await sql`SET TimeZone TO 'UTC'`.execute(database);
    await sql`SET DateStyle TO 'ISO, MDY'`.execute(database);
    const { rows } = await sql<{
      seq: string; tenant_id: string; at_text: string; actor: string; action: string;
      object_type: string; object_id: string; payload_text: string; payload_hash: string;
      prev_hash: string; entry_hash: string;
    }>`
      SELECT seq::text, tenant_id::text,
             to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at_text,
             actor, action, object_type,
             object_id, payload::text AS payload_text, payload_hash, prev_hash, entry_hash
        FROM audit_log
       ORDER BY seq
    `.execute(database);
    return rows.map((row) => ({
      seq: row.seq,
      tenantId: row.tenant_id,
      atText: row.at_text,
      actor: row.actor,
      action: row.action,
      objectType: row.object_type,
      objectId: row.object_id,
      payloadText: row.payload_text,
      payloadHash: row.payload_hash,
      prevHash: row.prev_hash,
      entryHash: row.entry_hash,
    }));
  } finally {
    await database.destroy();
  }
}
