import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import { sql } from 'kysely';
import { createDatabase, SEED_IDS, type TideDatabase } from '@tide/db';
import { createCalcEngine } from '@tide/calc-engine';

import { InMemoryWorkbookFileStore } from '../../src/binding/file-store';
import { DEMO_WORKBOOK, publishDemoWorkbook } from '../../src/demo/publish';
import { DEBT_PLAN_WORKBOOK, publishDebtPlanWorkbook } from '../../src/demo/publish-debt-plan';
import { PostgresBindingRepository } from '../../src/data/binding.repository';
import { PostgresIssuanceRepository } from '../../src/data/issuance.repository';
import { PostgresOpeningBalanceRepository } from '../../src/data/opening-balance.repository';
import { PostgresSubmissionRepositoryFactory } from '../../src/data/submission.repository';
import { OpeningBalanceLoaderService } from '../../src/opening-balance/loader.service';
import { JsonLogger } from '../../src/json.logger';
import { SubmissionApplicationService } from '../../src/submission/application.service';
import { SubmissionSubmitCoordinatorService } from '../../src/submission/submit-coordinator.service';
import { SubmissionSubmitProcessorService, SubmitRecalculationLimiter } from '../../src/submission/submit-processing.service';
import { SubmissionSubmitQueueService, SUBMIT_QUEUE_NAME } from '../../src/submission/submit-queue.service';
import { RequestContextProvider } from '../../src/http/request-context';
import type { SubmissionSubmitJob } from '../../src/submission/types';
import type { SubmitQueueDrainConfiguration } from '../../src/submission/tokens';
import { createTestDatabase, type TestDatabase } from '../support/test-database';
import {
  captureDatabaseMeasurementManifest,
  canonicalSha256,
  STATISTIC_RELATIONS,
  type DatabaseMeasurementManifest,
} from './resolve-bindings.measurement-support';
import { addMeasurementEntities, measurementEntityId } from './resolve-bindings.f33-fixtures';
import { verifyDetailSubmissionWorkload, type F37DetailWorkloadExpectation, type F37WorkloadRow } from './f37-verifier';

const execFileAsync = promisify(execFile);

export const F37_ENTITY_TOTAL = 18;
export const F37_EXTRA_ENTITY_COUNT = 14;
export const F37_DIRECT_EDGE_TOTAL = 17;
export const F37_CASH_BINDING_COUNT = 101;
export const F37_STATS_STATES = [
  'five-tables-analysed-edge-unanalysed',
  'five-tables-plus-edge-analysed',
] as const;
export const F37_STATES = ['c1-detail', 'c2-single-submit', 'c3-five-way', 'c4-stress'] as const;
export type F37StatisticsState = typeof F37_STATS_STATES[number];
export type F37Cell = 'c1-detail' | 'c2-single-submit' | 'c3-five-way' | 'c4-stress';

export const F37_CASH_SHEET = DEMO_WORKBOOK.def?.sheets[0]?.name ?? '';
export const F37_DEBT_SHEET = DEBT_PLAN_WORKBOOK.def?.sheets[0]?.name ?? '';
export const F37_QUEUE_STATES = ['created', 'retry', 'active'] as const;
export const F37_TERMINAL_JOB_STATES = ['completed', 'cancelled', 'failed'] as const;
export const F37_C2_WARMUPS = 2;
export const F37_C2_OBSERVATIONS = 20;
export const F37_C3_WAVES = 5;
export const F37_C3_WIDTH = 5;
export const F37_C4_WIDTH = 17;
export const F37_TERMINAL_WAIT_MS = 180_000;
export const F37_STRESS_WAIT_MS = 900_000;
export const F37_MONITOR_INTERVAL_MS = 25;

const MARCH_INDEX = 2;
const APRIL_INDEX = 3;
const MAY_INDEX = 4;
const JULY_INDEX = 6;
const DECEMBER_INDEX = 11;
const F37_FORECAST_PERIODS = SEED_IDS.months.slice(MARCH_INDEX, DECEMBER_INDEX + 1);
const F37_C3_PERIODS = SEED_IDS.months.slice(MARCH_INDEX, JULY_INDEX + 1);
const F37_C2_PERIODS = [SEED_IDS.months[MARCH_INDEX]!, SEED_IDS.months[APRIL_INDEX]!] as const;

export type F37IssuedSubmission = {
  readonly submissionId: string;
  readonly entityId: string;
  readonly periodId: string;
  readonly kind: 'UNIT' | 'CONSOLIDATED';
  readonly templateVersionId: string;
  readonly versionNo: number;
  readonly isCurrent: boolean;
};

export type F37QueueSnapshot = {
  readonly created: number;
  readonly retry: number;
  readonly active: number;
  readonly activeResolverSessions: number;
};

export type F37JobWitness = {
  readonly exists: boolean;
  readonly state: string | null;
  readonly outputCode: string | null;
};

export type F37FixtureManifest = {
  readonly entityCount: number;
  readonly parentCount: number;
  readonly memberUnitCount: number;
  readonly directEdgeCount: number;
  readonly periodCount: number;
  readonly selectedPeriods: readonly { readonly periodId: string; readonly code: string; readonly grain: string }[];
  readonly entityIdentitySha256: string;
  readonly edgeIdentitySha256: string;
  readonly periodIdentitySha256: string;
  readonly templateVersionIds: { readonly cashflow: string; readonly debtPlan: string };
  readonly bindingCounts: { readonly cashflow: number; readonly debtPlan: number };
  readonly submissionCount: number;
  readonly submissionCoordinateSha256: string;
};

export type F37SourceManifest = {
  readonly lockedCoordinateCount: number;
  readonly openingCoordinateCount: number;
  readonly receiptCoordinateCount: number;
  readonly liveRowCount: number;
  readonly expectedComponentSetSha256: string;
  readonly coordinateSha256: string;
  readonly valueWitnessSha256: string;
  readonly directInsertCount: number;
  readonly openingLoadCount: number;
  readonly reconciliationCoordinateCount: number;
};

export type F37RuntimeIdentity = {
  readonly runtimeCurrentUser: string;
  readonly runtimeDatabase: string;
  readonly runtimeApplicationName: string;
  readonly runtimeRoleIsMemberOfTideApp: boolean;
  readonly pgBossVersion: number | null;
  readonly submitQueueExists: boolean;
  readonly observerForeignDatabaseSessions: number;
  readonly observerForeignRoleSessions: number;
  readonly idleActiveResolverSessions: number;
};

export type F37Fixture = {
  readonly cell: F37Cell;
  readonly statisticsState: F37StatisticsState;
  readonly testDatabase: TestDatabase;
  readonly ownerDatabase: TideDatabase;
  readonly runtimeDatabase: TideDatabase;
  readonly runtimeConnectionString: string;
  readonly queueConnectionString: string;
  readonly fileStore: InMemoryWorkbookFileStore;
  readonly repositoryFactory: PostgresSubmissionRepositoryFactory;
  readonly cashflowSubmissions: readonly F37IssuedSubmission[];
  readonly debtSubmissions: readonly F37IssuedSubmission[];
  readonly workloadSubmissions: readonly F37IssuedSubmission[];
  readonly measuredEntityIds: readonly string[];
  readonly measuredMemberEntityIds: readonly string[];
  readonly selectedPeriodIds: readonly string[];
  readonly cashflowBindings: readonly Awaited<ReturnType<PostgresBindingRepository['getBindings']>>[number][];
  readonly debtBindings: readonly Awaited<ReturnType<PostgresBindingRepository['getBindings']>>[number][];
  readonly fixtureManifest: F37FixtureManifest;
  readonly sourceManifest: F37SourceManifest;
  readonly statisticsManifest: DatabaseMeasurementManifest;
  readonly runtimeIdentity: F37RuntimeIdentity;
  readonly limiter: SubmitRecalculationLimiter;
  readonly processor: SubmissionSubmitProcessorService;
  readonly queue: SubmissionSubmitQueueService;
  readonly coordinator: SubmissionSubmitCoordinatorService;
  stopQueue(): Promise<void>;
  close(): Promise<void>;
};

class SilentMeasurementLogger extends JsonLogger {
  override log(): void {}
  override error(): void {}
  override warn(): void {}
  override debug(): void {}
  override verbose(): void {}
  override fatal(): void {}
}

function runtimeConnectionString(connectionString: string, applicationName: string): string {
  const url = new URL(connectionString);
  url.username = 'tide_runtime';
  url.password = 'tide_runtime_password';
  url.searchParams.set('application_name', applicationName);
  return url.toString();
}

export function createF37RuntimeDatabase(
  connectionString: string,
  applicationName: string,
  maxConnections = 10,
): TideDatabase {
  return createDatabase({
    connectionString: runtimeConnectionString(connectionString, applicationName),
    maxConnections,
  });
}

async function provisionPgBoss(ownerConnectionString: string, runtimeUrl: string): Promise<void> {
  const provisioner = path.resolve(__dirname, '../../../../tools/provision-pgboss.mjs');
  try {
    await execFileAsync(process.execPath, [provisioner], {
      cwd: path.resolve(__dirname, '../../../..'),
      env: {
        ...process.env,
        DATABASE_URL: ownerConnectionString,
        RUNTIME_DATABASE_URL: runtimeUrl,
        PGBOSS_RUNTIME_ROLE: 'tide_runtime',
      },
      timeout: 120_000,
      maxBuffer: 1_000_000,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.split('\n')[0] : String(error).split('\n')[0];
    throw new Error(`F37-R2 pg-boss provisioning failed: ${message}`);
  }
}

export function allMeasurementEntityIds(): readonly string[] {
  return [
    SEED_IDS.parent,
    SEED_IDS.unitA,
    SEED_IDS.unitB,
    SEED_IDS.unitC,
    ...Array.from({ length: F37_EXTRA_ENTITY_COUNT }, (_, index) => measurementEntityId(index + 1)),
  ];
}

export function measurementMemberEntityIds(): readonly string[] {
  return allMeasurementEntityIds().slice(1);
}

export function neutralMemberEntityIds(count = F37_EXTRA_ENTITY_COUNT): readonly string[] {
  return Array.from({ length: count }, (_, index) => measurementEntityId(index + 1));
}

export function periodsForCell(cell: F37Cell): readonly string[] {
  if (cell === 'c1-detail' || cell === 'c4-stress') return [SEED_IDS.months[MARCH_INDEX]!];
  if (cell === 'c2-single-submit') return F37_C2_PERIODS;
  return F37_C3_PERIODS;
}

export function periodsForSource(cell: F37Cell): readonly string[] {
  return periodsForCell(cell);
}

function periodIndex(periodId: string): number {
  const index = (SEED_IDS.months as readonly string[]).indexOf(periodId);
  if (index < 0) throw new Error(`F37-R2 selected period is not a seeded 2026 month: ${periodId}`);
  return index;
}

function priorPeriod(periodId: string): string {
  const index = periodIndex(periodId);
  if (index <= 0) throw new Error(`F37-R2 period has no 2026 prior month: ${periodId}`);
  return SEED_IDS.months[index - 1]!;
}

function entityIndex(entityId: string): number {
  const index = allMeasurementEntityIds().indexOf(entityId);
  if (index < 0) throw new Error(`F37-R2 entity is outside the measured tenant: ${entityId}`);
  return index;
}

function deterministicValue(entityId: string, periodId: string, kind: 'principal' | 'buffer' | 'closing' | 'receipt'): string {
  const index = entityIndex(entityId);
  const month = periodIndex(periodId);
  const bases = { principal: 1_100_000_000, buffer: 5_100_000_000, closing: 3_100_000_000, receipt: 700_000_000 };
  const kindOffset = { principal: 101, buffer: 211, closing: 307, receipt: 401 };
  return String(bases[kind] + index * 100_000_003 + month * 1_000_003 + kindOffset[kind]);
}

const SEEDED_SOURCE_ENTITIES = [SEED_IDS.parent, SEED_IDS.unitA, SEED_IDS.unitB, SEED_IDS.unitC] as const;
const SEEDED_PRINCIPAL_BASES = ['101000001', '111000001', '121000001', '131000001'] as const;
const SEEDED_BUFFER_BASES = ['5500000000', '5000000000', '4800000000', '4600000000'] as const;
const SEEDED_FEBRUARY_CLOSINGS = ['4100000000', '4200000000', '4300000000', '4400000000'] as const;
const SEEDED_FEBRUARY_ADJUSTMENTS = ['11000000', '22000000', '33000000', '44000000'] as const;

function seededSourceEntityIndex(entityId: string): number {
  return (SEEDED_SOURCE_ENTITIES as readonly string[]).indexOf(entityId);
}

function expectedForecastValue(entityId: string, periodId: string, kind: 'principal' | 'buffer'): string {
  const sourceEntityIndex = seededSourceEntityIndex(entityId);
  if (sourceEntityIndex < 0) return deterministicValue(entityId, periodId, kind);
  const monthIndex = (F37_FORECAST_PERIODS as readonly string[]).indexOf(periodId);
  if (monthIndex < 0) throw new Error(`F37-R2 forecast period is outside the source contract: ${periodId}`);
  const base = Number(kind === 'principal' ? SEEDED_PRINCIPAL_BASES[sourceEntityIndex] : SEEDED_BUFFER_BASES[sourceEntityIndex]);
  const monthStep = kind === 'principal' ? 1_000_003 : 2_000_003;
  const entityStep = kind === 'principal' ? 1_009 : 1_013;
  return String(base + (monthIndex * monthStep) + (sourceEntityIndex * entityStep));
}

function expectedClosingDerivedValue(entityId: string, periodId: string): string {
  const sourceEntityIndex = seededSourceEntityIndex(entityId);
  if (periodId === SEED_IDS.months[1] && sourceEntityIndex >= 0) return SEEDED_FEBRUARY_CLOSINGS[sourceEntityIndex]!;
  return deterministicValue(entityId, periodId, 'closing');
}

function expectedClosingAdjustmentValue(entityId: string, periodId: string): string | null {
  const sourceEntityIndex = seededSourceEntityIndex(entityId);
  if (periodId !== SEED_IDS.months[1] || sourceEntityIndex < 0) return null;
  return SEEDED_FEBRUARY_ADJUSTMENTS[sourceEntityIndex]!;
}

function expectedClosingWholeCellValue(entityId: string, periodId: string): string {
  const derived = Number(expectedClosingDerivedValue(entityId, periodId));
  const adjustment = Number(expectedClosingAdjustmentValue(entityId, periodId) ?? 0);
  return String(derived + adjustment);
}

function expectedSourceValues(entityIds: readonly string[], basePeriods: readonly string[]): Map<string, string> {
  const expected = new Map<string, string>();
  for (const entityId of entityIds) {
    for (const periodId of F37_FORECAST_PERIODS) {
      expected.set(factCoordinateKey(entityId, periodId, SEED_IDS.indicators.cashLoanPrincipal, 'DERIVED', 'loan-principal', 'VND'), expectedForecastValue(entityId, periodId, 'principal'));
      expected.set(factCoordinateKey(entityId, periodId, SEED_IDS.indicators.cashMinBuffer, 'DERIVED', 'min-buffer', 'VND'), expectedForecastValue(entityId, periodId, 'buffer'));
    }
    for (const basePeriodId of basePeriods) {
      const priorPeriodId = priorPeriod(basePeriodId);
      expected.set(factCoordinateKey(entityId, priorPeriodId, SEED_IDS.indicators.cashClosing, 'DERIVED', 'closing-balance', 'VND'), expectedClosingDerivedValue(entityId, priorPeriodId));
      const adjustment = expectedClosingAdjustmentValue(entityId, priorPeriodId);
      if (adjustment !== null) expected.set(factCoordinateKey(entityId, priorPeriodId, SEED_IDS.indicators.cashClosing, 'ADJUSTMENT', 'late-closing-adjustment', 'VND'), adjustment);
      expected.set(factCoordinateKey(entityId, basePeriodId, SEED_IDS.indicators.cashOpening, 'INPUT', 'opening-balance', 'VND'), expectedClosingWholeCellValue(entityId, priorPeriodId));
      if (entityId === SEED_IDS.unitA && basePeriodId === SEED_IDS.months[MARCH_INDEX]) expected.set(factCoordinateKey(entityId, basePeriodId, SEED_IDS.indicators.cashOpening, 'ADJUSTMENT', 'legacy-coefficient', 'VND'), '0');
    }
  }
  return expected;
}

function factId(index: number): string {
  return `00000000-0000-4000-8000-${(0x0f7000 + index).toString(16).padStart(12, '0')}`;
}

function factCoordinateKey(entityId: string, periodId: string, indicatorId: string, sourceType: string, componentKey: string, currencyCode: string): string {
  return [entityId, periodId, indicatorId, sourceType, componentKey, currencyCode].join('|');
}

async function insertPilotSourceFacts(
  database: TideDatabase,
  entityIds: readonly string[],
  basePeriods: readonly string[],
): Promise<{ readonly directInsertCount: number; readonly expectedValues: ReadonlyMap<string, string> }> {
  const expectedValues = expectedSourceValues(entityIds, basePeriods);
  const rows: {
    fact_id: string;
    tenant_id: string;
    entity_id: string;
    period_id: string;
    indicator_id: string;
    scenario_id: string;
    dim_tuple_id: string;
    fiscal_year: number;
    source_type: 'DERIVED';
    component_key: string;
    value_num: string;
    currency_code: string;
    valid_from: Date;
    created_by: string;
    submission_id: null;
    snapshot_id: null;
    reason: string;
  }[] = [];
  const now = new Date();
  let index = 0;
  const existingClosing = await database.selectFrom('fact_current')
    .select(['entity_id', 'period_id', 'indicator_id', 'source_type', 'component_key', 'currency_code'])
    .where('tenant_id', '=', SEED_IDS.tenant)
    .where('indicator_id', '=', SEED_IDS.indicators.cashClosing)
    .where('source_type', '=', 'DERIVED')
    .where('component_key', '=', 'closing-balance')
    .execute();
  const existingClosingKeys = new Set(existingClosing.map((row) => factCoordinateKey(
    row.entity_id ?? '', row.period_id ?? '', row.indicator_id ?? '', row.source_type ?? '', row.component_key ?? '', row.currency_code ?? '',
  )));

  for (const entityId of entityIds) {
    for (const periodId of F37_FORECAST_PERIODS) {
      if (entityIndex(entityId) < 4) continue;
      for (const [indicatorId, componentKey, kind] of [
        [SEED_IDS.indicators.cashLoanPrincipal, 'loan-principal', 'principal'],
        [SEED_IDS.indicators.cashMinBuffer, 'min-buffer', 'buffer'],
      ] as const) {
        const value = deterministicValue(entityId, periodId, kind);
        rows.push({
          fact_id: factId(index++), tenant_id: SEED_IDS.tenant, entity_id: entityId, period_id: periodId,
          indicator_id: indicatorId, scenario_id: SEED_IDS.scenarioPlan, dim_tuple_id: SEED_IDS.emptyTuple,
          fiscal_year: 2026, source_type: 'DERIVED',
          component_key: componentKey, value_num: value, currency_code: 'VND', valid_from: now,
          created_by: 'f37-r2-measurement-source', submission_id: null, snapshot_id: null,
          reason: 'F37-R2 neutral measurement source fact.',
        });
        expectedValues.set(factCoordinateKey(entityId, periodId, indicatorId, 'DERIVED', componentKey, 'VND'), value);
      }
    }
    for (const basePeriodId of basePeriods) {
      const periodId = priorPeriod(basePeriodId);
      const key = factCoordinateKey(entityId, periodId, SEED_IDS.indicators.cashClosing, 'DERIVED', 'closing-balance', 'VND');
      if (existingClosingKeys.has(key)) continue;
      const value = deterministicValue(entityId, periodId, 'closing');
      rows.push({
        fact_id: factId(index++), tenant_id: SEED_IDS.tenant, entity_id: entityId, period_id: periodId,
        indicator_id: SEED_IDS.indicators.cashClosing, scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple, fiscal_year: 2026, source_type: 'DERIVED', component_key: 'closing-balance',
        value_num: value, currency_code: 'VND', valid_from: now, created_by: 'f37-r2-measurement-source',
        submission_id: null, snapshot_id: null, reason: 'F37-R2 neutral measurement prior closing fact.',
      });
      expectedValues.set(key, value);
    }
  }
  if (rows.length > 0) await database.insertInto('fact_value').values(rows).execute();
  return { directInsertCount: rows.length, expectedValues };
}

async function wholeCellValue(database: TideDatabase, entityId: string, periodId: string): Promise<string> {
  const rows = await database.selectFrom('fact_current')
    .select(['value_num', 'currency_code'])
    .where('tenant_id', '=', SEED_IDS.tenant).where('entity_id', '=', entityId).where('period_id', '=', periodId)
    .where('indicator_id', '=', SEED_IDS.indicators.cashClosing).where('scenario_id', '=', SEED_IDS.scenarioPlan)
    .where('dim_tuple_id', '=', SEED_IDS.emptyTuple).execute();
  if (rows.length === 0 || rows.some((row) => row.currency_code !== 'VND' || row.value_num === null)) {
    throw new Error(`F37-R2 B4 source coordinate is missing or has mixed currency for ${entityId}/${periodId}.`);
  }
  const value = rows.reduce((sum, row) => sum + Number(row.value_num), 0);
  if (!Number.isSafeInteger(value)) throw new Error(`F37-R2 B4 source value is not an exact integer for ${entityId}/${periodId}.`);
  return String(value);
}

async function loadOpeningBalances(database: TideDatabase, entityIds: readonly string[], basePeriods: readonly string[]): Promise<number> {
  const service = new OpeningBalanceLoaderService(new PostgresOpeningBalanceRepository(database));
  const recordedAt = new Date().toISOString();
  let count = 0;
  for (const periodId of basePeriods) {
    const entries = [];
    for (const entityId of entityIds) {
      entries.push({
        entityId, periodId, indicatorId: SEED_IDS.indicators.cashOpening, scenarioId: SEED_IDS.scenarioPlan,
        dimTupleId: SEED_IDS.emptyTuple, fiscalYear: 2026,
        value: await wholeCellValue(database, entityId, priorPeriod(periodId)), currencyCode: 'VND',
        validFrom: recordedAt, reason: 'F37-R2 neutral controlled opening balance load.',
      });
    }
    await service.load({ tenantId: SEED_IDS.tenant, actor: 'f37-r2-opening-loader', approvedBy: 'f37-r2-opening-approver', entries });
    count += entries.length;
  }
  return count;
}

function cashDraftCells(entityId: string, periodId: string): readonly { sheetName: string; cellRef: string; rawValue: string; valueType: 'NUMBER'; reason: string | null }[] {
  const index = entityIndex(entityId);
  const month = periodIndex(periodId);
  const cells: { sheetName: string; cellRef: string; rawValue: string; valueType: 'NUMBER'; reason: string | null }[] = [{
    sheetName: F37_CASH_SHEET, cellRef: 'B32', rawValue: '0', valueType: 'NUMBER', reason: `F37-R2 neutral adjustment ${index}-${month}.`,
  }];
  for (let offset = 0; offset < 6; offset += 1) {
    const column = String.fromCharCode('B'.charCodeAt(0) + offset);
    for (const row of [7, 8, 9, 10, 11, 15, 16, 20]) {
      cells.push({ sheetName: F37_CASH_SHEET, cellRef: `${column}${row}`, rawValue: String(1000 + index * 100 + month * 10 + offset + row), valueType: 'NUMBER', reason: null });
    }
  }
  return cells;
}

export function debtDraftCells(entityId: string, periodId: string): readonly { sheetName: string; cellRef: string; rawValue: string; valueType: 'NUMBER'; reason: null }[] {
  const index = entityIndex(entityId);
  const month = periodIndex(periodId);
  return Array.from({ length: 6 }, (_, offset) => ({
    sheetName: F37_DEBT_SHEET, cellRef: `${String.fromCharCode('B'.charCodeAt(0) + offset)}10`, rawValue: String(200 + index * 10 + month + offset), valueType: 'NUMBER' as const, reason: null,
  }));
}

function contextFor(entityId: string, roleCode = 'UNIT_APPROVER'): RequestContextProvider {
  return new RequestContextProvider({ tideContext: { tenantId: SEED_IDS.tenant, actor: { userId: `f37-r2-${entityId.slice(-4)}`, entityId }, roleCode } });
}

export function applicationFor(fixture: Pick<F37Fixture, 'repositoryFactory' | 'fileStore' | 'runtimeDatabase'>, entityId: string, roleCode = 'UNIT_APPROVER'): SubmissionApplicationService {
  return new SubmissionApplicationService(contextFor(entityId, roleCode), fixture.repositoryFactory, fixture.fileStore, createCalcEngine);
}

export async function prepareCashSubmission(fixture: Pick<F37Fixture, 'repositoryFactory' | 'fileStore' | 'runtimeDatabase'>, submission: F37IssuedSubmission): Promise<void> {
  const result = await applicationFor(fixture, submission.entityId).patch({ submissionId: submission.submissionId, cells: [...cashDraftCells(submission.entityId, submission.periodId)] });
  if (result.cells.length !== 49) throw new Error(`F37-R2 cash patch witness expected 49 cells, got ${result.cells.length}.`);
}

export async function prepareDebtSubmission(fixture: Pick<F37Fixture, 'repositoryFactory' | 'fileStore' | 'runtimeDatabase'>, submission: F37IssuedSubmission): Promise<void> {
  const result = await applicationFor(fixture, submission.entityId).patch({ submissionId: submission.submissionId, cells: [...debtDraftCells(submission.entityId, submission.periodId)] });
  if (result.cells.length !== 6) throw new Error(`F37-R2 debt patch witness expected 6 cells, got ${result.cells.length}.`);
}

async function approveSourceSubmission(fixture: Pick<F37Fixture, 'repositoryFactory' | 'fileStore' | 'runtimeDatabase'>, source: F37IssuedSubmission): Promise<void> {
  const application = applicationFor(fixture, source.entityId);
  await prepareCashSubmission(fixture, source);
  const submitted = await application.submit({ submissionId: source.submissionId, idempotencyKey: randomUUID(), comment: 'F37-R2 source approval.' });
  if (submitted.submission.state !== 'SUBMITTED') throw new Error('F37-R2 source submission did not reach SUBMITTED.');
  const underReview = await application.transition({ submissionId: source.submissionId, target: 'UNDER_REVIEW' });
  if (underReview.submission.state !== 'UNDER_REVIEW') throw new Error('F37-R2 source submission did not reach UNDER_REVIEW.');
  const approved = await application.approve({ submissionId: source.submissionId, comment: 'F37-R2 source approval.' });
  if (approved.submission.state !== 'APPROVED') throw new Error('F37-R2 source submission did not reach APPROVED.');
}

async function issuePeriods(database: TideDatabase, tvId: string, periods: readonly string[]): Promise<readonly F37IssuedSubmission[]> {
  const issuance = new PostgresIssuanceRepository(database);
  const rows: F37IssuedSubmission[] = [];
  for (const periodId of periods) {
    const result = await issuance.issue({ tvId, periodId, scenarioId: SEED_IDS.scenarioPlan, hvId: SEED_IDS.hierarchy, tenantId: SEED_IDS.tenant, actor: 'f37-r2-measurement-issuer', now: new Date() });
    rows.push(...result.issued.map((row) => ({ submissionId: row.submissionId, entityId: row.entityId, periodId, kind: row.kind, templateVersionId: tvId, versionNo: 1, isCurrent: true })));
  }
  return rows;
}

async function insertC1Receipts(database: TideDatabase, entityIds: readonly string[]): Promise<number> {
  // Capture the recording time after the source approval has completed and
  // immediately before this insert. It remains behind the first
  // materialisation watermark while deterministically superseding the
  // approval's earlier receipt write on the same coordinate.
  const recordedAt = new Date();
  const rows = entityIds.map((entityId, index) => ({
    fact_id: factId(20_000 + index), tenant_id: SEED_IDS.tenant, entity_id: entityId, period_id: SEED_IDS.months[MARCH_INDEX]!, indicator_id: SEED_IDS.indicators.cashReceipts, scenario_id: SEED_IDS.scenarioPlan, dim_tuple_id: SEED_IDS.emptyTuple, fiscal_year: 2026, source_type: 'INPUT' as const, component_key: 'receipts', value_num: deterministicValue(entityId, SEED_IDS.months[MARCH_INDEX]!, 'receipt'), currency_code: 'VND', valid_from: recordedAt, created_by: 'f37-r2-measurement-receipt-source', submission_id: null, snapshot_id: null, reason: 'F37-R2 neutral child receipt witness.',
  }));
  await database.insertInto('fact_value').values(rows).execute();
  return rows.length;
}

async function assertEntityAndPeriodIdentity(database: TideDatabase, selectedPeriodIds: readonly string[]): Promise<{ readonly entityIdentitySha256: string; readonly edgeIdentitySha256: string; readonly periodIdentitySha256: string; readonly periodCount: number }> {
  const entities = await database.selectFrom('entity').select(['entity_id', 'entity_type']).where('tenant_id', '=', SEED_IDS.tenant).orderBy('entity_id').execute();
  const parents = entities.filter((row) => row.entity_type === 'PARENT');
  const members = entities.filter((row) => row.entity_type === 'MEMBER_UNIT');
  if (entities.length !== F37_ENTITY_TOTAL || parents.length !== 1 || members.length !== 17) throw new Error(`F37-R2 fixture entity identity mismatch: observed ${entities.length}/${parents.length}/${members.length}, expected 18/1/17.`);
  const edges = await database.selectFrom('entity_edge').select(['hv_id', 'child_entity_id', 'parent_entity_id', 'tenant_id']).where('tenant_id', '=', SEED_IDS.tenant).where('hv_id', '=', SEED_IDS.hierarchy).orderBy('child_entity_id').execute();
  if (edges.length !== F37_DIRECT_EDGE_TOTAL || edges.some((row) => row.parent_entity_id !== SEED_IDS.parent)) throw new Error(`F37-R2 direct hierarchy identity mismatch: observed ${edges.length}, expected 17.`);
  const expectedPeriodIds = [...new Set([...selectedPeriodIds, ...F37_FORECAST_PERIODS])];
  const periods = await database.selectFrom('period').select(['period_id', 'code', 'grain']).where('tenant_id', '=', SEED_IDS.tenant).where('period_id', 'in', expectedPeriodIds).orderBy('period_id').execute();
  if (periods.length !== expectedPeriodIds.length || periods.some((row) => row.grain !== 'MONTH' || !/^2026-(0[1-9]|1[0-2])$/.test(row.code) || row.code !== `2026-${String(periodIndex(row.period_id) + 1).padStart(2, '0')}`)) throw new Error('F37-R2 selected or forecast period identity is not the expected 2026 MONTH set.');
  const periodCount = await database.selectFrom('period').select(({ fn }) => fn.countAll<number>().as('count')).where('tenant_id', '=', SEED_IDS.tenant).executeTakeFirstOrThrow();
  return { entityIdentitySha256: canonicalSha256(entities.map((row) => ({ id: row.entity_id, type: row.entity_type }))), edgeIdentitySha256: canonicalSha256(edges.map((row) => ({ hv: row.hv_id, child: row.child_entity_id, parent: row.parent_entity_id, tenant: row.tenant_id }))), periodIdentitySha256: canonicalSha256(periods.filter((row) => selectedPeriodIds.includes(row.period_id))), periodCount: Number(periodCount.count) };
}

async function assertLiveSourceCoordinates(database: TideDatabase, entityIds: readonly string[], basePeriods: readonly string[], expectedValues: ReadonlyMap<string, string>, receiptCount: number, directInsertCount: number, openingLoadCount: number): Promise<F37SourceManifest> {
  const selectBase = database.selectFrom('fact_current').select(['tenant_id', 'entity_id', 'period_id', 'indicator_id', 'scenario_id', 'dim_tuple_id', 'source_type', 'component_key', 'currency_code', 'value_num', 'is_void']).where('tenant_id', '=', SEED_IDS.tenant).where('entity_id', 'in', entityIds);
  const forecastRows = await selectBase.where('period_id', 'in', F37_FORECAST_PERIODS).where('indicator_id', 'in', [SEED_IDS.indicators.cashLoanPrincipal, SEED_IDS.indicators.cashMinBuffer]).execute();
  const closingPeriods = basePeriods.map(priorPeriod);
  const closingRows = await database.selectFrom('fact_current').select(['tenant_id', 'entity_id', 'period_id', 'indicator_id', 'scenario_id', 'dim_tuple_id', 'source_type', 'component_key', 'currency_code', 'value_num', 'is_void']).where('tenant_id', '=', SEED_IDS.tenant).where('entity_id', 'in', entityIds).where('period_id', 'in', closingPeriods).where('indicator_id', '=', SEED_IDS.indicators.cashClosing).execute();
  const openingRows = await database.selectFrom('fact_current').select(['tenant_id', 'entity_id', 'period_id', 'indicator_id', 'scenario_id', 'dim_tuple_id', 'source_type', 'component_key', 'currency_code', 'value_num', 'is_void']).where('tenant_id', '=', SEED_IDS.tenant).where('entity_id', 'in', entityIds).where('period_id', 'in', basePeriods).where('indicator_id', '=', SEED_IDS.indicators.cashOpening).execute();
  const receiptRows = receiptCount === 0 ? [] : await database.selectFrom('fact_current').select(['tenant_id', 'entity_id', 'period_id', 'indicator_id', 'scenario_id', 'dim_tuple_id', 'source_type', 'component_key', 'currency_code', 'value_num', 'is_void']).where('tenant_id', '=', SEED_IDS.tenant).where('entity_id', 'in', measurementMemberEntityIds()).where('period_id', '=', SEED_IDS.months[MARCH_INDEX]!).where('indicator_id', '=', SEED_IDS.indicators.cashReceipts).where('component_key', '=', 'receipts').execute();
  const allRows = [...forecastRows, ...closingRows, ...openingRows, ...receiptRows];
  const expectedLocked = entityIds.length * F37_FORECAST_PERIODS.length * 2;
  const expectedClosing = entityIds.length * closingPeriods.length;
  const expectedOpening = entityIds.length * basePeriods.length;
  if (forecastRows.length !== expectedLocked || closingRows.length < expectedClosing || openingRows.length < expectedOpening || receiptRows.length !== receiptCount) throw new Error(`F37-R2 source-coordinate identity mismatch: locked=${forecastRows.length}/${expectedLocked}, closing=${closingRows.length}/${expectedClosing}, opening=${openingRows.length}/${expectedOpening}, receipts=${receiptRows.length}/${receiptCount}.`);
  const allCoordinateKeys = allRows.map((row) => factCoordinateKey(row.entity_id ?? '', row.period_id ?? '', row.indicator_id ?? '', row.source_type ?? '', row.component_key ?? '', row.currency_code ?? ''));
  if (new Set(allCoordinateKeys).size !== allCoordinateKeys.length) throw new Error('F37-R2 source-coordinate identity contains a duplicate live coordinate.');
  const expectedForecastKeys = new Set(entityIds.flatMap((entityId) => F37_FORECAST_PERIODS.flatMap((periodId) => [
    factCoordinateKey(entityId, periodId, SEED_IDS.indicators.cashLoanPrincipal, 'DERIVED', 'loan-principal', 'VND'),
    factCoordinateKey(entityId, periodId, SEED_IDS.indicators.cashMinBuffer, 'DERIVED', 'min-buffer', 'VND'),
  ])));
  const actualForecastKeys = new Set(forecastRows.map((row) => factCoordinateKey(row.entity_id ?? '', row.period_id ?? '', row.indicator_id ?? '', row.source_type ?? '', row.component_key ?? '', row.currency_code ?? '')));
  if ([...expectedForecastKeys].some((key) => !actualForecastKeys.has(key))) throw new Error('F37-R2 source-coordinate identity is missing a locked forecast coordinate.');
  const expectedOpeningKeys = new Set(entityIds.flatMap((entityId) => basePeriods.map((periodId) => factCoordinateKey(entityId, periodId, SEED_IDS.indicators.cashOpening, 'INPUT', 'opening-balance', 'VND'))));
  const actualOpeningKeys = new Set(openingRows.map((row) => factCoordinateKey(row.entity_id ?? '', row.period_id ?? '', row.indicator_id ?? '', row.source_type ?? '', row.component_key ?? '', row.currency_code ?? '')));
  if ([...expectedOpeningKeys].some((key) => !actualOpeningKeys.has(key))) throw new Error('F37-R2 source-coordinate identity is missing a controlled opening coordinate.');
  for (const row of allRows) {
    if (row.tenant_id !== SEED_IDS.tenant || row.scenario_id !== SEED_IDS.scenarioPlan || row.dim_tuple_id !== SEED_IDS.emptyTuple || row.currency_code !== 'VND' || row.is_void !== false || row.value_num === null) throw new Error('F37-R2 source row has invalid tenant, scenario, tuple, currency, void or value state.');
    const key = factCoordinateKey(row.entity_id ?? '', row.period_id ?? '', row.indicator_id ?? '', row.source_type ?? '', row.component_key ?? '', row.currency_code ?? '');
    const expected = expectedValues.get(key);
    if (expected === undefined) throw new Error(`F37-R2 source value contract is missing at ${row.entity_id}/${row.period_id}/${row.component_key}.`);
    if (Number(row.value_num) !== Number(expected)) throw new Error(`F37-R2 source value identity mismatch at ${row.entity_id}/${row.period_id}/${row.component_key}.`);
  }
  const currentComponents = new Map<string, string[]>();
  for (const row of allRows) {
    const key = [row.entity_id, row.period_id, row.indicator_id].join('|');
    const list = currentComponents.get(key) ?? [];
    list.push(`${row.source_type}:${row.component_key}:${row.currency_code}`);
    currentComponents.set(key, list);
  }
  for (const entityId of entityIds) {
    for (const periodId of closingPeriods) {
      const key = [entityId, periodId, SEED_IDS.indicators.cashClosing].join('|');
      const expected = ['DERIVED:closing-balance:VND', ...(entityIndex(entityId) < 4 && periodId === SEED_IDS.months[1] ? ['ADJUSTMENT:late-closing-adjustment:VND'] : [])].sort();
      const actual = [...(currentComponents.get(key) ?? [])].sort();
      if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`F37-R2 closing component set mismatch at ${key}.`);
    }
  }
  const coordinateRows = allRows.map((row) => ({ entityId: row.entity_id, periodId: row.period_id, indicatorId: row.indicator_id, sourceType: row.source_type, componentKey: row.component_key, currencyCode: row.currency_code })).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  const valueWitness = allRows.map((row) => ({ entityId: row.entity_id, periodId: row.period_id, indicatorId: row.indicator_id, sourceType: row.source_type, componentKey: row.component_key, currencyCode: row.currency_code, value: row.value_num })).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  return { lockedCoordinateCount: expectedLocked, openingCoordinateCount: expectedOpening, receiptCoordinateCount: receiptCount, liveRowCount: allRows.length, expectedComponentSetSha256: canonicalSha256([...currentComponents.entries()].map(([key, values]) => ({ key, values: [...values].sort() })).sort((left, right) => left.key.localeCompare(right.key))), coordinateSha256: canonicalSha256(coordinateRows), valueWitnessSha256: canonicalSha256(valueWitness), directInsertCount, openingLoadCount, reconciliationCoordinateCount: expectedOpening };
}

async function prepareStatistics(database: TideDatabase, state: F37StatisticsState): Promise<DatabaseMeasurementManifest> {
  for (const relation of ['tenant', 'entity', 'period', 'indicator', 'fact_value']) await sql.raw(`ANALYZE ${relation}`).execute(database);
  if (state === 'five-tables-plus-edge-analysed') await sql.raw('ANALYZE entity_edge').execute(database);
  const manifest = await captureDatabaseMeasurementManifest(database);
  const expectedRelations = [...STATISTIC_RELATIONS].sort();
  const actualRelations = manifest.relationStatistics.map((row) => row.relation).sort();
  if (JSON.stringify(actualRelations) !== JSON.stringify(expectedRelations)) throw new Error('F37-R2 statistics manifest relation set is incomplete.');
  const required = ['tenant', 'entity', 'period', 'indicator', 'fact_value'].map((relation) => manifest.relationStatistics.find((row) => row.relation === relation));
  if (required.some((row) => row === undefined || row.lastAnalyze === null || (row.lastAutoanalyze !== null && row.lastAnalyze.getTime() < row.lastAutoanalyze.getTime()))) throw new Error('F37-R2 five-table statistics witness is invalid.');
  const edge = manifest.relationStatistics.find((row) => row.relation === 'entity_edge');
  if (!edge) throw new Error('F37-R2 entity_edge statistics witness is missing.');
  if (state === 'five-tables-analysed-edge-unanalysed' && (edge.lastAnalyze !== null || edge.lastAutoanalyze !== null)) throw new Error('F37-R2 unanalysed entity_edge witness is invalid.');
  if (state === 'five-tables-plus-edge-analysed' && (edge.lastAnalyze === null || edge.lastAutoanalyze !== null)) throw new Error('F37-R2 analysed entity_edge witness is invalid.');
  return manifest;
}

async function runtimeIdentity(ownerDatabase: TideDatabase, runtimeDatabase: TideDatabase, queueExpected: boolean): Promise<F37RuntimeIdentity> {
  const runtime = await sql<{ readonly current_user: string; readonly current_database: string; readonly application_name: string }>`SELECT current_user, current_database(), current_setting('application_name') AS application_name`.execute(runtimeDatabase);
  const membership = await sql<{ readonly member: boolean }>`SELECT EXISTS (SELECT 1 FROM pg_auth_members member_link JOIN pg_roles member_role ON member_role.oid = member_link.member JOIN pg_roles parent_role ON parent_role.oid = member_link.roleid WHERE member_role.rolname = 'tide_runtime' AND parent_role.rolname = 'tide_app') AS member`.execute(ownerDatabase);
  const pgboss = await sql<{ readonly version: number | null; readonly queue_count: number }>`SELECT (SELECT version::int FROM pgboss.version LIMIT 1) AS version, (SELECT count(*)::int FROM pgboss.queue WHERE name = ${SUBMIT_QUEUE_NAME}) AS queue_count`.execute(ownerDatabase);
  const observer = await sql<{ readonly foreign_database: number; readonly foreign_role: number }>`SELECT count(*) FILTER (WHERE datname <> current_database())::int AS foreign_database, count(*) FILTER (WHERE usename <> 'tide_runtime' AND query ILIKE '%WITH RECURSIVE%' AND query ILIKE '%request_methods%' AND query ILIKE '%entity_scope%')::int AS foreign_role FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND state = 'active' AND query ILIKE '%WITH RECURSIVE%' AND query ILIKE '%request_methods%' AND query ILIKE '%entity_scope%'`.execute(ownerDatabase);
  const identity: F37RuntimeIdentity = { runtimeCurrentUser: runtime.rows[0]?.current_user ?? 'unknown', runtimeDatabase: runtime.rows[0]?.current_database ?? 'unknown', runtimeApplicationName: runtime.rows[0]?.application_name ?? 'unknown', runtimeRoleIsMemberOfTideApp: Boolean(membership.rows[0]?.member), pgBossVersion: pgboss.rows[0]?.version === null || pgboss.rows[0]?.version === undefined ? null : Number(pgboss.rows[0].version), submitQueueExists: Number(pgboss.rows[0]?.queue_count ?? 0) === 1, observerForeignDatabaseSessions: Number(observer.rows[0]?.foreign_database ?? 0), observerForeignRoleSessions: Number(observer.rows[0]?.foreign_role ?? 0), idleActiveResolverSessions: await captureActiveResolverSessions(ownerDatabase) };
  if (identity.runtimeCurrentUser !== 'tide_runtime' || !identity.runtimeRoleIsMemberOfTideApp || (queueExpected && (identity.pgBossVersion !== 37 || !identity.submitQueueExists)) || identity.observerForeignDatabaseSessions !== 0 || identity.observerForeignRoleSessions !== 0 || identity.idleActiveResolverSessions !== 0) throw new Error(`F37-R2 runtime identity witness is invalid: ${JSON.stringify({ ...identity, queueExpected })}`);
  return identity;
}

async function assertCounts(database: TideDatabase, selectedPeriodIds: readonly string[], cashflowSubmissions: readonly F37IssuedSubmission[], debtSubmissions: readonly F37IssuedSubmission[]): Promise<{ readonly submissionCount: number; readonly submissionCoordinateSha256: string }> {
  const rows = await database.selectFrom('submission').select(['submission_id', 'tv_id', 'entity_id', 'period_id', 'kind', 'version_no', 'supersedes_id', 'is_current', 'state']).where('tenant_id', '=', SEED_IDS.tenant).where('period_id', 'in', selectedPeriodIds).execute();
  const expected = cashflowSubmissions.length + debtSubmissions.length;
  if (rows.length !== expected) throw new Error(`F37-R2 submission count mismatch: observed ${rows.length}, expected ${expected}.`);
  return { submissionCount: rows.length, submissionCoordinateSha256: canonicalSha256(rows.map((row) => ({ template: row.tv_id, entity: row.entity_id, period: row.period_id, kind: row.kind, version: row.version_no, current: row.is_current, supersedes: row.supersedes_id })).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)))) };
}

export async function createF37Fixture(
  cell: F37Cell,
  state: F37StatisticsState,
  maxConnections = 10,
  submitMaxConcurrentRecalculations = 2,
  drainConfiguration?: SubmitQueueDrainConfiguration,
): Promise<F37Fixture> {
  const testDatabase = await createTestDatabase();
  let runtimeDatabase: TideDatabase | undefined;
  let queue: SubmissionSubmitQueueService | undefined;
  const queueExpected = cell !== 'c1-detail';
  try {
    const ownerDatabase = testDatabase.database;
    const fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(ownerDatabase, fileStore);
    await publishDebtPlanWorkbook(ownerDatabase, fileStore);
    await addMeasurementEntities(ownerDatabase, F37_EXTRA_ENTITY_COUNT);
    const measuredEntityIds = allMeasurementEntityIds();
    const measuredMemberEntityIds = measurementMemberEntityIds();
    const selectedPeriodIds = periodsForSource(cell);
    const identity = await assertEntityAndPeriodIdentity(ownerDatabase, selectedPeriodIds);
    const runtimeUrl = runtimeConnectionString(testDatabase.connectionString, `f37-r2-app-${cell}`);
    const queueUrl = runtimeConnectionString(testDatabase.connectionString, 'pgboss');
    await provisionPgBoss(testDatabase.connectionString, queueUrl);
    runtimeDatabase = createF37RuntimeDatabase(testDatabase.connectionString, `f37-r2-app-${cell}`, maxConnections);
    const sourceInsert = await insertPilotSourceFacts(ownerDatabase, measuredEntityIds, selectedPeriodIds);
    const expectedValues = new Map(sourceInsert.expectedValues);
    const openingLoadCount = await loadOpeningBalances(ownerDatabase, measuredEntityIds, selectedPeriodIds);
    let cashflowSubmissions: readonly F37IssuedSubmission[] = [];
    let debtSubmissions: readonly F37IssuedSubmission[] = [];
    if (cell === 'c1-detail') {
      cashflowSubmissions = await issuePeriods(runtimeDatabase, SEED_IDS.templateVersion, selectedPeriodIds);
      debtSubmissions = await issuePeriods(runtimeDatabase, SEED_IDS.debtTemplateVersion, selectedPeriodIds);
    } else {
      cashflowSubmissions = await issuePeriods(runtimeDatabase, SEED_IDS.templateVersion, selectedPeriodIds);
    }
    const source = cashflowSubmissions.find((row) => row.entityId === SEED_IDS.unitA && row.periodId === SEED_IDS.months[MARCH_INDEX] && row.kind === 'UNIT');
    let receiptCount = 0;
    if (cell === 'c1-detail') {
      if (!source) throw new Error('F37-R2 C1 source submission was not issued.');
      await approveSourceSubmission({ repositoryFactory: new PostgresSubmissionRepositoryFactory(runtimeDatabase), fileStore, runtimeDatabase }, source);
      receiptCount = await insertC1Receipts(ownerDatabase, measuredMemberEntityIds);
      for (const entityId of measuredMemberEntityIds) expectedValues.set(factCoordinateKey(entityId, SEED_IDS.months[MARCH_INDEX]!, SEED_IDS.indicators.cashReceipts, 'INPUT', 'receipts', 'VND'), deterministicValue(entityId, SEED_IDS.months[MARCH_INDEX]!, 'receipt'));
    }
    const cashflowRepository = PostgresBindingRepository.fromDatabase(runtimeDatabase, SEED_IDS.tenant);
    const cashflowBindings = await cashflowRepository.getBindings(SEED_IDS.templateVersion, SEED_IDS.tenant);
    const debtBindings = await cashflowRepository.getBindings(SEED_IDS.debtTemplateVersion, SEED_IDS.tenant);
    if (cashflowBindings.length !== F37_CASH_BINDING_COUNT || debtBindings.length === 0) throw new Error(`F37-R2 binding identity mismatch: ${cashflowBindings.length}/${debtBindings.length}.`);
    const repositoryFactory = new PostgresSubmissionRepositoryFactory(runtimeDatabase);
    const limiter = new SubmitRecalculationLimiter(submitMaxConcurrentRecalculations);
    const processor = new SubmissionSubmitProcessorService(repositoryFactory, fileStore, createCalcEngine);
    const logger = new SilentMeasurementLogger();
    queue = new SubmissionSubmitQueueService(
      queueUrl,
      processor,
      repositoryFactory,
      limiter,
      logger,
      drainConfiguration ?? { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      maxConnections,
    );
    if (queueExpected) await queue.start();
    const coordinator = new SubmissionSubmitCoordinatorService(repositoryFactory, fileStore, createCalcEngine, processor, queue, limiter, 15_000, logger);
    const sourceManifest = await assertLiveSourceCoordinates(ownerDatabase, measuredEntityIds, selectedPeriodIds, expectedValues, receiptCount, sourceInsert.directInsertCount, openingLoadCount);
    const counts = await assertCounts(ownerDatabase, selectedPeriodIds, cashflowSubmissions, debtSubmissions);
    const selectedPeriods = (await ownerDatabase.selectFrom('period').select(['period_id', 'code', 'grain']).where('tenant_id', '=', SEED_IDS.tenant).where('period_id', 'in', selectedPeriodIds).orderBy('period_id').execute()).map((row) => ({ periodId: row.period_id, code: row.code, grain: row.grain }));
    const fixtureManifest: F37FixtureManifest = { entityCount: F37_ENTITY_TOTAL, parentCount: 1, memberUnitCount: 17, directEdgeCount: F37_DIRECT_EDGE_TOTAL, periodCount: identity.periodCount, selectedPeriods, entityIdentitySha256: identity.entityIdentitySha256, edgeIdentitySha256: identity.edgeIdentitySha256, periodIdentitySha256: identity.periodIdentitySha256, templateVersionIds: { cashflow: SEED_IDS.templateVersion, debtPlan: SEED_IDS.debtTemplateVersion }, bindingCounts: { cashflow: cashflowBindings.length, debtPlan: debtBindings.length }, submissionCount: counts.submissionCount, submissionCoordinateSha256: counts.submissionCoordinateSha256 };
    const runtimeWitness = await runtimeIdentity(ownerDatabase, runtimeDatabase, queueExpected);
    const workloadSubmissions = cell === 'c2-single-submit'
      ? selectedPeriodIds.flatMap((periodId) => cashflowSubmissions.filter((row) => row.kind === 'UNIT' && row.periodId === periodId && neutralMemberEntityIds(11).includes(row.entityId))).sort((left, right) => `${left.periodId}${left.entityId}`.localeCompare(`${right.periodId}${right.entityId}`))
      : cell === 'c3-five-way'
        ? selectedPeriodIds.flatMap((periodId) => cashflowSubmissions.filter((row) => row.kind === 'UNIT' && row.periodId === periodId && neutralMemberEntityIds(5).includes(row.entityId))).sort((left, right) => `${left.periodId}${left.entityId}`.localeCompare(`${right.periodId}${right.entityId}`))
        : cell === 'c4-stress'
          ? cashflowSubmissions.filter((row) => row.kind === 'UNIT' && row.periodId === SEED_IDS.months[MARCH_INDEX] && measuredMemberEntityIds.includes(row.entityId)).sort((left, right) => left.entityId.localeCompare(right.entityId))
          : [];
    let stopped = false;
    const stopQueue = async (): Promise<void> => {
      if (stopped) return;
      stopped = true;
      if (queueExpected) await queue!.onApplicationShutdown();
    };
    const statisticsManifest = await prepareStatistics(ownerDatabase, state);
    return { cell, statisticsState: state, testDatabase, ownerDatabase, runtimeDatabase, runtimeConnectionString: runtimeUrl, queueConnectionString: queueUrl, fileStore, repositoryFactory, cashflowSubmissions, debtSubmissions, workloadSubmissions, measuredEntityIds, measuredMemberEntityIds, selectedPeriodIds, cashflowBindings, debtBindings, fixtureManifest, sourceManifest, statisticsManifest, runtimeIdentity: runtimeWitness, limiter, processor, queue, coordinator, stopQueue, async close(): Promise<void> { await stopQueue(); await runtimeDatabase!.destroy(); await testDatabase.cleanup(); } };
  } catch (error) {
    if (queue) await queue.onApplicationShutdown().catch(() => undefined);
    if (runtimeDatabase) await runtimeDatabase.destroy().catch(() => undefined);
    await testDatabase.cleanup().catch(() => undefined);
    throw error;
  }
}

export async function captureActiveResolverSessions(database: TideDatabase): Promise<number> {
  const result = await sql<{ readonly count: number }>`SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname = current_database() AND usename = 'tide_runtime' AND state = 'active' AND pid <> pg_backend_pid() AND query ILIKE '%WITH RECURSIVE%' AND query ILIKE '%request_methods%' AND query ILIKE '%entity_scope%'`.execute(database);
  return Number(result.rows[0]?.count ?? 0);
}

export async function captureQueueSnapshot(database: TideDatabase): Promise<F37QueueSnapshot> {
  const [jobs, activeResolverSessions] = await Promise.all([
    sql<{ readonly created: number; readonly retry: number; readonly active: number }>`SELECT count(*) FILTER (WHERE state = 'created')::int AS created, count(*) FILTER (WHERE state = 'retry')::int AS retry, count(*) FILTER (WHERE state = 'active')::int AS active FROM pgboss.job WHERE name = ${SUBMIT_QUEUE_NAME}`.execute(database),
    captureActiveResolverSessions(database),
  ]);
  return { created: Number(jobs.rows[0]?.created ?? 0), retry: Number(jobs.rows[0]?.retry ?? 0), active: Number(jobs.rows[0]?.active ?? 0), activeResolverSessions };
}

export async function captureJobWitness(database: TideDatabase, id: string): Promise<F37JobWitness> {
  const result = await sql<{ readonly state: string; readonly output_code: string | null }>`SELECT state::text AS state, CASE WHEN jsonb_typeof(output) = 'object' THEN output->>'code' ELSE NULL END AS output_code FROM pgboss.job WHERE name = ${SUBMIT_QUEUE_NAME} AND id = ${id}::uuid LIMIT 1`.execute(database);
  const row = result.rows[0];
  return row ? { exists: true, state: row.state, outputCode: row.output_code } : { exists: false, state: null, outputCode: null };
}

export function isTerminalJobState(state: string | null): boolean { return state !== null && (F37_TERMINAL_JOB_STATES as readonly string[]).includes(state); }
export function isLiveJobState(state: string | null): boolean { return state !== null && (F37_QUEUE_STATES as readonly string[]).includes(state); }
export function wait(milliseconds: number): Promise<void> { return new Promise((resolve) => setTimeout(resolve, milliseconds)); }
export function submissionIdForEntity(submissions: readonly F37IssuedSubmission[], entityId: string, periodId: string, templateVersionId?: string): F37IssuedSubmission | undefined { return submissions.find((row) => row.entityId === entityId && row.periodId === periodId && row.kind === 'UNIT' && (templateVersionId === undefined || row.templateVersionId === templateVersionId)); }

export async function assertCurrentSubmissionWorkload(fixture: Pick<F37Fixture, 'runtimeDatabase' | 'measuredMemberEntityIds'>, submissions: readonly F37IssuedSubmission[], seenCoordinates: ReadonlySet<string>): Promise<void> {
  if (submissions.length === 0) throw new Error('F37-R2 submit workload is empty.');
  const rows = await fixture.runtimeDatabase.selectFrom('submission').select(['submission_id', 'entity_id', 'period_id', 'tv_id', 'scenario_id', 'kind', 'version_no', 'supersedes_id', 'is_current', 'state']).where('tenant_id', '=', SEED_IDS.tenant).where('submission_id', 'in', submissions.map((row) => row.submissionId)).execute();
  if (rows.length !== submissions.length) throw new Error('F37-R2 current-submission workload row disappeared.');
  const edges = new Set((await fixture.runtimeDatabase.selectFrom('entity_edge').select('child_entity_id').where('tenant_id', '=', SEED_IDS.tenant).where('hv_id', '=', SEED_IDS.hierarchy).execute()).map((row) => row.child_entity_id));
  const coordinates = new Set<string>();
  for (const row of rows) {
    if (row.state !== 'DRAFT' || !row.is_current || row.version_no !== 1 || row.supersedes_id !== null || row.kind !== 'UNIT' || !edges.has(row.entity_id)) throw new Error(`F37-R2 submit workload identity invalid for ${row.submission_id}.`);
    const coordinate = `${row.tv_id}|${row.entity_id}|${row.period_id}|${row.scenario_id}|${row.kind}`;
    if (coordinates.has(coordinate) || seenCoordinates.has(coordinate)) throw new Error(`F37-R2 duplicate submit coordinate: ${coordinate}.`);
    coordinates.add(coordinate);
    if (!fixture.measuredMemberEntityIds.includes(row.entity_id)) throw new Error(`F37-R2 submit actor entity is not a measured member: ${row.entity_id}.`);
    const expectedActorEntityId = submissions.find((submission) => submission.submissionId === row.submission_id)?.entityId;
    if (expectedActorEntityId !== row.entity_id) throw new Error(`F37-R2 submit actor identity mismatch for ${row.submission_id}.`);
    const currentAtCoordinate = await fixture.runtimeDatabase.selectFrom('submission')
      .select(['submission_id'])
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('tv_id', '=', row.tv_id)
      .where('entity_id', '=', row.entity_id)
      .where('period_id', '=', row.period_id)
      .where('scenario_id', '=', row.scenario_id)
      .where('kind', '=', row.kind)
      .where('is_current', '=', true)
      .execute();
    if (currentAtCoordinate.length !== 1 || currentAtCoordinate[0]?.submission_id !== row.submission_id) throw new Error(`F37-R2 duplicate current submit coordinate: ${coordinate}.`);
  }
}

export async function assertC1DetailWorkload(fixture: Pick<F37Fixture, 'runtimeDatabase'>, cashflow: F37IssuedSubmission, debtPlan: F37IssuedSubmission): Promise<readonly F37WorkloadRow[]> {
  const rowsFromDatabase = await fixture.runtimeDatabase.selectFrom('submission')
    .select(['submission_id', 'entity_id', 'period_id', 'tv_id', 'state', 'is_current', 'version_no', 'supersedes_id', 'kind'])
    .where('tenant_id', '=', SEED_IDS.tenant)
    .where('submission_id', 'in', [cashflow.submissionId, debtPlan.submissionId])
    .orderBy('submission_id')
    .execute();
  const rows: F37WorkloadRow[] = rowsFromDatabase.map((row) => ({
    submissionId: row.submission_id,
    entityId: row.entity_id,
    periodId: row.period_id,
    templateVersionId: row.tv_id,
    state: row.state,
    isCurrent: row.is_current,
    versionNo: row.version_no,
    supersedesId: row.supersedes_id,
    kind: row.kind,
    coordinate: `${row.tv_id}|${row.entity_id}|${row.period_id}|${SEED_IDS.scenarioPlan}|${row.kind}`,
  }));
  const validity = verifyDetailSubmissionWorkload(rows, {
    cashflowTemplateVersionId: SEED_IDS.templateVersion,
    debtPlanTemplateVersionId: SEED_IDS.debtTemplateVersion,
    parentEntityId: SEED_IDS.parent,
    memberEntityId: SEED_IDS.unitA,
    marchPeriodId: SEED_IDS.months[MARCH_INDEX]!,
  } satisfies F37DetailWorkloadExpectation);
  if (!validity.valid) throw new Error(`F37-R2 C1 detail workload invalid: ${validity.reasons.join(',')}.`);
  for (const row of rows) {
    const current = await fixture.runtimeDatabase.selectFrom('submission')
      .select(['submission_id'])
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('tv_id', '=', row.templateVersionId)
      .where('entity_id', '=', row.entityId)
      .where('period_id', '=', row.periodId)
      .where('scenario_id', '=', SEED_IDS.scenarioPlan)
      .where('kind', '=', row.kind)
      .where('is_current', '=', true)
      .execute();
    if (current.length !== 1 || current[0]?.submission_id !== row.submissionId) throw new Error(`F37-R2 C1 detail current coordinate invalid: ${row.coordinate}.`);
  }
  return rows;
}

export function submitJobFor(submission: F37IssuedSubmission, idempotencyKey: string): SubmissionSubmitJob { return { tenantId: SEED_IDS.tenant, submissionId: submission.submissionId, actor: { userId: `f37-r2-submit-${submission.entityId.slice(-4)}`, entityId: submission.entityId }, comment: 'F37-R2 neutral submit measurement.', idempotencyKey }; }
