import { useCallback, useEffect, useState } from 'react';
import type { AdministrationResponse } from '@tide/shared';

import { getAdministration } from './api';

export function useAdministration() {
  const [data, setData] = useState<AdministrationResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getAdministration());
    } catch (nextError) {
      setError(nextError);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, loading };
}
