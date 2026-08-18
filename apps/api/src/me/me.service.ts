import { Inject, Injectable } from '@nestjs/common';
import { meResponseSchema, type MeResponse } from '@tide/shared';

import { RequestContextProvider } from '../http/request-context';
import { MeError } from './me.errors';
import { ME_REPOSITORY, type MeRepository } from './me.tokens';

@Injectable()
export class MeService {
  constructor(
    @Inject(RequestContextProvider)
    private readonly requestContext: RequestContextProvider,
    @Inject(ME_REPOSITORY)
    private readonly repository: MeRepository,
  ) {}

  async getMe(): Promise<MeResponse> {
    const context = this.requestContext.get();
    const profile = await this.repository.getProfile(context.tenantId, context.actor.userId);
    if (!profile) {
      throw new MeError('NOT_FOUND', 'The authenticated application user was not found.');
    }
    return meResponseSchema.parse(profile);
  }
}
