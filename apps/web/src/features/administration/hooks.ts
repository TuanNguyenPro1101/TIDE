import { useCallback, useEffect, useRef, useState } from 'react';
import type { AdministrationResponse } from '@tide/shared';

import { getAdministration } from './api';

export function useAdministration() {
  const [data, setData] = useState<AdministrationResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const requestGeneration = useRef(0);

  const reload = useCallback(async (month?: string) => {
    const generation = requestGeneration.current + 1;
    requestGeneration.current = generation;
    setLoading(true);
    setError(null);
    try {
      const nextData = await getAdministration(month);
      if (generation === requestGeneration.current) setData(nextData);
    } catch (nextError) {
      if (generation === requestGeneration.current) setError(nextError);
    } finally {
      if (generation === requestGeneration.current) setLoading(false);
    }
  }, []);

  const selectMonth = useCallback((month: string) => {
    setSelectedMonth(month);
    void reload(month);
  }, [reload]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const displayedMonth = selectedMonth
    ?? data?.workingCalendar[0]?.calDate.slice(0, 7)
    ?? data?.periods.find((period) => period.grain === 'MONTH')?.code
    ?? null;

  return { data, error, loading, displayedMonth, selectMonth };
}
