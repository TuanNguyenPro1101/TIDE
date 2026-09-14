import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  approveSubmissionRequestSchema,
  approveSubmissionResponseSchema,
  cellHistoryRequestSchema,
  cellHistoryResponseSchema,
  getSubmissionRequestSchema,
  getSubmissionResponseSchema,
  listSubmissionsRequestSchema,
  listSubmissionsResponseSchema,
  patchDraftCellsRequestSchema,
  patchDraftCellsResponseSchema,
  reviseSubmissionRequestSchema,
  reviseSubmissionResponseSchema,
  submitSubmissionRequestSchema,
  submitSubmissionResponseSchema,
  submissionEventsResponseSchema,
  refreshConsolidationInputsRequestSchema,
  refreshConsolidationInputsResponseSchema,
  transitionSubmissionRequestSchema,
  transitionSubmissionResponseSchema,
  type SubmissionApproval,
  type SubmissionSummary,
} from '@tide/shared';
import { cellKey, parseA1 } from '@tide/calc-engine';

import { mapApiError, validationHttpError } from '../http/api-errors';
import { RequestContextProvider } from '../http/request-context';
import { SubmissionApplicationService } from './application.service';
import { canActorEdit, legalTransitionsForActor } from './action-authorization';

function parseContract<T>(schema: { safeParse(input: unknown): { success: true; data: T } | { success: false; error: unknown } }, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw validationHttpError(parsed.error);
  return parsed.data;
}

function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

function summaryResponse(summary: {
  readonly submissionId: string;
  readonly tenantId: string;
  readonly tvId: string;
  readonly templateCode: string;
  readonly templateName: string;
  readonly entityId: string;
  readonly entityCode: string;
  readonly entityName: string;
  readonly periodId: string;
  readonly periodCode: string;
  readonly scenarioId: string;
  readonly kind: SubmissionSummary['kind'];
  readonly state: SubmissionSummary['state'];
  readonly versionNo: number;
  readonly supersedesId: string | null;
  readonly isCurrent: boolean;
  readonly dueAt: Date | string | null;
  readonly submittedAt: Date | string | null;
  readonly createdAt: Date | string;
}): SubmissionSummary {
  return {
    submissionId: summary.submissionId,
    tenantId: summary.tenantId,
    tvId: summary.tvId,
    templateCode: summary.templateCode,
    templateName: summary.templateName,
    entityId: summary.entityId,
    entityCode: summary.entityCode,
    entityName: summary.entityName,
    periodId: summary.periodId,
    periodCode: summary.periodCode,
    scenarioId: summary.scenarioId,
    kind: summary.kind,
    state: summary.state,
    versionNo: summary.versionNo,
    supersedesId: summary.supersedesId,
    isCurrent: summary.isCurrent,
    dueAt: iso(summary.dueAt),
    submittedAt: iso(summary.submittedAt),
    createdAt: iso(summary.createdAt)!,
  };
}

function approvalResponse(
  approval: {
    readonly actor: string;
    readonly actorName: string | null;
    readonly decision: 'APPROVED' | 'RETURNED';
    readonly at: Date | string;
    readonly onBehalfOf: string | null;
    readonly comment: string | null;
  } | null,
  summary: { readonly state: SubmissionSummary['state']; readonly versionNo: number },
  snapshotId: string | null,
): SubmissionApproval | null {
  if (approval === null || summary.state !== 'APPROVED' || approval.decision !== 'APPROVED') return null;
  return {
    actor: approval.actor,
    actorName: approval.actorName,
    decision: approval.decision,
    at: iso(approval.at)!,
    onBehalfOf: approval.onBehalfOf,
    comment: approval.comment,
    versionNo: summary.versionNo,
    snapshotId,
  };
}

function samePathId(pathId: string, bodyId: string): void {
  if (pathId !== bodyId) {
    throw validationHttpError({ issues: [{ path: ['submissionId'], code: 'custom' }] });
  }
}

function queryInput(query: Record<string, unknown>): Record<string, unknown> {
  const input = { ...query };
  for (const key of ['page', 'pageSize']) {
    if (typeof input[key] === 'string') input[key] = Number(input[key]);
  }
  return input;
}

function materialisedWorkbookResponse(materialised: Awaited<ReturnType<SubmissionApplicationService['detail']>>['materialised']) {
  const bindingByCell = new Map(materialised.bindings.flatMap((binding) => {
    try {
      return [[cellKey(parseA1(`${binding.sheetName}!${binding.cellRef}`)), binding] as const];
    } catch {
      return [];
    }
  }));
  const values = materialised.def.sheets.flatMap((sheet) => sheet.cells.flatMap((cell) => {
    const key = cellKey(cell.addr);
    return materialised.inputs.has(key)
      ? [{ addr: cell.addr, value: materialised.inputs.get(key) ?? null }]
      : [];
  }));

  return {
    sheets: materialised.def.sheets.map((sheet) => ({
      name: sheet.name,
      cells: sheet.cells.map((cell) => {
        const key = cellKey(cell.addr);
        const binding = bindingByCell.get(key);
        return {
          addr: cell.addr,
          ...(cell.formula === undefined ? {} : { formula: cell.formula }),
          value: materialised.inputs.has(key) ? materialised.inputs.get(key) ?? null : cell.value ?? null,
          locked: cell.locked ?? true,
          ...(cell.numberFormat === undefined ? {} : { numberFormat: cell.numberFormat }),
          ...(cell.vocabulary === undefined ? {} : { vocabulary: cell.vocabulary }),
          ...(binding === undefined ? {} : {
            binding: {
              indicatorId: binding.indicatorId,
              entityScope: binding.entityScope,
              periodOffset: binding.periodOffset,
              periodGrain: binding.periodGrain ?? null,
              sourceType: binding.sourceType,
              componentKey: binding.componentKey,
            },
          }),
        };
      }),
    })),
    values,
    platformData: [...materialised.platformData.entries()].map(([callKey, value]) => ({ callKey, value })),
  };
}

function issueResponse(issue: Awaited<ReturnType<SubmissionApplicationService['detail']>>['materialised']['issues'][number]) {
  return {
    issueId: issue.issueId,
    tvId: issue.tvId,
    severity: issue.severity,
    code: issue.code,
    sheetName: issue.sheetName,
    cellRef: issue.cellRef,
    messageKey: issue.messageKey,
    params: issue.params,
    detectedAt: issue.detectedAt ?? null,
  };
}

@Controller('submissions')
export class SubmissionController {
  // Explicit token: esbuild does not emit decorator metadata, so an inferred
  // parameter is undefined under `tsx` and every request 500s. See
  // apps/api/AGENTS.md.
  constructor(
    @Inject(SubmissionApplicationService)
    private readonly application: SubmissionApplicationService,
    @Inject(RequestContextProvider)
    private readonly requestContext: RequestContextProvider,
  ) {}

  @Get()
  async list(@Query() query: Record<string, unknown>) {
    try {
      const input = parseContract(listSubmissionsRequestSchema, queryInput(query));
      const result = await this.application.list(input);
      return listSubmissionsResponseSchema.parse({
        items: result.items.map(summaryResponse),
        page: input.page,
        pageSize: input.pageSize,
        total: result.total,
        nextPage: input.page * input.pageSize < result.total ? input.page + 1 : null,
      });
    } catch (error) {
      throw mapApiError(error);
    }
  }

  @Get(':submissionId/events')
  async events(@Param('submissionId') submissionId: string) {
    try {
      const path = parseContract(getSubmissionRequestSchema, { submissionId });
      const result = await this.application.events(path.submissionId);
      return submissionEventsResponseSchema.parse({
        submissionId: result.submissionId,
        events: result.events.map(eventResponse),
      });
    } catch (error) {
      throw mapApiError(error);
    }
  }

  @Get(':submissionId/cell-history')
  async cellHistory(@Param('submissionId') submissionId: string, @Query() query: Record<string, unknown>) {
    try {
      const path = parseContract(getSubmissionRequestSchema, { submissionId });
      const input = parseContract(cellHistoryRequestSchema, query);
      return cellHistoryResponseSchema.parse(await this.application.cellHistory({
        submissionId: path.submissionId,
        ...input,
      }));
    } catch (error) {
      throw mapApiError(error);
    }
  }

  @Get(':submissionId')
  async detail(@Param('submissionId') submissionId: string) {
    try {
      const path = parseContract(getSubmissionRequestSchema, { submissionId });
      const result = await this.application.detail(path.submissionId);
      const context = this.requestContext.get();
      return getSubmissionResponseSchema.parse({
        submission: summaryResponse(result.detail.summary),
        cells: result.detail.cells.map((cell) => ({
          sheetName: cell.sheetName,
          cellRef: cell.cellRef,
          rawValue: cell.rawValue,
          valueType: cell.valueType,
          updatedBy: cell.updatedBy,
          updatedAt: iso(cell.updatedAt)!,
        })),
        legalNextStates: legalTransitionsForActor(
          context,
          result.detail.summary,
          result.detail.consolidation,
        ),
        canEditCells: canActorEdit(context, result.detail.summary)
          && result.materialised.editable.length > 0,
        latestEvent: eventResponse(result.detail.latestEvent),
        approval: approvalResponse(
          result.detail.latestApproval,
          result.detail.summary,
          result.detail.snapshot?.snapshotId ?? null,
        ),
        consolidation: consolidationResponse(result.detail.consolidation),
        workbook: materialisedWorkbookResponse(result.materialised),
        adjustments: result.materialised.adjustments.map((adjustment) => ({
          sheetName: adjustment.sheetName,
          cellRef: adjustment.cellRef,
          originalValue: adjustment.originalValue,
          draftValue: adjustment.draftValue,
          draftReason: adjustment.draftReason,
        })),
        issues: result.materialised.issues.map(issueResponse),
      });
    } catch (error) {
      throw mapApiError(error);
    }
  }

  @Post(':submissionId/consolidation/refresh')
  async refreshConsolidationInputs(@Param('submissionId') submissionId: string, @Body() body: unknown) {
    try {
      const path = parseContract(getSubmissionRequestSchema, { submissionId });
      const input = parseContract(refreshConsolidationInputsRequestSchema, body);
      samePathId(path.submissionId, input.submissionId);
      const result = await this.application.refreshConsolidationInputs(input.submissionId);
      return refreshConsolidationInputsResponseSchema.parse({
        consolidation: consolidationResponse(result.consolidation),
      });
    } catch (error) {
      throw mapApiError(error);
    }
  }

  @Patch(':submissionId/cells')
  async patch(@Param('submissionId') submissionId: string, @Body() body: unknown) {
    try {
      const path = parseContract(getSubmissionRequestSchema, { submissionId });
      const input = parseContract(patchDraftCellsRequestSchema, body);
      samePathId(path.submissionId, input.submissionId);
      const result = await this.application.patch(input);
      return patchDraftCellsResponseSchema.parse({
        submissionId: result.submissionId,
        cells: result.cells.map((cell) => ({
          sheetName: cell.sheetName,
          cellRef: cell.cellRef,
          rawValue: cell.rawValue,
          valueType: cell.valueType,
          updatedBy: cell.updatedBy,
          updatedAt: iso(cell.updatedAt)!,
        })),
        updatedAt: iso(result.updatedAt)!,
      });
    } catch (error) {
      throw mapApiError(error);
    }
  }

  @Post(':submissionId/submit')
  async submit(@Param('submissionId') submissionId: string, @Body() body: unknown) {
    try {
      const path = parseContract(getSubmissionRequestSchema, { submissionId });
      const input = parseContract(submitSubmissionRequestSchema, body);
      samePathId(path.submissionId, input.submissionId);
      const result = await this.application.submit(input);
      return submitSubmissionResponseSchema.parse({
        submission: summaryResponse(result.submission),
        event: eventResponse(result.event),
      });
    } catch (error) {
      throw mapApiError(error);
    }
  }

  @Post(':submissionId/approve')
  async approve(@Param('submissionId') submissionId: string, @Body() body: unknown) {
    try {
      const path = parseContract(getSubmissionRequestSchema, { submissionId });
      const input = parseContract(approveSubmissionRequestSchema, body);
      samePathId(path.submissionId, input.submissionId);
      const result = await this.application.approve(input);
      return approveSubmissionResponseSchema.parse({
        submission: summaryResponse(result.submission),
        event: eventResponse(result.event),
      });
    } catch (error) {
      throw mapApiError(error);
    }
  }

  @Post(':submissionId/revise')
  async revise(@Param('submissionId') submissionId: string, @Body() body: unknown) {
    try {
      const path = parseContract(getSubmissionRequestSchema, { submissionId });
      const input = parseContract(reviseSubmissionRequestSchema, body);
      samePathId(path.submissionId, input.submissionId);
      const result = await this.application.revise(input);
      return reviseSubmissionResponseSchema.parse({
        submission: summaryResponse(result.submission),
        event: eventResponse(result.event),
      });
    } catch (error) {
      throw mapApiError(error);
    }
  }

  @Post(':submissionId/transition')
  async transition(@Param('submissionId') submissionId: string, @Body() body: unknown) {
    try {
      const path = parseContract(getSubmissionRequestSchema, { submissionId });
      const input = parseContract(transitionSubmissionRequestSchema, body);
      samePathId(path.submissionId, input.submissionId);
      const result = await this.application.transition(input);
      return transitionSubmissionResponseSchema.parse({
        submission: summaryResponse(result.submission),
        event: eventResponse(result.event),
      });
    } catch (error) {
      throw mapApiError(error);
    }
  }
}

function eventResponse(event: {
  readonly eventId: string;
  readonly submissionId: string;
  readonly fromState: SubmissionSummary['state'] | null;
  readonly toState: SubmissionSummary['state'];
  readonly actor: string;
  readonly actorName: string | null;
  readonly comment: string | null;
  readonly failureCode: string | null;
  readonly at: Date | string;
} | null) {
  if (event === null) return null;
  return {
    eventId: event.eventId,
    submissionId: event.submissionId,
    fromState: event.fromState,
    toState: event.toState,
    actor: event.actor,
    actorName: event.actorName,
    comment: event.comment,
    failureCode: event.failureCode,
    at: iso(event.at)!,
  };
}

function consolidationResponse(consolidation: {
  readonly submissionId: string;
  readonly entityId: string;
  readonly hierarchyVersionId: string;
  readonly state: SubmissionSummary['state'];
  readonly canRefresh: boolean;
  readonly stale: boolean;
  readonly readiness: 'WAITING_FOR_UNIT_APPROVALS' | 'READY_TO_REFRESH' | 'READY' | 'STALE' | 'INVALID_HIERARCHY';
  readonly eligibleCount: number;
  readonly approvedCount: number;
  readonly pinnedCount: number;
  readonly included: readonly {
    readonly childSubmissionId: string;
    readonly entityId: string;
    readonly entityCode: string;
    readonly versionNo: number;
    readonly state: SubmissionSummary['state'];
    readonly isCurrent: boolean;
    readonly stale: boolean;
  }[];
  readonly missing: readonly {
    readonly entityId: string;
    readonly entityCode: string;
    readonly currentSubmissionId: string | null;
    readonly currentState: SubmissionSummary['state'] | null;
    readonly currentVersionNo: number | null;
  }[];
} | null) {
  if (consolidation === null) return null;
  return {
    submissionId: consolidation.submissionId,
    entityId: consolidation.entityId,
    hierarchyVersionId: consolidation.hierarchyVersionId,
    state: consolidation.state,
    canRefresh: consolidation.canRefresh,
    stale: consolidation.stale,
    readiness: consolidation.readiness,
    eligibleCount: consolidation.eligibleCount,
    approvedCount: consolidation.approvedCount,
    pinnedCount: consolidation.pinnedCount,
    included: consolidation.included.map((child) => ({ ...child })),
    missing: consolidation.missing.map((child) => ({ ...child })),
  };
}
