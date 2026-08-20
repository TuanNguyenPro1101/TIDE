import { Controller, Get } from '@nestjs/common';
import { healthResponseSchema, type HealthResponse } from '@tide/shared';

@Controller()
export class AppController {
  @Get('healthz')
  health(): HealthResponse {
    return healthResponseSchema.parse({
      status: 'ok',
      service: 'api',
      version: process.env.TIDE_REVISION ?? 'unknown',
    });
  }
}
