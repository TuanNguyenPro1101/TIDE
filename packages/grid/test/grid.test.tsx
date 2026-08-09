import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Grid } from '../src/Grid';
import { toWorkbookData } from '../src/native-instance';
import type { CellAddr, WorkbookDef } from '@tide/calc-engine';
import type { CellEdit, GridInstance, GridProps } from '../src/types';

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
  resizeCount = 0;
  disposeCount = 0;
  selectionCallback: ((addr: CellAddr | null) => void) | undefined;

  mount(
    _host: HTMLElement,
    _workbook: WorkbookDef,
    _readOnly: boolean,
    _onCellsChanged: (cells: CellEdit[]) => void,
    onSelectionChanged?: (addr: CellAddr | null) => void,
  ): void {
    this.mountCount += 1;
    this.selectionCallback = onSelectionChanged;
  }

  resize(): void {
    this.resizeCount += 1;
  }

  dispose(): void {
    this.disposeCount += 1;
  }
}

class TestResizeObserver {
  static current: TestResizeObserver | undefined;

  constructor(private readonly callback: ResizeObserverCallback) {
    TestResizeObserver.current = this;
  }

  observe(): void {}

  disconnect(): void {}

  emit(width: number): void {
    this.callback([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver);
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

  it('keeps the workbook wide when the reason panel is closed and preserves the toggle', () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <Grid
          {...props(() => new FakeInstance())}
          onReasonPanelOpenChange={setOpen}
          reasonHeader="Reasons"
          reasonPanelCloseLabel="Hide reasons"
          reasonPanelOpen={open}
          reasonPanelOpenLabel="Open reasons"
          reasonRows={[{
            addr: { sheet: 'S1', row: 0, col: 0 },
            value: 42,
            reason: null,
            editable: true,
            label: 'S1!A1',
            ariaLabel: 'Reason for S1!A1',
          }]}
        />
      );
    }

    const view = render(<Harness />);

    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open reasons' }));
    expect(screen.getByRole('textbox', { name: 'Reason for S1!A1' })).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Hide reasons' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    view.unmount();
  });

  it('resizes the existing engine adapter without remounting per event', async () => {
    const previous = globalThis.ResizeObserver;
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      value: TestResizeObserver,
    });
    try {
      const instances: FakeInstance[] = [];
      const view = render(<Grid {...props(fakeFactory(instances))} />);

      await act(async () => {
        TestResizeObserver.current?.emit(880);
        TestResizeObserver.current?.emit(900);
        TestResizeObserver.current?.emit(920);
      });

      expect(instances).toHaveLength(1);
      expect(instances[0]?.resizeCount).toBe(3);
      view.unmount();
    } finally {
      Object.defineProperty(globalThis, 'ResizeObserver', {
        configurable: true,
        value: previous,
      });
      TestResizeObserver.current = undefined;
    }
  });

  it('forwards the selected cell to the authoring inspector without remounting', () => {
    const instances: FakeInstance[] = [];
    const selected: Array<{ sheet: string; row: number; col: number } | null> = [];
    render(<Grid
      {...props(fakeFactory(instances))}
      onSelectionChanged={(addr) => selected.push(addr)}
    />);

    instances[0]?.selectionCallback?.({ sheet: 'S1', row: 0, col: 0 });
    expect(selected).toEqual([{ sheet: 'S1', row: 0, col: 0 }]);
    expect(instances).toHaveLength(1);
  });

  it('marks publish issue cells with a distinct background style', () => {
    const data = toWorkbookData(workbook, [{ sheet: 'S1', row: 0, col: 0 }]);
    const cell = (data.sheets as Record<string, { cellData: Record<number, Record<number, { s?: string }>> }>).S1
      ?.cellData[0]?.[0];
    const style = cell?.s ? (data.styles as Record<string, { bg?: { rgb: string } }>)[cell.s] : undefined;
    expect(style?.bg?.rgb).toBe('lightgoldenrodyellow');
  });
});
