import { Controller, Get, Inject } from '@nestjs/common';

import { mapApiError } from '../http/api-errors';
import { CatalogueService } from './catalogue.service';

@Controller()
export class CatalogueController {
  constructor(
    @Inject(CatalogueService)
    private readonly service: CatalogueService,
  ) {}

  @Get('catalogue')
  async getCatalogue() {
    try {
      return await this.service.getCatalogue();
    } catch (error) {
      throw mapApiError(error);
    }
  }
}
