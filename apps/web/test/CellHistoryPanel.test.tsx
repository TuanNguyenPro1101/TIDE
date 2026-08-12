// @vitest-environment jsdom

import { I18nextProvider } from 'react-i18next';
import type { ComponentProps } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CellHistoryResponse } from '@tide/shared';
import i18n from '../src/i18n';
import { CellHistoryPanel } from '../src/features/submissions/CellHistoryPanel';

const history: CellHistoryResponse = {
  submissionId: '00000000-0000-4000-8000-000000000901',
  sheetName: 'Dòng tiền',
  cellRef: 'B10',
  bindingId: '00000000-0000-4000-8000-000000000701',
  totalValue: '4222000000.000000000',
  currencyCode: 'VND',
  components: [
    {
      sourceType: 'DERIVED',
      componentKey: 'closing-balance',
      currencyCode: 'VND',
      liveValue: '4200000000.000000000',
      rows: [{
        factId: '00000000-0000-4000-8000-000000000711',
        value: '4200000000.000000000',
        validFrom: '2026-02-01T01:00:00.000Z',
        createdBy: 'system',
        reason: 'Tính theo kỳ trước.',
        isLive: true,
      }],
    },
    {
      sourceType: 'ADJUSTMENT',
      componentKey: 'late-adjustment',
      currencyCode: 'VND',
      liveValue: '22200000.000000000',
      rows: [{
        factId: '00000000-0000-4000-8000-000000000712',
        value: '22200000.000000000',
        validFrom: '2026-02-02T01:00:00.000Z',
        createdBy: 'actor-2',
        reason: 'Điều chỉnh cuối kỳ.',
        isLive: true,
      }],
    },
  ],
};

function renderPanel(props: Partial<ComponentProps<typeof CellHistoryPanel>> = {}) {
  return render(
    <I18nextProvider i18n={i18n}>
      <CellHistoryPanel
        data={history}
        error={null}
        loading={false}
        selectedCell="Dòng tiền!B10"
        submissionState="DRAFT"
        {...props}
      />
    </I18nextProvider>,
  );
}

describe('CellHistoryPanel numeric and empty presentation', () => {
  it('formats component and total values with the grid money format', () => {
    renderPanel();

    expect(screen.getByText('Tổng ô: 4.222.000.000 VND')).toBeTruthy();
    expect(screen.getByText('Đang dùng: 4.200.000.000 VND')).toBeTruthy();
    expect(screen.getByText('Đang dùng: 22.200.000 VND')).toBeTruthy();
    expect(screen.getAllByText('4.200.000.000')).toHaveLength(1);
    expect(screen.getAllByText('22.200.000')).toHaveLength(1);
  });

  it('distinguishes an unapproved draft from a binding without a source', () => {
    const { rerender } = renderPanel({ data: { ...history, components: [] } });

    expect(screen.getByText('Hồ sơ chưa được phê duyệt nên ô này chưa có số liệu nguồn được lưu.')).toBeTruthy();

    rerender(
      <I18nextProvider i18n={i18n}>
        <CellHistoryPanel
          data={{ ...history, components: [] }}
          error={null}
          loading={false}
          selectedCell="Dòng tiền!B10"
          submissionState="APPROVED"
        />
      </I18nextProvider>,
    );

    expect(screen.getByText('Liên kết của ô này không có nguồn số liệu.')).toBeTruthy();
  });
});
