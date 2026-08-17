import {
  administrationResponseSchema,
  type AdministrationResponse,
} from '@tide/shared';

import { apiRequest } from '../submissions/api';

export function getAdministration(month?: string): Promise<AdministrationResponse> {
  const query = month ? `?${new URLSearchParams({ month }).toString()}` : '';
  return apiRequest(`/administration${query}`, administrationResponseSchema);
}
