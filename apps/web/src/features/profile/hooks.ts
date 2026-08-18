import { useEffect, useState } from 'react';
import type { MeResponse } from '@tide/shared';

import { getMe } from './api';

export function useCurrentUser(enabled: boolean) {
  const [profile, setProfile] = useState<MeResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled || profile !== null || error !== null) return undefined;
    let active = true;
    setLoading(true);
    void getMe()
      .then((nextProfile) => {
        if (active) setProfile(nextProfile);
      })
      .catch((nextError: unknown) => {
        if (active) setError(nextError);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [enabled, error, profile]);

  return { profile, error, loading };
}
