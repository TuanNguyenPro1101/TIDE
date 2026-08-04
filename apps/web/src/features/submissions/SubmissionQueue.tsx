import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SubmissionState } from '@tide/shared';
import { formatDate } from '../../i18n';
import { Icon } from '../../components/icons';
import { Badge, Button, EmptyState, Select, Table, TextInput, Checkbox } from '../../components/ui';
import type { DemoSubmission } from './fixture';

type QueueProps = {
  submissions: DemoSubmission[];
  selectedId: string;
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

function unitLabel(unitKey: DemoSubmission['unitKey'], t: (key: string) => string): string {
  return t(`demo.units.${unitKey}`);
}

export function SubmissionQueue({ submissions, selectedId, onSelect, onOpen, onRefresh }: QueueProps) {
  const { t } = useTranslation();
  const [stateFilter, setStateFilter] = useState<SubmissionState | 'ALL'>('ALL');
  const [search, setSearch] = useState('');

  const filteredSubmissions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('vi-VN');
    return submissions.filter((submission) => {
      const matchesState = stateFilter === 'ALL' || submission.summary.state === stateFilter;
      const haystack = [
        unitLabel(submission.unitKey, t),
        t('demo.period'),
        submission.summary.submissionId,
      ].join(' ').toLocaleLowerCase('vi-VN');
      return matchesState && (!query || haystack.includes(query));
    });
  }, [search, stateFilter, submissions, t]);

  const selected = submissions.find((submission) => submission.summary.submissionId === selectedId) ?? submissions[0];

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

        {filteredSubmissions.length === 0 ? (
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
                const isSelected = submission.summary.submissionId === selectedId;
                return (
                  <tr className={isSelected ? 'is-selected' : ''} key={submission.summary.submissionId} onClick={() => onSelect(submission.summary.submissionId)}>
                    <td className="table__select">
                      <Checkbox
                        aria-label={t('queue.openDetail', { id: submission.summary.submissionId.slice(-4) })}
                        checked={isSelected}
                        onChange={() => onSelect(submission.summary.submissionId)}
                        label={<span className="sr-only">{t('queue.openDetail', { id: submission.summary.submissionId.slice(-4) })}</span>}
                      />
                    </td>
                    <td>
                      <div className="table-primary">{unitLabel(submission.unitKey, t)}</div>
                      <div className="table-secondary numeric">{t('common.identifierValue', { id: submission.summary.submissionId.slice(-4) })}</div>
                    </td>
                    <td className="numeric">{t('demo.period')}</td>
                    <td><Badge state={submission.summary.state}>{t(`states.${submission.summary.state}`)}</Badge></td>
                    <td className="numeric-cell">{submission.summary.versionNo}</td>
                    <td className="numeric-cell">{formatDate(submission.summary.dueAt)}</td>
                    <td className="table__action">
                      <button className="row-action" onClick={(event) => { event.stopPropagation(); onOpen(submission.summary.submissionId); }} type="button">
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

      {selected && (
        <aside className="preview-panel" aria-labelledby="preview-heading">
          <div className="preview-panel__header">
            <div>
              <p className="section-kicker">{t('queue.preview')}</p>
              <h2 id="preview-heading">{unitLabel(selected.unitKey, t)}</h2>
            </div>
            <Badge state={selected.summary.state}>{t(`states.${selected.summary.state}`)}</Badge>
          </div>
          <dl className="meta-list">
            <div><dt>{t('queue.period')}</dt><dd>{t('demo.period')}</dd></div>
            <div><dt>{t('queue.version')}</dt><dd className="numeric">{selected.summary.versionNo}</dd></div>
            <div><dt>{t('queue.dueDate')}</dt><dd className="numeric">{formatDate(selected.summary.dueAt)}</dd></div>
            <div><dt>{t('detail.currentStage')}</dt><dd>{t(`demo.stages.${selected.stageKey}`)}</dd></div>
          </dl>
          {selected.returnedReasonKey && (
            <div className="preview-alert">
              <span className="preview-alert__dot" aria-hidden="true" />
              <div>
                <strong>{t('detail.returnReason')}</strong>
                <p>{t(selected.returnedReasonKey)}</p>
              </div>
            </div>
          )}
          <Button className="button--full" onClick={() => onOpen(selected.summary.submissionId)}>{t('common.viewDetail')}</Button>
        </aside>
      )}
    </div>
  );
}
