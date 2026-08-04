import { useTranslation } from 'react-i18next';
import '../i18n';

export function TypographySpec() {
  const { t } = useTranslation();
  const sample = t('qa.diacriticSample');

  return (
    <main className="type-spec" aria-labelledby="type-spec-heading">
      <p className="section-kicker">{t('app.title')}</p>
      <h1 id="type-spec-heading">{t('qa.typeSpecTitle')}</h1>
      <p className="type-spec__description">{t('qa.typeSpecDescription')}</p>
      <div className="type-spec__samples">
        <div><span>{t('qa.displayLabel')}</span><p className="type-spec__display">{sample}</p></div>
        <div><span>{t('qa.displaySmallLabel')}</span><p className="type-spec__display-small">{sample}</p></div>
        <div><span>{t('qa.titleLabel')}</span><p className="type-spec__title">{sample}</p></div>
        <div><span>{t('qa.bodyLargeLabel')}</span><p className="type-spec__body-large">{sample}</p></div>
        <div><span>{t('qa.bodyLabel')}</span><p className="type-spec__body">{sample}</p></div>
        <div><span>{t('qa.labelLabel')}</span><p className="type-spec__label">{sample}</p></div>
        <div><span>{t('qa.captionLabel')}</span><p className="type-spec__caption">{sample}</p></div>
      </div>
    </main>
  );
}
