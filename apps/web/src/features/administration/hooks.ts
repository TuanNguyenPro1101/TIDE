import { useCallback, useEffect, useState } from 'react';
import type { AdministrationResponse } from '@tide/shared';

import { getAdministration } from './api';

export function useAdministration() {
  const [data, setData] = useState<AdministrationResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);

  const reload = useCallback(async (month?: string) => {
    setLoading(true);
    setError(null);
    try {
      setData(await getAdministration(month));
    } catch (nextError) {
      setError(nextError);
    } finally {
      setLoading(false);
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
