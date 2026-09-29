import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { CompiledQuery, sql } from 'kysely';
import { SEED_IDS, type TideDatabase } from '@tide/db';
import { cellKey, createCalcEngine, type CellValue } from '@tide/calc-engine';

import { BindingService } from '../../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../../src/binding/file-store';
import type {
  BindingDeclaration,
  BindingRepository,
  BindingRecord,
  BindingResolution,
  PublishWorkbookDocument,
} from '../../src/binding/types';
import { PostgresBindingRepository } from '../../src/data/binding.repository';
import { PostgresIssuanceRepository } from '../../src/data/issuance.repository';
import { PostgresSubmissionRepositoryFactory } from '../../src/data/submission.repository';
import { publishDemoWorkbook } from '../../src/demo/publish';
import { RequestContextProvider } from '../../src/http/request-context';
import { SubmissionApplicationService, type SubmissionDetailResult } from '../../src/submission/application.service';
import type { SubmissionRepositoryFactory, TenantSubmissionRepository } from '../../src/submission/types';
import {
  canonicalJson,
  captureCompiledResolution,
  resolverBindingPayload,
  sha256,
  type ResolveBindingsInput,
} from './resolve-bindings.measurement-support';
import { createTestDatabase, type TestDatabase } from '../support/test-database';
import { addMeasurementEntities } from './resolve-bindings.f33-fixtures';

const RESULTS_DIRECTORY = path.resolve(__dirname, '../../../../founder docs/F42-results');
const MARCH_PERIOD_ID = SEED_IDS.months[2]!;
const WATERMARK = '2026-12-31T23:59:59.000Z';
const FIXED_NOW_MS = Date.parse(WATERMARK);
const EXPECTED_MAIN_SQL_SHA256 = '659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c';
const EXPECTED_B2_SQL_SHA256 = 'e8a90c51771974cd7d46e5377e1de4cdf08888c8a79e14e4bf1cf79c44eca501';
const EXPECTED_ENTITY_COUNT = 18;
const EXPECTED_DIRECT_EDGE_COUNT = 17;
const F42_RECIPE = 'replace the coarse fact join with a LATERAL subquery using DISTINCT ON (source_type, component_key, currency_code) per request/ancestor/entity coordinate, ordered by valid_from DESC, fact_id DESC; retain coarse_values ordinal=1 and newest-row is_void filter';
const F42_SHEET = 'F42_INPUTS';

const F42_INDICATORS = {
  pin: '00000000-0000-4000-8000-000000f42001',
  snapshot: '00000000-0000-4000-8000-000000f42002',
  watermark: '00000000-0000-4000-8000-000000f42003',
  voidNewest: '00000000-0000-4000-8000-000000f42004',
  voidTie: '00000000-0000-4000-8000-000000f42005',
} as const;

const F42_FACT_IDS = {
  pinBase: '00000000-0000-4000-8000-000000f42201',
  pinCorrection: '00000000-0000-4000-8000-000000f42202',
  snapshotOnly: '00000000-0000-4000-8000-000000f42203',
  voidNewestBase: '00000000-0000-4000-8000-000000f42204',
  voidNewestCorrection: '00000000-0000-4000-8000-000000f42205',
  voidTieBase: '00000000-0000-4000-8000-000000f42206',
  voidTieCorrection: '00000000-0000-4000-8000-000000f42207',
  watermarkBase: '00000000-0000-4000-8000-000000f42208',
  watermarkCorrection: '00000000-0000-4000-8000-000000f42209',
  unitVoidNewestBase: '00000000-0000-4000-8000-000000f42210',
  unitVoidNewestCorrection: '00000000-0000-4000-8000-000000f42211',
  unitVoidTieBase: '00000000-0000-4000-8000-000000f42212',
  unitVoidTieCorrection: '00000000-0000-4000-8000-000000f42213',
} as const;

type ResolverVariant = 'main' | 'B2';
type FixtureName = 'C' | 'U';
type BindingName = 'pin' | 'snapshot' | 'watermark' | 'voidNewest' | 'voidTie';

type RawResolutionRow = {
  readonly binding_id: string;
  readonly currency_code: string;
  readonly value_num: string | null;
  readonly reason: string | null;
  readonly error_code: string | null;
  readonly error_detail: string | null;
  readonly period_id: string | null;
  readonly fiscal_year: number | null;
  readonly result_kind: 'FACT' | 'PERIOD';
};

type ResolverInputWitness = {
  readonly tenantId: string;
  readonly entityId: string;
  readonly periodId: string;
  readonly scenarioId: string;
  readonly watermark: string;
  readonly bindingSet: readonly Record<string, unknown>[];
  readonly consolidatedSubmissionId: string | null;
};

type PreparedStatement = {
  readonly sql: string;
  readonly parameters: readonly unknown[];
  readonly sha256: string;
};

type PreparedResolver = {
  readonly input: ResolveBindingsInput;
  readonly inputWitness: ResolverInputWitness;
  readonly inputWitnessSha256: string;
  readonly main: PreparedStatement;
  readonly B2: PreparedStatement;
};

type ResolverTraceEvent = {
  readonly variant: ResolverVariant;
  readonly sqlSha256: string;
  readonly applicationInputWitness: ResolverInputWitness;
  readonly applicationInputWitnessSha256: string;
  readonly executedInputWitness: ResolverInputWitness;
  readonly executedInputWitnessSha256: string;
  readonly rawRowCount: number;
  readonly resolution: BindingResolution;
  readonly resolutionCanonicalJson: string;
  readonly resolutionSha256: string;
};

type DetailOutputWitness = {
  readonly cells: readonly { readonly key: string; readonly value: CellValue }[];
  readonly errorCodes: readonly { readonly code: string; readonly sheetName: string | null; readonly cellRef: string | null }[];
  readonly cellCount: number;
  readonly errorCount: number;
  readonly sha256: string;
};

type DetailRun = {
  readonly variant: ResolverVariant;
  readonly resolverSqlSha256: string;
  readonly applicationInputWitness: ResolverInputWitness;
  readonly applicationInputWitnessSha256: string;
  readonly executedInputWitness: ResolverInputWitness;
  readonly executedInputWitnessSha256: string;
  readonly resolverRowCount: number;
  readonly resolution: BindingResolution;
  readonly resolutionCanonicalJson: string;
  readonly resolutionSha256: string;
  readonly detailResult: SubmissionDetailResult;
  readonly detailWitness: DetailOutputWitness;
};

type PairArtifact = {
  readonly diagnostic: 'F42';
  readonly variant: 'B2';
  readonly fixture: FixtureName;
  readonly submissionId: string;
  readonly templateVersionId: string;
  readonly entityId: string;
  readonly periodId: string;
  readonly scenarioId: string;
  readonly inputWitness: ResolverInputWitness;
  readonly inputWitnessSha256: string;
  readonly branchExercised: boolean;
  readonly branchWitness: Record<string, unknown>;
  readonly mainSqlSha256: string;
  readonly B2SqlSha256: string;
  readonly mainResolutionSha256: string;
  readonly B2ResolutionSha256: string;
  readonly mainResolution: { readonly facts: readonly unknown[]; readonly periods: readonly unknown[] };
  readonly B2Resolution: { readonly facts: readonly unknown[]; readonly periods: readonly unknown[] };
  readonly mainDetailWitnessSha256: string;
  readonly B2DetailWitnessSha256: string;
  readonly equality: 'PASS' | 'FAIL';
};

type PairFailure = {
  readonly diagnostic: 'F42';
  readonly variant: 'B2';
  readonly fixture: FixtureName;
  readonly equality: 'FAIL' | 'NA';
  readonly error: string;
};

type F42IssuedSubmission = {
  readonly submissionId: string;
  readonly entityId: string;
  readonly periodId: string;
  readonly kind: 'UNIT' | 'CONSOLIDATED';
  readonly templateVersionId: string;
};

type ChildSnapshot = {
  readonly entityId: string;
  readonly submissionId: string;
  readonly snapshotId: string;
  readonly factWatermark: Date;
};

type F42Fixture = {
  readonly name: FixtureName;
  readonly testDatabase: TestDatabase;
  readonly database: TideDatabase;
  readonly fileStore: InMemoryWorkbookFileStore;
  readonly repositoryFactory: PostgresSubmissionRepositoryFactory;
  readonly templateVersionId: string;
  readonly periodId: string;
  readonly bindings: readonly BindingRecord[];
  readonly bindingIds: Readonly<Partial<Record<BindingName, string>>>;
  readonly measuredSubmission: F42IssuedSubmission;
  readonly parentSubmission: F42IssuedSubmission | null;
  readonly childSnapshots: ReadonlyMap<string, ChildSnapshot>;
  readonly input: ResolveBindingsInput;
  readonly branchWitness: Record<string, unknown>;
  readonly close: () => Promise<void>;
};

type DetailRunner = {
  readonly variant: ResolverVariant;
  readonly database: TideDatabase;
  readonly submissionId: string;
  readonly prepared: PreparedResolver;
  readonly trace: ResolverTrace;
  readonly application: SubmissionApplicationService;
};

type InputOverride = (input: ResolveBindingsInput) => ResolveBindingsInput;

class ResolverTrace {
  readonly events: ResolverTraceEvent[] = [];
}

/** Pin the DRAFT submission's otherwise-fresh watermark for paired calls. */
async function withFixedClock<T>(callback: () => Promise<T>): Promise<T> {
  const NativeDate = globalThis.Date;
  class FixedDate extends NativeDate {
    constructor(value?: string | number | Date) {
      super(value === undefined ? FIXED_NOW_MS : value as string | number);
    }

    static override now(): number {
      return FIXED_NOW_MS;
    }
  }
  globalThis.Date = FixedDate as unknown as DateConstructor;
  try {
    return await callback();
  } finally {
    globalThis.Date = NativeDate;
  }
}

function resolverInputWitness(input: ResolveBindingsInput): ResolverInputWitness {
  return {
    tenantId: input.tenantId,
    entityId: input.entityId,
    periodId: input.periodId,
    scenarioId: input.scenarioId,
    watermark: input.watermark.toISOString(),
    bindingSet: resolverBindingPayload(input.bindings),
    consolidatedSubmissionId: input.consolidatedSubmissionId ?? null,
  };
}

function resolverInputHash(input: ResolveBindingsInput): string {
  return sha256(canonicalJson(resolverInputWitness(input)));
}

function canonicalResolutionValue(result: BindingResolution): {
  readonly facts: readonly unknown[];
  readonly periods: readonly unknown[];
} {
  return {
    facts: result.facts
      .map((fact) => ({ ...fact }))
      .sort((left, right) => canonicalJson(left).localeCompare(canonicalJson(right))),
    periods: result.periods
      .map((period) => ({ ...period }))
      .sort((left, right) => canonicalJson(left).localeCompare(canonicalJson(right))),
  };
}

function canonicalResolutionJson(result: BindingResolution): string {
  return canonicalJson(canonicalResolutionValue(result));
}

function canonicalResolutionHash(result: BindingResolution): string {
  return sha256(canonicalResolutionJson(result));
}

function detailOutputWitness(result: SubmissionDetailResult): DetailOutputWitness {
  const cells = [...result.materialised.inputs.entries()]
    .map(([key, value]) => ({ key, value }))
    .sort((left, right) => left.key.localeCompare(right.key));
  const errorCodes = result.materialised.issues
    .map((issue) => ({ code: issue.code, sheetName: issue.sheetName ?? null, cellRef: issue.cellRef ?? null }))
    .sort((left, right) => canonicalJson(left).localeCompare(canonicalJson(right)));
  const body = { cells, errorCodes };
  return {
    ...body,
    cellCount: cells.length,
    errorCount: errorCodes.length,
    sha256: sha256(canonicalJson(body)),
  };
}

function resolutionFromRows(rows: readonly RawResolutionRow[]): BindingResolution {
  return {
    facts: rows
      .filter((row) => row.result_kind === 'FACT')
      .map((row) => ({
        bindingId: row.binding_id,
        currencyCode: row.currency_code,
        valueNum: row.value_num ?? '',
        reason: row.reason,
        errorCode: row.error_code === '#N/A' || row.error_code === 'AGG_METHOD_UNSUPPORTED'
          ? row.error_code
          : undefined,
        errorDetail: row.error_detail,
      })),
    periods: rows
      .filter((row) => row.result_kind === 'PERIOD')
      .map((row) => ({
        bindingId: row.binding_id,
        periodId: row.period_id,
        fiscalYear: row.fiscal_year,
      })),
  };
}

function coarseCteBounds(statement: string): { readonly start: number; readonly end: number } {
  const start = statement.indexOf('coarse_candidates AS (');
  const end = statement.indexOf('\n      ),\n      coarse_values AS (', start);
  if (start < 0 || end < 0) throw new Error('F42 could not locate coarse_candidates/coarse_values in compiled SQL.');
  return { start, end };
}

function replaceCoarseCte(statement: string, build: (joins: string) => string): string {
  const bounds = coarseCteBounds(statement);
  const cte = statement.slice(bounds.start, bounds.end);
  const fromMarker = '        FROM request_methods r\n';
  const fromIndex = cte.indexOf(fromMarker);
  if (fromIndex < 0) throw new Error('F42 could not locate the coarse fact join body.');
  const joins = cte.slice(fromIndex).trimEnd();
  const replacement = `      coarse_candidates AS (\n${build(joins)}\n`;
  return `${statement.slice(0, bounds.start)}${replacement}${statement.slice(bounds.end)}`;
}

function lateralFactJoin(joins: string): string {
  const factMarker = '        JOIN fact_value fv\n';
  const factStart = joins.indexOf(factMarker);
  if (factStart < 0) throw new Error('F42 B2 could not locate the coarse fact join.');
  const originalFactJoin = joins.slice(factStart).trimEnd();
  const onMarker = '         ON ';
  const onIndex = originalFactJoin.indexOf(onMarker);
  if (onIndex < 0) throw new Error('F42 B2 could not locate the coarse fact join predicate.');
  const conditions = originalFactJoin.slice(onIndex + onMarker.length).trim();
  const lateral = `        JOIN LATERAL (\n          SELECT DISTINCT ON (fv.source_type, fv.component_key, fv.currency_code)\n                 fv.entity_id,\n                 fv.period_id,\n                 fv.fact_id,\n                 fv.source_type,\n                 fv.component_key,\n                 fv.currency_code,\n                 fv.is_void\n          FROM fact_value fv\n          WHERE ${conditions}\n          ORDER BY fv.source_type, fv.component_key, fv.currency_code,\n                   fv.valid_from DESC, fv.fact_id DESC\n        ) fv ON TRUE`;
  return `${joins.slice(0, factStart)}${lateral}`;
}

function candidateB2(mainSql: string): string {
  const candidate = replaceCoarseCte(mainSql, (joins) => `        SELECT r.binding_id,
               fv.entity_id,
               fv.period_id,
               fv.fact_id,
               fv.source_type,
               fv.component_key,
               fv.currency_code,
               fv.is_void,
               1::bigint AS ordinal
${lateralFactJoin(joins)}`);
  if (candidate === mainSql) throw new Error('F42 B2 SQL is identical to main SQL.');
  return candidate;
}

function replaceOrThrow(value: string, search: string, replacement: string, label: string): string {
  if (!value.includes(search)) throw new Error(`F42 could not locate ${label}.`);
  return value.replace(search, replacement);
}

function candidateWrongExists(mainSql: string): string {
  return replaceOrThrow(mainSql, 'WHERE coarse.ordinal = 1 AND coarse.is_void = FALSE', 'WHERE coarse.is_void = FALSE', 'F42 exists-only coarse filter');
}

function candidateWrongTie(b2Sql: string): string {
  return replaceOrThrow(
    b2Sql,
    'ORDER BY fv.source_type, fv.component_key, fv.currency_code,\n                   fv.valid_from DESC, fv.fact_id DESC',
    'ORDER BY fv.source_type, fv.component_key, fv.currency_code,\n                   fv.valid_from DESC, fv.fact_id ASC',
    'F42 reversed B2 fact-id tie ordering',
  );
}

function candidateWithoutSnapshotArm(sqlText: string): string {
  const bounds = coarseCteBounds(sqlText);
  const coarse = sqlText.slice(bounds.start, bounds.end);
  const replaced = replaceOrThrow(
    coarse,
    'fv.valid_from <= es.fact_watermark\n           OR (es.snapshot_id IS NOT NULL AND fv.snapshot_id = es.snapshot_id)',
    'fv.valid_from <= es.fact_watermark',
    'F42 coarse snapshot arm',
  );
  return `${sqlText.slice(0, bounds.start)}${replaced}${sqlText.slice(bounds.end)}`;
}

async function prepareResolver(database: TideDatabase, input: ResolveBindingsInput): Promise<PreparedResolver> {
  const main = await captureCompiledResolution(database, input);
  const mainSha256 = sha256(main.sql);
  if (mainSha256 !== EXPECTED_MAIN_SQL_SHA256) throw new Error(`F42 main resolver SQL changed: ${mainSha256}.`);
  const B2Sql = candidateB2(main.sql);
  const B2Sha256 = sha256(B2Sql);
  if (B2Sha256 !== EXPECTED_B2_SQL_SHA256) throw new Error(`F42 B2 SQL recipe changed: ${B2Sha256}.`);
  const inputWitness = resolverInputWitness(input);
  return {
    input,
    inputWitness,
    inputWitnessSha256: sha256(canonicalJson(inputWitness)),
    main: { sql: main.sql, parameters: main.parameters, sha256: mainSha256 },
    B2: { sql: B2Sql, parameters: main.parameters, sha256: B2Sha256 },
  };
}

function decorateBindingRepository(
  delegate: BindingRepository,
  database: TideDatabase,
  prepared: PreparedResolver,
  variant: ResolverVariant,
  trace: ResolverTrace,
  expectedApplicationInputWitnessSha256: string,
  inputOverride?: InputOverride,
  sqlOverride?: string,
): BindingRepository {
  return new Proxy(delegate, {
    get(target, property) {
      if (property === 'resolveBindings') {
        return async (input: ResolveBindingsInput): Promise<BindingResolution> => {
          const applicationInputWitness = resolverInputWitness(input);
          const applicationInputWitnessSha256 = sha256(canonicalJson(applicationInputWitness));
          if (applicationInputWitnessSha256 !== expectedApplicationInputWitnessSha256) {
            throw new Error(`F42 resolver input mismatch: expectedSha256=${expectedApplicationInputWitnessSha256} actualSha256=${applicationInputWitnessSha256} input=${canonicalJson(applicationInputWitness)}`);
          }
          const executedInput = inputOverride?.(input) ?? input;
          const executedInputWitness = resolverInputWitness(executedInput);
          const executedInputWitnessSha256 = sha256(canonicalJson(executedInputWitness));
          if (executedInputWitnessSha256 !== prepared.inputWitnessSha256) {
            throw new Error(`F42 prepared resolver input mismatch: expectedSha256=${prepared.inputWitnessSha256} actualSha256=${executedInputWitnessSha256} input=${canonicalJson(executedInputWitness)}`);
          }
          const statement = sqlOverride === undefined ? prepared[variant] : { ...prepared[variant], sql: sqlOverride, sha256: sha256(sqlOverride) };
          const result = await database.executeQuery<RawResolutionRow>(CompiledQuery.raw(statement.sql, [...statement.parameters]));
          const resolution = resolutionFromRows(result.rows);
          const resolutionCanonical = canonicalResolutionJson(resolution);
          trace.events.push({
            variant,
            sqlSha256: statement.sha256,
            applicationInputWitness,
            applicationInputWitnessSha256,
            executedInputWitness,
            executedInputWitnessSha256,
            rawRowCount: result.rows.length,
            resolution,
            resolutionCanonicalJson: resolutionCanonical,
            resolutionSha256: sha256(resolutionCanonical),
          });
          return resolution;
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as BindingRepository;
}

function decoratedFactory(
  base: SubmissionRepositoryFactory,
  database: TideDatabase,
  prepared: PreparedResolver,
  variant: ResolverVariant,
  trace: ResolverTrace,
  expectedApplicationInputWitnessSha256 = prepared.inputWitnessSha256,
  inputOverride?: InputOverride,
  sqlOverride?: string,
): SubmissionRepositoryFactory {
  return {
    forTenant(tenantId: string): TenantSubmissionRepository {
      const target = base.forTenant(tenantId);
      const bindingRepository = decorateBindingRepository(
        target.bindingRepository,
        database,
        prepared,
        variant,
        trace,
        expectedApplicationInputWitnessSha256,
        inputOverride,
        sqlOverride,
      );
      return new Proxy(target, {
        get(repository, property) {
          if (property === 'bindingRepository') return bindingRepository;
          const value = Reflect.get(repository, property, repository);
          return typeof value === 'function' ? value.bind(repository) : value;
        },
      }) as TenantSubmissionRepository;
    },
    listTenantIds: () => base.listTenantIds(),
  };
}

function requestContext(entityId: string, roleCode: 'PARENT_APPROVER' | 'UNIT_APPROVER'): RequestContextProvider {
  return new RequestContextProvider({
    tideContext: {
      tenantId: SEED_IDS.tenant,
      actor: { userId: `f42-${roleCode.toLowerCase()}-${entityId.slice(-4)}`, entityId },
      roleCode,
    },
  });
}

function makeRunner(
  fixture: Pick<F42Fixture, 'database' | 'fileStore' | 'repositoryFactory'>,
  prepared: PreparedResolver,
  variant: ResolverVariant,
  submissionId: string,
  entityId: string,
  roleCode: 'PARENT_APPROVER' | 'UNIT_APPROVER',
  trace = new ResolverTrace(),
  expectedApplicationInputWitnessSha256 = prepared.inputWitnessSha256,
  inputOverride?: InputOverride,
  sqlOverride?: string,
): DetailRunner {
  const repositoryFactory = decoratedFactory(
    fixture.repositoryFactory,
    fixture.database,
    prepared,
    variant,
    trace,
    expectedApplicationInputWitnessSha256,
    inputOverride,
    sqlOverride,
  );
  return {
    variant,
    database: fixture.database,
    submissionId,
    prepared,
    trace,
    application: new SubmissionApplicationService(
      requestContext(entityId, roleCode),
      repositoryFactory,
      fixture.fileStore,
      createCalcEngine,
    ),
  };
}

async function runDetail(runner: DetailRunner): Promise<DetailRun> {
  const traceStart = runner.trace.events.length;
  const detailResult = await runner.application.detail(runner.submissionId);
  const traceEvent = runner.trace.events[traceStart];
  if (!traceEvent) throw new Error('F42 application.detail did not call the decorated resolver.');
  const detailWitness = detailOutputWitness(detailResult);
  return {
    variant: runner.variant,
    resolverSqlSha256: traceEvent.sqlSha256,
    applicationInputWitness: traceEvent.applicationInputWitness,
    applicationInputWitnessSha256: traceEvent.applicationInputWitnessSha256,
    executedInputWitness: traceEvent.executedInputWitness,
    executedInputWitnessSha256: traceEvent.executedInputWitnessSha256,
    resolverRowCount: traceEvent.rawRowCount,
    resolution: traceEvent.resolution,
    resolutionCanonicalJson: traceEvent.resolutionCanonicalJson,
    resolutionSha256: traceEvent.resolutionSha256,
    detailResult,
    detailWitness,
  };
}

function assertDetailRun(run: DetailRun, expectedSqlSha256: string, expectedInputSha256: string): void {
  if (run.resolverSqlSha256 !== expectedSqlSha256) throw new Error(`F42 resolver hash mismatch: expected=${expectedSqlSha256} actual=${run.resolverSqlSha256}.`);
  if (run.applicationInputWitnessSha256 !== expectedInputSha256) throw new Error(`F42 application input witness mismatch: expected=${expectedInputSha256} actual=${run.applicationInputWitnessSha256}.`);
  if (run.executedInputWitnessSha256 !== expectedInputSha256) throw new Error(`F42 executed input witness mismatch: expected=${expectedInputSha256} actual=${run.executedInputWitnessSha256}.`);
  if (run.detailWitness.cellCount <= 0 || run.detailWitness.sha256.length !== 64) {
    throw new Error(`F42 detail call did not witness materialisation work: ${canonicalJson(run.detailWitness)}`);
  }
}

async function runDetailEquality(main: DetailRunner, B2: DetailRunner): Promise<{ readonly main: DetailRun; readonly B2: DetailRun }> {
  const mainRun = await runDetail(main);
  assertDetailRun(mainRun, EXPECTED_MAIN_SQL_SHA256, main.prepared.inputWitnessSha256);
  const B2Run = await runDetail(B2);
  assertDetailRun(B2Run, EXPECTED_B2_SQL_SHA256, B2.prepared.inputWitnessSha256);
  if (mainRun.applicationInputWitnessSha256 !== B2Run.applicationInputWitnessSha256
    || mainRun.executedInputWitnessSha256 !== B2Run.executedInputWitnessSha256) {
    throw new Error(`F42 equality input mismatch: ${canonicalJson({ main: mainRun.applicationInputWitness, B2: B2Run.applicationInputWitness })}`);
  }
  return { main: mainRun, B2: B2Run };
}

async function writeJson(fileName: string, value: unknown): Promise<void> {
  await mkdir(RESULTS_DIRECTORY, { recursive: true });
  await writeFile(path.join(RESULTS_DIRECTORY, fileName), `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

const F42_BINDING_ORDER: Readonly<Record<FixtureName, readonly BindingName[]>> = {
  C: ['pin', 'snapshot', 'voidNewest', 'voidTie'],
  U: ['watermark', 'voidNewest', 'voidTie'],
};

type PublishedF42Template = {
  readonly templateVersionId: string;
  readonly bindings: readonly BindingRecord[];
  readonly bindingIds: Readonly<Partial<Record<BindingName, string>>>;
};

type F42Shape = {
  readonly entityCount: number;
  readonly directEdgeCount: number;
  readonly periodCount: number;
};

function bindingDeclaration(
  fixture: FixtureName,
  name: BindingName,
  row: number,
): BindingDeclaration {
  return {
    sheetName: F42_SHEET,
    cellRef: `A${row + 1}`,
    direction: 'READ',
    indicatorId: F42_INDICATORS[name],
    dimTupleId: SEED_IDS.emptyTuple,
    periodOffset: 0,
    entityScope: fixture === 'C' ? 'CHILDREN' : 'SELF',
    inputMode: 'INPUT_ONLY',
    sourceType: null,
    componentKey: null,
    currencyCode: 'VND',
  };
}

function f42Document(fixture: FixtureName): PublishWorkbookDocument {
  const names = F42_BINDING_ORDER[fixture];
  return {
    def: {
      sheets: [{
        name: F42_SHEET,
        cells: names.map((_, row) => ({ addr: { sheet: F42_SHEET, row, col: 0 }, value: null })),
      }],
    },
    bindings: names.map((name, row) => bindingDeclaration(fixture, name, row)),
  };
}

async function createPublishedF42Template(
  database: TideDatabase,
  fileStore: InMemoryWorkbookFileStore,
  fixture: FixtureName,
): Promise<PublishedF42Template> {
  const bindingRepository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
  const versionResult = await bindingRepository.createTemplateVersion({
    templateId: SEED_IDS.template,
    tenantId: SEED_IDS.tenant,
  });
  if (versionResult.kind !== 'CREATED') {
    throw new Error(`F42 ${fixture} template version was not created: ${canonicalJson(versionResult)}`);
  }
  const templateVersionId = versionResult.version.tvId;
  const names = F42_BINDING_ORDER[fixture];
  await database.insertInto('indicator').values(names.map((name) => ({
    indicator_id: F42_INDICATORS[name],
    tenant_id: SEED_IDS.tenant,
    code: `F42_${fixture}_${name.toUpperCase()}`,
    name: `F42 ${fixture} ${name}`,
    parent_id: null,
    agg_method: 'SUM',
    input_mode: 'INPUT_ONLY',
    value_type: 'MONEY',
    unit: 'VND',
    sign_convention: 'NATURAL',
  }))).execute();
  await sql`
    INSERT INTO workflow_route (route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final)
    VALUES (${randomUUID()}::uuid, ${SEED_IDS.tenant}::uuid, ${templateVersionId}::uuid,
            1, 'UNIT_APPROVER', 48, TRUE)
  `.execute(database);

  const document = f42Document(fixture);
  const workbookFileId = `f42-${fixture.toLowerCase()}-workbook`;
  await fileStore.writeJson(document.def, workbookFileId);
  await new BindingService(bindingRepository, fileStore).publish({
    tvId: templateVersionId,
    workbook: document,
    workbookFileId,
    authoredDocumentFileId: `f42-${fixture.toLowerCase()}-authored`,
    publishedBy: `f42-${fixture.toLowerCase()}-publisher`,
    publishedAt: new Date('2026-08-20T08:00:00.000Z'),
  });
  const bindings = await bindingRepository.getBindings(templateVersionId, SEED_IDS.tenant);
  if (bindings.length !== names.length) {
    throw new Error(`F42 ${fixture} binding count mismatch: ${bindings.length}/${names.length}.`);
  }
  const bindingIds = Object.fromEntries(names.map((name) => {
    const binding = bindings.find((candidate) => candidate.indicatorId === F42_INDICATORS[name]);
    if (!binding) throw new Error(`F42 ${fixture} binding ${name} was not persisted.`);
    return [name, binding.bindingId];
  })) as Readonly<Partial<Record<BindingName, string>>>;
  return { templateVersionId, bindings, bindingIds };
}

async function assertF42Shape(database: TideDatabase): Promise<F42Shape> {
  const entities = await database.selectFrom('entity')
    .select(['entity_id', 'entity_type'])
    .where('tenant_id', '=', SEED_IDS.tenant)
    .execute();
  const edges = await database.selectFrom('entity_edge')
    .select(['child_entity_id', 'parent_entity_id'])
    .where('tenant_id', '=', SEED_IDS.tenant)
    .where('hv_id', '=', SEED_IDS.hierarchy)
    .execute();
  const periodCount = await sql<{ readonly count: number }>`
    SELECT count(*)::int AS count FROM period WHERE tenant_id = ${SEED_IDS.tenant}::uuid
  `.execute(database);
  const observed = {
    entityCount: entities.length,
    directEdgeCount: edges.length,
    periodCount: Number(periodCount.rows[0]?.count ?? 0),
  };
  if (observed.entityCount !== EXPECTED_ENTITY_COUNT
    || observed.directEdgeCount !== EXPECTED_DIRECT_EDGE_COUNT
    || observed.periodCount !== 66
    || entities.filter((row) => row.entity_type === 'PARENT').length !== 1
    || edges.some((row) => row.parent_entity_id !== SEED_IDS.parent)) {
    throw new Error(`F42 fixture shape mismatch: ${canonicalJson(observed)}`);
  }
  return observed;
}

async function issueF42Submissions(
  database: TideDatabase,
  templateVersionId: string,
): Promise<readonly F42IssuedSubmission[]> {
  const result = await new PostgresIssuanceRepository(database).issue({
    tvId: templateVersionId,
    periodId: MARCH_PERIOD_ID,
    scenarioId: SEED_IDS.scenarioPlan,
    hvId: SEED_IDS.hierarchy,
    tenantId: SEED_IDS.tenant,
    actor: 'f42-issuer',
    now: new Date(),
  });
  const issued = result.issued.map((row) => ({
    submissionId: row.submissionId,
    entityId: row.entityId,
    periodId: MARCH_PERIOD_ID,
    kind: row.kind,
    templateVersionId,
  } satisfies F42IssuedSubmission));
  if (issued.length !== EXPECTED_ENTITY_COUNT + 1) {
    throw new Error(`F42 issuance shape mismatch: ${issued.length}/${EXPECTED_ENTITY_COUNT + 1}.`);
  }
  return issued;
}

function applicationFor(
  fixture: Pick<F42Fixture, 'repositoryFactory' | 'fileStore'>,
  entityId: string,
  roleCode: 'PARENT_APPROVER' | 'UNIT_APPROVER',
): SubmissionApplicationService {
  return new SubmissionApplicationService(
    requestContext(entityId, roleCode),
    fixture.repositoryFactory,
    fixture.fileStore,
    createCalcEngine,
  );
}

async function approveUnit(
  fixture: Pick<F42Fixture, 'repositoryFactory' | 'fileStore'>,
  submission: F42IssuedSubmission,
): Promise<ChildSnapshot> {
  const application = applicationFor(fixture, submission.entityId, 'UNIT_APPROVER');
  const comment = 'F42 unit snapshot fixture.';
  const submitted = await application.submit({
    submissionId: submission.submissionId,
    comment,
    idempotencyKey: randomUUID(),
  });
  if (submitted.submission.state !== 'SUBMITTED') {
    throw new Error(`F42 unit ${submission.entityId} did not reach SUBMITTED.`);
  }
  const underReview = await application.transition({
    submissionId: submission.submissionId,
    target: 'UNDER_REVIEW',
  });
  if (underReview.submission.state !== 'UNDER_REVIEW') {
    throw new Error(`F42 unit ${submission.entityId} did not reach UNDER_REVIEW.`);
  }
  const approved = await application.approve({
    submissionId: submission.submissionId,
    comment,
  });
  if (approved.submission.state !== 'APPROVED') {
    throw new Error(`F42 unit ${submission.entityId} did not reach APPROVED.`);
  }
  const detail = await fixture.repositoryFactory.forTenant(SEED_IDS.tenant).getSubmissionDetail(submission.submissionId);
  if (!detail?.snapshot) throw new Error(`F42 unit ${submission.entityId} has no product-created snapshot.`);
  return {
    entityId: submission.entityId,
    submissionId: submission.submissionId,
    snapshotId: detail.snapshot.snapshotId,
    factWatermark: detail.snapshot.factWatermark,
  };
}

function shiftDate(value: Date, milliseconds: number): Date {
  return new Date(value.getTime() + milliseconds);
}

function factRow(input: {
  readonly factId: string;
  readonly entityId: string;
  readonly periodId: string;
  readonly indicatorId: string;
  readonly componentKey: string;
  readonly valueNum: string;
  readonly validFrom: Date;
  readonly isVoid: boolean;
  readonly snapshotId: string | null;
}) {
  return {
    fact_id: input.factId,
    tenant_id: SEED_IDS.tenant,
    entity_id: input.entityId,
    period_id: input.periodId,
    indicator_id: input.indicatorId,
    scenario_id: SEED_IDS.scenarioPlan,
    dim_tuple_id: SEED_IDS.emptyTuple,
    fiscal_year: 2026,
    source_type: 'INPUT' as const,
    component_key: input.componentKey,
    value_num: input.valueNum,
    currency_code: 'VND',
    valid_from: input.validFrom,
    is_void: input.isVoid,
    created_by: 'f42-measurement-fixture',
    submission_id: null,
    snapshot_id: input.snapshotId,
    reason: null,
  };
}

function requireSnapshot(snapshots: ReadonlyMap<string, ChildSnapshot>, entityId: string): ChildSnapshot {
  const snapshot = snapshots.get(entityId);
  if (!snapshot) throw new Error(`F42 product-created snapshot missing for ${entityId}.`);
  return snapshot;
}

async function insertCAncestorFacts(
  database: TideDatabase,
  snapshots: ReadonlyMap<string, ChildSnapshot>,
): Promise<void> {
  const snapshotA = requireSnapshot(snapshots, SEED_IDS.unitA);
  const snapshotB = requireSnapshot(snapshots, SEED_IDS.unitB);
  const snapshotC = requireSnapshot(snapshots, SEED_IDS.unitC);
  const ancestorPeriodId = SEED_IDS.quarters[0]!;
  await database.insertInto('fact_value').values([
    factRow({
      factId: F42_FACT_IDS.pinBase,
      entityId: SEED_IDS.unitA,
      periodId: ancestorPeriodId,
      indicatorId: F42_INDICATORS.pin,
      componentKey: 'f42-pin',
      valueNum: '4201',
      validFrom: shiftDate(snapshotA.factWatermark, -60 * 60 * 1000),
      isVoid: false,
      snapshotId: null,
    }),
    factRow({
      factId: F42_FACT_IDS.pinCorrection,
      entityId: SEED_IDS.unitA,
      periodId: ancestorPeriodId,
      indicatorId: F42_INDICATORS.pin,
      componentKey: 'f42-pin',
      valueNum: '4299',
      validFrom: shiftDate(snapshotA.factWatermark, 60 * 60 * 1000),
      isVoid: true,
      snapshotId: snapshotB.snapshotId,
    }),
    factRow({
      factId: F42_FACT_IDS.snapshotOnly,
      entityId: SEED_IDS.unitB,
      periodId: ancestorPeriodId,
      indicatorId: F42_INDICATORS.snapshot,
      componentKey: 'f42-snapshot-only',
      valueNum: '4301',
      validFrom: shiftDate(snapshotB.factWatermark, 60 * 60 * 1000),
      isVoid: false,
      snapshotId: snapshotB.snapshotId,
    }),
    factRow({
      factId: F42_FACT_IDS.voidNewestBase,
      entityId: SEED_IDS.unitC,
      periodId: ancestorPeriodId,
      indicatorId: F42_INDICATORS.voidNewest,
      componentKey: 'f42-void-newest',
      valueNum: '4401',
      validFrom: shiftDate(snapshotC.factWatermark, -2 * 60 * 60 * 1000),
      isVoid: false,
      snapshotId: null,
    }),
    factRow({
      factId: F42_FACT_IDS.voidNewestCorrection,
      entityId: SEED_IDS.unitC,
      periodId: ancestorPeriodId,
      indicatorId: F42_INDICATORS.voidNewest,
      componentKey: 'f42-void-newest',
      valueNum: '4402',
      validFrom: shiftDate(snapshotC.factWatermark, -60 * 60 * 1000),
      isVoid: true,
      snapshotId: null,
    }),
    factRow({
      factId: F42_FACT_IDS.voidTieBase,
      entityId: SEED_IDS.unitC,
      periodId: ancestorPeriodId,
      indicatorId: F42_INDICATORS.voidTie,
      componentKey: 'f42-void-tie',
      valueNum: '4501',
      validFrom: shiftDate(snapshotC.factWatermark, -3 * 60 * 60 * 1000),
      isVoid: false,
      snapshotId: null,
    }),
    factRow({
      factId: F42_FACT_IDS.voidTieCorrection,
      entityId: SEED_IDS.unitC,
      periodId: ancestorPeriodId,
      indicatorId: F42_INDICATORS.voidTie,
      componentKey: 'f42-void-tie',
      valueNum: '4502',
      validFrom: shiftDate(snapshotC.factWatermark, -3 * 60 * 60 * 1000),
      isVoid: true,
      snapshotId: null,
    }),
  ]).execute();
}

async function insertUAncestorFacts(
  database: TideDatabase,
  snapshot: ChildSnapshot,
): Promise<void> {
  const ancestorPeriodId = SEED_IDS.quarters[0]!;
  await database.insertInto('fact_value').values([
    factRow({
      factId: F42_FACT_IDS.watermarkBase,
      entityId: SEED_IDS.unitA,
      periodId: ancestorPeriodId,
      indicatorId: F42_INDICATORS.watermark,
      componentKey: 'f42-watermark',
      valueNum: '5101',
      validFrom: shiftDate(snapshot.factWatermark, -60 * 60 * 1000),
      isVoid: false,
      snapshotId: null,
    }),
    factRow({
      factId: F42_FACT_IDS.watermarkCorrection,
      entityId: SEED_IDS.unitA,
      periodId: ancestorPeriodId,
      indicatorId: F42_INDICATORS.watermark,
      componentKey: 'f42-watermark',
      valueNum: '5199',
      validFrom: shiftDate(snapshot.factWatermark, 60 * 60 * 1000),
      isVoid: true,
      snapshotId: null,
    }),
    factRow({
      factId: F42_FACT_IDS.unitVoidNewestBase,
      entityId: SEED_IDS.unitA,
      periodId: ancestorPeriodId,
      indicatorId: F42_INDICATORS.voidNewest,
      componentKey: 'f42-void-newest',
      valueNum: '5201',
      validFrom: shiftDate(snapshot.factWatermark, -3 * 60 * 60 * 1000),
      isVoid: false,
      snapshotId: null,
    }),
    factRow({
      factId: F42_FACT_IDS.unitVoidNewestCorrection,
      entityId: SEED_IDS.unitA,
      periodId: ancestorPeriodId,
      indicatorId: F42_INDICATORS.voidNewest,
      componentKey: 'f42-void-newest',
      valueNum: '5202',
      validFrom: shiftDate(snapshot.factWatermark, -2 * 60 * 60 * 1000),
      isVoid: true,
      snapshotId: null,
    }),
    factRow({
      factId: F42_FACT_IDS.unitVoidTieBase,
      entityId: SEED_IDS.unitA,
      periodId: ancestorPeriodId,
      indicatorId: F42_INDICATORS.voidTie,
      componentKey: 'f42-void-tie',
      valueNum: '5301',
      validFrom: shiftDate(snapshot.factWatermark, -4 * 60 * 60 * 1000),
      isVoid: false,
      snapshotId: null,
    }),
    factRow({
      factId: F42_FACT_IDS.unitVoidTieCorrection,
      entityId: SEED_IDS.unitA,
      periodId: ancestorPeriodId,
      indicatorId: F42_INDICATORS.voidTie,
      componentKey: 'f42-void-tie',
      valueNum: '5302',
      validFrom: shiftDate(snapshot.factWatermark, -4 * 60 * 60 * 1000),
      isVoid: true,
      snapshotId: null,
    }),
  ]).execute();
}

async function createF42Fixture(name: FixtureName): Promise<F42Fixture> {
  const testDatabase = await createTestDatabase();
  try {
    const database = testDatabase.database;
    await addMeasurementEntities(database, 14);
    const shape = await assertF42Shape(database);
    const fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(database, fileStore, `f42-${name.toLowerCase()}-seed-publisher`);
    const template = await createPublishedF42Template(database, fileStore, name);
    const repositoryFactory = new PostgresSubmissionRepositoryFactory(database);
    const issued = await issueF42Submissions(database, template.templateVersionId);
    const parentSubmission = issued.find((row) => row.kind === 'CONSOLIDATED') ?? null;
    if (!parentSubmission) throw new Error(`F42 ${name} consolidated submission was not issued.`);
    const childSubmissions = issued.filter((row) => row.kind === 'UNIT' && row.entityId !== SEED_IDS.parent);
    if (childSubmissions.length !== EXPECTED_DIRECT_EDGE_COUNT) {
      throw new Error(`F42 ${name} child submission count mismatch: ${childSubmissions.length}.`);
    }
    const snapshots = new Map<string, ChildSnapshot>();
    let pinnedChildSubmissionIds: readonly string[] = [];
    let pinnedChildSnapshotIds: readonly string[] = [];
    let consolidationCounts: Record<string, number> | null = null;
    if (name === 'C') {
      for (const child of childSubmissions) {
        const snapshot = await approveUnit({ repositoryFactory, fileStore }, child);
        snapshots.set(child.entityId, snapshot);
      }
      const parentApplication = applicationFor({ repositoryFactory, fileStore }, SEED_IDS.parent, 'PARENT_APPROVER');
      const refreshed = await parentApplication.refreshConsolidationInputs(parentSubmission.submissionId);
      const expectedChildSubmissionIds = childSubmissions.map((row) => row.submissionId).sort();
      const actualChildSubmissionIds = refreshed.consolidation.included.map((row) => row.childSubmissionId).sort();
      if (refreshed.consolidation.eligibleCount !== EXPECTED_DIRECT_EDGE_COUNT
        || refreshed.consolidation.approvedCount !== EXPECTED_DIRECT_EDGE_COUNT
        || refreshed.consolidation.pinnedCount !== EXPECTED_DIRECT_EDGE_COUNT
        || canonicalJson(actualChildSubmissionIds) !== canonicalJson(expectedChildSubmissionIds)) {
        throw new Error(`F42 C refresh did not pin the exact approved child set: ${canonicalJson(refreshed.consolidation)}`);
      }
      pinnedChildSubmissionIds = actualChildSubmissionIds;
      pinnedChildSnapshotIds = [...snapshots.values()].map((snapshot) => snapshot.snapshotId).sort();
      consolidationCounts = {
        eligibleCount: refreshed.consolidation.eligibleCount,
        approvedCount: refreshed.consolidation.approvedCount,
        pinnedCount: refreshed.consolidation.pinnedCount,
      };
    } else {
      const unitA = childSubmissions.find((row) => row.entityId === SEED_IDS.unitA);
      if (!unitA) throw new Error('F42 U unit A submission was not issued.');
      const snapshot = await approveUnit({ repositoryFactory, fileStore }, unitA);
      snapshots.set(unitA.entityId, snapshot);
    }
    if (name === 'C') {
      await insertCAncestorFacts(database, snapshots);
    } else {
      await insertUAncestorFacts(database, requireSnapshot(snapshots, SEED_IDS.unitA));
    }
    const factCount = await sql<{ readonly count: number }>`
      SELECT count(*)::int AS count FROM fact_value WHERE tenant_id = ${SEED_IDS.tenant}::uuid
    `.execute(database);
    const measuredSubmission = name === 'C'
      ? parentSubmission
      : childSubmissions.find((row) => row.entityId === SEED_IDS.unitA)!;
    const measuredSnapshot = name === 'U' ? requireSnapshot(snapshots, SEED_IDS.unitA) : null;
    const input: ResolveBindingsInput = {
      tenantId: SEED_IDS.tenant,
      entityId: measuredSubmission.entityId,
      periodId: MARCH_PERIOD_ID,
      bindings: template.bindings,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: name === 'C' ? new Date(FIXED_NOW_MS) : measuredSnapshot!.factWatermark,
      ...(name === 'C' ? { consolidatedSubmissionId: parentSubmission.submissionId } : {}),
    };
    const branchWitness: Record<string, unknown> = {
      fixture: name,
      entityCount: shape.entityCount,
      directEdgeCount: shape.directEdgeCount,
      periodCount: shape.periodCount,
      requestedPeriodId: MARCH_PERIOD_ID,
      ancestorPeriodId: SEED_IDS.quarters[0],
      measuredSubmissionId: measuredSubmission.submissionId,
      measuredSubmissionState: name === 'C' ? 'DRAFT' : 'APPROVED',
      consolidatedSubmissionId: name === 'C' ? parentSubmission.submissionId : null,
      snapshotIdInResolverInput: null,
      productSnapshotWatermark: measuredSnapshot?.factWatermark.toISOString() ?? null,
      ancestorFactsInserted: name === 'C' ? 7 : 6,
      factCount: Number(factCount.rows[0]?.count ?? 0),
      noOwnPeriodFacts: true,
      pinnedChildSnapshotCount: snapshots.size,
      pinnedChildSubmissionIds,
      pinnedChildSnapshotIds,
      consolidationCounts,
    };
    return {
      name,
      testDatabase,
      database,
      fileStore,
      repositoryFactory,
      templateVersionId: template.templateVersionId,
      periodId: MARCH_PERIOD_ID,
      bindings: template.bindings,
      bindingIds: template.bindingIds,
      measuredSubmission,
      parentSubmission: name === 'C' ? parentSubmission : null,
      childSnapshots: snapshots,
      input,
      branchWitness,
      close: async () => testDatabase.cleanup(),
    };
  } catch (error) {
    await testDatabase.cleanup().catch(() => undefined);
    throw error;
  }
}

type PairContext = {
  readonly prepared: PreparedResolver;
  readonly main: DetailRun;
  readonly B2: DetailRun;
};

async function preparePairContext(fixture: F42Fixture): Promise<PairContext> {
  const prepared = await prepareResolver(fixture.database, fixture.input);
  const roleCode = fixture.name === 'C' ? 'PARENT_APPROVER' : 'UNIT_APPROVER';
  const mainRunner = makeRunner(
    fixture,
    prepared,
    'main',
    fixture.measuredSubmission.submissionId,
    fixture.measuredSubmission.entityId,
    roleCode,
  );
  const B2Runner = makeRunner(
    fixture,
    prepared,
    'B2',
    fixture.measuredSubmission.submissionId,
    fixture.measuredSubmission.entityId,
    roleCode,
  );
  const pair = await withFixedClock(() => runDetailEquality(mainRunner, B2Runner));
  return { prepared, main: pair.main, B2: pair.B2 };
}

async function watchedControl(
  control: string,
  action: () => Promise<{ readonly red: unknown; readonly restored: unknown }>,
): Promise<ControlReceipt> {
  try {
    const receipt = await action();
    const result: ControlReceipt = { control, status: 'PASS', ...receipt };
    console.log(JSON.stringify({ kind: 'f42-control', ...result }));
    return result;
  } catch (error) {
    const result: ControlReceipt = {
      control,
      status: 'BLOCKED',
      error: error instanceof Error ? error.message : String(error),
    };
    console.error(JSON.stringify({ kind: 'f42-control-blocked', ...result }));
    return result;
  }
}

type ControlReceipt = {
  readonly control: string;
  readonly status: 'PASS' | 'BLOCKED';
  readonly red?: unknown;
  readonly restored?: unknown;
  readonly error?: string;
};

function controlRole(fixture: F42Fixture): 'PARENT_APPROVER' | 'UNIT_APPROVER' {
  return fixture.name === 'C' ? 'PARENT_APPROVER' : 'UNIT_APPROVER';
}

function normalTarget(fixture: F42Fixture, context: PairContext, name: BindingName): TargetWitness {
  return targetWitness(fixture, context.main, name);
}

async function controlPinDetermination(fixture: F42Fixture, context: PairContext): Promise<{ readonly red: unknown; readonly restored: unknown }> {
  if (fixture.name !== 'C' || !fixture.parentSubmission) throw new Error('F42 C1 requires the consolidated fixture.');
  const unpinnedInput: ResolveBindingsInput = { ...fixture.input, consolidatedSubmissionId: undefined };
  const unpinnedPrepared = await prepareResolver(fixture.database, unpinnedInput);
  const redRunner = makeRunner(
    fixture,
    unpinnedPrepared,
    'B2',
    fixture.measuredSubmission.submissionId,
    fixture.measuredSubmission.entityId,
    controlRole(fixture),
    new ResolverTrace(),
    context.main.applicationInputWitnessSha256,
    (input) => ({ ...input, consolidatedSubmissionId: undefined }),
  );
  const redRun = await withFixedClock(() => runDetail(redRunner));
  assertDetailInput(redRun, context.main.applicationInputWitnessSha256, unpinnedPrepared.inputWitnessSha256);
  const before = normalTarget(fixture, context, 'pin');
  const after = assertEmptyTarget(fixture, redRun, 'pin');
  assertChanged(before, after, 'F42 C1 pinned versus unpinned target');

  const restoreRunner = makeRunner(
    fixture,
    context.prepared,
    'B2',
    fixture.measuredSubmission.submissionId,
    fixture.measuredSubmission.entityId,
    controlRole(fixture),
  );
  const restoreRun = await withFixedClock(() => runDetail(restoreRunner));
  assertDetailRun(restoreRun, EXPECTED_B2_SQL_SHA256, context.prepared.inputWitnessSha256);
  const restored = assertCoarseNaTarget(fixture, restoreRun, 'pin');
  return {
    red: {
      expectedPinned: before,
      observedUnpinned: after,
      applicationInputWitnessSha256: redRun.applicationInputWitnessSha256,
      executedInputWitnessSha256: redRun.executedInputWitnessSha256,
      resolverSqlSha256: redRun.resolverSqlSha256,
    },
    restored: {
      observedPinned: restored,
      resolverSqlSha256: restoreRun.resolverSqlSha256,
      executedInputWitnessSha256: restoreRun.executedInputWitnessSha256,
    },
  };
}

async function controlSnapshotArm(fixture: F42Fixture, context: PairContext): Promise<{ readonly red: unknown; readonly restored: unknown }> {
  if (fixture.name !== 'C') throw new Error('F42 C2 requires the consolidated fixture.');
  const sqlOverride = candidateWithoutSnapshotArm(context.prepared.B2.sql);
  const redRunner = makeRunner(
    fixture,
    context.prepared,
    'B2',
    fixture.measuredSubmission.submissionId,
    fixture.measuredSubmission.entityId,
    controlRole(fixture),
    new ResolverTrace(),
    context.prepared.inputWitnessSha256,
    undefined,
    sqlOverride,
  );
  const redRun = await withFixedClock(() => runDetail(redRunner));
  assertDetailInput(redRun, context.prepared.inputWitnessSha256, context.prepared.inputWitnessSha256);
  if (redRun.resolverSqlSha256 === EXPECTED_B2_SQL_SHA256) throw new Error('F42 C2 snapshot-arm red case retained the B2 SQL hash.');
  const before = normalTarget(fixture, context, 'snapshot');
  const after = assertEmptyTarget(fixture, redRun, 'snapshot');
  assertChanged(before, after, 'F42 C2 snapshot-arm target');

  const restoreRunner = makeRunner(
    fixture,
    context.prepared,
    'B2',
    fixture.measuredSubmission.submissionId,
    fixture.measuredSubmission.entityId,
    controlRole(fixture),
  );
  const restoreRun = await withFixedClock(() => runDetail(restoreRunner));
  assertDetailRun(restoreRun, EXPECTED_B2_SQL_SHA256, context.prepared.inputWitnessSha256);
  const restored = assertCoarseNaTarget(fixture, restoreRun, 'snapshot');
  return {
    red: {
      expectedPinned: before,
      observedWithoutSnapshotArm: after,
      resolverSqlSha256: redRun.resolverSqlSha256,
      executedInputWitnessSha256: redRun.executedInputWitnessSha256,
    },
    restored: {
      observedPinned: restored,
      resolverSqlSha256: restoreRun.resolverSqlSha256,
    },
  };
}

async function controlWatermarkDetermination(fixture: F42Fixture, context: PairContext): Promise<{ readonly red: unknown; readonly restored: unknown }> {
  if (fixture.name !== 'U') throw new Error('F42 C3 requires the approved unit fixture.');
  const snapshot = requireSnapshot(fixture.childSnapshots, SEED_IDS.unitA);
  const movedWatermark = shiftDate(snapshot.factWatermark, 2 * 60 * 60 * 1000);
  const movedInput: ResolveBindingsInput = { ...fixture.input, watermark: movedWatermark };
  const movedPrepared = await prepareResolver(fixture.database, movedInput);
  const redRunner = makeRunner(
    fixture,
    movedPrepared,
    'B2',
    fixture.measuredSubmission.submissionId,
    fixture.measuredSubmission.entityId,
    controlRole(fixture),
    new ResolverTrace(),
    context.main.applicationInputWitnessSha256,
    (input) => ({ ...input, watermark: movedWatermark }),
  );
  const redRun = await withFixedClock(() => runDetail(redRunner));
  assertDetailInput(redRun, context.main.applicationInputWitnessSha256, movedPrepared.inputWitnessSha256);
  const before = normalTarget(fixture, context, 'watermark');
  const after = assertEmptyTarget(fixture, redRun, 'watermark');
  assertChanged(before, after, 'F42 U watermark target');

  const restoreRunner = makeRunner(
    fixture,
    context.prepared,
    'B2',
    fixture.measuredSubmission.submissionId,
    fixture.measuredSubmission.entityId,
    controlRole(fixture),
  );
  const restoreRun = await withFixedClock(() => runDetail(restoreRunner));
  assertDetailRun(restoreRun, EXPECTED_B2_SQL_SHA256, context.prepared.inputWitnessSha256);
  const restored = assertCoarseNaTarget(fixture, restoreRun, 'watermark');
  return {
    red: {
      expectedSnapshotWatermark: before,
      observedMovedWatermark: after,
      originalWatermark: context.main.applicationInputWitness.watermark,
      movedWatermark: redRun.executedInputWitness.watermark,
      resolverSqlSha256: redRun.resolverSqlSha256,
    },
    restored: {
      observedSnapshotWatermark: restored,
      resolverSqlSha256: restoreRun.resolverSqlSha256,
    },
  };
}

async function controlVoidSemantics(
  fixture: F42Fixture,
  context: PairContext,
  caseName: 'exists' | 'tie',
): Promise<{ readonly red: unknown; readonly restored: unknown }> {
  const targetName: BindingName = caseName === 'exists' ? 'voidNewest' : 'voidTie';
  const before = assertEmptyTarget(fixture, context.main, targetName);
  const sqlOverride = caseName === 'exists'
    ? candidateWrongExists(context.prepared.main.sql)
    : candidateWrongTie(context.prepared.B2.sql);
  const redRunner = makeRunner(
    fixture,
    context.prepared,
    'B2',
    fixture.measuredSubmission.submissionId,
    fixture.measuredSubmission.entityId,
    controlRole(fixture),
    new ResolverTrace(),
    context.prepared.inputWitnessSha256,
    undefined,
    sqlOverride,
  );
  const redRun = await withFixedClock(() => runDetail(redRunner));
  assertDetailInput(redRun, context.prepared.inputWitnessSha256, context.prepared.inputWitnessSha256);
  if (redRun.resolverSqlSha256 === EXPECTED_B2_SQL_SHA256) throw new Error(`F42 C4 ${caseName} red case retained the B2 SQL hash.`);
  const after = assertCoarseNaTarget(fixture, redRun, targetName);
  assertChanged(before, after, `F42 C4 ${fixture.name} ${caseName}`);

  const restoreRunner = makeRunner(
    fixture,
    context.prepared,
    'B2',
    fixture.measuredSubmission.submissionId,
    fixture.measuredSubmission.entityId,
    controlRole(fixture),
  );
  const restoreRun = await withFixedClock(() => runDetail(restoreRunner));
  assertDetailRun(restoreRun, EXPECTED_B2_SQL_SHA256, context.prepared.inputWitnessSha256);
  const restored = assertEmptyTarget(fixture, restoreRun, targetName);
  return {
    red: {
      targetName,
      expectedNewestVoid: before,
      observedWrongCandidate: after,
      resolverSqlSha256: redRun.resolverSqlSha256,
    },
    restored: {
      targetName,
      observedB2: restored,
      resolverSqlSha256: restoreRun.resolverSqlSha256,
    },
  };
}

async function controlInputIdentity(fixture: F42Fixture, context: PairContext): Promise<{ readonly red: unknown; readonly restored: unknown }> {
  if (fixture.name !== 'C') throw new Error('F42 C5 requires the consolidated fixture.');
  const wrongWitness: ResolverInputWitness = {
    ...context.main.applicationInputWitness,
    entityId: SEED_IDS.unitB,
  };
  const wrongHash = sha256(canonicalJson(wrongWitness));
  const redRunner = makeRunner(
    fixture,
    context.prepared,
    'B2',
    fixture.measuredSubmission.submissionId,
    fixture.measuredSubmission.entityId,
    controlRole(fixture),
    new ResolverTrace(),
    wrongHash,
  );
  let refused: string | null = null;
  try {
    await withFixedClock(() => runDetail(redRunner));
  } catch (error) {
    refused = error instanceof Error ? error.message : String(error);
  }
  if (refused === null || !refused.includes('F42 resolver input mismatch')) {
    throw new Error(`F42 C5 deliberate input mismatch was accepted: ${refused ?? 'no error'}`);
  }

  const restoreRunner = makeRunner(
    fixture,
    context.prepared,
    'B2',
    fixture.measuredSubmission.submissionId,
    fixture.measuredSubmission.entityId,
    controlRole(fixture),
  );
  const restoreRun = await withFixedClock(() => runDetail(restoreRunner));
  assertDetailRun(restoreRun, EXPECTED_B2_SQL_SHA256, context.prepared.inputWitnessSha256);
  const restored = assertCoarseNaTarget(fixture, restoreRun, 'pin');
  return {
    red: {
      expectedInputWitnessSha256: wrongHash,
      actualInputWitnessSha256: context.main.applicationInputWitnessSha256,
      refused,
    },
    restored: {
      observedCorrectInputWitnessSha256: restoreRun.applicationInputWitnessSha256,
      observedPinnedTarget: restored,
    },
  };
}

function blockedControl(control: string, error: string): ControlReceipt {
  return { control, status: 'BLOCKED', error };
}

async function runFixtureControls(fixture: F42Fixture): Promise<readonly ControlReceipt[]> {
  let context: PairContext;
  try {
    context = await preparePairContext(fixture);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const labels = fixture.name === 'C'
      ? ['C1_PIN', 'C2_SNAPSHOT_ARM', 'C4_EXISTS_C', 'C4_TIE_C', 'C5_INPUT_IDENTITY']
      : ['C3_WATERMARK', 'C4_EXISTS_U', 'C4_TIE_U'];
    return labels.map((control) => blockedControl(control, message));
  }
  const controls: ControlReceipt[] = [];
  if (fixture.name === 'C') {
    controls.push(await watchedControl('C1_PIN', () => controlPinDetermination(fixture, context)));
    controls.push(await watchedControl('C2_SNAPSHOT_ARM', () => controlSnapshotArm(fixture, context)));
    controls.push(await watchedControl('C4_EXISTS_C', () => controlVoidSemantics(fixture, context, 'exists')));
    controls.push(await watchedControl('C4_TIE_C', () => controlVoidSemantics(fixture, context, 'tie')));
    controls.push(await watchedControl('C5_INPUT_IDENTITY', () => controlInputIdentity(fixture, context)));
  } else {
    controls.push(await watchedControl('C3_WATERMARK', () => controlWatermarkDetermination(fixture, context)));
    controls.push(await watchedControl('C4_EXISTS_U', () => controlVoidSemantics(fixture, context, 'exists')));
    controls.push(await watchedControl('C4_TIE_U', () => controlVoidSemantics(fixture, context, 'tie')));
  }
  return controls;
}

type Decision = {
  readonly CEquality: 'PASS' | 'FAIL' | 'NA';
  readonly UEquality: 'PASS' | 'FAIL' | 'NA';
  readonly CPinDeterminedAnswer: 'YES' | 'NO';
  readonly CSnapshotArmCovered: 'YES' | 'NO';
  readonly UWatermarkDeterminedAnswer: 'YES' | 'NO';
  readonly voidSemantics: 'PASS' | 'FAIL' | 'NA';
  readonly verdict: 'B2_EQUIVALENT_ON_TESTED_PINNED_INPUTS' | 'B2_DIVERGES' | 'INCONCLUSIVE';
  readonly decidingCondition: string;
};

function pairFor(outcomes: readonly (PairArtifact | PairFailure)[], fixture: FixtureName): PairArtifact | undefined {
  return outcomes.find((outcome): outcome is PairArtifact => !('error' in outcome) && outcome.fixture === fixture);
}

function controlStatus(controls: readonly ControlReceipt[], name: string): 'PASS' | 'BLOCKED' {
  return controls.find((control) => control.control === name)?.status ?? 'BLOCKED';
}

function decisionFrom(
  outcomes: readonly (PairArtifact | PairFailure)[],
  controls: readonly ControlReceipt[],
): Decision {
  const C = pairFor(outcomes, 'C');
  const U = pairFor(outcomes, 'U');
  const CBranchExercised = C?.branchExercised === true;
  const UBranchExercised = U?.branchExercised === true;
  const CPin = controlStatus(controls, 'C1_PIN') === 'PASS';
  const CSnapshot = controlStatus(controls, 'C2_SNAPSHOT_ARM') === 'PASS';
  const UWatermark = controlStatus(controls, 'C3_WATERMARK') === 'PASS';
  const voidControlNames = ['C4_EXISTS_C', 'C4_TIE_C', 'C4_EXISTS_U', 'C4_TIE_U'];
  const voidPass = voidControlNames.every((name) => controlStatus(controls, name) === 'PASS');
  const voidAnyBlocked = voidControlNames.some((name) => controlStatus(controls, name) === 'BLOCKED');
  const CEquality = CBranchExercised ? C?.equality ?? 'NA' : 'NA';
  const UEquality = UBranchExercised ? U?.equality ?? 'NA' : 'NA';
  const validCFailure = CBranchExercised && C?.equality === 'FAIL';
  const validUFailure = UBranchExercised && U?.equality === 'FAIL';
  if (validCFailure || validUFailure) {
    return {
      CEquality,
      UEquality,
      CPinDeterminedAnswer: CPin ? 'YES' : 'NO',
      CSnapshotArmCovered: CSnapshot ? 'YES' : 'NO',
      UWatermarkDeterminedAnswer: UWatermark ? 'YES' : 'NO',
      voidSemantics: voidPass ? 'PASS' : (voidAnyBlocked ? 'NA' : 'FAIL'),
      verdict: 'B2_DIVERGES',
      decidingCondition: validCFailure
        ? 'Fixture C branch was exercised and resolver equality failed.'
        : 'Fixture U watermark-only branch was exercised and resolver equality failed.',
    };
  }
  if (CBranchExercised && UBranchExercised && CEquality === 'PASS' && UEquality === 'PASS' && CPin && CSnapshot && UWatermark && voidPass) {
    return {
      CEquality,
      UEquality,
      CPinDeterminedAnswer: 'YES',
      CSnapshotArmCovered: 'YES',
      UWatermarkDeterminedAnswer: 'YES',
      voidSemantics: 'PASS',
      verdict: 'B2_EQUIVALENT_ON_TESTED_PINNED_INPUTS',
      decidingCondition: 'Both branch witnesses, both equalities, and all void controls passed.',
    };
  }
  const missing = [
    !CBranchExercised ? 'Fixture C branch was not exercised; equality is NA' : null,
    !UBranchExercised ? 'Fixture U branch was not exercised; equality is NA' : null,
    CEquality !== 'PASS' ? `Fixture C equality is ${CEquality}` : null,
    UEquality !== 'PASS' ? `Fixture U equality is ${UEquality}` : null,
    !CPin ? 'C1 pin determination is not PASS' : null,
    !CSnapshot ? 'C2 snapshot-arm coverage is not PASS' : null,
    !UWatermark ? 'C3 watermark determination is not PASS' : null,
    !voidPass ? 'void semantics are not fully PASS' : null,
  ].filter((value): value is string => value !== null);
  return {
    CEquality,
    UEquality,
    CPinDeterminedAnswer: CPin ? 'YES' : 'NO',
    CSnapshotArmCovered: CSnapshot ? 'YES' : 'NO',
    UWatermarkDeterminedAnswer: UWatermark ? 'YES' : 'NO',
    voidSemantics: voidPass ? 'PASS' : (voidAnyBlocked ? 'NA' : 'FAIL'),
    verdict: 'INCONCLUSIVE',
    decidingCondition: missing.join('; '),
  };
}

async function measure(): Promise<void> {
  await mkdir(RESULTS_DIRECTORY, { recursive: true });
  const outcomes: (PairArtifact | PairFailure)[] = [];
  const controls: ControlReceipt[] = [];
  for (const fixtureName of ['C', 'U'] as const) {
    let fixture: F42Fixture | undefined;
    try {
      fixture = await createF42Fixture(fixtureName);
      try {
        const artifact = await runFixturePair(fixture);
        outcomes.push(artifact);
        await writeJson(`fixture-${fixtureName}.json`, artifact);
        console.log(JSON.stringify({ kind: 'f42-pair-complete', fixture: fixtureName, equality: artifact.equality, branchExercised: artifact.branchExercised }));
      } catch (error) {
        const failure: PairFailure = {
          diagnostic: 'F42',
          variant: 'B2',
          fixture: fixtureName,
          equality: 'NA',
          error: error instanceof Error ? error.message : String(error),
        };
        outcomes.push(failure);
        await writeJson(`fixture-${fixtureName}.json`, failure);
        console.error(JSON.stringify({ kind: 'f42-pair-failed', ...failure }));
      }
      controls.push(...await runFixtureControls(fixture));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const failure: PairFailure = {
        diagnostic: 'F42',
        variant: 'B2',
        fixture: fixtureName,
        equality: 'NA',
        error: message,
      };
      outcomes.push(failure);
      await writeJson(`fixture-${fixtureName}.json`, failure);
      console.error(JSON.stringify({ kind: 'f42-fixture-failed', ...failure }));
      const labels = fixtureName === 'C'
        ? ['C1_PIN', 'C2_SNAPSHOT_ARM', 'C4_EXISTS_C', 'C4_TIE_C', 'C5_INPUT_IDENTITY']
        : ['C3_WATERMARK', 'C4_EXISTS_U', 'C4_TIE_U'];
      controls.push(...labels.map((control) => blockedControl(control, message)));
    } finally {
      if (fixture) await fixture.close();
    }
  }
  const decision = decisionFrom(outcomes, controls);
  const summary = {
    diagnostic: 'F42',
    variant: 'B2',
    variantRecipe: F42_RECIPE,
    equalityGate: true,
    branchExerciseGatesEquality: true,
    branchExercised: outcomes.length === 2 && outcomes.every((outcome) => 'branchExercised' in outcome && outcome.branchExercised === true),
    scope: 'RESOLVER_ROWS_THROUGH_APPLICATION_DETAIL',
    fixedClockForDraftConsolidation: WATERMARK,
    outcomes,
    controls,
    decision,
  };
  await writeJson('summary.json', summary);
  console.log(JSON.stringify({ kind: 'f42-complete', decision, resultsDirectory: RESULTS_DIRECTORY }));
  if (decision.verdict === 'INCONCLUSIVE') {
    throw new Error(`F42 measurement is inconclusive: ${decision.decidingCondition}`);
  }
}

type TargetWitness = {
  readonly bindingId: string;
  readonly cell: CellValue | null;
  readonly resolverFact: unknown | null;
};

function requiredBindingId(fixture: F42Fixture, name: BindingName): string {
  const bindingId = fixture.bindingIds[name];
  if (!bindingId) throw new Error(`F42 ${fixture.name} binding id is missing for ${name}.`);
  return bindingId;
}

function rowForBinding(fixture: F42Fixture, name: BindingName): number {
  const row = F42_BINDING_ORDER[fixture.name].indexOf(name);
  if (row < 0) throw new Error(`F42 ${fixture.name} has no row for ${name}.`);
  return row;
}

function targetWitness(fixture: F42Fixture, run: DetailRun, name: BindingName): TargetWitness {
  const bindingId = requiredBindingId(fixture, name);
  const cell = run.detailResult.materialised.inputs.get(cellKey({
    sheet: F42_SHEET,
    row: rowForBinding(fixture, name),
    col: 0,
  })) ?? null;
  return {
    bindingId,
    cell,
    resolverFact: run.resolution.facts.find((fact) => fact.bindingId === bindingId) ?? null,
  };
}

function isNaCell(value: CellValue | null): boolean {
  return typeof value === 'object'
    && value !== null
    && 'kind' in value
    && value.kind === 'error'
    && 'code' in value
    && value.code === '#N/A';
}

function isEmptyCell(value: CellValue | null): boolean {
  return value === undefined || value === null;
}

function assertCoarseNaTarget(fixture: F42Fixture, run: DetailRun, name: BindingName): TargetWitness {
  const witness = targetWitness(fixture, run, name);
  const fact = witness.resolverFact as { readonly currencyCode?: unknown; readonly valueNum?: unknown; readonly errorCode?: unknown } | null;
  if (!isNaCell(witness.cell)
    || fact?.currencyCode !== 'VND'
    || fact.valueNum !== ''
    || fact.errorCode !== '#N/A') {
    throw new Error(`F42 ${fixture.name} ${name} did not resolve the expected coarse #N/A/VND target: ${canonicalJson(witness)}`);
  }
  return witness;
}

function assertEmptyTarget(fixture: F42Fixture, run: DetailRun, name: BindingName): TargetWitness {
  const witness = targetWitness(fixture, run, name);
  if (witness.resolverFact !== null || !isEmptyCell(witness.cell)) {
    throw new Error(`F42 ${fixture.name} ${name} expected an empty target: ${canonicalJson(witness)}`);
  }
  return witness;
}

function assertChanged(before: TargetWitness, after: TargetWitness, label: string): void {
  if (canonicalJson(before) === canonicalJson(after)) {
    throw new Error(`F42 ${label} did not change its exact target: ${canonicalJson({ before, after })}`);
  }
}

function assertDetailInput(run: DetailRun, expectedInputWitnessSha256: string, expectedExecutedInputWitnessSha256: string): void {
  if (run.applicationInputWitnessSha256 !== expectedInputWitnessSha256) {
    throw new Error(`F42 ${run.variant} application input witness mismatch: expected=${expectedInputWitnessSha256} actual=${run.applicationInputWitnessSha256}.`);
  }
  if (run.executedInputWitnessSha256 !== expectedExecutedInputWitnessSha256) {
    throw new Error(`F42 ${run.variant} executed input witness mismatch: expected=${expectedExecutedInputWitnessSha256} actual=${run.executedInputWitnessSha256}.`);
  }
}

async function runFixturePair(fixture: F42Fixture): Promise<PairArtifact> {
  const prepared = await prepareResolver(fixture.database, fixture.input);
  const roleCode = fixture.name === 'C' ? 'PARENT_APPROVER' : 'UNIT_APPROVER';
  const main = makeRunner(fixture, prepared, 'main', fixture.measuredSubmission.submissionId, fixture.measuredSubmission.entityId, roleCode);
  const B2 = makeRunner(fixture, prepared, 'B2', fixture.measuredSubmission.submissionId, fixture.measuredSubmission.entityId, roleCode);
  const pair = await withFixedClock(() => runDetailEquality(main, B2));
  const branch = fixture.name === 'C'
    ? {
      pin: assertCoarseNaTarget(fixture, pair.main, 'pin'),
      snapshot: assertCoarseNaTarget(fixture, pair.main, 'snapshot'),
      voidNewest: assertEmptyTarget(fixture, pair.main, 'voidNewest'),
      voidTie: assertEmptyTarget(fixture, pair.main, 'voidTie'),
    }
    : {
      watermark: assertCoarseNaTarget(fixture, pair.main, 'watermark'),
      voidNewest: assertEmptyTarget(fixture, pair.main, 'voidNewest'),
      voidTie: assertEmptyTarget(fixture, pair.main, 'voidTie'),
    };
  const equality = pair.main.resolutionCanonicalJson === pair.B2.resolutionCanonicalJson
    && pair.main.resolutionSha256 === pair.B2.resolutionSha256;
  return {
    diagnostic: 'F42',
    variant: 'B2',
    fixture: fixture.name,
    submissionId: fixture.measuredSubmission.submissionId,
    templateVersionId: fixture.templateVersionId,
    entityId: fixture.measuredSubmission.entityId,
    periodId: fixture.periodId,
    scenarioId: SEED_IDS.scenarioPlan,
    inputWitness: pair.main.applicationInputWitness,
    inputWitnessSha256: pair.main.applicationInputWitnessSha256,
    branchExercised: true,
    branchWitness: { ...fixture.branchWitness, observed: branch },
    mainSqlSha256: pair.main.resolverSqlSha256,
    B2SqlSha256: pair.B2.resolverSqlSha256,
    mainResolutionSha256: pair.main.resolutionSha256,
    B2ResolutionSha256: pair.B2.resolutionSha256,
    mainResolution: canonicalResolutionValue(pair.main.resolution),
    B2Resolution: canonicalResolutionValue(pair.B2.resolution),
    mainDetailWitnessSha256: pair.main.detailWitness.sha256,
    B2DetailWitnessSha256: pair.B2.detailWitness.sha256,
    equality: equality ? 'PASS' : 'FAIL',
  };
}

async function main(): Promise<void> {
  if (process.version !== 'v22.18.0') throw new Error(`F42 requires Node v22.18.0, got ${process.version}.`);
  await measure();
}

void main().catch((error: unknown) => {
  console.error(JSON.stringify({ kind: 'f42-failed', message: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
});
