import type { ObjectiveResultSourceWithRoute } from '../data/objective-result.repository';

export const OBJECTIVE_RESULT_REPOSITORY = Symbol('OBJECTIVE_RESULT_REPOSITORY');

export interface ObjectiveResultRepository {
  getSource(input: {
    readonly tenantId: string;
    readonly entityId: string;
    readonly quarterPeriodId: string;
  }): Promise<ObjectiveResultSourceWithRoute>;
}
