import { useCallback, useEffect, useState } from 'react';

import type { IssuanceProgressResponse } from '@tide/shared';

import { getIssuanceProgress } from './api';

export function useIssuanceProgress(periodId: string | null, scenarioId: string | null) {
  const [data, setData] = useState<IssuanceProgressResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const reload = useCallback(async () => {
    if (!periodId || !scenarioId) {
      setData(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setData(await getIssuanceProgress(periodId, scenarioId));
    } catch (caught) {
      setError(caught);
    } finally {
      setLoading(false);
    }
  }, [periodId, scenarioId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, loading, error, reload };
}
