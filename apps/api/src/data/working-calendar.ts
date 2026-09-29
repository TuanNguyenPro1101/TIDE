import { sql, type Transaction } from 'kysely';
import type { Database, TideDatabase } from '@tide/db';

type CalendarExecutor = TideDatabase | Transaction<Database>;

/**
 * `working_calendar.office_open`/`office_close` are wall-clock times in this
 * zone (BRIEF-CAL1, D75's precedent at `calculateResultReportDeadline`).
 * Vietnam has no DST, so a single IANA name is exact for every date.
 */
const CALENDAR_TIME_ZONE = 'Asia/Ho_Chi_Minh';

interface WorkingDeadlineRow {
  due_at: Date;
  missing_calendar_days: string;
  invalid_working_days: string;
}

interface WorkingDaysRemainingRow {
  remaining_days: string;
  missing_calendar_days: string;
}

interface ResultReportDeadlineRow {
  due_at: Date;
  missing_calendar_days: string;
}

interface ObjectiveRegisterDeadlineRow {
  due_at: Date;
  missing_calendar_days: string;
}

export class WorkingCalendarUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkingCalendarUnavailableError';
  }
}

/**
 * Calculate an SLA deadline from working-calendar office hours.
 *
 * The SQL window is the only definition of elapsed working time in the API.
 * Missing calendar rows are an error: falling back to wall-clock time would
 * make a deadline look valid precisely when the holiday data is incomplete.
 */
export async function calculateWorkingDeadline(
  database: CalendarExecutor,
  input: { readonly tenantId: string; readonly startDate: string; readonly slaHours: number },
): Promise<Date> {
  const result = await sql<WorkingDeadlineRow>`
    WITH calendar AS (
      SELECT cal_date, is_working_day, office_open, office_close
        FROM working_calendar
       WHERE tenant_id = ${input.tenantId}::uuid
         AND cal_date >= ${input.startDate}::date
    ),
    working AS (
      SELECT cal_date,
             office_open,
             office_close,
             EXTRACT(EPOCH FROM (office_close - office_open)) / 3600.0 AS capacity_hours
        FROM calendar
       WHERE is_working_day = TRUE
         AND office_open IS NOT NULL
         AND office_close IS NOT NULL
    ),
    accumulated AS (
      SELECT cal_date,
             office_open,
             capacity_hours,
             COALESCE(
               SUM(capacity_hours) OVER (
                 ORDER BY cal_date
                 ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
               ),
               0
             ) AS prior_hours,
             SUM(capacity_hours) OVER (ORDER BY cal_date) AS cumulative_hours
        FROM working
    ),
    target AS (
      SELECT cal_date, office_open, prior_hours
        FROM accumulated
       WHERE cumulative_hours >= ${input.slaHours}
       ORDER BY cal_date
       LIMIT 1
    ),
    coverage AS (
      SELECT target.cal_date,
             COUNT(*) FILTER (WHERE calendar.cal_date IS NULL) AS missing_calendar_days,
             COUNT(*) FILTER (
               WHERE calendar.is_working_day = TRUE
                 AND (calendar.office_open IS NULL OR calendar.office_close IS NULL)
             ) AS invalid_working_days
        FROM target
        CROSS JOIN LATERAL generate_series(
          ${input.startDate}::date,
          target.cal_date,
          INTERVAL '1 day'
        ) AS days(cal_date)
        LEFT JOIN calendar ON calendar.cal_date = days.cal_date
       GROUP BY target.cal_date
    )
    SELECT (
      target.cal_date + target.office_open
      + ((${input.slaHours} - target.prior_hours) * INTERVAL '1 hour')
    ) AT TIME ZONE ${CALENDAR_TIME_ZONE} AS due_at,
    coverage.missing_calendar_days::text,
    coverage.invalid_working_days::text
      FROM target
      JOIN coverage ON coverage.cal_date = target.cal_date
  `.execute(database);

  const row = result.rows[0];
  if (
    !row
    || Number(row.missing_calendar_days) > 0
    || Number(row.invalid_working_days) > 0
  ) {
    throw new WorkingCalendarUnavailableError(
      `The working calendar does not cover the SLA window from ${input.startDate}.`,
    );
  }
  return new Date(row.due_at);
}

/**
 * Calculate the due instant for a quarterly result report (BRIEF-DL1, D75):
 * 23:59:59 Asia/Ho_Chi_Minh on the last calendar day of the month after the
 * month that contains the period's `end_date`. No weekend or holiday roll —
 * the founder named the date. The zone is applied explicitly in SQL so the
 * result does not depend on the process's or the session's time zone.
 *
 * Every date from `startDate` to that due date, inclusive, must exist in
 * `working_calendar`: `calculateWorkingDaysRemaining` throws when its window
 * up to the due date is not covered, which would break the progress board for
 * an issued submission whose deadline reaches past the seeded calendar.
 */
export async function calculateResultReportDeadline(
  database: CalendarExecutor,
  input: { readonly tenantId: string; readonly startDate: string; readonly endDate: string },
): Promise<Date> {
  const result = await sql<ResultReportDeadlineRow>`
    WITH bounds AS (
      SELECT (
        date_trunc('month', ${input.endDate}::timestamp)
        + INTERVAL '2 months' - INTERVAL '1 day'
      )::date AS due_date
    ),
    coverage AS (
      SELECT COUNT(*) FILTER (WHERE calendar.cal_date IS NULL) AS missing_calendar_days
        FROM bounds
        CROSS JOIN LATERAL generate_series(
          ${input.startDate}::date,
          bounds.due_date,
          INTERVAL '1 day'
        ) AS days(cal_date)
        LEFT JOIN working_calendar calendar
          ON calendar.tenant_id = ${input.tenantId}::uuid
         AND calendar.cal_date = days.cal_date
    )
    SELECT (bounds.due_date + TIME '23:59:59') AT TIME ZONE ${CALENDAR_TIME_ZONE} AS due_at,
           coverage.missing_calendar_days::text
      FROM bounds, coverage
  `.execute(database);

  const row = result.rows[0];
  if (!row || Number(row.missing_calendar_days) > 0) {
    throw new WorkingCalendarUnavailableError(
      `The working calendar does not cover the result-report window from ${input.startDate}.`,
    );
  }
  return new Date(row.due_at);
}

/**
 * Calculate the objective-register deadline (D78): 23:59:59 Asia/Ho_Chi_Minh
 * on the running quarter's last day, floored at 31 March and capped at
 * 31 December of the issued period's year. Missing calendar rows anywhere
 * from `startDate` through the due date are an error.
 */
export async function calculateObjectiveRegisterDeadline(
  database: CalendarExecutor,
  input: { readonly tenantId: string; readonly startDate: string; readonly now: Date },
): Promise<Date> {
  const result = await sql<ObjectiveRegisterDeadlineRow>`
    WITH issuing AS (
      SELECT (${input.now.toISOString()}::timestamptz AT TIME ZONE ${CALENDAR_TIME_ZONE})::date AS today,
             EXTRACT(YEAR FROM ${input.startDate}::date)::integer AS period_year
    ),
    bounds AS (
      SELECT LEAST(
        GREATEST(
          (date_trunc('quarter', issuing.today::timestamp)
            + INTERVAL '3 months' - INTERVAL '1 day')::date,
          make_date(issuing.period_year, 3, 31)
        ),
        make_date(issuing.period_year, 12, 31)
      ) AS due_date
        FROM issuing
    ),
    coverage AS (
      SELECT COUNT(*) FILTER (WHERE calendar.cal_date IS NULL) AS missing_calendar_days
        FROM bounds
        CROSS JOIN LATERAL generate_series(
          ${input.startDate}::date,
          bounds.due_date,
          INTERVAL '1 day'
        ) AS days(cal_date)
        LEFT JOIN working_calendar calendar
          ON calendar.tenant_id = ${input.tenantId}::uuid
         AND calendar.cal_date = days.cal_date
    )
    SELECT (bounds.due_date + TIME '23:59:59') AT TIME ZONE ${CALENDAR_TIME_ZONE} AS due_at,
           coverage.missing_calendar_days::text
      FROM bounds CROSS JOIN coverage
  `.execute(database);

  const row = result.rows[0];
  if (!row || Number(row.missing_calendar_days) > 0) {
    throw new WorkingCalendarUnavailableError(
      `The working calendar does not cover the objective-register window from ${input.startDate}.`,
    );
  }
  return new Date(row.due_at);
}

/**
 * Count working days strictly after today until a future deadline, or
 * negatively from an overdue deadline until yesterday. The same calendar
 * table and coverage rule as the SLA calculation are used for the board.
 */
export async function calculateWorkingDaysRemaining(
  database: CalendarExecutor,
  input: { readonly tenantId: string; readonly dueAt: Date; readonly now: Date },
): Promise<number> {
  const result = await sql<WorkingDaysRemainingRow>`
    WITH bounds AS (
      SELECT (${input.now.toISOString()}::timestamptz AT TIME ZONE ${CALENDAR_TIME_ZONE})::date AS today,
             (${input.dueAt.toISOString()}::timestamptz AT TIME ZONE ${CALENDAR_TIME_ZONE})::date AS due_date
    ),
    span AS (
      SELECT generate_series(
        LEAST(today, due_date),
        GREATEST(today, due_date),
        INTERVAL '1 day'
      )::date AS cal_date,
      today,
      due_date
        FROM bounds
    ),
    joined AS (
      SELECT span.cal_date,
             span.today,
             span.due_date,
             calendar.cal_date IS NOT NULL AS has_calendar,
             calendar.is_working_day
        FROM span
        LEFT JOIN working_calendar calendar
          ON calendar.tenant_id = ${input.tenantId}::uuid
         AND calendar.cal_date = span.cal_date
    )
    SELECT CASE
      WHEN due_date > today THEN COUNT(*) FILTER (
        WHERE is_working_day = TRUE AND cal_date > today
      )
      WHEN due_date < today THEN -COUNT(*) FILTER (
        WHERE is_working_day = TRUE AND cal_date < today
      )
      ELSE 0
    END::text AS remaining_days,
    COUNT(*) FILTER (WHERE has_calendar = FALSE)::text AS missing_calendar_days
      FROM joined
     GROUP BY today, due_date
  `.execute(database);

  const row = result.rows[0];
  if (!row || Number(row.missing_calendar_days) > 0) {
    throw new WorkingCalendarUnavailableError('The working calendar does not cover the progress window.');
  }
  return Number(row.remaining_days);
}
