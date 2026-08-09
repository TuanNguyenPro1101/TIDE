import type {
  IssueSubmissionsRequest,
  IssueSubmissionsResponse,
} from '@tide/shared';

export interface IssuanceRepository {
  issue(input: IssueSubmissionsRequest & { readonly tenantId: string; readonly actor: string }):
    Promise<IssueSubmissionsResponse>;
}
