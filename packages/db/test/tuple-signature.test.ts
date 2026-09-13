import { describe, expect, it } from 'vitest';

import { tupleSignature } from '../src/tuple-signature';

describe('D43 tuple signature', () => {
  it('pins the crossed pair identity and preserves pair ordering', () => {
    const pairs = [
      {
        dimensionId: 'BBBBBBBB-0000-4000-8000-000000000002',
        memberId: 'cccccccc-0000-4000-8000-000000000003',
      },
      {
        dimensionId: 'aaaaaaaa-0000-4000-8000-000000000001',
        memberId: 'DDDDDDDD-0000-4000-8000-000000000004',
      },
    ];

    expect(tupleSignature(pairs)).toEqual({
      signature: 'aaaaaaaa-0000-4000-8000-000000000001:dddddddd-0000-4000-8000-000000000004'
        + '|bbbbbbbb-0000-4000-8000-000000000002:cccccccc-0000-4000-8000-000000000003',
      arity: 2,
    });
    expect(tupleSignature([...pairs].reverse())).toEqual(tupleSignature(pairs));
  });

  it('represents the empty coordinate explicitly', () => {
    expect(tupleSignature([])).toEqual({ signature: '', arity: 0 });
  });

  it('rejects duplicate dimensions before lower-casing and rejects non-UUID ids', () => {
    expect(() => tupleSignature([
      {
        dimensionId: 'aaaaaaaa-0000-4000-8000-000000000001',
        memberId: 'bbbbbbbb-0000-4000-8000-000000000002',
      },
      {
        dimensionId: 'AAAAAAAA-0000-4000-8000-000000000001',
        memberId: 'cccccccc-0000-4000-8000-000000000003',
      },
    ])).toThrow('duplicate dimension');

    expect(() => tupleSignature([{
      dimensionId: 'not-a-uuid',
      memberId: 'bbbbbbbb-0000-4000-8000-000000000002',
    }])).toThrow('UUID');
  });
});
