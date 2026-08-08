import { Inject, Injectable } from '@nestjs/common';
import { catalogueResponseSchema, type CatalogueResponse } from '@tide/shared';

import { RequestContextProvider } from '../http/request-context';
import { CATALOGUE_REPOSITORY, type CatalogueRepository } from './catalogue.tokens';

@Injectable()
export class CatalogueService {
  constructor(
    @Inject(RequestContextProvider)
    private readonly requestContext: RequestContextProvider,
    @Inject(CATALOGUE_REPOSITORY)
    private readonly repository: CatalogueRepository,
  ) {}

  async getCatalogue(): Promise<CatalogueResponse> {
    const result = await this.repository.getCatalogue(this.requestContext.get().tenantId);
    return catalogueResponseSchema.parse(result);
  }
}
