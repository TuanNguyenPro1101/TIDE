import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isSubmissionCellEditable } from '@tide/shared';
import { Grid, useSubmissionCellBatch, type GridProps } from '@tide/grid';
import type { DemoSubmission } from './fixture';

type GridWorkspaceProps = {
  submission: DemoSubmission;
  onRegisterFlush: (flush: () => void) => void;
};

const GRID_WORKBOOK = {
  sheets: [{
    name: 'S1',
    cells: [
      { addr: { sheet: 'S1', row: 0, col: 0 }, value: 'INDICATOR', locked: true },
      { addr: { sheet: 'S1', row: 0, col: 1 }, value: 'COMPONENT', locked: true },
      { addr: { sheet: 'S1', row: 0, col: 2 }, value: 'VND', locked: true },
      { addr: { sheet: 'S1', row: 1, col: 0 }, value: 'CASH_OPENING', locked: true },
      { addr: { sheet: 'S1', row: 1, col: 1 }, value: 'INPUT', locked: false },
      { addr: { sheet: 'S1', row: 1, col: 2 }, value: 1_000_000_000, locked: false },
      { addr: { sheet: 'S1', row: 2, col: 0 }, value: 'CASH_OPENING', locked: true },
      { addr: { sheet: 'S1', row: 2, col: 1 }, value: 'ADJUSTMENT', locked: false },
      { addr: { sheet: 'S1', row: 2, col: 2 }, value: 600_000_000, locked: false },
      { addr: { sheet: 'S1', row: 3, col: 0 }, value: 'CASH_RECEIPTS', locked: true },
      { addr: { sheet: 'S1', row: 3, col: 1 }, value: 'INPUT', locked: true },
      { addr: { sheet: 'S1', row: 3, col: 2 }, value: 425_000_000, locked: false },
      { addr: { sheet: 'S1', row: 4, col: 0 }, value: 'CASH_PAYMENTS', locked: true },
      { addr: { sheet: 'S1', row: 4, col: 1 }, value: 'INPUT', locked: true },
      { addr: { sheet: 'S1', row: 4, col: 2 }, value: 220_000_000, locked: false },
      { addr: { sheet: 'S1', row: 5, col: 0 }, value: 'CASH_NET', locked: true },
      { addr: { sheet: 'S1', row: 5, col: 1 }, value: 'DERIVED', locked: true },
      { addr: { sheet: 'S1', row: 5, col: 2 }, value: 205_000_000, locked: true },
    ],
  }],
} satisfies GridProps['workbook'];

export default function GridWorkspace({ submission, onRegisterFlush }: GridWorkspaceProps) {
  const { t } = useTranslation();
  const [savedCells, setSavedCells] = useState(0);
  const readOnly = !isSubmissionCellEditable(submission.summary.state);
  const { push, flush } = useSubmissionCellBatch({
    submissionId: submission.summary.submissionId,
    onFlush: ({ cells }) => setSavedCells(cells.length),
  });

  useEffect(() => {
    onRegisterFlush(flush);
    return () => onRegisterFlush(() => undefined);
  }, [flush, onRegisterFlush]);

  return (
    <section className="grid-workspace" aria-labelledby="grid-heading">
      <div className="grid-workspace__heading">
        <div>
          <h2 id="grid-heading">{t('detail.gridTitle')}</h2>
          <p>{t('detail.gridDescription')}</p>
        </div>
        <span className={`grid-workspace__state ${readOnly ? 'is-readonly' : 'is-editable'}`}>
          {t(readOnly ? 'detail.gridReadOnly' : 'detail.gridEditable')}
        </span>
      </div>
      {savedCells > 0 && <p className="grid-workspace__saved">{t('detail.savedCells', { count: savedCells })}</p>}
      <Grid
        locale="vi"
        onCellsChanged={push}
        readOnly={readOnly}
        workbook={GRID_WORKBOOK}
      />
    </section>
  );
}
