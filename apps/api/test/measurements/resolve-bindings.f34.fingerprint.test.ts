import { describe, expect, it } from 'vitest';

import {
  structuralFingerprintV1,
  structuralFingerprintV2,
  type ExplainNode,
} from './resolve-bindings.measurement-support';

function plan(): ExplainNode {
  return {
    'Node Type': 'Index Scan',
    'Index Name': 'binding_lookup',
    'Index Cond': "(binding_id = '00000000-0000-4000-8000-00000000f401'::uuid)",
    'Plan Rows': 101,
    'Actual Rows': 101,
    'Actual Total Time': 1.25,
    'Shared Hit Blocks': 4,
    Plans: [{
      'Node Type': 'Sort',
      'Sort Key': [
        "(binding_id = '00000000-0000-4000-8000-00000000f401'::uuid)",
        { expression: "(at = '2026-08-26 05:54:08.664+00')", nested: ["(state = 'READY')", '(amount = 123.45)'] },
      ],
      'Plan Rows': 101,
    }],
  };
}

describe('F34 structural fingerprints', () => {
  it('preserves the F31 V1 contract for retained structure and runtime measurements', () => {
    const original = plan();
    const retainedMutation: ExplainNode = {
      ...original,
      'Index Name': 'different_binding_lookup',
    };
    const timingMutation: ExplainNode = {
      ...original,
      'Actual Total Time': 99.99,
      'Shared Hit Blocks': 999,
      'Plan Rows': 999,
    };

    expect(structuralFingerprintV1(retainedMutation)).not.toBe(structuralFingerprintV1(original));
    expect(structuralFingerprintV1(timingMutation)).toBe(structuralFingerprintV1(original));
  });

  it('normalizes literals recursively in retained arrays while preserving real structure', () => {
    const original = plan();
    const literalMutation: ExplainNode = {
      ...original,
      Plans: [{
        ...original.Plans![0],
        'Sort Key': [
          "(binding_id = '11111111-1111-4111-8111-111111111111'::uuid)",
          { expression: "(at = '2099-12-31 23:59:59.999+00')", nested: ["(state = 'BLOCKED')", '(amount = -987.65)'] },
        ],
      }],
    };
    const retainedMutation: ExplainNode = {
      ...original,
      'Index Name': 'different_binding_lookup',
    };

    expect(structuralFingerprintV2(literalMutation)).toBe(structuralFingerprintV2(original));
    expect(structuralFingerprintV1(literalMutation)).not.toBe(structuralFingerprintV1(original));
    expect(structuralFingerprintV2(retainedMutation)).not.toBe(structuralFingerprintV2(original));
  });
});
