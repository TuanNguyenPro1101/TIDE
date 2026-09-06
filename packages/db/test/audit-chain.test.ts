import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { verifyAuditChain, type AuditChainRow } from '../src/audit-chain';

/**
 * The preimage is written out here rather than imported, on purpose. A test
 * that builds its expectation with the function under test asserts only that
 * the function agrees with itself. The cross-check that the shape below is the
 * one PostgreSQL's trigger actually produces is the integration test beside
 * this file, which reads rows the trigger wrote.
 */
function link(row: Omit<AuditChainRow, 'payloadHash' | 'entryHash'>): AuditChainRow {
  const payloadHash = createHash('sha256').update(row.payloadText, 'utf8').digest('hex');
  const entryHash = createHash('sha256').update(
    `${row.prevHash}|${row.tenantId}|${row.atText}|${row.actor}|${row.action}|${row.objectType}|${row.objectId}|${payloadHash}`,
    'utf8',
  ).digest('hex');
  return { ...row, payloadHash, entryHash };
}

const TENANT = '00000000-0000-4000-8000-000000000001';

function entry(seq: number, prevHash: string, actor: string): AuditChainRow {
  return link({
    seq: String(seq),
    tenantId: TENANT,
    atText: `2026-09-06T09:0${seq}:00.000000Z`,
    actor,
    action: 'TEST',
    objectType: 'thing',
    objectId: `object-${seq}`,
    payloadText: '{}',
    prevHash,
  });
}

function chainOf(count: number): AuditChainRow[] {
  const rows: AuditChainRow[] = [];
  let previous = '';
  for (let index = 1; index <= count; index += 1) {
    const row = entry(index, previous, `actor-${index}`);
    rows.push(row);
    previous = row.entryHash;
  }
  return rows;
}

describe('D13 — verifying the audit chain by its links', () => {
  it('accepts an unbroken chain and reports no disagreement with the sequence', () => {
    const report = verifyAuditChain(chainOf(4));
    expect(report).toMatchObject({ ok: true, entries: 4, linked: 4, sequenceDisagreements: 0 });
    expect(report.findings).toEqual([]);
  });

  it('accepts an empty table rather than inventing a missing head', () => {
    expect(verifyAuditChain([])).toMatchObject({ ok: true, entries: 0, linked: 0 });
  });

  // What a concurrent insert produces when `pg_advisory_xact_lock` is absent:
  // two entries reading the same committed predecessor. Walking by `seq` sees
  // nothing wrong with the second one's hash — it is correct for its own
  // preimage — which is why F66 exists and why this is a structural check.
  it('reports a fork when two entries claim the same predecessor', () => {
    const rows = chainOf(2);
    const forked = entry(3, rows[0]!.entryHash, 'forked-actor');
    const report = verifyAuditChain([...rows, forked]);
    expect(report.ok).toBe(false);
    expect(report.findings.map((finding) => finding.kind)).toContain('FORK');
    expect(report.findings.find((finding) => finding.kind === 'FORK')?.detail)
      .toMatch(/2 entries claim predecessor/u);
  });

  it('reports an entry whose predecessor does not exist', () => {
    const rows = chainOf(3);
    const orphaned = { ...rows[2]!, prevHash: 'f'.repeat(64) };
    const report = verifyAuditChain([rows[0]!, rows[1]!, orphaned]);
    expect(report.ok).toBe(false);
    expect(report.findings.map((finding) => finding.kind)).toContain('PREDECESSOR_MISSING');
  });

  it('reports a deletion from the middle as an unreachable tail', () => {
    const rows = chainOf(4);
    const report = verifyAuditChain([rows[0]!, rows[1]!, rows[3]!]);
    expect(report.ok).toBe(false);
    expect(report.findings.map((finding) => finding.kind)).toContain('PREDECESSOR_MISSING');
    expect(report.linked).toBe(2);
  });

  it('reports more than one head', () => {
    const rows = chainOf(2);
    const secondHead = entry(9, '', 'second-head');
    const report = verifyAuditChain([...rows, secondHead]);
    expect(report.ok).toBe(false);
    expect(report.findings.map((finding) => finding.kind)).toContain('MULTIPLE_HEADS');
  });

  it('reports an entry that does not reproduce from its own stored fields', () => {
    const rows = chainOf(2);
    const tampered = { ...rows[1]!, actor: 'someone-else' };
    const report = verifyAuditChain([rows[0]!, tampered]);
    expect(report.ok).toBe(false);
    const finding = report.findings.find((candidate) => candidate.kind === 'ENTRY_HASH_UNREPRODUCIBLE');
    expect(finding).toBeDefined();
    // The tool must not call this tampering. `at::text` renders through the
    // writing session's DateStyle and TimeZone, and nothing pins either, so an
    // honest row written under different settings is indistinguishable from a
    // forged one until the preimage is repaired.
    expect(finding?.detail).toMatch(/cannot tell you which/u);
  });

  // D13's second open path. `seq` is BIGSERIAL, so the writer may choose it,
  // and a verifier walking `ORDER BY seq` walks in the order the writer chose.
  // Following the links instead: the chain is intact **and** the tool says the
  // sequence disagrees with it, which is the signal that somebody supplied a
  // seq by hand.
  it('stays intact when the writer chooses the sequence, and says the sequence disagrees', () => {
    const rows = chainOf(3);
    const resequenced = [{ ...rows[2]!, seq: '0' }, rows[0]!, rows[1]!];
    const report = verifyAuditChain(resequenced);
    expect(report.ok).toBe(true);
    expect(report.linked).toBe(3);
    expect(report.sequenceDisagreements).toBeGreaterThan(0);
  });
});
