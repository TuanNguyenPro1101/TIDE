import { Body, Controller, HttpCode, HttpStatus, Inject, Param, Post } from '@nestjs/common';
import { objectiveResultRequestSchema, objectiveResultResponseSchema, templateVersionIdSchema } from '@tide/shared';

import { mapApiError, validationHttpError } from '../http/api-errors';
import { ObjectiveResultApplicationService } from './application.service';

function parseContract<T>(
  schema: { safeParse(input: unknown): { success: true; data: T } | { success: false; error: unknown } },
  input: unknown,
): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw validationHttpError(parsed.error);
  return parsed.data;
}

@Controller('template-versions')
export class ObjectiveResultController {
  constructor(
    @Inject(ObjectiveResultApplicationService)
    private readonly application: ObjectiveResultApplicationService,
  ) {}

  @Post(':tvId/objective-result')
  @HttpCode(HttpStatus.OK)
  async generate(@Param('tvId') tvId: string, @Body() body: unknown) {
    try {
      const id = parseContract(templateVersionIdSchema, tvId);
      const request = parseContract(objectiveResultRequestSchema, body);
      return objectiveResultResponseSchema.parse(await this.application.generateAndPublish(id, request));
    } catch (error) {
      throw mapApiError(error);
    }
  }
}
