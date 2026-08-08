import { Body, Controller, HttpCode, HttpException, HttpStatus, Inject, Param, Post } from '@nestjs/common';
import {
  createTemplateVersionRequestSchema,
  createTemplateVersionResponseSchema,
  publishTemplateRequestSchema,
  publishTemplateResponseSchema,
  publishTemplateValidationResponseSchema,
  templateIdSchema,
  templateVersionIdSchema,
} from '@tide/shared';

import { PublishValidationError } from '../binding/binding.service';
import { mapApiError, validationHttpError } from '../http/api-errors';
import { TemplatePublishApplicationService } from './application.service';

function parseContract<T>(
  schema: { safeParse(input: unknown): { success: true; data: T } | { success: false; error: unknown } },
  input: unknown,
): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw validationHttpError(parsed.error);
  return parsed.data;
}

@Controller('template-versions')
export class TemplatePublishController {
  constructor(
    @Inject(TemplatePublishApplicationService)
    private readonly application: TemplatePublishApplicationService,
  ) {}

  @Post(':tvId/publish')
  @HttpCode(HttpStatus.OK)
  async publish(@Param('tvId') tvId: string, @Body() body: unknown) {
    try {
      const id = parseContract(templateVersionIdSchema, tvId);
      const request = parseContract(publishTemplateRequestSchema, body);
      const result = await this.application.publish(id, request);
      return publishTemplateResponseSchema.parse(result);
    } catch (error) {
      if (error instanceof PublishValidationError) {
        throw validationPublishHttpError(error);
      }
      throw mapApiError(error);
    }
  }
}

@Controller('templates')
export class TemplateVersionController {
  constructor(
    @Inject(TemplatePublishApplicationService)
    private readonly application: TemplatePublishApplicationService,
  ) {}

  @Post(':templateId/versions')
  @HttpCode(HttpStatus.CREATED)
  async createVersion(@Param('templateId') templateId: string, @Body() body: unknown) {
    try {
      const id = parseContract(templateIdSchema, templateId);
      const request = parseContract(createTemplateVersionRequestSchema, body);
      const result = await this.application.createVersion(id, request);
      return createTemplateVersionResponseSchema.parse(result);
    } catch (error) {
      throw mapApiError(error);
    }
  }
}

function validationPublishHttpError(error: PublishValidationError) {
  return new HttpException(
    publishTemplateValidationResponseSchema.parse({ issues: error.issues }),
    HttpStatus.UNPROCESSABLE_ENTITY,
  );
}
