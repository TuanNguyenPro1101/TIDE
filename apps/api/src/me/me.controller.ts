import { Controller, Get, Inject } from '@nestjs/common';
import { meResponseSchema } from '@tide/shared';

import { mapApiError } from '../http/api-errors';
import { MeService } from './me.service';

@Controller()
export class MeController {
  constructor(
    @Inject(MeService)
    private readonly service: MeService,
  ) {}

  @Get('me')
  async getMe() {
    try {
      return meResponseSchema.parse(await this.service.getMe());
    } catch (error) {
      throw mapApiError(error);
    }
  }
}
