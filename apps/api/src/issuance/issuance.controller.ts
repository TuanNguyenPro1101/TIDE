import { Body, Controller, Inject, Post } from '@nestjs/common';
import { issueSubmissionsRequestSchema, issueSubmissionsResponseSchema } from '@tide/shared';

import { mapApiError, validationHttpError } from '../http/api-errors';
import { IssuanceApplicationService } from './application.service';

function parseContract<T>(schema: { safeParse(input: unknown): { success: true; data: T } | { success: false; error: unknown } }, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw validationHttpError(parsed.error);
  return parsed.data;
}

@Controller('issuances')
export class IssuanceController {
  constructor(
    @Inject(IssuanceApplicationService)
    private readonly service: IssuanceApplicationService,
  ) {}

  @Post()
  async issue(@Body() body: unknown) {
    try {
      const input = parseContract(issueSubmissionsRequestSchema, body);
      return issueSubmissionsResponseSchema.parse(await this.service.issue(input));
    } catch (error) {
      throw mapApiError(error);
    }
  }
}
