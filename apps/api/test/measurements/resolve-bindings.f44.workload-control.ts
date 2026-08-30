export type ResolverWorkloadIdentity = {
  readonly compiledSqlSha256: string;
  readonly canonicalParametersSha256: string;
  readonly canonicalBindingPayloadSha256: string;
  readonly templateVersionId: string;
  readonly bindings: number;
};

export function assertResolverWorkloadIdentity(
  expected: ResolverWorkloadIdentity,
  observed: ResolverWorkloadIdentity,
): void {
  const fields: readonly (keyof ResolverWorkloadIdentity)[] = [
    'compiledSqlSha256',
    'canonicalParametersSha256',
    'canonicalBindingPayloadSha256',
    'templateVersionId',
    'bindings',
  ];
  for (const field of fields) {
    if (expected[field] !== observed[field]) {
      throw new Error(`Resolver workload identity mismatch for ${field}.`);
    }
  }
}
