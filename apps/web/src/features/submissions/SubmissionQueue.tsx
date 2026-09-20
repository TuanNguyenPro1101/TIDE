import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SubmissionState, SubmissionSummary } from '@tide/shared';
import { formatDate, formatPeriodCode } from '../../i18n';
import { Icon } from '../../components/icons';
import { GroupedRows, type GroupLevel } from '../../components/GroupedRows';
import { Badge, Button, EmptyState, Select, Table, TextInput } from '../../components/ui';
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

export function SubmissionQueue({ submissions, selectedId, loading, error, onOpen, onRefresh }: QueueProps) {
  const { t } = useTranslation();
  const [stateFilter, setStateFilter] = useState<SubmissionState | 'ALL'>('ALL');
  const [periodFilter, setPeriodFilter] = useState('ALL');
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [sortState, setSortState] = useState<SortState>(null);
  // Read once at mount: this decides the initial fold, not the live layout —
  // the CSS handles resizing, and re-folding under a reader who just opened
  // the panel would be worse than leaving it as they left it.
  const [filtersOpen, setFiltersOpen] = useState(
    () => typeof window === 'undefined' || !window.matchMedia?.('(max-width: 840px)').matches,
  );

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

  const filtered = stateFilter !== 'ALL'
    || periodFilter !== 'ALL'
    || effectiveEntityFilter !== 'ALL'
    || search.trim() !== '';
  // template → period → entity, per the founder's biểu mẫu → kỳ → đơn vị
  // request. Sorting (sortState, above) is applied to the flat list first, so
  // it orders rows within their group; the groups themselves keep this fixed
  // order regardless of sortState.
  const queueLevels = useMemo<GroupLevel<SubmissionSummary>[]>(() => [
    {
      groupKey: (submission) => submission.templateCode,
      label: (submission) => submissionTemplateLabel(submission, t),
      compareGroups: (a, b) => a.templateName.localeCompare(b.templateName, 'vi-VN', { sensitivity: 'base' }),
    },
    {
      groupKey: (submission) => submission.periodCode,
      // Newest period first.
      label: (submission) => submissionPeriodLabel(submission, t),
      compareGroups: (a, b) => b.periodCode.localeCompare(a.periodCode, 'vi-VN', { numeric: true, sensitivity: 'base' }),
    },
    // No entity level: on real data a (template, period, entity) group holds
    // exactly one submission, so a third level paints a nine-column header
    // above every single row and costs a click to reach it. The unit stays a
    // sortable column inside the leaf, where it can still be compared across
    // units. Founder's call, 2026-09-20.
  ], [t]);
  const clearFilters = () => {
    setStateFilter('ALL');
    setPeriodFilter('ALL');
    setEntityFilter('ALL');
    setSearch('');
  };

  return (
    <div className="queue-layout">
      <section className="workspace-panel queue-panel stacked-rows" aria-labelledby="queue-heading">
        <div className="panel-heading">
          <div className="panel-heading__title">
            <h1 id="queue-heading">{t('app.queue')}</h1>
            <p className="panel-heading__count numeric">
              {filtered
                ? t('queue.countFiltered', { shown: filteredSubmissions.length, total: submissions.length })
                : t('queue.countAll', { count: submissions.length })}
            </p>
          </div>
          <Button icon="refresh" variant="secondary" onClick={onRefresh}>{t('common.refresh')}</Button>
        </div>

        {/* On a phone four stacked selects push the first row of data ~600px
            down the page, and the reader came for the data. The filters start
            folded on narrow screens and stay open on wide ones, where one row
            of controls costs nothing. */}
        <div className="queue-filters">
          <button
            aria-controls="queue-filters-panel"
            aria-expanded={filtersOpen}
            className="queue-filters__summary"
            onClick={() => setFiltersOpen((open) => !open)}
            type="button"
          >
            <Icon name="sliders" size={16} />
            {t('common.filters')}
            <Icon name={filtersOpen ? 'chevron-down' : 'chevron-right'} size={14} />
          </button>
          <div className="queue-toolbar" hidden={!filtersOpen} id="queue-filters-panel">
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
            {filtered && (
              <button className="text-button queue-toolbar__clear" onClick={clearFilters} type="button">
                <Icon name="close" size={14} />
                {t('common.clearFilters')}
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <EmptyState loading title={t('queue.loadingTitle')} description={t('queue.loadingDescription')} />
        ) : error ? (
          <EmptyState title={t('queue.errorTitle')} description={error} icon="activity" />
        ) : visibleSubmissions.length === 0 ? (
          <EmptyState
            title={t('common.noResults')}
            description={filtered ? t('queue.emptyFilteredDescription') : t('common.noResultsDescription')}
            icon="search"
            action={filtered
              ? <Button onClick={clearFilters} variant="secondary">{t('common.clearFilters')}</Button>
              : undefined}
          />
        ) : (
          <GroupedRows
            forceExpanded={filtered}
            levels={queueLevels}
            rows={visibleSubmissions}
            renderLeaf={(rows) => (
              <Table caption={t('queue.tableCaption')}>
                <thead>
                  <tr>
                    <SortableHeader label={t('queue.unit')} sortKey="entity" sortState={sortState} t={t} onSort={(key) => setSortState((current) => nextSortState(current, key))} />
                    <SortableHeader label={t('queue.templateName')} sortKey="template" sortState={sortState} t={t} onSort={(key) => setSortState((current) => nextSortState(current, key))} />
                    <SortableHeader label={t('queue.period')} sortKey="period" sortState={sortState} t={t} onSort={(key) => setSortState((current) => nextSortState(current, key))} />
                    <SortableHeader label={t('queue.kindLabel')} sortKey="kind" sortState={sortState} t={t} onSort={(key) => setSortState((current) => nextSortState(current, key))} />
                    <SortableHeader label={t('queue.state')} sortKey="state" sortState={sortState} t={t} onSort={(key) => setSortState((current) => nextSortState(current, key))} />
                    <SortableHeader className="numeric-cell" label={t('queue.version')} sortKey="version" sortState={sortState} t={t} onSort={(key) => setSortState((current) => nextSortState(current, key))} />
                    <SortableHeader className="numeric-cell" label={t('queue.dueDate')} sortKey="dueDate" sortState={sortState} t={t} onSort={(key) => setSortState((current) => nextSortState(current, key))} />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((submission) => {
                    const isSelected = submission.submissionId === selectedId;
                    return (
                      <tr
                        className={`row-openable ${isSelected ? 'is-selected' : ''}`.trim()}
                        key={submission.submissionId}
                        onClick={() => onOpen(submission.submissionId)}
                      >
                        <td>
                          <button
                            aria-label={submissionAccessibleLabel(submission, t)}
                            className="row-open"
                            onClick={(event) => { event.stopPropagation(); onOpen(submission.submissionId); }}
                            type="button"
                          >
                            {submissionEntityLabel(submission, t)}
                          </button>
                        </td>
                        <td data-label={t('queue.templateName')}>{submissionTemplateLabel(submission, t)}</td>
                        <td className="numeric" data-label={t('queue.period')}>{submissionPeriodLabel(submission, t)}</td>
                        <td data-label={t('queue.kindLabel')}>{submissionKindLabel(submission, t)}</td>
                        <td data-label={t('queue.state')}><Badge state={submission.state}>{t(`states.${submission.state}`)}</Badge></td>
                        <td className="numeric-cell" data-label={t('queue.version')}>{submission.versionNo}</td>
                        <td className="numeric-cell" data-label={t('queue.dueDate')}>{formatDate(submission.dueAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          />
        )}
      </section>
    </div>
  );
}
