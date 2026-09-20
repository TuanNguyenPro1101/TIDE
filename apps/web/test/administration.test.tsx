// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { administrationResponseSchema } from '@tide/shared';

const harness = vi.hoisted(() => ({
  getAdministration: vi.fn(),
}));

vi.mock('../src/features/administration/api', () => ({
  getAdministration: harness.getAdministration,
}));

import { I18nextProvider } from 'react-i18next';
import i18n from '../src/i18n';
import { Administration } from '../src/features/administration/Administration';
import { useAdministration } from '../src/features/administration/hooks';

const fallbackUserId = '00000000-0000-4000-8000-000000009954';
const administration = administrationResponseSchema.parse({
  entities: [{
    entityId: '00000000-0000-4000-8000-000000009101',
    code: 'ORG_PARENT',
    name: 'Parent organization',
    entityType: 'PARENT',
    validFrom: '2026-01-01',
    validTo: null,
  }],
  hierarchyVersions: [{
    hvId: '00000000-0000-4000-8000-000000009201',
    code: 'ORG_2026',
    status: 'ACTIVE',
    validFrom: '2026-01-01',
    validTo: null,
    edges: [],
  }],
  users: [{
    userId: fallbackUserId,
    displayName: null,
    entityId: '00000000-0000-0000-0000-000000009101',
    entityCode: 'ORG_PARENT',
    entityName: 'Parent organization',
    roleCode: 'PARENT_APPROVER',
    isActive: true,
  }],
  periods: [{
    periodId: '00000000-0000-0000-0000-000000009301',
    grain: 'MONTH',
    code: '2026-01',
    startDate: '2026-01-01',
    endDate: '2026-01-31',
    fiscalYear: 2026,
    parentPeriodId: null,
    isClosed: false,
  }, {
    periodId: '00000000-0000-0000-0000-000000009302',
    grain: 'MONTH',
    code: '2026-02',
    startDate: '2026-02-01',
    endDate: '2026-02-28',
    fiscalYear: 2026,
    parentPeriodId: null,
    isClosed: false,
  }],
  workingCalendar: [{
    calDate: '2026-01-01',
    isWorkingDay: false,
    dayType: 'PUBLIC_HOLIDAY',
    officeOpen: null,
    officeClose: null,
  }],
  scenarios: [],
});

function renderAdministration() {
  return render(
    <I18nextProvider i18n={i18n}>
      <Administration />
    </I18nextProvider>,
  );
}

function AdministrationHookProbe() {
  const { data, displayedMonth, selectMonth } = useAdministration();
  return (
    <div>
      <output data-testid="selected-month">{displayedMonth}</output>
      <output data-testid="calendar-date">{data?.workingCalendar[0]?.calDate}</output>
      <button data-testid="january" type="button" onClick={() => selectMonth('2026-01')} />
      <button data-testid="february" type="button" onClick={() => selectMonth('2026-02')} />
    </div>
  );
}

afterEach(() => {
  cleanup();
  harness.getAdministration.mockReset();
});

describe('administration read-only screen', () => {
  it('renders the three areas, preserves a nullable-name fallback, and exposes no write controls', async () => {
    harness.getAdministration.mockResolvedValue(administration);
    renderAdministration();

    const page = await screen.findByRole('heading', { name: 'Quản trị' });
    const administrationPage = page.closest('section');
    expect(administrationPage).not.toBeNull();
    if (!administrationPage) return;

    expect(within(administrationPage).getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(within(administrationPage).getByText('Đơn vị và phân cấp tổ chức')).toBeTruthy();
    expect(within(administrationPage).getByText('Người dùng và vai trò')).toBeTruthy();
    expect(within(administrationPage).getByText('Kỳ và lịch làm việc')).toBeTruthy();
    expect(within(administrationPage).getByText(fallbackUserId)).toBeTruthy();
    expect(within(administrationPage).getByText('PARENT_APPROVER')).toBeTruthy();
    expect(within(administrationPage).getByText('Đang áp dụng')).toBeTruthy();
    expect(within(administrationPage).queryAllByRole('button')).toHaveLength(0);
    expect(within(administrationPage).queryByText('Màn hình quản trị chưa mở trong bản dựng này.')).toBeNull();
  });

  it('offers a month selector for the working calendar', async () => {
    harness.getAdministration.mockResolvedValue(administration);
    renderAdministration();

    const page = await screen.findByRole('heading', { name: 'Quản trị' });
    const administrationPage = page.closest('section') as HTMLElement;

    const monthSelector = within(administrationPage).getByRole('combobox', { name: 'Tháng của lịch' });
    expect(monthSelector).toBeTruthy();
    fireEvent.change(monthSelector, { target: { value: '2026-01' } });
    await waitFor(() => expect(harness.getAdministration).toHaveBeenLastCalledWith('2026-01'));
  });

  it('ignores an older calendar response when a newer selection already won', async () => {
    let resolveJanuary!: (value: typeof administration) => void;
    let resolveFebruary!: (value: typeof administration) => void;
    const january = administration;
    const february = {
      ...administration,
      periods: administration.periods.map((period) => ({ ...period, code: '2026-02' })),
      workingCalendar: [{ ...administration.workingCalendar[0]!, calDate: '2026-02-01' }],
    };
    harness.getAdministration.mockImplementation((month?: string) => {
      if (month === '2026-01') return new Promise((resolve) => { resolveJanuary = resolve; });
      if (month === '2026-02') return new Promise((resolve) => { resolveFebruary = resolve; });
      return Promise.resolve(january);
    });
    render(<AdministrationHookProbe />);
    await waitFor(() => expect(harness.getAdministration).toHaveBeenCalledWith(undefined));
    fireEvent.click(screen.getByTestId('january'));
    fireEvent.click(screen.getByTestId('february'));
    await waitFor(() => expect(harness.getAdministration).toHaveBeenCalledWith('2026-01'));
    await waitFor(() => expect(harness.getAdministration).toHaveBeenCalledWith('2026-02'));
    resolveFebruary(february);
    await waitFor(() => expect(screen.getByTestId('calendar-date').textContent).toBe('2026-02-01'));
    resolveJanuary(january);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.getByTestId('selected-month').textContent).toBe('2026-02');
    expect(screen.getByTestId('calendar-date').textContent).toBe('2026-02-01');
  });

  // A fiscal year is an identifier, not a quantity. The Vietnamese formatter
  // groups thousands, so formatNumber(2026) prints "2.026" — which is what the
  // round's own evidence screenshot showed.
  it('prints the fiscal year as a year, not as a grouped number', async () => {
    harness.getAdministration.mockResolvedValue(administration);
    renderAdministration();

    const page = await screen.findByRole('heading', { name: 'Quản trị' });
    const administrationPage = page.closest('section') as HTMLElement;

    expect(await within(administrationPage).findAllByText('2026')).not.toHaveLength(0);
    expect(within(administrationPage).queryByText('2.026')).toBeNull();
  });

  it('places a load error directly below the page heading', async () => {
    harness.getAdministration.mockRejectedValue(new Error('fixture failure'));
    renderAdministration();

    const page = await screen.findByRole('heading', { name: 'Quản trị' });
    const administrationPage = page.closest('section');
    expect(administrationPage).not.toBeNull();
    expect((await screen.findByRole('alert')).textContent).toContain('Đã xảy ra lỗi. Vui lòng thử lại.');
    expect(administrationPage?.querySelector('.administration-section')).toBeNull();
  });
});
