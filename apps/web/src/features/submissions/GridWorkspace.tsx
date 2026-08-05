import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isSubmissionCellEditable } from '@tide/shared';
import { Grid, useSubmissionCellBatch, type GridProps } from '@tide/grid';
import type { DemoSubmission } from './fixture';

type GridWorkspaceProps = {
  submission: DemoSubmission;
  onRegisterFlush: (flush: () => void) => void;
};

type Translate = (key: string) => string;

const AMOUNT_NUMBER_FORMAT = '#,##0';

/**
 * Built from translations, not from literals.
 *
 * These headers and labels shipped as `INDICATOR`, `COMPONENT`, `VND`,
 * `CASH_OPENING`, `INPUT` — English identifiers rendered straight onto the
 * screen a finance department types into, two tabs away from the same figures
 * correctly labelled in Vietnamese. D29 forbids it, and
 * `tide/no-hardcoded-display-strings` did not catch it because the strings sat
 * as object property values rather than as JSX text. Every key used here
 * already existed; the grid simply was not reading them.
 */
function gridWorkbook(t: Translate) {
  const rows: readonly { indicator: string; component: string; amount: number; locked: boolean }[] = [
    { indicator: 'CASH_OPENING', component: 'detail.componentInput', amount: 1_000_000_000, locked: false },
    { indicator: 'CASH_OPENING', component: 'detail.componentAdjustment', amount: 600_000_000, locked: false },
    { indicator: 'CASH_RECEIPTS', component: 'detail.componentInput', amount: 425_000_000, locked: false },
    { indicator: 'CASH_PAYMENTS', component: 'detail.componentInput', amount: 220_000_000, locked: false },
    { indicator: 'CASH_NET', component: 'detail.componentDerived', amount: 205_000_000, locked: true },
  ];

  return {
    sheets: [{
      name: 'S1',
      cells: [
        { addr: { sheet: 'S1', row: 0, col: 0 }, value: t('detail.indicator'), locked: true },
        { addr: { sheet: 'S1', row: 0, col: 1 }, value: t('detail.component'), locked: true },
        { addr: { sheet: 'S1', row: 0, col: 2 }, value: t('detail.amountVnd'), locked: true },
        ...rows.flatMap((row, index) => [
          {
            addr: { sheet: 'S1', row: index + 1, col: 0 },
            value: t(`detail.indicatorLabels.${row.indicator}`),
            locked: true,
          },
          { addr: { sheet: 'S1', row: index + 1, col: 1 }, value: t(row.component), locked: true },
          {
            addr: { sheet: 'S1', row: index + 1, col: 2 },
            value: row.amount,
            locked: row.locked,
            numberFormat: AMOUNT_NUMBER_FORMAT,
          },
        ]),
      ],
    }],
  } satisfies GridProps['workbook'];
}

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
        workbook={gridWorkbook(t)}
      />
    </section>
  );
}
