import { useEffect, useRef } from 'react';
import { createNativeGridInstance } from './native-instance';
import type { GridProps } from './types';

const productionFactory = createNativeGridInstance;

export function Grid({
  workbook,
  readOnly,
  onCellsChanged,
  locale,
  instanceFactory = productionFactory,
}: GridProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onCellsChangedRef = useRef(onCellsChanged);
  onCellsChangedRef.current = onCellsChanged;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return undefined;
    }

    const instance = instanceFactory();
    let active = true;
    void Promise.resolve(instance.mount(host, workbook, readOnly, (cells) => onCellsChangedRef.current(cells)))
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
  }, [instanceFactory, locale, readOnly, workbook]);

  return (
    <div className="tide-grid" data-locale={locale} data-read-only={readOnly}>
      <div className="tide-grid__canvas" ref={hostRef} />
    </div>
  );
}
