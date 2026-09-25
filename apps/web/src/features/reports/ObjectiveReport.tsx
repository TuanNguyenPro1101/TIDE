import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ObjectiveReportAttentionItem, ObjectiveReportResponse } from '@tide/shared';

import { GroupedRows, type GroupLevel } from '../../components/GroupedRows';
import { Button, EmptyState, Select, Table } from '../../components/ui';
import { formatNumber, formatPeriodCode } from '../../i18n';
import { ApiRequestError } from '../submissions/api';
import { useIssuancePeriods } from '../submissions/hooks';
import { useObjectiveReport } from './hooks';

function errorMessage(error: unknown, t: (key: string, options?: Record<string, unknown>) => string): string {
  return error instanceof ApiRequestError ? t(error.messageKey, error.params) : t('errors.unexpected');
}

export function ObjectiveReportTable({ data }: { data: ObjectiveReportResponse }) {
  const { t } = useTranslation();
  const attentionLevels = useMemo<GroupLevel<ObjectiveReportAttentionItem>[]>(() => [{
    groupKey: (item) => item.entityId,
    label: (item) => item.entityName,
    compareGroups: (a, b) => a.entityName.localeCompare(b.entityName, 'vi-VN', { sensitivity: 'base' }),
    detail: (items) => {
      const notMet = items.filter((item) => item.statusCode === 'Không đạt').length;
      return notMet > 0 ? t('reports.objective.groupNotMet', { count: notMet }) : null;
    },
  }], [t]);
  return (
    <section className="workspace-panel objective-report__panel" aria-labelledby="objective-report-heading">
      <div className="panel-heading">
        <div>
          <h1 id="objective-report-heading">{t('reports.objective.title')}</h1>
          <p className="panel-description">{t('reports.objective.description')}</p>
        </div>
        <div className="objective-report__summary">
          <div>
            <span>{t('reports.objective.totalLabel')}</span>
            <strong className="numeric">{formatNumber(data.summary.objectiveCount)}</strong>
          </div>
          <div>
            <span>{t('reports.objective.linkedTitle')}</span>
            <strong>{t('reports.objective.linkedSummary', {
              linked: data.summary.linkedObjectiveCount,
              total: data.summary.objectiveCount,
              percent: data.summary.linkedPercent ?? 0,
            })}</strong>
          </div>
          <div>
            <span>{t('reports.objective.pendingSummaryTitle')}</span>
            <strong>{t('reports.objective.pendingSummary', { count: data.pending.length })}</strong>
          </div>
        </div>
      </div>

      <div className="objective-report__status-grid" aria-label={t('reports.objective.statusSummary')}>
        {data.summary.statusCounts.map((item) => (
          <div className="objective-report__status-card" key={item.statusCode}>
            <span>{item.statusCode}</span>
            <strong className="numeric">{formatNumber(item.count)}</strong>
          </div>
        ))}
      </div>

      <div className="objective-report__section">
        <div className="objective-report__section-heading">
          <div>
            <h2>{t('reports.objective.entityTitle')}</h2>
            <p>{t('reports.objective.entityDescription')}</p>
          </div>
        </div>
        <Table caption={t('reports.objective.entityCaption')}>
          <thead>
            <tr>
              <th scope="col">{t('reports.entity')}</th>
              {data.summary.statusCounts.map((item) => <th scope="col" key={item.statusCode}>{item.statusCode}</th>)}
              <th scope="col">{t('reports.objective.linkedColumn')}</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <tr key={row.entityId}>
                <th scope="row">
                  <span className="table-primary">{row.entityName}</span>
                </th>
                {row.statusCounts.map((item) => (
                  <td className="numeric-cell" key={item.statusCode}>{formatNumber(item.count)}</td>
                ))}
                <td>{t('reports.objective.linkedCell', {
                  linked: row.linkedObjectiveCount,
                  total: row.objectiveCount,
                  percent: row.linkedPercent ?? 0,
                })}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>

      <div className="objective-report__section">
        <div className="objective-report__section-heading">
          <div>
            <h2>{t('reports.objective.attentionTitle')}</h2>
            <p>{t('reports.objective.attentionDescription')}</p>
          </div>
          <span className="objective-report__count numeric">{formatNumber(data.attention.length)}</span>
        </div>
        {/* One collapsible group per unit, founder's request 2026-09-25: a
            flat list of every unit's objectives could not be followed. The
            unit is the group header, so the leaf table does not repeat it. */}
        <GroupedRows
          forceExpanded={false}
          levels={attentionLevels}
          rows={data.attention}
          renderLeaf={(items) => (
            <Table caption={t('reports.objective.attentionCaption')}>
              <thead>
                <tr>
                  <th scope="col">{t('reports.objective.objective')}</th>
                  <th scope="col">{t('reports.objective.measure')}</th>
                  <th scope="col">{t('reports.objective.status')}</th>
                  <th scope="col">{t('reports.objective.result')}</th>
                  <th scope="col">{t('reports.objective.explanation')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={`${item.entityId}:${item.objectiveCode}:${item.measure}`}>
                    <th scope="row">{item.objectiveCode}</th>
                    <td>{item.measure}</td>
                    <td><span className="objective-report__status-text">{item.statusCode}</span></td>
                    <td className="numeric-cell">{item.quarterResult ?? t('reports.objective.noResult')}</td>
                    <td>{item.explanation ?? t('reports.objective.noExplanation')}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        />
        {data.attention.length === 0 && <p className="objective-report__empty">{t('reports.objective.noAttention')}</p>}
      </div>

      <div className="objective-report__section">
        <div className="objective-report__section-heading">
          <div>
            <h2>{t('reports.objective.pendingTitle')}</h2>
            <p>{t('reports.objective.pendingDescription')}</p>
          </div>
          <span className="objective-report__count numeric">{formatNumber(data.pending.length)}</span>
        </div>
        <Table caption={t('reports.objective.pendingCaption')}>
          <thead>
            <tr>
              <th scope="col">{t('reports.entity')}</th>
              <th scope="col">{t('reports.objective.pendingReason')}</th>
              <th scope="col">{t('reports.objective.currentState')}</th>
            </tr>
          </thead>
          <tbody>
            {data.pending.map((item) => (
              <tr key={item.entityId}>
                <th scope="row">
                  <span className="table-primary">{item.entityName}</span>
                </th>
                <td>{t(`reports.objective.pendingReasons.${item.reason}`)}</td>
                <td>{item.currentState ? t(`states.${item.currentState}`) : t('common.notAvailable')}</td>
              </tr>
            ))}
          </tbody>
        </Table>
        {data.pending.length === 0 && <p className="objective-report__empty">{t('reports.objective.noPending')}</p>}
      </div>
    </section>
  );
}

export function ObjectiveReport({ entityId }: { entityId?: string }) {
  const { t } = useTranslation();
  const periods = useIssuancePeriods();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const options = periods.data?.periods ?? [];
  const quarterOptions = useMemo(
    () => options.filter((option) => /^\d{4}-Q\d+$/u.test(option.code)),
    [options],
  );
  const defaultOption = quarterOptions.find((option) => option.hasApprovedData) ?? quarterOptions[0] ?? null;
  const selected = quarterOptions.find((option) => `${option.periodId}:${option.scenarioId}` === selectedKey)
    ?? defaultOption;
  const { data, loading, error, reload } = useObjectiveReport(
    selected?.periodId ?? null,
    selected?.scenarioId ?? null,
    entityId,
  );

  useEffect(() => {
    if (defaultOption === null) {
      setSelectedKey(null);
      return;
    }
    const defaultKey = `${defaultOption.periodId}:${defaultOption.scenarioId}`;
    if (selectedKey === null || !quarterOptions.some((option) => `${option.periodId}:${option.scenarioId}` === selectedKey)) {
      setSelectedKey(defaultKey);
    }
  }, [defaultOption, quarterOptions, selectedKey]);

  if (periods.loading && periods.data === null) {
    return <EmptyState loading title={t('reports.loadingTitle')} description={t('reports.loadingDescription')} />;
  }
  if (periods.error && periods.data === null) {
    return (
      <section className="content-card">
        <EmptyState title={t('reports.errorTitle')} description={errorMessage(periods.error, t)} icon="activity" />
        <Button variant="secondary" onClick={() => { void periods.reload(); }}>{t('common.refresh')}</Button>
      </section>
    );
  }
  if (!selected) return <EmptyState title={t('reports.emptyTitle')} description={t('reports.emptyDescription')} />;
  if (loading && data === null) {
    return <EmptyState loading title={t('reports.loadingTitle')} description={t('reports.loadingDescription')} />;
  }
  if (error && data === null) {
    return (
      <section className="content-card">
        <EmptyState title={t('reports.errorTitle')} description={errorMessage(error, t)} icon="activity" />
        <Button variant="secondary" onClick={() => { void reload(); }}>{t('common.refresh')}</Button>
      </section>
    );
  }
  if (!data) return null;

  return (
    <div className="objective-report">
      <div className="objective-report__toolbar" aria-label={t('reports.objective.controlsLabel')} role="group">
        <Select
          id="objective-report-period"
          label={t('reports.period')}
          value={`${selected.periodId}:${selected.scenarioId}`}
          onChange={(event) => setSelectedKey(event.target.value)}
        >
          {quarterOptions.map((option) => (
            <option key={`${option.periodId}:${option.scenarioId}`} value={`${option.periodId}:${option.scenarioId}`}>
              {formatPeriodCode(option.code)}
            </option>
          ))}
        </Select>
        <Button icon="refresh" variant="secondary" onClick={() => { void reload(); }}>{t('common.refresh')}</Button>
      </div>
      <ObjectiveReportTable data={data} />
    </div>
  );
}
