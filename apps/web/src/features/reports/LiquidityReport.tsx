import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { LiquidityReportResponse } from '@tide/shared';

import { Badge, Button, EmptyState, Select, Table } from '../../components/ui';
import { formatMoney, formatPeriodCode, formatNumber } from '../../i18n';
import { ApiRequestError } from '../submissions/api';
import { useIssuancePeriods } from '../submissions/hooks';
import { useLiquidityReport } from './hooks';

function errorMessage(error: unknown, t: (key: string, options?: Record<string, unknown>) => string): string {
  return error instanceof ApiRequestError ? t(error.messageKey, error.params) : t('errors.unexpected');
}

function moneyLabel(
  value: LiquidityReportResponse['rows'][number]['values'][number]['closingBalance'],
  t: (key: string) => string,
): string {
  if (value === null) return t('reports.noValue');
  return formatMoney(Number(value.valueNum), value.currencyCode);
}

function Metric({
  label,
  value,
  t,
}: {
  label: string;
  value: LiquidityReportResponse['rows'][number]['values'][number]['closingBalance'];
  t: (key: string) => string;
}) {
  return (
    <div className="liquidity-report__metric">
      <span className="liquidity-report__metric-label">{label}</span>
      <strong className="numeric">{moneyLabel(value, t)}</strong>
    </div>
  );
}

export function LiquidityReportTable({ data, controls }: { data: LiquidityReportResponse; controls?: ReactNode }) {
  const { t } = useTranslation();
  const reportedCount = data.rows.filter((row) => row.status === 'REPORTED').length;

  return (
    <section className="workspace-panel liquidity-report__panel" aria-labelledby="liquidity-report-heading">
      <div className="panel-heading">
        <div>
          <h1 id="liquidity-report-heading">{t('reports.title')}</h1>
          <p className="panel-description">{t('reports.description')}</p>
        </div>
        <div className="liquidity-report__header-tools">
          {controls}
          <div className="liquidity-report__summary" aria-label={t('reports.summaryLabel')}>
            <span>{t('reports.reportedUnits')}</span>
            <strong className="numeric">{t('reports.summaryValue', {
              reported: formatNumber(reportedCount),
              total: formatNumber(data.rows.length),
            })}</strong>
          </div>
        </div>
      </div>

      <div className="liquidity-report__table-wrap">
        <Table caption={t('reports.tableCaption')}>
          <thead>
            <tr>
              <th scope="col">{t('reports.entity')}</th>
              {data.periods.map((period) => <th className="numeric-cell" key={period.periodId} scope="col">{formatPeriodCode(period.code)}</th>)}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => {
              const reported = row.status === 'REPORTED';
              return (
                <tr className={reported ? undefined : 'liquidity-report__not-reported-row'} key={row.entityId}>
                  <th scope="row">
                    <div className="liquidity-report__unit">
                      <span className="table-primary">{row.entityName}</span>
                      <span className="table-secondary table-secondary--own-line">{row.entityCode}</span>
                    </div>
                    <Badge state={reported ? 'APPROVED' : 'DRAFT'}>
                      {reported ? t('reports.reported') : t('reports.notReported')}
                    </Badge>
                  </th>
                  {row.values.map((value) => (
                    <td className="liquidity-report__value" key={value.periodId}>
                      {reported ? (
                        <>
                          <Metric label={t('reports.closingBalance')} t={t} value={value.closingBalance} />
                          <Metric label={t('reports.minimumBuffer')} t={t} value={value.minimumBuffer} />
                          <Metric label={t('reports.fundingNeed')} t={t} value={value.fundingNeed} />
                        </>
                      ) : (
                        <span className="liquidity-report__not-reported">
                          <span aria-hidden="true">{t('common.notAvailable')}</span>
                          <span className="sr-only">{t('reports.notReported')}</span>
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
            {data.rows.length > 1 && (
              <tr className="liquidity-report__total-row">
                <th scope="row">{t('reports.totalFundingNeed')}</th>
                {data.totals.map((total) => (
                  <td className="numeric-cell" key={total.periodId}>
                    {total.fundingNeed === null
                      ? t('reports.awaitingAllUnits')
                      : moneyLabel(total.fundingNeed, t)}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </Table>
      </div>
    </section>
  );
}

export function LiquidityReport() {
  const { t } = useTranslation();
  const periods = useIssuancePeriods();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const options = periods.data?.periods ?? [];
  const defaultOption = options.find((option) => option.hasApprovedData) ?? options[0] ?? null;
  const selected = options.find((option) => `${option.periodId}:${option.scenarioId}` === selectedKey)
    ?? defaultOption;
  const visibleSelected = options.length > 0 && options.some((option) => option.hasApprovedData)
    ? selected
    : null;
  const { data, loading, error, reload } = useLiquidityReport(
    visibleSelected?.periodId ?? null,
    visibleSelected?.scenarioId ?? null,
  );

  useEffect(() => {
    if (defaultOption === null) {
      setSelectedKey(null);
      return;
    }
    const defaultKey = `${defaultOption.periodId}:${defaultOption.scenarioId}`;
    if (selectedKey === null || !options.some((option) => `${option.periodId}:${option.scenarioId}` === selectedKey)) {
      setSelectedKey(defaultKey);
    }
  }, [defaultOption, options, selectedKey]);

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
  if (options.length > 0 && !options.some((option) => option.hasApprovedData)) {
    return <EmptyState title={t('reports.noApprovedDataTitle')} description={t('reports.noApprovedDataDescription')} />;
  }
  if (!visibleSelected) {
    return <EmptyState title={t('reports.emptyTitle')} description={t('reports.emptyDescription')} />;
  }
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
    <div className="liquidity-report">
      <LiquidityReportTable
        data={data}
        controls={(
          <div className="liquidity-report__controls" aria-label={t('reports.controlsLabel')} role="group">
            <Select
              id="liquidity-report-period"
              label={t('reports.period')}
              value={`${visibleSelected.periodId}:${visibleSelected.scenarioId}`}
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
        )}
      />
    </div>
  );
}
