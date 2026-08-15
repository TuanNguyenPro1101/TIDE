import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SubmissionState, SubmissionSummary } from '@tide/shared';
import { formatDate, formatPeriodCode } from '../../i18n';
import { Icon } from '../../components/icons';
import { Badge, Button, EmptyState, Select, Table, TextInput, Checkbox } from '../../components/ui';
import {
  submissionAccessibleLabel,
  submissionEntityLabel,
  submissionKindLabel,
  submissionPeriodLabel,
  submissionTemplateLabel,
} from './labels';

type QueueProps = {
  submissions: SubmissionSummary[];
  selectedId: string | null;
  loading: boolean;
  error: string | null;
  onSelect: (submissionId: string) => void;
  onOpen: (submissionId: string) => void;
  onRefresh: () => void;
};

type SortKey = 'entity' | 'template' | 'period' | 'kind' | 'state' | 'version' | 'dueDate';
type SortDirection = 'asc' | 'desc';
type SortState = { readonly key: SortKey; readonly direction: SortDirection } | null;

function compareSubmissions(a: SubmissionSummary, b: SubmissionSummary, key: SortKey): number {
  if (key === 'version') return a.versionNo - b.versionNo;
  const values: Record<Exclude<SortKey, 'version'>, [string, string]> = {
    entity: [a.entityName, b.entityName],
    template: [a.templateName, b.templateName],
    period: [a.periodCode, b.periodCode],
    kind: [a.kind, b.kind],
    state: [a.state, b.state],
    dueDate: [a.dueAt ?? '', b.dueAt ?? ''],
  };
  return values[key][0].localeCompare(values[key][1], 'vi-VN', { numeric: true, sensitivity: 'base' });
}

function nextSortState(current: SortState, key: SortKey): SortState {
  if (current?.key !== key) return { key, direction: 'asc' };
  if (current.direction === 'asc') return { key, direction: 'desc' };
  return null;
}

function SortableHeader({
  label,
  sortKey,
  sortState,
  onSort,
  t,
  className,
}: {
  label: string;
  sortKey: SortKey;
  sortState: SortState;
  onSort: (key: SortKey) => void;
  t: (key: string, options?: Record<string, unknown>) => string;
  className?: string;
}) {
  const active = sortState?.key === sortKey;
  const ariaSort = active ? (sortState.direction === 'asc' ? 'ascending' : 'descending') : 'none';
  const ariaLabel = active
    ? sortState.direction === 'asc'
      ? t('queue.sortDescending', { column: label })
      : t('queue.sortReset', { column: label })
    : t('queue.sortAscending', { column: label });

  return (
    <th aria-sort={ariaSort} className={className} scope="col">
      <button
        aria-label={label}
        className="table-sort-button"
        onClick={() => onSort(sortKey)}
        title={ariaLabel}
        type="button"
      >
        {label}
      </button>
    </th>
  );
}

const stateOptions: Array<SubmissionState | 'ALL'> = [
  'ALL',
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'RETURNED',
  'APPROVED',
  'CANCELLED',
];

export function SubmissionQueue({ submissions, selectedId, loading, error, onSelect, onOpen, onRefresh }: QueueProps) {
  const { t } = useTranslation();
  const [stateFilter, setStateFilter] = useState<SubmissionState | 'ALL'>('ALL');
  const [periodFilter, setPeriodFilter] = useState('ALL');
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [sortState, setSortState] = useState<SortState>(null);

  const periodOptions = useMemo(() => [...new Set(submissions.map((submission) => submission.periodCode))].sort(), [submissions]);
  const searchableSubmissions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('vi-VN');
    return submissions.filter((submission) => {
      const matchesState = stateFilter === 'ALL' || submission.state === stateFilter;
      const haystack = [
        submissionEntityLabel(submission, t),
        submissionPeriodLabel(submission, t),
        submissionKindLabel(submission, t),
        submissionTemplateLabel(submission, t),
        submission.entityCode,
        submission.periodCode,
        submission.templateCode,
        submission.submissionId,
      ].join(' ').toLocaleLowerCase('vi-VN');
      return matchesState && (!query || haystack.includes(query));
    });
  }, [search, stateFilter, submissions, t]);
  const periodFilteredSubmissions = useMemo(() => searchableSubmissions.filter((submission) => (
    periodFilter === 'ALL' || submission.periodCode === periodFilter
  )), [periodFilter, searchableSubmissions]);
  const entityOptions = useMemo(() => {
    const entities = new Map(periodFilteredSubmissions.map((submission) => [submission.entityId, submission.entityName]));
    return [...entities.entries()].sort((left, right) => left[1].localeCompare(right[1], 'vi-VN'));
  }, [periodFilteredSubmissions]);
  const effectiveEntityFilter = entityOptions.some(([entityId]) => entityId === entityFilter)
    ? entityFilter
    : 'ALL';
  const filteredSubmissions = useMemo(() => periodFilteredSubmissions.filter((submission) => (
    effectiveEntityFilter === 'ALL' || submission.entityId === effectiveEntityFilter
  )), [effectiveEntityFilter, periodFilteredSubmissions]);
  const visibleSubmissions = useMemo(() => {
    if (sortState === null) return filteredSubmissions;
    const direction = sortState.direction === 'asc' ? 1 : -1;
    return [...filteredSubmissions].sort((left, right) => direction * compareSubmissions(left, right, sortState.key));
  }, [filteredSubmissions, sortState]);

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
          <Select
            id="period-filter"
            label={t('queue.periodFilter')}
            value={periodFilter}
            onChange={(event) => setPeriodFilter(event.target.value)}
          >
            <option value="ALL">{t('queue.allPeriods')}</option>
            {periodOptions.map((period) => <option key={period} value={period}>{formatPeriodCode(period)}</option>)}
          </Select>
          {entityOptions.length > 1 && (
            <Select
              id="entity-filter"
              label={t('queue.entityFilter')}
              value={entityFilter}
              onChange={(event) => setEntityFilter(event.target.value)}
            >
              <option value="ALL">{t('queue.allEntities')}</option>
              {entityOptions.map(([entityId, entityName]) => <option key={entityId} value={entityId}>{entityName}</option>)}
            </Select>
          )}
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
        ) : visibleSubmissions.length === 0 ? (
          <EmptyState title={t('common.noResults')} description={t('common.noResultsDescription')} icon="search" />
        ) : (
          <Table caption={t('queue.tableCaption')}>
            <thead>
              <tr>
                <th scope="col" className="table__select"><span className="sr-only">{t('common.selected')}</span></th>
                <SortableHeader label={t('queue.unit')} sortKey="entity" sortState={sortState} t={t} onSort={(key) => setSortState((current) => nextSortState(current, key))} />
                <SortableHeader label={t('queue.templateName')} sortKey="template" sortState={sortState} t={t} onSort={(key) => setSortState((current) => nextSortState(current, key))} />
                <SortableHeader label={t('queue.period')} sortKey="period" sortState={sortState} t={t} onSort={(key) => setSortState((current) => nextSortState(current, key))} />
                <SortableHeader label={t('queue.kindLabel')} sortKey="kind" sortState={sortState} t={t} onSort={(key) => setSortState((current) => nextSortState(current, key))} />
                <SortableHeader label={t('queue.state')} sortKey="state" sortState={sortState} t={t} onSort={(key) => setSortState((current) => nextSortState(current, key))} />
                <SortableHeader className="numeric-cell" label={t('queue.version')} sortKey="version" sortState={sortState} t={t} onSort={(key) => setSortState((current) => nextSortState(current, key))} />
                <SortableHeader className="numeric-cell" label={t('queue.dueDate')} sortKey="dueDate" sortState={sortState} t={t} onSort={(key) => setSortState((current) => nextSortState(current, key))} />
                <th scope="col" className="table__action"><span className="sr-only">{t('common.viewDetail')}</span></th>
              </tr>
            </thead>
            <tbody>
              {visibleSubmissions.map((submission) => {
                const isSelected = submission.submissionId === selectedId;
                return (
                  <tr className={isSelected ? 'is-selected' : ''} key={submission.submissionId} onClick={() => onSelect(submission.submissionId)}>
                    <td className="table__select">
                      <Checkbox
                        aria-label={submissionAccessibleLabel(submission, t)}
                        checked={isSelected}
                        onChange={() => onSelect(submission.submissionId)}
                        label={<span className="sr-only">{submissionAccessibleLabel(submission, t)}</span>}
                      />
                    </td>
                    <td>
                      <div className="table-primary">{submissionEntityLabel(submission, t)}</div>
                    </td>
                    <td>{submissionTemplateLabel(submission, t)}</td>
                    <td className="numeric">{submissionPeriodLabel(submission, t)}</td>
                    <td>{submissionKindLabel(submission, t)}</td>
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
    </div>
  );
}
