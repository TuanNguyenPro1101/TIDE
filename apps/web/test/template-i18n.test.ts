import { describe, expect, it } from 'vitest';

import { resources } from '../src/i18n';

const publishMessageKeys = [
  'aggMethodUnsupported',
  'bandOverlap',
  'bindingAddressDuplicate',
  'bindingAddressInvalid',
  'bindingCellMissing',
  'componentKeyInvalid',
  'componentMissing',
  'componentPairInvalid',
  'componentUnregistered',
  'factOwnerCoordinateInvalid',
  'indicatorMissing',
  'inputModeMismatch',
  'multiplePlatformCallsInCell',
  'platformFunctionUnsupported',
  'writeDerivedOnly',
  'writeFormulaCell',
  'writeSourceInvalid',
  'writeSystemIndicator',
] as const;

const materialiseMessageKeys = [
  'aggMethodUnsupported',
  'bindingAddressInvalid',
  'bindingCellMissing',
  'factCoarserThanRequest',
  'multipleCurrencies',
  'periodOffsetOutOfRange',
  'platformArgumentInvalid',
  'platformFunctionUnknown',
  'platformValueError',
  'platformValueMissing',
] as const;

describe('template issue messages', () => {
  it('has Vietnamese i18n text for every publish and materialise issue key', () => {
    const binding = resources.vi.translation.binding;
    for (const key of publishMessageKeys) {
      expect(binding.publish[key], key).toEqual(expect.any(String));
      expect(binding.publish[key], key).not.toBe(`binding.publish.${key}`);
    }
    for (const key of materialiseMessageKeys) {
      expect(binding.materialise[key], key).toEqual(expect.any(String));
      expect(binding.materialise[key], key).not.toBe(`binding.materialise.${key}`);
    }
  });
});
