import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { createDatabase, SEED_IDS, type TideDatabase } from '@tide/db';
import { sql, type KyselyPlugin, type Transaction } from 'kysely';

import { InMemoryWorkbookFileStore } from '../../src/binding/file-store';
import { loadDemoOpeningBalances } from '../../src/demo/opening-balances';
import { PostgresBindingRepository } from '../../src/data/binding.repository';
import { PostgresOpeningBalanceRepository } from '../../src/data/opening-balance.repository';
import { publishDemoWorkbook } from '../../src/demo/publish';
import { createTestDatabase } from '../support/test-database';

type Mode = 'main' | 'read-committed' | 'repeatable-read';

const mode = process.env.F33_SNAPSHOT_MODE as Mode | undefined;
const outputPath = process.env.F33_SNAPSHOT_OUTPUT;
const expectedBaseline = process.env.F33_BASELINE_VALUE;
if (!mode || !['main', 'read-committed', 'repeatable-read'].includes(mode)) {
  throw new Error(`F33_SNAPSHOT_MODE is invalid: ${process.env.F33_SNAPSHOT_MODE ?? '<missing>'}`);
}
if (!outputPath) throw new Error('F33_SNAPSHOT_OUTPUT is required.');
if (mode !== 'main' && !expectedBaseline) throw new Error('F33_BASELINE_VALUE is required for candidate legs.');

const BINDING_ID = SEED_IDS.bindings[7];
const ENTITY_ID = SEED_IDS.unitC;
const PERIOD_ID = SEED_IDS.months[2];
const SCENARIO_ID = SEED_IDS.scenarioPlan;
const INDICATOR_ID = SEED_IDS.indicators.cashOpening;
const WITNESS_DELTA = 1_000_003;

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function resultValue(result: Awaited<ReturnType<PostgresBindingRepository['resolveBindings']>>): string {
  const row = result.facts.find((fact) => fact.bindingId === BINDING_ID);
  if (!row) throw new Error(`Snapshot fixture binding ${BINDING_ID} returned no fact.`);
  return row.valueNum;
}

function connectionTarget(connectionString: string): string {
  const url = new URL(connectionString);
  return `${url.protocol}//${url.hostname}:${url.port}/${url.pathname.slice(1)}`;
}

async function setup(): Promise<{
  readonly testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  readonly input: Parameters<PostgresBindingRepository['resolveBindings']>[0];
  readonly baselineValue: string;
  readonly validFrom: Date;
  readonly watermark: Date;
}> {
  const testDatabase = await createTestDatabase();
  const fileStore = new InMemoryWorkbookFileStore();
  await publishDemoWorkbook(testDatabase.database, fileStore);
  await loadDemoOpeningBalances(testDatabase.database, { demonstrationPeriodCode: '2026-12' });
  const bindingRepository = PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant);
  const bindings = await bindingRepository.getBindings(SEED_IDS.templateVersion, SEED_IDS.tenant);
  const binding = bindings.find((candidate) => candidate.bindingId === BINDING_ID);
  if (!binding) throw new Error(`Published binding ${BINDING_ID} was not found.`);
  if (binding.indicatorId !== INDICATOR_ID || binding.entityScope !== 'SELF'
    || binding.periodOffset !== 0 || binding.componentKey !== 'opening-balance') {
    throw new Error(`Published opening-balance binding changed: ${JSON.stringify(binding)}`);
  }

  const current = await testDatabase.database
    .selectFrom('fact_value')
    .select(({ fn }) => fn.max('valid_from').as('max_valid_from'))
    .where('tenant_id', '=', SEED_IDS.tenant)
    .where('entity_id', '=', ENTITY_ID)
    .where('period_id', '=', PERIOD_ID)
    .where('indicator_id', '=', INDICATOR_ID)
    .where('scenario_id', '=', SCENARIO_ID)
    .where('dim_tuple_id', '=', SEED_IDS.emptyTuple)
    .where('source_type', '=', 'INPUT')
    .where('component_key', '=', 'opening-balance')
    .executeTakeFirstOrThrow();
  if (!current.max_valid_from) throw new Error('Snapshot fixture coordinate has no opening-balance fact.');
  const validFrom = new Date(new Date(current.max_valid_from).getTime() + 1_000);
  const watermark = new Date(validFrom.getTime() + 1_000);
  const input = {
    tenantId: SEED_IDS.tenant,
    entityId: ENTITY_ID,
    periodId: PERIOD_ID,
    bindings: [binding],
    scenarioId: SCENARIO_ID,
    watermark,
  } as const;

  const baselineResult = mode === 'main'
    ? await bindingRepository.resolveBindings(input)
    : await (bindingRepository as unknown as {
      resolveBindingsSingleStatement: PostgresBindingRepository['resolveBindings'];
    }).resolveBindingsSingleStatement(input);
  const baselineValue = resultValue(baselineResult);
  return { testDatabase, input, baselineValue, validFrom, watermark };
}

async function insertDistinguishableFact(
  connectionString: string,
  value: string,
  validFrom: Date,
): Promise<void> {
  const writer = createDatabase({ connectionString });
  try {
    const repository = new PostgresOpeningBalanceRepository(writer);
    await repository.insertLoad({
      tenantId: SEED_IDS.tenant,
      actor: 'f33-snapshot-writer',
      approvedBy: 'f33-snapshot-approver',
      entries: [{
        entityId: ENTITY_ID,
        periodId: PERIOD_ID,
        indicatorId: INDICATOR_ID,
        scenarioId: SCENARIO_ID,
        dimTupleId: SEED_IDS.emptyTuple,
        fiscalYear: 2026,
        value,
        currencyCode: 'VND',
        validFrom: validFrom.toISOString(),
        reason: 'F33 distinguishable snapshot fixture.',
      }],
    });
  } finally {
    await writer.destroy();
  }
}

async function readCurrentValue(database: TideDatabase): Promise<string> {
  const row = await database
    .selectFrom('fact_value')
    .select('value_num')
    .where('tenant_id', '=', SEED_IDS.tenant)
    .where('entity_id', '=', ENTITY_ID)
    .where('period_id', '=', PERIOD_ID)
    .where('indicator_id', '=', INDICATOR_ID)
    .where('scenario_id', '=', SCENARIO_ID)
    .where('dim_tuple_id', '=', SEED_IDS.emptyTuple)
    .where('source_type', '=', 'INPUT')
    .where('component_key', '=', 'opening-balance')
    .orderBy('valid_from', 'desc')
    .orderBy('fact_id', 'desc')
    .executeTakeFirstOrThrow();
  return row.value_num;
}

async function runMain(): Promise<Record<string, unknown>> {
  const prepared = await setup();
  try {
    const compiled: string[] = [];
    const capture: KyselyPlugin = {
      transformQuery({ node, queryId }) {
        compiled.push(prepared.testDatabase.database.getExecutor().compileQuery(node, queryId).sql);
        return node;
      },
      async transformResult({ result }) {
        return result;
      },
    };
    const traced = prepared.testDatabase.database.withPlugin(capture) as TideDatabase;
    const repository = PostgresBindingRepository.fromDatabase(traced, SEED_IDS.tenant);
    const value = resultValue(await repository.resolveBindings(prepared.input));
    if (value !== prepared.baselineValue) {
      throw new Error(`Main baseline mismatch: ${value} versus ${prepared.baselineValue}`);
    }
    if (compiled.length !== 1) throw new Error(`Main resolver statement count was ${compiled.length}, expected 1.`);
    return {
      mode,
      connection: connectionTarget(prepared.testDatabase.connectionString),
      baselineValue: value,
      observedValue: value,
      validFrom: prepared.validFrom.toISOString(),
      watermark: prepared.watermark.toISOString(),
      resolverStatementCount: compiled.length,
      compiledSql: compiled,
    };
  } finally {
    await prepared.testDatabase.cleanup();
  }
}

async function runCandidate(): Promise<Record<string, unknown>> {
  const prepared = await setup();
  const baselineValue = prepared.baselineValue;
  if (baselineValue !== expectedBaseline) {
    throw new Error(`Candidate baseline mismatch: ${baselineValue} versus ${expectedBaseline}`);
  }
  const insertedValue = (Number(baselineValue) + WITNESS_DELTA).toFixed(9);
  const beforeInsert = await readCurrentValue(prepared.testDatabase.database);
  if (beforeInsert !== baselineValue) {
    throw new Error(`Initial coordinate witness mismatch: ${beforeInsert} versus ${baselineValue}`);
  }

  const events: string[] = [];
  const compiledSql: string[] = [];
  let writerClosed = false;
  const writer = createDatabase({ connectionString: prepared.testDatabase.connectionString });
  const barrier: KyselyPlugin = {
    transformQuery({ node, queryId }) {
      const compiled = prepared.testDatabase.database.getExecutor().compileQuery(node, queryId).sql;
      compiledSql.push(compiled);
      events.push(`statement-${compiledSql.length}-compiled`);
      if (compiledSql.length === 1 && /\bfact_value(?:_[a-z0-9_]+)?\b|\bfact_current\b|\bfact_cell\b/i.test(compiled)) {
        throw new Error('Coordinate statement referenced a fact-bearing relation.');
      }
      if (compiledSql.length === 2 && !/\bfact_value(?:_[a-z0-9_]+)?\b/i.test(compiled)) {
        throw new Error('Fact statement did not reference fact_value.');
      }
      return node;
    },
    async transformResult({ result }) {
      if (compiledSql.length === 1 && !events.includes('insert-committed')) {
        events.push('coordinate-result-committed');
        const repository = new PostgresOpeningBalanceRepository(writer);
        await repository.insertLoad({
          tenantId: SEED_IDS.tenant,
          actor: 'f33-snapshot-writer',
          approvedBy: 'f33-snapshot-approver',
          entries: [{
            entityId: ENTITY_ID,
            periodId: PERIOD_ID,
            indicatorId: INDICATOR_ID,
            scenarioId: SCENARIO_ID,
            dimTupleId: SEED_IDS.emptyTuple,
            fiscalYear: 2026,
            value: insertedValue,
            currencyCode: 'VND',
            validFrom: prepared.validFrom.toISOString(),
            reason: 'F33 distinguishable snapshot fixture.',
          }],
        });
        events.push('insert-committed');
      }
      return result;
    },
  };

  let observedValue: string;
  let postTransactionValue: string | null = null;
  let controlValue: string | null = null;
  try {
    const transactionBuilder = mode === 'repeatable-read'
      ? prepared.testDatabase.database.transaction().setIsolationLevel('repeatable read')
      : prepared.testDatabase.database.transaction();
    await transactionBuilder.execute(async (transaction) => {
      const traced = transaction.withPlugin(barrier) as Transaction<import('@tide/db').Database>;
      const repository = PostgresBindingRepository.fromTransaction(traced, SEED_IDS.tenant);
      observedValue = resultValue(await repository.resolveBindings(prepared.input));
    });
    observedValue = observedValue!;
    controlValue = await readCurrentValue(prepared.testDatabase.database);
    if (mode === 'repeatable-read') {
      const repository = PostgresBindingRepository.fromDatabase(prepared.testDatabase.database, SEED_IDS.tenant);
      postTransactionValue = resultValue(await repository.resolveBindings(prepared.input));
    }
  } finally {
    await writer.destroy();
    writerClosed = true;
  }
  if (!writerClosed) throw new Error('Snapshot writer was not closed.');
  if (compiledSql.length !== 2) throw new Error(`Candidate resolver statement count was ${compiledSql.length}, expected 2.`);
  if (!events.includes('coordinate-result-committed') || !events.includes('insert-committed')) {
    throw new Error(`Barrier order was incomplete: ${JSON.stringify(events)}`);
  }
  if (controlValue !== insertedValue) throw new Error(`Post-insert control did not see ${insertedValue}: ${controlValue}`);
  if (mode === 'read-committed' && observedValue !== insertedValue) {
    throw new Error(`READ COMMITTED did not expose inserted witness: ${observedValue}`);
  }
  if (mode === 'repeatable-read' && observedValue !== baselineValue) {
    throw new Error(`REPEATABLE READ changed snapshot: ${observedValue}`);
  }
  if (mode === 'repeatable-read' && postTransactionValue !== insertedValue) {
    throw new Error(`Post-transaction resolver did not see inserted witness: ${postTransactionValue}`);
  }
  return {
    mode,
    connection: connectionTarget(prepared.testDatabase.connectionString),
    baselineValue,
    insertedValue,
    observedValue,
    controlValue,
    postTransactionValue,
    validFrom: prepared.validFrom.toISOString(),
    watermark: prepared.watermark.toISOString(),
    resolverStatementCount: compiledSql.length,
    compiledSql,
    events,
    fixture: {
      bindingId: BINDING_ID,
      entityId: ENTITY_ID,
      periodId: PERIOD_ID,
      indicatorId: INDICATOR_ID,
      scenarioId: SCENARIO_ID,
      delta: WITNESS_DELTA,
    },
  };
}

async function main(): Promise<void> {
  const result = mode === 'main' ? await runMain() : await runCandidate();
  mkdirSync(path.dirname(outputPath!), { recursive: true });
  writeFileSync(outputPath!, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify({
    kind: 'f33-snapshot',
    mode,
    baselineValue: result.baselineValue,
    insertedValue: result.insertedValue ?? null,
    observedValue: result.observedValue,
    controlValue: result.controlValue ?? null,
    postTransactionValue: result.postTransactionValue ?? null,
    resolverStatementCount: result.resolverStatementCount,
    compiledSqlSha256: (result.compiledSql as string[]).map(sha256),
    events: result.events ?? [],
    outputPath,
  }));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
