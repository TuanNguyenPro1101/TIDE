import type {
  ObjectiveReportRequest,
  ObjectiveReportResponse,
} from '@tide/shared';

export interface ObjectiveReportQuery extends ObjectiveReportRequest {
  readonly tenantId: string;
}

export interface ObjectiveReportRepository {
  getReport(input: ObjectiveReportQuery): Promise<ObjectiveReportResponse>;
}
