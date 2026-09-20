import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { RoleCode, TemplateSummary, TemplateVersionStatus, TemplateVersionSummary } from '@tide/shared';

import { GroupedRows, type GroupLevel } from '../../components/GroupedRows';
import { Button, EmptyState, InlineError, Table, TextInput } from '../../components/ui';
import { formatDate } from '../../i18n';
import {
  ApiRequestError,
  createTemplate,
  createTemplateVersion,
} from './api';
import { useTemplates } from './hooks';
import { IssueDialog } from './IssueDialog';

type TemplateCatalogueProps = {
  onOpenVersion: (tvId: string) => void;
  /** The signed-in role (App.tsx:184 is the one source of truth for it). Only
   * a PARENT_APPROVER may issue a period, so `null`/other roles show no
   * action — BRIEF-U2. */
  roleCode?: RoleCode | null;
};

type TemplateVersionRow = {
  template: TemplateSummary;
  version: TemplateVersionSummary;
};

function statusClass(status: TemplateVersionStatus): string {
  return status === 'PUBLISHED'
    ? 'badge--success'
    : status === 'RETIRED'
      ? 'badge--neutral'
      : 'badge--info';
}

export function TemplateCatalogue({ onOpenVersion, roleCode = null }: TemplateCatalogueProps) {
  const { t } = useTranslation();
  const { templates, loading, error: loadFailure } = useTemplates();
  const [error, setError] = useState<string | null>(null);
  const [creatingVersionId, setCreatingVersionId] = useState<string | null>(null);
  const [issuingRow, setIssuingRow] = useState<TemplateVersionRow | null>(null);
  const [createFormOpen, setCreateFormOpen] = useState(false);
  const [createCode, setCreateCode] = useState('');
  const [createName, setCreateName] = useState('');
  const [createCodeError, setCreateCodeError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creatingTemplate, setCreatingTemplate] = useState(false);
  // Newest version first within each template — the versions carry no
  // period or entity of their own, so grouping stops at the template code
  // (BRIEF-U1: do not invent a period axis by parsing template codes).
  const versionRows = useMemo<TemplateVersionRow[]>(() => templates.flatMap((template) => (
    [...template.versions]
      .sort((a, b) => b.versionNo - a.versionNo)
      .map((version) => ({ template, version }))
  )), [templates]);
  const catalogueLevels = useMemo<GroupLevel<TemplateVersionRow>[]>(() => [
    {
      groupKey: (row) => row.template.code,
      label: (row) => t('templates.optionWithName', { code: row.template.code, name: row.template.name }),
      compareGroups: (a, b) => a.template.name.localeCompare(b.template.name, 'vi-VN', { sensitivity: 'base' }),
    },
  ], [t]);
  const loadError = loadFailure
    ? loadFailure instanceof ApiRequestError
      ? t(loadFailure.messageKey, loadFailure.params)
      : t('templates.loadError')
    : null;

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

  const submitNewTemplate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCreateCodeError(null);
    setCreateError(null);
    setCreatingTemplate(true);
    try {
      const created = await createTemplate(createCode, createName);
      onOpenVersion(created.tvId);
    } catch (reason: unknown) {
      if (reason instanceof ApiRequestError && reason.code === 'TEMPLATE_CODE_EXISTS') {
        setCreateCodeError(t('binding.error.templateCodeExists', reason.params));
      } else {
        setCreateError(reason instanceof ApiRequestError ? t(reason.messageKey, reason.params) : t('templates.loadError'));
      }
    } finally {
      setCreatingTemplate(false);
    }
  };

  if (loading) {
    return <section className="content-card"><p>{t('templates.loading')}</p></section>;
  }

  return (
    <section className="workspace-panel template-catalogue" aria-labelledby="templates-heading">
      <div className="section-heading">
        <div>
          <h1 id="templates-heading">{t('templates.title')}</h1>
          <p>{t('templates.description')}</p>
        </div>
        <Button
          type="button"
          onClick={() => {
            setCreateFormOpen((open) => !open);
            setCreateCodeError(null);
            setCreateError(null);
          }}
        >
          {t('templates.createTemplate')}
        </Button>
      </div>
      {createFormOpen && (
        <form className="template-catalogue__create" onSubmit={(event) => { void submitNewTemplate(event); }}>
          <div>
            <h2>{t('templates.createTemplateTitle')}</h2>
            <p>{t('templates.createTemplateDescription')}</p>
          </div>
          <div className="template-catalogue__create-fields">
            <TextInput
              autoComplete="off"
              id="new-template-code"
              label={t('templates.createTemplateCode')}
              placeholder={t('templates.createTemplateCodePlaceholder')}
              value={createCode}
              error={createCodeError}
              onChange={(event) => {
                setCreateCode(event.currentTarget.value);
                setCreateCodeError(null);
              }}
            />
            <TextInput
              autoComplete="off"
              id="new-template-name"
              label={t('templates.createTemplateName')}
              placeholder={t('templates.createTemplateNamePlaceholder')}
              value={createName}
              onChange={(event) => setCreateName(event.currentTarget.value)}
            />
          </div>
          {createError && <InlineError>{createError}</InlineError>}
          <div className="template-catalogue__create-actions">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setCreateFormOpen(false);
                setCreateCodeError(null);
                setCreateError(null);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={creatingTemplate}>
              {t('templates.createTemplateSubmit')}
            </Button>
          </div>
        </form>
      )}
      {(error ?? loadError) && <InlineError>{error ?? loadError}</InlineError>}
      {templates.length === 0 ? (
        <EmptyState title={t('templates.empty')} description={t('templates.description')} icon="sliders" />
      ) : (
        <GroupedRows
          forceExpanded={false}
          levels={catalogueLevels}
          rows={versionRows}
          renderLeaf={(rows) => (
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
                {rows.map(({ template, version }) => (
                  <tr key={version.tvId}>
                    <td className="numeric">{template.code}</td>
                    <td>{template.name}</td>
                    <td className="numeric">{version.versionNo}</td>
                    <td><span className={`badge ${statusClass(version.status)}`}>{t(`templates.status.${version.status}`)}</span></td>
                    <td>{formatDate(version.publishedAt)}</td>
                    <td className="template-catalogue__actions-cell">
                      <div className="template-catalogue__actions">
                        <Button variant="ghost" onClick={() => onOpenVersion(version.tvId)}>
                          {t('templates.open')}
                        </Button>
                        {version.status === 'PUBLISHED' && roleCode === 'PARENT_APPROVER' && (
                          <Button
                            variant="secondary"
                            onClick={() => setIssuingRow({ template, version })}
                          >
                            {t('templates.issuance.action')}
                          </Button>
                        )}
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
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        />
      )}
      {issuingRow && (
        <IssueDialog
          template={issuingRow.template}
          version={issuingRow.version}
          onClose={() => setIssuingRow(null)}
        />
      )}
    </section>
  );
}
