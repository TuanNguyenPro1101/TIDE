import path from 'node:path';

import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadMigrations, rollbackMigrations, runMigrations } from '../src/migrate';
import {
  dropApplicationRole,
  resetTestDatabase,
  testConnectionString,
  testPool,
} from './support/database';

const migrationDirectory = path.join(__dirname, '../migrations');

let pool: Pool;
let seeded: Awaited<ReturnType<typeof seed>>;

/**
 * The smallest coherent graph the fact store will accept: one tenant, one
 * currency, one unit, a year/month/day period chain, one indicator, one
 * scenario, and the empty dimension tuple that every Phase 1 fact points at.
 */
async function seed(target: Pool) {
  const { rows: [tenant] } = await target.query<{ tenant_id: string }>(
    `INSERT INTO tenant (code, name) VALUES ('T1', 'Tenant One') RETURNING tenant_id`,
  );

  await target.query(
    `INSERT INTO currency (tenant_id, code, minor_unit, name) VALUES
       ($1, 'VND', 0, 'Vietnamese dong'),
       ($1, 'USD', 2, 'United States dollar')`,
    [tenant.tenant_id],
  );

  const { rows: [entity] } = await target.query<{ entity_id: string }>(
    `INSERT INTO entity (tenant_id, code, name, entity_type, valid_from)
     VALUES ($1, 'U1', 'Unit One', 'MEMBER_UNIT', DATE '2025-01-01') RETURNING entity_id`,
    [tenant.tenant_id],
  );

  const { rows: [year] } = await target.query<{ period_id: string }>(
    `INSERT INTO period (tenant_id, grain, code, start_date, end_date, fiscal_year)
     VALUES ($1, 'YEAR', '2026', DATE '2026-01-01', DATE '2026-12-31', 2026) RETURNING period_id`,
    [tenant.tenant_id],
  );

  const { rows: [month] } = await target.query<{ period_id: string }>(
    `INSERT INTO period (tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id)
     VALUES ($1, 'MONTH', '2026-01', DATE '2026-01-01', DATE '2026-01-31', 2026, $2) RETURNING period_id`,
    [tenant.tenant_id, year.period_id],
  );

  // D44 — DAY grain is a Phase 1 requirement, so it is exercised here.
  const { rows: [day] } = await target.query<{ period_id: string }>(
    `INSERT INTO period (tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id)
     VALUES ($1, 'DAY', '2026-01-15', DATE '2026-01-15', DATE '2026-01-15', 2026, $2) RETURNING period_id`,
    [tenant.tenant_id, month.period_id],
  );

  const { rows: [indicator] } = await target.query<{ indicator_id: string }>(
    `INSERT INTO indicator (tenant_id, code, name, agg_method, input_mode, value_type)
     VALUES ($1, 'CASH_OPENING', 'Opening cash', 'LAST', 'INPUT_ONLY', 'MONEY') RETURNING indicator_id`,
    [tenant.tenant_id],
  );

  const { rows: [scenario] } = await target.query<{ scenario_id: string }>(
    `INSERT INTO scenario (tenant_id, code, kind) VALUES ($1, 'PLAN', 'PLAN') RETURNING scenario_id`,
    [tenant.tenant_id],
  );

  // D43 — the empty tuple. Phase 1 consolidates on the entity axis only, so
  // every fact points here, which is what keeps the mechanism exercised.
  const { rows: [tuple] } = await target.query<{ tuple_id: string }>(
    `INSERT INTO dim_tuple (tenant_id, signature, arity) VALUES ($1, '', 0) RETURNING tuple_id`,
    [tenant.tenant_id],
  );

  return {
    tenantId: tenant.tenant_id,
    entityId: entity.entity_id,
    yearId: year.period_id,
    monthId: month.period_id,
    dayId: day.period_id,
    indicatorId: indicator.indicator_id,
    scenarioId: scenario.scenario_id,
    tupleId: tuple.tuple_id,
  };
}

function insertFact(
  target: Pool,
  overrides: Partial<{ sourceType: string; componentKey: string; value: string; reason: string | null }> = {},
) {
  const {
    sourceType = 'INPUT',
    componentKey = '',
    value = '100',
    reason = null,
  } = overrides;

  return target.query(
    `INSERT INTO fact_value (
       tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
       fiscal_year, source_type, component_key, value_num, currency_code, created_by, reason
     ) VALUES ($1, $2, $3, $4, $5, $6, 2026, $7, $8, $9, 'VND', 'tester', $10)`,
    [
      seeded.tenantId,
      seeded.entityId,
      seeded.monthId,
      seeded.indicatorId,
      seeded.scenarioId,
      seeded.tupleId,
      sourceType,
      componentKey,
      value,
      reason,
    ],
  );
}

beforeAll(async () => {
  await dropApplicationRole();
  await resetTestDatabase();
  await runMigrations({ connectionString: testConnectionString(), migrationDirectory });
  pool = testPool();
  seeded = await seed(pool);
}, 60_000);

afterAll(async () => {
  await pool?.end();
});

describe('migrations', () => {
  it('applies every migration from an empty database', async () => {
    const migrations = await loadMigrations(migrationDirectory);
    const { rows } = await pool.query<{ version: string }>(
      'SELECT version FROM schema_migrations ORDER BY version',
    );
    expect(rows.map((row) => row.version)).toEqual(migrations.map((migration) => migration.version));
  });

  it('partitions fact_value by fiscal year', async () => {
    const { rows } = await pool.query<{ relname: string }>(
      `SELECT c.relname FROM pg_inherits i
         JOIN pg_class c ON c.oid = i.inhrelid
         JOIN pg_class p ON p.oid = i.inhparent
        WHERE p.relname = 'fact_value' ORDER BY c.relname`,
    );
    expect(rows.map((row) => row.relname)).toContain('fact_value_2026');
    expect(rows.map((row) => row.relname)).toContain('fact_value_default');
  });

  it('backfills component keys, enforces the registry FK, and rolls that migration down and up', async () => {
    const migration = (await loadMigrations(migrationDirectory))
      .find((candidate) => candidate.version === '0019_indicator_component_registry');
    expect(migration).toBeDefined();

    await pool.query('ALTER TABLE cell_binding DROP CONSTRAINT cell_binding_component_registry_fk');
    await pool.query('DROP TABLE indicator_component');

    const { rows: [template] } = await pool.query<{ template_id: string }>(
      `INSERT INTO template (tenant_id, code, name)
       VALUES ($1, 'TPL_REGISTRY_BACKFILL', 'Registry backfill') RETURNING template_id`,
      [seeded.tenantId],
    );
    const { rows: [version] } = await pool.query<{ tv_id: string }>(
      `INSERT INTO template_version (tenant_id, template_id, version_no, status)
       VALUES ($1, $2, 1, 'DRAFT') RETURNING tv_id`,
      [seeded.tenantId, template.template_id],
    );
    await pool.query(
      `INSERT INTO cell_binding (
         tenant_id, tv_id, sheet_name, cell_ref, direction, indicator_id, dim_tuple_id,
         input_mode, component_key, source_type
       ) VALUES ($1, $2, 'S1', 'B1', 'READ', $3, $4, 'INPUT_ONLY', 'backfilled-component', 'INPUT')`,
      [seeded.tenantId, version.tv_id, seeded.indicatorId, seeded.tupleId],
    );

    await pool.query(migration!.up);
    const { rows: [registered] } = await pool.query<{
      tenant_id: string;
      indicator_id: string;
      component_key: string;
      name: string;
    }>(
      `SELECT tenant_id::text, indicator_id::text, component_key, name
         FROM indicator_component
        WHERE tenant_id = $1 AND indicator_id = $2`,
      [seeded.tenantId, seeded.indicatorId],
    );
    expect(registered).toEqual({
      tenant_id: seeded.tenantId,
      indicator_id: seeded.indicatorId,
      component_key: 'backfilled-component',
      name: 'backfilled-component',
    });
    await expect(pool.query(
      `INSERT INTO cell_binding (
         tenant_id, tv_id, sheet_name, cell_ref, direction, indicator_id, dim_tuple_id,
         input_mode, component_key, source_type
       ) VALUES ($1, $2, 'S1', 'B2', 'READ', $3, $4, 'INPUT_ONLY', 'not-registered', 'INPUT')`,
      [seeded.tenantId, version.tv_id, seeded.indicatorId, seeded.tupleId],
    )).rejects.toThrow(/foreign key/i);

    await pool.query(migration!.down);
    const { rows: [afterDown] } = await pool.query<{ to_regclass: string | null }>(
      `SELECT to_regclass('public.indicator_component')`,
    );
    expect(afterDown!.to_regclass).toBeNull();
    await pool.query(migration!.up);
    const { rows: [afterReapply] } = await pool.query<{ count: string }>(
      `SELECT count(*) FROM indicator_component
        WHERE tenant_id = $1 AND indicator_id = $2 AND component_key = 'backfilled-component'`,
      [seeded.tenantId, seeded.indicatorId],
    );
    expect(Number(afterReapply!.count)).toBe(1);
  });
});

describe('application-role grants', () => {
  // The partitions are deliberately reached through the fact_value parent;
  // schema_migrations is migration bookkeeping and the application must not
  // touch it. Any other public table missing SELECT is an unfinished grant.
  const grantExclusions: Readonly<Record<string, string>> = {
    fact_value_2025: 'partition reachable through the fact_value parent only',
    fact_value_2026: 'partition reachable through the fact_value parent only',
    fact_value_2027: 'partition reachable through the fact_value parent only',
    fact_value_2028: 'partition reachable through the fact_value parent only',
    fact_value_default: 'partition reachable through the fact_value parent only',
    schema_migrations: 'migration bookkeeping; the application must not touch it',
  };

  it('grants every public table or names an explicit exclusion with a reason', async () => {
    const { rows } = await pool.query<{ relname: string }>(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
          AND NOT has_table_privilege('tide_app', c.oid, 'SELECT')
       ORDER BY c.relname`,
    );
    const missingGrantNames = rows.map((row) => row.relname);
    expect(missingGrantNames).toEqual(Object.keys(grantExclusions).sort());
    for (const name of missingGrantNames) {
      expect(grantExclusions[name], `${name} must have a documented exclusion reason`).toBeTruthy();
    }
  });

  it('grants the runtime role INSERT on every objective projection table', async () => {
    const projectionTables = [
      'record',
      'record_value',
      'dim_tuple',
      'dim_tuple_member',
      'dimension_member',
    ] as const;
    expect(projectionTables).toEqual([
      'record',
      'record_value',
      'dim_tuple',
      'dim_tuple_member',
      'dimension_member',
    ]);

    const privileges = await Promise.all(projectionTables.map(async (table) => {
      const { rows: [row] } = await pool.query<{ allowed: boolean }>(
        `SELECT has_table_privilege('tide_app', $1, 'INSERT') AS allowed`,
        [table],
      );
      return { table, allowed: row!.allowed };
    }));
    expect(privileges).toEqual(projectionTables.map((table) => ({ table, allowed: true })));

    for (const table of projectionTables) {
      await pool.query('BEGIN');
      try {
        await pool.query(`REVOKE INSERT ON TABLE ${table} FROM tide_app`);
        const { rows: [row] } = await pool.query<{ allowed: boolean }>(
          `SELECT has_table_privilege('tide_app', $1, 'INSERT') AS allowed`,
          [table],
        );
        console.log(`M4B_RED_GRANT=${table}:${row!.allowed ? 'GREEN' : 'RED'}`);
        expect(row!.allowed).toBe(false);
      } finally {
        await pool.query('ROLLBACK');
      }
    }
  });
});

describe('rule #1 — fact_value is INSERT-only (D45)', () => {
  let client: PoolClient;

  beforeAll(async () => {
    await insertFact(pool);
    client = await pool.connect();
    await client.query('SET ROLE tide_app');
  });

  afterAll(async () => {
    await client.query('RESET ROLE');
    client.release();
  });

  it('lets the application role insert', async () => {
    await expect(
      client.query(
        `INSERT INTO fact_value (
           tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
           fiscal_year, source_type, value_num, currency_code, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, 2026, 'INPUT', 1, 'VND', 'role-test')`,
        [
          seeded.tenantId,
          seeded.entityId,
          seeded.dayId,
          seeded.indicatorId,
          seeded.scenarioId,
          seeded.tupleId,
        ],
      ),
    ).resolves.toBeDefined();
  });

  it('refuses UPDATE through the partitioned table', async () => {
    await expect(client.query('UPDATE fact_value SET value_num = 0')).rejects.toThrow(/permission denied/i);
  });

  it('refuses DELETE through the partitioned table', async () => {
    await expect(client.query('DELETE FROM fact_value')).rejects.toThrow(/permission denied/i);
  });

  it('refuses UPDATE directly against a partition', async () => {
    // Privileges on partitions are separate from the parent's. Nothing is
    // granted on them, so the back door is closed too — but only a test that
    // tries it can say so.
    await expect(client.query('UPDATE fact_value_2026 SET value_num = 0')).rejects.toThrow(/permission denied/i);
  });
});

describe('D5 — a cell is the sum of its live components', () => {
  beforeAll(async () => {
    await pool.query('DELETE FROM fact_value');
    await insertFact(pool, { value: '100' });
    // a correction: same component_key, newer row, older row untouched
    await insertFact(pool, { value: '120' });
    await insertFact(pool, {
      sourceType: 'ADJUSTMENT',
      componentKey: 'legacy-coefficient',
      value: '5',
      reason: 'inherited from the source workbook, meaning unknown',
    });
  });

  it('keeps every superseded row', async () => {
    const { rows } = await pool.query<{ count: string }>('SELECT count(*) FROM fact_value');
    expect(Number(rows[0].count)).toBe(3);
  });

  it('resolves fact_current to the newest row per component', async () => {
    const { rows } = await pool.query<{ source_type: string; value_num: string }>(
      'SELECT source_type, value_num FROM fact_current ORDER BY source_type',
    );
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => `${row.source_type}:${Number(row.value_num)}`)).toEqual([
      'ADJUSTMENT:5',
      'INPUT:120',
    ]);
  });

  it('sums the components into the cell value', async () => {
    const { rows } = await pool.query<{ value_num: string; component_count: string }>(
      'SELECT value_num, component_count FROM fact_cell',
    );
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].value_num)).toBe(125);
    expect(Number(rows[0].component_count)).toBe(2);
  });

  it('shows why two spellings at one coordinate double the cell', async () => {
    await pool.query('DELETE FROM fact_value');
    await insertFact(pool, { componentKey: 'opening-balance', value: '100' });
    await insertFact(pool, { componentKey: 'so-du-dau-ky', value: '100' });

    const { rows } = await pool.query<{ value_num: string; component_count: string }>(
      'SELECT value_num, component_count FROM fact_cell',
    );
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]!.value_num)).toBe(200);
    expect(Number(rows[0]!.component_count)).toBe(2);
  });

  it('rejects an adjustment with no reason (D38)', async () => {
    await expect(
      insertFact(pool, { sourceType: 'ADJUSTMENT', componentKey: 'x', value: '1', reason: null }),
    ).rejects.toThrow(/fact_value_check|violates check constraint/i);
  });
});

describe('D24 — currency is part of a fact coordinate', () => {
  it('keeps currencies visible while same-currency corrections still supersede', async () => {
    await pool.query('DELETE FROM fact_value');
    await pool.query(
      `INSERT INTO fact_value (
         tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
         fiscal_year, source_type, component_key, value_num, currency_code,
         valid_from, created_by
       ) VALUES
         ($1, $2, $3, $4, $5, $6, 2026, 'INPUT', 'currency-coordinate', 90, 'VND',
          TIMESTAMPTZ '2026-01-15 08:00:00+00', 'currency-fixture'),
         ($1, $2, $3, $4, $5, $6, 2026, 'INPUT', 'currency-coordinate', 200, 'USD',
          TIMESTAMPTZ '2026-01-15 08:00:00+00', 'currency-fixture'),
         ($1, $2, $3, $4, $5, $6, 2026, 'INPUT', 'currency-coordinate', 100, 'VND',
          TIMESTAMPTZ '2026-01-16 08:00:00+00', 'currency-fixture')`,
      [
        seeded.tenantId,
        seeded.entityId,
        seeded.monthId,
        seeded.indicatorId,
        seeded.scenarioId,
        seeded.tupleId,
      ],
    );

    const { rows } = await pool.query<{ currency_code: string; value_num: string }>(
      `SELECT currency_code, value_num::text
         FROM fact_current
        WHERE tenant_id = $1
          AND entity_id = $2
          AND period_id = $3
          AND indicator_id = $4
          AND scenario_id = $5
          AND dim_tuple_id = $6
          AND source_type = 'INPUT'
          AND component_key = 'currency-coordinate'
        ORDER BY currency_code`,
      [
        seeded.tenantId,
        seeded.entityId,
        seeded.monthId,
        seeded.indicatorId,
        seeded.scenarioId,
        seeded.tupleId,
      ],
    );

    expect(rows).toEqual([
      { currency_code: 'USD', value_num: '200.000000000' },
      { currency_code: 'VND', value_num: '100.000000000' },
    ]);
  });
});

describe('tenant and coordinate integrity', () => {
  it('refuses a fact pointing at another tenant\'s entity (D11)', async () => {
    const { rows: [other] } = await pool.query<{ tenant_id: string }>(
      `INSERT INTO tenant (code, name) VALUES ('T2', 'Tenant Two') RETURNING tenant_id`,
    );
    const { rows: [foreign] } = await pool.query<{ entity_id: string }>(
      `INSERT INTO entity (tenant_id, code, name, entity_type, valid_from)
       VALUES ($1, 'U9', 'Foreign unit', 'MEMBER_UNIT', DATE '2025-01-01') RETURNING entity_id`,
      [other.tenant_id],
    );

    await expect(
      pool.query(
        `INSERT INTO fact_value (
           tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
           fiscal_year, source_type, value_num, currency_code, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, 2026, 'INPUT', 1, 'VND', 'tester')`,
        [
          seeded.tenantId,
          foreign.entity_id,
          seeded.monthId,
          seeded.indicatorId,
          seeded.scenarioId,
          seeded.tupleId,
        ],
      ),
    ).rejects.toThrow(/foreign key/i);
  });

  it('refuses a fiscal_year that disagrees with its period', async () => {
    await expect(
      pool.query(
        `INSERT INTO fact_value (
           tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
           fiscal_year, source_type, value_num, currency_code, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, 2027, 'INPUT', 1, 'VND', 'tester')`,
        [
          seeded.tenantId,
          seeded.entityId,
          seeded.monthId,
          seeded.indicatorId,
          seeded.scenarioId,
          seeded.tupleId,
        ],
      ),
    ).rejects.toThrow(/foreign key/i);
  });

  it('keeps dim_tuple arity and signature in agreement (D43)', async () => {
    await expect(
      pool.query(
        `INSERT INTO dim_tuple (tenant_id, signature, arity) VALUES ($1, '', 2)`,
        [seeded.tenantId],
      ),
    ).rejects.toThrow(/violates check constraint/i);
  });

  it('refuses a second empty tuple for the same tenant', async () => {
    await expect(
      pool.query(`INSERT INTO dim_tuple (tenant_id, signature, arity) VALUES ($1, '', 0)`, [
        seeded.tenantId,
      ]),
    ).rejects.toThrow(/duplicate key/i);
  });
});

describe('D13 — audit_log is chained and immutable', () => {
  beforeAll(async () => {
    for (const action of ['SUBMIT', 'APPROVE']) {
      await pool.query(
        `INSERT INTO audit_log (tenant_id, actor, action, object_type, object_id, payload)
         VALUES ($1, 'tester', $2, 'submission', 'S1', '{"n":1}'::jsonb)`,
        [seeded.tenantId, action],
      );
    }
  });

  it('links each entry to the one before it', async () => {
    const { rows } = await pool.query<{ prev_hash: string; entry_hash: string }>(
      'SELECT prev_hash, entry_hash FROM audit_log ORDER BY seq',
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].prev_hash).toBe('');
    expect(rows[0].entry_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[1].prev_hash).toBe(rows[0].entry_hash);
  });

  it('computes the hash in the database, ignoring whatever the caller supplied', async () => {
    // An application that computes its own hashes can be persuaded to compute
    // convenient ones. This asserts the trigger overwrites the caller.
    const { rows: [row] } = await pool.query<{ entry_hash: string }>(
      `INSERT INTO audit_log (tenant_id, actor, action, object_type, object_id, payload, entry_hash, prev_hash)
       VALUES ($1, 'tester', 'FORGE', 'submission', 'S1', '{}'::jsonb, 'deadbeef', 'deadbeef')
       RETURNING entry_hash`,
      [seeded.tenantId],
    );
    expect(row.entry_hash).not.toBe('deadbeef');
    expect(row.entry_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses UPDATE and DELETE to the application role', async () => {
    const client = await pool.connect();
    try {
      await client.query('SET ROLE tide_app');
      await expect(client.query(`UPDATE audit_log SET actor = 'x'`)).rejects.toThrow(/permission denied/i);
      await expect(client.query('DELETE FROM audit_log')).rejects.toThrow(/permission denied/i);
      await client.query('RESET ROLE');
    } finally {
      client.release();
    }
  });
});

describe('D46 — submission versions and consolidation', () => {
  let templateVersionId: string;
  let hierarchyVersionId: string;

  async function newSubmission(overrides: {
    kind?: string;
    versionNo?: number;
    supersedes?: string | null;
    hierarchy?: string | null;
    state?: string;
  } = {}) {
    const {
      kind = 'UNIT',
      versionNo = 1,
      supersedes = null,
      hierarchy = null,
      state = 'DRAFT',
    } = overrides;

    const { rows } = await pool.query<{ submission_id: string }>(
      `INSERT INTO submission (
         tenant_id, tv_id, entity_id, period_id, scenario_id, state, kind, version_no,
         supersedes_id, hv_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING submission_id`,
      [
        seeded.tenantId,
        templateVersionId,
        seeded.entityId,
        seeded.monthId,
        seeded.scenarioId,
        state,
        kind,
        versionNo,
        supersedes,
        hierarchy,
      ],
    );
    return rows[0]!.submission_id;
  }

  beforeAll(async () => {
    const { rows: [template] } = await pool.query<{ template_id: string }>(
      `INSERT INTO template (tenant_id, code, name) VALUES ($1, 'CASHFLOW', 'Cash flow')
       RETURNING template_id`,
      [seeded.tenantId],
    );
    const { rows: [version] } = await pool.query<{ tv_id: string }>(
      `INSERT INTO template_version (template_id, tenant_id, version_no, status,
         workbook_file_id, published_at, published_by)
       VALUES ($1, $2, 1, 'PUBLISHED', 'file-1', now(), 'tester') RETURNING tv_id`,
      [template!.template_id, seeded.tenantId],
    );
    const { rows: [hierarchy] } = await pool.query<{ hv_id: string }>(
      `INSERT INTO hierarchy_version (tenant_id, code, status, valid_from)
       VALUES ($1, 'HV1', 'ACTIVE', DATE '2025-01-01') RETURNING hv_id`,
      [seeded.tenantId],
    );

    templateVersionId = version!.tv_id;
    hierarchyVersionId = hierarchy!.hv_id;
  });

  it('lets a unit and a consolidation occupy the same slot', async () => {
    // The parent company files its own UNIT submission and separately owns the
    // CONSOLIDATED one. Before 0009 the unique key made that impossible.
    await expect(newSubmission({ kind: 'UNIT' })).resolves.toBeDefined();
    await expect(
      newSubmission({ kind: 'CONSOLIDATED', hierarchy: hierarchyVersionId }),
    ).resolves.toBeDefined();
  });

  it('refuses a version above 1 that supersedes nothing', async () => {
    await expect(newSubmission({ kind: 'UNIT', versionNo: 2, supersedes: null })).rejects.toThrow(
      /submission_version_chain|violates check constraint/i,
    );
  });

  it('requires a consolidation to record which org tree it used (D2)', async () => {
    await expect(newSubmission({ kind: 'CONSOLIDATED', hierarchy: null })).rejects.toThrow(
      /submission_consolidated_needs_hierarchy/i,
    );
  });

  it('refuses a unit submission that claims an org tree', async () => {
    await expect(newSubmission({ kind: 'UNIT', hierarchy: hierarchyVersionId })).rejects.toThrow(
      /submission_consolidated_needs_hierarchy/i,
    );
  });

  it('refuses a second live version in the same slot', async () => {
    await expect(
      pool.query(
        `INSERT INTO submission (tenant_id, tv_id, entity_id, period_id, scenario_id, state, kind,
           version_no, supersedes_id)
         VALUES ($1, $2, $3, $4, $5, 'DRAFT', 'UNIT', 2,
                 (SELECT submission_id FROM submission WHERE kind = 'UNIT' AND is_current LIMIT 1))`,
        [seeded.tenantId, templateVersionId, seeded.entityId, seeded.monthId, seeded.scenarioId],
      ),
    ).rejects.toThrow(/submission_live_version_idx|duplicate key/i);
  });

  it('supersedes an approved version instead of replacing it', async () => {
    // Clearing the old row before inserting the new one is the whole reason
    // liveness is a flag rather than a back-pointer: a back-pointer would need
    // each row to exist before the other.
    const { rows: [live] } = await pool.query<{ submission_id: string }>(
      `SELECT submission_id FROM submission WHERE kind = 'UNIT' AND is_current LIMIT 1`,
    );
    const first = live!.submission_id;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE submission SET is_current = FALSE WHERE submission_id = $1', [first]);
      await client.query(
        `INSERT INTO submission (tenant_id, tv_id, entity_id, period_id, scenario_id, state, kind,
           version_no, supersedes_id)
         VALUES ($1, $2, $3, $4, $5, 'DRAFT', 'UNIT', 2, $6)`,
        [seeded.tenantId, templateVersionId, seeded.entityId, seeded.monthId, seeded.scenarioId, first],
      );
      await client.query('COMMIT');
    } finally {
      client.release();
    }

    const { rows } = await pool.query<{ version_no: number; is_current: boolean }>(
      `SELECT version_no, is_current FROM submission WHERE kind = 'UNIT' ORDER BY version_no`,
    );
    // the signed v1 is still there, and readable
    expect(rows.map((row) => `${row.version_no}:${row.is_current}`)).toEqual(['1:false', '2:true']);
  });

  it('records which child version went into a signed consolidation (D6)', async () => {
    const { rows: [group] } = await pool.query<{ submission_id: string }>(
      `SELECT submission_id FROM submission WHERE kind = 'CONSOLIDATED' LIMIT 1`,
    );
    const { rows: [child] } = await pool.query<{ submission_id: string }>(
      `SELECT submission_id FROM submission WHERE kind = 'UNIT' AND version_no = 1 LIMIT 1`,
    );

    await pool.query(
      `INSERT INTO consolidation_input (consolidated_submission_id, child_submission_id, tenant_id)
       VALUES ($1, $2, $3)`,
      [group!.submission_id, child!.submission_id, seeded.tenantId],
    );

    const { rows } = await pool.query<{ child_submission_id: string }>(
      'SELECT child_submission_id FROM consolidation_input',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.child_submission_id).toBe(child!.submission_id);
  });

  it('refuses an approved submission with no pinned snapshot (D7)', async () => {
    await expect(
      pool.query(
        `INSERT INTO submission (tenant_id, tv_id, entity_id, period_id, scenario_id, state, kind)
         VALUES ($1, $2, $3, $4, $5, 'APPROVED', 'UNIT')`,
        [seeded.tenantId, templateVersionId, seeded.entityId, seeded.dayId, seeded.scenarioId],
      ),
    ).rejects.toThrow(/violates check constraint/i);
  });
});

describe('D50 — a bound cell addresses one component', () => {
  let tvId: string;

  beforeAll(async () => {
    const { rows: [template] } = await pool.query<{ template_id: string }>(
      `INSERT INTO template (tenant_id, code, name)
       VALUES ($1, 'TPL_BIND', 'Binding template') RETURNING template_id`,
      [seeded.tenantId],
    );
    const { rows: [version] } = await pool.query<{ tv_id: string }>(
      `INSERT INTO template_version (tenant_id, template_id, version_no, status)
       VALUES ($1, $2, 1, 'DRAFT') RETURNING tv_id`,
      [seeded.tenantId, template.template_id],
    );
    tvId = version.tv_id;
    await pool.query(
      `INSERT INTO indicator_component (tenant_id, indicator_id, component_key, name)
       VALUES
         ($1, $2, 'input-component', 'input-component'),
         ($1, $2, 'LEGACY_COEFFICIENT', 'LEGACY_COEFFICIENT'),
         ($1, $2, 'closing-balance', 'closing-balance'),
         ($1, $2, 'future-owner', 'future-owner')`,
      [seeded.tenantId, seeded.indicatorId],
    );
  });

  function bind(fields: {
    cellRef: string;
    direction: 'READ' | 'WRITE';
    inputMode?: string;
    periodOffset?: number;
    componentKey?: string | null;
    sourceType?: string | null;
    currencyCode?: string | null;
    periodGrain?: string | null;
  }) {
    return pool.query(
      `INSERT INTO cell_binding (
         tenant_id, tv_id, sheet_name, cell_ref, direction, indicator_id, dim_tuple_id,
         period_offset, input_mode, component_key, source_type, currency_code, period_grain
       ) VALUES ($1, $2, 'S1', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        seeded.tenantId, tvId, fields.cellRef, fields.direction,
        seeded.indicatorId, seeded.tupleId, fields.periodOffset ?? 0,
        fields.inputMode ?? 'INPUT_ONLY',
        fields.componentKey ?? null,
        fields.sourceType ?? null,
        fields.currencyCode ?? null,
        fields.periodGrain ?? null,
      ],
    );
  }

  it('lets one indicator occupy two cells, one per component', async () => {
    await bind({ cellRef: 'C2', direction: 'WRITE', componentKey: 'input-component', sourceType: 'INPUT' });
    await bind({
      cellRef: 'C3',
      direction: 'WRITE',
      inputMode: 'DERIVED_PLUS_ADJUSTMENT',
      componentKey: 'LEGACY_COEFFICIENT',
      sourceType: 'ADJUSTMENT',
    });

    const { rows } = await pool.query<{ cell_ref: string; source_type: string }>(
      `SELECT cell_ref, source_type FROM cell_binding
       WHERE tv_id = $1 AND indicator_id = $2 ORDER BY cell_ref`,
      [tvId, seeded.indicatorId],
    );
    expect(rows.map((row) => [row.cell_ref, row.source_type])).toEqual([
      ['C2', 'INPUT'],
      ['C3', 'ADJUSTMENT'],
    ]);
  });

  it('lets a READ bind the whole cell, all components at once', async () => {
    await expect(bind({ cellRef: 'C4', direction: 'READ' })).resolves.toBeDefined();
  });

  it('restricts period_grain to the four approved values and keeps omission nullable (D72)', async () => {
    for (const [index, periodGrain] of ['DAY', 'MONTH', 'QUARTER', 'YEAR', null].entries()) {
      await expect(bind({
        cellRef: `D${20 + index}`,
        direction: 'READ',
        periodGrain,
      })).resolves.toBeDefined();
    }

    const { rows } = await pool.query<{ cell_ref: string; period_grain: string | null }>(
      `SELECT cell_ref, period_grain FROM cell_binding
       WHERE tv_id = $1 AND cell_ref LIKE 'D2%' ORDER BY cell_ref`,
      [tvId],
    );
    expect(rows).toEqual([
      { cell_ref: 'D20', period_grain: 'DAY' },
      { cell_ref: 'D21', period_grain: 'MONTH' },
      { cell_ref: 'D22', period_grain: 'QUARTER' },
      { cell_ref: 'D23', period_grain: 'YEAR' },
      { cell_ref: 'D24', period_grain: null },
    ]);

    // Wrong implementation rejected: a TypeScript-only field or an unconstrained
    // text column would accept a fifth grain and let the resolver guess.
    await expect(bind({ cellRef: 'D25', direction: 'READ', periodGrain: 'WEEK' }))
      .rejects.toThrow(/cell_binding_period_grain_check|violates check constraint/i);
  });

  it('refuses a WRITE that does not name its component', async () => {
    // The one that matters. A write with no component_key cannot be corrected
    // later without guessing which component the correction belongs to.
    await expect(bind({ cellRef: 'C5', direction: 'WRITE' }))
      .rejects.toThrow(/cell_binding_component_pair/);
  });

  it('refuses a WRITE that claims to produce a computed figure', async () => {
    await expect(
      bind({ cellRef: 'C6', direction: 'WRITE', componentKey: 'input-component', sourceType: 'DERIVED' }),
    ).rejects.toThrow(/cell_binding_writable_source/);
    await expect(
      bind({ cellRef: 'C7', direction: 'WRITE', componentKey: 'input-component', sourceType: 'ROLLUP' }),
    ).rejects.toThrow(/cell_binding_writable_source/);
  });

  it('refuses a template reason on a binding that is not an adjustment (D52)', async () => {
    await expect(
      pool.query(
        `INSERT INTO cell_binding (
           tenant_id, tv_id, sheet_name, cell_ref, direction, indicator_id, dim_tuple_id,
           input_mode, component_key, source_type, adjustment_reason
         ) VALUES ($1, $2, 'S1', 'D1', 'WRITE', $3, $4, 'INPUT_ONLY', 'input-component', 'INPUT', 'why')`,
        [seeded.tenantId, tvId, seeded.indicatorId, seeded.tupleId],
      ),
    ).rejects.toThrow(/cell_binding_reason_only_on_adjustment/);
  });

  it('refuses a cell_ref that is not an address', async () => {
    // `B10A` shipped in the seed and nothing rejected it until the binding
    // layer could not parse it. The database rejects it now.
    await expect(
      bind({ cellRef: 'B10A', direction: 'WRITE', componentKey: 'input-component', sourceType: 'INPUT' }),
    ).rejects.toThrow(/cell_binding_cell_ref_is_a1/);
  });

  it('refuses half a component reference', async () => {
    await expect(bind({ cellRef: 'C8', direction: 'READ', componentKey: 'input-component' }))
      .rejects.toThrow(/cell_binding_component_pair/);
    await expect(bind({ cellRef: 'C9', direction: 'READ', sourceType: 'INPUT' }))
      .rejects.toThrow(/cell_binding_component_pair/);
  });

  it('refuses a fact owner at a period or entity coordinate it cannot write', async () => {
    await expect(
      pool.query(
        `INSERT INTO cell_binding (
           tenant_id, tv_id, sheet_name, cell_ref, direction, indicator_id, dim_tuple_id,
           period_offset, entity_scope, input_mode, component_key, source_type
         ) VALUES ($1, $2, 'S1', 'C10', 'READ', $3, $4, -1, 'SELF', 'DERIVED_ONLY', 'closing-balance', 'DERIVED')`,
        [seeded.tenantId, tvId, seeded.indicatorId, seeded.tupleId],
      ),
    ).rejects.toThrow(/cell_binding_fact_owner_coordinate/);
  });

  it('allows a fact owner at a future period in its own entity', async () => {
    await expect(
      bind({
        cellRef: 'C12',
        direction: 'READ',
        componentKey: 'future-owner',
        sourceType: 'DERIVED',
        inputMode: 'DERIVED_ONLY',
        periodOffset: 3,
      }),
    ).resolves.toBeDefined();
  });

  it('refuses a binding currency that belongs to another tenant', async () => {
    const { rows: [otherTenant] } = await pool.query<{ tenant_id: string }>(
      `INSERT INTO tenant (code, name) VALUES ('T_CURRENCY_OTHER', 'Other tenant') RETURNING tenant_id`,
    );
    await pool.query(
      `INSERT INTO currency (tenant_id, code, minor_unit, name) VALUES ($1, 'EUR', 2, 'Other currency')`,
      [otherTenant.tenant_id],
    );

    await expect(bind({ cellRef: 'C11', direction: 'READ', currencyCode: 'EUR' }))
      .rejects.toThrow(/cell_binding_currency_tenant_fk|foreign key/i);
  });
});

describe('M1 — an indicator may be qualitative', () => {
  const insertIndicator = (code: string, agg: string, mode: string, type: string) => pool.query(
    `INSERT INTO indicator (tenant_id, code, name, agg_method, input_mode, value_type)
     VALUES ($1, $2, $2, $3, $4, $5)`,
    [seeded.tenantId, code, agg, mode, type],
  );

  it('accepts a TEXT indicator that aggregates nothing and is typed by a person', async () => {
    await expect(insertIndicator('OBJ_EXPLANATION', 'NONE', 'INPUT_ONLY', 'TEXT')).resolves.toBeDefined();
  });

  it('refuses a qualitative indicator that claims an aggregation', async () => {
    await expect(insertIndicator('OBJ_BAD_AGG', 'SUM', 'INPUT_ONLY', 'TEXT'))
      .rejects.toThrow(/indicator_qualitative_is_not_aggregated/i);
  });

  it('refuses a qualitative indicator that is not INPUT_ONLY', async () => {
    await expect(insertIndicator('OBJ_BAD_MODE', 'NONE', 'DERIVED_PLUS_ADJUSTMENT', 'TEXT'))
      .rejects.toThrow(/indicator_qualitative_is_input_only/i);
  });

  it('leaves numeric indicators alone', async () => {
    await expect(insertIndicator('CASH_STILL_FINE', 'SUM', 'DERIVED_PLUS_ADJUSTMENT', 'MONEY'))
      .resolves.toBeDefined();
  });
});

describe('M2 — a collection may declare its records a register', () => {
  let collectionId: string;
  let otherEntityId: string;
  let nextYearId: string;
  let otherCollectionId: string;
  let otherTenant: {
    tenantId: string;
    collectionId: string;
    entityId: string;
    yearId: string;
    tupleId: string;
  };

  beforeAll(async () => {
    const { rows: [collection] } = await pool.query<{ collection_id: string }>(
      `INSERT INTO collection (tenant_id, code, name) VALUES ($1, 'objective', 'Objective register')
       RETURNING collection_id`,
      [seeded.tenantId],
    );
    collectionId = collection!.collection_id;

    const { rows: [otherEntity] } = await pool.query<{ entity_id: string }>(
      `INSERT INTO entity (tenant_id, code, name, entity_type, valid_from)
       VALUES ($1, 'U2', 'Unit Two', 'MEMBER_UNIT', DATE '2025-01-01') RETURNING entity_id`,
      [seeded.tenantId],
    );
    otherEntityId = otherEntity!.entity_id;

    const { rows: [nextYear] } = await pool.query<{ period_id: string }>(
      `INSERT INTO period (tenant_id, grain, code, start_date, end_date, fiscal_year)
       VALUES ($1, 'YEAR', '2027', DATE '2027-01-01', DATE '2027-12-31', 2027) RETURNING period_id`,
      [seeded.tenantId],
    );
    nextYearId = nextYear!.period_id;

    const { rows: [otherCollection] } = await pool.query<{ collection_id: string }>(
      `INSERT INTO collection (tenant_id, code, name) VALUES ($1, 'objective_other', 'Second register')
       RETURNING collection_id`,
      [seeded.tenantId],
    );
    otherCollectionId = otherCollection!.collection_id;

    // A full second-tenant graph. Every record FK is composite with tenant_id,
    // so the cross-tenant leg overrides the whole coordinate, not tenant_id
    // alone — it still shows the index does not collide across tenants.
    const { rows: [t2] } = await pool.query<{ tenant_id: string }>(
      `INSERT INTO tenant (code, name) VALUES ('T_M2_OTHER', 'Second tenant') RETURNING tenant_id`,
    );
    const { rows: [t2Entity] } = await pool.query<{ entity_id: string }>(
      `INSERT INTO entity (tenant_id, code, name, entity_type, valid_from)
       VALUES ($1, 'U1', 'Second tenant unit', 'MEMBER_UNIT', DATE '2025-01-01') RETURNING entity_id`,
      [t2!.tenant_id],
    );
    const { rows: [t2Year] } = await pool.query<{ period_id: string }>(
      `INSERT INTO period (tenant_id, grain, code, start_date, end_date, fiscal_year)
       VALUES ($1, 'YEAR', '2026', DATE '2026-01-01', DATE '2026-12-31', 2026) RETURNING period_id`,
      [t2!.tenant_id],
    );
    const { rows: [t2Tuple] } = await pool.query<{ tuple_id: string }>(
      `INSERT INTO dim_tuple (tenant_id, signature, arity) VALUES ($1, '', 0) RETURNING tuple_id`,
      [t2!.tenant_id],
    );
    const { rows: [t2Collection] } = await pool.query<{ collection_id: string }>(
      `INSERT INTO collection (tenant_id, code, name) VALUES ($1, 'objective', 'Second tenant register')
       RETURNING collection_id`,
      [t2!.tenant_id],
    );
    otherTenant = {
      tenantId: t2!.tenant_id,
      collectionId: t2Collection!.collection_id,
      entityId: t2Entity!.entity_id,
      yearId: t2Year!.period_id,
      tupleId: t2Tuple!.tuple_id,
    };
  });

  interface RecordCoordinate {
    tenantId: string;
    collectionId: string;
    entityId: string;
    periodId: string;
    tupleId: string;
    businessKey: string | null;
  }

  const baseCoordinate = (): RecordCoordinate => ({
    tenantId: seeded.tenantId,
    collectionId,
    entityId: seeded.entityId,
    periodId: seeded.yearId,
    tupleId: seeded.tupleId,
    businessKey: null,
  });

  const insertRecordAt = (
    overrides: Partial<RecordCoordinate>,
    executor: Pick<Pool, 'query'> = pool,
  ) => {
    const coordinate = { ...baseCoordinate(), ...overrides };
    return executor.query(
      `INSERT INTO record (tenant_id, collection_id, entity_id, period_id, dim_tuple_id,
                           created_by, business_key)
       VALUES ($1, $2, $3, $4, $5, 'm2-fixture', $6)`,
      [
        coordinate.tenantId,
        coordinate.collectionId,
        coordinate.entityId,
        coordinate.periodId,
        coordinate.tupleId,
        coordinate.businessKey,
      ],
    );
  };

  const insertRecord = (businessKey: string | null) => insertRecordAt({ businessKey });

  it('refuses a second record at the same key', async () => {
    await expect(insertRecord('TC-GS-01:DOANH_THU')).resolves.toBeDefined();
    await expect(insertRecord('TC-GS-01:DOANH_THU')).rejects.toThrow(/record_business_key_uq/i);
  });

  // The control. AGG sums many records at one coordinate — that is what the
  // record store is for — so a global unique index on the coordinate would be a
  // regression wearing a green tick. This case is what tells the two apart.
  it('still allows many records at one coordinate when no key is declared', async () => {
    await expect(insertRecord(null)).resolves.toBeDefined();
    await expect(insertRecord(null)).resolves.toBeDefined();
  });

  it('allows the same key under a different measure', async () => {
    await expect(insertRecord('TC-GS-01:LOI_NHUAN')).resolves.toBeDefined();
  });

  // The scope cases. Without these, a partial UNIQUE (business_key) on its own —
  // or one that omits entity, or period, or collection — passes everything
  // above. The design requires the same objective key to be reusable by 27
  // reporting units and registered again every year, so each of these four must
  // succeed with the byte-identical key.
  it('allows the same key for another entity, period, collection and tenant', async () => {
    const KEY = 'TC-GS-01:DOANH_THU';
    await expect(insertRecordAt({ entityId: otherEntityId, businessKey: KEY })).resolves.toBeDefined();
    await expect(insertRecordAt({ periodId: nextYearId, businessKey: KEY })).resolves.toBeDefined();
    await expect(insertRecordAt({ collectionId: otherCollectionId, businessKey: KEY })).resolves.toBeDefined();
    await expect(insertRecordAt({
      tenantId: otherTenant.tenantId,
      collectionId: otherTenant.collectionId,
      entityId: otherTenant.entityId,
      periodId: otherTenant.yearId,
      tupleId: otherTenant.tupleId,
      businessKey: KEY,
    })).resolves.toBeDefined();
  });

  // The index binds every role, but the house rule is that a control is
  // asserted as tide_app, the credential the deployed Secret carries.
  it('refuses the duplicate as the application role', async () => {
    const asApplicationRole = (connectionString: string): string => {
      const url = new URL(connectionString);
      url.searchParams.set('options', '-c role=tide_app');
      return url.toString();
    };
    const appPool = new Pool({ connectionString: asApplicationRole(testConnectionString()) });
    try {
      await expect(insertRecordAt({ businessKey: 'TC-GS-09:APP_ROLE' }, appPool)).resolves.toBeDefined();
      await expect(insertRecordAt({ businessKey: 'TC-GS-09:APP_ROLE' }, appPool))
        .rejects.toThrow(/record_business_key_uq/i);
    } finally {
      await appPool.end();
    }
  });
});

describe('M1b — a MEMBER indicator names its vocabulary', () => {
  let dimensionId: string;

  beforeAll(async () => {
    const { rows: [dimension] } = await pool.query<{ dimension_id: string }>(
      `INSERT INTO dimension (tenant_id, code, name)
       VALUES ($1, 'objective_status', 'Objective status') RETURNING dimension_id`,
      [seeded.tenantId],
    );
    dimensionId = dimension!.dimension_id;
  });

  const insert = (code: string, agg: string, mode: string, type: string, dim: string | null) =>
    pool.query(
      `INSERT INTO indicator (tenant_id, code, name, agg_method, input_mode, value_type, dimension_id)
       VALUES ($1, $2, $2, $3, $4, $5, $6)`,
      [seeded.tenantId, code, agg, mode, type, dim],
    );

  it('accepts a MEMBER indicator that names its dimension', async () => {
    await expect(insert('OBJ_STATUS', 'NONE', 'INPUT_ONLY', 'MEMBER', dimensionId)).resolves.toBeDefined();
  });

  it('refuses a MEMBER indicator with no dimension', async () => {
    await expect(insert('OBJ_STATUS_NODIM', 'NONE', 'INPUT_ONLY', 'MEMBER', null))
      .rejects.toThrow(/indicator_member_needs_dimension/i);
  });

  it('refuses a numeric indicator that claims a dimension', async () => {
    await expect(insert('CASH_WITH_DIM', 'SUM', 'INPUT_ONLY', 'MONEY', dimensionId))
      .rejects.toThrow(/indicator_member_needs_dimension/i);
  });

  it('refuses a MEMBER indicator that claims an aggregation', async () => {
    await expect(insert('OBJ_STATUS_AGG', 'SUM', 'INPUT_ONLY', 'MEMBER', dimensionId))
      .rejects.toThrow(/indicator_qualitative_is_not_aggregated/i);
  });

  it('refuses a MEMBER indicator that is not INPUT_ONLY', async () => {
    await expect(insert('OBJ_STATUS_MODE', 'NONE', 'DERIVED_PLUS_ADJUSTMENT', 'MEMBER', dimensionId))
      .rejects.toThrow(/indicator_qualitative_is_input_only/i);
  });

  // The control that keeps the CHECK rewrite honest: every numeric indicator in
  // the product is DERIVED_PLUS_ADJUSTMENT or SUM, and none of them may break.
  it('leaves numeric indicators alone', async () => {
    await expect(insert('CASH_STILL_FINE_M1B', 'SUM', 'DERIVED_PLUS_ADJUSTMENT', 'MONEY', null))
      .resolves.toBeDefined();
  });
});

describe('M5b — objective result issuance scope', () => {
  it('stores one tenant-safe immutable scope row with runtime insert/read grants', async () => {
    const { rows } = await pool.query<{
      column_name: string;
      is_nullable: string;
      data_type: string;
    }>(
      `SELECT column_name, is_nullable, data_type
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'template_version_issuance_scope'
        ORDER BY ordinal_position`,
    );
    expect(rows).toEqual([
      { column_name: 'tv_id', is_nullable: 'NO', data_type: 'uuid' },
      { column_name: 'tenant_id', is_nullable: 'NO', data_type: 'uuid' },
      { column_name: 'entity_id', is_nullable: 'NO', data_type: 'uuid' },
      { column_name: 'period_id', is_nullable: 'NO', data_type: 'uuid' },
    ]);

    const { rows: [privileges] } = await pool.query<{
      select_allowed: boolean;
      insert_allowed: boolean;
      update_allowed: boolean;
      delete_allowed: boolean;
      truncate_allowed: boolean;
    }>(
      `SELECT
         has_table_privilege('tide_app', 'template_version_issuance_scope', 'SELECT') AS select_allowed,
         has_table_privilege('tide_app', 'template_version_issuance_scope', 'INSERT') AS insert_allowed,
         has_table_privilege('tide_app', 'template_version_issuance_scope', 'UPDATE') AS update_allowed,
         has_table_privilege('tide_app', 'template_version_issuance_scope', 'DELETE') AS delete_allowed,
         has_table_privilege('tide_app', 'template_version_issuance_scope', 'TRUNCATE') AS truncate_allowed`,
    );
    expect(privileges).toEqual({
      select_allowed: true,
      insert_allowed: true,
      update_allowed: false,
      delete_allowed: false,
      truncate_allowed: false,
    });

    const client = await pool.connect();
    try {
      await client.query('SET ROLE tide_app');
      await expect(client.query('SELECT 1 FROM template_version_issuance_scope')).resolves.toBeDefined();
      await expect(client.query(
        'UPDATE template_version_issuance_scope SET entity_id = entity_id',
      )).rejects.toThrow(/permission denied/i);
      await expect(client.query('DELETE FROM template_version_issuance_scope'))
        .rejects.toThrow(/permission denied/i);
      await expect(client.query('TRUNCATE template_version_issuance_scope'))
        .rejects.toThrow(/permission denied/i);
    } finally {
      await client.query('RESET ROLE');
      client.release();
    }
  });

  it('allows scope attachment only while the template version is a draft', async () => {
    const { rows: [template] } = await pool.query<{ template_id: string }>(
      `INSERT INTO template (tenant_id, code, name)
       VALUES ($1, 'M5B_SCOPE_IMMUTABLE', 'M5b scope immutability')
       RETURNING template_id`,
      [seeded.tenantId],
    );
    const { rows: [draft] } = await pool.query<{ tv_id: string }>(
      `INSERT INTO template_version (template_id, tenant_id, version_no, status)
       VALUES ($1, $2, 1, 'DRAFT')
       RETURNING tv_id`,
      [template.template_id, seeded.tenantId],
    );
    const { rows: [published] } = await pool.query<{ tv_id: string }>(
      `INSERT INTO template_version (
         template_id, tenant_id, version_no, status,
         workbook_file_id, published_at, published_by
       ) VALUES ($1, $2, 2, 'PUBLISHED', 'm5b-scope-immutable', now(), 'tester')
       RETURNING tv_id`,
      [template.template_id, seeded.tenantId],
    );

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE tide_app');
      await expect(client.query(
        `INSERT INTO template_version_issuance_scope (
           tv_id, tenant_id, entity_id, period_id
         ) VALUES ($1, $2, $3, $4)`,
        [draft.tv_id, seeded.tenantId, seeded.entityId, seeded.yearId],
      )).resolves.toMatchObject({ rowCount: 1 });
      await expect(client.query(
        `INSERT INTO template_version_issuance_scope (
           tv_id, tenant_id, entity_id, period_id
         ) VALUES ($1, $2, $3, $4)`,
        [published.tv_id, seeded.tenantId, seeded.entityId, seeded.yearId],
      )).rejects.toThrow(/PUBLISHED|published/);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});

describe('rollback', () => {
  it('rolls every migration back and applies them again', async () => {
    // A `-- down` that has never run is not a rollback. Every migration in
    // this package is required to carry one, so the requirement is tested.
    //
    // The database is reset first because this asserts SQL symmetry, not that
    // any rollback succeeds over arbitrary data. Some cannot: 0009's `down`
    // restores the pre-versioning unique key and will refuse if a slot already
    // holds two versions. That refusal is the correct behaviour.
    const migrations = await loadMigrations(migrationDirectory);
    await pool.end();
    await resetTestDatabase();
    await runMigrations({ connectionString: testConnectionString(), migrationDirectory });

    const rolledBack = await rollbackMigrations({
      connectionString: testConnectionString(),
      migrationDirectory,
      steps: migrations.length,
    });
    expect(rolledBack).toEqual([...migrations].reverse().map((migration) => migration.version));

    const reapplied = await runMigrations({
      connectionString: testConnectionString(),
      migrationDirectory,
    });
    expect(reapplied).toEqual(migrations.map((migration) => migration.version));

    pool = testPool();
    const { rows } = await pool.query<{ count: string }>(
      `SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'`,
    );
    expect(Number(rows[0].count)).toBeGreaterThan(30);
  }, 60_000);
});
