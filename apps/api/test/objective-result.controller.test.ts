import { HttpException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { ObjectiveResultController } from '../src/objective-results/objective-results.controller';

const TV_ID = '00000000-0000-4000-8000-00000000f201';
const ENTITY_ID = '00000000-0000-4000-8000-00000000f202';
const QUARTER_ID = '00000000-0000-4000-8000-00000000f203';

describe('ObjectiveResultController contract boundary', () => {
  it('parses the tv id and body, then delegates the exact generation request', async () => {
    const application = {
      generateAndPublish: vi.fn().mockResolvedValue({
        tvId: TV_ID,
        status: 'PUBLISHED',
        workbookFileId: 'workbook-f201',
        entityId: ENTITY_ID,
        yearPeriodId: '00000000-0000-4000-8000-00000000f204',
        quarterPeriodId: QUARTER_ID,
        objectiveCount: 2,
        bindingCount: 18,
      }),
    };
    const controller = new ObjectiveResultController(application as never);

    await expect(controller.generate(TV_ID, {
      entityId: ENTITY_ID,
      quarterPeriodId: QUARTER_ID,
    })).resolves.toMatchObject({
      tvId: TV_ID,
      status: 'PUBLISHED',
      objectiveCount: 2,
      bindingCount: 18,
    });
    expect(application.generateAndPublish).toHaveBeenCalledWith(TV_ID, {
      entityId: ENTITY_ID,
      quarterPeriodId: QUARTER_ID,
    });
  });

  it('rejects malformed ids before calling the application service', async () => {
    const application = { generateAndPublish: vi.fn() };
    const controller = new ObjectiveResultController(application as never);

    await expect(controller.generate('not-a-uuid', {
      entityId: ENTITY_ID,
      quarterPeriodId: QUARTER_ID,
    })).rejects.toBeInstanceOf(HttpException);
    expect(application.generateAndPublish).not.toHaveBeenCalled();
  });
});
