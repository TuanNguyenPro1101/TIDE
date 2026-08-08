import { useCallback, useEffect, useState } from 'react';

import {
  getCatalogue,
  getTemplateVersion,
  listTemplates,
} from './api';

export function useTemplates() {
  const [result, setResult] = useState<Awaited<ReturnType<typeof listTemplates>> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setResult(await listTemplates());
    } catch (reason) {
      setError(reason);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return {
    templates: result?.templates ?? [],
    loading,
    error,
    reload,
  };
}

export function useTemplateAuthoring(tvId: string) {
  const [version, setVersion] = useState<Awaited<ReturnType<typeof getTemplateVersion>> | null>(null);
  const [catalogue, setCatalogue] = useState<Awaited<ReturnType<typeof getCatalogue>> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setVersion(null);
    setCatalogue(null);
    void Promise.all([getTemplateVersion(tvId), getCatalogue()])
      .then(([loadedVersion, loadedCatalogue]) => {
        if (!active) return;
        setVersion(loadedVersion);
        setCatalogue(loadedCatalogue);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [tvId]);

  return { version, catalogue, loading, error };
}
