import { describe, expect, it } from 'vitest';

import { structuralFingerprint, type ExplainNode } from './resolve-bindings.measurement-support';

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
      'Sort Key': ['binding_id'],
      'Plan Rows': 101,
    }],
  };
}

describe('F34 structural fingerprint', () => {
  it('changes for retained structure and ignores runtime measurements', () => {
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

    expect(structuralFingerprint(retainedMutation)).not.toBe(structuralFingerprint(original));
    expect(structuralFingerprint(timingMutation)).toBe(structuralFingerprint(original));
  });
});
