import { Controller, Get, Inject } from '@nestjs/common';

import { mapApiError } from '../http/api-errors';
import { AdministrationService } from './administration.service';

@Controller()
export class AdministrationController {
  constructor(
    @Inject(AdministrationService)
    private readonly service: AdministrationService,
  ) {}

  @Get('administration')
  async getAdministration() {
    try {
      return await this.service.getAdministration();
    } catch (error) {
      throw mapApiError(error);
    }
  }
}
