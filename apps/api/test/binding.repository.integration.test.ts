import { randomUUID } from 'node:crypto';

import { describe, expect, it, afterAll, beforeAll } from 'vitest';
import { sql } from 'kysely';
import type { KyselyPlugin } from 'kysely';
import { platformCallKey } from '@tide/calc-engine';
import { createDatabase, runMigrations, seedDemo, SEED_IDS, type TideDatabase } from '@tide/db';

import { BindingService } from '../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresBindingRepository } from '../src/data/binding.repository';

/**
 * These build their own database, the same way `packages/db`'s tests do.
 *
 * They used to skip unless `TIDE_BINDING_DATABASE_URL` was set, which nothing
 * sets — so the query-count assertion, the one thing that stops an N+1 from
 * reaching period close, was green by never running. A conditional skip on a
 * bespoke variable is not a test; it is a test-shaped hole.
 */
const TEST_DATABASE = 'tide_api_test';
const COMPOSE_DEFAULT = 'postgres://tide:tide_dev_password@127.0.0.1:5432/tide';

function connectionFor(name: string): string {
  const url = new URL(process.env.DATABASE_URL ?? COMPOSE_DEFAULT);
  url.pathname = `/${name}`;
  return url.toString();
}

describe('PostgresBindingRepository against seeded PostgreSQL', () => {
  let database: TideDatabase;
  let repository: PostgresBindingRepository;

  beforeAll(async () => {
    const admin = createDatabase({ connectionString: connectionFor('postgres') });
    try {
      await sql.raw(`DROP DATABASE IF EXISTS ${TEST_DATABASE} WITH (FORCE)`).execute(admin);
      await sql.raw(`CREATE DATABASE ${TEST_DATABASE}`).execute(admin);
    } finally {
      await admin.destroy();
    }

    const connectionString = connectionFor(TEST_DATABASE);
    await runMigrations({ connectionString });
    await seedDemo(connectionString);

    database = createDatabase({ connectionString });
    repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
  }, 60_000);

  afterAll(async () => {
    await database?.destroy();
  });

  it('resolves the two seeded opening-balance components with a watermark', async () => {
    const bindings = await repository.getBindings(SEED_IDS.templateVersion, SEED_IDS.tenant);
    expect(bindings).toEqual(expect.arrayContaining([
      expect.objectContaining({
        cellRef: 'B10',
        direction: 'READ',
        sourceType: 'INPUT',
        componentKey: 'opening-balance',
      }),
      expect.objectContaining({
        cellRef: 'B11',
        direction: 'WRITE',
        sourceType: 'ADJUSTMENT',
        componentKey: 'legacy-coefficient',
      }),
    ]));

    const beforeCorrection = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.januaryDays[0],
      bindings,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-01-31T09:00:00.000Z'),
    });
    const byBindingBefore = new Map(beforeCorrection.map((row) => [row.bindingId, row.valueNum]));
    expect(byBindingBefore.get(SEED_IDS.bindings[0])).toBe('1000000000.000000000');
    expect(byBindingBefore.get(SEED_IDS.bindings[3])).toBe('600000000.000000000');

    const wholeCell = {
      bindingId: randomUUID(),
      tvId: SEED_IDS.templateVersion,
      tenantId: SEED_IDS.tenant,
      sheetName: 'S1',
      cellRef: 'A1',
      direction: 'READ' as const,
      indicatorId: SEED_IDS.indicators.cashOpening,
      dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0,
      entityScope: 'SELF' as const,
      inputMode: 'DERIVED_PLUS_ADJUSTMENT' as const,
      sourceType: null,
      componentKey: null,
      valueType: 'MONEY' as const,
    };
    const wholeCellRows = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.januaryDays[0],
      bindings: [wholeCell],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-01-31T09:00:00.000Z'),
    });
    expect(wholeCellRows).toEqual([{
      bindingId: wholeCell.bindingId,
      currencyCode: 'VND',
      valueNum: '1600000000.000000000',
    }]);

    await database.insertInto('fact_value').values({
      fact_id: randomUUID(),
      tenant_id: SEED_IDS.tenant,
      entity_id: SEED_IDS.unitC,
      period_id: SEED_IDS.januaryDays[0],
      indicator_id: SEED_IDS.indicators.cashOpening,
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: 2026,
      source_type: 'INPUT',
      component_key: 'opening-balance',
      value_num: '1100000000',
      currency_code: 'VND',
      valid_from: new Date('2026-02-01T08:00:00.000Z'),
      is_void: false,
      created_by: 'binding-test',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    }).execute();

    const afterCorrection = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.januaryDays[0],
      bindings,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-02T09:00:00.000Z'),
    });
    const byBindingAfter = new Map(afterCorrection.map((row) => [row.bindingId, row.valueNum]));
    expect(byBindingAfter.get(SEED_IDS.bindings[0])).toBe('1100000000.000000000');
    expect(byBindingAfter.get(SEED_IDS.bindings[3])).toBe('600000000.000000000');

    await database.insertInto('fact_value').values({
      fact_id: randomUUID(),
      tenant_id: SEED_IDS.tenant,
      entity_id: SEED_IDS.unitC,
      period_id: SEED_IDS.januaryDays[0],
      indicator_id: SEED_IDS.indicators.cashOpening,
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: 2026,
      source_type: 'INPUT',
      component_key: 'opening-balance',
      value_num: '900000',
      currency_code: 'USD',
      valid_from: new Date('2026-02-01T09:00:00.000Z'),
      is_void: false,
      created_by: 'binding-test',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    }).execute();

    const currencies = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.januaryDays[0],
      bindings: [bindings.find((binding) => binding.bindingId === SEED_IDS.bindings[0])!],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-02T09:00:00.000Z'),
    });
    expect(currencies.map((row) => row.currencyCode).sort()).toEqual(['USD', 'VND']);
  });

  it('surfaces an unresolved AGG lookup as #N/A instead of zero', async () => {
    const args = ['missing_collection', 'missing_field', 'missing_dimension', 'missing_member'] as const;
    const callKey = platformCallKey({ fn: 'AGG', args: [...args] });
    const results = await repository.resolvePlatformFamily(
      'AGG',
      [{
        call: {
          callId: randomUUID(),
          tvId: SEED_IDS.templateVersion,
          tenantId: SEED_IDS.tenant,
          sheetName: 'S1',
          cellRef: 'A1',
          fnName: 'AGG',
          args,
          callKey,
        },
        args,
        binding: undefined,
      }],
      {
        tvId: SEED_IDS.templateVersion,
        entityId: SEED_IDS.unitC,
        periodId: SEED_IDS.months[0],
        scenarioId: SEED_IDS.scenarioPlan,
        watermark: new Date('2026-01-31T09:00:00.000Z'),
        evalContext: { today: '2026-01-31' },
        tenantId: SEED_IDS.tenant,
      },
    );

    expect(results).toEqual([{ callKey, value: { kind: 'error', code: '#N/A' } }]);
  });

  it('keeps materialise to five database round trips without platform calls', async () => {
    let queries = 0;
    const counter: KyselyPlugin = {
      transformQuery: ({ node }) => node,
      async transformResult({ result }) {
        queries += 1;
        return result;
      },
    };
    const countedDatabase = database.withPlugin(counter);
    const countedRepository = PostgresBindingRepository.fromDatabase(countedDatabase, SEED_IDS.tenant);
    const service = new BindingService(
      countedRepository,
      new InMemoryWorkbookFileStore(new Map([
        ['seed-workbook-cashflow-v1', { sheets: [] }],
      ])),
    );

    await service.materialise({
      tvId: SEED_IDS.templateVersion,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.months[0],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-01-31T09:00:00.000Z'),
      evalContext: { today: '2026-01-31' },
    });

    expect(queries).toBe(5);
  });
});
