import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TemplateVersionStatus } from '@tide/shared';

import { Button, EmptyState, InlineError, Table } from '../../components/ui';
import { formatDate } from '../../i18n';
import {
  ApiRequestError,
  createTemplateVersion,
  listTemplates,
} from './api';

type TemplateCatalogueProps = {
  onOpenVersion: (tvId: string) => void;
};

function statusClass(status: TemplateVersionStatus): string {
  return status === 'PUBLISHED'
    ? 'badge--success'
    : status === 'RETIRED'
      ? 'badge--neutral'
      : 'badge--info';
}

export function TemplateCatalogue({ onOpenVersion }: TemplateCatalogueProps) {
  const { t } = useTranslation();
  const [templates, setTemplates] = useState<Awaited<ReturnType<typeof listTemplates>>['templates']>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creatingVersionId, setCreatingVersionId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void listTemplates()
      .then((result) => {
        if (active) setTemplates(result.templates);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setError(reason instanceof ApiRequestError ? t(reason.messageKey, reason.params) : t('templates.loadError'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [t]);

  const openDraft = async (templateId: string, sourceVersionId: string) => {
    setCreatingVersionId(sourceVersionId);
    setError(null);
    try {
      const created = await createTemplateVersion(templateId, sourceVersionId);
      onOpenVersion(created.tvId);
    } catch (reason: unknown) {
      setError(reason instanceof ApiRequestError ? t(reason.messageKey, reason.params) : t('templates.loadError'));
    } finally {
      setCreatingVersionId(null);
    }
  };

  if (loading) {
    return <section className="content-card"><p>{t('templates.loading')}</p></section>;
  }

  return (
    <section className="content-card template-catalogue" aria-labelledby="templates-heading">
      <div className="section-heading">
        <div>
          <p className="section-kicker">{t('nav.templates')}</p>
          <h1 id="templates-heading">{t('templates.title')}</h1>
          <p>{t('templates.description')}</p>
        </div>
      </div>
      {error && <InlineError>{error}</InlineError>}
      {templates.length === 0 ? (
        <EmptyState title={t('templates.empty')} description={t('templates.description')} icon="sliders" />
      ) : (
        <Table caption={t('templates.title')}>
          <thead>
            <tr>
              <th scope="col">{t('templates.templateCode')}</th>
              <th scope="col">{t('templates.templateName')}</th>
              <th scope="col">{t('templates.version')}</th>
              <th scope="col">{t('templates.statusLabel')}</th>
              <th scope="col">{t('templates.publishedAt')}</th>
              <th scope="col"><span className="sr-only">{t('templates.open')}</span></th>
            </tr>
          </thead>
          <tbody>
            {templates.flatMap((template) => template.versions.map((version) => (
              <tr key={version.tvId}>
                <td className="numeric">{template.code}</td>
                <td>{template.name}</td>
                <td className="numeric">{version.versionNo}</td>
                <td><span className={`badge ${statusClass(version.status)}`}>{t(`templates.status.${version.status}`)}</span></td>
                <td>{formatDate(version.publishedAt)}</td>
                <td className="template-catalogue__actions">
                  <Button variant="ghost" onClick={() => onOpenVersion(version.tvId)}>
                    {t('templates.open')}
                  </Button>
                  {(version.status === 'PUBLISHED' || version.status === 'RETIRED') && (
                    <Button
                      disabled={creatingVersionId !== null}
                      loading={creatingVersionId === version.tvId}
                      variant="secondary"
                      onClick={() => { void openDraft(template.templateId, version.tvId); }}
                    >
                      {t('templates.createVersion')}
                    </Button>
                  )}
                </td>
              </tr>
            )))}
          </tbody>
        </Table>
      )}
    </section>
  );
}
