import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { BindingRecord, BindingResolution } from '../../src/binding/types';
import { PostgresBindingRepository } from '../../src/data/binding.repository';
import {
  canonicalBindingIdAliases,
  canonicalJson,
  canonicalResolution,
  canonicalSha256,
  captureCompiledResolution,
  sha256,
  type ResolveBindingsInput,
} from './resolve-bindings.measurement-support';

export const F43_BASELINE_DIRECTORY = path.resolve(__dirname, '../../../../founder docs/F43-baseline');

export type F43ResolverBaseline = {
  readonly schemaVersion: 1;
  readonly diagnostic: 'F43';
  readonly sourceRevision: string;
  readonly caseName: 'cashflow' | 'debt-plan';
  readonly templateVersionId: string;
  readonly bindingCount: number;
  readonly states: Readonly<Record<'unanalysed' | 'analysed', {
    readonly statisticsState?: 'unanalysed' | 'analysed';
    readonly compiledSqlSha256: string;
    readonly canonicalParametersSha256: string;
    readonly canonicalResolutionSha256: string;
    readonly resolution: { readonly facts: readonly unknown[]; readonly periods: readonly unknown[] };
  }>>;
};

export type F43ResolverCapture = F43ResolverBaseline['states']['unanalysed'];

function normaliseParameters(value: unknown, aliases: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') {
    const alias = aliases.get(value);
    if (alias) return alias;
    try {
      return normaliseParameters(JSON.parse(value) as unknown, aliases);
    } catch {
      return value;
    }
  }
  if (Array.isArray(value)) return value.map((child) => normaliseParameters(child, aliases));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, normaliseParameters(child, aliases)]));
  }
  return value;
}

export async function captureResolverBaseline(
  database: import('@tide/db').TideDatabase,
  input: ResolveBindingsInput,
): Promise<F43ResolverCapture> {
  const compiled = await captureCompiledResolution(database, input);
  const repository = PostgresBindingRepository.fromDatabase(database, input.tenantId);
  const resolution = await repository.resolveBindings(input);
  const aliases = canonicalBindingIdAliases(input.bindings);
  const canonical = canonicalResolution(resolution, aliases);
  return {
    compiledSqlSha256: sha256(compiled.sql),
    canonicalParametersSha256: canonicalSha256(normaliseParameters(compiled.parameters, aliases)),
    canonicalResolutionSha256: sha256(canonical),
    resolution: JSON.parse(canonical) as { readonly facts: readonly unknown[]; readonly periods: readonly unknown[] },
  };
}

export function baselinePath(caseName: F43ResolverBaseline['caseName']): string {
  return path.join(F43_BASELINE_DIRECTORY, `${caseName}.json`);
}

export function writeResolverBaseline(baseline: F43ResolverBaseline): void {
  writeFileSync(baselinePath(baseline.caseName), `${JSON.stringify(baseline, null, 2)}\n`, 'utf8');
}

export function readResolverBaseline(caseName: F43ResolverBaseline['caseName']): F43ResolverBaseline {
  return JSON.parse(readFileSync(baselinePath(caseName), 'utf8')) as F43ResolverBaseline;
}

export function assertResolverBaseline(
  baseline: F43ResolverBaseline,
  observed: F43ResolverBaseline,
): void {
  if (baseline.caseName !== observed.caseName
    || baseline.templateVersionId !== observed.templateVersionId
    || baseline.bindingCount !== observed.bindingCount) {
    throw new Error(`F43 ${baseline.caseName} input identity diverged: ${canonicalJson({ baseline, observed })}`);
  }
  for (const state of ['unanalysed', 'analysed'] as const) {
    const expected = baseline.states[state];
    const actual = observed.states[state];
    if (expected.canonicalParametersSha256 !== actual.canonicalParametersSha256
      || expected.canonicalResolutionSha256 !== actual.canonicalResolutionSha256
      || (expected.statisticsState !== undefined && expected.statisticsState !== actual.statisticsState)
      || canonicalJson(expected.resolution) !== canonicalJson(actual.resolution)) {
      throw new Error(`F43 ${baseline.caseName}/${state} baseline mismatch: ${canonicalJson({ expected, actual })}`);
    }
  }
}

export function assertResolverSourceIdentity(
  baseline: F43ResolverBaseline,
  observed: F43ResolverBaseline,
): void {
  for (const state of ['unanalysed', 'analysed'] as const) {
    const expected = baseline.states[state].compiledSqlSha256;
    const actual = observed.states[state].compiledSqlSha256;
    if (expected !== actual) {
      throw new Error(`F43 ${baseline.caseName}/${state} source identity mismatch: expected ${expected}, got ${actual}.`);
    }
  }
}

export function canonicalResult(result: BindingResolution, bindings: readonly BindingRecord[]): string {
  return canonicalResolution(result, canonicalBindingIdAliases(bindings));
}
