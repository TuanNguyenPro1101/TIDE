import { useTranslation } from 'react-i18next';
import { formatGridNumber } from '@tide/grid';
import type { CellHistoryResponse, SubmissionState } from '@tide/shared';

import { InlineError } from '../../components/ui';
import { formatDateTime } from '../../i18n';
import { ApiRequestError } from './api';

type CellHistoryPanelProps = {
  selectedCell: string | null;
  data: CellHistoryResponse | null;
  loading: boolean;
  error: unknown;
  submissionState?: SubmissionState;
};

function errorMessage(error: unknown, t: (key: string, options?: Record<string, unknown>) => string): string {
  return error instanceof ApiRequestError ? t(error.messageKey, error.params) : t('errors.unexpected');
}

export function CellHistoryPanel({ selectedCell, data, loading, error, submissionState }: CellHistoryPanelProps) {
  const { t } = useTranslation();

  if (selectedCell === null) return null;

  const formatValue = (value: string | null): string => {
    if (value === null) return t('common.notAvailable');
    const numericValue = Number(value);
    return Number.isFinite(numericValue)
      ? formatGridNumber(numericValue)
      : t('common.notAvailable');
  };

  return (
    <section className="content-card cell-history-card" aria-labelledby="cell-history-heading">
      <div className="content-card__heading">
        <div>
          <h2 id="cell-history-heading">{t('detail.cellHistoryTitle')}</h2>
          <p>{t('detail.cellHistoryCell', { cell: selectedCell })}</p>
        </div>
        {data && (
          <strong className="numeric">
            {t('detail.cellHistoryTotal', {
              value: formatValue(data.totalValue),
              currency: data.currencyCode ?? '',
            })}
          </strong>
        )}
      </div>

      {loading && <p>{t('detail.cellHistoryLoading')}</p>}
      {error !== null && error !== undefined && <InlineError>{String(errorMessage(error, t))}</InlineError>}
      {!loading && !error && data?.components.length === 0 && (
        <p>{t(submissionState === 'DRAFT' || submissionState === 'RETURNED'
          ? 'detail.cellHistoryEmptyUnapproved'
          : 'detail.cellHistoryEmptyNoSource')}</p>
      )}
      {!loading && !error && data && data.components.length > 0 && (
        <div className="cell-history-card__components">
          {data.components.map((component) => (
            <article className="cell-history-card__component" key={`${component.sourceType}:${component.componentKey}:${component.currencyCode}`}>
              <div className="cell-history-card__component-heading">
                <div>
                  <h3>{t(`detail.cellHistorySource.${component.sourceType}`)}</h3>
                  <p>{t('detail.cellHistoryComponent', { key: component.componentKey })}</p>
                </div>
                <strong className="numeric">
                  {t('detail.cellHistoryLiveValue', {
                    value: formatValue(component.liveValue),
                    currency: component.currencyCode,
                  })}
                </strong>
              </div>
              <ul aria-label={t('detail.cellHistoryRows')}>
                  {component.rows.map((row) => (
                    <li key={row.factId} className={row.isLive ? 'cell-history-card__row is-live' : 'cell-history-card__row'}>
                      <dl className="cell-history-card__row-details">
                        <div>
                          <dt>{t('detail.cellHistoryValueLabel')}</dt>
                        <dd className="numeric">{formatValue(row.value)}</dd>
                        </div>
                        <div>
                          <dt>{t('detail.cellHistoryActorLabel')}</dt>
                          <dd>{row.createdBy}</dd>
                        </div>
                        <div>
                          <dt>{t('detail.cellHistoryValidFromLabel')}</dt>
                          <dd>{formatDateTime(row.validFrom)}</dd>
                        </div>
                        <div>
                          <dt>{t('detail.cellHistoryReasonLabel')}</dt>
                          <dd>{row.reason ?? t('detail.cellHistoryNoReason')}</dd>
                        </div>
                      </dl>
                      {row.isLive && <span className="cell-history-card__live">{t('detail.cellHistoryLive')}</span>}
                    </li>
                  ))}
              </ul>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
