import { Body, Controller, Get, HttpCode, Inject, Param, Post, StreamableFile } from '@nestjs/common';
import {
  createExportRequestSchema,
  createExportResponseSchema,
  exportIdSchema,
  exportStatusResponseSchema,
  getSubmissionRequestSchema,
} from '@tide/shared';

import { mapApiError, validationHttpError } from '../http/api-errors';
import { ExportApplicationService } from './application.service';

function parseContract<T>(
  schema: { safeParse(input: unknown): { success: true; data: T } | { success: false; error: unknown } },
  input: unknown,
): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw validationHttpError(parsed.error);
  return parsed.data;
}

@Controller('submissions')
export class ExportSubmissionController {
  constructor(
    @Inject(ExportApplicationService)
    private readonly application: ExportApplicationService,
  ) {}

  @Post(':submissionId/export')
  @HttpCode(202)
  async create(@Param('submissionId') submissionId: string, @Body() body: unknown) {
    try {
      const path = parseContract(getSubmissionRequestSchema, { submissionId });
      const input = parseContract(createExportRequestSchema, body);
      const result = await this.application.create(path.submissionId, input);
      return createExportResponseSchema.parse({
        exportId: result.exportId,
        state: result.state,
      });
    } catch (error) {
      throw mapApiError(error);
    }
  }
}

@Controller('exports')
export class ExportController {
  constructor(
    @Inject(ExportApplicationService)
    private readonly application: ExportApplicationService,
  ) {}

  @Get(':exportId/file')
  async file(@Param('exportId') exportId: string): Promise<StreamableFile> {
    try {
      const id = parseContract(exportIdSchema, exportId);
      const result = await this.application.file(id);
      return new StreamableFile(result.stream, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        disposition: `attachment; filename="tide-${result.record.exportId}.xlsx"`,
      });
    } catch (error) {
      throw mapApiError(error);
    }
  }

  @Get(':exportId')
  async status(@Param('exportId') exportId: string) {
    try {
      const id = parseContract(exportIdSchema, exportId);
      const result = await this.application.status(id);
      return exportStatusResponseSchema.parse({
        exportId: result.exportId,
        submissionId: result.submissionId,
        format: result.format,
        state: result.state,
        error: result.error,
      });
    } catch (error) {
      throw mapApiError(error);
    }
  }
}
