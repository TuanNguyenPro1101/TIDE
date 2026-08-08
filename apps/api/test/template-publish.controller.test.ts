import { HttpException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { PublishValidationError } from '../src/binding/binding.service';
import {
  TemplatePublishController,
  TemplateVersionController,
} from '../src/template-publish/template-publish.controller';

const TV_ID = '00000000-0000-4000-8000-000000002002';
const TEMPLATE_ID = '00000000-0000-4000-8000-000000002001';

function request() {
  return {
    workbookFileId: 'manual-template-10x6x2',
    sheets: [{ name: 'ManualForm', cells: [] }],
    bindings: [],
  };
}

describe('TemplatePublishController contract boundary', () => {
  it('validates the path and body, then returns the publish result', async () => {
    const application = {
      publish: vi.fn().mockResolvedValue({
        tvId: TV_ID,
        status: 'PUBLISHED',
        workbookFileId: 'manual-template-10x6x2',
        bindingCount: 0,
        platformCallCount: 0,
      }),
    };
    const controller = new TemplatePublishController(application as never);

    await expect(controller.publish(TV_ID, request())).resolves.toEqual({
      tvId: TV_ID,
      status: 'PUBLISHED',
      workbookFileId: 'manual-template-10x6x2',
      bindingCount: 0,
      platformCallCount: 0,
    });
    expect(application.publish).toHaveBeenCalledWith(TV_ID, request());
  });

  it('returns located validator issues instead of a generic error', async () => {
    const issue = {
      issueId: null,
      tvId: TV_ID,
      severity: 'ERROR' as const,
      code: 'BINDING_CELL_MISSING',
      sheetName: 'ManualForm',
      cellRef: 'B2',
      messageKey: 'binding.publish.bindingCellMissing',
      params: { sheetName: 'ManualForm', cellRef: 'B2' },
      detectedAt: null,
    };
    const application = {
      publish: vi.fn().mockRejectedValue(new PublishValidationError([issue])),
    };
    const controller = new TemplatePublishController(application as never);

    const rejection = controller.publish(TV_ID, request());
    await expect(rejection).rejects.toBeInstanceOf(HttpException);
    try {
      await rejection;
    } catch (error) {
      expect((error as HttpException).getStatus()).toBe(422);
      expect((error as HttpException).getResponse()).toEqual({ issues: [issue] });
    }
  });

  it('rejects a document without layout before the application service runs', async () => {
    const application = { publish: vi.fn() };
    const controller = new TemplatePublishController(application as never);

    await expect(controller.publish(TV_ID, { bindings: [] })).rejects.toMatchObject({
      status: 400,
    });
    expect(application.publish).not.toHaveBeenCalled();
  });

  it('creates a draft version from a named source version and returns its document', async () => {
    const document = {
      sheets: [{ name: 'ManualForm', cells: [] }],
      bindings: [],
      bands: [],
    };
    const application = {
      createVersion: vi.fn().mockResolvedValue({
        tvId: '00000000-0000-4000-8000-000000002010',
        templateId: TEMPLATE_ID,
        versionNo: 2,
        status: 'DRAFT',
        document,
      }),
    };
    const controller = new TemplateVersionController(application as never);

    await expect(controller.createVersion(TEMPLATE_ID, { sourceVersionId: TV_ID })).resolves.toEqual({
      tvId: '00000000-0000-4000-8000-000000002010',
      templateId: TEMPLATE_ID,
      versionNo: 2,
      status: 'DRAFT',
      document,
    });
    expect(application.createVersion).toHaveBeenCalledWith(TEMPLATE_ID, { sourceVersionId: TV_ID });
  });
});
