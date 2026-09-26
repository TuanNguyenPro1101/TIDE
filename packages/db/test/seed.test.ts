import { createHash } from 'node:crypto';
import path from 'node:path';

import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { seedDemo, SEED_IDS } from '../src/seed';
import { runMigrations } from '../src/migrate';
import {
  dropApplicationRole,
  resetTestDatabase,
  testConnectionString,
  testPool,
} from './support/database';

const migrationDirectory = path.join(__dirname, '../migrations');

async function migrateAndSeed(): Promise<Pool> {
  await resetTestDatabase();
  await dropApplicationRole();
  await runMigrations({ connectionString: testConnectionString(), migrationDirectory });
  await seedDemo(testConnectionString());
  return testPool();
}

async function captureSeedSnapshot(pool: Pool) {
  const { rows: ids } = await pool.query<{ table_name: string; object_id: string }>(
    `SELECT 'tenant' AS table_name, tenant_id::text AS object_id FROM tenant
     UNION ALL SELECT 'entity', entity_id::text FROM entity
     UNION ALL SELECT 'period', period_id::text FROM period
     UNION ALL SELECT 'indicator', indicator_id::text FROM indicator
     UNION ALL SELECT 'scenario', scenario_id::text FROM scenario
     UNION ALL SELECT 'dim_tuple', tuple_id::text FROM dim_tuple
     UNION ALL SELECT 'template', template_id::text FROM template
     UNION ALL SELECT 'template_version', tv_id::text FROM template_version
     UNION ALL SELECT 'submission', submission_id::text FROM submission
     UNION ALL SELECT 'app_user', user_id::text FROM app_user
     UNION ALL SELECT 'fact_value', fact_id::text FROM fact_value
     ORDER BY table_name, object_id`,
  );

  const tables = [
    'tenant',
    'currency',
    'entity',
    'app_user',
    'hierarchy_version',
    'entity_edge',
    'period',
    'indicator',
    'scenario',
    'dim_tuple',
    'working_calendar',
    'template',
    'template_version',
    'cell_binding',
    'workflow_route',
    'submission',
    'submission_event',
    'submission_cell_value',
    'derivation_snapshot',
    'approval',
    'fact_value',
  ];
  const counts: Record<string, number> = {};
  for (const table of tables) {
    const { rows: [row] } = await pool.query<{ count: string }>(`SELECT count(*) FROM ${table}`);
    counts[table] = Number(row!.count);
  }

  const { rows: auditRows } = await pool.query<{ entry_hash: string }>(
    'SELECT entry_hash FROM audit_log ORDER BY seq',
  );

  return { ids, counts, auditHashes: auditRows.map((row) => row.entry_hash) };
}

let pool: Pool;

describe('deterministic demo seed', () => {
  beforeAll(async () => {
    pool = await migrateAndSeed();
  }, 60_000);

  afterAll(async () => {
    await pool?.end();
  });

  it('seeds the required graph and enforces the Phase 1 invariants', async () => {
    const { rows: [emptyTuple] } = await pool.query<{ tuple_id: string; arity: number; signature: string }>(
      `SELECT tuple_id, arity, signature FROM dim_tuple WHERE tenant_id = $1 AND arity = 0 AND signature = ''`,
      [SEED_IDS.tenant],
    );
    expect(emptyTuple?.tuple_id).toBe(SEED_IDS.emptyTuple);
    expect(emptyTuple?.arity).toBe(0);

    const { rows: [factInvariant] } = await pool.query<{ fact_count: string; wrong_tuple_count: string }>(
      `SELECT count(*) AS fact_count,
              count(*) FILTER (WHERE dim_tuple_id <> $1) AS wrong_tuple_count
         FROM fact_value WHERE tenant_id = $2`,
      [SEED_IDS.emptyTuple, SEED_IDS.tenant],
    );
    expect(Number(factInvariant!.fact_count)).toBeGreaterThan(0);
    expect(Number(factInvariant!.wrong_tuple_count)).toBe(0);

    // D46's headline: the consolidated figure is its own approvable object,
    // it records which org tree it used, and it pins the child version that
    // went into it. A demo without this row cannot show any of that.
    const { rows: [consolidated] } = await pool.query<{ count: string; with_tree: string }>(
      `SELECT count(*) AS count, count(*) FILTER (WHERE hv_id IS NOT NULL) AS with_tree
         FROM submission WHERE tenant_id = $1 AND kind = 'CONSOLIDATED'`,
      [SEED_IDS.tenant],
    );
    expect(Number(consolidated!.count)).toBe(1);
    expect(Number(consolidated!.with_tree)).toBe(1);

    const { rows: [pinned] } = await pool.query<{ count: string }>(
      'SELECT count(*) FROM consolidation_input WHERE tenant_id = $1',
      [SEED_IDS.tenant],
    );
    expect(Number(pinned!.count)).toBe(1);

    const { rows: [day] } = await pool.query<{ count: string }>(
      `SELECT count(*) FROM period WHERE tenant_id = $1 AND grain = 'DAY'`,
      [SEED_IDS.tenant],
    );
    expect(Number(day!.count)).toBe(31);

    const { rows: [opening] } = await pool.query<{ agg_method: string }>(
      `SELECT agg_method FROM indicator WHERE tenant_id = $1 AND code = 'CASH_OPENING'`,
      [SEED_IDS.tenant],
    );
    // D53 — FIRST, not LAST. January's opening balance is 1 January's, and
    // LAST would hand back 31 January's: wrong by an entire period.
    expect(opening!.agg_method).toBe('FIRST');

    const { rows: [closing] } = await pool.query<{
      agg_method: string;
      input_mode: string;
      value_type: string;
      unit: string;
      sign_convention: string;
    }>(
      `SELECT agg_method, input_mode, value_type, unit, sign_convention
         FROM indicator WHERE tenant_id = $1 AND indicator_id = $2`,
      [SEED_IDS.tenant, SEED_IDS.indicators.cashClosing],
    );
    expect(closing).toEqual({
      agg_method: 'LAST',
      input_mode: 'DERIVED_ONLY',
      value_type: 'MONEY',
      unit: 'VND',
      sign_convention: 'NATURAL',
    });

    // The fixture must be able to tell the two apart. Two daily balances, on
    // different days, with different values — one of them is the right answer
    // and the other is the wrong one.
    const { rows: dailyBalances } = await pool.query<{ value_num: string; code: string }>(
      `SELECT f.value_num::text, p.code
         FROM fact_value f
         JOIN period p ON p.period_id = f.period_id
        WHERE f.indicator_id = $1 AND f.component_key = 'opening-balance' AND p.grain = 'DAY'
        ORDER BY p.start_date`,
      [SEED_IDS.indicators.cashOpening],
    );
    expect(dailyBalances).toHaveLength(2);
    expect(dailyBalances[0]!.value_num).not.toBe(dailyBalances[1]!.value_num);

    // Rule #1 — a correction is a new row, and `fact_current` picks the winner.
    // Two rows at one coordinate, so a roll-up built on `fact_value` instead of
    // `fact_current` gives a demonstrably different (larger) answer.
    const { rows: receipts } = await pool.query<{ value_num: string; live: boolean }>(
      `SELECT f.value_num::text,
              (c.fact_id IS NOT NULL) AS live
         FROM fact_value f
         LEFT JOIN fact_current c ON c.fact_id = f.fact_id
        WHERE f.tenant_id = $1
          AND f.indicator_id = $2
          AND f.period_id = $3
          AND f.component_key = 'receipts'
        ORDER BY f.valid_from`,
      [SEED_IDS.tenant, SEED_IDS.indicators.cashReceipts, SEED_IDS.januaryDays[0]],
    );
    expect(receipts).toHaveLength(2);
    expect(receipts.filter((row) => row.live)).toHaveLength(1);
    expect(receipts.find((row) => row.live)?.value_num).toBe('300000000.000000000');

    const { rows: [adjustment] } = await pool.query<{ reason: string; value_num: string }>(
      `SELECT reason, value_num FROM fact_value
       WHERE tenant_id = $1 AND source_type = 'ADJUSTMENT' AND lower(reason) LIKE '%unverified%'`,
      [SEED_IDS.tenant],
    );
    expect(adjustment?.reason).toMatch(/unverified/i);
    expect(Number(adjustment?.value_num)).toBe(600000000);

    const { rows: periods } = await pool.query<{ grain: string; count: string }>(
      `SELECT grain, count(*) FROM period WHERE tenant_id = $1 GROUP BY grain ORDER BY grain`,
      [SEED_IDS.tenant],
    );
    expect(periods).toEqual([
      { grain: 'DAY', count: '31' },
      { grain: 'MONTH', count: '25' },
      { grain: 'QUARTER', count: '8' },
      { grain: 'YEAR', count: '2' },
    ]);

    const { rows: [priorFact] } = await pool.query<{ partition_name: string; value_num: string }>(
      `SELECT tableoid::regclass::text AS partition_name, value_num::text
         FROM fact_value
        WHERE fact_id = $1`,
      [SEED_IDS.facts[8]],
    );
    // The checked-in 0003 migration has an explicit 2025 partition. This
    // assertion keeps the seed honest about the actual partition map instead
    // of encoding the brief's stale DEFAULT-partition assumption.
    expect(priorFact).toEqual({ partition_name: 'fact_value_2025', value_num: '900000000.000000000' });

    const { rows: [priorClosing] } = await pool.query<{
      partition_name: string;
      value_num: string;
      component_key: string;
    }>(
      `SELECT tableoid::regclass::text AS partition_name, value_num::text, component_key
         FROM fact_value WHERE fact_id = $1`,
      [SEED_IDS.facts[9]],
    );
    expect(priorClosing).toEqual({
      partition_name: 'fact_value_2025',
      value_num: '2400000000.000000000',
      component_key: 'closing-balance',
    });
    const { rows: [currentClosing] } = await pool.query<{
      partition_name: string;
      value_num: string;
      period_id: string;
      component_key: string;
    }>(
      `SELECT tableoid::regclass::text AS partition_name, value_num::text, period_id, component_key
         FROM fact_value WHERE fact_id = $1`,
      [SEED_IDS.facts[10]],
    );
    expect(currentClosing).toEqual({
      partition_name: 'fact_value_2026',
      value_num: '3425000000.000000000',
      period_id: SEED_IDS.months[0],
      component_key: 'closing-balance',
    });
    // BRIEF-DM1 — the seed no longer writes a fixed month's closing ahead of
    // time. `writeDemoPriorPeriodClosing` writes P−1's closing at demo-load
    // time instead, so a freshly seeded database has no cashClosing fact in
    // any period from April 2026 onward (February's seeded closing, before
    // that boundary, is untouched).
    const { rows: [{ count: closingCountFromApril }] } = await pool.query<{ count: string }>(
      `SELECT count(*) AS count
         FROM fact_value fact
         JOIN period ON period.period_id = fact.period_id AND period.tenant_id = fact.tenant_id
        WHERE fact.tenant_id = $1
          AND fact.indicator_id = $2
          AND period.start_date >= DATE '2026-04-01'`,
      [SEED_IDS.tenant, SEED_IDS.indicators.cashClosing],
    );
    expect(Number(closingCountFromApril)).toBe(0);
    const { rows: otherMoney } = await pool.query<{ value_num: string }>(
      `SELECT value_num::text
         FROM fact_value
        WHERE tenant_id = $1
          AND fact_id <> $2
          AND currency_code IS NOT NULL`,
      [SEED_IDS.tenant, SEED_IDS.facts[9]],
    );
    expect(otherMoney.some((row) => row.value_num === priorClosing!.value_num)).toBe(false);

    const { rows: [tet] } = await pool.query<{ count: string }>(
      `SELECT count(*) FROM working_calendar WHERE tenant_id = $1 AND day_type = 'TET'`,
      [SEED_IDS.tenant],
    );
    expect(Number(tet!.count)).toBe(5);

    const { rows: submissions } = await pool.query<{ submission_id: string; state: string }>(
      `SELECT submission_id, state FROM submission WHERE tenant_id = $1 ORDER BY submission_id`,
      [SEED_IDS.tenant],
    );
    expect(submissions).toEqual([
      { submission_id: SEED_IDS.submissions.unitA, state: 'DRAFT' },
      { submission_id: SEED_IDS.submissions.unitB, state: 'RETURNED' },
      { submission_id: SEED_IDS.submissions.unitC, state: 'APPROVED' },
      { submission_id: SEED_IDS.submissions.consolidated, state: 'DRAFT' },
      { submission_id: SEED_IDS.submissions.unitCFebruary, state: 'DRAFT' },
    ]);

    const { rows: users } = await pool.query<{
      external_subject: string;
      entity_id: string;
      role_code: string;
      is_active: boolean;
    }>(
      `SELECT external_subject, entity_id, role_code, is_active
         FROM app_user
        WHERE tenant_id = $1
        ORDER BY external_subject`,
      [SEED_IDS.tenant],
    );
    expect(users).toEqual([
      {
        external_subject: SEED_IDS.users.parent.subject,
        entity_id: SEED_IDS.parent,
        role_code: 'PARENT_APPROVER',
        is_active: true,
      },
      {
        external_subject: SEED_IDS.users.unitA.subject,
        entity_id: SEED_IDS.unitA,
        role_code: 'UNIT_APPROVER',
        is_active: true,
      },
      {
        external_subject: SEED_IDS.users.unitB.subject,
        entity_id: SEED_IDS.unitB,
        role_code: 'UNIT_APPROVER',
        is_active: true,
      },
      {
        external_subject: SEED_IDS.users.unitC.subject,
        entity_id: SEED_IDS.unitC,
        role_code: 'UNIT_APPROVER',
        is_active: true,
      },
      {
        external_subject: '00000000-0000-4000-8000-000000000965',
        entity_id: SEED_IDS.unitA,
        role_code: 'UNIT_PREPARER',
        is_active: true,
      },
      {
        external_subject: '00000000-0000-4000-8000-000000000966',
        entity_id: SEED_IDS.unitB,
        role_code: 'UNIT_PREPARER',
        is_active: true,
      },
      {
        external_subject: '00000000-0000-4000-8000-000000000967',
        entity_id: SEED_IDS.unitC,
        role_code: 'UNIT_PREPARER',
        is_active: true,
      },
    ]);
  });

  it('seeds the objective register dimensions with exact vocabularies', async () => {
    const { rows } = await pool.query<{ code: string; member_count: string }>(
      `SELECT d.code, count(member.member_id)::text AS member_count
         FROM dimension d
         LEFT JOIN dimension_member member
           ON member.dimension_id = d.dimension_id
          AND member.tenant_id = d.tenant_id
        WHERE d.tenant_id = $1
        GROUP BY d.dimension_id, d.code
        ORDER BY d.code`,
      [SEED_IDS.tenant],
    );

    expect(rows).toEqual([
      { code: 'objective', member_count: '0' },
      { code: 'objective_level_1', member_count: '3' },
      { code: 'objective_level_2', member_count: '3' },
      { code: 'objective_level_3', member_count: '3' },
      { code: 'objective_measure', member_count: '3' },
      { code: 'objective_status', member_count: '6' },
    ]);
  });

  it('seeds each objective register indicator with its own type and vocabulary', async () => {
    const { rows } = await pool.query<{
      code: string;
      value_type: string;
      input_mode: string;
      agg_method: string;
      dimension_code: string | null;
    }>(
      `SELECT indicator.code, indicator.value_type, indicator.input_mode, indicator.agg_method,
              dimension.code AS dimension_code
         FROM indicator
         LEFT JOIN dimension
           ON dimension.dimension_id = indicator.dimension_id
          AND dimension.tenant_id = indicator.tenant_id
        WHERE indicator.tenant_id = $1
          AND indicator.code = ANY($2::text[])
        ORDER BY indicator.code`,
      [
        SEED_IDS.tenant,
        [
          'OBJ_CODE',
          'OBJ_DETAIL',
          'OBJ_LEVEL_1',
          'OBJ_LEVEL_2',
          'OBJ_LEVEL_3',
          'OBJ_MEASURE',
          'OBJ_TARGET',
          'OBJ_TCT_LINK',
          'OBJ_OWNER',
          'OBJ_RESULT',
          'OBJ_STATUS',
          'OBJ_MILESTONE',
          'OBJ_EXPLANATION',
          'OBJ_EVIDENCE',
        ],
      ],
    );

    expect(rows).toEqual([
      { code: 'OBJ_CODE', value_type: 'TEXT', input_mode: 'INPUT_ONLY', agg_method: 'NONE', dimension_code: null },
      { code: 'OBJ_DETAIL', value_type: 'TEXT', input_mode: 'INPUT_ONLY', agg_method: 'NONE', dimension_code: null },
      { code: 'OBJ_EVIDENCE', value_type: 'TEXT', input_mode: 'INPUT_ONLY', agg_method: 'NONE', dimension_code: null },
      { code: 'OBJ_EXPLANATION', value_type: 'TEXT', input_mode: 'INPUT_ONLY', agg_method: 'NONE', dimension_code: null },
      { code: 'OBJ_LEVEL_1', value_type: 'MEMBER', input_mode: 'INPUT_ONLY', agg_method: 'NONE', dimension_code: 'objective_level_1' },
      { code: 'OBJ_LEVEL_2', value_type: 'MEMBER', input_mode: 'INPUT_ONLY', agg_method: 'NONE', dimension_code: 'objective_level_2' },
      { code: 'OBJ_LEVEL_3', value_type: 'MEMBER', input_mode: 'INPUT_ONLY', agg_method: 'NONE', dimension_code: 'objective_level_3' },
      { code: 'OBJ_MEASURE', value_type: 'MEMBER', input_mode: 'INPUT_ONLY', agg_method: 'NONE', dimension_code: 'objective_measure' },
      { code: 'OBJ_MILESTONE', value_type: 'TEXT', input_mode: 'INPUT_ONLY', agg_method: 'NONE', dimension_code: null },
      { code: 'OBJ_OWNER', value_type: 'TEXT', input_mode: 'INPUT_ONLY', agg_method: 'NONE', dimension_code: null },
      { code: 'OBJ_RESULT', value_type: 'TEXT', input_mode: 'INPUT_ONLY', agg_method: 'NONE', dimension_code: null },
      { code: 'OBJ_STATUS', value_type: 'MEMBER', input_mode: 'INPUT_ONLY', agg_method: 'NONE', dimension_code: 'objective_status' },
      { code: 'OBJ_TARGET', value_type: 'TEXT', input_mode: 'INPUT_ONLY', agg_method: 'NONE', dimension_code: null },
      { code: 'OBJ_TCT_LINK', value_type: 'TEXT', input_mode: 'INPUT_ONLY', agg_method: 'NONE', dimension_code: null },
    ]);
  });

  it('seeds the objective collection with its exact eight fields', async () => {
    const { rows } = await pool.query<{
      code: string;
      data_type: string;
      dimension_code: string | null;
    }>(
      `SELECT field.code, field.data_type, dimension.code AS dimension_code
         FROM collection
         JOIN collection_field field
           ON field.collection_id = collection.collection_id
          AND field.tenant_id = collection.tenant_id
         LEFT JOIN dimension
           ON dimension.dimension_id = field.dimension_id
          AND dimension.tenant_id = field.tenant_id
        WHERE collection.tenant_id = $1
          AND collection.code = 'objective'
        ORDER BY field.code`,
      [SEED_IDS.tenant],
    );

    expect(rows).toEqual([
      { code: 'detail', data_type: 'TEXT', dimension_code: null },
      { code: 'level_1', data_type: 'MEMBER', dimension_code: 'objective_level_1' },
      { code: 'level_2', data_type: 'MEMBER', dimension_code: 'objective_level_2' },
      { code: 'level_3', data_type: 'MEMBER', dimension_code: 'objective_level_3' },
      { code: 'objective_code', data_type: 'TEXT', dimension_code: null },
      { code: 'owner_department', data_type: 'TEXT', dimension_code: null },
      { code: 'target_text', data_type: 'TEXT', dimension_code: null },
      { code: 'tct_objective_link', data_type: 'TEXT', dimension_code: null },
    ]);
  });

  it('gives every seeded submission exactly one issuance event', async () => {
    const { rows } = await pool.query<{ submission_id: string; issuance_count: string }>(
      `SELECT s.submission_id::text,
              count(event.event_id)::text AS issuance_count
         FROM submission s
         LEFT JOIN submission_event event
           ON event.submission_id = s.submission_id
          AND event.tenant_id = s.tenant_id
          AND event.from_state IS NULL
          AND event.to_state = 'DRAFT'
        WHERE s.tenant_id = $1
        GROUP BY s.submission_id
        ORDER BY s.submission_id`,
      [SEED_IDS.tenant],
    );

    const { rows: [submissionCount] } = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM submission WHERE tenant_id = $1',
      [SEED_IDS.tenant],
    );

    expect(rows).toHaveLength(Number(submissionCount!.count));
    expect(rows).toEqual(rows.map((row) => ({ ...row, issuance_count: '1' })));
  });

  it('seeds Vietnamese demo entity labels and the opening-balance provenance reason', async () => {
    const { rows: entities } = await pool.query<{ code: string; name: string }>(
      `SELECT code, name FROM entity WHERE tenant_id = $1 ORDER BY code`,
      [SEED_IDS.tenant],
    );
    expect(entities).toEqual([
      { code: 'PARENT', name: 'Tổng công ty' },
      { code: 'UNIT_A', name: 'Đơn vị A' },
      { code: 'UNIT_B', name: 'Đơn vị B' },
      { code: 'UNIT_C', name: 'Đơn vị C' },
    ]);

    const { rows: users } = await pool.query<{ code: string; display_name: string | null }>(
      `SELECT entity.code, app_user.display_name
         FROM app_user
         JOIN entity ON entity.entity_id = app_user.entity_id
                    AND entity.tenant_id = app_user.tenant_id
        WHERE app_user.tenant_id = $1
        ORDER BY entity.code, app_user.user_id`,
      [SEED_IDS.tenant],
    );
    expect(users).toEqual([
      { code: 'PARENT', display_name: 'Nguyễn Văn An' },
      { code: 'UNIT_A', display_name: 'Trần Thị Bình' },
      { code: 'UNIT_A', display_name: 'F58 Preparer Alpha' },
      { code: 'UNIT_B', display_name: 'Lê Văn Cường' },
      { code: 'UNIT_B', display_name: 'F58 Preparer Beta' },
      { code: 'UNIT_C', display_name: 'Phạm Thị Dung' },
      { code: 'UNIT_C', display_name: 'F58 Preparer Gamma' },
    ]);

    const { rows: [closing] } = await pool.query<{ reason: string }>(
      `SELECT reason
         FROM fact_value
        WHERE tenant_id = $1
          AND entity_id = $2
          AND period_id = $3
          AND indicator_id = $4
          AND component_key = 'closing-balance'`,
      [SEED_IDS.tenant, SEED_IDS.unitA, SEED_IDS.months[1], SEED_IDS.indicators.cashClosing],
    );
    expect(closing?.reason).toBe('Số dư cuối kỳ tháng 02 dùng làm số dư đầu kỳ cho bản demo.');
  });

  it('seeds every supported six-month window with varied native VND source facts', async () => {
    const supportedForecastPeriods = [
      ...SEED_IDS.months.slice(2),
      ...SEED_IDS.months2027.slice(0, 5),
    ];
    const { rows: [forecast] } = await pool.query<{
      count: string;
      entities: string;
      periods: string;
      indicators: string;
      currencies: string;
      recording_times: string;
      missing_provenance: string;
    }>(
      `SELECT count(*) AS count,
              count(DISTINCT entity_id) AS entities,
              count(DISTINCT period_id) AS periods,
              count(DISTINCT indicator_id) AS indicators,
              count(DISTINCT currency_code) AS currencies,
              count(DISTINCT valid_from) AS recording_times,
              count(*) FILTER (WHERE submission_id IS NOT NULL OR snapshot_id IS NOT NULL OR reason IS NULL) AS missing_provenance
         FROM fact_value
        WHERE tenant_id = $1
          AND indicator_id = ANY($2::uuid[])
          AND period_id = ANY($3::uuid[])
          AND source_type = 'DERIVED'`,
      [
        SEED_IDS.tenant,
        [SEED_IDS.indicators.cashLoanPrincipal, SEED_IDS.indicators.cashMinBuffer],
        supportedForecastPeriods,
      ],
    );
    expect(forecast).toEqual({
      count: '120',
      entities: '4',
      periods: '15',
      indicators: '2',
      currencies: '1',
      recording_times: '1',
      missing_provenance: '0',
    });

    const { rows: [variation] } = await pool.query<{ distinct_values: string }>(
      `SELECT count(DISTINCT value_num) AS distinct_values
         FROM fact_value
        WHERE tenant_id = $1
          AND indicator_id = $2
          AND period_id = ANY($3::uuid[])`,
      [SEED_IDS.tenant, SEED_IDS.indicators.cashMinBuffer, supportedForecastPeriods],
    );
    // A flat source series would make a wrong LAST/SUM or funding-need result
    // indistinguishable from the intended one.
    expect(Number(variation!.distinct_values)).toBeGreaterThan(6);
  });

  it('seeds the debt-plan vocabulary and distinct February carry facts', async () => {
    const { rows: indicators } = await pool.query<{
      code: string;
      name: string;
      agg_method: string;
      input_mode: string;
      sign_convention: string;
    }>(
      `SELECT code, name, agg_method, input_mode, sign_convention
         FROM indicator
        WHERE tenant_id = $1 AND code IN ('DEBT_DRAWDOWN', 'DEBT_CLOSING')
        ORDER BY code`,
      [SEED_IDS.tenant],
    );
    expect(indicators).toEqual([
      {
        code: 'DEBT_CLOSING',
        name: 'Dư nợ cuối kỳ',
        agg_method: 'LAST',
        input_mode: 'DERIVED_ONLY',
        sign_convention: 'NATURAL',
      },
      {
        code: 'DEBT_DRAWDOWN',
        name: 'Rút vốn vay trong kỳ',
        agg_method: 'SUM',
        input_mode: 'INPUT_ONLY',
        sign_convention: 'INFLOW_POSITIVE',
      },
    ]);

    const { rows: components } = await pool.query<{ component_key: string; name: string }>(
      `SELECT component_key, name
         FROM indicator_component
        WHERE tenant_id = $1 AND indicator_id = $2
        ORDER BY component_key`,
      [SEED_IDS.tenant, SEED_IDS.indicators.debtClosing],
    );
    expect(components).toEqual([{ component_key: 'debt-closing', name: 'Dư nợ cuối kỳ' }]);

    const { rows: facts } = await pool.query<{ code: string; value_num: string; currency_code: string }>(
      `SELECT entity.code, fact.value_num::text, fact.currency_code
         FROM fact_value fact
         JOIN entity ON entity.entity_id = fact.entity_id AND entity.tenant_id = fact.tenant_id
        WHERE fact.tenant_id = $1
          AND fact.indicator_id = $2
          AND fact.period_id = $3
          AND fact.component_key = 'debt-closing'
        ORDER BY entity.code`,
      [SEED_IDS.tenant, SEED_IDS.indicators.debtClosing, SEED_IDS.months[1]],
    );
    expect(facts).toEqual([
      { code: 'PARENT', value_num: '710000000.000000000', currency_code: 'VND' },
      { code: 'UNIT_A', value_num: '820000000.000000000', currency_code: 'VND' },
      { code: 'UNIT_B', value_num: '930000000.000000000', currency_code: 'VND' },
      { code: 'UNIT_C', value_num: '1040000000.000000000', currency_code: 'VND' },
    ]);
  });

  it('populates tenant_id on every seeded table', async () => {
    const tables = [
      'tenant',
      'currency',
      'entity',
      'app_user',
      'hierarchy_version',
      'entity_edge',
      'period',
      'indicator',
      'scenario',
      'dim_tuple',
      'working_calendar',
      'template',
      'template_version',
      // `cell_binding` is deliberately absent: the seed leaves the template
      // version DRAFT and the publisher writes the bindings, so there is
      // nothing here to check. Asserting the table is empty would pass rule #2
      // vacuously — `count(*) FILTER (WHERE tenant_id IS NULL) = 0` is true of
      // every empty table. The assertion moved to where the rows are created,
      // in apps/api/test/seeded-not-published.integration.test.ts.
      'workflow_route',
      'submission',
      'submission_event',
      'submission_cell_value',
      'derivation_snapshot',
      'approval',
      'fact_value',
    ];
    for (const table of tables) {
      const { rows: [row] } = await pool.query<{ total: string; missing: string }>(
        `SELECT count(*) AS total, count(*) FILTER (WHERE tenant_id IS NULL) AS missing FROM ${table}`,
      );
      expect(Number(row!.total), table).toBeGreaterThan(0);
      expect(Number(row!.missing), table).toBe(0);
    }
  });

  it('seeds a deterministic audit chain for the returned and approved submissions', async () => {
    const { rows } = await pool.query<{
      tenant_id: string;
      at_text: string;
      actor: string;
      action: string;
      object_type: string;
      object_id: string;
      payload_text: string;
      payload_hash: string;
      prev_hash: string;
      entry_hash: string;
    }>(
      `SELECT tenant_id::text, to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at_text, actor, action, object_type, object_id,
              payload::text AS payload_text, payload_hash, prev_hash, entry_hash
         FROM audit_log ORDER BY seq`,
    );
    expect(rows.map((row) => row.action)).toEqual(['SUBMISSION_RETURNED', 'SUBMISSION_APPROVED']);

    let previous = '';
    for (const row of rows) {
      expect(row.prev_hash).toBe(previous);
      const payloadHash = createHash('sha256').update(row.payload_text, 'utf8').digest('hex');
      expect(row.payload_hash).toBe(payloadHash);
      const entryHash = createHash('sha256')
        .update([
          row.prev_hash,
          row.tenant_id,
          row.at_text,
          row.actor,
          row.action,
          row.object_type,
          row.object_id,
          row.payload_hash,
        ].join('|'), 'utf8')
        .digest('hex');
      expect(row.entry_hash).toBe(entryHash);
      previous = row.entry_hash;
    }
  });

  it('produces identical identifiers and row counts from a second clean run', async () => {
    const first = await captureSeedSnapshot(pool);
    await pool.end();
    pool = await migrateAndSeed();
    const second = await captureSeedSnapshot(pool);
    expect(second).toEqual(first);
  }, 60_000);
});
