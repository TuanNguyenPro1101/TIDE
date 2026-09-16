import { Controller, Get, Inject, Query } from '@nestjs/common';
import {
  objectiveReportRequestSchema,
  objectiveReportResponseSchema,
} from '@tide/shared';

import { mapApiError, validationHttpError } from '../http/api-errors';
import { ObjectiveReportService } from './objective-report.service';

function parseQuery(input: unknown) {
  const parsed = objectiveReportRequestSchema.safeParse(input);
  if (!parsed.success) throw validationHttpError(parsed.error);
  return parsed.data;
}

@Controller('reports')
export class ObjectiveReportController {
  constructor(
    @Inject(ObjectiveReportService)
    private readonly service: ObjectiveReportService,
  ) {}

  @Get('objectives')
  async getObjectives(@Query() query: Record<string, unknown>) {
    try {
      return objectiveReportResponseSchema.parse(await this.service.getReport(parseQuery(query)));
    } catch (error) {
      throw mapApiError(error);
    }
  }
}
