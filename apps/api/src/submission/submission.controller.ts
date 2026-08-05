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
  getSubmissionRequestSchema,
  getSubmissionResponseSchema,
  listSubmissionsRequestSchema,
  listSubmissionsResponseSchema,
  patchDraftCellsRequestSchema,
  patchDraftCellsResponseSchema,
  submitSubmissionRequestSchema,
  submitSubmissionResponseSchema,
  legalNextStates,
  type SubmissionSummary,
} from '@tide/shared';

import { mapApiError, validationHttpError } from '../http/api-errors';
import { SubmissionApplicationService } from './application.service';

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
  readonly entityId: string;
  readonly periodId: string;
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
    entityId: summary.entityId,
    periodId: summary.periodId,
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

@Controller('submissions')
export class SubmissionController {
  // Explicit token: esbuild does not emit decorator metadata, so an inferred
  // parameter is undefined under `tsx` and every request 500s. See
  // apps/api/AGENTS.md.
  constructor(
    @Inject(SubmissionApplicationService)
    private readonly application: SubmissionApplicationService,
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

  @Get(':submissionId')
  async detail(@Param('submissionId') submissionId: string) {
    try {
      const path = parseContract(getSubmissionRequestSchema, { submissionId });
      const result = await this.application.detail(path.submissionId);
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
        legalNextStates: legalNextStates(result.detail.summary.state),
        canEditCells: result.materialised.editable.length > 0,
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
}

function eventResponse(event: {
  readonly eventId: string;
  readonly submissionId: string;
  readonly fromState: SubmissionSummary['state'] | null;
  readonly toState: SubmissionSummary['state'];
  readonly actor: string;
  readonly comment: string | null;
  readonly at: Date | string;
}) {
  return {
    eventId: event.eventId,
    submissionId: event.submissionId,
    fromState: event.fromState,
    toState: event.toState,
    actor: event.actor,
    comment: event.comment,
    at: iso(event.at)!,
  };
}
