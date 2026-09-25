import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  AdministrationHierarchyVersion,
  AdministrationPeriod,
  IssueSubmissionsResponse,
  TemplateSummary,
  TemplateVersionIssuanceScope,
  TemplateVersionSummary,
} from '@tide/shared';

import { Button, InlineError, Modal, Select } from '../../components/ui';
import { useAdministration } from '../administration/hooks';
import { ApiRequestError, issueSubmissions } from './api';

// The default option: entityId omitted from the request, which issues to
// every entity of the hierarchy version (BRIEF-U2). No entity id is a valid
// uuid, so this sentinel can never collide with a real one.
const ALL_ENTITIES = '';

// A period select opens with no choice made (BRIEF-U3 #1) — this sentinel is
// the placeholder option's value, distinct from any real periodId (a uuid).
const NO_PERIOD = '';

type Member = { code: string; name: string };

// A member is an entity id appearing as a child or a parent of any of the
// version's own edges (BRIEF-U3 #3) — never `data.entities`, which holds
// every tenant entity whether or not it belongs to this hierarchy.
function hierarchyMembers(version: AdministrationHierarchyVersion | null): Map<string, Member> {
  const members = new Map<string, Member>();
  if (!version) return members;
  for (const edge of version.edges) {
    members.set(edge.childEntityId, { code: edge.childCode, name: edge.childName });
    members.set(edge.parentEntityId, { code: edge.parentCode, name: edge.parentName });
  }
  return members;
}

// Mirrors the CONSOLIDATED half of the `unit_targets` CTE in
// apps/api/src/data/issuance.repository.ts: the distinct parent ids of the
// version's edges.
function hierarchyParentIds(version: AdministrationHierarchyVersion | null): Set<string> {
  const parents = new Set<string>();
  if (!version) return parents;
  for (const edge of version.edges) parents.add(edge.parentEntityId);
  return parents;
}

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
  const [step, setStep] = useState<'fields' | 'summary'>('fields');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<IssueSubmissionsResponse | null>(null);
  // A ref, not the `submitting` state, guards re-entrancy: two clicks in the
  // same synchronous batch must still see only one in flight (BRIEF-U3 #4,
  // "the dialog issues once per confirm").
  const submittingRef = useRef(false);

  const sortedPeriods = useMemo<readonly AdministrationPeriod[]>(() => (
    data ? [...data.periods].sort((a, b) => b.startDate.localeCompare(a.startDate)) : []
  ), [data]);
  const activeHierarchyVersions = useMemo<readonly AdministrationHierarchyVersion[]>(() => (
    data ? data.hierarchyVersions.filter((hierarchyVersion) => hierarchyVersion.status === 'ACTIVE') : []
  ), [data]);

  // Every label states its grain, read from the `YYYY-MM-DD` string itself —
  // never through `new Date()`, which shifts the date for a browser west of
  // UTC (BRIEF-U3 #2). The i18n layer still formats the extracted numbers.
  const periodLabel = (period: Pick<AdministrationPeriod, 'code' | 'grain' | 'startDate'>): string => {
    const year = period.startDate.slice(0, 4);
    const month = period.startDate.slice(5, 7);
    const day = period.startDate.slice(8, 10);
    switch (period.grain) {
      case 'MONTH':
        return t('common.monthLabel', { month, year });
      case 'QUARTER':
        return t('templates.issuance.periodQuarterLabel', { quarter: Math.ceil(Number(month) / 3), year });
      case 'YEAR':
        return t('templates.issuance.periodYearLabel', { year });
      case 'DAY':
        return t('templates.issuance.periodDayLabel', { day, month, year });
      default:
        return period.code;
    }
  };

  // The scoped case finds its grain by looking `scope.periodId` up in
  // `data.periods`; a scope pinned to a period the response no longer lists
  // falls back to the raw code rather than guessing.
  const scopePeriodLabel = (scopeValue: TemplateVersionIssuanceScope): string => {
    const period = data?.periods.find((candidate) => candidate.periodId === scopeValue.periodId);
    return period ? periodLabel(period) : scopeValue.periodCode;
  };

  const periodId = scope ? scope.periodId : chosenPeriodId ?? NO_PERIOD;
  const scenarioId = chosenScenarioId ?? data?.scenarios[0]?.scenarioId ?? '';
  const hvId = chosenHvId ?? activeHierarchyVersions[0]?.hvId ?? '';
  const selectedHierarchyVersion = activeHierarchyVersions.find((candidate) => candidate.hvId === hvId) ?? null;
  const canProceed = !loading && !error && periodId !== '' && scenarioId !== '' && hvId !== '';

  const memberMap = hierarchyMembers(selectedHierarchyVersion);
  const unitCount = memberMap.size;
  const consolidatedCount = hierarchyParentIds(selectedHierarchyVersion).size;
  const nothingToIssue = !scope && entityId === ALL_ENTITIES && unitCount === 0;
  const canConfirm = canProceed && !nothingToIssue;

  const handleHierarchyChange = (newHvId: string) => {
    setChosenHvId(newHvId);
    const newVersion = activeHierarchyVersions.find((candidate) => candidate.hvId === newHvId) ?? null;
    if (entityId !== ALL_ENTITIES && !hierarchyMembers(newVersion).has(entityId)) {
      setEntityId(ALL_ENTITIES);
    }
  };

  const submit = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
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
      submittingRef.current = false;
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

  if (step === 'summary') {
    const chosenPeriod = sortedPeriods.find((candidate) => candidate.periodId === periodId) ?? null;
    const periodLabelText = scope ? scopePeriodLabel(scope) : chosenPeriod ? periodLabel(chosenPeriod) : '';

    return (
      <Modal
        closeLabel={t('common.close')}
        description={t('templates.optionWithName', { code: template.code, name: template.name })}
        footer={<>
          <Button onClick={onClose} variant="ghost">{t('common.cancel')}</Button>
          <Button onClick={() => setStep('fields')} variant="ghost">{t('templates.issuance.back')}</Button>
          <Button
            disabled={!canConfirm}
            loading={submitting}
            onClick={() => { if (canConfirm) void submit(); }}
          >
            {t('templates.issuance.confirm')}
          </Button>
        </>}
        onClose={onClose}
        title={t('templates.issuance.title')}
      >
        <div className="issue-dialog__summary">
          <dl className="administration-meta">
            <div>
              <dt>{t('templates.issuance.periodLabel')}</dt>
              <dd>{periodLabelText}</dd>
            </div>
            <div>
              <dt>{t('templates.issuance.hierarchyLabel')}</dt>
              <dd>{selectedHierarchyVersion?.code ?? t('templates.issuance.noActiveHierarchy')}</dd>
            </div>
          </dl>
          {scope ? (
            <p>{t('templates.issuance.summaryUnit', { entityName: scope.entityName })}</p>
          ) : entityId !== ALL_ENTITIES ? (
            <p>{t('templates.issuance.summaryUnit', { entityName: memberMap.get(entityId)?.name ?? '' })}</p>
          ) : nothingToIssue ? (
            <p>{t('templates.issuance.summaryEmpty')}</p>
          ) : (
            <p>{t('templates.issuance.summaryAll', { unitCount, consolidatedCount })}</p>
          )}
          <p className="field__hint">{t('templates.issuance.summarySkipNote')}</p>
        </div>
        {submitError && <InlineError>{submitError}</InlineError>}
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
          disabled={!canProceed}
          onClick={() => { setSubmitError(null); setStep('summary'); }}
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
                periodLabel: scopePeriodLabel(scope),
              })}
              </p>
              <dl className="administration-meta">
                <div>
                  <dt>{t('templates.issuance.entityLabel')}</dt>
                  <dd>{t('templates.optionWithName', { code: scope.entityCode, name: scope.entityName })}</dd>
                </div>
                <div>
                  <dt>{t('templates.issuance.periodLabel')}</dt>
                  <dd>{scopePeriodLabel(scope)}</dd>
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
                {Array.from(memberMap.entries()).map(([memberEntityId, member]) => (
                  <option key={memberEntityId} value={memberEntityId}>
                    {t('templates.optionWithName', { code: member.code, name: member.name })}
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
                <option value={NO_PERIOD}>{t('templates.issuance.periodPlaceholder')}</option>
                {sortedPeriods.map((period) => (
                  <option key={period.periodId} value={period.periodId}>{periodLabel(period)}</option>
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
              onChange={(event) => handleHierarchyChange(event.currentTarget.value)}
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
