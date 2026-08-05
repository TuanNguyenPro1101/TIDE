import { useCallback, useEffect, useRef } from 'react';
import { createNativeGridInstance } from './native-instance';
import type { GridProps } from './types';

const productionFactory = createNativeGridInstance;

export function Grid({
  workbook,
  readOnly,
  onCellsChanged,
  locale,
  reasonHeader,
  reasonRows = [],
  instanceFactory = productionFactory,
}: GridProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onCellsChangedRef = useRef(onCellsChanged);
  onCellsChangedRef.current = onCellsChanged;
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

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return undefined;
    }

    const instance = instanceFactory();
    let active = true;
    void Promise.resolve(instance.mount(host, workbook, readOnly, emitCellsChanged))
      .catch((error: unknown) => {
        if (active) {
          console.error(error);
          instance.dispose();
        }
      });
    return () => {
      active = false;
      queueMicrotask(() => instance.dispose());
    };
  }, [emitCellsChanged, instanceFactory, locale, readOnly, workbook]);

  return (
    <div className="tide-grid" data-locale={locale} data-read-only={readOnly}>
      <div className="tide-grid__frame">
        <div className="tide-grid__canvas" ref={hostRef} />
        {reasonRows.length > 0 && (
          <aside className="tide-grid__reason-column" aria-label={reasonHeader}>
            <div className="tide-grid__reason-header">{reasonHeader}</div>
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
    </div>
  );
}
