import { useTranslation } from 'react-i18next';
import type {
  AdministrationCalendarDay,
  AdministrationEntity,
  AdministrationHierarchyVersion,
  AdministrationPeriod,
  AdministrationResponse,
  AdministrationUser,
} from '@tide/shared';

import { EmptyState, InlineError, Select, Table } from '../../components/ui';
import { ApiRequestError } from '../submissions/api';
import { formatDate, formatPercent, formatPeriodCode, formatTime } from '../../i18n';
import { useAdministration } from './hooks';

function errorMessage(error: unknown, t: (key: string, options?: Record<string, unknown>) => string): string {
  return error instanceof ApiRequestError ? t(error.messageKey, error.params) : t('errors.unexpected');
}

export function Administration() {
  const { t } = useTranslation();
  const { data, error, loading, displayedMonth, selectMonth } = useAdministration();

  return (
    <section aria-labelledby="administration-heading" className="administration-page">
      <header className="administration-page__heading">
        <h1 id="administration-heading">{t('administration.title')}</h1>
        <p className="administration-page__note">{t('administration.readOnlyNote')}</p>
      </header>
      {loading && <p className="administration-page__status" role="status">{t('administration.loading')}</p>}
      {!loading && error !== null && error !== undefined && (
        <InlineError>{errorMessage(error, t)}</InlineError>
      )}
      {!loading && !error && data && (
        <AdministrationData
          data={data}
          displayedMonth={displayedMonth}
          onMonthChange={selectMonth}
        />
      )}
    </section>
  );
}

function AdministrationData({
  data,
  displayedMonth,
  onMonthChange,
}: {
  data: AdministrationResponse;
  displayedMonth: string | null;
  onMonthChange: (month: string) => void;
}) {
  const { t } = useTranslation();
  const isEmpty = data.entities.length === 0
    && data.hierarchyVersions.length === 0
    && data.users.length === 0
    && data.periods.length === 0
    && data.workingCalendar.length === 0;

  if (isEmpty) {
    return <EmptyState icon="administration" title={t('administration.emptyTitle')} description={t('administration.emptyDescription')} />;
  }

  return (
    <div className="administration-sections">
      <OrganizationSection entities={data.entities} hierarchyVersions={data.hierarchyVersions} />
      <UsersSection users={data.users} />
      <PeriodsSection
        periods={data.periods}
        workingCalendar={data.workingCalendar}
        displayedMonth={displayedMonth}
        onMonthChange={onMonthChange}
      />
    </div>
  );
}

function OrganizationSection({
  entities,
  hierarchyVersions,
}: {
  entities: readonly AdministrationEntity[];
  hierarchyVersions: readonly AdministrationHierarchyVersion[];
}) {
  const { t } = useTranslation();
  return (
    <section className="administration-section" id="administration-organization">
      <h2>{t('administration.areas.entities')}</h2>
      <Table caption={t('administration.entitiesTableCaption')}>
        <thead>
          <tr>
            <th scope="col">{t('administration.code')}</th>
            <th scope="col">{t('administration.name')}</th>
            <th scope="col">{t('administration.entityType')}</th>
            <th scope="col">{t('administration.validFrom')}</th>
            <th scope="col">{t('administration.validTo')}</th>
          </tr>
        </thead>
        <tbody>
          {entities.map((entity) => (
            <tr key={entity.entityId}>
              <td className="table-primary">{entity.code}</td>
              <td>{entity.name}</td>
              <td>{t(`administration.entityTypes.${entity.entityType}`, { defaultValue: entity.entityType })}</td>
              <td className="numeric">{formatDate(entity.validFrom)}</td>
              <td className="numeric">{formatDate(entity.validTo)}</td>
            </tr>
          ))}
        </tbody>
      </Table>

      <div className="administration-subsection">
        <h3>{t('administration.hierarchyTitle')}</h3>
        {hierarchyVersions.map((version) => <HierarchyVersion key={version.hvId} version={version} />)}
      </div>
    </section>
  );
}

function HierarchyVersion({ version }: { version: AdministrationHierarchyVersion }) {
  const { t } = useTranslation();
  return (
    <div className="administration-version">
      <div className="administration-version__heading">
        <h4>{version.code}</h4>
        <span className="administration-status">
          {t(`administration.hierarchyStatuses.${version.status}`, { defaultValue: version.status })}
        </span>
      </div>
      <dl className="administration-meta">
        <div><dt>{t('administration.validFrom')}</dt><dd>{formatDate(version.validFrom)}</dd></div>
        <div><dt>{t('administration.validTo')}</dt><dd>{formatDate(version.validTo)}</dd></div>
      </dl>
      <Table caption={t('administration.edgesTableCaption', { code: version.code })}>
        <thead>
          <tr>
            <th scope="col">{t('administration.childEntity')}</th>
            <th scope="col">{t('administration.parentEntity')}</th>
            <th scope="col">{t('administration.ownershipPct')}</th>
            <th scope="col">{t('administration.consolidationMethod')}</th>
          </tr>
        </thead>
        <tbody>
          {version.edges.map((edge) => (
            <tr key={`${edge.childEntityId}-${edge.parentEntityId}`}>
              <td><div className="table-primary">{edge.childCode}</div><div className="table-secondary">{edge.childName}</div></td>
              <td><div className="table-primary">{edge.parentCode}</div><div className="table-secondary">{edge.parentName}</div></td>
              <td className="numeric-cell">{formatPercent(edge.ownershipPct)}</td>
              <td>{edge.method}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

function UsersSection({ users }: { users: readonly AdministrationUser[] }) {
  const { t } = useTranslation();
  return (
    <section className="administration-section" id="administration-users">
      <h2>{t('administration.areas.users')}</h2>
      <Table caption={t('administration.usersTableCaption')}>
        <thead>
          <tr>
            <th scope="col">{t('administration.displayName')}</th>
            <th scope="col">{t('administration.entity')}</th>
            <th scope="col">{t('administration.roleCode')}</th>
            <th scope="col">{t('administration.activeState')}</th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.userId}>
              <td className="table-primary">{user.displayName ?? user.userId}</td>
              <td><div className="table-primary">{user.entityCode}</div><div className="table-secondary">{user.entityName}</div></td>
              <td><code className="administration-code">{user.roleCode}</code></td>
              <td>{user.isActive ? t('administration.active') : t('administration.inactive')}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}

function PeriodsSection({
  periods,
  workingCalendar,
  displayedMonth,
  onMonthChange,
}: {
  periods: readonly AdministrationPeriod[];
  workingCalendar: readonly AdministrationCalendarDay[];
  displayedMonth: string | null;
  onMonthChange: (month: string) => void;
}) {
  const { t } = useTranslation();
  const monthOptions = Array.from(new Set(
    periods
      .filter((period) => period.grain === 'MONTH')
      .map((period) => period.code),
  ));
  return (
    <section className="administration-section" id="administration-calendar">
      <h2>{t('administration.areas.periods')}</h2>
      <div className="administration-period-layout">
        <div className="administration-subsection administration-subsection--scroll administration-subsection--periods">
          <h3>{t('administration.periodsTitle')}</h3>
          <Table caption={t('administration.periodsTableCaption')}>
            <thead>
              <tr>
                <th scope="col">{t('administration.period')}</th>
                <th scope="col">{t('administration.grain')}</th>
                <th scope="col">{t('administration.startDate')}</th>
                <th scope="col">{t('administration.endDate')}</th>
                <th scope="col">{t('administration.fiscalYear')}</th>
                <th scope="col">{t('administration.closed')}</th>
              </tr>
            </thead>
            <tbody>
              {periods.map((period) => (
                <tr key={period.periodId}>
                  <td className="table-primary">{period.code}</td>
                  <td>{t(`administration.grains.${period.grain}`, { defaultValue: period.grain })}</td>
                  <td className="numeric">{formatDate(period.startDate)}</td>
                  <td className="numeric">{formatDate(period.endDate)}</td>
                  {/* A fiscal year is an identifier, not a quantity: vi-VN groups
                      thousands, so formatNumber(2026) reads "2.026". */}
                  <td className="numeric-cell">{period.fiscalYear}</td>
                  <td>{period.isClosed ? t('administration.closedYes') : t('administration.closedNo')}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <div className="administration-subsection administration-subsection--scroll administration-subsection--calendar">
          <div className="administration-subsection__heading">
            <h3>{t('administration.workingCalendarTitle')}</h3>
            <Select
              id="administration-calendar-month"
              label={t('administration.calendarMonth')}
              value={displayedMonth ?? ''}
              onChange={(event) => onMonthChange(event.currentTarget.value)}
            >
              {monthOptions.map((month) => (
                <option key={month} value={month}>{formatPeriodCode(month)}</option>
              ))}
            </Select>
          </div>
          <Table caption={t('administration.calendarTableCaption')}>
            <thead>
              <tr>
                <th scope="col">{t('administration.calendarDate')}</th>
                <th scope="col">{t('administration.workingDay')}</th>
                <th scope="col">{t('administration.dayType')}</th>
                <th scope="col">{t('administration.officeHours')}</th>
              </tr>
            </thead>
            <tbody>
              {workingCalendar.map((day) => (
                <tr key={day.calDate}>
                  <td className="numeric">{formatDate(day.calDate)}</td>
                  <td>{day.isWorkingDay ? t('administration.working') : t('administration.notWorking')}</td>
                  <td>{t(`administration.dayTypes.${day.dayType}`, { defaultValue: day.dayType })}</td>
                  <td className="numeric">{formatTime(day.officeOpen)}{t('common.separator')}{formatTime(day.officeClose)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      </div>
    </section>
  );
}
