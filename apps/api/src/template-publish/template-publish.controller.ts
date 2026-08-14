import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import {
  authoredTemplateDocumentSchema,
  createTemplateRequestSchema,
  createTemplateResponseSchema,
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
import { TemplateAuthoringApplicationService } from './authoring.service';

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
export class TemplateAuthoringController {
  constructor(
    @Inject(TemplateAuthoringApplicationService)
    private readonly authoring: TemplateAuthoringApplicationService,
  ) {}

  @Get()
  async listTemplates() {
    try {
      return await this.authoring.listTemplates();
    } catch (error) {
      throw mapApiError(error);
    }
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createTemplate(@Body() body: unknown) {
    try {
      const request = parseContract(createTemplateRequestSchema, body);
      return createTemplateResponseSchema.parse(await this.authoring.createTemplate(request));
    } catch (error) {
      throw mapApiError(error);
    }
  }
}

@Controller('template-versions')
export class TemplateDocumentController {
  constructor(
    @Inject(TemplateAuthoringApplicationService)
    private readonly authoring: TemplateAuthoringApplicationService,
  ) {}

  @Get(':tvId')
  async getVersion(@Param('tvId') tvId: string) {
    try {
      const id = parseContract(templateVersionIdSchema, tvId);
      return await this.authoring.getVersion(id);
    } catch (error) {
      throw mapApiError(error);
    }
  }

  @Put(':tvId/document')
  @HttpCode(HttpStatus.OK)
  async saveVersion(@Param('tvId') tvId: string, @Body() body: unknown) {
    try {
      const id = parseContract(templateVersionIdSchema, tvId);
      const document = parseContract(authoredTemplateDocumentSchema, body);
      return await this.authoring.saveVersion(id, document);
    } catch (error) {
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
