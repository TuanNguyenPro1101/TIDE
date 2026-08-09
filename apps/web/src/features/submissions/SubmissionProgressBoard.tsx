import { useTranslation } from 'react-i18next';
import type { IssuanceProgressResponse, SubmissionState } from '@tide/shared';

import { Badge, Button, EmptyState, Table } from '../../components/ui';
import { ApiRequestError } from './api';
import { useIssuanceProgress } from './hooks';
import { formatDate, formatDateTime, formatNumber } from '../../i18n';

type SubmissionProgressBoardProps = {
  periodId: string | null;
  scenarioId: string | null;
};

const states: readonly SubmissionState[] = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'RETURNED',
  'APPROVED',
  'CANCELLED',
];

function errorMessage(error: unknown, t: (key: string, options?: Record<string, unknown>) => string): string {
  return error instanceof ApiRequestError ? t(error.messageKey, error.params) : t('errors.unexpected');
}

function stateLabel(state: SubmissionState, t: (key: string) => string): string {
  return t(`states.${state}`);
}

function kindLabel(kind: IssuanceProgressResponse['items'][number]['kind'], t: (key: string) => string): string {
  return t(`progress.kind.${kind}`);
}

export function SubmissionProgressBoard({ periodId, scenarioId }: SubmissionProgressBoardProps) {
  const { t } = useTranslation();
  const { data, loading, error, reload } = useIssuanceProgress(periodId, scenarioId);

  if (!periodId || !scenarioId) {
    return <EmptyState title={t('progress.emptyTitle')} description={t('progress.emptyDescription')} />;
  }
  if (loading && !data) {
    return <EmptyState title={t('progress.loadingTitle')} description={t('progress.loadingDescription')} />;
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

  return (
    <div className="progress-board">
      <section className="workspace-panel progress-board__panel" aria-labelledby="progress-heading">
        <div className="panel-heading">
          <div>
            <p className="section-kicker">{t('app.workspace')}</p>
            <h1 id="progress-heading">{t('progress.title')}</h1>
            <p className="panel-description">{t('progress.description')}</p>
          </div>
          <Button icon="refresh" variant="secondary" onClick={() => { void reload(); }}>{t('common.refresh')}</Button>
        </div>

        <div className="progress-summary" aria-label={t('progress.summaryLabel')}>
          {states.map((state) => {
            const count = data.summary.find((item) => item.state === state)?.count ?? 0;
            return (
              <div className="progress-summary__item" key={state}>
                <span>{stateLabel(state, t)}</span>
                <strong className="numeric">{formatNumber(count)}</strong>
              </div>
            );
          })}
        </div>

        <Table caption={t('progress.tableCaption')}>
          <thead>
            <tr>
              <th scope="col">{t('progress.entity')}</th>
              <th scope="col">{t('progress.kindLabel')}</th>
              <th scope="col">{t('progress.state')}</th>
              <th scope="col" className="numeric-cell">{t('progress.dueAt')}</th>
              <th scope="col" className="numeric-cell">{t('progress.workingDaysRemaining')}</th>
              <th scope="col">{t('progress.lastEvent')}</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => {
              const overdue = item.workingDaysRemaining !== null && item.workingDaysRemaining < 0;
              return (
                <tr className={overdue ? 'progress-row progress-row--overdue' : 'progress-row'} key={item.submissionId}>
                  <td>
                    <div className="table-primary">{item.entityCode}</div>
                    <div className="table-secondary">{item.entityName}</div>
                  </td>
                  <td>{kindLabel(item.kind, t)}</td>
                  <td><Badge state={item.state}>{stateLabel(item.state, t)}</Badge></td>
                  <td className="numeric-cell">{formatDate(item.dueAt)}</td>
                  <td className="numeric-cell">
                    {item.workingDaysRemaining === null
                      ? t('common.notAvailable')
                      : formatNumber(item.workingDaysRemaining)}
                  </td>
                  <td>
                    {item.lastEvent === null
                      ? t('progress.noEvent')
                      : <span>{item.lastEvent.actor}{t('common.separator')}{formatDateTime(item.lastEvent.at)}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
        {error !== null && error !== undefined && <p className="inline-error">{errorMessage(error, t)}</p>}
      </section>
    </div>
  );
}
