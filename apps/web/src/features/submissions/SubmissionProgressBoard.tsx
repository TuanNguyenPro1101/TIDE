import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { submissionStates, type IssuanceProgressResponse, type SubmissionState } from '@tide/shared';

import { Badge, Button, EmptyState, Select, Table } from '../../components/ui';
import { ApiRequestError } from './api';
import { useIssuancePeriods, useIssuanceProgress } from './hooks';
import { formatDate, formatDateTime, formatNumber, formatPeriodCode } from '../../i18n';

type ProgressSummary = IssuanceProgressResponse['summary'];

/**
 * PROCESSING is never offered as a routine choice, but a submission sitting
 * there is never hidden. Keep its tile out of an otherwise empty board while
 * retaining the row in the detail table and the queue's Tất cả view.
 */
export function visibleProgressStates(summary: ProgressSummary): readonly SubmissionState[] {
  return submissionStates.filter((state) => (
    state !== 'PROCESSING'
    || (summary.find((item) => item.state === state)?.count ?? 0) > 0
  ));
}

function errorMessage(error: unknown, t: (key: string, options?: Record<string, unknown>) => string): string {
  return error instanceof ApiRequestError ? t(error.messageKey, error.params) : t('errors.unexpected');
}

function stateLabel(state: SubmissionState, t: (key: string) => string): string {
  return t(`states.${state}`);
}

function kindLabel(kind: IssuanceProgressResponse['items'][number]['kind'], t: (key: string) => string): string {
  return t(`progress.kind.${kind}`);
}

function nextStepKey(state: SubmissionState): string {
  return `progress.nextSteps.${state}`;
}

type ProgressItem = IssuanceProgressResponse['items'][number];

function isOverdue(item: ProgressItem): boolean {
  return item.workingDaysRemaining !== null
    && item.workingDaysRemaining < 0
    && item.state !== 'APPROVED'
    && item.state !== 'CANCELLED';
}

export function SubmissionProgressBoard({ onOpenSubmission }: { onOpenSubmission: (submissionId: string) => void }) {
  const { t } = useTranslation();
  const periods = useIssuancePeriods();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const options = periods.data?.periods ?? [];
  const selected = options.find((option) => `${option.periodId}:${option.scenarioId}` === selectedKey)
    ?? options[0]
    ?? null;
  const periodId = selected?.periodId ?? null;
  const scenarioId = selected?.scenarioId ?? null;
  const { data, loading, error, reload } = useIssuanceProgress(periodId, scenarioId);

  useEffect(() => {
    if (options.length === 0) {
      setSelectedKey(null);
      return;
    }
    const firstKey = `${options[0]!.periodId}:${options[0]!.scenarioId}`;
    if (selectedKey === null || !options.some((option) => `${option.periodId}:${option.scenarioId}` === selectedKey)) {
      setSelectedKey(firstKey);
    }
  }, [options, selectedKey]);

  if (periods.loading && periods.data === null) {
    return <EmptyState loading title={t('progress.loadingTitle')} description={t('progress.loadingDescription')} />;
  }
  if (periods.error && periods.data === null) {
    return (
      <section className="content-card">
        <EmptyState title={t('progress.errorTitle')} description={errorMessage(periods.error, t)} icon="activity" />
        <Button variant="secondary" onClick={() => { void periods.reload(); }}>{t('common.refresh')}</Button>
      </section>
    );
  }
  if (!selected) {
    return <EmptyState title={t('progress.emptyTitle')} description={t('progress.emptyDescription')} />;
  }
  if (loading && !data) {
    return <EmptyState loading title={t('progress.loadingTitle')} description={t('progress.loadingDescription')} />;
  }
  if (error && !data) {
    return (
      <section className="content-card">
        <EmptyState title={t('progress.errorTitle')} description={errorMessage(error, t)} icon="activity" />
        <Button variant="secondary" onClick={() => { void reload(); }}>{t('common.refresh')}</Button>
      </section>
    );
  }
  if (!data) return null;
  const overdueCount = data.items.filter(isOverdue).length;

  return (
    <div className="progress-board">
      <section className="workspace-panel progress-board__panel stacked-rows" aria-labelledby="progress-heading">
        <div className="panel-heading">
          <h1 id="progress-heading">{t('progress.title')}</h1>
          <div aria-label={t('progress.controlsLabel')} className="progress-board__controls" role="group">
            <Select
              id="progress-period"
              label={t('progress.period')}
              value={`${selected.periodId}:${selected.scenarioId}`}
              onChange={(event) => setSelectedKey(event.target.value)}
            >
              {options.map((option) => (
                <option key={`${option.periodId}:${option.scenarioId}`} value={`${option.periodId}:${option.scenarioId}`}>
                  {formatPeriodCode(option.code)}
                </option>
              ))}
            </Select>
            <Button icon="refresh" variant="secondary" onClick={() => { void reload(); }}>{t('common.refresh')}</Button>
          </div>
        </div>

        <section aria-labelledby="progress-summary-heading" className="progress-overview">
          <div className="progress-section-heading">
            <h2 id="progress-summary-heading">{t('progress.summaryTitle')}</h2>
          </div>
          <dl className="progress-summary" aria-label={t('progress.summaryLabel')}>
            {visibleProgressStates(data.summary).map((state) => {
              const count = data.summary.find((item) => item.state === state)?.count ?? 0;
              return (
                <div
                  className={`progress-summary__item ${count === 0 ? 'is-empty' : ''}`.trim()}
                  data-summary-state={state}
                  key={state}
                >
                  <dt>{stateLabel(state, t)}</dt>
                  <dd className="numeric">{formatNumber(count)}</dd>
                </div>
              );
            })}
            <div
              className={`progress-summary__item progress-summary__item--overdue ${overdueCount === 0 ? 'is-empty' : ''}`.trim()}
              data-summary-state="OVERDUE"
            >
              <dt>{t('progress.overdueCount')}</dt>
              <dd className="numeric">{formatNumber(overdueCount)}</dd>
            </div>
          </dl>
        </section>

        <section aria-labelledby="progress-detail-heading" className="progress-detail">
          <div className="progress-section-heading">
            <h2 id="progress-detail-heading">{t('progress.detailTitle')}</h2>
          </div>
          <Table caption={t('progress.tableCaption')}>
            <thead>
              <tr>
                <th scope="col">{t('progress.record')}</th>
                <th scope="col">{t('progress.template')}</th>
                <th scope="col">{t('progress.state')}</th>
                <th scope="col" className="numeric-cell">{t('progress.dueAt')}</th>
                <th scope="col">{t('progress.lastEvent')}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => {
                const overdue = isOverdue(item);
                return (
                  <tr
                    className={`progress-row row-openable ${overdue ? 'progress-row--overdue' : ''}`.trim()}
                    key={item.submissionId}
                    onClick={() => onOpenSubmission(item.submissionId)}
                  >
                    <td>
                      <div className="progress-row__identity">
                        <button
                          aria-label={t('progress.openFor', {
                            entity: item.entityCode,
                            kind: kindLabel(item.kind, t),
                          })}
                          className="row-open"
                          onClick={(event) => { event.stopPropagation(); onOpenSubmission(item.submissionId); }}
                          type="button"
                        >
                          {item.entityName}
                        </button>
                        <span className="table-technical">{item.entityCode}</span>
                      </div>
                      <div className="table-secondary">{kindLabel(item.kind, t)}</div>
                    </td>
                    <td data-label={t('progress.template')}>
                      <div className="table-primary">{item.templateName}</div>
                      <div className="table-secondary">{item.templateCode}</div>
                    </td>
                    <td data-label={t('progress.state')}>
                      <Badge state={item.state}>{stateLabel(item.state, t)}</Badge>
                      <div className="table-secondary progress-row__next-action">{t(nextStepKey(item.state))}</div>
                    </td>
                    <td className="numeric-cell" data-label={t('progress.dueAt')}>
                      <div className="table-primary numeric">{formatDate(item.dueAt)}</div>
                      <div className="table-secondary progress-row__days">
                        {item.workingDaysRemaining === null
                          ? t('common.notAvailable')
                          : <>
                              <span className="numeric">{formatNumber(item.workingDaysRemaining)}</span>
                              <span>{t('progress.workingDaysUnit')}</span>
                            </>}
                      </div>
                    </td>
                    <td data-label={t('progress.lastEvent')}>
                      {item.lastEvent === null
                        ? t('progress.noEvent')
                        : <div className="progress-row__event">
                            <span className="table-primary numeric">{formatDateTime(item.lastEvent.at)}</span>
                            <span className="table-secondary table-technical">
                              {item.lastEvent.actorName ?? item.lastEvent.actor}
                            </span>
                          </div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </section>
        {error !== null && error !== undefined && <p className="inline-error">{errorMessage(error, t)}</p>}
      </section>
    </div>
  );
}
