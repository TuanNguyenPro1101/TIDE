import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const FIXTURE = path.join(__dirname, 'fixtures/manual-template-10x6x2.json');

describe('hand-authored template measurement', () => {
  it('records the current UUID and repetition cost without inventing a repetition mechanism', () => {
    const source = readFileSync(FIXTURE, 'utf8');
    const document = JSON.parse(source) as {
      readonly bindings: readonly Record<string, unknown>[];
    };
    const uuids = new Set(
      document.bindings.flatMap((binding) => [
        binding.bindingId,
        binding.indicatorId,
        binding.dimTupleId,
      ]),
    );
    const normalized = document.bindings.map(({ bindingId, cellRef, periodOffset, ...rest }) => (
      JSON.stringify(rest)
    ));
    const exactRepetitions = document.bindings.length - new Set(normalized).size;

    expect(document.bindings).toHaveLength(120);
    expect(uuids.size).toBe(131);
    expect(source.match(/\n/g)?.length ?? 0).toBe(276);
    expect(exactRepetitions).toBe(110);
  });
});
