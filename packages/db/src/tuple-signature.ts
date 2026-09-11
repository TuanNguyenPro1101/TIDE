/**
 * D43 — the tuple signature is the identity of an open dimensional coordinate.
 * Keep this format in one place: changing it re-ids every tuple interned after
 * the change and requires a data migration of existing signatures.
 */

export interface TupleSignaturePair {
  readonly dimensionId: string;
  readonly memberId: string;
}

export interface TupleSignature {
  readonly signature: string;
  readonly arity: number;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(value: string, label: string): string {
  if (!UUID_PATTERN.test(value)) {
    throw new Error(`${label} must be a UUID.`);
  }
  return value.toLowerCase();
}

/** Return the canonical identity for a set of dimension/member pairs. */
export function tupleSignature(pairs: readonly TupleSignaturePair[]): TupleSignature {
  const normalized = pairs.map(({ dimensionId, memberId }) => ({
    dimensionId: assertUuid(dimensionId, 'dimensionId'),
    memberId: assertUuid(memberId, 'memberId'),
  }));
  const dimensions = new Set<string>();
  for (const pair of normalized) {
    if (dimensions.has(pair.dimensionId)) {
      throw new Error(`tuple signature has a duplicate dimension: ${pair.dimensionId}`);
    }
    dimensions.add(pair.dimensionId);
  }
  normalized.sort((left, right) => left.dimensionId.localeCompare(right.dimensionId));
  return {
    signature: normalized.map(({ dimensionId, memberId }) => `${dimensionId}:${memberId}`).join('|'),
    arity: normalized.length,
  };
}
