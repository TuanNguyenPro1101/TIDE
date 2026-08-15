import { useTranslation } from 'react-i18next';

export function AdministrationUnavailable() {
  const { t } = useTranslation();

  return (
    <section aria-labelledby="administration-heading" className="workspace-panel">
      <div className="panel-heading">
        <div>
          <h1 id="administration-heading">{t('administration.title')}</h1>
          <p className="panel-description">{t('administration.description')}</p>
        </div>
      </div>
      <div className="administration-empty">
        <h2 id="administration-areas-heading">{t('administration.areasTitle')}</h2>
        <ul>
          <li>{t('administration.areas.entities')}</li>
          <li>{t('administration.areas.users')}</li>
          <li>{t('administration.areas.periods')}</li>
        </ul>
      </div>
    </section>
  );
}
