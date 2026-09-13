import { randomUUID } from 'node:crypto';

import {
  cellKey,
  parseA1,
  type CellValue,
  type ICalcEngine,
} from '@tide/calc-engine';
import {
  adjustmentReasonRequired,
  canTransition,
  getTransition,
  isNewVersionTransition,
  shortfallPeriodOffsets,
  type SubmissionFailureCode,
  type SubmissionState,
} from '@tide/shared';

import { BindingService } from '../binding/binding.service';
import { PublishedWorkbookCache } from '../binding/file-store';
import { NUMERIC_VALUE_TYPES } from '../binding/types';
import type {
  AdjustmentMaterialisation,
  BindingRecord,
  BindingRepository,
  MaterialisedWorkbook,
} from '../binding/types';
import type {
  FactWrite,
  ObjectiveRegisterProjectionRow,
  SubmissionActor,
  SubmissionEventRecord,
  SubmissionRecord,
  SubmissionRepository,
  SubmissionTransactionRepository,
} from './types';
import {
  isActorAuthorisedForTransition,
  isActorAuthorisedToOpenRevision,
} from './action-authorization';
import { renderedCells, renderedHash } from './approved-render';

export interface CommitResult {
  readonly submissionId: string;
  readonly snapshotId: string | null;
  readonly factsWritten: number;
  readonly event: SubmissionEventRecord | null;
}

export interface SubmissionClaimResult {
  readonly kind: 'CLAIMED' | 'REPLAYED';
  readonly result: CommitResult;
}

export interface SubmissionApprovalOptions {
  readonly comment?: string;
  readonly onBehalfOf?: string;
  readonly signatureRef?: string;
}

export interface SubmissionTransitionAuthorization {
  readonly roleCode: string;
}

/**
 * Codes the API answers with but never records against a submission.
 *
 * Renamed from `TransientSubmissionCommitCode` when F68 added the second one:
 * `SUBMIT_ALREADY_CLAIMED` is not transient — retrying will reach the same
 * answer — and a union whose name says otherwise is the kind of small false
 * statement that later gets reasoned from.
 */
type UnpersistedSubmissionCommitCode = 'SUBMIT_CONTENDED' | 'SUBMIT_ALREADY_CLAIMED';
type SubmissionCommitCode = SubmissionFailureCode | UnpersistedSubmissionCommitCode;

export class SubmissionCommitError extends Error {
  constructor(
    readonly code: SubmissionCommitCode,
    message: string,
    readonly params: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
    this.name = 'SubmissionCommitError';
  }
}

function bindingCellParams(binding: Pick<BindingRecord, 'bindingId' | 'sheetName' | 'cellRef'>): Readonly<Record<string, unknown>> {
  return {
    bindingId: binding.bindingId,
    sheetName: binding.sheetName,
    cellRef: binding.cellRef,
    cell: `${binding.sheetName}!${binding.cellRef}`,
  };
}

function cellParams(adjustment: AdjustmentMaterialisation): Readonly<Record<string, unknown>> {
  return {
    ...bindingCellParams(adjustment),
    originalValue: adjustment.originalValue,
    draftValue: adjustment.draftValue,
  };
}

function actorValue(actor: SubmissionActor): SubmissionActor {
  if (!actor.userId.trim() || !actor.entityId.trim()) {
    throw new SubmissionCommitError('UNAUTHORISED', 'An actor user_id and entity_id are required.');
  }
  return { userId: actor.userId.trim(), entityId: actor.entityId.trim() };
}

function assertActorOwnsSubmission(submission: SubmissionRecord, actor: SubmissionActor): void {
  if (submission.entityId !== actor.entityId) {
    throw new SubmissionCommitError(
      'UNAUTHORISED',
      'The actor entity does not own this submission.',
    );
  }
}

async function assertConsolidationReady(
  transaction: SubmissionTransactionRepository,
  submission: SubmissionRecord,
): Promise<void> {
  if (submission.kind !== 'CONSOLIDATED') return;
  const consolidation = await transaction.getConsolidationReadiness(submission.submissionId);
  if (!consolidation) {
    throw new SubmissionCommitError('NOT_FOUND', 'The consolidated submission was not found.', {
      submissionId: submission.submissionId,
    });
  }
  if (consolidation.readiness !== 'READY') {
    throw new SubmissionCommitError(
      'CONSOLIDATION_NOT_READY',
      'The consolidated submission does not have the exact current approved child set.',
      {
        submissionId: submission.submissionId,
        readiness: consolidation.readiness,
        eligibleCount: consolidation.eligibleCount,
        approvedCount: consolidation.approvedCount,
        pinnedCount: consolidation.pinnedCount,
      },
    );
  }
}

function assertTransition(submission: SubmissionRecord, target: SubmissionState): void {
  if (!canTransition(submission.state, target)) {
    throw new SubmissionCommitError(
      'ILLEGAL_TRANSITION',
      `Cannot move submission from ${submission.state} to ${target}.`,
    );
  }
}

function assertStateOnlyTransition(
  submission: SubmissionRecord,
  target: SubmissionState,
): NonNullable<ReturnType<typeof getTransition>> {
  const transition = getTransition(submission.state, target);
  // SUBMITTED and APPROVED are deliberately not reachable through the
  // generic endpoint. Their dedicated endpoints run D52 and server-side
  // recalculation/fact writes respectively. A NEW_VERSION transition has its
  // own atomic revision operation and cannot be reduced to a state update.
  if (
    transition === undefined
    || target === 'PROCESSING'
    || (submission.state === 'PROCESSING' && target === 'DRAFT')
    || target === 'SUBMITTED'
    || target === 'APPROVED'
    || isNewVersionTransition(submission.state, target)
  ) {
    throw new SubmissionCommitError(
      'ILLEGAL_TRANSITION',
      `Cannot move submission from ${submission.state} to ${target}.`,
    );
  }
  return transition;
}

function transitionComment(
  transition: NonNullable<ReturnType<typeof getTransition>>,
  commentInput?: string,
): string | null {
  const comment = commentInput?.trim() || null;
  if (transition.commentRequired && comment === null) {
    throw new SubmissionCommitError(
      'COMMENT_REQUIRED',
      'This submission transition requires a comment.',
    );
  }
  return comment;
}

function numericValue(value: CellValue, binding: BindingRecord): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new SubmissionCommitError(
      'VALUE_INVALID',
      `Binding ${binding.bindingId} did not recalculate to a finite number.`,
      bindingCellParams(binding),
    );
  }
  return String(value);
}

function numericOrNull(value: CellValue): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function assertMinimumCashComment(
  materialised: MaterialisedWorkbook,
  indicatorCodeById: ReadonlyMap<string, string>,
  engine: ICalcEngine,
  session: Parameters<ICalcEngine['getValue']>[0],
  recalculated: ReadonlyMap<string, CellValue>,
  comment: string | null,
): void {
  const values = materialised.bindings.flatMap((binding) => {
    const indicatorCode = indicatorCodeById.get(binding.indicatorId);
    if (indicatorCode !== 'CASH_CLOSING' && indicatorCode !== 'CASH_MIN_BUFFER') {
      return [];
    }
    return [{
      indicatorCode,
      periodOffset: binding.periodOffset,
      value: numericOrNull(calculatedValue(engine, session, recalculated, binding)),
      owning: binding.sourceType !== null,
    }];
  });
  const shortfallOffsets = shortfallPeriodOffsets(values);
  if (shortfallOffsets.length === 0 || comment !== null) return;
  throw new SubmissionCommitError(
    'MIN_CASH_COMMENT_REQUIRED',
    'A submit comment is required when the computed closing balance is below the minimum cash buffer.',
    { periodOffsets: shortfallOffsets },
  );
}

/**
 * A MEMBER cell may hold only a code the tenant's vocabulary declares. This is
 * the control the workbook it replaces does not have — a dropdown exists there
 * and paste walks straight past it.
 *
 * A blank cell is skipped: the registration form is 100 rows and a unit with
 * 20 objectives leaves 80 empty, exactly as factsFromCalculation skips an
 * empty INPUT cell. Two batched queries, never one per cell.
 */
async function assertMemberValues(
  bindingRepository: BindingRepository,
  tenantId: string,
  materialised: MaterialisedWorkbook,
  engine: ICalcEngine,
  session: Parameters<ICalcEngine['getValue']>[0],
  recalculated: ReadonlyMap<string, CellValue>,
): Promise<void> {
  const typed = materialised.bindings.flatMap((binding) => {
    if (binding.valueType !== 'MEMBER' || binding.direction !== 'WRITE' || binding.sourceType !== 'INPUT') {
      return [];
    }
    const value = calculatedValue(engine, session, recalculated, binding);
    if (value === null || value === '') {
      return [];
    }
    return [{ binding, code: String(value) }];
  });
  if (typed.length === 0) return;

  const dimensionByIndicator = new Map(
    (await bindingRepository.getIndicators(tenantId, [...new Set(typed.map((cell) => cell.binding.indicatorId))]))
      .map((indicator) => [indicator.indicatorId, indicator.dimensionId] as const),
  );
  const refKey = (dimensionId: string, code: string) => `${dimensionId}\u0000${code}`;
  const refs = typed.flatMap((cell) => {
    const dimensionId = dimensionByIndicator.get(cell.binding.indicatorId);
    return dimensionId ? [{ dimensionId, code: cell.code }] : [];
  });
  const known = new Set(
    (await bindingRepository.findKnownMemberValues(tenantId, refs)).map((ref) => refKey(ref.dimensionId, ref.code)),
  );

  for (const cell of typed) {
    const dimensionId = dimensionByIndicator.get(cell.binding.indicatorId);
    if (dimensionId && known.has(refKey(dimensionId, cell.code))) {
      continue;
    }
    throw new SubmissionCommitError(
      'MEMBER_VALUE_UNKNOWN',
      `MEMBER_VALUE_UNKNOWN: ${cell.binding.sheetName}!${cell.binding.cellRef} holds "${cell.code}", which the catalogue does not declare.`,
      { sheetName: cell.binding.sheetName, cellRef: cell.binding.cellRef, value: cell.code },
    );
  }
}

const REGISTRATION_REQUIRED_INDICATORS = [
  'OBJ_CODE',
  'OBJ_OWNER',
  'OBJ_LEVEL_1',
  'OBJ_LEVEL_2',
  'OBJ_LEVEL_3',
  'OBJ_MEASURE',
  'OBJ_DETAIL',
  'OBJ_TARGET',
] as const;
const REGISTRATION_INDICATORS = new Set<string>([
  ...REGISTRATION_REQUIRED_INDICATORS,
  'OBJ_TCT_LINK',
]);
const OBJECTIVE_CODE_PATTERN = /^[A-Z0-9]+-[A-Z0-9]+-\d{2}$/;

type RegistrationIndicatorCode = typeof REGISTRATION_REQUIRED_INDICATORS[number] | 'OBJ_TCT_LINK';

export interface ObjectiveRegisterRow {
  readonly sheetName: string;
  readonly row: number;
  readonly cells: ReadonlyMap<RegistrationIndicatorCode, {
    readonly binding: BindingRecord;
    readonly value: string | null;
  }>;
}

function registrationValue(value: CellValue): string | null {
  if (value === null) return null;
  const text = typeof value === 'string' ? value : String(value);
  return text.trim() === '' ? null : text.trim();
}

function registrationCellLabel(binding: BindingRecord): string {
  return `${binding.sheetName}!${binding.cellRef}`;
}

/** Read the row-shaped qualitative contract of the annual objective register. */
export function readObjectiveRegisterRows(
  materialised: MaterialisedWorkbook,
  engine: ICalcEngine,
  session: Parameters<ICalcEngine['getValue']>[0],
  recalculated: ReadonlyMap<string, CellValue>,
): readonly ObjectiveRegisterRow[] {
  const rows = new Map<string, ObjectiveRegisterRow>();
  for (const binding of materialised.bindings) {
    const indicatorCode = binding.indicatorCode;
    if (!indicatorCode || !REGISTRATION_INDICATORS.has(indicatorCode)) continue;
    const address = addressFor(binding);
    const rowKey = `${address.sheet}\u0000${address.row}`;
    const row = rows.get(rowKey) ?? {
      sheetName: address.sheet,
      row: address.row,
      cells: new Map<RegistrationIndicatorCode, { binding: BindingRecord; value: string | null }>(),
    };
    (row.cells as Map<RegistrationIndicatorCode, { binding: BindingRecord; value: string | null }>).set(
      indicatorCode as RegistrationIndicatorCode,
      {
        binding,
        value: registrationValue(calculatedValue(engine, session, recalculated, binding)),
      },
    );
    rows.set(rowKey, row);
  }

  return [...rows.values()];
}

/** Validate the row-shaped qualitative contract of the annual objective register. */
function assertObjectiveRegisterValues(
  materialised: MaterialisedWorkbook,
  engine: ICalcEngine,
  session: Parameters<ICalcEngine['getValue']>[0],
  recalculated: ReadonlyMap<string, CellValue>,
): void {
  const rows = readObjectiveRegisterRows(materialised, engine, session, recalculated);

  const populatedRows = [...rows.values()].filter((row) => (
    [...row.cells.values()].some((cell) => cell.value !== null)
  ));
  for (const row of populatedRows) {
    const missing = REGISTRATION_REQUIRED_INDICATORS.filter((indicator) => row.cells.get(indicator)?.value === null);
    if (missing.length === 0) continue;
    const anchor = row.cells.get('OBJ_CODE')?.binding ?? [...row.cells.values()][0]?.binding;
    if (!anchor) continue;
    throw new SubmissionCommitError(
      'REGISTRATION_ROW_INCOMPLETE',
      'An objective register row is partially filled.',
      {
        cell: registrationCellLabel(anchor),
        row: row.row + 1,
        missing: missing.join(', '),
      },
    );
  }

  const firstPairByValue = new Map<string, {
    readonly code: string;
    readonly measure: string;
    readonly codeBinding: BindingRecord;
    readonly measureBinding: BindingRecord;
  }>();
  for (const row of populatedRows) {
    const codeCell = row.cells.get('OBJ_CODE');
    const measureCell = row.cells.get('OBJ_MEASURE');
    const code = codeCell?.value ?? null;
    const measure = measureCell?.value ?? null;
    if (!codeCell || code === null || !measureCell || measure === null) continue;
    const key = `${code}\u0000${measure}`;
    const first = firstPairByValue.get(key);
    if (first) {
      throw new SubmissionCommitError(
        'OBJECTIVE_CODE_DUPLICATE',
        'An objective register code and measure pair is used by more than one row.',
        {
          cell: registrationCellLabel(codeCell.binding),
          firstCell: registrationCellLabel(first.codeBinding),
          measureCell: registrationCellLabel(measureCell.binding),
          firstMeasureCell: registrationCellLabel(first.measureBinding),
          measure,
          value: code,
        },
      );
    }
    firstPairByValue.set(key, {
      code,
      measure,
      codeBinding: codeCell.binding,
      measureBinding: measureCell.binding,
    });
    if (!OBJECTIVE_CODE_PATTERN.test(code)) {
      throw new SubmissionCommitError(
        'OBJECTIVE_CODE_MALFORMED',
        'An objective register code has an invalid shape.',
        {
          cell: registrationCellLabel(codeCell.binding),
          value: code,
        },
      );
    }
  }
}

function isObjectiveRegister(materialised: MaterialisedWorkbook): boolean {
  return materialised.bindings.some((binding) => (
    typeof binding.indicatorCode === 'string'
    && REGISTRATION_INDICATORS.has(binding.indicatorCode)
  ));
}

function objectiveProjectionRows(
  materialised: MaterialisedWorkbook,
  engine: ICalcEngine,
  session: Parameters<ICalcEngine['getValue']>[0],
  recalculated: ReadonlyMap<string, CellValue>,
): readonly ObjectiveRegisterProjectionRow[] {
  const rows = readObjectiveRegisterRows(materialised, engine, session, recalculated);
  return rows
    .filter((row) => [...row.cells.values()].some((cell) => cell.value !== null))
    .map((row) => {
      const value = (indicator: RegistrationIndicatorCode): string | null => (
        row.cells.get(indicator)?.value ?? null
      );
      const objectiveCode = value('OBJ_CODE');
      const ownerDepartment = value('OBJ_OWNER');
      const level1 = value('OBJ_LEVEL_1');
      const level2 = value('OBJ_LEVEL_2');
      const level3 = value('OBJ_LEVEL_3');
      const measure = value('OBJ_MEASURE');
      const detail = value('OBJ_DETAIL');
      const targetText = value('OBJ_TARGET');
      if (
        objectiveCode === null
        || ownerDepartment === null
        || level1 === null
        || level2 === null
        || level3 === null
        || measure === null
        || detail === null
        || targetText === null
      ) {
        throw new SubmissionCommitError(
          'REGISTRATION_ROW_INCOMPLETE',
          'An objective register row is partially filled.',
          { row: row.row + 1 },
        );
      }
      return {
        objectiveCode,
        ownerDepartment,
        level1,
        level2,
        level3,
        tctObjectiveLink: value('OBJ_TCT_LINK'),
        measure,
        detail,
        targetText,
      };
    });
}

function assertAdjustmentReasons(materialised: MaterialisedWorkbook): void {
  for (const adjustment of materialised.adjustments) {
    if (!adjustmentReasonRequired({
      originalValue: adjustment.originalValue,
      draftValue: adjustment.draftValue,
      draftReason: adjustment.draftReason,
    })) {
      continue;
    }
    throw new SubmissionCommitError(
      'ADJUSTMENT_REASON_STALE',
      `Adjustment ${adjustment.sheetName}!${adjustment.cellRef} changed without a unit reason.`,
      cellParams(adjustment),
    );
  }
}

function assertMaterialisationSucceeded(materialised: MaterialisedWorkbook): void {
  const blockingIssues = materialised.issues.filter((issue) => issue.severity === 'ERROR');
  if (blockingIssues.length === 0) {
    return;
  }
  throw new SubmissionCommitError(
    'MATERIALISE_FAILED',
    `Submission materialisation failed with ${blockingIssues.length} error(s).`,
    {
      issueCodes: blockingIssues.map((issue) => issue.code),
      issues: blockingIssues.map((issue) => ({
        code: issue.code,
        sheetName: issue.sheetName,
        cellRef: issue.cellRef,
        messageKey: issue.messageKey,
        params: issue.params,
      })),
    },
  );
}

function addressFor(binding: BindingRecord) {
  try {
    return parseA1(`${binding.sheetName}!${binding.cellRef}`);
  } catch {
    throw new SubmissionCommitError(
      'VALUE_INVALID',
      `Binding ${binding.bindingId} has an invalid cell address.`,
      bindingCellParams(binding),
    );
  }
}

function currencyFor(
  materialised: MaterialisedWorkbook,
  binding: BindingRecord,
  currencies: ReadonlySet<string>,
): string {
  const address = addressFor(binding);
  const direct = materialised.currencyByCell.get(cellKey(address));
  if (direct) return direct;
  if (binding.currencyCode) return binding.currencyCode;
  if (currencies.size === 1) return [...currencies][0]!;
  throw new SubmissionCommitError(
    'CURRENCY_UNRESOLVED',
    `No native currency can be resolved for binding ${binding.bindingId}.`,
  );
}

function calculatedValue(
  engine: ICalcEngine,
  session: Parameters<ICalcEngine['getValue']>[0],
  recalculated: ReadonlyMap<string, CellValue>,
  binding: BindingRecord,
): CellValue {
  const address = addressFor(binding);
  const key = cellKey(address);
  const value = recalculated.has(key)
    ? recalculated.get(key) ?? null
    : engine.getValue(session, address);
  return value;
}

function factsFromCalculation(
  submission: SubmissionRecord,
  actor: SubmissionActor,
  snapshotId: string,
  materialised: MaterialisedWorkbook,
  engine: ICalcEngine,
  session: Parameters<ICalcEngine['getValue']>[0],
  recalculated: ReadonlyMap<string, CellValue>,
): readonly FactWrite[] {
  const currencies = new Set(materialised.currencyByCell.values());
  if (currencies.size > 1) {
    throw new SubmissionCommitError(
      'CURRENCY_UNRESOLVED',
      'Approval refuses a calculation with more than one native currency.',
    );
  }

  // A consolidated submission is an approved, pinned roll-up object. Its
  // CHILDREN values are recalculated from consolidation_input above, but the
  // parent has no owning unit components to write into fact_value. Treating
  // its empty WRITE/DERIVED layout cells as unit facts would both fail with
  // VALUE_INVALID and create a second, unpinned source of truth.
  if (submission.kind === 'CONSOLIDATED') {
    return [];
  }

  const facts: FactWrite[] = [];
  for (const binding of materialised.bindings) {
    let sourceType: FactWrite['sourceType'] | undefined;
    if (binding.direction === 'WRITE' && binding.sourceType === 'INPUT') {
      sourceType = 'INPUT';
    } else if (binding.direction === 'WRITE' && binding.sourceType === 'ADJUSTMENT') {
      sourceType = 'ADJUSTMENT';
    } else if (binding.direction === 'READ' && binding.sourceType === 'DERIVED') {
      sourceType = 'DERIVED';
    } else {
      continue;
    }

    // A qualitative binding carries the unit's own words. fact_value.value_num
    // is NUMERIC(38,9) NOT NULL, so there is no coordinate for it — and it needs
    // none: 0027 freezes the cell outside DRAFT/RETURNED and 0025's
    // rendered_hash covers every cell the approved workbook rendered.
    //
    // This skip also bypasses the component-key, period, adjustment-reason and
    // currency machinery below, which is safe only because
    // indicator_qualitative_is_input_only forbids a qualitative ADJUSTMENT or
    // DERIVED binding at the database. If that constraint is ever relaxed, this
    // early exit becomes wrong.
    if (!NUMERIC_VALUE_TYPES.has(binding.valueType)) {
      continue;
    }

    if (!binding.componentKey) {
      throw new SubmissionCommitError(
        'VALUE_INVALID',
        `Owning binding ${binding.bindingId} has no component key.`,
      );
    }

    const period = materialised.periodByBinding.get(binding.bindingId);
    if (!period) {
      throw new SubmissionCommitError(
        'MATERIALISE_FAILED',
        `Binding ${binding.bindingId} has no resolved period coordinate.`,
        { issueCodes: ['PERIOD_OFFSET_OUT_OF_RANGE'] },
      );
    }

    const value = calculatedValue(engine, session, recalculated, binding);
    // Empty INPUT and ADJUSTMENT cells mean that this period has no new value.
    // Skipping either one does not retract an earlier live fact: fact_value is
    // INSERT-only, so the user must enter 0 for an explicit correction at that
    // coordinate. DERIVED cells still go through numericValue and refuse a
    // missing calculation.
    if ((sourceType === 'INPUT' || sourceType === 'ADJUSTMENT') && value === null) {
      continue;
    }
    const valueNum = numericValue(value, binding);
    let reason: string | null = null;
    if (sourceType === 'ADJUSTMENT') {
      const adjustment = materialised.adjustments.find((candidate) => (
        candidate.bindingId === binding.bindingId
      ));
      if (!adjustment) {
        throw new SubmissionCommitError(
          'ADJUSTMENT_REASON_MISSING',
          `Adjustment ${binding.sheetName}!${binding.cellRef} has no materialised reason context.`,
          { bindingId: binding.bindingId, sheetName: binding.sheetName, cellRef: binding.cellRef },
        );
      }
      if (adjustmentReasonRequired({
        originalValue: adjustment.originalValue,
        draftValue: adjustment.draftValue,
        draftReason: adjustment.draftReason,
      })) {
        throw new SubmissionCommitError(
          'ADJUSTMENT_REASON_STALE',
          `Adjustment ${adjustment.sheetName}!${adjustment.cellRef} changed without a unit reason.`,
          cellParams(adjustment),
        );
      }
      const unchanged = adjustment.originalValue === adjustment.draftValue;
      reason = adjustment.draftReason
        || (unchanged ? adjustment.priorFactReason : null)
        || ((!adjustment.hasPriorFact || unchanged) ? binding.adjustmentReason ?? null : null);
      if (!reason) {
        throw new SubmissionCommitError(
          'ADJUSTMENT_REASON_MISSING',
          `Adjustment ${adjustment.sheetName}!${adjustment.cellRef} has no available reason.`,
          cellParams(adjustment),
        );
      }
    }

    facts.push({
      factId: randomUUID(),
      entityId: submission.entityId,
      periodId: period.periodId,
      indicatorId: binding.indicatorId,
      scenarioId: submission.scenarioId,
      dimTupleId: binding.dimTupleId,
      fiscalYear: period.fiscalYear,
      sourceType,
      componentKey: binding.componentKey,
      valueNum,
      currencyCode: currencyFor(materialised, binding, currencies),
      createdBy: actor.userId,
      submissionId: submission.submissionId,
      snapshotId,
      reason,
    });
  }
  return facts;
}

export class SubmissionCommitService {
  private readonly cache: PublishedWorkbookCache;

  constructor(
    private readonly repository: SubmissionRepository,
    private readonly fileStore: import('../binding/types').WorkbookFileStore,
    private readonly engineFactory: () => ICalcEngine,
    cache?: PublishedWorkbookCache,
  ) {
    this.cache = cache ?? new PublishedWorkbookCache();
  }

  private async recalculateSubmission(
    transaction: SubmissionTransactionRepository,
    submission: SubmissionRecord,
    actor: SubmissionActor,
    submissionComment: string | null,
  ): Promise<void> {
    const materialised = await new BindingService(
      transaction.bindingRepository,
      this.fileStore,
      this.cache,
    ).materialise({
      tvId: submission.tvId,
      entityId: submission.entityId,
      periodId: submission.periodId,
      scenarioId: submission.scenarioId,
      watermark: new Date(),
      evalContext: { today: new Date().toISOString().slice(0, 10) },
      ...(submission.kind === 'CONSOLIDATED'
        ? { consolidatedSubmissionId: submission.submissionId }
        : {}),
    });
    assertMaterialisationSucceeded(materialised);
    assertAdjustmentReasons(materialised);

    // D52/R5 — submit validates the server's recalculation, not browser
    // values. This is intentionally separate from approve's calculation;
    // the session is always disposed even when the comment rule refuses.
    const engine = this.engineFactory();
    let session: Parameters<ICalcEngine['getValue']>[0] | undefined;
    try {
      session = await engine.loadWorkbook(
        materialised.def,
        materialised.inputs,
        { platformData: materialised.platformData },
      );
      const recalculated = await engine.recalcAll(session);
      assertMinimumCashComment(
        materialised,
        materialised.indicatorCodeById,
        engine,
        session,
        recalculated,
        submissionComment,
      );
      assertObjectiveRegisterValues(materialised, engine, session, recalculated);
      await assertMemberValues(
        transaction.bindingRepository,
        submission.tenantId,
        materialised,
        engine,
        session,
        recalculated,
      );
    } finally {
      if (session) engine.dispose(session);
    }
  }

  async claimProcessing(
    submissionId: string,
    actorInput: SubmissionActor,
    comment: string | undefined,
    idempotencyKey: string,
  ): Promise<SubmissionClaimResult> {
    const actor = actorValue(actorInput);
    const submissionComment = comment?.trim() || null;
    return this.repository.withTransaction(async (transaction) => {
      const existing = await transaction.getSubmissionEventById(idempotencyKey);
      if (existing) {
        if (
          existing.tenantId !== (await transaction.getSubmission(submissionId))?.tenantId
          || existing.event.submissionId !== submissionId
          || existing.event.fromState !== 'DRAFT'
          || existing.event.toState !== 'PROCESSING'
          || existing.event.actor !== actor.userId
          || existing.event.comment !== submissionComment
        ) {
          throw new SubmissionCommitError(
            'CONFLICT',
            'The submit token is already used for a different submission or actor.',
            { idempotencyKey, submissionId },
          );
        }
        return {
          kind: 'REPLAYED',
          result: {
            submissionId,
            snapshotId: null,
            factsWritten: 0,
            event: existing.event,
          },
        };
      }

      const submission = await transaction.getSubmission(submissionId);
      if (!submission) {
        throw new SubmissionCommitError('NOT_FOUND', `Submission ${submissionId} was not found.`);
      }
      assertActorOwnsSubmission(submission, actor);
      assertTransition(submission, 'PROCESSING');

      let claimed = await transaction.compareAndSetState({
        submissionId,
        from: 'DRAFT',
        to: 'PROCESSING',
        lockTimeoutMs: 250,
      });
      if (!claimed) {
        // A lock timeout is reported as a false CAS after the repository rolls
        // back to its savepoint. If the old snapshot is still DRAFT, give the
        // competing inline transaction one more bounded chance to commit; a
        // successful submit must not become a 409 merely because its final
        // UPDATE crossed the 250 ms lock boundary.
        let current = await transaction.getSubmission(submissionId);
        if (current?.state === 'DRAFT') {
          claimed = await transaction.compareAndSetState({
            submissionId,
            from: 'DRAFT',
            to: 'PROCESSING',
            lockTimeoutMs: 250,
          });
          if (!claimed) current = await transaction.getSubmission(submissionId);
        }
        if (!claimed && current?.state === 'SUBMITTED') {
          return {
            kind: 'REPLAYED',
            result: {
              submissionId,
              snapshotId: current.snapshot?.snapshotId ?? null,
              factsWritten: 0,
              event: null,
            },
          };
        }
        if (!claimed && current?.state === 'DRAFT') {
          const contendedEvent = await transaction.getSubmissionEventById(idempotencyKey);
          if (contendedEvent === undefined) {
            throw new SubmissionCommitError(
              'SUBMIT_CONTENDED',
              'The submission was concurrently busy; retry the same submit.',
              { submissionId },
            );
          }
        }
        if (!claimed) {
          return this.replayProcessingClaim(
            transaction,
            current ?? submission,
            actor,
            submissionComment,
            idempotencyKey,
            'STATE_CLAIM',
          );
        }
      }

      const event = await transaction.insertIdempotentSubmissionEvent({
        eventId: idempotencyKey,
        submissionId,
        from: 'DRAFT',
        to: 'PROCESSING',
        actor: actor.userId,
        comment: submissionComment,
      });
      if (event) {
        return {
          kind: 'CLAIMED',
          result: { submissionId, snapshotId: null, factsWritten: 0, event },
        };
      }

      // The primary-key conflict may be a token owned by another tenant. The
      // lookup is tenant-scoped and therefore returns no row for that case;
      // either way, replay is allowed only after both identities match.
      const conflicted = await transaction.getSubmissionEventById(idempotencyKey);
      if (
        conflicted?.tenantId !== submission.tenantId
        || conflicted.event.submissionId !== submissionId
        || conflicted.event.fromState !== 'DRAFT'
        || conflicted.event.toState !== 'PROCESSING'
        || conflicted.event.actor !== actor.userId
        || conflicted.event.comment !== submissionComment
      ) {
        throw new SubmissionCommitError(
          'CONFLICT',
          'The submit token is already used for a different tenant or submission.',
          { idempotencyKey, submissionId },
        );
      }
      return {
        kind: 'REPLAYED',
        result: {
          submissionId,
          snapshotId: null,
          factsWritten: 0,
          event: conflicted.event,
        },
      };
    });
  }

  /**
   * F68 — one refusal, two observable conditions, and the message asserted the
   * one it could not see.
   *
   * A caller arriving after another submit has committed loses the state claim
   * with a token that has **never been used**, and was told "the submit token
   * is already used for a different tenant or submission". Its key was fine;
   * the submission was taken. Same shape as F63: a code named for what was
   * inferred rather than for what the call site can observe.
   *
   * The two are separable without any new information. A token conflict is
   * reached only when the primary key actually collided, which proves the token
   * exists even when a tenant-scoped lookup cannot see it (`event_id` is a
   * global PK). A lost state claim proves nothing about the token at all — so
   * when the lookup also returns nothing, the only true statement left is about
   * the submission.
   */
  private async replayProcessingClaim(
    transaction: SubmissionTransactionRepository,
    submission: SubmissionRecord,
    actor: SubmissionActor,
    submissionComment: string | null,
    idempotencyKey: string,
    lostBy: 'STATE_CLAIM' | 'TOKEN_CONFLICT',
  ): Promise<SubmissionClaimResult> {
    const conflicted = await transaction.getSubmissionEventById(idempotencyKey);
    if (
      conflicted?.tenantId !== submission.tenantId
      || conflicted.event.submissionId !== submission.submissionId
      || conflicted.event.fromState !== 'DRAFT'
      || conflicted.event.toState !== 'PROCESSING'
      || conflicted.event.actor !== actor.userId
      || conflicted.event.comment !== submissionComment
    ) {
      if (lostBy === 'STATE_CLAIM' && conflicted === undefined) {
        throw new SubmissionCommitError(
          'SUBMIT_ALREADY_CLAIMED',
          'Another submit already claimed this submission.',
          { submissionId: submission.submissionId, state: submission.state },
        );
      }
      throw new SubmissionCommitError(
        'CONFLICT',
        'The submit token is already used for a different tenant or submission.',
        { idempotencyKey, submissionId: submission.submissionId },
      );
    }
    return {
      kind: 'REPLAYED',
      result: {
        submissionId: submission.submissionId,
        snapshotId: null,
        factsWritten: 0,
        event: conflicted.event,
      },
    };
  }

  async recoverProcessingFailure(
    submissionId: string,
    actorInput: SubmissionActor,
    failureCode: SubmissionFailureCode,
  ): Promise<CommitResult> {
    const actor = actorValue(actorInput);
    return this.repository.withTransaction(async (transaction) => {
      const submission = await transaction.getSubmission(submissionId);
      if (!submission) {
        throw new SubmissionCommitError('NOT_FOUND', `Submission ${submissionId} was not found.`);
      }
      assertActorOwnsSubmission(submission, actor);
      if (submission.state !== 'PROCESSING') {
        throw new SubmissionCommitError(
          'CONFLICT',
          `Cannot return submission from ${submission.state} to DRAFT after a failed submit.`,
          { submissionId, state: submission.state },
        );
      }
      if (!await transaction.compareAndSetState({
        submissionId,
        from: 'PROCESSING',
        to: 'DRAFT',
      })) {
        throw new SubmissionCommitError(
          'CONFLICT',
          'The submission changed before the failed submit could be recorded.',
          { submissionId },
        );
      }
      const event = await transaction.insertSubmissionEvent({
        submissionId,
        from: 'PROCESSING',
        to: 'DRAFT',
        actor: actor.userId,
        comment: null,
        failureCode,
      });
      return { submissionId, snapshotId: null, factsWritten: 0, event };
    });
  }

  /**
   * D28 fallback 2 — this is the one recalculation function used by HTTP and
   * pg-boss. `RETURNED` uses the same calculation body for compatibility with
   * the already-approved state machine, but it does not acquire PROCESSING:
   * adding that transition is a separate state-machine decision.
   */
  private async processSubmittedTransition(
    submissionId: string,
    actorInput: SubmissionActor,
    comment: string | undefined,
    fromState: 'PROCESSING' | 'RETURNED',
    idempotencyKey?: string,
  ): Promise<CommitResult> {
    const actor = actorValue(actorInput);
    const submissionComment = comment?.trim() || null;
    return this.repository.withTransaction(async (transaction) => {
      const existing = idempotencyKey
        ? await transaction.getSubmissionEventById(idempotencyKey)
        : undefined;
      const submission = await transaction.getSubmission(submissionId);
      if (!submission) {
        throw new SubmissionCommitError('NOT_FOUND', `Submission ${submissionId} was not found.`);
      }
      assertActorOwnsSubmission(submission, actor);
      if (existing) {
        if (
          existing.tenantId !== submission.tenantId
          || existing.event.submissionId !== submissionId
          || existing.event.fromState !== fromState
          || existing.event.toState !== 'SUBMITTED'
          || existing.event.actor !== actor.userId
          || existing.event.comment !== submissionComment
        ) {
          throw new SubmissionCommitError(
            'CONFLICT',
            'The submit token is already used for a different tenant or submission.',
            { idempotencyKey, submissionId },
          );
        }
        return {
          submissionId,
          snapshotId: submission.snapshot?.snapshotId ?? null,
          factsWritten: 0,
          event: existing.event,
        };
      }
      if (submission.state === 'SUBMITTED') {
        return {
          submissionId,
          snapshotId: submission.snapshot?.snapshotId ?? null,
          factsWritten: 0,
          event: null,
        };
      }
      if (submission.state !== fromState) {
        throw new SubmissionCommitError(
          'ILLEGAL_TRANSITION',
          `Cannot process submission from ${submission.state}.`,
        );
      }

      await assertConsolidationReady(transaction, submission);
      await this.recalculateSubmission(transaction, submission, actor, submissionComment);

      if (!await transaction.compareAndSetState({
        submissionId,
        from: fromState,
        to: 'SUBMITTED',
      })) {
        throw new SubmissionCommitError('CONFLICT', 'The submission changed before it was submitted.');
      }

      const snapshot = await transaction.createSnapshot({
        submissionId,
        tvId: submission.tvId,
      });
      await transaction.pointSubmissionAtSnapshot(submissionId, snapshot.snapshotId);
      const event = idempotencyKey
        ? await transaction.insertIdempotentSubmissionEvent({
          eventId: idempotencyKey,
          submissionId,
          from: fromState,
          to: 'SUBMITTED',
          actor: actor.userId,
          comment: submissionComment,
        })
        : await transaction.insertSubmissionEvent({
          submissionId,
          from: fromState,
          to: 'SUBMITTED',
          actor: actor.userId,
          comment: submissionComment,
        });
      if (!event) {
        // A token collision is never a replay until the tenant, submission,
        // transition and actor all match. The lookup is tenant-scoped by the
        // repository, so a collision in another tenant cannot be disclosed.
        const conflicted = await transaction.getSubmissionEventById(idempotencyKey!);
        if (
          conflicted?.tenantId !== submission.tenantId
          || conflicted.event.submissionId !== submissionId
          || conflicted.event.fromState !== fromState
          || conflicted.event.toState !== 'SUBMITTED'
          || conflicted.event.actor !== actor.userId
          || conflicted.event.comment !== submissionComment
        ) {
          throw new SubmissionCommitError(
            'CONFLICT',
            'The submit token is already used for a different tenant or submission.',
            { idempotencyKey, submissionId },
          );
        }
        return {
          submissionId,
          snapshotId: snapshot.snapshotId,
          factsWritten: 0,
          event: conflicted.event,
        };
      }

      return { submissionId, snapshotId: snapshot.snapshotId, factsWritten: 0, event };
    });
  }

  /**
   * The direct HTTP attempt starts from DRAFT in one transaction. The
   * PROCESSING claim is committed together with the successful submit, so a
   * validation error rolls the transient state back to DRAFT. A timeout or a
   * shed request claims in its own transaction before entering this method;
   * that is why the same method also accepts PROCESSING below.
   */
  private async processDraft(
    submissionId: string,
    actorInput: SubmissionActor,
    comment: string | undefined,
    idempotencyKey: string,
  ): Promise<CommitResult> {
    const actor = actorValue(actorInput);
    const submissionComment = comment?.trim() || null;
    return this.repository.withTransaction(async (transaction) => {
      const existing = await transaction.getSubmissionEventById(idempotencyKey);
      const submission = await transaction.getSubmission(submissionId);
      if (!submission) {
        throw new SubmissionCommitError('NOT_FOUND', `Submission ${submissionId} was not found.`);
      }
      assertActorOwnsSubmission(submission, actor);
      if (existing) {
        if (
          existing.tenantId !== submission.tenantId
          || existing.event.submissionId !== submissionId
          || existing.event.fromState !== 'DRAFT'
          || existing.event.toState !== 'PROCESSING'
          || existing.event.actor !== actor.userId
          || existing.event.comment !== submissionComment
        ) {
          throw new SubmissionCommitError(
            'CONFLICT',
            'The submit token is already used for a different tenant or submission.',
            { idempotencyKey, submissionId },
          );
        }
        return {
          submissionId,
          snapshotId: submission.snapshot?.snapshotId ?? null,
          factsWritten: 0,
          event: existing.event,
        };
      }
      if (submission.state !== 'DRAFT') {
        throw new SubmissionCommitError(
          'CONFLICT',
          `Cannot start submit processing from ${submission.state}.`,
        );
      }

      await assertConsolidationReady(transaction, submission);
      // No state is committed until the server validation succeeds. This is
      // the synchronous failure path; shed/timeout requests already have a
      // durable PROCESSING claim and are retried by pg-boss instead.
      await this.recalculateSubmission(transaction, submission, actor, submissionComment);

      if (!await transaction.compareAndSetState({
        submissionId,
        from: 'DRAFT',
        to: 'PROCESSING',
      })) {
        return (await this.replayProcessingClaim(
          transaction,
          submission,
          actor,
          submissionComment,
          idempotencyKey,
          'STATE_CLAIM',
        )).result;
      }
      const claimEvent = await transaction.insertIdempotentSubmissionEvent({
        eventId: idempotencyKey,
        submissionId,
        from: 'DRAFT',
        to: 'PROCESSING',
        actor: actor.userId,
        comment: submissionComment,
      });
      if (!claimEvent) {
        return (await this.replayProcessingClaim(
          transaction,
          submission,
          actor,
          submissionComment,
          idempotencyKey,
          'TOKEN_CONFLICT',
        )).result;
      }
      if (!await transaction.compareAndSetState({
        submissionId,
        from: 'PROCESSING',
        to: 'SUBMITTED',
      })) {
        throw new SubmissionCommitError('CONFLICT', 'The submission changed before it was submitted.');
      }
      const snapshot = await transaction.createSnapshot({
        submissionId,
        tvId: submission.tvId,
      });
      await transaction.pointSubmissionAtSnapshot(submissionId, snapshot.snapshotId);
      const event = await transaction.insertSubmissionEvent({
        submissionId,
        from: 'PROCESSING',
        to: 'SUBMITTED',
        actor: actor.userId,
        comment: submissionComment,
      });
      return { submissionId, snapshotId: snapshot.snapshotId, factsWritten: 0, event };
    });
  }

  async processProcessing(
    submissionId: string,
    actorInput: SubmissionActor,
    comment?: string,
  ): Promise<CommitResult> {
    return this.processSubmittedTransition(submissionId, actorInput, comment, 'PROCESSING');
  }

  private async processReturned(
    submissionId: string,
    actorInput: SubmissionActor,
    comment: string | undefined,
    idempotencyKey: string,
  ): Promise<CommitResult> {
    return this.processSubmittedTransition(
      submissionId,
      actorInput,
      comment,
      'RETURNED',
      idempotencyKey,
    );
  }

  async processSubmit(
    submissionId: string,
    actorInput: SubmissionActor,
    comment: string | undefined,
    idempotencyKey: string,
  ): Promise<CommitResult> {
    const current = await this.repository.withTransaction((transaction) => (
      transaction.getSubmission(submissionId)
    ));
    if (current?.state === 'DRAFT') {
      return this.processDraft(submissionId, actorInput, comment, idempotencyKey);
    }
    if (current?.state === 'RETURNED') {
      return this.processReturned(submissionId, actorInput, comment, idempotencyKey);
    }
    return this.processProcessing(submissionId, actorInput, comment);
  }

  async submit(
    submissionId: string,
    actorInput: SubmissionActor,
    comment?: string,
    idempotencyKey: string = randomUUID(),
  ): Promise<CommitResult> {
    const current = await this.repository.withTransaction((transaction) => (
      transaction.getSubmission(submissionId)
    ));
    if (current?.state === 'DRAFT') {
      return this.processDraft(submissionId, actorInput, comment, idempotencyKey);
    }
    if (current?.state === 'RETURNED') {
      return this.processReturned(submissionId, actorInput, comment, idempotencyKey);
    }
    const claim = await this.claimProcessing(submissionId, actorInput, comment, idempotencyKey);
    if (claim.kind === 'REPLAYED') return claim.result;
    return this.processProcessing(submissionId, actorInput, comment);
  }

  async approve(
    submissionId: string,
    actorInput: SubmissionActor,
    authorization: SubmissionTransitionAuthorization,
    approvalInput?: string | SubmissionApprovalOptions,
  ): Promise<CommitResult> {
    const actor = actorValue(actorInput);
    const approval = typeof approvalInput === 'string'
      ? { comment: approvalInput }
      : approvalInput ?? {};
    const approvalComment = approval.comment?.trim() || null;
    const onBehalfOf = approval.onBehalfOf?.trim() || null;
    const signatureRef = approval.signatureRef?.trim() || null;
    return this.repository.withTransaction(async (transaction) => {
      const submission = await transaction.getSubmission(submissionId);
      if (!submission) {
        throw new SubmissionCommitError('NOT_FOUND', `Submission ${submissionId} was not found.`);
      }
      assertActorOwnsSubmission(submission, actor);
      assertTransition(submission, 'APPROVED');
      if (!isActorAuthorisedForTransition(
        { actor, roleCode: authorization.roleCode },
        submission,
        'APPROVED',
      )) {
        throw new SubmissionCommitError(
          'UNAUTHORISED',
          'The actor role cannot approve this submission.',
        );
      }
      if (!submission.snapshot) {
        throw new SubmissionCommitError(
          'SNAPSHOT_MISSING',
          `Submission ${submissionId} has no pinned derivation snapshot.`,
        );
      }

      const route = await transaction.getWorkflowRoute(submission.tvId, 1);
      if (!route) {
        throw new SubmissionCommitError(
          'ILLEGAL_TRANSITION',
          `No approval route exists for template version ${submission.tvId}.`,
          { tvId: submission.tvId, stepNo: 1 },
        );
      }

      // role_code is deliberately not matched here. workflow_route is keyed
      // only by tv_id, so the same step currently describes both UNIT and
      // CONSOLIDATED submissions. Entity ownership is the unambiguous rule
      // for this round; role matching remains an open workflow decision.
      if (!route.isFinal) {
        await transaction.insertApproval({
          submissionId,
          stepNo: route.stepNo,
          actor: actor.userId,
          comment: approvalComment,
          onBehalfOf,
          signatureRef,
        });
        return {
          submissionId,
          snapshotId: submission.snapshot.snapshotId,
          factsWritten: 0,
          event: null,
        };
      }

      await assertConsolidationReady(transaction, submission);
      if (!await transaction.compareAndSetState({
        submissionId,
        from: submission.state,
        to: 'APPROVED',
      })) {
        throw new SubmissionCommitError('CONFLICT', 'The submission changed before it was approved.');
      }

      const bindingService = new BindingService(
        transaction.bindingRepository,
        this.fileStore,
        this.cache,
      );
      const materialised = await bindingService.materialise({
        tvId: submission.tvId,
        entityId: submission.entityId,
        periodId: submission.periodId,
        scenarioId: submission.scenarioId,
        watermark: submission.snapshot.factWatermark,
        evalContext: submission.snapshot.evalContext,
        ...(submission.kind === 'CONSOLIDATED'
          ? { consolidatedSubmissionId: submission.submissionId }
          : {}),
      });
      assertMaterialisationSucceeded(materialised);
      assertAdjustmentReasons(materialised);

      const engine = this.engineFactory();
      let session: Parameters<ICalcEngine['getValue']>[0] | undefined;
      try {
        session = await engine.loadWorkbook(
          materialised.def,
          materialised.inputs,
          { platformData: materialised.platformData },
        );
        const recalculated = await engine.recalcAll(session);
        const facts = factsFromCalculation(
          submission,
          actor,
          submission.snapshot.snapshotId,
          materialised,
          engine,
          session,
          recalculated,
        );
        // D7-GAP — record what this approval rendered, over every coordinate,
        // so a figure that moves later is detectable without anyone having
        // enumerated the write path it moved through.
        const rendered = renderedCells(materialised.def, engine, session, recalculated);
        await transaction.insertFacts(facts);
        if (submission.kind !== 'CONSOLIDATED' && isObjectiveRegister(materialised)) {
          const rows = objectiveProjectionRows(materialised, engine, session, recalculated);
          if (rows.length > 0) {
            await transaction.projectObjectiveRegister({
              submission,
              actor: actor.userId,
              rows,
            });
          }
        }
        await transaction.insertApproval({
          submissionId,
          stepNo: route.stepNo,
          actor: actor.userId,
          comment: approvalComment,
          onBehalfOf,
          signatureRef,
          rendered: { hash: renderedHash(rendered), cellCount: rendered.size },
        });
        const event = await transaction.insertSubmissionEvent({
          submissionId,
          from: submission.state,
          to: 'APPROVED',
          actor: actor.userId,
          comment: approvalComment,
        });
        await transaction.insertApprovalAudit({
          submissionId,
          actor: actor.userId,
          snapshotId: submission.snapshot.snapshotId,
          factCount: facts.length,
        });
        return {
          submissionId,
          snapshotId: submission.snapshot.snapshotId,
          factsWritten: facts.length,
          event,
        };
      } finally {
        if (session) {
          engine.dispose(session);
        }
      }
    });
  }

  async revise(
    submissionId: string,
    actorInput: SubmissionActor,
    authorization: SubmissionTransitionAuthorization,
    commentInput?: string,
  ): Promise<CommitResult> {
    const actor = actorValue(actorInput);
    const comment = commentInput?.trim() || null;
    if (comment === null) {
      throw new SubmissionCommitError(
        'COMMENT_REQUIRED',
        'An approved submission revision requires a reason.',
        { submissionId },
      );
    }
    if (!isActorAuthorisedToOpenRevision(authorization)) {
      throw new SubmissionCommitError(
        'UNAUTHORISED',
        'Only a parent approver can open a submission revision.',
      );
    }
    return this.repository.withTransaction(async (transaction) => {
      const submission = await transaction.getSubmission(submissionId);
      if (!submission) {
        throw new SubmissionCommitError('NOT_FOUND', `Submission ${submissionId} was not found.`);
      }
      const bindings = await transaction.bindingRepository.getBindings(submission.tvId, submission.tenantId);
      if (bindings.some((binding) => (
        typeof binding.indicatorCode === 'string'
        && REGISTRATION_INDICATORS.has(binding.indicatorCode)
      ))) {
        throw new SubmissionCommitError(
          'OBJECTIVE_REGISTER_REVISION_UNSUPPORTED',
          'Opening a revision of an approved objective register is not supported.',
          { submissionId },
        );
      }
      const result = await transaction.createApprovedSubmissionVersion({
        submissionId,
        actor,
        comment,
      });
      return {
        submissionId: result.submissionId,
        snapshotId: null,
        factsWritten: 0,
        event: result.event,
      };
    });
  }

  /**
   * Apply a state-only transition from the shared map. Submit and approve are
   * intentionally not delegated here because they also enforce D52 or write
   * server-recalculated facts.
   */
  async transition(
    submissionId: string,
    actorInput: SubmissionActor,
    target: SubmissionState,
    authorization: SubmissionTransitionAuthorization,
    commentInput?: string,
  ): Promise<SubmissionEventRecord> {
    const actor = actorValue(actorInput);
    return this.repository.withTransaction(async (transaction) => {
      const submission = await transaction.getSubmission(submissionId);
      if (!submission) {
        throw new SubmissionCommitError('NOT_FOUND', `Submission ${submissionId} was not found.`);
      }
      // P9, restored: a target absent from the shared map is refused by the
      // state machine before the actor gate. Under D68 an owner can genuinely
      // lack a role's permission, so UNAUTHORISED is now a truthful answer for
      // a move that exists — but answering it for a move nobody can make tells
      // the caller they lack a permission that does not exist.
      if (getTransition(submission.state, target) === undefined) {
        throw new SubmissionCommitError(
          'ILLEGAL_TRANSITION',
          `Cannot move submission from ${submission.state} to ${target}.`,
        );
      }
      if (!isActorAuthorisedForTransition(
        { actor, roleCode: authorization.roleCode },
        submission,
        target,
      )) {
        throw new SubmissionCommitError(
          'UNAUTHORISED',
          'The actor entity cannot apply this submission transition.',
        );
      }
      const transition = assertStateOnlyTransition(submission, target);
      const comment = transitionComment(transition, commentInput);

      if (!await transaction.compareAndSetState({
        submissionId,
        from: submission.state,
        to: target,
      })) {
        throw new SubmissionCommitError('CONFLICT', 'The submission changed before its transition completed.');
      }

      return transaction.insertSubmissionEvent({
        submissionId,
        from: submission.state,
        to: target,
        actor: actor.userId,
        comment,
      });
    });
  }
}
