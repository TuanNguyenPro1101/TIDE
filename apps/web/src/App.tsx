import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { healthResponseSchema, type HealthResponse } from '@tide/shared';
import './i18n';
import './styles.css';

type HealthState =
  | { status: 'loading' }
  | { status: 'ready'; response: HealthResponse }
  | { status: 'unavailable' };

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || '/api';

export function App() {
  const { t } = useTranslation();
  const [health, setHealth] = useState<HealthState>({ status: 'loading' });

  useEffect(() => {
    document.title = t('app.title');
  }, [t]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadHealth(): Promise<void> {
      try {
        const response = await fetch(`${apiBaseUrl}/healthz`, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });

        if (!response.ok) {
          throw new Error('Health request failed');
        }

        const healthResponse = healthResponseSchema.parse(await response.json());
        setHealth({ status: 'ready', response: healthResponse });
      } catch (error: unknown) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }

        setHealth({ status: 'unavailable' });
      }
    }

    void loadHealth();
    return () => controller.abort();
  }, []);

  const messageKey = health.status === 'loading'
    ? 'health.loading'
    : health.status === 'ready'
      ? 'health.connected'
      : 'health.unavailable';

  return (
    <main className="app-shell">
      <section className="health-panel" aria-labelledby="app-title">
        <h1 id="app-title">{t('app.title')}</h1>
        <p className="description">{t('app.description')}</p>
        <p className="health-message" aria-live="polite">{t(messageKey)}</p>
        {health.status === 'ready' && (
          <dl className="health-details">
            <div>
              <dt>{t('health.service')}</dt>
              <dd>{health.response.service}</dd>
            </div>
            <div>
              <dt>{t('health.version')}</dt>
              <dd>{health.response.version}</dd>
            </div>
            <div>
              <dt>{t('health.status')}</dt>
              <dd>{t('health.ready')}</dd>
            </div>
          </dl>
        )}
      </section>
    </main>
  );
}
