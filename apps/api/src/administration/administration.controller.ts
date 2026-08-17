import { Controller, Get, Inject, Query } from '@nestjs/common';
import { administrationRequestSchema } from '@tide/shared';

import { mapApiError, validationHttpError } from '../http/api-errors';
import { AdministrationService } from './administration.service';

function parseContract<T>(schema: { safeParse(input: unknown): { success: true; data: T } | { success: false; error: unknown } }, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw validationHttpError(parsed.error);
  return parsed.data;
}

@Controller()
export class AdministrationController {
  constructor(
    @Inject(AdministrationService)
    private readonly service: AdministrationService,
  ) {}

  @Get('administration')
  async getAdministration(@Query() query: Record<string, unknown>) {
    try {
      const input = parseContract(administrationRequestSchema, query);
      return await this.service.getAdministration(input.month);
    } catch (error) {
      throw mapApiError(error);
    }
  }
}
