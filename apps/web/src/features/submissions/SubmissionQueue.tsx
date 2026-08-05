import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SubmissionState, SubmissionSummary } from '@tide/shared';
import { formatDate } from '../../i18n';
import { Icon } from '../../components/icons';
import { Badge, Button, EmptyState, Select, Table, TextInput, Checkbox } from '../../components/ui';

type QueueProps = {
  submissions: SubmissionSummary[];
  selectedId: string | null;
  loading: boolean;
  error: string | null;
  onSelect: (submissionId: string) => void;
  onOpen: (submissionId: string) => void;
  onRefresh: () => void;
};

const stateOptions: Array<SubmissionState | 'ALL'> = [
  'ALL',
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'RETURNED',
  'APPROVED',
  'CANCELLED',
];

function stageKey(state: SubmissionState): string {
  return state === 'DRAFT'
    ? 'draft'
    : state === 'SUBMITTED'
      ? 'submitted'
      : state === 'UNDER_REVIEW'
        ? 'underReview'
        : state === 'RETURNED'
          ? 'returned'
          : state === 'APPROVED'
            ? 'approved'
            : 'cancelled';
}

function unitLabel(submission: SubmissionSummary, t: (key: string, options?: Record<string, unknown>) => string): string {
  return t('queue.unitFallback', { id: submission.entityId.slice(-4) });
}

function periodLabel(submission: SubmissionSummary, t: (key: string, options?: Record<string, unknown>) => string): string {
  return t('queue.periodFallback', { id: submission.periodId.slice(-4) });
}

export function SubmissionQueue({ submissions, selectedId, loading, error, onSelect, onOpen, onRefresh }: QueueProps) {
  const { t } = useTranslation();
  const [stateFilter, setStateFilter] = useState<SubmissionState | 'ALL'>('ALL');
  const [search, setSearch] = useState('');

  const filteredSubmissions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('vi-VN');
    return submissions.filter((submission) => {
      const matchesState = stateFilter === 'ALL' || submission.state === stateFilter;
      const haystack = [
        unitLabel(submission, t),
        periodLabel(submission, t),
        submission.submissionId,
      ].join(' ').toLocaleLowerCase('vi-VN');
      return matchesState && (!query || haystack.includes(query));
    });
  }, [search, stateFilter, submissions, t]);

  const selected = submissions.find((submission) => submission.submissionId === selectedId) ?? filteredSubmissions[0];

  return (
    <div className="queue-layout">
      <section className="workspace-panel queue-panel" aria-labelledby="queue-heading">
        <div className="panel-heading">
          <div>
            <p className="section-kicker">{t('app.workspace')}</p>
            <h1 id="queue-heading">{t('app.queue')}</h1>
            <p className="panel-description">{t('queue.description')}</p>
          </div>
          <Button icon="refresh" variant="secondary" onClick={onRefresh}>{t('common.refresh')}</Button>
        </div>

        <div className="queue-toolbar">
          <Select
            id="state-filter"
            label={t('queue.stateFilter')}
            value={stateFilter}
            onChange={(event) => setStateFilter(event.target.value as SubmissionState | 'ALL')}
          >
            {stateOptions.map((state) => (
              <option key={state} value={state}>
                {state === 'ALL' ? t('common.all') : t(`states.${state}`)}
              </option>
            ))}
          </Select>
          <TextInput
            id="submission-search"
            label={t('common.search')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('queue.searchPlaceholder')}
          />
          <div className="toolbar-summary">
            <span className="toolbar-summary__label">{t('common.selected')}</span>
            <strong className="numeric">{t('queue.selectedCount', { count: filteredSubmissions.length })}</strong>
          </div>
        </div>

        {loading ? (
          <EmptyState title={t('queue.loadingTitle')} description={t('queue.loadingDescription')} />
        ) : error ? (
          <EmptyState title={t('queue.errorTitle')} description={error} icon="activity" />
        ) : filteredSubmissions.length === 0 ? (
          <EmptyState title={t('common.noResults')} description={t('common.noResultsDescription')} icon="search" />
        ) : (
          <Table caption={t('queue.tableCaption')}>
            <thead>
              <tr>
                <th scope="col" className="table__select"><span className="sr-only">{t('common.selected')}</span></th>
                <th scope="col">{t('queue.unit')}</th>
                <th scope="col">{t('queue.period')}</th>
                <th scope="col">{t('queue.state')}</th>
                <th scope="col" className="numeric-cell">{t('queue.version')}</th>
                <th scope="col" className="numeric-cell">{t('queue.dueDate')}</th>
                <th scope="col" className="table__action"><span className="sr-only">{t('queue.preview')}</span></th>
              </tr>
            </thead>
            <tbody>
              {filteredSubmissions.map((submission) => {
                const isSelected = submission.submissionId === selectedId;
                return (
                  <tr className={isSelected ? 'is-selected' : ''} key={submission.submissionId} onClick={() => onSelect(submission.submissionId)}>
                    <td className="table__select">
                      <Checkbox
                        aria-label={t('queue.openDetail', { id: submission.submissionId.slice(-4) })}
                        checked={isSelected}
                        onChange={() => onSelect(submission.submissionId)}
                        label={<span className="sr-only">{t('queue.openDetail', { id: submission.submissionId.slice(-4) })}</span>}
                      />
                    </td>
                    <td>
                      <div className="table-primary">{unitLabel(submission, t)}</div>
                      <div className="table-secondary numeric">{t('common.identifierValue', { id: submission.submissionId.slice(-4) })}</div>
                    </td>
                    <td className="numeric">{periodLabel(submission, t)}</td>
                    <td><Badge state={submission.state}>{t(`states.${submission.state}`)}</Badge></td>
                    <td className="numeric-cell">{submission.versionNo}</td>
                    <td className="numeric-cell">{formatDate(submission.dueAt)}</td>
                    <td className="table__action">
                      <button className="row-action" onClick={(event) => { event.stopPropagation(); onOpen(submission.submissionId); }} type="button">
                        <span>{t('common.viewDetail')}</span>
                        <Icon name="chevron-right" size={16} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </section>

      {selected && !loading && !error && (
        <aside className="preview-panel" aria-labelledby="preview-heading">
          <div className="preview-panel__header">
            <div>
              <p className="section-kicker">{t('queue.preview')}</p>
              <h2 id="preview-heading">{unitLabel(selected, t)}</h2>
            </div>
            <Badge state={selected.state}>{t(`states.${selected.state}`)}</Badge>
          </div>
          <dl className="meta-list">
            <div><dt>{t('queue.period')}</dt><dd>{periodLabel(selected, t)}</dd></div>
            <div><dt>{t('queue.version')}</dt><dd className="numeric">{selected.versionNo}</dd></div>
            <div><dt>{t('queue.dueDate')}</dt><dd className="numeric">{formatDate(selected.dueAt)}</dd></div>
            <div><dt>{t('detail.currentStage')}</dt><dd>{t(`stages.${stageKey(selected.state)}`)}</dd></div>
          </dl>
          {selected.state === 'RETURNED' && (
            <div className="preview-alert">
              <span className="preview-alert__dot" aria-hidden="true" />
              <div>
                <strong>{t('detail.returnReason')}</strong>
                <p>{t('queue.returnedNotice')}</p>
              </div>
            </div>
          )}
          <Button className="button--full" onClick={() => onOpen(selected.submissionId)}>{t('common.viewDetail')}</Button>
        </aside>
      )}
    </div>
  );
}
