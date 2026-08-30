import { describe, expect, it } from 'vitest';

import {
  assertResolverWorkloadIdentity,
  type ResolverWorkloadIdentity,
} from './resolve-bindings.f44.workload-control';

const identity: ResolverWorkloadIdentity = {
  compiledSqlSha256: 'a'.repeat(64),
  canonicalParametersSha256: 'b'.repeat(64),
  canonicalBindingPayloadSha256: 'c'.repeat(64),
  templateVersionId: '00000000-0000-4000-8000-000000000802',
  bindings: 101,
};

describe('F44 workload identity control', () => {
  it('rejects a different binding payload through the same compiled SQL', () => {
    const alteredBindingPayload = {
      ...identity,
      canonicalParametersSha256: 'd'.repeat(64),
      canonicalBindingPayloadSha256: 'e'.repeat(64),
    };
    expect(alteredBindingPayload.compiledSqlSha256).toBe(identity.compiledSqlSha256);
    expect(() => assertResolverWorkloadIdentity(identity, alteredBindingPayload)).toThrow(
      'canonicalParametersSha256',
    );
  });

  it('accepts the restored workload identity', () => {
    expect(() => assertResolverWorkloadIdentity(identity, { ...identity })).not.toThrow();
  });
});
