import { randomUUID } from 'node:crypto';

import { sql } from 'kysely';
import { Pool, type PoolClient } from 'pg';

import type { TideDatabase } from './database';

const DEMO_TENANT_ID = '00000000-0000-4000-8000-000000000001';

/** Fixed identifiers make a clean demo database diffable across runs. */
export const SEED_IDS = {
  tenant: DEMO_TENANT_ID,
  parent: '00000000-0000-4000-8000-000000000101',
  unitA: '00000000-0000-4000-8000-000000000102',
  unitB: '00000000-0000-4000-8000-000000000103',
  unitC: '00000000-0000-4000-8000-000000000104',
  users: {
    parent: {
      userId: '00000000-0000-4000-8000-000000000951',
      subject: '00000000-0000-4000-8000-000000000961',
    },
    unitA: {
      userId: '00000000-0000-4000-8000-000000000952',
      subject: '00000000-0000-4000-8000-000000000962',
    },
    unitB: {
      userId: '00000000-0000-4000-8000-000000000953',
      subject: '00000000-0000-4000-8000-000000000963',
    },
    unitC: {
      userId: '00000000-0000-4000-8000-000000000954',
      subject: '00000000-0000-4000-8000-000000000964',
    },
    unitAPreparer: {
      userId: '00000000-0000-4000-8000-000000000955',
      subject: '00000000-0000-4000-8000-000000000965',
    },
    unitBPreparer: {
      userId: '00000000-0000-4000-8000-000000000956',
      subject: '00000000-0000-4000-8000-000000000966',
    },
    unitCPreparer: {
      userId: '00000000-0000-4000-8000-000000000957',
      subject: '00000000-0000-4000-8000-000000000967',
    },
  },
  hierarchy: '00000000-0000-4000-8000-000000000201',
  year: '00000000-0000-4000-8000-000000000301',
  year2027: '00000000-0000-4000-8000-000000000302',
  quarters: [
    '00000000-0000-4000-8000-000000000311',
    '00000000-0000-4000-8000-000000000312',
    '00000000-0000-4000-8000-000000000313',
    '00000000-0000-4000-8000-000000000314',
  ],
  quarters2027: [
    '00000000-0000-4000-8000-000000000315',
    '00000000-0000-4000-8000-000000000316',
    '00000000-0000-4000-8000-000000000317',
    '00000000-0000-4000-8000-000000000318',
  ],
  months: [
    '00000000-0000-4000-8000-000000000321',
    '00000000-0000-4000-8000-000000000322',
    '00000000-0000-4000-8000-000000000323',
    '00000000-0000-4000-8000-000000000324',
    '00000000-0000-4000-8000-000000000325',
    '00000000-0000-4000-8000-000000000326',
    '00000000-0000-4000-8000-000000000327',
    '00000000-0000-4000-8000-000000000328',
    '00000000-0000-4000-8000-000000000329',
    '00000000-0000-4000-8000-000000000330',
    '00000000-0000-4000-8000-000000000331',
    '00000000-0000-4000-8000-000000000332',
  ],
  months2027: [
    '00000000-0000-4000-8000-000000000341',
    '00000000-0000-4000-8000-000000000342',
    '00000000-0000-4000-8000-000000000343',
    '00000000-0000-4000-8000-000000000344',
    '00000000-0000-4000-8000-000000000345',
    '00000000-0000-4000-8000-000000000346',
    '00000000-0000-4000-8000-000000000347',
    '00000000-0000-4000-8000-000000000348',
    '00000000-0000-4000-8000-000000000349',
    '00000000-0000-4000-8000-000000000350',
    '00000000-0000-4000-8000-000000000351',
    '00000000-0000-4000-8000-000000000352',
  ],
  priorMonth: '00000000-0000-4000-8000-000000000333',
  januaryDays: [
    '00000000-0000-4000-8000-000000000401',
    '00000000-0000-4000-8000-000000000402',
    '00000000-0000-4000-8000-000000000403',
    '00000000-0000-4000-8000-000000000404',
    '00000000-0000-4000-8000-000000000405',
    '00000000-0000-4000-8000-000000000406',
    '00000000-0000-4000-8000-000000000407',
    '00000000-0000-4000-8000-000000000408',
    '00000000-0000-4000-8000-000000000409',
    '00000000-0000-4000-8000-000000000410',
    '00000000-0000-4000-8000-000000000411',
    '00000000-0000-4000-8000-000000000412',
    '00000000-0000-4000-8000-000000000413',
    '00000000-0000-4000-8000-000000000414',
    '00000000-0000-4000-8000-000000000415',
    '00000000-0000-4000-8000-000000000416',
    '00000000-0000-4000-8000-000000000417',
    '00000000-0000-4000-8000-000000000418',
    '00000000-0000-4000-8000-000000000419',
    '00000000-0000-4000-8000-000000000420',
    '00000000-0000-4000-8000-000000000421',
    '00000000-0000-4000-8000-000000000422',
    '00000000-0000-4000-8000-000000000423',
    '00000000-0000-4000-8000-000000000424',
    '00000000-0000-4000-8000-000000000425',
    '00000000-0000-4000-8000-000000000426',
    '00000000-0000-4000-8000-000000000427',
    '00000000-0000-4000-8000-000000000428',
    '00000000-0000-4000-8000-000000000429',
    '00000000-0000-4000-8000-000000000430',
    '00000000-0000-4000-8000-000000000431',
  ],
  indicators: {
    cashOpening: '00000000-0000-4000-8000-000000000501',
    cashReceipts: '00000000-0000-4000-8000-000000000502',
    cashPayments: '00000000-0000-4000-8000-000000000503',
    cashNet: '00000000-0000-4000-8000-000000000504',
    cashClosing: '00000000-0000-4000-8000-000000000505',
    cashSupplierPayments: '00000000-0000-4000-8000-000000000506',
    cashPayroll: '00000000-0000-4000-8000-000000000507',
    cashTax: '00000000-0000-4000-8000-000000000508',
    cashOtherPayments: '00000000-0000-4000-8000-000000000509',
    cashOperatingNet: '00000000-0000-4000-8000-000000000510',
    cashAssetDisposal: '00000000-0000-4000-8000-000000000511',
    cashCapex: '00000000-0000-4000-8000-000000000512',
    cashInvestingNet: '00000000-0000-4000-8000-000000000513',
    cashLoanDrawdown: '00000000-0000-4000-8000-000000000514',
    cashLoanPrincipal: '00000000-0000-4000-8000-000000000515',
    cashFinancingNet: '00000000-0000-4000-8000-000000000516',
    cashMinBuffer: '00000000-0000-4000-8000-000000000517',
    cashFundingNeed: '00000000-0000-4000-8000-000000000518',
    debtDrawdown: '00000000-0000-4000-8000-000000000519',
    debtClosing: '00000000-0000-4000-8000-000000000520',
    objectiveCode: '00000000-0000-4000-8000-000000000521',
    objectiveLevel1: '00000000-0000-4000-8000-000000000522',
    objectiveLevel2: '00000000-0000-4000-8000-000000000523',
    objectiveLevel3: '00000000-0000-4000-8000-000000000524',
    objectiveTctLink: '00000000-0000-4000-8000-000000000525',
    objectiveMeasure: '00000000-0000-4000-8000-000000000526',
    objectiveDetail: '00000000-0000-4000-8000-000000000527',
    objectiveTarget: '00000000-0000-4000-8000-000000000528',
    objectiveOwner: '00000000-0000-4000-8000-000000000529',
    objectiveResult: '00000000-0000-4000-8000-000000000530',
    objectiveStatus: '00000000-0000-4000-8000-000000000531',
    objectiveMilestone: '00000000-0000-4000-8000-000000000532',
    objectiveExplanation: '00000000-0000-4000-8000-000000000533',
    objectiveEvidence: '00000000-0000-4000-8000-000000000534',
  },
  scenarioPlan: '00000000-0000-4000-8000-000000000601',
  emptyTuple: '00000000-0000-4000-8000-000000000701',
  dimensions: {
    objective: '00000000-0000-4000-8000-000000000726',
    objectiveLevel1: '00000000-0000-4000-8000-000000000721',
    objectiveLevel2: '00000000-0000-4000-8000-000000000722',
    objectiveLevel3: '00000000-0000-4000-8000-000000000723',
    objectiveMeasure: '00000000-0000-4000-8000-000000000724',
    objectiveStatus: '00000000-0000-4000-8000-000000000725',
  },
  dimensionMembers: {
    objectiveLevel1: [
      '00000000-0000-4000-8000-000000000731',
      '00000000-0000-4000-8000-000000000732',
      '00000000-0000-4000-8000-000000000733',
    ],
    objectiveLevel2: [
      '00000000-0000-4000-8000-000000000734',
      '00000000-0000-4000-8000-000000000735',
      '00000000-0000-4000-8000-000000000736',
    ],
    objectiveLevel3: [
      '00000000-0000-4000-8000-000000000737',
      '00000000-0000-4000-8000-000000000738',
      '00000000-0000-4000-8000-000000000739',
    ],
    objectiveMeasure: [
      '00000000-0000-4000-8000-000000000740',
      '00000000-0000-4000-8000-000000000741',
      '00000000-0000-4000-8000-000000000742',
    ],
    objectiveStatus: [
      '00000000-0000-4000-8000-000000000743',
      '00000000-0000-4000-8000-000000000744',
      '00000000-0000-4000-8000-000000000745',
      '00000000-0000-4000-8000-000000000746',
      '00000000-0000-4000-8000-000000000747',
      '00000000-0000-4000-8000-000000000748',
    ],
  },
  collections: {
    objective: '00000000-0000-4000-8000-000000000761',
  },
  collectionFields: {
    objectiveCode: '00000000-0000-4000-8000-000000000771',
    ownerDepartment: '00000000-0000-4000-8000-000000000772',
    level1: '00000000-0000-4000-8000-000000000773',
    level2: '00000000-0000-4000-8000-000000000774',
    level3: '00000000-0000-4000-8000-000000000775',
    tctObjectiveLink: '00000000-0000-4000-8000-000000000776',
    detail: '00000000-0000-4000-8000-000000000777',
    targetText: '00000000-0000-4000-8000-000000000778',
  },
  demoOpeningBalances: {
    parent: '4111000000',
    unitA: '4222000000',
    unitB: '4333000000',
    unitC: '4444000000',
  },
  template: '00000000-0000-4000-8000-000000000801',
  templateVersion: '00000000-0000-4000-8000-000000000802',
  debtTemplate: '00000000-0000-4000-8000-000000000803',
  debtTemplateVersion: '00000000-0000-4000-8000-000000000804',
  objectiveRegisterTemplate: '00000000-0000-4000-8000-000000000805',
  objectiveRegisterTemplateVersion: '00000000-0000-4000-8000-000000000806',
  bindings: [
    '00000000-0000-4000-8000-000000000811',
    '00000000-0000-4000-8000-000000000812',
    '00000000-0000-4000-8000-000000000813',
    '00000000-0000-4000-8000-000000000814',
    '00000000-0000-4000-8000-000000000815',
    '00000000-0000-4000-8000-000000000816',
    '00000000-0000-4000-8000-000000000817',
    '00000000-0000-4000-8000-000000000818',
    '00000000-0000-4000-8000-000000000819',
    '00000000-0000-4000-8000-000000000820',
  ],
  submissions: {
    unitA: '00000000-0000-4000-8000-000000000901',
    unitB: '00000000-0000-4000-8000-000000000902',
    unitC: '00000000-0000-4000-8000-000000000903',
    consolidated: '00000000-0000-4000-8000-000000000904',
    unitCFebruary: '00000000-0000-4000-8000-000000000905',
  },
  snapshot: '00000000-0000-4000-8000-000000000910',
  facts: [
    '00000000-0000-4000-8000-000000001001',
    '00000000-0000-4000-8000-000000001002',
    '00000000-0000-4000-8000-000000001003',
    '00000000-0000-4000-8000-000000001004',
    '00000000-0000-4000-8000-000000001005',
    '00000000-0000-4000-8000-000000001006',
    '00000000-0000-4000-8000-000000001007',
    '00000000-0000-4000-8000-000000001008',
    '00000000-0000-4000-8000-000000001009',
    '00000000-0000-4000-8000-000000001010',
    '00000000-0000-4000-8000-000000001011',
    '00000000-0000-4000-8000-000000001012',
    '00000000-0000-4000-8000-000000001013',
    '00000000-0000-4000-8000-000000001014',
    '00000000-0000-4000-8000-000000001015',
    '00000000-0000-4000-8000-000000001016',
    '00000000-0000-4000-8000-000000001017',
    '00000000-0000-4000-8000-000000001018',
    '00000000-0000-4000-8000-000000001019',
  ],
  forecastFacts: Array.from({ length: 120 }, (_, index) =>
    `00000000-0000-4000-8000-${String(2001 + index).padStart(12, '0')}`),
  debtFacts: [
    '00000000-0000-4000-8000-000000001068',
    '00000000-0000-4000-8000-000000001069',
    '00000000-0000-4000-8000-000000001070',
    '00000000-0000-4000-8000-000000001071',
  ],
  events: [
    '00000000-0000-4000-8000-000000001101',
    '00000000-0000-4000-8000-000000001102',
  ],
  issuanceEvents: [
    '00000000-0000-4000-8000-000000001111',
    '00000000-0000-4000-8000-000000001112',
    '00000000-0000-4000-8000-000000001113',
    '00000000-0000-4000-8000-000000001114',
    '00000000-0000-4000-8000-000000001115',
  ],
  approval: '00000000-0000-4000-8000-000000001201',
  workflowRoute: '00000000-0000-4000-8000-000000001301',
  debtWorkflowRoute: '00000000-0000-4000-8000-000000001302',
  objectiveRegisterWorkflowRoute: '00000000-0000-4000-8000-000000001303',
} as const;

const SEEDED_AT = '2026-01-31T08:00:00.000Z';
const PUBLISHED_AT = '2026-01-02T08:00:00.000Z';
/** Later than `SEEDED_AT`, because a correction that predates what it corrects is not one. */
const CORRECTED_AT = '2026-02-03T08:00:00.000Z';
const TET_DATES = new Set(['2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20']);
// BRIEF-CAL1 / Part B: 27/04 (Giỗ Tổ Hùng Vương, moved from Sun 26/04 under
// Labour Code 2019 art. 111(3)), 01/09 (the adjacent National Day off under
// art. 112(1)(đ), Thông báo 9441/TB-BNV), 24/11 (Ngày Văn hóa Việt Nam) and
// 2027-01-01 (New Year's Day) extend the set into 2027. The 22/08<->31/08
// civil-service swap is deliberately not included — see BRIEF-CAL1.
const PUBLIC_HOLIDAYS = new Set([
  '2026-01-01', '2026-04-27', '2026-04-30', '2026-05-01', '2026-09-01', '2026-09-02',
  '2026-11-24', '2027-01-01',
]);

const quarterDefinitions = [
  { id: SEED_IDS.quarters[0], code: '2026-Q1', start: '2026-01-01', end: '2026-03-31' },
  { id: SEED_IDS.quarters[1], code: '2026-Q2', start: '2026-04-01', end: '2026-06-30' },
  { id: SEED_IDS.quarters[2], code: '2026-Q3', start: '2026-07-01', end: '2026-09-30' },
  { id: SEED_IDS.quarters[3], code: '2026-Q4', start: '2026-10-01', end: '2026-12-31' },
] as const;


const monthEnds = ['31', '28', '31', '30', '31', '30', '31', '31', '30', '31', '30', '31'] as const;
const DEMO_FORECAST_PERIODS = [
  // Any derived demo period that the 2026 working calendar permits needs six
  // months of locked source data. December therefore reaches through May 2027.
  ...SEED_IDS.months.slice(2).map((periodId) => ({ periodId, fiscalYear: 2026 })),
  ...SEED_IDS.months2027.slice(0, 5).map((periodId) => ({ periodId, fiscalYear: 2027 })),
] as const;

function isoDate(dayOfYear: number): string {
  const date = new Date(Date.UTC(2026, 0, dayOfYear));
  return date.toISOString().slice(0, 10);
}

function isWeekend(date: string): boolean {
  const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return day === 0 || day === 6;
}

async function insertPeriods(client: PoolClient): Promise<void> {
  await client.query(
    `INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id, is_closed)
     VALUES ($1, $2, 'MONTH', '2025-12', DATE '2025-12-01', DATE '2025-12-31', 2025, NULL, TRUE)`,
    [SEED_IDS.priorMonth, SEED_IDS.tenant],
  );

  await client.query(
    `INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id, is_closed)
     VALUES ($1, $2, 'YEAR', '2026', DATE '2026-01-01', DATE '2026-12-31', 2026, NULL, FALSE)`,
    [SEED_IDS.year, SEED_IDS.tenant],
  );

  for (const [index, quarter] of quarterDefinitions.entries()) {
    await client.query(
      `INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id, is_closed)
       VALUES ($1, $2, 'QUARTER', $3, $4, $5, 2026, $6, FALSE)`,
      [quarter.id, SEED_IDS.tenant, quarter.code, quarter.start, quarter.end, SEED_IDS.year],
    );

    const firstMonth = index * 3;
    for (let monthIndex = firstMonth; monthIndex < firstMonth + 3; monthIndex += 1) {
      const month = String(monthIndex + 1).padStart(2, '0');
      await client.query(
        `INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id, is_closed)
         VALUES ($1, $2, 'MONTH', $3, $4, $5, 2026, $6, FALSE)`,
        [
          SEED_IDS.months[monthIndex],
          SEED_IDS.tenant,
          `2026-${month}`,
          `2026-${month}-01`,
          `2026-${month}-${monthEnds[monthIndex]}`,
          quarter.id,
        ],
      );
    }
  }

  await client.query(
    `INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id, is_closed)
     VALUES ($1, $2, 'YEAR', '2027', DATE '2027-01-01', DATE '2027-12-31', 2027, NULL, FALSE)`,
    [SEED_IDS.year2027, SEED_IDS.tenant],
  );

  const quarterDefinitions2027 = [
    { id: SEED_IDS.quarters2027[0], code: '2027-Q1', start: '2027-01-01', end: '2027-03-31' },
    { id: SEED_IDS.quarters2027[1], code: '2027-Q2', start: '2027-04-01', end: '2027-06-30' },
    { id: SEED_IDS.quarters2027[2], code: '2027-Q3', start: '2027-07-01', end: '2027-09-30' },
    { id: SEED_IDS.quarters2027[3], code: '2027-Q4', start: '2027-10-01', end: '2027-12-31' },
  ] as const;
  for (const [index, quarter] of quarterDefinitions2027.entries()) {
    await client.query(
      `INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id, is_closed)
       VALUES ($1, $2, 'QUARTER', $3, $4, $5, 2027, $6, FALSE)`,
      [quarter.id, SEED_IDS.tenant, quarter.code, quarter.start, quarter.end, SEED_IDS.year2027],
    );
    const firstMonth = index * 3;
    for (let monthIndex = firstMonth; monthIndex < firstMonth + 3; monthIndex += 1) {
      const month = String(monthIndex + 1).padStart(2, '0');
      await client.query(
        `INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id, is_closed)
         VALUES ($1, $2, 'MONTH', $3, $4, $5, 2027, $6, FALSE)`,
        [
          SEED_IDS.months2027[monthIndex],
          SEED_IDS.tenant,
          `2027-${month}`,
          `2027-${month}-01`,
          `2027-${month}-${['31', '28', '31', '30', '31', '30', '31', '31', '30', '31', '30', '31'][monthIndex]}`,
          quarter.id,
        ],
      );
    }
  }

  for (let day = 1; day <= 31; day += 1) {
    const code = `2026-01-${String(day).padStart(2, '0')}`;
    await client.query(
      `INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id, is_closed)
       VALUES ($1, $2, 'DAY', $3, $4, $4, 2026, $5, FALSE)`,
      [SEED_IDS.januaryDays[day - 1], SEED_IDS.tenant, code, code, SEED_IDS.months[0]],
    );
  }
}

async function insertCalendar(client: PoolClient): Promise<void> {
  // 396 = 365 days of 2026 + 31 of January 2027 (BRIEF-CAL1 Part B): the
  // Date.UTC month-day overflow this loop already relies on for `isoDate`
  // carries the count past the 2026 year boundary with no other change.
  for (let day = 1; day <= 396; day += 1) {
    const date = isoDate(day);
    const tet = TET_DATES.has(date);
    const publicHoliday = PUBLIC_HOLIDAYS.has(date);
    const weekend = isWeekend(date);
    const isWorkingDay = !tet && !publicHoliday && !weekend;
    const dayType = tet ? 'TET' : publicHoliday ? 'PUBLIC_HOLIDAY' : weekend ? 'WEEKEND' : 'WORKING';

    await client.query(
      `INSERT INTO working_calendar (tenant_id, cal_date, is_working_day, day_type, office_open, office_close)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [SEED_IDS.tenant, date, isWorkingDay, dayType, isWorkingDay ? '08:00' : null, isWorkingDay ? '17:00' : null],
    );
  }
}

async function insertAppUsers(client: PoolClient): Promise<void> {
  await client.query(
    // Placeholder people, in the shape a Vietnamese approval line takes.
    `INSERT INTO app_user (user_id, tenant_id, external_subject, entity_id, role_code, display_name)
     VALUES
       ($1, $2, $3, $4, 'PARENT_APPROVER', $14),
       ($5, $2, $6, $7, 'UNIT_APPROVER', $15),
       ($8, $2, $9, $10, 'UNIT_APPROVER', $16),
       ($11, $2, $12, $13, 'UNIT_APPROVER', $17),
       ($18, $2, $19, $20, 'UNIT_PREPARER', $21),
       ($22, $2, $23, $24, 'UNIT_PREPARER', $25),
       ($26, $2, $27, $28, 'UNIT_PREPARER', $29)`,
    [
      SEED_IDS.users.parent.userId,
      SEED_IDS.tenant,
      SEED_IDS.users.parent.subject,
      SEED_IDS.parent,
      SEED_IDS.users.unitA.userId,
      SEED_IDS.users.unitA.subject,
      SEED_IDS.unitA,
      SEED_IDS.users.unitB.userId,
      SEED_IDS.users.unitB.subject,
      SEED_IDS.unitB,
      SEED_IDS.users.unitC.userId,
      SEED_IDS.users.unitC.subject,
      SEED_IDS.unitC,
      'Nguyễn Văn An',
      'Trần Thị Bình',
      'Lê Văn Cường',
      'Phạm Thị Dung',
      SEED_IDS.users.unitAPreparer.userId,
      SEED_IDS.users.unitAPreparer.subject,
      SEED_IDS.unitA,
      'F58 Preparer Alpha',
      SEED_IDS.users.unitBPreparer.userId,
      SEED_IDS.users.unitBPreparer.subject,
      SEED_IDS.unitB,
      'F58 Preparer Beta',
      SEED_IDS.users.unitCPreparer.userId,
      SEED_IDS.users.unitCPreparer.subject,
      SEED_IDS.unitC,
      'F58 Preparer Gamma',
    ],
  );
}

async function insertFacts(client: PoolClient): Promise<void> {
  const common = [
    SEED_IDS.tenant,
    SEED_IDS.unitC,
    SEED_IDS.januaryDays[0],
    SEED_IDS.scenarioPlan,
    SEED_IDS.emptyTuple,
    2026,
    'seed-demo',
    SEED_IDS.submissions.unitC,
    SEED_IDS.snapshot,
  ];

  const facts = [
    [SEED_IDS.facts[0], SEED_IDS.indicators.cashOpening, 'INPUT', 'opening-balance', '1000000000', SEEDED_AT, null],
    [
      SEED_IDS.facts[1],
      SEED_IDS.indicators.cashOpening,
      'ADJUSTMENT',
      'legacy-coefficient',
      '600000000',
      SEEDED_AT,
      'UNVERIFIED: inherited legacy coefficient; source meaning is unknown.',
    ],
    [SEED_IDS.facts[2], SEED_IDS.indicators.cashReceipts, 'INPUT', 'receipts', '250000000', SEEDED_AT, null],
    [SEED_IDS.facts[3], SEED_IDS.indicators.cashPayments, 'INPUT', 'payments', '125000000', SEEDED_AT, null],
    [SEED_IDS.facts[4], SEED_IDS.indicators.cashReceipts, 'INPUT', 'receipts-follow-up', '175000000', PUBLISHED_AT, null],
    [SEED_IDS.facts[5], SEED_IDS.indicators.cashPayments, 'INPUT', 'payments-follow-up', '95000000', PUBLISHED_AT, null],
  ] as const;

  for (const [factId, indicatorId, sourceType, componentKey, value, validFrom, reason] of facts) {
    await client.query(
      `INSERT INTO fact_value (
         fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
         fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
         created_by, submission_id, snapshot_id, reason
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'VND', $12, $13, $14, $15, $16)`,
      [
        factId,
        common[0],
        common[1],
        common[2],
        indicatorId,
        common[3],
        common[4],
        common[5],
        sourceType,
        componentKey,
        value,
        validFrom,
        common[6],
        common[7],
        common[8],
        reason,
      ],
    );
  }

  // D53 — a SECOND daily opening balance, on a different day, and it exists so
  // that `FIRST` and `LAST` disagree.
  //
  // With one daily balance the two roll-up methods return the same number, so
  // no test could tell them apart and the demo could not have revealed that
  // `CASH_OPENING` was labelled `LAST` — wrong by an entire period. A fixture
  // that cannot distinguish the right answer from the wrong one is not a
  // fixture. January's opening balance must resolve to this row's sibling on
  // day 1 (1,000,000,000), never to this one.
  await client.query(
    `INSERT INTO fact_value (
       fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
       fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
       created_by, submission_id, snapshot_id, reason
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 2026, 'INPUT', 'opening-balance', '1350000000',
               'VND', $8, $9, $10, $11, NULL)`,
    [
      SEED_IDS.facts[6],
      SEED_IDS.tenant,
      SEED_IDS.unitC,
      SEED_IDS.januaryDays[14],
      SEED_IDS.indicators.cashOpening,
      SEED_IDS.scenarioPlan,
      SEED_IDS.emptyTuple,
      SEEDED_AT,
      'seed-demo',
      SEED_IDS.submissions.unitC,
      SEED_IDS.snapshot,
    ],
  );

  // A CORRECTION, at exactly the coordinate of facts[2]: same entity, period,
  // indicator, scenario, tuple, source type and component — a later
  // `valid_from` and a different number. Rule #1 means this does not replace
  // the earlier row, it supersedes it, and `fact_current` is what picks the
  // winner.
  //
  // It is here for the roll-up that does not exist yet. Aggregating an
  // INSERT-only store over `fact_value` instead of `fact_current` double-counts
  // every correction ever made — silently, and in the direction of a larger
  // number, which is the direction nobody questions. Without this row a naive
  // `SUM(fact_value)` and a correct `SUM(fact_current)` return the same answer
  // and no test can tell them apart. January's receipts must resolve to
  // 300,000,000 for this component, never to 550,000,000.
  await client.query(
    `INSERT INTO fact_value (
       fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
       fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
       created_by, submission_id, snapshot_id, reason
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 2026, 'INPUT', 'receipts', '300000000',
               'VND', $8, $9, $10, $11, $12)`,
    [
      SEED_IDS.facts[7],
      SEED_IDS.tenant,
      SEED_IDS.unitC,
      SEED_IDS.januaryDays[0],
      SEED_IDS.indicators.cashReceipts,
      SEED_IDS.scenarioPlan,
      SEED_IDS.emptyTuple,
      CORRECTED_AT,
      'seed-demo',
      SEED_IDS.submissions.unitC,
      null,
      'Corrected after reconciliation with the source statement.',
    ],
  );

  // The prior-month fixture deliberately stays at MONTH grain. It proves that
  // periodOffset composes with the existing roll-up query without adding 31
  // December DAY rows. The checked-in migration routes fiscal year 2025 to its
  // explicit fact_value_2025 partition.
  await client.query(
    `INSERT INTO fact_value (
       fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
       fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
       created_by, submission_id, snapshot_id, reason
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 2025, 'INPUT', 'receipts-prior-month', '900000000',
               'VND', $8, $9, $10, $11, NULL)`,
    [
      SEED_IDS.facts[8],
      SEED_IDS.tenant,
      SEED_IDS.unitC,
      SEED_IDS.priorMonth,
      SEED_IDS.indicators.cashReceipts,
      SEED_IDS.scenarioPlan,
      SEED_IDS.emptyTuple,
      PUBLISHED_AT,
      'seed-demo',
      SEED_IDS.submissions.unitC,
      SEED_IDS.snapshot,
    ],
  );

  // Gate 2.5 — January's B4 reads the previous month's approved closing
  // balance. Keep this value distinct from every other seeded money figure so
  // the period-chain probe cannot pass by coincidence.
  await client.query(
    `INSERT INTO fact_value (
       fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
       fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
       created_by, submission_id, snapshot_id, reason
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 2025, 'DERIVED', 'closing-balance', '2400000000',
               'VND', $8, $9, $10, $11, NULL)`,
    [
      SEED_IDS.facts[9],
      SEED_IDS.tenant,
      SEED_IDS.unitC,
      SEED_IDS.priorMonth,
      SEED_IDS.indicators.cashClosing,
      SEED_IDS.scenarioPlan,
      SEED_IDS.emptyTuple,
      PUBLISHED_AT,
      'seed-demo',
      SEED_IDS.submissions.unitC,
      SEED_IDS.snapshot,
    ],
  );

  // F1 — the seeded January approval must leave the current-period closing
  // fact that February's B4 carries forward. It matches B26 at the seeded
  // January snapshot: prior closing 2,400m + adjustment 600m + receipts
  // 425m = 3,425m. Without this row, the February demo opens blank even
  // though January is displayed as APPROVED.
  await client.query(
    `INSERT INTO fact_value (
       fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
       fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
       created_by, submission_id, snapshot_id, reason
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 2026, 'DERIVED', 'closing-balance', '3425000000',
               'VND', $8, $9, $10, $11, NULL)`,
    [
      SEED_IDS.facts[10],
      SEED_IDS.tenant,
      SEED_IDS.unitC,
      SEED_IDS.months[0],
      SEED_IDS.indicators.cashClosing,
      SEED_IDS.scenarioPlan,
      SEED_IDS.emptyTuple,
      SEEDED_AT,
      'seed-demo',
      SEED_IDS.submissions.unitC,
      SEED_IDS.snapshot,
    ],
  );

  // The demo's March opening statement must have a prior-period closing for
  // every entity. Keep each aggregate total, and each component value,
  // distinct from the other seed figures so the opening/carry reconciliation
  // and component-sum guard cannot pass by coincidence. These are deliberately
  // seeded as pre-submission facts; the controlled March INPUT load supplies
  // the matching B31 values later.
  const februaryClosingBalances = [
    [SEED_IDS.facts[11], SEED_IDS.facts[15], SEED_IDS.parent, '4100000000', '11000000'],
    [SEED_IDS.facts[12], SEED_IDS.facts[16], SEED_IDS.unitA, '4200000000', '22000000'],
    [SEED_IDS.facts[13], SEED_IDS.facts[17], SEED_IDS.unitB, '4300000000', '33000000'],
    [SEED_IDS.facts[14], SEED_IDS.facts[18], SEED_IDS.unitC, '4400000000', '44000000'],
  ] as const;
  for (const [derivedFactId, adjustmentFactId, entityId, derivedValue, adjustmentValue] of februaryClosingBalances) {
    await client.query(
      `INSERT INTO fact_value (
         fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
         fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
         created_by, submission_id, snapshot_id, reason
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 2026, 'DERIVED', 'closing-balance', $8,
                 'VND', TIMESTAMPTZ '2026-02-28 08:00:00+00', 'seed-demo', NULL, NULL,
                 'Số dư cuối kỳ tháng 02 dùng làm số dư đầu kỳ cho bản demo.'),
              ($9, $2, $3, $4, $5, $6, $7, 2026, 'ADJUSTMENT', 'late-closing-adjustment', $10,
                 'VND', TIMESTAMPTZ '2026-02-28 08:00:00+00', 'seed-demo', NULL, NULL,
                 'Điều chỉnh số dư cuối kỳ muộn trong bản demo.')`,
      [
        derivedFactId,
        SEED_IDS.tenant,
        entityId,
        SEED_IDS.months[1],
        SEED_IDS.indicators.cashClosing,
        SEED_IDS.scenarioPlan,
        SEED_IDS.emptyTuple,
        derivedValue,
        adjustmentFactId,
        adjustmentValue,
      ],
    );
  }

  // BRIEF-DM1 — the demo no longer seeds a fixed month's closing ahead of
  // time. `loadDemoOpeningBalances` writes P−1's closing at load time instead
  // (`writeDemoPriorPeriodClosing`, below `insertFacts`), because a fixed seed
  // cannot hold a closing for whichever month `tools/demo-period.sh` derives
  // as P without also leaving P itself unreconciled.

  // J1 — the six-month form needs locked source rows for every forecast month.
  // The values deliberately vary by entity and month: a constant would make
  // SUM and LAST indistinguishable and would flatten the funding-need proof.
  const forecastEntities = [SEED_IDS.parent, SEED_IDS.unitA, SEED_IDS.unitB, SEED_IDS.unitC];
  const principalBases = ['101000001', '111000001', '121000001', '131000001'];
  const bufferBases = ['5500000000', '5000000000', '4800000000', '4600000000'];
  let forecastFactIndex = 0;
  for (let entityIndex = 0; entityIndex < forecastEntities.length; entityIndex += 1) {
    for (let monthIndex = 0; monthIndex < DEMO_FORECAST_PERIODS.length; monthIndex += 1) {
      const { periodId, fiscalYear } = DEMO_FORECAST_PERIODS[monthIndex]!;
      const principal = String(Number(principalBases[entityIndex]) + (monthIndex * 1000003) + (entityIndex * 1009));
      const buffer = String(Number(bufferBases[entityIndex]) + (monthIndex * 2000003) + (entityIndex * 1013));
      for (const [indicatorId, componentKey, value, reason] of [
        [SEED_IDS.indicators.cashLoanPrincipal, 'loan-principal', principal, 'Số liệu trả nợ gốc vay theo kế hoạch bản demo.'],
        [SEED_IDS.indicators.cashMinBuffer, 'min-buffer', buffer, 'Định mức tồn quỹ tối thiểu theo kế hoạch bản demo.'],
      ] as const) {
        await client.query(
          `INSERT INTO fact_value (
             fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
             fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
             created_by, submission_id, snapshot_id, reason
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'DERIVED', $9, $10,
                     'VND', $11, 'seed-demo', NULL, NULL, $12)`,
          [
            SEED_IDS.forecastFacts[forecastFactIndex],
            SEED_IDS.tenant,
            forecastEntities[entityIndex],
            periodId,
            indicatorId,
            SEED_IDS.scenarioPlan,
            SEED_IDS.emptyTuple,
            fiscalYear,
            componentKey,
            value,
            SEEDED_AT,
            reason,
          ],
        );
        forecastFactIndex += 1;
      }
    }
  }

  // J2 — the debt form carries the prior-month debt balance from the same
  // fact store. These are only the February carry values; forecast-month debt
  // values are written by the debt form, not fabricated here.
  const debtClosingBalances = [
    [SEED_IDS.parent, '710000000'],
    [SEED_IDS.unitA, '820000000'],
    [SEED_IDS.unitB, '930000000'],
    [SEED_IDS.unitC, '1040000000'],
  ] as const;
  for (const [index, [entityId, value]] of debtClosingBalances.entries()) {
    await client.query(
      `INSERT INTO fact_value (
         fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
         fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
         created_by, submission_id, snapshot_id, reason
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 2026, 'DERIVED', 'debt-closing', $8,
                 'VND', TIMESTAMPTZ '2026-02-28 08:00:00+00', 'seed-demo', NULL, NULL,
                 'Dư nợ đầu kỳ theo kế hoạch bản demo.')`,
      [
        SEED_IDS.debtFacts[index],
        SEED_IDS.tenant,
        entityId,
        SEED_IDS.months[1],
        SEED_IDS.indicators.debtClosing,
        SEED_IDS.scenarioPlan,
        SEED_IDS.emptyTuple,
        value,
      ],
    );
  }
}

/**
 * The fixed shape UX3 used to seed statically for November — one `DERIVED`
 * closing-balance fact and one `ADJUSTMENT` late-closing-adjustment fact per
 * demo entity, whose sum reconciles to `SEED_IDS.demoOpeningBalances`.
 */
const PRIOR_CLOSING_ENTITY_VALUES = [
  { entityId: SEED_IDS.parent, derivedValue: '4100000000', adjustmentValue: '11000000' },
  { entityId: SEED_IDS.unitA, derivedValue: '4200000000', adjustmentValue: '22000000' },
  { entityId: SEED_IDS.unitB, derivedValue: '4300000000', adjustmentValue: '33000000' },
  { entityId: SEED_IDS.unitC, derivedValue: '4400000000', adjustmentValue: '44000000' },
] as const;

/** BRIEF-DM1: earlier months hold a seeded or approved closing already, are
 * the fixed March period itself, or fall inside March's `DEBT_PLAN` window
 * (March–August) — writing there would bring the reconciliation defect back
 * on the fixed period. `demo-period.sh` derives P >= 2026-10, so this only
 * guards misuse. */
const PRIOR_CLOSING_EARLIEST_START_DATE = '2026-09-01';

/**
 * Write the `grain = 'MONTH'` closing balance for the period immediately
 * before `periodId` (P), for the four demo entities — BRIEF-DM1.
 *
 * `loadDemoOpeningBalances` (`apps/api/src/demo/opening-balances.ts`) is the
 * one place the demo learns P, and it calls this **before** its own opening
 * load. No fixed seed can hold a closing for whichever P
 * `tools/demo-period.sh` derives while also leaving P itself unreconciled, so
 * the closing is written once P is known instead.
 *
 * This is demo fixture code, not a product path — a ruling recorded in
 * BRIEF-DM1: `apps/api/AGENTS.md:81` and `database.ts:8-11` give `apps/api/src/data/`
 * every query and tenant filter, but `seed.ts` already writes `fact_value` rows
 * directly and the demo loader already queries `period` itself. Every query
 * here filters `tenant_id = SEED_IDS.tenant`.
 *
 * `fact_value` is INSERT-only (rule #1) — this never updates or deletes. It
 * refuses, naming the entity and the existing fact, rather than writing a
 * second closing at a coordinate that already has one: an approved cash
 * submission writes closings for its own month and the five after it, so an
 * approved October already holds a November closing by the time a December
 * demo tries to write one.
 */
export async function writeDemoPriorPeriodClosing(
  database: TideDatabase,
  input: { readonly periodId: string; readonly recordedAt: string },
): Promise<void> {
  const targetRows = await sql<{ code: string; start_date: string }>`
    SELECT code, start_date::text AS start_date
      FROM period
     WHERE tenant_id = ${SEED_IDS.tenant}::uuid
       AND period_id = ${input.periodId}::uuid
  `.execute(database);
  const target = targetRows.rows[0];
  if (!target) {
    throw new Error(`writeDemoPriorPeriodClosing: period ${input.periodId} was not found.`);
  }

  const priorRows = await sql<{
    period_id: string;
    code: string;
    start_date: string;
    fiscal_year: number;
  }>`
    SELECT period_id, code, start_date::text AS start_date, fiscal_year
      FROM period
     WHERE tenant_id = ${SEED_IDS.tenant}::uuid
       AND grain = 'MONTH'
       AND start_date < ${target.start_date}::date
     ORDER BY start_date DESC, period_id DESC
     LIMIT 1
  `.execute(database);
  const prior = priorRows.rows[0];
  if (!prior) {
    throw new Error(`writeDemoPriorPeriodClosing: no MONTH period precedes ${target.code}.`);
  }
  if (prior.start_date < PRIOR_CLOSING_EARLIEST_START_DATE) {
    throw new Error(
      `writeDemoPriorPeriodClosing refuses to prepare ${target.code}: its prior period `
      + `${prior.code} starts ${prior.start_date}, before ${PRIOR_CLOSING_EARLIEST_START_DATE}.`,
    );
  }

  const entityIds = PRIOR_CLOSING_ENTITY_VALUES.map((entry) => entry.entityId);
  const existingRows = await sql<{ entity_id: string; fact_id: string }>`
    SELECT entity_id, fact_id
      FROM fact_value
     WHERE tenant_id = ${SEED_IDS.tenant}::uuid
       AND period_id = ${prior.period_id}::uuid
       AND indicator_id = ${SEED_IDS.indicators.cashClosing}::uuid
       AND entity_id = ANY(${sql.val(entityIds)}::uuid[])
     LIMIT 1
  `.execute(database);
  const existing = existingRows.rows[0];
  if (existing) {
    throw new Error(
      `writeDemoPriorPeriodClosing refuses to write ${prior.code}'s closing for entity `
      + `${existing.entity_id}: a cash-closing fact already exists there (fact ${existing.fact_id}).`,
    );
  }

  const rows = PRIOR_CLOSING_ENTITY_VALUES.flatMap(({ entityId, derivedValue, adjustmentValue }) => [
    {
      fact_id: randomUUID(),
      tenant_id: SEED_IDS.tenant,
      entity_id: entityId,
      period_id: prior.period_id,
      indicator_id: SEED_IDS.indicators.cashClosing,
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: prior.fiscal_year,
      source_type: 'DERIVED',
      component_key: 'closing-balance',
      value_num: derivedValue,
      currency_code: 'VND',
      valid_from: input.recordedAt,
      created_by: 'seed-demo-prior-closing-writer',
      submission_id: null,
      snapshot_id: null,
      reason: `Số dư cuối kỳ ${prior.code} dùng làm số dư đầu kỳ ${target.code} cho bản demo.`,
    },
    {
      fact_id: randomUUID(),
      tenant_id: SEED_IDS.tenant,
      entity_id: entityId,
      period_id: prior.period_id,
      indicator_id: SEED_IDS.indicators.cashClosing,
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: prior.fiscal_year,
      source_type: 'ADJUSTMENT',
      component_key: 'late-closing-adjustment',
      value_num: adjustmentValue,
      currency_code: 'VND',
      valid_from: input.recordedAt,
      created_by: 'seed-demo-prior-closing-writer',
      submission_id: null,
      snapshot_id: null,
      reason: `Điều chỉnh số dư cuối kỳ ${prior.code} trong bản demo.`,
    },
  ]);

  await database.transaction().execute(async (transaction) => {
    await transaction.insertInto('fact_value').values(rows).execute();
  });
}

async function insertSeedAuditEntries(client: PoolClient): Promise<void> {
  const returnComment = 'Unverified coefficient needs confirmation before resubmission.';
  await client.query(
    `INSERT INTO audit_log (
       tenant_id, at, actor, action, object_type, object_id, payload
     ) VALUES
       ($1, TIMESTAMPTZ '2026-01-22 08:00:00+00', 'seed-approver',
        'SUBMISSION_RETURNED', 'submission', $2, $3::jsonb),
       ($1, TIMESTAMPTZ '2026-01-31 08:00:00+00', 'seed-approver',
        'SUBMISSION_APPROVED', 'submission', $4, $5::jsonb)`,
    [
      SEED_IDS.tenant,
      SEED_IDS.submissions.unitB,
      JSON.stringify({ comment: returnComment }),
      SEED_IDS.submissions.unitC,
      JSON.stringify({ decision: 'APPROVED', snapshotId: SEED_IDS.snapshot }),
    ],
  );
}

export async function seedDemo(connectionString: string): Promise<void> {
  const pool = new Pool({ connectionString });
  const client = await pool.connect();

  try {
    const { rows: [existing] } = await client.query<{ count: string }>('SELECT count(*) FROM tenant');
    if (Number(existing!.count) !== 0) {
      throw new Error('Demo seed requires a clean database with no tenants.');
    }

    await client.query('BEGIN');
    await client.query(
      `INSERT INTO tenant (tenant_id, code, name, created_at)
       VALUES ($1, 'DEMO', 'Demo Tenant', TIMESTAMPTZ '2026-01-01 08:00:00+00')`,
      [SEED_IDS.tenant],
    );

    await client.query(
      `INSERT INTO currency (tenant_id, code, minor_unit, name) VALUES
       ($1, 'VND', 0, 'Vietnamese dong'),
       ($1, 'USD', 2, 'United States dollar')`,
      [SEED_IDS.tenant],
    );

    await client.query(
      `INSERT INTO entity (entity_id, tenant_id, code, name, entity_type, valid_from) VALUES
       ($1, $2, 'PARENT', 'Tổng công ty', 'PARENT', DATE '2026-01-01'),
       ($3, $2, 'UNIT_A', 'Đơn vị A', 'MEMBER_UNIT', DATE '2026-01-01'),
       ($4, $2, 'UNIT_B', 'Đơn vị B', 'MEMBER_UNIT', DATE '2026-01-01'),
       ($5, $2, 'UNIT_C', 'Đơn vị C', 'MEMBER_UNIT', DATE '2026-01-01')`,
      [SEED_IDS.parent, SEED_IDS.tenant, SEED_IDS.unitA, SEED_IDS.unitB, SEED_IDS.unitC],
    );

    await client.query(
      `INSERT INTO hierarchy_version (hv_id, tenant_id, code, status, valid_from)
       VALUES ($1, $2, 'DEMO_2026', 'ACTIVE', DATE '2026-01-01')`,
      [SEED_IDS.hierarchy, SEED_IDS.tenant],
    );
    await client.query(
      `INSERT INTO entity_edge (hv_id, child_entity_id, parent_entity_id, tenant_id, ownership_pct, method) VALUES
       ($1, $2, $3, $4, 100, 'FULL'),
       ($1, $5, $3, $4, 100, 'FULL'),
       ($1, $6, $3, $4, 100, 'FULL')`,
      [SEED_IDS.hierarchy, SEED_IDS.unitA, SEED_IDS.parent, SEED_IDS.tenant, SEED_IDS.unitB, SEED_IDS.unitC],
    );

    await insertPeriods(client);

    await client.query(
      `INSERT INTO dimension (dimension_id, tenant_id, code, name) VALUES
       ($1, $2, 'objective_level_1', 'Objective level 1'),
       ($3, $2, 'objective_level_2', 'Objective level 2'),
       ($4, $2, 'objective_level_3', 'Objective level 3'),
       ($5, $2, 'objective_measure', 'Objective measure'),
       ($6, $2, 'objective_status', 'Objective status'),
       ($7, $2, 'objective', 'Objective')`,
      [
        SEED_IDS.dimensions.objectiveLevel1,
        SEED_IDS.tenant,
        SEED_IDS.dimensions.objectiveLevel2,
        SEED_IDS.dimensions.objectiveLevel3,
        SEED_IDS.dimensions.objectiveMeasure,
        SEED_IDS.dimensions.objectiveStatus,
        SEED_IDS.dimensions.objective,
      ],
    );
    await client.query(
      `INSERT INTO dimension_member (member_id, dimension_id, tenant_id, code, name, valid_from) VALUES
       ($1, $2, $3, 'L1_ALPHA', 'Level 1 Alpha', DATE '2026-01-01'),
       ($4, $2, $3, 'L1_BETA', 'Level 1 Beta', DATE '2026-01-01'),
       ($5, $2, $3, 'L1_GAMMA', 'Level 1 Gamma', DATE '2026-01-01'),
       ($6, $7, $3, 'L2_ALPHA', 'Level 2 Alpha', DATE '2026-01-01'),
       ($8, $7, $3, 'L2_BETA', 'Level 2 Beta', DATE '2026-01-01'),
       ($9, $7, $3, 'L2_GAMMA', 'Level 2 Gamma', DATE '2026-01-01'),
       ($10, $11, $3, 'L3_ALPHA', 'Level 3 Alpha', DATE '2026-01-01'),
       ($12, $11, $3, 'L3_BETA', 'Level 3 Beta', DATE '2026-01-01'),
       ($13, $11, $3, 'L3_GAMMA', 'Level 3 Gamma', DATE '2026-01-01'),
       ($14, $15, $3, 'MEASURE_ALPHA', 'Measure Alpha', DATE '2026-01-01'),
       ($16, $15, $3, 'MEASURE_BETA', 'Measure Beta', DATE '2026-01-01'),
       ($17, $15, $3, 'MEASURE_GAMMA', 'Measure Gamma', DATE '2026-01-01'),
       ($18, $19, $3, 'Đạt', 'Đạt', DATE '2026-01-01'),
       ($20, $19, $3, 'Chưa đánh giá', 'Chưa đánh giá', DATE '2026-01-01'),
       ($21, $19, $3, 'Đang thực hiện', 'Đang thực hiện', DATE '2026-01-01'),
       ($22, $19, $3, 'Không đạt', 'Không đạt', DATE '2026-01-01'),
       ($23, $19, $3, 'Chưa thực hiện', 'Chưa thực hiện', DATE '2026-01-01'),
       ($24, $19, $3, 'Đã hoàn thành', 'Đã hoàn thành', DATE '2026-01-01')`,
      [
        SEED_IDS.dimensionMembers.objectiveLevel1[0],
        SEED_IDS.dimensions.objectiveLevel1,
        SEED_IDS.tenant,
        SEED_IDS.dimensionMembers.objectiveLevel1[1],
        SEED_IDS.dimensionMembers.objectiveLevel1[2],
        SEED_IDS.dimensionMembers.objectiveLevel2[0],
        SEED_IDS.dimensions.objectiveLevel2,
        SEED_IDS.dimensionMembers.objectiveLevel2[1],
        SEED_IDS.dimensionMembers.objectiveLevel2[2],
        SEED_IDS.dimensionMembers.objectiveLevel3[0],
        SEED_IDS.dimensions.objectiveLevel3,
        SEED_IDS.dimensionMembers.objectiveLevel3[1],
        SEED_IDS.dimensionMembers.objectiveLevel3[2],
        SEED_IDS.dimensionMembers.objectiveMeasure[0],
        SEED_IDS.dimensions.objectiveMeasure,
        SEED_IDS.dimensionMembers.objectiveMeasure[1],
        SEED_IDS.dimensionMembers.objectiveMeasure[2],
        SEED_IDS.dimensionMembers.objectiveStatus[0],
        SEED_IDS.dimensions.objectiveStatus,
        SEED_IDS.dimensionMembers.objectiveStatus[1],
        SEED_IDS.dimensionMembers.objectiveStatus[2],
        SEED_IDS.dimensionMembers.objectiveStatus[3],
        SEED_IDS.dimensionMembers.objectiveStatus[4],
        SEED_IDS.dimensionMembers.objectiveStatus[5],
      ],
    );

    await client.query(
      `INSERT INTO indicator (indicator_id, tenant_id, code, name, agg_method, input_mode, value_type, unit, sign_convention) VALUES
       ($1, $2, 'CASH_OPENING', 'Số dư tiền đầu kỳ', 'FIRST', 'DERIVED_PLUS_ADJUSTMENT', 'MONEY', 'VND', 'NATURAL'),
       ($3, $2, 'CASH_RECEIPTS', 'Thu từ khách hàng', 'SUM', 'INPUT_ONLY', 'MONEY', 'VND', 'INFLOW_POSITIVE'),
       ($4, $2, 'CASH_PAYMENTS', 'Chi trong kỳ', 'SUM', 'INPUT_ONLY', 'MONEY', 'VND', 'OUTFLOW_POSITIVE'),
       ($5, $2, 'CASH_NET', 'Dòng tiền thuần trong kỳ', 'SUM', 'DERIVED_ONLY', 'MONEY', 'VND', 'NATURAL'),
       ($6, $2, 'CASH_CLOSING', 'Số dư tiền cuối kỳ', 'LAST', 'DERIVED_ONLY', 'MONEY', 'VND', 'NATURAL'),
       ($7, $2, 'CASH_SUPPLIER_PAYMENTS', 'Chi trả nhà cung cấp', 'SUM', 'INPUT_ONLY', 'MONEY', 'VND', 'OUTFLOW_POSITIVE'),
       ($8, $2, 'CASH_PAYROLL', 'Chi lương và bảo hiểm', 'SUM', 'INPUT_ONLY', 'MONEY', 'VND', 'OUTFLOW_POSITIVE'),
       ($9, $2, 'CASH_TAX', 'Nộp thuế', 'SUM', 'INPUT_ONLY', 'MONEY', 'VND', 'OUTFLOW_POSITIVE'),
       ($10, $2, 'CASH_OTHER_PAYMENTS', 'Chi khác', 'SUM', 'INPUT_ONLY', 'MONEY', 'VND', 'OUTFLOW_POSITIVE'),
       ($11, $2, 'CASH_OPERATING_NET', 'Dòng tiền hoạt động kinh doanh', 'SUM', 'DERIVED_ONLY', 'MONEY', 'VND', 'NATURAL'),
       ($12, $2, 'CASH_ASSET_DISPOSAL', 'Thu thanh lý tài sản', 'SUM', 'INPUT_ONLY', 'MONEY', 'VND', 'INFLOW_POSITIVE'),
       ($13, $2, 'CASH_CAPEX', 'Chi mua sắm tài sản cố định', 'SUM', 'INPUT_ONLY', 'MONEY', 'VND', 'OUTFLOW_POSITIVE'),
       ($14, $2, 'CASH_INVESTING_NET', 'Dòng tiền hoạt động đầu tư', 'SUM', 'DERIVED_ONLY', 'MONEY', 'VND', 'NATURAL'),
       ($15, $2, 'CASH_LOAN_DRAWDOWN', 'Rút vốn vay', 'SUM', 'INPUT_ONLY', 'MONEY', 'VND', 'INFLOW_POSITIVE'),
       ($16, $2, 'CASH_LOAN_PRINCIPAL', 'Trả nợ gốc vay', 'SUM', 'DERIVED_ONLY', 'MONEY', 'VND', 'OUTFLOW_POSITIVE'),
       ($17, $2, 'CASH_FINANCING_NET', 'Dòng tiền hoạt động tài chính', 'SUM', 'DERIVED_ONLY', 'MONEY', 'VND', 'NATURAL'),
       ($18, $2, 'CASH_MIN_BUFFER', 'Định mức tồn quỹ tối thiểu', 'LAST', 'DERIVED_ONLY', 'MONEY', 'VND', 'NATURAL'),
       ($19, $2, 'CASH_FUNDING_NEED', 'Nhu cầu vốn bổ sung', 'NONE', 'DERIVED_ONLY', 'MONEY', 'VND', 'NATURAL'),
       ($20, $2, 'DEBT_DRAWDOWN', 'Rút vốn vay trong kỳ', 'SUM', 'INPUT_ONLY', 'MONEY', 'VND', 'INFLOW_POSITIVE'),
       ($21, $2, 'DEBT_CLOSING', 'Dư nợ cuối kỳ', 'LAST', 'DERIVED_ONLY', 'MONEY', 'VND', 'NATURAL')`,
      [
        SEED_IDS.indicators.cashOpening,
        SEED_IDS.tenant,
        SEED_IDS.indicators.cashReceipts,
        SEED_IDS.indicators.cashPayments,
        SEED_IDS.indicators.cashNet,
        SEED_IDS.indicators.cashClosing,
        SEED_IDS.indicators.cashSupplierPayments,
        SEED_IDS.indicators.cashPayroll,
        SEED_IDS.indicators.cashTax,
        SEED_IDS.indicators.cashOtherPayments,
        SEED_IDS.indicators.cashOperatingNet,
        SEED_IDS.indicators.cashAssetDisposal,
        SEED_IDS.indicators.cashCapex,
        SEED_IDS.indicators.cashInvestingNet,
        SEED_IDS.indicators.cashLoanDrawdown,
        SEED_IDS.indicators.cashLoanPrincipal,
        SEED_IDS.indicators.cashFinancingNet,
        SEED_IDS.indicators.cashMinBuffer,
        SEED_IDS.indicators.cashFundingNeed,
        SEED_IDS.indicators.debtDrawdown,
        SEED_IDS.indicators.debtClosing,
      ],
    );
    await client.query(
      `INSERT INTO indicator (
         indicator_id, tenant_id, code, name, agg_method, input_mode, value_type, dimension_id
       ) VALUES
         ($1, $2, 'OBJ_CODE', 'Mã mục tiêu', 'NONE', 'INPUT_ONLY', 'TEXT', NULL),
         ($3, $2, 'OBJ_LEVEL_1', 'Mục tiêu cấp 1', 'NONE', 'INPUT_ONLY', 'MEMBER', $4),
         ($5, $2, 'OBJ_LEVEL_2', 'Mục tiêu cấp 2', 'NONE', 'INPUT_ONLY', 'MEMBER', $6),
         ($7, $2, 'OBJ_LEVEL_3', 'Mục tiêu cấp 3', 'NONE', 'INPUT_ONLY', 'MEMBER', $8),
         ($9, $2, 'OBJ_TCT_LINK', 'Liên kết mục tiêu cấp trên', 'NONE', 'INPUT_ONLY', 'TEXT', NULL),
         ($10, $2, 'OBJ_MEASURE', 'Chỉ số đo lường', 'NONE', 'INPUT_ONLY', 'MEMBER', $11),
         ($12, $2, 'OBJ_DETAIL', 'Chi tiết', 'NONE', 'INPUT_ONLY', 'TEXT', NULL),
         ($13, $2, 'OBJ_TARGET', 'Chỉ tiêu', 'NONE', 'INPUT_ONLY', 'TEXT', NULL),
         ($14, $2, 'OBJ_OWNER', 'Ban đầu mối', 'NONE', 'INPUT_ONLY', 'TEXT', NULL)`,
      [
        SEED_IDS.indicators.objectiveCode,
        SEED_IDS.tenant,
        SEED_IDS.indicators.objectiveLevel1,
        SEED_IDS.dimensions.objectiveLevel1,
        SEED_IDS.indicators.objectiveLevel2,
        SEED_IDS.dimensions.objectiveLevel2,
        SEED_IDS.indicators.objectiveLevel3,
        SEED_IDS.dimensions.objectiveLevel3,
        SEED_IDS.indicators.objectiveTctLink,
        SEED_IDS.indicators.objectiveMeasure,
        SEED_IDS.dimensions.objectiveMeasure,
        SEED_IDS.indicators.objectiveDetail,
        SEED_IDS.indicators.objectiveTarget,
        SEED_IDS.indicators.objectiveOwner,
      ],
    );
    await client.query(
      `INSERT INTO collection (collection_id, tenant_id, code, name)
       VALUES ($1, $2, 'objective', 'Đăng ký mục tiêu')`,
      [SEED_IDS.collections.objective, SEED_IDS.tenant],
    );
    await client.query(
      `INSERT INTO indicator (
         indicator_id, tenant_id, code, name, agg_method, input_mode, value_type, dimension_id
       ) VALUES
         ($1, $2, 'OBJ_RESULT', 'Kết quả mục tiêu', 'NONE', 'INPUT_ONLY', 'TEXT', NULL),
         ($3, $2, 'OBJ_STATUS', 'Tình trạng mục tiêu', 'NONE', 'INPUT_ONLY', 'MEMBER', $4),
         ($5, $2, 'OBJ_MILESTONE', 'Mốc mục tiêu', 'NONE', 'INPUT_ONLY', 'TEXT', NULL),
         ($6, $2, 'OBJ_EXPLANATION', 'Giải trình mục tiêu', 'NONE', 'INPUT_ONLY', 'TEXT', NULL),
         ($7, $2, 'OBJ_EVIDENCE', 'Minh chứng mục tiêu', 'NONE', 'INPUT_ONLY', 'TEXT', NULL)`,
      [
        SEED_IDS.indicators.objectiveResult,
        SEED_IDS.tenant,
        SEED_IDS.indicators.objectiveStatus,
        SEED_IDS.dimensions.objectiveStatus,
        SEED_IDS.indicators.objectiveMilestone,
        SEED_IDS.indicators.objectiveExplanation,
        SEED_IDS.indicators.objectiveEvidence,
      ],
    );
    await client.query(
      `INSERT INTO collection_field (field_id, collection_id, tenant_id, code, name, data_type, dimension_id)
       VALUES
       ($1, $2, $3, 'objective_code', 'Mã mục tiêu', 'TEXT', NULL),
       ($4, $2, $3, 'owner_department', 'Ban đầu mối', 'TEXT', NULL),
       ($5, $2, $3, 'level_1', 'Mục tiêu cấp 1', 'MEMBER', $6),
       ($7, $2, $3, 'level_2', 'Mục tiêu cấp 2', 'MEMBER', $8),
       ($9, $2, $3, 'level_3', 'Mục tiêu cấp 3', 'MEMBER', $10),
       ($11, $2, $3, 'tct_objective_link', 'Liên kết mục tiêu cấp trên', 'TEXT', NULL),
       ($12, $2, $3, 'detail', 'Chi tiết', 'TEXT', NULL),
       ($13, $2, $3, 'target_text', 'Chỉ tiêu', 'TEXT', NULL)`,
      [
        SEED_IDS.collectionFields.objectiveCode,
        SEED_IDS.collections.objective,
        SEED_IDS.tenant,
        SEED_IDS.collectionFields.ownerDepartment,
        SEED_IDS.collectionFields.level1,
        SEED_IDS.dimensions.objectiveLevel1,
        SEED_IDS.collectionFields.level2,
        SEED_IDS.dimensions.objectiveLevel2,
        SEED_IDS.collectionFields.level3,
        SEED_IDS.dimensions.objectiveLevel3,
        SEED_IDS.collectionFields.tctObjectiveLink,
        SEED_IDS.collectionFields.detail,
        SEED_IDS.collectionFields.targetText,
      ],
    );

    await client.query(
      `INSERT INTO indicator_component (tenant_id, indicator_id, component_key, name)
       VALUES
         ($1, $2, 'opening-balance', 'Số dư tiền đầu kỳ'),
         ($1, $2, 'legacy-coefficient', 'Điều chỉnh số dư đầu kỳ'),
         ($1, $3, 'receipts', 'Thu từ khách hàng'),
         ($1, $4, 'payments', 'Chi trong kỳ'),
         ($1, $5, 'net-movement', 'Dòng tiền thuần trong kỳ'),
         ($1, $6, 'closing-balance', 'Số dư tiền cuối kỳ'),
         ($1, $6, 'late-closing-adjustment', 'Điều chỉnh số dư cuối kỳ muộn'),
         ($1, $7, 'outflow', 'Chi trả nhà cung cấp'),
         ($1, $8, 'outflow', 'Chi lương và bảo hiểm'),
         ($1, $9, 'outflow', 'Nộp thuế'),
         ($1, $10, 'outflow', 'Chi khác'),
         ($1, $11, 'operating-net', 'Dòng tiền hoạt động kinh doanh'),
         ($1, $12, 'investing-flow', 'Thu thanh lý tài sản'),
         ($1, $13, 'investing-flow', 'Chi mua sắm tài sản cố định'),
         ($1, $14, 'investing-net', 'Dòng tiền hoạt động đầu tư'),
         ($1, $15, 'loan-drawdown', 'Rút vốn vay'),
         ($1, $16, 'loan-principal', 'Trả nợ gốc vay'),
         ($1, $17, 'financing-net', 'Dòng tiền hoạt động tài chính'),
         ($1, $18, 'min-buffer', 'Định mức tồn quỹ tối thiểu'),
         ($1, $19, 'funding-need', 'Nhu cầu vốn bổ sung'),
         ($1, $20, 'debt-drawdown', 'Rút vốn vay trong kỳ'),
         ($1, $21, 'debt-closing', 'Dư nợ cuối kỳ')`,
      [
        SEED_IDS.tenant,
        SEED_IDS.indicators.cashOpening,
        SEED_IDS.indicators.cashReceipts,
        SEED_IDS.indicators.cashPayments,
        SEED_IDS.indicators.cashNet,
        SEED_IDS.indicators.cashClosing,
        SEED_IDS.indicators.cashSupplierPayments,
        SEED_IDS.indicators.cashPayroll,
        SEED_IDS.indicators.cashTax,
        SEED_IDS.indicators.cashOtherPayments,
        SEED_IDS.indicators.cashOperatingNet,
        SEED_IDS.indicators.cashAssetDisposal,
        SEED_IDS.indicators.cashCapex,
        SEED_IDS.indicators.cashInvestingNet,
        SEED_IDS.indicators.cashLoanDrawdown,
        SEED_IDS.indicators.cashLoanPrincipal,
        SEED_IDS.indicators.cashFinancingNet,
        SEED_IDS.indicators.cashMinBuffer,
        SEED_IDS.indicators.cashFundingNeed,
        SEED_IDS.indicators.debtDrawdown,
        SEED_IDS.indicators.debtClosing,
      ],
    );
    await client.query(
      `INSERT INTO scenario (scenario_id, tenant_id, code, kind, version_no)
       VALUES ($1, $2, 'PLAN', 'PLAN', 1)`,
      [SEED_IDS.scenarioPlan, SEED_IDS.tenant],
    );
    await client.query(
      `INSERT INTO dim_tuple (tuple_id, tenant_id, signature, arity) VALUES ($1, $2, '', 0)`,
      [SEED_IDS.emptyTuple, SEED_IDS.tenant],
    );
    await insertCalendar(client);
    await insertAppUsers(client);

    await client.query(
      `INSERT INTO template (template_id, tenant_id, code, name)
       VALUES ($1, $2, 'CASHFLOW_DEMO', 'Dòng tiền Demo')`,
      [SEED_IDS.template, SEED_IDS.tenant],
    );
    await client.query(
      `INSERT INTO template_version (tv_id, template_id, tenant_id, version_no, status, workbook_file_id, published_at, published_by)
       VALUES ($1, $2, $3, 1, 'DRAFT', NULL, NULL, NULL)`,
      [SEED_IDS.templateVersion, SEED_IDS.template, SEED_IDS.tenant],
    );
    await client.query(
      `INSERT INTO workflow_route (route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final)
       VALUES ($1, $2, $3, 1, 'UNIT_APPROVER', 48, TRUE)`,
      [SEED_IDS.workflowRoute, SEED_IDS.tenant, SEED_IDS.templateVersion],
    );
    await client.query(
      `INSERT INTO template (template_id, tenant_id, code, name)
       VALUES ($1, $2, 'DEBT_PLAN', 'Kế hoạch vay – trả nợ')`,
      [SEED_IDS.debtTemplate, SEED_IDS.tenant],
    );
    await client.query(
      `INSERT INTO template_version (tv_id, template_id, tenant_id, version_no, status, workbook_file_id, published_at, published_by)
       VALUES ($1, $2, $3, 1, 'DRAFT', NULL, NULL, NULL)`,
      [SEED_IDS.debtTemplateVersion, SEED_IDS.debtTemplate, SEED_IDS.tenant],
    );
    await client.query(
      `INSERT INTO workflow_route (route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final)
       VALUES ($1, $2, $3, 1, 'UNIT_APPROVER', 48, TRUE)`,
      [SEED_IDS.debtWorkflowRoute, SEED_IDS.tenant, SEED_IDS.debtTemplateVersion],
    );
    await client.query(
      `INSERT INTO template (template_id, tenant_id, code, name)
       VALUES ($1, $2, 'OBJECTIVE_REGISTER', 'Đăng ký mục tiêu')`,
      [SEED_IDS.objectiveRegisterTemplate, SEED_IDS.tenant],
    );
    await client.query(
      `INSERT INTO template_version (tv_id, template_id, tenant_id, version_no, status, workbook_file_id, published_at, published_by)
       VALUES ($1, $2, $3, 1, 'DRAFT', NULL, NULL, NULL)`,
      [
        SEED_IDS.objectiveRegisterTemplateVersion,
        SEED_IDS.objectiveRegisterTemplate,
        SEED_IDS.tenant,
      ],
    );
    await client.query(
      `INSERT INTO workflow_route (route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final)
       VALUES ($1, $2, $3, 1, 'UNIT_APPROVER', 48, TRUE)`,
      [
        SEED_IDS.objectiveRegisterWorkflowRoute,
        SEED_IDS.tenant,
        SEED_IDS.objectiveRegisterTemplateVersion,
      ],
    );

    await client.query(
      `INSERT INTO submission (
         submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state,
         due_at, submitted_at, created_at, kind, version_no, is_current
       ) VALUES
       ($1, $2, $3, $4, $5, $6, 'DRAFT', TIMESTAMPTZ '2026-02-05 08:00:00+00', NULL, TIMESTAMPTZ '2026-01-05 08:00:00+00', 'UNIT', 1, TRUE),
       ($7, $2, $3, $8, $5, $6, 'RETURNED', TIMESTAMPTZ '2026-02-05 08:00:00+00', TIMESTAMPTZ '2026-01-20 08:00:00+00', TIMESTAMPTZ '2026-01-06 08:00:00+00', 'UNIT', 1, TRUE),
       ($9, $2, $3, $10, $5, $6, 'UNDER_REVIEW', TIMESTAMPTZ '2026-02-05 08:00:00+00', TIMESTAMPTZ '2026-01-21 08:00:00+00', TIMESTAMPTZ '2026-01-07 08:00:00+00', 'UNIT', 1, TRUE),
       ($11, $2, $3, $10, $12, $6, 'DRAFT', TIMESTAMPTZ '2026-03-05 08:00:00+00', NULL, TIMESTAMPTZ '2026-02-05 08:00:00+00', 'UNIT', 1, TRUE)`,
      [
        SEED_IDS.submissions.unitA,
        SEED_IDS.tenant,
        SEED_IDS.templateVersion,
        SEED_IDS.unitA,
        SEED_IDS.months[0],
        SEED_IDS.scenarioPlan,
        SEED_IDS.submissions.unitB,
        SEED_IDS.unitB,
        SEED_IDS.submissions.unitC,
        SEED_IDS.unitC,
        SEED_IDS.submissions.unitCFebruary,
        SEED_IDS.months[1],
      ],
    );

    // The consolidated figure is an approvable object of its own (D46), owned
    // by the parent, which also files its own UNIT submission. Without a row
    // here the headline of the state machine has nothing to show at the demo.
    await client.query(
      `INSERT INTO submission (
         submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state,
         due_at, created_at, kind, version_no, is_current, hv_id
       ) VALUES ($1, $2, $3, $4, $5, $6, 'DRAFT', TIMESTAMPTZ '2026-02-10 08:00:00+00',
                 TIMESTAMPTZ '2026-01-08 08:00:00+00', 'CONSOLIDATED', 1, TRUE, $7)`,
      [
        SEED_IDS.submissions.consolidated,
        SEED_IDS.tenant,
        SEED_IDS.templateVersion,
        SEED_IDS.parent,
        SEED_IDS.months[0],
        SEED_IDS.scenarioPlan,
        SEED_IDS.hierarchy,
      ],
    );

    await client.query(
      `INSERT INTO submission_event (event_id, submission_id, tenant_id, from_state, to_state, actor, comment, at)
       VALUES
       ($1, $2, $3, NULL, 'DRAFT', 'seed-owner', NULL, TIMESTAMPTZ '2026-01-05 08:00:00+00'),
       ($4, $5, $3, NULL, 'DRAFT', 'seed-owner', NULL, TIMESTAMPTZ '2026-01-06 08:00:00+00'),
       ($6, $7, $3, NULL, 'DRAFT', 'seed-owner', NULL, TIMESTAMPTZ '2026-01-07 08:00:00+00'),
       ($8, $9, $3, NULL, 'DRAFT', 'seed-owner', NULL, TIMESTAMPTZ '2026-01-08 08:00:00+00'),
       ($10, $11, $3, NULL, 'DRAFT', 'seed-owner', NULL, TIMESTAMPTZ '2026-02-05 08:00:00+00')`,
      [
        SEED_IDS.issuanceEvents[0], SEED_IDS.submissions.unitA, SEED_IDS.tenant,
        SEED_IDS.issuanceEvents[1], SEED_IDS.submissions.unitB,
        SEED_IDS.issuanceEvents[2], SEED_IDS.submissions.unitC,
        SEED_IDS.issuanceEvents[3], SEED_IDS.submissions.consolidated,
        SEED_IDS.issuanceEvents[4], SEED_IDS.submissions.unitCFebruary,
      ],
    );

    await client.query(
      `INSERT INTO submission_event (event_id, submission_id, tenant_id, from_state, to_state, actor, comment, at)
       VALUES
       ($1, $2, $3, 'UNDER_REVIEW', 'RETURNED', 'seed-approver', 'Unverified coefficient needs confirmation before resubmission.', TIMESTAMPTZ '2026-01-22 08:00:00+00'),
       ($4, $5, $3, 'DRAFT', 'SUBMITTED', 'seed-owner', NULL, TIMESTAMPTZ '2026-01-21 08:00:00+00')`,
      [SEED_IDS.events[0], SEED_IDS.submissions.unitB, SEED_IDS.tenant, SEED_IDS.events[1], SEED_IDS.submissions.unitC],
    );
    await client.query(
      `INSERT INTO submission_cell_value (submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type, updated_by, updated_at)
       VALUES
       ($1, 'Dòng tiền', 'B31', $2, '1000000000', 'NUMBER', 'seed-owner', TIMESTAMPTZ '2026-01-20 08:00:00+00'),
       ($3, 'Dòng tiền', 'B31', $2, '1600000000', 'NUMBER', 'seed-owner', TIMESTAMPTZ '2026-01-21 08:00:00+00')`,
      [SEED_IDS.submissions.unitA, SEED_IDS.tenant, SEED_IDS.submissions.unitB],
    );

    await client.query(
      `INSERT INTO derivation_snapshot (
         snapshot_id, tenant_id, submission_id, tv_id, fact_watermark, eval_context,
         fx_rate_scenario, calendar_version, created_at
       ) VALUES ($1, $2, $3, $4, TIMESTAMPTZ '2026-01-31 08:00:00+00', '{"today":"2026-01-31"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO', TIMESTAMPTZ '2026-01-31 08:00:00+00')`,
      [SEED_IDS.snapshot, SEED_IDS.tenant, SEED_IDS.submissions.unitC, SEED_IDS.templateVersion],
    );
    await client.query(
      `UPDATE submission SET state = 'APPROVED', snapshot_id = $1 WHERE submission_id = $2`,
      [SEED_IDS.snapshot, SEED_IDS.submissions.unitC],
    );
    await client.query(
      `INSERT INTO approval (approval_id, submission_id, tenant_id, step_no, actor, decision, comment, signature_ref, at)
       VALUES ($1, $2, $3, 1, 'seed-approver', 'APPROVED', 'Approved demo submission.', 'seed-signature-unit-c', TIMESTAMPTZ '2026-01-31 08:00:00+00')`,
      [SEED_IDS.approval, SEED_IDS.submissions.unitC, SEED_IDS.tenant],
    );

    // Pin the approved unit version into the consolidation. If that unit later
    // files v2, the group report still points here, and the difference is
    // visible rather than absorbed (D6).
    await client.query(
      `INSERT INTO consolidation_input (consolidated_submission_id, child_submission_id, tenant_id, included_at)
       VALUES ($1, $2, $3, TIMESTAMPTZ '2026-01-31 09:00:00+00')`,
      [SEED_IDS.submissions.consolidated, SEED_IDS.submissions.unitC, SEED_IDS.tenant],
    );

    await insertFacts(client);
    await insertSeedAuditEntries(client);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

const connectionString = process.env.DATABASE_URL;
if (require.main === module) {
  if (!connectionString) {
    process.stderr.write('{"event":"seed_failed","message":"DATABASE_URL is required to seed."}\n');
    process.exitCode = 1;
  } else {
    void seedDemo(connectionString)
      .then(() => process.stdout.write('{"event":"seed_complete","tenant":"DEMO"}\n'))
      .catch((error: unknown) => {
        process.stderr.write(`${JSON.stringify({ event: 'seed_failed', message: String(error) })}\n`);
        process.exitCode = 1;
      });
  }
}
