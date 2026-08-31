import { readFileSync } from 'node:fs';
import path from 'node:path';

import { PostgresBindingRepository } from '../../src/data/binding.repository';
import {
  pooledExecutor,
  runEqualityMatrix,
  transactionExecutor,
  type EqualityMatrix,
} from './resolve-bindings.equality-cases';
import { afterEach, describe, expect, it, vi } from 'vitest';

const scalarBaselinePath = path.join(__dirname, 'resolve-bindings.equality.baseline.json');
const batchBaselinePath = path.join(__dirname, 'resolve-bindings.batch-equality.baseline.json');
const scalarBaseline = JSON.parse(readFileSync(scalarBaselinePath, 'utf8')) as EqualityMatrix['cases'];
const batchBaseline = JSON.parse(readFileSync(batchBaselinePath, 'utf8')) as EqualityMatrix['batchCases'];

afterEach(() => {
  vi.restoreAllMocks();
});

function assertBaseline(executorName: string, actual: EqualityMatrix): void {
  const scalarComparable = JSON.parse(JSON.stringify(actual.cases)) as EqualityMatrix['cases'];
  const batchComparable = JSON.parse(JSON.stringify(actual.batchCases)) as EqualityMatrix['batchCases'];
  expect(scalarComparable, `${executorName} scalar equality`).toEqual(scalarBaseline);
  expect(batchComparable, `${executorName} batch equality`).toEqual(batchBaseline);
}

describe('F48 resolver equality guard', () => {
  it('checks the pooled database executor against both committed baselines', async () => {
    const fromDatabase = vi.spyOn(PostgresBindingRepository, 'fromDatabase');
    const fromTransaction = vi.spyOn(PostgresBindingRepository, 'fromTransaction');

    const actual = await runEqualityMatrix(pooledExecutor);
    assertBaseline('pooled database', actual);

    expect(fromDatabase, 'pooled database executor must use fromDatabase (one setup call plus the executor call)').toHaveBeenCalledTimes(2);
    expect(fromTransaction, 'pooled database executor must not use fromTransaction').not.toHaveBeenCalled();
  });

  it('checks the production-shaped default-isolation transaction executor against both committed baselines', async () => {
    const fromDatabase = vi.spyOn(PostgresBindingRepository, 'fromDatabase');
    const fromTransaction = vi.spyOn(PostgresBindingRepository, 'fromTransaction');

    const actual = await runEqualityMatrix(transactionExecutor);
    assertBaseline('default-isolation transaction', actual);

    expect(fromTransaction, 'default-isolation transaction executor must use fromTransaction').toHaveBeenCalledTimes(1);
    expect(fromDatabase, 'default-isolation transaction executor must only see the setup call').toHaveBeenCalledTimes(1);
  });
});
