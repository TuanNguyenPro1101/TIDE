import { HttpException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { ObjectiveReportController } from '../src/reports/objective-report.controller';

const PERIOD_ID = '00000000-0000-4000-8000-000000000311';
const SCENARIO_ID = '00000000-0000-4000-8000-000000000601';
const ENTITY_ID = '00000000-0000-4000-8000-000000000102';

const response = {
  periodId: PERIOD_ID,
  periodCode: '2026-Q1',
  scenarioId: SCENARIO_ID,
  summary: {
    objectiveCount: 0,
    linkedObjectiveCount: 0,
    linkedPercent: null,
    statusCounts: [
      { statusCode: 'Đạt', count: 0 },
      { statusCode: 'Chưa đánh giá', count: 0 },
      { statusCode: 'Đang thực hiện', count: 0 },
      { statusCode: 'Không đạt', count: 0 },
      { statusCode: 'Chưa thực hiện', count: 0 },
      { statusCode: 'Đã hoàn thành', count: 0 },
    ],
  },
  rows: [],
  attention: [],
  pending: [],
};

describe('ObjectiveReportController contract boundary', () => {
  it('parses the query and delegates the exact report request', async () => {
    const service = { getReport: vi.fn().mockResolvedValue(response) };
    const controller = new ObjectiveReportController(service as never);

    await expect(controller.getObjectives({ periodId: PERIOD_ID, scenarioId: SCENARIO_ID, entityId: ENTITY_ID }))
      .resolves.toEqual(response);
    expect(service.getReport).toHaveBeenCalledWith({ periodId: PERIOD_ID, scenarioId: SCENARIO_ID, entityId: ENTITY_ID });
  });

  it('rejects malformed queries before the repository can be called', async () => {
    const service = { getReport: vi.fn() };
    const controller = new ObjectiveReportController(service as never);

    await expect(controller.getObjectives({ periodId: 'not-a-period', scenarioId: SCENARIO_ID }))
      .rejects.toBeInstanceOf(HttpException);
    expect(service.getReport).not.toHaveBeenCalled();
  });
});
