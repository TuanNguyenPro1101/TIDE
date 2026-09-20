import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  AdministrationHierarchyVersion,
  AdministrationPeriod,
  IssueSubmissionsResponse,
  TemplateSummary,
  TemplateVersionSummary,
} from '@tide/shared';

import { Button, InlineError, Modal, Select } from '../../components/ui';
import { formatPeriodCode } from '../../i18n';
import { useAdministration } from '../administration/hooks';
import { ApiRequestError, issueSubmissions } from './api';

// The default option: entityId omitted from the request, which issues to
// every entity of the hierarchy version (BRIEF-U2). No entity id is a valid
// uuid, so this sentinel can never collide with a real one.
const ALL_ENTITIES = '';

type IssueDialogProps = {
  template: TemplateSummary;
  version: TemplateVersionSummary;
  onClose: () => void;
};

export function IssueDialog({ template, version, onClose }: IssueDialogProps) {
  const { t } = useTranslation();
  const { data, loading, error } = useAdministration();
  const scope = version.issuanceScope;

  const [entityId, setEntityId] = useState<string>(ALL_ENTITIES);
  const [chosenPeriodId, setChosenPeriodId] = useState<string | null>(null);
  const [chosenScenarioId, setChosenScenarioId] = useState<string | null>(null);
  const [chosenHvId, setChosenHvId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<IssueSubmissionsResponse | null>(null);

  const sortedPeriods = useMemo<readonly AdministrationPeriod[]>(() => (
    data ? [...data.periods].sort((a, b) => b.startDate.localeCompare(a.startDate)) : []
  ), [data]);
  const activeHierarchyVersions = useMemo<readonly AdministrationHierarchyVersion[]>(() => (
    data ? data.hierarchyVersions.filter((hierarchyVersion) => hierarchyVersion.status === 'ACTIVE') : []
  ), [data]);

  const periodId = scope ? scope.periodId : chosenPeriodId ?? sortedPeriods[0]?.periodId ?? '';
  const scenarioId = chosenScenarioId ?? data?.scenarios[0]?.scenarioId ?? '';
  const hvId = chosenHvId ?? activeHierarchyVersions[0]?.hvId ?? '';
  const canSubmit = !loading && !error && periodId !== '' && scenarioId !== '' && hvId !== '';

  const submit = async () => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const response = await issueSubmissions({
        tvId: version.tvId,
        periodId,
        scenarioId,
        hvId,
        ...(scope
          ? { entityId: scope.entityId }
          : entityId === ALL_ENTITIES ? {} : { entityId }),
      });
      setResult(response);
    } catch (reason: unknown) {
      setSubmitError(reason instanceof ApiRequestError ? t(reason.messageKey, reason.params) : t('templates.issuance.submitError'));
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    return (
      <Modal
        closeLabel={t('common.close')}
        description={t('templates.optionWithName', { code: template.code, name: template.name })}
        footer={<Button onClick={onClose}>{t('templates.issuance.close')}</Button>}
        onClose={onClose}
        title={t('templates.issuance.title')}
      >
        <p>{t('templates.issuance.resultIssued', { count: result.issued.length })}</p>
        <p>{t('templates.issuance.resultSkipped', { count: result.skipped.length })}</p>
      </Modal>
    );
  }

  return (
    <Modal
      closeLabel={t('common.close')}
      description={t('templates.optionWithName', { code: template.code, name: template.name })}
      footer={<>
        <Button onClick={onClose} variant="ghost">{t('common.cancel')}</Button>
        <Button
          disabled={!canSubmit}
          loading={submitting}
          onClick={() => { void submit(); }}
        >
          {t('templates.issuance.submit')}
        </Button>
      </>}
      onClose={onClose}
      title={t('templates.issuance.title')}
    >
      {loading && <p>{t('templates.issuance.loading')}</p>}
      {!loading && error !== null && (
        <InlineError>{error instanceof ApiRequestError ? t(error.messageKey, error.params) : t('templates.issuance.loadError')}</InlineError>
      )}
      {!loading && error === null && data && (
        <div className="issue-dialog__fields">
          {scope ? (
            <div className="issue-dialog__scope">
              <p>{t('templates.issuance.scopedNotice', {
                entityName: scope.entityName,
                periodCode: formatPeriodCode(scope.periodCode),
              })}
              </p>
              <dl className="administration-meta">
                <div>
                  <dt>{t('templates.issuance.entityLabel')}</dt>
                  <dd>{t('templates.optionWithName', { code: scope.entityCode, name: scope.entityName })}</dd>
                </div>
                <div>
                  <dt>{t('templates.issuance.periodLabel')}</dt>
                  <dd>{formatPeriodCode(scope.periodCode)}</dd>
                </div>
              </dl>
            </div>
          ) : (
            <>
              <Select
                id="issue-dialog-entity"
                label={t('templates.issuance.entityLabel')}
                onChange={(event) => setEntityId(event.currentTarget.value)}
                value={entityId}
              >
                <option value={ALL_ENTITIES}>{t('templates.issuance.entityAll')}</option>
                {data.entities.map((entity) => (
                  <option key={entity.entityId} value={entity.entityId}>
                    {t('templates.optionWithName', { code: entity.code, name: entity.name })}
                  </option>
                ))}
              </Select>
              {entityId === ALL_ENTITIES && <p className="field__hint">{t('templates.issuance.entityAllHint')}</p>}
              <Select
                id="issue-dialog-period"
                label={t('templates.issuance.periodLabel')}
                onChange={(event) => setChosenPeriodId(event.currentTarget.value)}
                value={periodId}
              >
                {sortedPeriods.map((period) => (
                  <option key={period.periodId} value={period.periodId}>{formatPeriodCode(period.code)}</option>
                ))}
              </Select>
            </>
          )}
          {data.scenarios.length > 1 && (
            <Select
              id="issue-dialog-scenario"
              label={t('templates.issuance.scenarioLabel')}
              onChange={(event) => setChosenScenarioId(event.currentTarget.value)}
              value={scenarioId}
            >
              {data.scenarios.map((scenario) => (
                <option key={scenario.scenarioId} value={scenario.scenarioId}>{scenario.code}</option>
              ))}
            </Select>
          )}
          {activeHierarchyVersions.length > 1 ? (
            <Select
              id="issue-dialog-hierarchy"
              label={t('templates.issuance.hierarchyLabel')}
              onChange={(event) => setChosenHvId(event.currentTarget.value)}
              value={hvId}
            >
              {activeHierarchyVersions.map((hierarchyVersion) => (
                <option key={hierarchyVersion.hvId} value={hierarchyVersion.hvId}>{hierarchyVersion.code}</option>
              ))}
            </Select>
          ) : (
            <div className="field">
              <span className="field__label">{t('templates.issuance.hierarchyLabel')}</span>
              <p>{activeHierarchyVersions[0]?.code ?? t('templates.issuance.noActiveHierarchy')}</p>
            </div>
          )}
        </div>
      )}
      {submitError && <InlineError>{submitError}</InlineError>}
    </Modal>
  );
}
