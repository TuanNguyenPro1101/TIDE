import type {
  IssuancePeriodsResponse,
  IssuanceProgressRequest,
  IssuanceProgressResponse,
  IssueSubmissionsRequest,
  IssueSubmissionsResponse,
} from '@tide/shared';

export interface IssuanceRepository {
  issue(input: IssueSubmissionsRequest & {
    readonly tenantId: string;
    readonly actor: string;
    readonly now: Date;
  }):
    Promise<IssueSubmissionsResponse>;
  getProgress(input: IssuanceProgressRequest & {
    readonly tenantId: string;
    readonly now: Date;
    readonly actorEntityId: string;
    readonly roleCode: string;
  }):
    Promise<IssuanceProgressResponse>;
  getPeriods(input: {
    readonly tenantId: string;
    readonly actorEntityId: string;
    readonly roleCode: string;
  }): Promise<IssuancePeriodsResponse>;
}
