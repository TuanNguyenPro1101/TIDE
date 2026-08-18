import { meResponseSchema, type MeResponse } from '@tide/shared';

import { apiRequest } from '../submissions/api';

export function getMe(): Promise<MeResponse> {
  return apiRequest('/me', meResponseSchema);
}
