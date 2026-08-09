import type {
  IssuanceProgressRequest,
  IssuanceProgressResponse,
  IssueSubmissionsRequest,
  IssueSubmissionsResponse,
} from '@tide/shared';

export interface IssuanceRepository {
  issue(input: IssueSubmissionsRequest & { readonly tenantId: string; readonly actor: string }):
    Promise<IssueSubmissionsResponse>;
  getProgress(input: IssuanceProgressRequest & { readonly tenantId: string; readonly now: Date }):
    Promise<IssuanceProgressResponse>;
}
