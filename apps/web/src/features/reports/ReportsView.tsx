import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../components/ui';
import { LiquidityReport } from './LiquidityReport';
import { ObjectiveReport } from './ObjectiveReport';

type ReportKind = 'liquidity' | 'objective';

export function ReportsView() {
  const { t } = useTranslation();
  const [reportKind, setReportKind] = useState<ReportKind>('liquidity');

  return (
    <div className="reports-view">
      <div className="reports-view__switcher" aria-label={t('reports.switcherLabel')} role="group">
        <Button
          className={reportKind === 'liquidity' ? 'is-selected' : ''}
          variant="ghost"
          onClick={() => setReportKind('liquidity')}
        >
          {t('reports.switcher.liquidity')}
        </Button>
        <Button
          className={reportKind === 'objective' ? 'is-selected' : ''}
          variant="ghost"
          onClick={() => setReportKind('objective')}
        >
          {t('reports.switcher.objective')}
        </Button>
      </div>
      {reportKind === 'liquidity' ? <LiquidityReport /> : <ObjectiveReport />}
    </div>
  );
}
