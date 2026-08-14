import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { SEED_IDS } from '@tide/db';

import { PostgresLiquidityReportRepository } from '../src/data/liquidity-report.repository';
import { RequestContextProvider } from '../src/http/request-context';
import { LiquidityReportService } from '../src/reports/liquidity-report.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

function uuid(value: string) {
  return sql`${value}::uuid`;
}

function reportService(
  repository: PostgresLiquidityReportRepository,
  entityId: string,
  roleCode: string,
) {
  return new LiquidityReportService(
    new RequestContextProvider({
      tideContext: {
        tenantId: SEED_IDS.tenant,
        actor: { userId: `liquidity-${roleCode.toLowerCase()}`, entityId },
        roleCode,
      },
    }),
    repository,
  );
}

describe('parent liquidity report', () => {
  let testDatabase: TestDatabase;
  let repository: PostgresLiquidityReportRepository;
  const approvedUnitASubmission = randomUUID();
  const approvedUnitASnapshot = randomUUID();
  const approvedUnitBSubmission = randomUUID();
  const approvedUnitBSnapshot = randomUUID();
  const draftUnitCSubmission = randomUUID();

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    repository = new PostgresLiquidityReportRepository(testDatabase.database);

    await sql`
      INSERT INTO submission (
        submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state,
        kind, version_no, is_current, created_at
      ) VALUES (
        ${uuid(approvedUnitASubmission)}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.templateVersion)},
        ${uuid(SEED_IDS.unitA)}, ${uuid(SEED_IDS.months[2])}, ${uuid(SEED_IDS.scenarioPlan)}, 'DRAFT',
        'UNIT', 1, TRUE, TIMESTAMPTZ '2026-03-31 09:00:00+00'
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission (
        submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state,
        kind, version_no, is_current, created_at
      ) VALUES (
        ${uuid(approvedUnitBSubmission)}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.templateVersion)},
        ${uuid(SEED_IDS.unitB)}, ${uuid(SEED_IDS.months[2])}, ${uuid(SEED_IDS.scenarioPlan)}, 'DRAFT',
        'UNIT', 1, TRUE, TIMESTAMPTZ '2026-03-31 09:01:00+00'
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO derivation_snapshot (
        snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
        eval_context, fx_rate_scenario, calendar_version
      ) VALUES (
        ${uuid(approvedUnitASnapshot)}, ${uuid(SEED_IDS.tenant)}, ${uuid(approvedUnitASubmission)},
        ${uuid(SEED_IDS.templateVersion)}, TIMESTAMPTZ '2026-03-31 08:00:00+00',
        '{"today":"2026-03-31"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO'
      )
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET state = 'APPROVED', snapshot_id = ${uuid(approvedUnitASnapshot)}
       WHERE submission_id = ${uuid(approvedUnitASubmission)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO derivation_snapshot (
        snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
        eval_context, fx_rate_scenario, calendar_version
      ) VALUES (
        ${uuid(approvedUnitBSnapshot)}, ${uuid(SEED_IDS.tenant)}, ${uuid(approvedUnitBSubmission)},
        ${uuid(SEED_IDS.templateVersion)}, TIMESTAMPTZ '2026-03-31 08:01:00+00',
        '{"today":"2026-03-31"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO'
      )
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET state = 'APPROVED', snapshot_id = ${uuid(approvedUnitBSnapshot)}
       WHERE submission_id = ${uuid(approvedUnitBSubmission)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission (
        submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state,
        kind, version_no, is_current, created_at
      ) VALUES (
        ${uuid(draftUnitCSubmission)}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.templateVersion)},
        ${uuid(SEED_IDS.unitC)}, ${uuid(SEED_IDS.months[2])}, ${uuid(SEED_IDS.scenarioPlan)}, 'DRAFT',
        'UNIT', 1, TRUE, TIMESTAMPTZ '2026-03-31 09:00:00+00'
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO indicator_component (tenant_id, indicator_id, component_key, name)
      VALUES (
        ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.indicators.cashFundingNeed)},
        'funding-need-adjustment', 'Liquidity report adjustment'
      )
    `.execute(testDatabase.database);

    for (let offset = 0; offset < 6; offset += 1) {
      const periodId = SEED_IDS.months[offset + 2]!;
      const closingValue = String(5000000000 + (offset * 1000000));
      const minimumBufferValue = String(5200000000 + (offset * 1000000));
      const fundingValue = String(200000000 + (offset * 1000000));
      const fundingAdjustmentValue = String(300000000 + (offset * 1000000));
      await sql`
        INSERT INTO fact_value (
          fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
          fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
          created_by, submission_id, snapshot_id, reason
        ) VALUES
          (
            ${uuid(randomUUID())}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.unitA)}, ${uuid(periodId)},
            ${uuid(SEED_IDS.indicators.cashClosing)}, ${uuid(SEED_IDS.scenarioPlan)}, ${uuid(SEED_IDS.emptyTuple)},
            2026, 'DERIVED', 'closing-balance', ${closingValue}, 'VND',
            TIMESTAMPTZ '2026-03-31 10:00:00+00', 'liquidity-approved', ${uuid(approvedUnitASubmission)},
            ${uuid(approvedUnitASnapshot)}, NULL
          ),
          (
            ${uuid(randomUUID())}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.unitA)}, ${uuid(periodId)},
            ${uuid(SEED_IDS.indicators.cashFundingNeed)}, ${uuid(SEED_IDS.scenarioPlan)}, ${uuid(SEED_IDS.emptyTuple)},
            2026, 'DERIVED', 'funding-need', ${fundingValue}, 'VND',
            TIMESTAMPTZ '2026-03-31 10:00:01+00', 'liquidity-approved', ${uuid(approvedUnitASubmission)},
            ${uuid(approvedUnitASnapshot)}, NULL
          ),
          (
            ${uuid(randomUUID())}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.unitA)}, ${uuid(periodId)},
            ${uuid(SEED_IDS.indicators.cashMinBuffer)}, ${uuid(SEED_IDS.scenarioPlan)}, ${uuid(SEED_IDS.emptyTuple)},
            2026, 'DERIVED', 'minimum-buffer', ${minimumBufferValue}, 'VND',
            TIMESTAMPTZ '2026-03-31 10:00:02+00', 'liquidity-approved', ${uuid(approvedUnitASubmission)},
            ${uuid(approvedUnitASnapshot)}, NULL
          ),
          (
            ${uuid(randomUUID())}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.unitA)}, ${uuid(periodId)},
            ${uuid(SEED_IDS.indicators.cashFundingNeed)}, ${uuid(SEED_IDS.scenarioPlan)}, ${uuid(SEED_IDS.emptyTuple)},
            2026, 'ADJUSTMENT', 'funding-need-adjustment', ${fundingAdjustmentValue}, 'VND',
            TIMESTAMPTZ '2026-03-31 10:00:03+00', 'liquidity-approved', ${uuid(approvedUnitASubmission)},
            ${uuid(approvedUnitASnapshot)}, 'distinguishable second live component'
          )
      `.execute(testDatabase.database);

      const unitBFundingValue = String(700000000 + (offset * 1000000));
      await sql`
        INSERT INTO fact_value (
          fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
          fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
          created_by, submission_id, snapshot_id, reason
        ) VALUES (
          ${uuid(randomUUID())}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.unitB)}, ${uuid(periodId)},
          ${uuid(SEED_IDS.indicators.cashFundingNeed)}, ${uuid(SEED_IDS.scenarioPlan)}, ${uuid(SEED_IDS.emptyTuple)},
          2026, 'DERIVED', 'funding-need', ${unitBFundingValue}, 'VND',
          TIMESTAMPTZ '2026-03-31 10:01:00+00', 'liquidity-approved', ${uuid(approvedUnitBSubmission)},
          ${uuid(approvedUnitBSnapshot)}, NULL
        )
      `.execute(testDatabase.database);
    }

    // A draft fact with a deliberately different value must not make a unit
    // look reported. This distinguishes "no approved report" from zero.
    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
        fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
        created_by, submission_id, snapshot_id, reason
      ) VALUES (
        ${uuid(randomUUID())}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.unitC)}, ${uuid(SEED_IDS.months[2])},
        ${uuid(SEED_IDS.indicators.cashClosing)}, ${uuid(SEED_IDS.scenarioPlan)}, ${uuid(SEED_IDS.emptyTuple)},
        2026, 'DERIVED', 'closing-balance', 999999999999, 'VND',
        TIMESTAMPTZ '2026-03-31 11:00:00+00', 'liquidity-draft', ${uuid(draftUnitCSubmission)}, NULL, NULL
      )
    `.execute(testDatabase.database);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('reports approved unit values, sums funding need, and leaves unapproved units unreported', async () => {
    const result = await reportService(repository, SEED_IDS.parent, 'PARENT_APPROVER').getReport({
      periodId: SEED_IDS.months[2]!,
      scenarioId: SEED_IDS.scenarioPlan,
    });

    expect(result.periods.map((period) => period.periodId)).toEqual(SEED_IDS.months.slice(2, 8));
    expect(result.rows.map((row) => row.entityCode)).toEqual(['PARENT', 'UNIT_A', 'UNIT_B', 'UNIT_C']);

    const unitA = result.rows.find((row) => row.entityId === SEED_IDS.unitA);
    const unitB = result.rows.find((row) => row.entityId === SEED_IDS.unitB);
    expect(unitA?.status).toBe('REPORTED');
    expect(unitA?.values[0]).toMatchObject({
      closingBalance: { valueNum: '5000000000.000000000', currencyCode: 'VND' },
      // The seeded Unit A buffer is 5,000,001,013 and this fixture adds a
      // second live component of 5,200,000,000 at the same coordinate.
      minimumBuffer: { valueNum: '10200001013.000000000', currencyCode: 'VND' },
      fundingNeed: { valueNum: '500000000.000000000', currencyCode: 'VND' },
    });
    expect(unitB?.status).toBe('REPORTED');
    const unitC = result.rows.find((row) => row.entityId === SEED_IDS.unitC);
    expect(unitC?.status).toBe('NOT_REPORTED');
    expect(unitC?.values.every((value) => value.closingBalance === null && value.fundingNeed === null)).toBe(true);
    expect(result.totals.every((total) => total.fundingNeed === null)).toBe(true);
  });

  it('scopes an implicit unit total to that unit instead of the tenant', async () => {
    const own = await reportService(repository, SEED_IDS.unitA, 'UNIT_APPROVER').getReport({
      periodId: SEED_IDS.months[2]!,
      scenarioId: SEED_IDS.scenarioPlan,
    });

    expect(own.rows.map((row) => row.entityId)).toEqual([SEED_IDS.unitA]);
    expect(own.rows[0]?.status).toBe('REPORTED');
    expect(own.totals[0]?.fundingNeed).toEqual(own.rows[0]?.values[0]?.fundingNeed);
    expect(own.totals[0]?.fundingNeed).not.toMatchObject({
      valueNum: '1200000000.000000000',
      currencyCode: 'VND',
    });
  });

  it('limits a unit actor to its own report and refuses a neighbour explicitly', async () => {
    const unitAService = reportService(repository, SEED_IDS.unitA, 'UNIT_APPROVER');
    await expect(unitAService.getReport({
      periodId: SEED_IDS.months[2]!,
      scenarioId: SEED_IDS.scenarioPlan,
      entityId: SEED_IDS.unitB,
    })).rejects.toMatchObject({ code: 'UNAUTHORISED' });

    const own = await unitAService.getReport({
      periodId: SEED_IDS.months[2]!,
      scenarioId: SEED_IDS.scenarioPlan,
    });
    expect(own.rows.map((row) => row.entityId)).toEqual([SEED_IDS.unitA]);
    expect(own.rows[0]?.status).toBe('REPORTED');
  });
});
