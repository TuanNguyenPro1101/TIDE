import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Grid } from '../src/Grid';
import { toWorkbookData } from '../src/native-instance';
import type { CellAddr, WorkbookDef } from '@tide/calc-engine';
import type { CellEdit, GridInstance, GridProps, GridValueReaderRef } from '../src/types';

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
  mountedSelectedCell: CellAddr | null | undefined;

  mount(
    _host: HTMLElement,
    _workbook: WorkbookDef,
    _readOnly: boolean,
    _onCellsChanged: (cells: CellEdit[]) => void,
    onSelectionChanged?: (addr: CellAddr | null) => void,
    _markedCells?: readonly CellAddr[],
    selectedCell?: CellAddr | null,
  ): void {
    this.mountCount += 1;
    this.selectionCallback = onSelectionChanged;
    this.mountedSelectedCell = selectedCell;
  }

  resize(): void {
    this.resizeCount += 1;
  }

  scrollBy(): void {}

  readValues(addrs: readonly CellAddr[]): readonly null[] {
    return addrs.map(() => null);
  }

  dispose(): void {
    this.disposeCount += 1;
    this.selectionCallback?.(null);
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
  it('renders the selected formula or binding source in the formula bar', () => {
    const view = render(
      <Grid
        {...props(() => new FakeInstance())}
        formulaBarLabel="Nguồn hình thành ô"
        formulaBarValue="Tiền thu trong kỳ · Số liệu nhập"
      />,
    );

    expect(screen.getByTestId('grid-formula-bar').textContent)
      .toContain('Tiền thu trong kỳ · Số liệu nhập');
    // The line ellipsises, so the untruncated text has to stay reachable
    // without opening the provenance panel.
    expect(screen.getByTestId('grid-formula-bar').querySelector('output')?.getAttribute('title'))
      .toBe('Tiền thu trong kỳ · Số liệu nhập');
    view.unmount();
  });

  it('exposes the native value reader through the pull-only ref and clears it on dispose', () => {
    const readValuesRef: GridValueReaderRef = { current: null };
    const view = render(
      <Grid
        {...props(() => new FakeInstance())}
        readValuesRef={readValuesRef}
      />,
    );

    expect(readValuesRef.current).toBeTypeOf('function');
    expect(readValuesRef.current?.([{ sheet: 'S1', row: 0, col: 0 }])).toEqual([null]);

    view.unmount();
    expect(readValuesRef.current).toBeNull();
  });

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

  it('does not resize Univer while the canvas has no positive layout width', async () => {
    const originalRect = HTMLElement.prototype.getBoundingClientRect;
    const originalResizeObserver = globalThis.ResizeObserver;
    Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 900, height: 440 } as DOMRect),
    });
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      value: TestResizeObserver,
    });
    try {
      const instances: FakeInstance[] = [];
      const view = render(<Grid {...props(fakeFactory(instances))} />);

      await act(async () => {
        TestResizeObserver.current?.emit(0);
      });
      expect(instances[0]?.resizeCount).toBe(0);

      await act(async () => {
        TestResizeObserver.current?.emit(900);
      });
      expect(instances[0]?.resizeCount).toBe(1);
      view.unmount();
    } finally {
      Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
        configurable: true,
        value: originalRect,
      });
      Object.defineProperty(globalThis, 'ResizeObserver', {
        configurable: true,
        value: originalResizeObserver,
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

  it('restores the latest selection only when a real lifecycle remount occurs', () => {
    const instances: FakeInstance[] = [];
    const factory = fakeFactory(instances);
    const initial = { sheet: 'S1', row: 0, col: 0 };
    const next = { sheet: 'S1', row: 2, col: 1 };
    const view = render(<Grid {...props(factory)} selectedCell={initial} />);

    view.rerender(<Grid {...props(factory)} selectedCell={next} />);
    expect(instances).toHaveLength(1);

    view.rerender(<Grid {...props(factory)} markedCells={[next]} selectedCell={next} />);
    expect(instances).toHaveLength(2);
    expect(instances[1]?.mountedSelectedCell).toEqual(next);
    view.unmount();
  });

  it('keeps the selected cell when a remount reports a transient empty selection', async () => {
    const instances: FakeInstance[] = [];
    const factory = fakeFactory(instances);
    const initial = { sheet: 'S1', row: 0, col: 0 };

    function Harness() {
      const [selectedCell, setSelectedCell] = useState<CellAddr | null>(initial);
      const [markedCells, setMarkedCells] = useState<readonly CellAddr[]>([]);
      return (
        <>
          <Grid
            {...props(factory)}
            markedCells={markedCells}
            onSelectionChanged={setSelectedCell}
            selectedCell={selectedCell}
          />
          <button data-testid="mark" onClick={() => setMarkedCells([initial])} type="button" />
          <output data-testid="selected-after-remount">
            {selectedCell ? `${selectedCell.sheet}:${selectedCell.row}:${selectedCell.col}` : ''}
          </output>
        </>
      );
    }

    const view = render(<Harness />);
    fireEvent.click(screen.getByTestId('mark'));
    await act(async () => {
      await Promise.resolve();
    });

    expect(instances).toHaveLength(2);
    expect(screen.getByTestId('selected-after-remount').textContent).toBe('S1:0:0');
    view.unmount();
  });

  it('marks publish issue cells with a distinct background style', () => {
    const data = toWorkbookData(workbook, [{ sheet: 'S1', row: 0, col: 0 }]);
    const cell = (data.sheets as Record<string, { cellData: Record<number, Record<number, { s?: string }>> }>).S1
      ?.cellData[0]?.[0];
    const style = cell?.s ? (data.styles as Record<string, { bg?: { rgb: string } }>)[cell.s] : undefined;
    expect(style?.bg?.rgb).toBe('lightgoldenrodyellow');
  });
});
