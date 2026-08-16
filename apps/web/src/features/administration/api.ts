import {
  administrationResponseSchema,
  type AdministrationResponse,
} from '@tide/shared';

import { apiRequest } from '../submissions/api';

export function getAdministration(): Promise<AdministrationResponse> {
  return apiRequest('/administration', administrationResponseSchema);
}
