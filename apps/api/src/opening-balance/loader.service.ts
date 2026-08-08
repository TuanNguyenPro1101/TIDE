import { openingBalanceLoadSchema } from '@tide/shared';

import {
  PostgresOpeningBalanceRepository,
  type OpeningBalanceLoadResult,
} from '../data/opening-balance.repository';

/** Validates the whole file before the repository can open its transaction. */
export class OpeningBalanceLoaderService {
  constructor(private readonly repository: PostgresOpeningBalanceRepository) {}

  async load(raw: unknown): Promise<OpeningBalanceLoadResult> {
    const input = openingBalanceLoadSchema.parse(raw);
    return this.repository.insertLoad(input);
  }
}
