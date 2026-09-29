import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { SEED_IDS, type TideDatabase } from '@tide/db';
import { cellKey, createCalcEngine, type CellValue } from '@tide/calc-engine';
import { CompiledQuery, sql } from 'kysely';
import { describe, expect, it } from 'vitest';

import { BindingService } from '../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import type { BindingDeclaration, BindingRecord, BindingResolution, PublishWorkbookDocument } from '../src/binding/types';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { PostgresIssuanceRepository } from '../src/data/issuance.repository';
import { PostgresSubmissionRepositoryFactory } from '../src/data/submission.repository';
import { publishDemoWorkbook } from '../src/demo/publish';
import { RequestContextProvider } from '../src/http/request-context';
import { SubmissionApplicationService } from '../src/submission/application.service';
import { SubmissionCommitError } from '../src/submission/commit.service';
import type { SubmissionRepositoryFactory } from '../src/submission/types';
import {
  canonicalBindingIdAliases,
  canonicalJson,
  canonicalResolution,
  canonicalResolverBindingPayload,
  canonicalSha256,
  captureCompiledResolution,
  sha256,
  type ResolveBindingsInput,
} from './measurements/resolve-bindings.measurement-support';
import { addMeasurementEntities } from './measurements/resolve-bindings.f33-fixtures';
import { createTestDatabase } from './support/test-database';

const BASELINE_DIRECTORY = path.resolve(__dirname, '../../../founder docs/F43-baseline');
const SOURCE_REVISION = 'ff9f95b';
const SHEET = 'F43_RESOLVER';
const FIXED_NOW = new Date('2026-12-31T23:59:59.000Z');
const PINNED_INDICATOR = '00000000-0000-4000-8000-000000f43001';
const CURRENCY_INDICATOR = '00000000-0000-4000-8000-000000f43002';
const PINNED_FACT = '00000000-0000-4000-8000-000000f43201';
const MULTI_FACT_VND = '00000000-0000-4000-8000-000000f43202';
const MULTI_FACT_USD = '00000000-0000-4000-8000-000000f43203';
const VOID_NEWEST_INDICATOR = '00000000-0000-4000-8000-000000f44001';
const VOID_TIE_INDICATOR = '00000000-0000-4000-8000-000000f44002';

type PublishedTemplate = {
  readonly templateVersionId: string;
  readonly bindings: readonly BindingRecord[];
};

type IssuedSubmission = {
  readonly submissionId: string;
  readonly entityId: string;
  readonly kind: 'UNIT' | 'CONSOLIDATED';
};

type Snapshot = {
  readonly entityId: string;
  readonly snapshotId: string;
  readonly factWatermark: Date;
};

type ResolverArtifact = {
  readonly schemaVersion: 1;
  readonly diagnostic: 'F43';
  readonly sourceRevision: string;
  readonly caseName: 'pinned-consolidated';
  readonly actualTemplateVersionId: string;
  readonly templateRole: 'F43_PINNED';
  readonly bindingCount: number;
  readonly inputWitness: {
    readonly compiledSqlSha256: string;
    readonly canonicalParametersSha256: string;
    readonly canonicalBindingPayloadSha256: string;
    readonly resolvedInput: Record<string, unknown>;
  };
  readonly resolutionSha256: string;
  readonly resolution: { readonly facts: readonly unknown[]; readonly periods: readonly unknown[] };
  readonly detailCell: unknown;
};

type WriteArtifact = {
  readonly schemaVersion: 1;
  readonly diagnostic: 'F43';
  readonly sourceRevision: string;
  readonly caseName: 'write-multi-currency';
  readonly terminalState: string;
  readonly outcome: string;
  readonly factsWritten: number | null;
  readonly issueCodes: readonly string[];
  readonly issues: readonly unknown[];
  readonly event: { readonly fromState: string | null; readonly toState: string; readonly failureCode: string | null } | null;
};

type MaterialisationArtifact = {
  readonly schemaVersion: 1;
  readonly diagnostic: 'F43';
  readonly sourceRevision: string;
  readonly caseName: 'materialisation-witness';
  readonly inputWitness: Record<string, unknown>;
  readonly cells: readonly unknown[];
  readonly issues: readonly unknown[];
};

function baselinePath(name: string): string {
  return path.join(BASELINE_DIRECTORY, `${name}.json`);
}

function readBaseline<T>(name: string): T {
  return JSON.parse(readFileSync(baselinePath(name), 'utf8')) as T;
}

function writeBaseline(name: string, value: unknown): void {
  mkdirSync(BASELINE_DIRECTORY, { recursive: true });
  writeFileSync(baselinePath(name), `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function pinnedAnswerIdentity(artifact: ResolverArtifact): Record<string, unknown> {
  const { compiledSqlSha256: _compiledSqlSha256, ...inputWitness } = artifact.inputWitness;
  return {
    ...artifact,
    actualTemplateVersionId: '<runtime>',
    inputWitness,
  };
}

function assertPinnedAnswerIdentity(baseline: ResolverArtifact, observed: ResolverArtifact): void {
  expect(pinnedAnswerIdentity(observed)).toEqual(pinnedAnswerIdentity(baseline));
}

function assertPinnedHistoricalSourceIdentity(baseline: ResolverArtifact, observed: ResolverArtifact): void {
  expect(observed.inputWitness.compiledSqlSha256).toBe(baseline.inputWitness.compiledSqlSha256);
}

async function withFixedClock<T>(callback: () => Promise<T>): Promise<T> {
  const NativeDate = globalThis.Date;
  class FixedDate extends NativeDate {
    constructor(value?: string | number | Date) {
      super(value === undefined ? FIXED_NOW.getTime() : value as string | number);
    }

    static override now(): number {
      return FIXED_NOW.getTime();
    }
  }
  globalThis.Date = FixedDate as unknown as DateConstructor;
  try {
    return await callback();
  } finally {
    globalThis.Date = NativeDate;
  }
}

function application(
  repositoryFactory: SubmissionRepositoryFactory,
  fileStore: InMemoryWorkbookFileStore,
  entityId: string,
  roleCode: 'PARENT_APPROVER' | 'UNIT_APPROVER',
): SubmissionApplicationService {
  return new SubmissionApplicationService(
    new RequestContextProvider({
      tideContext: {
        tenantId: SEED_IDS.tenant,
        actor: { userId: `f43-${roleCode.toLowerCase()}-${entityId.slice(-4)}`, entityId },
        roleCode,
      },
    }),
    repositoryFactory,
    fileStore,
    createCalcEngine,
  );
}

function declaration(input: {
  readonly indicatorId: string;
  readonly entityScope: 'SELF' | 'CHILDREN';
  readonly currencyCode: string | null;
}): BindingDeclaration {
  return {
    sheetName: SHEET,
    cellRef: 'A1',
    direction: 'READ',
    indicatorId: input.indicatorId,
    dimTupleId: SEED_IDS.emptyTuple,
    periodOffset: 0,
    entityScope: input.entityScope,
    inputMode: 'INPUT_ONLY',
    sourceType: null,
    componentKey: null,
    currencyCode: input.currencyCode,
  };
}

async function publishFixtureTemplate(
  database: TideDatabase,
  fileStore: InMemoryWorkbookFileStore,
  input: {
    readonly indicatorId: string;
    readonly code: string;
    readonly entityScope: 'SELF' | 'CHILDREN';
    readonly currencyCode: string | null;
    readonly seedDemo?: boolean;
  },
): Promise<PublishedTemplate> {
  if (input.seedDemo !== false) await publishDemoWorkbook(database, fileStore, 'f43-fixture-seed-publisher');
  const bindingRepository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
  const version = await bindingRepository.createTemplateVersion({
    templateId: SEED_IDS.template,
    tenantId: SEED_IDS.tenant,
  });
  if (version.kind !== 'CREATED') throw new Error(`F43 template creation failed: ${canonicalJson(version)}`);
  await database.insertInto('indicator').values({
    indicator_id: input.indicatorId,
    tenant_id: SEED_IDS.tenant,
    code: input.code,
    name: input.code,
    parent_id: null,
    agg_method: 'SUM',
    input_mode: 'INPUT_ONLY',
    value_type: 'MONEY',
    unit: input.currencyCode ?? 'VND',
    sign_convention: 'NATURAL',
  }).execute();
  await sql`
    INSERT INTO workflow_route (route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final)
    VALUES (${randomUUID()}::uuid, ${SEED_IDS.tenant}::uuid, ${version.version.tvId}::uuid,
            1, 'UNIT_APPROVER', 48, TRUE)
  `.execute(database);
  const document: PublishWorkbookDocument = {
    def: { sheets: [{ name: SHEET, cells: [{ addr: { sheet: SHEET, row: 0, col: 0 }, value: null }] }] },
    bindings: [declaration(input)],
  };
  const workbookFileId = `f43-${input.code.toLowerCase()}-workbook`;
  await fileStore.writeJson(document.def, workbookFileId);
  await new BindingService(bindingRepository, fileStore).publish({
    tvId: version.version.tvId,
    workbook: document,
    workbookFileId,
    authoredDocumentFileId: `f43-${input.code.toLowerCase()}-authored`,
    publishedBy: 'f43-fixture',
    publishedAt: new Date('2026-08-30T08:00:00.000Z'),
  });
  return {
    templateVersionId: version.version.tvId,
    bindings: await bindingRepository.getBindings(version.version.tvId, SEED_IDS.tenant),
  };
}

async function issue(database: TideDatabase, templateVersionId: string): Promise<readonly IssuedSubmission[]> {
  const issued = await new PostgresIssuanceRepository(database).issue({
    tvId: templateVersionId,
    periodId: SEED_IDS.months[2]!,
    scenarioId: SEED_IDS.scenarioPlan,
    hvId: SEED_IDS.hierarchy,
    tenantId: SEED_IDS.tenant,
    actor: 'f43-issuer',
    now: new Date(),
  });
  return issued.issued.map((row) => ({
    submissionId: row.submissionId,
    entityId: row.entityId,
    kind: row.kind,
  }));
}

async function approveUnit(
  repositoryFactory: PostgresSubmissionRepositoryFactory,
  fileStore: InMemoryWorkbookFileStore,
  submission: IssuedSubmission,
): Promise<Snapshot> {
  const service = application(repositoryFactory, fileStore, submission.entityId, 'UNIT_APPROVER');
  const submitted = await service.submit({
    submissionId: submission.submissionId,
    comment: 'F43 pinned fixture.',
    idempotencyKey: randomUUID(),
  });
  if (submitted.submission.state !== 'SUBMITTED') throw new Error('F43 unit did not submit.');
  await service.transition({ submissionId: submission.submissionId, target: 'UNDER_REVIEW' });
  const approved = await service.approve({ submissionId: submission.submissionId, comment: 'F43 pinned fixture.' });
  if (approved.submission.state !== 'APPROVED') throw new Error('F43 unit did not approve.');
  const detail = await repositoryFactory.forTenant(SEED_IDS.tenant).getSubmissionDetail(submission.submissionId);
  if (!detail?.snapshot) throw new Error('F43 approved unit snapshot is missing.');
  return { entityId: submission.entityId, snapshotId: detail.snapshot.snapshotId, factWatermark: detail.snapshot.factWatermark };
}

function fact(input: {
  readonly factId: string;
  readonly entityId: string;
  readonly indicatorId: string;
  readonly currencyCode: string;
  readonly validFrom: Date;
  readonly snapshotId: string | null;
}) {
  return {
    fact_id: input.factId,
    tenant_id: SEED_IDS.tenant,
    entity_id: input.entityId,
    period_id: SEED_IDS.quarters[0]!,
    indicator_id: input.indicatorId,
    scenario_id: SEED_IDS.scenarioPlan,
    dim_tuple_id: SEED_IDS.emptyTuple,
    fiscal_year: 2026,
    source_type: 'INPUT' as const,
    component_key: `f43-${input.currencyCode.toLowerCase()}`,
    value_num: '4301',
    currency_code: input.currencyCode,
    valid_from: input.validFrom,
    is_void: false,
    created_by: 'f43-fixture',
    submission_id: null,
    snapshot_id: input.snapshotId,
    reason: null,
  };
}

function normaliseParameters(value: unknown, aliases: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') {
    const alias = aliases.get(value);
    if (alias) return alias;
    try {
      return normaliseParameters(JSON.parse(value) as unknown, aliases);
    } catch {
      return value;
    }
  }
  if (Array.isArray(value)) return value.map((child) => normaliseParameters(child, aliases));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, normaliseParameters(child, aliases)]));
  }
  return value;
}

function canonicalInput(input: ResolveBindingsInput, parameters: readonly unknown[], aliases: ReadonlyMap<string, string>): Record<string, unknown> {
  return {
    tenantId: input.tenantId,
    entityId: input.entityId,
    periodId: input.periodId,
    scenarioId: input.scenarioId,
    watermark: input.watermark.toISOString(),
    consolidatedSubmissionId: input.consolidatedSubmissionId === undefined ? null : 'consolidated-submission',
    canonicalBindingPayloadSha256: canonicalSha256(canonicalResolverBindingPayload(input.bindings)),
    canonicalParametersSha256: canonicalSha256(normaliseParameters(parameters, aliases)),
  };
}

async function pinnedArtifact(): Promise<ResolverArtifact> {
  const testDatabase = await createTestDatabase();
  try {
    const database = testDatabase.database;
    await addMeasurementEntities(database, 14);
    const fileStore = new InMemoryWorkbookFileStore();
    const template = await publishFixtureTemplate(database, fileStore, {
      indicatorId: PINNED_INDICATOR,
      code: 'F43_PINNED',
      entityScope: 'CHILDREN',
      currencyCode: 'VND',
    });
    const repositoryFactory = new PostgresSubmissionRepositoryFactory(database);
    const issued = await issue(database, template.templateVersionId);
    const parent = issued.find((row) => row.kind === 'CONSOLIDATED');
    const children = issued.filter((row) => row.kind === 'UNIT' && row.entityId !== SEED_IDS.parent);
    if (!parent || children.length !== 17) throw new Error(`F43 pinned issuance shape is wrong: ${canonicalJson({ parent, children: children.length })}`);
    const snapshots = new Map<string, Snapshot>();
    for (const child of children) snapshots.set(child.entityId, await approveUnit(repositoryFactory, fileStore, child));
    const refreshed = await application(repositoryFactory, fileStore, SEED_IDS.parent, 'PARENT_APPROVER')
      .refreshConsolidationInputs(parent.submissionId);
    if (refreshed.consolidation.pinnedCount !== 17) throw new Error('F43 pinned fixture did not pin all children.');
    const unitB = snapshots.get(SEED_IDS.unitB);
    if (!unitB) throw new Error('F43 pinned fixture has no unit B snapshot.');
    await database.insertInto('fact_value').values(fact({
      factId: PINNED_FACT,
      entityId: SEED_IDS.unitB,
      indicatorId: PINNED_INDICATOR,
      currencyCode: 'VND',
      validFrom: new Date(unitB.factWatermark.getTime() + 60_000),
      snapshotId: unitB.snapshotId,
    })).execute();
    const input = {
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.parent,
      periodId: SEED_IDS.months[2],
      bindings: template.bindings,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: FIXED_NOW,
      consolidatedSubmissionId: parent.submissionId,
    } as const;
    const compiled = await captureCompiledResolution(database, input);
    const aliases = new Map(canonicalBindingIdAliases(template.bindings));
    aliases.set(parent.submissionId, 'consolidated-submission');
    const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
    const resolution = await repository.resolveBindings(input);
    const canonical = canonicalResolution(resolution, aliases);
    const detail = await withFixedClock(() => application(repositoryFactory, fileStore, SEED_IDS.parent, 'PARENT_APPROVER').detail(parent.submissionId));
    const detailCell = detail.materialised.inputs.get(cellKey({ sheet: SHEET, row: 0, col: 0 })) ?? null;
    return {
      schemaVersion: 1,
      diagnostic: 'F43',
      sourceRevision: SOURCE_REVISION,
      caseName: 'pinned-consolidated',
      actualTemplateVersionId: template.templateVersionId,
      templateRole: 'F43_PINNED',
      bindingCount: template.bindings.length,
      inputWitness: {
        compiledSqlSha256: sha256(compiled.sql),
        canonicalParametersSha256: canonicalSha256(normaliseParameters(compiled.parameters, aliases)),
        canonicalBindingPayloadSha256: canonicalSha256(canonicalResolverBindingPayload(template.bindings)),
        resolvedInput: canonicalInput(input, compiled.parameters, aliases),
      },
      resolutionSha256: sha256(canonical),
      resolution: JSON.parse(canonical) as { readonly facts: readonly unknown[]; readonly periods: readonly unknown[] },
      detailCell,
    };
  } finally {
    await testDatabase.cleanup();
  }
}

async function currencyArtifacts(): Promise<{ readonly write: WriteArtifact; readonly materialisation: MaterialisationArtifact }> {
  const multiDatabase = await createTestDatabase();
  const singleDatabase = await createTestDatabase();
  try {
    const multiFileStore = new InMemoryWorkbookFileStore();
    const multiTemplate = await publishFixtureTemplate(multiDatabase.database, multiFileStore, {
      indicatorId: CURRENCY_INDICATOR,
      code: 'F43_MULTI_CURRENCY',
      entityScope: 'SELF',
      currencyCode: null,
    });
    const multiFactory = new PostgresSubmissionRepositoryFactory(multiDatabase.database);
    const multiUnit = (await issue(multiDatabase.database, multiTemplate.templateVersionId))
      .find((row) => row.kind === 'UNIT' && row.entityId === SEED_IDS.unitA);
    if (!multiUnit) throw new Error('F43 multi-currency unit submission is missing.');
    await multiDatabase.database.insertInto('fact_value').values([
      fact({ factId: MULTI_FACT_VND, entityId: SEED_IDS.unitA, indicatorId: CURRENCY_INDICATOR, currencyCode: 'VND', validFrom: new Date(FIXED_NOW.getTime() - 60_000), snapshotId: null }),
      fact({ factId: MULTI_FACT_USD, entityId: SEED_IDS.unitA, indicatorId: CURRENCY_INDICATOR, currencyCode: 'USD', validFrom: new Date(FIXED_NOW.getTime() - 60_000), snapshotId: null }),
    ]).execute();
    const multiService = application(multiFactory, multiFileStore, SEED_IDS.unitA, 'UNIT_APPROVER');
    let thrown: SubmissionCommitError | null = null;
    try {
      await withFixedClock(() => multiService.submit({
        submissionId: multiUnit.submissionId,
        comment: 'F43 multi-currency fixture.',
        idempotencyKey: randomUUID(),
      }));
    } catch (error) {
      if (error instanceof SubmissionCommitError) thrown = error;
      else throw error;
    }
    if (!thrown) throw new Error('F43 multi-currency fixture submitted instead of rejecting.');
    const multiDetail = await multiFactory.forTenant(SEED_IDS.tenant).getSubmissionDetail(multiUnit.submissionId);
    if (!multiDetail) throw new Error('F43 multi-currency submission detail is missing.');

    const singleFileStore = new InMemoryWorkbookFileStore();
    const singleTemplate = await publishFixtureTemplate(singleDatabase.database, singleFileStore, {
      indicatorId: CURRENCY_INDICATOR,
      code: 'F43_SINGLE_CURRENCY',
      entityScope: 'SELF',
      currencyCode: null,
    });
    const singleFactory = new PostgresSubmissionRepositoryFactory(singleDatabase.database);
    const singleUnit = (await issue(singleDatabase.database, singleTemplate.templateVersionId))
      .find((row) => row.kind === 'UNIT' && row.entityId === SEED_IDS.unitA);
    if (!singleUnit) throw new Error('F43 single-currency unit submission is missing.');
    await singleDatabase.database.insertInto('fact_value').values(fact({
      factId: MULTI_FACT_VND,
      entityId: SEED_IDS.unitA,
      indicatorId: CURRENCY_INDICATOR,
      currencyCode: 'VND',
      validFrom: new Date(FIXED_NOW.getTime() - 60_000),
      snapshotId: null,
    })).execute();
    const singleService = application(singleFactory, singleFileStore, SEED_IDS.unitA, 'UNIT_APPROVER');
    const singleDetail = await withFixedClock(() => singleService.detail(singleUnit.submissionId));
    const singleSubmitted = await withFixedClock(() => singleService.submit({
      submissionId: singleUnit.submissionId,
      comment: 'F44 single-currency control.',
      idempotencyKey: randomUUID(),
    }));
    expect(singleSubmitted.submission.state).toBe('SUBMITTED');
    const singleRepository = PostgresBindingRepository.fromDatabase(singleDatabase.database, SEED_IDS.tenant);
    const singleBindings = await singleRepository.getBindings(singleTemplate.templateVersionId, SEED_IDS.tenant);
    const singleInput = {
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitA,
      periodId: SEED_IDS.months[2],
      bindings: singleBindings,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: FIXED_NOW,
    } as const;
    const singleCompiled = await captureCompiledResolution(singleDatabase.database, singleInput);
    const aliases = canonicalBindingIdAliases(singleBindings);
    return {
      write: {
        schemaVersion: 1,
        diagnostic: 'F43',
        sourceRevision: SOURCE_REVISION,
        caseName: 'write-multi-currency',
        terminalState: multiDetail.summary.state,
        outcome: thrown.code,
        factsWritten: null,
        issueCodes: [...((thrown.params.issueCodes as readonly string[] | undefined) ?? [])].sort(),
        issues: [...((thrown.params.issues as readonly unknown[] | undefined) ?? [])]
          .sort((left, right) => canonicalJson(left).localeCompare(canonicalJson(right))),
        event: multiDetail.latestEvent === null ? null : {
          fromState: multiDetail.latestEvent.fromState,
          toState: multiDetail.latestEvent.toState,
          failureCode: multiDetail.latestEvent.failureCode,
        },
      },
      materialisation: {
        schemaVersion: 1,
        diagnostic: 'F43',
        sourceRevision: SOURCE_REVISION,
        caseName: 'materialisation-witness',
        inputWitness: canonicalInput(singleInput, singleCompiled.parameters, aliases),
        cells: [...singleDetail.materialised.inputs.entries()]
          .map(([key, value]) => ({ key, value }))
          .sort((left, right) => left.key.localeCompare(right.key)),
        issues: singleDetail.materialised.issues
          .map((issue) => ({ code: issue.code, sheetName: issue.sheetName, cellRef: issue.cellRef, severity: issue.severity }))
          .sort((left, right) => canonicalJson(left).localeCompare(canonicalJson(right))),
      },
    };
  } finally {
    await multiDatabase.cleanup();
    await singleDatabase.cleanup();
  }
}

async function assertVoidOrderingFixtures(): Promise<void> {
  const testDatabase = await createTestDatabase();
  try {
    const database = testDatabase.database;
    const fileStore = new InMemoryWorkbookFileStore();
    const newest = await publishFixtureTemplate(database, fileStore, {
      indicatorId: VOID_NEWEST_INDICATOR,
      code: 'F44_VOID_NEWEST',
      entityScope: 'SELF',
      currencyCode: 'VND',
    });
    const tie = await publishFixtureTemplate(database, fileStore, {
      indicatorId: VOID_TIE_INDICATOR,
      code: 'F44_VOID_TIE',
      entityScope: 'SELF',
      currencyCode: 'VND',
      seedDemo: false,
    });
    const day = await database.selectFrom('period')
      .select(['period_id', 'parent_period_id'])
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('period_id', '=', SEED_IDS.januaryDays[0]!)
      .executeTakeFirstOrThrow();
    if (!day.parent_period_id) throw new Error('F44 void fixture day has no ancestor period.');
    await database.insertInto('fact_value').values([
      {
        fact_id: '00000000-0000-4000-8000-000000f44011', tenant_id: SEED_IDS.tenant, entity_id: SEED_IDS.unitA,
        period_id: day.parent_period_id, indicator_id: VOID_NEWEST_INDICATOR, scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple, fiscal_year: 2026, source_type: 'INPUT', component_key: 'f44-void-newest',
        value_num: '1', currency_code: 'VND', valid_from: new Date('2026-02-01T08:00:00.000Z'), is_void: false,
        created_by: 'f44-fixture', submission_id: null, snapshot_id: null, reason: null,
      },
      {
        fact_id: '00000000-0000-4000-8000-000000f44012', tenant_id: SEED_IDS.tenant, entity_id: SEED_IDS.unitA,
        period_id: day.parent_period_id, indicator_id: VOID_NEWEST_INDICATOR, scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple, fiscal_year: 2026, source_type: 'INPUT', component_key: 'f44-void-newest',
        value_num: '2', currency_code: 'VND', valid_from: new Date('2026-02-02T08:00:00.000Z'), is_void: true,
        created_by: 'f44-fixture', submission_id: null, snapshot_id: null, reason: null,
      },
      {
        fact_id: '00000000-0000-4000-8000-000000f44013', tenant_id: SEED_IDS.tenant, entity_id: SEED_IDS.unitA,
        period_id: day.parent_period_id, indicator_id: VOID_TIE_INDICATOR, scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple, fiscal_year: 2026, source_type: 'INPUT', component_key: 'f44-void-tie',
        value_num: '3', currency_code: 'VND', valid_from: new Date('2026-02-03T08:00:00.000Z'), is_void: false,
        created_by: 'f44-fixture', submission_id: null, snapshot_id: null, reason: null,
      },
      {
        fact_id: '00000000-0000-4000-8000-000000f44014', tenant_id: SEED_IDS.tenant, entity_id: SEED_IDS.unitA,
        period_id: day.parent_period_id, indicator_id: VOID_TIE_INDICATOR, scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple, fiscal_year: 2026, source_type: 'INPUT', component_key: 'f44-void-tie',
        value_num: '4', currency_code: 'VND', valid_from: new Date('2026-02-03T08:00:00.000Z'), is_void: true,
        created_by: 'f44-fixture', submission_id: null, snapshot_id: null, reason: null,
      },
    ]).execute();
    const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
    const resolve = async (bindings: readonly BindingRecord[]) => repository.resolveBindings({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitA,
      periodId: day.period_id,
      bindings,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: FIXED_NOW,
    });
    const newestResult = await resolve(newest.bindings);
    const tieResult = await resolve(tie.bindings);
    expect(newestResult.facts.find((row) => row.bindingId === newest.bindings[0]!.bindingId)).toBeUndefined();
    expect(tieResult.facts.find((row) => row.bindingId === tie.bindings[0]!.bindingId)).toBeUndefined();
  } finally {
    await testDatabase.cleanup();
  }
}

describe('F43 committed pinned and write-path baselines', () => {
  it('matches the product-built pinned snapshot read before-state', async () => {
    const observed = await pinnedArtifact();
    if (process.env.F43_CAPTURE_BASELINE === '1') writeBaseline('pinned-consolidated', observed);
    else {
      const baseline = readBaseline<ResolverArtifact>('pinned-consolidated');
      assertPinnedAnswerIdentity(baseline, observed);
      if (process.env.F44_G0_SOURCE_IDENTITY === '1') assertPinnedHistoricalSourceIdentity(baseline, observed);
    }
    expect(observed.bindingCount).toBe(1);
    expect(observed.detailCell).toEqual({ kind: 'error', code: '#N/A' } satisfies CellValue);
  }, 120_000);

  it('matches the blocking multi-currency write outcome and separate materialisation witness', async () => {
    const observed = await currencyArtifacts();
    if (process.env.F43_CAPTURE_BASELINE === '1') {
      writeBaseline('write-multi-currency', observed.write);
      writeBaseline('materialisation-witness', observed.materialisation);
    } else {
      expect(observed.write).toEqual(readBaseline<WriteArtifact>('write-multi-currency'));
      expect(observed.materialisation).toEqual(readBaseline<MaterialisationArtifact>('materialisation-witness'));
    }
    expect(observed.write.outcome).toBe('MATERIALISE_FAILED');
    expect(observed.write.issueCodes).toEqual(['FACT_MULTIPLE_CURRENCIES']);
    expect(observed.materialisation.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'FACT_COARSER_THAN_REQUEST', severity: 'WARNING' }),
    ]));
  }, 120_000);

  it('keeps the newest-void and same-timestamp-higher-id void facts out of coarse #N/A output', async () => {
    await assertVoidOrderingFixtures();
  }, 120_000);
});
