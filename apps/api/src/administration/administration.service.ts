import { Inject, Injectable } from '@nestjs/common';
import { administrationResponseSchema, type AdministrationResponse } from '@tide/shared';

import { RequestContextProvider } from '../http/request-context';
import { AdministrationError } from './administration.errors';
import { ADMINISTRATION_REPOSITORY, type AdministrationRepository } from './administration.tokens';

@Injectable()
export class AdministrationService {
  constructor(
    @Inject(RequestContextProvider)
    private readonly requestContext: RequestContextProvider,
    @Inject(ADMINISTRATION_REPOSITORY)
    private readonly repository: AdministrationRepository,
  ) {}

  async getAdministration(): Promise<AdministrationResponse> {
    const context = this.requestContext.get();
    if (context.roleCode !== 'PARENT_APPROVER') {
      throw new AdministrationError(
        'UNAUTHORISED',
        'Only the parent approver can read administration data.',
      );
    }
    const result = await this.repository.getAdministration(context.tenantId);
    return administrationResponseSchema.parse(result);
  }
}
