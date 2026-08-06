import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadRuntimeConfig } from './runtime-config';
import { useTranslation } from 'react-i18next';
import './i18n';
import './design/tokens.css';
import './styles.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('The application root element is missing.');
}

const root = rootElement;

function StartupFailure() {
  const { t } = useTranslation();
  return (
    <main className="auth-screen">
      <section className="auth-card" aria-labelledby="startup-heading">
        <div className="brand-lockup auth-card__brand">
          <span className="brand-mark" aria-hidden="true">{t('app.logoMark')}</span>
          <span className="brand-word">{t('app.title')}</span>
        </div>
        <h1 id="startup-heading">{t('auth.configUnavailableTitle')}</h1>
        <p role="alert">{t('auth.configUnavailable')}</p>
        <button className="button button--primary button--full" onClick={() => window.location.reload()} type="button">
          {t('auth.retry')}
        </button>
      </section>
    </main>
  );
}

async function bootstrap() {
  try {
    const runtimeConfig = await loadRuntimeConfig();
    createRoot(root).render(
      <StrictMode>
        <App runtimeConfig={runtimeConfig} />
      </StrictMode>,
    );
  } catch {
    createRoot(root).render(
      <StrictMode>
        <StartupFailure />
      </StrictMode>,
    );
  }
}

void bootstrap();
