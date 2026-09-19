/**
 * Part B (BRIEF-M7b.md, "Part B — load through the product"). Calls the
 * product's own services in-process — `IssuanceApplicationService`,
 * `ObjectiveResultApplicationService`, `SubmissionCommitService`, the
 * repositories, `RequestContextProvider` — exactly as
 * `apps/api/test/objective-result.application.integration.test.ts` does. The
 * only database writes outside this module (and `tenant-clone.ts`) happen
 * inside those services; nothing here writes `submission_cell_value`,
 * `record`, `fact_value` or `approval` with SQL.
 */
import { createCalcEngine } from '@tide/calc-engine';
import type { TideDatabase } from '@tide/db';

import type { BindingRecord, WorkbookFileStore } from '../binding/types';
import { PostgresBindingRepository } from '../data/binding.repository';
import { PostgresIssuanceRepository } from '../data/issuance.repository';
import { PostgresObjectiveResultRepository, type ObjectiveResultSource } from '../data/objective-result.repository';
import { PostgresSubmissionRepository } from '../data/submission.repository';
import { PostgresTemplateAuthoringRepository } from '../data/template-authoring.repository';
import { RequestContextProvider } from '../http/request-context';
import { IssuanceApplicationService } from '../issuance/application.service';
import { ObjectiveResultApplicationService } from '../objective-results/application.service';
import { SubmissionCommitService } from '../submission/commit.service';
import type { SubmissionActor } from '../submission/types';
import { TemplateAuthoringApplicationService } from '../template-publish/authoring.service';
import type { TenantCloneResult } from './tenant-clone';
import type { RegisterPlan, RegisterPlanRow } from './register-plan';
import { planResultCells, type ResultCellPlan } from './register-plan';
import type { Dataset } from './types';

/** Ruling 7: one constant, on every migration approval. */
export const MIGRATION_APPROVAL_COMMENT =
  'Dữ liệu được di trú từ file Excel gốc, là best guess theo quy tắc di trú §8.1 '
  + 'của đặc tả Báo cáo Mục tiêu, và đang chờ ban phụ trách kiểm tra lại.';

const REGISTER_INDICATOR_ORDER = [
  'OBJ_CODE', 'OBJ_OWNER', 'OBJ_LEVEL_1', 'OBJ_LEVEL_2', 'OBJ_LEVEL_3', 'OBJ_TCT_LINK', 'OBJ_MEASURE', 'OBJ_DETAIL', 'OBJ_TARGET',
] as const;

function parseCellRow(cellRef: string): number {
  const match = /^[A-Z]+(\d+)$/.exec(cellRef);
  if (!match) throw new Error(`Cannot parse a row number out of cell ref ${JSON.stringify(cellRef)}.`);
  return Number(match[1]);
}

/**
 * The register template is shared by all 27 entities and its cells carry the
 * same (constant) `dimTupleId` on every row, so a row can only be identified
 * by its position — sort each indicator's bindings by the row number in
 * their own `cellRef` and match ordinal position to the register's row
 * index (0-based).
 */
function registerCellsByIndicator(
  bindings: readonly BindingRecord[],
  indicatorIds: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly { readonly sheetName: string; readonly cellRef: string }[]> {
  const byIndicator = new Map<string, { readonly sheetName: string; readonly cellRef: string; readonly row: number }[]>();
  for (const code of REGISTER_INDICATOR_ORDER) {
    const indicatorId = indicatorIds.get(code);
    if (!indicatorId) throw new Error(`Register indicator id missing for ${code}.`);
    const cells = bindings
      .filter((binding) => binding.indicatorId === indicatorId)
      .map((binding) => ({ sheetName: binding.sheetName, cellRef: binding.cellRef, row: parseCellRow(binding.cellRef) }))
      .sort((left, right) => left.row - right.row);
    byIndicator.set(code, cells);
  }
  return byIndicator;
}

export interface RegisterLoadResult {
  readonly registerBindingCount: number;
  readonly issuedEntityCount: number;
  readonly consolidatedSubmissionSkipped: boolean;
  readonly entitiesSubmitted: readonly { readonly entityCode: string; readonly rows: number; readonly submissionId: string }[];
  readonly entitySkippedNoRows: string | null;
}

/**
 * Part B step 1: issue the shared register template for `2026` (YEAR),
 * patch every planned row into each entity's own submission, submit and
 * approve as the migration actor. The entity with zero register rows
 * (ruling 2) is issued like every other but never submitted — see
 * `REPORT-M7b.md` for which one and why (it also has no approved register to
 * generate a result form from, which is the register-side half of the same
 * fact).
 */
export async function loadObjectiveRegister(
  database: TideDatabase,
  fileStore: WorkbookFileStore,
  clone: TenantCloneResult,
  plan: RegisterPlan,
): Promise<RegisterLoadResult> {
  const bindingRepository = PostgresBindingRepository.fromDatabase(database, clone.tenantId);
  const bindings = await bindingRepository.getBindings(clone.registerTemplateVersionId, clone.tenantId);
  const cellsByIndicator = registerCellsByIndicator(bindings, clone.indicatorIds);

  const parentApproverContext = new RequestContextProvider({
    tideContext: {
      tenantId: clone.tenantId,
      actor: { userId: clone.migrationActorUserId, entityId: clone.parentEntityId },
      roleCode: 'PARENT_APPROVER',
    },
  });
  const issuance = new IssuanceApplicationService(parentApproverContext, new PostgresIssuanceRepository(database));
  const issued = await issuance.issue({
    tvId: clone.registerTemplateVersionId,
    periodId: clone.yearPeriodId,
    scenarioId: clone.scenarioId,
    hvId: clone.hvId,
  });
  const unitSubmissions = issued.issued.filter((row) => row.kind === 'UNIT');
  const consolidatedSubmissions = issued.issued.filter((row) => row.kind === 'CONSOLIDATED');
  if (unitSubmissions.length !== clone.entityIdByCode.size) {
    throw new Error(
      `Register issuance created ${unitSubmissions.length} UNIT submissions, expected ${clone.entityIdByCode.size}.`,
    );
  }

  const entityCodeByEntityId = new Map<string, string>(
    [...clone.entityIdByCode.entries()].map(([code, entityId]) => [entityId, code]),
  );
  const rowsByEntity = new Map<string, RegisterPlanRow[]>();
  for (const row of plan.rows) {
    const list = rowsByEntity.get(row.entityCode) ?? [];
    list.push(row);
    rowsByEntity.set(row.entityCode, list);
  }

  const submissionRepository = new PostgresSubmissionRepository(database, clone.tenantId);
  const commitService = new SubmissionCommitService(submissionRepository, fileStore, createCalcEngine);

  const entitiesSubmitted: { entityCode: string; rows: number; submissionId: string }[] = [];
  let entitySkippedNoRows: string | null = null;

  for (const submission of unitSubmissions) {
    const entityCode = entityCodeByEntityId.get(submission.entityId);
    if (!entityCode) throw new Error(`Issued register submission points at an unknown entity: ${submission.entityId}.`);
    const rows = rowsByEntity.get(entityCode) ?? [];
    if (rows.length === 0) {
      if (entitySkippedNoRows !== null) {
        throw new Error(`More than one entity has zero register rows: ${entitySkippedNoRows}, ${entityCode}.`);
      }
      entitySkippedNoRows = entityCode;
      continue;
    }

    // Ruling 3: a code's register row count is its measure count — one form
    // row per (code, CHI_SO_k), identical apart from the measure cell. `rows`
    // holds one `RegisterPlanRow` per *code*; expand to one form row per
    // (code, measure), in code order, so row index 0 is always the first
    // code's first measure.
    const formRows = rows.flatMap((row) => (
      Array.from({ length: row.measureCount }, (_, measureIndex) => ({ row, measure: `CHI_SO_${measureIndex + 1}` }))
    ));
    const cells: { sheetName: string; cellRef: string; rawValue: string; valueType: 'TEXT'; reason: null }[] = [];
    formRows.forEach(({ row, measure }, rowIndex) => {
      const values: Record<typeof REGISTER_INDICATOR_ORDER[number], string> = {
        OBJ_CODE: row.code,
        OBJ_OWNER: row.ownerDepartment,
        OBJ_LEVEL_1: row.level1,
        OBJ_LEVEL_2: row.level2,
        OBJ_LEVEL_3: row.level3,
        OBJ_TCT_LINK: row.tctLink ?? '',
        OBJ_MEASURE: measure,
        OBJ_DETAIL: row.detail,
        OBJ_TARGET: row.targetText,
      };
      for (const code of REGISTER_INDICATOR_ORDER) {
        const cell = cellsByIndicator.get(code)?.[rowIndex];
        if (!cell) throw new Error(`Register form has no ${code} cell for row ${rowIndex} (entity ${entityCode}).`);
        cells.push({ sheetName: cell.sheetName, cellRef: cell.cellRef, rawValue: values[code], valueType: 'TEXT', reason: null });
      }
    });

    await submissionRepository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: submission.submissionId,
      actor: { userId: clone.migrationActorUserId, entityId: submission.entityId },
      cells,
    }));

    const unitApprover: SubmissionActor = { userId: clone.migrationActorUserId, entityId: submission.entityId };
    await commitService.submit(submission.submissionId, unitApprover);
    await commitService.transition(submission.submissionId, unitApprover, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });
    await commitService.approve(submission.submissionId, unitApprover, { roleCode: 'UNIT_APPROVER' }, {
      comment: MIGRATION_APPROVAL_COMMENT,
    });

    entitiesSubmitted.push({ entityCode, rows: formRows.length, submissionId: submission.submissionId });
  }

  return {
    registerBindingCount: bindings.length,
    issuedEntityCount: unitSubmissions.length,
    consolidatedSubmissionSkipped: consolidatedSubmissions.length > 0,
    entitiesSubmitted,
    entitySkippedNoRows,
  };
}

const RESULT_MONTH_INDICATORS = ['OBJ_RESULT', 'OBJ_STATUS'] as const;

function resultBindingKey(indicatorCode: string, dimTupleId: string, periodOffset: number): string {
  return `${indicatorCode}\u0000${dimTupleId}\u0000${periodOffset}`;
}

export interface QuarterLoadResult {
  readonly quarter: string;
  readonly rowsLoaded: number;
  readonly statusCellsWritten: number;
  readonly nonEmptyResultCellsWritten: number;
  readonly milestoneCellsWritten: 0;
  readonly skippedUnregistered: number;
  readonly skippedDateAnomaly: number;
  readonly entitiesLoaded: readonly { readonly entityCode: string; readonly submissionId: string; readonly cellsWritten: number }[];
  readonly explanationCount: number;
  readonly evidenceCount: number;
}

/**
 * Part B step 2, one quarter: generate + issue the result template per
 * entity, patch result/status (per month), explanation/evidence
 * (quarter-level, ruling 12), submit and approve. `OBJ_MILESTONE` is never
 * patched (ruling 11). Only entities in `approvedEntityCodes` get a result
 * submission (every entity with an approved register — ruling 2's zero-row
 * entity is excluded upstream).
 */
export async function loadObjectiveResultsForQuarter(
  database: TideDatabase,
  fileStore: WorkbookFileStore,
  clone: TenantCloneResult,
  registerPlan: RegisterPlan,
  dataset: Dataset,
  statusOverrides: ReadonlyMap<string, string>,
  quarterCode: string,
  approvedEntityCodes: readonly string[],
): Promise<QuarterLoadResult> {
  const quarterPeriodId = clone.quarterPeriodIds.get(quarterCode);
  if (!quarterPeriodId) throw new Error(`No cloned period for quarter ${quarterCode}.`);
  const registeredCodes = new Set(registerPlan.rows.map((row) => row.code));
  const plan: ResultCellPlan = planResultCells(quarterCode, dataset.results, registeredCodes, statusOverrides);

  const cellsByCodeMeasure = new Map<string, Map<number, { result: string; status: string | null }>>();
  for (const cell of plan.cells) {
    const key = `${cell.code}\u0000${cell.measureIndex}`;
    const months = cellsByCodeMeasure.get(key) ?? new Map();
    months.set(cell.monthOffset, { result: cell.result, status: cell.status });
    cellsByCodeMeasure.set(key, months);
  }
  const explanationsByCodeMeasure = new Map<string, { explanation: string | null; evidence: string | null }>();
  for (const explanation of plan.explanations) {
    explanationsByCodeMeasure.set(`${explanation.code}\u0000${explanation.measureIndex}`, explanation);
  }

  const codesByEntity = new Map<string, Set<string>>();
  for (const row of registerPlan.rows) {
    const set = codesByEntity.get(row.entityCode) ?? new Set<string>();
    set.add(row.code);
    codesByEntity.set(row.entityCode, set);
  }

  const parentApproverContext = new RequestContextProvider({
    tideContext: {
      tenantId: clone.tenantId,
      actor: { userId: clone.migrationActorUserId, entityId: clone.parentEntityId },
      roleCode: 'PARENT_APPROVER',
    },
  });
  const bindingRepositoryFactory = { forTenant: (tenantId: string) => PostgresBindingRepository.fromDatabase(database, tenantId) };
  const resultApplication = new ObjectiveResultApplicationService(
    parentApproverContext,
    bindingRepositoryFactory,
    fileStore,
    new PostgresObjectiveResultRepository(database),
  );
  const issuance = new IssuanceApplicationService(parentApproverContext, new PostgresIssuanceRepository(database));
  const sourceRepository = new PostgresObjectiveResultRepository(database);
  const submissionRepository = new PostgresSubmissionRepository(database, clone.tenantId);
  const commitService = new SubmissionCommitService(submissionRepository, fileStore, createCalcEngine);

  const entitiesLoaded: { entityCode: string; submissionId: string; cellsWritten: number }[] = [];
  let statusCellsWritten = 0;
  let nonEmptyResultCellsWritten = 0;
  let explanationCount = 0;
  let evidenceCount = 0;

  for (const entityCode of approvedEntityCodes) {
    const entityId = clone.entityIdByCode.get(entityCode);
    if (!entityId) throw new Error(`Unknown entity code ${entityCode}.`);
    const entityCodes = codesByEntity.get(entityCode);
    if (!entityCodes || entityCodes.size === 0) {
      // An approved register can, in principle, have had all its codes
      // reclassified; on the real file every approved entity has >= 1 code.
      continue;
    }

    // A fresh DRAFT template version per (entity, quarter) — the register
    // template is shared, but a result template is generated per entity
    // (`SPEC §2.1`: "sinh riêng từng đầu mối"), through the same
    // `TemplateAuthoringApplicationService.createTemplate` an author would
    // use in the product, not a raw insert.
    const templateCode = `OBJECTIVE_RESULT_${quarterCode}_${entityCode}`;
    const authoring = new TemplateAuthoringApplicationService(
      parentApproverContext,
      new PostgresTemplateAuthoringRepository(database),
      fileStore,
    );
    const created = await authoring.createTemplate({ code: templateCode, name: `${templateCode} (migration)` });

    const generated = await resultApplication.generateAndPublish(created.tvId, {
      entityId,
      quarterPeriodId,
    });
    const issuedResult = await issuance.issue({
      tvId: generated.tvId,
      periodId: quarterPeriodId,
      scenarioId: clone.scenarioId,
      hvId: clone.hvId,
      entityId,
    });
    const resultSubmission = issuedResult.issued.find((row) => row.kind === 'UNIT');
    if (!resultSubmission) {
      throw new Error(`Result issuance for ${entityCode} (${quarterCode}) produced no UNIT submission.`);
    }

    const source: ObjectiveResultSource = await sourceRepository.getSource({
      tenantId: clone.tenantId,
      entityId,
      quarterPeriodId,
    });
    const bindings = await PostgresBindingRepository.fromDatabase(database, clone.tenantId)
      .getBindings(generated.tvId, clone.tenantId);
    const bindingByKey = new Map<string, { sheetName: string; cellRef: string }>();
    for (const binding of bindings) {
      if (!binding.indicatorCode) continue;
      bindingByKey.set(
        resultBindingKey(binding.indicatorCode, binding.dimTupleId, binding.periodOffset),
        { sheetName: binding.sheetName, cellRef: binding.cellRef },
      );
    }

    const cells: { sheetName: string; cellRef: string; rawValue: string; valueType: 'TEXT'; reason: null }[] = [];
    let entityCellsWritten = 0;
    for (const row of source.rows) {
      const measureIndex = Number(row.measure.replace('CHI_SO_', ''));
      const key = `${row.objectiveCode}\u0000${measureIndex}`;
      const months = cellsByCodeMeasure.get(key);
      if (months) {
        for (const [monthOffset, value] of months) {
          if (value.result.trim() !== '') {
            const cell = bindingByKey.get(resultBindingKey('OBJ_RESULT', row.dimTupleId, monthOffset));
            if (!cell) throw new Error(`No OBJ_RESULT binding for ${row.objectiveCode}/${row.measure} month ${monthOffset}.`);
            cells.push({ sheetName: cell.sheetName, cellRef: cell.cellRef, rawValue: value.result.trim(), valueType: 'TEXT', reason: null });
            nonEmptyResultCellsWritten += 1;
            entityCellsWritten += 1;
          }
          if (value.status !== null) {
            const cell = bindingByKey.get(resultBindingKey('OBJ_STATUS', row.dimTupleId, monthOffset));
            if (!cell) throw new Error(`No OBJ_STATUS binding for ${row.objectiveCode}/${row.measure} month ${monthOffset}.`);
            cells.push({ sheetName: cell.sheetName, cellRef: cell.cellRef, rawValue: value.status, valueType: 'TEXT', reason: null });
            statusCellsWritten += 1;
            entityCellsWritten += 1;
          }
        }
      }
      const explanation = explanationsByCodeMeasure.get(key);
      if (explanation?.explanation) {
        const cell = bindingByKey.get(resultBindingKey('OBJ_EXPLANATION', row.dimTupleId, 0));
        if (!cell) throw new Error(`No OBJ_EXPLANATION binding for ${row.objectiveCode}/${row.measure}.`);
        cells.push({ sheetName: cell.sheetName, cellRef: cell.cellRef, rawValue: explanation.explanation, valueType: 'TEXT', reason: null });
        explanationCount += 1;
        entityCellsWritten += 1;
      }
      if (explanation?.evidence) {
        const cell = bindingByKey.get(resultBindingKey('OBJ_EVIDENCE', row.dimTupleId, 0));
        if (!cell) throw new Error(`No OBJ_EVIDENCE binding for ${row.objectiveCode}/${row.measure}.`);
        cells.push({ sheetName: cell.sheetName, cellRef: cell.cellRef, rawValue: explanation.evidence, valueType: 'TEXT', reason: null });
        evidenceCount += 1;
        entityCellsWritten += 1;
      }
      // OBJ_MILESTONE (ruling 11) is never written.
    }

    if (cells.length > 0) {
      await submissionRepository.withTransaction((transaction) => transaction.patchDraftCells({
        submissionId: resultSubmission.submissionId,
        actor: { userId: clone.migrationActorUserId, entityId },
        cells,
      }));
    }
    const unitApprover: SubmissionActor = { userId: clone.migrationActorUserId, entityId };
    await commitService.submit(resultSubmission.submissionId, unitApprover);
    await commitService.transition(resultSubmission.submissionId, unitApprover, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });
    await commitService.approve(resultSubmission.submissionId, unitApprover, { roleCode: 'UNIT_APPROVER' }, {
      comment: MIGRATION_APPROVAL_COMMENT,
    });

    entitiesLoaded.push({ entityCode, submissionId: resultSubmission.submissionId, cellsWritten: entityCellsWritten });
  }

  return {
    quarter: quarterCode,
    rowsLoaded: plan.cells.length,
    statusCellsWritten,
    nonEmptyResultCellsWritten,
    milestoneCellsWritten: 0,
    skippedUnregistered: plan.skipped.unregistered,
    skippedDateAnomaly: plan.skipped.dateAnomaly,
    entitiesLoaded,
    explanationCount,
    evidenceCount,
  };
}
