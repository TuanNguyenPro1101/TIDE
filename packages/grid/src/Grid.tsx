import { useCallback, useEffect, useRef, useState } from 'react';
import { createNativeGridInstance } from './native-instance';
import type { CellAddr } from '@tide/calc-engine';
import type { GridProps } from './types';

const productionFactory = createNativeGridInstance;
const NO_MARKED_CELLS: readonly CellAddr[] = [];

export function Grid({
  workbook,
  readOnly,
  onCellsChanged,
  locale,
  formulaBarLabel,
  formulaBarValue,
  reasonHeader,
  reasonRows = [],
  reasonPanelOpen,
  onReasonPanelOpenChange,
  reasonPanelOpenLabel,
  reasonPanelCloseLabel,
  markedCells = NO_MARKED_CELLS,
  selectedCell = null,
  onSelectionChanged,
  onCellEditRejected,
  readValuesRef,
  onRecalculated,
  instanceFactory = productionFactory,
}: GridProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<ReturnType<NonNullable<GridProps['instanceFactory']>> | null>(null);
  const [internalReasonPanelOpen, setInternalReasonPanelOpen] = useState(reasonRows.length > 0);
  const isReasonPanelOpen = reasonPanelOpen ?? internalReasonPanelOpen;
  const onCellsChangedRef = useRef(onCellsChanged);
  onCellsChangedRef.current = onCellsChanged;
  const onSelectionChangedRef = useRef(onSelectionChanged);
  onSelectionChangedRef.current = onSelectionChanged;
  const onCellEditRejectedRef = useRef(onCellEditRejected);
  onCellEditRejectedRef.current = onCellEditRejected;
  const onRecalculatedRef = useRef(onRecalculated);
  onRecalculatedRef.current = onRecalculated;
  const selectedCellRef = useRef(selectedCell);
  selectedCellRef.current = selectedCell;
  const reasonByCellRef = useRef(new Map<string, string | null>());
  reasonByCellRef.current = new Map(reasonRows.map((row) => [
    `${row.addr.sheet}:${row.addr.row}:${row.addr.col}`,
    row.reason,
  ]));

  const emitCellsChanged = useCallback((cells: Parameters<GridProps['onCellsChanged']>[0]) => {
    onCellsChangedRef.current(cells.map((cell) => ({
      ...cell,
      reason: cell.reason === undefined
        ? reasonByCellRef.current.get(`${cell.addr.sheet}:${cell.addr.row}:${cell.addr.col}`) ?? null
        : cell.reason,
    })));
  }, []);

  const emitSelectionChanged = useCallback((addr: CellAddr | null) => {
    // A publish validation update can remount the native surface. Univer may
    // report a transient empty selection while the old surface is disposed;
    // do not erase the authoring inspector's selection in that lifecycle gap.
    if (addr === null && selectedCellRef.current !== null) return;
    onSelectionChangedRef.current?.(addr);
  }, []);

  const emitCellEditRejected = useCallback((rejection: Parameters<NonNullable<GridProps['onCellEditRejected']>>[0]) => {
    onCellEditRejectedRef.current?.(rejection);
  }, []);

  const emitRecalculated = useCallback(() => {
    onRecalculatedRef.current?.();
  }, []);

  useEffect(() => {
    if (reasonPanelOpen === undefined && reasonRows.length > 0) {
      setInternalReasonPanelOpen(true);
    }
  }, [reasonPanelOpen, reasonRows.length]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || typeof ResizeObserver === 'undefined') {
      return undefined;
    }

    let observedWidth = Math.round(host.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const nextWidth = Math.round(entry.contentRect.width);
      if (nextWidth === observedWidth) return;
      observedWidth = nextWidth;
      if (nextWidth <= 0) return;
      // The native adapter delegates to Univer's public Engine.resize().
      // Keep the existing workbook alive so scroll position and selection are
      // not discarded while a window is being dragged.
      instanceRef.current?.resize();
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const ownWheel = (event: WheelEvent) => {
      // Univer handles the wheel on its canvas and moves its own viewport.
      // Drive that viewport explicitly, then cancel only the browser's default
      // ancestor scroll, which would move the detail panel behind the sheet.
      instanceRef.current?.scrollBy(event.deltaX, event.deltaY);
      event.preventDefault();
    };
    host.addEventListener('wheel', ownWheel, { passive: false });
    return () => host.removeEventListener('wheel', ownWheel);
  }, []);

  const setReasonPanelOpen = useCallback((open: boolean) => {
    setInternalReasonPanelOpen(open);
    onReasonPanelOpenChange?.(open);
  }, [onReasonPanelOpenChange]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return undefined;
    }

    const instance = instanceFactory();
    instanceRef.current = instance;
    if (readValuesRef) readValuesRef.current = instance.readValues;
    let active = true;
    void Promise.resolve(instance.mount(
      host,
      workbook,
      readOnly,
      emitCellsChanged,
      emitSelectionChanged,
      markedCells,
      selectedCellRef.current,
      emitCellEditRejected,
      emitRecalculated,
    ))
      .catch((error: unknown) => {
        if (active) {
          console.error(error);
          instance.dispose();
        }
      });
    return () => {
      active = false;
      if (instanceRef.current === instance) {
        instanceRef.current = null;
      }
      if (readValuesRef?.current === instance.readValues) readValuesRef.current = null;
      queueMicrotask(() => instance.dispose());
    };
  }, [emitCellEditRejected, emitCellsChanged, emitRecalculated, emitSelectionChanged, instanceFactory, locale, markedCells, readOnly, readValuesRef, workbook]);

  return (
    <div className="tide-grid" data-locale={locale} data-read-only={readOnly}>
      {formulaBarLabel !== undefined && (
        <div className="tide-grid__formula-bar" data-testid="grid-formula-bar" aria-label={formulaBarLabel}>
          <span className="tide-grid__formula-bar-label">{formulaBarLabel}</span>
          {/*
            The bar is one line and a binding description outgrows it, so the
            text ellipsises. `title` carries the whole sentence on hover — the
            provenance panel is the deep answer, but a reader should not have to
            open it just to finish reading what is already on screen.
          */}
          <output
            className="tide-grid__formula-bar-value"
            title={formulaBarValue ?? undefined}
          >
            {formulaBarValue ?? ''}
          </output>
        </div>
      )}
      <div className="tide-grid__frame">
        <div className="tide-grid__canvas" ref={hostRef} />
        {reasonRows.length > 0 && isReasonPanelOpen && (
          <aside className="tide-grid__reason-column" aria-label={reasonHeader}>
            <div className="tide-grid__reason-header">
              <span>{reasonHeader}</span>
              {reasonPanelCloseLabel && (
                <button
                  aria-expanded="true"
                  aria-label={reasonPanelCloseLabel}
                  className="tide-grid__reason-toggle"
                  onClick={() => setReasonPanelOpen(false)}
                  type="button"
                >
                  {reasonPanelCloseLabel}
                </button>
              )}
            </div>
            <div className="tide-grid__reason-rows">
              {reasonRows.map((row) => (
                <label className="tide-grid__reason-row" key={`${row.addr.sheet}:${row.addr.row}:${row.addr.col}`}>
                  <span className="tide-grid__reason-label">{row.label}</span>
                  <textarea
                    aria-label={row.ariaLabel}
                    disabled={readOnly || !row.editable}
                    onChange={(event) => emitCellsChanged([{
                      addr: row.addr,
                      value: row.value,
                      reason: event.target.value,
                    }])}
                    rows={2}
                    value={row.reason ?? ''}
                  />
                </label>
              ))}
            </div>
          </aside>
        )}
      </div>
      {reasonRows.length > 0 && !isReasonPanelOpen && reasonPanelOpenLabel && (
        <div className="tide-grid__reason-toggle-row">
          <button
            aria-expanded="false"
            aria-label={reasonPanelOpenLabel}
            className="tide-grid__reason-toggle"
            onClick={() => setReasonPanelOpen(true)}
            type="button"
          >
            {reasonPanelOpenLabel}
          </button>
        </div>
      )}
    </div>
  );
}
