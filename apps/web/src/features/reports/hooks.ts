import { useCallback, useEffect, useState } from 'react';
import type { LiquidityReportResponse, ObjectiveReportResponse } from '@tide/shared';

import { getLiquidityReport, getObjectiveReport } from '../submissions/api';

export function useLiquidityReport(periodId: string | null, scenarioId: string | null) {
  const [data, setData] = useState<LiquidityReportResponse | null>(null);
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
      setData(await getLiquidityReport(periodId, scenarioId));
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

export function useObjectiveReport(
  periodId: string | null,
  scenarioId: string | null,
  entityId?: string,
) {
  const [data, setData] = useState<ObjectiveReportResponse | null>(null);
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
      setData(await getObjectiveReport(periodId, scenarioId, entityId));
    } catch (caught) {
      setError(caught);
    } finally {
      setLoading(false);
    }
  }, [entityId, periodId, scenarioId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, loading, error, reload };
}
