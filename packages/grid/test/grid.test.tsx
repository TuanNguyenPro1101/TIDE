import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Grid } from '../src/Grid';
import type { GridInstance, GridProps } from '../src/types';

afterEach(() => cleanup());

const workbook = {
  sheets: [{
    name: 'S1',
    cells: [{ addr: { sheet: 'S1', row: 0, col: 0 }, value: 'CASH_OPENING', locked: true }],
  }],
} as const;

function fakeFactory(instances: FakeInstance[]) {
  return () => {
    const instance = new FakeInstance();
    instances.push(instance);
    return instance;
  };
}

class FakeInstance implements GridInstance {
  mountCount = 0;
  disposeCount = 0;

  mount(): void {
    this.mountCount += 1;
  }

  dispose(): void {
    this.disposeCount += 1;
  }
}

function props(instanceFactory: GridProps['instanceFactory']): GridProps {
  return {
    workbook,
    readOnly: false,
    onCellsChanged: () => undefined,
    locale: 'vi',
    instanceFactory,
  };
}

describe('Grid lifecycle', () => {
  it('disposes every instance when mounted and unmounted repeatedly', async () => {
    const instances: FakeInstance[] = [];

    for (let index = 0; index < 5; index += 1) {
      const view = render(<Grid {...props(fakeFactory(instances))} />);
      view.unmount();
      await act(async () => {
        await Promise.resolve();
      });
    }

    expect(instances).toHaveLength(5);
    expect(instances.every((instance) => instance.mountCount === 1)).toBe(true);
    expect(instances.every((instance) => instance.disposeCount === 1)).toBe(true);
  });
});
